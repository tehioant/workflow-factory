# Native command boundary

Run `npm run lint` at the repository root. ESLint reports `local/native-boundary` at the offending reference in `desktop/src/**/*.svelte`. For the focused fixtures, run `node --test --test-reporter=tap test/native-boundary.test.mjs`.

Only [App](../src/App.svelte) and [SignIn](../src/lib/SignIn.svelte) pass Tauri’s `invoke` directly to their respective factories, `createCommands(invoke)` and `signInCommands(invoke)`. Add new calls to [commands.ts](../src/lib/commands.ts) or [signin.ts](../src/lib/signin.ts), then pass typed commands to child views. The inspection `Channel` stays in the command client.

The rule checks import bindings, including aliases, not unrelated callbacks named `invoke`. Use named imports: views cannot take the whole API or core namespace or dynamically import those literal module paths. This source check does not trace other modules’ re-exports, computed imports or runtime globals.
