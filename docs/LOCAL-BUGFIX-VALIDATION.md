# PlotForge local bug fixes and validation

## Synchronization root cause

The desktop CSP allowed scripts from the application but did not allow Blob-backed workers. The existing asynchronous fflate gzip encoder creates such a worker. Applying the original desktop policy reproduced a blocked worker in both Chromium and WebKit; compression never completed, so registration/upload could not begin. Browser Hosting did not have this desktop restriction. Persisted compression failures were also marked blocked, and the global manual-sync action neither retried those records nor surfaced transfer failures.

Both desktop policies now allow only the additional worker sources needed (`worker-src 'self' blob:`). Script and connection restrictions remain intact. Compression failures identify blocked workers, clean up their timers and preserve the complete local project. Automatic resume recovers old compression failures; explicit manual resume retries other failed transfers while revision conflicts remain blocked. Manual synchronization displays actual failures, and refreshing preferences recreates a stopped sync engine when necessary.

Discovery stages existing local/native recovery before applying cloud content and holds uploads during identity association. A cloud project sharing a local portable project ID is associated with that local record and treated as a conflict, rather than silently hiding newer local work or registering a duplicate. Older cloud revisions cannot replace a newer known revision. Isolated tests verify the local source remains unchanged throughout failure and recovery.

## Floor plans and timelines

Furniture placement now returns to Select after one successful placement. The same item can be selected again. Escape, Select, right-click and cancelled pointers create no extra objects; Escape also works while the furniture search is focused. Tool buttons expose their keyboard shortcuts and existing pressed-state styling. Connected wall drawing remains continuous until cancelled. Existing snapping and grid calculations were not changed.

Dated event cards store an optional `timelineXOffset`. Its rendered value is clamped to half the current card width, keeping the assigned date inside the card. Movement preserves date/time and vertical offsets. Resizing and large absolute date coordinates use relative geometry to avoid the generic canvas-coordinate clamp. Existing timeline scale, connectors and proportional spacing remain intact. Missing offsets retain the original centered layout and existing PLF compatibility.

## Files changed for this task

- Sync: `js/forge/codec.js`, `forge-account.js`, `library.js`, `sync.js`, `forge-ui.js`, `status.js`.
- Desktop policy: `src-tauri/tauri.conf.json`, `src-tauri/tauri.local.conf.json`.
- Floor tools: `js/plot/floor-editor.js`.
- Timeline geometry/persistence: `js/plot/timeline.js`, `model.js`, `gestures.js`, `editor.js`.
- Tests: `tests/plot/bugfixes.test.js`, `tests/plot/browser/bugfixes.spec.js`, `tests/plot/emulator/desktop-sync.spec.js`, and a one-line adjustment to `tests/plot/browser/workspace.spec.js` to keep its existing vertical-motion test independent of the new horizontal behavior.
- Local test configurations: `playwright.bugfix.config.js`, `playwright.desktop-sync.config.js`.
- This validation report.

## Validation

- Full PlotForge unit suite: 44 passed.
- Chromium and WebKit: desktop CSP failure/success; one-shot furniture placement; Escape/Select/right-click/pointer cancellation; undo/redo; continued wall drawing; room cancellation; timeline horizontal/vertical movement, large date coordinates, zoom, resizing, scale changes and reopen persistence.
- Existing Chromium/WebKit regressions: joined rooms, attached doors/windows, furniture editing, proportional timeline spacing and independent vertical dragging.
- Real local Firebase Auth/Firestore/Functions/Storage emulators in Chromium and WebKit: existing native-repository fixture registration, exact project and PNG round trip, automatic synchronization, meaningful manual failure messages, local recovery preservation, manual retry and a single remote project identity. All frontend requests were restricted to local services. Chromium's CSP document harness was corrected to retain the actual loopback response classification; no product security feature was disabled.
- Production browser build passed. Desktop policy JSON and whitespace checks passed.

The desktop-path test uses the real nativeRepository adapter with an isolated IPC/storage fixture, and WebKit, not an installed application library. No real user project, production Firebase record or backend configuration was changed. No backend code changes are required. A rebuilt macOS application still needs an installed-app check after approval; the existing installed binary cannot acquire a CSP change from these local source edits alone.

## Consistency work and restrictions

The initial working tree was recorded before editing. The owner confirmed targeted edits to shared files were acceptable. All existing Consistency changes were preserved; shared-file additions are limited to the timeline handler/import, manual-sync calls and one regression-test adjustment. Editor header markup/styles, existing snapping, other Forge apps and application versions were not changed by this task. All work remains local; no commit, push, deployment or release was performed.

For local reruns, start `npm run dev:browser`, then run `npx playwright test --config playwright.bugfix.config.js`. With Node 22+ and Java 21+, start the isolated emulators using `PLOTFORGE_EMULATOR_PORT_OFFSET=6000 npm run forge:emulators`, then run `npx playwright test --config playwright.desktop-sync.config.js` in another terminal.
