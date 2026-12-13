# Domain glossary

- **Definition**: the saved workflow graph, declared inputs and workflow-level settings. An ID identifies the workflow; a revision identifies a saved version, separate from the schema version.
- **AI block**: the only supported typed block; has a name, prompt and canvas position.
- **Connection**: directed edge establishing a sequential chain. Only a successful predecessor admits its successor; it does not forward a whole conversation.
- **Canvas**: scrollable visual editor with movable blocks and directional connections.
- **Store**: Rust engine's transactional SQLite store (`definitions.sqlite3`) in the private desktop data directory. It persists saved definitions and configurations, Run captures, queue state and managed-session metadata. Credential values are supplied separately. See [SQLite ownership](docs/adr/002-engine-owned-sqlite.md).
- **Workflow input**: named text declaration, with required/default rules; values are supplied separately for each run.
- **Configuration**: reusable, revisioned nonsecret settings referenced by an AI block. Legacy Codex configurations select model and reasoning settings; direct-model configurations select a provider, model, output-token cap and fixed credential binding. Neither contains a credential value.
- **Run**: accepted execution instance with a snapshot of the saved workflow and configuration revisions, inputs and prompt templates. Status and results evolve separately; acceptance does not imply execution consent.
- **Codex agent Run**: a Run that executes Codex in owned runtime containers, with an app-managed session and native approval. The **managed session** is the app-owned sign-in and lease, not an imported host session or API key.
- **Direct-model Run**: a Run that sends prompt text to a selected provider from the native host, with separate approval for billed sends. It has no Codex session, Docker container or workspace. One Run cannot mix agent and direct-model blocks. See [direct model configurations](desktop/docs/model-providers.md).
- **Run history**: durable captured read model, independent of current workflow/configuration edits. Interrupted work never resumes automatically.
- **Workspace**: one Codex agent Run's private shared files, separate from credential staging and from every other Run.
- **Isolation mode**: workflow-level choice of one agent per run or separate sequential agents per block. Both retain that run's workspace and captured outputs.
- **Egress helper**: trusted per-run network infrastructure admitting only allowed TLS destinations; additional to the agent container count, not an independent execution service.
- **Cleanup/persistence hold**: terminal work whose safe cleanup or durable save is not yet confirmed. Recovery is explicit and scoped; a queued storage-only retry needs no Docker.
- **Readiness**: a prerequisite check, not permission to start execution, send a request or incur a charge.
