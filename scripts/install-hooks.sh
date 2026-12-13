#!/bin/sh
set -eu
cd "$(git rev-parse --show-toplevel)"

existing=$(git config --get core.hooksPath || :)
case "$existing" in
  .githooks) ;;
  '')
    hooks=$(git rev-parse --git-path hooks)
    for file in "$hooks"/*; do
      case "$file" in *.sample) continue ;; esac
      if [ -f "$file" ] && [ -x "$file" ]; then
        printf '%s\n' 'Existing Git hook found; merge the hook checks manually.' >&2
        exit 1
      fi
    done
    ;;
  *) printf '%s\n' 'Existing core.hooksPath found; merge the hook checks manually.' >&2; exit 1 ;;
esac
node desktop/scripts/verify-source.mjs --toolchain-only
[ -d node_modules/prettier ] && [ -d node_modules/eslint ] || {
  printf '%s\n' 'Run the frozen npm installs before installing hooks.' >&2
  exit 1
}
sh scripts/gitleaks.sh install
git config --local core.hooksPath .githooks
[ "$(git config --get core.hooksPath)" = .githooks ]
printf '%s\n' 'Installed the Workflow Factory pre-commit hook.'
