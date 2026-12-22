#!/usr/bin/env node
// glance: tints a Claude Code pane while Claude is working, so you can tell
// from across the room which windows need you. Runs as a Claude Code hook for
// many events; reads the hook JSON on stdin, updates a per-session state file,
// and has paint.exe write an OSC 11 escape sequence to the pane's console.
//
// Design and the event table live in README.md beside this file.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn, spawnSync } from 'node:child_process';
import { PROMPT_KEEP, SCHEDULE_HORIZON_MS, advance, allowanceMs, promptMatches, scheduleHoldsTint } from './schedule.mjs';

export const CONFIG = {
  // Background while Claude, a subagent, or a scheduled run due soon is busy.
  workingColor: '#1F2D3D',
  // Background while Claude's turn is over and only a background shell (a dev
  // server, a CI watch) still runs: a dark purple, a different hue from the
  // working slate and the needs-you background, so slate always means Claude
  // itself is busy.
  standbyColor: '#29203B',
  // null resets to the Windows Terminal profile background (OSC 111).
  attentionColor: null,
  // Background work with no end signal after this long is treated as finished.
  // Shells get less time: a dev server left running would otherwise hold the tint.
  agentTtlMs: 4 * 60 * 60 * 1000,
  shellTtlMs: 60 * 60 * 1000,
  // How long Claude must look idle, with no hook since, before TitleIdle (the
  // pane title) or UiIdle (the mod's isWorking) clears the tint.
  titleIdleConfirmMs: 2500,
  // The title watcher (paint.exe --watch) polls each pane's title to catch Esc.
  // Off since the glance mod (hooks/register.tsx) reports Esc as TurnAborted with no polling.
  // Turn it back on for sessions that can't load the mod.
  titleWatcher: false,
  // How long /glance-check shows the working color before putting the pane back.
  checkFlashMs: 1500,
  stateDir: path.join(os.homedir(), '.claude', 'state', 'glance'),
  // The colors /glance-color saves, read on every run. Not in stateDir, where
  // .json files a week old are pruned.
  colorsFile: path.join(os.homedir(), '.claude', 'glance.json'),
  // events.log rotates at this size, keeping this many older files
  // (events.log.1 is the newest of them).
  logMaxBytes: 1024 * 1024,
  logKeep: 3,
  // The soonest glance asks the mod to check back on background work (Tick).
  recheckMinMs: 30 * 1000,
};

// The states /glance-color can change, and their keys in CONFIG and the colors
// file. Needs you is always the terminal's own background.
export const COLOR_KEYS = { working: 'workingColor', standby: 'standbyColor' };
export const DEFAULT_COLORS = Object.freeze({ workingColor: CONFIG.workingColor, standbyColor: CONFIG.standbyColor });

/**
 * Normalizes a hex color: `#abc`, `abc`, and `#aabbcc` all become `#AABBCC`.
 *
 * @param {unknown} value
 * @returns {string | null} The color, or null when it isn't one.
 */
export function normalizeColor(value) {
  if (typeof value !== 'string') return null;
  let hex = value.trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(hex)) hex = [...hex].map((c) => c + c).join('');
  return /^[0-9a-f]{6}$/i.test(hex) ? '#' + hex.toUpperCase() : null;
}

/**
 * Reads the colors file's text.
 *
 * @param {string} text
 * @returns {{colors: Record<string, string>, problems: string[]}} The valid
 *   colors, and what was wrong with the rest, for the log.
 */
export function parseColors(text) {
  const colors = {};
  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    return { colors, problems: ['not valid JSON'] };
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { colors, problems: ['not a JSON object'] };
  const problems = [];
  for (const key of Object.values(COLOR_KEYS)) {
    if (!(key in raw)) continue;
    const color = normalizeColor(raw[key]);
    if (color) colors[key] = color;
    else problems.push(`${key} ${JSON.stringify(raw[key])} is not a #RRGGBB color`);
  }
  return { colors, problems };
}

/**
 * Parses what was typed after /glance-color.
 *
 * @param {string} args For example `standby #3A2A55`, `reset standby`, or ''.
 * @returns {{action: 'show'} | {action: 'set', key: string, color: string} |
 *   {action: 'reset', keys: string[]} | {error: string}}
 */
export function colorRequest(args) {
  const words = String(args || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return { action: 'show' };
  if (words[0] === 'reset') {
    if (words.length === 1) return { action: 'reset', keys: Object.values(COLOR_KEYS) };
    if (words.length === 2 && COLOR_KEYS[words[1]]) return { action: 'reset', keys: [COLOR_KEYS[words[1]]] };
    return { error: `can't reset "${words.slice(1).join(' ')}": name working or standby, or nothing for both` };
  }
  if (['attention', 'needs', 'needs-you'].includes(words[0])) {
    return { error: "needs you is always your terminal's own background, so glance leaves it alone. Change the background in your terminal's profile instead" };
  }
  const key = COLOR_KEYS[words[0]];
  if (!key) return { error: `there's no "${words[0]}" color: glance has working and standby` };
  if (words.length !== 2) return { error: `give one color after ${words[0]}, such as /glance-color ${words[0]} #3A2A55` };
  const color = normalizeColor(words[1]);
  if (!color) return { error: `"${words[1]}" isn't a hex color such as #3A2A55` };
  return { action: 'set', key, color };
}

export const WORKING = 'working';
export const STANDBY = 'standby';
export const ATTENTION = 'attention';
export const BACKGROUND_RUNNING = 'background-running';
export const SHELL_RUNNING = 'shell-running';
const COMPACT_MANUAL = 'compact-manual';

// Reasons that mean "finished", not "asking you something", so the engine
// starting work again (UiWorking) may turn the pane working.
const SETTLED = new Set([
  'session-start',
  'stop',
  'stop-failure',
  'aborted',
  'compact-done',
  'ui-idle',
  'title-idle',
  'reset',
  'idle_prompt',
  'expired',
  SHELL_RUNNING,
]);

// Tools whose whole purpose is to wait for an answer from you.
const ASKING_TOOLS = new Set(['AskUserQuestion', 'ExitPlanMode']);

// Tools that stop background work. KillShell is TaskStop's older name.
const STOP_TOOLS = new Set(['TaskStop', 'KillShell']);

// Notification types that mean "you need to look at this pane".
const ATTENTION_NOTIFICATIONS = new Set([
  'permission_prompt',
  'idle_prompt',
  'elicitation_dialog',
  'elicitation_url_dialog',
  'agent_needs_input',
]);

// Reasons that mean "asking you something". Once the engine says it's busy
// again, you've answered, so the pane goes back to working.
const ASKED = new Set(['asking', 'permission', 'subagent-permission', 'elicitation', ...ATTENTION_NOTIFICATIONS]);
ASKED.delete('idle_prompt');

export function emptyState() {
  return { state: ATTENTION, reason: 'init', background: {} };
}

/** Task ids in a prompt's task notifications whose status is anything but running. */
export function endedTaskIds(prompt) {
  const ids = [];
  const re = /<task-notification>([\s\S]*?)<\/task-notification>/g;
  for (const [, body] of String(prompt || '').matchAll(re)) {
    const id = body.match(/<task-id>\s*([^<\s]+)\s*<\/task-id>/)?.[1];
    const status = body.match(/<status>\s*([^<\s]+)\s*<\/status>/)?.[1];
    if (id && status !== 'running') ids.push(id);
  }
  return ids;
}

const SCHEDULED = new Set(['wakeup', 'cron']);

// Background work that is Claude itself working, so it holds the working
// color. A shell or a monitor holds the standby color only when Claude started
// it to wait on something (see waitsFor); anything else, such as a dev server
// or a plugin's own monitor, leaves a finished turn on needs you.
const ACTIVE = new Set(['agent', 'workflow']);

// Shell commands that wait for something and then end, so Claude is resumed
// when they do: a CI watch (/land runs `gh pr checks --watch`), or a poll loop.
// Not a bare --watch, which also starts file watchers (tsc --watch) that never end.
const WAIT_COMMANDS = [
  /\bgh\s+(?:pr\s+checks|run\s+watch)\b[^|;&]*(?:--watch|\bwatch\b)/,
  /\bgh\s+run\s+watch\b/,
  /\b(?:until|while)\b[\s\S]*\bsleep\b/,
  // A bounded poll, the shape Claude writes most: for i in $(seq 1 120); do ...; sleep 5; done
  /\bfor\s+(?:\w+\s+in\b|\(\()[\s\S]*\bdo\b[\s\S]*\bsleep\b/,
  /^\s*sleep\s+\d/,
  /\bkubectl\s+rollout\s+status\b/,
];

// Commands that start something that runs until stopped: a server or a
// watcher. These rule out FINITE_JOBS (so `pnpm dev; echo "exit=$?"` stays a
// server) but never WAIT_COMMANDS. Each is keyed on how a server is started,
// not on a bare word: a test run can say DEV_SERVER, and a server E2E_TEST.
const LONG_RUNNING = [
  /\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?(?:dev|start|serve|preview)(?!\w)/,
  /\b(?:next|nuxt|astro|remix|wrangler)\s+dev\b/,
  /\bvite\b(?!\s+build)/,
  /\bmake\s+(?:dev|serve|start|run|watch)\b/,
  /\bwatch\b|--watch\w*|\btsc\b[^|;&]*\s-w\b/,
  /\btail\b[^|;&]*\s-[a-zA-Z]*[fF]\b/,
  /\b(?:docker|podman)[\s-]compose\s+up\b(?![^|;&]*\s-d\b)/,
  /--(?:reload|port|host)\b|\b(?:uvicorn|gunicorn|nodemon|runserver|http\.server|flask\s+run)\b/,
  /(?<![a-z])(?:serve|server|start|dev|watch)(?![a-z])[\w.-]*\.(?:ps1|sh|py|[cm]?[jt]s)\b/i,
  /(?<![a-z])(?:app|index|wsgi|asgi)\.(?:[cm]?[jt]s|py)\b/i,
];

// Jobs that run to completion, so Claude is resumed when they end. Any one
// is enough, once the command matches nothing in LONG_RUNNING.
const FINITE_JOBS = [
  // It reads its own exit status, which only makes sense for a command that ends.
  /\$\?/,
  // Piped into `tail -15` (no -f), which prints nothing until its input ends.
  /\|\s*tail\s+(?:-n\s*)?-?\d+\b/,
  // A script run by its interpreter.
  /\b(?:pwsh|powershell)(?:\.exe)?\b[^|;&]*\s-f(?:ile)?\s/i,
  /\b(?:python3?|py|node|bash|sh|zsh|ruby|perl|tsx|ts-node|Rscript|deno\s+run|bun(?:\s+run)?)(?:\.exe)?\s+(?:-\S+\s+)*["']?[^\s|;&"']+\.(?:py|[cm]?[jt]s|sh|ps1|rb|pl|R)\b/i,
  /(?:^|[\s;&|(])["']?\.{1,2}\/[^\s|;&"']+\.(?:sh|py|ps1)\b/,
  // A test, lint, or build run.
  /\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?(?:test|lint|check|typecheck|build|e2e)(?!\w)/,
  /\bvitest\b[^|;&]*\s(?:--)?run\b/,
  /\b(?:pytest|tox|nox|mocha|jest|tsc|playwright\s+test|cargo\s+(?:build|test|check|clippy|xtask)|go\s+(?:build|test|vet)|dotnet\s+(?:build|test)|make|mvn|gradlew?)\b/,
];

/**
 * True when a background shell command waits for something or runs a job
 * that ends, rather than running until stopped (a dev server, a file watcher).
 *
 * @param {unknown} command The shell's command line.
 * @returns {boolean}
 */
export function waitsFor(command) {
  if (typeof command !== 'string') return false;
  if (WAIT_COMMANDS.some((re) => re.test(command))) return true;
  return FINITE_JOBS.some((re) => re.test(command)) && !LONG_RUNNING.some((re) => re.test(command));
}

// What glance calls the task types Claude Code lists in background_tasks.
const TASK_KINDS = { subagent: 'agent' };

/** How long a background item with no end signal is kept. */
function ttlOf(item) {
  return ACTIVE.has(item.kind) ? CONFIG.agentTtlMs : CONFIG.shellTtlMs;
}

/**
 * Background work that hasn't expired. Entries are { kind, at } for
 * 'agent' and 'shell' (and any other task type Claude Code lists), plus
 * { seen } once Claude Code has listed the item as running, and
 * { dueAt, prompt } for scheduled 'wakeup' and 'cron' runs (and
 * { cron, recurring } for cron). State files written before shells were
 * tracked hold an 'agents' map of id to start time.
 */
function liveBackground(prev, now) {
  const live = {};
  const entries = Object.entries(prev.background || {});
  for (const [id, at] of Object.entries(prev.agents || {})) entries.push([id, { kind: 'agent', at }]);
  for (const [id, item] of entries) {
    if (SCHEDULED.has(item.kind)) {
      // A run that never arrived was missed: a recurring job moves on, others end.
      const live_ = now > item.dueAt + allowanceMs(item) ? advance(item, now) : item;
      if (live_) live[id] = live_;
      continue;
    }
    if (now - item.at < ttlOf(item)) live[id] = item;
  }
  return live;
}

/**
 * Brings the tracked background work in line with the list Claude Code sends
 * on Stop and SubagentStop (input.background_tasks: everything still in
 * flight). Whatever the list no longer names has ended, whether or not its
 * end reached glance: a shell a subagent started sends no end signal at all.
 * Whatever it names that glance missed is added. Scheduled runs aren't in the
 * list, and a stopping subagent is still in it, so both are left alone.
 */
function reconcile(background, input, now) {
  const listed = new Map();
  for (const task of input.background_tasks) {
    if (task && task.id) listed.set(String(task.id), task);
  }
  for (const [id, item] of Object.entries(background)) {
    if (SCHEDULED.has(item.kind) || id === input.agent_id) continue;
    if (listed.has(id)) background[id] = { ...item, seen: now };
    else delete background[id];
  }
  for (const [id, task] of listed) {
    if (id === input.agent_id || background[id]) continue;
    const type = String(task.type || 'task').replace(/\s+/g, '-');
    background[id] = { kind: TASK_KINDS[type] || type, at: now, seen: now };
  }
}

/**
 * The next moment time alone could change the pane: a background item
 * expiring, a scheduled run counted as missed, or one coming within the hour
 * that holds the tint. No event arrives then, so the mod asks again (Tick).
 *
 * @param {{background?: object} | null} state The state just saved.
 * @param {number} now Epoch milliseconds.
 * @returns {number | null} Epoch milliseconds, or null with nothing to wait for.
 */
export function recheckAt(state, now) {
  let at = Infinity;
  for (const item of Object.values(state?.background || {})) {
    if (!SCHEDULED.has(item.kind)) {
      at = Math.min(at, item.at + ttlOf(item));
      continue;
    }
    at = Math.min(at, item.dueAt + allowanceMs(item));
    if (item.dueAt - now > SCHEDULE_HORIZON_MS) at = Math.min(at, item.dueAt - SCHEDULE_HORIZON_MS);
  }
  return Number.isFinite(at) ? at : null;
}

/** Rounds a span in milliseconds to whole minutes. */
const minutes = (ms) => Math.round(ms / 60000);

/** Formats a span as "42 min ago", for /glance-fix's diagnosis. */
function ago(ms) {
  const min = minutes(ms);
  return min < 1 ? 'under a minute ago' : `${min} min ago`;
}

/**
 * Diagnoses what held the pane before /glance-fix reset it, returning a
 * verdict, whether it looks like a glance bug (suspect, which makes the
 * command suggest /glance-report), and the cause in plain words. Pure; `prev`
 * is the state before the reset and `input.live_agents` the agents the engine
 * still lists as running.
 */
export function diagnoseReset(prev, input, now) {
  const live = new Set(Array.isArray(input.live_agents) ? input.live_agents.map(String) : []);
  const before = liveBackground(prev, now);
  const lost = [];
  const stale = [];
  const listed = [];
  let running = 0;
  for (const [id, item] of Object.entries(before)) {
    if (item.kind === 'agent') {
      if (live.has(id)) running++;
      else lost.push(id);
    } else if (SCHEDULED.has(item.kind)) {
      const due = minutes(item.dueAt - now);
      stale.push(`${item.kind} ${id} (${due >= 0 ? `due in ${due} min` : `due ${-due} min ago`})`);
    } else if (item.seen) {
      listed.push(`${item.kind} ${id} (started ${ago(now - item.at)}, listed as running ${ago(now - item.seen)})`);
    } else {
      stale.push(`${item.kind} ${id} (started ${ago(now - item.at)})`);
    }
  }
  const last = prev.updatedAt ? `, set ${ago(now - prev.updatedAt)}` : '';
  if (prev.state === ATTENTION) {
    return {
      verdict: 'already-needs-you',
      suspect: true,
      cause: `glance already had this pane as needs you (${prev.reason}${last}). If it looked tinted, the color didn't reach the terminal: run /glance-check.`,
    };
  }
  if (lost.length) {
    return {
      verdict: 'missed-agent-end',
      suspect: true,
      cause: `glance was waiting on ${lost.length} subagent(s) that Claude Code no longer lists as running (${lost.join(', ')}), so it missed their end.`,
    };
  }
  if (stale.length) {
    return {
      verdict: 'stale-background',
      suspect: false,
      cause: `glance was keeping the tint for background work it never heard finish: ${stale.join(', ')}. A shell left running, such as a dev server, holds the purple standby tint for up to an hour.`,
    };
  }
  if (listed.length) {
    return {
      verdict: 'background-running',
      suspect: false,
      cause: `Claude Code listed this background work as still running when Claude last stopped, so the tint was right: ${listed.join(', ')}. glance has stopped counting it.`,
    };
  }
  if (running) {
    return {
      verdict: 'agents-running',
      suspect: false,
      cause: `${running} subagent(s) are still running, so the tint was right. glance kept them.`,
    };
  }
  return {
    verdict: 'missed-end',
    suspect: true,
    cause: `Nothing was running, but glance still had the pane working (${prev.reason}${last}). If Claude had finished, glance missed the end of its turn.`,
  };
}

/**
 * Describes the background items one event added and removed, for the log line.
 *
 * @param {object | undefined} before The background map before the event.
 * @param {object | null | undefined} after The background map after it.
 * @returns {string} For example ` (+shell b1, -agent a2)`, or an empty string when nothing changed.
 */
export function backgroundChanges(before, after) {
  const was = before || {};
  const now = after || {};
  const kind = (item) => item?.kind || 'agent';
  const added = Object.keys(now).filter((id) => !(id in was)).map((id) => `+${kind(now[id])} ${id}`);
  const removed = Object.keys(was).filter((id) => !(id in now)).map((id) => `-${kind(was[id])} ${id}`);
  const changes = [...added, ...removed];
  return changes.length ? ` (${changes.join(', ')})` : '';
}

/** True when background work that is Claude working (a subagent, a scheduled run due soon) is live. */
function holdsWorking(background, now) {
  return Object.values(background).some((item) => (SCHEDULED.has(item.kind) ? scheduleHoldsTint(item, now) : ACTIVE.has(item.kind)));
}

/**
 * True when a live shell or monitor is one Claude started to wait on (a CI
 * watch, a poll), so it will resume Claude when it ends. One glance only
 * learned of from background_tasks, or one that runs until stopped, doesn't count.
 */
function holdsStandby(background) {
  return Object.values(background).some((item) => !SCHEDULED.has(item.kind) && !ACTIVE.has(item.kind) && item.waits === true);
}

/** Records or clears scheduled runs from the tools that manage them. */
function trackSchedules(background, input, now) {
  const ti = input.tool_input || {};
  const tr = input.tool_response || {};
  const prompt = String(ti.prompt || '').trim().slice(0, PROMPT_KEEP);
  if (input.tool_name === 'ScheduleWakeup') {
    delete background.wakeup;
    if (!ti.stop && Number(tr.scheduledFor)) {
      background.wakeup = { kind: 'wakeup', at: now, dueAt: Number(tr.scheduledFor), prompt };
    }
  } else if (input.tool_name === 'CronCreate' && tr.id && Number(tr.nextFireAt)) {
    background[`cron:${tr.id}`] = {
      kind: 'cron',
      at: now,
      dueAt: Number(tr.nextFireAt),
      cron: String(ti.cron || tr.humanSchedule || ''),
      recurring: tr.recurring !== false && ti.recurring !== false,
      prompt,
      // Added by apply() from paint.exe --utc-offset; see nextCronMatch.
      offsetMin: Number.isFinite(input.utc_offset_min) ? input.utc_offset_min : undefined,
    };
  } else if (input.tool_name === 'CronDelete' && ti.id) {
    delete background[`cron:${ti.id}`];
  }
}

/**
 * Decides the next pane state from the previous state and one hook event.
 * Pure: no I/O, so every rule is covered by glance.test.mjs.
 *
 * While the engine says a prompt is waiting on you (SessionState), the pane is
 * on needs you whatever else happens: a turn can go on running tools under an
 * open dialog, such as a message from another session held for your approval.
 * `under` keeps what the pane would show without the prompt, and events go on
 * updating it, so the pane is right again the moment you answer.
 *
 * @param {{state: string, reason: string, background: object, updatedAt?: number,
 *   under?: {state: string, reason: string}}} prev
 * @param {object} input The hook's stdin JSON, or a TitleIdle event from paint.exe --watch.
 * @param {number} now Epoch milliseconds.
 * @returns {{state: string, reason: string, background: object,
 *   under?: {state: string, reason: string}} | null}
 *   The next state, or null when the session ends.
 */
export function decide(prev, input, now) {
  const { under, ...shown } = prev;
  const event = input.hook_event_name;
  const wait = ({ state, reason, background }) => ({ state: ATTENTION, reason: 'waiting', background, under: { state, reason } });
  const beneath = under ? { ...shown, ...under } : shown;

  if (event === 'SessionState') {
    const current = { state: beneath.state, reason: beneath.reason, background: liveBackground(prev, now) };
    if (input.status === 'waiting') return wait(current);
    if (under && input.status === 'busy' && ASKED.has(under.reason)) return { ...current, state: WORKING, reason: 'answered' };
    return current;
  }
  if (!under) return decideEvent(shown, input, now);

  // A fresh process has no dialog open, and /glance-fix clears everything.
  if ((event === 'SessionStart' && input.source !== 'compact') || event === 'GlanceReset') return decideEvent(beneath, input, now);
  // The notification for the prompt that's already showing comes seconds late.
  if (event === 'Notification' && input.notification_type !== 'idle_prompt') return wait({ ...beneath, background: liveBackground(prev, now) });
  const next = decideEvent(beneath, input, now);
  return next && wait(next);
}

/** Decides the state one event leads to, leaving aside whether a prompt is waiting on you. */
function decideEvent(prev, input, now) {
  const event = input.hook_event_name;
  const fromMain = !input.agent_id;
  const background = liveBackground(prev, now);
  if (Array.isArray(input.background_tasks)) reconcile(background, input, now);
  const next = (state, reason) => ({ state, reason, background });
  const same = () => next(prev.state, prev.reason);
  const busy = () => holdsWorking(background, now);
  // Where the pane rests once Claude's own turn is over: working while a
  // subagent or a scheduled run holds it, standby while only a shell does,
  // and otherwise needs you, for the reason given.
  const rest = (reason) => {
    if (busy()) return next(WORKING, BACKGROUND_RUNNING);
    return holdsStandby(background) ? next(STANDBY, SHELL_RUNNING) : next(ATTENTION, reason);
  };
  // A manual /compact ends waiting on you. An automatic one runs inside a
  // turn, which goes on and ends with its own Stop. PostCompact and the
  // SessionStart (compact) after it both land here; the first one clears it.
  const compactDone = () => (prev.reason === COMPACT_MANUAL ? rest('compact-done') : same());

  switch (event) {
    case 'SessionStart':
      // A new or resumed process has no background work from before.
      // Compaction keeps the process and its background work.
      if (input.source === 'compact') return compactDone();
      return { state: ATTENTION, reason: 'session-start', background: {} };

    case 'PreCompact':
      // /compact runs no turn (no UserPromptSubmit, no tools), so without this
      // the pane shows needs-you for the minute or two compaction takes.
      if (!fromMain) return same();
      return next(WORKING, input.trigger === 'manual' ? COMPACT_MANUAL : 'compact');

    case 'PostCompact':
      return compactDone();

    case 'SessionEnd':
      return null;

    case 'UserPromptSubmit':
      // Killed agents send no SubagentStop and shells send no hook at all, so
      // their end arrives as a task notification in a prompt. The exception is
      // a shell stopped with TaskStop, handled on that tool's PostToolUse.
      for (const id of endedTaskIds(input.prompt)) delete background[id];
      // A scheduled run firing arrives as its own prompt.
      for (const [id, item] of Object.entries(background)) {
        if (!SCHEDULED.has(item.kind) || !promptMatches(item, input.prompt)) continue;
        const moved = advance(item, now);
        if (moved) background[id] = moved;
        else delete background[id];
      }
      return next(WORKING, 'prompt');

    case 'PreToolUse':
      if (!fromMain) return same();
      if (ASKING_TOOLS.has(input.tool_name)) return next(ATTENTION, 'asking');
      return next(WORKING, 'tool');

    case 'PostToolUse':
    case 'PostToolUseFailure':
    case 'ElicitationResult': {
      const shellId = input.tool_response?.backgroundTaskId;
      if (shellId) background[shellId] = { kind: 'shell', at: now, waits: waitsFor(input.tool_input?.command) };
      // A monitor Claude starts waits for events that resume it, unless it's
      // persistent (one that runs for the whole session, like a log tail).
      const monitorId = input.tool_name === 'Monitor' && event === 'PostToolUse' ? input.tool_response?.taskId : undefined;
      if (monitorId) background[monitorId] = { kind: 'monitor', at: now, waits: input.tool_response.persistent !== true };
      // A shell stopped with TaskStop gets no task notification, so its
      // PostToolUse is the only sign it ended. A failed stop keeps it.
      if (event === 'PostToolUse' && STOP_TOOLS.has(input.tool_name)) {
        const stopped = input.tool_response?.task_id || input.tool_input?.task_id || input.tool_input?.shell_id;
        if (stopped) delete background[stopped];
      }
      if (fromMain && event === 'PostToolUse') trackSchedules(background, input, now);
      // A subagent's tool finishing only clears attention that subagent caused,
      // never a question the main thread is waiting on.
      if (fromMain || prev.reason === 'subagent-permission') return next(WORKING, 'tool-done');
      return same();
    }

    case 'PermissionRequest':
      return next(ATTENTION, fromMain ? 'permission' : 'subagent-permission');

    case 'Elicitation':
      return next(ATTENTION, 'elicitation');

    case 'Notification':
      if (!ATTENTION_NOTIFICATIONS.has(input.notification_type)) return same();
      // Idle while background work runs is not "needs you".
      if (input.notification_type === 'idle_prompt') return rest('idle_prompt');
      return next(ATTENTION, input.notification_type);

    case 'SubagentStart':
      if (input.agent_id) background[input.agent_id] = { kind: 'agent', at: now };
      return same();

    case 'SubagentStop':
      if (input.agent_id) delete background[input.agent_id];
      return same();

    case 'Stop':
      if (!fromMain) return same();
      return rest('stop');

    case 'StopFailure':
      return next(ATTENTION, 'stop-failure');

    case 'TurnAborted':
      // From the glance mod (hooks/register.tsx): you pressed Esc. No settings
      // hook fires for that, so without the mod this case is TitleIdle's job.
      return rest('aborted');

    case 'Tick': {
      // From the mod, at the moment recheckAt() named: background work may
      // have expired, or a scheduled run come within the hour, with no event
      // to say so. Only a pane resting on background work can lose its tint,
      // and only a finished one (never a question, never one /glance-fix
      // reset) can gain it, from a scheduled run alone.
      if (prev.reason === BACKGROUND_RUNNING || prev.state === STANDBY) return rest('expired');
      const due = Object.values(background).some((item) => SCHEDULED.has(item.kind) && scheduleHoldsTint(item, now));
      if (prev.state === ATTENTION && SETTLED.has(prev.reason) && prev.reason !== 'reset' && due) return next(WORKING, BACKGROUND_RUNNING);
      return same();
    }

    case 'GlanceReset': {
      // From the mod's /glance-fix: the pane shows working but you can see it
      // isn't. Keep only agents the engine still lists as running
      // (input.live_agents). Shells and scheduled runs can't be checked from
      // here, so they go: a stale one is what holds a stuck tint, and dropping a
      // live one errs toward needs-you.
      const live = new Set(Array.isArray(input.live_agents) ? input.live_agents.map(String) : []);
      const kept = {};
      for (const [id, item] of Object.entries(background)) {
        if (item.kind === 'agent' && live.has(id)) kept[id] = item;
      }
      return { state: ATTENTION, reason: 'reset', background: kept };
    }

    case 'UiWorking':
      // From the mod: the engine has been working for a moment (isWorking).
      // This is how bash mode (! command) shows working: it sends no prompt or
      // tool hook. Only a pane that's idle because something finished turns
      // working; one waiting on a question or a prompt stays as it is.
      if (prev.state === WORKING || !SETTLED.has(prev.reason)) return same();
      return next(WORKING, 'ui-working');

    case 'TitleIdle':
    case 'UiIdle': {
      // TitleIdle comes from paint.exe --watch (the pane title shows Claude
      // idle); UiIdle from the mod (the engine's isWorking went false). Either
      // catches an end no hook reports: an Esc, or a /compact cancelled with Esc,
      // which sends no PostCompact. It only ever clears the tint, and only when
      // Claude has looked idle for a while with no hook since.
      if (prev.state !== WORKING || busy()) return same();
      const quietSince = Math.max(Number(input.idle_since) || now, prev.updatedAt || 0);
      if (now - quietSince < CONFIG.titleIdleConfirmMs) return same();
      return rest(event === 'UiIdle' ? 'ui-idle' : 'title-idle');
    }

    default:
      return same();
  }
}

// Terminals glance knows, in the order detectTerminal() tries them, and how
// sure that the color codes (OSC 11 to set, OSC 111 to reset) work there:
// 'confirmed' means seen working with glance, 'expected' means the terminal
// documents both codes but nobody has confirmed glance with it yet.
// Multiplexers and editor terminals come first: they inherit the variables of
// the window they were started from (WT_SESSION, TERM_PROGRAM), and they decide
// whether the code gets through.
const TERMINALS = [
  ['tmux', (e) => e.TMUX, 'unknown'],
  ['GNU screen', (e) => e.STY, 'unknown'],
  ['VS Code', (e) => e.TERM_PROGRAM === 'vscode', 'expected'],
  ['JetBrains', (e) => /JetBrains/i.test(e.TERMINAL_EMULATOR || ''), 'unknown'],
  ['Windows Terminal', (e) => e.WT_SESSION, 'confirmed'],
  ['iTerm2', (e) => e.TERM_PROGRAM === 'iTerm.app', 'expected'],
  ['macOS Terminal', (e) => e.TERM_PROGRAM === 'Apple_Terminal', 'unknown'],
  ['WezTerm', (e) => e.TERM_PROGRAM === 'WezTerm', 'expected'],
  ['Ghostty', (e) => e.TERM_PROGRAM === 'ghostty', 'expected'],
  ['kitty', (e) => e.KITTY_WINDOW_ID || e.TERM === 'xterm-kitty', 'expected'],
  ['Alacritty', (e) => e.ALACRITTY_WINDOW_ID || e.ALACRITTY_SOCKET, 'expected'],
  ['Konsole', (e) => e.KONSOLE_VERSION, 'expected'],
  ['mintty (Git Bash window)', (e) => e.TERM_PROGRAM === 'mintty', 'unknown'],
  ['ConEmu', (e) => e.ConEmuPID, 'unknown'],
  ['GNOME Terminal or another VTE terminal', (e) => e.VTE_VERSION, 'expected'],
];

/**
 * Names the terminal from the environment Claude Code (and so each hook)
 * inherits from it. Pure, for the tests.
 *
 * On Windows, when no variable names the terminal, the console's host decides.
 * Windows Terminal sets WT_SESSION only for the tabs it starts itself; a session
 * it receives as the default terminal (from a launcher, shortcut, or script) has
 * no variable at all, but its console window is a PseudoConsoleWindow owned by
 * WindowsTerminal.exe.
 *
 * @param {Record<string, string | undefined>} env For example process.env.
 * @param {string} [platform] process.platform, or another for the tests.
 * @param {{windowClass: string, owner: string} | null} [host] The console
 *   window's class and its owner process (no .exe), from paint.exe --host.
 * @returns {{name: string, support: string}} support is 'confirmed',
 *   'expected', or 'unknown'.
 */
export function detectTerminal(env, platform = process.platform, host = null) {
  for (const [name, test, support] of TERMINALS) if (test(env)) return { name, support };
  if (platform === 'win32' && !env.TERM_PROGRAM) {
    if (host && host.owner.toLowerCase() === 'windowsterminal') return { name: 'Windows Terminal', support: 'confirmed' };
    if (host && host.windowClass === 'PseudoConsoleWindow') return { name: `${host.owner} (pseudo console)`, support: 'unknown' };
    return { name: 'Windows console (conhost)', support: 'unknown' };
  }
  return { name: env.TERM_PROGRAM || env.TERM || 'unknown', support: 'unknown' };
}

/**
 * Reads what paint.exe --host answered. Pure, for the tests.
 *
 * @param {{status?: number | null, stdout?: string, error?: {code?: string, message?: string}}} r
 *   spawnSync's result.
 * @returns {{host: {windowClass: string, owner: string} | null, note: string}}
 *   The host, or null when there is none or the probe failed, and the note for
 *   the check's log line.
 */
export function hostFromProbe(r) {
  if (r.error) {
    const why = r.error.code === 'ETIMEDOUT' ? 'timeout' : r.error.code || r.error.message;
    return { host: null, note: `host-probe-failed:${why}` };
  }
  if (r.status !== 0) return { host: null, note: `host-probe-failed:${PAINT_ERRORS[r.status] || r.status}` };
  const out = String(r.stdout || '').trim();
  // The console has no window: an answer, not a failure.
  if (out === 'none -') return { host: null, note: 'host:none' };
  const words = out.split(' ');
  if (words.length !== 2 || !words[0] || !words[1]) return { host: null, note: 'host-probe-failed:unparsed' };
  return { host: { windowClass: words[0], owner: words[1] }, note: `host:${out}` };
}

/**
 * Asks paint.exe which window hosts Claude's console. Windows only, and only
 * for /glance-check: it costs a process start, so no ordinary hook runs it.
 */
function probeHost() {
  if (process.platform !== 'win32') return { host: null, note: '' };
  // Tests set GLANCE_NO_PAINT; skipping keeps their report the same in or out of a Claude pane.
  if (process.env.GLANCE_NO_PAINT) return { host: null, note: 'host-probe-skipped:disabled' };
  const args = process.env.GLANCE_CLAUDE_PID ? ['--host', process.env.GLANCE_CLAUDE_PID] : ['--host'];
  return hostFromProbe(spawnSync(PAINT_EXE, args, { encoding: 'utf8', timeout: 2000, windowsHide: true }));
}

/**
 * Reads the colors file into CONFIG. A missing file means the defaults; a bad
 * one, or a bad value in it, is logged and that color keeps its default.
 *
 * @returns {Record<string, string>} The colors the file sets.
 */
function loadColors() {
  let text;
  try {
    text = fs.readFileSync(CONFIG.colorsFile, 'utf8');
  } catch (err) {
    if (err.code !== 'ENOENT') log(`${new Date().toISOString()} colors-unreadable ${CONFIG.colorsFile} ${err.code || err.message}`);
    return {};
  }
  const { colors, problems } = parseColors(text);
  Object.assign(CONFIG, colors);
  if (problems.length) log(`${new Date().toISOString()} colors-ignored ${CONFIG.colorsFile}: ${problems.join('; ')}`);
  return colors;
}

/** Saves the colors file, or removes it when every color is back to its default. */
function saveColors(colors) {
  if (!Object.keys(colors).length) {
    fs.rmSync(CONFIG.colorsFile, { force: true });
    return;
  }
  fs.mkdirSync(path.dirname(CONFIG.colorsFile), { recursive: true });
  // Written whole, then renamed, so a hook that reads it meanwhile never sees half a file.
  const tmp = `${CONFIG.colorsFile}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(colors, null, 2) + '\n');
  fs.renameSync(tmp, CONFIG.colorsFile);
}

/**
 * Reads the state for /glance-check and /glance-color, which save nothing and
 * so leave an unreadable file as it is.
 *
 * @param {string} stateFile
 * @param {string} lockNote What withLock() said about the lock.
 * @returns {{state: object, note: string}} The state (blank when unreadable),
 *   and the lock and read markers for the log line.
 */
function readForReport(stateFile, lockNote) {
  const { unreadable, ...state } = readState(stateFile);
  const note = [lockNote, unreadable && `state-unreadable:${unreadable}`].filter(Boolean).join(' ');
  return { state, note };
}

/**
 * /glance-color: shows the colors, or changes one and repaints this pane in
 * it. Other sessions read the file at their next event. Changes no state.
 */
function color(input, stateFile, saved) {
  const req = colorRequest(input.args);
  const report = { file: CONFIG.colorsFile, defaults: DEFAULT_COLORS };
  let custom = { ...saved };
  if (req.error) report.error = req.error;
  else if (req.action !== 'show') {
    const next = { ...saved };
    if (req.action === 'set') next[req.key] = req.color;
    else for (const key of req.keys) delete next[key];
    try {
      saveColors(next);
      custom = next;
      Object.assign(CONFIG, DEFAULT_COLORS, next);
      report.changed = req;
    } catch (err) {
      report.error = `couldn't save ${CONFIG.colorsFile} (${err.code || err.message})`;
    }
  }
  report.colors = { workingColor: CONFIG.workingColor, standbyColor: CONFIG.standbyColor };
  report.custom = Object.keys(custom);
  let state = emptyState();
  let note = '';
  withLock(stateFile + '.lock', (lockNote) => {
    ({ note, state } = readForReport(stateFile, lockNote));
    if (report.changed) report.paint = paint(osc(state.state));
  });
  const what = report.error ? 'error' : report.changed ? report.changed.action : 'show';
  log(
    `${new Date().toISOString()} ${String(input.session_id || '').slice(0, 8)} main GlanceColor ${what} ` +
      `working:${CONFIG.workingColor} standby:${CONFIG.standbyColor}${note ? ' ' + note : ''}${report.paint ? ' ' + report.paint : ''}`,
  );
  // The state line first, as apply() prints it, so the mod's band takes the new color.
  if (input.glance_via === 'mod') process.stdout.write(stateLine(state, Date.now()) + '\n');
  process.stdout.write(JSON.stringify(report) + '\n');
}

/**
 * /glance-check: shows the working color for a moment, puts the pane back as
 * glance has it, and prints what it found for the person to compare with what
 * they saw. Changes no state.
 */
function check(input, stateFile) {
  const flash = paint(osc(WORKING));
  sleep(CONFIG.checkFlashMs);
  let restore = '';
  let state = emptyState();
  let note = '';
  withLock(stateFile + '.lock', (lockNote) => {
    ({ note, state } = readForReport(stateFile, lockNote));
    restore = paint(osc(state.state));
  });
  const probe = probeHost();
  const report = {
    version: glanceVersion(),
    platform: `${process.platform} ${process.arch}`,
    node: process.version,
    surface: input.surface || 'unknown',
    terminal: detectTerminal(process.env, process.platform, probe.host),
    host: probe.host ? `${probe.host.windowClass} ${probe.host.owner}` : null,
    painter: process.platform === 'win32' ? 'paint.exe' : 'tty',
    flash,
    restore,
    flash_ms: CONFIG.checkFlashMs,
    state: `${state.state} [${state.reason}]`,
    background: Object.keys(liveBackground(state, Date.now())).length,
  };
  log(
    `${new Date().toISOString()} ${String(input.session_id || '').slice(0, 8)} main GlanceCheck -> ${report.state}` +
      `${note ? ' ' + note : ''} flash:${flash} restore:${restore} terminal:${report.terminal.name}${probe.note ? ' ' + probe.note : ''}`,
  );
  // The state line first, as apply() prints it, so the mod's band stays current.
  if (input.glance_via === 'mod') process.stdout.write(stateLine(state, Date.now()) + '\n');
  process.stdout.write(JSON.stringify(report) + '\n');
}

/** The OSC body for a state, without the ESC ] prefix and BEL terminator. */
export function osc(state) {
  const color = state === WORKING ? CONFIG.workingColor : state === STANDBY ? CONFIG.standbyColor : CONFIG.attentionColor;
  return color ? `11;${color}` : '111';
}

/**
 * The line the mod reads first for every event it sends: the state and the
 * color its desktop band draws in, plus how long until the mod should send a
 * Tick, when background work could change the pane with no event.
 *
 * @param {{state: string, background?: object} | null} state The state just saved; null once the session has ended.
 * @param {number} now Epoch milliseconds.
 * @returns {string} One line of JSON.
 */
export function stateLine(state, now) {
  const name = state ? state.state : ATTENTION;
  const line = { state: name, color: name === STANDBY ? CONFIG.standbyColor : CONFIG.workingColor };
  const at = recheckAt(state, now);
  if (at !== null) line.recheck_in_ms = Math.max(CONFIG.recheckMinMs, at - now);
  return JSON.stringify(line);
}

const PAINT_EXE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'paint.exe');
const PAINT_ERRORS = { 2: 'bad-args', 3: 'no-claude-ancestor', 4: 'attach-failed', 5: 'open-failed', 6: 'write-failed' };

/**
 * Paints the pane: paint.exe on Windows, the pane's terminal device on macOS
 * and Linux. Returns 'ok' or a reason for the log.
 */
function paint(body) {
  // Tests set GLANCE_NO_PAINT so they never repaint the pane they run in.
  if (process.env.GLANCE_NO_PAINT) return 'paint-skipped:disabled';
  if (process.platform === 'win32') return paintConsole(body);
  if (process.platform === 'darwin' || process.platform === 'linux') return paintTty(body);
  return `paint-skipped:${process.platform}`;
}

/**
 * Finds the terminal device of the nearest ancestor of `pid` that has one, from
 * `ps -A -o pid=,ppid=,tty=` output. Claude Code holds the pane's terminal even
 * when a hook it starts has none of its own. Pure, for the tests.
 *
 * @param {string} psOutput Lines of "pid ppid tty"; tty is '??' or '?' for none.
 * @param {number} pid The process to start from (its own tty is not checked).
 * @returns {string | null} For example '/dev/ttys003' or '/dev/pts/2'.
 */
export function ancestorTtyFrom(psOutput, pid) {
  const procs = new Map();
  for (const line of String(psOutput).split('\n')) {
    const [p, pp, tty] = line.trim().split(/\s+/);
    if (p && pp) procs.set(Number(p), { ppid: Number(pp), tty });
  }
  const seen = new Set([pid]);
  let cur = procs.get(pid)?.ppid;
  for (let depth = 0; cur && !seen.has(cur) && depth < 16; depth++) {
    seen.add(cur);
    const proc = procs.get(cur);
    if (!proc) return null;
    if (proc.tty && !/^\?+$/.test(proc.tty) && proc.tty !== '-') return `/dev/${proc.tty}`;
    cur = proc.ppid;
  }
  return null;
}

/**
 * macOS and Linux: writes ESC ] <body> BEL to the pane's terminal device. A
 * hook that shares Claude's controlling terminal reaches it as /dev/tty;
 * otherwise the nearest ancestor with a terminal (Claude) names the device.
 */
function paintTty(body) {
  const seq = `\x1b]${body}\x07`;
  const write = (dev) => {
    const fd = fs.openSync(dev, 'w');
    try {
      fs.writeSync(fd, seq);
    } finally {
      fs.closeSync(fd);
    }
  };
  let first;
  try {
    write('/dev/tty');
    return 'ok';
  } catch (err) {
    first = err.code || err.message;
  }
  // Only runs ps (about 20 ms) when the hook has no terminal of its own.
  const ps = spawnSync('ps', ['-A', '-o', 'pid=,ppid=,tty='], { encoding: 'utf8', timeout: 2000 });
  const dev = ps.status === 0 ? ancestorTtyFrom(ps.stdout, process.pid) : null;
  if (!dev) return `paint-failed:tty-${first},no-ancestor-tty`;
  try {
    write(dev);
    return 'ok';
  } catch (err) {
    return `paint-failed:tty-${first},${dev}-${err.code || err.message}`;
  }
}

/**
 * Windows. Claude Code starts hooks with their own hidden console, so writing
 * to this process's console reaches nothing; paint.exe attaches to the
 * claude.exe ancestor's console (the visible pane) instead. See paint.cs.
 */
function paintConsole(body) {
  // The watcher runs glance.mjs outside Claude's process tree, so it passes the pid.
  const args = process.env.GLANCE_CLAUDE_PID ? [body, process.env.GLANCE_CLAUDE_PID] : [body];
  const r = spawnSync(PAINT_EXE, args, { stdio: 'ignore', timeout: 2000, windowsHide: true });
  if (r.error) return `paint-failed:${r.error.code || r.error.message}`;
  if (r.status !== 0) return `paint-failed:${PAINT_ERRORS[r.status] || r.status}`;
  return 'ok';
}

/**
 * Starts this session's title watcher (paint.exe --watch) unless one is running.
 * Hooks can't see an Esc interrupt; the watcher sees it in the pane title.
 * Returns a short status for the log, or '' when nothing was done.
 */
function ensureWatcher(input, stateFile) {
  if (!CONFIG.titleWatcher || process.platform !== 'win32') return '';
  if (['TitleIdle', 'UiIdle', 'UiWorking', 'TurnAborted', 'GlanceReset', 'Tick', 'SessionEnd'].includes(input.hook_event_name)) return '';
  const watchFile = stateFile.replace(/\.json$/, '.watch');
  try {
    process.kill(Number(fs.readFileSync(watchFile, 'utf8')), 0);
    return '';
  } catch {
    // No watcher yet, or it exited.
  }
  const found = spawnSync(PAINT_EXE, ['--pid'], { encoding: 'utf8', timeout: 2000, windowsHide: true });
  const claudePid = Number(found.stdout);
  if (found.status !== 0 || !claudePid) return 'watch-failed:no-claude-pid';
  const self = fileURLToPath(import.meta.url);
  const child = spawn(PAINT_EXE, ['--watch', String(claudePid), String(input.session_id), stateFile, process.execPath, self], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
  });
  child.unref();
  fs.writeFileSync(watchFile, String(child.pid));
  return `watch-started:${child.pid}`;
}

function safeId(id) {
  return String(id || 'unknown').replace(/[^A-Za-z0-9_-]/g, '_');
}

// A read or rename of a session's state file that fails gets this many tries,
// this far apart, before glance gives up on it: another process (an antivirus
// scan, a reader on Windows) usually lets go of the file within that time.
const STATE_TRIES = 5;
const STATE_RETRY_MS = 20;

/**
 * Reads a session's state file. A missing file is a new session's blank
 * state. Any other failure is retried, and when every try fails, the blank
 * state comes back with `unreadable` set to why, so the caller knows not to
 * save over a file that may still hold the real state.
 *
 * @param {string} file The state file's path.
 * @param {{readFileSync: (file: string, encoding: 'utf8') => string}} [io] The
 *   fs functions it uses; the tests pass a stand-in.
 * @returns {object} The state, or the blank state with `unreadable` set to the
 *   error code ('parse' when the file doesn't hold a JSON object).
 */
export function readState(file, io = fs) {
  let code;
  for (let tries = 1; ; tries++) {
    try {
      const saved = JSON.parse(io.readFileSync(file, 'utf8'));
      if (saved && typeof saved === 'object' && !Array.isArray(saved)) return { ...emptyState(), ...saved };
      code = 'parse';
    } catch (err) {
      if (err.code === 'ENOENT') return emptyState();
      code = err instanceof SyntaxError ? 'parse' : err.code || err.message;
    }
    if (tries === STATE_TRIES) return { ...emptyState(), unreadable: code };
    sleep(STATE_RETRY_MS);
  }
}

/**
 * Saves a session's state file whole: written to a temp file, then renamed
 * over it, so a hook that reads it meanwhile never sees half a file.
 *
 * @param {string} file The state file's path.
 * @param {object} data The state to save.
 * @param {{writeFileSync: Function, renameSync: Function, rmSync: Function}} [io]
 *   The fs functions it uses; the tests pass a stand-in.
 * @returns {string} '' once saved, or `state-write-failed:<code>` for the log.
 */
export function saveState(file, data, io = fs) {
  const tmp = `${file}.${process.pid}.tmp`;
  let code;
  try {
    io.writeFileSync(tmp, JSON.stringify(data));
    for (let tries = 1; ; tries++) {
      try {
        io.renameSync(tmp, file);
        return '';
      } catch (err) {
        code = err.code || err.message;
      }
      if (tries === STATE_TRIES) break;
      sleep(STATE_RETRY_MS);
    }
  } catch (err) {
    code = err.code || err.message;
  }
  try {
    io.rmSync(tmp, { force: true });
  } catch {
    // SessionStart prunes a temp file left behind once it's a week old.
  }
  return `state-write-failed:${code}`;
}

/**
 * Moves a state file that holds no JSON object aside, to `<file>.bad`
 * (replacing an older one), so the session can save again.
 *
 * @returns {string} The log marker: `state-unreadable:parse` and how the move went.
 */
function moveAside(file) {
  try {
    fs.renameSync(file, `${file}.bad`);
    return 'state-unreadable:parse moved-aside';
  } catch (err) {
    return `state-unreadable:parse move-failed:${err.code || err.message}`;
  }
}

/** The installed glance version from the plugin manifest, or 'unknown'. */
function glanceVersion() {
  try {
    const manifest = path.join(path.dirname(fileURLToPath(import.meta.url)), '.claude-plugin', 'plugin.json');
    return JSON.parse(fs.readFileSync(manifest, 'utf8')).version;
  } catch {
    return 'unknown';
  }
}

/**
 * Reads the last `max` log lines for one session (its id's first 8
 * characters), from events.log and the file it last rotated out, so a
 * rotation just before /glance-fix doesn't empty the snapshot. A missing log
 * is just empty; any other read failure comes back as `error`, so the
 * snapshot can say why its log is short.
 */
function sessionLog(sid, max) {
  const lines = [];
  let error;
  for (const name of ['events.log.1', 'events.log']) {
    try {
      lines.push(...fs.readFileSync(path.join(CONFIG.stateDir, name), 'utf8').split('\n'));
    } catch (err) {
      if (err.code !== 'ENOENT') error = err.code || err.message;
    }
  }
  const recent = { lines: lines.filter((l) => l.split(' ')[1] === sid).slice(-max) };
  if (error) recent.error = error;
  return recent;
}

/**
 * Saves what /glance-fix found, for /glance-report and the report-issue skill:
 * the state before the reset, the diagnosis, versions, and this session's
 * recent log lines (no prompts). Returns the file's path, or '' if it failed.
 */
function saveSnapshot(input, prev, diagnosis, written, now) {
  const sid = String(input.session_id || '').slice(0, 8);
  const file = path.join(CONFIG.stateDir, `fix-${safeId(input.session_id)}.json`);
  const background = Object.entries(liveBackground(prev, now)).map(([id, item]) => ({
    id,
    kind: item.kind,
    ...(item.at ? { started_min_ago: minutes(now - item.at) } : {}),
    ...(item.seen ? { listed_running_min_ago: minutes(now - item.seen) } : {}),
    ...(item.dueAt ? { due_in_min: minutes(item.dueAt - now) } : {}),
  }));
  const snapshot = {
    at: new Date(now).toISOString(),
    glance: glanceVersion(),
    platform: `${process.platform} ${process.arch}`,
    node: process.version,
    session: sid,
    before: {
      state: prev.state,
      reason: prev.reason,
      set_min_ago: prev.updatedAt ? minutes(now - prev.updatedAt) : null,
      background,
    },
    live_agents: Array.isArray(input.live_agents) ? input.live_agents.length : 0,
    diagnosis,
    paint: written,
  };
  const recent = sessionLog(sid, 40);
  snapshot.log = recent.lines;
  if (recent.error) {
    // Usually unwritable too, so log() may drop this; the snapshot keeps it.
    snapshot.log_error = recent.error;
    log(`${snapshot.at} ${sid} glance-fix log-unreadable:${recent.error}`);
  }
  try {
    fs.writeFileSync(file, JSON.stringify(snapshot, null, 2));
    return file;
  } catch (err) {
    log(`${snapshot.at} ${sid} glance-fix snapshot-failed:${err.code || err.message}`);
    return '';
  }
}

function log(line) {
  const file = path.join(CONFIG.stateDir, 'events.log');
  try {
    if (fs.existsSync(file) && fs.statSync(file).size > CONFIG.logMaxBytes) {
      for (let n = CONFIG.logKeep - 1; n >= 1; n--) {
        if (fs.existsSync(`${file}.${n}`)) fs.renameSync(`${file}.${n}`, `${file}.${n + 1}`);
      }
      fs.renameSync(file, file + '.1');
    }
    fs.appendFileSync(file, line + '\n');
  } catch {
    // Logging must never break the hook.
  }
}

function main() {
  let raw = '';
  try {
    raw = fs.readFileSync(0, 'utf8');
  } catch (err) {
    log(`${new Date().toISOString()} input-unreadable ${err.code || err.message}`);
    return;
  }
  // paint.exe --watch writes stdin through .NET, which can prefix a UTF-8 byte-order mark.
  const BOM = String.fromCharCode(0xfeff);
  if (raw.startsWith(BOM)) raw = raw.slice(1);
  let input;
  try {
    input = JSON.parse(raw);
  } catch {
    const head = [...raw.slice(0, 12)].map((ch) => ch.charCodeAt(0).toString(16)).join(' ');
    log(`${new Date().toISOString()} input-unparsable (${raw.length} chars, starts ${head})`);
    return;
  }

  fs.mkdirSync(CONFIG.stateDir, { recursive: true });
  if (process.env.GLANCE_DEBUG || fs.existsSync(path.join(CONFIG.stateDir, 'debug'))) {
    fs.appendFileSync(path.join(CONFIG.stateDir, 'debug.jsonl'), raw.trim() + '\n');
  }
  const saved = loadColors();
  const stateFile = path.join(CONFIG.stateDir, safeId(input.session_id) + '.json');
  // /glance-check and /glance-color change no state; they take the lock only to repaint.
  if (input.hook_event_name === 'GlanceCheck') return check(input, stateFile);
  if (input.hook_event_name === 'GlanceColor') return color(input, stateFile, saved);
  // UiIdle arrives the moment the engine stops working. Wait out the confirm
  // window first, so decide() sees any hook that lands meanwhile (a new prompt,
  // the next tool) and leaves the tint alone.
  if (input.hook_event_name === 'UiIdle') sleep(CONFIG.titleIdleConfirmMs + 100);
  // Hooks for one session can run at the same moment (for example SubagentStart
  // and the Agent tool's PostToolUse), so read, decide, write, and paint under a
  // lock. That keeps the state file and the pane color in event order.
  withLock(stateFile + '.lock', (lockNote) => apply(input, stateFile, lockNote));
  if (input.hook_event_name === 'SessionStart') pruneOldStates();
}

// Sessions that crash never send SessionEnd; drop their state after a week,
// with any state file moved aside as unreadable and any temp file a failed
// save left behind. A file it can't remove is logged and skipped, so the rest
// still go; one another session's cleanup removed meanwhile is skipped quietly.
function pruneOldStates() {
  const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const failed = (err, what) => log(`${new Date().toISOString()} prune-failed:${err.code || err.message} ${what}`);
  let names;
  try {
    names = fs.readdirSync(CONFIG.stateDir);
  } catch (err) {
    failed(err, CONFIG.stateDir);
    return;
  }
  for (const name of names) {
    if (!/\.json(\.bad)?$|\.tmp$/.test(name)) continue;
    const file = path.join(CONFIG.stateDir, name);
    try {
      if (fs.statSync(file).mtimeMs < cutoff) fs.rmSync(file, { force: true });
    } catch (err) {
      if (err.code !== 'ENOENT') failed(err, name);
    }
  }
}

function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/**
 * Runs `fn` holding the session's lock, or without it after 2 seconds.
 *
 * @param {string} lockDir The lock, a directory beside the state file.
 * @param {(lockNote: string) => void} fn Gets what happened to the lock for
 *   its log line: '', or `lock-stale` (it broke a lock it judged abandoned)
 *   and `lock-timeout` (it gave up waiting and runs without the lock).
 */
function withLock(lockDir, fn) {
  const deadline = Date.now() + 2000;
  let held = false;
  let stale = false;
  let timedOut = false;
  for (;;) {
    try {
      fs.mkdirSync(lockDir);
      held = true;
      break;
    } catch {
      // A lock older than a few seconds belongs to a hook that died.
      try {
        if (Date.now() - fs.statSync(lockDir).mtimeMs > 3000) {
          fs.rmSync(lockDir, { recursive: true, force: true });
          stale = true;
        }
      } catch {
        // Gone already: its holder let it go.
      }
      if (Date.now() > deadline) {
        timedOut = true; // Paint anyway rather than drop the event.
        break;
      }
      sleep(10);
    }
  }
  try {
    fn([stale && 'lock-stale', timedOut && 'lock-timeout'].filter(Boolean).join(' '));
  } finally {
    // Only this hook's own lock: one that ran without it leaves the holder's alone.
    if (held) fs.rmSync(lockDir, { recursive: true, force: true });
  }
}

function apply(input, stateFile, lockNote) {
  const now = Date.now();
  if (input.hook_event_name === 'PostToolUse' && input.tool_name === 'CronCreate') {
    const r = spawnSync(PAINT_EXE, ['--utc-offset'], { encoding: 'utf8', timeout: 2000, windowsHide: true });
    if (r.status === 0 && /^-?\d+$/.test(r.stdout.trim())) input = { ...input, utc_offset_min: Number(r.stdout.trim()) };
  }
  const { unreadable, ...prev } = readState(stateFile);
  const notes = [lockNote];
  // A state file that couldn't be read may still hold the real state, so this
  // event paints from the blank state but leaves the file for the next one to
  // read. A corrupt file is moved aside instead, or the session could never
  // save again; /glance-fix saves regardless, since clearing is what it's for.
  let save = !unreadable || input.hook_event_name === 'GlanceReset';
  if (unreadable === 'parse') {
    const moved = moveAside(stateFile);
    notes.push(moved);
    save ||= moved.endsWith('moved-aside');
  } else if (unreadable) notes.push(`state-unreadable:${unreadable}`);
  const next = decide(prev, input, now);

  const detail = [input.tool_name, input.notification_type, input.status, input.waiting_for, input.source, input.agent_type, input.glance_via && `via:${input.glance_via}`]
    .filter(Boolean)
    .join(' ');
  const who = input.agent_id ? `agent:${String(input.agent_id).slice(0, 8)}` : 'main';
  const sid = String(input.session_id || '').slice(0, 8);

  const written = paint(osc(next ? next.state : ATTENTION));

  let watch = '';
  if (next) {
    if (save) notes.push(saveState(stateFile, { ...next, updatedAt: now }));
    try {
      watch = ensureWatcher(input, stateFile);
    } catch (err) {
      watch = `watch-failed:${err.code || err.message}`;
    }
  } else {
    fs.rmSync(stateFile, { force: true });
    fs.rmSync(stateFile.replace(/\.json$/, '.watch'), { force: true });
  }

  // The mod reads this to draw the desktop band (hooks/register.tsx). Settings
  // hooks and the watcher don't send glance_via, and their stdout stays empty.
  if (input.glance_via === 'mod') process.stdout.write(stateLine(next, now) + '\n');

  if (input.hook_event_name === 'GlanceReset') {
    // The mod prints this as the command's output.
    const before = liveBackground(prev, now);
    const dropped = Object.keys(before).filter((id) => !next.background[id]);
    const kept = Object.keys(next.background);
    const diagnosis = diagnoseReset(prev, input, now);
    process.stdout.write(
      JSON.stringify({
        was: `${prev.state} [${prev.reason}]`,
        dropped: dropped.map((id) => `${before[id].kind} ${id}`),
        kept: kept.map((id) => `agent ${id}`),
        paint: written,
        diagnosis,
        snapshot: saveSnapshot(input, prev, diagnosis, written, now),
      }) + '\n',
    );
  }

  const bgCount = next ? Object.keys(next.background).length : 0;
  const note = notes.filter(Boolean).join(' ');
  log(
    `${new Date(now).toISOString()} ${sid} ${who} ${input.hook_event_name}` +
      `${detail ? ` (${detail})` : ''} -> ${next ? next.state : 'reset'} [${next ? next.reason : 'session-end'}]` +
      // Against everything the last event saved, so an item that expired shows as removed.
      ` bg=${bgCount}${backgroundChanges(prev.background, next?.background)}` +
      `${note ? ' ' + note : ''} ${written}${watch ? ' ' + watch : ''}`,
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
