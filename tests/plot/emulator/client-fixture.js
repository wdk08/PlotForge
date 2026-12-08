import {createProject,makeElement,insertElement,id} from '../../../js/plot/model.js';
import {makePlan,activeFloor,drawRoom,makeFloorItem} from '../../../js/plot/floor-model.js';
import {makePart} from '../../../js/plot/furniture-data.js';
import {TIMELINE_DEFAULTS} from '../../../js/plot/timeline.js';
export function complex() {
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
export async function withMedia(store) {
 let project=complex();
 project.view.active=project.root;
 for(const [file,type,mime] of [['ochre.png','image','image/png'],['ochre.png','image','image/png'],['tone.wav','audio','audio/wav'],['ochre.mp4','video','video/mp4']]) {
  const asset=id(),bytes=await (await fetch('/tests/plot/fixtures/'+file)).arrayBuffer();
  await store.putAsset(asset,new Blob([bytes],{type:mime}));
  project=insertElement(project,project.root,makeElement(type,30,100,{asset,name:file,mime}));
 }
 return project;
}
