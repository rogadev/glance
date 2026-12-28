# Progress bar

When the [paceline](https://github.com/rogadev/paceline) `progress_*` tools are available, mirror the run as a status-line bar. Without them, skip this file silently and never install, mention, or ask about them. If they are deferred, load all five (`progress_start`, `progress_step`, `progress_add_steps`, `progress_label`, `progress_finish`) in one tool search during step 1. Send each call in the same message as a tool call you are already making; the tool search is the only bar call that may stand alone. If a call fails, drop the bar and carry on.

Paceline only appends steps and never reshapes one, so start small and add the rest once the plan is approved.

- **Start** in step 1, once `$ARGUMENTS` parses: one `progress_start` named `orc` (`orc #356` for a single issue, `orc: <short title>` for a text request), with one step: `id` `plan`, `label` `plan`, `weight` 1, `stages` `["resolve", "plan", "go-ahead"]`. Move it to `resolve` at once, to `plan` when you start reading for the plans, and to `go-ahead` when you end the turn to wait. A single small issue or a text request, which need no go-ahead, skips that stage.
- **After the go-ahead** (or once the plan is shown, when none is needed), mark `plan` done and append with `progress_add_steps`:
  - One step per approved issue, in build order: `id` `i356`; `label` `#356` plus a word or two of its title (for a text request's items, `id` `t1` and `label` `T1` plus a word or two); `weight` 1 for a small change, 3 for anything larger, 5 for a schema change or a change across several areas; `stages` `["test", "build", "look", "commit"]`, without `look` when the issue changes no UI.
  - `id` `ready`, `label` `ready check`, `weight` 1, `stages` `["check", "fix"]`.
  - `id` `land`, `label` `push`, `weight` 1, `stages` `["push", "close"]`.
  - `id` `review`, `label` `review`, `weight` 2, `stages` `["round 1", "fix 1", "round 2"]`.
  - Mark an issue the owner dropped `skipped`, and one you set aside `blocked`, then carry on with the next step.
- **One branch per change** (`branches.md`): each branch's ready check is part of its issue's `commit` stage, so mark `ready` done once the last branch passes. `land`'s `close` stage covers the comments and the pull requests.
- **Advance** with `progress_step` as the work moves: an issue's stages as you reach them, then `done` when it commits; `ready` through `check` and `fix`, then done.
- **At the report**, when the push is still waiting on the owner, leave `land` and `review` pending and set `progress_label` to `push needed`. Don't finish the run: the open bar is how the owner sees that the batch still needs its push.
- **Push** (at the owner's word, or before the report when the request already said to push): move `land` to `push`, then to `close` while you comment on and close issues, then done; with nothing to close, it's done once the push lands. The review runs in another session, so mark `review` `skipped` and finish. If the owner asks for the review here instead, work `review` as below; when that comes before the push, leave `land` pending until the push.
- **Review:** clear the label (`progress_label` with an empty string), then move `review` to `round 1` when the review starts, `fix 1` when you fix its findings, `round 2` for the re-review, and done. A review with nothing to fix goes from `round 1` to done.
- **Finish** with `progress_finish done` once `land` and `review` are both done, or once the owner says they're finished (mark whichever of `land` and `review` is still pending `skipped` first). Only when the whole run stops, mark the step in flight `blocked`, set `progress_label` to the reason in a few words, and call `progress_finish halted`.
- **New issues mid-run** (the owner adds one): mark the current `ready`, `land`, and `review` steps `skipped`, then `progress_add_steps` with the new issue followed by fresh `ready-2`, `land-2`, and `review-2`.
