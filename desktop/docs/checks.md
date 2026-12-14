# Combined focused checks

## Toolchain and installs

Select the exact Node in [`.node-version`](../../.node-version) and npm in the root [`package.json`](../../package.json)'s `packageManager`. Use the official Node distribution for that revision (it bundles the pinned npm), or a version manager that selects the same pair on `PATH`. The `engines.node` range is a compatibility floor, not the verification pin. CI's `setup-node` reads `.node-version`, then the same preflight as contributors prints actual versions and rejects mismatches before dependency installation. Do not upgrade npm to `latest` to resolve a mismatch; restore the pinned pair.

On a trusted host, provision [Rust with rustfmt and Clippy](../rust-toolchain.toml), Python 3.10+ (`python3`, for the resource fixture), and the [native prerequisites](distribution.md#build-explicitly-on-a-native-host). On Ubuntu, include `python3`, `build-essential` and `pkg-config` alongside the listed development libraries; `patchelf` is for packaging. On macOS, install the Command Line Tools and ensure a supported Python is on PATH. Setup checks the selected tools; it does not install system packages. Provision the pinned toolchain first. Setup sets `RUSTUP_AUTO_INSTALL=0` for its prerequisite checks and installs so rustup refuses a missing toolchain instead of downloading it.

From the repository root, without provider credentials:

```sh
npm run setup
```

This checks Node/npm, Rust and its components, Python, and Linux development headers/libraries or the macOS SDK and compiler tools before fetching locked Cargo dependencies for the host. It then replaces root and desktop `node_modules` with `npm ci` including development dependencies, with lifecycle scripts, audit and funding messages disabled. It doesn't build the worker, start Docker, launch the app, enable hooks or run tests. Registry access is needed unless the caches are complete (`CARGO_NET_OFFLINE=true npm_config_offline=true npm run setup`). On failure, correct the named prerequisite or registry/cache problem and rerun; setup stops at the first failure without rolling back earlier installs. Do not regenerate locks to fix a missing cached dependency.

[`.env.example`](../../.env.example) lists the optional direct-provider bindings with empty values. It is documentation only: don't copy or populate it. Use [native launch bindings](model-providers.md#environment-binding-and-readiness) only for separately approved direct runs.

## Pre-commit and secret checks

After the frozen installs, run `sh scripts/install-hooks.sh` on Linux or macOS with the pinned Node/npm on `PATH`. This opt-in command installs checksum-pinned Gitleaks under Git's shared metadata directory and sets the clone's `core.hooksPath` to `.githooks`. It refuses to replace other active hooks; if you use linked worktrees, the setting applies to the clone, and each checkout must contain `.githooks` to use these checks.

The hook checks staged additions for secrets and runs Prettier and ESLint on staged application source in the existing formatter/linter scope. It refuses to use check settings, including the desktop Svelte config, that differ from the staged versions; stage or restore those settings before committing. The hook does not edit your files or index, download tools, run builds or run tests. After correcting a finding, stage the corrected files and retry. Do not copy secret values into issues or CI logs.

The existing required Ubuntu job also scans new commits from the PR base to GitHub's tested merge commit, or from the previous `main` tip to the new tip. A secret added and then deleted in that range still blocks the job. Gitleaks checks known secret patterns in Git patch content; this is not a full-history audit, binary/archive scan, or server-side push protection. A real exposed secret must be revoked or rotated even if a later commit removes it.

## Shared source verification

With the dependencies installed, **only when execution of the complete inherited suite is authorized**:

```sh
npm run --no-if-present verify
```

The same command runs on CI. It verifies the npm CLI that launched it, then uses that CLI for the root `format:check`, `lint`, and `test` scripts and the `desktop/` typecheck and asset build scripts. The required order is Prettier and ESLint over desktop Svelte/TypeScript and runtime JavaScript, typecheck, asset build, Rust formatting, locked blocking Clippy over all targets, locked generated transport consistency, and the root tests. Run `npm run --no-if-present format:check` or `npm run --no-if-present lint` from the root for those checks alone. To format only an edited file, run `npm exec -- prettier --write <path>` after the frozen install. The generated `desktop/src/lib/transport.ts` remains owned by the Rust exporter and is not formatted by Prettier. Tauri embeds the built frontend, so assets must exist before Clippy checks the native test target. A failed or missing stage stops verification, even if npm is configured to allow missing scripts. This command does not launch the app, start a Run, or create a package. CI reports native debug packaging in a separate step.

The combined runner (`desktop/scripts/check-tests.mjs`) parses direct literal registrations in root `test/` and `desktop/test/`, compiles all workspace test harnesses, and asks each native harness for `--list`. It requires at most **200 combined unique cases before execution**. It then runs the root, frontend and Rust suites and reconciles pass counts with discovery; skips/todos/ignored cases are refused. Keep registrations direct and names literal. Counting cases cannot enforce the no-journey policy; inspect fixture boundaries before admitting execution.

The combined runner accepts `--output /absolute/path/receipt.json` for checkout, HEAD, exact inventory and completed counts. `--inventory-only` still compiles and invokes native test harnesses for discovery; its receipt does not record passed test bodies. It is not a source-only preflight. Keep source stable during verification and bind evidence to a clean reviewed tree; dirty-tree evidence does not qualify a final commit.

For restricted local work, run only admitted primitives or explicitly selected tests (for example `node --test --test-reporter=tap test/verify-source.test.mjs`). Label the evidence a **subset** with exact commands and paths. Neither a subset nor the toolchain preflight satisfies the CI gate. The historical PR56-only exception is not authorization for new remote CI or a local full-suite run.

## CI jobs and exact-candidate merge gate

Ubuntu 24.04 x86_64 and macOS 15 arm64 have eight-minute job limits for cold toolchain setup, compilation, packaging and cache saves. Both jobs must pass full source verification and separate native debug packaging. macOS Intel is no longer covered by routine CI; the [Intel native-host build instructions](distribution.md#build-explicitly-on-a-native-host) are unchanged. No package is launched, uploaded or released. Report any exceeded budget rather than raising it, filtering tests or sharding.

**Settings handoff only; no rule is activated by this source change.** Once remote CI is separately authorized, retain the workflow run ID/attempt tied to the exact reviewed PR head. The default `pull_request` checkout tests GitHub's merge ref, not a bare head checkout. Record the tested merge SHA, verify that it combines the reviewed head and current `main`, and compare its tree with the reviewed integration tree. If either head or base changes, qualify a fresh reviewed candidate and run; do not reuse an old result. Confirm the run and each of the following jobs completed with `success`, including both the `Verify source (including the 200-case aggregate test gate)` and `Compile and package bundled desktop assets (no launch or upload)` steps:

- `Focused checks and local package (ubuntu-24.04)`
- `Focused checks and local package (macos-15)`

Verify the actual check-run contexts and GitHub Actions source in that eligible run before applying any rule. With separate settings authorization, require pull requests and both listed contexts on exactly `main`, from GitHub Actions, with the branch up to date and no bypass, using the existing plan. Read back the effective rule and recheck the exact head, tested merge, job conclusions and both required steps before an authorized merge. Missing, stale, skipped, neutral, failed or cancelled required work is not readiness, even if a status looks mergeable. If CI or settings/readback cannot be authorized or verified, keep the live gate open. An authorized merge needs its own successful `push`-to-`main` run evidence on the exact integrated commit; do not substitute the PR run.

Only CI disables dev/test debug symbols and incremental compilation (`CARGO_PROFILE_DEV_DEBUG=0 CARGO_PROFILE_TEST_DEBUG=0 CARGO_INCREMENTAL=0`) to reduce compilation and cache archive work. Debug assertions, all focused checks and native packaging remain enabled; local defaults, release profiles and toolchain pins are unchanged. The Rust cache key includes architecture and this profile policy so older symbol-heavy artifacts are not restored.

The dependency-only Rust cache retains registry archives/indexes, Git object databases, compiler fingerprints, build-script outputs and dependency libraries/metadata. It excludes extracted registry sources, incremental state, project/test executables and package bundles. Cargo regenerates those one-shot outputs; no test, build or validation command is removed. The `desktop-deps-v2` key separates this artifact selection from the old whole-target cache. This reduces post-job archive/upload work; exact-head and integrated CI still have to demonstrate completion within each job's limit.

The lockfile-specific key is preferred. On a lockfile change, a restore prefix may reuse dependency inputs only within the same `desktop-deps-v2`, OS, architecture, pinned Rust version and debug/incremental policy. Cargo still validates fingerprints and rebuilds changed inputs under the existing locked check/build commands; a cache match does not qualify source or skip a check. No broad cross-platform/profile fallback is allowed. Retained cache metadata can establish an eligible input, not predict native timing; PR caches cannot warm a `main` run.

CI installs use `--no-audit --no-fund` so advisory requests do not stall installation on each native runner. Both lockfiles are still audited once on Ubuntu in a separate non-gating step, bounded to one minute with ten-second requests and no retries. Findings or an unavailable advisory endpoint remain visible in that step; they do not suppress required checks or extend the applicable job limit.

The standalone `desktop` frontend test command does not include root helpers or Rust cases. Use the combined gate for delivery. There are no runnable Rust documentation examples at the foundation checkpoint; any future doctest or other test framework must be added to the aggregate discovery contract before adoption.
