# Offline guide checks

From the repository root with Git and the [pinned Node](../.node-version), run
`node scripts/guides.mjs`. The required CI job runs the same command before
installs. No dependencies, network requests or example execution are needed.
Diagnostics give the source file, line and offending reference. Stage new files
before checking: the inventory is Git-tracked regular files with working-tree
contents, not the index snapshot. Symlinks are not link targets.

## Supported Markdown

All tracked `.md` files, including the README and contributor and desktop docs,
use document-relative inline links and images or single-line reference definitions.
Use percent encoding for spaces and parentheses. Queries are ignored. A local
`#fragment` must match a Markdown ATX heading: lowercase, drop punctuation
except hyphens and underscores, replace spaces with hyphens, suffix duplicate
IDs with `-1`, `-2`, etc. Simple inline code and backtick or tilde fenced examples
are ignored for links and fenced headings do not count. External schemes and
protocol-relative URLs are skipped. This is not a Markdown renderer: review
multiline syntax, reference usage, HTML, nested delimiters, styled headings and
non-Markdown anchors manually; prefer simple links and plain headings.

The root, desktop and runtime `AGENTS.md` are mandatory. Only there, use
single-backtick spans for literal relative paths (include a slash or extension),
`node` with JS/TS file operands and the existing test flags, or
`npm [--prefix DIR] run [--no-if-present] NAME`. The script must exist even
with the npm option. Each line starts in the guide's directory; write
“From the repository root” or “From `desktop/`” before commands on that line
to switch to the root or a root-relative workspace. A prefix is relative to
that context. Ordinary single-word identifiers and unmarked prose are not
commands. Guide fences and unrecognized complex code spans fail for review;
rewrite them in the supported form or link to a detailed procedure elsewhere.

## Opt-in Codex CLI Stop hook

Use a POSIX host supporting project `.codex/hooks.json`, the `Stop` event on
stdin and blocking stderr feedback on exit 2. Review the [policy](ai-and-review.md),
[hook command](../.codex/hooks.json), [handler](../scripts/agent-stop.mjs),
[checker](../scripts/guides.mjs) and local Git configuration **before** trusting
the checkout. Hooks run local code with host permissions; do not assume sandbox
confinement. Use trusted Git and pinned Node on PATH. Start at the repository
root. On builds listing `codex_hooks` in `codex features list`, start with
`codex --enable codex_hooks`, trust only the reviewed project and approve the
reviewed hook if prompted. Recheck after edits. An already-enabled host may
load it on trust. Nothing here installs user settings or a Git hook.

To smoke-check the handler without an agent, pipe a synthetic event from the
root: `printf '%s' '{"hook_event_name":"Stop","stop_hook_active":true}' | node scripts/agent-stop.mjs`.
Expect exit 0 on a clean tree and 2 for a broken tracked link or unavailable Git.
This does not establish that a host loaded or enforced the hook.

Each invocation compares the working tree with HEAD, including staged changes
and nonignored untracked names. Markdown, package manifests, checker changes
and missing paths select the guide check (new docs still need staging). Existing
changed JS files get `node --check`; tracked changes get `git diff --check HEAD`.
No build, native launch or full tests. Fix reported errors and retry; repeated
Stop events rerun checks even with `stop_hook_active` set. A host may disable,
skip or time out a hook, limit retries, or let the user interrupt. Other clients,
ignored files, already committed changes and staged content hidden by working-tree
edits are outside this guard. It cannot prevent commits, override host policy or
replace CI or human review.
