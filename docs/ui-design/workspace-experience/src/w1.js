/* Weg 1 "Zuruf": you name it. One field takes what you need in your own words, Return switches it on here. While the field is
   empty the same sheet shows how this room differs from everywhere. Who does not know the word clicks "Alles ansehen": the
   compartments of the architecture graphic, in its two columns. A compartment is a word, too: a click writes it into the field.
   Two surfaces: the sheet that grows out of the door (q-…, compartments c-…) and the screen for a new room (n-…). */
{
  const MODE = 'mode:Immer fragen';
  const at = { open: false, q: '', sel: 0, all: false, more: '', note: null, stay: new Set() }; /* the sheet */
  const nu = { q: '', sel: 0, got: [], from: {}, less: new Map(), stop: 'all', plain: false, menu: false }; /* the new room: taken along, left out */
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
  const title = (t) => (NAMED[t.effect] ? NAMED[t.effect](plainName(t)) : t.effect || t.name);
  const nameOf = (t) => (t.type === 'folder' ? 'Liegt nebenan' : called(t));
  const SAY = { 'agents:AGENTS.md': 'Ich halte mich an AGENTS.md.', 'skill:docx': 'Ich lese und schreibe deine Word-Dateien.', [MODE]: 'Ich frage dich bei jedem Schritt.', 'folder:../hofladen-fotos': 'Ich lese die Fotos nebenan.', 'skill:kalender': 'Ich lese deine Termine und trage neue ein.', 'skill:mail': 'Ich suche deine Mails und schreibe Entwürfe.' };
  const canSay = (t) => SAY[t.id] || (t.type === 'folder' ? `Ich lese den Ordner ${plainName(t)} nebenan.` : t.type === 'rules' ? `Ich halte mich an: ${t.effect}.` : `Ich kann ${small(t.effect)}.`);
  const whenSay = (w) => (/^\d/.test(w) ? `am ${w.replace(', ', ' ')}` : w === 'gerade eben' ? 'gerade eben eingeschaltet' : w);
  /* the description only where it adds something to the effect */
  const adds = (t) => { const eff = norm(t.effect).split(/[^a-z0-9]+/).filter((x) => x.length > 2), known1 = (x) => eff.some((y) => y.startsWith(x.slice(0, 5)) || x.startsWith(y.slice(0, 5))), parts = t.desc.split(', '), keep = parts.filter((p) => { const w = norm(p).split(/[^a-z0-9]+/).filter((x) => x.length > 3); return w.filter(known1).length < w.length / 2; }); return !keep.length || /^deren/.test(keep[0]) ? '' : `${keep[0] !== parts[0] && !/^\d/.test(keep[0]) ? 'auch ' : ''}${keep.join(', ')}`; };

  /* ---------- pictures: one thing, or the same stack as above the file tree. Two types in one line stand side by side ---------- */
  const PILES = {}, stackOf = (type, n) => (PILES[type + Math.min(3, n)] ??= (LOOKS.zeichen.portrait(theRoom(), { things: [{ id: 'x', type, n: Math.min(3, n), label: '', st: 'on' }], says: [] }).match(/<i>(<svg class="sym l-ob[\s\S]*?<\/svg>)<\/i>/) || ['', kindSym(type, { px: 30 })])[1]);
  const pictureOf = (ids, st, px) => { const by = {}; ids.forEach((id) => { const { type } = find1(id); by[type] = (by[type] || 0) + 1; }); const l = Object.entries(by); return st !== 'here' || (l.length === 1 && l[0][1] === 1) ? kindSym(l[0][0], { px, st }) : l.length === 1 ? stackOf(...l[0]) : l.slice(0, 2).map(([type]) => kindSym(type, { px: px - 5 })).join(''); };

  /* ---------- what was called out: filling words fall away, "nur lesen", "aus", "ohne …" are understood ---------- */
  const FILL = new Set('ich du wir brauche brauch will mochte bitte hier mal noch etwas was ein eine einen der die das den dem fur mit zum zur zu im in am auf und oder von kann konnen soll auch mir uns mein meine meinen meiner meinem unser unsere mehr gerne wieder alle haben hatte gib hol zeig will welche gibt es sind habe fruhere fruheren'.split(' '));
  const EVERYTHING = /^(alles( ansehen)?|ubersicht|was (gibt es|kannst du|geht)( hier)?( alles)?)$/;
  /* folders that lie beside this one. They are only named here; reading them is a yes to the system */
  const NEXTDOOR = { kundenportal: ['angebote', 'sitzungen', 'testberichte'], gartenplaner: ['balkon', 'gartenfotos', 'saatgut'], 'steuer-2026': ['kontoauszuege', 'spenden', 'steuer-2025'], segelschein: ['seekarten', 'toernberichte', 'wetterberichte'], hofladen: ['lieferscheine', 'rezepte'] };
  const nextDoor = () => { const there = known().map((t) => t.id); return NEXTDOOR[T.room].map((d) => `folder:../${d}`).filter((id) => !there.includes(id)).map((id) => find1(id)); };
  const hit = (t) => ({ t, st: stateOf(t.id), server: t.id === SERVER.id, yes: needsYes(t.id) });
  const parse = (text) => {
    let w = norm(text).trim().split(/\s+/).filter(Boolean), want = ''; const s = w.join(' '), ro = s.match(/^(.+?) nur( l\w*| a\w*)?$/);
    if (ro) { want = 'read'; w = ro[1].split(' '); } else if (w.length > 1) { if (/^(aus|weg|ausschalten|abschalten|ausmachen)$/.test(w.at(-1))) { want = 'off'; w.pop(); } else if (/^(an|einschalten|anschalten|anmachen)$/.test(w.at(-1))) w.pop(); else if (/^(kein|keine|keinen|ohne|nicht)$/.test(w[0]) && !search(s).hits.length) { want = 'off'; w.shift(); } }
    const rest = w.filter((x) => !FILL.has(x)); return { words: (rest.length ? rest : w).join(' '), want };
  };
  /* { words, want, ready, everything, hits, more, kind, others }: kind is a row of KINDS when its name was called, others are hits beside it */
  const call = (text) => {
    if (EVERYTHING.test(norm(text).trim().replace(/[?.!]+$/, ''))) return { words: '', want: '', ready: true, everything: true, hits: [], more: 0, kind: null, others: [] };
    const p = parse(text), r = search(p.words), w = wordsOf(p.words), ready = w.length > 0; if (r.kind) return { ...p, ...r, ready, others: r.hits.filter((h) => h.t.fach !== r.kind.id) };
    let hits = [...r.hits]; const dir = w.filter((x) => kindWord(x)?.type !== 'folder'), near = dir.length ? nextDoor().filter((t) => dir.every((x) => starts(plainName(t), x))).map(hit) : [];
    hits = dir.length < w.length ? [...near, ...hits] : [...hits, ...near];
    /* an address that is written out exists as soon as it is named */
    const host = w.length === 1 && /^([a-z0-9-]+\.)+[a-z]{2,}$/.test(w[0]) && !/\.(pdf|docx?|xlsx?|pptx?|md|txt|csv|png|jpe?g|svg|html?|json)$/.test(w[0]) && w[0]; if (host && !hits.some((h) => h.t.name === host)) hits.unshift(hit(find1(`host:${host}`)));
    if (p.want === 'off') hits.sort((a, b) => isOn(b.t.id) - isOn(a.t.id));
    return { ...p, ready, kind: null, others: [], hits: hits.slice(0, 5), more: r.more + Math.max(0, hits.length - 5) };
  };

  /* ---------- one answer: symbol, what it does, what it is called, one verb ---------- */
  const RET = '<kbd class="ret" aria-hidden="true">⏎</kbd>';
  const stops = (hot) => `<span class="q-st" role="group" aria-label="Jira und Confluence in diesem Raum">${STOPS.map(([v, n]) => `<button data-stop="${v}" data-f="stop-${v}" aria-pressed="${rs().server === v}" class="${hot === v ? 'hot' : ''}">${n}</button>`).join('')}</span>`;
  const verb = (st) => (st === 'here' && isNew() ? 'Weglassen' : ['here', 'base'].includes(st) ? 'Hier ausschalten' : isNew() ? 'Dazunehmen' : 'Hier einschalten');
  /* what follows from switching it on. A skill grants nothing, and nobody knows beforehand what it will need */
  const after = (h) => (h.yes ? `Dein System fragt ${isNew() ? 'beim Betreten' : 'vorher'} einmal nach.` : h.t.type === 'skill' ? 'Was er sonst braucht, fragt Snotra im Chat.' : '');
  const row = (h, i, p, sel) => {
    const { t, st, server } = h, on = isOn(t.id), hot = i === sel, id = esc(t.id), l1 = mark(title(t), p.words), nm = mark(nameOf(t), p.words), more = t.type === 'mode' || server ? '' : adds(t), full = mark(t.desc, p.words);
    const l2 = `${st === 'offhere' && !server ? `, <em>hier aus</em>${/^\d/.test(whenOf(t.id)) ? ` seit ${whenOf(t.id)}` : ''}` : ''}${more ? ` · ${mark(more, p.words)}` : ''}`, seen = /<mark>/.test(l1 + nm + l2), via = seen ? '' : t.words.split(' ').find((x) => p.words.split(' ').some((y) => y.length > 1 && norm(x).startsWith(y)));
    const next = server && hot && p.want && p.want !== rs().server ? p.want : '', say = server ? (next ? `Mit ⏎: ${serverSays(next)}` : serverSays(rs().server)) : '', off = p.want === 'off' && on;
    const right = server ? stops(next)
      : off ? `<button class="btn p" data-off="${id}" data-f="t-${id}">${verb(st)}${hot ? RET : ''}</button>`
      : on ? `<span class="q-on">${ic('check')}${st === 'base' ? 'Ist schon an, wie überall' : isNew() ? 'Kommt schon mit' : 'Ist hier schon an'}</span><button class="q-v" data-off="${id}" data-f="t-${id}">${verb(st)}</button>`
      : `<button class="btn ${hot ? 'p' : ''}" data-on="${id}" data-f="t-${id}">${verb(st)}${hot ? RET : ''}</button>`;
    const low = server ? `<span class="q-say" aria-live="polite" data-say="${esc(say)}">${esc(say)}</span>` : hot && !on ? `<span>${after(h)}</span>` : '', tg = tags(t);
    return `<div class="q-h ${hot ? 'sel' : ''} ${server ? 'srv' : ''}" data-row="${id}" data-i="${i}"><i class="q-s" data-fly="${id}">${kindSym(t, { px: 34, st })}</i><span class="q-x"><b>${l1}</b><small>${nm}${via ? `, passt zu <mark>${esc(via)}</mark>${l2}` : seen || !/<mark>/.test(full) ? l2 : `${l2.split(' · ')[0]} · ${full}`}</small></span><span class="q-r">${right}</span>${low.length > 13 || tg ? `<p class="q-w">${tg ? `<span>${tg}</span>` : ''}${low}</p>` : ''}</div>`;
  };

  /* ---------- the empty field: how this room differs. The lines come from diff(); what is off gets a line of its own as long as there is room ---------- */
  const lines = () => {
    const d = diff(), off = d.anders.find((l) => l.off), n = d.anders.length + d.dazu.length;
    const anders = d.anders.flatMap((l) => (l !== off || off.n < 2 || n - 1 + off.n > 8 ? [l] : off.ids.map((id) => { const t = find1(id); return { ...off, key: id, type: t.type, title: `${plainName(t)} · hier aus`, sub: t.effect, ids: [id], n: 1 }; })));
    return { anders, dazu: d.dazu };
  };
  const subOf = (l) => { if (l.key === 'mode') return 'Überall gilt der Modus Intelligent'; if (l.n > 1) return l.off ? 'Einzeln wieder einschalten' : l.sub; const [id] = l.ids, w = whenOf(id); return l.off ? `${l.sub}. ${BYID[id]?.base ? 'Überall an' : 'Liegt weiter im Ordner'}${/^\d/.test(w) ? `, hier aus seit ${w}` : ''}` : l.key === 'server' ? l.sub : `${l.sub}${w ? `, ${whenSay(w)}` : ''}`; };
  const quiet = (t, st) => `<button class="q-v" data-${st === 'offhere' ? 'back' : 'off'}="${esc(t.id)}" data-f="p-${esc(t.id)}" aria-label="${esc(title(t))}: ${st === 'offhere' ? 'wieder einschalten' : 'hier ausschalten'}">${st === 'offhere' ? 'Hier einschalten' : 'Hier ausschalten'}</button>`;
  const line = (l) => {
    const st = l.off || (l.key === 'server' && rs().server === 'off') ? 'offhere' : 'here', open = at.more === l.key, key = esc(l.key), base = l.key === 'mode' || BYID[l.ids[0]]?.base;
    const body = `<i class="q-s" data-fly="${key}">${pictureOf(l.ids, st, 30)}</i><span class="q-x"><b>${esc(l.title)}</b><small>${esc(subOf(l))}</small></span>`;
    if (l.n > 1) return `<div class="q-l many ${open ? 'open' : ''}" data-row="${key}"><button class="q-lb" data-more="${key}" data-f="more-${key}" aria-expanded="${open}">${body}<span class="q-c">${ic('down')}</span></button>${open ? `<ul>${l.ids.map((id) => find1(id)).map((t) => `<li data-row="${esc(t.id)}"><span class="q-x"><b>${esc(title(t))}</b><small>${esc([t.type === 'folder' ? 'liegt nebenan' : l.key === 'mehr' ? called(t) : plainName(t), whenOf(t.id) && whenSay(whenOf(t.id))].filter(Boolean).join(', '))}</small>${badge(t)}</span>${quiet(t, stateOf(t.id))}</li>`).join('')}</ul>` : ''}</div>`;
    return `<div class="q-l" data-row="${key}">${body}<span class="q-r">${l.key === 'server' ? stops() : l.key === 'mode' || l.off ? `<button class="btn" data-back="${esc(l.ids[0])}" data-f="back-${key}" aria-label="${esc(l.title)}: ${base ? 'wieder wie überall' : 'wieder einschalten'}">${base ? 'Wie überall' : 'Hier einschalten'}</button>` : quiet(find1(l.ids[0]), 'here')}</span></div>`;
  };
  const badge = (t) => (loadedOf(t) === 'Immer' ? '<em class="q-al">Immer</em>' : '');
  /* what was not used: one finished offer. It stands above the foot and never scrolls away; while a line is open it is one line, too */
  const unused = () => {
    const u = at.all || at.q.trim() || isNew() ? [] : rs().unused.filter((id) => isOn(id)); if (!u.length) return ''; const go2 = u.filter((id) => !at.stay.has(id)), away = `<button class="btn" data-away data-f="away" ${go2.length ? '' : 'disabled'}>Wegräumen</button>`;
    if (at.more) return `<div class="q-un one" data-row="unused"><b>Nicht gebraucht: ${esc(and((go2.length ? go2 : u).map((id) => plainName(find1(id)))))}</b>${away}</div>`;
    return `<div class="q-un" data-row="unused"><b>In den letzten 20 Chats hier nicht gebraucht</b><button class="q-v" data-stayall data-f="stay">Behalten</button><p>${u.map((id) => { const t = find1(id), k2 = at.stay.has(id), n = esc(plainName(t)); return `<button class="q-ch ${k2 ? 'stay' : 'on'}" role="checkbox" aria-checked="${!k2}" aria-label="${n} wegräumen" data-keep="${esc(id)}" data-f="keep-${esc(id)}"><span class="n-t">${ic('check')}</span>${kindSym(t, { px: 20 })}<span>${n}</span>${k2 ? '<em>bleibt</em>' : ''}</button>`; }).join('')}</p>${away}</div>`;
  };
  /* a room that was just made keeps what you left out, as an offer and not as a thing */
  const offers = () => { const l = T.room === 'hofladen' ? OFFERS.filter((o) => !isOn(o.id)) : []; return l.length ? `<h3>Für diesen Ordner vorgeschlagen</h3>${l.map((o) => `<div class="q-l" data-row="${esc(o.id)}"><i class="q-s" data-fly="${esc(o.id)}">${kindSym(o.id, { px: 30, st: 'off' })}</i><span class="q-x"><b>${esc(o.effect)}</b><small>${esc(o.why.replace(', deshalb entscheidest du', ''))}</small></span><span class="q-r"><button class="btn" data-on="${esc(o.id)}" data-f="on-${esc(o.id)}">Hier einschalten</button></span></div>`).join('')}` : ''; };
  /* a room without anything of its own: four words to begin with, each of another kind */
  const TRY = [['Termine', 'skill:kalender'], ['Bilder', 'image:Bilder erzeugen'], ['Jira', SERVER.id], ['Ordner', 'folder:?']];
  const STATE = { base: 'an, wie überall', here: 'hier an', offhere: 'hier aus', off: 'noch aus' };
  const list = () => {
    const { anders, dazu } = lines(), more = offers();
    if (!anders.length && !dazu.length) return `<div class="q-00"><b>In ${esc(T.room)} ist alles wie überall.</b><p>Schreib oben, was du brauchst. Es gilt dann nur in diesem Raum.</p>${more ? '' : `<div class="q-try">${TRY.map(([w, id]) => { const st = id === 'folder:?' ? 'off' : stateOf(id); return `<button data-word="${w}" data-f="w-${w}"><i>${kindSym(id, { px: 40, st })}</i><b>${w}</b><small>${id === 'folder:?' ? 'nebenan, noch aus' : STATE[st]}</small></button>`; }).join('')}</div>`}</div>${more}`;
    return `${rs().unused.length && anders.length + dazu.length > 7 ? '<i class="tight"></i>' : ''}${anders.length ? `<h3>Hier anders, weil du es so eingestellt hast</h3>${anders.map(line).join('')}` : ''}${dazu.length ? `<h3>Hier dazu</h3>${dazu.map(line).join('')}` : ''}${more}`;
  };

  /* ---------- "Alles ansehen": the compartments of the graphic in its two columns, the same places in every room ---------- */
  const calls = (k) => (k.id === 'chats' ? 'Frühere Chats' : k.name); /* the word a compartment writes into the field */
  const look3 = (f) => (f.here.length || (f.special && f.base.length) ? 'here' : f.off.length ? 'offhere' : f.base.length || f.id === 'app' ? 'base' : 'off');
  const cell = (f) => `<button class="c-f ${f.cls} ${f.special ? 'sp' : ''}" data-word="${esc(calls(f))}" data-f="k-${f.id}" data-row="k-${f.id}" ${f.when === 'immer' ? '' : `data-tip="${esc(f.sub)}" data-side="right"`}>${kindSym(f, { px: 34, st: look3(f) })}<span><span class="c-n"><b>${f.name}</b>${tags(f)}</span>${f.when === 'immer' ? `<small>${esc(f.sub)}</small>` : ''}<small class="c-s">${esc(f.says)}</small></span></button>`;
  const everything = () => {
    const f = faecher(), app = f.find((x) => x.id === 'app');
    return `<div class="c-all">${COLUMNS.slice(0, 2).map(([when, name, sub]) => `<section class="${when}"><h3>${name}<small>${sub}</small></h3>${f.filter((x) => x.when === when).map(cell).join('')}</section>`).join('')}<button class="c-set k-app" data-word="Einstellungen" data-f="k-app"><b>Einstellungen</b>${settingsOf().map((s) => `<span class="${s.here ? 'sp' : ''}">${kindSym(s.type, { px: 22, st: s.here ? 'here' : 'base' })}<span>${s.name}${s.here ? ' hier:' : ''} ${esc(s.value)}</span></span>`).join('')}</button></div>`;
  };

  /* ---------- one compartment, opened: what lies in the folder, what is on here, what is on everywhere, what is off ---------- */
  const WHY = { memory: 'Liest Snotra bei jeder Nachricht mit.', rules: 'Regeln mit „Immer“ liest Snotra bei jeder Nachricht mit, von den anderen nur den Titel, bis sie greifen.', agents: 'Liest Snotra bei jeder Nachricht mit.', files: 'Im Raum liest Snotra, ohne zu fragen. Ordner nebenan gibst du einzeln frei.', shell: 'Befehle laufen in der Sandbox. Programme und Adressen darüber hinaus erlaubst du einzeln.', web: 'Suchwörter und Adressen verlassen dabei deinen Rechner.', mcp: 'Holt sich Snotra, wenn es passt.', image: 'Snotra malt, was du beschreibst.', chats: 'Snotra liest nach, wenn es für deine Frage wichtig ist.', app: 'Gilt für jede Nachricht in diesem Raum.' };
  const thingRow = (t, mixed) => {
    const st = stateOf(t.id), id = esc(t.id); if (t.id === SERVER.id) return serverRow();
    return `<li data-row="${id}" class="${st}">${mixed ? `<i data-fly="${id}">${kindSym(t, { px: 24, st })}</i>` : ''}<span class="q-x"><b>${esc(title(t))}</b><small>${esc(t.type === 'folder' ? 'liegt nebenan' : mixed || t.count ? called(t) : plainName(t))}</small>${badge(t)}${t.id === 'files:Schreiben' ? tags(t) : ''}</span><button class="q-v" data-${isOn(t.id) ? 'off' : 'on'}="${id}" data-f="t-${id}" aria-label="${esc(title(t))}: ${verb(st).toLowerCase()}">${verb(st)}</button></li>`;
  };
  /* the big server: one control, its consequence, and the few tools that are on by name */
  const serverRow = () => { const v = rs().server, say = v === 'all' ? 'So wie du es überall eingestellt hast.' : serverSays(v), w = SERVER.onNames.slice(SERVER.on.r), r = SERVER.onNames.slice(0, SERVER.on.r); return `<li class="srv ${v === 'off' ? 'offhere' : ''}" data-row="${SERVER.id}"><i data-fly="${SERVER.id}">${kindSym('mcp', { px: 30, st: v === 'off' ? 'offhere' : v === 'read' ? 'here' : 'base' })}</i><span class="q-x"><b>Tickets und Wiki bearbeiten</b><small>Server Jira und Confluence</small></span>${stops()}<p class="q-say" aria-live="polite" data-say="${esc(say)}">${esc(say)}</p><p class="muted">${v === 'off' ? '' : v === 'read' ? `An sind ${esc(and(r))}. Hier aus sind ${esc(and(w))}.` : `An sind ${esc(and([...r, ...w]))}.`}</p></li>`; };
  const compartment = (k, type, others, q) => {
    const f = faecher().find((x) => x.id === k.id), mixed = ['files', 'shell', 'mcp', 'app'].includes(k.id), first = (l) => [...l].sort((a, b) => (b.type === type) - (a.type === type)), mine = (o) => f.here.filter((t) => (originOf(t.id) === 'ordner') === o), near = k.id === 'files' ? nextDoor() : [];
    const group = (name, l) => (l.length ? `<h3>${name}</h3><ul>${first(l).map((t) => thingRow(t, mixed)).join('')}</ul>` : ''), read = f.id === 'mcp' && rs().server === 'read' ? f.base.filter((t) => t.id === SERVER.id) : [], base = f.base.filter((t) => !read.includes(t));
    const info = k.id === 'app' ? `<h3>Wie überall</h3><ul>${settingsOf().filter((s) => s.type !== 'mode').map((s) => `<li class="base"><i>${kindSym(s.type, { px: 24, st: 'base' })}</i><span class="q-x"><b>${s.name} ${esc(s.value)}</b></span></li>`).join('')}</ul>` : '';
    const why = k.id === 'files' && rs().mode ? 'Hier fragt Snotra jedes Mal. Ordner nebenan gibst du einzeln frei.' : k.id === 'agents' && !f.all.length ? 'In diesem Ordner liegt keine. Legst du eine an, liest Snotra sie bei jeder Nachricht mit.' : f.cost || WHY[k.id];
    return `<div class="c-1 ${f.cls}"><header>${kindSym(f, { px: 44, st: look3(f) })}<span><span class="c-n"><b>${f.name}</b>${tags(f)}</span><small>${esc(f.sub)}</small></span></header><p>${why}</p>${group('Liegt im Ordner', mine(true))}${group(isNew() ? 'Kommt mit' : 'Hier an', [...mine(false), ...read])}${group('Hier aus', f.off)}${k.id === 'app' ? group('Aus, überall gilt der Modus Intelligent', f.rest) : ''}${group('An, wie überall', base)}${info}${group('Liegt nebenan, noch aus', near)}${k.id === 'app' ? '' : group('Aus', f.rest)}${others.length ? `<h3>Passt auch zu „${esc(q.trim())}“</h3><ul>${others.map((h) => thingRow(h.t, true)).join('')}</ul>` : ''}</div>`;
  };

  /* ---------- the sheet ---------- */
  const showsAll = () => at.all || (isNew() && !call(at.q).ready);
  const body = () => {
    const c = call(at.q); if (at.all || c.everything || (isNew() && !c.ready)) return everything(); if (!c.ready) return list(); if (c.kind) return compartment(c.kind, c.type, c.others, at.q); at.sel = Math.min(at.sel, Math.max(0, c.hits.length - 1));
    if (!c.hits.length) return `<div class="q-0"><span class="q-none">${kindSym('chats', { px: 56, st: 'base' })}</span><div><b>Für „${esc(at.q.trim())}“ liegt nichts bereit.</b><p>${isNew() ? 'Geh ruhig hinein und frag Snotra im Chat danach, oder schau nach, was es alles gibt.' : 'Frag Snotra, was trotzdem geht, oder schau nach, was es alles gibt.'}</p><p class="q-b">${isNew() ? '' : `<button class="btn p" data-asksnotra data-f="asks">Snotra fragen${RET}</button>`}<button class="btn" data-all data-f="all2">Alles ansehen</button></p></div></div>`;
    return `${c.hits.map((h, i) => row(h, i, c, at.sel)).join('')}${c.more ? `<p class="q-more">Noch ${c.more} weitere. Ein Wort mehr hilft.</p>` : ''}`;
  };
  const UNDO = (n) => (n.undo ? ' <button class="link" data-undo data-f="undo">Rückgängig</button>' : '');
  const keys = (...l) => `<span class="q-k">${l.map(([k2, t]) => `${[...k2].length > 2 ? `<kbd>${k2}</kbd>` : [...k2].map((x) => `<kbd>${x}</kbd>`).join('')}<span>${t}</span>`).join('')}</span>`;
  const foot = () => {
    const c = call(at.q), all = at.all || c.everything || !c.ready, h = !all && !c.kind && c.hits[at.sel], done = '<button class="btn" data-close data-f="done">Fertig</button>';
    if (at.note) return `<span class="q-n" role="status">${ic('check')}<span>${at.note.text}${UNDO(at.note)}</span></span>${done}`;
    if (h) { const on = isOn(h.t.id), what = h.server ? (c.want === 'read' ? 'nur lesen' : c.want === 'off' && on ? 'hier ausschalten' : on ? '' : 'wie überall') : c.want === 'off' ? (on ? 'hier ausschalten' : '') : on ? '' : isNew() ? 'dazunehmen' : 'hier einschalten'; return `${what ? keys(['⏎', what], ...(c.hits.length > 1 ? [['↑↓', 'anderer Treffer']] : []), ['Esc', 'schließen']) : keys(...(c.hits.length > 1 ? [['↑↓', 'anderer Treffer']] : []), ['Esc', isNew() ? 'schließen' : 'zurück zum Chat'])}${done}`; }
    if (!all) return `${c.kind && !(c.kind.id === 'agents' && !faecher().find((f) => f.id === 'agents').all.length) ? keys(['↓', 'in die Liste'], ['Esc', 'schließen']) : keys(['Esc', 'schließen'])}${done}`;
    if (at.all || c.everything || isNew()) return `<span>${isNew() ? 'Was du dazunimmst, steht danach in der Liste.' : 'Klick auf ein Fach, oder schreib seinen Namen ins Feld.'}</span>${done}`;
    const { anders, dazu } = lines(); return `<span>${anders.length || dazu.length ? 'Alles andere ist wie überall.' : 'Was es überall gibt, gibt es auch hier.'}</span>${done}`;
  };
  /* the end of the field: empty it, and the way to the complete view and back. It stands where you look when no word comes to mind */
  const fieldEnd = () => { const shown = showsAll() || call(at.q).everything; return `${at.q ? `<button class="q-cl" data-clear data-f="clear" aria-label="Feld leeren">${ic('x')}</button>` : ''}${shown ? (isNew() ? '' : `<button class="btn q-see" data-list data-f="see">${rs().off.size || rs().mode || rs().server !== 'all' || things().length ? 'Nur was hier anders ist' : 'Zurück'}</button>`) : '<button class="btn q-see" data-all data-f="see">Alles ansehen</button>'}`; };
  const heard = () => { const c = call(at.q); if (at.all || !c.ready) return ''; if (c.everything) return 'Alles, was es gibt, in zehn Fächern.'; if (c.kind) return `${c.kind.name}: ${faecher().find((f) => f.id === c.kind.id).says}.`; const h = c.hits[at.sel]; return h ? `${c.hits.length} Treffer. ${title(h.t)}, ${nameOf(h.t)}. ${isOn(h.t.id) ? 'Ist hier schon an.' : `Eingabetaste: ${verb(h.st)}.`}` : 'Dafür liegt nichts bereit.'; };
  const HINT = () => (isNew() ? 'Was brauchst du noch?' : showsAll() ? 'Was brauchst du hier?' : 'Was brauchst du hier? Zum Beispiel Termine');
  const sheet = () => `<div class="q-wrap ${isNew() ? 'new' : ''}"><div class="q-veil" data-close></div><section class="q-sheet" role="dialog" aria-label="${esc(T.room)} einrichten"><div class="q-f"><span class="q-m">${look().mark(theRoom(), { px: 34, on: true })}</span><input id="q" value="${esc(at.q)}" autocomplete="off" spellcheck="false" placeholder="${HINT()}" aria-label="Was brauchst du hier?" aria-describedby="q-live"><span class="q-fe">${fieldEnd()}</span></div><div class="q-body" data-scroll="sheet">${body()}</div><div class="q-bd">${unused()}</div><div class="q-ft">${foot()}</div><span class="vh" id="q-live" role="status">${heard()}</span></section></div>`;
  const noteBar = () => (at.note && !at.open ? `<div class="q-note" role="status"><p>${at.note.text}${UNDO(at.note)}</p></div>` : '');

  /* ---------- the new room: what I would do, three ticks, one button ---------- */
  const FROM = ['steuer-2026', 'gartenplaner', 'kundenportal'];
  /* copied once: what is off, how it asks, what was switched on. Programs come as open rows, a yes counts for one room only */
  const likeOf = (id) => { const m = M[id]; return { off: [...m.off], mode: m.mode, here: [...m.here].filter((x) => !/^(host|folder):/.test(x)) }; };
  const likeSay = (id) => { const l = likeOf(id), nm = (a) => three(a.map((x) => plainName(find1(x, id)))); return cap([l.off.length ? `ohne ${nm(l.off)}` : '', l.mode ? 'fragt bei jedem Schritt' : '', l.here.length ? `mit ${nm(l.here)}` : ''].filter(Boolean).join(', ')); };
  const takeLike = (id) => { const l = likeOf(id), m = rs(); if (l.mode) m.picks.mode = true; l.off.forEach((x) => nu.less.set(x, true)); l.here.forEach((x) => { if (!nu.got.includes(x)) { nu.got.push(x); nu.from[x] = id; if (!needsYes(x)) m.extra.push(x); } }); };
  const newRows = () => {
    const of = (id) => find1(id), offer = OFFERS.map((o) => ({ key: o.key, id: o.id, type: of(o.id).type, on: rs().picks[o.key], effect: o.effect, why: o.why, t: of(o.id), offer: true }));
    const got = nu.got.map((id) => { const t = of(id); return { key: id, id, type: t.type, on: rs().extra.includes(id), effect: title(t), why: `${called(t)}, ${nu.from[id] ? `in ${nu.from[id]} erlaubt, hier noch nicht` : 'von dir dazugenommen'}`, t }; });
    const less = [...nu.less].map(([id, on]) => { const t = of(id); return { key: `less ${id}`, id, type: t.type, on, effect: `Ohne ${plainName(t)}`, why: `${t.effect}. Überall an, hier aus`, t, less: true }; });
    const stop = nu.stop === 'all' ? [] : [{ key: 'stop', id: SERVER.id, type: 'mcp', on: true, effect: nu.stop === 'read' ? 'Jira und Confluence nur lesen' : 'Ohne Jira und Confluence', why: serverSays(nu.stop), t: BYID[SERVER.id], less: nu.stop === 'off', stop: true }];
    return [...offer, ...got, ...less, ...stop];
  };
  /* what lies in the folder is in the picture from the start. On a full card what is off stands only in the sentences: crossed out it would hide others */
  const newThings = (rows) => [...rs().folder.filter((t) => !rows.some((r) => r.less && r.on && r.id === t.id)).map((t) => ({ id: t.id, type: t.type, label: t.name, st: 'on' })), ...rows.filter((r) => (r.on || r.offer) && !(r.on && r.less && T.look === 'postkarten' && rows.length > 5)).map((r) => ({ id: r.id, type: r.type, label: plainName(r.t), st: !r.on ? 'ghost' : r.less ? 'off' : 'on', ...(r.stop && !r.less ? { sub: 'Hier nur lesen' } : {}) }))];
  const NOT = { 'web:Websuche': 'Im Internet suche ich hier nicht.', 'web:Seiten abrufen': 'Webseiten rufe ich hier nicht ab.' };
  /* what is off is said before what was added; when it gets too much, the folder's own thing is said by the picture alone */
  const newSays = (rows) => {
    const say = (r) => (r.stop ? (r.less ? 'Jira und Confluence lasse ich hier aus.' : 'In Jira und Confluence lese ich hier nur.') : r.less ? NOT[r.id] || (r.type === 'host' ? `${plainName(r.t)} erreiche ich hier nicht.` : `${plainName(r.t)} lasse ich hier aus.`) : canSay(r.t)), on = rows.filter((r) => r.on), max = T.look === 'zeichen' ? 5 : 4;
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
    const rows = newRows(), n = rows.filter((r) => r.on).length, w = WIDE[T.look] || look().side.w, asks = rows.filter((r) => r.on && !r.less && ASKS[r.type]);
    const tick = (r) => `<div class="n-r ${r.on ? 'on' : ''}" data-row="${esc(r.key)}"><button role="checkbox" aria-checked="${r.on}" data-offer="${esc(r.key)}" data-f="o-${esc(r.key)}"><span class="n-t">${ic('check')}</span><i class="q-s" data-fly="${esc(r.id)}">${kindSym(r.type, { px: 34, st: r.less ? (r.on ? 'offhere' : 'base') : r.on ? 'here' : 'off' })}</i><span class="q-x"><b>${esc(r.effect)}</b><small>${esc(r.why)}</small></span></button></div>`;
    const menu = `<div class="n-menu" role="menu">${FROM.map((id) => `<button role="menuitem" data-likeof="${id}" data-f="lk-${id}">${look().mark(theRoom(id), { px: 34 })}<span><b>${id}</b><small>${esc(likeSay(id))}</small></span></button>`).join('')}<p>Wird einmal übernommen. Adressen und Ordner bleiben dort, Programme hakst du selbst an.</p></div>`;
    return `${titlebar('<span class="nm">Neuer Raum</span>')}${railHTML()}<main class="n-l" data-scroll="new" style="right:${w}px"><div class="n-in"><h1>So würde ich hofladen einrichten.</h1><p class="n-sub">Im Ordner liegen 6 Word-Dateien und eine Preisliste, die Bibliothek ist geteilt.</p>
      <div class="n-rows">${rows.map(tick).join('')}</div>
      <p class="n-al">${ALREADY.text} Alles andere ist wie überall.</p>
      <div class="n-f"><input id="q2" value="${esc(nu.q)}" autocomplete="off" spellcheck="false" placeholder="Fehlt noch etwas? Zum Beispiel Termine" aria-label="Fehlt noch etwas?"><button class="btn q-see" data-all data-f="see2">Alles ansehen</button><div class="n-dw">${drop()}</div></div>
      <div class="n-go"><button class="btn p" data-in data-f="in">${n ? `Mit ${n === 1 ? 'einem Ding' : `${n} Dingen`} betreten` : 'Betreten, alles wie überall'}</button>${n ? '<button class="btn" data-plain data-f="plain" data-tip="Ohne die Vorschläge, alles wie überall">Einfach loslegen</button>' : ''}<span class="n-lk"><button class="link" data-like data-f="like" aria-expanded="${nu.menu}">Einrichten wie …</button>${nu.menu ? menu : ''}</span></div>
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
    const h = s.offsetHeight; go(s, [{ clipPath: z ? `inset(7px ${640 - 226}px ${h - 42}px 8px round 6px)` : `inset(0 ${640 - 240}px ${h - 40}px 0 round 6px)` }, { clipPath: 'inset(-30px -30px -30px -30px round 6px)' }], 300);
  };
  const play = async (l, f) => {
    if (f.sheet) { const c = f.sheet; c.classList.add('bye'); l.append(c); anim(c, [{ opacity: 1 }, { opacity: 0 }], 170, 'ease-out').then(() => c.remove()); }
    const nt = $('.q-note', l); if (nt && f.sheet) go(nt, [{ height: 0, opacity: 0 }, { height: `${nt.offsetHeight}px`, opacity: 1 }], 260, EASE, 120);
    /* rows that stay slide to their new place, the sheet takes its new height */
    if (f.rows) { $$('.q-sheet [data-row]', l).forEach((e) => { const y = f.rows[e.dataset.row], n = rect(e).y; if (y == null) go(e, [{ opacity: 0 }, { opacity: 1 }], 260); else if (Math.abs(y - n) > 1) go(e, [{ transform: `translateY(${y - n}px)` }, { transform: 'none' }], 280); }); const s = $('.q-sheet', l), h = s?.offsetHeight; if (s && f.h && Math.abs(f.h - h) > 1) go(s, [{ height: `${f.h}px` }, { height: `${h}px` }], 280); }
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

  /* ---------- actions in a room ---------- */
  const b1 = (t) => `<b>${esc(plainName(t))}</b>`, said = () => $$(SAID, $('.n-p', view())).map((e) => e.textContent), field = () => $('#q')?.focus({ preventScroll: true });
  const openSheet = (o = {}) => { Object.assign(at, { open: true, q: '', sel: 0, all: false, more: '', note: null, ...o }); at.stay.clear(); paint('sheet'); };
  /* closing hands the sheet to the motion and gives the cursor back to the message, or to the field of the new room */
  const shut = () => { const w = $('.q-wrap', view()); fx = { ...fx, sheet: w && ghostOf(w) }; Object.assign(at, { open: false, q: '', all: false, more: '' }); };
  const back = () => (isNew() ? $('#q2')?.focus({ preventScroll: true }) : toChat());
  const close = (keep) => { shut(); if (!keep || isNew()) at.note = null; paint('closed'); back(); };
  /* on: the thing goes from its row into the picture; called out, the sheet closes and the cursor is back in the message */
  const doOn = (id, stay) => askSystem(id, () => {
    const t = find1(id), was = stateOf(id), from = startOf(id); fx = { parts: from && !BYID[id]?.base && id !== MODE ? [from] : [] }; if (!stay) shut();
    at.note = { text: id === MODE ? 'Snotra fragt hier bei jedem Schritt.' : `${b1(t)} ist hier ${was === 'offhere' ? 'wieder ' : ''}an, ab deiner nächsten Nachricht.`, back: id === MODE ? 'Hier gilt wieder der Modus Intelligent.' : `${b1(t)} ist hier wieder aus.`, undo: true }; turnOn(id); if (!stay) toChat();
  }, () => { at.note = { text: `${b1(find1(id))} bleibt hier aus.` }; paint('refused'); });
  const outOf = (ids) => { const hd = $(HEAD, view()); return ids.filter((id) => stateOf(id) === 'here').map((id) => { const e = drawn(look().spot(hd, id)); return e && { id, a: rect(e) }; }).filter((x) => x && x.a.h > 14); };
  const doOff = (id, stay) => { const t = find1(id); fx = { out: outOf([id]) }; if (!stay) shut(); at.note = { text: id === MODE ? 'Hier gilt wieder der Modus Intelligent, wie überall.' : `${b1(t)} ist hier aus.`, back: id === MODE ? 'Snotra fragt hier wieder bei jedem Schritt.' : `${b1(t)} ist hier wieder an.`, undo: true }; turnOff(id); if (!stay) toChat(); };
  const SRV = { off: '<b>Jira und Confluence</b> ist hier aus.', read: 'In <b>Jira und Confluence</b> liest Snotra hier nur.', all: 'Für <b>Jira und Confluence</b> gilt, was überall gilt.' };
  const server = (v, stay) => { const old = rs().server; if (v === old) return stay ? undefined : close(); fx = {}; if (!stay) shut(); at.note = { text: SRV[v], back: SRV[old], undo: true }; setServer(v); if (!stay) toChat(); };
  const away = () => { const l = rs().unused.filter((id) => isOn(id) && !at.stay.has(id)); if (!l.length) return; fx = { out: outOf(l) }; at.note = { text: `Weggeräumt: ${esc(and(l.map((id) => plainName(find1(id)))))}.`, back: 'Alles ist wieder da.', undo: true }; at.more = ''; putAway(l); };
  const stayAll = () => { fx = {}; at.note = { text: 'Bleibt alles hier.', back: 'Der Vorschlag ist wieder da.', undo: true }; change('Bleibt alles hier', (m) => { m.unused = []; }); };
  const askSnotra = () => { const q = at.q.trim(); fx = null; shut(); at.note = null; answerWith({ q: `Ich brauche hier etwas für „${q}“.` }, { a: 'Dafür liegt nichts bereit. Sag mir, was am Ende herauskommen soll, dann versuche ich es mit dem, was hier an ist. Wenn du es öfter brauchst, schreibe ich dir einen Skill dafür.' }); };
  /* Return does what was called out. Without "aus" or "nur lesen" it only ever switches on; the name of a kind alone changes nothing */
  const ret = () => { const c = call(at.q), h = c.hits[at.sel]; if (at.all || !c.ready || c.kind || c.everything) return; if (!h) return askSnotra(); const on = isOn(h.t.id); if (h.server) return c.want ? server(c.want) : on ? close() : server('all'); if (c.want === 'off') return on ? doOff(h.t.id) : close(); return on ? close() : doOn(h.t.id); };

  /* ---------- actions in the new room: nothing is changed before you enter, only the list ---------- */
  const pick = (id, on) => {
    const m = rs(), o = OFFERS.find((x) => x.id === id), t = find1(id), from = startOf(id)?.a; fx = { says: said() };
    if (o) m.picks[o.key] = on; else if (t.base || m.folder.some((x) => x.id === id)) { if (on) nu.less.delete(id); else nu.less.set(id, true); } else if (on) { if (!nu.got.includes(id)) { nu.got.push(id); fx.newrow = true; } if (!m.extra.includes(id)) m.extra.push(id); } else m.extra = m.extra.filter((x) => x !== id);
    if (on && !nu.less.has(id)) Object.assign(fx, { id, row: o?.key || id, from }); at.note = at.open ? { text: on ? `${b1(t)} kommt mit.` : `${b1(t)} bleibt hier aus.` } : null; Object.assign(nu, { q: '', sel: 0 }); paint('new'); if (!at.open) $('#q2').focus();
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

  WAY({
    id: 'w1', name: 'Zuruf',
    caps: {
      neu: 'Drei Vorschläge mit Haken und ein Knopf. Was fehlt, schreibst du ins Feld, zum Beispiel <b>termine</b>; es wird die vierte Zeile. Fällt dir kein Wort ein, zeigt <b>Alles ansehen</b> dieselben Fächer wie später im Raum.',
      dazu: 'Klick auf <b>Dazuholen …</b> oder drück <b>⌘ J</b> und schreib, was du brauchst: <b>termin</b>, <b>xlsx</b>, <b>internet</b>, <b>jira nur lesen</b>, <b>regeln</b>. Ohne Treffer: <b>rechnung</b>. Ohne Wort: <b>Alles ansehen</b>.',
      auf: 'Dasselbe Blatt mit leerem Feld zeigt nur, was hier anders ist als überall, in höchstens acht Zeilen. Ein Klick klappt eine auf. In der Leiste links: <b>steuer-2026</b>, <b>gartenplaner</b>, <b>segelschein</b>.',
    },
    tasks: {
      neu: ['click [data-in]'], neuAnders: ['click [data-pick=teapot]', 'click [data-offer=fotos]', 'click [data-in]', 'click [data-sys=ok]'],
      kalender: ['key Meta+j', 'type termin', 'key Enter'], nurlesen: ['key Meta+j', 'type jira', 'click [data-stop=read]'],
      warum: ['click [data-back="web:Websuche"]'], weg: ['click [data-away]'],
    },
    open: (sit) => { fx = null; Object.assign(at, { open: sit === 'auf', q: '', sel: 0, all: false, more: '', note: null }); at.stay.clear(); if (sit === 'neu') { Object.assign(nu, { q: '', sel: 0, got: [], from: {}, stop: 'all', plain: false, menu: false }); nu.less.clear(); } },
    view: () => (isNew() ? asIf(fresh) : windowOf({ door: at.open ? 'open' : true, over: at.open ? sheet() : '' }).replace('<div class="tree">', `${noteBar()}<div class="tree">`)),
    update: (what, info, l) => {
      /* typing and choosing only change the inside of the sheet */
      if (what === 'type' && at.open) return asIf(() => {
        const s = $('.q-sheet', l), h = s.offsetHeight, a = document.activeElement?.dataset?.f; $('.q-body', l).innerHTML = body(); $('.q-bd', l).innerHTML = unused(); $('.q-ft', l).innerHTML = foot(); $('.q-fe', l).innerHTML = fieldEnd(); $('#q-live').textContent = heard(); const i = $('#q'); i.placeholder = HINT(); if (i.value !== at.q) i.value = at.q;
        if (a && document.activeElement === document.body) ($(`[data-f="${CSS.escape(a)}"]`, l) || i).focus({ preventScroll: true }); if (info !== 'keep') $('.q-body', l).scrollTop = 0;
        const n = s.offsetHeight; s.getAnimations().forEach((x) => x.cancel()); if (Math.abs(n - h) > 1) go(s, [{ height: `${h}px` }, { height: `${n}px` }], 170, 'ease-out'); return true;
      });
      if (what === 'type2') { $('.n-dw', l).innerHTML = asIf(drop); flip(l); return true; }
      /* what was left out in the new room is part of moving in, and is taken back with it */
      if (what === 'movedin' && !nu.plain) leaveOut(rs());
      /* once you have sent something, what was said about your next message is over */
      if (what === 'said' && !at.open) at.note = null;
      if (what === 'undone') { fx = {}; const n = at.note; at.note = n?.back && !isNew() ? { text: n.back } : null; if (isNew()) at.open = false; }
      if (['changed', 'undone', 'new'].includes(what)) { fx ||= {}; const hd = $(HEAD, l); if (hd) { if (fx.parts?.length) fx.head = hd.cloneNode(true); fx.say = $('p', hd).textContent; } if (at.open && $('.q-sheet', l)) { fx.rows = Object.fromEntries($$('.q-sheet [data-row]', l).map((e) => [e.dataset.row, rect(e).y])); fx.h = $('.q-sheet', l).offsetHeight; } }
      return false;
    },
    mounted: (l, what) => {
      const f = fx; fx = null; flip(l);
      if (what === 'open' || what === 'room') return (isNew() ? $('[data-in]', l) : at.open ? $('#q', l) : null)?.focus({ preventScroll: true });
      if (what === 'sheet') { $('#q', l).focus({ preventScroll: true }); return unfold(l); }
      if (what === 'new' && f) { if (f.rows) play(l, { rows: f.rows, h: f.h }); return void intoPicture(l, f); }
      if (what === 'movedin' && f) return void movedIn(l, f);
      if (what === 'undone' && isNew()) return $('[data-in]', l).focus({ preventScroll: true });
      if (what === 'undone' && !at.open) toChat();
      if (at.open && document.activeElement === document.body) $('#q', l)?.focus({ preventScroll: true });
      if (f) play(l, f);
    },
    click: (e, c) => {
      let x; const fresh1 = isNew();
      if ((x = c('[data-offer]'))) return toggle(x.dataset.offer);
      if ((x = c('[data-pick]'))) { if (rs().emblem === x.dataset.pick) return; fx = { says: said(), pick: rect($('svg', x)) }; rs().emblem = x.dataset.pick; return paint('new'); }
      if (c('[data-in]')) return enter(); if (c('[data-plain]')) return enter(true); if (c('[data-into]')) return intoSheet();
      if (c('[data-like]')) { nu.menu = !nu.menu; return paint('menu'); } if ((x = c('[data-likeof]'))) { nu.menu = false; fx = { says: said() }; takeLike(x.dataset.likeof); return paint('new'); } if (nu.menu) { nu.menu = false; return paint('menu'); }
      if (c('[data-door]') || c('[data-page]')) return at.open ? close(true) : openSheet(); if (c('[data-close]')) return close(true);
      if (c('[data-clear]')) { Object.assign(at, { q: '', sel: 0, note: null }); paint('type'); return field(); }
      if ((x = c('[data-stop]'))) return fresh1 ? newStop(x.dataset.stop) : server(x.dataset.stop, true);
      if ((x = c('[data-on]'))) { const { on } = x.dataset, answer = !!c('.q-h'); return fresh1 ? pick(on, true) : doOn(on, !answer); }
      if ((x = c('[data-off]'))) return fresh1 ? pick(x.dataset.off, false) : doOff(x.dataset.off, true);
      if ((x = c('[data-back]'))) return x.dataset.back === MODE ? doOff(MODE, true) : doOn(x.dataset.back, true);
      if ((x = c('[data-more]'))) { at.more = at.more === x.dataset.more ? '' : x.dataset.more; at.note = null; paint('type', 'keep'); const o = $('.q-l.open', view()), b = $('.q-body', view()); if (o) { const over = rect(o).y + rect(o).h - rect(b).y - b.clientHeight; if (over > 0) b.scrollTop += Math.min(over + 1, rect(o).y - rect(b).y); } return; }
      if ((x = c('[data-keep]'))) { const id = x.dataset.keep; if (at.stay.has(id)) at.stay.delete(id); else at.stay.add(id); return paint('type', 'keep'); }
      if (c('[data-away]')) return away(); if (c('[data-stayall]')) return stayAll();
      if (c('[data-all]')) { if (!at.open) return openSheet({ all: true }); Object.assign(at, { q: '', all: true, note: null }); paint('type'); return field(); }
      if (c('[data-list]')) { Object.assign(at, { q: '', all: false, note: null }); paint('type'); return field(); }
      if ((x = c('[data-word]'))) { Object.assign(at, { q: x.dataset.word, sel: 0, all: false, note: null }); paint('type'); field(); return $('#q').select(); }
      if (c('[data-asksnotra]')) return askSnotra();
    },
    input: (e) => { if (e.target.id === 'q') { Object.assign(at, { q: e.target.value, sel: 0, all: false, more: '' }); at.note = null; paint('type'); } else if (e.target.id === 'q2') { nu.q = e.target.value; nu.sel = 0; paint('type2'); } },
    /* before you choose a stop, the line below says what it will mean */
    hover: (e) => { const s = e.target.closest?.('[data-stop]'), p = $('.q-say', view()); if (p) { const t = s && s.dataset.stop !== stopNow() ? serverSays(s.dataset.stop) : p.dataset.say, names = p.nextElementSibling; if (p.textContent !== t) p.textContent = t; if (names?.matches('.muted')) names.style.visibility = t === p.dataset.say ? '' : 'hidden'; } },
    focus: (e) => way().hover(e),
    key: (e) => {
      const cmd = (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'j', { id } = e.target, arrow = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0, move = (l, i) => (i + arrow + l) % l;
      if (cmd) { e.preventDefault(); return at.open ? close(true) : openSheet(); }
      if (e.key === 'Escape') { if (at.open) { e.preventDefault(); return close(true); } if (isNew() && (nu.q || nu.menu)) { nu.q = ''; nu.menu = false; return paint('esc'); } return; }
      if (id === 'q2') {
        const c = asIf(() => call(nu.q)), l = c.hits.slice(0, 3); if (arrow && l.length && !c.kind) { e.preventDefault(); nu.sel = move(l.length, nu.sel); return paint('type2'); }
        if (e.key === 'Enter') { e.preventDefault(); if (!c.ready) return; if (c.kind || c.everything) return intoSheet(); const h = l[nu.sel]; if (h?.server) { if (c.want) { nu.q = ''; newStop(c.want); } } else if (h && isUp(h) === (c.want === 'off')) pick(h.t.id, c.want !== 'off'); } return;
      }
      if (!at.open || !e.target.closest?.('.q-sheet')) return;
      /* arrows go through the answers; in a compartment and in the list they go through its buttons */
      const c = asIf(() => call(at.q)), answers = !at.all && c.ready && !c.kind && !c.everything;
      if (arrow && answers && id === 'q') { if (!c.hits.length) return; e.preventDefault(); at.sel = move(c.hits.length, at.sel); at.note = null; return paint('type', 'keep'); }
      if (arrow) { const b = [$('#q'), ...$$('.q-body button:not([data-stop]),.q-body [data-stop][aria-pressed=true]', view())], i = b.indexOf(document.activeElement); if (i < 0) return; e.preventDefault(); const n = b[Math.max(0, Math.min(b.length - 1, i + arrow))]; n.focus({ preventScroll: true }); if (n.id !== 'q') n.scrollIntoView({ block: 'nearest' }); return; }
      if (e.key === 'Enter' && id === 'q') { e.preventDefault(); if (e.repeat) return; if (!isNew()) return ret(); const h = answers && c.hits[at.sel]; if (h?.server) { if (c.want) newStop(c.want); } else if (h && isUp(h) === (c.want === 'off')) pick(h.t.id, c.want !== 'off'); }
    },
  });
}
