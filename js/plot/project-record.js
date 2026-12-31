import { statistics } from './model.js';

export function recordFor(project) {
  return {
    id: project.id, title: project.title, modifiedAt: Date.now(), stats: statistics(project),
    preview: project.boards[project.root].elements.slice(0, 9).map(({ type, x, y, w, h, fill, angle }) => ({ type, x, y, w, h, fill, angle })),
    recovery: { document: project },
  };
}

