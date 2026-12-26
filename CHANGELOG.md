# PlotForge changelog

## 2.0.1 — 2026-12-26

- Apply the completed ForgeStudios consistency improvements: unified account and About controls, accessible icons, responsive desktop headers, clear local-save/cloud status and safer update/sign-out handling.
- Fix macOS cloud compression workers, automatic synchronization and manual retries. Display transfer failures, recover stopped sync engines and preserve local recovery data.
- Associate existing local/cloud project identities before uploading; preserve newer local edits and require conflict resolution instead of replacing them with older cloud content.
- Place one furniture object per selection and return to Select. Improve Escape, Select, right-click and cancelled-pointer behavior while preserving continuous walls, grid snapping and furniture customization.
- Allow constrained horizontal timeline card offsets without changing dates/times, preserving vertical movement and offsets through zoom, scale changes, resizing and reopening.
- Strengthen stable-release, signed updater and isolated installation/relaunch gates for Windows and both macOS architectures.

## 2.0.0 — 2026-12-08

### Added

- Optional ForgeStudios email/password and Google accounts, profile settings and PlotForge-specific synchronization preferences.
- A unified local/cloud project library with local-first saving, automatic synchronization after consent, offline editing, retry controls and account isolation.
- Revision conflict recovery that preserves local changes before loading a cloud copy, plus deletion synchronization and recovery from interrupted first uploads.
- Lossless, compressed cloud transport using the existing `.plf` codec and managed media storage. Original project properties and media bytes remain intact; identical media is uploaded once per project and unchanged media is reused.
- Explicit ForgeStudios PDF snapshot publishing through `plotBoard`, with metadata, covers, genres, tags, warnings, visibility, authorized readers, download permissions, comments and ratings. Private project edits remain separate from explicit publication updates.
- Account controls and About information using the established ForgeStudios interfaces.
- Manual-only Firebase Hosting preparation for `plot-forgestudios.web.app`.

### Changed

- Positioned the browser Download menu beside PlotForge's logo and name, with responsive menu positioning and keyboard dismissal.
- Prepared signed updater packaging for both macOS architectures with explicit `app,dmg` targets. Retained Windows x64 NSIS support.
- Added noninteractive GPL-license acceptance when validating DMGs, with app identity, version, architecture, signature and updater/archive/DMG equivalence checks.
- Added focused frontend/emulator integration validation and release preflight checks.

Existing `.plf` files, local editing and export remain available without an account. Updater signatures do not provide Apple notarization or Windows publisher signing.
