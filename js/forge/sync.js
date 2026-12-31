import { mergeCloudProject, rememberBaseline } from './merge-project.js';
import { packProject } from './codec.js';
export { cloudStore } from './cache.js';
const transient = error => /unavailable|deadline-exceeded|network|offline/.test(error.code ?? error.message ?? '');
export function createCloudSync({store,api,uid,enabled=()=>true,online=()=>globalThis.navigator?.onLine!==false,onState=()=>{},delay=2000,maxWait=30000}) {
  let timer, deadline, running, stopped=false, backoff=delay, holds=0, failures=[];
  const pending=new Set();
  const active=()=>{if(stopped||!enabled())throw Object.assign(new Error('Synchronization paused.'),{code:'paused'});api.requireUser(uid);};
  async function emit(id, changes) {
    active();
    const state={...await store.getPreference('sync:'+id,{}),...changes};
    active();await store.setPreference('sync:'+id,state);if(!stopped)onState({id,...state});return state;
  }
  function schedule(id) {
    if(stopped)return;pending.add(id);onState({id,status:online()?'Pending':'Offline'});clearTimeout(timer);
    if(enabled()&&!holds){timer=setTimeout(()=>void flush().catch(console.error),delay);deadline??=setTimeout(()=>void flush().catch(console.error),maxWait);}
  }
  async function flush({throwOnError=false}={}) {
    const complete=async work=>{await work;if(throwOnError){active();if(failures.length)throw new Error(failures.map(({title,error})=>`Cloud synchronization failed for “${title}”: ${error.message}`).join('\n')+' Local changes remain on this device.');}};
    clearTimeout(timer);clearTimeout(deadline);timer=deadline=null;
    if(running)return complete(running);
    if(stopped||holds||!enabled()||!online())return;
    failures=[];
    running=(async()=>{
      for(const id of [...pending].slice(0,4)) {
        if(stopped||holds||!enabled()||!online())break;
        for(let attempt=0;attempt<3;attempt++){
        const state=await store.getPreference('sync:'+id,{}),record=await store.get(id);
        if(!record||state.blocked){pending.delete(id);break;}
        try {
          active();await emit(id,{status:'Syncing',error:null});
          let result,assetHashes,expandedHash=state.expandedHash;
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
              active();assetHashes=packed.assetHashes;
              if(packed.unchanged){result={revision:state.remoteRevision,hash:state.hash};}
              else {stage={...packed,localRevision:record.revision,baseRevision:state.remoteRevision??0};await store.setPreference('stage:'+id,stage);}
            }
            if(!result){
              active();assetHashes=stage.assetHashes;result=await api.saveProject({uid,id:remoteId,document:record.recovery.document,expectedRevision:stage.baseRevision,packedSnapshot:stage});expandedHash=stage.expandedHash;
            }
          }
          active();if(!record.deletedAt)await rememberBaseline(store,id,record.recovery.document,result.revision,store.getAsset,assetHashes,active);
          active();const latest=await store.get(id);
          await emit(id,{remoteId,remoteRevision:result.revision,hash:result.hash??state.hash,expandedHash,savedLocalRevision:record.revision,deleted:result.deleted??false,
            status:latest.revision===record.revision?'Synced':'Pending',blocked:false,error:null});
          await store.setPreference('stage:'+id,null);
          if(latest.revision===record.revision)pending.delete(id);
          backoff=delay;
          break;
        } catch(error) {
          if(['conflict','functions/aborted'].includes(error.code)){
            try {
              const resolved=await mergeCloudProject({store,api,uid,id,active});
              onState({id,...await store.getPreference('sync:'+id,{})});
              if(resolved.pending)continue;
              pending.delete(id);break;
            }catch(mergeError){error=mergeError;}
          }
          if(error.code==='merge-retry'){backoff=delay;break;}
          if(stopped||!enabled()||error.code==='paused')break;
          try{api.requireUser(uid);}catch{break;}
          failures.push({title:record.title??id,error});
          const conflict=['conflict','functions/aborted','incompatible','merge-conflict','remote-deleted','delete-conflict'].includes(error.code);
          await emit(id,{status:conflict?'Needs review':'Sync failed',blocked:!transient(error),error:{code:error.code??'unknown',message:error.message}});
          if(!transient(error))pending.delete(id);else backoff=Math.min(backoff*2,60000);
          break;
        }
        }
      }
    })().finally(()=>{running=null;if(!stopped&&!holds&&enabled()&&pending.size&&online())timer=setTimeout(()=>void flush().catch(console.error),backoff);});
    return complete(running);
  }
  return {schedule,flush,async idle(){await running;},
    async review(id,choices){
      const release=this.hold();
      try{await running;const result=await mergeCloudProject({store,api,uid,id,choices,active});onState({id,...await store.getPreference('sync:'+id,{})});if(result.pending)schedule(id);return result;}finally{release();}
    },get stopped(){return stopped;},
    hold(){
      holds++;clearTimeout(timer);clearTimeout(deadline);timer=deadline=null;let released=false;
      return ()=>{if(released)return;released=true;holds--;if(!stopped&&!holds&&enabled()&&pending.size&&online())timer=setTimeout(()=>void flush().catch(console.error),delay);};
    },
    async resume({retryFailed=false}={}){
      for(const id of new Set([...(await store.list()).map(row=>row.id),...await store.getPreference('deletions',[])])){
        if(stopped)return;const record=await store.get(id),state=await store.getPreference('sync:'+id,{});
        const retryableFailure=state.blocked&&!['conflict','functions/aborted','incompatible','merge-conflict','remote-deleted','delete-conflict'].includes(state.error?.code)&&(retryFailed||(/compression-worker|compression-timeout/.test(state.error?.code??'')||/Compression timed out|compression worker|Content Security Policy/i.test(state.error?.message??'')));
        if(retryableFailure)await emit(id,{blocked:false,error:null,status:'Pending'});
        if(record&&record.revision!==state.savedLocalRevision&&(!state.blocked||retryableFailure))schedule(id);
      }
    },
    async block(id,error){await emit(id,{status:'Needs review',blocked:true,error:{code:error.code,message:error.message}});},
    async retry(id){await emit(id,{blocked:false,error:null,status:'Pending'});schedule(id);},
    stop(){stopped=true;clearTimeout(timer);clearTimeout(deadline);},
  };
}
