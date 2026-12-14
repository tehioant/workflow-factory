# Time local source verification

After [setup](checks.md#toolchain-and-installs), use a clean, reviewed checkout on a representative host. Only when the full suite is authorized, run this once from the repository root. Choose a **new** receipt path outside the checkout and replace the example cache description with the actual starting conditions:

```sh
node scripts/time-verify.mjs "$HOME/verify-01.json" 'npm installs and Cargo dependencies warm; desktop target cold'
```

This standalone wrapper runs `npm run --no-if-present verify` exactly once with the usual output and exit status. It measures monotonic elapsed milliseconds from launch through exit, excluding setup, metadata probes and receipt writing. Source verification includes the frontend build and the full test gate. Native packaging and focused coverage are separate jobs, not part of this measurement.

Keep the console log alongside the private JSON. It records the starting HEAD and committed tree (not a snapshot of local edits), dirty flag including nonignored untracked files, host resources, Node/npm versions, Cargo/rustc versions from `desktop`, operator-reported cache state, UTC start, command and result. Do not edit the checkout during the run. Check the log for all stages and confirm the same clean revision afterward.

`status` is npm's original exit code or `null` without an exit. Only `passed` with status zero and `elapsedMs` strictly below 600000 on a representative machine can support the under-ten-minute target. A failed gate keeps its nonzero status. A signal, spawn error or missing status is incomplete and returns nonzero. A stopped wrapper or failed metadata probe can leave an empty file; missing or partial receipts never count. Do not retry to replace a result. Focused fake-runner tests are not timing evidence.
