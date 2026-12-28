# Review template changes

**Current review template: 9.**

The review template is `profile-template.md` and `lane-template.md` together: the shape of a project's profile and of its repo lanes. Its number moves only when a change would make an existing profile or lane read differently or miss something, which is rare; pack releases that change anything else leave it alone. It is not the pack version.

A profile records two numbers in its frontmatter:

- `template: <n>` — the template version the profile and its repo lanes were last built or refreshed to. A refresh applies the notes after this number.
- `template-reviewed: <n>` — the latest template version the user has decided on, by refreshing with `/orc-review update` or by `/orc-review dismiss`. `/orc-review` suggests a refresh only when the current template is greater than both.

**A profile with no `template:` line** predates these numbers: take its number from its `based-on: orc-review@<version>` line (before 1.20.0 is 1, 1.20.x is 2, 1.21.x is 3), and treat `template-reviewed` as the same number.

Each section below lists, for one template version, what an existing profile or lane needs, so a refresh carries it over instead of guessing. Every item has an id (`<n>.<k>`) that the profile's **Declined template changes** section can name. Read them oldest first, starting after the profile's `template` number.

## Template 2 (orc-review 1.20.0)

**Summary:** sections for checks, platform constraints, and repo lanes; labelled risk-map rows; a fixed Extra focus format.

- **2.1 Checks:** move check commands written in prose into the **Checks** table (`always`, a path condition, or `remind`), and list commands that write under **Never run**.
- **2.2 Platform constraints:** move deploy facts (upstream timeouts, replica count, gateway behaviour, body limits) into **Platform constraints**, from wherever the profile or its lanes wrote them.
- **2.3 Repo lanes:** list each project-owned lane under **Repo lanes** with its **Owns**, **Runs when**, and **Standards**, moving a bracketed run condition out of an **Extra lanes** cell into **Runs when**. Rewrite each lane to `lane-template.md` rather than prepending an adapter.
- **2.4 Labelled rows:** a labelled risk-map row such as `Logic (client)` now only attaches its repo lanes and no longer classifies files. For each labelled or non-standard row, name the paths whose surface changes, and add an unlabelled row where the user wants the old surface kept. Report every surface change.
- **2.5 Extra focus:** turn bold lane lead-ins into `### <lane>[, <lane>]: <topic>` headings, with optional `Paths:` and `Reference:` lines.
- **2.6 Workflow additions:** move steps the profile added after the review into **After verification**, and a saved-report folder or ledger command into **Report destination**.

## Template 3 (orc-review 1.21.0)

**Summary:** an install check for range worktrees, an optional Default mode, fixed severities in Extra focus, and lanes that read the range's own tree.

- **3.1 Install check:** add an `install` row to **Checks** (When `worktree`) with the repo's frozen install, from the lockfile's package manager.
- **3.2 Default mode:** offer an optional **Default mode** line under **Stack** (`quick`, `full`, or a size rule such as `quick below 5 files`); suggest it when a typical change runs more than eight lanes.
- **3.3 Framework conventions:** keep a glob for a framework file convention the repo hasn't used yet, marked `(none yet)`, instead of dropping it.
- **3.4 Fixed severities:** an Extra focus bullet may start with `Blocker:` or `Warning:` to fix that rule's severity; offer it for rules the user treats as release blockers.
- **3.5 Repo lanes `always`:** a **Runs when** of `always` means whenever one of the lane's risk-map rows matches; rewrite a blank cell or an equivalent condition to it.
- **3.6 Lane brief and report:** rewrite each repo lane's **Your brief** and **Report** to the current `lane-template.md`: it reads code in `Tree` when present, `Project` and `Ownership` arrive as files, it cites lines in the file, never in the diff, calls only added lines introduced, names unread files under `Not read:`, and honours a fixed severity. Delete facts the profile's Platform constraints or Architecture hold from the lane body.
- **3.7 Local workarounds:** remove patches a profile or lane added for 1.20.0's gaps (a **Local workarounds** or **Workflow notes** section, `Tree:` and `Base:` paragraphs, line-number rules) that this template now covers, and keep any it doesn't.

## Template 4 (orc-review 1.22.0)

**Summary:** repo lanes write their findings to a report file and reply with one line, so the verifier reads them and orc-review never relays them.

- **4.1 Report file:** give each repo lane the `Write` tool, limited in its **Read-only** paragraph to the brief's `Report` file, add `Report` to **Your brief**, and rewrite its **Report** section to the current `lane-template.md`: findings go to the file, and the reply is one line with the counts and the path. A lane left as it is still works: orc-review passes its reply to the verifier, at the cost of the orchestrator copying the findings.

## Template 5 (orc-review 2.0.1)

**Summary:** the profile stops, rather than running a partial review, when the review suite isn't in the repo's own `.claude/`.

- **5.1 Review suite guard:** replace the profile's opening hand-off paragraph with the current `profile-template.md` one, which first checks that the repo's `.claude/` holds `orc-review`, orc's standards, and every generic lane, and stops naming what's missing when it doesn't. Setup's **Pack files first** step installs those files in the same run, so commit them with the profile. Keep the rest of the paragraph as the profile has it.

## Template 6 (orc-review 2.7.0)

**Summary:** the review decides where every item in its report goes, so a profile and its agents describe an item without sending it to a report section.

A profile left as it is still works: the review reads a line that sends an item to a section as saying what the item is, and routes it itself.

- **6.1 Remind checks:** replace the `remind` wording in the **Checks** paragraph with the current `profile-template.md` sentence: the review never runs a `remind` check, and `/fix` runs it after its fixes when the condition's paths change. Keep the rest of the paragraph.
- **6.2 Report sections:** find each line in the profile, its references, its repo lanes, and its **After verification** agent that sends an item to a report section, most often **Needs your attention**: an `Advisor note:`, a check that did not run cleanly, a lane edited this session. Rewrite each to say what the item is and leave out the section; an `Advisor note:` that disputes a finding is one the review settles. Report each line changed.

## Template 7 (orc-review 2.10.0)

**Summary:** a repo lane with a shell gets the profile's **Never run** list in its brief.

A profile left as it is still works, and so does a lane, because the brief's line explains itself.

- **7.1 Never run line:** in each repo lane whose tools include `Bash`, add `Never run` (commands you never run) to **Your brief**, as the current `lane-template.md` has it. A lane without `Bash` needs nothing.

## Template 8 (orc-review 2.11.0)

**Summary:** the review leaves out orc-pack's own files by itself, so a profile no longer lists them.

A profile left as it is still works: an entry that repeats the rule, or names a pack path that no longer exists, does nothing.

- **8.1 Pack files in Ignore:** in the profile's **Ignore** section, delete every entry for orc-pack's own files (its skill directories, its agent files, and `.claude/orc-pack.provenance.md`), with any sentence about keeping that list up to date, such as "When an update adds a skill or agent, add it here too". Keep every other entry, a repo lane, the profile, and `.claude/agent-memory/` included. When an entry's glob covers pack files and project files together, such as `.claude/**`, keep it and name it in the report.

## Template 9 (orc-review 2.11.0)

**Summary:** an optional record of each finished review, so a status display can tell whether unreleased work has been reviewed; repo lanes move to the 5.6 models.

A profile left as it is still works, and keeps no record. A repo lane left as it is keeps running on the model it names.

- **9.1 Review ledger:** offer to keep a record of finished reviews, as the **Review ledger** paragraph of `setup.md`'s **Init** does. On a yes, carry out that paragraph: copy the script, write the **Report destination** section from the current `profile-template.md`, and add the ignore lines. A report folder the profile already names stays; the ledger is always `tmp/reviews/ledger.jsonl`. A script already at `.claude/skills/deep-review/scripts/ledger.mjs`, and the command that runs it, are replaced, because an older script records whatever `HEAD` is rather than the range that was reviewed. A ledger file that already exists stays. On a no, change none of these.
- **9.2 Repo lane models:** in each repo lane's frontmatter, change `model: claude-opus-5-5` to `claude-opus-5-6` and `model: claude-sonnet-5-5` to `claude-sonnet-5-6`. Keep its `effort`. Leave a lane that names any other model, and name it in the report.
