import { paintCloud } from '../forge-ui-v1/shell.js';
import { account, observeAccount, observeSync } from './forge-account.js';
import { cloudStore } from './cache.js';
import { libraryChanged, synchronizeLibrary, flushOpenDocument } from './library.js';
import { resolveConflict } from './recovery.js';
import { h, button, dialog, busy, settings as cloudSettings } from './forge-ui.js';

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
    if (state.blocked && ['conflict', 'functions/aborted', 'incompatible'].includes(state.error?.code)) {
      async function resolve(useCloud) {
        const result = await resolveConflict({ store, api: account.api, uid, id, flush: () => flushOpenDocument(id) });
        account.api.requireUser(uid);
        account.sync.schedule(result.recoveryId);
        libraryChanged();
        if (!result.remoteLoaded) {
          modal.body.append(button('Open recovered project', () => { location.href = './editor.html?id=' + encodeURIComponent(result.recoveryId); }));
          return 'Your local recovery was saved. The cloud copy could not be loaded: ' + result.error;
        }
        location.href = './editor.html?id=' + encodeURIComponent(useCloud ? id : result.recoveryId);
      }
      modal.body.append(
        button('Keep both versions', event => busy(event.currentTarget, modal.status, () => resolve(false))),
        button('Use cloud version with recovery', event => busy(event.currentTarget, modal.status, () => resolve(true))),
      );
    } else modal.body.append(button('Sync now', event => busy(event.currentTarget, modal.status, async () => {
      account.api.requireUser(uid);
      await flushOpenDocument(id);
      await account.sync?.retry(id);
      await synchronizeLibrary();
      await account.sync?.flush({throwOnError:true});
    })));
    if (account.profile) modal.body.append(button('Cloud settings', () => {
      modal.element.close();
      cloudSettings();
    }));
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
