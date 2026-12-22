# glance

glance tints your terminal pane while Claude Code is working and puts it back to normal the moment Claude needs you, so you can tell from across the room which sessions are waiting on you.

![A Windows desktop with four Claude Code sessions in Windows Terminal: three tinted slate while Claude works, and one at the normal background because it finished and is waiting on you.](.github/preview.svg)

![glance's three states side by side: a working window tinted slate, a window standing by in purple while Claude waits on a CI run, and a finished window at the normal background, each above its legend entry.](.github/states.svg)

- **Working** (Claude is busy, or a subagent is, or a `/loop` wakeup or cron job is due within the hour): slate background `#1F2D3D`.
- **Standing by** (Claude's turn is over, but it's waiting on something that will wake it: a CI watch such as `/land`'s `gh pr checks --watch`, a poll loop, a script or a test, lint, or build run that ends on its own, or a monitor it started): a dark purple, `#29203B`. Nothing is asked of you yet; Claude picks the work back up when the wait ends. A dev server, a file watcher, or anything else left running doesn't count: once Claude hands back to you, the pane shows needs you.
- **Needs you** (turn finished, permission prompt, question, error): your normal terminal background.

The rule is lopsided on purpose. A pane that looks busy when it's really waiting on you is the failure that matters, so every doubtful case falls back to "needs you". That's also why standby is narrow: it needs a shell whose command is a wait that ends (`gh pr checks --watch`, `gh run watch`, an `until`, `while`, or `for` loop with `sleep`, a plain `sleep`), a job that runs to completion (one that reads its own exit status with `$?`, pipes into `tail -15` without `-f`, runs a script by its interpreter such as `pwsh -File x.ps1` or `python x.py`, or is a test, lint, or build run such as `pnpm test:e2e`, `vitest --run`, or `cargo build`) that doesn't start a server or watcher (a `dev`, `start`, `serve`, or `preview` script, `next dev`, `vite`, `--watch`, `--port`, `tail -f`, `docker compose up` without `-d`, or a script named like `server.js` or `app.py`), or a monitor Claude started that isn't persistent. Anything glance only learns of from Claude Code's list of running tasks, such as a plugin's own monitor, never holds it.

![A Windows desktop with six Claude Code sessions: four tinted slate while Claude works, and two at the normal background, one at a permission prompt and one finished.](.github/preview-six.svg)

## Requirements

- A terminal that honors the color codes `OSC 11` (set the background) and `OSC 111` (reset it), on Windows, macOS, or Linux, or the Claude desktop app. See [Where it works](#where-it-works), and run `/glance-check` to find out for yours.
- **Node.js 20 or later** on `PATH`. glance's hook script runs on Node.
- **Claude Code 2.1.319 or later.**

## Install

At the prompt of a Claude Code terminal session:

```
/plugin install glance --marketplace rogadev/glance
```

Answer `y` to add the marketplace, then pick a scope (the user scope tints every session). From a shell instead:

```
claude plugin install glance --marketplace rogadev/glance
```

In the Claude desktop app, where `/plugin` doesn't run: click **+** next to the prompt box, then **Plugins**, **Add marketplace** with `rogadev/glance`, then **Add plugin**. There, glance shows its band above the prompt while Claude works (a purple one while it stands by), and `/glance-fix` works the same way.

Sessions you start after the install are tinted.

## Stay up to date: `/glance-update`

Claude Code's docs say it updates plugins on its own only for marketplaces that have auto-update turned on, and that it's off by default for a third-party marketplace like glance's. To turn it on: run `/plugin`, open **Marketplaces**, select **glance**, then **Enable auto-update**. Per the same docs, Claude Code then updates glance shortly after the first message of a session and tells you to run `/reload-plugins`. glance hasn't tested this itself yet (see "Open questions").

Without auto-update, glance tells you itself. At the start of a session it checks whether a newer release is out, at most once a day across all your windows, and while yours is behind, each new session shows a notice naming both versions. Run `/glance-update` to update (it runs `claude plugin update` for you), then `/reload-plugins`.

The check reads one small file from GitHub and sends nothing about you. It stays off when `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC`, `DISABLE_AUTOUPDATER`, or `DISABLE_UPDATES` is set, the settings that turn off Claude Code's own update checks, and when glance runs from a folder of its own (`--plugin-dir`) instead of a marketplace install.

If you run glance from a clone of this repo (with `--plugin-dir` or `CLAUDE_CODE_PLUGIN_DIRS`), `/glance-update` runs `git pull --ff-only` in that folder instead, then tells you to run `/reload-plugins`. A fast-forward-only pull never merges or rewrites your own commits: if your clone has changes git can't fast-forward past, the pull stops and glance says why, so you can sort it out by hand. Folders that aren't git clones aren't touched.

## Where it works

glance paints the terminal window Claude Code runs in, so what matters is the window (and anything in between, such as tmux), not your shell: PowerShell, cmd, Git Bash, zsh, and fish inside the same window all behave the same.

| Where | Status |
|---|---|
| Windows Terminal (Windows 10 and 11), including sessions it opens as the default terminal (from a launcher, shortcut, or script) | Confirmed |
| macOS and Linux: iTerm2, Ghostty, kitty, WezTerm, Alacritty, Konsole, GNOME Terminal and other VTE terminals | Expected: they document both color codes, and CI proves glance sends the codes to a real pseudo-terminal on macOS and Linux. Not yet confirmed on screen |
| VS Code's terminal | Expected (its terminal supports both codes); not yet confirmed |
| macOS Terminal | Unknown: it may not support the reset code, so the tint may not clear |
| tmux, GNU screen | Unknown: a multiplexer may keep the codes to itself rather than pass them to your window |
| Git Bash's own window (mintty), ConEmu, the legacy Windows console, JetBrains terminals | Unknown. On Windows, glance paints through the console Claude runs in; whether these windows show it is untested |
| Claude desktop app | Draws a slate "Claude is working" band above the prompt instead of a tint (no terminal to paint), and a purple "A background task is still running" band on standby. Tested with the mod test kit, not yet confirmed in the app |
| WSL | Runs the macOS and Linux painter inside WSL, so it should behave like the window WSL runs in. Untested |

If yours is unknown or doesn't work, run `/glance-check` and open an issue with its report. See [Report an issue](#report-an-issue).

## Change the colors: `/glance-color`

Type `/glance-color` to see the colors glance uses. To change one, name the state and a hex color:

```text
/glance-color standby #3A2A55
/glance-color working #1A3A4A
```

The pane you typed it in repaints right away, and your other sessions switch at their next event (or run `/glance-fix` in one to repaint it now). `/glance-color reset standby` puts one color back to its default, and `/glance-color reset` puts both back. Needs you is always your terminal's own background, so to change it, change your terminal profile's background.

glance saves your colors in `~/.claude/glance.json`, which you can also edit by hand. A value that isn't a `#RRGGBB` color is ignored (that color keeps its default) and noted in `~/.claude/state/glance/events.log`.

## Check it works: `/glance-check`

Type `/glance-check` in a session. glance shows the working color for 1.5 seconds, then puts the pane back, and prints a report: the terminal it detected and what's known about it, whether painting succeeded, the current state, and your glance, Node, and system versions. On Windows, when no environment variable names the terminal, it asks the console which window hosts it, so a session Windows Terminal opened as the default terminal is still named Windows Terminal. If the painting succeeded but you didn't see the color change, your terminal ignores the codes; the report is what an issue needs. It changes no state.

## Fix a stuck tint: `/glance-fix`

If a pane stays tinted while Claude is plainly waiting on you, type `/glance-fix` in that session. It:

1. Asks Claude Code which subagents are still running, and keeps those.
2. Drops every tracked background shell and scheduled run, so a watch you no longer care about stops holding the standby tint.
3. Repaints the pane as "needs you" and prints what it dropped.
4. Says what it found before the reset, and whether that was a glance bug: background work Claude Code listed as running when Claude last stopped (the tint was right), background work glance never heard finish and never saw listed (designed: a wait holds the standby tint for up to an hour), subagents still running (the tint was right), subagents Claude Code no longer lists, a working pane with nothing running (glance missed the end of a turn), or a pane glance already had as needs you (the color didn't reach the terminal). It saves this, with the session's recent log lines, to `~/.claude/state/glance/fix-<session id>.json`. When it looks like a bug, it suggests `/glance-report`.

It runs even while a turn is in progress, and it changes nothing in your conversation.

## Report an issue

Right after `/glance-fix`, type `/glance-report`: it asks Claude to report what `/glance-fix` found, starting from its saved snapshot. Otherwise, run `/glance:report-issue` with a few words on what went wrong. Claude gathers glance's versions and log lines, checks the docs and existing issues, reads glance's code to explain what likely happened, and drafts the issue. It shows you the draft and files only when you say so. To file by hand, or to see what a good report includes, read [How to report a glance issue](.github/CONTRIBUTING.md#reporting-an-issue).

## How it works

The glance mod (`hooks/register.tsx`) hands each event glance decides on to `glance.mjs`:

- The settings-hook events, through the mod's `classic.*` hooks, so an install needs no `settings.json` edits.
- Each tool call, as `PreToolUse`.
- Esc, which fires no settings hook. The engine's `turn.complete` with `reason: 'aborted'` becomes a `TurnAborted` event.
- `/glance-fix`, as `GlanceReset`.
- `/glance-color`, as `GlanceColor`, with what was typed after it.
- A `Tick`, from a timer the mod sets when `glance.mjs` asks to be checked on later. Background work expires, and a scheduled run comes due, with no event of its own.

Each run of `glance.mjs`:

1. Reads the event JSON from stdin.
2. Under a per-session lock, loads `~/.claude/state/glance/<session_id>.json`, runs the pure `decide()` function, and saves the result. It saves by writing a temp file and renaming it into place, so another hook never reads half a file.
3. Runs `paint.exe`, which writes `OSC 11;<color>` (working or standby) or `OSC 111` (reset to the profile background, needs you) to the pane.
4. Appends one line to `~/.claude/state/glance/events.log` (rotates at 1 MB, keeping three older files, `events.log.1` to `events.log.3`). After `bg=<count>`, a line names any background items the event added or removed, for example `bg=1 (+shell b1, -agent a2)`. Then come any of these, when they happened:
   - `lock-stale`: the hook broke a lock older than 3 seconds, judging its holder dead.
   - `lock-timeout`: the hook waited 2 seconds for the lock and ran without it.
   - `state-unreadable:<code>`: the state file was there but couldn't be read after five tries, so the event ran from the blank state. `parse` means it doesn't hold JSON; ` moved-aside` after it means glance renamed it to `<session_id>.json.bad`, and ` move-failed:<code>` that the rename failed, so the event saved nothing.
   - `state-write-failed:<code>`: the state couldn't be saved.

   A line ending `ok` means `paint.exe` exited 0; otherwise it ends `paint-failed:<reason>` or `paint-skipped:<reason>`. For example: `-> attention [stop] bg=0 state-unreadable:EBUSY ok`.

Claude Code starts hooks with their own hidden console, so writing to it reaches nothing. `paint.exe` (built from `paint.cs` by `build.ps1`) walks up to the nearest `claude.exe` ancestor, attaches to that process's console (the visible pane), and writes there. A run takes about 80 ms: about 40 for Node and about 40 for `paint.exe`.

There's also a long-lived **title watcher** (`paint.exe --watch`), **off** by default (`CONFIG.titleWatcher: false`) since the mod catches Esc without polling. When it's on, it polls the pane title (a spinner while Claude works, `✳` when idle) every 750 ms, and reports `TitleIdle` to `glance.mjs` after 2.5 idle seconds while the state still says working. It logs to `~/.claude/state/glance/watch.log`.

## Event table

| Event | Result |
|---|---|
| `SessionStart` | Needs you; forgets subagents (kept on `compact`, which also ends a manual `/compact` like `PostCompact`) |
| `PreCompact` (main thread) | Working (`compact-manual` for `/compact`, `compact` for an automatic one) |
| `PostCompact` | After `/compact`: needs you (`compact-done`), unless background work is still live (working for a subagent or a scheduled run, standby for a shell or monitor Claude is waiting on). After an automatic compact: nothing, since the turn goes on and ends with its own `Stop` |
| `UserPromptSubmit` | Working; clears background work named in any `<task-notification>` in the prompt; a prompt that matches a scheduled run's prompt means it fired (a recurring cron moves to its next run, anything else ends) |
| `PreToolUse` (main thread) | Working, except `AskUserQuestion` and `ExitPlanMode`, which mean needs you |
| `PostToolUse`, `PostToolUseFailure`, `ElicitationResult` | Working (main thread, or a subagent clearing its own permission prompt); a `tool_response.backgroundTaskId` adds a background shell, and a successful `TaskStop` (or the older `KillShell`) removes the task it stopped; `ScheduleWakeup` and `CronCreate` add a scheduled run, and `ScheduleWakeup` with `stop` or `CronDelete` removes it |
| `PermissionRequest`, `Elicitation` | Needs you |
| `Notification` | Needs you for `permission_prompt`, `idle_prompt`, `elicitation_*dialog`, `agent_needs_input`; `idle_prompt` with live background work stays working (a subagent, a scheduled run) or standby (a shell or monitor Claude is waiting on) |
| `SessionState` (from the mod) | The engine's `session.state`: `waiting` the moment any prompt or dialog waits on you, then `busy` or `idle` once it's answered. While it's waiting: needs you (`waiting`), whatever else the turn does; other events update what's underneath (`under` in the state file) and the pane goes back to that when the wait ends, or to working (`answered`) if what's underneath is the question you just answered |
| `SubagentStart` / `SubagentStop` | Add / remove the agent; no color change. `SubagentStop` also brings the tracked background work in line with its `background_tasks` list, as `Stop` does |
| `Stop` (main thread) | First brings the tracked background work in line with `background_tasks`, the list Claude Code sends of everything still in flight: what it no longer names is dropped, what glance missed is added. Then working (`background-running`) while a subagent, a workflow, or a scheduled run due within the hour is live; standby (`shell-running`) while only a shell or monitor Claude is waiting on is (see Standing by, above); otherwise needs you, even with a dev server or a plugin's monitor still running |
| `UiWorking` (from the mod) | The engine's `isWorking` turned true and stayed true for 1.5 s. Working (`ui-working`), but only when the pane is on needs-you because something finished (a stop, an Esc, a session start); never over a question, a permission prompt, or a dialog. This is what tints bash mode (`! command`), which sends no hook |
| `UiIdle` (from the mod) | The engine's `isWorking` turned false. After 2.5 s with no hook since: needs you (`ui-idle`), or standby with a shell or monitor Claude is waiting on live, if working and no subagent or scheduled run holds it; otherwise nothing. This catches a `/compact` cancelled with Esc, which sends no `PostCompact` |
| `TitleIdle` (from the watcher) | Needs you (`title-idle`), or standby with a shell or monitor Claude is waiting on live, if working, no subagent or scheduled run holds the pane, and the title has been idle 2.5 s since the last hook; otherwise nothing. It never turns a pane to working. |
| `StopFailure` | Needs you |
| `TurnAborted` (from the mod) | Needs you (`aborted`), unless background work is still live (working or standby, as on `Stop`) |
| `Tick` (from the mod) | Sent at the moment `glance.mjs` last named in its state line (`recheck_in_ms`): the next time a background item expires, a scheduled run counts as missed, or one comes within the hour. A pane resting on background work goes to whatever still holds it, or to needs you (`expired`); a finished pane goes working when a scheduled run is now due within the hour. It never changes a turn in progress, a question, or a pane `/glance-fix` reset |
| `GlanceCheck` (from `/glance-check`) | Shows the working color for 1.5 s, then repaints the current state and reports; changes no state |
| `GlanceColor` (from `/glance-color`) | Shows the colors, or saves one to `~/.claude/glance.json` and repaints the current state in it; changes no state |
| `GlanceReset` (from `/glance-fix`) | Needs you (`reset`); keeps only agents the engine still lists as running, drops every shell and scheduled run; saves a diagnosis to `fix-<session id>.json` |
| `SessionEnd` | Reset to the profile background; delete the state file |

Events from inside a subagent never cover up a question the main thread is waiting on, and no event covers a prompt the engine says is waiting on you.

## Safety nets

- Every mod hook fails open: if `glance.mjs` errors, hangs, or Node is missing, Claude carries on as if glance weren't installed. A missing Node shows one notice per session; everything else, including a run that takes over 5 seconds on a busy machine, goes to the debug log only (`claude --debug`), and the next event repaints.
- At every `Stop`, glance drops background work Claude Code no longer lists as in flight (`background_tasks`), so an end that sent no signal can't hold a tint past the turn. A shell a subagent started sends none at all.
- A background shell or monitor only ever holds the purple standby color, never the working color, and only when Claude started it to wait on something that ends.
- Background work with no end signal expires: agents after 4 hours (`CONFIG.agentTtlMs`), shells after 1 hour (`CONFIG.shellTtlMs`). The mod's `Tick` repaints the pane when that time comes, even in a session that is otherwise idle. `/glance-fix` clears it at once.
- Scheduled runs count only when due within an hour (`SCHEDULE_HORIZON_MS` in `schedule.mjs`), so a job set for tomorrow morning doesn't keep the pane tinted overnight; a `Tick` tints the pane as the run comes within the hour. A run that's later than its allowance (2 minutes, or up to half the period plus 2 minutes for a recurring cron) counts as missed: a recurring cron moves on, anything else ends.
- (With `CONFIG.titleWatcher` on.) The title watcher clears a working pane that is really idle (Esc, or any other missed end of turn) within about 3 seconds.
- `idle_prompt` (Claude waiting 60+ seconds) forces needs-you when no subagents are live.
- A lock left behind by a dead hook is broken after 3 seconds; after 2 seconds of waiting the hook paints anyway rather than drop the event. The log line says when either happens.
- A state file glance can't read (another process holding it, for example) never loses the background work it tracks: the event paints from the blank state, so a `Stop` still falls back to needs you, but saves nothing over the file, and the next event reads it intact. Only `/glance-fix` saves over it, since clearing the pane is what it's for. A file that doesn't hold JSON is moved aside to `<session_id>.json.bad`, and the session starts fresh.
- State files untouched for 7 days are pruned on the next `SessionStart`, with any `.json.bad` or leftover `.tmp` file that old. A file the cleanup can't remove is skipped and logged as `prune-failed:<code> <name>`, and the rest are still pruned.

## Things verified by experiment (2026-11-07, Claude Code 2.1.319, unless an entry gives its own date)

- Windows Terminal applies `OSC 11` and `OSC 111` written by the program that owns the pane (tested with `[Console]::Out.Write` in a fresh window).
- Hooks run with their **own hidden console**, not the pane's. Writing to `CONOUT$` from a hook appears to succeed, but it paints an invisible window. What works is `FreeConsole`, then `AttachConsole(<claude.exe pid>)`, then `CreateFile("CONOUT$", GENERIC_READ | GENERIC_WRITE, ...)`, confirmed by screenshot. The process chain is `claude.exe`, then `cmd.exe`, then the hook.
- Node can't open the console device itself: `\\.\CONOUT$` fails with `EPERM` (write-only) or `ENOENT` (read-write). A bare `CONOUT$` creates an ordinary file in the working directory. The first version did that and left stray files in several repos (since removed).
- A background agent killed with `TaskStop` gets **no** `SubagentStop`. Its end arrives only as a `UserPromptSubmit` whose prompt holds `<task-notification>` with `<task-id>` (the same value as the hook's `agent_id`) and `<status>killed</status>`. glance clears agents from that.
- Two hooks for one session can fire in the same millisecond (`SubagentStart` and the Agent tool's `PostToolUse`), hence the lock. A 20-way concurrent test kept all 20 agents.
- Hook config changes apply to running sessions without a restart.
- **Esc fires no hook.** Not `Stop`, not anything. An Esc after the reply starts writes a transcript line with `interruptedMessageId`; an Esc before any reply pulls the prompt back into the input box and writes nothing. The pane title flips to `✳` in both cases, hence the title watcher, and later the mod's `TurnAborted`.
- A background shell's `PostToolUse` has `tool_response.backgroundTaskId` (for example `b37q4qei1`); its end arrives as a `<task-notification>` prompt with the same id and `<status>completed</status>`.
- A background shell stopped with `TaskStop` gets **no** `<task-notification>`, not even on the next prompt (2026-11-08, Claude Code 2.1.319). `TaskStop`'s `PostToolUse` has `tool_input.task_id` and `tool_response.task_id` (the shell's `backgroundTaskId`) and `tool_response.task_type` `local_bash`; the mod's `PreToolUse` for it carries no input. Before glance cleared shells on that `PostToolUse`, every stopped shell held the tint until it expired or `/glance-fix` ran: three of the four stuck panes fixed on 2026-11-08 had a `TaskStop` just before.
- `ScheduleWakeup`'s `PostToolUse` has `tool_response.scheduledFor` (epoch ms); `CronCreate`'s has `tool_response.id`, `nextFireAt` (epoch ms, including the scheduler's shift), `recurring`, and `humanSchedule`.
- Live `/loop` test (18:27 to 18:33Z): the pane stayed working through an untracked cron fire, a tracked wakeup fire, and the wait for a tracked one-shot cron. `idle_prompt` does fire while scheduled work is pending; glance keeps the tint, as designed. The count went 2, then 1, then 0 as each tracked run fired.
- Node misreads some Windows time zones: on the test machine it reported GMT-8 for a GMT-7 clock. Claude Code and .NET read it correctly. Cron math therefore uses the offset from `paint.exe --utc-offset`, stored on each cron entry as `offsetMin`.
- `AttachConsole` plus `GetConsoleTitleW` reads another Claude pane's title (idle `✳ Auditfix ...`, working `◑ Next 10 GitHub issues`).
- A detached process started by a hook survives the hook's exit (the watchers keep running).
- The watcher's reports reached `glance.mjs` but were dropped: .NET's `Process.StandardInput` prefixes a UTF-8 byte-order mark, `JSON.parse` rejected it, and the hook returned silently. That made Esc look unfixed in the first real test (18:46Z). `glance.mjs` now strips the mark, and it logs `input-unreadable` or `input-unparsable` instead of exiting silently.
- Titles track state: sampled side by side, a working session showed `◑`/`◐`, and finished or background-waiting sessions showed `✳`. Reading your own pane's title from inside a tool call returns an empty string, which the watcher treats as not idle (safe).
- A mod loaded through `CLAUDE_CODE_PLUGIN_DIRS` doesn't hot-reload into sessions that are already open: `/glance-fix` was "Unknown command" in one, even after `/reload-skills`, and worked in a fresh `claude -p "/glance-fix"` (`GlanceReset -> attention [reset] ... ok`). Start slash commands from PowerShell when testing with `claude -p`: Git Bash rewrites a leading `/` into a path.
- The mod's `classic.*` hooks receive the same events as settings hooks, in the same order and about 200 ms earlier. Two `claude -p` runs with both in place logged every event twice (once marked `via:mod`) with the same result, for a main-thread turn (SessionStart, UserPromptSubmit, PreToolUse, PostToolUse, Stop, SessionEnd) and for a subagent (SubagentStart, its own PreToolUse and PostToolUse with its `agent_id`, SubagentStop). `tool.call` carries no `agent_type`, so the mod's PreToolUse lines omit it; `decide()` doesn't use it. Children of `$.process.run` have `claude.exe` as an ancestor, so `paint.exe` paints from the mod too.
- Two plugins with the same name don't both load: the second reports "another plugin of that name loads first".
- The mod catches `AskUserQuestion`, confirmed live by the user (19:30Z): `tool.call` sent it as `PreToolUse` (`attention [asking]`), then `classic.PermissionRequest` and a `permission_prompt` notification kept the pane on needs-you until the answer's `PostToolUse` switched it back to working.
- Removing the settings hooks cuts glance off from sessions that are already open, and the mod doesn't load into them (see above). Each such pane froze on whatever it showed last: one stayed working while it asked a question. Restart open sessions after switching from settings hooks to the mod.
- `/compact` runs no turn: it sends no `UserPromptSubmit` and no tool events, so before glance handled `PreCompact` the pane showed needs-you for the whole compaction (19:37 to 19:39Z, user's screenshot). The log showed `SessionStart` with `source: compact` and a `SubagentStop` for the summarizer at the end.
- The first release run (2026-11-07, release-please-action 5.0.0): GitHub held the release pull request's `pull_request` CI run as `action_required`, because the built-in token opened the pull request. A `workflow_dispatch` CI run on the same commit passed, but the pull request listed only the newest run (the held one), so `main`'s required `ci ok` check stayed missing and the pull request stayed blocked. Approving the held run (`POST /actions/runs/<id>/approve`) ran CI and unblocked it.
- `/glance-check` keeps the engine busy (`isWorking`) for about 1.6 s, which alone tripped `UiWorking` and turned the pane working (live harness, 20:15Z). The mod now ignores `isWorking` while its own commands run.
- Live harness (`test/live/run.mjs`, 19:56 to 20:11Z): the mod receives `classic.PreCompact`. Esc during a `/compact` sends nothing at all: no `PostCompact`, no `TurnAborted`, and no `idle_prompt` within two minutes, so the pane stayed working while the window sat idle. In one run a `PostCompact` came 2.5 minutes after the Esc. The engine's `isWorking` (on the `AbovePrompt` band's props) does go false at the Esc, hence `UiIdle`. Bash mode (`! sleep 20`) sends no `UserPromptSubmit` or tool event either, only a `Stop` when the command ends, but `isWorking` is true while it runs, hence `UiWorking`. Esc during a normal turn sends `TurnAborted`, as before. `/exit` also sets `isWorking` for a moment, hence the 1.5 s wait before `UiWorking` counts.
- (2026-11-08, 2.1.319) `$.process.run` rejects with a `HooksError` that has no `code`, only a message. A command that isn't found: `$.process.run(<cmd>) failed to start: ENOENT: Command '<cmd>' not found or is in an unsafe location (current directory)`. A run past `timeoutMs`: `$.process.run(<cmd>) aborted: still running after <n>ms`. The mod tells a missing Node from a slow run by that message (a probe mod run with `claude -p --plugin-dir`). In `claude plugin test`, a `process.run` hook that throws is skipped and the call rejects with `no implementation for process.run`; return `{ deny: <message> }` to make it reject with a given message.
- (2026-11-08, 2.1.319) A mod can't submit a prompt from its own `command.run` hook: `$.prompt.submit` rejects with "called from a command.run hook, it would wait on the turn this hook is holding". A mod command's turn sends no `turn.complete` either, though that error suggests it. `/glance-report` queues its prompt and submits it at the next draw of the prompt area (`ui.render` of `AbovePrompt`) with `isWorking` false, about a second after the command (live harness, `report` scenario).
- (2026-11-08, 2.1.319) From a mod in a running session (a probe mod run with `claude -p --plugin-dir`): `$.http.fetch` of `https://raw.githubusercontent.com/rogadev/glance/main/.claude-plugin/plugin.json` returns 200 with the file, `$.process.run(['claude', 'plugin', 'list', '--json'])` exits 0, and `$.fs.read` reads the plugin's own `plugin.json`. `$.plugin.root` is the plugin's folder in the platform's own form (backslashes on Windows); a marketplace install lives under `~/.claude/plugins/cache/<marketplace>/<plugin>/<version>`. `claude plugin update <plugin>@<marketplace> --json` that fails prints one line, `{"command":"update","outcome":"failed",...,"message":"...","failureCode":"..."}`, and exits 1.
- (2026-11-08, 2.1.319) A mod hook that throws, with no `.catch` of its own, is skipped and the event goes on: in `claude plugin test`, a `command.register` that throws inside glance's `session.start` hook still let the session start. glance's hooks carry `.catch(failOpen)` anyway, so each one's fallback is written down.
- (2026-11-09, 2.1.319) `Stop` and `SubagentStop` carry `background_tasks`, the work Claude Code still has in flight, and `session_crons` (debug capture across live sessions). Each task has `id`, `type`, `status`, and `description`: a subagent is `type: 'subagent'` with the id glance tracks as `agent_id` and an `agent_type`; a background shell is `type: 'shell'` with the same id as its `backgroundTaskId` and its `command`. A `Stop` with nothing in flight has an empty list. `SubagentStop` still lists the agent that is stopping as `running`. A live `Stop` also listed a `monitor` glance had never heard start.
- (2026-11-09, 2.1.319) The end of a background shell that a **subagent** started reaches no hook. A probe subagent ran `sleep 4` in the background: its `PostToolUse` had `backgroundTaskId`, and nothing followed, though the subagent itself was told the shell completed. The shell was gone from `background_tasks` at the subagent's `SubagentStop`. Before glance read that list, three such shells (each done within seconds) held a pane working for 28 minutes until `/glance-fix`. In that day's transcripts, the 11 task notifications for main-thread work that arrived mid-turn each came with a `UserPromptSubmit`; the 3 without one were those shells.
- (2026-11-09) An idle session sends no events at all: the log shows stretches of 10 and 29 minutes with no line for a pane resting on background work. So an expiry checked only when an event arrives never repaints an idle pane, hence the mod's `Tick`.
- (2026-11-09, 2.1.321) `/glance-color` with no arguments, run in a fresh `claude -p` session, listed both colors with their defaults and the usage lines: a mod command's `{ text }` is the whole output, with no model turn. Setting and resetting a color is covered by `test/smoke.test.mjs`, not yet tried by hand in a live pane.

- (2026-11-09, 2.1.321) A monitor Claude starts with the Monitor tool reports `tool_response` `{ taskId, timeoutMs, persistent }` on its `PostToolUse`. A session with a monitor it never started (most likely a plugin's) listed it in `background_tasks` at every `Stop`, so before glance stopped adopting those for standby, four finished turns in one session stayed purple until `/glance-fix`; a `pnpm dev:start` dev server did the same after Claude handed back.
- (2026-11-23, 2.1.330) A background `pwsh -NoProfile -File compare-pillow.ps1`, a batch job Claude said it would come back to when it finished, showed needs you for the eight minutes it ran: it wasn't a wait shape, so it didn't hold standby. Jobs that run to completion now count.
- (2026-11-23, 2.1.330) In every transcript changed from 2026-11-15 to 2026-11-22 (106 transcripts, 143 background shells), 20 background shells that weren't wait shapes were still running when the turn ended, then completed and woke Claude: test, lint, and build runs, for 0 to 567 seconds each (median about 2 minutes, about 46 minutes in all) on needs you. 15 of the 20 read their own `$?`; of the 71 shells that never reported an end (dev servers, API servers, and file watchers among them), none that read `$?` was a server. Of the other 5, three piped into `tail -N` and two were test runs (`vitest --run`, a `test:*` script). Issue #22 has the commands, which `test/glance.test.mjs` checks.
- (2026-12-11, 2.1.345) A session that Windows Terminal receives through default terminal handoff (a launcher started `powershell.exe -Command "...; claude ..."`, and Windows Terminal is the system's default terminal app) has no `WT_SESSION`, `WT_PROFILE_ID`, or `TERM_PROGRAM`, yet paints normally: a screen capture showed its pane at exactly `CONFIG.workingColor` while it worked. Attached to its `claude.exe` console, `GetConsoleWindow()` returns a `PseudoConsoleWindow` whose root owner is a `CASCADIA_HOSTING_WINDOW_CLASS` window of `WindowsTerminal.exe`. The legacy console's window is a visible `ConsoleWindowClass` window of `conhost.exe`. Walking `claude.exe`'s parent processes never reaches `WindowsTerminal.exe` after a handoff, so `/glance-check` asks the console window instead (`paint.exe --host`).
- (2026-12-22, 2.1.355) A message from another session in a different permission mode (for example, one that bypasses permissions) is held for approval in a "Held message from another session" dialog, over a turn that goes on running tools underneath. It sends no `PermissionRequest`, only a `permission_prompt` notification 6 seconds after the dialog opens, and nothing in the settings hooks marks the answer. The turn's next tool event painted the pane working again 3 seconds after that notification, with the dialog still open. The engine's `session.state` (a probe mod in a live session) says `waiting`, `waitingFor: 'permission prompt'`, within 10 ms of the dialog opening. An ordinary permission prompt reports the same, and `busy` comes the moment you approve: 9 seconds before a slow approved command finished. `/config` left open past the end of a turn says `waiting`, `dialog open`. A message held by `crossSessionInbound: "hold"` in a project's settings shows only a notice, no dialog, and doesn't report `waiting`. The `held-message` live scenario covers this.
- (2026-12-22) `session.state` first exists in Claude Code 2.1.333: 2.1.332 and 2.1.319 refuse a module that names it, whole ("is not an event"), which would switch the tint off there. So the mod hooks `session.*` and checks `next.event`, which those versions accept. On them a held message still only turns the pane on its late notification, as before.

## Open questions

- The update notice is a toast raised about three seconds after a session starts. No one has seen it on screen yet in a marketplace install, in the terminal or the desktop app.
- Marketplace auto-update is described above from Claude Code's docs, not by experiment: whether it's off by default for glance's marketplace, and when an update lands once it's on.
- The `Tick` is tested with the mod test kit's clock, not yet seen live: whether a `$.clock.after` timer set from one hook still fires an hour later in an idle session, in the terminal and the desktop app. The log shows it as a `Tick` line.
- The standby color (`#29203B`, a dark purple) was picked on 2026-11-09 from mockups beside the other two states, after the first one (`#161D25`, a dimmer slate) read as too close to a near-black terminal. It hasn't been judged on a real screen across a room yet, or on a light or a non-black profile background. Change `CONFIG.standbyColor` in `glance.mjs`.
- The cron offset is taken once, when the job is created, so a recurring cron that crosses a daylight-saving change is off by an hour until it's recreated (jobs expire after 7 days anyway).
- Agent teams are untested: whether teammates send `SubagentStart`, and what `TeammateIdle` should mean for the lead's pane. `TaskCreated` and `TaskCompleted` are task-list events, not busy signals, so glance ignores them. `PermissionDenied` (a rule or auto mode refusing a tool) needs nothing: Claude keeps working.
- The title watcher depends on Claude Code's title glyphs. If a release changes them, `TitleIdle` stops firing. The log shows whether `TitleIdle` lines still appear.

## Contributing

Work happens on `dev`. `main` only takes pull requests from `dev` (a CI check enforces it). There's no release pull request: merging a `dev` pull request into `main` publishes the release itself. Conventional commit messages decide the next version.

1. Commit to `dev`, or branch from it. Write commit messages as conventional commits; for a version a.b.c, they decide the next one:
   - `feat:` (new behavior) bumps b and resets c to 0.
   - `fix:`, `perf:`, `refactor:`, and `revert:` bump c. Most releases are these.
   - `docs:`, `test:`, `ci:`, and `chore:` release nothing on their own.
   - a is never bumped automatically. To release a new major version, set it by hand in `.claude-plugin/plugin.json` on `dev` (for example `1.0.0`) and commit that: the `version` job keeps it and writes its changelog section. A breaking mark (`feat!:`, or a `BREAKING CHANGE:` footer) only lists the commit under its own changelog heading.
2. Before you push, run what CI runs:
   - `node --test test/glance.test.mjs test/schedule.test.mjs test/smoke.test.mjs test/terminal.test.mjs test/release.test.mjs`
   - `claude plugin validate .` and `claude plugin test .`
   - On Windows, `pwsh -File build.ps1 -Check`. After editing `paint.cs`, run `pwsh -File build.ps1` and commit the new `paint.exe`.
   - The mod's type-check, `npx -p typescript tsc -p .`, needs the types the engine writes to `.claude-plugin/types/` when it loads the mod, so it runs locally, not in CI.
3. Open a pull request from `dev` to `main`. CI's `version` job reads the commits since `main`, works out the next version, and commits `chore: release X.Y.Z` to `dev`: the version in `.claude-plugin/plugin.json` and a section at the top of `CHANGELOG.md` (`.github/scripts/release.mjs`). Pull `dev` before you commit again. If more commits land on `dev` while the pull request is open, the job updates that commit's version and section. With only `docs:`, `test:`, and similar commits, it commits nothing.
4. Wait for `ci ok` on the new head, then merge with a merge commit (squashing would make `dev` and `main` drift apart). The release workflow (`.github/workflows/release.yml`) then tags `vX.Y.Z` on `main` and publishes the GitHub release with that changelog section. A merge that bumped nothing publishes nothing.

The `version` job pushes to `dev` as a GitHub App, so CI runs on the new head of the pull request. A push made with the workflow's built-in token starts no workflows. To set the app up (once, in a fork or a new copy of the repo):

1. Create a GitHub App (**Settings**, **Developer settings**, **GitHub Apps**, **New GitHub App**) with no webhook, and the repository permission **Contents: Read and write**. Install it on the repository.
2. In the repository's **Settings**, **Secrets and variables**, **Actions**: add the app's client ID as the variable `RELEASE_APP_CLIENT_ID`, and a private key you generate for it as the secret `RELEASE_APP_PRIVATE_KEY`.

Without the variable, the `version` job pushes with the built-in token, and CI doesn't run on the new head. Run it by hand from the **Actions** tab (**CI**, **Run workflow** on `dev`), or push another commit with your own account.

CI (`.github/workflows/ci.yml`) runs the Node tests on Windows, macOS, and Linux with Node 20, 24, and 26, including `test/terminal.test.mjs`, which paints for real: into a pseudo-terminal on macOS and Linux (checking the exact bytes the terminal receives, through both `/dev/tty` and the ancestor fallback) and into a hidden console of its own on Windows; validates and tests the plugin; rebuilds `paint.exe` from `paint.cs` and checks that the committed `paint.exe` was built from that source (`paint.exe --source-hash`); checks `paint.exe`'s exit codes; on the `dev` to `main` pull request, commits the next version (the `version` job); and reports one `ci ok` check, which the branch rules require.

### Testing

Each layer has its own test, from the rules out to the screen:

| Layer | What it catches | Where | Runs in |
|---|---|---|---|
| Rules | The wrong state for a sequence of events | `test/glance.test.mjs`, `test/schedule.test.mjs` | CI, every system |
| Script end to end | State file, log, and `/glance-fix` output | `test/smoke.test.mjs` | CI, every system |
| Painters | The color code not reaching a terminal | `test/terminal.test.mjs` | CI, every system |
| Releases | The wrong next version, or a changelog section lost or doubled | `test/release.test.mjs` | CI, every system |
| Mod | An event not forwarded, the Desktop band, `isWorking` reporting, the `Tick` timer | `test/register.test.tsx` (`claude plugin test .`) | CI |
| What Claude Code sends | Keys and commands whose events nobody knows yet | `test/live/run.mjs` | Locally, on Windows |
| What a terminal shows | A terminal that ignores the color code | You, looking at the pane | By hand |

`node test/live/run.mjs` runs a real, interactive Claude Code session for each scenario in a minimized window, types into it without taking focus (`test/live/console.cs`, built on the fly with the `csc.exe` that ships with Windows), and checks the lines glance logged for that session. It signs in as you and spends a few cents of tokens per scenario, so CI doesn't run it. Add a scenario when you want to know what Claude Code does for some key or command, and record what you learn under "Things verified by experiment". Now and then a harness session ends on its own a second or two after its first prompt (twice in about fifteen runs, cause unknown); the scenario then fails with `SessionEnd` in its lines and prints the window's last screen, and a rerun passes. Each run removes its scratch folder and the transcript Claude Code saved for it.

### Developing locally

- Load your working copy instead of the installed plugin: point `CLAUDE_CODE_PLUGIN_DIRS` at this folder (in the `env` block of `~/.claude/settings.json`), or use `claude --plugin-dir .` for one session. Disable an installed `glance` first, since two plugins named `glance` don't load together. New sessions pick up mod edits; `glance.mjs` edits apply on the next event in every session.
- `decide()` is pure, and every rule has a test in `test/glance.test.mjs`. The cron math in `schedule.mjs` is covered by `test/schedule.test.mjs`. `test/smoke.test.mjs` runs `glance.mjs` end to end against a throwaway home folder with painting off (`GLANCE_NO_PAINT`).
- Debug: create an empty file `~/.claude/state/glance/debug` to capture raw hook inputs to `debug.jsonl` beside it. It records prompt text, so delete both when you're done.
- The default colors are in `CONFIG` at the top of `glance.mjs` (`workingColor`, `standbyColor`); `~/.claude/glance.json`, which `/glance-color` writes, overrides them on every run. Rerun `node .github/scripts/preview.mjs` after changing a default.
- Read a pane's title: `paint.exe --title <claude.exe pid>`. Stop running watchers: `Get-Process paint | Stop-Process`.

## Uninstall

Run `/plugin uninstall glance`. A pane that's tinted at that moment keeps its tint until you close it. To reset it right away, run ``[Console]::Out.Write("`e]111`a")`` in that pane.

## License

MIT. See [LICENSE](LICENSE).
