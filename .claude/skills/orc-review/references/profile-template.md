---
name: deep-review
description: Deep review of a branch or range in <project> (<framework> on <platform>), sized to what changed. Use when the user says "/deep-review", "review my branch", "review dev before the PR", or "is this ready to merge".
argument-hint: "[ref | a..b | #PR | working] [quick | full] [auto]"
based-on: orc-review@<version>
template: <current review template number from template-changes.md>
template-reviewed: <the same number>
---

# Deep review: <project>

This is a project profile for orc-pack's `orc-review` skill. First check that this repo's own `.claude/` holds `skills/orc-review/SKILL.md`, `skills/orc/references/standards/`, and, in `agents/`, every generic lane `orc-review` dispatches (`quality-reviewer`, `security-reviewer`, `architecture-reviewer`, `ui-reviewer`, `test-coverage-reviewer`, `comment-reviewer`, `change-reviewer`, `fallow`, `usages`, `verifier`, `lint`, `typecheck`, and `test`). When any is missing, even if `~/.claude/` or a plugin has it, stop: name the missing pieces, say the fix is `/orc-review update`, which installs them at project scope to commit with this profile, and run no lanes. Never run a partial review. Otherwise invoke the `orc-review` skill with `$ARGUMENTS (profile: .claude/skills/deep-review/SKILL.md)` and run its workflow with the profile below. Edit only the profile; the workflow lives in `orc-review` and updates with the pack. The pack's generic lanes are the base; **Repo lanes** adds this project's specialists only where the base is thin.

## Stack

- **Framework:** <name and installed major version>, playbook `frameworks/<name>.md`
- **Platform:** <deploy target>, playbook `platforms/<name>.md`, or none
- **Run locally:** `<command>` at `<url>`
- **Default mode:** <optional: `quick`, `full`, or a size rule such as `quick below 5 files`; delete the line to run the standard depth>

## Checks

Check-only commands for the gate. **When** is `always`, a path condition, or `remind` (the review never runs it; when the condition's paths change, `/fix` runs it after its fixes, unless it's on **Never run**, loses data, spends money, or needs a person: then the report names it for you). The `install` row is the frozen install orc-review runs inside a range's worktree, never a link to another checkout's install.

| Check     | Command     | When     |
| --------- | ----------- | -------- |
| install   | `<command>` | worktree |
| lint      | `<command>` | always   |
| typecheck | `<command>` | always   |
| test      | `<command>` | always   |

**Never run:** <commands that rewrite files or data, for example a `ready` script that formats, or a seed that wipes the database>.

## Platform constraints

<Facts from the deploy config and docs that decide server findings: upstream timeouts, replica count (in-memory state is per pod), gateway or session behaviour, body limits, what the app must not break. Write "None known" rather than guess.>

## Risk map

Each row tells orc-review which surface a path is, and a path may sit in several rows (an auth endpoint is both Trust boundary and Server); the lanes come from orc-review's rules for every surface a changed file touches. **Surface** is one of orc-review's nine (Docs, Comments, Tests, UI, Logic, Server, Data, Trust boundary, Config and infra), optionally with a label in parentheses, for example `Server (API contract)`. A labelled row only attaches its repo lanes to those paths and never classifies them, so the generic lanes are unaffected. **Extra lanes** names repo lanes that run on top when a row matches. A path no row matches is classified by the generic rules. Paths are globs that exist in this repo, except a framework file convention the repo hasn't used yet, marked `(none yet)`; write `None` in a row that doesn't apply, with the reason. A row never hides Logic: a file whose hunks change behavior is also Logic, whatever rows match it.

| Surface          | Paths                                                                               | Extra lanes |
| ---------------- | ----------------------------------------------------------------------------------- | ----------- |
| Trust boundary   | <auth module, server hooks or middleware, endpoints, actions, webhooks, env access> |             |
| Server           | <routes, services, jobs>                                                            |             |
| Data             | <schema, migrations, query modules; or None: no database>                           |             |
| UI               | <components, pages, styles, tokens, copy>                                           |             |
| Config and infra | <framework config, CI workflows, deploy config>                                     |             |

## Repo lanes

<Optional. Leave empty when the generic lanes cover this project. Each lane is an agent in `.claude/agents/` that follows orc-review's repo-lane contract (`orc-review/references/lane-template.md`). **Owns** is what it reviews in depth, so the verifier merges duplicates toward the owner. **Runs when** is a condition on the change, or `always`, which means whenever one of the lane's risk-map rows matches; a lane with no risk-map row runs on any change outside the docs-only and tests-only shortcuts when its condition holds. **Standards** are the orc standards and playbooks it gets.>

| Lane | Owns | Runs when | Standards |
| ---- | ---- | --------- | --------- |

## Ignore

Paths left out of the diff the reviewers read: <generated types, vendored code, build output that is committed, a committed agent-memory directory>. Never list orc-pack's skills, agents, or provenance file: the review leaves them out on its own.

## Architecture

<Three to eight lines: the layers, where each kind of code lives, and the boundaries a change must respect. Note here where the installed framework version or the repo's tooling overrides a rule in the playbook or the standards.>

## Intentional non-issues

<Patterns that look wrong to a generic reviewer but are deliberate here, each with its reason. Leave empty rather than guess.>

## Extra focus

<Optional. One block per lane or group of lanes, headed `### <lane>[, <lane>]: <topic>`, with an optional `Paths:` line (globs the block applies to) and an optional `Reference:` line (a file under `.claude/skills/deep-review/references/` the lane reads first). For example:

### security-reviewer: trust model

Reference: `.claude/skills/deep-review/references/security.md`

- Blocker: every `+page.server.ts` load checks `locals.user`.

A bullet that starts with `Blocker:` or `Warning:` fixes the severity of a finding that breaks it.>

## After verification

<Optional. A repo agent that runs after the verifier, for example one that rewrites verified findings in plain language with a fix order: the agent, when it runs (for example "at least one Blocker or three Warnings"), and what its answer replaces in the report. The review routes anything else it raises, such as a note that disputes a finding, so name no report section for it. Delete the section to skip it.>

## Report destination

Save each report to `tmp/reviews/`, then record the review with the command below. The review fills in the angle brackets each time it runs, so they stay as they are here.

```bash
node .claude/skills/deep-review/scripts/ledger.mjs --from <merge base> --to <end sha> --verdict <ready|fixes|not-ready|incomplete> --blockers <n> --warnings <n> --nits <n> --report <saved report>
```

**Ready to merge** is `ready`, **Ready after small fixes** is `fixes`, **Not ready** is `not-ready`, and **Review incomplete** is `incomplete`.

## Declined template changes

<Written by `/orc-review update` only, and never read by the review. One line per review template change the user chose not to apply, so no later refresh proposes it again: `- <id> <title>: <the user's reason, or "no reason given">, <yyyy-mm-dd>`, with the id from `orc-review/references/template-changes.md`. Delete a line to have the next refresh offer that change again. Delete the section when it is empty.>
