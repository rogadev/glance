# orc-pack provenance

- Pack version: 2.12.0 (released)
- Source repo: rogadev/orc-pack (https://github.com/rogadev/orc-pack)
- Source commit: 9e5a154 (tag v2.12.0)
- Scope: project
- Installed: 2026-12-07, by `/orc-review update` (its **Pack files first** step), so the committed `/deep-review` profile works for anyone who clones the repo. Updated 2026-12-28. Before this, the repo ran the pack from the global `~/.claude/` install.

## 2026-12-28 update (v2.7.1 -> v2.12.0)

Applied by `/orc-review update`. Before copying, every installed pack file was compared with the v2.7.1 tag: none differed, so there were no local edits to keep. Then every file under the v2.12.0 kit's `skills/` and `agents/` (tag v2.12.0, commit 9e5a154) was copied over the install. The same run moved the review profile from template 6 to 9 and added the review ledger script.

- Added (6):
  - agents/change-reviewer.md
  - skills/orc-review/references/ledger.mjs
  - skills/orc-review/references/setup.md
  - skills/orc/references/branches.md
  - skills/orc/references/progress-bar.md
  - skills/orc/references/sessions.md
- Overwritten (43): 38 with content changes, and 5 where only the `pack:` marker moved (agents/fallow.md, agents/lint.md, agents/test.md, agents/typecheck.md, skills/retro/SKILL.md).
- Removed or renamed (0): none.
- Unchanged: 6 reference files already matched the kit.
- Declined: none.
- Fallow: not changed or vetted by this run. The global fallow CLI is 3.59.1; the latest on npm is 4.1.0, and its vet is pending.
- Verification: `check-install.mjs <kit v2.12.0> .claude` printed `RESULT: PASS`.

## 2026-12-07 update (v2.7.0 -> v2.7.1)

Applied by `/update-orc`. Before copying, every installed pack file was compared with the v2.7.0 kit (`check-install.mjs` against the v2.7.0 tag): none differed, so there were no local edits to keep. Then every file under the v2.7.1 kit's `skills/` and `agents/` (tag v2.7.1, commit c88a72a) was copied over the install. The review template stays at 6, so the review profile needs no change.

- Content changed (6):
  - skills/orc-review/SKILL.md
  - skills/orc-review/references/profile-template.md
  - skills/orc/SKILL.md
  - skills/retro/references/usage.mjs
  - skills/shipcheck/references/smoke-runner.mjs
  - skills/triage/references/snapshot.mjs
- Marker only, `pack: orc-pack@2.7.0` -> `pack: orc-pack@2.7.1` (25): every other marked skill and agent file.
- Added (0):
  - none
- Removed, a pack-marked file the kit no longer ships (0):
  - none
- Unchanged: 18 reference files already matched the kit.
- Files under names the pack doesn't use were left as they are.
- Verification: `check-install.mjs <kit v2.7.1> .claude` printed `RESULT: PASS`.

## 2026-12-07 install (v2.7.0)

No pack file existed in the repo before this install, so nothing was overwritten, replaced, or backed up, and no repo file sat at a pack name.

- Copied (49): every kit file under `skills/` and `agents/`.
- Declined: none.
- Fallow: not installed by this run. The fallow CLI 3.43.1 is already installed globally with npm and the `fallow` agent uses it, so no `dependency-vetter` run was made.
- Files under names the pack doesn't use were left as they are.
- Formatter ignores: none needed. The repo has no formatter (no Prettier, Biome, oxfmt, or dprint config, no `package.json`, no lint-staged or pre-commit hook, and no format check in CI), so nothing can rewrite a pack file.
- Verification: `check-install.mjs <kit v2.7.0> .claude` printed `RESULT: PASS`.
