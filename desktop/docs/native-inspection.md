# Inspect the native desktop without a real user profile

This opt-in path opens **one** real Tauri / WebKitGTK window with the bundled UI on
an isolated X11 display. Use it on a separately approved **x86_64 Linux** host as an
unprivileged user. It is not a dev server, browser preview, installed-app smoke
or runtime test. There is no macOS, Wayland-only, or unsandboxed fallback.

## Prepare a reviewed binary (no launch)

Use the pinned toolchains and frozen installs in [checks.md](checks.md) and the
native prerequisites in [distribution.md](distribution.md). Provision system
`bubblewrap`, `xvfb`, `xauth`, `xkbcomp` and Python 3.10+. The operator
commands below also need `ffmpeg` with `x11grab` and `xdotool`. The host must allow
Bubblewrap's unprivileged user, PID, IPC, network and UTS namespaces; do not work
around restrictions using `sudo`, a less isolated wrapper or WebKit sandbox flags.

From the reviewed checkout's `desktop/` directory, with dependencies already
cached, the pinned Tauri CLI can build the local binary without installing,
launching, packaging or signing it:

```sh
CARGO_NET_OFFLINE=true ./node_modules/.bin/tauri build --no-bundle -- --locked
```

Retain the clean source HEAD/tree, successful build command and SHA-256 of
`desktop/target/release/workflow-desktop` (unless you set a different Cargo target
directory). Don't reuse an old output after a failed build. The launcher checks
the exact copied binary digest and a mode marker; neither proves source provenance.
Use only the executable from the reviewed build receipt, never arbitrary binaries.

## Open one disposable inspection session

From the repository root, set `REVIEWED_SHA256` from the receipt, and set
`PRIVATE_SCRATCH` to an existing absolute user-owned `0700` directory without
symlink aliases, outside the checkout and not a directory with production data.
When separately approved to open the window, run:

```sh
python3 -I -B desktop/scripts/inspect-native.py --launch \
  --scratch "$PRIVATE_SCRATCH" \
  --binary "$PWD/desktop/target/release/workflow-desktop" \
  --sha256 "$REVIEWED_SHA256"
```

The command snapshots the reviewed executable and creates a fresh private HOME
and XDG data/config/cache/state/runtime directories. Inspection startup checks
the exact disposable data path, requires a new app-data directory, and
uses the engine's normal validated save to create revision 1 of the bundled
**SYNTHETIC — Native inspection** workflow. It has two connected blocks and no
configuration, Run, session or credential. Normal startup does not seed a
workflow. The launcher takes no profile, fixture or display override. It binds
only the stock system assets and needed binaries plus its generated session;
there is no host home, host display, D-Bus socket, Docker CLI/socket or inherited
network namespace or environment. Xvfb listens only on private Unix sockets with
its own cookie. WebKit debugging is not enabled. The native handler admits
saved-data reads and normal quit, not saving, execution, readiness, recovery or
sign-in. Some ordinary controls may still be visible; this is not a separate UI.

## Inspect with ordinary OS input

While the launcher is running, paste its printed `wf_inspect()` definition in a
second local shell. It runs the requested **OS tool** in a second sandbox with
only the isolated X11 connection, not access to the profile or user's desktop.
Do not point a browser, host-wide screen capture or host desktop input tool at
this session. No automation endpoint or debugging port is exposed.

Capture the native screen to a PNG in a fresh private directory **outside** the
sandbox. For example, with `CAPTURE_DIR` set to that directory:

```sh
wf_inspect /usr/bin/ffmpeg -nostdin -hide_banner -loglevel error \
  -f x11grab -video_size 1280x800 -framerate 1 -i :99.0 \
  -frames:v 1 -c:v png -threads 1 -f image2pipe pipe:1 > "$CAPTURE_DIR/native.png"
```

Open the PNG locally. Keep screenshots private.
Expect the Workflow Factory editor, not just a mapped or black frame. The X11
window title is `Workflow Factory Desktop — Synthetic inspection`. To direct
keyboard input to that window (not the operator's desktop):

```sh
if WINDOW_ID=$(wf_inspect /usr/bin/xdotool search --onlyvisible --name \
  '^Workflow Factory Desktop — Synthetic inspection$') &&
  case "$WINDOW_ID" in (''|0*|*[!0-9]*) false ;; (*) true ;; esac; then
  wf_inspect /usr/bin/xdotool windowfocus "$WINDOW_ID" key Tab
else
  printf '%s\n' 'Stop: expected exactly one visible inspection window.' >&2
fi
```

Stop if the search or focus failed. Use `Tab` / `shift+Tab` and
`Return` on the focused control, or use `wf_inspect /usr/bin/xdotool mousemove X Y
click 1` with coordinates from a fresh screenshot. In **Workflows**, open
**SYNTHETIC — Native inspection** (2 AI blocks, revision 1); select **Collect
example** to inspect its prompt. Capture after each interaction to verify it.
Do not attempt to run, configure providers, probe runtime readiness or sign in.

To finish, use **Safe shutdown** in the window, or interrupt the launcher with
Ctrl+C. For graceful quit, select **Inspect fresh shutdown state**, check that
work and workers are zero and setup absent, then select the consent checkbox,
**Confirm safe shutdown**. An idle session exits directly. Use **Recheck
completion and quit** only if the dialog remains open after resolving pending work. Normal exit,
interrupt and the ten-minute timeout stop the private process namespace and
discard its profile. Keep selected PNGs outside it. A hard kill of the launcher
can leave the generated `wf-native-*` directory; remove only
the specific owned directory it printed after confirming the session is gone.
If sandbox setup fails, do not retry on the shared display.

Run the focused checks from the repository root without starting a window:

```sh
node --test --test-reporter=tap test/native-inspection.test.mjs test/desktop-launch.test.mjs
(cd desktop && cargo test --offline --locked -p workflow-desktop --bin workflow-desktop desktop_app::tests::inspection_storage_saves_only_a_new_synthetic_definition -- --exact)
```

The first command checks launch arguments, refusal paths and handler wiring with
processes mocked. The second exercises the real engine store in a temporary
directory. Confirm one Rust test ran; zero matches is not a pass. Neither check
establishes live isolation.
Window startup, rendering, X11 input delivery and graceful quit must be observed
separately on the approved host. This procedure does not qualify packaged-app
installation, live containment, authentication, Docker or model execution.