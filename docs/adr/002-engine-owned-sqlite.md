# 002 — Rust engine owns the SQLite store

- **Recorded:** 2026-12-13
- **Status:** Accepted

**Context:** Revision checks, immutable Run capture and queue ownership need a shared transaction boundary. Independent JSON/filesystem writes cannot provide that boundary.

**Decision:** The Rust engine owns the private desktop `definitions.sqlite3` database and its schema. Save definitions and configurations with revision checks; capture accepted Runs and durable reservations transactionally. Native commands expose scoped reads and writes, not database access for the UI.

**Consequences:** Retained history reads the captured revision, not the current draft. Migrations must preserve captured Runs and durable ownership. Keep credentials outside SQLite in their designated native store or environment binding. See the [store](../../desktop/engine/src/lib.rs) and [retained history contract](../../desktop/docs/run-history.md).
