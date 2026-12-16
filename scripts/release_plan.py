"""Read-only release planning over two explicitly pinned Git commits."""

import argparse
import html
import json
import os
from pathlib import Path
import re
import subprocess
import sys


OID = re.compile(r"[0-9a-f]{40}")
VERSION = re.compile(r"(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)")
CONVENTIONAL = re.compile(r"^([a-z]+)(?:\([^()]+\))?(!)?: \S")
BREAKING = re.compile(r"^(?:BREAKING CHANGE|BREAKING-CHANGE):")
LEVELS = ("patch", "minor", "major")


def git(cwd, *args):
    return subprocess.check_output(
        ["git", "--no-replace-objects", "-C", str(cwd), *args], encoding="utf-8",
        # Select the checkout by cwd alone, never by inherited repository or index settings.
        env={"PATH": os.environ["PATH"], "GIT_CONFIG_NOSYSTEM": "1", "GIT_CONFIG_GLOBAL": os.devnull},
    )


def exact_commit(cwd, oid):
    if not OID.fullmatch(oid) or git(cwd, "rev-parse", "--verify", f"{oid}^{{commit}}").strip() != oid:
        raise ValueError("An exact full SHA-1 commit ID is required")


def markdown_text(line):
    return re.sub(r"([\\`*_{}\[\]#|@])", r"\\\1", html.escape(line, quote=False))


def plan(cwd, base, head, previous):
    if git(cwd, "rev-parse", "--is-shallow-repository").strip() != "false":
        raise ValueError("Release planning requires complete Git history")
    exact_commit(cwd, base)
    exact_commit(cwd, head)
    if base not in git(cwd, "rev-list", "--first-parent", head).splitlines():
        raise ValueError("Base must be on the candidate's first-parent history")
    match = VERSION.fullmatch(previous)
    if not match:
        raise ValueError("Previous release must use a stable MAJOR.MINOR.PATCH version")
    old = list(map(int, match.groups()))
    log = git(cwd, "log", "--first-parent", "--reverse", "--encoding=UTF-8",
              "--format=%H%x00%s%x00%b", "-z", f"{base}..{head}")
    fields = iter(log[:-1].split("\0") if log else ())
    changes = []
    notes = []
    for commit, subject, body in zip(fields, fields, fields, strict=True):
        conventional = CONVENTIONAL.match(subject)
        breaking = [line for line in body.splitlines() if BREAKING.match(line)]
        bump = None
        if breaking or (conventional and conventional[2]):
            bump = "major"
        elif conventional and conventional[1] == "feat":
            bump = "minor"
        elif conventional and conventional[1] in ("fix", "perf"):
            bump = "patch"
        changes.append(dict(commit=commit, subject=subject, breaking=breaking, bump=bump))
        notes.append(f"- {markdown_text(subject)} (`{commit}`)")
        notes.extend(f"  - {markdown_text(line)}" for line in breaking)
    strongest = max((LEVELS.index(change["bump"]) for change in changes if change["bump"]), default=-1)
    next_version = None
    if strongest >= 0:
        index = 2 - strongest
        old[index] += 1
        old[index + 1:] = [0] * strongest
        next_version = ".".join(map(str, old))
    notes = [f"## {next_version or 'No release'}", "", *notes]
    return dict(baseCommit=base, previousVersion=previous, nextVersion=next_version,
                source=dict(commit=head, tree=git(cwd, "rev-parse", f"{head}^{{tree}}").strip()),
                changelog="\n".join(notes).rstrip() + "\n", changes=changes)


def add_plan_args(parser):
    parser.add_argument("--base", required=True, help="full commit ID of reviewed release baseline")
    parser.add_argument("--head", required=True, help="full candidate commit ID")
    parser.add_argument("--version", required=True, help="reviewed baseline version")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    add_plan_args(parser)
    args = parser.parse_args()
    print(json.dumps(plan(Path.cwd(), args.base, args.head, args.version), indent=2))


if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError, subprocess.SubprocessError) as error:
        sys.exit(str(error))