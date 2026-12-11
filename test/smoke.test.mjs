// Runs glance.mjs as a hook does (event JSON on stdin) against a throwaway
// home folder, so the state file, the log, and the painter's result are real.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const GLANCE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'glance.mjs');

function home() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'glance-smoke-'));
  return { dir, state: path.join(dir, '.claude', 'state', 'glance') };
}

function hook(dir, event) {
  const r = spawnSync(process.execPath, [GLANCE], {
    input: JSON.stringify(event),
    encoding: 'utf8',
    env: { ...process.env, HOME: dir, USERPROFILE: dir, GLANCE_NO_PAINT: '1' },
    timeout: 10_000,
  });
  assert.equal(r.status, 0, `glance.mjs exited ${r.status}: ${r.stderr}`);
  return r;
}

const lastLog = (state) => fs.readFileSync(path.join(state, 'events.log'), 'utf8').trim().split('\n').pop();

// The tests turn painting off (they may run inside a Claude pane), and the log
// line still records that nothing was painted.
const PAINT_SKIPPED = /paint-skipped:disabled$/;

test('a turn writes state, logs each event, and ends by deleting the state file', (t) => {
  const { dir, state } = home();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const sid = 'smoke-1';
  const file = path.join(state, `${sid}.json`);

  hook(dir, { hook_event_name: 'UserPromptSubmit', session_id: sid, prompt: 'hi' });
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).state, 'working');
  assert.match(lastLog(state), / smoke-1 main UserPromptSubmit -> working \[prompt\] bg=0 /);
  assert.match(lastLog(state), PAINT_SKIPPED);

  hook(dir, { hook_event_name: 'Stop', session_id: sid });
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).state, 'attention');

  hook(dir, { hook_event_name: 'SessionEnd', session_id: sid });
  assert.equal(fs.existsSync(file), false);
  assert.match(lastLog(state), /SessionEnd -> reset \[session-end\]/);
});

test('GlanceReset prints the summary /glance-fix shows', (t) => {
  const { dir } = home();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const sid = 'smoke-2';
  hook(dir, { hook_event_name: 'UserPromptSubmit', session_id: sid, prompt: 'hi' });
  hook(dir, {
    hook_event_name: 'PostToolUse',
    session_id: sid,
    tool_name: 'Bash',
    tool_input: { run_in_background: true, command: 'gh pr checks 19 --watch' },
    tool_response: { backgroundTaskId: 'ciwatch' },
  });
  hook(dir, { hook_event_name: 'Stop', session_id: sid });
  const r = hook(dir, { hook_event_name: 'GlanceReset', session_id: sid, live_agents: ['a1', 'a2'] });
  const summary = JSON.parse(r.stdout.trim());
  assert.equal(summary.was, 'standby [shell-running]');
  assert.deepEqual(summary.dropped, ['shell ciwatch']);
  assert.deepEqual(summary.kept, []);
  assert.equal(summary.diagnosis.verdict, 'stale-background');
  // The snapshot keeps the background work and the agent count, which the
  // report skill reads as evidence.
  const snap = JSON.parse(fs.readFileSync(summary.snapshot, 'utf8'));
  assert.deepEqual(snap.before.background, [{ id: 'ciwatch', kind: 'shell', started_min_ago: 0 }]);
  assert.equal(snap.live_agents, 2);
});

test('Stop reconciles with the task list Claude Code sends, and the state line asks to be checked on', (t) => {
  const { dir, state } = home();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const sid = 'smoke-10';
  hook(dir, { hook_event_name: 'UserPromptSubmit', session_id: sid, prompt: 'hi' });
  for (const id of ['ciwatch', 'finished']) {
    hook(dir, { hook_event_name: 'PostToolUse', session_id: sid, tool_name: 'Bash', tool_input: { command: 'gh pr checks 19 --watch' }, tool_response: { backgroundTaskId: id } });
  }
  const r = hook(dir, {
    hook_event_name: 'Stop',
    session_id: sid,
    background_tasks: [{ id: 'ciwatch', type: 'shell', status: 'running', description: 'CI', command: 'gh pr checks 19 --watch' }],
    session_crons: [],
    glance_via: 'mod',
  });
  const line = JSON.parse(r.stdout.trim());
  assert.equal(line.state, 'standby');
  assert.equal(line.color, '#29203B');
  assert.ok(line.recheck_in_ms > 59 * 60 * 1000 && line.recheck_in_ms <= 60 * 60 * 1000, `recheck_in_ms ${line.recheck_in_ms}`);
  assert.match(lastLog(state), /Stop \(via:mod\) -> standby \[shell-running\] bg=1 \(-shell finished\) /);
  // The snapshot says Claude Code listed the shell, which the diagnosis reads.
  const fix = hook(dir, { hook_event_name: 'GlanceReset', session_id: sid, live_agents: [] });
  const summary = JSON.parse(fix.stdout.trim());
  assert.equal(summary.diagnosis.verdict, 'background-running');
  const snap = JSON.parse(fs.readFileSync(summary.snapshot, 'utf8'));
  assert.deepEqual(snap.before.background, [{ id: 'ciwatch', kind: 'shell', started_min_ago: 0, listed_running_min_ago: 0 }]);
});

test('a Tick clears a standby pane whose shell expired, with no other event', (t) => {
  const { dir, state } = home();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const sid = 'smoke-11';
  fs.mkdirSync(state, { recursive: true });
  const file = path.join(state, `${sid}.json`);
  const started = Date.now() - 61 * 60 * 1000;
  fs.writeFileSync(file, JSON.stringify({ state: 'standby', reason: 'shell-running', background: { dev: { kind: 'shell', at: started } }, updatedAt: started }));
  const r = hook(dir, { hook_event_name: 'Tick', session_id: sid, glance_via: 'mod' });
  assert.deepEqual(JSON.parse(r.stdout.trim()), { state: 'attention', color: '#1F2D3D' });
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).reason, 'expired');
  assert.match(lastLog(state), /Tick \(via:mod\) -> attention \[expired\] bg=0 \(-shell dev\) /);
});

test('the log keeps three older files, and a snapshot reads across the newest rotation', (t) => {
  const { dir, state } = home();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const sid = 'smoke-12';
  const logFile = path.join(state, 'events.log');
  hook(dir, { hook_event_name: 'UserPromptSubmit', session_id: sid, prompt: 'hi' });
  fs.writeFileSync(`${logFile}.1`, 'older\n');
  fs.writeFileSync(`${logFile}.2`, 'oldest\n');
  fs.appendFileSync(logFile, 'x'.repeat(1024 * 1024) + '\n');
  hook(dir, { hook_event_name: 'PreToolUse', session_id: sid, tool_name: 'Bash' });
  assert.equal(fs.readFileSync(`${logFile}.3`, 'utf8'), 'oldest\n');
  assert.equal(fs.readFileSync(`${logFile}.2`, 'utf8'), 'older\n');
  assert.match(fs.readFileSync(`${logFile}.1`, 'utf8'), / smoke-12 main UserPromptSubmit /);
  assert.equal(fs.readFileSync(logFile, 'utf8').trim().split('\n').length, 1);
  // The prompt's line is in events.log.1 now; the snapshot still has it.
  const r = hook(dir, { hook_event_name: 'GlanceReset', session_id: sid, live_agents: [] });
  const snap = JSON.parse(fs.readFileSync(JSON.parse(r.stdout.trim()).snapshot, 'utf8'));
  assert.deepEqual(snap.log.map((l) => l.split(' ')[3]), ['UserPromptSubmit', 'PreToolUse']);
});

test('a hook that gives up waiting for the lock leaves the lock to its holder', (t) => {
  const { dir, state } = home();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const sid = 'smoke-13';
  fs.mkdirSync(state, { recursive: true });
  const lock = path.join(state, `${sid}.json.lock`);
  fs.mkdirSync(lock);
  // Keep the lock fresh, as a live holder's is, so the waiter can't call it dead.
  const keep = setInterval(() => fs.utimesSync(lock, new Date(), new Date()), 200);
  t.after(() => clearInterval(keep));
  const r = spawnSync(process.execPath, [GLANCE], {
    input: JSON.stringify({ hook_event_name: 'UserPromptSubmit', session_id: sid, prompt: 'hi' }),
    encoding: 'utf8',
    env: { ...process.env, HOME: dir, USERPROFILE: dir, GLANCE_NO_PAINT: '1' },
    timeout: 10_000,
  });
  assert.equal(r.status, 0, r.stderr);
  // The event still landed, and the holder's lock is still there.
  assert.equal(JSON.parse(fs.readFileSync(path.join(state, `${sid}.json`), 'utf8')).state, 'working');
  assert.equal(fs.existsSync(lock), true);
  assert.match(lastLog(state), /UserPromptSubmit -> working \[prompt\] bg=0 lock-timeout paint-skipped:disabled$/);
});

test('a hook that breaks a lock left by a dead hook logs it', (t) => {
  const { dir, state } = home();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const sid = 'smoke-14';
  fs.mkdirSync(state, { recursive: true });
  const lock = path.join(state, `${sid}.json.lock`);
  fs.mkdirSync(lock);
  const old = new Date(Date.now() - 10_000);
  fs.utimesSync(lock, old, old);
  hook(dir, { hook_event_name: 'UserPromptSubmit', session_id: sid, prompt: 'hi' });
  assert.equal(JSON.parse(fs.readFileSync(path.join(state, `${sid}.json`), 'utf8')).state, 'working');
  // It took the lock itself after breaking the old one, and let it go.
  assert.equal(fs.existsSync(lock), false);
  const line = lastLog(state);
  assert.match(line, /UserPromptSubmit -> working \[prompt\] bg=0 lock-stale paint-skipped:disabled$/);
  assert.doesNotMatch(line, /lock-timeout/);
});

test('a state file that holds bad JSON is moved aside, and the event saves a fresh one', (t) => {
  const { dir, state } = home();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const sid = 'smoke-15';
  fs.mkdirSync(state, { recursive: true });
  const file = path.join(state, `${sid}.json`);
  fs.writeFileSync(file, '{"state":"work');
  hook(dir, { hook_event_name: 'UserPromptSubmit', session_id: sid, prompt: 'hi' });
  assert.equal(fs.readFileSync(`${file}.bad`, 'utf8'), '{"state":"work');
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).state, 'working');
  assert.match(lastLog(state), /UserPromptSubmit -> working \[prompt\] bg=0 state-unreadable:parse moved-aside paint-skipped:disabled$/);
  assert.deepEqual(fs.readdirSync(state).filter((n) => n.endsWith('.tmp')), []);
});

test("a state file with bad JSON that can't be moved aside is left as it is, and the event saves nothing", (t) => {
  const { dir, state } = home();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const sid = 'smoke-19';
  const file = path.join(state, `${sid}.json`);
  // A directory with a file in it where the .bad file goes makes the rename fail on every system.
  fs.mkdirSync(path.join(`${file}.bad`, 'kept'), { recursive: true });
  fs.writeFileSync(file, '{"state":"work');
  hook(dir, { hook_event_name: 'UserPromptSubmit', session_id: sid, prompt: 'hi' });
  assert.equal(fs.readFileSync(file, 'utf8'), '{"state":"work');
  const line = lastLog(state);
  assert.match(line, /UserPromptSubmit -> working \[prompt\] bg=0 state-unreadable:parse move-failed:\S+ paint-skipped:disabled$/);
  assert.doesNotMatch(line, /state-write-failed/);
});

test("a Stop that can't read the state file paints from the blank state and saves nothing over it", (t) => {
  const { dir, state } = home();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const sid = 'smoke-16';
  const file = path.join(state, `${sid}.json`);
  // A directory where the state file goes reads as EISDIR on every system.
  fs.mkdirSync(path.join(file, 'kept'), { recursive: true });
  hook(dir, { hook_event_name: 'Stop', session_id: sid });
  assert.equal(fs.statSync(file).isDirectory(), true);
  assert.deepEqual(fs.readdirSync(file), ['kept']);
  const line = lastLog(state);
  assert.match(line, / smoke-16 main Stop -> attention \[stop\] bg=0 state-unreadable:EISDIR paint-skipped:disabled$/);
  assert.doesNotMatch(line, /state-write-failed/);
  assert.deepEqual(fs.readdirSync(state).filter((n) => n.endsWith('.tmp')), []);
});

test("/glance-fix saves its reset even over a state file it can't read", (t) => {
  const { dir, state } = home();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const sid = 'smoke-17';
  fs.mkdirSync(path.join(state, `${sid}.json`), { recursive: true });
  const r = hook(dir, { hook_event_name: 'GlanceReset', session_id: sid, live_agents: [] });
  assert.equal(JSON.parse(r.stdout.trim()).was, 'attention [init]');
  // The save was attempted: renaming a file over a directory fails, and says so.
  assert.match(lastLog(state), / smoke-17 main GlanceReset -> attention \[reset\] bg=0 state-unreadable:EISDIR state-write-failed:\S+ paint-skipped:disabled$/);
  assert.deepEqual(fs.readdirSync(state).filter((n) => n.endsWith('.tmp')), []);
});

test('SessionStart prunes week-old moved-aside and temp files, and keeps newer ones', (t) => {
  const { dir, state } = home();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(state, { recursive: true });
  const old = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000);
  const names = ['gone.json.bad', 'gone.json.4242.tmp', 'gone.json', 'fresh.json.bad', 'fresh.json.4242.tmp'];
  for (const name of names) fs.writeFileSync(path.join(state, name), '{}');
  for (const name of names.filter((n) => n.startsWith('gone'))) fs.utimesSync(path.join(state, name), old, old);
  hook(dir, { hook_event_name: 'SessionStart', session_id: 'smoke-18', source: 'startup' });
  const left = fs.readdirSync(state);
  for (const name of names) assert.equal(left.includes(name), name.startsWith('fresh'), name);
  assert.doesNotMatch(fs.readFileSync(path.join(state, 'events.log'), 'utf8'), /prune-failed/);
});

test('a file the cleanup cannot remove is logged, and the cleanup carries on past it', (t) => {
  const { dir, state } = home();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(state, 'a.json', 'kept'), { recursive: true });
  const files = ['b.json', 'c.json.bad', 'd.json.1234.tmp'];
  for (const name of files) fs.writeFileSync(path.join(state, name), '{}');
  const old = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000);
  for (const name of ['a.json', ...files]) fs.utimesSync(path.join(state, name), old, old);
  hook(dir, { hook_event_name: 'SessionStart', session_id: 'smoke-20', source: 'startup' });
  const left = fs.readdirSync(state);
  assert.equal(left.includes('a.json'), true);
  for (const name of files) assert.equal(left.includes(name), false, name);
  assert.match(fs.readFileSync(path.join(state, 'events.log'), 'utf8'), / prune-failed:ERR_FS_EISDIR a\.json\n/);
});

test('a snapshot gives a scheduled wakeup the minutes until it is due', (t) => {
  const { dir } = home();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const sid = 'smoke-8';
  hook(dir, { hook_event_name: 'UserPromptSubmit', session_id: sid, prompt: 'hi' });
  hook(dir, {
    hook_event_name: 'PostToolUse',
    session_id: sid,
    tool_name: 'ScheduleWakeup',
    tool_input: { prompt: 'check CI' },
    tool_response: { scheduledFor: Date.now() + 20 * 60 * 1000 },
  });
  const r = hook(dir, { hook_event_name: 'GlanceReset', session_id: sid, live_agents: [] });
  const snap = JSON.parse(fs.readFileSync(JSON.parse(r.stdout.trim()).snapshot, 'utf8'));
  const wakeup = snap.before.background.find((b) => b.kind === 'wakeup');
  assert.ok(wakeup, `no wakeup in ${JSON.stringify(snap.before.background)}`);
  assert.ok(wakeup.due_in_min >= 19 && wakeup.due_in_min <= 20, `due_in_min ${wakeup.due_in_min}`);
});

test("a snapshot keeps only the session's newest 40 log lines", (t) => {
  const { dir } = home();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const sid = 'smoke-9';
  hook(dir, { hook_event_name: 'UserPromptSubmit', session_id: sid, prompt: 'hi' });
  for (let i = 0; i < 43; i++) hook(dir, { hook_event_name: 'PreToolUse', session_id: sid, tool_name: 'Bash' });
  hook(dir, { hook_event_name: 'PreToolUse', session_id: sid, tool_name: 'Read' });
  const r = hook(dir, { hook_event_name: 'GlanceReset', session_id: sid, live_agents: [] });
  const snap = JSON.parse(fs.readFileSync(JSON.parse(r.stdout.trim()).snapshot, 'utf8'));
  assert.equal(snap.log.length, 40);
  assert.match(snap.log[39], /PreToolUse \(Read/);
});

test('GlanceReset saves a snapshot with the diagnosis and only that session log lines', (t) => {
  const { dir, state } = home();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  hook(dir, { hook_event_name: 'UserPromptSubmit', session_id: 'other-session', prompt: 'hi' });
  hook(dir, { hook_event_name: 'UserPromptSubmit', session_id: 'smoke-4', prompt: 'hi' });
  hook(dir, { hook_event_name: 'PreToolUse', session_id: 'smoke-4', tool_name: 'Bash' });
  const r = hook(dir, { hook_event_name: 'GlanceReset', session_id: 'smoke-4', live_agents: [] });
  const summary = JSON.parse(r.stdout.trim());
  assert.equal(summary.snapshot, path.join(state, 'fix-smoke-4.json'));
  const snap = JSON.parse(fs.readFileSync(summary.snapshot, 'utf8'));
  assert.equal(snap.diagnosis.verdict, 'missed-end');
  assert.equal(snap.before.state, 'working');
  assert.equal(typeof snap.glance, 'string');
  assert.equal(snap.log.length, 2);
  assert.ok(snap.log.every((l) => l.includes(' smoke-4 ')));
  assert.ok(!JSON.stringify(snap).includes('other-se'));
});

test('a snapshot whose log could not be read says why, instead of showing an empty log', (t) => {
  const { dir, state } = home();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  hook(dir, { hook_event_name: 'UserPromptSubmit', session_id: 'smoke-5', prompt: 'hi' });
  const logFile = path.join(state, 'events.log');
  fs.rmSync(logFile);
  fs.mkdirSync(logFile);
  const r = hook(dir, { hook_event_name: 'GlanceReset', session_id: 'smoke-5', live_agents: [] });
  const snap = JSON.parse(fs.readFileSync(JSON.parse(r.stdout.trim()).snapshot, 'utf8'));
  assert.deepEqual(snap.log, []);
  assert.equal(snap.log_error, 'EISDIR');
});

test('a missing log gives the snapshot an empty log and no error', (t) => {
  const { dir, state } = home();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  hook(dir, { hook_event_name: 'UserPromptSubmit', session_id: 'smoke-6', prompt: 'hi' });
  fs.rmSync(path.join(state, 'events.log'));
  // The reset's own log line lands after the snapshot reads the log.
  const r = hook(dir, { hook_event_name: 'GlanceReset', session_id: 'smoke-6', live_agents: [] });
  const snap = JSON.parse(fs.readFileSync(JSON.parse(r.stdout.trim()).snapshot, 'utf8'));
  assert.deepEqual(snap.log, []);
  assert.equal(snap.log_error, undefined);
});

test('a snapshot that cannot be saved is logged, and the summary names no file', (t) => {
  const { dir, state } = home();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  hook(dir, { hook_event_name: 'UserPromptSubmit', session_id: 'smoke-7', prompt: 'hi' });
  fs.mkdirSync(path.join(state, 'fix-smoke-7.json'));
  const r = hook(dir, { hook_event_name: 'GlanceReset', session_id: 'smoke-7', live_agents: [] });
  assert.equal(JSON.parse(r.stdout.trim()).snapshot, '');
  assert.match(fs.readFileSync(path.join(state, 'events.log'), 'utf8'), / smoke-7 glance-fix snapshot-failed:/);
});

test('unparsable input is logged, not dropped silently', (t) => {
  const { dir, state } = home();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(state, { recursive: true });
  const r = spawnSync(process.execPath, [GLANCE], {
    input: 'not json',
    encoding: 'utf8',
    env: { ...process.env, HOME: dir, USERPROFILE: dir, GLANCE_NO_PAINT: '1' },
  });
  assert.equal(r.status, 0);
  assert.match(lastLog(state), /input-unparsable/);
});

test('events from the mod get a state line first, for the desktop band', (t) => {
  const { dir } = home();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const r = hook(dir, { hook_event_name: 'UserPromptSubmit', session_id: 'smoke-3', prompt: 'hi', glance_via: 'mod' });
  assert.deepEqual(JSON.parse(r.stdout.split('\n')[0]), { state: 'working', color: '#1F2D3D' });
  const reset = hook(dir, { hook_event_name: 'GlanceReset', session_id: 'smoke-3', live_agents: [], glance_via: 'mod' });
  const [state, summary] = reset.stdout.trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(state.state, 'attention');
  assert.equal(summary.was, 'working [prompt]');
});

// A CI runner has no terminal, so this proves the macOS and Linux painter fails
// cleanly (logged, exit 0) rather than that it paints. On Windows it would
// paint the pane running the tests, so it's skipped there.
test('without a terminal, the macOS and Linux painter logs why and carries on', { skip: process.platform === 'win32' }, (t) => {
  const { dir, state } = home();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const r = spawnSync(process.execPath, [GLANCE], {
    input: JSON.stringify({ hook_event_name: 'Stop', session_id: 'smoke-4' }),
    encoding: 'utf8',
    env: { ...process.env, HOME: dir, USERPROFILE: dir },
    stdio: ['pipe', 'pipe', 'pipe'],
    detached: true, // no controlling terminal, as under a CI runner
  });
  assert.equal(r.status, 0, r.stderr);
  assert.match(lastLog(state), /Stop -> attention \[stop\] bg=0 (ok|paint-failed:tty-\S+)$/);
});

test('GlanceCheck reports what it found and leaves the session state alone', (t) => {
  const { dir, state } = home();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const sid = 'smoke-5';
  hook(dir, { hook_event_name: 'UserPromptSubmit', session_id: sid, prompt: 'hi' });
  const file = path.join(state, `${sid}.json`);
  const before = fs.readFileSync(file, 'utf8');
  const r = hook(dir, { hook_event_name: 'GlanceCheck', session_id: sid, surface: 'terminal' });
  const report = JSON.parse(r.stdout.trim());
  assert.equal(report.flash, 'paint-skipped:disabled');
  assert.equal(report.state, 'working [prompt]');
  assert.equal(report.surface, 'terminal');
  assert.match(report.version, /^\d+\.\d+\.\d+$/);
  assert.equal(typeof report.terminal.name, 'string');
  assert.equal(fs.readFileSync(file, 'utf8'), before);
  assert.match(lastLog(state), / smoke-5 main GlanceCheck -> working \[prompt\] flash:paint-skipped:disabled /);
  // GLANCE_NO_PAINT skips the console-host probe too, so the report is the same in or out of a Claude pane.
  assert.equal(report.host, null);
  if (process.platform === 'win32') assert.match(lastLog(state), / host-probe-skipped:disabled$/);
  else assert.doesNotMatch(lastLog(state), /host/);
});

test('UiIdle waits out the confirm window itself, then clears a pane no hook has touched since', (t) => {
  // The mod sends UiIdle the moment isWorking goes false, with idle_since set
  // to now; only the wait in main() makes it count.
  const { dir, state } = home();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const sid = 'smoke-6';
  hook(dir, { hook_event_name: 'PreCompact', session_id: sid, trigger: 'manual' });
  hook(dir, { hook_event_name: 'UiIdle', session_id: sid, idle_since: Date.now() });
  const after = JSON.parse(fs.readFileSync(path.join(state, `${sid}.json`), 'utf8'));
  assert.equal(after.state, 'attention');
  assert.equal(after.reason, 'ui-idle');
});

test('GlanceColor saves a color that the next event in any session paints with', (t) => {
  const { dir, state } = home();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, '.claude', 'glance.json');

  const set = hook(dir, { hook_event_name: 'GlanceColor', session_id: 'smoke-c1', args: 'standby #3a2a55', glance_via: 'mod' });
  const report = JSON.parse(set.stdout.trim().split('\n').pop());
  assert.deepEqual(report.changed, { action: 'set', key: 'standbyColor', color: '#3A2A55' });
  assert.deepEqual(report.custom, ['standbyColor']);
  assert.equal(report.paint, 'paint-skipped:disabled');
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { standbyColor: '#3A2A55' });
  assert.match(lastLog(state), / smoke-c1 main GlanceColor set working:#1F2D3D standby:#3A2A55 /);

  // Another session's shell holds standby, in the new color.
  const sid = 'smoke-c2';
  hook(dir, { hook_event_name: 'UserPromptSubmit', session_id: sid, prompt: 'hi' });
  hook(dir, {
    hook_event_name: 'PostToolUse',
    session_id: sid,
    tool_name: 'Bash',
    tool_input: { run_in_background: true, command: 'gh pr checks 19 --watch' },
    tool_response: { backgroundTaskId: 'b1' },
  });
  const stop = hook(dir, { hook_event_name: 'Stop', session_id: sid, glance_via: 'mod', background_tasks: [{ id: 'b1', type: 'shell' }] });
  assert.deepEqual(JSON.parse(stop.stdout.split('\n')[0]), { state: 'standby', color: '#3A2A55', recheck_in_ms: JSON.parse(stop.stdout.split('\n')[0]).recheck_in_ms });

  hook(dir, { hook_event_name: 'GlanceColor', session_id: 'smoke-c1', args: 'reset' });
  assert.equal(fs.existsSync(file), false);
});

test('a bad colors file is logged and its bad color keeps the default', (t) => {
  const { dir, state } = home();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, '.claude'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.claude', 'glance.json'), '{"workingColor":"blue","standbyColor":"#123456"}');
  const r = hook(dir, { hook_event_name: 'GlanceColor', session_id: 'smoke-c3', args: '', glance_via: 'mod' });
  const report = JSON.parse(r.stdout.trim().split('\n').pop());
  assert.deepEqual(report.colors, { workingColor: '#1F2D3D', standbyColor: '#123456' });
  assert.equal(report.changed, undefined);
  const log = fs.readFileSync(path.join(state, 'events.log'), 'utf8');
  assert.match(log, /colors-ignored .*glance\.json: workingColor "blue" is not a #RRGGBB color/);
});

test('GlanceColor refuses a bad color and saves nothing', (t) => {
  const { dir } = home();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const r = hook(dir, { hook_event_name: 'GlanceColor', session_id: 'smoke-c4', args: 'standby purple' });
  assert.match(JSON.parse(r.stdout.trim().split('\n').pop()).error, /isn't a hex color/);
  assert.equal(fs.existsSync(path.join(dir, '.claude', 'glance.json')), false);
});
