# Readiness operations

All commands below use the repository root and pinned Node. Activation, workflow
execution, worker access and publishing require separate approval. Neither a
config file nor a mocked receipt proves a scheduled run or worker start.

## Weekly markers

`node scripts/readiness.mjs` measures literal markers in committed HEAD, not
working edits or passing tests. Supply a prior `readiness.json` as the first
argument to compare. Definitions list the tracked file followed by the required
strings. A comment can still contain a marker; review the actual implementation
when assessing Atlas. This report is **not** a readiness level.

On Monday the read-only workflow compares with the most recent successful
scheduled sample on main and uploads the new `readiness` artifact even on a
regression. A lost marker names the guard and fails the check. First collection
and definition changes have no comparable baseline. An inaccessible prior run
artifact fails the download step: investigate retention or access, not source
regression. Retention requested: 90 days, subject to repository limits.

## Documentation maintenance (disabled by default)

`node scripts/doc-repair.mjs` previews a path without credentials or writes.
The Tuesday job considers the last 20 first-parent changes, or available
history if shorter. Only unique identical Git blobs moving between regular
Markdown files under `docs/` and `desktop/docs/` qualify. No instruction-file
edits, changed targets, absolute URLs or bulk rewrite. A simple relative inline
link before the first possible code fence is proposed, not automatically merged. Review context and anchors in the PR.

After approval only, restrict the `documentation-repair` environment to protected
main. Provide `REPAIR_TOKEN` there for a dedicated repository-scoped bot allowed
to create branches and PRs, without merge bypass, and enable `ENABLE_DOC_REPAIR`
as a repository variable. Normal CI must be authorized before enabling. The
content-derived branch identifies earlier proposals, including closed ones.
After an interrupted write reconcile the branch and PR manually; never force push.
Disable the variable and revoke the token to stop writes.

## Explicit issue assignment (disabled by default)

Only the repository owner can request this manual workflow. Neither adding
`ready-for-agent` nor editing an issue triggers work. Review the current issue
and copy its exact GitHub `updated_at` value first. After authorization:

```sh
gh workflow run assignment.yml --ref main -f issue="$NUMBER" -f updated="$UPDATED_AT" -f minutes="$APPROVED_MINUTES"
```

Keep `ENABLE_ASSIGNMENTS` unset until a worker and budget have been approved.
Restrict environment `scoped-assignments` to protected main with required review.
Store the approved HTTPS origin (no trailing slash) as `WORKER_ORIGIN` and a
credential scoped to this repository and operation as `WORKER_TOKEN` in that
environment only. Enable the repository variable only after verifying the worker
contract below. Revoke the credential and unset the variable to disable dispatch.

- The worker must support conditional `PUT /assignments/{key}` with `If-None-Match: *`.
  Keys bind repository ID, issue and reviewed UTC revision. Recheck the revision,
  open state, eligibility, no conflicting assignment and remaining allowance;
  atomically reserve the key and budget before starting one local-only task.
  Keep reservations across uncertain results. No paid fallback, publication,
  merge, or access to unrelated credentials. Enforce the requested 1–10 minute
  ceiling, or refuse when it exceeds the authorized allowance.
- Return HTTP 201 and JSON containing the same `key` and `state` of `accepted`
  (reserved only) or `started` (observed start). No issue body or credentials
  belong in the receipt. Duplicate, mismatched and uncertain replies fail closed.
  Reconcile the printed key at the worker before another request. Workflow reruns
  are not accepted. The worker service is external and is not provisioned here.
