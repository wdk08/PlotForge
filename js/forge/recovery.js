import { recordFor } from '../plot/storage.js';
import { importProject } from '../plot/format.js';
export async function resolveConflict({store,api,uid,id,flush=async()=>{}}){
  await flush();api.requireUser(uid);
  const record=await store.get(id);if(!record)throw new Error('Local recovery is unavailable.');
  const state=await store.getPreference('sync:'+id,{});
  const key='fork:'+id+':'+record.revision;
  const recoveryId=await store.getPreference(key,null)??crypto.randomUUID();
  await store.setPreference(key,recoveryId);
  if(!await store.get(recoveryId))await store.put(recordFor({...record.recovery.document,id:recoveryId,title:record.title.slice(0,140)+' (local changes)'}));
  try{
    const remote=await api.loadProject(uid,state.remoteId);api.requireUser(uid);
    if(!remote.document)throw new Error('No compatible cloud snapshot is available.');
    const document=await importProject(remote.plf,{...store,get:async()=>false});api.requireUser(uid);document.id=id;
    const saved=await store.put(recordFor(document),record.revision);
    await store.setPreference('sync:'+id,{remoteId:state.remoteId,remoteRevision:remote.project.revision,hash:remote.manifest.snapshot.hash,expandedHash:remote.expandedHash,savedLocalRevision:saved.revision,status:'Synced',blocked:false,error:null});
    await store.setPreference('stage:'+id,null);
    return {recoveryId,remoteLoaded:true};
  }catch(error){return {recoveryId,remoteLoaded:false,error:error.message};}
}
