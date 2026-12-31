import assert from 'node:assert/strict';
import test from 'node:test';
import { IDBFactory } from 'fake-indexeddb';
import { mergeDocuments, same } from '../../js/forge/merge.js';
import { mergeCloudProject, rememberBaseline, resolveDeletion } from '../../js/forge/merge-project.js';
import { createCloudSync } from '../../js/forge/sync.js';
import { createRepository } from '../../js/plot/browser-store.js';
import { recordFor } from '../../js/plot/project-record.js';
import { createProject, makeElement, insertElement, id, projectMedia } from '../../js/plot/model.js';
import { makeMember, addRelationship } from '../../js/plot/family-model.js';
import { encodeProject, decodeProject } from '../../js/plot/format.js';
import { packProject } from '../../js/forge/codec.js';
const store = () => createRepository(new IDBFactory(), id());
function complex() {
 let p=createProject('Family');const tree=makeElement('family',1,2);p=insertElement(p,p.root,tree);p.characters=['Mother','Father','Child'].map(name=>({id:id(),name}));const f=p.boards[tree.boardId].family;f.members=p.characters.map(c=>makeMember(c.id));Object.assign(f,addRelationship(f,'spouse',f.members[0].id,f.members[1].id));Object.assign(f,addRelationship(f,'parent',f.members[0].id,f.members[2].id));Object.assign(f,addRelationship(f,'parent',f.members[1].id,f.members[2].id));return p;
}
async function fixture(withMedia=false) {
 const s=store();let p=complex();const asset=id(),image=new Blob(['lossless original portrait'],{type:'image/png'});await s.putAsset(asset,image);if(withMedia)p.characters[0].portrait={type:'image',asset,name:'Portrait.png',mime:'image/png'};
 let remote,revision=0,user='alice',calls=0,loads=0;
 const api={ requireUser(uid){if(user!==uid)throw Object.assign(new Error('Account changed'),{code:'paused'});},
 async get(){return {id:'remote',app:'plotforge',revision,deletedAt:remote?.deletedAt};},
 async saveProject({document,expectedRevision,packedSnapshot}){api.requireUser('alice');calls++;if(expectedRevision!==revision)throw Object.assign(new Error('Concurrent update'),{code:'functions/aborted'});remote=structuredClone(document);revision++;return {revision,hash:packedSnapshot.hash};},
 async loadProject(){loads++;api.requireUser('alice');const assets=new Map();for(const m of projectMedia(remote))if(m.asset)assets.set(m.asset,image);const document=structuredClone(remote),packed=await packProject(document,async key=>assets.get(key));return {document,assets,project:{revision},manifest:{snapshot:{hash:packed.hash}},expandedHash:packed.expandedHash};},
 async call(name,{expectedRevision}){assert.equal(name,'deleteProject');if(expectedRevision!==revision)throw Object.assign(new Error('Concurrent delete'),{code:'conflict'});remote.deletedAt=Date.now();revision++;},
 };
 const saved=await s.put(recordFor(p)),sync=createCloudSync({store:s,api,uid:'alice',delay:60000});sync.schedule(p.id);await sync.flush();
 const edit=async change=>{const record=await s.get(p.id),doc=structuredClone(record.recovery.document);change(doc);return s.put(recordFor(doc),record.revision);};
 return {s,p,saved,sync,api,edit,get remote(){return remote;},setRemote(change){change(remote);revision++;},get calls(){return calls;},get loads(){return loads;},switchUser(){user='bob';}};
}
test('stable-ID merge combines independent nested edits, additions and deletions while preserving order',()=>{
 const base={items:[{id:'a',text:'A',x:0},{id:'b',text:'B',x:0}],settings:{a:1,b:2}};
 const local={items:[{id:'a',text:'A local',x:0},{id:'b',text:'B',x:0},{id:'c',text:'C'}],settings:{a:3,b:2}};
 const cloud={items:[{id:'a',text:'A',x:20}],settings:{a:1,b:4}};
 const result=mergeDocuments(base,local,cloud);assert.equal(result.conflicts.length,0);assert.deepEqual(result.document,{items:[{id:'a',text:'A local',x:20},{id:'c',text:'C'}],settings:{a:3,b:4}});
 const ordered=mergeDocuments({items:base.items},{items:[base.items[1],base.items[0]]},{items:[...base.items,{id:'d'}]});assert.equal(ordered.conflicts.length,0);assert.equal(ordered.document.items.length,3);
});
test('same-field edits, delete/edit and incompatible ordering require explicit choices',()=>{
 const base={items:[{id:'a',text:'A'},{id:'b',text:'B'},{id:'c',text:'C'}]};
 const result=mergeDocuments(base,{items:[{id:'a',text:'Local'}]},{items:[{id:'a',text:'Cloud'},{id:'b',text:'Edited'},{id:'c',text:'C'}]});assert.equal(result.conflicts.length,2);
 const choices=Object.fromEntries(result.conflicts.map(c=>[c.key,'cloud']));assert.equal(mergeDocuments(base,{items:[{id:'a',text:'Local'}]},{items:[{id:'a',text:'Cloud'},{id:'b',text:'Edited'},{id:'c',text:'C'}]},{choices}).conflicts.length,0);
 const order=mergeDocuments(base,{items:[base.items[1],base.items[0],base.items[2]]},{items:[base.items[0],base.items[2],base.items[1]]});assert.ok(order.conflicts.some(c=>c.path.at(-1)==='$order'));
});
test('offline recovery automatically merges family changes and remapped original portraits, then stops uploading',async t=>{
 const f=await fixture(true);t.after(()=>f.sync.stop());const firstCalls=f.calls;
 await f.edit(p=>{p.characters[0].name='Offline mother';p.boards[p.root].elements[0].x=172;});
 f.setRemote(p=>{p.characters[1].name='Cloud father';p.characters[0].portrait.asset=id();});
 const offline=createCloudSync({store:f.s,api:f.api,uid:'alice',online:()=>false,delay:60000});offline.schedule(f.p.id);await offline.flush();offline.stop();assert.equal(f.calls,firstCalls);
 f.sync.schedule(f.p.id);await f.sync.flush({throwOnError:true});
 assert.equal(f.remote.characters[0].name,'Offline mother');assert.equal(f.remote.characters[1].name,'Cloud father');assert.equal(f.remote.characters[0].portrait.asset,f.p.characters[0].portrait.asset);assert.equal(f.remote.boards[f.p.root].elements[0].x,172);
 const state=await f.s.getPreference('sync:'+f.p.id);assert.equal(state.status,'Synced');assert.equal(state.blocked,false);assert.equal(await f.s.getPreference('stage:'+f.p.id,null),null);assert.equal((await f.s.list()).length,1);assert.equal((await f.s.listVersions(f.p.id)).length,2);
 const calls=f.calls;await f.sync.flush();assert.equal(f.calls,calls);
});
test('incompatible fields preserve recoveries and review choices merge compatible changes; stale reviews are refused',async t=>{
 const f=await fixture();t.after(()=>f.sync.stop());await f.edit(p=>{p.title='Local title';p.characters[0].name='Local mother';});f.setRemote(p=>{p.title='Cloud title';p.characters[1].name='Cloud father';});
 f.sync.schedule(f.p.id);await f.sync.flush();let state=await f.s.getPreference('sync:'+f.p.id);assert.equal(state.error.code,'merge-conflict');assert.equal(state.blocked,true);assert.equal((await f.s.get(f.p.id)).title,'Local title');
 const review=await f.s.getPreference('merge-review:'+f.p.id);assert.equal(review.conflicts.length,1);const choices={[review.conflicts[0].key]:'local'};
 f.setRemote(p=>{p.title='Newer cloud title';});await assert.rejects(()=>f.sync.review(f.p.id,choices),{code:'merge-conflict'});
 const latest=await f.s.getPreference('merge-review:'+f.p.id);await f.sync.review(f.p.id,{[latest.conflicts[0].key]:'cloud'});await f.sync.flush({throwOnError:true});
 assert.equal(f.remote.title,'Newer cloud title');assert.equal(f.remote.characters[0].name,'Local mother');assert.equal(f.remote.characters[1].name,'Cloud father');assert.equal((await f.s.list()).length,1);
});
test('remote-only changes update an open document under the short local-save lock',async t=>{
 const f=await fixture();t.after(()=>f.sync.stop());f.setRemote(p=>{p.title='Remote title';});let flushes=0,locked=false,applied;
 const result=await mergeCloudProject({store:f.s,api:f.api,uid:'alice',id:f.p.id,flush:async()=>{flushes++;},lock:async()=>{locked=true;return()=>{locked=false;};},apply:async(id,record)=>{assert.ok(locked);applied=record;}});
 assert.equal(result.pending,false);assert.equal(applied.title,'Remote title');assert.equal(locked,false);assert.equal(flushes,1);
});
test('new local edits during a download are preserved and automatically retried',async t=>{
 const f=await fixture();t.after(()=>f.sync.stop());await f.edit(p=>{p.characters[0].name='Local';});f.setRemote(p=>{p.characters[1].name='Remote';});const load=f.api.loadProject;let once=true;f.api.loadProject=async()=>{const restored=await load();if(once){once=false;await f.edit(p=>{p.title='Typed during download';});}return restored;};
 f.sync.schedule(f.p.id);await f.sync.flush();assert.equal((await f.s.get(f.p.id)).title,'Typed during download');await f.sync.flush({throwOnError:true});assert.equal(f.remote.title,'Typed during download');assert.equal(f.remote.characters[1].name,'Remote');
});
test('clean deletion syncs; edit/delete conflicts retain work and explicit recovery uses a new identity',async t=>{
 const f=await fixture();t.after(()=>f.sync.stop());f.setRemote(p=>{p.deletedAt=Date.now();});await mergeCloudProject({store:f.s,api:f.api,uid:'alice',id:f.p.id,remoteRoot:await f.api.get()});assert.ok((await f.s.get(f.p.id)).deletedAt);
 const g=await fixture();t.after(()=>g.sync.stop());await g.edit(p=>{p.title='Offline survivor';});g.setRemote(p=>{p.deletedAt=Date.now();});g.sync.schedule(g.p.id);await g.sync.flush();assert.equal((await g.s.getPreference('sync:'+g.p.id)).error.code,'remote-deleted');assert.equal((await g.s.get(g.p.id)).title,'Offline survivor');const recovered=await resolveDeletion({store:g.s,api:g.api,uid:'alice',id:g.p.id,action:'recover'});assert.notEqual(recovered,g.p.id);assert.equal((await g.s.get(recovered)).title,'Offline survivor (recovered)');assert.ok((await g.s.get(g.p.id)).deletedAt);
});
test('account changes discard late cloud responses before applying or uploading another owner’s work',async t=>{
 const f=await fixture();t.after(()=>f.sync.stop());await f.edit(p=>{p.title='Local';});f.setRemote(p=>{p.characters[1].name='Remote';});const load=f.api.loadProject;f.api.loadProject=async()=>{const value=await load();f.switchUser();return value;};f.sync.schedule(f.p.id);await f.sync.flush();assert.equal((await f.s.get(f.p.id)).title,'Local');assert.equal((await f.s.get(f.p.id)).recovery.document.characters[1].name,'Father');
});

test('a competing IndexedDB save at the final commit remains retryable and keeps the newer document',async t=>{
 const f=await fixture();t.after(()=>f.sync.stop());f.setRemote(p=>{p.characters[1].name='Cloud';});const put=f.s.put.bind(f.s);let once=true;
 f.s.put=async(...args)=>{if(once){once=false;await f.edit(p=>{p.title='Other tab';});}return put(...args);};
 await assert.rejects(()=>mergeCloudProject({store:f.s,api:f.api,uid:'alice',id:f.p.id}),{code:'merge-retry'});assert.equal((await f.s.get(f.p.id)).title,'Other tab');
 await mergeCloudProject({store:f.s,api:f.api,uid:'alice',id:f.p.id});assert.equal((await f.s.get(f.p.id)).recovery.document.characters[1].name,'Cloud');
});

test('a locally deleted project edited in the cloud needs review, with explicit restore and delete paths',async t=>{
 for(const action of ['restore','delete']){
  const f=await fixture();t.after(()=>f.sync.stop());const record=await f.s.get(f.p.id);await f.s.archive(f.p.id,record.revision);f.setRemote(p=>{p.title='Cloud after local deletion';});f.sync.schedule(f.p.id);await f.sync.flush();assert.equal((await f.s.getPreference('sync:'+f.p.id)).error.code,'delete-conflict');
  await resolveDeletion({store:f.s,api:f.api,uid:'alice',id:f.p.id,action});const current=await f.s.get(f.p.id);assert.equal(Boolean(current.deletedAt),action==='delete');if(action==='restore')assert.equal(current.title,'Cloud after local deletion');assert.equal((await f.s.listVersions(f.p.id)).length,2);
 }
});
