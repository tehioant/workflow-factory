#!/bin/sh
# Local routing aid, not a required check or proof of approval.
set -eu
[ "$#" -eq 2 ] || { echo 'Usage: sh scripts/review-risk.sh BASE HEAD' >&2; exit 2; }
base=$(git rev-parse --verify --end-of-options "$1^{commit}")
head=$(git rev-parse --verify --end-of-options "$2^{commit}")
cd "$(git rev-parse --show-toplevel)"
# Include both sides of renames, including moves out of sensitive directories.
paths=$(git diff --no-ext-diff --no-renames --name-only "$base...$head" -- \
  desktop/engine desktop/src-tauri desktop/src runtime \
  .github .githooks .codex .agents scripts desktop/scripts \
  AGENTS.md desktop/AGENTS.md docs/ai-and-review.md \
  .node-version '*package.json' '*package-lock.json' '*Cargo.toml' '*Cargo.lock' \
  '*rust-toolchain.toml' '*.config.*' '*.npmrc' '*/.cargo/*' '.cargo')
printf 'Base: %s\nHead: %s\n' "$base" "$head"
if [ -n "$paths" ]; then
  printf 'Elevated review recommended for:\n%s\n' "$paths"
else
  echo 'No path match. Check behavior against docs/ai-and-review.md before classifying.'
fi
