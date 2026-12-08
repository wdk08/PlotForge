import { exportCanvas } from '../plot/export-canvas.js';
import { repository as local } from '../plot/storage.js';
export async function createProjectPDF(project, store) {
  const board=project.boards[project.view.active];
  if(!board)throw new Error('Select a canvas or floor before publishing.');
  const media={getAsset:async id=>await store.getAsset(id)??local.getAsset(id)};
  const blob=await exportCanvas(project,board,media,'pdf');
  return {blob,pages:1};
}
