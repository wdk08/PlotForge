# PlotForge 2.1.0 release readiness

Prepared locally on December 31, 2026. Publication remains owner-controlled. Nothing was committed, pushed, tagged, published or deployed during preparation.

## Published versus local

The latest published stable version is [v2.0.1](https://github.com/wdk08/PlotForge/releases/tag/v2.0.1), published December 26, 2026. Its source commit and the read-only GitHub main check identify `e8f151d8bb6bf3a119541f73cafc899ddcab0fe8`.

The public browser pages were also checked read-only: the displayed version is **2.0.0** and the editor has no Family Tree insertion control. Browser deployment is separate from desktop release.

The family-tree workspace and subsequent layout/standalone/variable corrections, automatic cloud merging, per-piece snapping overrides and persistent furniture library are local changes after that commit. Earlier cloud compression, timeline and single-use furniture placement fixes were already included in 2.0.1.

Version **2.1.0** is prepared across package.json, package-lock.json, Cargo.toml, Cargo.lock, Tauri configuration, README and the displayed library footer. CHANGELOG.md and releases/v2.1.0.md cover the feature update and compatibility notes. Old projects remain supported; older application versions cannot open a project containing a Family Tree workspace.

## Local release checks

- Release preflight passed: version consistency, embedded updater public key, both macOS `app,dmg` targets, Windows x64 NSIS, reviewed release notes and all-platform publication gates.
- The existing dedicated PlotForge public key matches the stored public key. Both required GitHub secret names are configured: `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. Secret values were not requested or displayed; do not rotate the released key.
- `npm run check` passed: **65 Node tests** and the production browser build.
- `cargo test --offline --locked --manifest-path src-tauri/Cargo.toml --features custom-protocol --lib` passed with local loopback permissions: **10 passed, 1 intentionally ignored browser-bridge fixture**. An initial restricted attempt could not bind the local test sockets; rerunning with the required local networking passed.
- Existing Chrome/WebKit and isolated two-client emulator feature validation remains documented in docs/FAMILY-TREES-AND-SYNC.md. It was not repeated for a version-only release preparation.
- `git diff --check` passed.

The dedicated-key signing proof passed for **2.1.0**: a temporary payload was signed using the existing PlotForge key/password, and the official updater verified the embedded public key and signed version. Credential values and child output were withheld. This did not create an installer or release. No local preflight blocker was identified.

## Publication gates and boundaries

The official workflow must still build, sign and verify actual installers and updater metadata for Apple Silicon macOS, Intel macOS and Windows x64, including installation/relaunch checks on disposable runners. GitHub does not expose stored secret values, so actual workflow signing is the final validation of the repository credential bytes. Local preflight does not certify those future installers.

The corrected workflow retains noninteractive DMG license acceptance and waits for all three installer jobs before publication. macOS packages remain ad hoc signed/unnotarized and Windows lacks a publisher certificate under the existing distribution policy. No new publisher credentials are required for that policy.

No backend changes, backend deployment or Firebase Hosting deployment are included. No sibling applications were changed.

## Owner commands

Use the exact staging/commit/push and `npm run release -- --prepared` sequence in [RELEASE.md](../RELEASE.md). After approval, the helper validates synchronized main, checks that v2.1.0 does not already exist, repeats the required release checks, and prompts for `v2.1.0` before pushing the annotated tag. Do not create a duplicate tag/release or use the ordinary bumping mode for this prepared candidate.
