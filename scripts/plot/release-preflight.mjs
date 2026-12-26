import assert from 'node:assert/strict';
import {readFile,stat,mkdtemp,writeFile,rm} from 'node:fs/promises';
import {homedir,tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';

export const signingNames=['TAURI_SIGNING_PRIVATE_KEY','TAURI_SIGNING_PRIVATE_KEY_PASSWORD'];
export function checkPackaging(workflow){
 for(const target of ['aarch64-apple-darwin','x86_64-apple-darwin'])assert.match(workflow,new RegExp('target: '+target+'\\s+bundles: app,dmg'),target+' requires both app,dmg');
 assert.match(workflow,/target: x86_64-pc-windows-msvc\s+bundles: nsis/);
 assert.ok(workflow.includes('node scripts/plot/verify-dmg.mjs'));
 assert.ok(workflow.includes('--example verify_updater'));
 assert.match(workflow,/publish:\s+needs: \[draft, installers\]/);
 assert.ok(workflow.includes('--notes-file "releases/$RELEASE_TAG.md"'),'Use reviewed PlotForge release notes.');
}
export function checkSigningNames(secrets){
 const found=new Set(secrets.map(item=>item.name));
 const missing=signingNames.filter(name=>!found.has(name));
 assert.equal(missing.length,0,'Missing GitHub signing secrets: '+missing.join(', '));
}
async function localSigningProof(config,directory){
 // Never pass a password/key value on argv or forward child output/errors.
 const scratch=await mkdtemp(join(tmpdir(),'plotforge-signing-proof-'));
 try{
  for(const name of ['plotforge.key','plotforge-password.txt'])assert.equal((await stat(join(directory,name))).mode&0o077,0,'Signing credentials need owner-only permissions.');
  const file=join(scratch,'proof.bin'),temporaryConfig=join(scratch,'config.json');
  await writeFile(file,'PlotForge dedicated-key release preflight. Not an installer.\n');
  await writeFile(temporaryConfig,JSON.stringify({...config,version:config.version}));
  const environment={...process.env,TAURI_SIGNING_PRIVATE_KEY_PATH:join(directory,'plotforge.key'),TAURI_SIGNING_PRIVATE_KEY_PASSWORD:(await readFile(join(directory,'plotforge-password.txt'),'utf8')).replace(/\r?\n$/,'')};
  delete environment.TAURI_SIGNING_PRIVATE_KEY;
  try{
   execFileSync(process.execPath,['node_modules/@tauri-apps/cli/tauri.js','signer','sign','--app-version',config.version,file],{env:environment,stdio:'pipe',timeout:60000});
  }catch{throw new Error('Local signing failed. Check the dedicated key/password files; credential values and signer output were withheld.');}
  // The verifier needs no secret-bearing environment and cannot download/install.
  try{
   execFileSync('cargo',['run','--offline','--locked','--manifest-path','src-tauri/Cargo.toml','--example','verify_updater','--',temporaryConfig,scratch],{stdio:'pipe',timeout:180000});
  }catch{throw new Error('Official updater proof failed. Check local Cargo dependencies and key/version configuration; no credential output was forwarded.');}
  console.log('Dedicated PlotForge key/password signed a '+config.version+' test payload; the official updater verified the embedded public key and signed version.');
 }finally{await rm(scratch,{recursive:true,force:true});}
}
export async function releasePreflight(args=process.argv.slice(2)){
 assert.ok(args.every(arg=>['--github','--local-sign'].includes(arg)),'Use --github and/or --local-sign only.');
 await import('./release-config.mjs');
 const config=JSON.parse(await readFile('src-tauri/tauri.conf.json','utf8'));
 checkPackaging(await readFile('.github/workflows/release.yml','utf8'));
 for(const path of ['CHANGELOG.md',`releases/v${config.version}.md`])assert.ok((await readFile(path,'utf8')).includes(config.version),'Missing current release notes: '+path);
 const directory=join(homedir(),'Library/Application Support/PlotForge/Release Signing');
 let publicKey;
 try{publicKey=(await readFile(join(directory,'plotforge.key.pub'),'utf8')).trim();}catch(error){if(error.code!=='ENOENT')throw error;}
 if(publicKey){assert.equal(publicKey,config.plugins.updater.pubkey.trim(),'Stored PlotForge public key differs from the application. Do not rotate the released trust key.');console.log('Stored dedicated PlotForge public key matches the application.');}
 if(args.includes('--github')){
  let secrets;
  try{secrets=JSON.parse(execFileSync('gh',['secret','list','--repo','wdk08/PlotForge','--json','name'],{encoding:'utf8',stdio:['ignore','pipe','pipe']}));}
  catch{throw new Error('Cannot inspect GitHub secret names. Authenticate gh with PlotForge repository access; no secret values are retrieved.');}
  checkSigningNames(secrets);console.log('Both GitHub updater secret names are configured. GitHub does not return their values.');
 }
 if(args.includes('--local-sign')){assert.ok(publicKey,'The existing dedicated PlotForge .pub file is required for local signing proof.');await localSigningProof(config,directory);}
 console.log('Release preparation passed: corrected macOS packaging, Windows support, reviewed release notes and all-platform publication gates. Source version: '+config.version+'.');
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))releasePreflight().catch(error=>{console.error(error.message);process.exitCode=1;});
