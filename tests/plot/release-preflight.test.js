import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {checkPackaging,checkSigningNames,signingNames} from '../../scripts/plot/release-preflight.mjs';

test('release preflight rejects missing credentials without reading secret values',()=>{
 assert.doesNotThrow(()=>checkSigningNames(signingNames.map(name=>({name}))));
 for(const absent of signingNames)assert.throws(()=>checkSigningNames(signingNames.filter(name=>name!==absent).map(name=>({name}))),/Missing GitHub signing secrets/);
});

test('release preflight protects both macOS app targets, Windows and publication gates',()=>{
 const workflow=readFileSync('.github/workflows/release.yml','utf8');checkPackaging(workflow);
 for(const target of ['aarch64-apple-darwin','x86_64-apple-darwin']){
  assert.throws(()=>checkPackaging(workflow.replace('target: '+target+'\n            bundles: app,dmg','target: '+target+'\n            bundles: dmg')),/requires both app,dmg/);
 }
 for(const gate of ['bundles: nsis','node scripts/plot/verify-dmg.mjs','--example verify_updater','needs: [draft, installers]','--notes-file "releases/$RELEASE_TAG.md"']){
  assert.throws(()=>checkPackaging(workflow.replace(gate,'removed-validation')));
 }
});
