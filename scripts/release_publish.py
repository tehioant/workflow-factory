"""GitHub Releases adapter; no authority or transport installed."""

from hashlib import sha256
import json
import re

from release_candidate import DENIED, review_candidate


REPO = "tehioant/workflow-factory"
API = f"https://api.github.com/repos/{REPO}"
UPLOADS = f"https://uploads.github.com/repos/{REPO}"


class UncertainWrite(Exception):
    """The transport sent a mutation but cannot establish its outcome."""


def require_approval(authority, tag, manifest):
    # Authenticated lookup by destination, never a decision supplied with a bundle.
    approval = authority.lookup(REPO, tag)
    if not isinstance(approval, dict):
        raise PermissionError(DENIED)
    identities = [approval.get(key) for key in ("requester", "author", "reviewer")]
    if (not all(type(actor) is int and actor > 0 for actor in identities)
            or identities[-1] in identities[:-1]
            or approval.get("bypassAllowed") is not False
            or not all(approval.get(key) is True for key in
                       ("approved", "human", "protectedSource", "protectedTag"))
            or json.dumps(approval.get("manifest"), sort_keys=True) != json.dumps(manifest, sort_keys=True)):
        raise PermissionError(DENIED)


def positive_id(record):
    value = record["id"]
    if type(value) is not int or value <= 0:
        raise ValueError("Invalid GitHub identifier")
    return value


def check_release(record, notes, draft, release_id):
    if (not record or record.get("draft") is not draft or record.get("prerelease") is not False
            or any(record.get(key) != value for key, value in notes.items())
            or (release_id is not None and positive_id(record) != release_id)):
        raise ValueError("Missing or mismatched release; reconcile manually")
    return positive_id(record)


def read_assets(request, release_id, expected):
    # Fewer than one page: a full page or any unknown asset is a conflict.
    listing = request("GET", f"{API}/releases/{release_id}/assets?per_page=100")
    if len(listing) != len(expected) or {item["name"] for item in listing} != set(expected):
        raise ValueError("Release asset set mismatch")
    observed = {}
    for item in listing:
        if item["state"] != "uploaded":
            raise ValueError("Incomplete release asset")
        data = request("GET", f"{API}/releases/assets/{positive_id(item)}", accept="application/octet-stream")
        observed[item["name"]] = sha256(data).hexdigest()
    if observed != expected:
        raise ValueError("Downloaded release checksum mismatch")
    return observed


def publish(args, *, authority=None, request=None):
    """For a trusted host only. Never accept a cached packet, URL or approval flag."""
    if authority is None or request is None:
        raise PermissionError(DENIED)
    packet, assets = review_candidate(args)
    if {name: sha256(data).hexdigest() for name, data in assets.items()} != packet["assets"]:
        raise ValueError("Verified release bytes changed")
    plan = packet["plan"]
    tag = "v" + plan["nextVersion"]
    commit = plan["source"]["commit"]
    notes = dict(tag_name=tag, target_commitish=commit, name=tag, body=plan["changelog"], prerelease=False)
    # GitHub renames spaces and special characters. Bind the wire names explicitly.
    names = {name: re.sub(r"[^A-Za-z0-9._-]", "-", name) for name in assets}
    expected = {names[name]: digest for name, digest in packet["assets"].items()}
    manifest = dict(repository=REPO, release=notes, review=packet, uploadNames=names)
    by_tag = f"{API}/releases/tags/{tag}"

    def authorize():
        require_approval(authority, tag, manifest)
        ref = request("GET", f"{API}/git/ref/tags/{tag}")
        if (ref["ref"] != f"refs/tags/{tag}" or ref["object"]["type"] != "commit"
                or ref["object"]["sha"] != commit):
            raise PermissionError("Expected protected lightweight tag at reviewed commit")

    authorize()
    record = request("GET", by_tag)
    release_id = None
    if record is None:
        # Atomic, durable, one-shot reservation, including across response loss.
        if authority.reserve(REPO, tag, manifest) is not True:
            raise PermissionError("Release not reserved; reconcile before retry")
        try:
            authorize()
            draft = request("POST", f"{API}/releases", json=dict(notes, draft=True))
            release_id = check_release(draft, notes, True, None)
            for name, data in assets.items():
                authorize()
                url = f"{UPLOADS}/releases/{release_id}/assets?name={names[name]}"
                item = request("POST", url, data=data)
                if item["name"] != names[name] or item["state"] != "uploaded":
                    raise ValueError("Unexpected upload result")
            url = f"{API}/releases/{release_id}"
            check_release(request("GET", url), notes, True, release_id)
            read_assets(request, release_id, expected)
            authorize()
            request("PATCH", url, json={"draft": False})
        except UncertainWrite:
            # Never repeat a mutation. Only a complete public readback resolves uncertainty.
            pass
        record = request("GET", by_tag)
    release_id = check_release(record, notes, False, release_id)
    observed = read_assets(request, release_id, expected)
    authorize()
    return dict(repository=REPO, tag=tag, id=release_id, assets=observed)
