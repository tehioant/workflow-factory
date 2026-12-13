#!/usr/bin/env bash
set -euo pipefail

trap 'printf "Cargo advisory audit unavailable: tool, database, lock, or report failure.\n" >&2; exit 2' ERR
cd -- "$(dirname -- "$0")/../.."
root=$PWD
[[ -f desktop/Cargo.lock && ! -L desktop/Cargo.lock ]]
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT

bash scripts/security/fetch-tool.sh cargo-audit "$work"
# Avoid repository-local audit settings and stale shared databases. Never compile crates.
cd "$work"
status=0
timeout 65s "$work/cargo-audit" audit --file "$root/desktop/Cargo.lock" \
  --db "$work/advisory-db" --url https://github.com/RustSec/advisory-db.git \
  --json --deny warnings --no-yanked > report.json 2> diagnostics || status=$?
[[ $status == 0 || $status == 1 ]]
db=$(git -C advisory-db rev-parse HEAD 2>/dev/null)
summary=$(jq -ers --arg db "$db" --argjson status "$status" '
  def positive_integer: type == "number" and . > 0 and . == floor;
  def advisory_id: .advisory.id | type == "string" and test("^RUSTSEC-[0-9]{4}-[0-9]{4,}$");
  if length != 1 then error("invalid Cargo report") else .[0] end |
  [.vulnerabilities.list[], (.warnings[][])] as $findings |
  ($findings | length) as $count |
  if (.database["advisory-count"] | positive_integer) and
     (.database["last-commit"] == $db) and
     (.lockfile["dependency-count"] | positive_integer) and
     (.settings.ignore == [] and .settings.target_arch == [] and .settings.target_os == [] and .settings.severity == null) and
     (.vulnerabilities.list | type == "array") and
     (.vulnerabilities.count == (.vulnerabilities.list | length)) and
     (.vulnerabilities.found == (.vulnerabilities.count > 0)) and
     (.warnings | type == "object" and all(.[]; type == "array")) and
     all($findings[]; advisory_id) and (($status == 0) == ($count == 0))
  then "\(.lockfile["dependency-count"]) locked crates; RustSec \($db); \(.vulnerabilities.count) vulnerabilities, \([.warnings[][]] | length) warnings" +
       (if $count == 0 then "" else "; IDs: \($findings | map(.advisory.id) | unique | join(", "))" end)
  else error("invalid Cargo report") end
' report.json 2>/dev/null)
if [[ $status == 0 ]]; then
  printf 'Cargo advisory audit clean: %s\n' "$summary"
  exit 0
fi
printf 'Cargo advisory findings: %s\n' "$summary" >&2
exit 1
