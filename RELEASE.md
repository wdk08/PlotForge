# Releasing PlotForge

Locally prepared feature candidate: **2.1.0**, awaiting publication approval. The official workflow starts from an annotated version-tag push after local preflight passes. Hosting and backend deployment are separate and are not part of this release.

## Current release verification — 2026-12-31

Read-only GitHub checks found [v2.0.1](https://github.com/wdk08/PlotForge/releases/tag/v2.0.1), published December 26, 2026, as the latest stable release. Both published v2.0.1 and remote `main` correspond to `e8f151d8bb6bf3a119541f73cafc899ddcab0fe8`. The latest family-tree, automatic cloud merge, per-furniture snapping and persistent furniture-library work remains local and is not included in that release.

Read-only checks of `https://plot-forgestudios.web.app/` and `/editor.html` found the browser footer still at **2.0.0** and no Family Tree insertion control. The browser has not received this feature update either.

Version 2.1.0 is prepared consistently across package/lock, Tauri/Cargo and displayed application versions. Reviewed notes are in `releases/v2.1.0.md` and `CHANGELOG.md`. This is a minor feature release, not a second 2.0.1 patch or a new storage/backend protocol.

The existing dedicated PlotForge updater public key matches its stored public key. Both required GitHub secret names are present. Secret values are not retrieved; the official signed-installer workflow remains the final validation of repository credentials and all three platforms. Keep the existing released trust key.

No commit, push, tag, release workflow or deployment is authorized by this preparation. Browser/emulator integration results from the feature work remain applicable; release-specific validation is recorded below.

## Current local preflight results

All local release checks passed for 2.1.0: version/public-key/packaging/release-note preflight; 65 Node tests and production browser build; 10 native library tests (1 intentionally ignored browser-bridge fixture); and a temporary payload signed by the existing dedicated PlotForge key/password and verified by the official updater against the embedded public key and signed version 2.1.0. `git diff --check` passed. The native tests required local loopback socket permissions. No credential values were printed, no updater trust key was changed, and no prior browser/emulator integration suite was repeated for this version-only preparation.

There is no identified local preflight blocker. Actual Windows and both macOS signed installer/relaunch checks remain gates of the future official release workflow, not checks completed by local preparation. See `docs/RELEASE-READINESS.md`.

## Exact publication commands — run only after approval

These commands stage the intended PlotForge feature changes and prepared version, show the staged summary, commit and push main, then use the existing official release helper. `--prepared` is essential: it releases the version already in source without incrementing it again.

```sh
cd /Users/williamkapadia/Developer/ForgeStudios/plotForge
git diff --check
git add -- \
  CHANGELOG.md RELEASE.md README.md index.html editor.html \
  package.json package-lock.json css/plotforge.css \
  src-tauri/Cargo.toml src-tauri/Cargo.lock src-tauri/tauri.conf.json \
  js/plot js/forge js/forge-ui-v1/shell.js \
  tests/plot playwright.family.config.js \
  docs/FAMILY-TREES-AND-SYNC.md docs/RELEASE-READINESS.md releases/v2.1.0.md
git diff --cached --stat
git commit -m "Prepare PlotForge v2.1.0"
git push origin main
npm run release -- --prepared
```

At the helper's final confirmation, type **v2.1.0**. It reruns the required checks before creating/pushing the annotated tag. The tag triggers `release.yml`; do not create a second release/tag manually. A main push alone does not publish the application. Do not run plain `npm run release` for this prepared candidate, because that mode asks for another version bump. No Hosting/backend deployment command is part of this sequence.



## Browser publication — separate approval and manual deployment

The desktop release/tag does not deploy the browser. After separate approval for the browser update, run from the same reviewed 2.1.0 source:

```sh
cd /Users/williamkapadia/Developer/ForgeStudios/plotForge
npm run build:hosting
firebase deploy --project forge-62b54 --only hosting --config firebase.json
```

The current `firebase.json` contains exactly one Hosting configuration, explicitly restricted to site `plot-forgestudios` and directory `dist/hosting`; this Hosting-only command does not deploy backend resources or other sites. Review that configuration before running it. No browser deployment was performed during preparation.

## Historical PlotForge 2.0.0 preparation (completed)

Manual testing is approved. The 2.0.0 changelog and release notes are prepared in `CHANGELOG.md` and `releases/v2.0.0.md`. The application, package and Cargo versions intentionally remain **1.2.3**. The source commit/push is authorized; version changes and the release remain owner-controlled. No release or Hosting deployment was triggered during preparation.

On December 8, 2026, read-only GitHub inspection confirmed both required Actions secret names in `wdk08/PlotForge`:

- `TAURI_SIGNING_PRIVATE_KEY`
- `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`

No signing credentials are currently missing. The updater public key is embedded in `src-tauri/tauri.conf.json`; this workflow does not require a separate GitHub public-key variable. The stored PlotForge `.pub` file matches that key, which differs from ScriptForge's and ScribeForge's keys. A small local payload signed with the existing dedicated PlotForge key/password passed the official Tauri updater's public-key and **2.0.0 signed-version** verification. No private values were displayed. GitHub does not return secret values, so actual workflow signing remains the final proof of the repository secrets themselves.

## Historical 2.0.0 production compatibility

The owner confirmed the production backend deployment and approved the integration source for `main`. Read-only checks confirmed enabled synchronization/upload/publishing flags, responding `setPlotForgeSync`, `commitCompressedProject`, `publishing` and `downloadManaged` endpoints, and authorized Firebase Auth domains for PlotForge Hosting, the Firebase auth handler and native loopback origins (`127.0.0.1` and `localhost`). Production builds select the registered PlotForge Firebase app in `forge-62b54`; development remains emulator-scoped. No production accounts, projects or publications were created or changed by these checks.

Release preflight and staged-source checks passed without repeating the completed integration suite. The source remains version 1.2.3 for the owner to run `npm run release`. Pushing `main` does not match the tag-only release trigger, and Hosting preparation is manual-only. Actual signed installer builds and GitHub-secret byte verification remain release-workflow gates.

## Dedicated signing key and manual credential commands

Keep the existing PlotForge key. Released installations already trust its public key; generating a replacement or substituting a sibling app's key would break that update trust.

The private key, public key and password file are outside the checkout in:

```text
~/Library/Application Support/PlotForge/Release Signing/plotforge.key
~/Library/Application Support/PlotForge/Release Signing/plotforge.key.pub
~/Library/Application Support/PlotForge/Release Signing/plotforge-password.txt
```

All three files currently have owner-only `0600` permissions. Keep an encrypted, access-controlled backup. Never paste private keys/passwords into chat, source files, command arguments or build logs.

**No reconfiguration is needed now.** If the repository secrets later need restoring, run these commands from an authenticated terminal with PlotForge Actions-secret administration access. Standard input sends the files without printing their contents:

```sh
gh secret set TAURI_SIGNING_PRIVATE_KEY --repo wdk08/PlotForge \
  < "$HOME/Library/Application Support/PlotForge/Release Signing/plotforge.key"
gh secret set TAURI_SIGNING_PRIVATE_KEY_PASSWORD --repo wdk08/PlotForge \
  < "$HOME/Library/Application Support/PlotForge/Release Signing/plotforge-password.txt"
```

If authentication is missing, run `gh auth login` first. A repository administrator must perform the secret commands if your account lacks permission. Do not rotate the key to resolve a permissions error. No Apple/Windows publisher-certificate secrets are required under the existing ad hoc/unnotarized macOS and unsigned Windows distribution policy.

## Targeted preflight

From the PlotForge checkout:

```sh
npm run release:preflight
npm run release:preflight -- --github
# Optional: sign only a temporary proof payload and verify it with the official updater.
# Requires the dedicated local files and cached Cargo dependencies; no installer is built.
npm run release:preflight -- --local-sign
```

The GitHub option retrieves secret **names only**. The local signing option keeps the password in the signer child's environment, captures child output, deletes its temporary payload/signature/configuration, and never changes the application's version. It uses offline/locked Cargo resolution for the existing verifier.

The corrected release configuration requests **app,dmg** for both Apple Silicon and Intel macOS and **nsis** for Windows x64. macOS validation requires the updater archive and signature, checks bundle identity/version/architecture and code signature, compares the archive and mounted DMG with the original app, and accepts the bundled GPL license with one `Y` plus newline on standard input. Signature/signed-version verification remains mandatory. Publication waits for all three installer jobs and complete updater metadata. The 2.0.0 draft uses the reviewed release-notes file.

## Subsequent authorized release

After separate approval, use the 2.1.0 publication commands above. The helper requires clean main synchronized with origin and uses `--prepared` to retain version 2.1.0. Historical 2.0.0/1.2.3 notes above document the earlier integration and are not instructions for this candidate.

The [release workflow](https://github.com/wdk08/PlotForge/actions/workflows/release.yml) must still build and verify the actual Windows and both macOS packages using GitHub's signing secrets. Installed update/download checks remain release gates; a local proof payload does not certify an installer. macOS remains ad hoc signed/unnotarized, and Windows lacks a publisher certificate. Updater signatures authenticate update bytes independently of those OS signing policies.

Firebase Hosting preparation remains manual and artifact-only. It does not deploy automatically when a tag or release is created.
