# Investigate intermittent tests from saved results

From the repository root with the pinned Node, read a local JSON array:

```sh
node scripts/flaky-tests.mjs history.json
```

This is an offline report, not a gate. Exit 0 means the input was processed,
not that tests passed. Keep the original verdicts and logs. No tests run, no
URLs are fetched, and no issue or suite configuration is changed.

## Prepare one workspace at a time

Use existing **Focused checks and local package** job logs and matching Actions
attempt metadata from this repository. Save one object per attempt with all
available cases for the chosen workspace. For example, this **synthetic** input
reports `insufficient` (not a real job or incident):

```json
[
  {
    "run": "10",
    "attempt": "1",
    "job": "20",
    "logSha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    "checkout": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
    "workspace": "root",
    "platform": "ubuntu-24.04-x64/image-1",
    "toolchain": "node 24.22.3 npm 11.19.1",
    "options": "verify/default",
    "conclusion": "failure",
    "cases": [{ "id": "test/sample.test.mjs :: example", "outcome": "fail" }]
  }
]
```

- Copy the run ID, attempt number and job ID as positive decimal strings from
  the executed job, not a carried-over result. Hash the entire timestamped job
  log, not its ZIP or extracted case lines. For a saved UTF-8 `job.log`:
  `node -e "const s=require('node:fs').readFileSync('job.log','utf8'); console.log(require('node:crypto').createHash('sha256').update(s.replace(/\r\n/g,'\n')).digest('hex'))"`.
- Use the **actual clean checkout** (40 lowercase hex digits after checkout's
  `git log -1 --format=%H`, possibly a merge commit), not a branch or PR head.
  Record OS-release-architecture/image-version from runner setup and exact
  versions from tool setup and checks: `node X.Y.Z npm X.Y.Z` for `root` or
  `frontend`, `rustc X.Y.Z cargo X.Y.Z` for `rust` (verify the effective compiler).
  Use `command/settings` for `options`: `verify/default` only for unchanged
  source verification with that checkout's standard flags and environment.
  Distinguish overrides, filters, features, threads and other material settings;
  never copy secrets. Don't infer observed versions from today's pins.
- Use the **Verify source** step, not focused coverage or packaging. In
  `desktop/scripts/check-tests.mjs` the first Node TAP block is root, the second
  frontend. Map `ok`/`not ok` to `pass`/`fail` only for completed named cases.
  Match the literal title uniquely to `path :: title` at that checkout, including
  `desktop/` for frontend. For Rust match the complete libtest block to its
  Cargo harness and use `target/kind :: qualified::name` with `ok`/`FAILED`.
  Check totals against the corresponding runner summary. Never infer a case
  from job color, a failed file, missing output, skips or TODOs. Leave `cases`
  empty if none are attributable. A failed job may include passing cases.
- Use `success` or `failure` for completed jobs. `cancelled`, `timed_out`,
  `infrastructure` and `skipped` records are counted as excluded and ignored
  even if they contain partial output. If identity or attribution is uncertain,
  leave the observation out and record the gap alongside the input. Use `[]`
  if nothing qualifies. The script checks structure, not log authenticity.

Repeated run/attempt, job ID, log digest or case within an accepted attempt
invalidates the input (nonzero exit); reconcile copies against the originals.
Each distinct checkout, workspace, platform, toolchain, options and case tuple
has its own group. `history: comparable` means at least one group has two or
more observations. Others remain `insufficient`. `consistent` can mean repeated
failures; deterministic Canvas failures alone are not evidence of flakiness.
`suspected` means both outcomes occurred, not that the cause is known.

## Triage without weakening checks

Copy one suspected group into the investigation record below. Review both job
links, the failing assertion, setup, ordering and dependencies. Rule out input
drift and infrastructure first. For a confirmed case, assign an owner and link
an authorized issue. Isolate it **in the investigation** by its exact ID, keep
its evidence separate from unrelated failures, and inspect shared state, clocks
and fixtures. Keep it discovered, counted and blocking in the normal suite.
Never skip, allow failure, retry to get green or auto-file. Use only results
from independently authorized work.

```text
State / date: suspected | confirmed | explained | resolved
Owner / issue URL:
Input archive reference / report revision / exact group identity:
Pass and fail attempts, job links, log digests and assertion location:
Missing evidence / alternative causes checked:
Isolation notes / cause / corrective change / regression check:
Exit: owner verifies cause and reviewed fix or documented non-flake explanation;
      link subsequent normal gate evidence with the case still counted and
      blocking, record resolution date and reopen on recurrence.
```
