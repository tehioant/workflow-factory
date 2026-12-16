"""Opt-in Linux inspection of the bundled native desktop; no network or host profile."""

import argparse
import hashlib
import mmap
import os
from pathlib import Path
import platform
import re
import shlex
import shutil
import stat
import subprocess
import sys
import tempfile

INSPECTION_FLAG = "--wf-native-inspection-v1"
DISPLAY_NUMBER = 99
TIMEOUT_SECONDS = 600
# Explicit /usr/bin allowlist; WebKit's own helpers come from the system library tree.
PROGRAMS = (
    "Xvfb", "awk", "bwrap", "fmt", "getopt", "kill", "mcookie", "sh", "stty",
    "xauth", "xkbcomp", "xvfb-run",
)
SYSTEM_PATHS = ("/usr/lib", "/usr/lib64", "/usr/libexec", "/usr/share", "/etc/fonts", "/etc/ld.so.cache")
PROFILE_DIRS = ("home", "data", "config", "cache", "state", "runtime")


def sandbox():
    command = [
        "/usr/bin/bwrap", "--unshare-user", "--unshare-ipc", "--unshare-pid",
        "--unshare-net", "--unshare-uts", "--cap-drop", "ALL", "--new-session",
        "--die-with-parent", "--clearenv", "--hostname", "wf-inspection",
        "--proc", "/proc", "--dev", "/dev", "--tmpfs", "/tmp", "--tmpfs", "/run",
        "--symlink", "usr/bin", "/bin", "--symlink", "usr/lib", "/lib",
        "--symlink", "usr/lib64", "/lib64", "--setenv", "PATH", "/usr/bin",
        "--setenv", "LANG", "C.UTF-8",
    ]
    for path in SYSTEM_PATHS:
        command.extend(("--ro-bind", path, path))
    return command


def launch_command(session):
    command = sandbox()
    for name in PROGRAMS:
        path = f"/usr/bin/{name}"
        command.extend(("--ro-bind", path, path))
    command.extend((
        "--bind", str(session / "profile"), "/profile",
        "--bind", str(session / "control"), "/control",
        "--bind", str(session / "x11"), "/tmp/.X11-unix",
        "--ro-bind", str(session / "workflow-desktop"), "/candidate/workflow-desktop",
        "--chdir", "/profile", "--setenv", "HOME", "/profile/home",
        "--setenv", "GIO_USE_VFS", "local", "--setenv", "GSETTINGS_BACKEND", "memory",
        "--setenv", "GDK_BACKEND", "x11", "--setenv", "NO_AT_BRIDGE", "1",
    ))
    for name in PROFILE_DIRS[1:]:
        variable = "XDG_RUNTIME_DIR" if name == "runtime" else f"XDG_{name.upper()}_HOME"
        command.extend(("--setenv", variable, f"/profile/{name}"))
    command.extend((
        "--", "/usr/bin/xvfb-run", f"--server-num={DISPLAY_NUMBER}", "--auth-file=/control/Xauthority",
        "--error-file=/dev/stderr", "--server-args=-screen 0 1280x800x24 -extension MIT-SHM -noreset -nolisten tcp",
        "/candidate/workflow-desktop", INSPECTION_FLAG,
    ))
    return command


def inspection_command(session):
    # The second sandbox runs ordinary OS tools and can see only the private display.
    return sandbox() + [
        "--ro-bind", "/usr/bin", "/usr/bin", "--ro-bind", str(session / "control"), "/control",
        "--ro-bind", str(session / "x11"), "/tmp/.X11-unix",
        "--setenv", "HOME", "/tmp", "--setenv", "DISPLAY", f":{DISPLAY_NUMBER}",
        "--setenv", "XAUTHORITY", "/control/Xauthority", "--",
    ]


def check_host():
    if sys.platform != "linux" or platform.machine() != "x86_64" or os.geteuid() == 0:
        raise ValueError("requires an unprivileged x86_64 Linux host with bubblewrap and Xvfb")
    for name in PROGRAMS:
        if not os.access(f"/usr/bin/{name}", os.X_OK):
            raise ValueError(f"missing system prerequisite: /usr/bin/{name}")


def snapshot_binary(source, destination, expected_sha256):
    with os.fdopen(os.open(source, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), "rb") as candidate:
        if not stat.S_ISREG(os.fstat(candidate.fileno()).st_mode) or candidate.read(4) != b"\x7fELF":
            raise ValueError("candidate must be a regular ELF build with the inspection handler")
        candidate.seek(0)
        with destination.open("xb") as target:
            shutil.copyfileobj(candidate, target)
    with destination.open("rb") as snapshot:
        digest = hashlib.sha256()
        while chunk := snapshot.read(1024 * 1024):
            digest.update(chunk)
        if digest.hexdigest() != expected_sha256:
            raise ValueError("candidate SHA-256 differs from the reviewed build receipt")
        with mmap.mmap(snapshot.fileno(), 0, access=mmap.ACCESS_READ) as image:
            if image.find(INSPECTION_FLAG.encode()) < 0:
                raise ValueError("candidate lacks the inspection-mode marker; rebuild the reviewed checkout")
    destination.chmod(0o500)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--launch", action="store_true", required=True, help="explicitly admit one native window")
    parser.add_argument("--binary", type=Path, required=True, help="absolute path to the reviewed bundled executable")
    parser.add_argument("--sha256", required=True, help="exact SHA-256 from the reviewed build receipt")
    parser.add_argument("--scratch", type=Path, required=True, help="existing private absolute scratch directory")
    args = parser.parse_args(argv)
    try:
        check_host()
        scratch = args.scratch
        if not scratch.is_absolute() or scratch.resolve(strict=True) != scratch or not scratch.is_dir():
            raise ValueError("scratch must be an existing absolute directory without symlink aliases")
        info = scratch.stat()
        if info.st_uid != os.geteuid() or stat.S_IMODE(info.st_mode) != 0o700:
            raise ValueError("scratch directory must be user-owned and private (0700)")
        if not args.binary.is_absolute() or not re.fullmatch(r"[0-9a-f]{64}", args.sha256):
            raise ValueError("an absolute binary path and 64 lowercase SHA-256 hex characters are required")
        with tempfile.TemporaryDirectory(prefix="wf-native-", dir=scratch) as fresh:
            session = Path(fresh)
            snapshot_binary(args.binary, session / "workflow-desktop", args.sha256)
            for name in ("profile", "control", "x11"):
                (session / name).mkdir(mode=0o700)
            for name in PROFILE_DIRS:
                (session / "profile" / name).mkdir(mode=0o700)
            (session / "control" / "Xauthority").touch(mode=0o600, exist_ok=False)

            inspect = shlex.join(inspection_command(session))
            print(f"Private session: {session}\nPaste this function in another shell:\n"
                  f'wf_inspect() {{ /usr/bin/env -i {inspect} "$@"; }}', flush=True)
            return subprocess.run(launch_command(session), env={}, stdin=subprocess.DEVNULL,
                                  timeout=TIMEOUT_SECONDS, check=False).returncode
    except (OSError, ValueError) as error:
        parser.error(str(error))
    except subprocess.TimeoutExpired:
        print("Native inspection timed out; the private session was stopped.", file=sys.stderr)
        return 124
    except KeyboardInterrupt:
        return 130


if __name__ == "__main__":
    sys.exit(main())