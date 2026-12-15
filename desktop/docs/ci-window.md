# Required CI: one window, two decisions

From the repository root with Node 24, replay the frozen audit without GitHub access:

```sh
node scripts/ci-window.mjs replay test/fixtures/ci-window.json
node --test --test-reporter=tap test/ci-window.test.mjs
```

For a fresh sample, use an authenticated `gh` with read access to Workflow Factory
and a local Git checkout containing the current main history. Choose a new receipt
path outside the checkout; the collector refuses to overwrite an existing file.

```sh
node scripts/ci-window.mjs collect ../ci-sample.json
node scripts/ci-window.mjs replay ../ci-sample.json
```

Both print the same JSON report. Collection only makes GitHub REST GETs. It pins
`tehioant/workflow-factory` main once, then walks its 20 newest first-parent
non-empty integrations in local Git, newest first. The repository has no release bot or tag-only version bumps; revisit eligibility before introducing either. No fetch, workflow dispatch, logs,
retries or tracker changes. Missing local history, API failures, incomplete
pages (100-item limit), ambiguous PR associations or unreviewed workflow trees
stop collection rather than silently dropping changes. A successful command
means a report was produced, not that either target was met.

## What counts

- Count each main integration once, including dependency changes. Match the
  merged PR by main base and merge commit, then use its exact head, branch and
  `pull_request` runs (and PR number if Actions supplies it). Require each
  job to finish strictly before merge. Never substitute a later main run.
  Without a matching PR, only a `push` on main at that exact SHA qualifies.
- Map `git rev-parse COMMIT:.github/workflows` to the reviewed historical
  matrix in `scripts/ci-window.mjs`. Intel ends at `e00bccf`, Apple Silicon at
  `149b617`. Coverage was introduced at `9629f82` but required starting at
  `f9f7ff3`. Workflow lint joins Ubuntu at `5dee7af`; the bundle check joins at workflow tree `ceb9cbb`. Review job names, gate
  steps and comparability before adding a new tree; never infer requirements
  from which jobs happened to run. This measures historical evidence, not live
  ruleset enforcement or checkout-tree equivalence.
- Ignore retries started at or after merge before saving the sample. Read the earlier attempt’s conclusion and include historical check IDs, not just the latest. An attempt started before merge but not finished in time cannot earn a pass.
- Keep the latest eligible execution per required job in the same run, matching its
  check ID, head, name and URL. Retain the original execution link when a
  retry copies a successful interval. Check the CI conclusion, but only the
  required coverage job in the shared security workflow. Failed or cancelled
  work is non-green; absent or ambiguous runs, incomplete steps, missing
  checks and invalid or late intervals cannot establish a pass.
- Adoption needs **16/20** complete passes. For each pass, measure seconds
  from earliest required start through latest required finish, including
  gaps between attempts. Do not sum durations or measure just the retry.
  `missingObservations` includes both failed and unverified changes. Publish
  a median only with **20/20** comparable Ubuntu-only packaging + coverage
  spans; exactly 600 seconds is not under ten minutes. Null means unknown.

## Frozen audit

The fixture projects the GitHub PR, run, attempt-job and check metadata behind
`CI-window.csv` at `5dee7af367aea61b6c5891a8ab1248f5c388acd8`, including
[attempt 1](https://github.com/tehioant/workflow-factory/actions/runs/48894457779/attempts/1)
for the partial retry on #61. Its carried jobs make the span 1,277 seconds.
The window has **11 passes, 3 non-green, 6 missing**: adoption below target,
11 observed spans and 9 missing. Only #74 (120 s), #72 (111 s) and #71
(236 s) used the Ubuntu-only matrix. No representative median yet.
