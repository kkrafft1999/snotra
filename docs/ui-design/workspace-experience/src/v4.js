/* v4 Postkarten: every room writes you a postcard. The emblem is the motif of its stamp, the furnishing is the still life on the
   picture side, the sentence where you stopped is the message. Needs only core.js; everything here is computed from the room. A room has no colour of
   its own: in "Farbig" walls and stamps are paper, and colour is the kind of a thing, and only that. */
{
  /* ---------- measures and chance: the same room always gets the same picture ---------- */
  const hash = (s) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
  const BOX = {}; /* visible bounds of every symbol, measured once */
  { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.style.cssText = 'position:absolute;width:0;height:0'; document.body.append(s); for (const n in SYMS) { s.innerHTML = `<g>${SYMS[n].svg}</g>`; const b = s.firstChild.getBBox(); BOX[n] = { x: b.x, y: b.y, w: b.width, h: b.height }; BOX[n + '+'] = { x: b.x - 2, y: b.y - 1, w: b.width + 18, h: b.height + 1.5 }; } s.remove(); }
  const f1 = (n) => Math.round(n * 10) / 10;
  /* several things of one type (together() in data.js) are one drawing, two of them one behind the other */
  const art = (i) => (i.n > 1 ? i.type + '+' : i.type), svgOf = (n) => { const s = SYMS[n.replace('+', '')].svg; return n.endsWith('+') ? `<g class="re4" transform="translate(23.3 43) rotate(-5) scale(.97) translate(-24 -43)">${s}</g><g transform="translate(39 43) rotate(3) translate(-24 -43)">${s}</g>` : s; };

  /* ---------- the shape behind the emblem: object plus shape is the mark of a room ----------
     Every pair is given away only once, so plant and plant stay apart on the stamp, in the rail and in the picture, without any colour.
     Drawn in a box w wide with the table edge at y = h, centred on cx; u = unit size, no shape is higher than 20 u. */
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
  /* Given away in the same order as on the setup page (looks.js), so that a room has one mark on both: first the rooms of its rail, which
     also differ in the shape alone, then all others, then the six suggestions for a new room */
  const shapeAt = (() => {
    const n = SHAPES.length, wish = (r) => hash(r.id + r.emblem) % n, of = {}, taken = {}, key = (r) => `${r.id}/${r.emblem}`, give = (r, g) => { (taken[r.emblem] ??= []).push(g); return (of[key(r)] = g); };
    const each = ([r, ...more], used = []) => { if (!r) return []; for (let i = 0; i < n; i++) { const g = (wish(r) + i) % n; if (used.includes(g) || taken[r.emblem]?.includes(g)) continue; const rest = each(more, [...used, g]); if (rest) return [g, ...rest]; } return null; };
    const one = (r) => of[key(r)] ?? give(r, each([r])?.[0] ?? wish(r)), rail = ['kundenportal', 'gartenplaner', 'steuer-2026', 'segelschein', 'hofladen'].map((id) => ROOM[id]), six = TALK[0].choices.map((emblem) => ({ ...ROOM.hofladen, emblem }));
    each(rail).forEach((g, i) => give(rail[i], g)); ALL.forEach(one); const open = six.filter((r) => !(key(r) in of)); each(open, [one(ROOM.hofladen)])?.forEach((g, i) => give(open[i], g));
    return one;
  })();
  const stillFree = (emb) => ALL.filter((r) => r.emblem === emb).length < SHAPES.length; /* an object whose shapes are all given away is not offered any more */
  const shapeOf = (r) => SHAPES[shapeAt(r)];
  const markDe = (r) => `${SYMS[r.emblem].de} ${shapeOf(r).de}`;

  const tone = (r) => (r.missing ? 'gone4' : '');
  /* one thing as a small symbol in the colour of its kind */
  const icon4 = (i, px = 20) => sym(i.type, { px, cls: `own ${KIND_CLS[i.type]}` });

  /* ---------- the stamp ---------- */
  const perf = (() => { const W = 60, H = 70, r = 1.8, side = (len, n, dx, dy) => { const p = len / (n + 1), l = (v) => `l${f1(dx * v)} ${f1(dy * v)}`; return l(p - r) + Array.from({ length: n }, (_, i) => `a${r} ${r} 0 0 0 ${f1(dx * 2 * r)} ${f1(dy * 2 * r)}${l(i < n - 1 ? p - 2 * r : p - r)}`).join(''); };
    return `M0 0${side(W, 9, 1, 0)}${side(H, 11, 0, 1)}${side(W, 9, -1, 0)}${side(H, 11, 0, -1)}z`; })();
  /* o.px width; o.empty: only the place for it */
  const stamp = (r, { px = 60, cls = '', empty = false } = {}) => {
    const h = Math.round(px * 70 / 60), open = `<svg class="stamp k ${r ? tone(r) : ''} ${cls} ${empty ? 'empty' : ''}" width="${px}" height="${h}" viewBox="0 0 60 70" aria-hidden="true">`;
    if (empty) return `${open}<path class="pf" d="${perf}"/></svg>`;
    const b = BOX[r.emblem], s = Math.min(38 / b.w, 40 / b.h), ppu = (px / 60) * s, sw = f1(Math.max(1.5, Math.min(2.6, px / 34)) / ppu);
    return `${open}<path class="pf" d="${perf}"/><svg x="4.5" y="4.5" width="51" height="61" viewBox="0 0 51 61"><rect class="wall" width="51" height="61"/>${r.missing ? '' : shapeOf(r).svg(51, 45, 25.5, 1.95)}<path class="table" d="M0 45H51V61H0z"/></svg><g transform="translate(${f1(30 - (b.x + b.w / 2) * s)} ${f1(58.5 - (b.y + b.h) * s)}) scale(${f1(s * 100) / 100})"><g class="o sym ${tone(r)} ${px < 50 ? 'small' : ''} ${r.missing ? 'ghost' : ''}" style="--sw:${sw}">${SYMS[r.emblem].svg}</g></g></svg>`;
  };

  /* ---------- the still life ---------- */
  const W = 516, H = 316, HOR = 208;
  /* how big a thing is on the table (visible width, height) */
  const SIZE = { skill: [80, 86], folder: [104, 92], image: [112, 128], web: [118, 112], shell: [98, 94], python: [106, 92], files: [92, 80], mcp: [92, 90], program: [84, 96], memory: [98, 80], phone: [86, 82], model: [102, 108], chats: [98, 88], sandbox: [112, 100], host: [92, 90], rules: [66, 84], agents: [74, 84], env: [92, 78], mode: [80, 72] };
  const ONWALL = ['host', 'rules', 'agents', 'env', 'mode'];
  const denied = new Set();
  /* what stands in the picture: what only this room has, and pale and struck through what is switched off here. Nothing else, so that
     picture and legend say the same. Hidden things keep their place so that nothing jumps when one arrives. */
  const things = (r) => {
    const mark = (i, st) => ({ i, st }), list = r.id === 'hofladen'
      ? [...r.items.filter((i) => i.type === 'agents').map((i) => mark(i, 'own')), ...TALK.map((t, n) => t.item && mark(parseItems(t.item)[0], S.answers[t.id] ? 'own' : S.step === 3 && n === S.talk ? 'ghost' : 'gone')).filter(Boolean)]
      : [...together(r.items.filter((i) => i.own)).map((i) => mark(i, 'own')), ...r.items.filter((i) => i.off).map((i) => mark(i, 'out'))];
    return list.concat({ i: { type: 'program', name: r.ask?.[0] ?? '', own: true }, late: true, st: S.granted[r.id] ? 'own' : S.step === 4 && !denied.has(r.id) ? 'ghost' : 'gone' });
  };
  const bare = (i) => i.name.replace(/^\.\.\//, '');
  const nameOf = (i) => i.n > 1 ? `${i.sub}, ${i.name}` : `${{ skill: 'Skill ', rules: 'Regel ', host: 'Adresse ', program: 'Programm ', mcp: 'MCP-Server ' }[i.type] ?? ''}${bare(i)}`, outDe = (i) => `${bare(i)} aus`;
  /* where everything stands. The emblem has its place; every other thing looks for the spot that costs least: near its side of the
     emblem, nothing hidden by more than a sliver, no edges that just touch, nothing over the name. Same room, same picture. */
  const placed = {};
  const compose = (id, emb, list) => {
    const h = hash(id), n = list.length - 1, d = n && h & 1 ? 1 : -1, /* beside an emblem that stands alone the free side is the left one */ bits = (i, m) => (h >>> i) % m, e = BOX[emb], big = !n ? [270, 210] : n > 7 ? [166, 146] : n > 5 ? [184, 158] : n > 2 ? [196, 172] : [222, 184], es = Math.min(big[0] / e.w, big[1] / e.h), ew = e.w * es, eh = e.h * es;
    const cx = !n ? 292 + bits(4, 32) : W / 2 - d * (n > 4 ? 4 : n > 1 ? 14 + bits(5, 14) : 40 + bits(5, 12)), box = (o) => ({ ...o, x0: o.x - o.w / 2, x1: o.x + o.w / 2, y0: o.floor - o.h, y1: o.floor });
    const E = box({ x: cx, floor: 268, w: id === 'hofladen' ? big[0] : ew, h: id === 'hofladen' ? big[1] : eh, s: es, em: true }), long = id.length > 22, name = { wall: true, x0: 0, x1: long ? 350 : 26 + id.length * (id.length > 17 ? 13.4 : 16.4), y0: 0, y1: long ? 70 : 48 };
    const size = n > 7 ? .8 : n > 5 ? .88 : n > 3 ? .96 : n > 1 ? 1.06 : 1.16, seat = { t: 0, w: 0 };
    const it = list.map((o, k) => {
      const wall = ONWALL.includes(o.i.type), b = BOX[art(o.i)], [mw, mh] = SIZE[o.i.type].map((v, d) => v * (o.i.n > 1 ? [1.32, 1.04][d] : 1)), lab = o.st === 'out' ? 21 : 0, sc = (o.late ? Math.min(1, size) : size) * (lab ? .84 : 1) * (wall && n > 5 ? .92 : 1) * (1 + (bits(k * 3 + 2, 9) - 4) * .012), s = Math.min(mw * sc / b.w, mh * sc / b.h), w = Math.max(b.w * s * (lab ? 1.24 : 1), lab && outDe(o.i).length * 7.1 + 8), hh = b.h * s + lab, j = seat[wall ? 'w' : 't']++, side = (wall ? -d : d) * (j % 2 ? -1 : 1);
      return { wall, late: o.late, lab, w, h: hh, s, side, tx: cx + side * (ew / 2 + w * (j > 1 ? 1.35 : .5) + (wall ? 20 : 2)), ty: wall ? 96 + bits(k * 2 + 5, 4) * 8 + hh / 2 : (j + bits(7, 2)) % 2 ? 292 : 240 + lab };
    });
    const pair = (a, b) => {
      const ox = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), oy = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
      if (a.wall || b.wall) return ox > -10 && oy > -8 ? 40 + (ox + 10) * (oy + 8) / 30 : 0;
      if (oy <= 0 || ox < -12) return 0; if (ox < 5) return 9; const part = ox * oy / Math.min(a.w * a.h, b.w * b.h), free = a.late || b.late ? 0 : .09; return Math.abs(a.y1 - b.y1) < 16 ? 40 + part * 200 : 3 + Math.max(0, part - free) * 320;
    };
    const at = (o, x, floor) => box({ ...o, x, floor }), pos = it.map((o) => at(o, Math.min(W - 16 - o.w / 2, Math.max(16 + o.w / 2, o.tx)), o.ty));
    for (let round = 0; round < 5; round++) it.forEach((o, k) => {
      let best = null; const floors = o.wall ? Array.from({ length: 16 }, (_, i) => 16 + o.h + i * 8).filter((y) => y < HOR - 10) : o.lab ? [234, 240, 246, 262, 270, 278].map((y) => y + o.lab) : [234, 240, 246, 286, 292, 298], rest = pos.filter((_, i) => i !== k && (round || i < k)), left = rest.filter((q) => !q.wall && q.x < cx).length, right = rest.filter((q) => !q.wall && q.x > cx).length;
      for (let x = 16 + o.w / 2; x <= W - 16 - o.w / 2; x += 4) for (const y of floors) { const c = at(o, x, y), cost = pair(c, E) + pair(c, name) + rest.reduce((a, q) => a + pair(c, q), 0) + Math.abs(x - o.tx) / 13 + Math.abs(y - o.ty) / (o.wall ? 11 : 8) + (o.wall ? 0 : Math.max(0, x < cx ? left - right : right - left) * 7); if (!best || cost < best.cost) best = { ...c, cost }; }
      pos[k] = best;
    });
    return { cx, em: E, at: pos };
  };
  const scene = (r) => { const all = things(r), key = `${r.id}/${r.emblem}/${r.items.length ? '' : 'leer'}/${all.map((e) => e.i.type)}`, p = (placed[key] ??= compose(r.id, r.emblem, all)); return { cx: p.cx, em: p.em, list: all.map((e, k) => ({ ...e, ...p.at[k], row: p.at[k].wall ? -1 : p.at[k].floor - p.at[k].lab < 268 ? 0 : 1 })) }; };
  const strike = (b) => { const m = Math.min(b.w, b.h) * .1, d = `d="M${f1(b.x - m)} ${f1(b.y + b.h * .86)}L${f1(b.x + b.w + m)} ${f1(b.y + b.h * .14)}"`; return `<path class="halo" ${d}/><path class="cut" ${d}/>`; };
  const put = (name, p, cls, sw, attr = '', more = '') => { const b = BOX[name]; return `<g transform="translate(${f1(p.x - (b.x + b.w / 2) * p.s)} ${f1(p.floor - (p.lab || 0) - (b.y + b.h) * p.s)}) scale(${Math.round(p.s * 1000) / 1000})"><g class="ob ${cls}" style="--sw:${f1(sw / p.s * 10) / 10}" ${attr}><rect class="hitbox" x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}"/>${svgOf(name)}${more}</g></g>`; };
  const FOOT = { flag: [-.33, .42], umbrella: [.1, .5], kite: [.1, .5], lantern: [0, .8], mic: [0, .8] };
  const shade = (p, n) => { const [o, f] = FOOT[n] ?? [0, 1], w = p.w * f; return `<ellipse class="shade" cx="${f1(p.x + p.w * o + w * .06)}" cy="${f1(p.floor - 1)}" rx="${f1(w * .52)}" ry="${f1(6 + w * .035)}"/>`; };
  /* o.emblem false: nothing picked yet; o.peek: the object of the stamp under the pointer; o.mini: over the file tree */
  const picture = (r, o = {}) => {
    const sc = scene(r), has = o.emblem !== false, m = o.mini ? 1.3 : 1, show = sc.list.filter((p) => p.st !== 'gone'), row = (n) => show.filter((p) => p.row === n), gone = r.missing ? 'ghost' : '';
    const one = (p) => { const out = p.st === 'out'; return (p.wall || out || p.st === 'ghost' ? '' : shade(p, p.i.type)) + put(art(p.i), p, `it sym ${KIND_CLS[p.i.type]} ${p.st} ${p.late ? 'late' : ''} ${p.wall ? '' : 'low5'}`, (p.st === 'ghost' ? 2.6 : out ? 2.2 : p.row ? 2.9 : 2.6) * m, `data-tip="${esc(out ? outDe(p.i) : nameOf(p.i))}${p.st === 'ghost' ? (S.step === 4 ? ', noch nicht erlaubt' : ', nur ein Vorschlag') : ''}" data-key="${p.i.type}:${esc(p.i.name)}"`, out ? strike(BOX[p.i.type]) : '') + (out && !o.mini ? `<text class="outl" x="${f1(p.x)}" y="${f1(p.floor - 4)}">${esc(outDe(p.i))}</text>` : ''); };
    const main = has ? (gone ? '' : shade(sc.em, r.emblem)) + put(r.emblem, sc.em, `em sym ${tone(r)} ${gone}`, gone ? 3 : 4 * (m > 1 ? 1.12 : 1), `data-tip="${gone ? SYMS[r.emblem].de : markDe(r)}"`) : o.peek ? put(o.peek, scene({ ...r, emblem: o.peek }).em, 'em sym ghost peek', 3) : `<ellipse class="free" cx="${f1(sc.cx)}" cy="266" rx="104" ry="13"/>`;
    return `<svg class="scene k ${tone(r)} ${o.mini ? 'mini' : ''}" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMax slice" role="img" aria-label="${esc([has ? (gone ? SYMS[r.emblem].de : markDe(r)) : '', ...show.filter((p) => p.st !== 'ghost').map((p) => (p.st === 'out' ? outDe(p.i) : nameOf(p.i)))].filter(Boolean).join(', ') || 'Noch leer')}"><rect class="wall" width="${W}" height="${H}"/>${has && !gone ? `<g class="gr">${shapeOf(r).svg(W, HOR, sc.cx, 10)}</g>` : ''}<path class="table" d="M0 ${HOR}H${W}V${H}H0z"/><path class="edge" d="M0 ${HOR}H${W}"/>${row(-1).map(one).join('')}${row(0).map(one).join('')}${main}${row(1).map(one).join('')}</svg>${has || o.peek ? '' : `<span class="free4" style="left:${f1(sc.cx + 12)}px">Platz für dein<br>Erkennungsstück</span>`}`;
  };

  /* ---------- the written side ---------- */
  const when = (r) => { const m = r.when.match(/^(.*?),? (\S+)$/); return m ? [m[1], m[2]] : [r.when, '']; };
  const postmark = (r) => { const [a, b] = when(r); return `<svg class="pm" width="92" height="92" viewBox="0 0 92 92" role="img" aria-label="Zuletzt hier: ${r.when}"><g transform="rotate(-8 46 46)"><circle cx="46" cy="46" r="42"/><circle class="fine" cx="46" cy="46" r="38.6"/><path d="M11.5 29.5H80.5M11.5 62.5H80.5"/><path class="fine" d="M24 21V26M32 14V26M39 11V26M46 10V26M53 11V26M60 14V26M68 21V26M24 71V66M32 78V66M39 81V66M46 82V66M53 81V66M60 78V66M68 71V66"/><text x="46" y="${b ? 43.5 : 50}">${a}</text>${b ? `<text x="46" y="57.5">${b}</text>` : ''}</g></svg>`; };
  /* handwriting that is not readable yet: the card is being written */
  const scrawl = (seed, w) => { let x = 2, i = seed, d = ''; while (x < w - 26) { const n = 3 + (i * 7) % 5; d += `M${x} 13`; for (let j = 0; j < n && x < w - 8; j++) { const up = (i * 5 + j * 3) % 4 === 0 ? 11 : 6, st = 6 + (i + j) % 3; d += `q${st * .7} ${-up - 2} ${st * .55} ${-up * .4}t${f1(st * .45)} ${f1(up * .4)}`; x += st; } x += 9; i++; } return `<svg class="scrawl" width="${w}" height="20" viewBox="0 0 ${w} 20" aria-hidden="true"><path d="${d}"/></svg>`; };
  let reply = {}, seen = S.granted, album = false;
  const fresh = () => { if (S.granted !== seen) { seen = S.granted; reply = {}; denied.clear(); } };
  const stOf = (r) => (r.missing ? 'missing' : reply[r.id] ? 'works' : r.state || '');
  const nb = (t) => t.replace(/ (?=\d|€|kg|km)/g, '\u00a0');
  const lastOf = (r) => (reply[r.id] ? 'Snotra rechnet mit deiner Antwort weiter.' : nb(r.last));
  const chip = (r) => { const s = stOf(r); return s === 'works' ? '<span class="chip"><i class="dots"><b></b><b></b><b></b></i>Snotra arbeitet</span>' : s === 'asks' ? '<span class="chip"><i class="qm">?</i>Wartet auf dich</span>' : s === 'missing' ? '<span class="chip none">Ordner fehlt</span>' : ''; };
  const badge = (r) => (stOf(r) === 'works' ? '<i class="bdg dots"><b></b><b></b><b></b></i>' : stOf(r) === 'asks' ? '<i class="bdg">?</i>' : '');
  const mk = (r, px) => `<span class="mk">${stamp(r, { px })}${badge(r)}</span>`;
  const kitDe = (r) => baseOf(r).filter((i) => !i.off).map(nameOf).join(', ');
  /* the same things as in the picture, with their names; what every room has is one quiet line */
  const legend = (r, low) => {
    const own = [...together(ownOf(r).filter((i) => !i.fresh)), ...ownOf(r).filter((i) => i.fresh)], out = itemsOf(r).filter((i) => i.off), key = (i) => `data-hop="${i.type}:${esc(i.name)}"`;
    const li = own.map((i) => `<li ${key(i)}>${icon4(i)}<span>${esc(bare(i))}</span></li>`).join('') + out.map((i) => `<li ${key(i)}><span class="cut5">${sym(i.type, { px: 20, cls: 'base' })}</span><span>${esc(outDe(i))}</span></li>`).join('');
    return `<ul class="lg">${li}${low && li ? '' : `<li class="kit">${li ? 'sonst alles' : 'Alles'} <button data-tip="Überall da: ${esc(kitDe(r))}" aria-description="${esc(kitDe(r))}">wie überall</button></li>`}</ul>`;
  };
  const line = (k, v) => `<div class="al"><small>${k}</small><span>${v}</span></div>`;
  const address = (r) => `<div class="adr">${line(r.missing ? 'lag zuletzt hier' : 'liegt in', esc(r.path))}${r.missing ? '' : line(r.fresh ? 'liegt bereit' : 'war offen', esc(r.file))}${r.changed && !r.missing ? line('hat sich seitdem geändert', esc(r.changed)) : ''}</div>`;
  const place = (r, o = {}) => `<div class="place">${o.empty ? `<span class="slot">${stamp(null, { px: 78, empty: true })}<em>Marke</em></span>` : stamp(r, { px: 78 }) + (o.mark === false ? '' : postmark(r))}</div>${o.empty || r.missing ? '' : `<small class="zn">${markDe(r)}</small>`}`;
  const quote = (r) => (r.q ? `<div class="lq"><small>Deine letzte Frage</small><span>${esc(nb(r.q))}</span></div>` : '');
  const lost = '<div class="acts"><button class="btn p" data-v4lost>Ordner suchen …</button></div>';
  const message = (r) => {
    const s = stOf(r), into = '<button class="btn p" data-go="2">Betreten</button><kbd>Eingabetaste</kbd>';
    if (s === 'missing') return `<p class="msg">Der Ordner ist nicht mehr da.</p><p class="sub">Vielleicht heißt er jetzt anders oder liegt woanders. Was du mit Snotra besprochen hast, ist noch hier.</p>${quote(r)}${lost}`;
    if (s === 'works') return `<p class="now">${chip(r)}</p><p class="msg">${lastOf(r)}</p><div class="ink">${scrawl(3, 236)}${scrawl(8, 262)}</div><div class="acts">${into}</div>`;
    if (s === 'asks') return `<p class="now">${chip(r)}</p><p class="ctx">Du: ${esc(r.q)}</p><p class="msg ask4">${nb(r.a)}</p><button class="ans" data-v4answer><i class="caret"></i><span>Deine Antwort</span></button><div class="acts">${into.replace('btn p', 'btn')}</div>`;
    if (r.fresh) return `${written().length ? `<div class="lines">${written().map(([, t]) => `<p>${t}</p>`).join('')}</div>` : `<p class="msg">Gerade eingerichtet.</p><p class="sub">Hier ist noch nichts passiert. Frag im Chat oder fang mit der ${esc(r.file)} an.</p>`}<div class="acts">${into}</div>`;
    return `<p class="msg">${lastOf(r)}</p>${quote(r)}<div class="acts">${into}</div>`;
  };
  const leaf = (r, inner, o = {}) => `<div class="deck ${o.cls || ''} ${stOf(r)}" data-r="${r.id}"><div class="pic k">${picture(r, o)}<h2 class="${nameCls(r)}">${o.title ?? r.id}</h2></div><div class="back">${inner}</div></div>`;
  const nameCls = (r) => (r.id.length > 22 ? 'long' : r.id.length > 17 ? 'mid4' : '');
  const card = (r) => leaf(r, `<div class="wr">${message(r)}</div><i class="fold"></i><div class="to">${place(r)}${address(r)}</div>${r.missing ? '' : legend(r)}`);
  const blank = () => leaf({ ...ROOM.hofladen, id: 'new', items: [], ask: null, missing: false }, `<div class="wr"><p class="msg">Hier schreibt bald ein neuer Raum.</p><p class="sub">Wähl einen Ordner. Snotra sieht sich darin um und stellt dir höchstens vier Fragen.</p><div class="acts"><button class="btn p" data-go="3">Ordner wählen …</button><kbd>Eingabetaste</kbd></div></div><i class="fold"></i><div class="to">${place(null, { empty: true })}<div class="adr blank"><div class="al"></div><div class="al"></div><div class="al"></div></div></div>`, { emblem: false, cls: 'blank', title: 'Neuer Raum' });
  const deckOf = (id) => (id === 'new' || !room(id) ? blank() : card(room(id)));

  /* ---------- the greeting: the same card, small and low, above the open document ----------
     Nothing has to be clicked away. The document, the files and the chat are there at once; whoever uses them or puts the card
     away finds its picture above the files. */
  const greet = (r) => {
    const s = stOf(r), mark = `<span class="mk5" data-tip="${markDe(r)}">${stamp(r, { px: 48 })}</span>`, news = r.changed && !r.missing ? `<button class="cg" data-go="4"><small>Seitdem geändert</small><span>${esc(r.changed)}</span>${ic('right')}</button>` : '';
    if (s === 'missing') return `<p class="msg">Der Ordner ist nicht mehr da.</p><p class="sub">Vielleicht heißt er jetzt anders oder liegt woanders.</p>${lost}`;
    if (s === 'works') return `<div class="top5"><div><p class="now">${chip(r)}</p><p class="msg">${lastOf(r)}</p><div class="ink">${scrawl(8, 176)}</div></div>${mark}</div>${news}`;
    if (s === 'asks') return `<div class="top5"><div><p class="now">${chip(r)}</p><p class="msg ask4">${nb(r.a)}</p></div>${mark}</div><form class="ans"><input id="v4reply" aria-label="Deine Antwort" placeholder="Deine Antwort" autocomplete="off"><button class="snd" aria-label="Antwort abschicken" title="Antwort abschicken">${ic('up')}</button></form>`;
    if (r.fresh) return `<div class="top5"><div>${written().length ? `<div class="lines">${written().map(([, t]) => `<p>${t}</p>`).join('')}</div>` : `<p class="msg">Gerade eingerichtet.</p><p class="sub">Hier ist noch nichts passiert. Frag im Chat oder fang mit der ${esc(r.file)} an.</p>`}</div>${mark}</div>`;
    return `<div class="top5"><p class="msg">${lastOf(r)}</p>${mark}</div>${r.q ? `<button class="cg q5" data-go="4"><small>Deine letzte Frage, ${esc(r.when)}</small><span>${esc(nb(r.q))}</span>${ic('right')}</button>` : ''}${news}`;
  };
  const note = (r) => `<div class="deck low ${stOf(r)}" data-r="${r.id}"><div class="back"><div class="wr">${greet(r)}</div>${r.missing ? '' : `<div class="ft5">${legend(r, true)}<button class="btn" data-go="4" aria-label="Karte weglegen">Weglegen</button></div>`}</div><div class="pic k">${picture(r, { mini: true })}<h2 class="${nameCls(r)}">${r.id}</h2></div></div>`;

  /* ---------- 1 the list ---------- */
  const mode = () => (allRooms().length <= 6 ? 'big' : S.filter.trim() ? 'rows' : 'groups');
  /* why a room is in the result: the thing itself with its symbol, the found letters marked */
  const low = (t) => String(t).replace(/\u00a0/g, ' ').toLowerCase(), query = () => low(S.filter.trim()), fits = (t) => !!query() && low(t).includes(query());
  const hl = (t) => { const i = fits(t) ? low(t).indexOf(query()) : -1, n = i + query().length; return i < 0 ? esc(t) : `${esc(t.slice(0, i))}<mark>${esc(t.slice(i, n))}</mark>${esc(t.slice(n))}`; };
  const hits = (r) => ownOf(r).filter((i) => fits(i.name) || fits(TYPE_DE[i.type]));
  const found = (r) => {
    const l = hits(r).map((i) => [icon4(i), `${low(i.name).includes(low(TYPE_DE[i.type])) ? '' : `${hl(TYPE_DE[i.type])} `}<b>${hl(bare(i))}</b>`]);
    if (fits(SYMS[r.emblem].de)) l.unshift([emblem(r, { px: 20, tint: 0 }), `<b>${hl(SYMS[r.emblem].de)}</b> ${r.missing ? 'auf der Marke' : shapeOf(r).de}`]);
    if (fits(r.path)) l.push([ic('folder'), `${r.missing ? 'lag' : 'liegt'} in <b>${hl(r.path)}</b>`]);
    if (!l.length && !fits(r.id) && fits(r.last) && (r.missing || !fits(lastOf(r)))) l.push([ic('chat'), hl(r.last)]); /* the row shows another sentence than the one that was found */
    return l.length ? `<span class="fnd">${l.slice(0, 3).map(([s, t]) => `<span>${s}<span>${t}</span></span>`).join('')}${l.length > 3 ? `<span>und ${l.length - 3} weitere</span>` : ''}</span>` : '';
  };
  const say = (r) => `<p class="${stOf(r) && !r.missing ? 'now' : ''}">${r.missing ? `Ordner fehlt. Zuletzt lag er in ${r.path}.` : hl(lastOf(r))}</p>`;
  /* the sentence as a note of a few words. Snotra writes it together with the sentence; where leaving out the beginning is not enough
     it stands here, because a cut end would lose the verb. */
  const NOTE = { 'angebot-rahmenvertrag-energieversorger-sued-2027': 'Tagessätze angepasst', gitarrenkurs: 'Lektion 7, Barrégriffe', 'vereinsheft-herbst': 'Festbericht gekürzt', 'labordaten-q4': 'Drei Messreihen mit Lücken', segelschein: '40 von 72 Fragen sicher', 'logo-entwurf': 'Zwei Entwürfe verworfen', wanderkarte: 'Etappe am Pfänder ergänzt', modellschiff: 'Takelage in sechs Schritten', apfelernte: '184 kg eingetragen', 'sprachkurs-italienisch': 'Unregelmäßige Verben geübt', schachverein: 'Tabelle nach Runde 3', regenwasser: 'Zisterne für 4.000 Liter' };
  const brief = (r) => (r.missing ? 'Ordner fehlt' : NOTE[r.id] ?? cap(r.last.replace(/^(Du hast|Snotra hat) (den |die |das |dem |der )?/, '').replace(/\.$/, '')));
  const row = (r, big) => `<button class="ln ${r.id === S.focus ? 'on' : ''}" data-room="${r.id}">${mk(r, big ? 60 : 46)}<span class="tx"><span class="l1"><h3>${hl(r.id)}</h3><time>${r.when}</time></span>${say(r)}${found(r)}</span></button>`;
  const cell = (r) => `<button class="ln cell ${r.id === S.focus ? 'on' : ''}" data-room="${r.id}">${mk(r, 52)}<span class="tx"><h3>${r.id}</h3>${say(r)}</span></button>`;
  const memo = (r) => `<button class="ln memo ${r.id === S.focus ? 'on' : ''}" data-room="${r.id}">${mk(r, 40)}<span class="tx"><h3>${r.id}</h3><p>${brief(r)}</p></span></button>`;
  const mint = (r) => `<button class="mt ${r.id === S.focus ? 'on' : ''}" data-room="${r.id}">${mk(r, 62)}<span class="n">${r.id}</span>${r.missing ? '<small>Ordner fehlt</small>' : ''}</button>`;
  /* only the older rooms can lie in the album, so the switch stands where they begin */
  const views = () => `<span class="vw" role="group" aria-label="Ältere Räume zeigen als"><button data-v4view="list" aria-pressed="${!album}">Liste</button><button data-v4view="album" aria-pressed="${album}">Album</button></span>`;
  const rooms = () => {
    const g = groups(), m = mode(); let first = m === 'groups';
    if (!g.length) return `<div class="nohit"><p>Kein Raum passt zu „${esc(S.filter.trim())}“.</p><p class="sub">Gesucht wird in Namen, Marken, Ordnern, im letzten Satz und in der Einrichtung.</p><button class="btn" data-v4clear>Suche leeren</button></div>`;
    return g.map(({ title, rooms: rs }) => {
      if (m !== 'groups') return `<section class="${m}"><h4>${title}</h4>${rs.map((r) => row(r, m === 'big')).join('')}</section>`;
      const near = title === 'Jetzt' || title === 'Diese Woche', sw = !near && first; if (sw) first = false;
      return `<section class="${near ? 'cells' : album ? 'mints' : 'memos'}"><div class="gh"><h4>${title}</h4>${sw ? views() : ''}</div><div class="gd">${rs.map(near ? cell : album ? mint : memo).join('')}</div></section>`;
    }).join('');
  };
  const open = () => { fresh(); return `${titlebar()}<div class="lst ${S.count > 5 ? 'many' : allRooms().length > 5 ? 'six' : ''}"><div class="hd"><label class="find">${ic('search')}<input id="find" placeholder="Raum suchen" autocomplete="off" value="${esc(S.filter)}"></label><button class="btn nw ${S.focus === 'new' ? 'on' : ''}" data-room="new">${ic('plus')}Ordner öffnen …</button></div><div class="sc" data-scroll="list">${rooms()}</div></div><div class="desk"></div><div class="spot">${deckOf(S.focus)}</div>`; };

  /* ---------- 2 and 4 inside a room ---------- */
  const rail = () => {
    const nine = flat().slice(0, 9), extra = nine.some((r) => r.id === S.room) ? [] : [room()];
    const b = (r, n) => `<button data-switch="${r.id}" class="${r.id === S.room ? 'on' : ''}" ${r.id === S.room ? 'aria-current="true"' : ''} aria-label="${r.id}${stateDe(r) ? ', ' + stateDe(r) : ''}" data-tip="${r.id}${stOf(r) ? ', ' + (stOf(r) === 'works' ? 'Snotra arbeitet' : stateDe(r)) : ''}" data-side="right"><kbd>${n || ''}</kbd>${mk(r, 42)}</button>`;
    return `<nav class="rail" aria-label="Räume">${nine.map((r, i) => b(r, i + 1)).join('')}${extra.length ? `<hr>${b(extra[0])}` : ''}${flat().length > 9 ? `<button class="more" data-go="1" aria-label="Alle ${flat().length} Räume zeigen">${flat().length - 9 - extra.length} weitere</button>` : ''}</nav>`;
  };
  const bar = () => titlebar(`<button class="all" data-go="1" title="Alle Räume">${ic('left')}Alle Räume</button><span class="nm">${S.room}</span>`);
  const inside = () => { fresh(); const r = room(); return `${bar()}${rail()}<div class="body">${app(r, { bare: 1, mid: `<div class="tray"><i class="felt"></i><div class="spot in">${note(r)}</div></div>${docHTML(r)}`, right: chatHTML(r, reply[r.id] ? `<div class="q">${esc(reply[r.id])}</div>` : '') })}</div>`; };
  /* the name of what is asked for, above or below its thing, where it hides least */
  const pen = document.createElement('canvas').getContext('2d'), wide = (t) => { pen.font = '500 12px Inter'; return pen.measureText(t).width; };
  const lateTag = (r, now) => {
    const sc = scene(r), p = sc.list.at(-1), k = 223 / W; if (p.st === 'gone' || !(p.st === 'ghost' || now)) return '';
    const hw = wide(r.ask[0] + '?') / 2 + 7, w = (q) => ({ x0: (q.x - q.w / 2) * k, x1: (q.x + q.w / 2) * k, y0: (q.floor - q.h) * k, y1: q.floor * k }), others = [w(sc.em), ...sc.list.slice(0, -1).filter((q) => q.st !== 'gone').map(w)], me = w(p); let best = null;
    for (const [top, on] of [[me.y0 - 20, 0], [me.y0 - 17, 12], [me.y0 - 14, 40], [me.y0 - 11, 80], [me.y1 + 2, 0], [me.y1 - 1, 12], [me.y1 - 4, 40]]) for (let x = hw + 3; x <= 220 - hw; x += 2) { if (top < 2 || top > 117 || Math.abs(x - p.x * k) > hw) continue; /* it stays at its own thing */ const cost = others.reduce((a, o) => a + Math.max(0, Math.min(o.x1, x + hw) - Math.max(o.x0, x - hw)) * Math.max(0, Math.min(o.y1, top + 18) - Math.max(o.y0, top)), 0) + Math.abs(x - p.x * k) * 2 + on; if (!best || cost < best.cost) best = { x, top, cost }; }
    return best ? `<span class="tag4 ${p.st}" style="left:${f1(best.x)}px;top:${f1(best.top)}px">${esc(r.ask[0])}${p.st === 'ghost' ? '?' : ''}</span>` : '';
  };
  const head4 = (r) => `<button class="hp k" data-go="2" aria-label="Karte von ${r.id} ansehen" data-tip="Karte ansehen${itemsOf(r).some((i) => i.off) ? `. Hier aus: ${itemsOf(r).filter((i) => i.off).map(nameOf).join(', ')}` : ''}" data-side="right">${picture(r, { mini: true })}${lateTag(r)}</button>${treeHead(r)}`;
  const answer4 = (r) => (denied.has(r.id) && !S.granted[r.id] ? `<div class="ask"><span class="muted">Abgelehnt. Snotra versucht es ohne ${esc(r.ask[0])}.</span></div>` : askCard(r));
  const using = () => { fresh(); const r = room(); return `${bar()}${rail()}<div class="body">${app(r, { bare: 1, left: head4(r) + treeHTML(r) + treeFoot, right: chatHTML(r, (reply[r.id] ? `<div class="q">${esc(reply[r.id])}</div>` : '') + answer4(r)) })}</div>`; };

  /* ---------- 3 setting up: the room writes its first card ---------- */
  const ART = { crate: 'an der Obstkiste', plant: 'an der Pflanze', teapot: 'an der Teekanne', umbrella: 'am Regenschirm', suitcase: 'am Koffer', palette: 'an der Farbpalette' };
  const WRITES = { emblem: () => `Du erkennst mich ${ART[S.answers.emblem]} ${shapeOf(room('hofladen')).de}.`, docx: (y) => (y ? 'Für Word-Dateien habe ich den Skill docx.' : 'Den Skill docx lasse ich weg.'), mode: (y) => (y ? 'Bei jedem Schritt frage ich dich.' : 'Ich frage dich so oft wie überall.'), fotos: (y) => (y ? 'In hofladen-fotos darf ich lesen.' : 'Ich lese nur in diesem Ordner.') };
  const written = () => TALK.slice(0, S.talk).map((t) => [t.id, WRITES[t.id](S.answers[t.id])]).filter((x) => x[1]);
  const setupCard = () => {
    const r = room('hofladen'), done = S.talk >= TALK.length, ls = written();
    return leaf({ ...r }, `<div class="wr"><div class="lines">${ls.map(([id, t]) => `<p data-w="${id}">${t}</p>`).join('')}${done ? '' : `<p class="wait"><i class="caret"></i>${ls.length ? '' : '<span>Hier schreibt gleich dein Raum.</span>'}</p>`}</div></div><i class="fold"></i><div class="to">${place(r, S.answers.emblem ? { mark: done } : { empty: true })}<div class="adr">${line('liegt in', '~/OneDrive')}${line('liegt bereit', 'README.md')}</div></div>${legend(r)}`, { emblem: !!S.answers.emblem, cls: 'make' });
  };
  const picks = (small) => `<div class="picks ${small ? 'small' : ''}" role="group" aria-label="Erkennungsstück">${TALK[0].choices.filter(stillFree).map((c) => { const on = S.answers.emblem === c, r = { ...ROOM.hofladen, emblem: c }; return `<button data-pick="${c}" aria-pressed="${on}" aria-label="${SYMS[c].de}" ${small ? `data-tip="${SYMS[c].de}"` : ''}>${stamp(r, { px: small ? 40 : 104 })}${small ? '' : `<span>${SYMS[c].de}</span>`}</button>`; }).join('')}</div>`;
  /* what the question is about, already in front of the same wall it will stand at */
  const offer = (type) => { const b = BOX[type], wall = ONWALL.includes(type), sc = Math.min(92 / b.w, 88 / b.h), p = { x: 70, floor: wall ? 54 + b.h * sc / 2 : 126, s: sc, w: b.w * sc, h: b.h * sc }; return `<svg class="offer k" width="140" height="146" viewBox="0 0 140 146" aria-hidden="true"><rect class="wall" width="140" height="146"/><path class="table" d="M0 102H140V146H0z"/><path class="edge" d="M0 102H140"/>${wall ? '' : shade(p, type)}${put(type, p, `it sym ${KIND_CLS[type]} own`, 2.9)}</svg>`; };
  const setup = () => {
    fresh(); const done = S.talk >= TALK.length, t = TALK[S.talk];
    const past = TALK.slice(0, S.talk).map((q) => q.choices ? `<div class="dn em"><span><b>${markDe(room('hofladen'))}</b><small>Gibt es nur einmal</small></span>${picks(true)}</div>` : `<button class="dn" role="switch" aria-checked="${!!S.answers[q.id]}" data-toggle="${q.id}">${S.answers[q.id] ? icon4(parseItems(q.item)[0], 32) : sym(parseItems(q.item)[0].type, { px: 32, cls: 'no4' })}<span><b>${q.short}</b><small>${q.why.split(',')[0]}</small></span><em>${S.answers[q.id] ? 'Ja' : 'Nein'}</em><i class="sw"></i></button>`).join('');
    const now = done ? `<div class="qn two" tabindex="-1">${stamp(room('hofladen'), { px: 125 })}<div><small>hofladen</small><p>Die Karte ist fertig. Alles darauf kannst du später ändern.</p><div class="acts"><button class="btn p" data-enter>Einziehen</button></div></div></div>`
      : `<div class="qn ${t.choices ? '' : 'two'}" tabindex="-1">${t.choices ? '' : offer(parseItems(t.item)[0].type)}<div><small>Frage ${S.talk + 1} von ${TALK.length}</small><p>${t.text}</p>${t.choices ? `${picks(false)}<small class="once">Jede Marke gibt es nur einmal. Bei gleichem Gegenstand ist die Form dahinter eine andere.</small>` : `<div class="acts"><button class="btn ${t.suggested ? 'p' : ''}" data-yes="${t.id}">${t.yes}</button><button class="btn" data-no="${t.id}">${t.no}</button></div>${t.suggested ? '' : `<small class="why">${t.why}.</small>`}`}</div></div>`;
    return `${titlebar(`<button class="all" data-go="1" title="Alle Räume">${ic('left')}Alle Räume</button><span class="nm">Neuer Raum</span>`)}<div class="lst talk4"><div class="past">${past}</div>${now}${done ? '' : `<div class="skip"><button class="link" data-enter>Ohne weitere Fragen einziehen</button></div>`}</div><div class="desk"></div><div class="spot">${setupCard()}</div>`;
  };

  /* ---------- motion ----------
     move and fly end in the natural state and let go of the element: hover and focus styles work again afterwards */
  const letGo = (el) => el && el.getAnimations().forEach((a) => { if (!(a instanceof CSSAnimation) && !(a instanceof CSSTransition)) a.cancel(); });
  const move = (el, ...a) => anim(el, ...a).then(() => letGo(el));
  const fly = (el, ...a) => flyFrom(el, ...a).then(() => { letGo(el); el.style.transformOrigin = ''; });
  const rise = (el, delay = 0, ms = 420) => move(el, [{ opacity: 0, transform: 'translateY(9px) scale(.86)' }, { opacity: 1, transform: 'translateY(-1.2px) scale(1.03)', offset: .62 }, { opacity: 1, transform: 'none' }], ms, EASE, delay);
  /* the next card is laid on top of the last one */
  let laid = 0;
  const lay = () => {
    const spot = $('.spot', stage); if (!spot || spot.lastElementChild?.dataset.r === S.focus) return; const old = [...spot.children], quick = performance.now() - laid < 140; laid = performance.now();
    spot.insertAdjacentHTML('beforeend', deckOf(S.focus)); const el = spot.lastElementChild; old.slice(0, -1).forEach((e) => e.remove()); const last = old.at(-1); hideTip();
    if (quick || calm()) { last?.remove(); return; }
    last.inert = true; putDown(el).then(() => last.remove());
  };
  const putDown = (el) => {
    $$('.pic .ob', el).forEach((e, i) => { const p = e.parentNode.previousElementSibling; rise(e, 60 + i * 22, 320); if (p?.classList.contains('shade')) move(p, [{ opacity: 0 }, { opacity: 1 }], 200, 'ease-out', 140 + i * 22); }); move($('.pic', el), [{ transform: 'translate(-26px,14px) rotate(-3.4deg)', opacity: 0 }, { transform: 'rotate(-1.2deg)', opacity: 1 }], 260); return move($('.back', el), [{ transform: 'translate(-14px,20px) rotate(1deg)', opacity: 0 }, { transform: 'none', opacity: 1 }], 280, EASE, 40);
  };
  const thump = (el, delay = 0) => move(el, [{ opacity: 0, transform: 'scale(1.5) rotate(6deg)' }, { opacity: 1, transform: 'scale(.96)', offset: .7 }, { opacity: 1, transform: 'none' }], 300, 'cubic-bezier(.5,0,.3,1)', delay);
  const stampsOf = (l, sel) => { const m = new Map(); $$(sel, l).forEach((b) => { const s = $('.stamp', b); if (!s) return; const q = rect(s); if (q.y > 44 && q.y < 790) m.set(b.dataset.room || b.dataset.switch, q); }); return m; };
  /* what flies away is no longer where it was */
  const taken4 = (l, ids) => $$('[data-room] .mk,[data-switch] .mk', l).forEach((m) => { const b = m.closest('button'); if (ids.has(b.dataset.room || b.dataset.switch)) m.style.visibility = 'hidden'; });
  const landAll = () => $$('.flyer', stage).forEach((e) => e.remove());
  const flySym = async (type, from, to, ms = 700) => { const d = document.createElement('span'); d.className = 'v4 flyer'; /* not a div: the core finds the drawn moment as the last div in the stage */ d.innerHTML = icon4({ type }, 48); d.style.cssText = `position:absolute;left:0;top:0;width:48px;height:48px;z-index:60;pointer-events:none;transform-origin:0 0`; stage.append(d); const at = (q, s = q.h / 40) => ({ x: q.x + q.w / 2 - 24 * s, y: q.y + q.h / 2 - 23 * s, s }), a = at(from), b = at(to); await anim(d, [{ transform: `translate(${a.x}px,${a.y}px) scale(${a.s})`, opacity: 0 }, { opacity: 1, offset: .12 }, { transform: `translate(${(a.x + b.x) / 2}px,${Math.min(a.y, b.y) - 40}px) scale(${(a.s + b.s) / 2 * 1.12}) rotate(-7deg)`, offset: .52 }, { transform: `translate(${b.x}px,${b.y}px) scale(${b.s})`, opacity: 1 }], ms, INOUT); d.remove(); };
  /* Three layers of time, so that nothing flies over words: first the grounds, meanwhile the stamps, and the words when these have
     landed. A pane is never faded as a whole, the stamps in it would fade too. */
  const LAND = 430;
  const floor = (els, ms = 220) => els.forEach((e) => move(e, [{ offset: 0, backgroundColor: 'transparent', borderColor: 'transparent', boxShadow: 'none' }], ms, 'ease-out'));
  const words = (els, delay = LAND, ms = 200) => Promise.all(els.map((e) => move(e, [{ opacity: 0 }, { opacity: 1 }], ms, 'ease-out', delay)));
  const lit = (el, delay = LAND) => move(el, [{ offset: 0, backgroundColor: 'transparent', boxShadow: 'none' }], 160, 'ease-out', delay);
  const gone = (els, ms = 130) => els.forEach((e) => anim(e, [{ opacity: 1 }, { opacity: 0 }], ms, 'ease-out'));
  const land = (l, sel, stamps) => $$(sel, l).forEach((b) => { const q = stamps.get(b.dataset.switch || b.dataset.room), e = $('.mk', b); if (!e) return; const y = rect(e).y; if (y > 790 || y < -40) return; if (q) fly(e, q, LAND + 20); else move(e, [{ opacity: 0 }, { opacity: 1 }], 200, 'ease-out', LAND - 60); });
  /* where the two sides of a card lie, tilted or not */
  const side = (deck, sel) => { const e = $(sel, deck), q = rect(deck); return { x: q.x + e.offsetLeft, y: q.y + e.offsetTop, w: e.offsetWidth, h: e.offsetHeight }; };
  const TILT = 'rotate(-1.2deg)';
  /* the written side of a card, taken out of its layer: for its last moments */
  const leaving = (deck, layer, bare) => { const q = side(deck, '.back'), d = document.createElement('div'), b = $('.back', deck).cloneNode(true); d.className = `off4 ${bare ? 'bare' : ''} ${deck.className}`; d.inert = true; d.style.cssText = `position:absolute;inset:auto;left:${q.x}px;top:${q.y}px;width:${q.w}px;height:${q.h}px;z-index:7`; b.style.cssText = `position:absolute;left:0;top:0;width:${q.w}px;height:${q.h}px;margin:0`; d.append(b); layer.append(d); return d; };
  /* one card changes between large on the desk and low above the document: the picture stays the picture, the written side takes
     its new size empty and is then written again */
  const morph = (a, b, layer, ms = 540) => {
    const pa = side(a, '.pic'), pb = side(b, '.pic'), ba = side(a, '.back'), bb = side(b, '.back'), pic = $('.pic', b), back = $('.back', b), low = b.classList.contains('low'), old = leaving(a, layer, true); back.style.transformOrigin = '0 0';
    move(old, [{ opacity: 1 }, { opacity: 0 }], 110, 'ease-out').then(() => old.remove()); words([...back.children], ms * .48, 200);
    if (!low) move(pic, [{ zIndex: 2 }, { zIndex: 2 }], ms * .8); /* the picture stays on top until the written side has slid out from under it */
    return Promise.all([move(back, [{ transform: `translate(${ba.x - bb.x}px,${ba.y - bb.y}px) scale(${ba.w / bb.w},${ba.h / bb.h})` }, { transform: 'translate(0,0) scale(1,1)' }], ms, INOUT), move(pic, [{ transform: `translate(${pa.x - pb.x}px,${pa.y - pb.y}px) ${TILT} scale(${pa.w / pb.w})` }, { transform: `translate(0,0) ${TILT} scale(1)` }], ms, INOUT)]);
  };
  /* the desk strip above the document opens or closes; the document makes room and never leaves the window */
  const slide = (l, h, open) => { ['.mh', '.doc'].forEach((q) => move($(q, l), [{ transform: `translateY(${open ? -h : h}px)` }, { transform: 'none' }], 460, INOUT)); ['.lh', '.tree'].forEach((q) => move($(q, l), [{ transform: `translateY(${open ? 137 : -137}px)` }, { transform: 'none' }], 460, INOUT)); };

  const enter = async ({ old, next, from, step, append }) => {
    hideTip(); landAll();
    const od = $('.spot > .deck:last-child', old), oldId = od?.dataset.r, same = od && (oldId === S.room || (from === 3 && S.room === 'hofladen')), stamps = from === 1 ? stampsOf(old, '.ln,.mt') : stampsOf(old, '.rail button'), hp = $('.hp', old), hr = hp && rect(hp), rowRect = stamps.get(S.room);
    if (step === 2 && (from === 1 || from === 3) && (same || rowRect)) {
      append(); const deck = $('.spot > .deck', next), a = document.activeElement; if (old.contains(a)) a.blur();
      if (from === 1) { taken4(old, new Set($$('[data-switch]', next).map((b) => b.dataset.switch))); land(next, '[data-switch]', stamps); } else move($('.rail', next), [{ transform: 'translateX(-72px)' }, { transform: 'none' }], 320);
      gone([$('.lst', old)]); floor([...$$('.rail,.left,.right', next)]); move($('.felt', next), [{ opacity: 0 }, { opacity: 1 }], 220, 'ease-out');
      words($$('.rail kbd,.rail .more,.rail hr,.left > *', next)); lit($('.rail .on', next)); words($$('.right > *,.mh,.doc', next), 300, 240);
      if (same) { $('.spot', old).style.visibility = 'hidden'; await morph(od, deck, next); } else { const t = rect(deck); deck.style.transformOrigin = '0 0'; await move(deck, [{ transform: `translate(${rowRect.x - t.x}px,${rowRect.y - t.y}px) scale(${rowRect.w / t.w})`, opacity: .3 }, { opacity: 1, offset: .3 }, { transform: 'none', opacity: 1 }], 540, INOUT); }
      await new Promise((r) => setTimeout(r, calm() ? 0 : 130)); return;
    }
    if (step === 1 && (from === 2 || from === 4) && S.focus === S.room) {
      append(); const deck = $('.spot > .deck', next), sc = $('.sc', next); if (od) od.style.visibility = 'hidden'; if (!sc.scrollTop) sc.style.overflow = 'visible'; /* stamps come from outside the list */
      taken4(old, new Set($$('.ln,.mt', next).map((b) => b.dataset.room))); land(next, '.ln,.mt', stamps); gone($$('.left,.right,.rail,.mid', old), 150);
      floor([$('.lst', next), $('.desk', next)]); const seen = $$('.ln,.mt', next).filter((b) => rect(b).y < 800); words([...$$('.hd', next), ...$$('.sc h4,.sc .vw', next), ...seen.flatMap((b) => $$('.tx,.n,small', b))], LAND - 40); lit($('.sc .on', next));
      if (od) await morph(od, deck, next); else { move($('.back', deck), [{ opacity: 0, transform: 'translateY(30px)' }, { opacity: 1, transform: 'none' }], 360, EASE, 180); await flyPic($('.pic', deck), hr, 540); }
      await new Promise((r) => setTimeout(r, calm() ? 0 : 90)); sc.style.overflow = ''; return;
    }
    if ((step === 3 && from === 1) || (step === 1 && from === 3)) { /* the blank card stays on the desk and gets its first lines, or the other card is laid down */
      append(); const deck = $('.spot > .deck', next); $('.spot', old).style.visibility = 'hidden'; anim($('.lst', old), [{ opacity: 1 }, { opacity: 0 }], 130, 'ease-out'); move($('.lst', next), [{ opacity: 0 }, { opacity: 1 }], 240, 'ease-out', 90); $$('.talk4 .picks button', next).forEach((b, i) => move(b, [{ opacity: 0, transform: 'translateY(14px)' }, { opacity: 1, transform: 'none' }], 340, EASE, 130 + i * 32));
      if (step === 1 || oldId !== 'new') { await putDown(deck); return; }
      words($$('.pic h2,.wr,.adr,.lg', deck), 60, 240); await words([$('.qn', next)], 90, 420); return;
    }
    if (step === 4 && from === 2 && same) {
      append(); const h = $('.hp', next), tray = rect($('.tray', old)).h, p = side(od, '.pic'), felt = document.createElement('i'), mid = $('.mid', next); h.style.zIndex = 9; $('.left', next).style.zIndex = 8; felt.className = 'felt'; felt.style.cssText = `inset:0 0 auto;height:${tray}px`; mid.prepend(felt); mid.classList.add('slides');
      od.style.visibility = 'hidden'; const card = leaving(od, next); move(card, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-34px)' }], 200, 'ease-in').then(() => card.remove()); slide(next, tray, false); move($('.ask,.granted', next), [{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }], 320, EASE, 260);
      await fly(h, { x: p.x + 8, y: p.y + 8, w: p.w - 16, h: p.h - 16 }, 480); felt.remove(); mid.classList.remove('slides'); return;
    }
    if (step === 2 && from === 4 && hr) {
      append(); const deck = $('.spot > .deck', next); slide(next, rect($('.tray', next)).h, true); move($('.back', deck), [{ opacity: 0, transform: 'translateY(-26px)' }, { opacity: 1, transform: 'none' }], 320, EASE, 200); await flyPic($('.pic', deck), hr, 480); return;
    }
    return false;
  };
  /* the framed picture grows out of the small one in the tree header, or out of a stamp */
  const flyPic = (el, f, ms) => { const t = side(el.closest('.deck'), '.pic'), pad = el.clientWidth - $('.scene', el).clientWidth, s = f.w / (t.w - pad); return move(el, [{ transform: `translate(${f.x - t.x - pad / 2 * s}px,${f.y - t.y - pad / 2 * s}px) rotate(0deg) scale(${s})` }, { transform: `translate(0,0) ${TILT} scale(1)` }], ms, INOUT); };

  const seeFocus = (l) => { const sc = $('.sc', l), b = sc && $(`[data-room="${S.focus}"]`, sc); if (!b) return; const q = rect(b), a = rect(sc); if (q.y < a.y || q.y + q.h > a.y + a.h - 6) sc.scrollTop += q.y - a.y - (a.h - q.h) / 2; };
  /* what the search found is marked on the card too */
  const found4 = () => { const d = $('.spot > .deck:last-child', stage), r = d && ROOM[d.dataset.r], h = r ? hits(r) : []; if (d) $$('.lg [data-hop]', d).forEach((li) => li.classList.toggle('hit', h.some((i) => li.dataset.hop.startsWith(i.type + ':') && li.dataset.hop.includes(i.name)))); };
  const mounted = (step, l) => { if (step === 1) { seeFocus(l); found4(); } };
  const update = (what, info) => {
    if (what === 'focus' && S.step === 1) { lay(); found4(); return; }
    if (what === 'list') {
      const l = $('.lst', stage), was = new Map($$('[data-room]', l).map((b) => [b.dataset.room, rect($('.stamp', b) || b)]));
      const sc = $('.sc', l); sc.innerHTML = rooms(); sc.scrollTop = 0; seeFocus(l); $('.nw', l).classList.toggle('on', S.focus === 'new'); if ($('#find').value !== S.filter) $('#find').value = S.filter; hideTip();
      if (!calm()) $$('.sc [data-room]', l).slice(0, 24).forEach((b) => { /* a row that only moves up or down slides with its words; where the layout changes, the stamp goes first */
        const e = $('.mk', b), q = was.get(b.dataset.room), t = rect($('.stamp', b)); if (!q || q.y < 40 || q.y > 900) return move(b, [{ opacity: 0 }, { opacity: 1 }], 220);
        if (Math.abs(q.x - t.x) < 8 && Math.abs(q.w - t.w) < 8) return Math.abs(q.y - t.y) > 1 && move(b, [{ transform: `translateY(${q.y - t.y}px)` }, { transform: 'none' }], 260);
        fly(e, q, 280, INOUT); words($$('.tx,.n,small', b), 200, 160); }); lay(); found4(); return;
    }
    if ((what === 'emblem' || what === 'setup') && S.step === 3) {
      const id = info, em = what === 'emblem', src = em ? $(`[data-pick="${S.answers.emblem}"] .stamp`, stage) : $('.offer .ob', stage), from = src && rect(src), key = !em && $(`.scene [data-key^="${parseItems(TALK.find((t) => t.id === id).item)[0].type}:"]`, stage), had = $$('.back [data-w]', stage).map((e) => e.dataset.w), talk = $$('.dn', stage).length, wasOn = key && !key.classList.contains('ghost'), hadMark = !!$('.pm', stage), at = document.activeElement?.closest('.talk4');
      landAll(); redraw(); hideTip(); if (at && !document.activeElement?.closest('.talk4')) $('.qn', stage)?.focus({ preventScroll: true }); const item = !em && $(`.scene [data-key^="${parseItems(TALK.find((t) => t.id === id).item)[0].type}:"]`, stage);
      if ($$('.dn', stage).length !== talk) { move($('.qn', stage), [{ opacity: 0, transform: 'translateY(16px)' }, { opacity: 1, transform: 'none' }], 380, EASE, 120); move($$('.dn', stage).at(-1), [{ opacity: 0, transform: 'translateY(26px)' }, { opacity: 1, transform: 'none' }], 320); }
      if (em) { const st = $('.back .place .stamp', stage); if (from) flyStick(st, from); $$('.scene .gr', stage).forEach((e) => move(e, [{ opacity: 0 }, { opacity: 1 }], 360, 'ease-out', 160)); rise($('.scene .em', stage), 60, 480); move($('.scene .shade', stage), [{ opacity: 0 }, { opacity: 1 }], 200, 'ease-out', 260); }
      else if (S.answers[id] && item && !wasOn) { const p = item.parentNode.previousElementSibling; if (from) { move(item, [{ opacity: 0 }, { opacity: 0, offset: .99 }, { opacity: 1 }], 600); if (p?.classList.contains('shade')) move(p, [{ opacity: 0 }, { opacity: 1 }], 160, 'ease-out', 560); flySym(parseItems(TALK.find((t) => t.id === id).item)[0].type, from, rect(item), 620).then(() => move(item, [{ transform: 'translateY(-1.5px) scale(1.06)' }, { transform: 'none' }], 200)); } else rise(item); }
      $$('.back [data-w]', stage).forEach((e) => { if (!had.includes(e.dataset.w) || e.dataset.w === id) move(e, [{ clipPath: 'inset(-4px 100% -4px 0)' }, { clipPath: 'inset(-4px 0% -4px 0)' }], 560, 'linear', em ? 620 : 320); });
      if (!hadMark && $('.pm', stage)) thump($('.pm', stage), 820); return;
    }
    if (what === 'grant' && (S.step !== 4 || info !== S.room)) { /* allowed, and gone on while the symbol was still flying: the list and the card take it in when they have come to rest */
      const late = () => (busy ? setTimeout(late, 60) : (S.step < 3 && (S.step === 1 ? S.focus : S.room) === info && redraw())); late(); return;
    }
    if (what === 'grant') { const key = byKey || document.activeElement?.matches('[data-undo]'); byKey = false; redraw(); hideTip(); if (key) $('[data-undo],[data-allow]', stage)?.focus({ preventScroll: true }); const e = $('.scene .late', stage); if (S.granted[S.room]) { move(e, [{ transform: 'translateY(-3px) scale(1.12)' }, { transform: 'translateY(.8px) scale(.98)', offset: .6 }, { transform: 'none' }], 280); move($('.granted', stage), [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], 260); const h = $('.hp', stage); h.insertAdjacentHTML('beforeend', lateTag(room(), true)); const g = $('.tag4', h); setTimeout(() => anim(g, [{ opacity: 1 }, { opacity: 0 }], 400, 'ease-out').then(() => g?.remove()), 2600); } else move($('.ask', stage), [{ opacity: 0 }, { opacity: 1 }], 220); return; }
    if (what === 'room') {
      landAll();
      const q = $(`[data-switch="${S.room}"] .stamp`, stage), f = q && rect(q), was = S.step === 2 && !calm() && $('.spot > .deck:last-child', stage); redraw(); hideTip(); const l = $(':scope > .layer:last-of-type', stage);
      if (was) { was.inert = true; was.style.cssText = 'position:absolute;left:0;top:0;width:100%'; $('.spot', l).prepend(was); anim(was, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-26px)' }], 200, 'ease-in').then(() => was.remove()); }
      words(['.doc', '.mh', '.ch', '.msgs'].map((q) => $(q, l)), 60, 240); words(['.tree', '.lh'].map((q) => $(q, l)), f ? 270 : 60, 200); /* the card grows across the files, so their names come after it */
      if (!f) return; if (S.step === 4) { const h = $('.hp', l); h.style.zIndex = 9; $('.left', l).style.zIndex = 8; fly(h, f, 400); } else { const d = $('.spot > .deck:last-child', l), t = rect(d); d.style.transformOrigin = '0 0'; move(d, [{ transform: `translate(${f.x - t.x}px,${f.y - t.y}px) scale(${f.w / t.w})`, opacity: .4 }, { opacity: 1, offset: .3 }, { transform: 'none', opacity: 1 }], 460, INOUT); } return;
    }
    return false;
  };
  /* a stamp comes over, tilts, and is pressed on */
  const flyStick = (el, f) => { const t = rect(el), s = f.w / t.w; el.style.transformOrigin = '0 0'; el.style.position = 'relative'; el.style.zIndex = 5; return move(el, [{ transform: `translate(${f.x - t.x}px,${f.y - t.y}px) scale(${s})` }, { transform: `translate(${(f.x - t.x) * .4}px,${(f.y - t.y) * .4 - 40}px) scale(1.25) rotate(-9deg)`, offset: .5, easing: 'cubic-bezier(.4,0,.6,1)' }, { transform: 'translate(-6px,-8px) scale(1.16) rotate(-4deg)', offset: .84 }, { transform: 'none' }], 640, INOUT).then(() => el.removeAttribute('style')); };
  let byKey = false;
  const grant = async (r) => { const e = $('.scene .late', stage), a = $('[data-allow]', stage); if (!e || !a || calm()) return; const f = rect(a); hideTip(); byKey = document.activeElement === a; a.closest('.ask').inert = true; await flySym('program', { x: f.x + f.w / 2 - 22, y: f.y - 14, w: 44, h: 44 }, rect(e), 720); };

  /* ---------- one label for symbols without text ---------- */
  const inV4 = (e) => S.v === 'v4' && e.target.closest?.('.layer.v4');
  const hideTip = () => $$('.tip4', stage).forEach((e) => e.remove());
  let still = false; /* after a click the pointer rests on what was redrawn under it */
  const showTip = (e) => {
    if (!inV4(e) || (still && e.type === 'mouseover')) return; const el = e.target.closest('[data-tip]'); if (!el) return hideTip(); const now = $('.tip4', stage); if (now?.dataset.for === el.dataset.tip) return; hideTip(); if (busy) return;
    const d = document.createElement('div'), q = rect(el), l = el.closest('.layer'); d.className = 'tip4'; d.dataset.for = d.textContent = el.dataset.tip; d.setAttribute('role', 'tooltip'); l.append(d); const w = d.offsetWidth, h = d.offsetHeight, side = el.dataset.side === 'right', below = el.dataset.side === 'below';
    d.style.left = Math.max(8, Math.min(1272 - w, side ? q.x + q.w + 8 : q.x + q.w / 2 - w / 2)) + 'px'; d.style.top = (side ? q.y + q.h / 2 - h / 2 : below || q.y - h - 6 < 48 ? q.y + q.h + 6 : q.y - h - 6) + 'px';
  };
  stage.addEventListener('click', () => { still = true; }, true); stage.addEventListener('mousemove', (e) => { if (still) { still = false; showTip(e); } });
  stage.addEventListener('mouseover', showTip); stage.addEventListener('focusin', (e) => e.target.matches?.(':focus-visible') && showTip(e)); stage.addEventListener('focusout', (e) => inV4(e) && hideTip()); stage.addEventListener('mouseleave', hideTip);
  /* a line of the legend makes its thing in the picture hop */
  { let last = null; stage.addEventListener('mouseover', (e) => { if (!inV4(e)) return; const li = e.target.closest('[data-hop]'); if (li === last) return; last = li; const o = li && $$('.scene [data-key]', li.closest('.deck')).find((x) => x.dataset.key === li.dataset.hop); if (o && !busy) move(o, [{ transform: 'none' }, { transform: 'translateY(-4px) scale(1.06) rotate(-3deg)', offset: .4 }, { transform: 'none' }], 380); }); }
  /* pointing at a stamp puts its object on the table, dashed, before anything is decided */
  { let on = ''; const peek = (e) => { if (S.v !== 'v4' || S.step !== 3 || S.talk || busy) { on = ''; return; } const c = e.target.closest?.('.picks [data-pick]')?.dataset.pick ?? ''; if (c === on) return; on = c; const pic = $('.spot .pic', stage), title = $('h2', pic); $$(':scope > :not(h2)', pic).forEach((x) => x.remove()); title.insertAdjacentHTML('beforebegin', picture(room('hofladen'), { emblem: false, peek: c })); if (c) rise($('.peek', pic), 0, 260); };
    stage.addEventListener('mouseover', peek); stage.addEventListener('focusin', peek); stage.addEventListener('mouseleave', peek); }
  /* on the way from a row to its card the pointer crosses other rows: moving right does not change the card */
  { let px = 0, py = 0, tm = 0, last = null; stage.addEventListener('mousemove', (e) => { last = { dx: e.clientX - px, dy: e.clientY - py, x: e.clientX, y: e.clientY }; px = e.clientX; py = e.clientY; }, true);
    stage.addEventListener('mouseover', (e) => { if (S.v !== 'v4' || S.step !== 1 || !last || !e.isTrusted) return; const b = e.target.closest?.('.lst [data-room]'); clearTimeout(tm); if (!b || b.dataset.room === S.focus || b.classList.contains('mt')) return; if (last.dx > 3 && last.dx > Math.abs(last.dy) * .8) { e.stopImmediatePropagation(); tm = setTimeout(() => { if (S.step === 1 && !busy && document.elementFromPoint(px, py)?.closest('[data-room]') === b) focusRoom(b.dataset.room); }, 160); } }, true); }

  /* ---------- the few actions the core does not know ---------- */
  stage.addEventListener('click', (e) => {
    if (!inV4(e)) return; const c = (s) => e.target.closest(s); let x;
    if (c('[data-v4answer]')) { e.stopPropagation(); return go(2, { room: S.focus }).then(() => $('#v4reply', stage)?.focus()); }
    if (S.step === 2 && !busy && c('.doc,.right,.tree')) return go(4); /* whoever goes on working does not have to put the card away first */
    if ((x = c('[data-v4view]'))) { album = x.dataset.v4view === 'album'; changed('list'); return $(`[data-v4view="${x.dataset.v4view}"]`, stage)?.focus(); }
    if (c('[data-v4clear]')) { S.filter = ''; S.focus = flat()[0].id; changed('list'); return $('#find', stage)?.focus(); }
    if ((x = c('[data-v4lost]'))) { x.parentNode.innerHTML = '<span class="sub" role="status">Hier öffnet sich die Ordnerauswahl.</span>'; return; }
    if (c('[data-deny]')) { denied.add(S.room); const g = $('.scene .late', stage); $('.tag4', stage)?.remove(); if (g) anim(g, [{ opacity: 1 }, { opacity: 0 }], 240).then(() => g.parentNode.remove()); }
  }, true); /* before the core, which replaces the clicked card */
  stage.addEventListener('submit', (e) => { if (!inV4(e)) return; e.preventDefault(); const v = $('#v4reply', stage)?.value.trim(); if (!v) return $('#v4reply', stage)?.focus(); reply[S.room] = v; go(4); });

  VARIANT({
    id: 'v4', name: 'Postkarten',
    caps: {
      1: 'Jeder Raum schreibt dir eine Karte, seine Marke gibt es kein zweites Mal, und im Bild steht, was hier anders ist als überall. In „Farbig“ zeigt die Farbe die Art: Fakten blau, Regeln pink, Abläufe (Skills) ocker. Tipp „foto“, und jede Zeile sagt, warum sie gefunden wurde.',
      2: 'Die Karte bleibt klein über dem Dokument stehen, bis du ins Dokument oder in den Chat klickst. Links warten die anderen Räume, mit ⌘ und Ziffer wechselst du.',
      3: 'Such eine Marke aus und beantworte drei Fragen, der Raum schreibt daraus seine erste Karte. Worum es gerade geht, steht gestrichelt im Bild; mit einem Ja bleibt es stehen.',
      4: 'Das Bild des Raums steht über den Dateien, ein Klick holt die Karte zurück. Gestrichelt ist, worum Snotra gerade bittet: Klick auf „Erlauben“ und schau auf das Bild.',
    },
    views: { 1: open, 2: inside, 3: setup, 4: using },
    enter, mounted, update, grant,
  });
}
