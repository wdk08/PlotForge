import { mergeCloudProject, rememberBaseline } from './merge-project.js';
import { flushOpenDocument } from './open-document.js';
export { setOpenDocument, flushOpenDocument } from './open-document.js';
import { assetIds } from '../plot/model.js';
import { repository as local, recordFor } from '../plot/storage.js';
import { createRepository } from '../plot/browser-store.js';
import { importProject } from '../plot/format.js';
import { cloudStore } from './cache.js';
import { account, observeAccount, observeSync, waitForAccount } from './forge-account.js';
import { environmentKey } from './forge-config.js';
const links=createRepository(undefined,'plotforge.forge.'+environmentKey()+'.associations');
const listeners=new Set();
export const libraryChanged=()=>{for(const listener of listeners)listener();};
export const observeLibrary=listener=>{listeners.add(listener);return()=>listeners.delete(listener);};
let migration=Promise.resolve(),discovery,generation=0,currentOwner;
const owner=()=>account.user?.uid??null;
const requireOwner=uid=>{if(owner()!==uid)throw new Error('The account changed. Your local recovery was kept.');};
async function copyAssets(document,from,to){
  const ids=assetIds(document);
  for(const id of ids)if(!await to.hasAsset(id)){const blob=await from.getAsset(id);if(!blob)throw new Error('Local project media is missing.');await to.putAsset(id,blob);}
}
export async function migrateLocalProjects({schedule=true}={}){
  const uid=owner();if(!uid||!account.autoSync)return;
  const task=migration.then(async()=>{
    const store=cloudStore(uid);
    for(const summary of await local.list()){
      requireOwner(uid);if(!account.autoSync)return;
      const assigned=await links.getPreference('owner:'+summary.id,null);
      if(assigned&&assigned!==uid)continue;

      const record=await local.get(summary.id);if(!record||record.deletedAt)continue;
      await links.setPreference('owner:'+record.id,uid);
      await copyAssets(record.recovery.document,local,store);requireOwner(uid);
      const prior=await store.get(record.id),source=await store.getPreference('source:'+record.id,null);
      if(!prior){
        const saved=await store.put({...record,revision:undefined},null);
        await store.setPreference('source:'+record.id,{localRevision:record.revision,cacheRevision:saved.revision});
        if(schedule)account.sync?.schedule(record.id);
      }else if(source&&source.localRevision!==record.revision){
        if(prior.revision===source.cacheRevision){
          const saved=await store.put({...record,revision:undefined},prior.revision);
          await store.setPreference('source:'+record.id,{localRevision:record.revision,cacheRevision:saved.revision});
          if(schedule)account.sync?.schedule(record.id);
        }else{
          const copy={...record.recovery.document,id:crypto.randomUUID(),title:(record.title.slice(0,130)+' (recovered local edits)')};
          await store.put(recordFor(copy));
          await store.setPreference('source:'+record.id,{...source,localRevision:record.revision});
          await account.sync?.block(copy.id,{code:'conflict',message:'Local and cloud edits were both preserved. Recover this copy to upload it.'});
        }
      }
    }
    libraryChanged();
  });
  migration=task.catch(()=>{});return task;
}
export function boundRepository(uid=owner()){
  const cached=uid?cloudStore(uid):null,openedStores=new Map();
  async function target(id){
    if(openedStores.has(id))return openedStores.get(id);
    requireOwner(uid);
    const assigned=await links.getPreference('owner:'+id,null);
    if(assigned&&assigned!==uid)throw new Error('Sign in to the account that owns this local project.');
    const store=cached&&await cached.get(id)?cached:local;openedStores.set(id,store);return store;
  }
  return {
    ...local,
    subscribe:observeLibrary,
    async list(){
      requireOwner(uid);const rows=new Map();
      for(const row of await local.list()){
        const assigned=await links.getPreference('owner:'+row.id,null);
        if(assigned&&assigned!==uid)continue;
        if(cached&&await cached.get(row.id))continue;rows.set(row.id,row);
      }
      if(cached)for(const row of await cached.list())rows.set(row.id,row);
      requireOwner(uid);return [...rows.values()].sort((a,b)=>b.modifiedAt-a.modifiedAt);
    },
    async get(id){const store=await target(id);return store.get(id);},
    async put(record,revision=null){
      let store=await target(record.id);
      if(cached&&store===local&&owner()===uid&&!await local.get(record.id)){store=cached;openedStores.set(record.id,store);await links.setPreference('owner:'+record.id,uid);}
      if(cached&&store===local&&owner()===uid)await links.setPreference('owner:'+record.id,uid);
      const saved=await store.put(record,revision); // Local save never awaits network I/O.
      if(owner()===uid){if(store===cached)account.sync?.schedule(record.id);else void migrateLocalProjects().catch(console.error);libraryChanged();}
      return saved;
    },
    async archive(id,revision){
      const store=await target(id);const saved=await store.archive(id,revision);
      if(store===cached){const prior=await cached.getPreference('deletions',[]);await cached.setPreference('deletions',[...new Set([...prior,id])]);account.sync?.schedule(id);}
      libraryChanged();return saved;
    },
    async restore(id,revision){
      const store=await target(id),state=cached?await cached.getPreference('sync:'+id,{}):{};
      if(state.deleted){
        const record=await store.get(id),document={...record.recovery.document,id:crypto.randomUUID()};
        const saved=await cached.put(recordFor(document));account.sync?.schedule(saved.id);libraryChanged();return saved;
      }
      const saved=await store.restore(id,revision);if(store===cached)account.sync?.schedule(id);libraryChanged();return saved;
    },
    getAsset:async id=>await cached?.getAsset(id)??local.getAsset(id),
    hasAsset:async id=>await cached?.hasAsset(id)||local.hasAsset(id),
    putAsset:(id,blob)=>cached?cached.putAsset(id,blob):local.putAsset(id,blob),
    addVersion:version=>cached?cached.addVersion(version):local.addVersion(version),
    listVersions:id=>cached?cached.listVersions(id):local.listVersions(id),
    removeVersions:ids=>cached?cached.removeVersions(ids):local.removeVersions(ids),
  };
}
export const unifiedStore=Object.fromEntries(['list','get','put','archive','restore','getAsset','hasAsset','putAsset','addVersion','listVersions','removeVersions','getPreference','setPreference'].map(name=>[name,(...args)=>boundRepository()[name](...args)]));
unifiedStore.subscribe=observeLibrary;
export async function openRepository(){await waitForAccount().catch(()=>{});return boundRepository();}
export let librarySyncError=null;
export async function synchronizeLibrary(){
  if(discovery||!account.autoSync||!account.profile||globalThis.navigator?.onLine===false)return discovery;
  const uid=owner(),epoch=generation,api=account.api,store=cloudStore(uid),release=account.sync?.hold?.();
  const active=()=>{requireOwner(uid);if(epoch!==generation||!account.autoSync)throw new Error('Synchronization paused.');};
  discovery=(async()=>{
    // Stage native/local recovery before considering any cloud snapshot. Do not
    // upload until discovery has associated matching portable project identities.
    await account.sync?.idle?.();active();
    await migrateLocalProjects({schedule:false});active();
    let cursor=null,newest=await store.getPreference('watermark',null),deferred=false;
    const watermark=newest;
    do{
      active();const filters=[api.sdk.where('ownerUid','==',uid),api.sdk.orderBy('updatedAt','desc')];
      if(watermark)filters.push(api.sdk.where('updatedAt','>=',new api.sdk.Timestamp(watermark.seconds,watermark.nanoseconds)));
      const page=await api.page('projects',filters,cursor,20);active();cursor=page.cursor;
      const stamp=page.items[0]?.updatedAt;
      if(stamp&&(!newest||stamp.seconds>newest.seconds||stamp.seconds===newest.seconds&&stamp.nanoseconds>newest.nanoseconds))newest={seconds:stamp.seconds,nanoseconds:stamp.nanoseconds};
      for(const remote of page.items){
        active();let localId=await store.getPreference('remote:'+remote.id,null),restored;
        if(remote.app!=='plotforge'&&!(remote.deletedAt&&localId))continue;
        if(!localId&&!remote.deletedAt){
          restored=await api.loadProject(uid,remote.id);active();
          const candidate=restored.document&&await store.get(restored.document.id);
          if(candidate){
            const candidateState=await store.getPreference('sync:'+candidate.id,{});
            if(!candidateState.remoteId||candidateState.remoteId===remote.id){
              localId=candidate.id;
              await store.setPreference('remote:'+remote.id,localId);
              await store.setPreference('sync:'+localId,{...candidateState,remoteId:remote.id});
            }
          }
        }
        const prior=localId?await store.get(localId):null,state=localId?await store.getPreference('sync:'+localId,{}):{};
        if(state.remoteRevision>=remote.revision)continue;
        if(prior){
          try {
            const result=await mergeCloudProject({store,api,uid,id:localId,restored,remoteRoot:remote,active});
            if(result.pending)account.sync.schedule(localId);
          } catch(error) {
            if(error.code==='merge-retry'){deferred=true;continue;}
            if(['merge-conflict','remote-deleted','delete-conflict','incompatible'].includes(error.code)){await account.sync.block(localId,error);deferred=true;continue;}
            throw error;
          }
          continue;
        }
        if(remote.deletedAt){
          if(prior&&!prior.deletedAt){const saved=await store.archive(localId,prior.revision);await store.setPreference('sync:'+localId,{...state,remoteRevision:remote.revision,savedLocalRevision:saved.revision,deleted:true,status:'Synced'});}
          continue;
        }
        restored??=await api.loadProject(uid,remote.id);active();
        if(!restored.document){deferred=true;continue;}
        const document=await importProject(restored.plf,{...store,get:async()=>false});active();
        document.id=localId??document.id;
        if(!localId&&await store.get(document.id))document.id=crypto.randomUUID();
        const saved=await store.put(recordFor(document),prior?.revision??null);active();
        await rememberBaseline(store,saved.id,document,restored.project.revision,store.getAsset,{},active);active();
        await store.setPreference('remote:'+remote.id,saved.id);await links.setPreference('owner:'+saved.id,uid);
        await store.setPreference('sync:'+saved.id,{remoteId:remote.id,remoteRevision:restored.project.revision,hash:restored.manifest.snapshot.hash,expandedHash:restored.expandedHash,savedLocalRevision:saved.revision,status:'Synced'});
      }
    }while(cursor);
    if(!deferred&&newest)await store.setPreference('watermark',newest);
    await migrateLocalProjects();active();await account.sync.resume();librarySyncError=null;
  })().catch(error=>{if(owner()===uid)librarySyncError=error;}).finally(()=>{release?.();discovery=null;libraryChanged();});
  return discovery;
}
observeAccount(()=>{const uid=owner();if(uid!==currentOwner){currentOwner=uid;generation++;}libraryChanged();if(!account.loading)void synchronizeLibrary();});
observeSync(libraryChanged);
local.subscribe(libraryChanged);
let unsubscribeCache;
observeAccount(()=>{unsubscribeCache?.();unsubscribeCache=owner()?cloudStore(owner()).subscribe(libraryChanged):null;});
if(typeof window!=='undefined'){
  window.addEventListener('online',()=>void synchronizeLibrary());
  window.addEventListener('focus',()=>void synchronizeLibrary());
}
