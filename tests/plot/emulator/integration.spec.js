import {test,expect} from '@playwright/test';
import {createRequire} from 'node:module';
const require=createRequire(new URL('../../../../backend/functions/package.json',import.meta.url));
Object.assign(process.env,{FIRESTORE_EMULATOR_HOST:'127.0.0.1:14080',FIREBASE_AUTH_EMULATOR_HOST:'127.0.0.1:15099',GCLOUD_PROJECT:'demo-forgestudios',STORAGE_EMULATOR_HOST:'http://127.0.0.1:15199'});
const {initializeApp}=require('firebase-admin/app'),{getFirestore}=require('firebase-admin/firestore');
const adminApp=initializeApp({projectId:'demo-forgestudios'},'plotforge-integration'),db=getFirestore(adminApp);
const password='Local-test-only-42!';
async function register(page){
 const name='plot'+crypto.randomUUID().replaceAll('-','').slice(0,12);
 await page.locator('.forge-account summary').click();
 await page.getByRole('button',{name:'Sign in / Create account',exact:true}).click();
 const modal=page.getByRole('dialog',{name:'ForgeStudios account',exact:true});
 await modal.getByRole('button',{name:'Create account',exact:true}).click();
 await modal.getByLabel('Email',{exact:true}).fill(name+'@example.test');
 await modal.getByLabel('Password',{exact:true}).fill(password);
 await modal.getByLabel('Confirm Password',{exact:true}).fill(password);
 await modal.getByLabel('Username',{exact:true}).fill(name);
 await modal.getByRole('button',{name:'Create account',exact:true}).click();
 await expect(modal).toHaveCount(0);
 await expect(page.getByRole('dialog',{name:'Automatic Cloud Sync',exact:true})).toBeVisible();
 const uid=await page.evaluate(async()=>{const {account,waitForAccount}=await import('/js/forge/forge-account.js');await waitForAccount();return account.user.uid;});
 return {uid,email:name+'@example.test'};
}
async function consent(page){
 await page.getByRole('dialog',{name:'Automatic Cloud Sync',exact:true}).getByRole('button',{name:'Continue',exact:true}).click();
 await expect.poll(()=>page.evaluate(async()=> (await import('/js/forge/forge-account.js')).account.autoSync)).toBe(true);
}
async function signIn(page,email){
 await page.evaluate(async email=>{const {account,waitForAccount}=await import('/js/forge/forge-account.js');await waitForAccount();await account.api.sdk.signInWithEmailAndPassword(account.api.auth,email,'Local-test-only-42!');},email);
 await expect(page.getByRole('dialog',{name:'Automatic Cloud Sync',exact:true})).toBeVisible();await consent(page);
}
async function state(page,id){return page.evaluate(async id=>{const {account}=await import('/js/forge/forge-account.js'),{cloudStore}=await import('/js/forge/cache.js');return cloudStore(account.user.uid).getPreference('sync:'+id,{});},id);}
async function flush(page){await page.evaluate(async()=>{const {account}=await import('/js/forge/forge-account.js');await account.sync.flush();});}

test.beforeAll(async()=>{await db.doc('config/client').set({cloudSyncEnabled:true,uploadsEnabled:true,publishingEnabled:true,socialEnabled:true});});
test.beforeEach(async({context,page})=>{
 await context.route('**/*',route=>{const url=new URL(route.request().url());return url.protocol==='blob:'||(['localhost','127.0.0.1'].includes(url.hostname)||url.hostname==='apis.google.com'&&route.request().resourceType()==='script')?route.continue():route.abort();});
 await page.goto('/');await expect(page.locator('#new-project')).toBeEnabled();
});

test('real account, lossless managed PLF, offline editor, reconnection, conflicts, tombstones and account isolation',async({page,browser,context})=>{
 const owner=await register(page);
 expect((await db.doc('users/'+owner.uid).get()).get('settings.plotForgeSync')).toEqual({enabled:true,version:1});
 expect((await db.collection('projects').where('ownerUid','==',owner.uid).get()).size).toBe(0);
 await consent(page);
 const id=await page.evaluate(async()=>{
  const {withMedia}=await import('/tests/plot/emulator/client-fixture.js'),{boundRepository}=await import('/js/forge/library.js'),{recordFor}=await import('/js/plot/storage.js');
  const store=boundRepository(),document=await withMedia(store);await store.put(recordFor(document));window.original=document;return document.id;
 });
 await flush(page);
 await expect.poll(async()=> (await state(page,id)).status).toBe('Synced');
 const initial=await state(page,id);expect(initial.remoteId).not.toBe(id);
 expect(await page.evaluate(async({id,remoteId})=>{
  const {account}=await import('/js/forge/forge-account.js'),{boundRepository}=await import('/js/forge/library.js'),{encodeProject}=await import('/js/plot/format.js');
  const native=await encodeProject((await boundRepository().get(id)).recovery.document,boundRepository().getAsset),loaded=await account.api.loadProject(account.user.uid,remoteId);
  const a=new Uint8Array(await native.arrayBuffer()),b=new Uint8Array(await loaded.plf.arrayBuffer());
  return {sameProject:JSON.stringify(loaded.document)===JSON.stringify(window.original),sameBytes:a.length===b.length&&a.every((n,i)=>n===b[i]),assets:loaded.manifest.assets.length};
 },{id,remoteId:initial.remoteId})).toEqual({sameProject:true,sameBytes:true,assets:3});
 // Actual editor autosave while network is absent, including reopening from IndexedDB.
 await page.goto('/editor.html?id='+id);await expect(page.locator('#save-state')).toHaveText('Saved');
 await context.setOffline(true);await page.locator('#document-title').fill('Edited offline — exact 🧭');await page.locator('#document-title').press('Tab');
 await expect(page.locator('#save-state')).toHaveText('Saved');
 expect(await page.evaluate(async id=>{const {boundRepository}=await import('/js/forge/library.js');return (await boundRepository().get(id)).title;},id)).toBe('Edited offline — exact 🧭');
 await context.setOffline(false);
 await expect.poll(async()=> (await db.doc('projects/'+initial.remoteId).get()).get('title')).toBe('Edited offline — exact 🧭');
 // A second browser device downloads the actual managed snapshot into its own cache.
 const otherContext=await browser.newContext();const other=await otherContext.newPage();
 await other.goto('/');await signIn(other,owner.email);
 await expect.poll(async()=>other.evaluate(async()=>{const {boundRepository}=await import('/js/forge/library.js');return (await boundRepository().list()).length;})).toBe(1);
 await other.evaluate(async()=>{const {account}=await import('/js/forge/forge-account.js');account.autoSync=false;});
 // Both clients edit; first commits, then stale second client attempts its revision.
 await other.evaluate(async()=>{const {boundRepository}=await import('/js/forge/library.js'),{recordFor}=await import('/js/plot/storage.js');const store=boundRepository(),row=(await store.list())[0],record=await store.get(row.id);await store.put(recordFor({...record.recovery.document,title:'Second device local edits'}),record.revision);});
 await page.locator('#document-title').fill('First device wins remote revision');await page.locator('#document-title').press('Tab');await expect(page.locator('#save-state')).toHaveText('Saved');await flush(page);
 await other.evaluate(async()=>{const {account}=await import('/js/forge/forge-account.js');account.autoSync=true;await account.sync.flush();});
 await expect.poll(async()=> (await state(other,id)).status).toBe('Conflict detected');
 const recovery=await other.evaluate(async id=>{
  const {account}=await import('/js/forge/forge-account.js'),{cloudStore}=await import('/js/forge/cache.js'),{resolveConflict}=await import('/js/forge/recovery.js');const store=cloudStore(account.user.uid);
  const result=await resolveConflict({store,api:account.api,uid:account.user.uid,id});
  return {...result,localTitle:(await store.get(result.recoveryId)).title,remoteTitle:(await store.get(id)).title};
 },id);
 expect(recovery.remoteLoaded).toBe(true);expect(recovery.localTitle).toContain('Second device local edits');expect(recovery.remoteTitle).toBe('First device wins remote revision');
 // Deletion propagates to a clean unopened local copy; stale local data is not resurrected.
 await page.goto('/');await expect(page.locator('#new-project')).toBeEnabled();await page.evaluate(async id=>{const {boundRepository}=await import('/js/forge/library.js'),store=boundRepository(),row=await store.get(id);await store.archive(id,row.revision);},id);await flush(page);
 expect((await db.doc('projects/'+initial.remoteId).get()).get('deletedAt')).toBeTruthy();
 await other.evaluate(async()=>{const {synchronizeLibrary}=await import('/js/forge/library.js');await synchronizeLibrary();});
 expect(await other.evaluate(async id=>{const {boundRepository}=await import('/js/forge/library.js');return !!(await boundRepository().get(id)).deletedAt;},id)).toBe(true);
 await otherContext.close();
 // Sign out and register a different account in the same browser; prior private media/projects remain isolated.
 await page.locator('.forge-account summary').click();await page.getByRole('button',{name:'Sign out',exact:true}).click();
 await page.getByRole('dialog',{name:'Sign out?'}).getByRole('button',{name:'Sign out'}).click();
 await expect.poll(()=>page.evaluate(async()=> (await import('/js/forge/forge-account.js')).account.user?.uid??null)).toBe(null);
 const second=await register(page);await consent(page);expect(second.uid).not.toBe(owner.uid);
 expect(await page.evaluate(async()=>{const {boundRepository}=await import('/js/forge/library.js');return (await boundRepository().list()).length;})).toBe(0);
 expect(await page.evaluate(async remoteId=>{const {account}=await import('/js/forge/forge-account.js');try{await account.api.loadProject(account.user.uid,remoteId);return false;}catch{return true;}},initial.remoteId)).toBe(true);
});

test('actual exporter publishes an independent private PDF, grants readers, and updates only explicitly',async({page})=>{
 const owner=await register(page);await consent(page);
 const result=await page.evaluate(async()=>{
  const {account}=await import('/js/forge/forge-account.js'),{cloudStore}=await import('/js/forge/cache.js'),{withMedia}=await import('/tests/plot/emulator/client-fixture.js'),{publishSnapshot}=await import('/js/forge/forge-publish.js');
  const store=cloudStore(account.user.uid),document=await withMedia(store);
  const fields={title:'Published floor and story board',description:'Emulator publication',visibility:'private',genre:'Fantasy',tags:['floor-plan'],contentWarnings:'Fictional peril',permissions:{downloads:true,comments:true,ratings:true}};
  const first=await publishSnapshot({api:account.api,uid:account.user.uid,store,document,fields});
  document.title='Private source edit';const before=await account.api.get('publications/'+first.id);
  const second=await publishSnapshot({api:account.api,uid:account.user.uid,store,document,fields:{...fields,title:'Explicit PDF update'},association:first});
  const publication=await account.api.get('publications/'+first.id);
  return {first,second,before:before.revision,publication};
 });
 expect(result.before).toBe(result.first.revision);expect(result.second.id).toBe(result.first.id);expect(result.second.revision).toBe(result.first.revision+1);
 const publication=(await db.doc('publications/'+result.first.id).get()).data();
 expect(publication.category).toBe('plotBoard');expect(publication.projectId).toBeUndefined();expect(publication.ownerUid).toBe(owner.uid);expect(publication.title).toBe('Explicit PDF update');
 const readerName='reader'+crypto.randomUUID().replaceAll('-','').slice(0,12);
 const {getAuth}=require('firebase-admin/auth');const reader=await getAuth(adminApp).createUser({email:readerName+'@example.test',password});
 const readerContext=await page.context().browser().newContext(),readerPage=await readerContext.newPage();await readerPage.goto('/');
 await readerPage.evaluate(async({email,username})=>{const {account,waitForAccount,refreshAccount}=await import('/js/forge/forge-account.js');await waitForAccount();await account.api.sdk.signInWithEmailAndPassword(account.api.auth,email,'Local-test-only-42!');await account.api.call('completeAccountSetup',{username,displayName:'Authorized reader'});await refreshAccount();},{email:reader.email,username:readerName});
 const download=()=>readerPage.evaluate(async id=>{const {account}=await import('/js/forge/forge-account.js');try{const publication=await account.api.get('publications/'+id);if(!publication)return {ok:false};const pdf=await account.api.managed(publication.pdfFileId);return {ok:true,header:await pdf.slice(0,5).text()};}catch{return {ok:false};}},result.first.id);
 expect((await download()).ok).toBe(false);
 await page.evaluate(async({id,readerUid})=>{const {account}=await import('/js/forge/forge-account.js');await account.api.call('publishing',{action:'grant',publicationId:id,readerUid});},{id:result.first.id,readerUid:reader.uid});
 expect(await download()).toEqual({ok:true,header:'%PDF-'});
 await page.evaluate(async({id,readerUid})=>{const {account}=await import('/js/forge/forge-account.js');await account.api.call('publishing',{action:'revoke',publicationId:id,readerUid});},{id:result.first.id,readerUid:reader.uid});
 expect((await download()).ok).toBe(false);await readerContext.close();
});


test('Google emulator popup authenticates and completes ForgeStudios onboarding',async({page})=>{
 await page.locator('.forge-account summary').click();await page.getByRole('button',{name:'Sign in / Create account',exact:true}).click();
 const popupPromise=page.waitForEvent('popup');await page.getByRole('button',{name:'Continue with Google',exact:true}).click();const popup=await popupPromise;
 await popup.getByRole('button',{name:'Add new account',exact:true}).click();
 const name='google'+crypto.randomUUID().replaceAll('-','').slice(0,10);
 await popup.locator('#email-input').fill(name+'@example.test');await popup.locator('#display-name-input').fill('Google emulator writer');
 await popup.locator('#sign-in').click();await popup.waitForEvent('close');
 const modal=page.getByRole('dialog',{name:'ForgeStudios account',exact:true});
 await modal.getByLabel('Username',{exact:true}).fill(name);await modal.getByRole('button',{name:'Complete account setup',exact:true}).click();
 await expect(modal).toHaveCount(0);await consent(page);
 expect(await page.evaluate(async()=>{const {account}=await import('/js/forge/forge-account.js');return {provider:account.user.providerData[0].providerId,profile:account.profile.username,sync:account.autoSync};})).toEqual({provider:'google.com',profile:name,sync:true});
});

test('deletion after an interrupted first commit removes the partially created cloud root',async({page})=>{
 await register(page);await consent(page);
 await page.route('**/commitCompressedProject',route=>route.abort());
 const id=await page.evaluate(async()=>{
  const {complex}=await import('/tests/plot/emulator/client-fixture.js'),{boundRepository}=await import('/js/forge/library.js'),{recordFor}=await import('/js/plot/storage.js');
  const project=complex();await boundRepository().put(recordFor(project));return project.id;
 });
 await flush(page);const pending=await state(page,id);
 expect(pending.remoteRevision).toBeUndefined();expect((await db.doc('projects/'+pending.remoteId).get()).get('revision')).toBe(1);
 await page.unroute('**/commitCompressedProject');
 await page.evaluate(async id=>{const {boundRepository}=await import('/js/forge/library.js'),{account}=await import('/js/forge/forge-account.js'),store=boundRepository(),row=await store.get(id);await store.archive(id,row.revision);await account.sync.retry(id);},id);
 await flush(page);
 expect((await db.doc('projects/'+pending.remoteId).get()).get('deletedAt')).toBeTruthy();
 expect((await state(page,id)).deleted).toBe(true);
});
