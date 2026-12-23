/* Shared core of the mockup. Variants register themselves with VARIANT({...}); see CONTRACT.md */
const I = {
  folder: 'M3 6a2 2 0 0 1 2-2h4l2 3h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z', file: 'M6 3h8l4 4v14H6zM14 3v4h4', right: 'm9 6 6 6-6 6', left: 'm15 6-6 6 6 6', down: 'm6 9 6 6 6-6',
  plus: 'M12 5v14M5 12h14', check: 'm5 13 4 4L19 7', x: 'M6 6l12 12M18 6 6 18', search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4', up: 'M12 19V5M6 11l6-6 6 6', chat: 'M4 5h16v11H9l-5 4z',
  gear: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 3v3M12 18v3M3 12h3M18 12h3M6 6l2 2M16 16l2 2M18 6l-2 2M8 16l-2 2', clock: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 8v4l3 2', moon: 'M20 14A8 8 0 1 1 10 4a7 7 0 0 0 10 10z', play: 'M5 12a7 7 0 1 0 2-5M5 4v4h4', pin: 'M9 4h6l-1 6 3 3H7l3-3zM12 13v7', rooms: 'M4 5h6v6H4zM14 5h6v6h-6zM4 15h6v4H4zM14 15h6v4h-6z',
};
const ic = (n) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${I[n]}"/></svg>`;
const $ = (s, el = document) => el.querySelector(s), $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const stage = $('#stage'), calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---- state ---- */
const S = { v: null, step: 1, count: 5, ink: 'mono', room: 'gartenplaner', focus: 'gartenplaner', filter: '', talk: 0, answers: {}, granted: {}, settled: false };
const VS = [];
const VARIANT = (v) => VS.push(v);
const V = () => VS.find((v) => v.id === S.v);
/* the room that is being set up: base kit plus what was accepted so far */
const hof = () => { const h = ROOM.hofladen; h.emblem = S.answers.emblem || 'crate'; h.items = furnish(['agents:AGENTS.md', ...TALK.filter((t) => t.item && S.answers[t.id]).map((t) => t.item)].join(' ')); return h; };
const room = (id = S.room) => (id === 'hofladen' ? hof() : ROOM[id]);
/* furnishing incl. what was allowed in the chat; {type,name,own,off} */
const itemsOf = (r) => r.items.concat(S.granted[r.id] ? [{ type: 'program', name: r.ask[0], own: true, fresh: true }] : []);
const ownOf = (r) => itemsOf(r).filter((i) => i.own), baseOf = (r) => itemsOf(r).filter((i) => !i.own);
const inAreas = (r) => AREAS.map(([title, types]) => ({ title, items: itemsOf(r).filter((i) => types.includes(i.type)) }));
const allRooms = () => (S.settled ? [hof()] : []).concat(S.count > 5 ? ALL : RICH);
const hit = (r) => { const f = S.filter.trim().toLowerCase(); return !f || [r.id, r.path, r.last, SYMS[r.emblem]?.de, ...ownOf(r).flatMap((i) => [i.name, TYPE_DE[i.type]])].join(' ').toLowerCase().includes(f); };
/* [{title, rooms}] after the search: what needs you first, then by time */
const groups = () => { const all = allRooms().filter(hit), now = all.filter((r) => r.state), out = [{ title: 'Jetzt', rooms: now }]; for (const t of ['Diese Woche', 'Dezember', 'November', 'Älter']) out.push({ title: t, rooms: all.filter((r) => !r.state && r.group === t) }); return out.filter((g) => g.rooms.length); };
const flat = () => groups().flatMap((g) => g.rooms);
const stateDe = (r) => (r.missing ? 'Ordner fehlt' : r.state === 'works' ? 'Snotra arbeitet' : r.state === 'asks' ? 'wartet auf dich' : '');

/* ---- symbols ---- */
const sym = (name, { px = 32, tint = 0, cls = '', title = '' } = {}) => `<svg class="sym ${tint ? 't' + tint : ''} ${px < 28 ? 'small' : ''} ${cls}" width="${px}" height="${px}" viewBox="0 0 48 48" ${title ? `role="img" aria-label="${esc(title)}"` : 'aria-hidden="true"'}>${(SYMS[name] || SYMS.crate || Object.values(SYMS)[0]).svg}</svg>`;
const emblem = (r, o = {}) => sym(r.emblem, { tint: r.tint, ...o });
/* one piece of furnishing in the colour of its kind; "everywhere" has no accent, "only here" carries it */
const itemSym = (i, o = {}) => sym(i.type, { ...o, tint: 0, cls: `${i.own ? 'own' : 'base'} ${KIND_CLS[i.type]} ${i.off ? 'off' : ''} ${o.cls || ''}`, title: `${TYPE_DE[i.type]}: ${i.name}${i.own ? ', hier' : i.off ? ', hier aus' : ''}` });
const itemText = (i) => (i.name === TYPE_DE[i.type] ? i.name : i.type === 'skill' ? `Skill ${i.name}` : i.name);

/* ---- the app as it looks today ---- */
const lights = '<span class="lights"><i></i><i></i><i></i></span>';
const titlebar = (left = '') => `<div class="tb">${lights}${left}<span class="r">Snotra Agent ${ic('chat')}${ic('clock')}</span></div>`;
const treeHTML = (r) => `<div class="tree">${r.tree.split(',').map((l) => `<div class="${l[0] === 's' ? 'sel' : ''}">${ic(l[0] === 'd' ? 'folder' : 'file')}<span>${l.slice(2)}</span></div>`).join('')}</div>`;
const treeFoot = `<div class="lf">${ic('chat')}${ic('gear')}</div>`;
const treeHead = (r) => `<div class="lh"><div><b>${r.id}</b><small>${r.full}</small></div></div>`;
const docHTML = (r) => `<div class="mh">${r.file}<span>Preview</span></div><div class="doc">${r.doc}</div>`;
const composerOf = (r) => `<div class="comp">Nachricht …<div class="pl"><span class="pill">gpt-5</span><span class="pill">${(itemsOf(r).find((i) => i.type === 'mode') || { name: 'Intelligent' }).name}</span></div><span class="send">${ic('up')}</span></div>`;
const composer = composerOf({ id: '', items: [] });
const chatHTML = (r, extra = '') => `<div class="ch"><i class="dot"></i><span>${r.fresh ? 'Neuer Chat' : r.open}</span></div><div class="msgs">${r.fresh ? `<div>Der Raum ist eingerichtet. Womit fangen wir an?</div><div class="starts"><button class="btn" data-go="4">Aushang für Samstag schreiben</button><button class="btn" data-go="4">Preise mit der Vorwoche vergleichen</button></div>` : `<div class="q">${r.q}</div><div class="t">${ic('file')}${r.tool}</div><div>${r.a}</div>`}${extra}</div>${composerOf(r)}`;
/* the approval card of step 4: [data-allow] grants, [data-undo] takes back, [data-deny] */
const askCard = (r) => (S.granted[r.id] ? `<div class="t granted">${ic('check')}<span><b>${r.ask[0]}</b> gehört jetzt zu diesem Raum. <button class="link" data-undo>Rückgängig</button></span></div>` : `<div class="ask"><b>${r.ask[1]}</b><br><span class="muted">Gilt immer in diesem Raum, sonst nirgends.</span><div class="acts"><button class="btn p" data-allow>Erlauben</button><button class="btn" data-deny>Ablehnen</button></div></div>`);
/* the whole window; o: title, left, mid, right, over (html), bare (no title bar) */
const app = (r, o = {}) => `<div class="app">${o.bare ? '' : titlebar(o.title ?? `<span class="nm">${r.id}</span>`)}<div class="left">${o.left ?? treeHead(r) + treeHTML(r) + treeFoot}</div><div class="mid">${o.mid ?? docHTML(r)}</div><div class="right">${o.right ?? chatHTML(r)}</div>${o.over ?? ''}</div>`;

/* ---- motion ---- */
const EASE = 'cubic-bezier(.2,.8,.2,1)', INOUT = 'cubic-bezier(.65,0,.2,1)';
let k = 1, run = 0, busy = false;
const anim = (el, frames, ms = 400, easing = EASE, delay = 0) => { if (!el || calm()) return Promise.resolve(); return el.animate(frames, { duration: ms, easing, delay, fill: 'both' }).finished.catch(() => {}); };
/* position in stage pixels (1280 × 800), whatever the zoom */
const rect = (el) => { const r = el.getBoundingClientRect(), s = stage.getBoundingClientRect(); return { x: (r.left - s.left) / k, y: (r.top - s.top) / k, w: r.width / k, h: r.height / k }; };
/* lets `el` start where and as big as `from` (a rect) was and move to its own place; for shared elements */
const flyFrom = (el, from, ms = 560, easing = INOUT) => { const t = rect(el); el.style.transformOrigin = '0 0'; return anim(el, [{ transform: `translate(${from.x - t.x}px,${from.y - t.y}px) scale(${from.w / t.w},${from.h / t.h})` }, { transform: 'none' }], ms, easing); };
/* a copy of `el` flies to the rect `to` and vanishes there; resolves on arrival */
const flyTo = async (el, to, ms = 760) => { const f = rect(el), c = el.cloneNode(true); c.style.cssText += `;position:absolute;left:${f.x}px;top:${f.y}px;width:${f.w}px;height:${f.h}px;margin:0;z-index:50;pointer-events:none`; stage.append(c); const s = to.w / f.w, dx = to.x - f.x, dy = to.y - f.y; c.style.transformOrigin = '0 0'; await anim(c, [{ transform: 'none' }, { transform: `translate(${dx * .5}px,${dy * .6 - 50}px) scale(${1 + (s - 1) * .4})`, offset: .5 }, { transform: `translate(${dx}px,${dy}px) scale(${s})` }], ms, INOUT); c.remove(); };

/* ---- moving between the four moments ---- */
const layer = (html) => { const d = document.createElement('div'); d.className = `layer ${S.v} step${S.step}`; d.innerHTML = html; return d; };
async function go(step, o = {}) {
  const my = ++run, old = o.fresh ? null : $(':scope > .layer:last-of-type', stage), from = S.step;
  if (o.fresh) stage.replaceChildren();
  if (o.room) S.room = S.focus = o.room; if (step !== 1) S.filter = '';
  if (step === 2 && S.room === 'hofladen') S.settled = true;
  if (step === 3 && from !== 3 && !o.keep) { S.talk = 0; S.answers = {}; S.settled = false; }
  if (step !== 1 && step !== 3 && !ROOM[S.room]) S.room = 'gartenplaner';
  if (step === 1) S.focus = flat().some((r) => r.id === S.room) ? S.room : flat()[0]?.id ?? 'new';
  S.step = step; busy = true; const next = layer(V().views[step](S)); frame();
  try {
    if (!old) { stage.append(next); if (V().mounted) V().mounted(step, next); }
    else if (V().enter && (step === 2 || step === 4 || step === 1 || step === 3) && (await V().enter({ old, next, from, step, room: S.room, append: () => { stage.append(next); if (V().mounted) V().mounted(step, next); } })) !== false) { /* the variant did it */ }
    else { if (!next.isConnected) { stage.append(next); if (V().mounted) V().mounted(step, next); } await anim(next, [{ opacity: 0 }, { opacity: 1 }], 260); }
  } catch (e) { console.error('enter failed', e); if (!next.isConnected) stage.append(next); }
  if (my !== run) return;
  $$(':scope > *', stage).forEach((e) => { if (e !== next) e.remove(); });
  next.getAnimations({ subtree: true }).forEach((a) => { if (!(a instanceof CSSAnimation) && !(a instanceof CSSTransition)) a.cancel(); });
  busy = false;
}
/* redraws the view in place: keeps scroll positions and the keyboard focus */
function redraw() {
  const l = $(':scope > .layer:last-of-type', stage); if (!l) return; const keep = $$('[data-scroll]', l).map((e) => [e.dataset.scroll, e.scrollTop, e.scrollLeft]), a = document.activeElement, id = a?.id, key = a && l.contains(a) && ['room', 'pick', 'yes', 'switch'].map((n) => a.dataset[n] && `[data-${n}="${a.dataset[n]}"]`).find(Boolean), pos = a?.selectionStart;
  l.innerHTML = V().views[S.step](S); keep.forEach(([n, t, x]) => { const e = $(`[data-scroll="${n}"]`, l); if (e) { e.scrollTop = t; e.scrollLeft = x; } });
  const f = (id && l.querySelector('#' + id)) || (key && $(key, l)); if (f) { f.focus({ preventScroll: true }); if (pos != null && f.setSelectionRange) f.setSelectionRange(pos, pos); }
  if (V().mounted) V().mounted(S.step, l);
}
/* tells the variant what changed: list focus emblem setup grant room. Return false from update() for the plain redraw */
const changed = (what, info) => { if (!V().update || V().update(what, info) === false) redraw(); };
function focusRoom(id, scroll) {
  if (S.focus === id) return; S.focus = id; $$('[data-room]', stage).forEach((e) => { e.classList.toggle('on', e.dataset.room === id); }); changed('focus', id);
  if (scroll) $(`[data-room="${id}"]`, stage)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
/* one answer in the setup talk; value: true/false or an emblem name */
function answer(id, value) { const i = TALK.findIndex((t) => t.id === id); S.answers[id] = value; if (i === S.talk) S.talk++; changed(id === 'emblem' ? 'emblem' : 'setup', id); }
async function allow() { const r = room(); if (V().grant) await V().grant(r); S.granted[r.id] = true; changed('grant', r.id); }

/* ---- events; everything works through data attributes ---- */
let mouse = false; addEventListener('mousemove', () => (mouse = true), true); addEventListener('keydown', () => (mouse = false), true);
stage.addEventListener('mouseover', (e) => { const r = e.target.closest('[data-room]'); if (r && mouse && !busy) focusRoom(r.dataset.room); });
stage.addEventListener('focusin', (e) => { const r = e.target.closest('[data-room]'); if (r && !busy) focusRoom(r.dataset.room); });
stage.addEventListener('click', (e) => {
  const c = (s) => e.target.closest(s); let x;
  if ((x = c('[data-pick]'))) return answer('emblem', x.dataset.pick);
  if ((x = c('[data-yes]'))) return answer(x.dataset.yes, true); if ((x = c('[data-no]'))) return answer(x.dataset.no, false);
  if ((x = c('[data-toggle]'))) return answer(x.dataset.toggle, !S.answers[x.dataset.toggle]);
  if (c('[data-enter]')) return go(2, { room: 'hofladen' });
  if (c('[data-allow]')) return allow(); if (c('[data-undo]')) { delete S.granted[S.room]; return changed('grant', S.room); }
  if ((x = c('[data-deny]'))) { x.closest('.ask').innerHTML = `<span class="muted">Abgelehnt. Snotra versucht es ohne ${room().ask[0]}.</span>`; return; }
  if ((x = c('[data-switch]'))) { if (x.dataset.switch !== S.room) { const was = S.room; S.room = S.focus = x.dataset.switch; changed('room', was); } return; }
  if ((x = c('[data-room]'))) { if (x.dataset.room === 'new') return go(3); if (ROOM[x.dataset.room]?.missing) return; return go(S.step === 4 ? 4 : 2, { room: x.dataset.room }); }
  if ((x = c('[data-go]'))) return go(+x.dataset.go, S.step === 1 && x.dataset.go === '2' && ROOM[S.focus] && !ROOM[S.focus].missing ? { room: S.focus } : {});
});
stage.addEventListener('input', (e) => { if (e.target.id === 'find') { S.filter = e.target.value; S.focus = flat()[0]?.id ?? 'new'; changed('list'); } });
document.addEventListener('keydown', (e) => {
  if (e.target.closest?.('.bar')) return; const list = $$('[data-room]', stage), inFind = e.target.id === 'find';
  if (/^Arrow/.test(e.key) && list.length && !(inFind && /Left|Right/.test(e.key))) { /* nearest neighbour in that direction, works for lists and grids */
    const cur = list.find((b) => b.dataset.room === S.focus) || list[0], c = cur.getBoundingClientRect(), cx = c.left + c.width / 2, cy = c.top + c.height / 2, hor = /Left|Right/.test(e.key), sg = /Right|Down/.test(e.key) ? 1 : -1;
    const best = list.filter((b) => b !== cur).map((b) => { const r = b.getBoundingClientRect(), dx = r.left + r.width / 2 - cx, dy = r.top + r.height / 2 - cy, a = (hor ? dx : dy) * sg, o = Math.abs(hor ? dy : dx); return { b, a, d: a + o * 2.2 }; }).filter((n) => n.a > 4).sort((a, b) => a.d - b.d)[0];
    if (best) { e.preventDefault(); focusRoom(best.b.dataset.room, true); if (!inFind) $(`[data-room="${S.focus}"]`, stage)?.focus({ preventScroll: true }); } return;
  }
  if (e.key === 'Enter' && list.length && (inFind || e.target === document.body)) return S.focus === 'new' ? go(3) : ROOM[S.focus]?.missing ? null : go(S.step === 4 ? 4 : 2, { room: S.focus });
  if (e.key === 'Escape') { if (S.filter) { S.filter = ''; S.focus = flat()[0].id; return changed('list'); } if (S.step !== 1) return go(1); }
  if ((e.metaKey || e.ctrlKey) && /^[1-9]$/.test(e.key) && (S.step === 2 || S.step === 4)) { const r = flat()[e.key - 1]; if (r && r.id !== S.room) { e.preventDefault(); const was = S.room; S.room = S.focus = r.id; changed('room', was); } return; }
  if (S.step === 1 && !inFind && e.key.length === 1 && /\S/.test(e.key) && !e.metaKey && !e.ctrlKey && !e.altKey) $('#find', stage)?.focus();
});

/* ---- the frame around the mockup ---- */
const STEPS = { 1: 'Öffnen', 2: 'Betreten', 3: 'Einrichten', 4: 'Benutzen' };
const seg = (id, label, items) => { $('#' + id).innerHTML = items.map(([v, t]) => `<button data-v="${v}">${t}</button>`).join(''); $('#' + id).setAttribute('aria-label', label); };
function frame() {
  const on = (id, v) => $$(`#${id} button`).forEach((b) => b.setAttribute('aria-pressed', b.dataset.v === String(v))); on('vars', S.v); on('steps', S.step); on('count', S.count); on('ink', S.ink);
  document.documentElement.dataset.ink = S.ink; $('#cap').innerHTML = `<b>${V().name}, ${STEPS[S.step]}.</b> ${V().caps[S.step]}`;
  try { history.replaceState(null, '', `#${S.v}/${S.step}/${S.count}/${S.ink}/${document.documentElement.dataset.theme}/${S.room}`); } catch { /* file:// */ }
}
function start() {
  seg('vars', 'Alternative', VS.map((v, i) => [v.id, `${i + 1} ${v.name}`])); seg('steps', 'Moment', Object.entries(STEPS)); seg('count', 'Anzahl Räume', [[5, '5 Räume'], [40, '40 Räume']]); seg('ink', 'Farbe', [['mono', 'Blau'], ['color', 'Farbig']]);
  $('#theme').innerHTML = ic('moon'); $('#again').innerHTML = ic('play');
  const pick = (id, f) => ($('#' + id).onclick = (e) => { const b = e.target.closest('button'); if (b) f(b.dataset.v); });
  pick('vars', (v) => { if (v === S.v) return; S.v = v; go(S.step, { fresh: true }); }); pick('steps', (v) => { if (+v === S.step) return; const n = { room: +v === 2 && S.step === 1 && S.focus !== 'new' && !ROOM[S.focus]?.missing ? S.focus : undefined }; go(+v, n); });
  pick('count', (v) => { S.count = +v; if (!allRooms().some((r) => r.id === S.room)) S.room = 'gartenplaner'; go(S.step, { fresh: true, keep: true }); }); pick('ink', (v) => { S.ink = v; frame(); });
  $('#theme').onclick = () => { const d = document.documentElement.dataset; d.theme = d.theme === 'dark' ? 'light' : 'dark'; frame(); };
  $('#again').onclick = () => { Object.assign(S, { filter: '', talk: 0, answers: {}, granted: {}, settled: false, room: 'gartenplaner', focus: 'gartenplaner' }); const s = S.step; if (s === 2) { S.step = 1; go(1, { fresh: true }).then(() => setTimeout(() => go(2, { room: S.room }), 450)); } else go(s, { fresh: true }); };
  const fit = () => { k = $('#wrap').clientWidth / 1280; $('#wrap').style.height = 800 * k + 2 + 'px'; stage.style.transform = `scale(${k})`; }; new ResizeObserver(fit).observe($('#frame')); fit();
  const h = location.hash.slice(1).split('/'); S.v = VS.some((v) => v.id === h[0]) ? h[0] : VS[0].id; if (+h[2] === 40) S.count = 40; if (h[3] === 'color') S.ink = 'color'; if (h[4] === 'dark') document.documentElement.dataset.theme = 'dark'; if (ROOM[h[5]] && h[5] !== 'hofladen') S.room = S.focus = h[5];
  go(+h[1] >= 1 && +h[1] <= 4 ? +h[1] : 1, { fresh: true });
}
