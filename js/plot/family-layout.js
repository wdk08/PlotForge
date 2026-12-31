// Couple/parent units form a descendant tree. Extra unions reuse the same person
// visually, without duplicating members or introducing artificial ancestry.
export const FAMILY_CARD = { w: 196, h: 112, spouseGap: 72, branchGap: 64 };
const isParent = r => r.type === 'parent' || r.type === 'adoptive';
const pairKey = ids => [...ids].sort().join(':');
export function familyLayout(family) {
  const { w, h, spouseGap, branchGap } = FAMILY_CARD;
  const ids = family.members.map(m => m.id), members = new Map(family.members.map(m => [m.id, m]));
  const order = new Map(ids.map((id, i) => [id, i])), groups = new Map(ids.map(id => [id, id]));
  const root = id => { while (groups.get(id) !== id) id = groups.get(id); return id; };
  const parents = family.relationships.filter(isParent), partners = family.relationships.filter(r => r.type.includes('spouse'));
  function ranks() {
    const keys = [...new Set(ids.map(root))], edges = new Map(keys.map(id => [id, new Set()])), degree = new Map(keys.map(id => [id, 0])), rank = new Map(keys.map(id => [id, 0]));
    for (const r of parents) { const a = root(r.from), b = root(r.to); if (a === b) return null; if (!edges.get(a).has(b)) { edges.get(a).add(b); degree.set(b, degree.get(b) + 1); } }
    const queue = keys.filter(id => !degree.get(id));
    for (let i = 0; i < queue.length; i++) for (const b of edges.get(queue[i])) { rank.set(b, Math.max(rank.get(b), rank.get(queue[i]) + 1)); degree.set(b, degree.get(b) - 1); if (!degree.get(b)) queue.push(b); }
    return queue.length === keys.length ? rank : null;
  }
  function align(a, b) { a = root(a); b = root(b); if (a !== b) { groups.set(b, a); if (!ranks()) groups.set(b, b); } }
  const siblings = new Map();
  for (const r of parents) { const first = siblings.get(r.from); if (first) align(first, r.to); else siblings.set(r.from, r.to); }
  for (const r of [...partners, ...family.relationships.filter(r => r.type.includes('sibling'))]) align(r.from, r.to);
  const rank = ranks() ?? new Map(ids.map(id => [id, 0])), generation = id => rank.get(root(id));
  const units = [], byPair = new Map(), incoming = new Map();
  const unit = (key, people, relationship) => {
    const u = { key, people, relationship, children: [], generation: Math.max(...people.map(generation)), width: people.length * w + (people.length - 1) * spouseGap, owned: [] };
    units.push(u); return u;
  };
  // Keep the current union the preferred junction for a remarried same pair.
  for (const r of partners) { const u = unit('union:' + r.id, [r.from, r.to], r), key = pairKey(u.people); if (!byPair.has(key) || r.type === 'spouse') byPair.set(key, u); }
  const childParents = new Map();
  for (const r of parents) { if (!childParents.has(r.to)) childParents.set(r.to, []); childParents.get(r.to).push(r); }
  for (const [child, relations] of childParents) {
    const people = [...new Set(relations.map(r => r.from))].sort((a, b) => order.get(a) - order.get(b)), key = pairKey(people);
    let u = byPair.get(key); if (!u) { u = unit('parents:' + key, people); byPair.set(key, u); }
    u.children.push({ id: child, type: relations.some(r => r.type === 'adoptive') ? 'adoptive' : 'parent', relationships: relations.map(r => r.id) });
  }
  for (const id of ids) if (!units.some(u => u.people.includes(id))) unit('person:' + id, [id]);
  const primary = new Map();
  for (const id of ids) {
    const choices = units.filter(u => u.people.includes(id));
    choices.sort((a, b) => Number(b.generation === generation(id)) - Number(a.generation === generation(id)) || units.indexOf(a) - units.indexOf(b));
    primary.set(id, choices[0]);
  }
  // Each subtree reserves its full width; marriages between branches use one
  // ownership edge for placement and retain both real parent connections.
  for (const u of [...units].sort((a, b) => a.generation - b.generation)) {
    for (const child of u.children) {
      const target = primary.get(child.id);
      if (target !== u && target.generation > u.generation && !incoming.has(target.key)) { incoming.set(target.key, u); u.owned.push(target); }
    }
  }
  for (const u of units) u.owned.sort((a, b) => Math.min(...a.people.map(id => order.get(id))) - Math.min(...b.people.map(id => order.get(id))));
  for (const u of [...units].sort((a, b) => b.generation - a.generation)) u.span = Math.max(u.width, u.owned.reduce((sum, child) => sum + child.span, 0) + Math.max(0, u.owned.length - 1) * branchGap);
  const roots = units.filter(u => !incoming.has(u.key)).sort((a, b) => Math.min(...a.people.map(id => order.get(id))) - Math.min(...b.people.map(id => order.get(id))));
  let left = 0; const pending = [];
  for (const u of roots) { pending.push([u, left]); left += u.span + branchGap * 2; }
  for (let i = 0; i < pending.length; i++) {
    const [u, start] = pending[i]; u.x = start + (u.span - u.width) / 2;
    const total = u.owned.reduce((sum, child) => sum + child.span, 0) + Math.max(0, u.owned.length - 1) * branchGap;
    let x = start + (u.span - total) / 2;
    for (const child of u.owned) { pending.push([child, x]); x += child.span + branchGap; }
  }
  const autoX = (u, id) => u.x + u.people.indexOf(id) * (w + spouseGap);
  const center = (u, id) => autoX(u, id) + w / 2;
  const channels = new Map(), autoRight = units.reduce((right, u) => Math.max(right, u.x + u.width), 0);
  // Interval-colored buses separate unrelated families while sharing lanes for
  // disjoint branches, avoiding the former stack of overlapping marriage bars.
  for (const u of units.filter(u => u.children.length).sort((a, b) => a.x - b.x)) {
    const xs = [u.x + u.width / 2, ...u.children.map(c => center(primary.get(c.id), c.id))], interval = [Math.min(...xs) - 14, Math.max(...xs) + 14];
    if (u.children.some(c => primary.get(c.id).generation > u.generation + 1)) interval[1] = Math.max(interval[1], autoRight + 40);
    const lanes = channels.get(u.generation) ?? []; let lane = 0;
    while (lanes[lane]?.some(([a, b]) => interval[0] <= b && interval[1] >= a)) lane++;
    (lanes[lane] ??= []).push(interval); channels.set(u.generation, lanes); u.lane = lane;
  }
  const siblingLinks = family.relationships.filter(r => r.type.includes('sibling'));
  const rowY = new Map(); let y = 0;
  for (const gen of [...new Set(units.map(u => u.generation))].sort((a, b) => a - b)) { rowY.set(gen, y); y += h + 108 + (channels.get(gen)?.length ?? 0) * 24 + siblingLinks.filter(r => generation(r.to) === gen + 1).length * 20; }
  const occurrences = [], primaryNodes = new Map(), counts = new Map();
  for (const u of units) for (const id of u.people) counts.set(id, (counts.get(id) ?? 0) + 1);
  for (const u of units) {
    u.nodes = u.people.map(id => {
      const member = members.get(id), main = primary.get(id), dx = member.x === undefined ? 0 : member.x - autoX(main, id), dy = member.y === undefined ? 0 : member.y - rowY.get(main.generation);
      const n = { ...member, x: autoX(u, id) + dx, y: rowY.get(u.generation) + dy, w, h, generation: u.generation, occurrence: u.key + ':' + id, repeated: counts.get(id) > 1, primary: main === u };
      occurrences.push(n); if (main === u) primaryNodes.set(id, n); return n;
    });
  }
  const links = [], point = (x, y) => ({ x, y });
  function link(id, type, paths, extra = {}) {
    const segments = paths.flatMap(points => points.slice(1).map((p, i) => ({ from: points[i], to: p })));
    links.push({ id, type, ...extra, segments, path: paths.map(points => points.map((p, i) => `${i ? 'L' : 'M'}${p.x},${p.y}`).join('')).join('') });
  }
  const rightEdge = occurrences.reduce((right, n) => Math.max(right, n.x + w), 0); let detours = 0;
  function childDrop(start, child) {
    const end = point(child.x + w / 2, child.y);
    const blockers = occurrences.filter(n => n.occurrence !== child.occurrence && start.x > n.x - 8 && start.x < n.x + w + 8 && Math.min(start.y, end.y) < n.y + h && Math.max(start.y, end.y) > n.y);
    if (!blockers.length || end.y <= start.y) return [start, end];
    const gutter = rightEdge + 40 + detours++ * 20;
    return [start, point(gutter, start.y), point(gutter, end.y - 28), point(end.x, end.y - 28), end];
  }
  for (const u of units) {
    const ns = [...u.nodes].sort((a, b) => a.x - b.x), bottom = Math.max(...ns.map(n => n.y + h));
    let junction;
    if (ns.length === 2 && ns[0].y === ns[1].y && ns[1].x >= ns[0].x + w) {
      const a = point(ns[0].x + w, ns[0].y + h / 2), b = point(ns[1].x, ns[1].y + h / 2);
      junction = point((a.x + b.x) / 2, a.y);
      link(u.key, u.relationship?.type ?? 'parents', [[a, b]], { union: junction, label: u.relationship?.type === 'former-spouse' ? 'Former marriage' : u.relationship ? 'Marriage' : 'Parents' });
    } else if (ns.length > 1) {
      const bar = bottom + 24, x = (ns[0].x + ns.at(-1).x + w) / 2;
      junction = point(x, bar);
      link(u.key, u.relationship?.type ?? 'parents', [ns.map(n => point(n.x + w / 2, bar)), ...ns.map(n => [point(n.x + w / 2, n.y + h), point(n.x + w / 2, bar)])], { union: junction, label: u.relationship?.type === 'former-spouse' ? 'Former marriage' : 'Parents' });
    } else junction = point(ns[0].x + w / 2, bottom);
    if (!u.children.length) continue;
    const children = u.children.map(c => ({ ...c, node: primaryNodes.get(c.id) })), bus = Math.max(bottom + 44 + u.lane * 24, junction.y + 24), xs = [junction.x, ...children.map(c => c.node.x + w / 2)];
    link(u.key + ':descent', 'descent', [[junction, point(junction.x, bus)], [point(Math.min(...xs), bus), point(Math.max(...xs), bus)]], { junctions: [point(junction.x, bus), ...(children.length > 1 ? children.map(c => point(c.node.x + w / 2, bus)) : [])] });
    for (const c of children) link(u.key + ':' + c.id, c.type, [childDrop(point(c.node.x + w / 2, bus), c.node)], { childId: c.id, parentIds: [...u.people], relationships: c.relationships });
  }
  for (const [i, r] of siblingLinks.entries()) {
    const a = primaryNodes.get(r.from), b = primaryNodes.get(r.to), top = Math.min(a.y, b.y) - 28 - i * 20;
    link(r.id, r.type, [[point(a.x + w / 2, a.y), point(a.x + w / 2, top), point(b.x + w / 2, top), point(b.x + w / 2, b.y)]], { label: r.type === 'sibling' ? 'Parents unspecified' : 'Shared parent unspecified', annotation: point((a.x + b.x + w) / 2, top - 7) });
  }
  const points = [...occurrences.flatMap(n => [point(n.x, n.y), point(n.x + w, n.y + h)]), ...links.flatMap(l => l.segments.flatMap(s => [s.from, s.to]))];
  const [minX, minY, maxX, maxY] = points.reduce(([left, top, right, bottom], p) => [Math.min(left, p.x), Math.min(top, p.y), Math.max(right, p.x), Math.max(bottom, p.y)], [0, 0, w, h]);
  return { nodes: ids.map(id => primaryNodes.get(id)), occurrences, links, generations: [...rowY].map(([generation, y]) => ({ generation, y })), bounds: { x: minX - 48, y: minY - 48, w: maxX - minX + 96, h: maxY - minY + 96 } };
}
