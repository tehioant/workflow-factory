#!/usr/bin/env bash
set -euo pipefail

cd -- "$(dirname -- "$0")/../.."
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
trap 'printf "SAST unavailable: tool, source inventory, or report failure.\n" >&2; exit 2' ERR

bash scripts/security/fetch-tool.sh ast-grep "$work"
git ls-files --cached -z -- '*.rs' '*.js' '*.mjs' '*.cjs' '*.jsx' '*.ts' '*.cts' '*.mts' '*.tsx' '*.svelte' > "$work/files"
mapfile -d '' -t files < "$work/files"
rust=0
scripts=0
for i in "${!files[@]}"; do
  file=./${files[i]}
  [[ -f $file && ! -L $file ]]
  files[i]=$file
  case $file in
    *.rs) rust=$((rust + 1)) ;;
    *) scripts=$((scripts + 1)) ;;
  esac
done
[[ $rust -gt 0 && $scripts -gt 0 ]]

status=0
timeout 45s "$work/ast-grep" scan --config scripts/security/sgconfig.yml \
  --custom-languages=ignore --no-ignore hidden --no-ignore dot --no-ignore vcs \
  --no-ignore global --no-ignore exclude --error=no-suppress-all --json=compact \
  -- "${files[@]}" > "$work/report" 2> "$work/diagnostics" || status=$?
# Print rule and location only, never raw source excerpts from the scanner.
[[ $status == 0 || $status == 1 ]]
count=$(jq -er 'if type == "array" then length else error("invalid SAST report") end' "$work/report" 2>/dev/null)
if [[ $status == 0 && $count == 0 && ! -s $work/diagnostics ]]; then
  printf 'SAST clean: %d Rust and %d JS/TS/Svelte tracked files.\n' "$rust" "$scripts"
  exit 0
fi
[[ $status == 1 && $count -gt 0 ]]
jq -r 'sort_by(.file, .range.start.line, .range.start.column, .ruleId)[] | "\(.ruleId): \(.file | @json):\(.range.start.line + 1)"' "$work/report"
printf 'SAST findings: %d source policy violation(s).\n' "$count" >&2
exit 1
