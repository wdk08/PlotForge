import assert from 'node:assert/strict';
import test from 'node:test';
import { createProject, makeElement, insertElement, validateProject, extractSelection, insertSelection, assetIds, id } from '../../js/plot/model.js';
import { makeMember, addRelationship, familyLayout, characterDetails, setCharacterPortrait } from '../../js/plot/family-model.js';
import { projectHistory } from '../../js/plot/history.js';
import { encodeProject, decodeProject, importProject } from '../../js/plot/format.js';
import { packProject, unpackProject } from '../../js/forge/codec.js';
function fixture() {
  let p = createProject('Dynasty'); const tree = makeElement('family', 0, 0); p = insertElement(p, p.root, tree);
  p.characters = ['Ada', 'Ben', 'Cass', 'Dee', 'Eve', 'Finn', 'Gia'].map(name => ({ id: id(), name }));
  const f = p.boards[tree.boardId].family; f.members = p.characters.map(c => makeMember(c.id)); const m = f.members;
  for (const [type, a, b] of [['former-spouse',0,1],['spouse',0,2],['parent',0,3],['parent',1,3],['parent',0,4],['parent',2,4],['spouse',3,5],['parent',3,6],['adoptive',5,6]]) Object.assign(f, addRelationship(f, type, m[a].id, m[b].id));
  return { p, tree, f };
}
test('complex marriages, half-siblings, adoption, unknown people and manual layout remain valid', () => {
  const {p,f}=fixture(); f.members.push(makeMember());
  assert.equal(validateProject(p),p); const layout=familyLayout(f);
  const byId=new Map(layout.nodes.map(n=>[n.id,n]));
  for(const r of f.relationships.filter(r=>['parent','adoptive'].includes(r.type))) assert.ok(byId.get(r.to).generation>byId.get(r.from).generation);
  assert.ok(layout.links.some(r=>r.type==='adoptive')); assert.ok(layout.links.some(r=>r.type==='former-spouse'&&r.union));
  f.members[0].x=13; f.members[0].y=27; assert.equal(familyLayout(f).nodes[0].x,13); assert.equal(familyLayout(f).nodes[0].y,27);
  assert.throws(()=>addRelationship(f,'parent',f.members[6].id,f.members[0].id),/ancestor/);
  assert.throws(()=>addRelationship(f,'spouse',f.members[0].id,f.members[2].id),/already/);
});
test('royal intergeneration marriages do not collapse ancestry or loop layout',()=>{
 const {p,f}=fixture(); Object.assign(f,addRelationship(f,'spouse',f.members[0].id,f.members[6].id));
 const nodes=familyLayout(f).nodes; assert.equal(nodes.length,7); assert.ok(nodes[6].generation>nodes[0].generation); validateProject(p);
});
test('shared characters and linked project card names/portraits update across trees',()=>{
 const {p,tree,f}=fixture(); const card=makeElement('canvas',0,0,{title:'Linked person'}); let next=insertElement(p,p.root,card); const portrait=makeElement('image',0,0,{asset:id(),name:'portrait.png',mime:'image/png'}); next=insertElement(next,card.boardId,portrait);
 next.characters[0].sourceId=card.id;next=setCharacterPortrait(next,next.characters[0].id,{type:'image',asset:portrait.asset,name:'new portrait.png',mime:'image/png'});assert.equal(next.boards[card.boardId].elements[0].name,'new portrait.png');assert.equal(next.characters[0].portrait,undefined); assert.equal(characterDetails(next,next.characters[0]).name,'Linked person'); assert.equal(characterDetails(next,next.characters[0]).portrait.asset,portrait.asset);
 const fragment=extractSelection(next,next.root,new Set([tree.id])); next=insertSelection(next,next.root,fragment,30,30).project;
 const trees=Object.values(next.boards).filter(b=>b.kind==='family'); assert.equal(trees.length,2); assert.equal(trees[1].family.members[0].characterId,f.members[0].characterId); assert.notEqual(trees[1].family.members[0].id,f.members[0].id); validateProject(next);
 next.boards[next.root].elements.find(e=>e.id===card.id).title='Renamed'; assert.equal(characterDetails(next,next.characters[0]).name,'Renamed');
 const destination=createProject(),transfer=insertSelection(destination,destination.root,extractSelection(next,next.root,new Set([tree.id])),0,0).project;assert.equal(characterDetails(transfer,transfer.characters[0]).name,'Renamed');assert.equal(characterDetails(transfer,transfer.characters[0]).portrait.asset,portrait.asset);validateProject(transfer);
});
test('portraits, relationships and manual positions survive native export, import, duplication and cloud codec',async()=>{
 const {p,tree,f}=fixture(); const asset=id(),blob=new Blob(['original portrait bytes'],{type:'image/png'}); p.characters[0].portrait={type:'image',asset,name:'face.png',mime:'image/png'}; f.members[1].x=123;f.members[1].y=456;
 const bytes=await encodeProject(p,async()=>blob),decoded=await decodeProject(bytes); assert.deepEqual(decoded.project,p);assert.equal(await decoded.assets.get(asset).text(),await blob.text());assert.ok(assetIds(p).has(asset));
 const localAssets=new Map(),imported=await importProject(bytes,{get:async()=>null,putAsset:async(key,value)=>localAssets.set(key,value)});assert.notEqual(imported.characters[0].portrait.asset,asset);assert.equal(await localAssets.get(imported.characters[0].portrait.asset).text(),await blob.text());
 const packed=await packProject(p,async()=>blob);const objects=new Map([[packed.hash,packed.bytes],...packed.assets.map(a=>[a.hash,a.bytes])]);const manifest={format:'plotforge-cloud-manifest',version:1,snapshot:{fileId:'snapshot',hash:packed.hash,bytes:packed.bytes.length,expandedBytes:packed.expandedBytes},assets:packed.assets.map((a,i)=>({fileId:'asset'+i,hash:a.hash,bytes:a.bytes.length,mime:a.mime}))};const restored=await unpackProject(manifest,async item=>objects.get(item.hash));assert.deepEqual(restored.project,p);
 const target=createProject(),fragment=extractSelection(p,p.root,new Set([tree.id]));const other=insertSelection(target,target.root,fragment,0,0).project;assert.notEqual(other.characters[0].id,p.characters[0].id);validateProject(other);
});
test('character changes participate in project undo and redo; older projects need no registry',()=>{
 const {p}=fixture(),history=projectHistory();history.record(p);const updated={...p,characters:p.characters.map((c,i)=>i?c:{...c,name:'New name'})};const undone=history.undo(updated);assert.equal(undone.characters[0].name,'Ada');assert.equal(history.redo(undone).characters[0].name,'New name');validateProject(createProject());
});

test('traditional layout groups spouses beside each other, siblings below their parental junction, with collision-free orthogonal routes',()=>{
 const {f}=fixture(),original=structuredClone(f),layout=familyLayout(f);
 assert.deepEqual(f,original);
 assert.equal(layout.nodes.length,f.members.length);assert.ok(layout.occurrences.length>layout.nodes.length);
 for(const [i,a]of layout.occurrences.entries())for(const b of layout.occurrences.slice(i+1))assert.ok(a.x+a.w<=b.x||b.x+b.w<=a.x||a.y+a.h<=b.y||b.y+b.h<=a.y,'overlapping people');
 for(const r of f.relationships.filter(r=>r.type.includes('spouse'))){const nodes=layout.occurrences.filter(n=>n.occurrence.startsWith('union:'+r.id+':'));assert.equal(nodes.length,2);assert.equal(nodes[0].y,nodes[1].y);const bar=layout.links.find(l=>l.id==='union:'+r.id);assert.equal(bar.segments.length,1);assert.equal(bar.segments[0].from.y,bar.segments[0].to.y);assert.equal(bar.union.y,nodes[0].y+nodes[0].h/2);}
 for(const l of layout.links)for(const {from:a,to:b}of l.segments){assert.ok(a.x===b.x||a.y===b.y,'diagonal connector');for(const n of layout.occurrences){const crosses=a.x===b.x?a.x>n.x+.01&&a.x<n.x+n.w-.01&&Math.max(a.y,b.y)>n.y+.01&&Math.min(a.y,b.y)<n.y+n.h-.01:a.y>n.y+.01&&a.y<n.y+n.h-.01&&Math.max(a.x,b.x)>n.x+.01&&Math.min(a.x,b.x)<n.x+n.w-.01;assert.equal(crosses,false,`connector ${l.id} crosses person ${n.id}`);}}
});

test('standalone contextual relatives share real parents, keep IDs and positions when linked/promoted, and need no character profiles',async()=>{
 const {addRelative,linkFamilyMember,promoteFamilyMember}=await import('../../js/plot/family-model.js');
 let p=createProject(),tree=makeElement('family',0,0);p=insertElement(p,p.root,tree);let f=p.boards[tree.boardId].family;const founder={...makeMember(),name:'Founder',x:42,y:64};f={...f,members:[founder]};
 const spouse=addRelative(f,founder.id,'spouse','Partner');f=spouse.family;const child=addRelative(f,founder.id,'child','First child',spouse.member.id);f=child.family;const sibling=addRelative(f,child.member.id,'sibling','Second child');f=sibling.family;
 assert.equal(p.characters,undefined);assert.equal(f.relationships.filter(r=>r.to===sibling.member.id&&r.type==='parent').length,2);assert.ok(f.members.every(m=>!m.characterId));
 p.boards[tree.boardId].family=f;const promoted=promoteFamilyMember(p,tree.boardId,founder.id);assert.equal(promoted.characters.length,1);assert.deepEqual(promoted.boards[tree.boardId].family.members[0],{...founder,characterId:promoted.characters[0].id});assert.deepEqual(promoteFamilyMember(promoted,tree.boardId,founder.id),promoted);
 const character={id:id(),name:'Existing character'},linked=linkFamilyMember({...promoted,characters:[...promoted.characters,character]},tree.boardId,child.member.id,character.id);assert.equal(linked.boards[tree.boardId].family.members.find(m=>m.id===child.member.id).name,'First child');validateProject(linked);
 assert.throws(()=>addRelative(f,'missing','parent','Unknown'),/Choose a family member/);
 const unknown=makeMember();const siblings=addRelative({version:1,members:[unknown],relationships:[]},unknown.id,'sibling','Unspecified sibling');assert.equal(siblings.family.relationships[0].type,'sibling');assert.equal(familyLayout(siblings.family).nodes[0].generation,familyLayout(siblings.family).nodes[1].generation);
});

test('variable templates resolve through the existing engine, rename correctly, and survive native/cloud round trips',async()=>{
 const {renameVariable,resolveText}=await import('../../js/plot/variables.js');
 let p=createProject(),tree=makeElement('family',0,0);p=insertElement(p,p.root,tree);p.variables={house:'Orchard'};p.characters=[{id:id(),name:'Lady {house}'}];p.boards[tree.boardId].family.members=[{...makeMember(),name:'Lord {house}'},makeMember(p.characters[0].id)];
 assert.equal(resolveText(p.boards[tree.boardId].family.members[0].name,p.variables),'Lord Orchard');p=renameVariable(p,'house','dynasty','Ash');assert.equal(p.characters[0].name,'Lady {dynasty}');assert.equal(p.boards[tree.boardId].family.members[0].name,'Lord {dynasty}');
 const reopened=(await decodeProject(await encodeProject(p))).project;assert.deepEqual(reopened,JSON.parse(JSON.stringify(p)));const packed=await packProject(p,()=>{}),manifest={format:'plotforge-cloud-manifest',version:1,snapshot:{fileId:'snapshot',hash:packed.hash,bytes:packed.bytes.length,expandedBytes:packed.expandedBytes},assets:[]};assert.deepEqual((await unpackProject(manifest,()=>packed.bytes)).project,JSON.parse(JSON.stringify(p)));assert.equal(resolveText(reopened.characters[0].name,reopened.variables),'Lady Ash');
});

test('five-generation families reserve descendant widths without overlapping people or routing through them',async()=>{
 const {makeFamily,addRelative}=await import('../../js/plot/family-model.js');let f=makeFamily();const founder=makeMember();f.members.push(founder);let row=[founder.id];
 for(let generation=0;generation<4;generation++){const next=[];for(const id of row){const spouse=addRelative(f,id,'spouse','Partner');f=spouse.family;for(let i=0;i<2;i++){const child=addRelative(f,id,'child','Descendant',spouse.member.id);f=child.family;next.push(child.member.id);}}row=next;}
 const second=addRelative(f,founder.id,'spouse','Second spouse');f=addRelative(second.family,founder.id,'child','Half-sibling',second.member.id).family;
 const layout=familyLayout(f);assert.equal(layout.generations.length,5);assert.equal(layout.nodes.length,48);
 for(const [i,a]of layout.occurrences.entries())for(const b of layout.occurrences.slice(i+1))assert.ok(a.x+a.w<=b.x||b.x+b.w<=a.x||a.y+a.h<=b.y||b.y+b.h<=a.y);
 for(const link of layout.links)for(const {from:a,to:b}of link.segments)for(const n of layout.occurrences){const crosses=a.x===b.x?a.x>n.x+.01&&a.x<n.x+n.w-.01&&Math.max(a.y,b.y)>n.y+.01&&Math.min(a.y,b.y)<n.y+n.h-.01:a.y>n.y+.01&&a.y<n.y+n.h-.01&&Math.max(a.x,b.x)>n.x+.01&&Math.min(a.x,b.x)<n.x+n.w-.01;assert.equal(crosses,false);}
});
