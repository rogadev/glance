// Records one finished /orc-review of the unreleased work on the checked-out branch in
// tmp/reviews/ledger.jsonl, so any tool can tell whether the unreleased work has a review and
// whether that review still covers HEAD.
//
// orc-pack ships this file at skills/orc-review/references/ledger.mjs. /orc-review init and update
// copy it to .claude/skills/deep-review/scripts/ledger.mjs when the project keeps a record. A tool
// can take that path as the sign that it does, so don't move or rename the copy.
//
// The ledger holds one JSON object per line, oldest first:
//   at        when the review was recorded, ISO 8601 in UTC
//   base      full sha of the merge base of origin/main and head, the same for a whole batch
//   head      full sha of the last commit reviewed
//   branch    the checked-out branch
//   dirty     true when the work tree had uncommitted changes
//   verdict   "ready", "fixes", "not-ready", or "incomplete"
//   blockers, warnings, nits   how many of each the review kept, pre-existing findings left out
//   report    path of the full report, or null
// A reader must ignore fields it doesn't know.
//
// Usage (from the repo root):
//   node .claude/skills/deep-review/scripts/ledger.mjs --from <commit> --to <commit>
//     --verdict <ready|fixes|not-ready|incomplete> --blockers <n> --warnings <n> --nits <n>
//     [--report <path>]
//
// `--from` is the reviewed range's merge base and `--to` is its end, both noted when the review
// started. A line's `base` is `git merge-base origin/main <to>`: every review of one batch shares
// it, and a release moves it, which starts the next batch with nothing to clear.
//
// A review that didn't cover the whole batch on this branch (another branch's commits, or only
// the last few) is not recorded, because its verdict says nothing about the rest. Neither is any
// review in a repo with no origin/main, or one where the ledger isn't gitignored. Each case
// prints why and exits 0. A bad argument or a failed git command exits 1.

import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { parseArgs } from "node:util";

const VERDICTS = ["ready", "fixes", "not-ready", "incomplete"];
const LEDGER = "tmp/reviews/ledger.jsonl";

function fail(message) {
  console.error(`ledger: ${message}`);
  process.exit(1);
}

function skip(reason) {
  console.log(`ledger: not recorded, ${reason}`);
  process.exit(0);
}

function git(...args) {
  return execFileSync("git", args, { encoding: "utf8" }).trim();
}

// For the git commands that answer yes or no with exit code 0 or 1.
function gitSays(...args) {
  const { status } = spawnSync("git", args);
  if (status !== 0 && status !== 1)
    throw new Error(`git ${args.join(" ")} failed`);
  return status === 0;
}

function readArgs() {
  const names = [
    "from",
    "to",
    "verdict",
    "blockers",
    "warnings",
    "nits",
    "report",
  ];
  const options = Object.fromEntries(
    names.map((name) => [name, { type: "string" }]),
  );
  const { values } = parseArgs({ options });
  for (const name of names) {
    if (name !== "report" && !values[name])
      throw new Error(`--${name} is required`);
  }
  if (!VERDICTS.includes(values.verdict)) {
    throw new Error(`--verdict must be one of ${VERDICTS.join(", ")}`);
  }
  for (const name of ["blockers", "warnings", "nits"]) {
    if (!/^\d+$/.test(values[name]))
      throw new Error(`--${name} must be a whole number`);
  }
  return values;
}

function commit(rev) {
  return git("rev-parse", "--verify", "--end-of-options", `${rev}^{commit}`);
}

try {
  const args = readArgs();
  process.chdir(git("rev-parse", "--show-toplevel"));
  if (!gitSays("check-ignore", "-q", LEDGER))
    skip(`${LEDGER} isn't gitignored`);
  if (
    !gitSays("rev-parse", "--verify", "--quiet", "refs/remotes/origin/main")
  ) {
    skip("there is no origin/main to measure the unreleased work from");
  }

  const from = commit(args.from);
  const head = commit(args.to);
  const base = git("merge-base", "origin/main", head);
  if (!gitSays("merge-base", "--is-ancestor", head, "HEAD")) {
    skip("the reviewed commit isn't on the checked-out branch");
  }
  if (base === head) skip("the reviewed commits are already on origin/main");
  if (!gitSays("merge-base", "--is-ancestor", from, base)) {
    skip("the review covered only part of the work that isn't on origin/main");
  }

  const entry = {
    at: new Date().toISOString(),
    base,
    head,
    branch: git("rev-parse", "--abbrev-ref", "HEAD"),
    dirty: git("status", "--porcelain") !== "",
    verdict: args.verdict,
    blockers: Number(args.blockers),
    warnings: Number(args.warnings),
    nits: Number(args.nits),
    report: args.report ?? null,
  };
  mkdirSync(dirname(LEDGER), { recursive: true });
  appendFileSync(LEDGER, `${JSON.stringify(entry)}\n`);
  console.log(
    `ledger: recorded ${entry.verdict} at ${head.slice(0, 7)} in ${LEDGER}`,
  );
} catch (error) {
  fail(error.message);
}
