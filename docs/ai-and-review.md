# AI assistance and review policy

## Coding-agent scope

- Use task-scoped repository reads, edits and local focused checks on the reviewed checkout. Use synthetic fixtures and mocked boundaries. Tools and integrations must already be approved for the task and data.
- Keep secrets, live credentials, private workflow inputs/outputs, and sensitive logs out of agent context, fixtures and PR evidence. Do not read ambient credentials, import host sessions or send repository material to an unapproved service.
- Get separate authorization before installing tools, launching the native app or Docker, signing in, making live provider calls or incurring cost, running the inherited full suite or hosted CI, publishing, or changing accounts, settings or production. Approval for one action does not authorize another. This is the contributor policy; it applies whether or not a tool loads the settings below.

### Offline agent checks

Use **synthetic data only**, including logs, file names and prompts. Do not copy production data into a fixture, even after redaction. See [personal data handling](personal-data.md).

On Linux x86-64 with a merged `/usr`, user namespaces, Bubblewrap (tested with 0.11.1) and the [pinned Node and frozen desktop dependencies](../desktop/docs/checks.md), run `sh scripts/isolated-checks.sh` from the reviewed repository root. It runs only the snapshot and egress tests. No network or provider identity is needed. A missing prerequisite or failed assertion stops the check; do not fall back to an unsandboxed run as evidence of isolation.

The child gets a fresh home, private temporary space, isolated network and PID namespaces, no inherited shell environment and read-only mounts for system libraries, Node and listed test inputs. The host checkout, executable search path, system libraries and dependency installation must already be trusted. This confines those checks, **not** the parent agent, GitHub client, CI or native app.

Before admitting an agent environment, an administrator must record the following in a restricted review, without credential values:

1. Identify the runner, revision, owner and review date. Verify the effective mounts, environment, tool access and outbound rules, including overrides. Reject host sessions, credential helpers, privileged sockets, production routes and production data access.
2. Prefer no service identity. For a separately approved integration, inspect the issuer's effective grants for a dedicated non-production identity. Record the permitted test tenant, operations, expiry and revocation owner. Confirm no inherited production role or delegation path from policy metadata, never by probing production.
3. Record the synthetic input source and sandbox result. Missing evidence blocks live qualification. Recheck after changes to identity, access policy, mounts or runner image. This record never authorizes a live call.

### Codex CLI defaults

A trusted checkout loads [the repository Codex settings](../.codex/config.toml): local workspace writes, no shell networking, no automatic approval escalation, web search disabled, and only basic shell environment variables inherited. The [command rules](../.codex/rules/offline.rules) also forbid direct Docker, Podman, GitHub CLI, Git push, and SSH invocations. Preinstall approved tooling and run only focused offline checks; a human runs separately approved external operations outside this profile.

These are Codex settings, not repository-wide confinement. They do not cover other agents, enforce trust or prevent higher-priority overrides. Prefix rules do not inspect arbitrary scripts. Start without mounted or readable ambient credentials, Docker sockets, or unrelated integrations; the shell environment allowlist does not make host files unreadable.

## PR disclosure

Use the visible `AI-Assistance:` line in the [PR template](../.github/pull_request_template.md): `none`, `assisted` for substantive AI drafting or revision, or `agent-authored` if an agent produced the primary implementation. For either AI category, apply `agent-assisted` and add a sentence describing the parts touched and the human's own checks. Never use the dispatch-related `ready-for-agent` as a disclosure label. Do not attach prompts or transcripts. The human author or sponsor owns the final diff, rationale, risks and verification. All changes use the same [merge gate](../desktop/docs/checks.md#ci-jobs-and-exact-candidate-merge-gate) and risk assessment, regardless of authorship.

## Review by risk

- **Routine:** prose, styling or isolated changes that do not alter a trust boundary or durable data contract. Use normal review and focused evidence; no extra specialist gate is recommended.
- **Elevated:** changes to IPC/native permissions, credentials or consent; Run admission, cancellation or cleanup; SQLite schemas, migrations or recovery; runtime network/isolation; or CI write permissions, required checks and dependency trust. Start with the [path owners](../.github/CODEOWNERS) for `desktop/engine/`, `desktop/src-tauri/`, `runtime/` and delivery tooling; include changes outside those paths if they affect the same boundaries. Name the affected invariant, user impact, and rollback or recovery limit in the PR.

For elevated changes, recommend **one independent human reviewer** who understands the affected boundary. Ask them to verify the exact candidate and its evidence. If no eligible reviewer is available, mark the recommendation unmet; self-review and AI output do not satisfy it. CODEOWNERS routes review requests, not mandatory approval. GitHub cannot enforce independent review on owner-authored PRs until an eligible second human with write access exists. Separately agree the risk paths, obtain explicit settings authorization, and verify effective rules before claiming enforcement. This policy adds no enforced review gate.

### Route an elevated change

Run `sh scripts/review-risk.sh origin/main HEAD` after refreshing the base. Use the reviewed script from a trusted checkout, not a script supplied by an untrusted PR. It prints the resolved commits and sensitive paths in the committed PR diff. It intentionally includes the whole desktop source directory so new consent views are not missed. Record the classification in the PR. Explain any downgrade (for example a style-only edit). Escalate sensitive behavior even outside the list. An error, stale ref or missing history is not a routine verdict.

### Activating independent review (administrator only)

1. Agree the sensitive paths and name a qualified human other than the author. Verify write access and availability for each covered path, including changes to the review policy itself. Without a second writer, leave enforcement off and report the gap.
2. Before requesting separate settings approval, agree the scope. The current [CODEOWNERS](../.github/CODEOWNERS) wildcard covers **every file**. Enabling required owner reviews as-is would also block routine work. For a scoped gate, first review a change that replaces broad ownership with agreed sensitive patterns, assigns eligible reviewers and preserves routing for routine work separately. Check for pattern errors and last-match overrides.
3. Only after explicit authorization, require code-owner review and stale approval dismissal on `main`. Preserve required CI checks and existing push protections. Check effective branch rules, bypass actors and reviewer permissions, not just the saved settings.
4. On separately authorized PRs verify a sensitive diff is blocked without review, a qualifying approval is bound to the current head, a subsequent change invalidates it and a routine diff is not caught accidentally. Record the PRs, head SHAs and observed decisions. If routing fails, stop merges and request an approved correction rather than bypassing review.

## Maintainer verification

- In a real review, ask the human author or sponsor to explain in their own words what changed, why, the failure or recovery path, and which evidence supports it. Record the observed explanation or a link to it; otherwise leave comprehension unverified. A filled PR template alone is not proof.
- For a real incident or operational task, invite affected contributors to diagnosis, recovery or follow-up. Record who actually participated, what they did and the approved evidence link in the incident record. Where no firsthand evidence exists, leave participation unverified.
