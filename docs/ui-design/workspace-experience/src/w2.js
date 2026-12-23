/* Way 2 "Fächer": you see it. Every room is the same rack, and the rack is docs/architecture/agent-text-sources.svg made simple:
   left "Immer dabei", right "Bei Bedarf", one row "Einstellungen" below, every kind always in the same place, in all situations and in
   both looks. A compartment is a heading over switches that exist anyway; nothing here is stored as a group.
   Two sizes of one surface: the door above the file tree opens the rack over the document (the picture above the tree and the chat stay),
   the room's name or picture opens the page with the rack beside the large picture. */
{
  /* ---------- objects: once, twice, or a stack of three with its number, as in looks.js, in the colour of their kind ---------- */
  const f1 = (n) => Math.round(n * 10) / 10;
  const PILE = { skill: { 2: [[0, 0, -5, .97], [15, 0, 3, 1]], 3: [[0, 0, -6, .94], [11, 0, -6, .97], [25, 0, 4, 1]] }, rules: { 2: [[0, 0, -9, .96], [9, 1, 3, 1]], 3: [[-3, 1, -15, .94], [6, 0, -5, .97], [15, 1, 5, 1]] }, host: { 2: [[0, -7, 0, .86], [19, 0, 0, 1]], 3: [[0, -6, 0, .8], [40, -6, 0, .8], [20, 0, 0, 1]] }, folder: { 2: [[0, 0, 0, .84], [21, 0, 0, 1]], 3: [[0, 0, 0, .8], [37, 0, 0, .8], [18, 0, 0, 1]] }, program: { 2: [[0, 0, -8, 1], [17, 0, 4, 1]], 3: [[0, 0, -12, .96], [14, 0, -4, .98], [28, 0, 5, 1]] }, def: { 2: [[0, -2, 0, .86], [17, 0, 0, 1]], 3: [[0, -2, 0, .82], [33, -2, 0, .82], [16, 0, 0, 1]] } };
  const REAR = { rules: '<path class="s4" d="M9.1 7.5L39 5.5L40.9 32.4L33 42L11.6 43.5z"/>' }, step = (n) => Math.min(3, Math.max(1, n || 1)), drawAs = (type) => (type === 'python' ? 'shell' : type);
  const probe = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); probe.style.cssText = 'position:absolute;width:0;height:0'; document.body.append(probe);
  const PILES = {}, pile = (type, n) => (PILES[type + step(n)] ??= (() => {
    const at = step(n) === 1 ? [[0, 0, 0, 1]] : (PILE[type] || PILE.def)[step(n)], { svg } = SYMS[type], parts = at.map(([x, y, a, s], i) => ({ s, rear: i < at.length - 1, at: `translate(${f1(24 + x)} ${f1(43 + y)}) rotate(${a}) scale(${s}) translate(-24 -43)`, svg: (i < at.length - 1 && REAR[type]) || svg }));
    probe.innerHTML = `<g>${parts.map((p) => `<g transform="${p.at}">${p.svg}</g>`).join('')}</g>`; const b = probe.firstChild.getBBox(); probe.innerHTML = ''; return { parts, box: { x: b.x, y: b.y, w: b.width, h: b.height } };
  })());
  /* px: height of a drawing that fills its box. Cut to the object, so it stands on the board. st: own · base · ghost · l-off crossed out · w2-sh the empty shape */
  const objW = (type, n, px) => pile(drawAs(type), n).box.w * px / 48 + (n > 2 ? 8 : 3);
  const obj = (type0, { n = 1, px = 46, st = 'base' } = {}) => {
    const type = drawAs(type0), { parts, box: b } = pile(type, n), u = px / 48, sw = Math.max(1.4, Math.min(2.7, u * 1.7)), m = sw / u / 2 + .3, tag = n > 2 && ['own', 'base'].includes(st), over = tag ? 5 / u : 0, w = b.w + 2 * m + over, h = b.h + 2 * m, fs = 12, lw = (fs * .64 * String(n).length + fs * .72) / u, lh = fs * 1.42 / u;
    const no = tag ? `<g class="l-no" transform="translate(${f1(b.x + b.w + m + over - .8 / u - lw)} ${f1(b.y + b.h + m - .8 / u - lh)})"><rect width="${f1(lw)}" height="${f1(lh)}" rx="${f1(3.5 / u)}" stroke-width="${f1(1.3 / u)}"/><text x="${f1(lw / 2)}" y="${f1(lh / 2 + fs * .36 / u)}" font-size="${f1(fs / u)}">${n}</text></g>` : '';
    const line = `d="M${f1(b.x - m * .4)} ${f1(b.y + b.h * .92)}L${f1(b.x + b.w + m * .4)} ${f1(b.y + b.h * .1)}"`, cut = st === 'l-off' ? `<path class="w2-cut2" style="stroke-width:${f1(5 / u)}" ${line}/><path class="w2-cut" style="stroke-width:${f1(2 / u)}" ${line}/>` : '';
    return `<svg class="sym l-ob ${['own', 'base', 'ghost'].includes(st) ? kindOf(type).cls : ''} ${px < 30 ? 'small' : ''} ${st}" width="${f1(w * u)}" height="${f1(h * u)}" viewBox="${f1(b.x - m)} ${f1(b.y - m)} ${f1(w)} ${f1(h)}" aria-hidden="true">${parts.map((p) => `<g class="${p.rear ? 'l-re' : ''}" transform="${p.at}" style="--sw:${f1(sw / u / p.s)}">${p.svg}</g>`).join('')}${cut}${no}</svg>`;
  };

  /* ---------- words. Names of kinds, things and amounts come from the core (called, amounts, says) ---------- */
  const and = (a) => a.join(', ').replace(/, ([^,]*)$/, ' und $1');
  /* three folders side by side would all say "Nebenan lesen" */
  const title = (t) => (t.type === 'folder' && t.effect === 'Nebenan lesen' ? `Ordner ${plainName(t)} lesen` : t.effect);
  /* what a skill or program is about, for a line of names: its effect up to the last noun. "Termine lesen und eintragen" → "Termine" */
  const about = (t) => (['skill', 'program'].includes(t.type) ? t.effect.match(/^.*\p{Lu}[\p{L}-]*/u)?.[0] || t.effect : plainName(t));
  /* one sentence for someone who opens a compartment for the first time */
  const FOR = { memory: 'Was Snotra sich gemerkt hat. Liest es bei jeder Nachricht mit.', rules: 'Mit „Immer“ liest Snotra die ganze Regel mit, sonst nur den Titel, bis sie greift.', agents: 'Projektanweisungen. Liest Snotra bei jeder Nachricht mit.', files: 'Was Snotra lesen und ändern darf. Ordner außerhalb gibst du einzeln frei.', shell: 'Womit Snotra Befehle ausführt und rechnet, und was es dabei erreichen darf.', web: 'Im Internet suchen und Seiten lesen.', mcp: 'Werkzeuge anderer Dienste.', skill: 'Was Snotra Schritt für Schritt kann.', image: 'Snotra malt Bilder nach deiner Beschreibung.', chats: 'Nachlesen, was du mit Snotra schon besprochen hast.', app: 'Wie Snotra in diesem Raum arbeitet.' };
  /* the reasons of the three offers, short enough for a compartment */
  const WHY = { docx: 'Skill docx, weil 6 Word-Dateien in aushaenge liegen', mode: 'weil andere die Bibliothek mitbenutzen', fotos: 'AGENTS.md verweist darauf' };
  const LOOKIN = { skill: 'Skills durchsuchen', rules: 'Regeln durchsuchen', shell: 'Programme und Adressen durchsuchen' };

  /* ---------- state of this way ---------- */
  let page, door, fach, q, wide, skip, names, note, told, held, kept, floor, otherdir, fx = null;
  const reset = () => { floor = 0; page = door = names = otherdir = false; fach = q = ''; note = held = kept = null; wide = new Map(); skip = new Set(); };
  reset();
  const zei = () => T.look === 'zeichen', neu = () => T.sit === 'neu' && !M.hofladen.done, MODE = 'mode:Immer fragen';
  const offerIn = (fid) => (neu() ? OFFERS.find((o) => kindOf(o.id).id === fid) : null), offerBy = (id) => OFFERS.find((o) => o.id === id);
  const picked = (id) => { const o = offerBy(id); return o ? rs().picks[o.key] : rs().extra.includes(id); };
  const modeOn = () => (neu() ? rs().picks.mode : !!rs().mode), nowOf = (t) => (neu() && picked(t.id) ? 'here' : stateOf(t.id));
  /* a compartment as it is now. In the new room what is ticked counts as on. The server has its own control */
  const inside = (f) => {
    let { here, rest } = f; if (neu()) { here = [...here, ...rest.filter((t) => picked(t.id))]; rest = rest.filter((t) => !picked(t.id)); }
    return { here, base: f.base, off: f.off.filter((t) => t.id !== SERVER.id), rest };
  };
  /* what is said on it, and whether it is something else than everywhere */
  const sayOf = (f, L) => { if (!neu()) return f; if (f.id === 'app') return modeOn() ? { special: true, says: 'fragt bei jedem Schritt' } : f; const mine = L.here.filter((t) => picked(t.id)); return mine.length ? { special: true, says: `hier dazu: ${mine.length === 1 ? plainName(mine[0]) : amounts(mine)}` } : f; };
  /* the same in fewer words where three lines are not enough. The full sentence stays in the label and in the open compartment */
  const fit = (f, says) => {
    const n = f.off.length; if (!n) return says; if (!f.here.length && !f.base.length) return n > 1 ? 'hier alles aus' : f.id === 'agents' ? 'hier aus' : says; if (n < 2 || says.length < 46) return says;
    const names = three(f.off.map(plainName)), less = n > 2 ? `${plainName(f.off[0])} und ${n - 1} weitere` : amounts(f.off); return less.length < names.length ? says.replace(names, less) : says;
  };
  /* something is off or behaves differently, not only added */
  const differs = (f) => f.off.length > 0 || (f.id === 'mcp' && rs().server !== 'all') || (f.id === 'app' && modeOn());

  /* what stands in it. First, always at the same place, the sign of the compartment: solid when something is on, otherwise the empty
     shape it would stand in, as on a tool board. Crossed out when half of it or more is off here: one rule less of seventeen is for the
     words to say. What is only here has the accent */
  const objects = (f, L, room, px) => {
    const count = (l) => l.reduce((a, t) => { const k = drawAs(t.type); a[k] = (a[k] || 0) + 1; return a; }, {}), by = count(L.here), no = count(L.off), p = f.sym, o = offerIn(f.id), open = o && !picked(o.id) ? o.id.split(':')[0] : '';
    if (f.id === 'app') return [{ type: 'mode', st: modeOn() ? 'own' : open ? 'ghost' : 'base' }];
    const a = []; if (f.id === 'mcp') a.push({ type: p, st: { off: 'l-off', read: 'own', all: 'base' }[rs().server] }); else if (no[p] && !by[p] && no[p] >= (count(L.base)[p] || 0)) a.push({ type: p, st: 'l-off' }); else if (!by[p]) a.push({ type: p, st: open === p ? 'ghost' : L.base.length ? 'base' : 'w2-sh' });
    Object.entries(by).sort((x, y) => (y[0] === p) - (x[0] === p) || Object.keys(TYPES).indexOf(x[0]) - Object.keys(TYPES).indexOf(y[0])).forEach(([type, n]) => a.push({ type, n, st: 'own' })); Object.keys(no).filter((type) => type !== p).forEach((type) => a.push({ type, st: 'l-off' })); if (open && open !== p) a.push({ type: open, st: 'ghost' });
    const sum = () => a.reduce((s, x) => s + objW(x.type, x.n || 1, px) + 8, -8), all = a.length; while (a.length > 1 && sum() > room) a.splice(open && a.at(-1).st === 'ghost' ? 0 : a.length - 1, 1);
    /* no room for what is special: then the sign says that there is something */
    if (a.length < all && a[0].st === 'base' && by[Object.keys(by)[0]]) a[0].st = 'own'; return a;
  };
  const standing = (f, L, room, px) => { const l = objects(f, L, room, px), w = l.length === 1 ? objW(l[0].type, l[0].n || 1, px) : 0; return l.map((o) => `<i class="w2-o" data-o="${o.type}">${obj(o.type, { ...o, px: w > room ? px * room / w : px })}</i>`).join(''); };

  /* ---------- the search: it finds the compartment, and inside of it the thing. One field, it stands where you are looking ---------- */
  const found = () => { if (!wordsOf(q).length) return null; const { hits, kind } = search(q), by = {}; hits.forEach((h) => (by[h.t.fach] ||= []).push(h.t)); if (kind) by[kind.id] ||= []; return { by, best: kind ? null : hits[0]?.t || null, first: kind?.id || hits[0]?.t.fach || '' }; };
  /* everything in one compartment that fits the word: what the search of the core found first, then the rest of it */
  const within = (f) => { const w = wordsOf(q); if (!w.length || search(q).kind?.id === f.id) return null; const l = (found()?.by[f.id] || []).filter((t) => f.all.includes(t)); return [...l, ...f.all.filter((t) => !l.includes(t) && w.every((x) => starts(`${t.effect} ${t.name} ${t.words}`, x)))].filter((t) => t.id !== SERVER.id); };
  const STATE = { here: 'ist hier schon an', base: 'ist schon an, wie überall', offhere: 'ist hier aus', off: 'ist aus' }, SHORT = { here: 'hier an', base: 'an, wie überall', offhere: 'hier aus', off: 'aus' };

  /* ---------- the rack: the graphic, simplified ---------- */
  const tick = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5.5 12.8 4.2 4.2L18.5 8"/></svg>', nb = (s) => esc(s).replace(/(\d) (?=\p{L})/gu, '$1\u00a0').replace(/[\w.]+(-[\w.]+)+/g, '<span class="w2-nb">$&</span>');
  const offerRow = (o) => `<button class="w2-t" role="checkbox" aria-checked="${picked(o.id)}" data-offer="${o.key}" data-f="offer-${o.key}"><span class="w2-k">${tick}</span><span><b>${o.effect}</b><small>${WHY[o.key]}</small></span></button>`;
  /* the largest compartment says what is still in it, in the words of the effects. "Termine" is what people look for, not "Abläufe" */
  const offNames = (l) => { const show = [...new Set(l.map(about))].slice(0, !neu() ? 8 : zei() ? 6 : 4); return `<p class="w2-sc"><b>Aus:</b> ${nb(show.join(', '))} und\u00a0${l.length - l.filter((t) => show.includes(about(t))).length}\u00a0weitere</p>${neu() ? '' : `<span class="w2-emp" aria-hidden="true">${obj('skill', { px: 38, st: 'w2-sh' }).repeat(5)}</span>`}`; };
  const cell = (f, hit, room, px) => {
    const L = inside(f), s = sayOf(f, L), o = offerIn(f.id), lit = hit && f.id in hit.by, t = lit && hit.by[f.id][0], best = lit && hit.first === f.id, off = o && !picked(o.id);
    const cls = `w2-c ${f.cls} ${s.special ? 'here' : ''} ${off ? 'sug' : ''} ${differs(f) ? 'dif' : ''} ${hit && !lit ? 'dim' : ''} ${lit ? 'lit' : ''} ${best ? 'best' : ''} ${fach === f.id ? 'on' : ''}`, btn = `class="w2-b" data-fach="${f.id}" data-f="fach-${f.id}" aria-expanded="${fach === f.id}" aria-label="${esc(`${f.name}, ${s.says}`)}"`;
    if (f.id === 'app') { const set = (x, st, text) => `<span class="w2-set ${st === 'own' && !o ? 'on' : ''}">${o && !text && !zei() ? '' : `<i class="w2-o" data-o="${x.type}">${obj(x.type, { px: 34, st })}</i>`}${text || `<span><small>${x.name}</small>${x.value}</span>`}</span>`, l = settingsOf().map((x) => (x.type !== 'mode' ? set(x, 'base') : o ? set(x, off ? 'ghost' : 'own', offerRow(o)) : set(x, modeOn() ? 'own' : 'base'))).join(''); return `<div class="${cls} app" data-cell="app"><button ${btn}><b>${f.name}</b></button>${l}</div>`; }
    const says = t ? `${mark(title(t), q)}: ${SHORT[nowOf(t)]}` : o && !L.here.some((x) => x.id !== o.id && picked(x.id)) ? '' : nb(fit(f, s.says)), more = f.id === 'skill' && L.rest.length > 8 && !t;
    return `<div class="${cls} ${f.id === 'skill' ? 'tall' : ''}" data-cell="${f.id}"><button ${btn}><span class="w2-p">${standing(f, L, room, px)}</span><span class="w2-n"><b>${f.name}</b>${says ? `<small>${says}</small>` : ''}${f.marks.length && !t ? `<span class="w2-tags">${tags(f)}</span>` : ''}${o && f.id !== 'skill' ? '<i class="w2-gap"></i>' : ''}</span></button>${o ? offerRow(o) : ''}${more ? offNames(L.rest) : ''}${f.id === 'skill' && t && hit.by.skill.length > 1 ? `<p class="w2-sc">${hit.by.skill.slice(1).map((x) => `${mark(title(x), q)}: ${SHORT[nowOf(x)]}`).join('<br>')}</p>` : ''}</div>`;
  };
  const left = (room) => (room > 100 ? 92 : 58), rack = (room, px) => { const hit = found(), all = faecher(); return `<div class="w2-rack" role="group" aria-label="Fächer" style="--pw:${room}px;--pl:${left(room)}px">${COLUMNS.map(([when, name, sub]) => { const l = all.filter((f) => f.when === when).map((f) => cell(f, hit, when === 'immer' ? left(room) : room, px)).join(''); return when === 'app' ? l : `<div class="w2-cl ${when}"><p class="w2-ch"><b>${name}</b> <span>${sub}</span></p><div class="w2-col">${l}</div></div>`; }).join('')}</div>`; };
  const field = (label, cls = '') => `<label class="w2-q ${cls}">${ic('search')}<input id="fq" value="${esc(q)}" placeholder="${label}" aria-label="${label}" autocomplete="off" spellcheck="false">${q ? `<button data-clear data-f="clear" aria-label="Suchwort löschen">${ic('x')}</button>` : ''}</label>`;
  const rackField = () => (fach && LOOKIN[fach] ? '<span class="w2-q w2-away" aria-hidden="true"></span>' : field('Suchen, etwa Termine'));
  const askLink = '<button class="w2-link" data-askchat data-f="askchat">Snotra fragen</button>';
  /* the line under the headline answers the search in one sentence */
  const answer2 = (idle) => {
    const h = found(); if (!h) return `<p class="w2-sub" aria-live="polite">${idle}</p>`;
    if (!h.first) return `<p class="w2-sub" aria-live="polite">Für „${esc(q.trim())}“ liegt nichts bereit. ${askLink}</p>`;
    const f = FAECHER.find((x) => x.id === h.first); return `<p class="w2-sub" aria-live="polite">${h.best ? `<strong>${esc(title(h.best))}</strong> ${STATE[nowOf(h.best)]}.` : `Das steht im Fach <strong>${f.name}</strong>.`}${fach === f.id ? '' : ` <span class="w2-nb"><button class="w2-link" data-fach="${f.id}" data-f="go-${f.id}">Fach öffnen</button> <kbd>⏎</kbd></span>`}</p>`;
  };

  /* ---------- an open compartment ---------- */
  const seg3 = (stops, cur, attr, label) => `<div class="w2-seg" role="group" aria-label="${label}">${stops.map(([v, n]) => `<button ${attr}="${v}" data-f="${attr}-${v}" aria-pressed="${cur === v}">${n}</button>`).join('')}</div>`;
  const moreOf = (t, st) => (neu() && offerBy(t.id) ? WHY[offerBy(t.id).key].replace('Skill docx, ', '') : rs().unused.includes(t.id) ? 'in 20 Chats nicht gebraucht' : st === 'offhere' ? [whenOf(t.id) && `seit ${whenOf(t.id)}`, originOf(t.id) === 'ordner' ? 'liegt im Ordner' : 'sonst überall an'].filter(Boolean).join(', ') : st === 'here' ? whenOf(t.id).replace('gerade eben', '') : '');
  const JUST = { here: 'jetzt hier an', base: 'wieder an, wie überall', offhere: 'jetzt hier aus', off: 'jetzt hier aus' };
  /* one thing, one switch. In a compartment of one kind the word for the kind is left out: "kalender", not "Skill kalender" */
  const PURE = ['skill', 'rules'], sw = (on, attr, id, label) => `<button class="w2-s" role="switch" aria-checked="${on}" ${attr}="${esc(id)}" data-f="sw-${esc(id)}" aria-label="${esc(label)}"><i></i></button>`;
  const row = (t, st0, hit) => {
    const st = nowOf(t), on = ['here', 'base'].includes(st), pure = PURE.includes(t.fach), changed = st0 && st0 !== st && !neu() ? JUST[st] : '', more = changed || (hit ? SHORT[st] : '') || moreOf(t, st), name = pure ? plainName(t) : title(t) !== t.effect ? 'Liegt nebenan' : called(t);
    return `<li class="w2-r ${st} ${pure ? 'pure' : ''} ${hit ? 'hit' : ''}" data-row="${esc(t.id)}">${pure || ['memory', 'agents', 'image', 'chats', 'web'].includes(t.fach) ? '' : kindSym(t, { px: 24, st })}<span class="w2-rt"><b>${hit ? mark(title(t), q) : esc(title(t))}</b> <small>${hit ? mark(name, q) : esc(name)}</small>${t.id === 'files:Schreiben' ? ` ${tags(t)}` : ''}${more ? ` <em ${changed ? 'role="status"' : ''}>${esc(more)}</em>` : ''}</span>${t.always ? '<span class="w2-al">Immer</span>' : ''}${sw(on, on ? 'data-off' : st === 'offhere' ? 'data-every' : 'data-on', t.id, `${title(t)}, hier ${on ? 'an' : 'aus'}`)}</li>`;
  };
  /* the groups of an opened compartment, always in this order. A long one starts closed and names what is in it */
  const HEADS = { off: 'Hier aus', folder: 'Liegt im Ordner', here: 'Hier an', base: 'An, wie überall', rest: 'Aus' };
  const az = (a, b) => byType(a, b) || b.always - a.always || title(a).localeCompare(title(b), 'de');
  const hold = (L) => {
    const l = { off: L.off, folder: L.here.filter((t) => originOf(t.id) === 'ordner'), here: L.here.filter((t) => originOf(t.id) !== 'ordner'), base: L.base, rest: L.rest }, open = {};
    Object.keys(l).forEach((x) => (l[x] = l[x].filter((t) => t.id !== SERVER.id).sort((a, b) => !(neu() && offerBy(a.id)) - !(neu() && offerBy(b.id)) || az(a, b))));
    /* on an errand what is off is open and everything that is on already is one line; on the page as much as fits, so that all headings stay in view */
    let n = 0; const errand = (door || neu()) && l.off.length + l.rest.length > 0; Object.keys(l).forEach((x) => { const few = l[x].length < 3; open[x] = few || (errand ? ['off', 'rest'].includes(x) : !n || n + l[x].length <= (PURE.includes(fach) ? 13 : 8)); if (open[x]) n += l[x].length; }); return { l, open };
  };
  const group = (x) => {
    const l = held.l[x], st = { off: 'offhere', folder: 'here', here: 'here', base: 'base', rest: 'off' }[x], k = `${fach}/${x}`; if (!l.length && !(x === 'rest' && fach === 'files')) return '';
    const open = wide.get(k) ?? held.open[x], plus = x === 'rest' && fach === 'files' ? `<li class="w2-r off">${kindSym('folder', { px: 24, st: 'off' })}<span class="w2-rt"><b>Einen anderen Ordner lesen</b> <small>${otherdir ? 'Hier öffnet sich die Ordnerauswahl deines Systems. Im Mockup ist hier Schluss.' : 'Du wählst ihn aus, er darf auch außerhalb liegen'}</small></span>${otherdir ? '' : '<button class="w2-v" data-otherfolder data-f="otherfolder">Auswählen …</button>'}</li>` : '';
    const head = l.length ? `<h4><button data-wide="${k}" data-open="${open}" data-f="wide-${k}" aria-expanded="${open}">${ic('down')}<b>${HEADS[x]}${open ? '' : ':'}</b>${open ? (x === 'rest' && fach === 'skill' ? '<span>Was ein Skill sonst braucht, fragt Snotra im Chat.</span>' : '') : `<span>${esc(three(l.map(about)))}</span>`}</button></h4>` : '';
    return `<section class="w2-g ${open ? 'open' : ''}">${head}${open ? `<ul class="w2-rows">${l.map((t) => row(t, st)).join('')}${plus}</ul>` : ''}</section>`;
  };
  const serverBox = () => { const v = rs().server, all = SERVER.onNames, on = v === 'off' ? [] : v === 'read' ? all.slice(0, SERVER.on.r) : all, off = all.filter((x) => !on.includes(x)), li = (l, w) => (l.length ? `<li><b>${w}</b> ${l.join(', ')}</li>` : ''); return `<div class="w2-box"><h4>${kindSym(SERVER.id, { px: 24, st: v === 'off' ? 'offhere' : v === 'read' ? 'here' : 'base' })}<span><b>Tickets und Wiki bearbeiten</b> <small>Server Jira und Confluence</small></span></h4>${seg3(STOPS, v, 'data-stop', 'Jira und Confluence hier')}<p aria-live="polite">${serverSays(v)}</p>${names ? `<ul class="w2-names">${li(on, off.length ? 'Bleiben an:' : 'An:')}${li(off, 'Hier aus:')}</ul>` : ''}<button class="w2-link" data-names data-f="names">${names ? 'Namen ausblenden' : 'Welche 7 sind das?'}</button></div>`; };
  const modeBox = () => `<div class="w2-box"><h4>${kindSym('mode', { px: 24, st: modeOn() ? 'here' : 'base' })}<span><b>Modus</b></span></h4>${seg3([['all', 'Wie überall'], ['ask', 'Bei jedem Schritt fragen']], modeOn() ? 'ask' : 'all', 'data-mode', 'Wann Snotra hier fragt')}<p aria-live="polite">${modeOn() ? 'Hier fragt Snotra jedes Mal, auch bei dem, was du schon erlaubt hast. Überall sonst gilt Intelligent.' : 'Überall gilt Intelligent: Lesen geht ohne Frage. Vor Änderungen, Befehlen und dem Netz fragt Snotra, außer du hast es schon erlaubt.'}</p></div>
    <ul class="w2-rows">${settingsOf().filter((x) => x.type !== 'mode').map((x) => `<li class="w2-r base">${kindSym(x.type, { px: 24, st: 'base' })}<span class="w2-rt"><b>${x.name}</b> <small>${{ model: `${x.value}, wie überall`, sandbox: 'An, wie überall. Befehle kommen nur an das heran, was du erlaubt hast.' }[x.type]}</small></span></li>`).join('')}</ul>`;
  const noteBar = () => (note ? `<div class="w2-note" role="status">${ic('check')}<p>${note.text}${note.undo ? ' <button class="w2-link" data-undo data-f="undo">Rückgängig</button>' : ''}</p></div>` : '');
  /* a compartment with nothing in it says how something gets in */
  const EMPTY = { agents: 'In diesem Ordner liegt keine. Legst du eine an, steht sie hier.', memory: 'Eigene Fakten hat dieser Raum noch nicht. Sag im Chat „Merk dir …“, dann kommen sie hierher.' };
  const drawer = () => {
    const f = faecher().find((x) => x.id === fach), L = inside(f), s = sayOf(f, L), hits = within(f), h = found(); held ||= hold(L); /* as it was when it was opened: no row moves away under the pointer */
    const away = h ? Object.entries(h.by).filter(([id, l]) => id !== fach && l.length).map(([id, l]) => `<button class="w2-link" data-fach="${id}" data-f="to-${id}">${FAECHER.find((x) => x.id === id).name}</button>: ${esc(title(l[0]))}`) : [], also = away.length ? `<p class="w2-hint">${hits?.length ? 'Auch' : 'Das steht'} im Fach ${away.slice(0, 2).join(', ')}</p>` : '';
    const body = hits ? `${hits.length ? `<ul class="w2-rows">${hits.map((t) => row(t, '', true)).join('')}</ul>` : fach === 'mcp' && h?.by.mcp ? '' : `<p class="w2-none">In ${f.name} passt nichts zu „${esc(q.trim())}“. ${away.length ? '' : askLink}</p>`}${also}` : Object.keys(HEADS).map(group).join('');
    const empty = !neu() && !L.here.length && !L.off.length && EMPTY[f.id] && !hits ? `<p class="w2-none">${EMPTY[f.id]}</p>` : '', any = [...L.base, ...L.here].filter((t) => t.id !== SERVER.id).length;
    const links = door || neu() || ['app', 'mcp', 'memory', 'agents'].includes(f.id) || hits ? '' : `${backOf(L).length || mineOf(L).length ? '<button class="w2-link" data-whole="base" data-f="whole-base">Wieder wie überall</button>' : ''}${any > 1 ? '<button class="w2-link quiet" data-whole="off" data-f="whole-off">Ganzes Fach hier ausschalten</button>' : ''}`, bar = noteBar();
    return `<section class="w2-dr ${f.cls} ${s.special ? 'here' : ''}" tabindex="-1" data-dr aria-label="Fach ${f.name}"><header><span class="w2-p">${standing(f, L, 118, 58)}</span><div><h3>${f.name}${f.marks.length ? `<span class="w2-tags">${tags(f)}</span>` : ''}</h3><p>${f.cost ? f.cost.replace(/^Von \d+/, `Von ${L.here.length + L.base.length}`) : FOR[f.id]}</p></div><button class="w2-x" data-shut data-f="shut" aria-label="Fach schließen">${ic('x')}</button></header>
      ${LOOKIN[f.id] ? `<div class="w2-in">${field(LOOKIN[f.id], 'full')}</div>` : ''}<div class="w2-body" data-scroll="dr-${f.id}">${f.id === 'app' ? modeBox() : `${f.id === 'mcp' ? serverBox() : ''}${f.id === 'agents' && !L.here.length && !L.off.length ? '' : body}${empty}`}</div>${bar || links ? `<footer>${bar}${links ? `<div class="w2-links">${links}</div>` : ''}</footer>` : ''}</section>`;
  };
  const backOf = (L) => L.off, mineOf = (L) => L.here.filter((t) => originOf(t.id) === 'du');

  /* ---------- the three views ---------- */
  const SAYS = { docx: 'Ich lese und schreibe deine Word-Dateien.', mode: 'Ich frage dich bei jedem Schritt.', fotos: 'Ich lese die Fotos nebenan.' };
  const newPortrait = () => {
    const m = rs(), r = theRoom(), more = m.extra.map((id) => find1(id)), off = [...m.off].map((id) => find1(id)), says = [...(things().some((t) => t.type === 'agents') ? ['Ich halte mich an AGENTS.md.'] : []), ...OFFERS.filter((o) => m.picks[o.key]).map((o) => SAYS[o.key]), ...(more.length ? [`Dazu: ${and(more.map(about))}.`] : []), ...(off.length ? [`Ohne ${and(off.map(plainName))}.`] : [])], as = (t, st) => ({ id: t.id, type: t.type, label: plainName(t), st });
    return look().portrait(r, { things: [...things().map((t) => as(t, 'on')), ...OFFERS.map((o) => as(find1(o.id), m.picks[o.key] ? 'on' : 'ghost')), ...more.map((t) => as(t, 'on')), ...off.map((t) => as(t, 'off'))], says: says.length ? says.slice(says.length > 4 && /AGENTS/.test(says[0]) ? 1 : 0).slice(0, 4) : ['Hier ist alles wie überall.', 'Den Rest holst du dazu, wenn du ihn brauchst.'],
      foot: `<p class="w2-pick">Daran erkennst du den Raum</p>${look().picks(TALK[0].choices, r.emblem)}` });
  };
  const newView = () => { const n = chosen().length, any = n || rs().off.size; return `${titlebar('<span class="nm">Neuer Raum</span>')}${railHTML()}<main class="w2-pg neu"><div class="w2-pl"><h2>Drei Fächer habe ich dir für hofladen vorbereitet.</h2>${q ? answer2('') : '<p class="w2-sub">Die Fotos liegen außerhalb, deshalb entscheidest du.</p>'}${rack(zei() ? 112 : 56, zei() ? 42 : 36)}
    <div class="w2-end"><p>${ALREADY.text} Alles andere ist wie überall.</p><div><button class="btn p" data-in data-f="in">${n ? `Mit ${n === 1 ? 'einem Ding' : `${n} Dingen`} betreten` : 'Betreten'}</button>${any ? '<button class="btn" data-plain data-f="plain" data-tip="Ohne Häkchen, alles wie überall">Einfach loslegen</button>' : ''}</div></div></div><div class="w2-pr">${fach ? drawer() : newPortrait()}</div></main>`; };

  /* what is different, in the room's own words, each with the way back */
  const back = (id) => `<button class="w2-v" data-every="${esc(id)}" data-f="say-${esc(id)}">${ic('play')}Wie überall</button>`, say1 = (text, b) => `<span class="w2-say"><span>${text}</span>${b}</span>`;
  /* a room with nothing of its own says what it can do all the same */
  const USUAL = [['skill:xlsx', 'Ich lese Tabellen und PDFs.'], ['web:Websuche', 'Ich suche im Internet.'], [SERVER.id, 'Ich bearbeite Tickets und Wiki-Seiten.'], ['files:Schreiben', 'Ich frage dich, bevor ich etwas ändere.']];
  const pageSays = () => {
    const m = rs(), off = [...m.off].map((id) => find1(id)), now = [...m.off, ...(m.server !== 'all' ? [SERVER.id] : []), ...(m.mode ? [MODE] : [])], undo1 = (id) => `<button class="w2-v" data-undo data-f="say-${esc(id)}">${ic('play')}Rückgängig</button>`;
    /* a line that has just been set right stays where it was, with the way back in it */
    const is = (id) => (id === SERVER.id ? (m.server === 'off' ? 'Jira und Confluence ist hier aus.' : 'Jira und Confluence lese ich hier nur.') : id === MODE ? 'Ich frage bei jedem Schritt.' : `${esc(plainName(find1(id)))} ist hier aus.`);
    const was = (id) => (id === SERVER.id ? 'Jira und Confluence ist wie überall.' : id === MODE ? 'Ich frage wieder wie überall.' : `${esc(plainName(find1(id)))} ist wieder an.`);
    const past = (id) => !now.includes(id) && id !== note?.say;
    let many = kept?.many; kept = [...(kept || []), ...now.filter((id) => !kept?.includes(id))];
    while (!many && kept.length > 4 && kept.some(past)) kept.splice(kept.findIndex(past), 1);
    kept.many = many ||= kept.length > 4;
    const line = (id) => (now.includes(id) ? say1(is(id), back(id)) : say1(was(id), note?.say === id ? undo1(id) : '')), a = (many ? kept.filter((id) => id === SERVER.id || id === MODE) : kept).map(line);
    /* more than four lines: what is off becomes one of them */
    if (many && off.length) a.unshift(say1(`${esc(three(off.map(plainName)))} ${off.length > 1 ? 'sind' : 'ist'} hier aus.`, `<button class="w2-v" data-fach="${off[0].fach}" data-f="say-more">Ansehen</button>`));
    return a.length ? a.slice(0, 4) : things().length ? undefined : USUAL.filter(([id]) => isOn(id)).map(([, x]) => x);
  };
  const unusedBox = () => { const u = rs().unused.filter((id) => isOn(id)); if (!u.length) return ''; const n = u.filter((id) => !skip.has(id)).length; return `<div class="w2-un"><p>In den letzten 20 Chats hier nicht gebraucht:</p><div class="w2-chips">${u.map((id) => `<button data-skip="${esc(id)}" data-f="skip-${esc(id)}" role="checkbox" aria-checked="${!skip.has(id)}" data-tip="${skip.has(id) ? 'Bleibt hier' : 'Kommt weg'}"><span class="w2-k">${tick}</span>${esc(plainName(find1(id)))}</button>`).join('')}</div><div class="w2-ub"><button class="btn p" data-tidy data-f="tidy" ${n ? '' : 'disabled'}>Wegräumen</button><button class="btn" data-keep data-f="keep">Behalten</button></div></div>`; };
  const pageView = () => {
    /* Zeichen: every line of the picture, every sentence and the offer below take their height. When that is more than the page has,
       the picture leaves out what is off, the sentences name it */
    const onOnly = () => kinds().map((x) => ({ id: x.ids[0], ids: x.ids, type: x.type, n: x.n, label: x.n > 1 ? x.label : plainName(find1(x.ids[0])), sub: x.n > 1 ? three(x.ids.map((id) => plainName(find1(id)))) : undefined, st: 'on' }));
    const same = !faecher().some((f) => f.special), portrait = () => { const says = pageSays(), told2 = note && !note.say, foot = told2 ? noteBar() : unusedBox(), { off, server } = rs(), all = kinds().length, offs = (off.size < 5 ? off.size : new Set([...off].map((id) => id.split(':')[0])).size) + (server !== 'all'), full = zei() && 139 + (Math.min(all, 6) + offs) * 42 + (all > 6) * 26 + (says?.length || 1) * 38 + (off.size > 3) * 22 + (!foot ? 0 : told2 ? 80 : 170) > 756; return `<div class="w2-pr ${foot || rs().off.size > 4 ? 'full' : ''}">${look().portrait(theRoom(), { things: full ? onOnly() : undefined, says, foot })}</div>`; };
    return `${titlebar(`<span class="nm">${T.room}</span>`)}${railHTML()}<main class="w2-pg"><div class="w2-pl"><div class="w2-hd"><h2>${same ? `In ${T.room} ist alles wie überall` : `So ist ${T.room} eingerichtet`}</h2><button class="btn" data-done data-f="done">Fertig</button></div>
    <div class="w2-ctl">${q ? answer2('') : same ? '<p class="w2-sub">Klick ein Fach an, um hier etwas zu ändern.</p>' : LEGEND}${rackField()}</div>${rack(zei() ? 142 : 60, zei() ? 48 : 42)}</div>${fach ? `<div class="w2-pr">${drawer()}</div>` : portrait()}</main>`;
  };
  const LEGEND = '<p class="w2-sub w2-lg"><i></i>Getönt ist, was hier anders ist als überall.</p>';
  const panel = () => `<div class="w2-pn" data-pn role="dialog" aria-label="Etwas dazuholen" tabindex="-1"><div class="w2-hd"><h2>Was brauchst du hier?</h2>${rackField()}<button class="w2-x" data-done data-f="done" aria-label="Schließen">${ic('x')}</button></div>${answer2('Wähl ein Fach oder tipp los. Getönt ist, was hier anders ist als überall.')}${rack(52, 42)}</div>${fach ? drawer() : ''}`;
  const windowView = () => { let h = windowOf({ door: door ? 'open' : true, over: door ? panel() : '' }); if (note && !door) h = h.replace('<div class="tree">', `${noteBar()}<div class="tree">`); return h; };

  /* ---------- motion: it always shows where something goes ---------- */
  const head = (l) => $('.z-hd,.p-hd', l), pic = (l) => $('.z-rk,.p-hp', l), big = (l) => $('.w2-pr .z-fl,.w2-pr .p-pic', l);
  const put = (l, html, r) => { const c = document.createElement('div'); c.className = 'w2-fly'; c.setAttribute('aria-hidden', 'true'); c.innerHTML = html; c.style.cssText = `left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px`; l.append(c); return c; };
  /* the drawing of a thing in a head or a large picture, without its words */
  const drawingOf = (root, id) => { const e = root && look().spot?.(root, id); return e && !e.closest('svg') ? $('svg', e) || e : e; };
  const pop = (el) => anim(el, [{ transform: 'none' }, { transform: 'translateY(-4px) scale(1.16)', offset: .4 }, { transform: 'none' }], 360);
  /* a drawing travels to the place where it belongs from now on */
  const travel = async (l, { html, from }, t, isNew) => {
    if (!t || !from || calm()) return; const a = isNew ? anim(t, [{ opacity: 0 }, { opacity: 0 }], 640) : null, r = rect(t), mx = from.x + from.w / 2, my = from.y + from.h / 2, c = put(l, html, { x: mx - 20, y: my - 20, w: 40, h: 40 }), s = Math.min(1.5, Math.max(.6, r.h / 40)), dx = r.x + r.w / 2 - mx, dy = r.y + r.h / 2 - my, s0 = Math.min(1, from.h / 40);
    await anim(c, [{ transform: `scale(${s0})`, opacity: 1 }, { transform: `translate(${dx * .45}px,${dy * .45 - 46}px) scale(1.45)`, opacity: 1, offset: .42 }, { transform: `translate(${dx}px,${dy}px) scale(${s})`, opacity: 1 }], 640, INOUT);
    c.remove(); if (a) t.getAnimations().forEach((x) => x.cancel()); pop(t);
  };
  const leave = (l, el, frames, ms = 240) => { if (!el || calm()) return; const c = el.cloneNode(true); c.classList.add('w2-gone'); c.removeAttribute('data-pn'); c.removeAttribute('data-dr'); $$('[id]', c).forEach((x) => x.removeAttribute('id')); c.inert = true; $('.s-body', l)?.after(c) ?? l.append(c); anim(c, frames, ms).then(() => c.remove()); };
  const RIGHT = [{ transform: 'none', opacity: 1 }, { transform: 'translateX(28px)', opacity: 0 }], LEFT = [{ transform: 'none', opacity: 1 }, { transform: 'translateX(-28px)', opacity: 0 }];
  /* the picture above the tree and the large picture are the same thing in two sizes */
  const morph = (l, old, from, target) => { if (!target || !from || calm()) return; const r = rect(target), c = put(l, '', from); c.append(old); old.style.cssText += ';position:absolute;inset:0;margin:0;width:100%;height:100%'; const s = Math.max(r.w / from.w, .1); anim(target, [{ opacity: 0 }, { opacity: 0, offset: .72 }, { opacity: 1 }], 520, 'linear'); anim(c, [{ transform: 'none', opacity: 1 }, { transform: `translate(${r.x - from.x}px,${r.y - from.y}px) scale(${s})`, opacity: 1, offset: .8 }, { transform: `translate(${r.x - from.x}px,${r.y - from.y}px) scale(${s})`, opacity: 0 }], 520, INOUT).then(() => c.remove()); };
  /* Zeichen: the same objects stand on two racks, so every one of them walks over by itself, and so does the sign */
  const signIn = (l) => $('.w2-pr .z-fl>.z-sg', l) || $('.z-bd.one .z-sg', l) || $('.s-rail .on .z-sg', l), OBJS = '.z-hd [data-ids],.w2-pr [data-ids]', drawn = (l) => $$(OBJS, l).filter((x) => $('svg', x));
  const standsAt = (l) => { const e = signIn(l); return { sign: e && rect(e), list: drawn(l).map((x) => ({ ids: x.dataset.ids.split('|'), r: rect($('svg', x)) })) }; };
  const walk = (l, was) => {
    if (calm()) return; const pr = $('.w2-pr', l), left = $('.s-body .left', l), sg = signIn(l); if (pr) { pr.style.zIndex = 4; const pt = $('.z-pt', pr); if (pt) pt.style.overflow = 'visible'; } if (left) left.style.zIndex = 4; $('.s-rail', l).style.zIndex = 5;
    if (sg && was.sign) flyFrom(sg, was.sign, 460);
    drawn(l).forEach((e, i) => { const o = was.list.find((x) => x.ids.some((id) => e.dataset.ids.split('|').includes(id))), d = $('svg', e); if (o) flyFrom(d, o.r, 420 + i * 25); else anim(d, [{ opacity: 0 }, { opacity: 0, offset: .5 }, { opacity: 1 }], 480); $$('b,small', e).forEach((t) => anim(t, [{ opacity: 0 }, { opacity: 0, offset: .6 }, { opacity: 1 }], 480)); });
  };
  /* from the old picture to the new one, in the manner of the look. What was only suggested stays behind */
  const over = (l0) => {
    if (zei()) { const was = standsAt(l0); return (l) => walk(l, was); }
    const b = big(l0) || pic(l0), from = b && rect(b), c = b?.cloneNode(true); if (c) $$('.p-ob.ghost', c).forEach((e) => (e.style.display = 'none'));
    return (l) => { if (c) morph(l, c, from, big(l) || pic(l)); };
  };
  const rise = (l) => $$('.w2-c', l).forEach((c, i) => anim(c, [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], 240, EASE, 20 * i));

  /* ---------- actions ---------- */
  /* Zeichen: when a thing leaves the rack, the floor and everything under it stay where they are; no other button slides under the pointer */
  const keepFloor = (l) => { const e = page && $('.w2-pr .z-fl', l); if (!e) return; floor = Math.max(floor, e.offsetHeight); const air = floor - e.offsetHeight, pt = e.parentElement; e.style.marginTop = `${air}px`; const tight = pt.scrollHeight - pt.clientHeight; if (tight > 0) e.style.marginTop = `${Math.max(0, air - tight)}px`; };
  const act = (what = 'w2', f) => { if (f) fx = f; paint(what); };
  const focusOn = (sel) => { const e = $(sel, view()); e?.focus({ preventScroll: true }); return !!e; };
  const openDoor = () => { if (neu()) return; if (page) return focusOn('#fq'); if (door) return shutAll(); reset(); door = true; act('w2', (l) => { anim($('.w2-pn', l), [{ transform: 'translateX(-24px)', opacity: 0 }, { transform: 'none', opacity: 1 }], 240); rise(l); $('.w2-pn', l).focus({ preventScroll: true }); }); };
  const openPage = () => { const go = over(view()); reset(); page = true; act('w2', (l) => { rise(l); go(l); focusOn('[data-done]'); }); };
  /* closed: the cursor is back in the message you were writing */
  const shutAll = () => {
    const l0 = view(), pn = $('.w2-pn', l0), dr = $('.w2-dr', l0), was = page, go = was && !fach ? over(l0) : null; reset();
    act('w2', (l) => { if (was) { go?.(l); ['mid', 'right', 'tree'].forEach((x) => anim($(`.s-body .${x}`, l), [{ opacity: 0 }, { opacity: 1 }], 260)); } else { leave(l, pn, LEFT); leave(l, dr, RIGHT); } }); toChat();
  };
  const openFach = (id, byKey) => {
    const cellP = $(`[data-cell="${id}"] .w2-o`, view()), from = cellP && rect(cellP), first = !fach; if (fach === id) return shutFach(); fach = id; note = held = kept = null; names = otherdir = false; wide = new Map();
    act('w2', (l) => { const d = $('.w2-dr', l), o = $$('header .w2-o', d); anim(d, [{ transform: `translateX(${first ? 32 : 14}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }], first ? 260 : 180); if (from) o.forEach((e, i) => { const r = rect(e); anim(e, [{ transform: `translate(${from.x + i * 40 - r.x}px,${from.y + from.h - r.y - r.h}px) scale(.7)`, opacity: .2 }, { transform: 'none', opacity: 1 }], 380); }); if (!(byKey && q && focusOn('.w2-dr .hit .w2-s'))) d.focus({ preventScroll: true }); });
  };
  const shutFach = () => { const old = $('.w2-dr', view()), id = fach; fach = ''; note = held = kept = null; act('w2', (l) => { if (!page && !neu()) leave(l, old, RIGHT, 200); else anim($('.w2-pr', l), [{ opacity: 0 }, { opacity: 1 }], 200); focusOn(`[data-fach="${id}"]`); }); };
  const rowAt = (id) => { const e = $(`[data-row="${CSS.escape(id)}"]`, view()), s = e && ($('svg.sym', e) || $('.w2-dr header .w2-o:last-of-type svg', view())); return s && rect(s); };

  /* switching on. Through the door it is an errand: it ends with the thing in the room and the cursor in the message */
  const switchOn = (id) => {
    const t = find1(id), html = obj(t.type, { px: 34, st: 'own' });
    if (neu()) { const o = offerBy(id), from = rowAt(id), old = fach; if (o) rs().picks[o.key] = true; else rs().extra.push(id); fach = ''; return act('w2', (l) => { anim($('.w2-pr', l), [{ opacity: .3 }, { opacity: 1 }], 200); travel(l, { html, from }, drawingOf($('.w2-pr', l), id), true); focusOn(`[data-fach="${old}"]`); }); }
    askSystem(id, () => {
      const had = kinds().some((x) => x.type === t.type), from = rowAt(id), l0 = view(), pn = $('.w2-pn', l0), dr = $('.w2-dr', l0), errand = door && !page, rule = t.type === 'rules';
      note = { text: rule ? `Die Regel <b>${esc(t.name)}</b> gilt jetzt hier.` : `<b>${esc(title(t))}</b> ist hier an, ab deiner nächsten Nachricht.${t.type === 'skill' ? ' Was der Skill sonst braucht, fragt Snotra im Chat.' : ''}`, undo: true }; if (errand) { door = false; fach = q = ''; held = null; }
      fx = (l) => { if (errand) { leave(l, pn, LEFT, 300); leave(l, dr, RIGHT, 300); anim($('.left .w2-note', l), [{ opacity: 0 }, { opacity: 1 }], 260); travel(l, { html, from }, drawingOf(head(l), id) || head(l), !had); } else travel(l, { html, from }, $(`[data-cell="${t.fach}"] [data-o="${t.type}"]`, l) || $(`[data-cell="${t.fach}"] .w2-p`, l), false); };
      turnOn(id); if (errand) toChat();
    });
  };
  const switchOff = (id) => {
    const t = find1(id); if (neu() && picked(id)) { const o = offerBy(id); if (o) rs().picks[o.key] = false; else rs().extra = rs().extra.filter((x) => x !== id); return act(); }
    if (!neu()) note = { text: `<b>${esc(title(t))}</b> ist hier aus.`, undo: true }; turnOff(id);
  };
  /* back to what holds everywhere: from a sentence beside the rack, or by the switch in an open compartment */
  const everywhere = (id) => {
    const at = page && !fach ? id : ''; if (id === SERVER.id) return stop('all', at); const t = find1(id);
    askSystem(id, () => { note = neu() ? null : { text: id === MODE ? 'Snotra fragt hier wieder wie überall.' : `<b>${esc(title(t))}</b> ist hier wieder an.`, undo: true, say: at }; fx = (l) => { pop($(`[data-cell="${t.fach}"] .w2-o`, l)); if (!fach) anim($('.w2-pr', l), [{ opacity: .55 }, { opacity: 1 }], 260); }; asEverywhere(id); });
  };
  const stop = (v, say) => { note = neu() ? null : { say, text: { all: 'Jira und Confluence ist wieder wie überall.', off: 'Jira und Confluence ist hier aus.', read: 'Jira und Confluence liest hier nur.' }[v], undo: true }; fx = (l) => pop($('[data-cell=mcp] .w2-o', l)); setServer(v); };
  const whole = (what) => {
    const f = faecher().find((x) => x.id === fach), L = inside(f), on = [...L.base, ...L.here], off = backOf(L), mine = mineOf(L);
    const run = () => { held = null; note = { text: what === 'off' ? `Im Fach <b>${f.name}</b> ist hier alles aus.` : `Im Fach <b>${f.name}</b> gilt wieder, was überall gilt.`, undo: true }; change(what === 'off' ? `${f.name}: hier alles aus` : `${f.name}: wieder wie überall`, (m) => { if (what === 'off') on.forEach((t) => offIn(m, t.id)); else { off.forEach((t) => onIn(m, t.id, T.room)); mine.forEach((t) => offIn(m, t.id)); } }); };
    return what === 'off' ? run() : askSystem(off.map((t) => t.id), run);
  };
  /* what goes away leaves the picture downwards */
  const tidy = () => {
    const ids = rs().unused.filter((id) => !skip.has(id) && isOn(id)), root = $('.w2-pr', view()), list = ids.map((id) => ({ el: drawingOf(root, id), type: id.split(':')[0] })).filter((x) => x.el).map((x) => ({ r: rect(x.el), html: obj(x.type, { px: 40, st: 'own' }) }));
    note = { text: `Weggeräumt: ${esc(and(ids.map((id) => plainName(find1(id)))))}. In den Fächern steht das jetzt unter „Aus“.`, undo: true }; skip = new Set();
    fx = (l) => { list.forEach(({ html, r }, i) => { const c = put(l, html, { x: r.x + r.w / 2 - 20, y: r.y + r.h / 2 - 20, w: 40, h: 40 }); anim(c, [{ transform: 'none', opacity: 1 }, { transform: 'translateY(-14px)', opacity: 1, offset: .3 }, { transform: 'translateY(90px) scale(.8)', opacity: 0 }], 620, INOUT, i * 80).then(() => c.remove()); }); focusOn('[data-undo]'); };
    putAway(ids);
  };
  /* moving in: ticked folders outside are confirmed by the system, refused ones stay out */
  const enter = (plain) => {
    const go = (o) => { const go2 = over(view()), m = rs(), { off } = m; reset(); fx = (l) => { go2(l); ['mid', 'right', 'tree'].forEach((x) => anim($(`.s-body .${x}`, l), [{ opacity: 0 }, { opacity: 1 }], 320)); }; if (o?.plain) m.off = new Set(); moveIn(o); if (o?.plain) m.log[0].before.off = off; };
    return plain ? go({ plain: true }) : askSystem(chosen(), () => go(), (without) => go({ without }));
  };
  const toggleOffer = (key2) => {
    const o = OFFERS.find((x) => x.key === key2), p = rs().picks, e = $(`[data-cell="${kindOf(o.id).id}"] .w2-o:last-of-type svg`, view()), from = e && rect(e); p[key2] = !p[key2];
    act('w2', (l) => { if (p[key2] && !fach) travel(l, { html: obj(o.id.split(':')[0], { px: 42, st: 'own' }), from }, drawingOf($('.w2-pr', l), o.id), true); });
  };
  /* the question goes into the chat; a message that is half written stays as it is */
  const askSnotra = () => { const w = q.trim(); if (neu()) { q = ''; return act(); } shutAll(); answerWith({ q: `Gibt es hier etwas für „${esc(w)}“?` }, { a: 'Bereit liegt dafür nichts. Beschreib mir, was dabei herauskommen soll, dann schreibe ich dir einen Skill dafür.' }); };
  /* arrow keys go to the nearest compartment in that direction */
  const step2 = (from, key) => { const a = rect(from), dx = { ArrowLeft: -1, ArrowRight: 1 }[key] || 0, dy = { ArrowUp: -1, ArrowDown: 1 }[key] || 0, mid = (r) => [r.x + r.w / 2, r.y + r.h / 2], [ax, ay] = mid(a); return $$('.w2-c', view()).map((c) => { const [x, y] = mid(rect(c)), along = dx ? (x - ax) * dx : (y - ay) * dy, aside = dx ? Math.abs(y - ay) : Math.abs(x - ax); return { c, along, cost: along + aside * (dx ? 1 : 3) }; }).filter((x) => x.along > 8 && x.c !== from).sort((x, y) => x.cost - y.cost)[0]?.c; };

  WAY({
    id: 'w2', name: 'Fächer',
    caps: {
      neu: 'Jeder Raum hat dasselbe Regal: links, was Snotra immer mitliest, rechts, was es bei Bedarf holt. Drei Fächer sind vorbereitet, mit Häkchen und Grund. Klick auch ein anderes an, zum Beispiel Abläufe. „Einrichten wie …“ aus der heutigen App ist hier nur nicht gezeichnet.',
      dazu: 'Du brauchst deine Termine: „Dazuholen …“ oder ⌘ J, dann das Fach Abläufe, dann einschalten. Tippen geht auch, zum Beispiel termin, xlsx, internet, jira, regeln oder rechnung.',
      auf: 'Ein Klick auf ein Fach oder auf ein Ding im Bild öffnet das Fach: erst, was der Raum für sich hat, dann, was überall an ist, dann, was aus ist.',
    },
    tasks: { neu: ['click [data-in]'], neuAnders: ['click [data-pick=teapot]', 'click [data-offer=fotos]', 'click [data-in]', 'click [data-sys=ok]'], kalender: ['click [data-door]', 'click [data-fach=skill]', 'click [data-on="skill:kalender"]'], nurlesen: ['click [data-door]', 'click [data-fach=mcp]', 'click [data-stop=read]'], warum: ['click [data-every="web:Websuche"]'], weg: ['click [data-tidy]'] },
    open: (sit) => { reset(); page = sit === 'auf'; },
    view: () => `<div class="w2-w">${neu() ? newView() : page ? pageView() : windowView()}</div>`,
    update: (what) => { if (what === 'undone') { note = held = null; if (neu()) reset(); fx = (l) => (neu() ? focusOn('[data-in]') : anim($('.w2-pr,.z-hd,.p-hd', l), [{ opacity: .5 }, { opacity: 1 }], 240)); } if (what === 'said') note = null; if (what === 'room') fx = null; },
    mounted: (l, what) => { keepFloor(l); const f = fx; fx = null; if (note && note !== told) anim($('.w2-dr .w2-note,.w2-pr .z-ft .w2-note,.w2-pr .p-ft .w2-note', l), [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], 260); told = note; if (f) { f(l); /* what has arrived is drawn plainly again */ setTimeout(() => l.getAnimations({ subtree: true }).forEach((a) => { if (a.playState === 'finished') a.cancel(); }), 1300); } else if (what === 'open' && neu()) focusOn('[data-in]'); },
    click: (e, c) => {
      let x; if (c('[data-door]')) return openDoor(); if (c('[data-page]')) return openPage(); if (c('[data-done]')) return shutAll(); if (c('[data-shut]')) return shutFach();
      if ((x = c('[data-offer]'))) return toggleOffer(x.dataset.offer); if ((x = c('[data-pick]'))) { rs().emblem = x.dataset.pick; return act('w2', (l) => { pop($('.s-rail .on svg', l)); anim($('.w2-pr .z-sg,.w2-pr .p-sc', l), [{ opacity: .2 }, { opacity: 1 }], 220); }); } if (c('[data-in]')) return enter(); if (c('[data-plain]')) return enter(true);
      if ((x = c('[data-fach]'))) return openFach(x.dataset.fach); if ((x = c('[data-on]'))) return switchOn(x.dataset.on); if ((x = c('[data-off]'))) return switchOff(x.dataset.off); if ((x = c('[data-every]'))) return everywhere(x.dataset.every);
      if ((x = c('[data-stop]'))) return x.dataset.stop === rs().server ? undefined : stop(x.dataset.stop); if (c('[data-names]')) { names = !names; return act(); }
      if ((x = c('[data-mode]'))) { const on = x.dataset.mode === 'ask'; if (!x.matches('button') || on === modeOn()) return; if (neu()) { rs().picks.mode = on; return act(); } note = { text: on ? 'Snotra fragt hier bei jedem Schritt.' : 'Snotra fragt hier wieder wie überall.', undo: true }; return on ? turnOn(MODE) : turnOff(MODE); }
      if ((x = c('[data-wide]'))) { wide.set(x.dataset.wide, x.dataset.open !== 'true'); return act(); } if ((x = c('[data-whole]'))) return whole(x.dataset.whole); if (c('[data-clear]')) { q = ''; act(); return focusOn('#fq'); }
      if ((x = c('[data-skip]'))) { const id = x.dataset.skip; if (skip.has(id)) skip.delete(id); else skip.add(id); return act(); } if (c('[data-tidy]')) return tidy(); if (c('[data-keep]')) { note = { text: 'Bleibt alles hier. Snotra fragt frühestens nach 20 weiteren Chats wieder.', undo: false }; return change('Bleibt alles hier', (m) => { m.unused = []; }); }
      if (c('[data-askchat]')) return askSnotra(); if (c('[data-otherfolder]')) { otherdir = true; return act(); }
      /* an object in the picture opens the compartment it lies in; a stack the one most of it lies in */
      if ((page || neu()) && !fach && (x = c('.w2-pr [data-ids]'))) { const n = {}; x.dataset.ids.split('|').forEach((id) => { const f = find1(id)?.fach; if (f) n[f] = (n[f] || 0) + 1; }); const best = Object.entries(n).sort((a, b) => b[1] - a[1])[0]; if (best) openFach(best[0]); }
    },
    input: (e) => { if (e.target.id === 'fq') { q = e.target.value; note = null; paint('w2'); } },
    /* pointing at a compartment lifts what lies in it out of the picture, and the other way round */
    hover: (e) => { const l = view(); if (!l || !(page || neu()) || fach) return; const c = e.target.closest('[data-cell]'), t = e.target.closest('.w2-pr [data-ids]'), u = e.target.closest('[data-skip]'), at = (id) => find1(id)?.fach, of = u ? [at(u.dataset.skip)] : t && t.dataset.ids.split('|').map(at); $$('.w2-pr [data-ids]', l).forEach((o) => o.classList.toggle('w2-up', o.dataset.ids.split('|').some((id) => (c && at(id) === c.dataset.cell) || (u && id === u.dataset.skip)))); $$('[data-cell]', l).forEach((o) => o.classList.toggle('w2-near', !!of && of.includes(o.dataset.cell))); },
    key: (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'j') { e.preventDefault(); return openDoor(); } if (e.metaKey || e.ctrlKey || e.altKey) return;
      const up = door || page || neu(), inField = e.target.id === 'fq';
      if (e.key === 'Escape') { if (q) { q = ''; act(); return; } if (fach) return shutFach(); if (door || page) return shutAll(); return; }
      if (e.key === 'Enter' && e.repeat) return e.preventDefault();
      if (inField && e.key === 'Enter') { e.preventDefault(); /* otherwise the same key press would flip the switch that gets the focus */ const h = found(); if (h?.first && h.first !== fach) openFach(h.first, true); else if (fach) focusOn('.w2-dr .hit .w2-s'); return; }
      const on = document.activeElement, c = on?.closest?.('.w2-c');
      if (/^Arrow/.test(e.key) && (c || (e.key === 'ArrowDown' && !fach && (inField || on?.matches?.('[data-pn]'))))) { e.preventDefault(); const to = c ? step2(c, e.key) : (q && $('.w2-c.best', view())) || $('.w2-c', view()); $('.w2-b', to)?.focus({ preventScroll: true }); return; }
      if (up && !inField && e.key.length === 1 && /\S/.test(e.key) && !on?.matches?.('textarea,input')) focusOn('#fq');
    },
  });
}
