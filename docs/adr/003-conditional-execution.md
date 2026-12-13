# 003 — Execution is conditional and separately authorized

- **Recorded:** 2026-12-13
- **Status:** Accepted

**Context:** Editing and inspecting retained data must work without Docker, sign-in or model access. Readiness checks only observe prerequisites; they cannot authorize external effects.

**Decision:** Separate editing, readiness, admission and native execution consent. Codex agent Runs need their own app-managed session and checked container/runtime boundary. Direct-model Runs use a separate native provider transport and per-Run approval for billed sends; they do not borrow agent credentials or use Docker. Reject captures that mix the two execution kinds.

**Consequences:** Missing prerequisites or consent do not trigger substitution, fallback or automatic replay. Store-only recovery does not repeat external work. Mocked checks are source evidence, not live qualification. See [runtime policy](../../desktop/docs/runtime.md), [agent execution and sign-in](../../desktop/docs/single-block-run.md) and [direct-model execution](../../desktop/docs/model-providers.md).
