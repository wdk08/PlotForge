// Family relationships are independent of the free-form Connections workspace.
export const FAMILY_RELATIONS = { parent: 'Parent', adoptive: 'Adoptive parent', spouse: 'Spouse', 'former-spouse': 'Former spouse', sibling: 'Sibling (parents unknown)', 'half-sibling': 'Half-sibling (parent unknown)' };
export const makeFamily = () => ({ version: 1, members: [], relationships: [] });
export const makeMember = characterId => ({ id: crypto.randomUUID(), ...(characterId ? { characterId } : { name: 'Unknown' }) });
const parent = r => ['parent', 'adoptive'].includes(r.type);
export function characterDetails(project, character) {
  const source = Object.values(project.boards).flatMap(b => b.elements).find(e => e.id === character?.sourceId);
  const board = source?.boardId && project.boards[source.boardId];
  return { name: source?.title ?? character?.name ?? 'Unknown', portrait: character?.portrait ?? board?.elements.find(e => e.type === 'image' && e.asset) ?? (source?.type === 'image' ? source : undefined) };
}
// A linked card remains the portrait source when it already has an image.
export function setCharacterPortrait(project, characterId, portrait) {
  const character = project.characters?.find(c => c.id === characterId);
  if (!character) return project;
  const source = Object.values(project.boards).flatMap(b => b.elements).find(e => e.id === character.sourceId);
  const board = source?.boardId && project.boards[source.boardId];
  const image = board?.elements.find(e => e.type === 'image' && e.asset);
  return { ...project,
    characters: project.characters.map(c => c.id === characterId ? { ...c, portrait: image ? undefined : portrait } : c),
    ...(image ? { boards: { ...project.boards, [board.id]: { ...board, elements: board.elements.map(e => e.id === image.id ? { ...e, ...portrait } : e) } } } : {}),
  };
}
export function memberDetails(project, member) {
  return member.characterId ? characterDetails(project, project.characters?.find(c => c.id === member.characterId)) : { name: member.name || 'Unknown' };
}
export function addRelationship(family, type, from, to) {
  const relationship = { id: crypto.randomUUID(), type, from, to };
  const next = { ...family, relationships: [...family.relationships, relationship] };
  validateFamily(next);
  return next;
}
export function validateFamily(family, claim = () => {}, characters) {
  const fail = message => { throw new Error(message); };
  if (!family || family.version !== 1 || !Array.isArray(family.members) || !Array.isArray(family.relationships) || family.members.length > 10000 || family.relationships.length > 40000) fail('Invalid family tree.');
  const ids = new Set(), edges = new Map(), seen = new Set();
  for (const m of family.members) {
    if (!m || ids.has(m.id)) fail('Repeated family member.');
    claim(m.id); ids.add(m.id); edges.set(m.id, []);
    if (m.characterId !== undefined ? typeof m.characterId !== 'string' || !m.characterId || characters && !characters.has(m.characterId) : typeof m.name !== 'string' || m.name.length > 160) fail('Invalid family member.');
    if ((m.x !== undefined || m.y !== undefined) && ![m.x, m.y].every(v => Number.isFinite(v) && Math.abs(v) <= 1e7)) fail('Invalid family position.');
  }
  for (const r of family.relationships) {
    if (!r || !Object.hasOwn(FAMILY_RELATIONS, r.type) || !ids.has(r.from) || !ids.has(r.to) || r.from === r.to) fail('Choose two different family members.');
    claim(r.id);
    const key = r.type + ':' + (parent(r) ? [r.from, r.to] : [r.from, r.to].sort()).join(':');
    if (seen.has(key)) fail('This relationship already exists.');
    seen.add(key);
    if (parent(r)) edges.get(r.from).push(r.to);
  }
  // Iterative topological check also works for very long royal genealogies.
  const degrees = new Map([...ids].map(id => [id, 0]));
  for (const children of edges.values()) for (const child of children) degrees.set(child, degrees.get(child) + 1);
  const queue = [...ids].filter(id => !degrees.get(id));
  for (let i = 0; i < queue.length; i++) for (const child of edges.get(queue[i])) { degrees.set(child, degrees.get(child) - 1); if (!degrees.get(child)) queue.push(child); }
  if (queue.length !== ids.size) fail('A person cannot be their own ancestor.');
  return family;
}
export function cloneFamily(family) {
  const ids = new Map(family.members.map(m => [m.id, crypto.randomUUID()]));
  return { ...structuredClone(family), members: family.members.map(m => ({ ...m, id: ids.get(m.id) })), relationships: family.relationships.map(r => ({ ...r, id: crypto.randomUUID(), from: ids.get(r.from), to: ids.get(r.to) })) };
}
export { familyLayout } from './family-layout.js';

export function addRelative(family, memberId, kind, name = 'Unknown', coParentId) {
  if (!family.members.some(m => m.id === memberId)) throw new Error('Choose a family member first.');
  const member = { ...makeMember(), name: name.trim().slice(0, 160) || 'Unknown' };
  let next = { ...family, members: [...family.members, member] };
  const relate = (type, from, to) => { next = addRelationship(next, type, from, to); };
  if (kind === 'parent') relate('parent', member.id, memberId);
  else if (kind === 'spouse') relate('spouse', memberId, member.id);
  else if (kind === 'child') {
    relate('parent', memberId, member.id);
    if (coParentId && coParentId !== memberId) relate('parent', coParentId, member.id);
  } else if (kind === 'sibling') {
    const parents = family.relationships.filter(r => parent(r) && r.to === memberId);
    if (parents.length) for (const r of parents) relate(r.type, r.from, member.id);
    else relate('sibling', memberId, member.id);
  } else throw new Error('Choose a parent, spouse, child or sibling.');
  return { family: next, member };
}

export function linkFamilyMember(project, boardId, memberId, characterId) {
  const board = project.boards[boardId];
  if (!board?.family?.members.some(m => m.id === memberId)) throw new Error('Choose a family member first.');
  if (!project.characters?.some(c => c.id === characterId)) throw new Error('Choose an existing project character.');
  if (board.family.members.some(m => m.id !== memberId && m.characterId === characterId)) throw new Error('That character is already in this family tree.');
  return { ...project, boards: { ...project.boards, [boardId]: { ...board, family: { ...board.family, members: board.family.members.map(m => m.id === memberId ? { ...m, characterId } : m) } } } };
}

export function promoteFamilyMember(project, boardId, memberId) {
  const member = project.boards[boardId].family.members.find(m => m.id === memberId);
  if (!member || member.characterId) return project;
  const character = { id: crypto.randomUUID(), name: member.name };
  return linkFamilyMember({ ...project, characters: [...(project.characters ?? []), character] }, boardId, memberId, character.id);
}
