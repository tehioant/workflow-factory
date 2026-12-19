# PR disclosure and monthly outcomes

## Contributor check

Follow the [AI disclosure policy](ai-and-review.md#pr-disclosure). Use one plain line
`AI-Assistance: none` without the assistance label, or apply `agent-assisted` and write:

```text
AI-Assistance: assisted
Affected scope: drafted the parser changes.
Human verification: checked the error path with synthetic inputs.
```

Use `agent-authored` instead of `assisted` for a primary agent implementation.
A sentence like `AI drafted parser changes; I verified the error path.` also works.
Use those explicit fields if other phrasing isn't recognized. `ready-for-agent` is
unrelated. The parser ignores HTML comments, fenced examples and indented code;
use plain lines outside HTML and Markdown containers. It checks form, not the
truth of a declaration or proof of human review.

The metadata workflow checks current labels and description on `main`-targeted
PR opens, edits, label changes, reopens, updates and readiness changes. It uses
`pull_request_target` with the base SHA, pinned actions, no PR code, no dependency
install and read-only contents and pull request access. Diagnostics never quote
input. This is separate from required CI and does not change any merge or review
requirement. Maintainers should check the latest metadata run after edits.

Offline check: `node --test --test-reporter=tap test/pr-outcomes.test.mjs`.

## Monthly maintainer review

After separate activation approval, on the first of each month at 08:17 UTC the
same workflow requests current GitHub metadata via authenticated GraphQL queries.
The hosted schedule is skipped unless the repository is private and the
`ENABLE_MONTHLY_OUTCOMES` variable is `true`. For this public repository, use
a restricted local scheduler on the first day of each month. Run the following
in a new private directory with pinned Node and authenticated GitHub CLI:

```sh
umask 077
node "$CHECKOUT/scripts/pr-outcomes.mjs" local
```

This produces `pr-outcomes.json` without overwriting existing results. Retain
it privately with the review record. No repository visibility change is needed. Only repository readers should
have access to the `pr-outcomes-<run>-<attempt>` artifact (requested retention:
45 days). Confirm access and retention before enabling it. Do not copy the report
into public issues, logs or source control. The job writes no labels, comments or
tracker updates. No prompts, descriptions, identities, commit messages, review
text or logs are included in the report. A failed API read is not a zero result.

- `cutoff` is the run's UTC start of collection. Select up to 20 currently closed
  or merged PRs targeting `main` with GitHub User authors (exclude bots and
  unavailable identities), latest closure first, larger PR number first on ties.
  Each number occurs once. Metadata reflects collection time, not an immutable
  historical snapshot. A historical tagged, explicit AI declaration with inline context counts for attribution only, not current compliance. Missing or conflicting declarations are `unknown`,
  never `none`. Do not infer authorship from branch names.
- For each authorship group, read `merged / closed` as acceptance and
  `rework / closed` as observed follow-up. Zero denominator means unavailable.
  An unmerged PR does **not** establish rejection. For combined AI rates sum
  numerators and denominators across assisted and agent-authored before dividing.
- Rework links one human-account changes-requested review to a subsequent distinct
  PR commit after the reviewed revision, dated after submission and by closure.
  Count at most once per PR, merged or not. This is a proxy, not causation:
  dismissed reviews, rewritten history or commit dates can obscure changes.
  A null link means no matching evidence, not proof of no rework.

**Human decision outstanding.** After inspecting the links, record this separately
in the restricted maintainer review log, not in generated JSON:

```text
Date and responsible maintainer:
Run/attempt and cutoff:
Interpretation (including sample size, unknowns and evidence limits):
Action, owner and follow-up date OR no change and rationale:
```

A scheduled run or artifact alone does not complete the review.
