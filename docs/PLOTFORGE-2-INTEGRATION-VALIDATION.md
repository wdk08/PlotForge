# PlotForge 2.0 integration validation

Local validation completed December 8, 2026. Application/package versions remain 1.2.3. No production writes, deployment, release, commit or push was performed.

## Frontend-to-emulator integration

The browser uses the actual Firebase SDK, backend callables, rules, Storage emulator and authenticated download endpoint. Backend unit/emulator tests were not repeated. The browser integration scenarios passed individually:

- Email/password registration, first-device upload consent, automatic synchronization, offline editor autosave/reconnection, a second browser device, concurrent revision rejection, recovery copies, deletion propagation, sign-out and account switching. A different account cannot read the owner's cloud project or list its cached library.
- Complex project JSON and native `.plf` bytes compare exactly after authenticated cloud download. The fixture includes nested stacks, rich formatting, labeled connections, timeline positions, floor-plan/custom furniture data, references, variables, views, extension settings, original PNG/WAV/MP4 bytes and duplicate media. Four native asset rows require three unique managed media objects.
- The real canvas exporter uploads a PDF through `plotBoard`, explicitly updates the same publication, and leaves private source edits unpublished. A separate reader is denied before a grant, receives actual `%PDF-` bytes after the grant, and is denied again after revocation.
- Google sign-in through the Auth emulator popup completes ForgeStudios profile onboarding and sync consent. Only the Google SDK loader script is permitted outside loopback; account and project operations target `demo-forgestudios` exclusively.

An additional interrupted-first-commit regression passed. A first save can create a revision-1 remote root before its commit fails. Deletion now discovers that root with an owner-scoped query and deletes it with the expected revision. A newer remote revision remains a conflict instead of being silently deleted.

To rerun only relevant integration scenarios, use Node 22+ and Java 21+ with the existing backend dependencies installed. In one terminal run:

```sh
PLOTFORGE_EMULATOR_PORT_OFFSET=6000 npm run forge:emulators
```

In another terminal run:

```sh
npm run test:forge
# Or select one scenario:
npm run test:forge -- --grep 'interrupted first commit'
```

The test configuration starts a development server on port 4177. Emulator data is temporary and separate from production. Stop the emulator process after testing.

## Download layout

Download sits immediately after the library wordmark, with ScriptForge's adjacent spacing and the account menu on the right. Chromium and WebKit passed installer-link/menu checks and layout/keyboard tests at widths 1440, 520 and 375 pixels. Narrow menus stay inside the viewport.

## Release readiness

The release configuration passed validation with a canonical, distinct PlotForge Tauri public key, signed-version protection and the existing updater endpoint. Both macOS matrix targets request `app,dmg`; Windows retains NSIS. Packaging verification follows ScribeForge's corrected implementation: app identity/version/CPU and code-signature checks, bounded updater archive extraction and comparison, DMG verification, affirmative license input for read-only noninteractive mounting, app comparison and cleanup. The new packaging regression exercises license input, missing archives and rejection/cleanup for mismatched contents.

The affected sync regressions and final production Hosting build passed. Automatic Hosting deployment remains disabled.

Release-workflow gates remain: actual updater private/public-key matching, signed updater payload/version verification and native installer execution. Signing credentials are not present in the current local process; no private key or password was printed or retrieved. Actual signed Windows and Intel builds are deferred to the authorized release workflow. Emulator Google success does not certify the production provider configuration or installed native OAuth callback. macOS remains ad hoc/unnotarized and Windows lacks publisher signing under the existing distribution policy.
