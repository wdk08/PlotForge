import { paintCloud } from '../forge-ui-v1/shell.js';
import { account, observeAccount, observeSync } from './forge-account.js';
import { cloudStore } from './cache.js';
import { libraryChanged, synchronizeLibrary, flushOpenDocument } from './library.js';
import { resolveConflict } from './recovery.js';
import { h, button, dialog, busy } from './forge-ui.js';

export function syncIndicator(id) {
  if (!account.user) return null;
  const uid = account.user.uid, store = cloudStore(uid);
  const indicator = h('button', { type: 'button', class: 'forge-sync-icon', hidden: true });
  let generation = 0;
  const draw = async () => {
    const token = ++generation;
    const record = await store.get(id, { includeDeleted: true });
    const state = await store.getPreference('sync:' + id, {});
    if (token !== generation) return;
    if (account.user?.uid !== uid) { indicator.hidden = true; return; }
    indicator.hidden = !record;
    if (!record) return;
    const status = !account.autoSync ? 'Paused' : state.blocked ? state.status : record.revision !== state.savedLocalRevision ? state.status === 'Syncing' ? 'Syncing' : 'Pending' : 'Synced';
    paintCloud(indicator,status,state.error);
  };
  indicator.refreshCloud = () => void draw().catch(error => paintCloud(indicator,'Sync failed',error));
  indicator.setDirty = dirty => {
    indicator.localDirty = dirty;
    if (dirty && indicator.dataset.state === 'Synced') paintCloud(indicator,'Pending');
    if (!dirty) indicator.refreshCloud();
  };
  indicator.addEventListener('click', async () => {
    const modal = dialog('Cloud synchronization');
    const state = await store.getPreference('sync:' + id, {});
    modal.body.append(h('p', {}, indicator.title));
    if (state.blocked && state.error?.code === 'merge-conflict') {
      const review = await store.getPreference('merge-review:' + id, null), controls = [];
      modal.body.append(h('p', {}, 'Both versions are preserved in Version History. Choose only the differences that could not be merged automatically. Compatible changes will be retained.'));
      for (const conflict of review?.conflicts ?? []) {
        const preview = (exists, value) => !exists ? '(deleted)' : typeof value === 'string' ? value.slice(0, 500) : JSON.stringify(value).slice(0, 500);
        const choice = h('select', {'aria-label': 'Resolve ' + (conflict.path.join(' / ') || 'project')}, h('option', {value:''}, 'Choose a version…'), h('option', {value:'local'}, 'Use this device’s edit'), h('option', {value:'cloud'}, 'Use the cloud edit'));
        modal.body.append(h('fieldset', {}, h('legend', {}, conflict.path.join(' / ') || 'Project layout'), h('p', {}, conflict.reason), h('pre', {}, 'This device: ' + preview(conflict.localExists, conflict.local)), h('pre', {}, 'Cloud: ' + preview(conflict.cloudExists, conflict.cloud)), choice));
        controls.push([conflict.key, choice]);
      }
      modal.body.append(button('Apply reviewed changes', event => busy(event.currentTarget, modal.status, async () => {
        account.api.requireUser(uid);
        if (!controls.length || controls.some(([,control]) => !control.value)) throw new Error('Choose a version for each highlighted difference.');
        await account.sync.review(id, Object.fromEntries(controls.map(([key, control]) => [key, control.value])));
        await account.sync.flush({throwOnError:true}); libraryChanged(); modal.element.close();
      })));
    } else if (state.blocked && ['remote-deleted', 'delete-conflict'].includes(state.error?.code)) {
      const { resolveDeletion } = await import('./merge-project.js');
      const actions = state.error.code === 'remote-deleted' ? [['Recover local edits as a new project', 'recover'], ['Accept cloud deletion', 'delete']] : [['Restore the cloud project', 'restore'], ['Confirm local deletion', 'delete']];
      for (const [label, action] of actions) modal.body.append(button(label, event => busy(event.currentTarget, modal.status, async () => {
        await resolveDeletion({store, api:account.api, uid, id, action});
        await account.sync.resume(); await account.sync.flush({throwOnError:true}); libraryChanged(); modal.element.close();
      })));
    } else if (state.blocked && ['conflict', 'functions/aborted', 'incompatible'].includes(state.error?.code)) {
      modal.body.append(button('Recover preserved project', event => busy(event.currentTarget, modal.status, async () => {
        const result = await resolveConflict({store,api:account.api,uid,id,flush:()=>flushOpenDocument(id)});
        account.api.requireUser(uid); account.sync.schedule(result.recoveryId); libraryChanged();
        location.href = './editor.html?id=' + encodeURIComponent(result.recoveryId);
      })));
    } else modal.body.append(button('Sync now', event => busy(event.currentTarget, modal.status, async () => {
      account.api.requireUser(uid);
      await flushOpenDocument(id);
      await account.sync?.retry(id);
      await synchronizeLibrary();
      await account.sync?.flush({throwOnError:true});
    })));

  });
  const off = observeSync(state => { if (state.id === id) indicator.refreshCloud(); });
  const offAccount = observeAccount(indicator.refreshCloud);
  const observer = new MutationObserver(() => {
    if (indicator.dataset.state && !indicator.isConnected) { off(); offAccount(); observer.disconnect(); }
  });
  observer.observe(document.body, { childList: true, subtree: true });
  indicator.refreshCloud();
  return indicator;
}
