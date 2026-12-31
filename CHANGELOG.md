# PlotForge changelog

## 2.1.0 — 2026-12-31

### Added

- Dedicated Family Tree workspaces with multiple named trees, duplication/deletion, standalone members, optional shared project characters and synchronized names/portraits.
- Traditional genealogical layouts with ancestors above descendants, horizontal spouse bars, shared sibling branches, adoption, former spouses, multiple marriages and marked appearances of the same person across unions.
- Contextual Add Parent, Spouse, Child and Sibling actions, optional character linking/conversion, manual positioning, automatic/reset layout, zoom/pan and PNG/PDF export.
- Existing project variable syntax and insertion suggestions in family names, with live resolution, variable renaming and raw references preserved in saved/exported/synchronized projects.
- Individual furniture snapping preferences: Default (map setting), Snap to Grid and Free Placement, persisted without changing existing coordinates.

### Improved

- Automatically reconcile cloud revisions using the last synchronized state and stable entity IDs. Merge compatible edits, retain complete local/cloud recoveries in Version History and request focused review only for incompatible changes.
- Preserve original media across cloud merges by comparing content digests instead of device-local asset IDs. Retain local-first saving, offline recovery, deletion handling, account isolation, status indicators and retry controls.
- Keep open editors synchronized safely, retry competing saves and reject stale conflict-review choices. Deleted projects with unsynchronized edits require an explicit recovery/deletion decision.
- Keep the furniture library open after placing one object, clear the placement tool and return to selection. Preserve continuous walls, cancellation/tool-exit fixes, map-wide grid visibility/snapping/spacing and existing furniture customization.
- Save family names while typing without losing input focus; include character-only edits in automatic backup detection.

Existing projects remain supported, including floor plans, timelines, nested stacks, connections, variables and original media. Existing manual family positions are retained; Automatic Layout applies the new spacing. Older PlotForge releases cannot open projects containing the new Family Tree workspace. Divergent legacy cloud copies without a shared baseline and genuinely conflicting edits may still require review. No backend migration or deployment is required.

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
