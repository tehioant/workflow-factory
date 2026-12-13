#!/bin/sh
set -eu

version=8.30.1
config=.gitleaks.toml
root=$(git rev-parse --show-toplevel)
cd "$root"
tools=$(git rev-parse --path-format=absolute --git-common-dir)/workflow-factory-tools
scanner=$tools/gitleaks

fail() { printf '%s\n' "$*" >&2; exit 1; }

if [ "${1:-}" = install ] && [ "$#" -eq 1 ]; then
  case "$(uname -s):$(uname -m)" in
    Linux:x86_64) platform=linux_x64; digest=551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb ;;
    Linux:aarch64|Linux:arm64) platform=linux_arm64; digest=e4a487ee7ccd7d3a7f7ec08657610aa3606637dab924210b3aee62570fb4b080 ;;
    Darwin:x86_64) platform=darwin_x64; digest=dfe101a4db2255fc85120ac7f3d25e4342c3c20cf749f2c20a18081af1952709 ;;
    Darwin:arm64) platform=darwin_arm64; digest=b40ab0ae55c505963e365f271a8d3846efbc170aa17f2607f13df610a9aeb6a5 ;;
    *) fail 'Gitleaks setup supports Linux and macOS on x64 or ARM64.' ;;
  esac
  mkdir -p "$tools"
  tmp=$(mktemp -d "$tools/install.XXXXXX")
  trap 'rm -rf -- "$tmp"' EXIT
  trap 'exit 1' HUP INT TERM
  archive=gitleaks_${version}_${platform}.tar.gz
  curl --fail --silent --show-error --location --proto '=https' --proto-redir '=https' \
    --max-time 60 --output "$tmp/$archive" \
    "https://github.com/gitleaks/gitleaks/releases/download/v$version/$archive"
  if command -v sha256sum >/dev/null 2>&1; then
    (cd "$tmp" && printf '%s  %s\n' "$digest" "$archive" | sha256sum -c)
  else
    (cd "$tmp" && printf '%s  %s\n' "$digest" "$archive" | shasum -a 256 -c)
  fi
  tar -xOzf "$tmp/$archive" gitleaks > "$tmp/gitleaks"
  chmod 755 "$tmp/gitleaks"
  [ "$("$tmp/gitleaks" version)" = "$version" ] || fail 'Unexpected Gitleaks version.'
  mv -f -- "$tmp/gitleaks" "$scanner"
  printf 'Installed Gitleaks %s.\n' "$version"
  exit 0
fi

case "${1:-}:$#" in
  staged:1)
    staged=$(git rev-parse --verify ":$config" 2>/dev/null) || fail "Missing staged check policy: $config. Stage it before committing."
    [ -f "$config" ] && [ ! -L "$config" ] &&
      [ "$(git hash-object --no-filters -- "$config")" = "$staged" ] ||
      fail "Unstaged check policy: $config. Stage or restore it before committing."
    # Gitleaks' staged mode cannot pass --no-textconv to Git.
    status=0
    git config --get-regexp '^diff\..*\.textconv$' >/dev/null || status=$?
    [ "$status" -eq 1 ] || fail 'Cannot scan staged bytes with Git text converters or invalid Git config.'
    set -- --staged
    ;;
  range:3)
    [ "$(git rev-parse --is-shallow-repository)" = false ] || fail 'Fetch full Git history before scanning a range.'
    for id in "$2" "$3"; do
      case "$id" in *[!0-9a-f]*|'') fail 'Expected full commit IDs.' ;; esac
      [ "${#id}" -eq 40 ] || fail 'Expected full commit IDs.'
      [ "$(git cat-file -t "$id")" = commit ] || fail 'Missing commit; fetch the full range.'
    done
    git merge-base --is-ancestor "$2" "$3" || fail 'The scan base is not an ancestor of the tip.'
    # Walk all introduced commits and also inspect merge resolutions against their first parents.
    set -- "--log-opts=--no-ext-diff --no-textconv --diff-merges=first-parent $2..$3"
    ;;
  *) fail 'Usage: sh scripts/gitleaks.sh install | staged | range <base SHA> <tip SHA>' ;;
esac

[ -x "$scanner" ] && [ "$("$scanner" version)" = "$version" ] ||
  fail 'Install the pinned Gitleaks with: sh scripts/gitleaks.sh install'
# This Gitleaks version also loads the root ignore file even with --gitleaks-ignore-path.
[ ! -e .gitleaksignore ] && [ ! -L .gitleaksignore ] || fail 'Unexpected .gitleaksignore; review rule changes explicitly.'
exec "$scanner" git --config "$root/$config" --gitleaks-ignore-path /dev/null \
  --ignore-gitleaks-allow --redact=100 --no-banner --timeout 60 "$@" "$root"
