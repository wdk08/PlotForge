import { flushOpenDocument, applyOpenDocument, lockOpenDocument } from './open-document.js';
import { projectMedia, validateProject } from '../plot/model.js';
import { recordFor } from '../plot/project-record.js';
import { sha256 } from './codec.js';
import { mergeDocuments, same } from './merge.js';

const error = (code, message) => Object.assign(new Error(message), { code });
export async function normalizedProject(document, getAsset, known = {}) {
  const copy = structuredClone(document), hashes = { ...known }, assets = new Map();
  for (const media of projectMedia(copy)) {
    if (!media.asset) continue;
    const localId = media.asset;
    if (!hashes[localId]) { const blob = await getAsset(localId); if (!blob) throw error('media-missing', 'Project media is missing. Local work was kept.'); hashes[localId] = await sha256(new Uint8Array(await blob.arrayBuffer())); }
    const key = 'sha256:' + hashes[localId]; assets.set(key, localId); media.asset = key;
  }
  return { document: copy, hashes, assets };
}
export async function rememberBaseline(store, id, document, revision, getAsset = store.getAsset, known = {}, active = () => {}) {
  const previous = await store.getPreference('baseline:' + id, null);
  const normalized = await normalizedProject(document, getAsset, { ...previous?.hashes, ...known });
  active();
  await store.setPreference('baseline:' + id, { document: normalized.document, hashes: normalized.hashes, revision });
}
async function materialize(document, local, remote, restored, store, active) {
  const result = structuredClone(document), imported = remote.imported ??= new Map();
  for (const media of projectMedia(result)) {
    if (!media.asset) continue;
    const key = media.asset;
    if (local.assets.has(key)) media.asset = local.assets.get(key);
    else {
      if (!imported.has(key)) { const blob = restored.assets.get(remote.assets.get(key)); if (!blob) throw error('media-missing', 'Cloud media is incomplete.'); const id = crypto.randomUUID(); active(); await store.putAsset(id, blob); imported.set(key, id); }
      media.asset = imported.get(key);
    }
  }
  return result;
}
// Callers serialize this operation with their sync/discovery worker. Revisions guard
// against edits arriving while a cloud snapshot or its media is being downloaded.
export async function mergeCloudProject({ store, api, uid, id, restored, remoteRoot, flush = flushOpenDocument, apply = applyOpenDocument, lock = lockOpenDocument, choices, active = () => api.requireUser(uid) }) {
  active(); await flush(id); active();
  const record = await store.get(id), state = await store.getPreference('sync:' + id, {}), baseline = await store.getPreference('baseline:' + id, null);
  if (!record) throw error('incompatible', 'Local recovery is unavailable.');
  if (!remoteRoot && api.get) { remoteRoot = await api.get('projects/' + state.remoteId); active(); }
  if (remoteRoot?.deletedAt) {
    if (!record.deletedAt && record.revision !== state.savedLocalRevision) throw error('remote-deleted', 'The cloud project was deleted while this device had edits. Recover the local project before deciding whether to upload a new copy.');
    const release = await lock(id);
    try {
    active(); const latest = await store.get(id); if (latest.revision !== record.revision) throw error('merge-retry', 'Local edits arrived; retrying.');
    active(); const saved = record.deletedAt ? record : await store.archive(id, record.revision);
    active(); await store.setPreference('sync:' + id, { ...state, remoteRevision: remoteRoot.revision, savedLocalRevision: saved.revision, deleted: true, blocked: false, error: null, status: 'Synced' });
    await store.setPreference('stage:' + id, null); await apply(id, saved, record.recovery.document); return { pending: false };
    } catch (cause) {
      if (cause.name === 'StorageConflictError') throw error('merge-retry', 'Another local save arrived. Retrying safely.');
      throw cause;
    } finally { release(); }
  }
  restored ??= await api.loadProject(uid, state.remoteId); active();
  if (!restored.document) throw error('incompatible', 'No compatible cloud snapshot is available. Local work was kept.');
  if (record.deletedAt) throw error('delete-conflict', 'This device deleted a project that was edited elsewhere. Review the deletion before continuing.');
  const remoteDocument = { ...restored.document, id }, local = await normalizedProject(record.recovery.document, store.getAsset, baseline?.hashes), remote = await normalizedProject(remoteDocument, key => restored.assets.get(key)); active();
  if (choices) { const review = await store.getPreference('merge-review:' + id, null); if (!review || review.localRevision !== record.revision || review.remoteRevision !== restored.project.revision) choices = undefined; }
  const dirty = record.revision !== state.savedLocalRevision;
  let result;
  if (!dirty || same(local.document, remote.document)) result = { document: { ...remote.document, view: local.document.view }, conflicts: [] };
  else if (baseline && baseline.revision === state.remoteRevision) result = mergeDocuments(baseline.document, local.document, remote.document, { choices });
  else result = choices?.['[]'] ? { document: choices['[]'] === 'cloud' ? remote.document : local.document, conflicts: [] } : { document: local.document, conflicts: [{ key: '[]', path: [], reason: 'These versions have no shared synchronization baseline. Choose which current layout to use; both complete versions are in Version History.', local: local.document, cloud: remote.document, localExists: true, cloudExists: true }] };
  // Always retain both sides before a merge/review. Version history is local,
  // outside the project graph, so recovery copies never become duplicate uploads.
  const remoteActual = await materialize(remote.document, local, remote, restored, store, active);
  const recoveryKey = `merge-recovery:${id}:${record.revision}:${restored.project.revision}`;
  if (!await store.getPreference(recoveryKey, false)) {
    active(); await store.addVersion({ id: crypto.randomUUID(), projectId: id, at: Date.now(), reason: 'Before cloud merge · local', project: record.recovery.document });
    active(); await store.addVersion({ id: crypto.randomUUID(), projectId: id, at: Date.now(), reason: 'Before cloud merge · cloud', project: remoteActual });
    await store.setPreference(recoveryKey, true);
  }
  // Navigation is device-local; remove stale viewports when a board was deleted.
  result.document = { ...result.document, view: { active: result.document.boards[result.document.view.active] ? result.document.view.active : result.document.root, byBoard: Object.fromEntries(Object.entries(result.document.view.byBoard).filter(([key]) => result.document.boards[key])) } };
  const merged = await materialize(result.document, local, remote, restored, store, active);
  try { validateProject(merged); } catch (cause) {
    // A combination can be individually valid but structurally incompatible
    // (e.g. one side removed a canvas that the other referenced).
    const key = '[]';
    if (choices?.[key]) result = { document: choices[key] === 'cloud' ? remote.document : local.document, conflicts: [] };
    else result.conflicts = [{ key, path: [], reason: 'The combined project needs a structural choice: ' + cause.message, local: local.document, cloud: remote.document, localExists: true, cloudExists: true }];
  }
  const release = await lock(id);
  try {
  active(); const latest = await store.get(id); if (latest.revision !== record.revision) throw error('merge-retry', 'Local edits arrived during synchronization. Retrying safely.');
  if (result.conflicts.length) {
    const pending = { localRevision: record.revision, remoteRevision: restored.project.revision, conflicts: result.conflicts };
    await store.setPreference('merge-review:' + id, pending);
    throw error('merge-conflict', 'Some edits changed the same information. Both versions were saved in Version History. Review the highlighted differences to continue.');
  }
  const document = await materialize(result.document, local, remote, restored, store, active); validateProject(document);
  const pending = !same(result.document, { ...remote.document, view: result.document.view });
  active(); const saved = same(record.recovery.document, document) ? record : await store.put(recordFor(document), record.revision); active();
  // Baseline is the cloud revision we merged against, until the merged commit succeeds.
  const normalized = await normalizedProject(document, store.getAsset, local.hashes); active();
  await store.setPreference('baseline:' + id, { document: remote.document, hashes: normalized.hashes, revision: restored.project.revision });
  await store.setPreference('sync:' + id, { ...state, remoteRevision: restored.project.revision, hash: restored.manifest.snapshot.hash, expandedHash: pending ? undefined : restored.expandedHash, savedLocalRevision: pending ? -1 : saved.revision, deleted: false, blocked: false, error: null, status: pending ? 'Pending' : 'Synced' });
  await store.setPreference('stage:' + id, null); await store.setPreference('merge-review:' + id, null);
  await apply(id, saved, record.recovery.document);
  return { pending, record: saved };
  } catch (cause) {
    if (cause.name === 'StorageConflictError') throw error('merge-retry', 'Another local save arrived. Retrying safely.');
    throw cause;
  } finally { release(); }
}

// Explicit decisions are reserved for deletion versus concurrent editing.
export async function resolveDeletion({ store, api, uid, id, action }) {
  const active = () => api.requireUser(uid), release = await lockOpenDocument(id);
  try {
    await flushOpenDocument(id); active();
    const state = await store.getPreference('sync:' + id, {}), record = await store.get(id), root = await api.get('projects/' + state.remoteId); active();
    if (!root) throw error('incompatible', 'The cloud project is unavailable. Your recovery remains local.');
    await store.addVersion({ id: crypto.randomUUID(), projectId: id, at: Date.now(), reason: 'Before deletion decision · local', project: record.recovery.document });
    let recoveryId;
    if (root.deletedAt && action === 'recover') {
      const key = 'delete-recovery:' + id + ':' + record.revision;
      recoveryId = await store.getPreference(key, null) ?? crypto.randomUUID();
      active(); await store.setPreference(key, recoveryId);
      if (!await store.get(recoveryId)) await store.put(recordFor({ ...record.recovery.document, id: recoveryId, title: record.title.slice(0, 140) + ' (recovered)' }));
    }
    if (!root.deletedAt) {
      const remote = await api.loadProject(uid, state.remoteId); active();
      const local = await normalizedProject(record.recovery.document, store.getAsset), normalized = await normalizedProject({ ...remote.document, id }, key => remote.assets.get(key));
      const document = await materialize(normalized.document, local, normalized, remote, store, active);
      await store.addVersion({ id: crypto.randomUUID(), projectId: id, at: Date.now(), reason: 'Before deletion decision · cloud', project: document });
      active();
      if (action === 'restore') {
        const saved = await store.put(recordFor(document), record.revision); active();
        await rememberBaseline(store, id, document, remote.project.revision);
        await store.setPreference('sync:' + id, { ...state, remoteRevision: remote.project.revision, savedLocalRevision: saved.revision, hash: remote.manifest.snapshot.hash, expandedHash: remote.expandedHash, blocked: false, deleted: false, error: null, status: 'Synced' });
        await store.setPreference('stage:' + id, null); await applyOpenDocument(id, saved); return;
      }
      if (action !== 'delete') throw new Error('Choose whether to restore or confirm deletion.');
      active(); await api.call('deleteProject', { projectId: state.remoteId, expectedRevision: remote.project.revision }); active(); root.revision = remote.project.revision + 1;
    }
    active(); const saved = record.deletedAt ? record : await store.archive(id, record.revision);
    await store.setPreference('sync:' + id, { ...state, remoteRevision: root.revision, savedLocalRevision: saved.revision, blocked: false, deleted: true, error: null, status: 'Synced' });
    await store.setPreference('stage:' + id, null); await applyOpenDocument(id, saved); return recoveryId;
  } finally { release(); }
}
