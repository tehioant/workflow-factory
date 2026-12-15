# Worker changes

From `runtime/` with the [pinned Node version](../desktop/docs/checks.md), run `node --test --test-reporter=tap ../test/runtime.test.mjs` for egress changes. Injected DNS and socket substitutes check destination and TLS hostname rejection, not live container isolation.

- Preserve the [runtime policy](../desktop/docs/runtime.md): validate the exact destination, bind TLS SNI to it and connect only to the vetted address. Never fall back to direct network access.
- For keeper or artifact changes, use synthetic inputs. Keep diagnostics bounded and treat filenames and captured text as [private data](../docs/personal-data.md). Never mount host credentials or start Docker to exercise a fixture.

Follow the [root verification limits](../AGENTS.md#verification). Opening a PR or pushing to `main` triggers full verification, even for documentation.