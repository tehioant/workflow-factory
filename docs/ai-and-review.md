# AI assistance and review policy

## Coding-agent scope

- Use task-scoped repository reads, edits and local focused checks on the reviewed checkout. Use synthetic fixtures and mocked boundaries. Tools and integrations must already be approved for the task and data.
- Keep secrets, live credentials, private workflow inputs/outputs, and sensitive logs out of agent context, fixtures and PR evidence. Do not read ambient credentials, import host sessions or send repository material to an unapproved service.
- Get separate authorization before installing tools, launching the native app or Docker, signing in, making live provider calls or incurring cost, running the inherited full suite or hosted CI, publishing, or changing accounts, settings or production. Approval for one action does not authorize another. This is the contributor policy; it applies whether or not a tool loads the settings below.

### Codex CLI defaults

A trusted checkout loads [the repository Codex settings](../.codex/config.toml): local workspace writes, no shell networking, no automatic approval escalation, web search disabled, and only basic shell environment variables inherited. The [command rules](../.codex/rules/offline.rules) also forbid direct Docker, Podman, GitHub CLI, Git push, and SSH invocations. Preinstall approved tooling and run only focused offline checks; a human runs separately approved external operations outside this profile.

These are Codex settings, not repository-wide confinement. They do not cover other agents, enforce trust or prevent higher-priority overrides. Prefix rules do not inspect arbitrary scripts. Start without mounted or readable ambient credentials, Docker sockets, or unrelated integrations; the shell environment allowlist does not make host files unreadable.

## PR disclosure

Use the visible `AI-Assistance:` line in the [PR template](../.github/pull_request_template.md): `none`, `assisted` for substantive AI drafting or revision, or `agent-authored` if an agent produced the primary implementation. For either AI category, apply `agent-assisted` and add a sentence describing the parts touched and the human's own checks. Never use the dispatch-related `ready-for-agent` as a disclosure label. Do not attach prompts or transcripts. The human author or sponsor owns the final diff, rationale, risks and verification. All changes use the same [merge gate](../desktop/docs/checks.md#ci-jobs-and-exact-candidate-merge-gate) and risk assessment, regardless of authorship.

## Review by risk

- **Routine:** prose, styling or isolated changes that do not alter a trust boundary or durable data contract. Use normal review and focused evidence; no extra specialist gate is recommended.
- **Elevated:** changes to IPC/native permissions, credentials or consent; Run admission, cancellation or cleanup; SQLite schemas, migrations or recovery; runtime network/isolation; or CI write permissions, required checks and dependency trust. Start with the [path owners](../.github/CODEOWNERS) for `desktop/engine/`, `desktop/src-tauri/`, `runtime/` and delivery tooling; include changes outside those paths if they affect the same boundaries. Name the affected invariant, user impact, and rollback or recovery limit in the PR.

For elevated changes, recommend **one independent human reviewer** who understands the affected boundary. Ask them to verify the exact candidate and its evidence. If no eligible reviewer is available, mark the recommendation unmet; self-review and AI output do not satisfy it. CODEOWNERS routes review requests, not mandatory approval. GitHub cannot enforce independent review on owner-authored PRs until an eligible second human with write access exists. Separately agree the risk paths, obtain explicit settings authorization, and verify effective rules before claiming enforcement. This policy adds no enforced review gate.

## Maintainer verification

- In a real review, ask the human author or sponsor to explain in their own words what changed, why, the failure or recovery path, and which evidence supports it. Record the observed explanation or a link to it; otherwise leave comprehension unverified. A filled PR template alone is not proof.
- For a real incident or operational task, invite affected contributors to diagnosis, recovery or follow-up. Record who actually participated, what they did and the approved evidence link in the incident record. Where no firsthand evidence exists, leave participation unverified.
