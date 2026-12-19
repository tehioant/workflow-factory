"""Build and verify a local desktop release candidate; publication is disabled."""

import argparse
import json
import os
from pathlib import Path
import platform
import re
import shutil
import subprocess
import sys
import tarfile
from tempfile import TemporaryDirectory

# CLI use must not leave bytecode in the checkout (including when publication is refused).
sys.dont_write_bytecode = True
from release_evidence import PROFILE, digest_file, inspect_deb, verify_bundle, write_evidence
from release_plan import OID, VERSION, add_plan_args, git, plan

ROOT = Path(__file__).resolve().parents[1]
TARGET = "x86_64-unknown-linux-gnu"
DENIED = "Publication disabled: no approved destination or human approval gate."


def require_clean(root, source):
    head, tree = git(root, "rev-parse", "HEAD", "HEAD^{tree}").splitlines()
    if source != dict(commit=head, tree=tree) or git(
        root, "status", "--porcelain", "--untracked-files=all", "--ignore-submodules=none"
    ):
        raise ValueError("Build requires the exact reviewed candidate in a clean checkout")


def build_deb(root, out, release):
    if platform.system() != "Linux" or platform.machine() != "x86_64":
        raise ValueError(f"This build path requires {PROFILE}; macOS evidence is pending")
    os_release = platform.freedesktop_os_release()
    if (os_release.get("ID"), os_release.get("VERSION_ID")) != ("ubuntu", "24.04"):
        raise ValueError(f"This build path requires {PROFILE}; other platform evidence is pending")
    require_clean(root, release["source"])
    desktop = root / "desktop"
    version = release["nextVersion"]
    configured = json.loads((desktop / "src-tauri/tauri.conf.json").read_text(encoding="utf-8"))["version"]
    if version is None or configured != version:
        raise ValueError("Commit the planned version in Tauri config before building; a no-release plan cannot build")
    if not out.is_absolute() or out.is_symlink():
        raise ValueError("Use a new absolute output path outside the checkout")
    out = out.resolve()
    if out.is_relative_to(root) or out.exists():
        raise ValueError("Use a new absolute output path outside the checkout")

    tauri = desktop / "node_modules/.bin/tauri"
    command = [str(tauri), "build", "--ci", "--bundles", "deb", "--target", TARGET, "--", "--locked"]
    allowed = ("PATH", "HOME", "TMPDIR", "LANG", "LC_ALL", "CARGO_HOME", "RUSTUP_HOME")
    environment = {name: os.environ[name] for name in allowed if name in os.environ}
    environment["RUSTUP_AUTO_INSTALL"] = "0"

    def tool_version(tool):
        output = subprocess.check_output([tool, "--version"], cwd=desktop, env=environment, encoding="utf-8")
        return output.partition("\n")[0].strip()

    tools = {name: tool_version(name) for name in ("node", "npm", "rustc", "cargo", "dpkg-deb")}
    node_version = (root / ".node-version").read_text(encoding="utf-8").strip()
    npm_version = json.loads((root / "package.json").read_text(encoding="utf-8"))["packageManager"]
    if tools["node"] != f"v{node_version}" or f"npm@{tools['npm']}" != npm_version:
        raise ValueError("Use the project's pinned Node and npm versions")
    toolchain = (desktop / "rust-toolchain.toml").read_text(encoding="utf-8")
    pins = re.findall(r'^channel\s*=\s*"(\d+\.\d+\.\d+)"\s*$', toolchain, re.MULTILINE)
    if len(pins) != 1:
        raise ValueError("Expected one pinned Rust toolchain channel")
    rust_version = pins[0]
    if any(tools[name].split()[:2] != [name, rust_version] for name in ("rustc", "cargo")):
        raise ValueError("Use the project's pinned Rust and Cargo versions")
    tools["tauri"] = tool_version(str(tauri))
    expected_tauri = json.loads((desktop / "package.json").read_text(encoding="utf-8"))["devDependencies"]["@tauri-apps/cli"]
    if tools["tauri"].split()[-1:] != [expected_tauri]:
        raise ValueError("Use the project's pinned, locally installed Tauri CLI")

    with TemporaryDirectory(prefix=".release-build-", dir=out.parent) as temp:
        scratch = Path(temp)
        target = scratch / "target"
        staged = scratch / "evidence"
        staged.mkdir()
        settings = dict(CARGO_TARGET_DIR=str(target), CARGO_NET_OFFLINE="true", npm_config_offline="true")
        log = staged / "build.log"
        with log.open("wb") as stream:
            result = subprocess.run(command, cwd=desktop, env={**environment, **settings},
                                    stdout=stream, stderr=subprocess.STDOUT, check=False)
        if result.returncode:
            with log.open("rb") as stream:
                shutil.copyfileobj(stream, sys.stderr.buffer)
            raise subprocess.CalledProcessError(result.returncode, command)
        require_clean(root, release["source"])
        outputs = list((target / TARGET / "release/bundle/deb").glob("*.deb"))
        if len(outputs) != 1:
            raise ValueError("Expected exactly one Debian package in the fresh release target")
        path = outputs[0]
        artifact = dict(name=path.name, sha256=digest_file(path))
        copied = staged / path.name
        shutil.copyfile(path, copied)
        if digest_file(copied) != artifact["sha256"]:
            raise ValueError("Package checksum changed during handoff")
        sbom, control = inspect_deb(copied, artifact)
        if (control["Version"], control["Architecture"]) != (version, "amd64"):
            raise ValueError("Debian metadata does not match the planned version and architecture")
        write_evidence(staged, artifact, sbom, release,
                       dict(profile=PROFILE, target=TARGET, os=os_release["PRETTY_NAME"],
                            kernel=platform.release(), tools=tools, argv=command, settings=settings,
                            cwd="desktop", exitCode=result.returncode))
        out.mkdir(mode=0o700)  # Exclusive admission; do not overwrite existing output.
        for entry in staged.iterdir():
            entry.rename(out / entry.name)
    return artifact


def verify_candidate(args):
    if not (OID.fullmatch(args.commit) and OID.fullmatch(args.tree) and VERSION.fullmatch(args.version)):
        raise ValueError("Expected explicit reviewed commit, tree and stable release version")
    if (args.base is None) != (args.previous_version is None):
        raise ValueError("Supply --base and --previous-version together for a history review")
    expected = None
    if args.base is not None:
        expected = plan(ROOT, args.base, args.commit, args.previous_version)
    statement = verify_bundle(args.bundle, args.allowed_signers, dict(commit=args.commit, tree=args.tree),
                              args.version, args.sha256, expected_plan=expected)
    if expected is None:
        print("Verified signature and checksum bindings; publication is disabled.")
        return
    predicate = statement["predicate"]
    build = predicate["build"]
    if type(build["exitCode"]) is not int or build["exitCode"] != 0 or build["target"] != TARGET:
        raise ValueError("Expected a successful build for the Debian release target")
    print(json.dumps(dict(plan=expected, subject=statement["subject"],
                          sidecarSha256=predicate["sidecarSha256"], publication="disabled"),
                     indent=2, sort_keys=True))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    build = commands.add_parser("build", help="build the pinned candidate and write unsigned evidence locally")
    add_plan_args(build)
    build.add_argument("--out", type=Path, required=True)
    inventory = commands.add_parser("inventory", help="print unsigned SPDX for an existing Debian archive")
    inventory.add_argument("package", type=Path)
    inventory.add_argument("--sha256", required=True)
    verify = commands.add_parser("verify", help="verify exact signed local evidence with a separate trust file")
    verify.add_argument("--base")
    verify.add_argument("--previous-version")
    verify.add_argument("--bundle", type=Path, required=True)
    verify.add_argument("--allowed-signers", type=Path, required=True)
    for flag in ("commit", "tree", "version", "sha256"):
        verify.add_argument(f"--{flag}", required=True)
    commands.add_parser("publish", help="always refused; there is no publication route")
    args = parser.parse_args()
    if args.command == "publish":
        sys.exit(DENIED)
    if args.command == "inventory":
        path = args.package.absolute()
        if path.suffix != ".deb" or digest_file(path) != args.sha256:
            raise ValueError("Expected a Debian archive matching the reviewed checksum")
        document, _ = inspect_deb(path, dict(name=path.name, sha256=args.sha256))
        print(json.dumps(document, indent=2, sort_keys=True))
        return
    if args.command == "build":
        release = plan(ROOT, args.base, args.head, args.version)
        artifact = build_deb(ROOT, args.out, release)
        print(json.dumps(dict(package=artifact, out=str(args.out), signature="pending", publication="disabled")))
    else:
        verify_candidate(args)


if __name__ == "__main__":
    try:
        main()
    except (ValueError, KeyError, TypeError, OSError, subprocess.SubprocessError, tarfile.TarError) as error:
        sys.exit(str(error))