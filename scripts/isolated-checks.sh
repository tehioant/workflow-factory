#!/bin/sh
# Run from a reviewed repository root. No caller-supplied test paths or flags.
set -eu
[ "$#" -eq 0 ] || { echo 'Usage: sh scripts/isolated-checks.sh' >&2; exit 2; }
node=$(command -v node)
pin=$(cat .node-version)
api=desktop/node_modules/@tauri-apps/api
for file in runtime/egress.mjs test/runtime.test.mjs \
  desktop/test/definition-snapshots.test.ts desktop/src/lib/commands.ts \
  desktop/src/lib/editor.ts desktop/src/lib/run-presentation.ts \
  "$api/package.json" "$api/core.js" "$api/external/tslib/tslib.es6.js"
do
  [ -f "$file" ] && [ "$(realpath "$file")" = "$(pwd -P)/$file" ] || {
    echo "Missing or redirected sandbox input: $file" >&2
    exit 1
  }
  set -- "$@" --ro-bind "$file" "/work/$file"
done

exec env -i PATH=/usr/bin:/bin bwrap --unshare-all --unshare-user --disable-userns \
  --die-with-parent --new-session --clearenv --setenv HOME /home/check \
  --dir /home/check --proc /proc --dev /dev --tmpfs /tmp \
  --ro-bind /usr/lib /usr/lib --symlink usr/lib /lib --ro-bind /usr/lib64 /lib64 \
  --ro-bind "$node" /bin/node "$@" --chdir /work \
  /bin/node --input-type=module -e '
    import assert from "node:assert/strict";
    import { existsSync } from "node:fs";
    import { networkInterfaces } from "node:os";
    import { execFileSync } from "node:child_process";
    assert.equal(process.versions.node, process.argv[1]);
    assert.deepEqual({ ...process.env }, { HOME: "/home/check", PWD: "/work" });
    assert.ok(Object.values(networkInterfaces()).flat().every(address => address.internal));
    for (const path of ["/run", "/var/run", "/work/.git", "/work/.env"]) assert.ok(!existsSync(path));
    execFileSync(process.execPath, ["--experimental-strip-types", "--test", "--test-reporter=tap",
      "desktop/test/definition-snapshots.test.ts", "test/runtime.test.mjs"], {stdio: "inherit"});
  ' "$pin" </dev/null
