---
name: review-evidence
description: Use when preparing or checking PR evidence.
metadata:
  owner: "@tehioant"
---

# Review evidence

Use this before handing off a candidate or reviewing a PR. Read the [AI and review policy](../../../docs/ai-and-review.md) and [PR template](../../../.github/pull_request_template.md). This procedure works without an agent-specific integration.

1. Compare the candidate with its intended base. Name the changed invariant and affected user/data boundary, then classify risk using the policy. Record what can be reverted and what needs recovery or an explicit decision.
2. Bind every result to the tested SHA or merge ref, command and actual outcome. Label focused subsets and list unrun checks. For an authorized hosted run, verify the [exact candidate and required steps](../../../desktop/docs/checks.md#ci-jobs-and-exact-candidate-merge-gate) before describing it as green. Recheck evidence if the head or base changes.
3. Include the AI disclosure and the human's own verification if applicable. Route elevated risk to the recommended independent reviewer or record that the recommendation is unmet. Leave reviewer approval, author comprehension and operational participation unverified without firsthand evidence.

The handoff is complete when a reviewer can match the diff, exact evidence, and remaining gates without relying on an agent's assurance. A local subset is not CI, and preparing evidence does not authorize publication.
