import { resolveText } from './variables.js';
import { showContext } from './gestures.js';
import { $, ask, button, element, task } from './common.js';
import { addRelationship, addRelative, linkFamilyMember, promoteFamilyMember, characterDetails, FAMILY_RELATIONS, familyLayout, makeMember, memberDetails, setCharacterPortrait } from './family-model.js';
import { extractSelection, insertElement, insertSelection, makeElement, parents, removeSelection, updateBoard } from './model.js';
import { fitView, worldAt } from './geometry.js';
import { familySVG } from './family-render.js';
import { accepts } from './format.js';
import { storeMedia } from './media.js';

export function bindFamilyEditor(editor) {
  const canvas = $('plot-canvas'), toolbar = element('nav', 'format-toolbar workspace-tools'), scene = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  toolbar.id = 'family-tools'; toolbar.setAttribute('aria-label', 'Family tree tools'); toolbar.hidden = true;
  document.querySelector('.canvas-navigation').before(toolbar);
  scene.id = 'family-scene'; scene.setAttribute('hidden', ''); canvas.prepend(scene);
  const legend = element('div', 'family-canvas-legend', 'Ancestors above descendants · Dashed = adoption · ↔ = same person in another union'); legend.hidden = true; canvas.append(legend);
  const empty = element('div', 'family-empty'); empty.hidden = true; empty.append(element('h2', null, 'Start your family tree'), element('p', null, 'Add names first. Link project characters whenever you need them.'), button('Add First Member', task(createMember), 'secondary-button')); canvas.append(empty);
  const picker = element('select'); picker.setAttribute('aria-label', 'Family tree'); toolbar.append(picker);
  let selection = new Set(), boardId, pointer, draft, selectedOccurrence;
  const portraits = new Map();
  const project = editor.project, board = editor.board, active = () => board().kind === 'family';
  const family = () => draft ?? board().family;
  const change = (value, options) => editor.change(updateBoard(project(), { ...board(), family: value }), options);
  const titles = () => parents(project());
  const title = () => titles().get(board().id)?.element.title ?? 'Family Tree';
  const selectedMember = () => family().members.find(m => selection.has(m.id));
  const field = (label, input) => { const row = element('label', 'plot-field family-field', label); row.append(input); return row; };
  const input = (label, value, save) => {
    const node = element('input'); node.type = 'text'; node.value = value; node.maxLength = 160; node.setAttribute('aria-label', label);
    let last = value, grouped = {};
    const persist = next => { if (next !== last) { last = next; save(next, grouped); } };
    node.oninput = () => persist(node.value);
    node.onblur = () => { const name = node.value.trim() || 'Unknown'; node.value = name; persist(name); grouped = {}; };
    return field(label, node);
  };
  const select = (label, entries) => { const node = element('select'); node.setAttribute('aria-label', label); for (const [value, text] of entries) { const option = element('option', null, text); option.value = value; node.append(option); } return node; };
  const selectedName = member => resolveText(memberDetails(project(), member).name, project().variables) || 'Unknown';
  function renameCharacter(member, name, grouped) {
    const options = { inspector: false, grouped };
    if (!member.characterId) return change({ ...family(), members: family().members.map(m => m.id === member.id ? { ...m, name } : m) }, options);
    let next = project(); const char = next.characters.find(c => c.id === member.characterId);
    next = { ...next, characters: next.characters.map(c => c.id === char.id ? { ...c, name } : c) };
    if (char.sourceId) for (const b of Object.values(next.boards)) if (b.elements.some(e => e.id === char.sourceId)) next = updateBoard(next, { ...b, elements: b.elements.map(e => e.id === char.sourceId ? { ...e, title: name } : e) });
    editor.change(next, options);
  }
  function remove() {
    if (!selection.size) return;
    const current = family(), keep = current.members.filter(m => !selection.has(m.id));
    const relationships = current.relationships.filter(r => !selection.has(r.from) && !selection.has(r.to)); selection = new Set(); change({ ...current, members: keep, relationships });
  }
  async function createMember() {
    const key = board().id, name = await ask('New family member', 'Name only — linking a project character is optional. Type { to insert a variable.', 'Family member');
    if (!name || board().id !== key) return;
    const member = { ...makeMember(), name: name.slice(0, 160) }; selection = new Set([member.id]);
    change({ ...family(), members: [...family().members, member] }); fit();
  }
  async function relative(kind, memberId = selectedMember()?.id) {
    const member = family().members.find(m => m.id === memberId); if (!member) return;
    const key = board().id;
    const partners = family().relationships.filter(r => r.type.includes('spouse') && (r.from === memberId || r.to === memberId));
    const options = select('Other parent', [['', 'Unspecified'], ...partners.map(r => { const other = family().members.find(m => m.id === (r.from === memberId ? r.to : r.from)); return [other.id, selectedName(other) + (r.type === 'former-spouse' ? ' (former spouse)' : '')]; })]);
    const currentPartners = partners.filter(r => r.type === 'spouse'), contextPartner = partners.find(r => selectedOccurrence?.startsWith('union:' + r.id + ':')), preferred = contextPartner ?? (currentPartners.length === 1 ? currentPartners[0] : undefined); if (preferred) options.value = preferred.from === memberId ? preferred.to : preferred.from;
    const response = ask('Add ' + kind, `Add a standalone ${kind} for ${selectedName(member)}. A project character profile is optional.`, 'New ' + kind);
    const extra = field('Other parent', options); if (kind === 'child' && partners.length) $('prompt-value').closest('label').after(extra);
    const name = await response, coParent = options.value; extra.remove();
    if (!name || board().id !== key || !family().members.some(m => m.id === memberId)) return;
    const result = addRelative(family(), memberId, kind, name, kind === 'child' ? coParent : undefined);
    selection = new Set([result.member.id]); change(result.family); fit();
  }
  const relativeActions = memberId => ['parent', 'spouse', 'child', 'sibling'].map(kind => ['Add ' + kind[0].toUpperCase() + kind.slice(1), task(() => relative(kind, memberId))]);
  function properties() {
    if (!active()) return;
    const inspector = $('inspector-body'), current = family(), member = selectedMember();
    inspector.replaceChildren(element('h3', null, member ? selectedName(member) : 'Family Tree'));
    if (member) {
      inspector.append(element('p', 'muted', member.characterId ? 'Linked project character · changes appear in every tree.' : 'Standalone family member · no character profile required.'), input('Name', memberDetails(project(), member).name, (name, grouped) => renameCharacter(member, name, grouped)), element('p', 'family-variable-help', 'Names support {variables}. Type { to use the project’s variable suggestions.'));
      const actions = element('div', 'family-relative-actions'); for (const [label, action] of relativeActions(member.id)) actions.append(button(label, action, 'secondary-button')); inspector.append(actions);
      if (!member.characterId) inspector.append(button('Convert to Project Character', () => editor.change(promoteFamilyMember(project(), board().id, member.id)), 'secondary-button'));
      else {
        const photo = element('input'); photo.type = 'file'; photo.accept = accepts.image; photo.setAttribute('aria-label', 'Character portrait');
        photo.onchange = task(async () => { const file = photo.files[0]; if (!file) return; const charId = member.characterId; const portrait = await storeMedia(file, editor.store, 'image'); const p = project(); if (!p.characters?.some(c => c.id === charId)) return; editor.change(setCharacterPortrait(p, charId, portrait)); });
        inspector.append(field('Portrait', photo));
      }
    } else inspector.append(element('p', 'muted', 'Add a member, then use Add Parent, Spouse, Child or Sibling. Ancestors appear above descendants. Drag people to adjust the layout.'));
    const used = new Set(current.members.map(m => m.characterId)), characters = (project().characters ?? []).filter(c => !used.has(c.id));
    const sources = Object.values(project().boards).flatMap(b => b.elements).filter(e => ['note', 'canvas'].includes(e.type) && !(project().characters ?? []).some(c => c.sourceId === e.id));
    const linking = member && !member.characterId;
    const choices = select(linking ? 'Link to project character' : 'Add existing character', [['', 'Choose a character or project card…'], ...characters.map(c => [c.id, resolveText(characterDetails(project(), c).name, project().variables)]), ...sources.map(e => ['source:' + e.id, resolveText(e.title, project().variables) + ' (project card)'])]);
    inspector.append(element('h4', null, linking ? 'Link a character (optional)' : 'Project characters'), field(linking ? 'Existing character' : 'Add existing character', choices), button(linking ? 'Link member' : 'Add to tree', task(() => {
      if (!choices.value) return;
      let next = project(), characterId = choices.value;
      if (characterId.startsWith('source:')) { const source = sources.find(e => e.id === characterId.slice(7)); const c = { id: crypto.randomUUID(), name: source.title, sourceId: source.id }; next = { ...next, characters: [...(next.characters ?? []), c] }; characterId = c.id; }
      if (linking) return editor.change(linkFamilyMember(next, board().id, member.id, characterId));
      const m = makeMember(characterId); selection = new Set([m.id]); editor.change(updateBoard(next, { ...board(), family: { ...family(), members: [...family().members, m] } })); fit();
    })));
    if (!member) return;
    inspector.append(element('h4', null, 'Relationships'));
    const relation = select('Relationship', Object.entries(FAMILY_RELATIONS)), target = select('Related person', current.members.filter(m => m.id !== member.id).map(m => [m.id, selectedName(m)]));
    inspector.append(field('Selected person is…', relation), field('…of this person', target), button('Add relationship', task(() => { if (target.value) { change(addRelationship(family(), relation.value, member.id, target.value)); fit(); } })));
    inspector.append(element('p', 'muted', 'Choose the parent first when linking a parent to a child. Dashed child branches indicate adoption. ↔ marks another appearance of the same person, not a duplicate member.'));
    for (const r of current.relationships.filter(r => r.from === member.id || r.to === member.id)) {
      const other = current.members.find(m => m.id === (r.from === member.id ? r.to : r.from));
      const row = element('div', 'family-relation'); row.append(element('span', null, `${FAMILY_RELATIONS[r.type]}: ${selectedName(other)}${r.to === member.id && ['parent', 'adoptive'].includes(r.type) ? ' → selected person' : ''}`), button('Remove', () => change({ ...family(), relationships: family().relationships.filter(link => link.id !== r.id) }), 'quiet-button')); inspector.append(row);
    }
    inspector.append(button(selection.size > 1 ? 'Remove selected people from tree' : 'Remove from tree', remove));
  }
  function createTree() { const model = makeElement('family', 0, 0, { title: 'Untitled Family Tree' }); const next = insertElement(project(), project().root, model); editor.change({ ...next, view: { ...next.view, active: model.boardId } }); }
  toolbar.append(button('New Tree', createTree), button('Rename', task(async () => { const name = await ask('Rename family tree', 'Tree name', title()); if (!name) return; const owner = titles().get(board().id); editor.change(updateBoard(project(), { ...project().boards[owner.board], elements: project().boards[owner.board].elements.map(e => e.id === owner.element.id ? { ...e, title: name.slice(0, 160) } : e) })); })), button('Duplicate', () => { const owner = titles().get(board().id), fragment = extractSelection(project(), owner.board, new Set([owner.element.id])); fragment.elements = fragment.elements.map(e => ({ ...e, title: `${e.title.slice(0, 154)} copy` })); const result = insertSelection(project(), owner.board, fragment, 30, 30); const added = result.project.boards[owner.board].elements.find(e => result.ids.has(e.id)); editor.change({ ...result.project, view: { ...result.project.view, active: added.boardId } }); }), button('Delete Tree', task(async () => { if (!await ask('Delete family tree?', 'Characters remain available to other trees. This can be undone.', undefined, 'Delete Tree')) return; const owner = titles().get(board().id); const next = removeSelection(project(), owner.board, new Set([owner.element.id])); editor.change({ ...next, view: { ...next.view, active: owner.board } }); })));
  toolbar.append(button('New Member', task(createMember), 'secondary-button'), button('New Character', task(async () => { const name = await ask('New character', 'Character name', 'New Character'); if (!name || !active()) return; const c = { id: crypto.randomUUID(), name: name.slice(0, 160) }, m = makeMember(c.id), p = project(); selection = new Set([m.id]); editor.change(updateBoard({ ...p, characters: [...(p.characters ?? []), c] }, { ...board(), family: { ...family(), members: [...family().members, m] } })); })), button('Unknown Member', () => { const m = makeMember(); selection = new Set([m.id]); change({ ...family(), members: [...family().members, m] }); }));
  const arrange = () => change({ ...family(), members: family().members.map(({ x, y, ...m }) => m) });
  toolbar.append(button('Automatic Layout', arrange), button('Reset Layout', () => { arrange(); fit(); }), button('Fit Tree', () => fit()), button('Export PNG', () => editor.exportPNG()));
  picker.onchange = () => editor.navigate(picker.value);
  function paint() {
    if (!active()) return;
    const v = editor.view(); scene.replaceChildren(familySVG(project(), family(), { selected: selection, portraits }));
    scene.firstChild.setAttribute('transform', `translate(${v.x} ${v.y}) scale(${v.zoom})`);
    for (const m of family().members) {
      const p = memberDetails(project(), m).portrait; if (!p?.asset || portraits.has(p.asset)) continue;
      portraits.set(p.asset, ''); editor.media.source(p.asset, p.mime).then(url => { portraits.set(p.asset, url); if (active()) paint(); }).catch(() => portraits.delete(p.asset));
    }
  }
  function fit() { const box = familyLayout(family()).bounds; editor.setView(fitView([box], canvas.clientWidth, canvas.clientHeight)); }
  const position = e => { const rect = canvas.getBoundingClientRect(); return worldAt(editor.view(), e.clientX - rect.left, e.clientY - rect.top); };
  function down(e) {
    if (!active() || e.target.closest('#zoom-controls, button, input, select, textarea') || ![0, 1].includes(e.button)) return;
    e.preventDefault(); e.stopImmediatePropagation(); canvas.focus({ preventScroll: true });
    const key = e.target.closest('[data-family-member]')?.dataset.familyMember, panTool = e.button === 1 || canvas.classList.contains('space-held');
    if (key && !panTool) { selectedOccurrence = e.target.closest('[data-family-occurrence]')?.dataset.familyOccurrence; if (e.shiftKey) { if (selection.has(key)) selection.delete(key); else selection.add(key); } else if (!selection.has(key)) selection = new Set([key]); }
    else if (!e.shiftKey && !panTool) selection.clear();
    pointer = { id: e.pointerId, at: position(e), x: e.clientX, y: e.clientY, view: editor.view(), nodes: familyLayout(family()).nodes, move: Boolean(key) && !panTool, start: family() };
    canvas.setPointerCapture(e.pointerId); paint(); properties();
  }
  function move(e) {
    if (!active() || pointer?.id !== e.pointerId) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (!pointer.move) editor.setView({ ...pointer.view, x: pointer.view.x + e.clientX - pointer.x, y: pointer.view.y + e.clientY - pointer.y }, false);
    else { const p = position(e), dx = p.x - pointer.at.x, dy = p.y - pointer.at.y; if (Math.hypot(dx, dy) < 2 && !draft) return; const positions = new Map(pointer.nodes.map(n => [n.id, n])); draft = { ...pointer.start, members: pointer.start.members.map(m => selection.has(m.id) ? { ...m, x: Math.max(-1e7, Math.min(1e7, positions.get(m.id).x + dx)), y: Math.max(-1e7, Math.min(1e7, positions.get(m.id).y + dy)) } : m) }; paint(); }
  }
  function up(e) { if (!active() || pointer?.id !== e.pointerId) return; e.preventDefault(); e.stopImmediatePropagation(); const next = draft; draft = undefined; pointer = undefined; if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId); if (next && e.type !== 'pointercancel') change(next); else { editor.persistView(); paint(); } }
  canvas.addEventListener('pointerdown', down, true); canvas.addEventListener('pointermove', move, true); canvas.addEventListener('pointerup', up, true); canvas.addEventListener('pointercancel', up, true);
  canvas.addEventListener('contextmenu', e => {
    if (!active()) return; e.preventDefault(); e.stopImmediatePropagation();
    const id = e.target.closest('[data-family-member]')?.dataset.familyMember;
    if (id) { selectedOccurrence = e.target.closest('[data-family-occurrence]')?.dataset.familyOccurrence; selection = new Set([id]); properties(); paint(); }
    showContext(e, id ? [...relativeActions(id), ['Remove from tree', remove]] : [['Add Member', task(createMember)], ['Automatic Layout', arrange], ['Fit Tree', fit]]);
  }, true);
  document.addEventListener('keydown', e => {
    if (!active() || e.target.closest('input,textarea,select,[contenteditable=true]') || document.querySelector('dialog[open]')) return;
    const member = e.target.closest('[data-family-member]');
    if ((e.key === 'ContextMenu' || e.shiftKey && e.key === 'F10') && selectedMember()) { e.preventDefault(); e.stopImmediatePropagation(); const rect = canvas.getBoundingClientRect(); showContext({clientX:rect.left+30,clientY:rect.top+30}, relativeActions(selectedMember().id)); }
    else if (member && ['Enter', ' '].includes(e.key)) { e.preventDefault(); e.stopImmediatePropagation(); selection = new Set([member.dataset.familyMember]); selectedOccurrence = member.dataset.familyOccurrence; properties(); paint(); }
    else if (['Delete', 'Backspace', 'Escape'].includes(e.key)) { e.preventDefault(); e.stopImmediatePropagation(); if (e.key === 'Escape') { draft = pointer = undefined; selection.clear(); properties(); paint(); } else remove(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') { e.preventDefault(); e.stopImmediatePropagation(); selection = new Set(family().members.map(m => m.id)); properties(); paint(); }
  }, true);
  return { paint, fit, sync(refresh = true) {
    const changed = boardId !== board().id;
    const on = active(); toolbar.hidden = !on; legend.hidden = !on || !board().family?.members.length; empty.hidden = !on || Boolean(board().family?.members.length); scene.toggleAttribute('hidden', !on); canvas.classList.toggle('family-active', on);
    if (!on) { boardId = undefined; pointer = draft = undefined; return; }
    if (boardId !== board().id) { boardId = board().id; selection = new Set(); pointer = draft = selectedOccurrence = undefined; }
    selection = new Set([...selection].filter(id => family().members.some(m => m.id === id)));
    const trees = Object.values(project().boards).filter(b => b.kind === 'family'), names = titles();
    picker.replaceChildren(...trees.map(b => { const opt = element('option', null, resolveText(names.get(b.id)?.element.title ?? 'Family Tree', project().variables)); opt.value = b.id; return opt; })); picker.value = board().id;
    $('board-status').textContent = `${family().members.length} people · ${family().relationships.length} relationships`;
    $('selection-status').textContent = selection.size ? `${selection.size} selected · drag to reposition` : 'Add people, then connect parents and partners';
    $('layers').hidden = $('guides-toggle').hidden = true; if (refresh || changed) properties(); else if (selectedMember()) $('inspector-body').querySelector('h3').textContent = selectedName(selectedMember()); paint();
  } };
}
