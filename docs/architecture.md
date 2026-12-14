# Workflow Factory architecture

The desktop app is the only application. Editing and inspecting saved data work without a worker, Docker, sign-in or a model provider.

## From a draft to a saved Run

1. The Svelte Canvas edits a working definition. The [command client](../desktop/src/lib/commands.ts) sends requests over Tauri IPC using [generated types](../desktop/src/lib/transport.ts). There is no local HTTP API.
2. The [native host](../desktop/src-tauri/src/main.rs) exposes scoped commands. The [Rust engine](../desktop/engine/src/lib.rs) owns revision checks and the private SQLite database, `definitions.sqlite3`. The UI never opens it directly.
3. On admission, the engine captures the saved revisions and reserves work transactionally. [History](../desktop/docs/run-history.md) reads that capture, not today's draft. Recovery must not replay external work just to reconstruct state.

## Where execution goes

The [Run host](../desktop/src-tauri/src/run_host.rs) shares queue capacity across two routes. A capture cannot mix them. Saving, readiness checks and queue admission do not authorize execution.

- **Agent:** the host checks an app-owned managed session, native consent and [runtime protections](../desktop/docs/runtime.md) before using the [bundled Linux worker](../runtime/Dockerfile) through Docker. The keeper handles guest work; the egress helper limits outbound access. Host CLI sessions are not imported.
- **Direct model:** the [native provider transport](../desktop/src-tauri/src/direct_model_host.rs) uses a configured environment binding and requires [per-Run approval for billed sends](../desktop/docs/model-providers.md). It uses neither Docker nor the agent session. This is not a fallback for failed agent admission.

Agent execution has conditional source paths for Linux (trusted local rootful Docker) and macOS (the checked local Docker Desktop Linux VM). Missing or unknown [host, secure storage or consent prerequisites](../desktop/docs/single-block-run.md) block execution. Packaging the editor or passing mocked tests does not establish live platform support, authentication or containment.

See the [decision records](adr/README.md) for the reasoning behind these boundaries.
