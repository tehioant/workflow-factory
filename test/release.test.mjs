import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const scripts = fileURLToPath(new URL('../scripts/', import.meta.url));
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'workflow-factory-release-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
function run(cwd, program, args, input) {
  const env = {
    PATH: process.env.PATH,
    HOME: cwd,
    GIT_CONFIG_NOSYSTEM: '1',
    PYTHONNOUSERSITE: '1',
  };
  const result = spawnSync(program, args, { cwd, env, encoding: 'utf8', input });
  if (result.error) throw result.error;
  return result;
}
function ok(cwd, program, args, input) {
  const result = run(cwd, program, args, input);
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}

test('release planning is deterministic over explicit first-parent commits', (t) => {
  const cwd = fixture(t);
  const git = (...args) =>
    ok(cwd, 'git', [
      '-c',
      'user.name=Fixture',
      '-c',
      'user.email=fixture@example.invalid',
      '-c',
      'commit.gpgsign=false',
      '-c',
      'core.hooksPath=/dev/null',
      ...args,
    ]).trim();
  const commit = (...args) => {
    git('commit', '--allow-empty', '-q', ...args);
    return git('rev-parse', 'HEAD');
  };
  git('init', '-q', '-b', 'main', '--object-format=sha1', '--template=');
  const base = commit('-m', 'chore: fixture baseline');
  const patch = commit('-m', 'fix(core): retain status');
  git('checkout', '-q', '-b', 'topic');
  const side = commit('-m', 'feat!: should not count from a side branch');
  git('checkout', '-q', 'main');
  const feature = commit('-m', 'feat: add release preview');
  git('merge', '-q', '--no-ff', 'topic', '-m', 'chore: integrate topic');
  const head = commit(
    '-m',
    'fix(api): change interface',
    '-m',
    'BREAKING CHANGE: replace old field',
  );
  const cli = (previous, candidate) => [
    join(scripts, 'release_plan.py'),
    '--base',
    previous,
    '--head',
    candidate,
    '--version',
    '0.1.9',
  ];
  const multiline = commit(
    '-m',
    'fix: migrate inputs',
    '-m',
    'BREAKING-CHANGE:\nReplace legacy inputs',
  );
  const before = git('show-ref');
  assert.equal(JSON.parse(ok(cwd, 'python3', cli(head, multiline))).nextVersion, '1.0.0');
  const text = ok(cwd, 'python3', cli(base, head));
  assert.equal(ok(cwd, 'python3', cli(base, head)), text);
  const plan = JSON.parse(text);
  assert.equal(plan.nextVersion, '1.0.0');
  assert.equal(plan.source.commit, head);
  assert.equal(plan.source.tree, git('rev-parse', 'HEAD^{tree}'));
  assert.match(plan.changelog, /add release preview/);
  assert.match(plan.changelog, /BREAKING CHANGE: replace old field/);
  assert.doesNotMatch(plan.changelog, /side branch/);
  assert.equal(JSON.parse(ok(cwd, 'python3', cli(base, patch))).nextVersion, '0.1.10');
  assert.equal(JSON.parse(ok(cwd, 'python3', cli(base, feature))).nextVersion, '0.2.0');
  assert.equal(JSON.parse(ok(cwd, 'python3', cli(head, head))).nextVersion, null);
  assert.notEqual(run(cwd, 'python3', cli('HEAD', head)).status, 0);
  const rejected = run(cwd, 'python3', cli(side, head));
  assert.notEqual(rejected.status, 0);
  assert.match(rejected.stderr, /first-parent/);
  assert.equal(git('show-ref'), before);
  assert.equal(git('status', '--porcelain'), '');
});
test('package evidence binds measured files, source and signed bytes', (t) => {
  const cwd = fixture(t);
  const receipt = ok(cwd, 'python3', [
    '-B',
    '-c',
    String.raw`
import hashlib
import io
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tarfile

sys.path.insert(0, sys.argv[1])
import release_evidence as release

bundle = Path("bundle")
bundle.mkdir()
artifact = bundle / "fixture.deb"
root = Path("package-root")
payload = root / "usr/share/toy/data.txt"
payload.parent.mkdir(parents=True)
data = b"harmless fixture payload\n"
payload.write_bytes(data)
payload.with_name("alias").symlink_to(payload.name)
control = {"Package": "toy", "Version": "1.2.3", "Architecture": "all", "Depends": "libtoy (>= 1)"}
if shutil.which("dpkg-deb"):
    metadata = root / "DEBIAN/control"
    metadata.parent.mkdir()
    metadata.parent.chmod(0o755)  # dpkg requires this even under a private caller umask.
    metadata.write_text("\n".join(f"{field}: {value}" for field, value in control.items())
                        + "\nMaintainer: Fixture <fixture@example.invalid>\nDescription: Inert fixture\n")
    subprocess.run(["dpkg-deb", "--build", "--root-owner-group", str(root), str(artifact)],
                   check=True, stdout=subprocess.PIPE)
    package = {"name": artifact.name, "sha256": hashlib.sha256(artifact.read_bytes()).hexdigest()}
    document, extracted = release.inspect_deb(artifact, package)
    assert {field: extracted[field] for field in control} == control
    import json
    command = [sys.executable, "-B", str(Path(sys.argv[1]) / "release_candidate.py"),
               "inventory", str(artifact), "--sha256", package["sha256"]]
    snapshot = subprocess.run(command, capture_output=True, text=True)
    assert snapshot.returncode == 0, snapshot.stderr
    fresh = json.loads(snapshot.stdout)
    for key in ("files", "packages", "relationships"):
        assert fresh[key] == document[key]
    wrong = subprocess.run(command[:-1] + ["0" * 64], capture_output=True, text=True)
    assert wrong.returncode != 0 and not wrong.stdout and "checksum" in wrong.stderr
    print(f"Native dpkg-deb reader: {extracted['Package']} {extracted['Version']} "
          f"{extracted['Architecture']}; archive sha256={package['sha256']}")
else:
    # Keep the SPDX and signature-bindings checks on hosts without dpkg (e.g. macOS).
    artifact.write_bytes(b"not a Debian archive; signature fixture only")
    package = {"name": artifact.name, "sha256": hashlib.sha256(artifact.read_bytes()).hexdigest()}
    with io.BytesIO() as stream:
        with tarfile.open(fileobj=stream, mode="w") as archive:
            archive.add(root / "usr", arcname="./usr")
        stream.seek(0)
        document = release.spdx_document(package, control, stream)
    from copy import deepcopy
    from unittest.mock import Mock
    release.inspect_deb = Mock(return_value=(deepcopy(document), control))
    print("dpkg-deb unavailable: payload-tar and signature checks only")
assert document["spdxVersion"] == "SPDX-2.3"
assert document["packages"][0]["checksums"] == [{"algorithm": "SHA256", "checksumValue": package["sha256"]}]
assert len(document["files"]) == 1
assert document["files"][0]["fileName"] == "./usr/share/toy/data.txt"
assert document["files"][0]["checksums"][1]["checksumValue"] == hashlib.sha256(data).hexdigest()
assert document["packages"][0]["packageVerificationCode"]["packageVerificationCodeExcludedFiles"] == ["./usr/share/toy/alias"]
assert "libtoy (>= 1)" in document["packages"][0]["comment"]

(bundle / "build.log").write_text("Fixture only; no native build.\n")
source = dict(commit="a" * 40, tree="b" * 40)
release.write_evidence(bundle, package, document, dict(source=source, nextVersion="1.2.3"), {"profile": "fixture"})

key = Path("ephemeral")
key_env = {"PATH": os.environ["PATH"], "HOME": str(Path.cwd())}
subprocess.run(["ssh-keygen", "-q", "-t", "ed25519", "-N", "", "-f", str(key)], check=True, env=key_env)
public = key.with_suffix(".pub").read_text().split()
trust = Path("allowed-signers")
trust.write_text(f'{release.PRINCIPAL} namespaces="{release.NAMESPACE}" {" ".join(public[:2])}\n')
statement = bundle / "provenance.json"
def sign(path):
    subprocess.run(["ssh-keygen", "-Y", "sign", "-f", str(key), "-n", release.NAMESPACE, str(path)], check=True, env=key_env)

sign(statement)
def signed_copy(directory):
    copy = Path(directory)
    copy.mkdir()
    shutil.copyfile(artifact, copy / artifact.name)
    shutil.copyfile(bundle / "build.log", copy / "build.log")
    release.write_evidence(copy, package, document, dict(source=source, nextVersion="1.2.3"), {"profile": "fixture"})
    sign(copy / "provenance.json")
    return copy

document["packages"][0]["versionInfo"] = "4.5.6"
bad = signed_copy("wrong-package-inventory")
document["packages"][0]["versionInfo"] = control["Version"]
document["packages"][0]["filesAnalyzed"] = 1
numeric = signed_copy("numeric-files-analyzed")
document["packages"][0]["filesAnalyzed"] = True
document["files"][0]["checksums"][1]["checksumValue"] = "0" * 64
incorrect = signed_copy("wrong-file-inventory")
key.unlink()
key.with_suffix(".pub").unlink()

def verify(expected_source=source, profile="fixture", **kwargs):
    return release.verify_bundle(bundle, trust, expected_source, "1.2.3", package["sha256"], profile=profile, **kwargs)

def refuses(message, action):
    try:
        action()
    except (ValueError, subprocess.CalledProcessError) as error:
        assert message in str(error), str(error)
    else:
        raise AssertionError(f"Expected refusal: {message}")

assert verify()["subject"][0]["digest"]["sha256"] == package["sha256"]
refuses("SBOM does not describe the reviewed package", lambda: release.verify_bundle(
    bad, trust, source, "1.2.3", package["sha256"], profile="fixture"))
for invalid in (incorrect, numeric):
    refuses("inventory mismatch", lambda: release.verify_bundle(
        invalid, trust, source, "1.2.3", package["sha256"], profile="fixture"))
expected_plan = dict(source=source, nextVersion="1.2.3")
assert verify(expected_plan=expected_plan)["predicate"]["source"] == source
refuses("reviewed history", lambda: verify(expected_plan=dict(expected_plan, changelog="different")))
refuses("reviewed source", lambda: verify(expected_source=dict(source, tree="c" * 40)))
refuses("reviewed source", lambda: verify(profile=release.PROFILE))
for path, message in [(artifact, "package checksum"), (bundle / "sbom.spdx.json", "sbom.spdx.json checksum"), (bundle / "plan.json", "plan.json checksum"), (bundle / "build.log", "build.log checksum"), (statement, "ssh-keygen")]:
    original = path.read_bytes()
    path.write_bytes(original + b" ")
    refuses(message, verify)
    path.write_bytes(original)
`,
    scripts,
  ]);
  assert.doesNotMatch(receipt, /Good .* signature/);
  t.diagnostic(receipt.trim());
});

test('admitted Debian build forwards locked Cargo argv and refuses dirty source', (t) => {
  const cwd = fixture(t);
  const receipt = ok(cwd, 'python3', [
    '-B',
    '-c',
    String.raw`
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
from types import SimpleNamespace
from unittest.mock import Mock, patch

sys.path.insert(0, sys.argv[1])
import release_candidate as candidate

root = Path.cwd() / "checkout"
desktop = root / "desktop"
config = desktop / "src-tauri/tauri.conf.json"
config.parent.mkdir(parents=True)
config.write_text('{"version": "1.2.3"}')
(root / ".node-version").write_text("24.22.3\n")
(root / "package.json").write_text('{"packageManager": "npm@11.19.1"}')
(desktop / "rust-toolchain.toml").write_text('[toolchain]\nchannel = "1.99.1"\n')
(desktop / "package.json").write_text('{"devDependencies": {"@tauri-apps/cli": "2.12.4"}}')

def git(*args):
    return subprocess.check_output(["git", "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid",
                                    "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", *args],
                                   cwd=root, encoding="utf-8").strip()

git("init", "-q", "--object-format=sha1", "--template=")
git("add", ".")
git("commit", "-qm", "fixture build inputs")
source = dict(commit=git("rev-parse", "HEAD"), tree=git("rev-parse", "HEAD^{tree}"))
plan = dict(source=source, nextVersion="1.2.3")
out = root.parent / "bundle"
tauri = str(desktop / "node_modules/.bin/tauri")
target = "x86_64-unknown-linux-gnu"
archive = b"subprocess fixture only; not a Debian archive"
name = "fixture.deb"
digest = hashlib.sha256(archive).hexdigest()

def version(argv, *, cwd, encoding, env):
    assert env["RUSTUP_AUTO_INSTALL"] == "0" and "UNRELATED_SETTING" not in env
    assert cwd == desktop and encoding == "utf-8"
    tool, flag = argv
    assert flag == "--version"
    return {"node": "v24.22.3", "npm": "11.19.1", "rustc": "rustc 1.99.1", "cargo": "cargo 1.99.1",
            "dpkg-deb": "dpkg-deb fixture", tauri: "tauri-cli 2.12.4"}[tool] + "\n"

def build(argv, *, cwd, env, stdout, stderr, check):
    assert argv == [tauri, "build", "--ci", "--bundles", "deb", "--target", target, "--", "--locked"]
    assert cwd == desktop and stderr == subprocess.STDOUT and check is False
    assert "UNRELATED_SETTING" not in env
    assert env["CARGO_NET_OFFLINE"] == env["npm_config_offline"] == "true"
    build_target = Path(env["CARGO_TARGET_DIR"])
    assert build_target.is_relative_to(out.parent) and not build_target.exists()
    bundle = build_target / target / "release/bundle/deb"
    bundle.mkdir(parents=True)
    (bundle / name).write_bytes(archive)
    stdout.write(b"Stubbed Tauri subprocess; no native build.\n")
    return subprocess.CompletedProcess(argv, 0)

def inventory(path, package):
    assert path.name == name and path.read_bytes() == archive
    assert package == dict(name=name, sha256=digest)
    return {"fixtureOnly": True}, {"Version": "1.2.3", "Architecture": "amd64"}

runner = SimpleNamespace(STDOUT=subprocess.STDOUT, check_output=Mock(side_effect=version), run=Mock(side_effect=build))
host = Mock(spec=candidate.platform)
host.system.return_value = "Linux"
host.machine.return_value = "x86_64"
host.freedesktop_os_release.return_value = {"ID": "ubuntu", "VERSION_ID": "24.04", "PRETTY_NAME": "Fixture"}
host.release.return_value = "fixture-kernel"
with (patch.multiple(candidate, subprocess=runner, platform=host),
      patch.object(candidate, "inspect_deb", autospec=True, side_effect=inventory) as inspect):
    other = root.parent / "clean-copy"
    git("clone", "--quiet", "--local", "--no-hardlinks", str(root), str(other))
    pinned_config = config.read_bytes()
    config.write_bytes(pinned_config + b"\n")
    for overrides in ({}, {"GIT_DIR": str(other / ".git"), "GIT_WORK_TREE": str(other),
                           "GIT_INDEX_FILE": str(other / ".git/index")}):
        with patch.dict(os.environ, overrides):
            try:
                candidate.build_deb(root, out, plan)
            except ValueError as error:
                assert "exact reviewed candidate in a clean checkout" in str(error)
            else:
                raise AssertionError("Dirty source must not start a build")
    assert not out.exists()
    runner.check_output.assert_not_called()
    runner.run.assert_not_called()
    inspect.assert_not_called()
    config.write_bytes(pinned_config)
    with patch.dict(os.environ, UNRELATED_SETTING="fixture-only"):
        package = candidate.build_deb(root, out, plan)
    runner.run.assert_called_once()
    inspect.assert_called_once()

statement = json.loads((out / "provenance.json").read_text())
evidence = statement["predicate"]
assert evidence["source"] == source and evidence["version"] == "1.2.3"
assert statement["subject"] == [dict(name=name, digest=dict(sha256=digest))]
assert evidence["build"]["argv"] == runner.run.call_args.args[0]
assert evidence["build"]["exitCode"] == 0
assert package == dict(name=name, sha256=digest) and (out / name).read_bytes() == archive
assert (out / "build.log").read_text() == "Stubbed Tauri subprocess; no native build.\n"
assert not (out / "provenance.json.sig").exists()
assert not git("status", "--porcelain")
print("Seeded clean source admitted; unsigned fixture; subprocess argv=" + json.dumps(evidence["build"]["argv"]))
`,
    scripts,
  ]);
  for (const line of receipt.trim().split('\n')) t.diagnostic(line);
});

test('history review requires a successful target build and cannot authorize publication', (t) => {
  const cwd = fixture(t);
  const script = join(scripts, 'release_candidate.py');
  const handoff = ok(cwd, 'python3', [
    '-B',
    '-c',
    String.raw`
import sys
from pathlib import Path
from hashlib import sha256
import json
import subprocess
from unittest import TestCase
from unittest.mock import patch
sys.path.insert(0, sys.argv[1])
import release_candidate as cli
import release_evidence as evidence
import tempfile
tempfile.tempdir = str(Path.cwd())

check = TestCase()
source = dict(commit="a" * 40, tree="b" * 40)
release = dict(source=source, nextVersion="1.2.3", changelog="review these notes")
bundle = Path("bundle")
bundle.mkdir()
trust = Path("trust")
trust.write_bytes(b"independent trust fixture")
package = bundle / "toy.deb"
package.write_bytes(b"inert package fixture")
sha = sha256(package.read_bytes()).hexdigest()
spdx = dict(spdxVersion="SPDX-2.3", comment=evidence.SCOPE, files=[{}], relationships=[],
            packages=[dict(packageFileName=package.name, versionInfo="1.2.3", filesAnalyzed=True,
                           checksums=[dict(algorithm="SHA256", checksumValue=sha)])])
(bundle / "sbom.spdx.json").write_text(json.dumps(spdx))
(bundle / "plan.json").write_text(json.dumps(release))
(bundle / "build.log").write_bytes(b"log")
(bundle / "provenance.json.sig").write_bytes(b"signature fixture")
sides = {name: sha256((bundle / name).read_bytes()).hexdigest() for name in evidence.SIDECARS}
build = dict(profile=evidence.PROFILE, exitCode=0, target=cli.TARGET, cwd="desktop",
             tools={tool: "fixture" for tool in ("node", "npm", "rustc", "cargo", "dpkg-deb", "tauri")},
             argv=["/build/desktop/node_modules/.bin/tauri", "build", "--ci", "--bundles", "deb",
                   "--target", cli.TARGET, "--", "--locked"], os="Ubuntu 24.04", kernel="fixture")
statement = dict(_type=evidence.STATEMENT, predicateType=evidence.PREDICATE,
                 subject=[dict(name=package.name, digest=dict(sha256=sha))],
                 predicate=dict(source=source, version="1.2.3", sbomScope=evidence.SCOPE,
                                sidecarSha256=sides, build=build))
provenance = bundle / "provenance.json"
provenance.write_text(json.dumps(statement))
sys.argv = ["release_candidate.py", "verify", "--bundle", "bundle", "--allowed-signers", "trust",
            "--commit", source["commit"], "--tree", source["tree"], "--version", "1.2.3", "--sha256", sha,
            "--base", "e" * 40, "--previous-version", "1.2.2"]
with (patch.object(cli, "plan", autospec=True, return_value=release) as plan,
      patch.object(evidence.subprocess, "run", autospec=True) as signature,
      patch.object(evidence, "inspect_deb", autospec=True, return_value=(spdx, dict(Architecture="amd64")))):
    with check.assertRaisesRegex(ValueError, "independent"):
        cli.main()
    plan.reset_mock()
    signature.reset_mock()
    sys.argv.extend(["--trust-sha256", sha256(trust.read_bytes()).hexdigest(),
                     "--sbom-sha256", sides["sbom.spdx.json"],
                     "--provenance-sha256", sha256(provenance.read_bytes()).hexdigest()])
    cli.main()
    plan.assert_called_once_with(cli.ROOT, "e" * 40, source["commit"], "1.2.2")
    signature.assert_called_once()
    assert signature.call_args.kwargs["input"] == provenance.read_bytes()
    signature.side_effect = subprocess.CalledProcessError(1, "ssh-keygen")
    with check.assertRaises(subprocess.CalledProcessError):
        cli.main()
    signature.side_effect = None
    for path in (trust, package, provenance, *(bundle / name for name in sides)):
        original = path.read_bytes()
        path.write_bytes(original + b" ")
        with check.assertRaisesRegex(ValueError, "checksum"):
            cli.main()
        path.write_bytes(original)
    for change in (dict(exitCode=1), dict(exitCode=False), dict(target="wrong"), dict(tools={}), dict(argv=[])):
        with patch.dict(build, change):
            provenance.write_text(json.dumps(statement))
            sys.argv[-1] = sha256(provenance.read_bytes()).hexdigest()
            with check.assertRaisesRegex(ValueError, "successful build"):
                cli.main()
for path in bundle.iterdir():
    path.unlink()
bundle.rmdir()
trust.unlink()

# Prepared handoff only; no signing, building or HTTP.
from unittest.mock import Mock
import release_publish as pub
repo = "tehioant/workflow-factory"
api = "https://api.github.com/repos/" + repo
tag = "v1.2.3"
notes = dict(tag_name=tag, target_commitish=source["commit"], name=tag,
             body=release["changelog"], prerelease=False)
assets = {"toy.deb": b"deb", "plan.json": b"notes"}
hashes = {name: sha256(data).hexdigest() for name, data in assets.items()}
packet = dict(plan=release, assets=hashes, trustSha256="a" * 64, publication="disabled")
manifest = dict(repository=repo, release=notes, review=packet, uploadNames={name: name for name in assets})
approval = dict(manifest=manifest, requester=1, author=2, reviewer=3, approved=True,
                human=True, protectedSource=True, protectedTag=True, bypassAllowed=False)
authority = Mock()
authority.lookup.return_value = approval
authority.reserve.return_value = True
record = dict(notes, id=7, draft=False)
by_tag = api + "/releases/tags/" + tag
url = api + "/releases/7"
listing = [dict(id=i, name=name, state="uploaded") for i, name in enumerate(assets, 1)]
reads = {api + "/git/ref/tags/" + tag: dict(ref="refs/tags/" + tag, object=dict(type="commit", sha=source["commit"])),
         url: dict(record, draft=True), url + "/assets?per_page=100": listing,
         api + "/releases/assets/1": b"deb", api + "/releases/assets/2": b"notes"}
public = Mock(side_effect=[None, record])
writes = []
def request(method, endpoint, *, json=None, data=None, accept=None):
    if method == "GET":
        if endpoint == by_tag:
            return public()
        if isinstance(reads[endpoint], bytes):
            assert accept == "application/octet-stream"
        return reads[endpoint]
    writes.append((method, endpoint, json, data))
    if endpoint == api + "/releases":
        return dict(record, draft=True)
    if method == "PATCH":
        raise pub.UncertainWrite("response lost")
    return listing[len(writes)-2]

with patch.object(pub, "review_candidate", autospec=True, return_value=(packet, assets)) as verify:
    args = object()
    def publish():
        return pub.publish(args, authority=authority, request=request)
    with check.assertRaises(PermissionError):
        pub.publish(args, request=request)
    for change in (dict(reviewer=1), dict(reviewer=2), dict(bypassAllowed=True), dict(human=False),
                   dict(protectedSource=False), dict(protectedTag=False), dict(approved=1),
                   dict(manifest=dict(manifest, repository="other"))):
        with patch.dict(approval, change), check.assertRaises(PermissionError):
            publish()
    with patch.dict(assets, {"toy.deb": b"changed"}), check.assertRaises(ValueError):
        publish()
    with patch.dict(reads[api + "/git/ref/tags/" + tag]["object"], sha="f" * 40), check.assertRaises(PermissionError):
        publish()
    assert not writes and not public.called
    receipt = publish()
    verify.assert_called_with(args)
    authority.lookup.assert_called_with(repo, tag)
    authority.reserve.assert_called_once_with(repo, tag, manifest)
    assert receipt == dict(repository=repo, tag=tag, id=7, assets=hashes)
    uploads = "https://uploads.github.com/repos/" + repo + "/releases/7/assets?name="
    assert writes == [("POST", api + "/releases", dict(notes, draft=True), None),
                      ("POST", uploads + "toy.deb", None, b"deb"),
                      ("POST", uploads + "plan.json", None, b"notes"),
                      ("PATCH", url, {"draft": False}, None)]
    public.side_effect = None
    public.return_value = record
    assert publish() == receipt
    with patch.dict(reads, {api + "/releases/assets/2": b"changed"}), check.assertRaises(ValueError):
        publish()
    with patch.dict(reads, {url + "/assets?per_page=100": listing[:1]}), check.assertRaises(ValueError):
        publish()
    with patch.dict(record, body="changed"), check.assertRaises(ValueError):
        publish()
    public.return_value = None
    authority.reserve.return_value = False
    with check.assertRaises(PermissionError):
        publish()
    assert len(writes) == 4
    # Loss of authority after reservation must stop, even if an exact record appears.
    public.side_effect = [None, record]
    authority.reserve.return_value = True
    authority.lookup.side_effect = [approval, None, approval]
    with check.assertRaises(PermissionError):
        publish()
    assert len(writes) == 4
`,
    scripts,
  ]);
  const review = JSON.parse(handoff);
  assert.equal(review.publication, 'disabled');
  assert.equal(review.plan.changelog, 'review these notes');
  assert.equal(review.subject[0].digest.sha256, review.assets['toy.deb']);
  assert.equal(review.sidecarSha256['plan.json'], review.assets['plan.json']);
  assert.match(review.trustSha256, /^[0-9a-f]{64}$/);
  const denied = run(cwd, 'python3', ['-B', script, 'publish']);
  assert.notEqual(denied.status, 0);
  assert.equal(denied.stdout, '');
  assert.match(
    denied.stderr,
    /Publication disabled: no approved destination or human approval gate/,
  );
  assert.notEqual(
    run(cwd, 'python3', ['-B', script, 'publish', '--approved', '--destination', 'fixture']).status,
    0,
  );
  assert.deepEqual(readdirSync(cwd), []);
});
