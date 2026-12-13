# Focused verification and development qualification

## Offline checks

Use the [frozen installs and toolchain preflight](checks.md#toolchain-and-installs). From the repository root, with the exact repository Node/npm on `PATH`, run either lane with a **new output directory** (its parent must exist):

```sh
node desktop/scripts/check-focused-coverage.mjs frontend ./coverage-frontend
node desktop/scripts/check-focused-coverage.mjs rust ./coverage-rust
```

The Rust lane additionally needs the matching `llvm-tools-preview` component for the pinned Rust toolchain (`rustup component add llvm-tools-preview --toolchain 1.99.1`) and already-fetched Cargo dependencies. Alternatively, `LLVM_TOOLS_BIN` can point at the matching tools from a verified Rust component archive without installing it. A missing tool or offline dependency fails the check. Neither `cargo-llvm-cov` nor a separate lcov package is required. The Rust lane builds only the engine's `providers` test target with instrumentation in `desktop/target/focused-coverage` and executes six exact cases. It does not instrument or build the Tauri app. These commands do not execute the full test gate or live checks.

| Lane | Production code measured | Measured on Linux | Blocking floor |
| --- | --- | --- | --- |
| Node | `desktop/src/lib/editor.ts` only | 103/117 lines; 18/26 branches | 87% lines; 65% branches |
| Rust | `desktop/engine/src/providers.rs` only | 130/143 lines | 90% lines |

Floors are scoped to one file each, just below the observed coverage; they are not app-wide thresholds. Node runs 20 exact-file cases from `editor.test.ts`, `graph.test.ts` and `model-providers.test.ts`, including real mounted Svelte controls with fake native commands. That mounted behavior is tested, but dynamically compiled component code is not part of the measured source file. The pinned stable Rust instrumentation yields line coverage here, not Rust branch coverage. Keep the coverage report and exact child commands/exits in the output directory: TAP and LCOV for Node, native harness output and LLVM's per-file JSON summary for Rust. A regression proof uses disposable copies with uncovered code inside the measured sources: all assertions still pass, but the same floors make each coverage command exit nonzero. The Ubuntu `Focused editor and provider coverage` job in the [Security checks workflow](../../.github/workflows/security.yml) runs these same floors on PRs and on `main`. It is separate from the native packaging matrix; local coverage is not macOS or hosted verification.

## Provider compatibility fixture provenance

`desktop/engine/tests/fixtures/providers/` holds reduced-risk copies of provider-published response shapes for the real `parse_terminal` entry point. They are read as bytes during tests; no SDK installation or network fetch occurs in the tests. IDs and output text were replaced with synthetic literals; the response structure, types and other metadata were preserved. These examples do not define every legal response, prove live API compatibility or grant permission to invoke an API.

- `openai-responses-249599d8.json`: OpenAI's [`test_output_text` raw `/v1/responses` snapshot](https://github.com/openai/openai-python/blob/249599d8c6a48288735a5815cbabbd52c03f13de/tests/lib/responses/test_responses.py#L31-L43), source SHA-256 `b002899ceb216c3d0508f711713ea386d144a510cbe57126d71c3ffa3d2ad65c`. This is a published snapshot from the upstream SDK, not a local capture. A negative comparison also proves omission of `incomplete_details` is refused even when the remaining payload is valid completed text.
- `anthropic-messages-aa42e66e.json`: Anthropic's [`FOLLOW_UP_MESSAGE`](https://github.com/anthropics/anthropic-sdk-python/blob/aa42e66e3bee28e1786f4dc652973fd5d3689765/tests/lib/streaming/test_messages.py#L44-L53), source SHA-256 `88d9887066f5f75115bf335c5583919b32c3d1b4af83702560a5c1868a2b2d1a`. Upstream serves this fixture as a [nonstreaming HTTP 200 follow-up](https://github.com/anthropics/anthropic-sdk-python/blob/aa42e66e3bee28e1786f4dc652973fd5d3689765/tests/lib/streaming/test_messages.py#L432-L438) from `/v1/messages`; the same SDK revision pins [`anthropic-version: 2026-10-21`](https://github.com/anthropics/anthropic-sdk-python/blob/aa42e66e3bee28e1786f4dc652973fd5d3689765/src/anthropic/_constants.py#L7), the version used by this app.

Review changes to the protocol against a specific new upstream revision. Keep locally generated malformed/oversize responses visibly separate from upstream examples; a fixture produced by the consumer proves only that it agrees with itself.

## Live qualification is opt-in and not authorized by these checks

Routine development and these checks use synthetic data, no live provider/authentication, no Docker or runtime socket, no native app launch, and no whole Run. Neither a shaped credential nor successful local tests establish account isolation, entitlement, billing or a safe native environment.

No separately scoped developer provider identity or project is verified for this repository. Do not start live qualification until an account/platform owner has independently established and recorded all of the following (without storing secret values):

1. A separate restricted provider project, account, or equivalent enforced scope, with a dedicated credential that cannot access production systems or real user data; verify the provider-side restrictions, not a local label, environment variable name, app data directory or container.
2. An authorized operator, approved provider/destination/model and spend limit, minimum permissions, a synthetic-only workflow/prompt and disposable non-production state, and an agreed credential expiry or revocation procedure. Do not substitute ambient grants, personal or production keys, or another provider/account if this scope is unavailable. For managed Codex qualification, a separate authorized identity and the applicable [native and managed-session prerequisites](single-block-run.md#supported-source-path-and-operational-limits) are also necessary; the app's managed cache is not provider-account separation.
3. An explicit grant for that live exercise, followed by the app's normal native confirmation for the specific acquisition or captured Run. [Direct model readiness](model-providers.md#environment-binding-and-readiness) only reads the selected environment binding locally and checks its shape; it sends no model request and verifies neither grant provenance nor billing. Native consent authorizes an operation, not non-production account isolation. If scope, approval, or native prerequisites are missing or uncertain, do not proceed.

No live qualification was performed. These boundaries do not change production policy and do not claim the app can distinguish a development key from a production key.
