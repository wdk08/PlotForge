import {test,expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';
const csp=JSON.parse(await readFile(new URL('../../../src-tauri/tauri.conf.json',import.meta.url),'utf8')).app.security.csp;

test('desktop CSP allows lossless compression and explains blocked workers',async({page})=>{
 for(const blocked of [true,false]){
  await page.route('**/__codec.html',route=>route.fulfill({contentType:'text/html',headers:{'Content-Security-Policy':blocked?csp.replace(" worker-src 'self' blob:;",''):csp},body:'<!doctype html><title>Isolated codec fixture</title>'}));
  await page.goto('/__codec.html');
  const result=await page.evaluate(async()=>{
   const {packProject,unpackProject}=await import('/js/forge/codec.js'),{createProject}=await import('/js/plot/model.js');
   const project=createProject('Untouched local recovery');try{
    const packed=await packProject(project,()=>{}),manifest={format:'plotforge-cloud-manifest',version:1,snapshot:{fileId:'test',hash:packed.hash,bytes:packed.bytes.length,expandedBytes:packed.expandedBytes},assets:[]};
    const restored=await unpackProject(manifest,()=>packed.bytes);return {ok:true,same:JSON.stringify(restored.project)===JSON.stringify(project)};
   }catch(error){return {ok:false,code:error.code,message:error.message};}
  });
  if(blocked){expect(result.code).toBe('compression-worker-blocked');expect(result.message).toContain('local project is preserved');}else expect(result).toEqual({ok:true,same:true});
  await page.unroute('**/__codec.html');
 }
});

test('furniture places once, Escape/Select/right-click cancel safely, and walls stay connected',async({page})=>{
 await page.goto('/');await page.locator('#new-project').click();await expect(page.locator('#save-state')).toHaveText('Saved');
 await page.locator('[data-insert=map]').press('Enter');await page.getByRole('button',{name:'Floor Plan',exact:true}).click();await page.locator('[data-type=map]').dblclick();
 const scene=page.locator('#floor-scene'),canvas=page.locator('#plot-canvas'),furniture=scene.locator('[data-plan-type=furniture]');
 const click=async(x,y)=>{const box=await scene.boundingBox();await page.mouse.click(box.x+x,box.y+y);};
 const pick=async()=>{await page.locator('[data-floor-tool=furniture]').click();if(await page.getByRole('button',{name:/Bedroom/}).isVisible())await page.getByRole('button',{name:/Bedroom/}).click();await page.getByRole('button',{name:/Twin bed/}).first().click();};
 await pick();await click(150,180);await expect(furniture).toHaveCount(1);await expect(page.locator('[data-floor-tool=select]')).toHaveAttribute('aria-pressed','true');
 await click(500,400);await expect(furniture).toHaveCount(1);
 await pick();await page.locator('#furniture-search').focus();await page.keyboard.press('Escape');await click(500,400);await expect(furniture).toHaveCount(1);
 await pick();await page.locator('[data-floor-tool=select]').click();await click(500,400);await expect(furniture).toHaveCount(1);
 await pick();await canvas.click({button:'right'});await click(500,400);await expect(furniture).toHaveCount(1);
 await pick();await page.evaluate(()=>window.addEventListener('pointerdown',event=>{window.cancelledFloorPointer=event.pointerId;},{once:true,capture:true}));
 const cancelled=await canvas.boundingBox();await page.mouse.move(cancelled.x+400,cancelled.y+250);await page.mouse.down();const pointer=await page.evaluate(()=>window.cancelledFloorPointer);expect(typeof pointer).toBe('number');await canvas.dispatchEvent('pointercancel',{pointerId:pointer,isPrimary:true});await page.mouse.up();await expect(furniture).toHaveCount(1);await page.keyboard.press('Escape');
 await pick();await click(500,400);await expect(furniture).toHaveCount(2);
 await canvas.focus();await page.keyboard.press('ControlOrMeta+z');await expect(furniture).toHaveCount(1);await page.keyboard.press('ControlOrMeta+Shift+z');await expect(furniture).toHaveCount(2);
 await page.locator('[data-floor-tool=wall]').click();await click(120,80);await click(420,80);await click(420,310);await expect(scene.locator('[data-plan-type=wall]')).toHaveCount(2);await expect(page.locator('[data-floor-tool=wall]')).toHaveAttribute('aria-pressed','true');
 await page.keyboard.press('Escape');await click(600,200);await expect(scene.locator('[data-plan-type=wall]')).toHaveCount(2);await expect(page.locator('[data-floor-tool=select]')).toHaveAttribute('aria-pressed','true');
 await page.locator('[data-floor-tool=room]').click();const box=await scene.boundingBox();await page.mouse.move(box.x+40,box.y+40);await page.mouse.down();await page.mouse.move(box.x+180,box.y+160);await page.keyboard.press('Escape');await page.mouse.up();await expect(scene.locator('[data-plan-type=room]')).toHaveCount(0);
 await expect(page.locator('#save-state')).toHaveText('Saved');await page.reload();await expect(scene.locator('[data-plan-type=furniture]')).toHaveCount(2);
});

test('timeline dragging preserves dates and anchor constraints across zoom, resize, scale and reopen',async({page})=>{
 await page.goto('/');
 const ids=await page.evaluate(async()=>{
  const {createProject,makeElement,insertElement}=await import('/js/plot/model.js'),{createRecord}=await import('/js/plot/storage.js');
  let project=createProject('Isolated timeline offsets');const timeline=makeElement('timeline',0,0);project=insertElement(project,project.root,timeline);
  const event=makeElement('event',0,0,{title:'Horizontal anchor',date:'2026-12-25',time:'12:00',w:240,h:150});project=insertElement(project,timeline.boardId,event);
  project.view.active=timeline.boardId;project.boards[timeline.boardId].timeline={...(await import('/js/plot/timeline.js')).TIMELINE_DEFAULTS,scale:7680};await createRecord(project);return {project:project.id,event:event.id,board:timeline.boardId};
 });
 await page.goto('/editor.html?id='+ids.project);await expect(page.locator('#save-state')).toHaveText('Saved');
 const card=page.locator(`[data-element="${ids.event}"]`),title=card.locator('.element-title');
 const data=()=>page.evaluate(async ids=>{const {repository}=await import('/js/plot/storage.js'),{presentBoard}=await import('/js/plot/planning.js');const record=await repository.get(ids.project),board=record.recovery.document.boards[ids.board];return {raw:board.elements.find(item=>item.id===ids.event),shown:presentBoard(board).elements.find(item=>item.id===ids.event)};},ids);
 const check=async()=>{await page.keyboard.press('ControlOrMeta+s');await expect(page.locator('#save-state')).toHaveText('Saved');const result=await data();expect(result.raw.date).toBe('2026-12-25');expect(result.raw.time).toBe('12:00');expect(result.shown.x).toBeLessThanOrEqual(result.shown.axisX);expect(result.shown.x+result.shown.w).toBeGreaterThanOrEqual(result.shown.axisX);return result;};
 const drag=async(dx,dy)=>{const box=await title.boundingBox();await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();await page.mouse.move(box.x+box.width/2+dx,box.y+box.height/2+dy,{steps:8});await page.mouse.up();};
 await page.locator('#fit').click();const start=await check();await drag(70,35);let result=await check();expect(result.raw.timelineXOffset).toBeGreaterThan(0);expect(result.shown.y).toBeGreaterThan(start.shown.y);
 for(const zoom of ['#zoom-out','#zoom-in','#zoom-reset']){await page.locator('#fit').click();await page.locator(zoom).click();await drag(-100,10);await check();}
 await card.click();const width=page.locator('#inspector-body').getByLabel('Width',{exact:true});await width.fill('100');await width.press('Tab');await check();
 const scale=page.locator('#timeline-scale-value');await scale.fill('320');await scale.press('Tab');result=await check();const offset=result.raw.timelineXOffset,vertical=result.raw.timelineOffset;
 await page.reload();await expect(page.locator('#save-state')).toHaveText('Saved');result=await data();expect(result.raw.timelineXOffset).toBe(offset);expect(result.raw.timelineOffset).toBe(vertical);expect(result.shown.x).toBeLessThanOrEqual(result.shown.axisX);expect(result.shown.x+result.shown.w).toBeGreaterThanOrEqual(result.shown.axisX);
});
