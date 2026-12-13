#!/usr/bin/env bash
set -euo pipefail

# Digest is from the upstream GitHub release asset metadata for this exact asset.
[[ $(uname -s):$(uname -m) == Linux:x86_64 ]] || {
  printf 'Security tools require Linux x86_64.\n' >&2
  exit 2
}
case ${1-} in
  ast-grep)
    url=https://github.com/ast-grep/ast-grep/releases/download/0.51.4/app-x86_64-unknown-linux-gnu.zip
    digest=d45e3e09868fe7feda84a8d3ea507529c651b5a251e4a39b628a4030180b02e1
    member=ast-grep
    ;;
  cargo-audit)
    url=https://github.com/rustsec/rustsec/releases/download/cargo-audit/v0.23.0/cargo-audit-x86_64-unknown-linux-gnu-v0.23.0.tgz
    digest=b77993532b253fcbf550996d7716465ec3d734d4e74e7f87bfb65a19add0fb59
    member=cargo-audit-x86_64-unknown-linux-gnu-v0.23.0/cargo-audit
    ;;
  *) printf 'Unknown security tool.\n' >&2; exit 2 ;;
esac

# Caller supplies a private disposable directory. Verify before extraction.
archive="$2/archive"
binary="$2/$1"
curl -q --proto '=https' --proto-redir '=https' -fsSL --max-time 25 --max-filesize 50000000 -o "$archive" "$url"
printf '%s  %s\n' "$digest" "$archive" | sha256sum --check --status
case $1 in
  ast-grep) unzip -p "$archive" "$member" > "$binary" ;;
  cargo-audit) tar -xOzf "$archive" "$member" > "$binary" ;;
esac
rm "$archive"
chmod 700 "$binary"
