# Workflow Factory — Agent Guide

This file is the entry point for coding agents. Read the relevant linked guide before changing that area. Keep detailed contracts in their owning docs rather than duplicating them here.

## Delivery

- Deliver the smallest complete change in reviewable increments. Extend the existing module before introducing shared infrastructure or adding a dependency. Keep unrelated cleanup separate.
- Check the current implementation and its spec before changing behavior. For a bug, find the failing boundary and, when practical, demonstrate it with a focused regression before fixing it. Ask when ambiguity changes scope, data handling, or approval.
- Keep plans short and surface unresolved decisions. Report which checks actually ran and what remains unverified.
- For tool/data permissions, risk and disclosure, read the [AI and review policy](docs/ai-and-review.md). For branches, pull requests and labels, follow [Contributing](CONTRIBUTING.md).

## Project Structure

Read the [desktop guide](desktop/AGENTS.md) for UI, engine or native host work and the [runtime guide](runtime/AGENTS.md) for worker, artifact or network changes. For changes across the worker boundary, use both.

- `desktop/src/`: the Svelte Canvas and desktop views. Use the existing native transport; there is no local web API or background worker service.
- `desktop/src-tauri/`: native commands, capabilities, and host integrations. Keep workflow rules, SQLite persistence, and Run lifecycle in `desktop/engine/`.
- `runtime/`: the bundled worker. Runtime setup and execution are explicit; editing and retained Run inspection do not require runtime setup or authentication.
- Native command contract changes belong with the Rust exporter. Regenerate `desktop/src/lib/transport.ts`; do not edit the generated file by hand.

## Verification

- Follow [toolchain and frozen installs](desktop/docs/checks.md#toolchain-and-installs). Enable the [opt-in commit checks](desktop/docs/checks.md#pre-commit-and-secret-checks) after setup.
- Use small, deterministic tests at the changed boundary. Mock Docker, native app launch, auth, and model calls. Keep end-to-end Runs out of routine automated checks. For example, from the repository root, `node --test --test-reporter=tap test/verify-source.test.mjs` exercises the verifier with a mocked runner.
- `npm run --no-if-present verify` runs the full inherited suite and source checks. Get explicit approval before running it locally or triggering hosted CI. Follow the [exact-candidate merge gate](desktop/docs/checks.md#ci-jobs-and-exact-candidate-merge-gate); a focused local pass does not replace required CI.

## Routing

- **Domain names and architecture boundaries:** [glossary](GLOSSARY.md) and [decision records](docs/adr/README.md).
- **Selecting a native check or preparing review evidence:** [focused native check](.agents/skills/focused-native-check/SKILL.md) and [review evidence](.agents/skills/review-evidence/SKILL.md).
- **Canvas, editing, and interaction:** [Canvas spec](docs/specs/canvas-first-redesign.md) and [design system](DESIGN.md).
- **Worker, isolation, Docker, or storage for execution:** [runtime policy](desktop/docs/runtime.md).
- **Run admission, credentials, or sign-in:** [execution and managed auth](desktop/docs/single-block-run.md). Readiness is not execution consent. Preserve app-owned credential boundaries; do not import host credentials or silently use paid APIs.
- **Packaging or native dependencies:** [desktop distribution](desktop/docs/distribution.md).
