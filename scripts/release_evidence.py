"""Measure Debian package payloads and verify detached local build provenance."""

from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import stat
import subprocess
import tarfile
from uuid import uuid4


PROFILE = "ubuntu-24.04-x86_64"
PRINCIPAL = "workflow-factory-release"
NAMESPACE = "workflow-factory-release-evidence"
STATEMENT = "https://in-toto.io/Statement/v1"
PREDICATE = "https://github.com/tehioant/workflow-factory/blob/main/desktop/docs/release-preparation.md#local-provenance-predicate-v1"
SIDECARS = ("sbom.spdx.json", "plan.json", "build.log")
SCOPE = ("Measured regular files in the Debian data archive only; non-regular payload entries "
         "are excluded. Control scripts/metadata, embedded component identities, system "
         "dependencies and separately provisioned runtimes are not inventoried.")


def digest_file(path):
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, "rb") as stream:
        if not stat.S_ISREG(os.fstat(stream.fileno()).st_mode):
            raise ValueError(f"Not a regular evidence file: {path.name}")
        digest = hashlib.sha256()
        while chunk := stream.read(1024 * 1024):
            digest.update(chunk)
        return digest.hexdigest()


def checksums(stream):
    sha1 = hashlib.sha1(usedforsecurity=False)  # Mandatory SPDX 2.3 file identifier, not a trust check.
    sha256 = hashlib.sha256()
    while chunk := stream.read(1024 * 1024):
        sha1.update(chunk)
        sha256.update(chunk)
    return [dict(algorithm="SHA1", checksumValue=sha1.hexdigest()),
            dict(algorithm="SHA256", checksumValue=sha256.hexdigest())]


def payload_files(members):
    measured, excluded = {}, set()
    with tarfile.open(fileobj=members, mode="r|") as archive:
        for member in archive:
            if member.isdir():
                continue
            path = PurePosixPath(member.name)
            if path.is_absolute() or ".." in path.parts or not path.parts:
                raise ValueError("Invalid Debian payload member path")
            name = "./" + path.as_posix()
            if name in measured or name in excluded:
                raise ValueError("Duplicate Debian payload member path")
            if member.isreg():
                stream = archive.extractfile(member)
                if stream is None:
                    raise ValueError("Unreadable Debian payload member")
                with stream:
                    measured[name] = checksums(stream)
            else:
                excluded.add(name)
    if not measured:
        raise ValueError("No regular package payload files were measured")
    return measured, sorted(excluded)


def spdx_document(package, control, members):
    measured, excluded = payload_files(members)
    files = [dict(SPDXID=f"SPDXRef-File-{number}", fileName=name, checksums=values,
                  licenseConcluded="NOASSERTION", licenseInfoInFiles=["NOASSERTION"],
                  copyrightText="NOASSERTION")
             for number, (name, values) in enumerate(sorted(measured.items()), 1)]
    file_sha1 = sorted(values[0]["checksumValue"] for values in measured.values())
    verification: dict[str, str | list[str]] = dict(packageVerificationCodeValue=hashlib.sha1(
        "".join(file_sha1).encode("ascii"), usedforsecurity=False).hexdigest())
    if excluded:
        verification["packageVerificationCodeExcludedFiles"] = excluded
    declared = "; ".join(f"{field}: {control[field]}" for field in
                         ("Pre-Depends", "Depends", "Recommends", "Suggests") if control.get(field))
    comment = f"Architecture: {control['Architecture']}. Declared, not resolved: {declared or 'none'}"
    identity = dict(SPDXID="SPDXRef-Package", name=control["Package"], versionInfo=control["Version"],
                    packageFileName=package["name"], downloadLocation="NOASSERTION", filesAnalyzed=True,
                    checksums=[dict(algorithm="SHA256", checksumValue=package["sha256"])],
                    packageVerificationCode=verification, licenseConcluded="NOASSERTION",
                    licenseDeclared="NOASSERTION", licenseInfoFromFiles=["NOASSERTION"],
                    copyrightText="NOASSERTION", comment=comment)
    relationships = [dict(spdxElementId="SPDXRef-DOCUMENT", relationshipType="DESCRIBES",
                          relatedSpdxElement="SPDXRef-Package")]
    relationships.extend(dict(spdxElementId="SPDXRef-Package", relationshipType="CONTAINS",
                              relatedSpdxElement=file["SPDXID"]) for file in files)
    return dict(SPDXID="SPDXRef-DOCUMENT", spdxVersion="SPDX-2.3", dataLicense="CC0-1.0",
                name=package["name"], documentNamespace=f"https://spdx.org/spdxdocs/workflow-factory-debian-{uuid4()}",
                creationInfo=dict(created=datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                                  creators=["Tool: Workflow-Factory-release-evidence-1"]),
                comment=SCOPE, packages=[identity], files=files, relationships=relationships)


def inspect_deb(path, package):
    """Use dpkg to stream the actual data tar; do not extract, install or run the package."""
    fields = ("Package", "Version", "Architecture", "Pre-Depends", "Depends", "Recommends", "Suggests")
    control = {field: subprocess.check_output(
        ["dpkg-deb", "--field", str(path), field], encoding="utf-8"
    ).strip() for field in fields}
    if not all(control[field] for field in fields[:3]):
        raise ValueError("Debian package identity is incomplete")
    command = ["dpkg-deb", "--fsys-tarfile", str(path)]
    with subprocess.Popen(command, stdout=subprocess.PIPE) as process:
        assert process.stdout is not None
        with process.stdout as stream:
            document = spdx_document(package, control, stream)
            while stream.read(1024 * 1024):
                pass  # Drain trailing tar padding and require the decoder's actual exit.
        if status := process.wait():
            raise subprocess.CalledProcessError(status, command)
    if digest_file(path) != package["sha256"]:
        raise ValueError("Package checksum changed during inventory")
    return document, control


def write_json(path, data):
    with path.open("x", encoding="utf-8") as stream:
        json.dump(data, stream, indent=2, sort_keys=True)
        stream.write("\n")


def write_evidence(bundle, package, spdx, plan, builder):
    write_json(bundle / "sbom.spdx.json", spdx)
    write_json(bundle / "plan.json", plan)
    sides = {name: digest_file(bundle / name) for name in SIDECARS}
    write_json(bundle / "provenance.json", {
        "_type": STATEMENT,
        "subject": [dict(name=package["name"], digest=dict(sha256=package["sha256"]))],
        "predicateType": PREDICATE,
        "predicate": dict(source=plan["source"], version=plan["nextVersion"], build=builder,
                          sidecarSha256=sides, sbomScope=SCOPE),
    })


def verify_bundle(bundle, signers, source, version, sha256, *, profile=PROFILE, expected_plan=None):
    bundle, signers = Path(bundle).resolve(), Path(signers).resolve(strict=True)
    if signers.is_relative_to(bundle) or not signers.is_file():
        raise ValueError("A separately acquired, trusted allowed-signers file is required")
    if not re.fullmatch(r"[0-9a-f]{64}", sha256):
        raise ValueError("A reviewed SHA-256 package digest is required")
    payload = (bundle / "provenance.json").read_bytes()
    subprocess.run(["ssh-keygen", "-Y", "verify", "-f", str(signers), "-I", PRINCIPAL,
                    "-n", NAMESPACE, "-s", str(bundle / "provenance.json.sig")],
                   input=payload, stdout=subprocess.DEVNULL, check=True)
    statement = json.loads(payload)
    if statement["_type"] != STATEMENT or statement["predicateType"] != PREDICATE:
        raise ValueError("Unexpected provenance statement or predicate type")
    predicate = statement["predicate"]
    if (predicate["source"] != source or predicate["version"] != version
            or predicate["build"]["profile"] != profile or predicate["sbomScope"] != SCOPE):
        raise ValueError("Statement does not match the reviewed source, version, profile and SBOM scope")
    subject, = statement["subject"]
    name = subject["name"]
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_. +()-]*\.deb", name):
        raise ValueError("Expected a single, safe Debian package filename")
    if subject["digest"] != {"sha256": sha256} or digest_file(bundle / name) != sha256:
        raise ValueError("Reviewed package checksum mismatch")
    if set(predicate["sidecarSha256"]) != set(SIDECARS):
        raise ValueError("Unexpected provenance sidecar set")
    recorded = predicate["sidecarSha256"]
    if digest_file(bundle / "build.log") != recorded["build.log"]:
        raise ValueError("build.log checksum mismatch")
    parsed = {}
    for side in ("sbom.spdx.json", "plan.json"):
        data = (bundle / side).read_bytes()
        if hashlib.sha256(data).hexdigest() != recorded[side]:
            raise ValueError(f"{side} checksum mismatch")
        parsed[side] = json.loads(data)
    sbom = parsed["sbom.spdx.json"]
    deb, = sbom["packages"]
    if (sbom["spdxVersion"], sbom["comment"], deb["packageFileName"], deb["versionInfo"], deb["checksums"]) != (
        "SPDX-2.3", SCOPE, name, version, [{"algorithm": "SHA256", "checksumValue": sha256}]
    ):
        raise ValueError("SBOM does not describe the reviewed package")
    # Python treats 1 as equal to True; SPDX requires a JSON boolean.
    if deb.get("filesAnalyzed") is not True:
        raise ValueError("Debian inventory mismatch: filesAnalyzed")
    measured, control = inspect_deb(bundle / name, dict(name=name, sha256=sha256))
    # Document namespace and creation time change on each independent inventory.
    for key in ("packages", "files", "relationships"):
        if sbom[key] != measured[key]:
            raise ValueError(f"Debian inventory mismatch: {key}")
    if profile == PROFILE and control["Architecture"] != "amd64":
        raise ValueError("Unexpected Debian architecture")
    release = parsed["plan.json"]
    if (release["source"], release["nextVersion"]) != (source, version):
        raise ValueError("Release plan does not match the reviewed source and version")
    if expected_plan is not None and release != expected_plan:
        raise ValueError("Signed plan does not match the reviewed history")
    return statement
