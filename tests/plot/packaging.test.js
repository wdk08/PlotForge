import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {verifyMacPackage} from '../../scripts/plot/verify-dmg.mjs';

test('macOS package verification accepts the license and rejects mismatched updater/DMG contents',()=>{
 const root=mkdtempSync(join(tmpdir(),'plot-packaging-test-'));
 const version=JSON.parse(readFileSync('src-tauri/tauri.conf.json','utf8')).version;
 const calls=[];let corrupt=false;
 const execute=(command,args,options)=>{
  calls.push({command,args,options});
  if(command==='plutil')return args[1]==='CFBundleIdentifier'?'com.plotforge.desktop':version;
  if(command==='lipo')return 'arm64';
  if(command==='diff'&&corrupt&&args[2].includes('plotforge-dmg-'))throw Error('DMG differs');
  return '';
 };
 try{
  mkdirSync(join(root,'dmg'));mkdirSync(join(root,'macos'));
  writeFileSync(join(root,'dmg','PlotForge_1.2.3_aarch64.dmg'),'fixture');
  assert.throws(()=>verifyMacPackage(root,'aarch64-apple-darwin',{execute}),/Missing signed macOS updater/);
  writeFileSync(join(root,'macos','PlotForge.app.tar.gz'),'fixture');writeFileSync(join(root,'macos','PlotForge.app.tar.gz.sig'),'fixture');
  verifyMacPackage(root,'aarch64-apple-darwin',{execute});
  const attach=calls.find(call=>call.command==='hdiutil'&&call.args[0]==='attach');
  assert.equal(attach.options.input,'Y\n');assert.ok(attach.args.includes('-readonly'));
  assert.equal(calls.filter(call=>call.command==='diff').length,2);
  calls.length=0;corrupt=true;
  assert.throws(()=>verifyMacPackage(root,'aarch64-apple-darwin',{execute}),/DMG differs/);
  assert.ok(calls.some(call=>call.command==='hdiutil'&&call.args[0]==='detach'));
 }finally{rmSync(root,{recursive:true,force:true});}
});
