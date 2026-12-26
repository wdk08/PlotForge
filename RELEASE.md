# Releasing PlotForge

Current authorized patch candidate: **2.0.1**. The official workflow starts from an annotated version-tag push after local preflight passes. Hosting and backend deployment are separate and are not part of this release.

## PlotForge 2.0.0 preparation

Manual testing is approved. The 2.0.0 changelog and release notes are prepared in `CHANGELOG.md` and `releases/v2.0.0.md`. The application, package and Cargo versions intentionally remain **1.2.3**. The source commit/push is authorized; version changes and the release remain owner-controlled. No release or Hosting deployment was triggered during preparation.

On December 8, 2026, read-only GitHub inspection confirmed both required Actions secret names in `wdk08/PlotForge`:

- `TAURI_SIGNING_PRIVATE_KEY`
- `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`

No signing credentials are currently missing. The updater public key is embedded in `src-tauri/tauri.conf.json`; this workflow does not require a separate GitHub public-key variable. The stored PlotForge `.pub` file matches that key, which differs from ScriptForge's and ScribeForge's keys. A small local payload signed with the existing dedicated PlotForge key/password passed the official Tauri updater's public-key and **2.0.0 signed-version** verification. No private values were displayed. GitHub does not return secret values, so actual workflow signing remains the final proof of the repository secrets themselves.

## Final production compatibility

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

After separate approval, use the existing release command from clean, synchronized `main` to prepare version 2.0.0, validate it, confirm the exact tag and push the release source/tag. For a version already prepared in source, the command's `--prepared` mode avoids another bump. Do not run either mode during preparation at version 1.2.3. The helper runs the preflight before and after a version change.

The [release workflow](https://github.com/wdk08/PlotForge/actions/workflows/release.yml) must still build and verify the actual Windows and both macOS packages using GitHub's signing secrets. Installed update/download checks remain release gates; a local proof payload does not certify an installer. macOS remains ad hoc signed/unnotarized, and Windows lacks a publisher certificate. Updater signatures authenticate update bytes independently of those OS signing policies.

Firebase Hosting preparation remains manual and artifact-only. It does not deploy automatically when a tag or release is created.
