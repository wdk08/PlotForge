import test from 'node:test';
import assert from 'node:assert/strict';
import {IDBFactory} from 'fake-indexeddb';
import {createProject,makeElement,insertElement,validateProject} from '../../js/plot/model.js';
import {timelineSettings,timelinePositions,moveTimelineCard,resizeTimelineCard} from '../../js/plot/timeline.js';
import {encodeProject,decodeProject} from '../../js/plot/format.js';
import {createRepository} from '../../js/plot/browser-store.js';
import {createCloudSync} from '../../js/forge/sync.js';

test('dated timeline cards move within their date anchor without altering dates or vertical movement',async()=>{
 const event=makeElement('event',0,0,{date:'2026-12-25',time:'12:34:56',timelineOffset:73});
 for(const scale of [.25,1,30,7680])for(const w of [80,240,1000])for(const dx of [-10000,-30,0,55,10000]){
  const settings=timelineSettings({timeline:{scale}}),model={...event,w},before=timelinePositions([model],settings).get(event.id);
  const moved={...model,...moveTimelineCard(before,{...before,x:before.x+dx,y:before.y+44})};
  const shown=timelinePositions([moved],settings).get(event.id);
  assert.ok(shown.x<=shown.axisX&&shown.axisX<=shown.x+shown.w);
  assert.equal(shown.y,before.y+44);assert.equal(moved.date,event.date);assert.equal(moved.time,event.time);
  const resized={...model,...resizeTimelineCard(before,{...before,x:before.x-40,y:before.y-20,w:80,h:100})};
  const resizedView=timelinePositions([resized],settings).get(event.id);assert.ok(resizedView.x<=resizedView.axisX&&resizedView.axisX<=resizedView.x+resizedView.w);assert.equal(resizedView.y,before.y-20);assert.equal(resized.x,model.x);
  const narrowed=timelinePositions([{...moved,w:40}],settings).get(event.id);assert.ok(narrowed.x<=narrowed.axisX&&narrowed.axisX<=narrowed.x+narrowed.w);
 }
 const p=createProject(),timeline=makeElement('timeline',0,0);let project=insertElement(p,p.root,timeline);
 project=insertElement(project,timeline.boardId,{...event,timelineXOffset:65});
 const reopened=await decodeProject(await encodeProject(project,()=>{}));assert.equal(reopened.project.boards[timeline.boardId].elements[0].timelineXOffset,65);
 delete reopened.project.boards[timeline.boardId].elements[0].timelineXOffset;assert.doesNotThrow(()=>validateProject(reopened.project));
 const invalid=structuredClone(project);invalid.boards[timeline.boardId].elements[0].timelineXOffset=Infinity;assert.throws(()=>validateProject(invalid));
});

test('previous desktop compression failures resume safely, while revision conflicts stay blocked',async()=>{
 const store=createRepository(new IDBFactory(),'worker-recovery'),project=createProject('Preserved local document');
 const record=await store.put({id:project.id,title:project.title,recovery:{document:project}});
 await store.setPreference('sync:'+project.id,{blocked:true,status:'Sync failed',error:{code:'unknown',message:'Compression timed out.'}});
 let attempts=0;
 const sync=createCloudSync({store,uid:'isolated',delay:60000,api:{requireUser(){},async saveProject(args){attempts++;return {revision:2,hash:args.packedSnapshot.hash};}}});
 await sync.resume();await sync.flush();assert.equal(attempts,1);assert.equal((await store.getPreference('sync:'+project.id)).status,'Synced');assert.deepEqual((await store.get(project.id)).recovery.document,project);
 await store.setPreference('sync:'+project.id,{blocked:true,error:{code:'conflict',message:'Changed remotely'},savedLocalRevision:0});await sync.resume();await sync.flush();assert.equal(attempts,1);sync.stop();
});

test('manual sync reports upload errors and preserves local recovery',async()=>{
 const store=createRepository(new IDBFactory(),'manual-failure'),project=createProject('Existing local work');
 await store.put({id:project.id,title:project.title,recovery:{document:project}});
 const sync=createCloudSync({store,uid:'isolated',delay:60000,api:{requireUser(){},async saveProject(){throw Object.assign(new Error('The account cannot upload right now.'),{code:'functions/permission-denied'});}}});
 sync.schedule(project.id);await assert.rejects(sync.flush({throwOnError:true}),/Existing local work.*cannot upload.*Local changes remain/s);
 await sync.resume({retryFailed:true});await assert.rejects(sync.flush({throwOnError:true}),/cannot upload/);
 assert.deepEqual((await store.get(project.id)).recovery.document,project);sync.stop();
});

test('cloud discovery associates an existing portable identity without replacing newer local work or duplicating projects',async()=>{
 globalThis.indexedDB=new IDBFactory();
 const {repository:local,recordFor}=await import('../../js/plot/storage.js'),{account}=await import('../../js/forge/forge-account.js'),{cloudStore}=await import('../../js/forge/cache.js');
 const {synchronizeLibrary,boundRepository}=await import('../../js/forge/library.js');
 const project=createProject('Newer native edits'),uid='isolatedDiscovery',remoteId='distinctCloudId',store=cloudStore(uid);
 await local.put(recordFor(project));const remoteDocument={...project,title:'Older cloud content'};let uploads=0;
 const remote={id:remoteId,app:'plotforge',revision:3,updatedAt:{seconds:1,nanoseconds:0}};
 const api={requireUser(){},sdk:{where:()=>0,orderBy:()=>0},page:async()=>({items:[remote],cursor:null}),loadProject:async()=>({document:remoteDocument,plf:await encodeProject(remoteDocument,()=>{}),project:remote,manifest:{snapshot:{hash:'old'}},expandedHash:'old'}),async saveProject(){uploads++;throw Error('Must not upload a conflicting duplicate');}};
 Object.assign(account,{user:{uid},profile:{},autoSync:true,api});account.sync=createCloudSync({store,api,uid,delay:60000});
 try{
  await synchronizeLibrary();await account.sync.flush();
  assert.equal((await local.get(project.id)).title,'Newer native edits');assert.equal((await store.get(project.id)).title,'Newer native edits');assert.equal((await boundRepository().list()).length,1);
  assert.equal((await store.getPreference('sync:'+project.id)).error.code,'merge-conflict');assert.equal(await store.getPreference('remote:'+remoteId),project.id);assert.equal(uploads,0);
  const record=await store.get(project.id);await store.setPreference('sync:'+project.id,{remoteId,remoteRevision:4,savedLocalRevision:record.revision,blocked:false});
  await synchronizeLibrary();assert.equal((await store.get(project.id)).title,'Newer native edits');assert.equal((await boundRepository().list()).length,1);
 }finally{account.sync.stop();Object.assign(account,{user:null,profile:null,sync:null,api:null,autoSync:false});}
});

test('manual preference refresh recreates a stopped sync engine without changing account ownership',async()=>{
 const {account,refreshAutomaticSync}=await import('../../js/forge/forge-account.js'),{cloudStore}=await import('../../js/forge/cache.js');
 const uid='stoppedEngineOwner',store=cloudStore(uid),api={requireUser(expected){assert.equal(expected,uid);},cloudSettings:async()=>({settings:{plotForgeSync:{enabled:true,version:1}}}),sdk:{where:()=>0,orderBy:()=>0},page:async()=>({items:[],cursor:null})};
 await store.setPreference('plotforge-sync-notice-v1',true);
 const old=createCloudSync({store,api,uid,delay:60000});old.stop();Object.assign(account,{user:{uid},profile:{username:'isolated'},api,sync:old,autoSync:false,loading:false});
 try{await refreshAutomaticSync();assert.notEqual(account.sync,old);assert.equal(account.sync.stopped,false);assert.equal(account.user.uid,uid);assert.equal(account.autoSync,true);}
 finally{account.sync?.stop();Object.assign(account,{user:null,profile:null,api:null,sync:null,autoSync:false});}
});
