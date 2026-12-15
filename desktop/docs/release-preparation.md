# Preparing a local release candidate (Level 4, tasks 6–7)

[Distribution policy](distribution.md) (#38) still applies: no public binary upload, signing purchases, Developer ID setup, or notarization. This procedure prepares evidence locally. It does not create tags, release records or uploads, and never treats a signature as permission to publish.

## Plan from reviewed commits

From the repository root, using Python 3.10+ and complete Git history:

```sh
python3 -B scripts/release_plan.py --base "$BASE_COMMIT" --head "$CANDIDATE_COMMIT" --version "$BASE_VERSION"
```

Use the reviewed previous release's full commit and stable SemVer, or a separately agreed bootstrap pair if nothing has been released. The script does not infer a baseline from tags, package versions, or a remote. The base must be on the full candidate's first-parent history. Commit messages in that range are listed oldest first. `!` on a Conventional Commit subject or a body line starting `BREAKING CHANGE:`/`BREAKING-CHANGE:` yields a major bump (also before 1.0); `feat` yields minor; `fix`/`perf` yield patch. The largest bump wins. Other commits are listed without forcing a release. Side-parent commits do not count independently; the first-parent merge or squash message must surface their release impact. Reverts do not cancel earlier bumps automatically. No release-producing change yields `nextVersion: null`.

The JSON includes `changelog`, reviewable changes and the exact candidate commit/tree. The command does not change versions or tags for you. Review notes and commit the required version synchronization as a non-bumping preparation change under the package owners' policy. Re-run the plan on that exact commit before review. No version or changelog is written into the checkout by planning.
