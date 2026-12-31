# Family trees, automatic synchronization and furniture controls

The feature work below was developed and validated locally at 2.0.1. The next candidate is now prepared as 2.1.0; see RELEASE.md for release-specific preflight results and owner-controlled publication commands. No release, deployment or production data change has been performed during preparation.

## Layout and functionality corrections

The editing workspace now uses genealogical couple/parent units, informed by [FamilySearch’s portrait layout](https://www.familysearch.org/en/blog/family-tree-views) (ancestors above descendants), with horizontal spouse bars, downward family junctions, shared sibling buses, and reserved descendant widths. The workspace, PNG and PDF use the same renderer. Generation guides, neutral portrait placeholders, quieter surfaces and wider inspector fields improve readability.

A person in multiple marriages may appear beside each partner, marked **↔ Same person**. These are render-only appearances of the same saved member, not duplicate characters or project records. Parent/child relationships still use the original stable member IDs. Marriage-specific **Add Child** actions preselect the partner from the clicked union; users can explicitly choose another parent or leave the other parent unspecified. Ancestor/descendant marriages retain separate generation appearances rather than collapsing ancestry.

**New Member** and the empty-tree **Add First Member** action create standalone named members without character records. The inspector and right-click menu offer **Add Parent**, **Add Spouse**, **Add Child** and **Add Sibling**. Siblings share the selected member’s actual parents; when parents are unknown, a labeled sibling bracket preserves that fact. Optional **Link member** and **Convert to Project Character** actions retain the member’s ID, coordinates and relationships. Existing **New Character** and **Unknown Member** controls remain available.

Names retain raw `{variable}` references and use the existing project variable resolver and `{` insertion suggestions. Renaming a variable updates standalone names, linked character names and linked card titles through the existing variable command. Variable value changes update names in the live tree and exports. No separate family-tree variable store is introduced. Name fields save while typing, retain focus during live rendering, and support Save before leaving the field; a typing session forms one undo group. Automatic backups now also detect character-only edits.

Existing saved manual positions remain exact. Use **Automatic Layout** or **Reset Layout** to apply the new arrangement to an older manually positioned tree. Derived appearance IDs, card dimensions and generation coordinates are never written into member records.

Correction validation: 24 focused Node tests across family models/native/cloud codecs, merge recovery and variable/timeline regressions; genealogy and standalone/variable workflows in Chrome and WebKit; and the updated two-client Firebase emulator test. The geometric fixture covers 48 members across five generations, including another marriage, with no overlapping cards or connectors through card interiors. The emulator preserved standalone variable references and original media while updating resolved names live after a cloud variable edit. Layout screenshots were reviewed in the editing workspace. A production browser build also passed. Tests remain local; no sibling apps or backend deployments were changed.

## Using family trees

Drag **Family Tree** from the canvas insertion toolbar onto a canvas (or focus the button and press Enter), then open the card. Family trees also appear in the project outline. Each tree has its own selector, name, layout and relationships. The tree toolbar creates, renames, duplicates and deletes trees; deletion and person/relationship edits support the existing undo/redo controls.

Use **New Member** for a standalone name, **New Character** for a shared project character, or add/link an existing character/project card through the inspector. Linked project cards supply current names and portraits. Names and portraits edited in a tree are shared by all trees using that character. **Unknown Member** creates a tree-local unnamed person who can subsequently be named.

Select a person, choose the relationship and the other person, then add it. For parent/adoptive-parent links, select the parent first. Give a child both parents to produce a shared descendant junction. Shared parents imply siblings and half-siblings. Explicit sibling/half-sibling links support unspecified parents; these are marked as such rather than inventing ancestry. Spouses and former spouses have separate union bars, including multiple partnerships. Ancestor cycles and duplicate relationships are rejected.

Drag people, Shift-select to move a group, drag empty space or use middle-button/Space dragging to pan, and use the shared zoom controls. **Automatic Layout** clears position overrides and arranges generations; **Reset Layout** also fits the viewport. PNG export includes portraits and the complete current tree. The existing PDF export/publishing renderer also supports family trees.

## Furniture

The furniture inspector offers **Default (map setting)**, **Snap to Grid**, and **Free Placement**. Existing and new pieces inherit the map setting when no override is present. Changing a preference does not move furniture. Forced grid/free modes override wall snapping too; forced grid remains active with Alt. Multi-selection preserves group offsets and follows the piece being dragged. Map-wide snapping, grid visibility and spacing controls remain available as before.

After click or drag-and-drop placement, the furniture library remains open, its active placement choice is cleared, and the editor returns to selection. Clicking the canvas again does not create another copy. Wall drawing remains continuous. The close button explicitly closes the furniture library.

## Storage and compatibility

The existing native `.plf` container, managed media codec and backend manifest are unchanged. Optional `project.characters` records hold stable character IDs, names, linked card IDs and original portrait asset references. A Family Tree is a normal owned workspace card with `kind: "family"` and `family: {version: 1, members, relationships}` on its child board. Members have stable IDs, optional character IDs or local names, and optional manual x/y positions. Relationships have stable IDs, type/from/to. Furniture stores an optional `gridSnap` value (`default`, `grid`, `free`).

Portraits use the same original binary asset storage and content-based upload deduplication as other media. Native export/import, clipboard duplication, history and account-scoped cache migration include these references. Existing projects require no conversion. Older PlotForge releases cannot open projects containing the new Family Tree workspace; use this update on devices sharing such projects.

## Synchronization and recovery

`js/forge/merge.js` is a provider-neutral three-way JSON merger suitable for future reuse by sibling apps; no sibling apps were changed. Stable-ID arrays merge by entity, object properties merge independently, and incompatible same-field edits, delete/edit combinations or order changes request review. Device navigation remains local. Combined projects pass the existing whole-project validation before application.

A per-account local baseline records the last synchronized document/revision. Media IDs are normalized by content digest during reconciliation, so importing a snapshot on another device does not create false image conflicts. Stage digests are reused for baseline creation. Successful merges retain the same project/cloud identities, clear stale upload stages, and commit against the newly read cloud revision. Upload retries are bounded per pass and respect account changes and sync preferences.

Before reconciliation, both complete versions are retained in local **Version History**, outside the upload graph. Compatible edits merge automatically. Only true conflicts open per-field review; stale choices are rejected and refreshed. Missing baselines on older divergent copies require an explicit whole-project choice. Remote deletion versus offline editing requires an explicit recovery/deletion choice. A recovered deleted project intentionally receives a new identity; routine merging does not create duplicate library projects.

Open editors flush and briefly pause input during the final local revision check/application. Competing saves remain retryable. Original local work is retained on failure. Automatic sync, manual sync, status indicators and offline local saving remain in place.

## Validation

- The initial update passed 49 focused Node tests covering family models/royal ancestry, shared characters and portraits, clipboard/native/cloud preservation, merge/recovery/races, account isolation, floor snapping, existing project storage and timeline/stack regressions.
- Chrome and WebKit UI coverage: family creation, relationships, shared names/portraits, manual/automatic layouts, multiple trees, undo/redo, reopen and PNG; all furniture modes, unchanged positions on preference change, existing grid controls, persistent library, single-use placement, cancellation and continuous walls; prior timeline drag/scale/resize/reopen regression.
- An actual two-browser Firebase-emulator test passed for authentication, offline family edits/reconnection, concurrent compatible changes, exact normalized layouts/original media, focused true-conflict review, deletion reaching an open editor and account isolation. Emulators used the isolated `demo-forgestudios` project with disposable data, not production.
- Production browser bundle built successfully; complex-family visual and shared zoom/pan checks passed. No new dependencies or native/backend code changes.

Run `npm run dev:browser` for local manual testing. Focused test commands:

```sh
node --test tests/plot/family.test.js tests/plot/merge.test.js tests/plot/floor.test.js
npx playwright test --config playwright.family.config.js
npx playwright test --config playwright.bugfix.config.js --grep 'furniture places once|timeline dragging'
```

The emulator test is `tests/plot/emulator/family-sync.spec.js`, using the existing emulator runner/config. Node 22+ and configured Java are required, as before. Its runner command must execute from PlotForge's project directory because the emulator wrapper itself uses a temporary directory.

## Backend changes and remaining limits

No backend changes, migrations, new endpoints, rules changes or deployments are required. The existing backend transports the lossless `.plf` payload and original media unchanged. Baselines, review choices and recovery history are device-local; downloading an already divergent legacy project without a baseline may require one manual decision. Same-field rich-text edits are reviewed rather than automatically spliced. Very dense genealogies can still benefit from manual layout adjustments. Cross-platform installer/release validation is outside this local feature update.
