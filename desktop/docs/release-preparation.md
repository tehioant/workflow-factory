# Preparing a local release candidate

[Distribution policy](distribution.md) (#38) still applies: no public binary upload, signing purchases, Developer ID setup, or notarization. This procedure prepares evidence locally. It does not create tags, release records or uploads, and never treats a signature as permission to publish.

For the mocked review and publication boundary only, run
`node --test --test-reporter=tap --test-name-pattern="^history review" test/release.test.mjs`
from the repository root with the pinned Node. This selection substitutes history,
OpenSSH, the Debian reader, approval authority and GitHub. It does not execute
the separate build or fixture-signing checks or establish product trust.

## Plan from reviewed commits

From the repository root, using Python 3.10+ and complete Git history:

```sh
python3 -B scripts/release_plan.py --base "$BASE_COMMIT" --head "$CANDIDATE_COMMIT" --version "$BASE_VERSION"
```

Use the reviewed previous release's full commit and stable SemVer, or a separately agreed bootstrap pair if nothing has been released. The script does not infer a baseline from tags, package versions, or a remote. The base must be on the full candidate's first-parent history. Commit messages in that range are listed oldest first. `!` on a Conventional Commit subject or a body line starting `BREAKING CHANGE:`/`BREAKING-CHANGE:` yields a major bump (also before 1.0); `feat` yields minor; `fix`/`perf` yield patch. The largest bump wins. Other commits are listed without forcing a release. Side-parent commits do not count independently; the first-parent merge or squash message must surface their release impact. Reverts do not cancel earlier bumps automatically. No release-producing change yields `nextVersion: null`.

The JSON includes `changelog`, reviewable changes and the exact candidate commit/tree. The command does not change versions or tags for you. Review notes and commit the required version synchronization as a non-bumping preparation change under the package owners' policy. Re-run the plan on that exact commit before review. No version or changelog is written into the checkout by planning.

## Inspect an existing archive without a build

```sh
python3 -B scripts/release_candidate.py inventory "$ARCHIVE" --sha256 "$REVIEWED_PACKAGE_SHA256"
```

This streams the Debian payload with `dpkg-deb` and prints unsigned SPDX JSON.
It neither installs the package nor associates an old archive with a checkout.
Use an independently obtained archive digest. To check inventory repeatability,
compare `packages`, `files` and `relationships` from two measurements of the same
bytes. The creation time and document namespace vary. This does **not** prove
that a second native build produces identical bytes.

## Build and inventory the exact Debian candidate

The wired path supports only native **Ubuntu 24.04 x86_64**. Use a disposable clean checkout at the reviewed candidate with the [pinned Node/npm, Rust and locked dependencies](checks.md#toolchain-and-installs) and [native prerequisites and pre-package checks](distribution.md#build-explicitly-on-a-native-host). Do not use a checkout with unreviewed ignored inputs, custom runner/compilation overrides, signing credentials or build hooks. Use a provisioned offline builder with required dependencies cached; Cargo and npm are requested to run offline, not sandboxed. Do not select or dispatch hosted CI from this procedure. The helper is an explicit native build command, not part of routine CI.

```sh
python3 -B scripts/release_candidate.py build \
  --base "$BASE_COMMIT" --head "$CANDIDATE_COMMIT" --version "$BASE_VERSION" \
  --out "$NEW_LOCAL_BUNDLE_DIRECTORY"
```

Choose a new absolute directory outside the checkout under a private, existing parent. The helper passes `-- --locked` to Tauri so the actual Cargo build must use the committed lockfile; it also checks the reviewed commit/tree and checkout cleanliness before and after the build. The command produces one release `.deb` from a fresh target and refuses ambiguous, missing or mismatched output. The copied package must match the measured SHA-256. It writes `plan.json`, `build.log`, `sbom.spdx.json` and unsigned `provenance.json` beside the exact package; it does not install or run the package. Redirect stderr to a local receipt if a failed native invocation must be retained. Do not claim a package was built from an incomplete output directory.

The **SPDX 2.3 SBOM is a file-level inventory**: one actual `.deb` package identity, SHA-256 of archive bytes, and per-file hashes of measured regular entries streamed from its data tar via `dpkg-deb`. Symlinks, hardlinks and other nonregular entries are excluded (directories are not file entries). Control scripts and metadata are not file-inventoried. The named dependency fields are extracted declarations, not resolved system packages. This is not a complete component graph: it does not identify embedded or statically linked components, OS/WebKit dependencies, separately provisioned runtime components or licenses in each file. A lockfile-derived component inventory would be source/build-input evidence, not proof of what is present in the package.

**Pending:** an actual exact-candidate Ubuntu 24.04 release build and receipt; installed-host qualification; native macOS 15+ builds on Apple Silicon and Intel and their own package inventory/provenance adapters; a complete embedded component or source-dependency inventory if required by the release policy; signing with an independently trusted identity. A toy `.deb`, old debug CI, macOS ad-hoc app signing or a same-tree source check proves none of these. No live source release or hosted release check has been verified.

The [macOS distribution contract](distribution.md#build-explicitly-on-a-native-host) specifies a native Tauri `.dmg` per architecture, not a `.pkg`. Changing the Tauri target alone would not satisfy the evidence contract. A native adapter must safely inspect the exact image read-only, verify the expected `.app` bundle's version and Mach-O architecture, inventory its payload without following links outside the bundle, and detach the image even on failure. The evidence verifier would also have to accept a distinct DMG profile and inventory scope. Those native contracts and cleanup have not been verified, so this helper still refuses macOS and the verifier remains Debian-only.

## Local provenance predicate v1

`provenance.json` is an in-toto Statement v1 with a project-specific predicate, **not** a SLSA build-level claim or a platform code signature. It records a single exact `.deb` SHA-256 as subject; source commit/tree; planned version; native target and observed environment/tool versions; successful build invocation; SHA-256 for each sidecar; and the SBOM scope. The verifier establishes bindings to those bytes, not that an arbitrary signer built the software honestly or that the build is reproducible.

Leave `provenance.json` unsigned unless a maintainer separately approves the trust policy and an authorized signer independently reviews this exact build, output digest, sidecars and source evidence. Enroll a dedicated public key out of band in the verifier's OpenSSH `allowed_signers` file under principal `workflow-factory-release`, restricted to namespace `workflow-factory-release-evidence`; never take that trust file from the bundle. Keep the signer/key or signer-owned agent outside the build environment and checkout. With that approval only, the signer and verifier run respectively:

```sh
ssh-keygen -Y sign -f "$AUTHORIZED_SIGNING_KEY" \
  -n workflow-factory-release-evidence "$LOCAL_BUNDLE/provenance.json"

python3 -B scripts/release_candidate.py verify --bundle "$LOCAL_BUNDLE" \
  --allowed-signers "$TRUSTED_ALLOWED_SIGNERS" \
  --commit "$REVIEWED_COMMIT" --tree "$REVIEWED_TREE" \
  --version "$REVIEWED_VERSION" --sha256 "$REVIEWED_PACKAGE_SHA256"
```

Verification requires independently reviewed pins and checks the detached signature, actual package bytes and each bound sidecar. Keep the bundle local and unmodified during review and verification. An ephemeral key demonstrates the method only; it is not an enrolled release signer and must not enter the release trust store.

Verification now needs `dpkg-deb` and remeasures the archive. A valid signature
on a mismatched file inventory is rejected. Keep the trust file independent.

## Prepare a local review handoff

For a review packet, use a trusted checkout with full history:

```sh
python3 -B scripts/release_candidate.py verify --bundle "$LOCAL_BUNDLE" \
--allowed-signers "$TRUSTED_ALLOWED_SIGNERS" \
--commit "$REVIEWED_COMMIT" --tree "$REVIEWED_TREE" \
--version "$REVIEWED_VERSION" --sha256 "$REVIEWED_PACKAGE_SHA256" \
--base "$BASE_COMMIT" --previous-version "$BASE_VERSION" \
--trust-sha256 "$APPROVED_SIGNERS_SHA256" \
--sbom-sha256 "$REVIEWED_SPDX_SHA256" \
--provenance-sha256 "$REVIEWED_STATEMENT_SHA256"
```

Use a separately reviewed baseline, not an inferred tag. The signer policy owner
must supply the digest of the dedicated allowed-signers file outside both checkout
and bundle. Obtain the other pins from the independent build review, **not** by
hashing the incoming bundle. Review the full statement including the builder's
OS, tools, locked invocation, settings and log. The statement pin covers those
exact claims; it cannot establish that the builder told the truth.

The verifier snapshots one package and its evidence, regenerates the entire plan,
checks the successful target invocation, signature and sidecars, and remeasures
the SPDX inventory. Retain the successful exit and JSON packet (history, build,
signer policy digest and all file digests) with the original signed evidence in
restricted storage. The packet says `publication: disabled`; it is not an approval.
Verification without history is a local binding check only. No real candidate,
trusted product signature or distribution receipt has been obtained.

## Publication stays closed

`release_candidate.py publish` always fails. No workflow, credentials, signing
service, transport or approval authority is installed. No flag, environment
variable, fixture or successful signature enables publication. Changing #38's
local-only policy, approving a channel and qualifying an independent human gate
are separate prerequisites. Until then **do not connect the adapter**.

`scripts/release_publish.py` defines the host contract for just
`tehioant/workflow-factory` GitHub Releases. It repeats pinned verification from
the original inputs and uses only the verified snapshot. The proposed release
uses a pre-existing protected lightweight `v<version>` tag at the reviewed
commit, history-derived notes and all six files, **including build.log**. Reject
any candidate containing private paths, credentials or sensitive logs before
approval. The manifest maps original names to GitHub-safe names (replace each
character outside ASCII letters, digits, dot, underscore and hyphen with `-`);
restore original names for offline verification. The trust file is never uploaded.

A separately trusted host, not candidate code or a supplied JSON document, must:

- Provide authenticated `authority.lookup(repository, tag)` returning current
  effective source and tag protection, no bypass, positive stable requester,
  author and independent human reviewer IDs, and explicit approval of the exact
  `repository`, `release`, `review` and `uploadNames` manifest. Independently
  validate reviewer eligibility, signer enrollment, source ownership, freshness,
  revocation and exclusive release control. Enforce these at the write boundary.
- Implement `authority.reserve(repository, tag, manifest)` as an atomic durable
  one-shot grant, checking that approval again and excluding any existing draft
  or prior attempt for this destination and tag. Never reset it automatically.
- Supply authenticated REST `request(method, url, ...)` for the fixed GitHub API
  and uploads hosts. Return parsed JSON or downloaded bytes, `None` only for
  confirmed release absence by tag; send `data` as octet-stream. Fail closed on
  access errors or incomplete reads. Never forward credentials across redirects
  or retry writes. Raise `UncertainWrite` for ambiguous mutation outcomes.

The adapter checks the draft and downloads every asset before making it public.
On uncertainty or replay it reconciles by exact tag, commit, release metadata,
asset set and downloaded SHA-256 values. A partial draft, conflict or missing
readback requires manual investigation; do not retry mutations. Retain the
matching public readback with the approved manifest before claiming distribution.
