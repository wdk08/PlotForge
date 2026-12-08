import {execFileSync} from 'node:child_process';
import {mkdtempSync,readdirSync,readFileSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

export function verifyMacPackage(bundle,target,{execute=execFileSync}={}){
 const architecture={'aarch64-apple-darwin':'arm64','x86_64-apple-darwin':'x86_64'}[target];
 if(!architecture)throw new Error('Pass a supported macOS release target.');
 const config=JSON.parse(readFileSync('src-tauri/tauri.conf.json','utf8'));
 const files=readdirSync(join(bundle,'dmg')).filter(name=>name.endsWith('.dmg'));
 if(files.length!==1)throw new Error('Expected one macOS installer.');
 const app=join(bundle,'macos','PlotForge.app'),archive=app+'.tar.gz';
 if(!existsSync(archive)||!existsSync(archive+'.sig'))throw new Error('Missing signed macOS updater archive; request both app,dmg bundles.');
 const run=(command,args,options={})=>execute(command,args,{encoding:'utf8',stdio:['pipe','pipe','inherit'],...options});
 function inspect(path){
  const plist=join(path,'Contents','Info.plist');
  for(const [field,value] of [['CFBundleIdentifier',config.identifier],['CFBundleShortVersionString',config.version],['CFBundleVersion',config.version]]){
   if(run('plutil',['-extract',field,'raw','-o','-',plist]).trim()!==value)throw new Error('Incorrect macOS application '+field);
  }
  if(run('lipo',['-archs',join(path,'Contents','MacOS','plotforge')]).trim()!==architecture)throw new Error('Incorrect macOS application architecture.');
  run('codesign',['--verify','--deep','--strict',path]);
 }
 const image=join(bundle,'dmg',files[0]);
 const mount=mkdtempSync(join(tmpdir(),'plotforge-dmg-')),extracted=mkdtempSync(join(tmpdir(),'plotforge-archive-'));let attached=false;
 try{
  inspect(app);
  // Bound extraction and reject unsafe archive paths before comparing signed updater bytes to the app.
  run('python3',['-c',`import tarfile,sys,pathlib\nwith tarfile.open(sys.argv[1]) as t:\n members=t.getmembers();assert members and sum(m.size for m in members)<512*1024*1024\n assert all(pathlib.PurePosixPath(m.name).parts[0]=='PlotForge.app' and '..' not in pathlib.PurePosixPath(m.name).parts for m in members)\n t.extractall(sys.argv[2],filter='data')`,archive,extracted]);
  inspect(join(extracted,'PlotForge.app'));run('diff',['-qr',app,join(extracted,'PlotForge.app')]);
  run('hdiutil',['verify',image]);
  // ScribeForge's corrected implementation explicitly accepts the bundled GPL license in CI.
  run('hdiutil',['attach','-readonly','-nobrowse','-mountpoint',mount,image],{input:'Y\n'});attached=true;
  inspect(join(mount,'PlotForge.app'));run('diff',['-qr',app,join(mount,'PlotForge.app')]);
 }finally{
  try{if(attached)run('hdiutil',['detach',mount]);}finally{rmSync(mount,{recursive:true,force:true});rmSync(extracted,{recursive:true,force:true});}
 }
 console.log('Verified macOS identity, version, architecture, code signature, updater archive and license-bearing DMG equivalence.');
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))verifyMacPackage(process.argv[2],process.argv[3]);
