/* The two looks of the setup mockup behind one interface: "Zeichen" (a sign and a rack) and "Postkarten" (a stamp and a still life).
   Drawing code from v1.js and v4.js; new is the amount: a room can have 25 things, the picture shows one object per type.

   Colour (ALIGNMENT.md): in "Farbig" every thing has the colour of its kind, and only things have one. The room itself, its sign or
   stamp, the wall, the card and the rail, is paper and Snotra's one blue in both modes. It is recognised by its object and the shape
   behind it, no two rooms have the same pair.
   How much: at most six objects. First what you allowed or switched on, then what the folder brought; the rest is named in words.

   What a way can use beyond the contract:
   - side: { w, head }: head is the height of head() in px, the same in every room and state.
   - head(room, { door }): door false leaves the place empty, 'open' shows it pressed while your surface is open.
     Every kind carries data-kind="skill" …, so that things can fly to it; the door is where a new thing arrives.
   - portrait(room, { things, says, foot, compact }): without `things` it shows what the room has now. Give it any number: more
     than six are put together by type. A thing needs { id, type, label, st }, the memory gets its "12 Fakten" by itself. Without `compact` it fills its box (side.w wide, 756 high) and brings its own ground;
     compact is as high as its content, has no ground and fits into 400 to 600 px (Zeichen) or 560 to 600 px (Postkarten).
     Without `says` the room says what the things that are on can do.
   - spot(root, id): the element in which the thing `id` stands, in a head or a portrait, also when it is part of a stack or only
     named in words.
   - picks(names, current, { px }): keeps the focus after a click.
   - data-tip="…" on anything shows a label on hover and keyboard focus, in both looks. data-side="right" puts it to the right,
     data-side="below" under it. */
{
  const f1 = (n) => Math.round(n * 10) / 10;
  const hash = (s) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };

  /* ---------- one object per type: once, twice, or a stack of three. The number stands beside it: in words, or on a label ----------
     Copies from back to front: [x, y, turn, size], turned and sized about the foot of the drawing (24, 43). */
  const PILE = {
    skill: { 2: [[0, 0, -5, .97], [15, 0, 3, 1]], 3: [[0, 0, -6, .94], [11, 0, -6, .97], [25, 0, 4, 1]] },
    rules: { 2: [[0, 0, -9, .96], [9, 1, 3, 1]], 3: [[-3, 1, -15, .94], [6, 0, -5, .97], [15, 1, 5, 1]] },
    host: { 2: [[0, -7, 0, .86], [19, 0, 0, 1]], 3: [[0, -6, 0, .8], [40, -6, 0, .8], [20, 0, 0, 1]] },
    folder: { 2: [[0, 0, 0, .84], [21, 0, 0, 1]], 3: [[0, 0, 0, .8], [37, 0, 0, .8], [18, 0, 0, 1]] },
    program: { 2: [[0, 0, -8, 1], [17, 0, 4, 1]], 3: [[0, 0, -12, .96], [14, 0, -4, .98], [28, 0, 5, 1]] },
    def: { 2: [[0, -2, 0, .86], [17, 0, 0, 1]], 3: [[0, -2, 0, .82], [33, -2, 0, .82], [16, 0, 0, 1]] },
  };
  /* the notices behind the front one hang on the same pin */
  const REAR = { rules: '<path class="s4" d="M9.1 7.5L39 5.5L40.9 32.4L33 42L11.6 43.5z"/>' };
  const probe = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); probe.style.cssText = 'position:absolute;width:0;height:0'; document.body.append(probe);
  const measure = (svg) => { probe.innerHTML = `<g>${svg}</g>`; const b = probe.firstChild.getBBox(); probe.innerHTML = ''; return { x: b.x, y: b.y, w: b.width, h: b.height }; };
  const PILES = {}, step = (n) => Math.min(3, Math.max(1, n || 1));
  const pile = (type, n) => (PILES[type + step(n)] ??= (() => {
    const at = step(n) === 1 ? [[0, 0, 0, 1]] : (PILE[type] || PILE.def)[step(n)], svg = (SYMS[type] || SYMS.crate).svg;
    const parts = at.map(([x, y, a, s], i) => ({ s, rear: i < at.length - 1, at: `translate(${f1(24 + x)} ${f1(43 + y)}) rotate(${a}) scale(${s}) translate(-24 -43)`, svg: (i < at.length - 1 && REAR[type]) || svg }));
    return { parts, box: measure(parts.map((p) => `<g transform="${p.at}">${p.svg}</g>`).join('')) };
  })());
  /* the drawing in its own units; u = px per unit, sw = width of the line in px */
  const drawn = (type, n, u, { sw } = {}) => { const w = sw || Math.max(1.35, Math.min(2.9, u * 1.72)); return pile(type, n).parts.map((p) => `<g class="${p.rear ? 'l-re' : ''}" transform="${p.at}" style="--sw:${f1(w / u / p.s * 10) / 10}">${p.svg}</g>`).join(''); };
  const NEAR = { program: 11, folder: 13, memory: 2 }; /* where the foot of the stack ends before its box does */
  /* the number on a small paper label at the foot of the stack, where no words stand beside it */
  const label = (n, x, y, u, fs = 12) => { const t = String(n), w = (fs * .64 * t.length + fs * .72) / u, h = fs * 1.42 / u; return `<g class="l-no" transform="translate(${f1(x - w)} ${f1(y - h)})"><rect width="${f1(w)}" height="${f1(h)}" rx="${f1(3.5 / u)}" stroke-width="${f1(1.3 / u * 10) / 10}"/><text x="${f1(w / 2)}" y="${f1(h / 2 + fs * .36 / u)}" font-size="${f1(fs / u * 10) / 10}">${t}</text></g>`; };
  /* how a thing looks by its state: here in the colour of its kind, only offered, or off here */
  const look1 = (type, st = 'on') => ({ on: `own ${kindOf(type).cls}`, ghost: `ghost ${kindOf(type).cls}`, off: 'l-off' })[st];
  /* as an own picture, cut to the object, standing on its lower edge; px = height of a single object */
  const object = (type, { n = 1, px = 34, wide = 999, st = 'on' } = {}) => {
    const b = pile(type, n).box, u = Math.min(px / 48, (wide - 2) / b.w), m = Math.max(1.4, u * 1.72) / u / 2 + .2, w = b.w + 2 * m, h = b.h + 2 * m;
    return `<svg class="sym l-ob ${px < 30 ? 'small' : ''} ${look1(type, st)}" width="${f1(w * u)}" height="${f1(h * u)}" viewBox="${f1(b.x - m)} ${f1(b.y - m)} ${f1(w)} ${f1(h)}" aria-hidden="true">${drawn(type, n, u)}</svg>`;
  };
  object.w = (type, n, px, wide = 999) => { const b = pile(type, n).box; return b.w * Math.min(px / 48, (wide - 2) / b.w) + 2; };

  /* ---------- words: the names of the kinds, as everywhere ---------- */
  const and = (a) => a.join(', ').replace(/, ([^,]*)$/, ' und $1');
  const plain = (name) => name.replace(/^\.\.\//, '');
  const word = (type, n = 1) => (type === 'memory' ? (n > 1 ? 'Fakten' : 'Fakt') : type === 'folder' ? 'Ordner' : TYPES[type]?.[1] === 'Werkzeug' ? kindOf(type).name : TYPES[type]?.[n > 1 ? 2 : 1] || 'Ding');
  /* the memory is one box, however much is in it: what counts are its entries */
  const entries = (ids, id) => ids.reduce((a, x) => a + (find1(x, id)?.count || 0), 0);
  const amount = (type, ids, id) => (type === 'memory' ? entries(ids, id) : ids.length);
  /* "9 Skills", "12 Fakten", "AGENTS.md", and a single thing by its name */
  const title = (type, ids, id) => { const n = amount(type, ids, id); return type === 'memory' && n ? `${n} ${word(type, n)}` : ids.length > 1 ? `${n} ${word(type, n)}` : plain(find1(ids[0], id)?.name || ids[0]); };
  const SUB = { memory: 'Gedächtnis', agents: 'Projektanweisungen', folder: 'Ordner nebenan', mode: 'Überall gilt Intelligent', chats: 'Frühere Chats' };
  /* for a label on hover: everything by name */
  const allNames = (type, ids, id) => { const l = ids.map((x) => find1(x, id)).filter(Boolean); return type === 'mode' ? 'Fragt hier bei jedem Schritt' : l.length > 1 ? `${title(type, ids, id)}: ${l.map((t) => plain(t.name)).join(', ')}` : l.length ? called(l[0]) : ''; };

  /* ---------- what a room has: at most `max` objects, the rest in words ---------- */
  /* first what you allowed or switched on, then what the folder brought; the mode last, the sentence says it anyway */
  const weight = (type, ids, id) => (type === 'mode' ? 9 : ids.some((x) => originOf(x, id) === 'du') ? 0 : 1);
  const choose = (l, max, w) => { const keep = new Set(l.map((x, i) => [x, w(x) * 100 + i]).sort((a, b) => a[1] - b[1]).slice(0, max).map(([x]) => x)); return [l.filter((x) => keep.has(x)), l.filter((x) => !keep.has(x))]; };
  const few = (id, max = 6) => { const [show, rest] = choose(kinds(id), max, (k) => weight(k.type, k.ids, id)); return { show, rest: rest.filter((k) => k.type !== 'mode') }; };
  /* what is left over stands in words; they can be found like an object */
  const inWords = (l, text) => `<span data-ids="${esc(l.flatMap((k) => k.ids).join('|'))}" data-kind="${l[0].type}">${esc(text)}</span>`;
  const others = (l) => l.reduce((a, k) => a + k.ids.length, 0);
  const MIT = { program: 'Programmen', folder: 'Ordnern', mcp: 'Servern' }, withIt = (k, id) => (k.type === 'image' ? 'Bildern' : k.ids.length > 1 && MIT[k.type] ? `${k.ids.length} ${MIT[k.type]}` : title(k.type, k.ids, id));
  /* the sentence under the name: what is not in the picture, what is off, how it asks. If a room only adds something, the rest is as everywhere */
  const sentence = (id) => {
    const { rest } = few(id), a = inShort(id); if (!rest.length) return a || 'Sonst alles wie überall';
    return `Mit ${rest.length < 3 ? rest.map((k) => inWords([k], withIt(k, id))).join(' und ') : inWords(rest, `${others(rest)} weiteren Dingen`)}, ${!a ? 'sonst alles wie überall' : /^Jira/.test(a) ? a : a.charAt(0).toLowerCase() + a.slice(1)}`;
  };
  const bare = (html) => html.split('<').map((part, i) => (i ? part.slice(part.indexOf('>') + 1) : part)).join('');
  /* two lines are there for it; when all differences come together the last one is said shorter */
  const inHead = (id) => { const s = sentence(id), t = bare(s).length > 68 ? s.replace('fragt bei jedem Schritt', 'fragt nach') : s; return `<p title="${bare(s)}">${bare(t).length > 72 ? t.replace('Jira und Confluence', 'Jira') : t}</p>`; };
  const whole = (id) => kinds(id).filter((k) => k.type !== 'mode').map((k) => title(k.type, k.ids, id)).join(', ');

  /* ---------- the things of a portrait: as given, or what the room has now ---------- */
  const sub1 = (t) => t.sub ?? (t.st === 'off' ? 'Hier aus' : t.st === 'ghost' ? 'Noch offen' : t.n > 1 ? '' : SUB[t.type] || word(t.type));
  const ORDER = ['program', 'folder', 'host', 'env', 'mcp', 'image', 'chats', 'skill', 'mode', 'rules', 'memory', 'agents', 'web', 'files', 'shell'];
  const bundle = (l, max, id) => { /* more than `max`: things of one type and state become one, in the same order as in kinds() */
    if (l.length <= max) return l; const by = new Map(); l.forEach((t) => { const k = `${t.type}/${t.st || 'on'}`; if (by.has(k)) by.get(k).push(t); else by.set(k, [t]); });
    return [...by.values()].map((g) => { if (g.length === 1) return g[0]; const ids = g.flatMap((t) => t.ids || [t.id]), n = g.reduce((a, t) => a + (t.n || 1), 0); return { ...g[0], n, ids, label: g[0].st === 'off' ? and(g.map((t) => t.label)) : `${n} ${word(g[0].type, n)}`, sub: g[0].st === 'off' ? undefined : three(g.map((t) => plain(t.label))) }; }).sort((a, b) => ORDER.indexOf(a.type) - ORDER.indexOf(b.type));
  };
  const own = (id, split) => { /* split: every thing that is off has its own line, otherwise one object per type */
    const off = [...M[id].off].map((x) => find1(x, id)), by = {}; off.forEach((t) => (by[split && off.length < 5 ? t.id : t.type] ||= []).push(t));
    return [...kinds(id).map((k) => ({ id: k.ids[0], ids: k.ids, type: k.type, n: k.n, label: title(k.type, k.ids, id), sub: k.n === 1 ? undefined : three(k.names.map(plain)), st: 'on' })),
      ...Object.values(by).map((g) => ({ id: g[0].id, ids: g.map((t) => t.id), type: g[0].type, n: g.length, label: and(g.map((t) => plain(t.name))), st: 'off' })), ...(M[id].server === 'off' ? [{ id: SERVER.id, type: 'mcp', n: 1, label: 'Jira und Confluence', st: 'off' }] : M[id].server === 'read' ? [{ id: SERVER.id, type: 'mcp', n: 1, label: 'Jira und Confluence', sub: 'Hier nur lesen', st: 'on' }] : [])];
  };
  /* what the room says when the way has no words of its own: how it differs, and what it can do when that is little */
  const saysOf = (id) => { const a = inShort(id), l = kinds(id).filter((k) => k.type !== 'mode').flatMap((k) => k.ids.map((x) => find1(x, id))); return [...(l.length || a !== 'Alles wie überall' ? [a] : []), ...(l.length < 5 ? l.map((x) => x.effect) : [])].filter(Boolean); };
  /* the same for the things a way hands over */
  const saysFrom = (l, id) => { if (l.some((t) => t.n > 1)) return saysOf(id); const a = l.filter((t) => t.st === 'on').slice(0, 4).map((t) => find1(t.id, id)?.effect || t.label); return a.length ? a : ['Alles wie überall']; };
  /* every thing of a portrait in its order: { all } for the words, { show } at most six objects, { rest } what only words are left for.
     An offer is always shown, it is what you decide about; what is off comes last, it stands in the words in any case */
  const listOf = (r, things, { max = 6, split = false, offs = 0 } = {}) => {
    const all = bundle((things || own(r.id, split)).map((t) => ({ n: 1, st: 'on', ...t, label: t.type === 'memory' && t.st !== 'off' && t.st !== 'ghost' ? title('memory', t.ids || [t.id], r.id) : t.label || plain(t.name || t.id) })), max, r.id), off = all.filter((t) => t.st === 'off'), on = all.filter((t) => t.st !== 'off');
    const [show, rest] = choose(on, max, (t) => (t.st === 'ghost' ? -1 : weight(t.type, t.ids || [t.id], r.id))), room = Math.max(offs, max - show.length);
    return { all, show: [...show, ...off.slice(0, room)], rest: rest.filter((t) => t.type !== 'mode').map((t) => ({ ...t, ids: t.ids || [t.id] })) };
  };
  const names = (t) => (t.ids?.length > 1 && t.st !== 'off' ? `data-tip="${esc(t.ids.map((i) => plain(find1(i)?.name || i)).join(', '))}"` : '');
  const mine = (t) => `data-thing="${esc(t.id)}" data-ids="${esc((t.ids || [t.id]).join('|'))}" data-kind="${t.type}"`;
  /* the element in which a thing stands, also as part of a stack: the object, the words, or at least its type */
  const spot = (root, id) => { const has = (e) => (e.dataset.ids || e.dataset.leg).split('|').includes(id), l = $$('[data-ids]', root).filter(has); return l.find((e) => e.dataset.thing || e.closest('svg,li,.z-bd')) || l[0] || $$('[data-leg]', root).find(has) || (find1(id) && $(`[data-kind="${find1(id).type}"]`, root)) || null; };

  /* ---------- the shape behind an object ----------
     Colour does not tell rooms apart any more, so the shape has to: no two rooms have the same pair of object and shape, the rooms in the
     rail also differ in the shape alone, and so do the six suggestions for a new room. n shapes, wish(room) is the one to begin with */
  const behind = (n, wish) => {
    const of = {}, taken = {}, key = (r) => `${r.id}/${r.emblem}`, give = (r, g) => { (taken[r.emblem] ??= []).push(g); return (of[key(r)] = g); };
    const each = ([r, ...more], used = []) => { if (!r) return []; for (let i = 0; i < n; i++) { const g = (wish(r) + i) % n; if (used.includes(g) || taken[r.emblem]?.includes(g)) continue; const rest = each(more, [...used, g]); if (rest) return [g, ...rest]; } return null; };
    const one = (r) => of[key(r)] ?? give(r, each([r])?.[0] ?? wish(r)), rail = roomIds().map((id) => ROOM[id]), six = TALK[0].choices.map((emblem) => ({ ...ROOM.hofladen, emblem }));
    each(rail).forEach((g, i) => give(rail[i], g)); ALL.forEach(one); const open = six.filter((r) => !(key(r) in of)); each(open, [one(ROOM.hofladen)])?.forEach((g, i) => give(open[i], g));
    return one;
  };

  /* ---------- the door and the choice of signs, the same in both looks ---------- */
  const doorBtn = (o, cls) => `<button class="l-door ${cls} ${o === 'open' ? 'on' : ''}" data-door data-f="door" ${cls === 'p-door' ? 'data-tip="⌘ J"' : ''} aria-keyshortcuts="Meta+J" aria-expanded="${o === 'open'}">${ic('plus')}<span>Dazuholen …</span><kbd>⌘ J</kbd></button>`;
  const pickRow = (names, cur, draw, px) => `<div class="l-picks" role="group" aria-label="Woran du den Raum erkennst">${names.map((n) => `<button data-pick="${n}" data-f="pick-${n}" aria-pressed="${n === cur}" aria-label="${SYMS[n].de}" data-tip="${SYMS[n].de}">${draw(n, n === cur, px)}</button>`).join('')}</div>`;

  /* ---------- labels on hover and keyboard focus ---------- */
  let tipFor = null;
  const hideTip = () => { tipFor = null; $('.l-tip', stage)?.remove(); };
  const showTip = (el) => {
    if (el === tipFor && $('.l-tip', stage)) return; hideTip(); const l = view(); if (!l || !el.dataset.tip) return; tipFor = el;
    const t = document.createElement('span'); t.className = 'l-tip'; t.setAttribute('aria-hidden', 'true'); t.textContent = el.dataset.tip; l.append(t);
    const a = rect(el), b = rect(t), box = el.closest('.z-hd,.p-hd'), right = box || el.dataset.side === 'right', up = a.y - b.h - 8 > 48 && el.dataset.side !== 'below'; if (box && !el.matches('[data-door]')) a.w = rect(box).x + rect(box).w - a.x - 2; t.style.left = `${Math.max(8, Math.min(1272 - b.w, right ? a.x + a.w + 10 : a.x + a.w / 2 - b.w / 2))}px`; t.style.top = `${right ? a.y + a.h / 2 - b.h / 2 : up ? a.y - b.h - 8 : a.y + a.h + 8}px`;
  };
  const tipOf = (e) => e.target.closest?.('[data-tip]');
  stage.addEventListener('mouseover', (e) => { const el = tipOf(e); if (el) showTip(el); else hideTip(); });
  stage.addEventListener('mouseleave', hideTip); stage.addEventListener('focusin', (e) => { const el = tipOf(e); if (el && e.target.matches(':focus-visible')) showTip(el); }); stage.addEventListener('focusout', hideTip); stage.addEventListener('pointerdown', hideTip);

  /* ================================================== Zeichen ==================================================
     Every room has a sign: an object on one of six outlines, no two rooms have the same pair. What only this room has stands on the
     boards beside it, the fewer things, the larger. The outline a room begins with is called tint in data.js; here it is no colour. */
  const poly = (r, ...p) => p.map(([x, y], i) => { const at = ([a, b]) => { const l = Math.hypot(a - x, b - y); return `${(x + (a - x) * r / l).toFixed(1)} ${(y + (b - y) * r / l).toFixed(1)}`; }; return `${i ? 'L' : 'M'}${at(p.at(i - 1))}Q${x} ${y} ${at(p[(i + 1) % p.length])}`; }).join('') + 'z';
  const PLATE = [null,
    { d: 'M50 3A47 47 0 1 1 49.9 3z', y: 0 },
    { d: 'M50 4A42 42 0 0 1 92 46V86Q92 95 83 95H17Q8 95 8 86V46A42 42 0 0 1 50 4z', y: 3 },
    { d: poly(12, [9, 9], [91, 9], [91, 91], [9, 91]), y: 0 },
    { d: poly(10, [26, 7], [74, 7], [99, 50], [74, 93], [26, 93], [1, 50]), y: 0 },
    { d: poly(10, [50, -1], [91, 29], [91, 96], [9, 96], [9, 29]), y: 9, hole: '<circle class="ho" cx="50" cy="15.5" r="4"/>' },
    { d: 'M50 6H82Q91 6 91 15V44C91 70 74 87 54 96.6Q50 98.6 46 96.6C26 87 9 70 9 44V15Q9 6 18 6z', y: -5 },
  ];
  const FIT = {flag:{4:[63,0,-1],6:[66,3,0]},safe:{4:[67,0,0],6:[68,0,-1]},bike:{4:[65,0,0],6:[68,1,0]},crate:{1:[68,0,-1],4:[66,1,-4],6:[65,1,-3]},camera:{4:[67,1,-5],6:[66,1,-4]},typewriter:{1:[66,0,0],2:[68,1,2],4:[60,0,0],6:[61,0,-1]},guitar:{4:[68,0,1],6:[68,0,1]},anchor:{6:[68,0,1]},microscope:{1:[68,0,-1],4:[66,2,-3],6:[64,2,-1]},lantern:{6:[68,0,1]},tent:{1:[68,0,-3],4:[65,2,-4],6:[64,2,-3]},bottleship:{4:[67,0,-2],6:[65,0,0]},clock:{6:[68,0,1]},palette:{1:[68,0,5],2:[68,1,5],4:[67,3,6],5:[68,0,3],6:[68,0,1]},suitcase:{4:[68,1,-5],6:[68,3,-2]},kite:{4:[68,-1,0],6:[66,0,0]}};
  const PATCH = { anchor: '<path class="s1" d="M17 22H31L35 32 24 38 13 32z"/>', microscope: '<path class="s1" d="M22 18H33V36H22z"/>' };
  /* the object on its plate */
  const onPlate = (name, t, px) => { const [f, dx, dy] = FIT[name]?.[t] || [68, 0, 0], u = px < 50 ? f * .93 : f, at = `translate(${(50 - u / 2 + dx).toFixed(1)} ${(50 - u / 2 + dy + PLATE[t].y).toFixed(1)}) scale(${(u / 48).toFixed(3)})`, svg = (SYMS[name] || SYMS.crate).svg; return `<g class="z-ob"><g class="z-halo" transform="${at}">${PATCH[name] || ''}${svg}</g><g class="sym ${px * u / 100 < 28 ? 'small' : ''}" transform="${at}">${svg}</g></g>`; };
  const sign = (r, px, { on, plain: grey, cls = '' } = {}) => `<svg class="z-sg o${r.form} ${on ? 'on' : ''} ${grey ? 'plain' : ''} ${cls}" width="${px}" height="${px}" viewBox="0 0 100 100" aria-hidden="true"><path class="z-pl" d="${PLATE[r.form].d}"/>${(PLATE[r.form].hole || '').replace('"ho"', '"z-ho"')}${onPlate(r.emblem, r.form, px)}</svg>`;
  const outline = behind(6, (r) => r.tint - 1), signed = (r) => ({ ...r, form: outline(r) + 1 });

  /* the rack above the file tree: up to three things one per board with their names, four to six on two boards with their words under
     them, "9 Skills", "12 Fakten". A room that is as everywhere shows the one thing it has: its sign. */
  const spotted = (k, id) => `data-kind="${k.type}" data-ids="${esc(k.ids.join('|'))}" data-tip="${esc(allNames(k.type, k.ids, id))}"`;
  const headRack = (r) => {
    const { show } = few(r.id), n = show.length, name = (k) => title(k.type, k.ids, r.id);
    if (!n) return `<span class="z-bd one">${sign(r, 84, { on: 1 })}</span>`;
    if (n < 4) {
      const h = Math.floor(120 / n), px = Math.min([0, 84, 50, 36][n], h - 5), w = Math.max(...show.map((k) => object.w(k.type, k.n, px, 84)));
      return show.map((k) => { const t = name(k), s = k.n > 1 ? three(k.names.map(plain)) : k.type === 'mode' ? 'Modus' : ['agents', 'memory'].includes(k.type) ? SUB[k.type] : word(k.type); return `<span class="z-bd row ${n === 3 ? 'flat' : ''}" style="--h:${h}px;--w:${Math.ceil(w)}px" ${spotted(k, r.id)}><i>${object(k.type, { n: k.n, px, wide: 84 })}</i><span><b>${esc(t)}</b><small>${n === 3 && t.length + s.length > 24 ? '' : esc(s)}</small></span></span>`; }).join('');
    }
    const cell = (k) => { const t = name(k); return `<span class="z-c" ${spotted(k, r.id)}><i>${object(k.type, { n: k.n, px: 40, wide: n > 4 ? 58 : 72 })}</i><b>${esc(n > 4 && k.type === 'mode' ? 'Fragt nach' : n > 4 && k.n === 1 && t.length > 10 ? word(k.type) : t)}</b></span>`; };
    return `<span class="z-gd c${Math.ceil(n / 2)}">${show.map(cell).join('')}</span>`;
  };
  const headZ = (r0, { door = true } = {}) => { const r = signed(r0), id = r.id; return `<div class="z-hd"><button class="z-nm" data-page data-f="page">${esc(id)}</button>${inHead(id)}<button class="z-rk" data-page tabindex="-1" aria-label="${esc(whole(id) || 'Alles wie überall')}">${headRack(r)}</button>${door ? doorBtn(door, 'z-door') : ''}</div>`; };

  /* the large sign with the rack; every board is one line: the object, its name, what it is. What there is no board for follows in words, before the things that are off */
  const rack = (r, { show: l, rest }, floor, big) => {
    if (!l.length) return '<div class="z-rack bare"><p>Alles wie überall</p></div>';
    const more = rest.length ? 26 : 0, n = l.length, h = Math.max(42, Math.min(n === 1 ? 104 : 86, Math.floor((floor - 22 - more) / n))), px = Math.min(76, h - (h > 60 ? 14 : 5)), wide = h > 60 ? 84 : 66, w = Math.max(...l.map((t) => object.w(t.type, t.n, px, wide)));
    const on = l.filter((t) => t.st !== 'off').length, words = !more ? '' : `<li class="more ${(n - on) * h > big * .86 ? 'free' : ''}"><span>und ${rest.length < 3 ? rest.map((t) => inWords([t], plain(t.label))).join(' und ') : inWords(rest, `${others(rest)} weitere Dinge`)}</span></li>`;
    return `<div class="z-rack" style="--h:${h}px;--w:${Math.ceil(w)}px"><small>Hier</small><ul>${l.map((t, i) => `${i === on ? words : ''}<li class="${t.st} ${(n - 1 - i) * h + (i < on ? more : 0) > big * .86 ? 'free' : ''}" ${mine(t)} ${names(t)}><i>${object(t.type, { n: t.n, px, wide, st: t.st })}</i><span><b title="${esc(t.label)}">${esc(plain(t.label))}</b><small>${esc(sub1(t))}</small></span></li>`).join('')}${on === n ? words : ''}</ul></div>`;
  };
  const rackH = ({ show, rest }, floor) => Math.max(floor, 22 + show.length * 42 + (rest.length ? 26 : 0));
  const portraitZ = (r0, { things, says, foot, compact } = {}) => {
    const r = signed(r0), l = listOf(r, things, { split: true, offs: 5 }), big = compact ? 132 : 184, floor = compact ? 150 : 200, s = says || (things ? saysFrom(l.all, r.id) : saysOf(r.id));
    return `<div class="z-pt ${compact ? 'compact' : ''}"><div class="z-fl" style="height:${rackH(l, floor)}px;--s:${big}px">${sign(r, big, { on: 1 })}${rack(r, l, floor, big)}</div><h2>${esc(r.id)}</h2><p class="z-me">${r.path}</p>${s.length ? `<div class="z-sa">${s.map((x) => `<p>${x}</p>`).join('')}</div>` : ''}${foot ? `<div class="z-ft">${foot}</div>` : ''}</div>`;
  };
  LOOK({
    id: 'zeichen', name: 'Zeichen', side: { w: 452, head: 246 }, spot,
    mark: (r, { px = 40, on } = {}) => sign(signed(r), px, { on }),
    head: headZ, portrait: portraitZ,
    picks: (names, cur, { px = 44 } = {}) => pickRow(names, cur, (n, on, p) => sign(signed({ ...theRoom(), emblem: n }), p, { on, plain: !on }), px),
  });

  /* ================================================= Postkarten =================================================
     Every room writes a card. The object is the motif of its stamp, what only this room has is the still life on the picture side,
     what that means is the message. */
  /* the shape behind the object: object plus shape is the mark of a room. Drawn in a box w wide
     with the table edge at y = h, centred on cx; u = unit size, no shape is higher than 20 u. */
  const SHAPES = [
    { de: 'vor der Sonne', svg: (w, h, cx, u) => `<circle class="gs" cx="${f1(cx)}" cy="${f1(h - 9.8 * u)}" r="${f1(10.2 * u)}"/>` },
    { de: 'vor Streifen', svg: (w, h, cx, u) => { const b = 3.75 * u, n = Math.ceil(w / b) + 2, x0 = cx - b / 2 - Math.ceil((cx - b / 2) / b / 2) * 2 * b; return `<path class="gs3" d="${Array.from({ length: Math.ceil(n / 2) + 1 }, (_, i) => `M${f1(x0 + i * 2 * b)} 0h${f1(b)}V${h}h${f1(-b)}z`).join('')}"/>`; } },
    { de: 'vor den Bergen', svg: (w, h, cx, u) => `<path class="gs2" d="M${f1(cx - 1 * u)} ${h}L${f1(cx + 8.6 * u)} ${f1(h - 13.4 * u)}L${f1(cx + 18.2 * u)} ${h}z"/><path class="gs" d="M${f1(cx - 16.5 * u)} ${h}L${f1(cx - 3.4 * u)} ${f1(h - 19.6 * u)}L${f1(cx + 9.7 * u)} ${h}z"/>` },
    { de: 'im Bogen', svg: (w, h, cx, u) => [[11.8, 8, 'gs'], [8, 7.4, 'wall']].map(([r, y, c]) => `<path class="${c}" d="M${f1(cx - r * u)} ${h}V${f1(h - y * u)}a${f1(r * u)} ${f1(r * u)} 0 0 1 ${f1(2 * r * u)} 0V${h}z"/>`).join('') },
    { de: 'vor Strahlen', svg: (w, h, cx, u) => { const R = 60 * u, at = (a) => `${f1(cx + R * Math.cos(a))} ${f1(h - R * Math.sin(a))}`, st = Math.PI / 13; return `<path class="gs3" d="${Array.from({ length: 7 }, (_, i) => `M${f1(cx)} ${h}L${at(i * 2 * st)}L${at((i * 2 + 1) * st)}z`).join('')}"/>`; } },
    { de: 'vor den Hügeln', svg: (w, h, cx, u) => `<path class="gs2" d="M0 ${h}V${f1(h - 15 * u)}C${f1(w * .14)} ${f1(h - 19.5 * u)} ${f1(w * .34)} ${f1(h - 17 * u)} ${f1(w * .62)} ${h}z"/><path class="gs" d="M${f1(w * .1)} ${h}C${f1(w * .4)} ${f1(h - 1 * u)} ${f1(w * .56)} ${f1(h - 12.5 * u)} ${w} ${f1(h - 11.5 * u)}V${h}z"/>` },
    { de: 'vor der Raute', svg: (w, h, cx, u) => `<path class="gs" d="M${f1(cx)} ${f1(h - 20 * u)}L${f1(cx + 12.4 * u)} ${f1(h - 7.6 * u)}L${f1(cx + 4.8 * u)} ${h}H${f1(cx - 4.8 * u)}L${f1(cx - 12.4 * u)} ${f1(h - 7.6 * u)}z"/>` },
    { de: 'unterm Regenbogen', svg: (w, h, cx, u) => [[19.6, 'gs'], [16, 'wall'], [12.4, 'gs2']].map(([r, c]) => `<path class="${c}" d="M${f1(cx - r * u)} ${h}a${f1(r * u)} ${f1(r * u)} 0 0 1 ${f1(2 * r * u)} 0z"/>`).join('') },
  ];
  const perf = (() => { const W = 60, H = 70, r = 1.8, side = (len, n, dx, dy) => { const p = len / (n + 1), l = (v) => `l${f1(dx * v)} ${f1(dy * v)}`; return l(p - r) + Array.from({ length: n }, (_, i) => `a${r} ${r} 0 0 0 ${f1(dx * 2 * r)} ${f1(dy * 2 * r)}${l(i < n - 1 ? p - 2 * r : p - r)}`).join(''); };
    return `M0 0${side(W, 9, 1, 0)}${side(H, 11, 0, 1)}${side(W, 9, -1, 0)}${side(H, 11, 0, -1)}z`; })();
  const shapeAt = behind(SHAPES.length, (r) => hash(r.id + r.emblem) % SHAPES.length), shapeOf = (r) => SHAPES[shapeAt(r)];
  const stampDe = (r) => `${SYMS[r.emblem].de} ${shapeOf(r).de}`;
  const BOX = {}, boxOf = (n) => (BOX[n] ??= measure((SYMS[n] || SYMS.crate).svg));
  const stamp = (r, px) => {
    const h = Math.round(px * 70 / 60), b = boxOf(r.emblem), s = Math.min(38 / b.w, 40 / b.h), sw = f1(Math.max(1.5, Math.min(2.6, px / 34)) / ((px / 60) * s));
    return `<svg class="p-st p-k" width="${px}" height="${h}" viewBox="0 0 60 70" aria-hidden="true"><path class="p-pf" d="${perf}"/><svg x="4.5" y="4.5" width="51" height="61" viewBox="0 0 51 61"><rect class="wall" width="51" height="61"/>${shapeOf(r).svg(51, 45, 25.5, 1.95)}<path class="table" d="M0 45H51V61H0z"/></svg><g transform="translate(${f1(30 - (b.x + b.w / 2) * s)} ${f1(58.5 - (b.y + b.h) * s)}) scale(${f1(s * 100) / 100})"><g class="p-o sym ${px < 50 ? 'small' : ''}" style="--sw:${sw}">${SYMS[r.emblem].svg}</g></g></svg>`;
  };

  /* ---------- the still life ---------- */
  const W = 516, H = 316, HOR = 208;
  /* how big one thing is on the table (width, height), and how much a pair and a stack are bigger */
  const SIZE = { skill: [80, 86], folder: [96, 80], image: [104, 116], web: [110, 104], shell: [98, 94], python: [106, 92], files: [92, 80], mcp: [92, 90], program: [84, 94], chats: [98, 88], host: [88, 84], rules: [64, 82], mode: [76, 68], memory: [98, 80], agents: [80, 88], env: [92, 84] }, GROW = [[1, 1], [1.32, 1.04], [1.5, 1.06]];
  const ONWALL = ['host', 'rules', 'mode', 'agents', 'env'];
  /* the side of the emblem every kind prefers, and whether it stands in front; a room may be mirrored */
  const SEAT = { skill: [-1, 1], program: [1, 1], folder: [1, 0], mcp: [-1, 0], image: [-1, 0], chats: [1, 0], web: [-1, 1], files: [1, 1], host: [1, 0], rules: [-1, 1], mode: [.35, 0], memory: [-1, 1], agents: [-1, 0], env: [1, 1] };
  const outDe = (t) => `${t.n > 1 ? word(t.type, t.n) : plain(t.label)} aus`;
  /* where everything stands. The emblem has its place; every other thing looks for the spot that costs least: near its side of the
     emblem, nothing hidden by more than a sliver, no edges that just touch, nothing over the name. What has a place keeps it when
     something is added, the order in which things are handed over does not count, and what is off here comes last: so a room has one
     picture, above the file tree, on its card and from day to day. */
  const RANK = ['program', 'folder', 'host', 'env', 'mcp', 'image', 'chats', 'skill', 'rules', 'memory', 'agents', 'mode', 'web', 'files', 'shell'], rank = (t) => (t.st === 'off' ? 100 : 0) + (RANK.indexOf(t.type) + 1 || 50);
  const placed = {}, sizeOf = (n) => (!n ? 0 : n < 3 ? 1 : n < 6 ? 2 : 3);
  const scene = (r, l) => {
    const seen = {}, items = l.map((t) => { const k = t.type + (t.st === 'off' ? '-' : ''); seen[k] = (seen[k] || 0) + 1; return { t, k: k + seen[k] }; }).map((o, i) => [o, i]).sort(([a, i], [b, j]) => rank(a.t) - rank(b.t) || i - j).map(([o]) => o), size = sizeOf(items.filter((o) => o.t.st !== 'off').length), key = `${r.id}/${r.emblem}`;
    let was = placed[key]; if (!was || was.size < size) was = placed[key] = { size, at: {} };
    const h = hash(r.id), alone = was.size === 0, d = !alone && h & 1 ? 1 : -1, bits = (i, m) => (h >>> i) % m, e = boxOf(r.emblem), big = [[270, 210], [222, 184], [196, 172], [166, 148]][was.size], es = Math.min(big[0] / e.w, big[1] / e.h), ew = e.w * es;
    const cx = alone ? 292 + bits(4, 32) : W / 2 - d * (was.size > 2 ? 2 : was.size > 1 ? 14 + bits(5, 14) : 34 + bits(5, 12)), box = (o) => ({ ...o, x0: o.x - o.w / 2, x1: o.x + o.w / 2, y0: o.floor - o.h, y1: o.floor });
    const E = box({ x: cx, floor: was.size > 2 ? 264 : 268, w: ew, h: e.h * es, s: es }), name = { wall: true, x0: 0, x1: Math.max(252, 26 + r.id.length * (r.id.length > 17 ? 13.4 : 16.4)), y0: 0, y1: 76 }, scale = [1.16, 1.08, .96, .86][was.size];
    const pos = items.map(({ t, k }) => {
      const wall = ONWALL.includes(t.type), b = pile(t.type, t.n).box, m = SIZE[t.type] || [90, 86], g = GROW[step(t.n) - 1], lab = t.st === 'off' ? 21 : 0, sc = scale * (lab ? .84 : 1) * (1 + (hash(k) % 9 - 4) * .01), s = Math.min(m[0] * g[0] * sc / b.w, m[1] * g[1] * sc / b.h), w = Math.max(b.w * s * (lab ? 1.24 : 1), lab && outDe(t).length * 7.1 + 8), hh = b.h * s + lab, [sd, front] = SEAT[t.type] || [1, 0], side = wall ? sd : sd * d, old = was.at[k];
      const o = { wall, lab, tag: amount(t.type, t.ids || [t.id], r.id) > 2 && !lab ? 1 + (NEAR[t.type] || 0) * s : 0, w, h: hh, s, k, tx: cx + side * (ew / 2 + w * .5 + (wall ? 18 : 0)), ty: wall ? (front ? 186 : 104 + hh / 2) : (front ? 294 : 238) + (lab ? 8 : 0) };
      return old && old.n === step(t.n) && !!old.lab === !!lab ? { ...box({ ...o, x: old.x, floor: old.floor }), fixed: true } : box({ ...o, ...(old ? { tx: old.x, ty: old.floor } : {}), x: Math.min(W - 16 - w / 2, Math.max(16 + w / 2, old ? old.x : o.tx)), floor: old ? old.floor : o.ty });
    });
    /* the number at the foot of a stack must stay free */
    const hides = (a, b) => (b.tag && a.x1 > b.x1 - b.tag - 26 && a.x0 < b.x1 - b.tag + 8 && a.y0 < b.y1 + 4 && a.y1 > b.y1 - 24 ? 46 : 0);
    const pair = (a, b) => hides(a, b) + hides(b, a) + cross(a, b), cross = (a, b) => {
      const ox = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), oy = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
      if (a.wall || b.wall || a.lab || b.lab) { const air = a.lab || b.lab || a.wall === b.wall ? 8 : 15; return ox > -10 && oy > -air ? 40 + (ox + 10) * (oy + air) / 30 : 0; }
      if (oy < -7 || ox < -12) return 0; if (ox < 5) return oy > 0 ? 9 : 0; if (oy < 7) return 18; const part = ox * oy / Math.min(a.w * a.h, b.w * b.h); return Math.abs(a.y1 - b.y1) < 16 ? 40 + part * 200 : 5 + Math.max(0, part - .06) * 420 + (ox > .5 * Math.min(a.w, b.w) && oy < .5 * Math.min(a.h, b.h) ? 14 : 0); /* one would seem to stand on the other */
    };
    /* one after the other looks for its place, until nobody moves any more. That depends on who begins, so several orders are tried and the
       calmest picture wins */
    const wish = (c, o) => pair(c, E) + pair(c, name) + Math.abs(c.x - o.tx) / 13 + Math.abs(c.floor - o.ty) / (o.wall ? 11 : 8), all = pos.map((o, i) => i);
    const settle = (order, there) => {
      const p = [...pos]; for (let round = 0, moved = true; moved && round < 8; round++) { moved = false; order.forEach((n, i) => {
        const o = p[n], rest = [...there, ...(round ? order : order.slice(0, i))].filter((q) => q !== n).map((q) => p[q]), floors = o.wall ? Array.from({ length: 24 }, (_, j) => 14 + o.h + j * 6).filter((y) => y < HOR - 6) : o.lab ? [234, 240, 246, 262, 270, 278].map((y) => y + o.lab) : [230, 236, 242, 286, 292, 298], edge = o.lab ? 6 : 14; let best = null;
        for (let x = edge + o.w / 2; x <= W - edge - o.w / 2; x += 4) for (const y of floors) { const c = box({ ...o, x, floor: y }); let cost = wish(c, o); for (const q of rest) { if (best && cost >= best.cost) break; cost += pair(c, q); } if (!best || cost < best.cost) best = { ...c, cost }; }
        if (best) { moved ||= best.x !== o.x || best.floor !== o.floor; p[n] = best; }
      }); }
      return { p, cost: order.reduce((s, n, i) => s + wish(p[n], p[n]) + [...there, ...order.slice(0, i)].reduce((s2, q) => s2 + pair(p[n], p[q]), 0), 0) };
    };
    for (const lab of [false, true]) {
      const free = all.filter((i) => !pos[i].fixed && pos[i].lab > 0 === lab), there = all.filter((i) => !free.includes(i) && (lab || !pos[i].lab)); if (!free.length) continue;
      const tries = [free, [...free].reverse()].flatMap((l) => l.map((_, i) => [...l.slice(i), ...l.slice(0, i)])).map((l) => settle(l, there)); tries.reduce((m, t) => (t.cost < m.cost - .01 ? t : m)).p.forEach((o, i) => { pos[i] = o; });
    }
    pos.forEach((o, i) => { was.at[o.k] = { x: o.x, floor: o.floor, n: step(items[i].t.n), lab: o.lab }; });
    return { cx, em: E, list: items.map(({ t }, i) => ({ t, ...pos[i], row: pos[i].wall ? -1 : pos[i].floor - pos[i].lab < 266 ? 0 : 1 })) };
  };
  const strike = (b) => { const m = Math.min(b.w, b.h) * .1, d = `d="M${f1(b.x - m)} ${f1(b.y + b.h * .86)}L${f1(b.x + b.w + m)} ${f1(b.y + b.h * .14)}"`; return `<path class="halo" ${d}/><path class="cut" ${d}/>`; };
  const FOOT = { flag: [-.33, .42], umbrella: [.1, .5], kite: [.1, .5], lantern: [0, .8], mic: [0, .8] };
  const shade = (p, n) => { const [o, f] = FOOT[n] ?? [0, 1], w = p.w * f; return `<ellipse class="shade" cx="${f1(p.x + p.w * o + w * .06)}" cy="${f1(p.floor - 1)}" rx="${f1(w * .52)}" ry="${f1(6 + w * .035)}"/>`; };
  /* k: size of a picture unit on the screen, so that lines and numbers keep their size */
  const picture = (r, l, k) => {
    const sc = scene(r, l), mini = k < .8, m = mini ? 1.3 : 1;
    const place = (b, p, cls, attr, inner) => `<g transform="translate(${f1(p.x - (b.x + b.w / 2) * p.s)} ${f1(p.floor - (p.lab || 0) - (b.y + b.h) * p.s)}) scale(${Math.round(p.s * 1000) / 1000})"><g class="p-ob ${cls}" ${attr}><rect class="hitbox" x="${f1(b.x)}" y="${f1(b.y)}" width="${f1(b.w)}" height="${f1(b.h)}"/>${inner}</g></g>`;
    const one = (p) => {
      const { t } = p, b = pile(t.type, t.n).box, off = t.st === 'off', ghost = t.st === 'ghost', sw = (ghost ? 2.6 : off ? 2.2 : p.row ? 2.8 : 2.5) * m, u = k * p.s, fs = mini ? 12 : 15;
      const say = off ? outDe(t) : allNames(t.type, t.ids || [t.id], r.id) || t.label, count = amount(t.type, t.ids || [t.id], r.id);
      return (p.wall || off || ghost ? '' : shade(p, t.type)) + place(b, p, `it sym l-pi ${off ? 'out' : `${ghost ? 'ghost ' : ''}${kindOf(t.type).cls}`} ${p.wall ? '' : 'low'} ${mini ? 'small' : ''}`, `${mine(t)} data-tip="${esc(say)}${ghost ? ', noch offen' : ''}"`, drawn(t.type, t.n, u, { sw: sw * k }) + (off ? strike(b).replace(/<path/g, `<path style="--sw:${f1(2.2 * m / p.s)}"`) : '') + (count > 2 && !off ? label(count, b.x + b.w + 5 / u - (NEAR[t.type] || 0), b.y + b.h + 2 / u, u, fs) : '')) + (off && !mini ? `<text class="outl" x="${f1(p.x)}" y="${f1(p.floor - 4)}">${esc(outDe(t))}</text>` : '');
    };
    const row = (n) => sc.list.filter((p) => p.row === n).map(one).join(''), main = shade(sc.em, r.emblem) + place(boxOf(r.emblem), sc.em, 'em sym', `data-emblem data-tip="${stampDe(r)}"`, `<g style="--sw:${f1((mini ? 4.5 : 4) / sc.em.s)}">${SYMS[r.emblem].svg}</g>`);
    const says = l.filter((t) => t.st !== 'ghost').map((t) => (t.st === 'off' ? outDe(t) : t.label));
    return `<svg class="p-sc p-k" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMax slice" role="img" aria-label="${esc([stampDe(r), ...says].join(', '))}"><rect class="wall" width="${W}" height="${H}"/>${shapeOf(r).svg(W, HOR, sc.cx, 10)}<path class="table" d="M0 ${HOR}H${W}V${H}H0z"/><path class="edge" d="M0 ${HOR}H${W}"/>${row(-1)}${row(0)}${main}${row(1)}</svg>`;
  };

  /* ---------- the written side ---------- */
  const when = (r) => { const m = r.when.match(/^(.*?),? (\S+)$/); return m ? [m[1], m[2]] : [r.when, '']; };
  const postmark = (r) => { const [a, b] = when(r); return `<svg class="p-pm" width="92" height="92" viewBox="0 0 92 92" role="img" aria-label="Zuletzt hier: ${r.when}"><g transform="rotate(-8 46 46)"><circle cx="46" cy="46" r="42"/><circle class="fine" cx="46" cy="46" r="38.6"/><path d="M11.5 29.5H80.5M11.5 62.5H80.5"/><path class="fine" d="M24 21V26M32 14V26M39 11V26M46 10V26M53 11V26M60 14V26M68 21V26M24 71V66M32 78V66M39 81V66M46 82V66M53 81V66M60 78V66M68 71V66"/><text x="46" y="${b ? 43.5 : 50}">${a}</text>${b ? `<text x="46" y="57.5">${b}</text>` : ''}</g></svg>`; };  const legend = (l, r, foot) => `<ul class="p-lg">${l.map((t) => `<li class="${t.st}" data-leg="${esc((t.ids || [t.id]).join('|'))}"><span>${sym(t.type, { px: 20, cls: look1(t.type, t.st) })}</span><span>${esc(plain(t.label))}${t.st === 'off' ? ' aus' : t.st === 'ghost' ? '<small>noch offen</small>' : ''}</span></li>`).join('')}${foot && l.length ? '' : `<li class="rest">${l.length ? 'sonst alles wie überall' : 'Alles wie überall'}</li>`}</ul>`;
  const message = (s) => (s.length === 1 ? `<p class="p-msg">${s[0].replace(/\.$/, '')}.</p>` : `<div class="p-ln">${s.map((x) => `<p>${x}</p>`).join('')}</div>`);
  const portraitP = (r, { things, says, foot, compact } = {}) => {
    const { all: l, show } = listOf(r, things), own1 = says || (things ? saysFrom(l, r.id) : saysOf(r.id)), s = own1.length ? own1 : ['Alles wie überall'], long = r.id.length > 22 ? 'long' : r.id.length > 17 ? 'mid' : '', line = (k, v) => `<div class="p-al"><small>${k}</small><span>${esc(v)}</span></div>`;
    const pic = `<div class="p-pic p-k">${picture(r, show, compact ? 268 / W : 1)}<h2 class="${long}">${esc(r.id)}</h2></div>`, low = `${l.length || says ? legend(l, r, foot) : ''}${foot ? `<div class="p-ft">${foot}</div>` : ''}`;
    if (compact) return `<div class="p-pt compact"><div class="p-back"><div class="p-wr">${message(s)}<span class="p-s1" data-tip="${stampDe(r)}">${stamp(r, 46)}</span></div>${low}</div>${pic}</div>`;
    return `<div class="p-pt"><div class="p-deck">${pic}<div class="p-back"><div class="p-wr">${message(s)}</div><i class="p-fold"></i><div class="p-to"><div class="p-pl">${stamp(r, 78)}${r.fresh && !M[r.id].done ? '' : postmark(r)}</div><small class="p-zn">${stampDe(r)}</small><div class="p-ad">${line('liegt in', r.path)}${foot ? '' : line(r.fresh ? 'liegt bereit' : 'war offen', r.file)}</div></div>${low}</div></div></div>`;
  };
  const headP = (r, { door = true } = {}) => { const id = r.id, l = few(id).show.map((k) => ({ id: k.ids[0], ids: k.ids, type: k.type, n: k.n, st: 'on', label: title(k.type, k.ids, id) })); return `<div class="p-hd"><button class="p-hp" data-page tabindex="-1" aria-label="${esc(whole(id) || 'Alles wie überall')}">${picture(r, l, 239 / W)}</button>${door ? doorBtn(door, 'p-door') : ''}<button class="p-nm" data-page data-f="page">${esc(id)}</button>${inHead(id)}</div>`; };
  LOOK({
    id: 'postkarten', name: 'Postkarten', side: { w: 688, head: 224 }, spot,
    mark: (r, { px = 40 } = {}) => stamp(r, Math.round(px * .925)),
    head: headP, portrait: portraitP,
    picks: (names, cur, { px = 44 } = {}) => pickRow(names, cur, (n, on, p) => stamp({ ...ROOM.hofladen, ...theRoom(), emblem: n }, Math.round(p * .925)), px),
  });
  /* pointing at a word under the picture lifts the object it stands for */
  stage.addEventListener('mouseover', (e) => { const li = e.target.closest?.('[data-leg]'), root = e.target.closest?.('.p-pt'); $$('.p-ob.up', stage).forEach((o) => o.classList.remove('up')); if (li && root) $$('.p-ob[data-thing]', root).find((o) => li.dataset.leg.split('|').includes(o.dataset.thing))?.classList.add('up'); });
}
