# Contributing to Workflow Factory

Start with the [project vocabulary](GLOSSARY.md), [architecture decisions](docs/adr/README.md) and [AI and review policy](docs/ai-and-review.md).

## Small pull requests, short branches

1. Start a task branch from current `main` for one independently reviewable outcome. Keep unrelated refactors separate. Aim for a few hundred changed lines; around 400 non-generated, non-lockfile lines is a prompt to split or explain why the change must land together, not a hard limit. Call out generated and lockfile changes separately.
2. Aim to integrate a ready slice on each active workday and keep each branch around one working day. If review or checks block it, record the blocker, keep the branch current with `main`, and split remaining work when it can land independently. Do not bypass checks to meet a target.
3. Fill in the [PR template](.github/pull_request_template.md), including exact-change verification, AI disclosure and risk. Follow the [exact-candidate merge gate](desktop/docs/checks.md#ci-jobs-and-exact-candidate-merge-gate). After merge, retire the task branch when safe and start the next slice from `main`.

## Issue labels

Use one label from each group at triage. Preserve existing labels; do not bulk relabel historical items.

| Group | Suggested labels |
| --- | --- |
| Type | Reuse `bug` for defects, `enhancement` for changes, or `documentation` for docs. |
| Area | Pick the primary area: `area:desktop` for UI and packaging, `area:engine` for Rust/native behavior, `area:runtime` for the worker and container, or `area:tooling` for CI, tooling and governance. |
| Priority | Use `priority:normal` unless urgent; use `priority:high` for urgent work such as significant user impact or blocked delivery. |

On PRs, use `agent-assisted` for substantive AI drafting and follow the [disclosure policy](docs/ai-and-review.md#pr-disclosure). Do not use `ready-for-agent` for disclosure: it is dispatch-related and does not authorize work or trigger automation by itself. Use the area, priority and assistance labels once available.
