/* "Zeichen": every room has a sign. A plate in one of six outlines, the object on it, the name, one sentence.
   No two rooms have the same sign. A filled one is where you are, a soft one is a room next door, a dashed one is
   a room that is not there (yet). A room has no colour of its own: in "Farbig" colour is the kind of a thing, and only that. */
{
  /* ---- the six plates, 100 × 100; the direction in which they point tells them apart at 24 px ---- */
  const poly = (r, ...p) => p.map(([x, y], i) => { const at = ([a, b]) => { const l = Math.hypot(a - x, b - y); return `${(x + (a - x) * r / l).toFixed(1)} ${(y + (b - y) * r / l).toFixed(1)}`; }; return `${i ? 'L' : 'M'}${at(p.at(i - 1))}Q${x} ${y} ${at(p[(i + 1) % p.length])}`; }).join('') + 'z';
  const PLATE = [null,
    { d: 'M50 3A47 47 0 1 1 49.9 3z', y: 0 },
    { d: 'M50 4A42 42 0 0 1 92 46V86Q92 95 83 95H17Q8 95 8 86V46A42 42 0 0 1 50 4z', y: 3 },
    { d: poly(12, [9, 9], [91, 9], [91, 91], [9, 91]), y: 0 },
    { d: poly(10, [26, 7], [74, 7], [99, 50], [74, 93], [26, 93], [1, 50]), y: 0 },
    { d: poly(10, [50, -1], [91, 29], [91, 96], [9, 96], [9, 29]), y: 9, hole: '<circle class="ho" cx="50" cy="15.5" r="4"/>' },
    { d: 'M50 6H82Q91 6 91 15V44C91 70 74 87 54 96.6Q50 98.6 46 96.6C26 87 9 70 9 44V15Q9 6 18 6z', y: -5 },
  ];
  /* size and shift [size, x, y] of an object on a plate, where the usual 68, 0, 0 would stick out over the outline (measured) */
  const FIT = {flag:{4:[63,0,-1],6:[66,3,0]},safe:{4:[67,0,0],6:[68,0,-1]},bike:{4:[65,0,0],6:[68,1,0]},crate:{1:[68,0,-1],4:[66,1,-4],6:[65,1,-3]},camera:{4:[67,1,-5],6:[66,1,-4]},typewriter:{1:[66,0,0],2:[68,1,2],4:[60,0,0],6:[61,0,-1]},guitar:{4:[68,0,1],6:[68,0,1]},anchor:{6:[68,0,1]},microscope:{1:[68,0,-1],4:[66,2,-3],6:[64,2,-1]},lantern:{6:[68,0,1]},tent:{1:[68,0,-3],4:[65,2,-4],6:[64,2,-3]},bottleship:{4:[67,0,-2],6:[65,0,0]},clock:{6:[68,0,1]},palette:{1:[68,0,5],2:[68,1,5],4:[67,3,6],5:[68,0,3],6:[68,0,1]},suitcase:{4:[68,1,-5],6:[68,3,-2]},kite:{4:[68,-1,0],6:[66,0,0]}};
  /* the same outlines as 240 points from the top centre on, so that the large plate can change from one into the other */
  const soft = {}, morph = (t) => (soft[t] ??= (() => { const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', PLATE[t].d); const n = 240, l = p.getTotalLength(), q = Array.from({ length: n }, (_, i) => p.getPointAtLength(i / n * l)); let s = 0; q.forEach((a, i) => { if (a.y < 20 && Math.abs(a.x - 50) < Math.abs(q[s].x - 50) || q[s].y > 20) s = i; }); return 'M' + q.map((_, i) => q[(i + s) % n]).map((a) => `${a.x.toFixed(1)} ${a.y.toFixed(1)}`).join('L') + 'z'; })());

  /* closes the gaps in the white border of objects that are open in the middle */
  const PATCH = { anchor: '<path class="s1" d="M17 22H31L35 32 24 38 13 32z"/>', microscope: '<path class="s1" d="M22 18H33V36H22z"/>' };
  const obj = (name, t, px) => { const [f, dx, dy] = FIT[name]?.[t] || [68, 0, 0], u = px < 50 ? f * .93 : f, at = `translate(${(50 - u / 2 + dx).toFixed(1)} ${(50 - u / 2 + dy + PLATE[t].y).toFixed(1)}) scale(${(u / 48).toFixed(3)})`, svg = (SYMS[name] || SYMS.crate).svg; return `<g class="ob"><g class="halo" transform="${at}">${PATCH[name] || ''}${svg}</g><g class="sym ${px * u / 100 < 28 ? 'small' : ''}" transform="${at}">${svg}</g></g>`; };
  /* Snotra works: the plate steps back a little and a line runs around it, both inside the usual size */
  const ring = (t, px) => { const w = (px > 100 ? 3 : 2) * 100 / px, s = 1 - w / 100, at = `translate(${50 - 50 * s} ${50 - 50 * s}) scale(${s})`; return `<g transform="${at}" fill="none" stroke-width="${w.toFixed(1)}"><path class="rg" d="${PLATE[t].d}"/><path class="rn" pathLength="100" d="${PLATE[t].d}"/></g>`; };
  const ask = (px) => { const r = (px > 100 ? 19 : px > 50 ? 10 : 9) * 100 / px; return `<g class="bu" transform="translate(${100 - r * .8} ${r * .75}) scale(${r / 10})"><path d="M-9.6 0A9.6 9.6 0 1 1 1 9.5L-6 13 -5.4 8A9.6 9.6 0 0 1 -9.6 0z"/><path class="qm" d="M-3 -2.6A3 3 0 1 1 1.2 .2Q0 .8 0 2.2M0 5.2V5.3"/></g>`; };
  const dash = (px) => { const u = 100 / px; return `--dw:${((px > 100 ? 1.8 : 1.5) * u).toFixed(2)};--da:${Math.max(4, 3.4 * u).toFixed(1)} ${Math.max(3.4, 3.4 * u).toFixed(1)}`; };
  /* o: on (you are here), k (key of the shared element), cls, big (outline can change), plain (only suggested: grey until you point at it) */
  const sign = (r, px, o = {}) => { const t = r.tint, off = r.missing || o.empty, w = r.state === 'works'; return `<svg class="sg o${t} ${o.plain ? 'plain' : ''} ${o.on && !off ? 'on' : ''} ${off ? 'out' : ''} ${o.cls || ''}" ${o.k ? `data-k="${o.k}"` : ''} style="${dash(px)}" width="${px}" height="${px}" viewBox="0 0 100 100" aria-hidden="true">${w ? ring(t, px) : ''}<g class="bd ${w ? (px > 100 ? 'in' : 'in2') : ''}"><path class="pl" d="${o.big ? morph(t) : PLATE[t].d}"/>${off ? '' : PLATE[t].hole || ''}${o.empty ? '' : obj(r.emblem, t, px)}</g>${r.state === 'asks' ? ask(px) : ''}</svg>`; };
  /* the room that is being set up gets an outline in which its object does not exist yet; every suggestion a different one, the same as on the setup page */
  const FREE = (() => { const c = TALK[0].choices, out = {}, set = (n) => n === c.length || (n ? [2, 3, 4, 5, 6, 1] : [4]).some((t) => { if (Object.values(out).includes(t) || ALL.some((r) => r.emblem === c[n] && r.tint === t)) return false; out[c[n]] = t; return set(n + 1) || (delete out[c[n]], false); }); set(0); return out; })();
  const free = (e) => FREE[e] || 4;
  const mine = (r) => (r?.fresh ? { ...r, tint: free(r.emblem) } : r);
  const the = (id = S.room) => mine(room(id)), rooms = () => flat().map(mine);

  /* ---- words ---- */
  const SUB = { ...TYPE_DE, env: 'Für Befehle', image: 'Werkzeug' };
  const MON = { Dezember: 'Dez.', November: 'Nov.', Oktober: 'Okt.', September: 'Sept.', August: 'Aug.' };
  const shortDay = (w) => w.replace(/[A-Z]\w+$/, (m) => MON[m] || m).replace(/, .*/, '');
  const here = (r) => [...together(ownOf(r).filter((i) => !i.fresh)), ...itemsOf(r).filter((i) => i.off), ...ownOf(r).filter((i) => i.fresh)], long = (r) => (r.id.length > 28 ? 'long' : '');
  const bare = (i) => i.name.replace(/^\.\.\//, '');
  const key = (i) => `i:${i.type}:${i.name}`, sub = (i) => (i.off ? 'Hier aus' : i.sub || SUB[i.type]);
  const tip = (html) => `<span class="tip" role="tooltip">${html}</span>`;
  /* where it stands: [label, the one sentence, the rest, needs you] */
  const stand = (r) => { r = { ...r, a: r.a.replace(/ €/g, '\u00a0€') }; if (r.state === 'works') return ['Snotra arbeitet gerade', r.last, `Deine letzte Frage: „${r.q}“`, 'an']; if (r.state === 'asks') { const ask = r.a.match(/[^.?!]*\?$/)[0].trim(); return ['Snotra wartet auf deine Antwort', ask, r.a.replace(ask, '').trim(), 'an']; } return ['Deine letzte Frage', `„${r.q}“`, r.a, '']; };
  const now = (r) => (stateDe(r) ? cap(stateDe(r)) : '');
  /* in two columns there is room for a note, not for a sentence; the whole sentence stands in the profile.
     "Du hast die Helferliste an Kai geschickt." becomes "Helferliste an Kai geschickt" */
  const NOTE = { 'logo-entwurf': 'Einen von drei Entwürfen behalten' };
  const terse = (r) => NOTE[r.id] || cap(r.last.replace(/^(?:Du hast|Snotra hat) /, '').replace(/^(?:den|die|das) (?=[A-ZÄÖÜ])/, '')).replace(/\.$/, '');
  const act = (r) => (r.fresh ? 'Loslegen' : r.state === 'asks' ? 'Antworten' : r.state === 'works' ? 'Zusehen' : 'Weitermachen');

  /* ---- 1: the list ---- */
  const why = (r) => { const f = S.filter.trim().toLowerCase(); if (f.length < 2 || [r.id, r.last].join(' ').toLowerCase().includes(f)) return []; return ownOf(r).filter((i) => `${i.name} ${TYPE_DE[i.type]}`.toLowerCase().includes(f)); };
  const says = (r, small) => { const w = why(r); return w.length ? `<span class="hitm">${itemSym(w[0], { px: small ? 18 : 20 })}${w.map(bare).join(', ')}</span>` : small ? terse(r) : r.last; };
  const row = (r, px, small) => `<button class="ln ${small ? 'sm' : ''} ${long(r)} ${r.missing ? 'gone' : ''} ${r.state || ''} ${r.id === S.focus ? 'on' : ''}" data-room="${r.id}">${sign(r, px, { k: 'r:' + r.id })}<span class="tx"><b>${r.id}</b><span>${says(r, small)}</span></span><span class="wh"><time>${small ? shortDay(r.when) : r.when}</time>${now(r) && !small ? `<em>${now(r)}</em>` : ''}</span></button>`;
  const dense = () => flat().length > 7;
  const list = () => { const d = dense(); return groups().map((g) => { const sm = d && !/Jetzt|Woche/.test(g.title); return `<section class="gp ${sm ? 'two' : ''}"><h4>${g.title}</h4><div>${g.rooms.map(mine).map((r) => row(r, sm ? 42 : d ? 52 : 76, sm)).join('')}</div></section>`; }).join('') || `<section class="gp none"><h4>Kein Treffer</h4><div><p>Kein Raum passt zu „${esc(S.filter)}“.</p><span class="muted">Die Suche kennt Namen, Pfade, Zeichen, den letzten Satz und alles, was nur ein Raum hat.</span><button class="btn" data-clear>Suche leeren</button></div></section>`; };

  /* ---- the profile, right of the list and right of the setup talk ---- */
  /* the rack: what only this room has stands on boards that its sign holds. Few things stand large, many small,
     and none so large that its name has no room.
     `draw(px)` returns the things as [class, symbol, name, what it is, attributes] */
  const RACK = 178;
  const rack = (n, draw, o = {}) => {
    const area = o.area || RACK, h = Math.floor(Math.min(n === 1 ? 104 : 86, area / n)), flat = h < 40, name = Math.max(...draw(20).map((d) => d[2].length)) * 7.6, px = flat ? Math.max(20, h - 4) : Math.round(Math.min(76, 190 - name, h - (h > 60 ? 14 : 8)));
    return `<div class="rk ${flat ? 'flat' : ''} ${o.cls || ''}" style="--h:${h}px;--z:${px}px"><small>Hier</small><ul>${draw(px).map(([cls, svg, name, what, at = '']) => `<li class="${cls}" ${at}>${svg}<span><b>${name}</b><small>${what}</small></span><i class="bo"></i></li>`).join('')}</ul></div>`;
  };
  const keyed = (i, svg) => svg.replace('<svg', `<svg data-k="${key(i)}"`);
  const item = (i) => (px) => [i.off ? 'no' : '', keyed(i, itemSym(i, { px })), bare(i), sub(i)];
  const things = (r, o) => { const h = here(r); return h.length ? rack(h.length, (px) => h.map((i) => item(i)(px)), o) : ''; };
  const rackOf = (r) => (!r || r.missing ? '<div class="rk"></div>' : things(r) || '<div class="rk bare"><p>Alles wie überall</p></div>');
  /* what is as everywhere: one quiet line, the same drawings without accent; each says its name under the pointer, all of them at once on focus */
  const kitName = (i) => (i.type === 'skill' ? 'Skills pdf, xlsx, notizen' : i.type === 'host' ? `Adresse ${i.name}` : i.type === 'mode' ? `Modus ${i.name}` : i.type === 'model' ? `Modell ${i.name}` : i.name);
  const kit = (r) => { const b = [...new Map(baseOf(r).filter((i) => !i.off).map((i) => [i.type, i])).values()], names = b.map(kitName).join(', '); return `<div class="kit"><small>${here(r).length ? 'Sonst alles wie überall' : 'Das hat jeder Raum'}</small><div tabindex="0" role="img" aria-label="${names}">${b.map((i) => `<span class="ti">${sym(i.type, { px: 22, cls: `base ${KIND_CLS[i.type]}` })}${tip(kitName(i))}</span>`).join('')}<span class="tip all">${names}</span></div></div>`; };
  const facts = (r) => {
    if (!r) return `<h2>Neuer Raum</h2><p class="meta">Aus einem Ordner, den du schon hast</p><div class="qa"><p class="qq">Such dir einen Ordner aus.</p><p>Snotra sieht sich kurz um, fragt dich nach dem Zeichen und schlägt vor, was der Raum braucht.</p></div>`;
    const head = `<h2 class="${long(r)}">${r.id}</h2><p class="meta">${r.path}<i></i>${r.when}</p>${dense() && !r.state && !r.missing && !r.fresh ? `<p class="la">${r.last}</p>` : ''}`; /* short rows cut the sentence, here it is whole */
    if (r.missing) return head + `<div class="qa"><p class="qq">Der Ordner ist nicht mehr da.</p><p>Er lag unter <code>${r.full}</code>. Ist er umgezogen, öffne ihn am neuen Ort.</p></div>`;
    const qa = r.fresh ? `<div class="qa"><p class="qq">Gerade eingerichtet.</p><p>Du hast hier noch nichts gefragt.</p></div>` : (([a, b, c, d]) => `<div class="qa ${d}"><small>${a}</small><p class="qq">${b}</p><p>${c}</p></div>`)(stand(r));
    return head + qa + kit(r);
  };
  const go1 = (r) => (!r ? `<button class="btn p" data-go="3">Ordner öffnen …<kbd>↵</kbd></button>` : r.missing ? `<button class="btn" data-go="3">Ordner öffnen …</button>` : `<button class="btn p" data-go="2">${act(r)}<kbd>↵</kbd></button>`);
  const BIG = 184;
  const NEW = { id: 'new', tint: 4, emblem: 'crate' };
  const focused = () => (S.focus === 'new' ? null : the(S.focus));
  const bigOf = (r) => sign(r || NEW, BIG, { on: 1, big: 1, k: 'big', empty: !r });
  const profile = () => { const r = focused(); return `<aside class="pf" data-r="${(r || NEW).id}"><div class="pfs">${bigOf(r)}${rackOf(r)}</div><div class="pft">${facts(r)}</div><div class="pfb">${go1(r)}</div></aside>`; };

  /* ---- the rail: the list, folded up ---- */
  const slot = (r, n) => `<button data-switch="${r.id}" class="${r.id === S.room ? 'on' : ''}" ${r.id === S.room ? 'aria-current="true"' : ''} aria-label="${r.id}${now(r) ? ', ' + now(r) : ''}">${sign(r, 40, { on: r.id === S.room, k: 'r:' + r.id })}${tip(`<b>${r.id}</b>${now(r) ? `<span>${now(r)}</span>` : ''}${n ? `<kbd>⌘ ${n}</kbd>` : ''}`)}</button>`;
  const split = () => { const all = rooms(), top = all.slice(0, 9), cur = the(), out = top.some((r) => r.id === cur.id) ? [] : [cur]; return { all, top, out, rest: all.filter((r) => !top.includes(r) && r.id !== cur.id) }; };
  const rail = () => { const { all, top, out, rest } = split(); return `<nav class="rail" aria-label="Räume"><button class="al" data-go="1" aria-label="Alle ${all.length} Räume">${ic('rooms')}${tip(`<b>Alle ${all.length} Räume</b><kbd>Esc</kbd>`)}</button><div class="rs">${top.map((r, i) => slot(r, i + 1)).join('')}${out.map((r) => `<hr>${slot(r)}`).join('')}</div>${rest.length ? `<button class="al mo" data-more aria-expanded="false" aria-label="${rest.length} weitere Räume"><b>${rest.length}</b><span>weitere</span></button>` : ''}<button class="al" data-go="3" aria-label="Neuer Raum">${ic('plus')}${tip('<b>Neuer Raum</b>')}</button></nav>`; };
  /* the drawer next to the rail: the same order as in the list, one line each */
  const drawer = () => { const rest = split().rest, line = (r) => `<button ${r.missing ? 'disabled' : `data-switch="${r.id}"`}>${sign(r, 30)}<b>${r.id}</b><time>${r.missing ? 'Ordner fehlt' : shortDay(r.when)}</time></button>`; return `<h3>${rest.length} weitere Räume</h3><div class="ml" data-scroll="more">${[...new Set(rest.map((r) => r.group))].map((g) => `<section><h4>${g}</h4>${rest.filter((r) => r.group === g).map(line).join('')}</section>`).join('')}</div><button class="btn" data-find>${ic('search')}In allen suchen</button>`; };
  const wide = new Set(); /* rooms whose row of things was opened */
  const thing = (i) => `<span class="th ${i.off ? 'no' : ''} ${i.fresh ? 'fresh' : ''}">${keyed(i, itemSym(i, { px: 20 }))}<b>${bare(i)}</b>${tip(sub(i))}</span>`;
  /* there is room for two lines: short names come first, so that more of it is in view; what is new stays at the end */
  const head = (r) => { const l = here(r), h = l.length < 4 ? l : [...l].sort((a, b) => !!a.fresh - !!b.fresh || a.name.length - b.name.length); return `<div class="hd"><b>${r.id}</b><small>${r.full}</small><div class="ft">${h.map(thing).join('') || '<span class="muted">Alles wie überall</span>'}<button class="mt" data-wide hidden></button></div></div>`; };
  /* two lines of things, the rest behind a button that says how many; what was just allowed always stays in view */
  const fold = (l) => {
    const row = $('.ft', l), b = row && $('.mt', row); if (!b) return; const th = $$('.th:not(.fresh)', row); b.hidden = true; th.forEach((e) => (e.hidden = false));
    const tops = [...new Set(th.map((e) => e.offsetTop))]; if (tops.length < 3) return; const over = th.filter((e) => e.offsetTop > tops[1]); if (over.length < 2) return;
    const open = wide.has(S.room); b.hidden = false; b.setAttribute('aria-expanded', open); b.innerHTML = (open ? 'Weniger' : `${over.length} weitere`) + ic('down'); if (!open) over.forEach((e) => (e.hidden = true));
  };
  /* the open chat; when Snotra works in another one, a line says so */
  const chat = (r, extra = '') => chatHTML(r, extra).replace('<div class="msgs">', (m) => (r.state === 'works' ? `<div class="wk"><svg viewBox="0 0 20 20" aria-hidden="true"><circle class="rg" cx="10" cy="10" r="8"/><circle class="rn" pathLength="100" cx="10" cy="10" r="8"/></svg><span><small>In einem anderen Chat</small>${r.last}</span></div>` : '') + m);
  const win = (o) => { const r = the(); return titlebar(`<span class="nm">${r.id}</span>`) + rail() + `<div class="body">${app(r, { bare: 1, left: head(r) + treeHTML(r) + treeFoot, right: chat(r), ...o })}</div>`; };

  /* ---- 2: the note that greets you ---- */
  const line = (icon, name, what, verb) => `<button class="rw" data-go="4">${ic(icon)}<span><b>${name}</b><small>${what}</small></span><em>${verb}</em></button>`;
  const note = (r) => {
    const top = `<div class="nts">${sign(r, 132, { on: 1, k: 'big' })}${r.fresh ? things(r, { area: 132 }) : ''}</div><p class="nz">${r.fresh ? 'Gerade eingerichtet' : `Zuletzt hier: ${r.when}`}</p><h1 class="${long(r)}">${r.id}</h1>`;
    if (r.fresh) return `<div class="nt" data-scroll="note">${top}<p class="nl">${r.doc.match(/<p>(.*?)<\/p>/)[1]}</p>${here(r).length > 1 ? '' : '<div class="ns" data-rise><p>Sonst ist alles wie überall. Fehlt etwas, fragt Snotra beim Arbeiten danach.</p></div>'}<div class="rws" data-rise>${line('file', r.file, 'Liegt oben im Ordner', 'Lesen')}</div><div data-rise><button class="btn p" data-go="4">${act(r)}</button></div></div>`;
    const [a, b, , d] = stand(r);
    return `<div class="nt" data-scroll="note">${top}${r.state ? '' : `<p class="nl">${r.last}</p>`}<div class="ns ${d}" data-rise><small>${a}</small><p class="nq">${b}</p></div><div class="rws" data-rise>${line('file', r.file, 'War offen', 'Weiterlesen')}${line('file', r.changed, 'Seitdem von außen geändert', 'Ansehen')}</div><div data-rise><button class="btn p" data-go="4">${act(r)}</button></div></div>`;
  };

  /* ---- 3: the talk ---- */
  const got = (t) => S.answers[t.id];
  const q = (t, i) => {
    const done = i < S.talk, r = the('hofladen'), it = t.item && parseItems(t.item)[0], e = S.answers.emblem;
    const left = t.choices ? sign(r, 44, { empty: !e, on: 1 }) : sym(it.type, { px: 40, cls: got(t) ? `own ${KIND_CLS[it.type]}` : done ? 'ghost rest' : `ghost ${KIND_CLS[it.type]}` });
    /* first the six large ones; once chosen, the other five stay within reach */
    const pick = (c, px) => `<button data-pick="${c}" aria-pressed="${e === c}" aria-label="${SYMS[c].de}">${sign({ tint: free(c), emblem: c }, px, { plain: 1 })}${done ? tip(SYMS[c].de) : `<span>${SYMS[c].de}</span>`}</button>`;
    const ans = t.choices ? (done ? `<div class="alt"><small>Doch lieber</small>${t.choices.filter((c) => c !== e).map((c) => pick(c, 44)).join('')}</div>` : `<div class="ch6">${t.choices.map((c) => pick(c, 148)).join('')}</div>`)
      : `<div class="yn ${done ? 'done' : ''}"><button class="btn ${!done && t.suggested ? 'p' : ''}" data-yes="${t.id}" ${done ? `aria-pressed="${got(t)}"` : ''}>${done && got(t) ? ic('check') : ''}${t.yes}</button><button class="btn" data-no="${t.id}" ${done ? `aria-pressed="${!got(t)}"` : ''}>${done && !got(t) ? ic('check') : ''}${t.no}</button>${!done && !t.suggested ? `<span class="muted">${t.why.replace(', deshalb nicht vorausgewählt', '')}, entscheide selbst.</span>` : ''}</div>`;
    return `<section class="tq ${done ? 'done' : 'now'}" data-q="${t.id}"><div class="tg">${left}</div><div><p>${t.text}</p>${ans}</div></section>`;
  };
  const talk = () => TALK.slice(0, S.talk + 1).map(q).join('') + (S.talk >= TALK.length ? `<section class="tq now end"><div class="tg">${ic('check')}</div><div><p>Fertig. Alles andere kannst du beim Arbeiten nachholen, ich frage dann.</p><div class="yn"><button class="btn p" data-enter>Raum betreten</button></div></div></section>` : '');
  const place = (t) => (px) => { const i = parseItems(t.item)[0], a = got(t); return [a ? '' : a === false ? 'no' : 'maybe', a ? keyed(i, itemSym(i, { px })) : sym(i.type, { px, cls: `ghost ${a === false ? 'rest' : KIND_CLS[i.type]}` }), bare(i), a ? sub(i) : a === false ? 'Abgelehnt' : t.suggested ? 'Vorgeschlagen' : 'Noch offen', `data-place="${t.id}"`]; };
  const birth = () => { const r = the('hofladen'), has = !!S.answers.emblem, it = TALK.filter((t) => t.item), found = r.items.filter((i) => i.type === 'agents').map((i) => ({ ...i, sub: 'Lag schon im Ordner' })); return `<aside class="pf"><div class="pfs">${sign(r, BIG, { on: 1, big: 1, k: 'big', empty: !has })}${has ? '' : '<span class="ph">Hier kommt<br>sein Zeichen hin</span>'}${rack(found.length + it.length, (px) => [...found.map((i) => item(i)(px)), ...it.map((t) => place(t)(px))], { cls: has ? '' : 'loose' })}</div><div class="pft"><h2>${r.id}</h2><p class="meta">${r.path}<i></i>5 Einträge</p><div class="qa"><p class="qq">${S.talk >= TALK.length ? 'Fertig eingerichtet.' : has ? 'Daran erkennst du ihn.' : 'Noch ohne Zeichen.'}</p><p>${S.talk >= TALK.length ? 'Alles andere kommt beim Arbeiten dazu.' : has ? 'Dieses Ding in dieser Form gibt es nur einmal.' : 'Was du links annimmst, kommt oben ins Regal.'}</p></div>${kit(r)}</div><div class="pfb">${S.talk < TALK.length ? '<button class="btn" data-enter>Ohne weitere Fragen betreten</button>' : ''}</div></aside>`; };

  /* ---- motion ---- */
  /* like anim(), but leaves nothing behind: ends in what the CSS says */
  const fx = (el, frames, ms = 300, easing = EASE, delay = 0) => { if (!el || calm()) return Promise.resolve(); return el.animate(frames, { duration: ms, easing, delay, fill: 'backwards' }).finished.catch(() => {}); };
  const seen = (root) => { const m = new Map(); $$('[data-k]', root).forEach((e) => { const b = rect(e), c = e.closest('[data-scroll]'), v = c && rect(c); if (b.w && !(v && (b.y + b.h < v.y || b.y > v.y + v.h))) m.set(e.dataset.k, { e, b }); }); return m; };
  const rise = (els, delay = 0) => Promise.all(els.map((e, i) => fx(e, [{ opacity: 0, transform: 'translateY(14px)' }, {}], 340, EASE, delay + i * 45)));
  const pop = (e, d = 0) => { if (e) { e.style.transformOrigin = '50% 60%'; fx(e, [{ transform: 'scale(.6)' }, { transform: 'scale(1.14)', offset: .6 }, { transform: 'none' }], 320, EASE, d); } };
  /* a copy of `el`, lying over everything at `at`, comes from `from`. With `lane` it takes the way that is free of text: the strip
     along the top, the gutter between file tree and document, and from there level into its row (or the same way back) */
  const LANE = 24, GUT = 300, GLIDE = 'cubic-bezier(.2,0,0,1)';
  const bez = (t, a, b, c, d) => (1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t * t * c + t ** 3 * d;
  /* from the place on the right (`out`) to the one in the row above the file tree, as evenly spaced points */
  const way = (out, row) => {
    const q = [], add = (n, ...c) => { for (let i = q.length ? 1 : 0; i <= n; i++) q.push([bez(i / n, ...c.map((v) => v[0])), bez(i / n, ...c.map((v) => v[1]))]); };
    const half = (LANE + row.y) / 2, end = Math.max(row.x, GUT - 44);
    if (out.x > 1000) add(16, [out.x, out.y], [out.x - 30, LANE], [out.x - 130, LANE], [out.x - 260, LANE]); /* off the rack */
    else { add(12, [out.x, out.y], [866, out.y], [866, out.y], [866, out.y - 60]); add(16, [866, out.y - 60], [866, LANE + 20], [858, LANE], [780, LANE]); } /* up beside the chat */
    const p = q.at(-1); add(16, p, [p[0] - 60, LANE], [GUT + 140, LANE], [GUT + 70, LANE]);
    add(12, [GUT + 70, LANE], [GUT, LANE], [GUT, LANE], [GUT, half]); add(12, [GUT, half], [GUT, row.y], [GUT, row.y], [end, row.y]);
    if (end > row.x) add(8, [end, row.y], [end, row.y], [row.x, row.y], [row.x, row.y]);
    const l = [0]; for (let i = 1; i < q.length; i++) l.push(l[i - 1] + Math.hypot(q[i][0] - q[i - 1][0], q[i][1] - q[i - 1][1]));
    const N = 36; return Array.from({ length: N + 1 }, (_, n) => { const d = l.at(-1) * n / N, i = Math.max(1, l.findIndex((v) => v >= d - 1e-6)), f = (d - l[i - 1]) / (l[i] - l[i - 1] || 1); return [q[i - 1][0] + (q[i][0] - q[i - 1][0]) * f, q[i - 1][1] + (q[i][1] - q[i - 1][1]) * f]; });
  };
  const carry = (box, el, from, at, ms, delay = 0, lane = false) => {
    const c = el.cloneNode(true); c.dataset.f = c.dataset.k || ''; c.removeAttribute('data-k'); c.style.cssText = `position:absolute;left:${at.x}px;top:${at.y}px;width:${at.w}px;height:${at.h}px;transform-origin:0 0`; box.append(c);
    const s = from.w / at.w; if (!lane) return anim(c, [{ transform: `translate(${from.x - at.x}px,${from.y - at.y}px) scale(${s})` }, { transform: 'none' }], ms, GLIDE, delay);
    /* it has the size of the smaller end before it reaches the strip */
    const inn = from.x > at.x, pts = inn ? way(from, at) : way(at, from).reverse(), size = (t) => s + (1 - s) * (inn ? Math.min(1, t / .3) : Math.max(0, (t - .7) / .3));
    return anim(c, pts.map(([x, y], i) => ({ transform: `translate(${(x - at.x).toFixed(1)}px,${(y - at.y).toFixed(1)}px) scale(${size(i / (pts.length - 1)).toFixed(3)})` })), ms, GLIDE, delay);
  };
  const cover = () => { const b = document.createElement('section'); b.className = 'v1 fly'; b.hid = []; stage.append(b); return b; };
  const hideIn = (box, e) => { box.hid.push(e); e.style.visibility = 'hidden'; }, landed = (box) => { if (!box.isConnected) return; box.hid.forEach((e) => { e.style.visibility = ''; }); box.remove(); };
  /* something new begins while things are still in the air: ends their flight and says where they were */
  const drop = () => { const m = new Map(); $$(':scope > .fly', stage).forEach((b) => { $$('[data-f]', b).forEach((e) => e.dataset.f && m.set(e.dataset.f, rect(e))); landed(b); }); return m; };
  const nowAt = (e, what) => getComputedStyle(e)[what], gone = (e, ms, easing = 'ease-out') => anim(e, [{ opacity: nowAt(e, 'opacity') }, { opacity: 0 }], ms, easing);

  const toList = (l) => { const s = $('.list', l), on = $('.ln.on', l); if (s && on) { const a = rect(on), b = rect(s); if (a.y + a.h > b.y + b.h) s.scrollTop += a.y + a.h - b.y - b.h + 60; } };

  let flying = null, viaKey = false; /* one flight per approval, even when the button is pressed twice */
  VARIANT({
    id: 'v1', name: 'Zeichen',
    caps: {
      1: 'Jeder Raum hat ein Zeichen aus Ding und Form, das es nur einmal gibt. Fahr über die Liste: Im Regal daneben steht, was hier anders ist als überall. In „Farbig“ zeigt die Farbe die Art: Fakten blau, Regeln pink, Abläufe (Skills) ocker.',
      2: 'Die Liste faltet sich am Rand zu einer Leiste zusammen, das Zeichen kommt mit in den Raum, und seine Dinge reihen sich mit Namen über dem Dateibaum auf. Von 40 Räumen stehen neun in der Leiste, die übrigen öffnet „31 weitere“.',
      3: 'Zuerst bekommt der Raum sein Zeichen: sechs graue Vorschläge, jeder in einer anderen Form und keiner davon schon vergeben. Gefüllt ist erst deine Wahl, und was du danach annimmst, kommt ins Regal daneben. AGENTS.md steht schon da, die Datei lag im Ordner.',
      4: 'Gefüllt: Hier bist du. Laufender Rand: Snotra arbeitet. Sprechblase: Snotra wartet auf dich. Klick auf „Erlauben“: Das Programm zieht ein und steht danach mit Namen über dem Dateibaum.',
    },
    views: {
      1: () => `${titlebar('<span class="nm">Arbeitsräume</span>')}<div class="lp"><div class="hdr"><label class="find">${ic('search')}<input id="find" placeholder="Raum suchen" autocomplete="off" spellcheck="false" value="${esc(S.filter)}"></label><button class="btn nw ${S.focus === 'new' ? 'on' : ''}" data-room="new">${ic('plus')}Ordner öffnen …</button></div><div class="list ${dense() ? 'dense' : ''}" data-scroll="list">${list()}</div></div>${profile()}`,
      2: () => win({ mid: note(the()) }),
      3: () => `${titlebar(`<button class="bk" data-go="1">${ic('left')}Alle Räume</button><span class="nm">Neuer Raum</span>`)}<div class="lp talk" data-scroll="talk">${talk()}</div>${birth()}`,
      4: () => win({ right: chat(the(), `<div class="aw">${S.granted[S.room] ? '' : sym('program', { px: 34, cls: `ghost ${KIND_CLS.program}` })}${askCard(the())}</div>`) }),
    },
    mounted(step, l) {
      if (step === 1) toList(l);
      if (step === 3) { const t = $('.talk', l); t.scrollTop = t.scrollHeight; }
      if (step === 2 || step === 4) fold(l);
    },

    /* 1 and 3 are an open book (list or talk on the left, profile on the right), 2 and 4 are the window of the room.
       Into the window its two side panes come in from the edges as solid sheets, so there is a room to see from the first
       frame on; out of it they leave the same way and the list lies underneath. Within the window only the middle changes. */
    async enter({ old, next, from, step, append }) {
      const isWin = (n) => n === 2 || n === 4, inn = isWin(step) && !isWin(from), out = !isWin(step) && isWin(from), stay = isWin(step) && isWin(from), book = !inn && !out && !stay;
      const air = drop(), a = seen(old); a.forEach((v, k) => { if (air.has(k)) v.b = air.get(k); });
      /* back into a window that was just closing: its panes turn round where they are */
      const left = {}; $$(':scope > .layer', stage).forEach((e) => { if (e === old || !$('.rail', e)) return; for (const c of ['rail', 'left', 'right']) left[c] = nowAt($('.' + c, e), 'transform'); e.remove(); });
      append(); const z = seen(next), box = cover(), hide = (e) => hideIn(box, e), all = [], add = (...p) => all.push(...p), cur = 'r:' + S.room;
      const same = from === 1 ? $('.pf', old).dataset.r === S.room : from !== 3 || S.room === 'hofladen' /* the large sign that was there is this room's */, fade = (sel, root, ms, delay = 0) => $$(sel, root).forEach((e) => add(fx(e, [{ opacity: 0 }, {}], ms, 'ease-out', delay)));
      const sheet = (l, sel, x, away) => $$(sel, l).forEach((e) => add(away ? anim(e, [{ transform: nowAt(e, 'transform') }, { transform: `translateX(${x}px)` }], 340, INOUT) : fx(e, [{ transform: left[e.classList[0]] || `translateX(${x}px)` }, { transform: 'none' }], 400)));
      try {
        $('.tb', old).style.visibility = 'hidden';
        /* the signs and things both moments have in common travel */
        let n = 0, m = 0, lanes = 0; const toSlot = a.has('big') && !z.has('big') && z.has(cur) && same;
        if (inn || out) for (const [k, { e, b }] of z) {
          const f = k === 'big' ? (same && a.get(k)) || a.get(cur) : a.get(k); if (!f || (k === 'big' && step === 3) || (k === cur && toSlot)) continue;
          const thing = k[0] === 'i', lane = thing && !!(e.closest('.hd') || f.e.closest('.hd')); lanes += lane; hide(e); hide(f.e);
          add(thing ? carry(box, f.b.w > b.w ? f.e : e, f.b, b, 500, m++ * 12, lane) : carry(box, e, f.b, b, k === 'big' ? 540 : 460, k === 'big' ? 0 : Math.min(n++, 10) * 8));
        }
        if (toSlot) { const f = a.get('big'), t = z.get(cur); hide(f.e); if (!stay) hide(t.e); add(carry(box, t.e, f.b, t.b, stay ? 380 : 480)); }
        if (stay && z.has('big')) { const t = z.get('big'), f = a.get(cur); if (f) { hide(t.e); add(carry(box, t.e, f.b, t.b, 480)); } }
        if (inn) {
          [...old.children].forEach((e) => add(gone(e, 200, 'ease-in-out')));
          sheet(next, '.rail,.left', -304); sheet(next, '.right', 400); fade('.app > .mid', next, 200, 40); const late = lanes > 0; fade('.tree,.lf,.ch,.msgs', next, 220, 100); /* things are coming: the head of the file tree stays empty until they are there */ fade('.hd > b,.hd > small,.hd .muted', next, 200, late ? 260 : 100); fade('.th > b,.mt', next, 180, late ? 370 : 100);
        }
        if (out) {
          old.style.zIndex = 2; sheet(old, '.rail,.left', -304, true); sheet(old, '.right', 400, true); $$('.mid', old).forEach((e) => add(gone(e, 130))); if (lanes) $$('.hd > b,.hd > small,.th > b,.mt', old).forEach((e) => add(gone(e, 70)));
          fade('.hdr,.list,.pfs,.pft,.pfb', next, 240, 110); if (lanes) fade('.rk > small,.rk li > span', next, 180, 340);
        }
        if (stay) { fade('.app > .mid', next, 200); add(gone($('.mid', old), 160, EASE)); add(rise([$('.aw', next)].filter(Boolean), 120)); }
        if (book) { [...old.children].forEach((e) => add(gone(e, 200, 'ease-in'))); [...next.children].filter((e) => !e.matches('.tb')).forEach((e) => add(fx(e, [{ opacity: 0 }, {}], 260, 'ease-out'))); }
        /* what is to be read in the middle comes once the sign has passed */
        if (step === 2) add(rise([...$$('.nt .nz,.nt h1,.nt .nl', next), ...$$('.nt .rk,[data-rise]', next)], stay ? 120 : 190));
        if (step === 3) add(rise($$('.tq', next), 140));
        if (step === 4) add(rise($$('.mid > *', next), stay ? 80 : 190));
        await Promise.all(all);
      } finally { landed(box); }
    },

    update(what, info) {
      const l = $(':scope > .layer:last-of-type', stage);
      /* allowed, and meanwhile you went on: here it only concerns the profile, and only of that room */
      if (what === 'grant' && (S.step === 1 || S.step === 3 || S.room !== info)) { if (S.step === 1 && S.focus === info) { $('.pf', l).dataset.r = ''; this.update('focus', info); } return; }
      if (what !== 'focus') drop();
      if (S.step === 1 && (what === 'focus' || what === 'list')) {
        if (what === 'list') {
          const s = $('.list', l), was = new Map($$('.ln', s).map((e) => [e.dataset.room, rect(e)]));
          s.innerHTML = list(); s.classList.toggle('dense', dense()); s.scrollTop = 0;
          const lim = rect(s).y + 640; $$('.ln', s).forEach((e) => { const b = rect(e), o = was.get(e.dataset.room); if (b.y > lim) return; fx(e, o && Math.abs(o.w - b.w) < 2 ? [{ transform: `translate(${o.x - b.x}px,${o.y - b.y}px)` }, { transform: 'none' }] : [{ opacity: 0 }, {}], 260); });
          $('.nw', l).classList.toggle('on', S.focus === 'new'); if (info === undefined) toList(l);
        }
        const r = focused(), pf = $('.pf', l), t = r || NEW, svg = $('.pfs > svg', pf), neu = document.createElement('div'); neu.innerHTML = bigOf(r); const fresh = neu.firstChild;
        if (pf.dataset.r === t.id) return; pf.dataset.r = t.id;
        /* the plate stays and changes its outline, the object on it is exchanged */
        svg.setAttribute('class', fresh.getAttribute('class')); const bd = $('.bd', svg), nb = $('.bd', fresh), pl = $('.pl', bd); bd.setAttribute('class', nb.getAttribute('class')); pl.setAttribute('d', $('.pl', nb).getAttribute('d'));
        [...bd.children].forEach((e) => e !== pl && e.remove()); bd.append(...[...nb.children].slice(1)); [...svg.children].forEach((e) => e !== bd && e.remove()); const at = [...fresh.children].indexOf(nb); [...fresh.children].forEach((e, i) => e !== nb && (i < at ? bd.before(e) : svg.append(e)));
        fx($('.ob', svg), [{ opacity: 0, transform: 'translateY(9px) scale(.9)' }, {}], 240);
        /* the boards glide to their new height, counted from the floor; what stands on them is put there */
        const rk = $('.rk', pf), h0 = $$('.bo', rk).map((e) => rect(e).y).reverse(); rk.outerHTML = rackOf(r); $$('.pfs .bo', pf).reverse().forEach((e, i) => fx(e, h0[i] != null ? [{ transform: `translateY(${h0[i] - rect(e).y}px)` }, { transform: 'none' }] : [{ transform: 'scaleX(0)' }, { transform: 'none' }], 240)); $$('.pfs li', pf).forEach((e, i) => { fx($('svg', e), [{ opacity: 0, transform: 'translateY(-10px)' }, {}], 220, EASE, i * 18); fx($('span', e), [{ opacity: 0 }, {}], 200, 'ease-out', i * 18); }); fx($('.rk > small, .rk > p', pf), [{ opacity: .15 }, {}], 200, 'ease-out');
        $('.pft', pf).innerHTML = facts(r); $('.pfb', pf).innerHTML = go1(r); fx($('.pft', pf), [{ opacity: .15 }, {}], 200, 'ease-out');
        return;
      }
      if (S.step === 3) {
        const sel = what === 'emblem' ? `[data-pick="${S.answers.emblem}"] svg` : `[data-q="${info}"] .tg svg`, f = $(sel, l) && rect($(sel, l)), n0 = $$('.tq', l).length, was = new Map($$('[data-pick]', l).map((b) => [b.dataset.pick, rect($('svg', b))])), keys = document.activeElement?.matches('.tq.now :focus-visible'); /* by keyboard: on to the next question */
        redraw(); if (keys) $('.tq.now .btn', l)?.focus({ preventScroll: true });
        const to = what === 'emblem' ? $('.pfs svg', l) : $(`[data-place="${info}"] svg`, l);
        if (f && to && (what === 'emblem' || S.answers[info])) { const box = cover(), at = rect(to); const fly = carry(box, to, f, at, 560); /* until it lands, the place stays dashed */ to.classList.add(what === 'emblem' ? 'hold' : 'ghost'); fly.then(() => { const still = box.isConnected; to.classList.remove('hold', 'ghost'); landed(box); if (still && to.isConnected) { if (what === 'emblem') fx($('.ob', to), [{ transform: 'none' }, { transform: 'translateY(-6px) scale(1.05)', offset: .4 }, { transform: 'none' }], 320); else pop(to); } }); }
        if (what === 'emblem' && n0 === 1) $$('.pfs .bo', l).forEach((e, i) => fx(e, [{ clipPath: 'inset(-1px 0 -1px 124px)' }, { clipPath: 'inset(-1px 0 -1px 0)' }], 320, EASE, 480 + i * 40));
        /* the others shrink from the large choice into the small one */
        if (what === 'emblem') { $$('.alt [data-pick]', l).forEach((b, i) => { const e = $('svg', b), w = was.get(b.dataset.pick), t = rect(e); e.style.transformOrigin = '0 0'; if (w) fx(e, [{ transform: `translate(${w.x - t.x}px,${w.y - t.y}px) scale(${w.w / t.w})` }, { transform: 'none' }], 420, INOUT, i * 20); else pop(e, 120); }); pop($('.tq .tg svg', l), 200); fx($('.alt small', l), [{ opacity: 0 }, {}], 260, 'ease-out', 260); }
        const qs = $$('.tq', l); if (qs.length > n0) rise([qs.at(-1)], what === 'emblem' ? 380 : 220);
        return;
      }
      if (what === 'grant') {
        const back = viaKey || document.activeElement?.matches('[data-undo]:focus-visible'); viaKey = false; redraw(); if (back) $('[data-undo], [data-allow]', l)?.focus({ preventScroll: true });
        if (S.granted[info]) { const e = $('.ft .fresh', l); if (e) { pop($('svg', e)); fx($('b', e), [{ opacity: 0, transform: 'translateX(-8px)' }, {}], 260, EASE, 60); } fx($('.granted', l), [{ opacity: 0, transform: 'translateY(8px)' }, {}], 260); } return;
      }
      if (what === 'room' && (S.step === 2 || S.step === 4)) {
        const ids = $$('.rail [data-switch]', l).map((e) => e.dataset.switch), up = ids.indexOf(S.room) > ids.indexOf(info) || !ids.includes(S.room) ? 1 : -1, pulled = $(`.dr [data-switch="${S.room}"] svg`, l), src = pulled && rect(pulled); redraw(); frame();
        const slotNow = $(`.rail [data-switch="${S.room}"] svg`, l), box = cover(), land = []; const bring = (e, f, ms) => { hideIn(box, e); land.push(carry(box, e, f, rect(e), ms).then(() => { e.style.visibility = ''; })); };
        const big = $('.nts svg', l); if (big && slotNow) bring(big, src || rect(slotNow), 460); if (src && slotNow) bring(slotNow, src, 380); else pop(slotNow); Promise.all(land).then(() => landed(box));
        const inn = [{ opacity: 0, transform: `translateY(${up * 26}px)` }, {}];
        ['.hd', '.tree', '.doc', '.nt .nz', '.nt h1', '.nt .nl', '.msgs', '.wk', '.ch'].forEach((s, i) => fx($(s, l), inn, 320, EASE, i * 14)); rise($$('[data-rise]', l), 120);
        return;
      }
      return false;
    },

    grant(r) { viaKey = !!document.activeElement?.matches('[data-allow]:focus-visible'); return (flying ??= this.bring(r).finally(() => { flying = null; })); },
    async bring(r0) {
      const r = mine(r0);
      const l = $(':scope > .layer:last-of-type', stage), from = $('.aw > .sym', l), row = $('.ft', l), empty = $('.muted', row); if (!from) return;
      const h = rect(row).h, gap = document.createElement('span'); gap.className = 'th fresh gap'; gap.innerHTML = `${sym('program', { px: 20 })}<b>${r.ask[0]}</b>`; if (empty) empty.replaceWith(gap); else $('.mt', row).before(gap); /* as wide as it will be, so that it lands where it stays */
      const to = rect($('svg', gap)), h1 = rect(row).h; if (h1 > h + 1) fx(row, [{ height: `${h}px` }, { height: `${h1}px` }], 260);
      fx($('.mt', row), [{ opacity: 1 }, { opacity: 0, offset: .2 }, { opacity: 0, offset: .8 }, { opacity: 1 }], 900, 'linear'); /* the button makes way while it passes */
      const box = cover(), f = rect(from); box.innerHTML = itemSym({ type: 'program', name: r.ask[0], own: true }, { px: 34 }); const solid = box.firstChild; solid.style.cssText = `position:absolute;left:${f.x}px;top:${f.y}px`; from.style.visibility = 'hidden';
      await anim(solid, [{ transform: 'scale(.85)' }, { transform: 'scale(1.12)', offset: .6 }, { transform: 'none' }], 200); const p = carry(box, solid, f, to, 640, 0, true); solid.remove(); await p; box.remove();
    },
  });

  /* setup: try a symbol on before choosing it */
  const tryOn = (e) => { if (S.v !== 'v1' || S.step !== 3 || S.answers.emblem) return; const box = $('.pfs', stage), svg = $('svg', box), b = e.target.closest?.('[data-pick]'), c = b?.dataset.pick || ''; if (!svg || (box.dataset.c || '') === c) return; box.dataset.c = c; $('.ob', svg)?.remove(); $('.ph', box).hidden = !!c; const t = c ? free(c) : NEW.tint; $('.pl', svg).setAttribute('d', morph(t)); svg.setAttribute('class', `sg o${t} out try`); if (c) { $('.bd', svg).insertAdjacentHTML('beforeend', obj(c, t, BIG)); fx($('.ob', svg), [{ opacity: 0, transform: 'translateY(8px) scale(.94)' }, {}], 200); } };
  stage.addEventListener('mouseover', tryOn); stage.addEventListener('focusin', tryOn);
  /* what the core has no attribute for: emptying the search, the drawer of the rail, the row of things above the file tree */
  const layerNow = () => $(':scope > .layer.v1:last-of-type', stage), byKey = (e) => e.detail === 0;
  const shut = (back) => { const d = $('.dr', stage), b = $('[data-more]', stage); if (!d) return; b?.setAttribute('aria-expanded', 'false'); if (back) b?.focus({ preventScroll: true }); d.classList.remove('dr'); d.inert = true; anim(d, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateX(-14px)' }], 140, 'ease-in').then(() => d.remove()); };
  stage.addEventListener('click', (e) => {
    if (S.v !== 'v1') return; const c = (s) => e.target.closest(s), l = layerNow(), dr = $('.dr', stage);
    if (c('[data-clear]')) { S.filter = ''; const f = $('#find', stage); f.value = ''; S.focus = flat()[0].id; changed('list'); f.focus(); }
    if (c('[data-more]')) { if (dr) return shut(); const d = document.createElement('section'); d.className = 'dr'; d.setAttribute('aria-label', 'Weitere Räume'); d.innerHTML = drawer(); $('.rail', l).after(d); c('[data-more]').setAttribute('aria-expanded', 'true'); fx(d, [{ opacity: 0, transform: 'translateX(-24px)' }, {}], 220); if (byKey(e)) $('[data-switch]', d)?.focus({ preventScroll: true }); return; }
    if (c('[data-find]')) go(1).then(() => $('#find', stage)?.focus());
    if (dr && !c('.dr')) shut();
    if (c('[data-wide]')) { const id = S.room, row = $('.ft', l), h = rect(row).h, was = $$('.th', row).filter((x) => !x.hidden); wide.has(id) ? wide.delete(id) : wide.add(id); fold(l); fx(row, [{ height: `${h}px` }, { height: `${rect(row).h}px` }], 240); $$('.th', row).forEach((x) => { if (!x.hidden && !was.includes(x)) fx(x, [{ opacity: 0, transform: 'translateY(-6px)' }, {}], 240, EASE, 40); }); }
  });
  /* before the core: Escape closes the drawer first, the arrows walk through it */
  document.addEventListener('keydown', (e) => {
    const d = S.v === 'v1' && $('.dr', stage); if (!d) return;
    if (e.key === 'Escape') { e.stopImmediatePropagation(); return shut(true); }
    if (/^Arrow(Up|Down)$/.test(e.key)) { const b = $$('.ml [data-switch]', d), i = b.indexOf(document.activeElement); e.preventDefault(); e.stopImmediatePropagation(); b[Math.max(0, Math.min(b.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))]?.focus(); }
  }, true);
  /* the widths of the names are only right once the font is there */
  document.fonts?.ready.then(() => { const l = layerNow(); if (l) fold(l); });
}
