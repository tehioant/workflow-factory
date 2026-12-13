---
name: focused-native-check
description: Use when checking a Rust engine or native boundary.
metadata:
  owner: "@tehioant"
---

# Focused native check

Use this for one Rust engine or Tauri command boundary. Read [AGENTS.md](../../../AGENTS.md) and select the [pinned toolchain](../../../desktop/docs/checks.md#toolchain-and-installs) first. This procedure is usable as plain Markdown; it does not depend on a particular agent or plugin.

1. Pin the candidate revision and identify the changed contract. Trace the selected test, fixture setup and helpers. Use synthetic inputs and isolate SQLite, Tauri, Docker, sign-in and provider boundaries as applicable. Stop if the check would launch the app, use real credentials, or contact a service.
2. Run the smallest admitted test. For example, from `desktop/`, the [graph test](../../../desktop/engine/tests/graph.rs) checks branch rejection in a temporary SQLite store:

   ```sh
   cargo test --locked --offline -p workflow-engine --test graph rejects_branch_graph -- --exact
   ```

   For another boundary, find the actual package, test target and fully qualified name in source. Missing offline dependencies are a blocker, not permission to drop `--offline` or run the workspace suite.
3. Confirm the named test ran and passed; zero selected tests is not a pass. Record the command, candidate SHA, test path/name and exit, and name the checks left unrun. Route PR evidence through the [review-evidence skill](../review-evidence/SKILL.md).

An engine check does not verify native app launch, platform keyring behavior, containment or live model access. The aggregate suite and hosted checks need the authorization described in the [verification guide](../../../desktop/docs/checks.md).
