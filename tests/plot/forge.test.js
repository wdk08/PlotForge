import assert from 'node:assert/strict';
import test from 'node:test';
import { IDBFactory } from 'fake-indexeddb';
import { createRepository } from '../../js/plot/browser-store.js';
import { createProject, makeElement, insertElement, id } from '../../js/plot/model.js';
import { makePlan, activeFloor, drawRoom, makeFloorItem } from '../../js/plot/floor-model.js';
import { makePart } from '../../js/plot/furniture-data.js';
import { TIMELINE_DEFAULTS } from '../../js/plot/timeline.js';
import { encodeProject } from '../../js/plot/format.js';
import { packProject, unpackProject, sha256, validateManifest } from '../../js/forge/codec.js';
import { createCloudSync } from '../../js/forge/sync.js';
import { automaticSyncState } from '../../js/forge/sync-preference.js';
import { createForgeAPI } from '../../js/forge/forge-api.js';

// Keep each integration test runnable independently with a focused name filter.
globalThis.indexedDB ??= new IDBFactory();

const record = project => ({id:project.id,title:project.title,modifiedAt:Date.now(),recovery:{document:project}});
const store = () => createRepository(new IDBFactory(), 'test-'+id());
function complex() {
  let project=createProject('Lossless Unicode 🧭');
  const outer=makeElement('stack',-30,50,{layout:'grid'}),inner=makeElement('stack',5,7,{stackId:outer.id,layout:'vertical'});
  for(const item of [outer,inner,makeElement('note',15,35,{stackId:inner.id,html:'<b>{elf}</b>  café\n  preserved',fill:'#abcdef'})])project=insertElement(project,project.root,item);
  const timeline=makeElement('timeline',35,55,{stackId:inner.id});project=insertElement(project,project.root,timeline);
  project.boards[timeline.boardId].timeline={...TIMELINE_DEFAULTS,scale:7680,seconds:true};
  project=insertElement(project,timeline.boardId,makeElement('event',10,10,{date:'2026-11-11',time:'15:30:45',timelineOffset:-210,description:'Exact description',endTime:'16:00'}));
  const map=makeElement('map',55,60),plan=makePlan(),room=drawRoom(activeFloor(plan),[{x:0,y:0},{x:400,y:0},{x:400,y:300},{x:0,y:300}]);
  plan.floors[0]=room.floor;
  room.floor.objects.push(makeFloorItem('furniture',{name:'Custom desk',w:120,h:60,design:{w:600,h:400,parts:[makePart('rectangle',0,0),{...makePart('text',0,0),text:'DESK'}]}},{x:100,y:100}));
  project=insertElement(project,project.root,map,plan);
  project.variables={elf:'Sophia',Elf:'Luke'};
  project.boards[project.root].connections=[{id:id(),from:outer.id,to:map.id,color:'#B58A35',style:'dashed',arrow:true,label:{text:'{elf}',size:18,color:'#123456',hidden:false}}];
  project=insertElement(project,project.root,makeElement('reference',80,80,{targetId:inner.id}));
  project.view.active=timeline.boardId;project.view.byBoard[timeline.boardId]={x:-10000000,y:120,zoom:1};
  // Unknown future settings are preserved exactly by native JSON transport.
  project.extension={preserve:{nested:['🧭',null,1.25]}};
  return project;
}
function manifestFor(packed) {
  const assets=packed.assets.map((asset,i)=>({fileId:'asset_'+i,hash:asset.hash,bytes:asset.bytes.length,mime:asset.mime}));
  return {format:'plotforge-cloud-manifest',version:1,snapshot:{fileId:'snapshot',hash:packed.hash,bytes:packed.bytes.length,expandedBytes:packed.expandedBytes},assets};
}
test('managed PLF transport round-trips complex projects and every media type without altering native bytes',async()=>{
  const s=store();let project=complex();
  const bytes=new Uint8Array(48000).fill(87),shared=new Blob([bytes],{type:'image/png'});
  for(const [type,mime]of [['image','image/png'],['image','image/png'],['audio','audio/wav'],['video','video/mp4']]){
    const asset=id();await s.putAsset(asset,shared);project=insertElement(project,project.root,makeElement(type,10,30,{asset,name:type,mime,ratio:1.5}));
  }
  const native=await encodeProject(project,s.getAsset),packed=await packProject(project,s.getAsset);
  assert.equal(packed.assets.length,1);
  const manifest=manifestFor(packed),lookup=new Map([[manifest.snapshot.fileId,packed.bytes],...manifest.assets.map((item,i)=>[item.fileId,packed.assets[i].bytes])]);
  const restored=await unpackProject(manifest,item=>lookup.get(item.fileId));
  assert.deepEqual(restored.project,project);
  assert.deepEqual(new Uint8Array(await restored.plf.arrayBuffer()),new Uint8Array(await native.arrayBuffer()));
  const unchanged=await packProject(project,s.getAsset,packed.expandedHash);assert.equal(unchanged.unchanged,true);assert.equal(unchanged.bytes,undefined);
  const repeated=await packProject(project,s.getAsset);assert.equal(repeated.hash,packed.hash);
  const corrupted=packed.bytes.slice();corrupted[10]^=1;
  await assert.rejects(unpackProject(manifest,item=>item.fileId==='snapshot'?corrupted:lookup.get(item.fileId)),/integrity/);
  assert.throws(()=>validateManifest({...manifest,assets:[...manifest.assets,...manifest.assets]}),/limits/);
  const small=await packProject(complex(),s.getAsset);
  const originalSmall=await encodeProject(complex(),s.getAsset);
  console.log(JSON.stringify({benchmark:{complexManifestBytes:originalSmall.size,complexGzipBytes:small.bytes.length,mediaNativeBytes:native.size,cloudSnapshotBytes:packed.bytes.length,deduplicatedMediaBytes:packed.assets.reduce((sum,item)=>sum+item.bytes.length,0)}}));
});

test('cloud limits reject oversize media while local PLF remains exportable',async()=>{
 const s=store(),asset=id();await s.putAsset(asset,new Blob([new Uint8Array(10000001)],{type:'image/png'}));
 const p=createProject();const project=insertElement(p,p.root,makeElement('image',0,0,{asset,name:'Large image',mime:'image/png'}));
 await assert.rejects(packProject(project,s.getAsset),/10 MB/);
 assert.ok((await encodeProject(project,s.getAsset)).size>10000001);
});

test('legacy sync choice requires consent and upload notices precede new-account transfers',()=>{
 assert.equal(automaticSyncState(undefined).syncChoiceRequired,true);
 assert.equal(automaticSyncState(undefined).autoSync,false);
 assert.equal(automaticSyncState({enabled:true,version:1}).autoSyncNotice,true);
 assert.equal(automaticSyncState({enabled:true,version:1},{noticeSeen:true}).autoSync,true);
 assert.equal(automaticSyncState({enabled:false,version:1},{noticeSeen:true}).autoSync,false);
});

test('durable sync stages survive lost responses and edits during a save, then process deletion',async()=>{
 const s=store();let saved=await s.put(record(complex())),enabled=true,online=false,currentUid='alice',attempt=0;
 const attempts=[];
 const api={requireUser(uid){assert.equal(uid,currentUid);},async saveProject(args){
  attempts.push(args);if(attempt++===0)throw Object.assign(new Error('Lost response'),{code:'functions/unavailable'});
  if(attempt===2){const now=await s.get(saved.id);await s.put(record({...now.recovery.document,title:'Edit while saving'}),now.revision);}
  return {revision:args.expectedRevision+1,hash:args.packedSnapshot.hash};
 },async call(name,args){assert.equal(name,'deleteProject');assert.ok(args.expectedRevision>0);return {deleted:true};}};
 const options={store:s,api,uid:'alice',enabled:()=>enabled,online:()=>online,delay:60000};
 let sync=createCloudSync(options);sync.schedule(saved.id);await sync.flush();assert.equal(attempt,0);online=true;
 await sync.flush();assert.equal(attempt,1);sync.stop();
 sync=createCloudSync(options);await sync.resume();await sync.flush();
 assert.equal(attempt,2);assert.deepEqual(attempts[0].packedSnapshot.bytes,attempts[1].packedSnapshot.bytes);
 await sync.flush();assert.equal(attempt,3);
 let state=await s.getPreference('sync:'+saved.id,{});assert.equal(state.status,'Synced');
 assert.notEqual(state.remoteId,saved.id);
 const latest=await s.get(saved.id);await s.archive(saved.id,latest.revision);sync.schedule(saved.id);await sync.flush();
 state=await s.getPreference('sync:'+saved.id,{});assert.equal(state.deleted,true);sync.stop();
});

test('sync preserves conflicts and discards responses after an account transition',async()=>{
 const s=store(),saved=await s.put(record(complex()));let uid='alice';
 const api={requireUser(expected){if(expected!==uid)throw new Error('Account changed');},async saveProject(){throw Object.assign(new Error('Concurrent edit'),{code:'functions/aborted'});}};
 let sync=createCloudSync({store:s,api,uid:'alice',delay:60000});sync.schedule(saved.id);await sync.flush();sync.stop();
 assert.equal((await s.getPreference('sync:'+saved.id,{})).blocked,true);assert.equal((await s.get(saved.id)).revision,1);
 api.saveProject=async args=>{uid='bob';return {revision:2,hash:args.packedSnapshot.hash};};
 sync=createCloudSync({store:s,api,uid:'alice',delay:60000});await sync.retry(saved.id);await sync.flush();sync.stop();
 assert.equal((await s.getPreference('sync:'+saved.id,{})).remoteRevision,undefined);
});

function backendFixture() {
 const auth={currentUser:{uid:'alice',getIdToken:async()=> 'fixture-token'}},docs=new Map([
  ['config/client',{cloudSyncEnabled:true,uploadsEnabled:true,publishingEnabled:true}],
  ['users/alice',{settings:{plotForgeSync:{enabled:true,version:1},scriptForgeSync:{enabled:false,version:1}}}],
 ]),files=new Map(),slots=new Map(),reservations=new Map(),calls=[];
 const get=path=>({exists:()=>docs.has(path),data:()=>structuredClone(docs.get(path)),id:path.split('/').at(-1)});
 const handlers={
  async reserveUpload(args){
   assert.equal(args.managedManifest,true);assert.equal(args.kind,'projectFile');assert.equal(args.contentType,'application/octet-stream');
   assert.match(args.slot,/^(asset|snapshot)-[a-f0-9]{64}$/);
   const key=args.parentId+'/'+args.slot;
   if(slots.has(key))return {...slots.get(key),reused:true};
   const value={fileId:'file_'+files.size+'_'+reservations.size,reservationId:id()};slots.set(key,value);reservations.set(value.reservationId,{...args,...value});return value;
  },
  async uploadReserved(args){
   const reservation=reservations.get(args.reservationId),bytes=Uint8Array.from(Buffer.from(args.data,'base64'));
   assert.equal(await sha256(bytes),reservation.sha256);assert.equal(bytes.length,reservation.bytes);files.set(reservation.fileId,bytes);return {fileId:reservation.fileId};
  },
  async commitCompressedProject(args){
   const root=docs.get('projects/'+args.projectId),manifest=validateManifest(args.manifest);
   const prior=docs.get('projects/'+args.projectId+'/content/part-000');
   if(prior&&JSON.parse(prior.text).snapshot.hash===manifest.snapshot.hash)return {revision:root.revision,hash:manifest.snapshot.hash};
   if(root.revision!==args.expectedRevision)throw Object.assign(new Error('Concurrent update'),{code:'functions/aborted'});
   docs.set('projects/'+args.projectId,{...root,title:args.title,revision:root.revision+1});
   docs.set('projects/'+args.projectId+'/content/part-000',{text:JSON.stringify(manifest),position:0,revision:root.revision+1});
   return {revision:root.revision+1,hash:manifest.snapshot.hash};
  },
 };
 const sdk={
  initializeApp:()=>({}),getAuth:()=>auth,getFirestore:()=>({}),getFunctions:()=>({}),
  doc:(db,...path)=>path.join('/'),getDoc:async path=>get(path),serverTimestamp:()=>({seconds:1,nanoseconds:0}),
  async setDoc(path,data){if(docs.has(path))throw new Error('Existing project');docs.set(path,data);},
  httpsCallable:(functions,name)=>async args=>{calls.push({name,args});return {data:await handlers[name](args)};},
 };
 return {auth,docs,files,slots,calls,sdk,handlers,fetchFile:async(url,options)=>{
   assert.equal(options.headers.Authorization,'Bearer fixture-token');assert.equal(options.cache,'no-store');
   return new Response(files.get(new URL(url).searchParams.get('fileId')));
 }};
}
test('managed API uses backend reservations and trusted commits, reuses media and restores exact native content',async()=>{
 const fixture=backendFixture();
 const api=await createForgeAPI({sdk:fixture.sdk,environment:{mode:'emulator',emulator:false,config:{},functionsBase:'http://localhost/'},fetchFile:fixture.fetchFile});
 const s=store(),asset=id();await s.putAsset(asset,new Blob([new Uint8Array([1,2,3])],{type:'image/png'}));
 let project=complex();project=insertElement(project,project.root,makeElement('image',20,30,{asset,name:'Cover',mime:'image/png'}));
 const remoteId=id(),packed=await packProject(project,s.getAsset);
 const first=await api.saveProject({uid:'alice',id:remoteId,document:project,expectedRevision:0,packedSnapshot:packed});
 assert.equal(first.revision,2);assert.equal(fixture.docs.get('projects/'+remoteId).app,'plotforge');
 const loaded=await api.loadProject('alice',remoteId);assert.deepEqual(loaded.document,project);
 const uploads=fixture.calls.filter(call=>call.name==='uploadReserved').length;assert.equal(uploads,2);
 const updated={...project,title:'Revised private project'};
 await api.saveProject({uid:'alice',id:remoteId,document:updated,expectedRevision:2,packedSnapshot:await packProject(updated,s.getAsset)});
 assert.equal(fixture.calls.filter(call=>call.name==='uploadReserved').length,3); // Only the changed snapshot.
 await assert.rejects(api.saveProject({uid:'alice',id:remoteId,document:project,expectedRevision:2,packedSnapshot:packed}),/changed/);
 fixture.docs.get('users/alice').settings.plotForgeSync.enabled=false;
 await assert.rejects(api.saveProject({uid:'alice',id:remoteId,document:project,expectedRevision:3,packedSnapshot:packed}),/paused|unavailable/);
 assert.equal(fixture.docs.get('users/alice').settings.scriptForgeSync.enabled,false);
 fixture.auth.currentUser={uid:'bob'};
 await assert.rejects(api.loadProject('alice',remoteId),/Sign in/);
});

test('unified local library isolates owners while an old editor can finish its local recovery',async()=>{
 globalThis.indexedDB=new IDBFactory();
 const {account}=await import('../../js/forge/forge-account.js');
 const {boundRepository}=await import('../../js/forge/library.js');
 account.user={uid:'accountA'};account.autoSync=false;
 const a=boundRepository(),project=complex(),saved=await a.put(record(project));
 assert.equal((await a.list()).length,1);
 account.user={uid:'accountB'};
 const b=boundRepository();assert.equal((await b.list()).length,0);
 await assert.rejects(b.get(project.id),/owns/);
 // This captured editor writes only to A's already-opened recovery store.
 await a.put(record({...project,title:'A offline edit'}),saved.revision);
 assert.equal((await b.list()).length,0);
 account.user=null;assert.equal((await boundRepository().list()).length,0);
 account.user={uid:'accountA'};assert.equal((await boundRepository().get(project.id)).title,'A offline edit');
 account.user=null;
});

test('plotBoard publication freezes a PDF, resumes reader grants and updates only explicitly',async()=>{
 const {publishSnapshot}=await import('../../js/forge/forge-publish.js');
 const preferences=new Map(),calls=[],uploads=[];
 const storage={getPreference:async(key,fallback)=>preferences.get(key)??fallback,setPreference:async(key,value)=>preferences.set(key,structuredClone(value))};
 let failGrant=true,pdfCalls=0;
 const api={requireUser:uid=>assert.equal(uid,'alice'),flags:async()=>({publishingEnabled:true,uploadsEnabled:true}),
  upload:async(blob,kind,parentId,slot)=>{uploads.push({blob,kind,parentId,slot});return 'pdf-file';},
  call:async(name,args)=>{
   calls.push(args);assert.equal(name,'publishing');assert.equal(args.projectId,undefined);
   if(args.action==='preparePdf'){assert.equal(args.category,'plotBoard');return {revision:0};}
   if(args.action==='grant'&&failGrant){failGrant=false;throw new Error('Reader access interrupted');}
   return {revision:args.action==='update'?2:1};
  }};
 const document=complex(),fields={title:'Approved snapshot',visibility:'private',description:'Board PDF',genre:'Fantasy',tags:['story'],contentWarnings:'Storms',permissions:{downloads:false,comments:true,ratings:true}};
 const createPDF=async captured=>{pdfCalls++;assert.deepEqual(captured,document);return {blob:new Blob(['%PDF-test'],{type:'application/pdf'}),pages:1};};
 const args={api,uid:'alice',store:storage,document,fields,readers:[{uid:'reader'}],createPDF};
 await assert.rejects(publishSnapshot(args),/interrupted/);
 const first=await publishSnapshot(args);
 assert.equal(first.revision,1);assert.equal(pdfCalls,1);assert.equal(uploads.length,1);
 assert.equal(calls.filter(call=>call.action==='publish').length,1);
 const approved=await storage.getPreference('publication-operation:'+document.id);
 assert.equal(approved.complete,true);assert.equal(approved.pdf.type,'application/pdf');
 document.title='Private edits';assert.equal(calls.filter(call=>call.action==='update').length,0);
 await publishSnapshot({...args,association:first,createPDF:async()=>({blob:new Blob(['%PDF-updated'],{type:'application/pdf'}),pages:1})});
 assert.equal(calls.filter(call=>call.action==='update').length,1);
 assert.notEqual(uploads[0].slot,uploads[1].slot);
});

test('storage benchmark preserves real PNG, audio and video bytes while deduplicating shared media',async()=>{
 const {readFile}=await import('node:fs/promises');
 const s=store();let project=complex();
 for(const [file,type,mime]of [['ochre.png','image','image/png'],['ochre.png','image','image/png'],['tone.wav','audio','audio/wav'],['ochre.mp4','video','video/mp4']]){
  const bytes=await readFile(new URL('./fixtures/'+file,import.meta.url)),asset=id();
  await s.putAsset(asset,new Blob([bytes],{type:mime}));
  project=insertElement(project,project.root,makeElement(type,10,10,{asset,name:file,mime}));
 }
 const native=await encodeProject(project,s.getAsset),packed=await packProject(project,s.getAsset);
 const descriptors=manifestFor(packed),lookup=new Map([['snapshot',packed.bytes],...descriptors.assets.map((item,i)=>[item.fileId,packed.assets[i].bytes])]);
 const restored=await unpackProject(descriptors,item=>lookup.get(item.fileId));
 assert.deepEqual(new Uint8Array(await restored.plf.arrayBuffer()),new Uint8Array(await native.arrayBuffer()));
 console.log(JSON.stringify({realMediaBenchmark:{nativePlfBytes:native.size,gzipSnapshotBytes:packed.bytes.length,uniqueMediaBytes:packed.assets.reduce((n,item)=>n+item.bytes.length,0),nativeAssetRows:4,uploadedMediaObjects:packed.assets.length}}));
});

test('discovery handles tombstones before resuming uploads and preserves divergent local recovery',async()=>{
 const {account}=await import('../../js/forge/forge-account.js');
 const {cloudStore}=await import('../../js/forge/cache.js');
 const {synchronizeLibrary}=await import('../../js/forge/library.js');
 const uid='discoveryOwner',s=cloudStore(uid),clean=await s.put(record(complex())),dirty=await s.put(record(complex()));
 const cleanRemote=id(),dirtyRemote=id();
 for(const [local,remoteId]of [[clean,cleanRemote],[dirty,dirtyRemote]]){
  await s.setPreference('remote:'+remoteId,local.id);await s.setPreference('sync:'+local.id,{remoteId,remoteRevision:2,savedLocalRevision:local.revision,status:'Synced'});
 }
 await s.put(record({...dirty.recovery.document,title:'Offline changes'}),dirty.revision);
 let resumed=false;
 account.user={uid};account.profile={username:'reader'};account.autoSync=true;
 account.sync={
  async block(id,error){await s.setPreference('sync:'+id,{...await s.getPreference('sync:'+id),blocked:true,error});},
  async resume(){assert.ok((await s.get(clean.id)).deletedAt);resumed=true;},schedule(){},
 };
 account.api={requireUser:actual=>assert.equal(actual,uid),sdk:{where:(...args)=>args,orderBy:(...args)=>args,Timestamp:class{}},
  async page(){return {items:[{id:cleanRemote,app:'plotforge',revision:3,deletedAt:{seconds:3},updatedAt:{seconds:3,nanoseconds:0}},{id:dirtyRemote,app:'plotforge',revision:3,deletedAt:{seconds:3},updatedAt:{seconds:3,nanoseconds:0}}],cursor:null};},
 };
 await synchronizeLibrary();
 assert.equal(resumed,true);assert.equal((await s.getPreference('sync:'+dirty.id)).blocked,true);
 assert.equal((await s.get(dirty.id)).title,'Offline changes');
 assert.equal(await s.getPreference('watermark',null),null);
 account.user=null;account.autoSync=false;account.profile=null;account.sync=null;
});
