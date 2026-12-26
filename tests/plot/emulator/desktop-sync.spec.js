import {test,expect} from '@playwright/test';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {createProject,makeElement,insertElement,id} from '../../../js/plot/model.js';
import {recordFor} from '../../../js/plot/storage.js';
const require=createRequire(new URL('../../../../backend/functions/package.json',import.meta.url));
Object.assign(process.env,{FIRESTORE_EMULATOR_HOST:'127.0.0.1:14080',FIREBASE_AUTH_EMULATOR_HOST:'127.0.0.1:15099',GCLOUD_PROJECT:'demo-forgestudios',STORAGE_EMULATOR_HOST:'http://127.0.0.1:15199'});
const {initializeApp}=require('firebase-admin/app'),{getFirestore}=require('firebase-admin/firestore');
const db=getFirestore(initializeApp({projectId:'demo-forgestudios'},'plotforge-desktop-bugs'));
const config=JSON.parse(await readFile(new URL('../../../src-tauri/tauri.local.conf.json',import.meta.url),'utf8'));
const image=await readFile(new URL('../fixtures/ochre.png',import.meta.url));
const nativeCsp=config.app.security.devCsp.replaceAll(':9099',':15099').replaceAll(':8080',':14080').replaceAll(':5001',':11001').replaceAll(':9199',':15199').replaceAll(':4173',':4177');
test.beforeAll(async()=>{await db.doc('config/client').set({cloudSyncEnabled:true,uploadsEnabled:true,publishingEnabled:true});});

test('desktop CSP/native storage path authenticates and automatically/manual synchronizes an existing local project',async({context,page})=>{
 page.on('console',message=>{if(message.type()==='error')console.log('Isolated browser error:',message.text());});
 page.on('requestfailed',request=>{const url=new URL(request.url());console.log('Isolated request failed:',url.origin+url.pathname,request.failure()?.errorText);});
 const p=createProject('Existing native project'),asset=id();let project=insertElement(p,p.root,makeElement('image',0,0,{asset,name:'Original PNG',mime:'image/png'}));
 project=insertElement(project,project.root,makeElement('note',200,0,{html:'<b>Preserve native formatting</b> 🧭'}));const original={...recordFor(project),revision:1};
 // This isolated bridge exercises the real nativeRepository adapter, not any installed application directory.
 await page.addInitScript(({record,asset,bytes})=>{
  const key='isolated-native-fixture',initial={records:{[record.id]:record},assets:{[asset]:bytes},preferences:{},versions:[]};
  if(!localStorage.getItem(key))localStorage.setItem(key,JSON.stringify(initial));
  window.__nativeFixture=()=>JSON.parse(localStorage.getItem(key));
  window.__TAURI__={event:{listen:async()=>()=>{}},core:{invoke:async(command,args={})=>{
   if(command==='plot_update_info')return {enabled:false,version:'2.0.0',platform:'macos'};
   const data=window.__nativeFixture(),body=args.body??{};let result=null;
   if(command==='plot_asset_chunk')return new Uint8Array(data.assets[args.id].slice(args.offset,args.offset+args.length)).buffer;
   if(command!=='plot_storage')return null;
   if(args.action==='list')return Object.values(data.records).filter(r=>!r.deletedAt).map(({recovery,...r})=>r);
   if(args.action==='get')return data.records[body.id]??null;
   if(args.action==='getPreference')return data.preferences[body.key]??null;
   if(args.action==='setPreference')data.preferences[body.key]=body.value;
   if(args.action==='assetSize')return data.assets[body.id]?.length??null;
   if(args.action==='put'){
    const before=data.records[body.record.id];if((before?.revision??null)!==body.revision)throw {name:'StorageConflictError',message:'Fixture revision changed'};
    result={...body.record,revision:(before?.revision??0)+1};data.records[result.id]=result;
   }
   if(args.action==='listVersions')return data.versions.filter(v=>v.projectId===body.id);
   if(args.action==='addVersion')data.versions.push(body.version);
   localStorage.setItem(key,JSON.stringify(data));return result;
  }}};
 },{record:original,asset,bytes:[...image]});
 await context.route('**/*',async route=>{
  const request=route.request(),url=new URL(request.url());if(!['127.0.0.1','localhost'].includes(url.hostname)&&url.protocol!=='blob:')return route.abort();
  return route.continue();
 });
 // Retain the actual loopback HTTP response classification. Installing this
 // policy before account interaction exercises workers/connect-src without
 // Chromium treating a route.fulfill document as a public-network origin.
 await page.addInitScript(policy=>document.addEventListener('DOMContentLoaded',()=>{const meta=document.createElement('meta');meta.httpEquiv='Content-Security-Policy';meta.content=policy;document.head.append(meta);},{once:true}),nativeCsp);
 await page.goto('/');await expect(page.getByRole('button',{name:'Open Existing native project',exact:true})).toBeVisible();
 await page.locator('.forge-account summary').click();await page.getByRole('button',{name:'Sign in / Create account',exact:true}).click();const modal=page.getByRole('dialog',{name:'ForgeStudios account',exact:true}),name='native'+crypto.randomUUID().replaceAll('-','').slice(0,10);
 await modal.getByRole('button',{name:'Create account',exact:true}).click();await modal.getByLabel('Email',{exact:true}).fill(name+'@example.test');await modal.getByLabel('Password',{exact:true}).fill('Isolated-emulator-only-42!');await modal.getByLabel('Confirm Password',{exact:true}).fill('Isolated-emulator-only-42!');await modal.getByLabel('Username',{exact:true}).fill(name);await modal.getByRole('button',{name:'Create account',exact:true}).click();await expect(modal).toHaveCount(0);await page.getByRole('dialog',{name:'Automatic Cloud Sync',exact:true}).getByRole('button',{name:'Continue',exact:true}).click();
 await expect(page.getByRole('button',{name:'Cloud synchronization: Synced',exact:true})).toBeVisible({timeout:30000});
 const initial=await page.evaluate(async id=>{const {account}=await import('/js/forge/forge-account.js'),{cloudStore}=await import('/js/forge/cache.js');const state=await cloudStore(account.user.uid).getPreference('sync:'+id);const loaded=await account.api.loadProject(account.user.uid,state.remoteId);return {uid:account.user.uid,state,document:loaded.document,media:[...new Uint8Array(await loaded.assets.get(Object.values(loaded.document.boards).flatMap(b=>b.elements).find(e=>e.asset).asset).arrayBuffer())]};},project.id);
 expect(initial.document).toEqual(project);expect(initial.media).toEqual([...image]);expect((await db.collection('projects').where('ownerUid','==',initial.uid).get()).size).toBe(1);expect(await page.evaluate(id=>window.__nativeFixture().records[id],project.id)).toEqual(original);
 await page.evaluate(async id=>{
  const {account}=await import('/js/forge/forge-account.js'),{boundRepository}=await import('/js/forge/library.js'),{recordFor}=await import('/js/plot/storage.js');window.realSaveProject=account.api.saveProject;account.api.saveProject=async()=>{throw Object.assign(Error('Isolated upload unavailable'),{code:'functions/permission-denied'});};const store=boundRepository(),record=await store.get(id);await store.put(recordFor({...record.recovery.document,title:'Preserved manual edits'}),record.revision);await account.sync.flush();
 },project.id);
 const synchronize=async()=>{await page.locator('.forge-account summary').click();await page.getByRole('button',{name:'Synchronize projects',exact:true}).click();};
 await synchronize();const status=page.getByRole('dialog',{name:'Cloud synchronization',exact:true});await expect(status.getByRole('status')).toContainText('Isolated upload unavailable');await expect(status.getByRole('status')).toContainText('Local changes remain');await status.getByRole('button',{name:'Close',exact:true}).click();
 expect(await page.evaluate(async id=>{const {boundRepository}=await import('/js/forge/library.js');return (await boundRepository().get(id)).title;},project.id)).toBe('Preserved manual edits');
 await page.evaluate(async()=>{const {account}=await import('/js/forge/forge-account.js');account.api.saveProject=window.realSaveProject;});await synchronize();await expect(page.getByRole('dialog',{name:'Cloud synchronization',exact:true}).getByRole('status')).toContainText('Synchronization finished');
 const root=await db.doc('projects/'+initial.state.remoteId).get();expect(root.get('title')).toBe('Preserved manual edits');expect(root.get('revision')).toBeGreaterThan(initial.state.remoteRevision);expect((await db.collection('projects').where('ownerUid','==',initial.uid).get()).size).toBe(1);expect(await page.evaluate(id=>window.__nativeFixture().records[id],project.id)).toEqual(original);
});
