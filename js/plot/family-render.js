import { resolveText } from './variables.js';
import { familyLayout, memberDetails } from './family-model.js';
const NS = 'http://www.w3.org/2000/svg';
export function familySVG(project, family, { selected = new Set(), portraits = new Map(), ink = 'var(--plot-ink)', card = 'var(--plot-card)', accent = 'var(--plot-accent)', muted = 'var(--plot-muted)' } = {}) {
  const s = (tag, attrs = {}, text) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); if (text !== undefined) n.textContent = text; return n; };
  const layout = familyLayout(family), group = s('g', { 'font-family': 'system-ui, sans-serif', fill: ink });
  for (const row of layout.generations) {
    group.append(s('line', { x1: layout.bounds.x + 10, x2: layout.bounds.x + layout.bounds.w - 10, y1: row.y - 18, y2: row.y - 18, stroke: muted, 'stroke-opacity': .14, 'stroke-dasharray': '3 7' }), s('text', { x: layout.bounds.x + 10, y: row.y - 28, 'font-size': 10, 'letter-spacing': 1.2, fill: muted }, `GENERATION ${row.generation + 1}`));
  }
  for (const link of layout.links) {
    const adopted = link.type === 'adoptive', sibling = link.type.includes('sibling');
    group.append(s('path', { d: link.path, fill: 'none', stroke: sibling ? muted : ink, 'stroke-width': link.type.includes('spouse') ? 3 : 2, ...(adopted || sibling ? { 'stroke-dasharray': '6 4' } : {}) }));
    for (const p of link.junctions ?? []) group.append(s('circle', { cx: p.x, cy: p.y, r: 2.5, fill: ink }));
    if (link.union) {
      const { x, y } = link.union;
      group.append(s('text', { x, y: y - 9, 'text-anchor': 'middle', 'font-size': 10, fill: muted }, link.type === 'former-spouse' ? 'Former' : link.label));
      if (link.type === 'former-spouse') group.append(s('path', { d: `M${x - 4},${y - 5}l8,10m-2,-10l8,10`, stroke: ink, 'stroke-width': 2 }));
    }
  }
  for (const link of layout.links.filter(l => l.annotation)) group.append(s('text', { x: link.annotation.x, y: link.annotation.y, 'text-anchor': 'middle', 'font-size': 11, fill: muted }, link.label));
  for (const node of layout.occurrences) {
    const details = memberDetails(project, node), displayName = resolveText(details.name, project.variables) || 'Unknown', person = s('g', { 'data-family-member': node.id, role: 'button', tabindex: 0, 'aria-label': displayName, 'data-family-occurrence': node.occurrence, 'aria-pressed': selected.has(node.id), transform: `translate(${node.x} ${node.y})` });
    person.append(s('rect', { width: node.w, height: node.h, rx: 7, fill: card, stroke: selected.has(node.id) ? accent : muted, 'stroke-width': selected.has(node.id) ? 3 : 1.5 }));
    const photo = details.portrait?.asset && portraits.get(details.portrait.asset);
    if (photo) person.append(s('image', { href: photo, x: 78, y: 10, width: 40, height: 40, preserveAspectRatio: 'xMidYMid meet' }));
    else person.append(s('circle', { cx: 98, cy: 30, r: 20, fill: accent, 'fill-opacity': .12 }), s('circle', { cx: 98, cy: 24, r: 6, fill: muted }), s('path', { d: 'M86 43a12 10 0 0 1 24 0', stroke: muted, 'stroke-width': 2, fill: 'none' }));
    const name = s('text', { x: 98, y: 70, 'text-anchor': 'middle', 'font-size': 14, 'font-weight': 600 });
    const words = Array.from(displayName), lines = [words.slice(0, 25).join(''), words.slice(25, 50).join('') + (words.length > 50 ? '…' : '')];
    for (const [i, line] of lines.entries()) if (line) name.append(s('tspan', { x: 98, dy: i ? 16 : 0 }, line));
    person.append(name, s('text', { x: 98, y: 103, 'text-anchor': 'middle', 'font-size': 10, fill: muted }, `${node.repeated ? '↔ Same person · ' : ''}${node.characterId ? 'Linked character' : 'Family member'}`), s('title', {}, displayName + (node.repeated ? ' · Also shown with another partner. All appearances represent the same person.' : ''))); group.append(person);
  }
  return group;
}
export async function familyCanvas(project, board, store) {
  const layout = familyLayout(board.family), box = layout.bounds, scale = Math.min(2, 16384 / Math.max(box.w, box.h), Math.sqrt(32e6 / (box.w * box.h))), portraits = new Map();
  for (const member of board.family.members) {
    const p = memberDetails(project, member).portrait; if (!p?.asset || portraits.has(p.asset)) continue;
    const blob = await store.getAsset(p.asset); if (!blob) throw new Error('A family portrait is missing.');
    portraits.set(p.asset, await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = () => reject(reader.error); reader.readAsDataURL(blob.slice(0, blob.size, p.mime)); }));
  }
  const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('xmlns', NS); svg.setAttribute('width', Math.ceil(box.w * scale)); svg.setAttribute('height', Math.ceil(box.h * scale)); svg.setAttribute('viewBox', `${box.x} ${box.y} ${box.w} ${box.h}`);
  const css = getComputedStyle(document.documentElement), colors = Object.fromEntries(['ink', 'card', 'accent', 'muted'].map(k => [k, css.getPropertyValue('--plot-' + k).trim()]));
  svg.append(familySVG(project, board.family, { ...colors, portraits }));
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' }));
  try {
    const img = new Image(); await new Promise((resolve, reject) => { img.onload = resolve; img.onerror = () => reject(new Error('Could not render the family tree.')); img.src = url; });
    const canvas = document.createElement('canvas'); canvas.width = Math.ceil(box.w * scale); canvas.height = Math.ceil(box.h * scale);
    const ctx = canvas.getContext('2d'); ctx.fillStyle = css.getPropertyValue('--plot-canvas').trim(); ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.drawImage(img, 0, 0); return canvas;
  } finally { URL.revokeObjectURL(url); }
}
