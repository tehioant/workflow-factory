# 001 — Desktop is the only supported application

- **Recorded:** 2026-12-13
- **Status:** Accepted

**Context:** Keeping the legacy browser UI and HTTP backend alongside the Canvas desktop would leave two application surfaces and two lifecycle boundaries to maintain.

**Decision:** Use the Svelte Canvas in Tauri as the sole application UI. Its generated transport calls scoped native commands; do not retain a host Node HTTP server or background worker service. Node is source tooling and a dependency inside the separate runtime image, not an installed desktop backend.

**Consequences:** Build and distribute native assets. Preserve the desktop data identity and leave retired browser data in place, without automatic import, migration or deletion. See the [Canvas spec](../specs/canvas-first-redesign.md) and [distribution contract](../../desktop/docs/distribution.md).
