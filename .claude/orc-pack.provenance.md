# orc-pack provenance

- Pack version: 2.7.1 (released)
- Source repo: rogadev/orc-pack (https://github.com/rogadev/orc-pack)
- Source commit: c88a72a (tag v2.7.1)
- Scope: project
- Installed: 2026-12-07, by `/orc-review update` (its **Pack files first** step), so the committed `/deep-review` profile works for anyone who clones the repo. Before this, the repo ran the pack from the global `~/.claude/` install.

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
