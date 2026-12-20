---
type: operations
title: Releases and distribution
description: How each Mexerica component is versioned and released — per-component tags, dispatch-from-main release workflows gated by a merge-queue provenance check, protected release environments, and what Desktop, Backend, Runtime, CLI, iOS and Android releases publish.
tags: [operations, releases, ci, provenance, signing]
verified:
  - by: openwiki/0.9.0
    at: 2026-12-01T18:49:58.420Z
sources:
  - id: openwiki-source-f9a448eccd41549fde5c78ab
    resource: repo://apps/android/package.json
  - id: openwiki-source-faf9b23d544f7b940f16665f
    resource: repo://apps/backend/Dockerfile
  - id: openwiki-source-33984bff61222b388cee423e
    resource: repo://apps/backend/package.json
  - id: openwiki-source-61b70127d256bcefaa5382c7
    resource: repo://apps/cli/Cargo.toml
  - id: openwiki-source-b6f8c3a2eaea9bbe5cd881c7
    resource: repo://apps/desktop/local-runtime/engine-package.test.mjs
  - id: openwiki-source-aa1125fcf9a119b640da21aa
    resource: repo://apps/desktop/local-runtime/mexerica/engine/mac.mjs
  - id: openwiki-source-bd419873501c28f93dc23d21
    resource: repo://apps/desktop/package.json
  - id: openwiki-source-9c844a9300bc4b496cfc2bb9
    resource: repo://apps/runtime/package.json
  - id: openwiki-source-dc7dcf1447779a3a987e6b66
    resource: repo://brand/desktop-builder.mjs
  - id: openwiki-source-e6734493837e8ada14310365
    resource: repo://docs/mexerica/engine-upgrades.md
  - id: openwiki-source-850ce4df05017c059ef1c57e
    resource: repo://docs/releases.md
  - id: openwiki-source-6c28bebb92691ea8c8a3a2b7
    resource: repo://scripts/release-workflows.test.mjs
  - id: openwiki-source-02556077605aa456ee61bfc4
    resource: repo://scripts/verify-release-provenance.sh
generated: { by: "unspecified", at: "2026-12-01T18:49:58.420Z" }
---

# Releases and distribution

> **Scope:** the following describes inherited release definitions, not a list of active deployments. In this fork the Android artifact job and provenance check are separate from store publication. Check workflow status and published artifacts before assuming a tag shipped. Desktop, backend, runtime, CLI and iOS release definitions can be disabled independently.

Each component has its own version in its `package.json` and its own tag.
Release workflows publish software for download, self-hosting, TestFlight or app
stores; they do **not** deploy the hosted service, which is managed separately
(`docs/releases.md`).

| Component | Version file                | Tag              | Workflow              | Publishes                                                                                         |
| --------- | --------------------------- | ---------------- | --------------------- | ------------------------------------------------------------------------------------------------- |
| Desktop   | `apps/desktop/package.json` | `vX.Y.Z`         | `release-desktop.yml` | macOS (arm64, x64, signed + notarized), Windows and Linux AppImage (x64, arm64), update manifests |
| Backend   | `apps/backend/package.json` | `backend-vX.Y.Z` | `release-backend.yml` | `backend container` for amd64 and arm64, signed                                                   |
| CLI       | `apps/cli`                  | `cli-vX.Y.Z`     | `release-cli.yml`     | macOS and Linux binaries for the install script                                                   |
| iOS       | `apps/ios/package.json`     | `ios-vX.Y.Z`     | `release-ios.yml`     | TestFlight (External Beta) and App Store submission                                               |
| Android   | `apps/android/package.json` | `android-vX.Y.Z` | `android-release.yml` | signed AAB to Google Play                                                                         |
| Runtime   | `apps/runtime/package.json` | `runtime-vX.Y.Z` | `runtime-release.yml` | `ghcr.io/guilherme-vasques-ltda/mexerica-runtime` images per provider                             |

## The release procedure

1. Merge a **version-only PR** after required CI passes. Automated releases may
   only produce Patch or Minor versions; a Major needs an explicit maintainer
   decision and an `X.0.0` baseline.
2. Tag the reviewed commit on `main` with the component's tag; the version must
   match the package version exactly. Pushing a tag starts nothing.
3. **Dispatch** the workflow from `main` with the tag as input, e.g.
   `gh workflow run release-backend.yml --ref main -f tag=backend-vX.Y.Z`.

Releases are dispatched from `main` rather than triggered by tag pushes because
a tag push would run the workflow file of the tagged commit, which could omit the
provenance check. Each release environment therefore allows deployments from
`main` only. To retry, re-run failed jobs or dispatch again with the same tag;
never move an existing tag — publish a new version instead. Tag creation and
deletion should be restricted with repository rulesets, and forks skip
publication.

## Provenance gate

`scripts/verify-release-provenance.sh <commit>` runs first in every release
workflow and fails unless the commit:

1. is reachable from `origin/main`;
2. is signed by GitHub (`web-flow` as verified committer);
3. is the head of a successful `merge_group` run on a `gh-readonly-queue/main/`
   branch — that is, it passed the merge queue.

Every later job builds exactly that commit. `scripts/release-workflows.test.mjs`
checks statically that no release workflow can publish without the gate and that
the gate only runs from `main`.

## Protected environments and secrets

Each workflow uses a GitHub Environment (`desktop-release`, `backend-release`,
`ios-release`, `android-release`, …) that requires maintainer approval, prevents
self-review and administrator bypass, and allows only `main`. Signing material
lives only in Environment secrets. Desktop uploads use a short-lived AWS role
assumed through GitHub Actions OIDC rather than long-lived keys, scoped to the
release objects. External pull requests never run release workflows.

## Component notes

- **Desktop**: the two macOS architectures build in parallel; the macOS update
  manifest that lists both, and the GitHub Release, are published only after all
  platform builds succeed. Builds include the pinned local runtime (see
  [Desktop local runtime](../desktop/local-runtime.md)). Installed apps update
  through `electron-updater`.
- **Backend**: published with the built-in `GITHUB_TOKEN`; the image signature
  names `release-backend.yml@refs/heads/main` and carries the release commit, and
  should be verified before deploying. There is no floating `latest` tag; pin a
  version or digest (see [Self-hosting](self-hosting-deployment.md)).
- **iOS**: the build number is the run's UTC minute; after processing, the
  version is submitted for App Store review and an `iOS vX.Y.Z` GitHub Release is
  published, both using `apps/ios/whats-new.txt`. `ios-testflight-status.yml` is a
  read-only status report.
- **Android**: see `apps/android/RELEASE.md` and [Android](../clients/android.md#release).
- **Runtime** (`apps/runtime/README.md`): merging a version bump makes the
  workflow tag `runtime-vX.Y.Z` and publish every provider. Each provider gets a
  semantic tag (`X.Y.Z-<provider>`) and a revision tag naming the monorepo commit
  (`commit-<sha>-<provider>`); gateway-only base images are tagged by the git tree
  of `openab/`, so they change only with the gateway source. Mexerica pins runtimes
  by **immutable digest**, never by tag. See [Runtime image](../runtime/runtime-image.md).

## Checking an import

For [embedded engine upgrades](../../docs/mexerica/engine-upgrades.md),
compare two distinct pinned builds with the same workload and verify the
packaged module and notices for each target. The embedded module ships with
the application; it does not use an external CLI updater.

On macOS, `afterPack` verifies both the module and its notices before
setting the packaged copies to `0644` so ShipIt can update them. The
read-only cache is unchanged. This exception does not apply to other
platforms or skip the integrity check.

A source import is not a release. For example, the source can declare
Desktop 0.171.0, backend 0.192.0, Android 1.51.0, CLI 0.40.0 and runtime 0.1.109 without publishing these releases. Read each component's own version
file, including the CLI's `Cargo.toml`, rather than applying the Desktop version
to the server or runtime. Check contract changes against older clients and
self-hosted servers before publishing.
