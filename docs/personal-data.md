# Personal data in Workflow Factory

Use synthetic examples for development, tests and review. Before using real personal data, obtain the data owner's approval for the purpose, recipients, storage and deletion plan below. Permission to run a workflow is not permission to share its contents. Keep credentials out of prompts and inputs.

## Where copies can persist

- **Prompts and inputs.** Saving a Definition writes block prompts and input defaults to the private desktop SQLite store. A Run can retain its own captured revision, input values and prepared prompts. Editing the current Definition does not rewrite that history. Saving is local; execution can send rendered inputs to a provider.
- **Results.** Retained Runs can include block output and final responses. A reference to a predecessor's output can carry that content into another prompt, potentially to a different provider. Review the entire chain before sending. Treat generated summaries as sensitive too.
- **Diagnostics.** Status and error text can remain in Run records and bounded inspection journals. Size limits and secret filtering do not anonymize text. Reproduce failures with synthetic data rather than pasting raw logs, screenshots or database extracts into issues.
- **Artifacts.** Captured filenames, manifests and text can remain under `inspection/<run-id>/` in the desktop data directory alongside inspection journals. Worker cleanup is not deletion of these copies. Treat any files copied elsewhere as separate records.
- **Backups.** The store can create a private SQLite backup on an unsupported schema. Manual and system backups can also preserve earlier data. Follow the [stopped-app backup instructions](../desktop/docs/distribution.md); restrict access to the entire directory and protect backup media. File permissions are not encryption.

## Provider boundary

[Direct models](../desktop/docs/model-providers.md) receive the prompt, not a workspace upload. OpenAI Responses requests set `store: false`; this does not establish zero provider retention. Do not assume the same setting for Anthropic or [managed agent execution](../desktop/docs/single-block-run.md). An agent can include material it reads in its workspace in remote requests. Local inspection files are not proof of what a provider kept. Check each account's terms and deletion process before use. Local deletion cannot recall transmitted content.

## Retention and deletion

Treat local copies as persistent: no automatic expiry is promised. Uninstall preserves data. Do not delete individual SQLite files, journals or inspection records to satisfy a request; partial removal can break recovery. For a deletion request, stop further sharing, identify affected Definitions, Runs, copied artifacts, backups and provider accounts, and refer the inventory to the owner without copying private payloads. Record what was removed, what remains and when each remaining copy expires. Do not claim erasure while any scope is unverified.

**Owner decisions still required:** approve allowed data categories and recipients, access roles, retention periods for each copy (including backups), any preservation obligations, and a tested deletion and restore procedure that prevents reintroducing removed data. Until resolved, keep agent work synthetic.
