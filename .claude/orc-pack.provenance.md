# orc-pack provenance

- Pack version: 2.7.0 (released)
- Source repo: rogadev/orc-pack (https://github.com/rogadev/orc-pack)
- Source commit: 066edb6 (tag v2.7.0)
- Scope: project
- Installed: 2026-12-07, by `/orc-review update` (its **Pack files first** step), so the committed `/deep-review` profile works for anyone who clones the repo. Before this, the repo ran the pack from the global `~/.claude/` install.

## 2026-12-07 install (v2.7.0)

No pack file existed in the repo before this install, so nothing was overwritten, replaced, or backed up, and no repo file sat at a pack name.

- Copied (49): every kit file under `skills/` and `agents/`.
- Declined: none.
- Fallow: not installed by this run. The fallow CLI 3.43.1 is already installed globally with npm and the `fallow` agent uses it, so no `dependency-vetter` run was made.
- Files under names the pack doesn't use were left as they are.
- Formatter ignores: none needed. The repo has no formatter (no Prettier, Biome, oxfmt, or dprint config, no `package.json`, no lint-staged or pre-commit hook, and no format check in CI), so nothing can rewrite a pack file.
- Verification: `check-install.mjs <kit v2.7.0> .claude` printed `RESULT: PASS`.
