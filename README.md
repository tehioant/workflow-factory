# Workflow Factory

A local **desktop-only** workflow editor built with Tauri 2, Svelte 5 and a Rust/SQLite engine. The canvas-first desktop is the sole application UI. There is no browser application, host Node HTTP backend, localhost application server or background worker service. Node is source-build/test tooling and remains inside the separately built runtime Docker image; it is not an installed desktop backend.

## Start from source

Use a clean checkout of the intended reviewed revision; preserve local edits.

```sh
git clone https://github.com/tehioant/workflow-factory.git
cd workflow-factory
```

Provision the [host prerequisites](desktop/docs/checks.md#toolchain-and-installs), then run `npm run setup` from the root to prepare the locked development dependencies. No credentials or Docker are needed. When ready to launch, run `npm start` separately. This opens the native desktop development app using bundled assets. Its synchronous prelaunch hook builds the frontend before Tauri starts; `--no-dev-server` prevents the CLI's default loopback server. No URL needs opening and no navigation/CSP exception is added. Repeat with `npm start`; frontend changes require rebuilding/restarting, not a web dev server. This is guidance, **not fresh native launch evidence**. Installed local deb/dmg packages launch through their app/menu entry without Node or npm; see [distribution](desktop/docs/distribution.md).

## Editing and retained views

For separately approved offline UI inspection, use the [private Linux display guide](desktop/docs/native-inspection.md). It opens a disposable synthetic workflow rather than your saved data.

- Select **New workflow** or a saved workflow in the searchable list. Name it in workflow properties; add an **AI block** from the palette and edit its name, prompt, configuration and coordinates in the inspector. Drag/keyboard movement and explicit connection controls remain available. Only sequential AI chains are supported.
- Declare reusable text inputs in workflow properties. Prompt-reference controls insert `{{input.name}}` or a connected predecessor's `{{output.blockId.finalResponse}}`; substituted values stay literal.
- **Configurations** manages nonsecret model/reasoning settings. Model syntax validation is not live availability or subscription entitlement.
- Explicitly **Save workflow**. Failed saves retain edits; reopening uses saved revisions. Run preparation distinguishes saving current edits from running the last saved revision. An ambiguous admission retains its exact request for **Retry same request**, not a new launch.
- **Runs** shows the read-only global queue and selected workflow history. Select a retained run for its Output, Detail, Diagnostics, Inputs and Artifacts drawer. Captured-canvas inspection is read-only; **Return to editing** restores the draft. Recovery is explicit and selected, not a polling side effect.
- **Settings** owns queue capacities, Appearance (Dark default / Light), and explicit readiness/setup-plan actions. Capacity errors retain entered values; queue polls do not save settings.
- Use **Safe shutdown** or native close/Quit for coordinated draft-save/work-ownership decisions. Forced termination is not graceful shutdown; see [shutdown](desktop/docs/shutdown.md).

## Runtime and authentication limits

Editing, save/reopen and retained inspection need neither Docker nor authentication. Runtime setup is explicit, not part of startup/install. [Runtime policy](desktop/docs/runtime.md) specifies the fixed CLI/socket/image; [execution and managed auth](desktop/docs/single-block-run.md) describes conditional agent paths on Linux (Secret Service and trusted rootful Docker 28+) and macOS (Keychain and the checked Docker Desktop Linux VM). Both require host protections and fresh native consent. The Settings readiness module only probes/plans and always reports `executionReady=false`; it is not execution authorization.

Agent execution requires an independently acquired **app-owned** managed session. No host Codex/Hermes credential import, API-key/paid fallback or automatic login is provided. Settings opens the separately permissioned native sign-in surface; controls are not live authentication qualification. Unknown or unmet prerequisites block execution on either host. Packaging the editor does not qualify execution. Both isolation modes retain current-cache, ownership, egress and cleanup guards. Live auth, containment and tmpfs continuity remain separate qualification gates, not inferred from mocked tests.

## Saved data is preserved

Before using real data or sharing Run evidence, review [personal data handling](docs/personal-data.md), including provider transfers, backups and deletion limits.

Desktop identity and locations are unchanged:

- Linux: `${XDG_DATA_HOME:-$HOME/.local/share}/com.workflowfactory.desktop`
- macOS: `$HOME/Library/Application Support/com.workflowfactory.desktop`

Private `definitions.sqlite3`, adjacent backups/journals and webview preferences remain separate from retired browser data. The old `workflow-factory` data directory, including any previously configured `WORKFLOW_FACTORY_DATA_DIR`, is **not imported, migrated or deleted**. That variable is not a desktop data-directory selector. Uninstall only app files, preserving both data sets. Back up the entire desktop data directory while stopped; private permissions are not encryption. No cleanup command is part of this change.

## Development and delivery status

See the [contributor workflow](CONTRIBUTING.md) and [agent guide](AGENTS.md). Use the [architecture map](docs/architecture.md), [domain glossary](GLOSSARY.md) and [architecture decision records](docs/adr/README.md) for shared terminology and design rationale.

Install the opt-in [pre-commit checks](desktop/docs/checks.md#pre-commit-and-secret-checks) after the frozen installs.

After the toolchain preflight and frozen installs, use `npm run --no-if-present verify` from the repository root **only when the complete inherited suite is admitted for execution**. It runs the same blocking source checks as CI without opening the app or starting a Run. `npm run check` remains the Svelte/TypeScript check (`typecheck` is its alias); `npm run build` only builds the frontend assets.

The [verification guide](desktop/docs/checks.md) documents the **200-case aggregate ceiling**, focused local subsets, and exact-candidate CI requirements. A local subset is not the full gate. The historical PR56-only remote-CI exception does not authorize new CI or local full-suite/services/containers/auth/model/native GUI activity.

[Workspace status](desktop/docs/canvas-workspace.md) distinguishes historical redesign/light-theme evidence from this integration. Final independent review, exact-head Ubuntu CI and macOS manual native launch/edit/save/reopen/appearance/shutdown/retained-view checks remain delivery gates; no merge/release or new native pass is claimed. Preserve the [design system](DESIGN.md), [spec](docs/specs/canvas-first-redesign.md), [illustrative concepts](docs/design/canvas-first/README.md) and bundled legal notices. [Desktop resources](desktop/docs/resources.md) are candidate/platform-specific; [the retired Node-server report](RESOURCE_REPORT.md) is historical only.
