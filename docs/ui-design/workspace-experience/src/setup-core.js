/* Core of the setup mockup: model, search, window, frame. Uses the head of core.js (symbols, app shell, motion); the kinds and things are in
   catalog.js; the system's question, chat, rail, tags and symbols in the colour of their kind are in setup-shared.js. See SETUP-CONTRACT.md */
const WAYS = [], LOOKS = {};
const WAY = (w) => WAYS.push(w), LOOK = (l) => (LOOKS[l.id] = l);
const SITS = { neu: 'Neuer Raum', dazu: 'Etwas dazuholen', auf: 'Aufräumen' };
const T = { way: null, look: 'zeichen', sit: 'neu', room: 'hofladen', ink: 'mono' };
const way = () => WAYS.find((w) => w.id === T.way), look = () => LOOKS[T.look];
const START = { neu: 'hofladen', dazu: 'kundenportal', auf: 'kundenportal' };

/* ---- model: what differs in a room. Everything not mentioned is "wie überall" ---- */
let M; // per room: { folder:[thing] the folder brought it, given:[thing] you allowed it, past:[thing] once allowed and taken back, here:Set(id) of the catalogue, off:Set(id), mode, server:'all'|'read'|'off', emblem, log:[{text,before}], talk }
const BYID = Object.fromEntries(CATALOG.map((t) => [t.id, t]));
const resetModel = () => { M = Object.fromEntries(Object.entries(SETUPS).map(([id, s]) => [id, { folder: [...s.folder], given: [...s.given], past: [], here: new Set(s.here), off: new Set(s.off), mode: s.mode, server: 'all', unused: [...(s.unused || [])], when: { ...(s.when || {}) }, log: [], done: id !== 'hofladen', picks: Object.fromEntries(OFFERS.map((o) => [o.key, o.pre])), extra: [], talk: { draft: null, said: [] } }])); };
resetModel();
const rs = (id = T.room) => M[id];
const theRoom = (id = T.room) => { const r = ROOM[id]; return M[id].emblem ? { ...r, emblem: M[id].emblem } : r; };
/* everything the room knows, also what is off or was taken back: the search and the complete view look here */
const known = (rid = T.room) => { const m = M[rid], seen = new Set(), offers = rid === 'hofladen' ? OFFERS.map((o) => find1(o.id, rid)) : []; return [...m.folder, ...m.given, ...m.past, ...offers, ...CATALOG].filter((t) => !seen.has(t.id) && seen.add(t.id)); };
/* a thing by its id, whatever its state; an address, a program or a folder nobody has named yet is made on the spot */
const NEWTHING = { host: 'Adresse erreichen', program: 'Programm benutzen', folder: 'Nebenan lesen', env: 'Variable lesen' };
const find1 = (id, rid = T.room) => { const m = M[rid], o = OFFERS.find((x) => x.id === id), type = id.split(':')[0]; return BYID[id] || [...m.folder, ...m.given, ...m.past].find((t) => t.id === id) || (o && thing(id, { effect: o.effect, desc: o.why })) || (NEWTHING[type] && id.length > type.length + 1 ? thing(id, { effect: NEWTHING[type] }) : undefined); };
/* 'here' only here · 'base' as everywhere · 'offhere' off here, although it is on everywhere or the folder brings it · 'off' off everywhere */
const stateIn = (m, id) => { if (m.off.has(id) || (id === SERVER.id && m.server === 'off')) return 'offhere'; if (m.here.has(id) || [...m.folder, ...m.given].some((t) => t.id === id) || (id.startsWith('mode:') && m.mode === id.slice(5))) return 'here'; return BYID[id]?.base ? 'base' : 'off'; };
const stateOf = (id, rid = T.room) => stateIn(M[rid], id), isOn = (id, rid) => ['here', 'base'].includes(stateOf(id, rid));
/* how a thing got here, as far as the app knows it: 'ordner' brought by the folder · 'du' allowed or switched on by you */
const originOf = (id, rid = T.room) => (M[rid].folder.some((t) => t.id === id) ? 'ordner' : 'du');
const whenOf = (id, rid = T.room) => M[rid].when[id] || '';
const snap = (m) => ({ ...m, folder: [...m.folder], given: [...m.given], past: [...m.past], here: new Set(m.here), off: new Set(m.off), unused: [...m.unused], when: { ...m.when }, picks: { ...m.picks }, extra: [...m.extra], log: [...m.log] });
/* the one rule when the system asks: an address, a program or a folder outside is about to be on that is off now, also when it comes back.
   Never for skills, web search, rules, servers or modes, and never for anything that restricts */
const needsYes = (id, rid = T.room) => ['host', 'program', 'folder'].includes(id.split(':')[0]) && !isOn(id, rid);
/* every change goes through here: it can be taken back, and it is written down */
function change(text, fn, rid = T.room) { const before = snap(M[rid]); fn(M[rid]); M[rid].log.unshift({ text, before }); paint('changed', text); }
/* taking back asks like any other way of allowing; taking back "Betreten" leads to the new room again */
function undo(rid = T.room) {
  const l = M[rid].log[0]; if (!l) return; const { before } = l, back = [...before.given.map((t) => t.id), ...before.here, ...M[rid].off].filter((id) => ['here', 'base'].includes(stateIn(before, id)));
  askSystem(back, () => { M[rid] = before; if (!before.done) Object.assign(T, { sit: 'neu', room: rid }); paint('undone', l.text); });
}
const onIn = (m, id, rid) => { if (id === SERVER.id) m.server = 'all'; else if (id.startsWith('mode:')) m.mode = id.slice(5); else if (m.off.has(id)) m.off.delete(id); else if (stateIn(m, id) === 'off') { if (BYID[id]) m.here.add(id); else { m.given.push(find1(id, rid)); m.past = m.past.filter((t) => t.id !== id); } } m.when[id] = 'gerade eben'; };
const offIn = (m, id) => { if (id === SERVER.id) m.server = 'off'; else if (id.startsWith('mode:')) m.mode = null; else if (BYID[id]?.base || m.folder.some((t) => t.id === id)) m.off.add(id); else { m.here.delete(id); m.past.push(...m.given.filter((t) => t.id === id)); m.given = m.given.filter((t) => t.id !== id); } m.unused = m.unused.filter((x) => x !== id); delete m.when[id]; };
/* turnOn does not ask: call it through askSystem(id, () => turnOn(id)), which asks only when it has to */
const turnOn = (id, rid = T.room) => change(`${find1(id, rid).name} ist hier an`, (m) => onIn(m, id, rid), rid);
const turnOff = (id, rid = T.room) => change(id.startsWith('mode:') ? 'Hier gilt wieder Intelligent' : `${find1(id, rid).name} ist hier aus`, (m) => offIn(m, id), rid);
const asEverywhere = (id, rid = T.room) => (stateOf(id, rid) === 'offhere' ? turnOn(id, rid) : turnOff(id, rid));
/* several unused things in one go, one entry in the log */
const putAway = (ids = M[T.room].unused, rid = T.room) => { const l = ids.filter((id) => isOn(id, rid)); if (l.length) change(`${three(l.map((id) => find1(id, rid).name))} weggeräumt`, (m) => { l.forEach((id) => offIn(m, id)); m.unused = []; }, rid); };
/* the server: in a room it only goes down. What it means in words is part of the control */
const STOPS = [['off', 'Aus'], ['read', 'Nur lesen'], ['all', 'Wie überall']];
const setServer = (v, rid = T.room) => change({ off: 'Jira und Confluence ist hier aus', read: 'Jira und Confluence liest hier nur', all: 'Jira und Confluence gilt wieder wie überall' }[v], (m) => { m.server = v; }, rid);
const serverSays = (v) => ({ off: `Alle ${SERVER.on.r + SERVER.on.w} Werkzeuge sind hier aus.`, read: `${SERVER.on.r} bleiben an, ${SERVER.on.w} schreibende sind hier aus. Neue schreibende bleiben draußen.`, all: `${SERVER.on.r + SERVER.on.w} von 60 Werkzeugen sind an, so wie du es überall eingestellt hast.` })[v];

/* ---- words for things and amounts, the same everywhere ---- */
const three = (a) => (a.length <= 3 ? a.join(', ').replace(/, ([^,]*)$/, ' und $1') : `${a.slice(0, 2).join(', ')} und ${a.length - 2} weitere`);
const plainName = (t) => t.name.replace(/^\.\.\//, '');
/* what one thing is called, second line of a row: "Skill docx", "Adresse pypi.org", "Gedächtnis dieses Raums, 12 Einträge" */
const called = (t) => (t.type === 'folder' ? `Ordner ${plainName(t)}, liegt nebenan` : ['memory', 'agents', 'chats'].includes(t.type) ? t.name + (t.count ? `, ${t.count} Einträge` : '') : `${TYPES[t.type][1]} ${t.name}`);
/* "2 Programme und 5 Adressen" */
const amounts = (l) => { const by = {}; l.forEach((t) => (by[t.type] ||= []).push(t)); return Object.entries(by).map(([type, x]) => (type === 'memory' ? `${x[0].count} Einträge` : x.length === 1 ? (type === 'agents' ? 'AGENTS.md' : `1 ${TYPES[type][1]}`) : `${x.length} ${TYPES[type][2]}`)).join(' und '); };
/* a rule is read along always, or only its title until it applies */
const loadedOf = (t) => (t.type !== 'rules' ? '' : t.always ? 'Immer' : 'Wenn sie greift');

/* ---- what is different, in few lines: what is off or behaves differently by name, what was added by kind ---- */
/* what the room has for itself and what is on, in the order of the kinds */
const byType = (a, b) => Object.keys(TYPES).indexOf(a.type) - Object.keys(TYPES).indexOf(b.type);
const things = (rid = T.room) => { const m = M[rid]; return [...m.folder, ...m.given, ...[...m.here].map((id) => BYID[id])].filter((t) => !m.off.has(t.id)).sort(byType); };
/* { anders:[line], dazu:[line] }, line = { key, kind, type, title, sub, ids, n }; at most 8 lines together */
const diff = (rid = T.room) => {
  const m = M[rid], t = things(rid), anders = [], dazu = [], off = [...m.off].map((id) => find1(id, rid));
  const line = (key, type, title, sub, l) => ({ key, type, kind: kindOf(type).id, title, sub, ids: l.map((x) => x.id), n: l.length });
  if (m.mode) anders.push(line('mode', 'mode', 'Fragt bei jedem Schritt', 'überall gilt Intelligent', [find1(`mode:${m.mode}`, rid)]));
  if (m.server !== 'all') anders.push(line('server', 'mcp', `Jira und Confluence · hier ${m.server === 'off' ? 'aus' : 'nur lesen'}`, serverSays(m.server).split('.')[0], [BYID[SERVER.id]]));
  if (off.length) anders.push({ ...line('off', off[0].type, `${three(off.map(plainName))} · hier aus`, off.length === 1 ? off[0].effect : '', off), off: true });
  if (t.length <= 6) t.forEach((x) => dazu.push(line(x.id, x.type, x.effect, called(x), [x])));
  else for (const k of KINDS) {
    const l = t.filter((x) => x.fach === k.id); if (!l.length) continue;
    const from = l.every((x) => originOf(x.id, rid) === 'ordner') && ['skill', 'rules'].includes(k.id) ? ' aus dem Ordner' : '';
    dazu.push(l.length === 1 ? line(k.id, l[0].type, l[0].effect, called(l[0]), l) : line(k.id, l[0].type, amounts(l) + from, three(l.map(plainName)), l));
  }
  /* too many: the two that Snotra always reads along become one, then the small ones at the end */
  const join = (i, j, title, sub) => { const [a, b] = [dazu[i], dazu[j]]; dazu[i] = { ...a, key: 'mehr', title, sub, ids: [...a.ids, ...b.ids], n: a.n + b.n }; dazu.splice(j, 1); }, at = (key) => dazu.findIndex((l) => l.kind === key);
  if (anders.length + dazu.length > 8 && at('memory') >= 0 && at('agents') >= 0) join(at('memory'), at('agents'), 'Gedächtnis und AGENTS.md', 'liest Snotra hier immer mit');
  while (anders.length + dazu.length > 8 && dazu.length > 1) { const n = dazu.length, names = [...dazu[n - 2].ids, ...dazu[n - 1].ids].map((id) => plainName(find1(id, rid))); join(n - 2, n - 1, `${names.length} weitere Dinge`, three(names)); }
  return { anders, dazu };
};
/* one object per type for pictures and racks: { type, kind, cls, n, label, names, ids }. n 1 → once, 2 → twice, 3+ → a stack of three with the number.
   The memory is one object, its label says how many entries it has */
const kinds = (rid = T.room, extra = []) => { const by = {}; [...things(rid), ...extra].forEach((x) => (by[x.type] ||= []).push(x)); if (M[rid].mode) by.mode = [find1('mode:' + M[rid].mode, rid)]; const order = ['program', 'folder', 'host', 'env', 'mcp', 'image', 'chats', 'skill', 'mode', 'rules', 'memory', 'agents', 'web', 'files', 'shell']; return Object.entries(by).sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0])).map(([type, l]) => ({ type, kind: kindOf(type).id, cls: kindOf(type).cls, n: l.length, label: type === 'memory' ? `${l[0].count} Einträge` : l.length === 1 ? l[0].name : `${l.length} ${TYPES[type][2]}`, names: l.map((x) => x.name + (x.count ? `, ${x.count} Einträge` : '')), ids: l.map((x) => x.id) })); };
/* one sentence for the head of a room */
const inShort = (rid = T.room) => { const m = M[rid], a = []; if (m.off.size) a.push(`ohne ${three([...m.off].map((id) => plainName(find1(id, rid))))}`); if (m.server !== 'all') a.push(m.server === 'off' ? 'ohne Jira und Confluence' : 'Jira und Confluence nur lesen'); if (m.mode) a.push('fragt bei jedem Schritt'); return a.length ? cap(a.join(', ')) : things(rid).length ? '' : 'Alles wie überall'; };
/* the complete view: every kind with its content in this room, and in few words what is special here.
   here/base/off/rest by state; says: "hier dazu: 9 Skills" · "hier aus: Websuche" · "nur lesen" · "wie überall"; cost: what is read along, where that explains something */
const faecher = (rid = T.room) => FAECHER.map((f) => {
  const m = M[rid], all = known(rid).filter((t) => t.fach === f.id).sort(byType), by = (st) => all.filter((t) => stateOf(t.id, rid) === st), here = by('here'), base = by('base'), off = by('offhere'), rest = by('off'), a = [];
  if (off.length) a.push(`hier aus: ${three(off.map(plainName))}`); if (f.id === 'mcp' && m.server === 'read') a.push('nur lesen');
  if (here.length) a.push(f.id === 'app' ? 'fragt bei jedem Schritt' : f.id === 'agents' ? 'liegt im Ordner' : `${off.length ? 'dazu' : 'hier dazu:'} ${here.length === 1 && !here[0].count ? plainName(here[0]) : amounts(here)}`);
  const on = SERVER.on.r + (m.server === 'all' ? SERVER.on.w : 0), cost = f.id === 'skill' ? `Von ${here.length + base.length} Skills liest Snotra immer nur Titel und Kurzbeschreibung.` : f.id === 'mcp' && m.server !== 'off' ? `${on} von 60 Werkzeugen gehen bei jeder Nachricht mit.` : '';
  return { ...f, all, here, base, off, rest, cost, special: a.length > 0, says: a.join(', ') || (base.length || f.id === 'app' ? 'wie überall' : f.id === 'agents' ? 'keine' : 'aus, wie überall') };
});
/* the quiet row Einstellungen: [{ type, name, value, here }] */
const settingsOf = (rid = T.room) => [{ type: 'mode', name: 'Modus', value: M[rid].mode || 'Intelligent', here: !!M[rid].mode }, { type: 'model', name: 'Modell', value: 'gpt-5', here: false }, { type: 'sandbox', name: 'Sandbox', value: 'an', here: false }];

/* ---- the search: word beginnings, everyday words, what the thing does, and the names of the kinds. At most 5 answers ---- */
const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
/* "E-Mail" is found as "email" and as "mail" */
const bits = (s) => norm(s).split(/[^a-z0-9.ß-]+/).flatMap((w) => (/.-./.test(w) ? [w, w.replace(/-/g, ''), ...w.split('-')] : [w])).filter(Boolean);
const wordsOf = (q) => norm(q).split(/[^a-z0-9.ß-]+/).map((x) => x.replace(/^[-.]+|[-.]+$/g, '')).filter((x) => x.length > 1);
const starts = (text, x) => { const y = x.replace(/-/g, ''); return bits(text).some((p) => p.startsWith(x) || p.startsWith(y)); };
const mark = (text, q) => { const w = wordsOf(q); return text.split(/(\s+|-|\/)/).map((p) => (w.some((x) => norm(p).startsWith(x)) ? `<mark>${esc(p)}</mark>` : esc(p))).join(''); };
/* the row of KINDWORDS a word stands for; half of the word is enough, from the fourth letter on */
const kindWord = (x) => KINDWORDS.find((k) => k.words.includes(x)) || (x.length > 3 && KINDWORDS.find((k) => k.words.some((w) => w.startsWith(x) && x.length * 2 >= w.length))) || null;
/* { hits: [{ t, st, server, yes }], more, kind, type }. yes: the system will ask. kind: the row of KINDS when the name of a kind was called;
   type: the part of it that was meant ('folder', 'host', 'model' …). hits can be empty although a kind was found: show the kind then */
const search = (q, rid = T.room) => {
  const w = wordsOf(q); if (!w.length) return { hits: [], more: 0, kind: null };
  const kw = w.map(kindWord), rest = w.filter((x, i) => !kw[i]), said = kw.find(Boolean), whole = said && !rest.length, pool = known(rid), rank = { here: 0, offhere: 1, base: 2, off: 3 };
  const ofKind = (t) => said && (KINDS.some((k) => k.id === said.type) ? t.fach === said.type : t.type === said.type);
  const one = (t, x) => (norm(t.name) === x ? 12 : norm(t.name).startsWith(x) ? 9 : norm(t.effect).startsWith(x) ? 8 : starts(t.name, x) ? 7 : starts(t.effect.split(' ').slice(0, 2).join(' '), x) ? 6 : starts(t.effect, x) ? 5 : starts(t.words, x) ? 4 : !whole && starts(t.desc, x) ? 2 : 0);
  const score = (t, l) => { let s = 0; for (const x of l) { const v = one(t, x); if (!v) return 0; s += v; } return s + (t.type === 'skill' ? .4 : 0) + (t.id === SERVER.id ? .6 : 0) + (t.type === 'rules' ? -2 : 0) + (['program', 'host'].includes(t.type) ? -.6 : 0); };
  const found = (l) => pool.map((t) => ({ t, s: score(t, l) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).map((x) => x.t);
  let l; if (whole) { const mine = pool.filter(ofKind).sort((a, b) => (b.type === said.type) - (a.type === said.type) || rank[stateOf(a.id, rid)] - rank[stateOf(b.id, rid)]); l = [...mine, ...(['folder', 'model', 'sandbox'].includes(said.type) ? [] : found(w).filter((t) => !mine.includes(t)))]; }
  else { l = found(said ? rest : w); const mine = l.filter(ofKind); if (mine.length) l = mine; else if (said) { const all = found(w); if (all.length) l = all; } }
  return { hits: l.slice(0, 5).map((t) => ({ t, st: stateOf(t.id, rid), server: t.id === SERVER.id, yes: needsYes(t.id, rid) })), more: Math.max(0, l.length - 5), kind: whole ? kindOf(said.type) : null, type: whole ? said.type : '' };
};
/* the words for a state, and the one verb a row offers */
const STATE_DE = { base: 'An, wie überall', here: 'Hier an', offhere: 'Hier aus', off: 'Aus' };
const verbOf = (st) => ({ base: 'Hier ausschalten', here: 'Hier ausschalten', offhere: 'Hier einschalten', off: 'Hier einschalten' })[st];

/* ---- the window: rail, tree, document, chat. The look draws rail and head; the way decides what else ---- */
const windowOf = (o = {}) => { const r = theRoom(); return `${titlebar(`<span class="nm">${r.id}</span>`)}${railHTML()}<div class="s-body"><div class="app"><div class="left">${look().head(r, { door: o.door })}${treeHTML(r)}${treeFoot}</div><div class="mid">${o.mid ?? docHTML(r)}</div><div class="right">${o.right ?? roomChat(r)}</div></div></div>${o.over ?? ''}`; };

/* ---- painting: the way redraws its view from the state; focus, scroll and typed text stay ---- */
const view = () => $(':scope > .layer', stage);
function paint(what = 'draw', info) {
  const w = way(), l = view(); if (l && w.update && w.update(what, info, l) === true) return frame2();
  const a = document.activeElement, inside = l && l.contains(a), key = inside && (a.id ? '#' + a.id : a.dataset.f ? `[data-f="${a.dataset.f}"]` : ''), sel = a?.selectionStart, sc = l ? $$('[data-scroll]', l).map((e) => [e.dataset.scroll, e.scrollTop]) : [];
  const n = document.createElement('div'); n.className = `layer ${T.way} ${T.look} sit-${T.sit}`; n.innerHTML = w.view(); stage.replaceChildren(n); keepSystem(n); sc.forEach(([k2, y]) => { const e = $(`[data-scroll="${k2}"]`, n); if (e) e.scrollTop = y; });
  if (key) { const f = $(key, n); if (f) { f.focus({ preventScroll: true }); if (sel != null && f.setSelectionRange) try { f.setSelectionRange(sel, sel); } catch { /* not a text field */ } } }
  if (w.mounted) w.mounted(n, what, info); frame2();
}
/* opens a situation from the frame; the way sets its own state in open(sit) */
function openSit(sit, room) { dropSystem(); T.sit = sit; T.room = room || START[sit]; if (sit === 'neu') resetModel(); else if (!M[T.room].done) T.room = START[sit]; way().open?.(sit); view()?.remove(); paint('open', sit); }
/* another room from the rail. The new one stands there in every situation; as long as nobody has entered it, it shows its first screen */
const goto = (id) => { T.room = id; if (!M[id].done) { T.sit = 'neu'; M[id].extra = []; } else if (T.sit === 'neu') T.sit = 'dazu'; way().open?.(T.sit); paint('room', id); };
/* what moving in switches on: the ticked offers and what was taken along in the new room */
const chosen = (rid = 'hofladen') => [...OFFERS.filter((o) => M[rid].picks[o.key]).map((o) => o.id), ...M[rid].extra].filter((id, i, a) => a.indexOf(id) === i);
/* plain: nothing of it · without: ids the system did not get a yes for. Can be undone like every other change; the new room is there again then */
const moveIn = ({ plain = false, without = [] } = {}) => { const m = M.hofladen; if (m.done) return; const before = snap(m), l = plain ? [] : chosen().filter((id) => !without.includes(id)); l.forEach((id) => onIn(m, id, 'hofladen')); m.done = true; m.log.unshift({ text: 'hofladen ist eingerichtet', before }); T.sit = 'dazu'; paint('movedin', l); toChat(); };
stage.addEventListener('click', (e) => { if (systemClick(e)) return; const g = e.target.closest('[data-goto]'); if (g) return goto(g.dataset.goto); if (e.target.closest('[data-undo]')) return undo(); if (chatClick(e)) return; way().click?.(e, (s) => e.target.closest(s)); });
stage.addEventListener('input', (e) => { if (e.target.id === 'say') return void (rs().talk.draft = e.target.value); way().input?.(e); }); stage.addEventListener('mouseover', (e) => way().hover?.(e)); stage.addEventListener('focusin', (e) => way().focus?.(e));
document.addEventListener('keydown', (e) => { if (systemKey(e) || e.target.closest?.('.bar') || chatKey(e)) return; way().key?.(e); });

/* ---- the frame ---- */
const seg = (id, label, items) => { $('#' + id).innerHTML = items.map(([v, t]) => `<button data-v="${v}">${t}</button>`).join(''); $('#' + id).setAttribute('aria-label', label); };
function frame2() {
  const on = (id, v) => $$(`#${id} button`).forEach((b) => b.setAttribute('aria-pressed', b.dataset.v === String(v))); on('vars', T.way); on('steps', T.sit); on('count', T.look); on('ink', T.ink); document.documentElement.dataset.ink = T.ink; S.ink = T.ink;
  $('#cap').innerHTML = `<b>${way().name}, ${SITS[T.sit]}.</b> ${way().caps[T.sit]}`; try { history.replaceState(null, '', `#${T.way}/${T.sit}/${T.look}/${T.ink}/${document.documentElement.dataset.theme}/${T.room}`); } catch { /* file:// */ }
}
function start() {
  seg('vars', 'Weg', WAYS.map((v, i) => [v.id, `${i + 1} ${v.name}`])); seg('steps', 'Situation', Object.entries(SITS)); seg('count', 'Aussehen', Object.values(LOOKS).map((l) => [l.id, l.name])); seg('ink', 'Farbe', [['mono', 'Blau'], ['color', 'Farbig']]); $('#theme').innerHTML = ic('moon'); $('#again').innerHTML = ic('play');
  const pick = (id, f) => ($('#' + id).onclick = (e) => { const b = e.target.closest('button'); if (b) f(b.dataset.v); });
  pick('vars', (v) => { T.way = v; resetModel(); openSit(T.sit); }); pick('steps', (v) => openSit(v)); pick('count', (v) => { T.look = v; view()?.remove(); paint('look'); }); pick('ink', (v) => { T.ink = v; frame2(); });
  $('#theme').onclick = () => { const d = document.documentElement.dataset; d.theme = d.theme === 'dark' ? 'light' : 'dark'; frame2(); }; $('#again').onclick = () => { resetModel(); openSit(T.sit); };
  const fit = () => { k = $('#wrap').clientWidth / 1280; $('#wrap').style.height = 800 * k + 2 + 'px'; stage.style.transform = `scale(${k})`; }; new ResizeObserver(fit).observe($('#frame')); fit();
  const h = location.hash.slice(1).split('/'); T.way = WAYS.some((w) => w.id === h[0]) ? h[0] : WAYS[0].id; if (LOOKS[h[2]]) T.look = h[2]; else T.look = Object.keys(LOOKS)[0]; if (h[3] === 'color') T.ink = 'color'; if (h[4] === 'dark') document.documentElement.dataset.theme = 'dark';
  openSit(SITS[h[1]] ? h[1] : 'neu', M[h[5]] && (h[1] !== 'neu') ? h[5] : undefined);
}
