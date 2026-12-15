# Desktop changes

From `desktop/` after [setup](docs/checks.md), run `node --experimental-strip-types --test --test-reporter=tap test/editor.test.ts test/definition-snapshots.test.ts` for editor and retained snapshot changes. These tests substitute native invocation. They don't exercise SQLite or launch Tauri.

- Keep Svelte views behind the [command adapters](docs/native-boundary.md). From the repository root, run `npm run check` for Svelte and TypeScript diagnostics.
- Preserve the working copy on save failure. The [engine](../docs/adr/002-engine-owned-sqlite.md) owns revision checks. Inspect retained Runs from captured data, not the current draft.
- For native changes choose a [focused Rust check](../.agents/skills/focused-native-check/SKILL.md). Use synthetic data. Keep app launch, sign-in and provider traffic out of these checks.

Follow the [root verification limits](../AGENTS.md#verification). Opening a PR or pushing to `main` triggers full verification, even for documentation.