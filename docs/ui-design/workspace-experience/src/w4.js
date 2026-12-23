/* Weg 4 "Kombination": one sheet that grows. It comes out of the door as a field: you name what you need, Return switches it on here.
   One step larger it is the list of what is different here, with the finished offer to tidy up. Largest it is the rack: the compartments
   of docs/architecture/agent-text-sources.svg in its two columns, for whoever does not know the word. Field, list and rack show the same
   rows with the same words and verbs, and the server has the same control everywhere. Nothing you change moves: a line, a row in a compartment
   and an offer stay at their place and say what they are now, until the sheet is opened again.
   The chat adds two moments, both after a real tool call and never after guessing a sentence: something that is on everywhere is off here,
   and the approval for a server, which can be settled for the room.
   q-… the sheet, c-… the rack and a compartment, n-… the screen for a new room, a-… the chat. Code from w1, w2 and w3. */
{
  const MODE = 'mode:Immer fragen';
  const at = { open: false, list: false, all: false, q: '', sel: 0, more: '', note: null, held: null, kept: null, aim: '', stay: new Set() }; /* the sheet: a field, or list, or all */
  const nu = { q: '', sel: 0, got: [], from: {}, less: new Map(), stop: 'all', plain: false, menu: false }; /* the new room: taken along, left out */
  let seen = {}; /* how much of a chat has been drawn */
  let fx = null; /* where things stood before the view was drawn again, for the motion */

  /* ---------- the new room as it will be: what is ticked counts as on, so that the same sheet works in both places ---------- */
  const isNew = () => !rs().done;
  const leaveOut = (m) => { nu.less.forEach((on, id) => on && offIn(m, id)); if (nu.stop !== 'all') m.server = nu.stop; };
  const asIf = (f) => { if (!isNew()) return f(); const id = T.room, real = M[id], m = snap(real); chosen(id).forEach((x) => onIn(m, x, id)); leaveOut(m); M[id] = m; try { return f(); } finally { M[id] = real; } };
  const stopNow = () => (isNew() ? nu.stop : rs().server);
  const isUp = (h) => ['here', 'base'].includes(h.st);

  /* ---------- words ---------- */
  const and = (a) => a.join(', ').replace(/, ([^,]*)$/, ' und $1');
  const small = (s) => (/^(Im|In|Eine?|Rechnen|Vor|Nebenan|Hier) /.test(s) ? s[0].toLowerCase() + s.slice(1) : s);
  const NAMED = { 'Nebenan lesen': (n) => `Ordner ${n} lesen`, 'Adresse erreichen': (n) => `${n} erreichen`, 'Programm benutzen': (n) => `${n} benutzen` }; /* effects that say nothing without the name */
  /* every row says what it is good for in the same form, "Beete planen"; the catalogue has these three as "Weiß, was …" */
  const DOES = { 'memory:Gedächtnis dieses Raums': 'Wissen, was hier schon geklärt ist', 'memory:Gedächtnis für alle Räume': 'Wissen, was überall gilt', 'agents:AGENTS.md': 'Projektanweisungen befolgen' };
  const title = (t) => DOES[t.id] || (NAMED[t.effect] ? NAMED[t.effect](plainName(t)) : t.effect || t.name);
  const nameOf = (t) => (t.type === 'folder' ? 'Liegt nebenan' : called(t));
  const SAY = { 'memory:Gedächtnis dieses Raums': 'Ich weiß, was hier schon geklärt ist.', 'agents:AGENTS.md': 'Ich halte mich an AGENTS.md.', 'skill:docx': 'Ich lese und schreibe deine Word-Dateien.', [MODE]: 'Ich frage dich bei jedem Schritt.', 'folder:../hofladen-fotos': 'Ich lese die Fotos nebenan.', 'skill:kalender': 'Ich lese deine Termine und trage neue ein.', 'skill:mail': 'Ich suche deine Mails und schreibe Entwürfe.' };
  const canSay = (t) => SAY[t.id] || (t.type === 'folder' ? `Ich lese den Ordner ${plainName(t)} nebenan.` : t.type === 'rules' ? `Ich halte mich an: ${t.effect}.` : `Ich kann ${small(t.effect)}.`);
  /* what is off here, in one sentence: the same in the list, on the card of a new room and in the chat */
  const OFF = { 'web:Websuche': 'Die Websuche ist hier aus.', 'web:Seiten abrufen': 'Webseiten rufe ich hier nicht ab.', 'files:Schreiben': 'Dateien ändere ich hier nicht.', 'files:Lesen und Suchen': 'Dateien lese ich hier nicht.', 'shell:Befehle': 'Befehle führe ich hier nicht aus.', 'shell:Python': 'Mit Python rechne ich hier nicht.', 'chats:Chats dieses Raums': 'In früheren Chats lese ich hier nicht nach.', 'memory:Gedächtnis dieses Raums': 'Das Gedächtnis dieses Raums lese ich hier nicht.', 'memory:Gedächtnis für alle Räume': 'Das Gedächtnis für alle Räume lese ich hier nicht.', 'agents:AGENTS.md': 'AGENTS.md lese ich hier nicht.' };
  const offSay = (t) => OFF[t.id] || (t.type === 'host' ? `${t.name} erreiche ich hier nicht.` : t.type === 'program' ? `${t.name} benutze ich hier nicht.` : t.type === 'folder' ? `Den Ordner ${plainName(t)} lese ich hier nicht.` : t.type === 'rules' ? `Die Regel ${t.name} gilt hier nicht.` : `${called(t)} ist hier aus.`);
  const SRV = { off: 'Jira und Confluence ist hier aus.', read: 'In Jira und Confluence lese ich hier nur.', all: 'Jira und Confluence gilt hier wie überall.' };
  const whenSay = (w) => (/^\d/.test(w) ? `am ${w.replace(', ', ' ')}` : w === 'gerade eben' ? 'gerade eben eingeschaltet' : w);
  /* the description only where it adds something to the effect */
  const adds = (t) => { const eff = norm(t.effect).split(/[^a-z0-9]+/).filter((x) => x.length > 2), known1 = (x) => eff.some((y) => y.startsWith(x.slice(0, 5)) || x.startsWith(y.slice(0, 5))), parts = t.desc.split(', '), keep = parts.filter((p) => { const w = norm(p).split(/[^a-z0-9]+/).filter((x) => x.length > 3); return w.filter(known1).length < w.length / 2; }); return !keep.length || /^deren/.test(keep[0]) ? '' : `${keep[0] !== parts[0] && !/^\d/.test(keep[0]) ? 'auch ' : ''}${keep.join(', ')}`; };

  /* ---------- pictures: once, twice, or a stack of three with its number, as in looks.js, in the colour of their kind ---------- */
  const f1 = (n) => Math.round(n * 10) / 10;
  const PILE = { skill: { 2: [[0, 0, -5, .97], [15, 0, 3, 1]], 3: [[0, 0, -6, .94], [11, 0, -6, .97], [25, 0, 4, 1]] }, rules: { 2: [[0, 0, -9, .96], [9, 1, 3, 1]], 3: [[-3, 1, -15, .94], [6, 0, -5, .97], [15, 1, 5, 1]] }, host: { 2: [[0, -7, 0, .86], [19, 0, 0, 1]], 3: [[0, -6, 0, .8], [40, -6, 0, .8], [20, 0, 0, 1]] }, folder: { 2: [[0, 0, 0, .84], [21, 0, 0, 1]], 3: [[0, 0, 0, .8], [37, 0, 0, .8], [18, 0, 0, 1]] }, program: { 2: [[0, 0, -8, 1], [17, 0, 4, 1]], 3: [[0, 0, -12, .96], [14, 0, -4, .98], [28, 0, 5, 1]] }, def: { 2: [[0, -2, 0, .86], [17, 0, 0, 1]], 3: [[0, -2, 0, .82], [33, -2, 0, .82], [16, 0, 0, 1]] } };
  const REAR = { rules: '<path class="s4" d="M9.1 7.5L39 5.5L40.9 32.4L33 42L11.6 43.5z"/>' }, stepOf = (n) => Math.min(3, Math.max(1, n || 1)), drawAs = (type) => (type === 'python' ? 'shell' : type);
  const probe = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); probe.style.cssText = 'position:absolute;width:0;height:0'; document.body.append(probe);
  const PILES = {}, pile = (type, n) => (PILES[type + stepOf(n)] ??= (() => {
    const l = stepOf(n) === 1 ? [[0, 0, 0, 1]] : (PILE[type] || PILE.def)[stepOf(n)], { svg } = SYMS[type], parts = l.map(([x, y, a, s], i) => ({ s, rear: i < l.length - 1, at: `translate(${f1(24 + x)} ${f1(43 + y)}) rotate(${a}) scale(${s}) translate(-24 -43)`, svg: (i < l.length - 1 && REAR[type]) || svg }));
    probe.innerHTML = `<g>${parts.map((p) => `<g transform="${p.at}">${p.svg}</g>`).join('')}</g>`; const b = probe.firstChild.getBBox(); probe.innerHTML = ''; return { parts, box: { x: b.x, y: b.y, w: b.width, h: b.height } };
  })());
  /* cut to the object, so that it stands on its board. px: height of a drawing that fills its box. st: own · base · l-off crossed out · c-sh the empty shape */
  const objW = (type, n, px) => pile(drawAs(type), n).box.w * px / 48 + (n > 2 ? 8 : 3);
  const obj = (type0, { n = 1, px = 46, st = 'base', num = true } = {}) => {
    const type = drawAs(type0), { parts, box: b } = pile(type, n), u = px / 48, sw = Math.max(1.4, Math.min(2.7, u * 1.7)), m = sw / u / 2 + .3, tag = num && n > 2, over = tag ? 5 / u : 0, w = b.w + 2 * m + over, h = b.h + 2 * m, fs = 12, lw = (fs * .64 * String(n).length + fs * .72) / u, lh = fs * 1.42 / u;
    const no = tag ? `<g class="l-no" transform="translate(${f1(b.x + b.w + m + over - .8 / u - lw)} ${f1(b.y + b.h + m - .8 / u - lh)})"><rect width="${f1(lw)}" height="${f1(lh)}" rx="${f1(3.5 / u)}" stroke-width="${f1(1.3 / u)}"/><text x="${f1(lw / 2)}" y="${f1(lh / 2 + fs * .36 / u)}" font-size="${f1(fs / u)}">${n}</text></g>` : '';
    const d = `d="M${f1(b.x - m * .4)} ${f1(b.y + b.h * .92)}L${f1(b.x + b.w + m * .4)} ${f1(b.y + b.h * .1)}"`, off = st === 'l-off' ? `<path class="c-cut2" style="stroke-width:${f1(5 / u)}" ${d}/><path class="c-cut" style="stroke-width:${f1(2 / u)}" ${d}/>` : '';
    return `<svg class="sym l-ob ${['own', 'base'].includes(st) ? kindOf(type).cls : ''} ${px < 30 ? 'small' : ''} ${st}" width="${f1(w * u)}" height="${f1(h * u)}" viewBox="${f1(b.x - m)} ${f1(b.y - m)} ${f1(w)} ${f1(h)}" aria-hidden="true">${parts.map((p) => `<g class="${p.rear ? 'l-re' : ''}" transform="${p.at}" style="--sw:${f1(sw / u / p.s)}">${p.svg}</g>`).join('')}${off}${no}</svg>`;
  };
  /* the picture of a line: one thing, a stack, or two types side by side */
  const pictureOf = (ids, st, px) => { const by = {}; ids.forEach((id) => { const { type } = find1(id); by[type] = (by[type] || 0) + 1; }); const l = Object.entries(by); return st !== 'here' || (l.length === 1 && l[0][1] === 1) ? kindSym(l[0][0], { px, st }) : l.length === 1 ? obj(l[0][0], { n: l[0][1], px, st: 'own', num: false }) : l.slice(0, 2).map(([type]) => kindSym(type, { px: px - 5 })).join(''); };

  /* ---------- what was called out: filling words fall away, "nur lesen", "aus", "ohne …" are understood ---------- */
  const FILL = new Set('ich du wir brauche brauch will mochte bitte hier mal noch etwas was ein eine einen der die das den dem fur mit zum zur zu im in am auf und oder von kann konnen soll auch mir uns mein meine meinen meiner meinem unser unsere mehr gerne wieder alle haben hatte gib hol zeig will welche gibt es sind habe fruhere fruheren'.split(' '));
  const EVERYTHING = /^(alles( ansehen)?|ubersicht|tools?|werkzeuge?|funktionen|was (gibt es|kannst du|kann snotra|hast du|geht)( hier| denn)?( so| alles)?)$/;
  const DIFFERS = /^((was|wieso|warum) (ist|gilt) (hier |denn |das |es |der raum |dieser raum )*anders|was hier anders ist|anders|unterschiede?|warum|wieso)$/; /* the list answers this */
  /* everyday words that mean one certain thing; it comes first then */
  const MEANS = [[/^(nach|ruck)?frag(en|t)?$|immer fragen|\bfreigaben?\b/, MODE], [/^(hilf|anleitung|handbuch)/, 'skill:snotra-hilfe'], [/^browser/, 'web:Websuche']];
  /* folders that lie beside this one. They are only named here; reading them is a yes to the system */
  const NEXTDOOR = { kundenportal: ['angebote', 'sitzungen', 'testberichte'], gartenplaner: ['balkon', 'gartenfotos', 'saatgut'], 'steuer-2026': ['kontoauszuege', 'spenden', 'steuer-2025'], segelschein: ['seekarten', 'toernberichte', 'wetterberichte'], hofladen: ['lieferscheine', 'rezepte'] };
  const nextDoor = () => { const there = known().map((t) => t.id); return NEXTDOOR[T.room].map((d) => `folder:../${d}`).filter((id) => !there.includes(id)).map((id) => find1(id)); };
  const hit = (t) => ({ t, st: stateOf(t.id), server: t.id === SERVER.id, yes: needsYes(t.id) });
  const parse = (text) => {
    let w = norm(text).trim().split(/\s+/).filter(Boolean), want = ''; const s = w.join(' '), ro = s.match(/^(.+?) nur( l\w*| a\w*)?$/);
    if (ro) { want = 'read'; w = ro[1].split(' '); } else if (w.length > 1) { if (/^(aus|weg|ausschalten|abschalten|ausmachen)$/.test(w.at(-1))) { want = 'off'; w.pop(); } else if (/^(an|einschalten|anschalten|anmachen)$/.test(w.at(-1))) w.pop(); else if (/^(kein|keine|keinen|ohne|nicht)$/.test(w[0]) && !search(s).hits.length) { want = 'off'; w.shift(); } }
    const rest = w.filter((x) => !FILL.has(x)); return { words: (rest.length ? rest : w).map((x) => (x === 'memory' ? 'gedachtnis' : x)).join(' '), want };
  };
  /* { words, want, ready, everything, hits, more, kind, others }: kind is a row of KINDS when its name was called, others are hits beside it */
  const call = (text) => {
    const none = { words: '', want: '', hits: [], more: 0, kind: null, others: [] }, plain = norm(text).trim().replace(/\s*[?.!]+$/, ''); if (EVERYTHING.test(plain)) return { ...none, ready: true, everything: true }; if (DIFFERS.test(plain) && !isNew()) return { ...none, ready: false, differ: true };
    const p = parse(text), r = search(p.words), w = wordsOf(p.words), ready = w.length > 0; if (r.kind) return { ...p, ...r, ready, others: r.hits.filter((h) => h.t.fach !== r.kind.id) };
    let hits = [...r.hits]; const dir = w.filter((x) => kindWord(x)?.type !== 'folder'), near = dir.length ? nextDoor().filter((t) => dir.every((x) => starts(plainName(t), x))).map(hit) : [];
    hits = dir.length < w.length ? [...near, ...hits] : [...hits, ...near];
    /* an address that is written out exists as soon as it is named */
    const host = w.length === 1 && /^([a-z0-9-]+\.)+[a-z]{2,}$/.test(w[0]) && !/\.(pdf|docx?|xlsx?|pptx?|md|txt|csv|png|jpe?g|svg|html?|json)$/.test(w[0]) && w[0]; if (host && !hits.some((h) => h.t.name === host)) hits.unshift(hit(find1(`host:${host}`)));
    const aim = at.open && at.aim || MEANS.find(([re]) => re.test(p.words))?.[1]; if (aim) hits = [hits.find((h) => h.t.id === aim) || hit(find1(aim)), ...(aim === MODE && p.want ? [] : hits.filter((h) => h.t.id !== aim))];
    if (p.want === 'off') hits.sort((a, b) => isOn(b.t.id) - isOn(a.t.id));
    return { ...p, ready, kind: null, others: [], hits: hits.slice(0, 5), more: r.more + Math.max(0, hits.length - 5) };
  };

  /* ---------- one answer: symbol, what it does, what it is called, one verb ---------- */
  const RET = '<kbd class="ret" aria-hidden="true">⏎</kbd>';
  const stops = (hot) => `<span class="q-st" role="group" aria-label="Jira und Confluence in diesem Raum">${STOPS.map(([v, n]) => `<button data-stop="${v}" data-f="stop-${v}" aria-pressed="${rs().server === v}" class="${hot === v ? 'hot' : ''}">${n}</button>`).join('')}</span>`;
  /* off → Hier einschalten, on → Hier ausschalten; what has more than two positions, the mode and the server, goes back with "Wie überall" */
  const verb = (st, t) => (['here', 'base'].includes(st) ? (t?.type === 'mode' ? 'Wie überall' : 'Hier ausschalten') : 'Hier einschalten');
  /* what follows from switching it on. A skill grants nothing, and nobody knows beforehand what it will need */
  const after = (h) => (h.yes ? `Dein System fragt ${isNew() ? 'beim Betreten' : 'vorher'} einmal nach.` : h.t.type === 'skill' ? 'Was er sonst braucht, fragt Snotra im Chat.' : '');
  const row = (h, i, p, sel) => {
    const { t, st, server } = h, on = isOn(t.id), hot = i === sel, id = esc(t.id), l1 = mark(title(t), p.words), nm = mark(nameOf(t), p.words), more = t.type === 'mode' || server ? '' : adds(t), full = mark(t.desc, p.words);
    const l2 = `${st === 'offhere' && !server ? `, <em>hier aus</em>${/^\d/.test(whenOf(t.id)) ? ` seit ${whenOf(t.id)}` : ''}` : ''}${more ? ` · ${mark(more, p.words)}` : ''}`, seen = /<mark>/.test(l1 + nm + l2), via = seen ? '' : t.words.split(' ').find((x) => p.words.split(' ').some((y) => y.length > 1 && norm(x).startsWith(y)));
    const next = server && hot && p.want && p.want !== rs().server ? p.want : '', say = server ? (next ? `Mit ⏎: ${serverSays(next)}` : serverSays(rs().server)) : '', off = p.want === 'off' && on;
    const right = server ? stops(next)
      : off ? `<button class="btn p" data-off="${id}" data-f="t-${id}">${verb(st, t)}${hot ? RET : ''}</button>`
      : on ? `<span class="q-on">${ic('check')}${st === 'base' ? 'Ist schon an, wie überall' : 'Ist hier schon an'}</span><button class="q-v" data-off="${id}" data-f="t-${id}">${verb(st, t)}</button>`
      : `<button class="btn ${hot ? 'p' : ''}" data-on="${id}" data-f="t-${id}">${verb(st)}${hot ? RET : ''}</button>`;
    const low = server ? `<span class="q-say" aria-live="polite" data-say="${esc(say)}">${esc(say)}</span>` : hot && !on ? `<span>${after(h)}</span>` : '', tg = tags(t);
    return `<div class="q-h ${hot ? 'sel' : ''} ${server ? 'srv' : ''}" ${server ? 'data-srv' : ''} data-row="${id}" data-i="${i}"><i class="q-s" data-fly="${id}">${kindSym(t, { px: 34, st })}</i><span class="q-x"><b>${l1}</b><small>${nm}${via ? `, passt zu <mark>${esc(via)}</mark>${l2}` : seen || !/<mark>/.test(full) ? l2 : `${l2.split(' · ')[0]} · ${full}`}</small></span><span class="q-r">${right}</span>${low.length > 13 || tg ? `<p class="q-w">${tg ? `<span>${tg}</span>` : ''}${low}</p>` : ''}</div>`;
  };

  /* ---------- the empty field: how this room differs. The lines come from diff(); what is off gets a line of its own as long as there is room ---------- */
  const lines = () => {
    const d = diff(), off = d.anders.find((l) => l.off), n = d.anders.length + d.dazu.length;
    const anders = d.anders.flatMap((l) => (l !== off || off.n < 2 || n - 1 + off.n > 8 ? [l] : off.ids.map((id) => { const t = find1(id); return { ...off, key: id, type: t.type, title: offSay(t), sub: t.effect, ids: [id], n: 1 }; })));
    return { anders, dazu: d.dazu };
  };
  /* no line runs away under the pointer: what you change stays at its place until the list is opened again, and says what it is now */
  const kept = () => {
    const now = lines(); if (at.kept?.room !== T.room) at.kept = { room: T.room, anders: [...now.anders], dazu: [...now.dazu], offers: T.room === 'hofladen' ? OFFERS.filter((o) => !isOn(o.id)) : [] };
    const has = new Set([...[...at.kept.anders, ...at.kept.dazu].flatMap((l) => l.ids), ...at.kept.offers.map((o) => o.id)]), fresh2 = (l) => l.filter((x) => !x.ids.some((id) => has.has(id))); at.kept.anders.push(...fresh2(now.anders)); at.kept.dazu.push(...fresh2(now.dazu)); return at.kept;
  };
  /* one thing was off when the list was opened (or on) and is not any more */
  const turned = (l) => l.n === 1 && l.key !== 'server' && isOn(l.ids[0]) === !!l.off;
  /* what is different is a sentence, what was added is a thing with its name */
  const sayOf = (l) => (l.key === 'mode' ? (rs().mode ? 'Ich frage bei jedem Schritt.' : 'Hier gilt der Modus Intelligent.') : l.key === 'server' ? SRV[rs().server] : l.n > 1 ? (l.off ? `${three(l.ids.map((id) => plainName(find1(id))))} sind hier aus.` : l.title) : l.off && !isOn(l.ids[0]) ? offSay(find1(l.ids[0])) : title(find1(l.ids[0])));
  const subOf = (l) => { if (l.key === 'mode') return rs().mode ? 'Überall gilt der Modus Intelligent' : 'Wie überall'; if (l.key === 'server') return serverSays(rs().server).split(rs().server === 'all' ? ',' : '.')[0]; if (l.n > 1) { const x = l.ids.filter((id) => isOn(id) === !!l.off).map((id) => plainName(find1(id))); return x.length ? `Jetzt hier ${l.off ? 'an' : 'aus'}: ${three(x)}` : l.off ? 'Einzeln wieder einschalten' : l.sub; } const [id] = l.ids; if (turned(l)) return `${nameOf(find1(id))}, jetzt hier ${l.off ? 'an' : 'aus'}`; const w = whenOf(id); return l.off ? `${['host', 'program'].includes(id.split(':')[0]) ? `${find1(id).effect}, ` : ''}${/^\d/.test(w) ? `Seit ${w}, ` : ''}${BYID[id]?.base ? 'überall sonst an' : 'liegt weiter im Ordner'}`.replace(/^[a-zü]/, (x) => x.toUpperCase()) : `${l.sub}${w ? `, ${whenSay(w)}` : ''}`; };
  const quiet = (t) => { const on = isOn(t.id), v = t.type === 'mode' ? (on ? 'Wie überall' : t.name) : on ? 'Hier ausschalten' : 'Hier einschalten'; return `<button class="q-v" data-${on ? 'off' : 'on'}="${esc(t.id)}" data-f="p-${esc(t.id)}" aria-label="${esc(title(t))}: ${v}">${v}</button>`; };
  const line = (l) => {
    const [id] = l.ids, was = turned(l), now = l.key === 'mode' ? (rs().mode ? 'here' : 'base') : l.key === 'server' ? { off: 'offhere', read: 'here', all: 'base' }[rs().server] : l.n === 1 ? stateOf(id) : l.off ? 'offhere' : 'here', open = at.more === l.key, key = esc(l.key), say1 = sayOf(l);
    const body = `<i class="q-s" data-fly="${key}">${pictureOf(l.ids, now, 30)}</i><span class="q-x"><b>${esc(say1)}</b><small>${esc(subOf(l))}</small></span>`;
    if (l.n > 1) return `<div class="q-l many ${open ? 'open' : ''}" data-row="${key}"><button class="q-lb" data-more="${key}" data-f="more-${key}" aria-expanded="${open}">${body}<span class="q-c">${ic('down')}</span></button>${open ? `<ul>${l.ids.map((x) => find1(x)).map((t) => `<li class="${isOn(t.id) ? '' : 'no'}" data-row="${esc(t.id)}"><span class="q-x"><b>${esc(title(t))}</b><small>${esc([t.type === 'folder' ? 'liegt nebenan' : l.key === 'mehr' ? called(t) : plainName(t), isOn(t.id) === !!l.off ? `jetzt hier ${l.off ? 'an' : 'aus'}` : whenOf(t.id) && whenSay(whenOf(t.id))].filter(Boolean).join(', '))}</small>${badge(t)}</span>${quiet(t)}</li>`).join('')}</ul>` : ''}</div>`;
    const right = l.key === 'server' ? stops() : !was && (l.key === 'mode' || l.off) ? `<button class="btn" data-back="${esc(id)}" data-f="p-${esc(id)}" aria-label="${esc(say1)} ${l.off ? 'Hier einschalten' : 'Wie überall'}">${l.off ? 'Hier einschalten' : 'Wie überall'}</button>` : quiet(find1(id));
    return `<div class="q-l ${was ? 'was' : ''}" data-row="${key}">${body}<span class="q-r">${right}</span></div>`;
  };
  const badge = (t) => (loadedOf(t) === 'Immer' ? '<em class="q-al">Immer</em>' : '');
  /* what was not used: one finished offer. It stands above the foot and never scrolls away; while a line is open it is one line, too */
  const unused = () => {
    const u = !(at.list && !at.q.trim() || call(at.q).differ) || at.all || isNew() ? [] : rs().unused.filter((id) => isOn(id)); if (!u.length) return ''; const go2 = u.filter((id) => !at.stay.has(id)), away = `<button class="btn" data-away data-f="away" ${go2.length ? '' : 'disabled'}>Wegräumen</button>`;
    if (at.more) return `<div class="q-un one" data-row="unused"><b>Nicht gebraucht: ${esc(and((go2.length ? go2 : u).map((id) => plainName(find1(id)))))}</b>${away}</div>`;
    return `<div class="q-un" data-row="unused"><b>Das habe ich hier in den letzten 20 Chats nicht gebraucht.</b><button class="q-v" data-stayall data-f="stay">Behalten</button><p>${u.map((id) => { const t = find1(id), k2 = at.stay.has(id), n = esc(plainName(t)); return `<button class="q-ch ${k2 ? 'stay' : 'on'}" role="checkbox" aria-checked="${!k2}" aria-label="${n} wegräumen" data-keep="${esc(id)}" data-f="keep-${esc(id)}"><span class="n-t">${ic('check')}</span>${kindSym(t, { px: 20 })}<span>${n}</span></button>`; }).join('')}</p>${away}</div>`;
  };
  /* a room that was just made keeps what you left out, as an offer and not as a thing */
  const offers = () => { const l = at.kept.offers; return l.length ? `<h3>Für diesen Ordner vorgeschlagen</h3>${l.map((o) => { const t = find1(o.id), on = isOn(o.id), st = stateOf(o.id); return `<div class="q-l" data-row="${esc(o.id)}"><i class="q-s" data-fly="${esc(o.id)}">${kindSym(o.id, { px: 30, st })}</i><span class="q-x"><b>${esc(o.effect)}</b><small>${esc(on ? `${nameOf(t)}, jetzt hier an` : o.why.replace(', deshalb entscheidest du', ''))}</small></span><span class="q-r">${on ? quiet(t) : `<button class="btn" data-on="${esc(o.id)}" data-f="p-${esc(o.id)}">Hier einschalten</button>`}</span></div>`; }).join('')}` : ''; };
  /* a room without anything of its own: four words to begin with, each of another kind */
  const TRY = [['Termine', 'skill:kalender'], ['Bilder', 'image:Bilder erzeugen'], ['Jira', SERVER.id], ['Ordner', 'folder:?']];
  const STATE = { base: 'an, wie überall', here: 'hier an', offhere: 'hier aus', off: 'noch aus' };
  const list = () => {
    const { anders, dazu } = kept(), more = offers();
    if (!anders.length && !dazu.length) return `<div class="q-00"><b>In ${esc(T.room)} ist alles wie überall.</b><p>Schreib oben, was du brauchst. Es gilt dann nur in diesem Raum.</p>${more ? '' : `<div class="q-try">${TRY.map(([w, id]) => { const st = id === 'folder:?' ? 'off' : stateOf(id); return `<button data-word="${w}" data-f="w-${w}"><i>${kindSym(id, { px: 40, st })}</i><b>${w}</b><small>${id === 'folder:?' ? 'nebenan, noch aus' : STATE[st]}</small></button>`; }).join('')}</div>`}</div>${more}`;
    return `${rs().unused.length && anders.length + dazu.length > 7 ? '<i class="tight"></i>' : ''}${anders.length ? `<h3>Hier anders als überall</h3>${anders.map(line).join('')}` : ''}${dazu.length ? `<h3>Hier dazu</h3>${dazu.map(line).join('')}` : ''}${more}`;
  };

  /* the smallest size: the field, and one line that says what the next size would show */
  const start = () => { const a = inShort(), l = kinds().filter((x) => x.type !== 'mode').sort((x, y) => y.n - x.n).map((x) => (x.type === 'memory' ? x.label.replace('Einträge', 'Fakten') : plainName({ name: x.label }))), more = l.length ? `${a ? 'dazu' : 'Dazu'} ${l.length > 3 ? `${l.slice(0, 2).join(', ')} und mehr` : and(l)}` : ''; return `<button class="q-go" data-list data-f="go"><span class="q-x"><b>Was hier anders ist</b><small>${esc([a, more].filter(Boolean).join(', '))}</small></span>${ic('down')}</button>`; };

  /* ---------- "Alles ansehen": the compartments of the graphic in its two columns, the same places in every room ---------- */
  const calls = (k) => (k.id === 'chats' ? 'Frühere Chats' : k.name); /* the word a compartment writes into the field */
  const look3 = (f) => (f.here.length || (f.special && f.base.length) ? 'here' : f.off.length ? 'offhere' : f.base.length || f.id === 'app' ? 'base' : 'off');
  /* what stands in a compartment. First, always at the same place, its own sign: solid when something is on, otherwise the empty shape it
     would stand in, as on a tool board; crossed out when it is off here. What is only here has the accent */
  const standing = (f, room, px) => {
    const count = (l) => l.reduce((a, t) => { const x = drawAs(t.type); a[x] = (a[x] || 0) + 1; return a; }, {}), by = count(f.here), no = count(f.off), p = f.sym, a = [];
    if (f.id === 'app') return `<i>${obj('mode', { px, st: f.special ? 'own' : 'base' })}</i>`; if (f.id === 'mcp') a.push({ type: p, st: { off: 'l-off', read: 'own', all: 'base' }[rs().server] }); else if (no[p] && !by[p] && no[p] >= (count(f.base)[p] || 0)) a.push({ type: p, st: 'l-off' }); else if (!by[p]) a.push({ type: p, st: f.base.length ? 'base' : 'c-sh' });
    Object.entries(by).filter(([type]) => type !== 'mcp').sort((x, y) => (y[0] === p) - (x[0] === p)).forEach(([type, n]) => a.push({ type, n, st: 'own' })); Object.keys(no).filter((type) => type !== p).forEach((type) => a.push({ type, st: 'l-off' }));
    const p2 = Math.round(px * .8), all = a.length, sum = () => a.reduce((w, x, i) => w + objW(x.type, x.n, i ? p2 : px) + 8, -8); /* its own sign is the large one */ while (a.length > 1 && sum() > room) a.pop();
    if (a.length < all && a[0].st === 'base') a[0].st = 'own'; return a.map((o, i) => `<i>${obj(o.type, { ...o, n: room ? o.n : 1, px: i ? p2 : px })}</i>`).join('');
  };
  /* what a skill is about: its effect up to the last noun. "Termine" is what people look for, not "Abläufe" */
  const about = (t) => t.effect.match(/^.*\p{Lu}[\p{L}-]*/u)?.[0] || t.effect;
  /* each name is a way of its own: it goes into the field, the answer has the switch. The number leads to the end of the list */
  const offNames = (l, slim) => {
    const seen = new Set(), names = l.map((t) => [about(t), t.id]).filter(([w]) => !seen.has(w) && seen.add(w) && !(slim && /[ -]/.test(w) && !/^Word/.test(w))), card = isNew() && T.look === 'postkarten', show = names.slice(0, slim ? (card ? 4 : 6) : card ? 8 : 11), n = l.length - show.length;
    return `<p class="c-o"><b>Aus:</b> ${show.map(([w, id], i) => `<span><button data-word="${esc(w)}" data-aim="${esc(id)}" data-f="a-${esc(id)}">${esc(w)}</button>${i < show.length - 1 ? ',' : ''}</span>`).join(' ')}${n ? ` und <button data-word="Abläufe" data-jump="Aus" data-f="a-rest">${n} weitere</button>` : ''}</p>`;
  };
  const goes = (f) => `data-word="${esc(calls(f))}" data-f="k-${f.id}" data-row="k-${f.id}"`;
  const cell = (f, slim, cur) => {
    const cls = `${f.cls} ${f.special ? 'sp' : ''} ${f.id === cur ? 'cur' : ''}`, go3 = `${goes(f)} ${f.id === cur ? 'aria-current="true"' : ''} ${slim ? `aria-label="${esc(`${f.name}, ${f.says}`)}"` : ''}`;
    const inside = `<span class="c-r"><span class="c-p">${standing(f, slim ? 0 : f.when === 'immer' ? 78 : isNew() ? (T.look === 'zeichen' ? 74 : 60) : T.look === 'zeichen' ? 114 : 108, slim ? 32 : 42)}</span><span class="c-w"><span class="c-n"><b>${f.name}</b>${slim || f.marks.length ? '' : `<i>${esc(f.sub)}</i>`}</span>${slim ? '' : `${f.marks.length ? `<span class="c-t">${tags(f)}</span>` : ''}<small>${esc(f.says)}</small>`}</span></span>`;
    return f.id === 'skill' ? `<div class="c-f tall ${cls}"><button class="c-b" ${go3}>${inside}</button>${f.rest.length > 3 ? offNames(f.rest, slim) : ''}</div>` : `<button class="c-f c-b ${cls}" ${go3}>${inside}</button>`;
  };
  /* cur: the open compartment. The rack steps aside then: narrower, but every compartment stays where it is */
  const everything = (cur) => {
    const f = faecher(), app = f.find((x) => x.id === 'app');
    return `<div class="c-all ${cur ? 'slim' : ''}">${COLUMNS.slice(0, 2).map(([when, name, sub]) => `<section class="${when}"><h3>${name}${cur ? '' : ` <small>${sub}</small>`}</h3><div>${f.filter((x) => x.when === when).map((x) => cell(x, !!cur, cur)).join('')}</div></section>`).join('')}<button class="c-f c-b c-set k-app ${app.special ? 'sp' : ''} ${cur === 'app' ? 'cur' : ''}" ${goes(app)} ${cur === 'app' ? 'aria-current="true"' : ''}><b>Einstellungen</b>${settingsOf().map((s) => `<span class="${s.here ? 'on' : ''}"><i>${obj(s.type, { px: 32, st: s.here ? 'own' : 'base' })}</i><span><small>${s.name}</small>${esc(s.value)}</span></span>`).join('')}</button></div>`;
  };
  /* ---------- one compartment, opened: what lies in the folder, what is on here, what is on everywhere, what is off ---------- */
  const WHY = { memory: 'Liest Snotra bei jeder Nachricht mit.', rules: 'Regeln mit „Immer“ liest Snotra bei jeder Nachricht mit, von den anderen nur den Titel, bis sie greifen.', agents: 'Liest Snotra bei jeder Nachricht mit.', files: 'Im Raum liest Snotra, ohne zu fragen. Ordner nebenan gibst du einzeln frei.', shell: 'Befehle laufen in der Sandbox. Programme und Adressen darüber hinaus erlaubst du einzeln.', web: 'Suchwörter und Adressen verlassen dabei deinen Rechner.', mcp: 'Holt sich Snotra, wenn es passt.', image: 'Snotra malt, was du beschreibst.', chats: 'Snotra liest nach, wenn es für deine Frage wichtig ist.', app: 'Gilt für jede Nachricht in diesem Raum.' };
  const thingRow = (t, mixed, was) => {
    const st = stateOf(t.id), id = esc(t.id); if (t.id === SERVER.id) return serverRow(); const now = was && was !== st ? `jetzt hier ${isOn(t.id) ? 'an' : 'aus'}` : '';
    return `<li data-row="${id}" class="${st} ${['skill', 'rules'].includes(t.fach) && !mixed ? '' : 'two'}">${mixed ? `<i data-fly="${id}">${kindSym(t, { px: 24, st })}</i>` : ''}<span class="q-x"><b>${esc(title(t))}</b><small>${esc(t.type === 'folder' ? 'liegt nebenan' : (mixed && TYPES[t.type][1] !== 'Werkzeug') || t.count ? called(t) : plainName(t))}${now ? `, <em>${now}</em>` : ''}</small>${t.id === 'files:Schreiben' ? tags(t) : ''}</span>${badge(t)}<button class="q-v" data-${isOn(t.id) ? 'off' : 'on'}="${id}" data-f="t-${id}" aria-label="${esc(title(t))}: ${verb(st, t).toLowerCase()}">${verb(st, t)}</button></li>`;
  };
  /* the big server: one control, its consequence, and the few tools that are on by name */
  const serverRow = () => { const v = rs().server, say = v === 'all' ? 'So wie du es überall eingestellt hast.' : serverSays(v), w = SERVER.onNames.slice(SERVER.on.r), r = SERVER.onNames.slice(0, SERVER.on.r); return `<li class="srv ${v === 'off' ? 'offhere' : ''}" data-srv data-row="${SERVER.id}"><i data-fly="${SERVER.id}">${kindSym('mcp', { px: 30, st: v === 'off' ? 'offhere' : v === 'read' ? 'here' : 'base' })}</i><span class="q-x"><b>Tickets und Wiki bearbeiten</b><small>Server Jira und Confluence</small></span>${stops()}<p class="q-say" aria-live="polite" data-say="${esc(say)}">${esc(say)}</p><p class="muted">${v === 'off' ? '' : v === 'read' ? `An sind ${esc(and(r))}. Hier aus sind ${esc(and(w))}.` : `An sind ${esc(and([...r, ...w]))}.`}</p></li>`; };
  /* the groups stay as they were when the compartment was opened: no row runs away under the pointer */
  const held = (k, type, others) => {
    const key = `${T.room}/${k.id}/${at.q}`; if (at.held?.key === key) return at.held.l;
    const f = faecher().find((x) => x.id === k.id), first = (l) => [...l].sort((a, b) => (b.type === type) - (a.type === type)), mine = (o) => f.here.filter((t) => (originOf(t.id) === 'ordner') === o), read = f.id === 'mcp' && rs().server === 'read' ? f.base.filter((t) => t.id === SERVER.id) : [], app = k.id === 'app';
    const l = [['Hier aus', f.off], ['Liegt im Ordner', mine(true)], ['Hier an', [...mine(false), ...read]], ['An, wie überall', f.base.filter((t) => !read.includes(t))], ['Liegt nebenan, noch aus', k.id === 'files' ? nextDoor() : []], [app ? 'Aus, überall gilt der Modus Intelligent' : 'Aus', f.rest], [`Passt auch zu „${at.q.trim()}“`, others.map((h) => h.t)]];
    at.held = { key, l: l.filter(([, x]) => x.length).map(([name, x], i) => [name, first(x).map((t) => [t.id, stateOf(t.id)]), /^Passt/.test(name)]) }; return at.held.l;
  };
  /* a long compartment says at its top how it is divided and goes there */
  const SHORT = { 'Hier aus': 'hier aus', 'Liegt im Ordner': 'im Ordner', 'Hier an': 'hier an', 'An, wie überall': 'wie überall', 'Liegt nebenan, noch aus': 'nebenan', Aus: 'aus' };
  const parts = (l) => (l.length > 1 && l.reduce((n, [, x]) => n + x.length, 0) > 9 ? `<nav class="c-j" aria-label="In diesem Fach">${l.filter(([name]) => SHORT[name]).map(([name, x]) => `<button data-to="${name}" data-f="to-${name}">${x.length} ${SHORT[name]}</button>`).join('')}</nav>` : '');
  const jump = (name, soft) => { const b = $('.c-1', view()), h = b && $$('h3', b).find((e) => e.dataset.g === name); if (h) b.scrollTo({ top: rect(h).y - rect(b).y + b.scrollTop - ($('.c-j', b)?.offsetHeight || 0) + 5, behavior: soft && !calm() ? 'smooth' : 'auto' }); };
  const compartment = (k, type, others) => {
    const f = faecher().find((x) => x.id === k.id), app = k.id === 'app', mixed = ['files', 'shell', 'app', 'mcp'].includes(k.id), groups = held(k, type, others);
    const info = app ? `<h3>Wie überall</h3><ul>${settingsOf().filter((s) => s.type !== 'mode').map((s) => `<li class="base"><i>${kindSym(s.type, { px: 24, st: 'base' })}</i><span class="q-x"><b>${s.name} ${esc(s.value)}</b></span></li>`).join('')}</ul>` : '';
    const why = k.id === 'agents' && !f.all.length ? 'In diesem Ordner liegt keine. Legst du eine an, liest Snotra sie bei jeder Nachricht mit.' : `${f.cost || WHY[k.id]}${k.id === 'skill' ? ' Was ein Skill sonst braucht, fragt Snotra im Chat.' : ''}`;
    return `<div class="c-2">${everything(k.id)}<div class="c-1 ${f.cls}" data-scroll="c-${k.id}"><header><span class="c-p">${standing(f, 150, 48)}</span><span><span class="c-n"><b>${f.name}</b><i>${esc(f.sub)}</i></span>${f.marks.length ? `<span class="c-t">${tags(f)}</span>` : ''}</span></header><p>${why}</p>${parts(groups)}${groups.map(([name, l, all]) => `<h3 data-g="${esc(name)}">${esc(name)}</h3><ul>${l.map(([id, was]) => thingRow(find1(id), mixed || all, was)).join('')}</ul>`).join('')}${info}</div></div>`;
  };

  /* ---------- the sheet ---------- */
  const showsAll = () => at.all || (isNew() && !call(at.q).ready);
  /* field, list, rack: how large the sheet is follows from what it shows */
  const isWide = () => { const c = call(at.q); return showsAll() || c.everything || !!c.kind; };
  const differs = () => { const d = diff(); return d.anders.length + d.dazu.length > 0; };
  const body = () => {
    const c = call(at.q); if (at.all || c.everything || (isNew() && !c.ready)) return everything(); if (!c.ready) return at.list || c.differ || !differs() ? list() : start(); if (c.kind) return compartment(c.kind, c.type, c.others); at.sel = Math.min(at.sel, Math.max(0, c.hits.length - 1));
    if (!c.hits.length) return `<div class="q-0"><span class="q-none">${kindSym('chats', { px: 56, st: 'base' })}</span><div><b>Für „${esc(at.q.trim())}“ liegt nichts bereit.</b><p>${isNew() ? 'Geh ruhig hinein und frag Snotra im Chat danach, oder schau nach, <button class="link" data-all data-f="all2">was es alles gibt</button>.' : 'Frag Snotra, was trotzdem geht, oder schau nach, <button class="link" data-all data-f="all2">was es alles gibt</button>.'}</p>${isNew() ? '' : `<p class="q-b"><button class="btn p" data-asksnotra data-f="asks">Snotra fragen${RET}</button></p>`}</div></div>`;
    return `${c.hits.map((h, i) => row(h, i, c, at.sel)).join('')}${c.more ? `<p class="q-more">Noch ${c.more} weitere. Ein Wort mehr hilft.</p>` : ''}`;
  };
  const UNDO = (n) => (n.undo ? ' <button class="link" data-undo data-f="undo">Rückgängig</button>' : '');
  const keys = (...l) => `<span class="q-k">${l.map(([k2, t]) => `${[...k2].length > 2 ? `<kbd>${k2}</kbd>` : [...k2].map((x) => `<kbd>${x}</kbd>`).join('')}<span>${t}</span>`).join('')}</span>`;
  const foot = () => {
    const c = call(at.q), all = at.all || c.everything || !c.ready, h = !all && !c.kind && c.hits[at.sel], done = '<button class="btn" data-close data-f="done">Fertig<kbd aria-hidden="true">Esc</kbd></button>', here = isNew() ? 'Es gilt, sobald du den Raum betrittst.' : 'Was du änderst, gilt nur in diesem Raum.';
    if (at.note) return `<span class="q-n" role="status">${at.note.no ? '' : ic('check')}<span>${at.note.text}${UNDO(at.note)}</span></span>${done}`;
    if (!all) {
      /* the button in the answer says what Return does; only a server that is off has no such button */
      const l = [...(h?.server && !c.want && !isOn(h.t.id) ? [['⏎', 'wie überall']] : []), ...(c.hits.length > 1 && h ? [['↑↓', 'anderer Treffer']] : []), ...(c.kind && $$('.c-1 li button', view()).length ? [['↓', 'in die Liste']] : [])]; return `${l.length ? keys(...l) : `<span>${here}</span>`}${done}`;
    }
    if (at.all || c.everything || isNew()) return `<span>${faecher().some((f) => f.special) ? '<i class="c-lg"></i>Getönt ist, was hier anders ist als überall.' : 'Klick auf ein Fach, um hier etwas zu ändern.'}</span>${done}`;
    return `<span>${!differs() ? 'Was es überall gibt, gibt es auch hier.' : at.list || c.differ ? 'Alles andere ist wie überall.' : here}</span>${done}`;
  };
  /* the end of the field: empty it, and the way to the complete view and back. It stands where you look when no word comes to mind */
  const fieldEnd = () => { const shown = showsAll() || call(at.q).everything; return `${at.q ? `<button class="q-cl" data-clear data-f="clear" aria-label="Feld leeren">${ic('x')}</button>` : ''}${shown ? (isNew() ? '' : `<button class="btn q-see" data-list data-f="see">${differs() ? 'Nur was hier anders ist' : 'Zurück'}</button>`) : '<button class="btn q-see" data-all data-f="see">Alles ansehen</button>'}`; };
  const heard = () => { const c = call(at.q); if (at.all || !c.ready) return ''; if (c.everything) return 'Alles, was es gibt, in zehn Fächern.'; if (c.kind) return `${c.kind.name}: ${faecher().find((f) => f.id === c.kind.id).says}.`; const h = c.hits[at.sel]; return h ? `${c.hits.length} Treffer. ${title(h.t)}, ${nameOf(h.t)}. ${isOn(h.t.id) ? 'Ist hier schon an.' : `Eingabetaste: ${verb(h.st, h.t)}.`}` : 'Dafür liegt nichts bereit.'; };
  const HINT = () => (isNew() ? 'Fehlt noch etwas? Zum Beispiel Termine' : 'Was brauchst du hier? Zum Beispiel Termine');
  const sheet = () => `<div class="q-wrap ${isNew() ? 'new' : ''}"><div class="q-veil" data-close></div><section class="q-sheet ${isWide() ? 'wide' : ''}" role="dialog" aria-label="${esc(T.room)} einrichten"><div class="q-f"><span class="q-m">${look().mark(theRoom(), { px: 34, on: true })}</span><input id="q" value="${esc(at.q)}" autocomplete="off" spellcheck="false" placeholder="${HINT()}" aria-label="Was brauchst du hier?" aria-describedby="q-live"><span class="q-fe">${fieldEnd()}</span></div><div class="q-body" data-scroll="sheet">${body()}</div><div class="q-bd">${unused()}</div><div class="q-ft">${foot()}</div><span class="vh" id="q-live" role="status">${heard()}</span></section></div>`;
  const noteBar = () => (at.note && !at.open ? `<div class="q-note" role="status"><p>${at.note.text}${UNDO(at.note)}</p></div>` : '');

  /* ---------- the new room: what I would do, three ticks, one button ---------- */
  const FROM = ['steuer-2026', 'gartenplaner', 'kundenportal'];
  /* copied once: what is off, how it asks, what was switched on. Programs come as open rows, a yes counts for one room only */
  const likeOf = (id) => { const m = M[id]; return { off: [...m.off], mode: m.mode, here: [...m.here].filter((x) => !/^(host|folder):/.test(x)) }; };
  const likeSay = (id) => { const l = likeOf(id), nm = (a) => three(a.map((x) => plainName(find1(x, id)))); return cap([l.off.length ? `ohne ${nm(l.off)}` : '', l.mode ? 'fragt bei jedem Schritt' : '', l.here.length ? `mit ${nm(l.here)}` : ''].filter(Boolean).join(', ')); };
  const takeLike = (id) => { const l = likeOf(id), m = rs(); if (l.mode) m.picks.mode = true; l.off.forEach((x) => nu.less.set(x, true)); l.here.forEach((x) => { if (!nu.got.includes(x)) { nu.got.push(x); nu.from[x] = id; if (!needsYes(x)) m.extra.push(x); } }); };
  const newRows = () => {
    const of = (id) => find1(id), offer = OFFERS.map((o) => ({ key: o.key, id: o.id, type: of(o.id).type, on: rs().picks[o.key], effect: o.effect, why: o.why, t: of(o.id), offer: true }));
    const got = nu.got.map((id) => { const t = of(id); return { key: id, id, type: t.type, on: rs().extra.includes(id), effect: title(t), why: `${called(t)}, ${nu.from[id] ? `in ${nu.from[id]} erlaubt, hier noch nicht` : 'von dir eingeschaltet'}`, t }; });
    const less = [...nu.less].map(([id, on]) => { const t = of(id); return { key: `less ${id}`, id, type: t.type, on, effect: `Ohne ${plainName(t)}`, why: `${t.effect}. Überall an, hier aus`, t, less: true }; });
    const stop = nu.stop === 'all' ? [] : [{ key: 'stop', id: SERVER.id, type: 'mcp', on: true, effect: nu.stop === 'read' ? 'Jira und Confluence nur lesen' : 'Ohne Jira und Confluence', why: serverSays(nu.stop), t: BYID[SERVER.id], less: nu.stop === 'off', stop: true }];
    return [...offer, ...got, ...less, ...stop];
  };
  /* what lies in the folder is in the picture from the start. On a full card what is off stands only in the sentences: crossed out it would hide others */
  const newThings = (rows) => [...rs().folder.filter((t) => !rows.some((r) => r.less && r.on && r.id === t.id)).map((t) => ({ id: t.id, type: t.type, label: t.name, st: 'on' })), ...rows.filter((r) => (r.on || r.offer) && !(r.on && r.less && T.look === 'postkarten' && rows.length > 5)).map((r) => ({ id: r.id, type: r.type, label: plainName(r.t), st: !r.on ? 'ghost' : r.less ? 'off' : 'on', ...(r.stop && !r.less ? { sub: 'Hier nur lesen' } : {}) }))];
  /* what is off is said before what was added; when it gets too much, the folder's own thing is said by the picture alone */
  const newSays = (rows) => {
    const say = (r) => (r.stop ? SRV[nu.stop] : r.less ? offSay(r.t) : canSay(r.t)), on = rows.filter((r) => r.on), max = T.look === 'zeichen' ? 5 : 4;
    const l = [...on.filter((r) => r.offer), ...on.filter((r) => r.less || r.stop), ...on.filter((r) => !r.offer && !r.less && !r.stop)].map(say), own = newThings([]).filter((x) => !rows.some((r) => r.less && r.on && r.id === x.id)).map((x) => canSay(find1(x.id)));
    return l.length > max ? [...l.slice(0, max - 1), `Und ${l.length - max + 1} weitere Dinge, links angehakt.`] : [...own, ...l].slice(-max);
  };
  const drop = () => {
    const c = call(nu.q); if (!c.ready) return ''; const l = c.hits.slice(0, 3), more = c.more + c.hits.length - l.length, f = c.kind && faecher().find((x) => x.id === c.kind.id); nu.sel = Math.min(nu.sel, Math.max(0, l.length - 1));
    if (f || c.everything) return `<div class="n-drop"><div class="q-h sel" data-row="kind"><i class="q-s">${f ? kindSym(f, { px: 34, st: look3(f) }) : kindSym('files', { px: 34, st: 'base' })}</i><span class="q-x"><b>${f ? f.name : 'Alles, was es gibt'}</b><small>${esc(f ? f.says : 'in zehn Fächern')}</small></span><span class="q-r"><button class="btn p" data-into data-f="into">Ansehen${RET}</button></span></div></div>`;
    return `<div class="n-drop ${l.length ? '' : 'miss'}">${l.length ? l.map((h, i) => row(h, i, c, nu.sel)).join('') + (more ? `<p class="q-more">Noch ${more} weitere. Ein Wort mehr hilft.</p>` : '') : `<p class="q-more">Für „${esc(nu.q.trim())}“ liegt nichts bereit. Geh ruhig hinein und frag Snotra im Chat danach.</p>`}</div>`;
  };
  const flip = (l) => { const d = $('.n-drop', l), i = $('.n-f', l); if (d) d.classList.toggle('up', rect(i).y + rect(i).h > 560); };
  const WIDE = { zeichen: 452, postkarten: 640 }; /* a little less desk around the card, so that rail, list and card have room */
  const ASKS = { program: 'benutzen', host: 'erreichen', folder: 'lesen' };
  const fresh = () => {
    const rows = newRows(), n = rows.filter((r) => r.on && !r.less).length, some = rows.some((r) => r.on), w = WIDE[T.look] || look().side.w, asks = rows.filter((r) => r.on && !r.less && ASKS[r.type]);
    const tick = (r) => `<div class="n-r ${r.on ? 'on' : ''}" data-row="${esc(r.key)}"><button role="checkbox" aria-checked="${r.on}" data-offer="${esc(r.key)}" data-f="o-${esc(r.key)}"><span class="n-t">${ic('check')}</span><i class="q-s" data-fly="${esc(r.id)}">${kindSym(r.type, { px: 34, st: r.less ? (r.on ? 'offhere' : 'base') : r.on ? 'here' : 'off' })}</i><span class="q-x"><b>${esc(r.effect)}</b><small>${esc(r.why)}</small></span></button></div>`;
    const menu = `<div class="n-menu" role="menu">${FROM.map((id) => `<button role="menuitem" data-likeof="${id}" data-f="lk-${id}">${look().mark(theRoom(id), { px: 34 })}<span><b>${id}</b><small>${esc(likeSay(id))}</small></span></button>`).join('')}<p>Wird einmal übernommen. Adressen und Ordner bleiben dort, Programme hakst du selbst an.</p></div>`;
    return `${titlebar('<span class="nm">Neuer Raum</span>')}${railHTML()}<main class="n-l" ${at.open ? 'inert' : ''} data-scroll="new" style="right:${w}px"><div class="n-in"><h1>So würde ich hofladen einrichten.</h1><p class="n-sub">Im Ordner liegen 6 Word-Dateien und eine Preisliste, die Bibliothek ist geteilt.</p>
      <div class="n-rows">${rows.map(tick).join('')}</div>
      <p class="n-al">${ALREADY.text} Alles andere ist wie überall.</p>
      <div class="n-f"><input id="q2" value="${esc(nu.q)}" autocomplete="off" spellcheck="false" placeholder="Fehlt noch etwas? Zum Beispiel Termine" aria-label="Fehlt noch etwas?"><button class="btn q-see" data-all data-f="see2">Alles ansehen</button><div class="n-dw">${drop()}</div></div>
      <div class="n-go"><button class="btn p" data-in data-f="in">${n ? `Mit ${n === 1 ? 'einem Ding' : `${n} Dingen`} betreten` : some ? 'Betreten' : 'Betreten, alles wie überall'}</button>${some ? '<button class="btn" data-plain data-f="plain" data-tip="Ohne die Vorschläge, alles wie überall">Einfach loslegen</button>' : ''}<span class="n-lk"><button class="link" data-like data-f="like" aria-expanded="${nu.menu}">Einrichten wie …</button>${nu.menu ? menu : ''}</span></div>
      <p class="n-hint">${asks.length ? `Beim Betreten fragt dein System einmal, ob Snotra ${esc(asks.length > 2 ? 'das darf' : `${and(asks.map((r) => `${plainName(r.t)} ${ASKS[r.type]}`))} darf`)}.` : 'Nichts davon ist endgültig. Dazuholen und ausschalten geht jederzeit.'}</p></div></main><aside class="n-p" style="width:${w}px">${look().portrait(theRoom(), { things: newThings(rows), says: newSays(rows), foot: `<div class="n-pk"><span>Daran erkennst du den Raum</span>${look().picks(TALK[0].choices, theRoom().emblem, { px: 44 })}</div>` })}</aside>${at.open ? sheet() : ''}`;
  };

  /* ---------- motion: things go into the picture above the file tree and come out of it ---------- */
  const go = (el, frames, ms, easing, delay) => anim(el, frames, ms, easing, delay).then(() => el?.getAnimations?.().forEach((a) => a.cancel()));
  const HEAD = '.z-hd,.p-hd', SAID = '.p-ln p,.p-msg,.z-sa p';
  const drawn = (el) => (el ? $('svg', el) || el : null);
  const solid = (id) => kindSym(id, { px: 40 });
  const fly = async (l, html, a, b, delay = 0, ms = 640) => {
    const c = document.createElement('div'); c.className = 'q-fly'; c.innerHTML = html; c.style.cssText = `left:${a.x}px;top:${a.y}px;width:${a.w}px;height:${a.h}px`; l.append(c);
    const s = Math.max(.5, Math.min(b.h / a.h, 3)), dx = b.x + b.w / 2 - a.x - a.w / 2, dy = b.y + b.h / 2 - a.y - a.h / 2, up = Math.min(60, Math.abs(dx) * .18 + 18);
    await anim(c, [{ transform: 'none' }, { transform: `translate(${dx * .46}px,${dy * .5 - up}px) scale(${1 + (s - 1) * .4 + .12})`, offset: .48 }, { transform: `translate(${dx}px,${dy}px) scale(${s})` }], ms, INOUT, delay); c.remove();
  };
  const rowOf = (id, l = view()) => $$('[data-row]', l).filter((e) => e.dataset.row === id).at(-1);
  /* where a thing starts from: its symbol, or the beginning of its row */
  const startOf = (id, r = rowOf(id)) => { if (!r) return null; const s = $('[data-fly]', r), a = rect(s ? drawn(s) : r); return { id, a: s ? a : { x: a.x + 6, y: a.y + a.h / 2 - 14, w: 28, h: 28 } }; };
  const ghostOf = (el) => { const c = el.cloneNode(true); $$('[id]', c).forEach((e) => e.removeAttribute('id')); $$('[data-undo]', c).forEach((e) => e.removeAttribute('data-undo')); c.inert = true; return c; };
  /* the sheet grows out of the door, in the new room out of the field */
  const unfold = (l) => {
    const s = $('.q-sheet', l), z = T.look === 'zeichen'; if (!s) return; go($('.q-veil', l), [{ opacity: 0 }, { opacity: 1 }], 240); if (isNew()) return go(s, [{ opacity: 0, transform: 'translateY(28px)' }, { opacity: 1, transform: 'none' }], 240);
    const h = s.offsetHeight, w = s.offsetWidth; go(s, [{ clipPath: z ? `inset(7px ${w - 226}px ${h - 42}px 8px round 6px)` : `inset(0 ${w - 240}px ${h - 40}px 0 round 6px)` }, { clipPath: 'inset(-30px -30px -30px -30px round 6px)' }], 300);
  };
  /* the sheet goes from one size to the next; its corner at the door stays where it is */
  const grow = (s, w, h, ms) => { if (!s || !h) return; const w2 = s.offsetWidth, h2 = s.offsetHeight, body2 = $('.q-body', s), inner = body2.firstElementChild; if (Math.abs(w - w2) + Math.abs(h - h2) <= 2) return; if (s.matches('.wide') && inner && !calm()) { inner.style.cssText = `flex:none;width:${body2.clientWidth}px;height:${body2.clientHeight}px`; setTimeout(() => { inner.style.cssText = ''; }, ms + 30); } go(s, [{ width: `${w}px`, height: `${h}px`, maxHeight: 'none' }, { width: `${w2}px`, height: `${h2}px`, maxHeight: 'none' }], ms, w === w2 ? 'ease-out' : INOUT); };
  /* wide and narrow rack are the same one: its two columns and the settings go from one width to the other */
  const cells = (l) => ({ slim: !!$('.slim', l), w: $('.q-sheet .c-all', l)?.offsetWidth, r: $$('.q-sheet .c-all>*', l).map(rect) });
  const walk = (l, was) => {
    const rack = $('.q-sheet .c-all', l), now = $$('.q-sheet .c-all>*', l), slim = !!$('.slim', l), one = $('.q-sheet .c-1', l); if (!was.r.length || !now.length || was.slim === slim) return; const to = now.map(rect), w = rack.offsetWidth;
    /* nothing changes its lines on the way: what stands in the compartments has its last width from the start */
    if (!calm()) { rack.classList.add('go'); $$('.c-r,.c-o', rack).map((e) => [e, e.offsetWidth]).forEach(([e, x]) => { e.style.width = `${x}px`; }); setTimeout(() => { rack.classList.remove('go'); $$('.c-r,.c-o', rack).forEach((e) => { e.style.width = ''; }); }, 290); }
    /* the compartment comes in at the edge of the rack, like a drawer */
    if (slim && !calm()) { one.style.cssText = `flex:none;width:${one.offsetWidth}px`; setTimeout(() => { one.style.cssText = ''; }, 290); go(rack, [{ width: `${was.w}px` }, { width: `${w}px` }], 260, INOUT); }
    now.forEach((e, i) => { const o = was.r[i]; go(e, [{ transform: `translateX(${o.x - to[i].x}px)`, width: `${o.w}px` }, { transform: 'none', width: `${to[i].w}px` }], 260, INOUT); });
  };
  const play = async (l, f) => {
    if (f.sheet) { const c = f.sheet; c.classList.add('bye'); l.append(c); anim(c, [{ opacity: 1 }, { opacity: 0 }], 170, 'ease-out').then(() => c.remove()); }
    const nt = $('.q-note', l); if (nt && f.sheet) go(nt, [{ height: 0, opacity: 0 }, { height: `${nt.offsetHeight}px`, opacity: 1 }], 260, EASE, 120);
    /* rows that stay slide to their new place, the sheet takes its new height */
    if (f.rows) { $$('.q-sheet [data-row]', l).forEach((e) => { const y = f.rows[e.dataset.row], n = rect(e).y; if (y == null) go(e, [{ opacity: 0 }, { opacity: 1 }], 260); else if (Math.abs(y - n) > 1) go(e, [{ transform: `translateY(${y - n}px)` }, { transform: 'none' }], 280); }); grow($('.q-sheet', l), f.w, f.h, 280); }
    const hd = $(HEAD, l); if (!hd) return;
    if (f.out?.length) f.out.forEach(({ id, a }, i) => { const c = document.createElement('div'); c.className = 'q-fly'; c.innerHTML = solid(id); c.style.cssText = `left:${a.x + a.w / 2 - a.h / 2}px;top:${a.y}px;width:${a.h}px;height:${a.h}px`; l.append(c); anim(c, [{ transform: 'none', opacity: 1 }, { transform: 'translateY(34px) rotate(9deg)', opacity: 0 }], 480, 'ease-in', i * 70).then(() => c.remove()); });
    if (f.parts?.length && f.head && !calm()) { /* the old picture stays until the things have arrived */
      const to = f.parts.map((p) => { const e = drawn(look().spot(hd, p.id)); return e ? rect(e) : rect(hd); }); $('.l-door', f.head)?.replaceWith($('.l-door', hd).cloneNode(true)); hd.before(f.head); hd.style.display = 'none';
      await Promise.all(f.parts.map((p, i) => fly(l, solid(p.id), p.a, to[i], i * 90))); f.head.remove(); hd.style.display = '';
      f.parts.forEach((p) => { const e = drawn(look().spot(hd, p.id)); if (e && !(e instanceof SVGGElement)) go(e, [{ transform: 'scale(1.16)' }, { transform: 'none' }], 260); else if (e) { const g = e.firstElementChild?.nextElementSibling; if (g) go(g, [{ opacity: .3 }, { opacity: 1 }], 260); } });
    }
    const p = $('p', hd); if (p && f.say != null && p.textContent !== f.say) { const c = getComputedStyle(p).color, b = getComputedStyle($('.l-door', hd) || p).color; go(p, [{ color: b, opacity: 0 }, { color: b, opacity: 1, offset: .22 }, { color: b, opacity: 1, offset: .7 }, { color: c, opacity: 1 }], 1300, 'linear'); }
  };
  /* on the screen for a new room: a ticked thing goes from its row into the picture, and the card gets its sentence */
  const intoPicture = async (l, f) => {
    const p = $('.n-p', l); $$(SAID, p).filter((e) => !f.says.includes(e.textContent)).forEach((e) => go(e, [{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], 520, 'ease-out', 260));
    if (f.id) { const r = rowOf(at.open ? f.id : f.row, l); if (r && f.newrow && !at.open) go(r, [{ opacity: 0, transform: 'translateY(-8px)' }, { opacity: 1, transform: 'none' }], 260); const from = f.from || startOf(f.id, r)?.a, t = look().spot(p, f.id); if (from && t?.dataset.ids?.split('|').includes(f.id)) { const g = drawn(t); g.style.opacity = 0; await fly(l, solid(f.id), from, rect(g), 0, 600); g.style.opacity = ''; } }
    if (f.pick) { const big = $('.z-fl > .z-sg,.p-pl .p-st', p); if (big) go(big, [{ transform: `translate(${f.pick.x - rect(big).x}px,${f.pick.y - rect(big).y}px) scale(${f.pick.w / rect(big).w})`, transformOrigin: '0 0' }, { transform: 'none', transformOrigin: '0 0' }], 460, INOUT); const em = $('.p-ob.em', p); if (em) go(em, [{ transform: 'scale(.6)', opacity: 0 }, { transform: 'none', opacity: 1 }], 380); }
  };
  /* moving in: the picture itself moves to its place above the file tree, the sign to the rail */
  const movedIn = async (l, f) => {
    $$('.s-body .mid,.s-body .right,.s-body .tree', l).forEach((e) => go(e, [{ opacity: 0 }, { opacity: 1 }], 520, 'ease-out', 120)); const hd = $(HEAD, l), rail = $('.s-rail .on svg', l), jobs = [], hide = (e) => { if (e) e.style.opacity = 0; return () => { if (e) e.style.opacity = ''; }; };
    if (calm()) return;
    if (f.pic) { const t = $('.p-hp', hd), b = rect(t), show = hide(t), { c, a } = f.pic; c.style.cssText = `position:absolute;left:${a.x}px;top:${a.y}px;width:${a.w}px;height:${a.h}px;z-index:40;overflow:hidden`; l.append(c); jobs.push(anim(c, [{ transform: 'none', transformOrigin: '0 0' }, { transform: `translate(${b.x - a.x}px,${b.y - a.y}px) scale(${b.w / a.w},${b.h / a.h})`, transformOrigin: '0 0' }], 700, INOUT).then(() => { show(); c.remove(); })); }
    if (f.sign && rail) { const show = hide(rail); jobs.push(fly(l, f.sign.html, f.sign.a, rect(rail), 0, 700).then(show)); }
    f.parts.forEach((p, i) => { const e = drawn(look().spot(hd, p.id)); if (!e) return; const show = hide(e); jobs.push(fly(l, solid(p.id), p.a, rect(e), 60 + i * 70, 640).then(show)); });
    await Promise.all(jobs);
  };

  /* the nearest compartment in the direction of an arrow key */
  const near = (from, key) => { const own = from.closest('.c-f'), a = rect(own), dx = { ArrowLeft: -1, ArrowRight: 1 }[key] || 0, dy = { ArrowUp: -1, ArrowDown: 1 }[key] || 0, mid = (r) => [r.x + r.w / 2, r.y + r.h / 2], [ax, ay] = mid(a); return $$('.c-b', view()).map((c) => { const r = rect(c.closest('.c-f')), [x, y] = mid(r); return { c, along: dx ? (x - ax) * dx : (y - ay) * dy, aside: dx ? Math.max(0, r.y - ay, ay - r.y - r.h) : Math.max(0, r.x - ax, ax - r.x - r.w) }; }).filter((x) => x.along > 8 && x.c.closest('.c-f') !== own).sort((x, y) => x.along + x.aside * 3 - y.along - y.aside * 3)[0]?.c; };

  /* ---------- actions in a room ---------- */
  const b1 = (t) => `<b>${esc(plainName(t))}</b>`, said = () => $$(SAID, $('.n-p', view())).map((e) => e.textContent), field = () => $('#q')?.focus({ preventScroll: true });
  const openSheet = (o = {}) => { Object.assign(at, { open: true, q: '', sel: 0, all: false, list: false, more: '', note: null, held: null, kept: null, aim: '', ...o }); at.stay.clear(); paint('sheet'); };
  /* closing hands the sheet to the motion and gives the cursor back to the message, or to the field of the new room */
  const shut = () => { const w = $('.q-wrap', view()); fx = { ...fx, sheet: w && ghostOf(w) }; Object.assign(at, { open: false, q: '', all: false, list: false, more: '', held: null, kept: null, aim: '' }); };
  const back = () => (isNew() ? $('#q2')?.focus({ preventScroll: true }) : toChat());
  const close = (keep) => { shut(); if (!keep || isNew() || at.note?.no) at.note = null; paint('closed'); back(); };
  /* on: the thing goes from its row into the picture; called out, the sheet closes and the cursor is back in the message */
  const doOn = (id, stay) => askSystem(id, () => {
    const t = find1(id), was = stateOf(id), from = startOf(id); fx = { parts: from && !BYID[id]?.base && id !== MODE ? [from] : [] }; if (!stay) shut();
    at.note = { text: id === MODE ? 'Snotra fragt hier bei jedem Schritt.' : `${b1(t)} ist hier ${was === 'offhere' ? 'wieder ' : ''}an, ab deiner nächsten Nachricht.`, back: id === MODE ? 'Hier gilt wieder der Modus Intelligent.' : `${b1(t)} ist hier wieder aus.`, undo: true }; turnOn(id); if (!stay) toChat();
  }, () => { at.note = { text: `${b1(find1(id))} bleibt hier aus.`, no: true }; paint('refused'); });
  const outOf = (ids) => { const hd = $(HEAD, view()); return ids.filter((id) => stateOf(id) === 'here').map((id) => { const e = drawn(look().spot(hd, id)); return e && { id, a: rect(e) }; }).filter((x) => x && x.a.h > 14); };
  const doOff = (id, stay) => { const t = find1(id); fx = { out: outOf([id]) }; if (!stay) shut(); at.note = { text: id === MODE ? 'Hier gilt wieder der Modus Intelligent, wie überall.' : `${b1(t)} ist hier aus.`, back: id === MODE ? 'Snotra fragt hier wieder bei jedem Schritt.' : `${b1(t)} ist hier wieder an.`, undo: true }; turnOff(id); if (!stay) toChat(); };
  const server = (v, stay) => { const old = rs().server; if (v === old) return stay ? undefined : close(); fx = {}; if (!stay) shut(); at.note = { text: SRV[v], back: SRV[old], undo: true }; setServer(v); if (!stay) toChat(); };
  const away = () => { const l = rs().unused.filter((id) => isOn(id) && !at.stay.has(id)); if (!l.length) return; fx = { out: outOf(l) }; at.note = { text: `Weggeräumt: ${esc(and(l.map((id) => plainName(find1(id)))))}.`, back: 'Alles ist wieder da.', undo: true }; at.more = ''; at.kept = null; putAway(l); };
  const stayAll = () => { fx = {}; at.note = { text: 'Bleibt alles hier.', back: 'Der Vorschlag ist wieder da.', undo: true }; change('Bleibt alles hier', (m) => { m.unused = []; }); };
  const askSnotra = () => { const q = at.q.trim(); fx = null; shut(); at.note = null; answerWith({ q: `Ich brauche hier etwas für „${q}“.` }, { a: 'Dafür liegt nichts bereit. Sag mir, was am Ende herauskommen soll, dann versuche ich es mit dem, was hier an ist. Wenn du es öfter brauchst, schreibe ich dir einen Skill dafür.' }); };
  /* Return does what was called out. Without "aus" or "nur lesen" it only ever switches on; the name of a kind alone changes nothing */
  const ret = () => { const c = call(at.q), h = c.hits[at.sel]; if (at.all || !c.ready || c.kind || c.everything) return; if (!h) return askSnotra(); const on = isOn(h.t.id); if (h.server) return c.want ? server(c.want) : on ? close() : server('all'); if (c.want === 'off') return on ? doOff(h.t.id) : close(); return on ? close() : doOn(h.t.id); };

  /* ---------- actions in the new room: nothing is changed before you enter, only the list ---------- */
  const pick = (id, on) => {
    const m = rs(), o = OFFERS.find((x) => x.id === id), t = find1(id), from = startOf(id)?.a; fx = { says: said() };
    if (o) m.picks[o.key] = on; else if (t.base || m.folder.some((x) => x.id === id)) { if (on) nu.less.delete(id); else nu.less.set(id, true); } else if (on) { if (!nu.got.includes(id)) { nu.got.push(id); fx.newrow = true; } if (!m.extra.includes(id)) m.extra.push(id); } else m.extra = m.extra.filter((x) => x !== id);
    if (on && !nu.less.has(id)) Object.assign(fx, { id, row: o?.key || id, from }); at.note = at.open ? { text: on ? `${b1(t)} ist hier an.` : `${b1(t)} ist hier aus.` } : null; Object.assign(nu, { q: '', sel: 0 }); paint('new'); if (!at.open) $('#q2').focus();
  };
  const newStop = (v) => { fx = { says: said() }; nu.stop = v; at.note = at.open ? { text: SRV[v] } : null; paint('new'); };
  const toggle = (key) => { const m = rs(), r = newRows().find((x) => x.key === key); fx = { says: said() }; if (r.stop) nu.stop = 'all'; else if (r.less) nu.less.set(r.id, !r.on); else if (r.offer) m.picks[key] = !r.on; else m.extra = r.on ? m.extra.filter((x) => x !== key) : [...m.extra, key]; if (!r.on && !r.less) Object.assign(fx, { row: key, id: r.id }); paint('new'); };
  const enter = (plain) => {
    const go2 = (no = []) => {
      const p = $('.n-p', view()), rows = asIf(newRows).filter((r) => r.on && !r.less && !no.includes(r.id)), stays = plain ? [] : [...rs().folder.map((t) => t.id), ...rows.map((r) => r.id)], pic = $('.p-pic .p-sc', p), sg = $('.z-fl > .z-sg', p);
      fx = { parts: pic ? [] : stays.map((id) => { const e = drawn(look().spot(p, id)); return e && { id, a: rect(e) }; }).filter(Boolean), sign: sg && { a: rect(sg), html: sg.outerHTML }, pic: pic && { c: pic.cloneNode(true), a: rect(pic) } };
      if (pic) $$('.p-ob[data-thing]', fx.pic.c).filter((e) => !(e.dataset.ids || e.dataset.thing).split('|').some((x) => stays.includes(x))).forEach((e) => { const g = e.parentNode, sh = g.previousElementSibling; if (sh?.matches('.shade')) sh.remove(); g.remove(); });
      nu.plain = !!plain; Object.assign(at, { open: false, q: '', all: false, note: { text: `${no.length ? `Ohne <b>${esc(and(no.map((id) => plainName(find1(id)))))}</b>, weil du es nicht erlaubt hast.` : 'Passt etwas nicht?'} <button class="link" data-undo data-f="undo">Zurück zur Auswahl</button>` } }); moveIn(plain ? { plain } : { without: no });
    };
    return plain ? go2() : askSystem(chosen(), () => go2(), go2);
  };
  const intoSheet = () => { const q = nu.q; Object.assign(nu, { q: '', sel: 0 }); openSheet({ q: call(q).everything ? '' : q }); };

  /* ---------- the chat: two moments, both after Snotra has called a tool ----------
     1. The tool is on everywhere and off here: the line from the list, with the verb that puts it right.
     2. The approval for a server: next to yes and no the server's own control, so that the answer can hold for the room.
     In the app the model decides which tool it calls. Here a few sentences are prepared; every other one gets an honest answer */
  const talk = () => rs().talk.said, drawn1 = (x) => Object.defineProperty(x, 'a', { get: () => entry(x), configurable: true }), put = (...l) => talk().push(...l.map((x) => (x.k ? drawn1(x) : x)));
  const NOTE = () => (T.room === 'kundenportal' ? '„Rechnungsliste ist fertig, Merge Request folgt.“' : '„Ist erledigt, die Einzelheiten liegen im Ordner.“');
  const TAX = 'steuer-2026', WEB = { kundenportal: ['Schriften in PDF einbetten Lizenz', 'Drei Quellen sagen dasselbe: Eine Schrift darf nur ins PDF, wenn ihre Lizenz das Einbetten erlaubt.'], [TAX]: ['Abgabefrist Steuererklärung 2026', 'Ohne Steuerberatung ist die Erklärung am <b>2. August 2027</b> fällig, der 31. Juli ist ein Samstag.'] };
  /* { id, line: what was called, write, ask: the approval, done, no } */
  const toolFor = (s, text) => {
    if (/\b(jira|confluence|wiki|tickets?)\b|-ticket/.test(s)) return /schreib|trag|kommentier|ander|\bleg |aktualisier/.test(s) ? { id: SERVER.id, write: true, line: 'Jira: Kommentar schreiben', ask: ['Darf Snotra einen Kommentar in Jira schreiben?', `${T.room === 'kundenportal' ? 'Ticket KP-214: ' : ''}${NOTE()}`], done: { t: 'Kommentar in Jira geschrieben', a: 'Der Stand steht im Ticket.' }, no: `Gut, ins Ticket schreibe ich nichts. Zum Einfügen: ${NOTE()}` }
      : { id: SERVER.id, line: 'Jira: Ticket lesen', done: { t: 'Ticket gelesen', a: 'Das Ticket ist offen. Zuletzt hat Anna nach dem Stand gefragt.' }, no: 'Dann weiß ich nur, was hier im Ordner steht. Das Ticket kommt darin nicht vor.' };
    if (T.room === TAX && /\bpython\b|pandas|auswert|\bwerte\b/.test(s)) return { id: 'host:pypi.org', line: 'Python: Paket von pypi.org laden', done: { t: 'Python ausgeführt', a: 'Von Januar bis Oktober sind es 412 Belege. Bei 8 fehlt der Betrag.' }, no: 'Dann rechne ich mit dem, was schon da ist: Von Januar bis Oktober sind es 412 Belege.' };
    if (/internet|google|im netz\b|\bwetter\b|\bbis wann\b|\bfrist/.test(s)) { const [what, a] = (/schrift|steuer/.test(s) && WEB[T.room]) || [text.trim().replace(/[?.!]+$/, ''), 'Drei Quellen passen. Zwei sagen dasselbe, die dritte ist von 2021 und überholt.']; return { id: 'web:Websuche', line: `Websuche: „${what}“`, ask: ['Darf Snotra im Internet suchen?', `Gesucht wird „${what}“.`], done: { t: '3 Seiten gelesen', a }, no: 'Dann antworte ich aus dem, was ich weiß und was hier liegt. Es kann veraltet sein.' }; }
    return null;
  };
  /* things that are off everywhere: Snotra has no tool to call then and says so. It names no skill, it only shows the door; your word stands in the field then */
  const FAR = [[/kalender|\btermin/, 'skill:kalender', 'An deinen Kalender', 'Kalender'], [/e-?mail|\bmails?\b|postfach/, 'skill:mail', 'An deine Mails', 'Mails'], [/\bteams\b/, 'skill:teams', 'An deine Teams-Nachrichten', 'Teams']];
  const barred = (c, at1 = rs().server) => (c.id === SERVER.id ? at1 === 'off' || (at1 === 'read' && c.write) : stateOf(c.id) === 'offhere');
  const callTool = (c, at1) => (barred(c, at1) ? [{ k: 'off', c }] : c.ask ? [{ k: 'ask', c }] : [c.done]);
  const EXAMPLES = () => ({ kundenportal: [['Such im Internet, welche Schriften ins PDF dürfen', 'die Websuche ist hier aus'], ['Schreib den Stand in das Jira-Ticket', 'eine Freigabe'], [LAST.kundenportal.draft, 'dafür fehlt noch etwas']], [TAX]: [['Bis wann muss ich die Steuer abgeben?', 'die Websuche ist hier aus'], ['Werte die Belege mit Python aus', 'eine Adresse ist hier aus']] })[T.room] || [['Schreib den Stand in das Jira-Ticket', 'eine Freigabe']];
  const btn = (attr, text, cls = '') => `<button class="btn ${cls}" ${attr}>${text}</button>`;
  const undo1 = (n) => (n === rs().log.length ? ' <button class="link" data-undo data-f="undo">Rückgängig</button>' : '');
  const called1 = (c) => `<div class="t">${ic('right')}<span>${esc(c.line)}</span></div>`;
  const entry = (x) => {
    if (x.k === 'note') return `<div class="t"><span>${x.text}</span></div>`;
    if (x.k === 'done') return `<div class="t a-done">${x.undone ? '' : ic('check')}<span>${x.undone ? x.back : x.text + undo1(x.n)}</span></div>`;
    if (x.k === 'miss') return `<div class="a-t"><div>${x.who} komme ich in diesem Raum nicht heran. Hol dazu, was fehlt, deine Nachricht steht noch unten.</div>${isOn(x.id) ? '' : `<div class="starts">${btn(`data-door="${x.word}" data-f="door2"`, `${ic('plus')}Dazuholen …`)}</div>`}</div>`;
    if (x.k === 'lost') return `<div class="a-t"><div>Im Mockup kenne ich nur ein paar Sätze, zum Beispiel:</div>${talk().at(-1) === x ? `<div class="starts">${EXAMPLES().map(([t]) => btn(`data-a="say" data-text="${esc(t)}"`, esc(t))).join('')}</div>` : ''}</div>`;
    const { c } = x, t = find1(c.id), srv = c.id === SERVER.id;
    if (x.k === 'ask') return `<div class="a-t">${called1(c)}<div class="ask s-ask a-ask"><b>${esc(c.ask[0])}</b><br><span class="muted">${esc(c.ask[1])}</span><div class="acts">${btn('data-a="once" data-f="once"', 'Einmal erlauben', 'p')}${btn('data-a="deny" data-f="deny"', 'Ablehnen')}</div>${srv ? `<div class="a-3" data-srv><b>Und künftig in diesem Raum?</b>${stops('read')}<p class="q-say" data-say="${esc(LESS)}">${esc(LESS)}</p></div>` : ''}</div></div>`;
    const l = srv ? { title: SRV[rs().server], sub: t.effect } : { title: offSay(t), sub: subOf({ off: true, n: 1, ids: [c.id], key: c.id }) };
    return `<div class="a-t">${called1(c)}<section class="a-c ${srv ? 'srv' : ''}" ${srv ? 'data-srv' : ''} aria-label="${esc(l.title)}"><div class="a-h"><i data-fly="${esc(c.id)}">${kindSym(t, { px: 40, st: srv && rs().server === 'read' ? 'here' : 'offhere' })}</i><span class="q-x"><b>${esc(l.title)}</b><small>${esc(l.sub)}</small></span></div>${srv ? `${stops()}<p class="q-say" data-say="${esc(serverSays(rs().server))}">${esc(serverSays(rs().server))}</p>` : needsYes(c.id) ? '<p>Dein System fragt vorher einmal nach.</p>' : ''}${marksOf(t).length ? `<p>${tags(t)}</p>` : ''}<div class="acts">${srv ? '' : btn('data-a="on" data-f="yes"', 'Hier einschalten', 'p')}${btn('data-a="off" data-f="no"', 'Weiter ohne')}</div></section></div>`;
  };
  const LESS = `Nur lesen lehnt das ab und schaltet hier ${SERVER.on.w} schreibende Werkzeuge aus.`;
  const openOne = () => { const x = talk().at(-1); return ['off', 'ask'].includes(x?.k) ? x : null; };
  const reply = (...l) => { put(...l); paint('said'); chatEnd(); toChat(); };
  /* whoever writes on leaves the question behind: nothing has changed then */
  const shelve = () => { const x = openOne(); if (x) { talk().pop(); put({ k: 'note', text: `${esc(x.c.line)}: offen gelassen, es hat sich nichts geändert.` }); } };
  const said1 = (text) => {
    const s = norm(text), c = toolFor(s, text), far = FAR.find(([re, id]) => re.test(s) && !isOn(id)); at.note = null; shelve();
    if (!c && !far && (/kalender|\btermin/.test(s) || FIRST.includes(text.trim()))) return false; /* the shared chat knows the rest */
    if (!c && far) rs().talk.draft = text; reply({ q: text }, ...(c ? callTool(c) : far ? [{ k: 'miss', id: far[1], who: far[2], word: far[3] }] : [{ k: 'lost' }])); return true;
  };
  /* a sentence from a button; what stands half-written in the message field stays there */
  const sendThis = (text) => { const d = rs().talk.draft; if (at.open) shut(); fx = null; say(text); if (rs().talk.draft !== text) rs().talk.draft = d; paint('draft'); chatEnd(); toChat(); };
  /* settled: the question becomes one line that can be taken back, and the answer runs on */
  const settle = (text, back2, next, fn) => { talk().pop(); put({ k: 'done', text, back: back2, n: rs().log.length + 1 }, ...next); at.note = null; fx = {}; fn(); chatEnd(); toChat(); };
  const inChat = (what) => {
    const x = openOne(); if (!x) return; const { c } = x, t = find1(c.id);
    if (what === 'on') return askSystem(c.id, () => settle(`<b>${esc(plainName(t))}</b> ist hier wieder an.`, `<b>${esc(plainName(t))}</b> ist hier wieder aus.`, [c.done], () => turnOn(c.id)), () => { talk().pop(); reply({ k: 'note', text: 'Nicht erlaubt.' }, { a: c.no }); });
    talk().pop(); reply({ k: 'note', text: { once: 'Einmal erlaubt', deny: 'Abgelehnt', off: 'Es bleibt, wie es ist' }[what] }, ...(what === 'once' ? [c.done] : [{ a: c.no }]));
  };
  const stopInChat = (v) => {
    const x = openOne(), old = rs().server; if (!x || v === old) return; const { c } = x, rank = { off: 0, read: 1, all: 2 }, down = rank[v] < rank[old];
    settle(SRV[v], SRV[old], x.k === 'ask' || down || barred(c, v) ? [{ a: c.no }] : callTool(c, v), () => setServer(v));
  };

  const more = (l) => `<span class="a-try">${l.map(([t, why]) => `<button data-a4="${esc(t)}">${esc(t)} <small>${why}</small></button>`).join('')}</span>`;
  WAY({
    id: 'w4', name: 'Kombination',
    caps: {
      neu: 'Drei Vorschläge mit Haken und ein Knopf. Was fehlt, schreibst du ins Feld, zum Beispiel <b>termine</b>; es wird die vierte Zeile. Fällt dir kein Wort ein, zeigt <b>Alles ansehen</b> dieselben Fächer wie später im Raum.',
      get dazu() { return `<b>Dazuholen …</b> oder <b>⌘ J</b> öffnet ein Feld: <b>termin</b>, <b>xlsx</b>, <b>internet</b>, <b>jira nur lesen</b>, <b>regeln</b>, ohne Treffer <b>rechnung</b>. Ohne Wort: <b>Alles ansehen</b>, dort führt auch jedes Wort hinter „Aus“ zu seinem Schalter. Im Chat meldet sich Snotra nur, wenn ein Werkzeug gebraucht wird. Diese Nachrichten sind vorbereitet:${more(EXAMPLES())}`; },
      get auf() { return `Ein Klick auf den Namen oder das Bild öffnet dasselbe Blatt als Liste: nur, was hier anders ist als überall, in höchstens acht Zeilen. Was du änderst, bleibt an seinem Platz stehen, bis du das Blatt wieder öffnest. In der Leiste links: <b>steuer-2026</b>, <b>gartenplaner</b>, <b>segelschein</b>.${T.room === TAX ? more(EXAMPLES()) : ''}`; },
    },
    tasks: {
      neu: ['click [data-in]'], neuAnders: ['click [data-pick=teapot]', 'click [data-offer=fotos]', 'click [data-in]', 'click [data-sys=ok]'],
      kalender: ['key Meta+j', 'type termin', 'key Enter'], nurlesen: ['key Meta+j', 'type jira', 'click [data-stop=read]'],
      warum: ['click [data-back="web:Websuche"]'], weg: ['click [data-away]'],
    },
    open: (sit) => { fx = null; Object.assign(at, { open: sit === 'auf', list: true, q: '', sel: 0, all: false, more: '', note: null, held: null, kept: null, aim: '' }); at.stay.clear(); if (sit === 'neu') { Object.assign(nu, { q: '', sel: 0, got: [], from: {}, stop: 'all', plain: false, menu: false }); nu.less.clear(); } },
    view: () => (isNew() ? asIf(fresh) : windowOf({ door: at.open ? 'open' : true, over: at.open ? sheet() : '' }).replace('<div class="tree">', `${noteBar()}<div class="tree">`)),
    said: said1,
    update: (what, info, l) => {
      /* typing and choosing only change the inside of the sheet */
      if (what === 'type' && at.open) return asIf(() => {
        const s = $('.q-sheet', l), h = s.offsetHeight, w = s.offsetWidth, was = cells(l), a = document.activeElement?.dataset?.f; s.classList.toggle('wide', isWide()); $('.q-body', l).innerHTML = body(); $('.q-bd', l).innerHTML = unused(); $('.q-ft', l).innerHTML = foot(); $('.q-fe', l).innerHTML = fieldEnd(); $('#q-live').textContent = heard(); const i = $('#q'); i.placeholder = HINT(); if (i.value !== at.q) i.value = at.q;
        if (a && document.activeElement === document.body) ($(`[data-f="${CSS.escape(a)}"]`, l) || i).focus({ preventScroll: true }); if (info !== 'keep') $('.q-body', l).scrollTop = 0;
        s.getAnimations().forEach((x) => x.cancel()); grow(s, w, h, s.offsetWidth === w ? 170 : 260); walk(l, was); return true;
      });
      if (what === 'type2') { $('.n-dw', l).innerHTML = asIf(drop); flip(l); return true; }
      /* what was left out in the new room is part of moving in, and is taken back with it */
      if (what === 'movedin' && !nu.plain) leaveOut(rs());
      /* once you have sent something, what was said about your next message is over */
      if (what === 'said' && !at.open) at.note = null;
      if (what === 'undone') {
        /* what the chat says about it changes, too */
        const len = rs().log.length; if (openOne()) shelve(); talk().filter((x) => x.k === 'done' && !x.undone && x.n > len).forEach((x) => { x.undone = true; }); at.held = at.kept = null;
        fx = {}; const n = at.note; at.note = n?.back && !isNew() ? { text: n.back } : null; if (isNew()) at.open = false; }
      if (['changed', 'undone', 'new'].includes(what)) { fx ||= {}; const hd = $(HEAD, l); if (hd) { if (fx.parts?.length) fx.head = hd.cloneNode(true); fx.say = $('p', hd).textContent; } if (at.open && $('.q-sheet', l)) { fx.rows = Object.fromEntries($$('.q-sheet [data-row]', l).map((e) => [e.dataset.row, rect(e).y])); fx.h = $('.q-sheet', l).offsetHeight; fx.w = $('.q-sheet', l).offsetWidth; } }
      return false;
    },
    mounted: (l, what) => {
      /* what is new in the chat comes in */
      if (!isNew()) { const n = talk().length, key = T.room, box = $('.s-msgs', l), last = seen.m === M && seen[key] || 0; if (seen.m !== M) seen = { m: M }; if (box && n > last && last !== undefined && what !== 'room' && what !== 'open') { const i = talk().slice(last).reduce((a, x) => a + (x.q || x.card || !x.t ? 1 : 2), 0); [...box.children].slice(-i).forEach((e, j) => anim(e, [{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], 300, EASE, j * 50)); } seen[key] = n; }
      const f = fx; fx = null; flip(l);
      if (what === 'open' || what === 'room') return (isNew() ? $('[data-in]', l) : at.open ? $('#q', l) : null)?.focus({ preventScroll: true });
      if (what === 'sheet') { $('#q', l).focus({ preventScroll: true }); if (at.q) $('#q', l).select(); return unfold(l); }
      if (what === 'new' && f) { if (f.rows) play(l, { rows: f.rows, h: f.h, w: f.w }); return void intoPicture(l, f); }
      if (what === 'movedin' && f) return void movedIn(l, f);
      if (what === 'undone' && isNew()) return $('[data-in]', l).focus({ preventScroll: true });
      if (what === 'undone' && !at.open) toChat();
      if (at.open && document.activeElement === document.body) $('#q', l)?.focus({ preventScroll: true });
      if (f) play(l, f);
    },
    click: (e, c) => {
      let x; const fresh1 = isNew(); if (e.detail > 1 && c('[data-on],[data-off],[data-back],[data-away],[data-stop]')) return; /* the second half of a double click must not take back the first */
      if ((x = c('[data-offer]'))) return toggle(x.dataset.offer);
      if ((x = c('[data-pick]'))) { if (rs().emblem === x.dataset.pick) return; fx = { says: said(), pick: rect($('svg', x)) }; rs().emblem = x.dataset.pick; return paint('new'); }
      if (c('[data-in]')) return enter(); if (c('[data-plain]')) return enter(true); if (c('[data-into]')) return intoSheet();
      if (c('[data-like]')) { nu.menu = !nu.menu; return paint('menu'); } if ((x = c('[data-likeof]'))) { nu.menu = false; fx = { says: said() }; takeLike(x.dataset.likeof); return paint('new'); } if (nu.menu) { nu.menu = false; return paint('menu'); }
      if ((x = c('[data-a]'))) return x.dataset.a === 'say' ? sendThis(x.dataset.text) : inChat(x.dataset.a);
      if ((x = c('[data-door]'))) return at.open && !x.dataset.door ? close(true) : openSheet({ q: x.dataset.door }); if (c('[data-page]')) return at.open && at.list && !at.q && !at.all ? close(true) : at.open ? (Object.assign(at, { q: '', all: false, list: true, note: null, kept: null }), paint('type'), field()) : openSheet({ list: true }); if (c('[data-close]')) return close(true);
      if (c('[data-clear]')) { Object.assign(at, { q: '', sel: 0, note: null, kept: null, aim: '' }); paint('type'); return field(); }
      if ((x = c('[data-stop]')) && c('.right')) return stopInChat(x.dataset.stop);
      if (x) return fresh1 ? newStop(x.dataset.stop) : server(x.dataset.stop, true);
      if ((x = c('[data-on]'))) { const { on } = x.dataset, answer = !!c('.q-h'); return fresh1 ? pick(on, true) : doOn(on, !answer); }
      if ((x = c('[data-off]'))) return fresh1 ? pick(x.dataset.off, false) : doOff(x.dataset.off, true);
      if ((x = c('[data-back]'))) return x.dataset.back === MODE ? doOff(MODE, true) : doOn(x.dataset.back, true);
      if ((x = c('[data-more]'))) { at.more = at.more === x.dataset.more ? '' : x.dataset.more; at.note = null; paint('type', 'keep'); const o = $('.q-l.open', view()), b = $('.q-body', view()); if (o) { const over = rect(o).y + rect(o).h - rect(b).y - b.clientHeight; if (over > 0) { const y = (el) => rect(el).y - rect(b).y + b.scrollTop, least = b.scrollTop + over, all = $$(':scope>.q-l,:scope>h3', b), to = all.find((el) => y(el) >= least); b.scrollTop = Math.min(to ? y(to) : y(o), y(o)); } } return; }
      if ((x = c('[data-keep]'))) { const id = x.dataset.keep; if (at.stay.has(id)) at.stay.delete(id); else at.stay.add(id); return paint('type', 'keep'); }
      if (c('[data-away]')) return away(); if (c('[data-stayall]')) return stayAll();
      if (c('[data-all]')) { if (!at.open) return openSheet({ all: true }); Object.assign(at, { q: '', all: true, note: null, kept: null }); paint('type'); return field(); }
      if ((x = c('[data-to]'))) return jump(x.dataset.to, true);
      if (c('[data-list]')) { Object.assign(at, { q: '', all: false, list: true, note: null, kept: null }); paint('type'); return field(); }
      if ((x = c('[data-word]'))) { Object.assign(at, { q: x.dataset.word, sel: 0, all: false, note: null, kept: null, aim: x.dataset.aim || '' }); paint('type'); field(); if (x.dataset.jump) jump(x.dataset.jump); return $('#q').select(); }
      if (c('[data-asksnotra]')) return askSnotra();
    },
    input: (e) => { if (e.target.id === 'q') { Object.assign(at, { q: e.target.value, sel: 0, all: false, more: '', kept: null, aim: '' }); at.note = null; paint('type'); } else if (e.target.id === 'q2') { nu.q = e.target.value; nu.sel = 0; paint('type2'); } },
    /* before you choose a stop, the line below says what it will mean */
    hover: (e) => { const s = e.target.closest?.('[data-stop]'), box = s?.closest('[data-srv]'); $$('.q-say', view()).forEach((p) => { const mine = box && p.closest('[data-srv]') === box && s.dataset.stop !== stopNow(), t = mine ? serverSays(s.dataset.stop) : p.dataset.say, names = p.nextElementSibling; if (p.textContent !== t) p.textContent = t; if (names?.matches('.muted')) names.style.visibility = mine ? 'hidden' : ''; }); },
    focus: (e) => way().hover(e),
    key: (e) => {
      const cmd = (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'j', { id } = e.target, arrow = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0, move = (l, i) => (i + arrow + l) % l;
      if (cmd) { e.preventDefault(); return at.open ? close(true) : isNew() ? openSheet({ all: true }) : openSheet(); }
      if (e.key === 'Escape') { if (at.open) { e.preventDefault(); return close(true); } if (isNew() && (nu.q || nu.menu)) { nu.q = ''; nu.menu = false; return paint('esc'); } return; }
      if (id === 'q2') {
        const c = asIf(() => call(nu.q)), l = c.hits.slice(0, 3); if (arrow && l.length && !c.kind) { e.preventDefault(); nu.sel = move(l.length, nu.sel); return paint('type2'); }
        if (e.key === 'Enter') { e.preventDefault(); if (!c.ready) return; if (c.kind || c.everything) return intoSheet(); const h = l[nu.sel]; if (h?.server) { if (c.want) { nu.q = ''; newStop(c.want); } } else if (h && isUp(h) === (c.want === 'off')) pick(h.t.id, c.want !== 'off'); } return;
      }
      if (!at.open || !e.target.closest?.('.q-sheet')) return;
      /* arrows go through the answers; in a compartment and in the list they go through its buttons */
      const c = asIf(() => call(at.q)), answers = !at.all && c.ready && !c.kind && !c.everything;
      if (arrow && answers && id === 'q') { if (!c.hits.length) return; e.preventDefault(); at.sel = move(c.hits.length, at.sel); at.note = null; return paint('type', 'keep'); }
      const name1 = e.target.closest?.('.c-o button'), names = name1 && $$('button', name1.closest('.c-o')), beside = names?.[names.indexOf(name1) + ({ ArrowLeft: -1, ArrowRight: 1 }[e.key] || NaN)]; if (beside) { e.preventDefault(); return beside.focus({ preventScroll: true }); }
      const cellNow = e.target.closest?.('.c-f'); if (cellNow && /^Arrow/.test(e.key)) { const to = near(cellNow, e.key); if (to || e.key !== 'ArrowUp') { e.preventDefault(); return to?.focus({ preventScroll: true }); } e.preventDefault(); return field(); }
      if (arrow) { const b = [$('#q'), ...$$('.q-body button:not([data-stop],.slim button),.q-body [data-stop][aria-pressed=true]', view())], i = b.indexOf(document.activeElement); if (i < 0) return; e.preventDefault(); const n = b[Math.max(0, Math.min(b.length - 1, i + arrow))]; n.focus({ preventScroll: true }); if (n.id !== 'q') n.scrollIntoView({ block: 'nearest' }); return; }
      if (e.key === 'Enter' && id === 'q') { e.preventDefault(); if (e.repeat) return; if (!isNew()) return ret(); const h = answers && c.hits[at.sel]; if (h?.server) { if (c.want) newStop(c.want); } else if (h && isUp(h) === (c.want === 'off')) pick(h.t.id, c.want !== 'off'); }
    },
  });
  /* the examples under the mockup go straight into the chat */
  $('#cap').addEventListener('click', (e) => { const b = e.target.closest('[data-a4]'); if (b && !system && way().id === 'w4' && !isNew()) sendThis(b.dataset.a4); });
}
