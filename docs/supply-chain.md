# Supply-chain checks

## Pull-request source scan

The separate **Rust and JS/TS SAST** job runs on every pull request and push to `main`. It fails on findings or unavailable scanning. It does not change the required Ubuntu/macOS contexts, limits, aggregate tests, secret guard, or package checks in `ci.yml`. The job is not declared a required GitHub status by this source change; review its exact-candidate result before merging. Treat edits to the scanner, rules, workflow, and any source suppressions as security-sensitive review.

On Linux x86_64, run `bash scripts/security/sast.sh` from the checkout. The installer fetches the exact upstream [ast-grep 0.51.4 release](https://github.com/ast-grep/ast-grep/releases/tag/0.51.4) and checks its SHA-256 before extraction. No project dependencies, project code execution, remote rule packs, or uploads are involved. It scans Git-tracked Rust and JS/TS-family files, including Svelte script blocks, using repository rules for literal Rust TLS verification bypass and direct JavaScript `eval`. These are targeted syntax rules, not whole-program analysis or coverage of every unsafe pattern or Svelte template expression. The scan reports rule and location, not source excerpts.

## Advisory visibility

With Node 24.22.3/npm 11.19.1 selected, run locally:

```sh
node desktop/scripts/verify-source.mjs --toolchain-only
node scripts/security/audit-runtime.mjs
bash scripts/security/audit-cargo.sh   # Linux x86_64
```

Both audit commands exit **0** for a validated report with zero matches, **1** for findings, and **2** if inputs, tooling, or the advisory report are unavailable or invalid. They run in individually bounded, non-gating steps while the baseline is untriaged. The existing root and desktop npm advisory steps are unchanged. Review finding IDs against upstream, record affected version and reachability, and track a minimal fix or an explicit disposition; retry unavailable scans before treating the dependency review as complete.

- **Worker npm:** the runtime lock is distinct from the root and desktop locks. Send only the reviewed public `@openai/codex` version and six platform alias versions to the public npm Bulk Advisory endpoint; validate the response before declaring it clean. An unreviewed lock layout fails closed before the request. This checks direct advisory records only, not whether an advisory range covers a platform binary by equivalent build, bundled binary internals, the image base, or whether the registries' inventories are complete.
- **Rust:** audit the full `desktop/Cargo.lock` with the SHA-256-verified upstream [cargo-audit 0.23.0 release](https://github.com/rustsec/rustsec/releases/tag/cargo-audit/v0.23.0) and a fresh official RustSec database in a disposable directory. Record the database commit, Cargo vulnerability/notice counts and IDs. No crates are installed or compiled. Crates.io yank checks are not part of this RustSec-only pass.

## Dependency update cooldown (inactive)

[`.github/dependabot.yml.disabled`](../.github/dependabot.yml.disabled) stages a three-day release-age floor for routine npm (root, desktop, runtime) and Cargo (desktop) updates. It is not a recognized activation filename, and each version-update PR limit is zero. No package is exempted by name. GitHub's [cooldown options](https://docs.github.com/en/code-security/reference/supply-chain-security/dependabot-options-reference#cooldown) are for routine version updates; [security-update settings](https://docs.github.com/en/code-security/concepts/supply-chain-security/dependabot-security-updates) and PR limits are separate. A zero version-update limit does **not** disable service-side security PRs if previously enabled. This file does not configure or verify repository settings.

**Reviewed security exception:** a maintainer may take a verified vendor fix before the three days elapse when an advisory matches the locked version. Record the advisory and matching range, select the first compatible release outside all known affected ranges, and verify registry source and integrity. A reviewer must approve the early-update rationale, exact lock diff, and focused verification in a normal PR. Do not waive CI or auto-merge. The exception is manual; it does not enable security-update PRs or exempt whole packages. Review recurring bot-triggered CI and the separate remote security-update setting before any activation.
