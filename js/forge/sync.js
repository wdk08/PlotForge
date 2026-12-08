import { packProject } from './codec.js';
export { cloudStore } from './cache.js';
const transient = error => /unavailable|deadline-exceeded|network|offline/.test(error.code ?? error.message ?? '');
export function createCloudSync({store,api,uid,enabled=()=>true,online=()=>globalThis.navigator?.onLine!==false,onState=()=>{},delay=2000,maxWait=30000}) {
  let timer, deadline, running, stopped=false, backoff=delay;
  const pending=new Set();
  const active=()=>{if(stopped||!enabled())throw Object.assign(new Error('Synchronization paused.'),{code:'paused'});api.requireUser(uid);};
  async function emit(id, changes) {
    active();
    const state={...await store.getPreference('sync:'+id,{}),...changes};
    active();await store.setPreference('sync:'+id,state);if(!stopped)onState({id,...state});return state;
  }
  function schedule(id) {
    if(stopped)return;pending.add(id);onState({id,status:online()?'Pending':'Offline'});clearTimeout(timer);
    if(enabled()){timer=setTimeout(()=>void flush().catch(console.error),delay);deadline??=setTimeout(()=>void flush().catch(console.error),maxWait);}
  }
  async function flush() {
    clearTimeout(timer);clearTimeout(deadline);timer=deadline=null;
    if(running)return running;
    if(stopped||!enabled()||!online())return;
    running=(async()=>{
      for(const id of [...pending].slice(0,4)) {
        if(stopped||!enabled()||!online())break;
        const state=await store.getPreference('sync:'+id,{}),record=await store.get(id);
        if(!record||state.blocked){pending.delete(id);continue;}
        try {
          active();await emit(id,{status:'Syncing',error:null});
          let result,expandedHash=state.expandedHash;
          const remoteId=state.remoteId??crypto.randomUUID();
          if(!state.remoteId){await emit(id,{remoteId});await store.setPreference('remote:'+remoteId,id);} // Persist identity before any network mutation.
          if(record.deletedAt){
            let revision=state.remoteRevision;
            if(!revision&&state.remoteId){
              // The first transfer may have created a root before losing its commit.
              // An owner-scoped query also distinguishes absent private roots safely.
              const found=await api.page('projects',[api.sdk.where('ownerUid','==',uid),api.sdk.where(api.sdk.documentId(),'==',remoteId)],null,1);
              active();const root=found.items[0];
              if(root?.deletedAt)result={revision:root.revision,deleted:true};
              else if(root){
                if(root.app!=='plotforge'||root.revision!==1)throw Object.assign(new Error('The cloud project changed before deletion. Recover local data before deleting the cloud copy.'),{code:'conflict'});
                revision=root.revision;
              }
            }
            if(!result){
              if(revision){active();await api.call('deleteProject',{projectId:remoteId,expectedRevision:revision});}
              result={revision:(revision??0)+1,deleted:true};
            }
          } else {
            let stage=await store.getPreference('stage:'+id,null);
            if(stage?.localRevision!==record.revision){
              const packed=await packProject(record.recovery.document,store.getAsset,state.expandedHash);
              active();
              if(packed.unchanged){result={revision:state.remoteRevision,hash:state.hash};}
              else {stage={...packed,localRevision:record.revision,baseRevision:state.remoteRevision??0};await store.setPreference('stage:'+id,stage);}
            }
            if(!result){
              active();result=await api.saveProject({uid,id:remoteId,document:record.recovery.document,expectedRevision:stage.baseRevision,packedSnapshot:stage});expandedHash=stage.expandedHash;
            }
          }
          active();const latest=await store.get(id);
          await emit(id,{remoteId,remoteRevision:result.revision,hash:result.hash??state.hash,expandedHash,savedLocalRevision:record.revision,deleted:result.deleted??false,
            status:latest.revision===record.revision?'Synced':'Pending',blocked:false,error:null});
          await store.setPreference('stage:'+id,null);
          if(latest.revision===record.revision)pending.delete(id);
          backoff=delay;
        } catch(error) {
          if(stopped||!enabled()||error.code==='paused')break;
          try{api.requireUser(uid);}catch{break;}
          const conflict=['conflict','functions/aborted','incompatible'].includes(error.code);
          await emit(id,{status:conflict?'Conflict detected':'Sync failed',blocked:!transient(error),error:{code:error.code??'unknown',message:error.message}});
          if(!transient(error))pending.delete(id);else backoff=Math.min(backoff*2,60000);
        }
      }
    })().finally(()=>{running=null;if(!stopped&&enabled()&&pending.size&&online())timer=setTimeout(()=>void flush().catch(console.error),backoff);});
    return running;
  }
  return {schedule,flush,
    async resume(){
      for(const id of new Set([...(await store.list()).map(row=>row.id),...await store.getPreference('deletions',[])])){
        if(stopped)return;const record=await store.get(id),state=await store.getPreference('sync:'+id,{});
        if(record&&record.revision!==state.savedLocalRevision&&!state.blocked)schedule(id);
      }
    },
    async block(id,error){await emit(id,{status:'Conflict detected',blocked:true,error:{code:error.code,message:error.message}});},
    async retry(id){await emit(id,{blocked:false,error:null,status:'Pending'});schedule(id);},
    stop(){stopped=true;clearTimeout(timer);clearTimeout(deadline);},
  };
}
