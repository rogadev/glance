# One branch per change

Read this only when `SKILL.md`'s step 0 settled on the **branch per change** model. The target is the branch the pull requests merge into. Everything in `SKILL.md` still applies, except where this file says otherwise.

## Branches

- **Give each issue its own branch,** cut from the target after a fetch: `git switch --no-track -c <branch> origin/<target>`. Name it by the pattern the repo's docs give, else `fix/<number>-<slug>` for a bug and `feat/<number>-<slug>` for anything else, without the number for a text request.
- **Stack an issue that an earlier one in this run blocks:** cut its branch from that issue's branch, and say so in the plan and the report.
- **Record each branch's `<start>`,** the commit it was cut from, in `orc-run.md`.
- **The branch already exists,** locally or on the remote: reuse it when every commit on it beyond the target is for this issue. Otherwise stop and ask.
- **An open pull request by someone else covers the issue** (`gh pr list --state open --search "<n>"`, then read what it finds): drop the issue, and name the pull request in the report.
- **Switching changes the files every session in this checkout sees.** When the checkout has uncommitted changes at the start of the run, stop and ask instead of switching. End on the branch the run started on.
- **An issue set aside** (step 3) leaves its branch when it holds a commit; otherwise delete the branch. Carry on from the target.
- **A run that fixes a review's findings,** such as `/fix`, makes no branch: it stays on the checked-out branch, the one that was reviewed, and commits there.

## Checks

Run the ready check on each branch after its commit, before you switch away, because each branch is what gets merged. These replace step 4's single check over the run. Fix what one finds on that branch.

## Push

- **Ask once for the whole run,** naming every branch: "Do you want me to push `fix/12-login-loop` and `feat/15-csv-export`?"
- **The target moved since a branch was cut:** apply the landing rule in **When the owner says push** to that branch, with its own `<start>`. A branch stacked on one you rebased is rebased onto it the same way, with its own `<start>` and that branch in place of `origin/<target>`. Leave a branch that was already pushed as it is, because rebasing it would need a force-push.
- **Push each branch** with `git push -u origin <branch>`, after checking that `git log --oneline <start>..<branch>` lists only this run's commits.

## Pull requests

After the push, offer one pull request per branch, in one question. Open them when the owner says yes, or without asking when the request already asked for them. When the owner declines, the branches stay pushed and the report lists them.

- Use the repo's pull request template when it has one, and pass the body with `--body-file`.
- Open the body, or the template's summary section, with one bold sentence of 15 words or fewer on what changes for people, in plain words, then one short bullet each for **Why** and **What you'll notice**. Say only what is happening there, not what the change leaves out. The technical detail follows in full.
- Every checkbox is ticked when the pull request opens, because nobody comes back to tick one later. A box records something done in this change. Write a step that comes later, such as a check on the deployed site, as a plain bullet, and put it in the report to the owner. In the repo's template, tick what is done and turn what isn't into plain text, unless the repo's docs or a workflow say something reads the empty box.
- The body has `Closes #<n>` when every `Done when` line holds, else `Refs #<n>`.
- A stacked branch's pull request targets the branch it was cut from (`--base <that branch>`), and its body says which pull request to merge first.

Never merge one.

## Issues

Close nothing at the push: GitHub closes each issue when its pull request merges. Comment on each one with its branch, its pull request when there is one, and the summary, proof, and choices the closing comment in `SKILL.md` carries. An epic stays open too, because its children do; say so in the report.

The bold done line names each branch, for example **Done: 2 branches pushed, 2 pull requests open. This run is complete.**

## A review in the same session

When the owner asks for one, review each branch in turn, from its `<start>`. Fix a finding on the branch that was reviewed. When another unpushed branch is stacked on it, rebase that one onto the fixed branch.
