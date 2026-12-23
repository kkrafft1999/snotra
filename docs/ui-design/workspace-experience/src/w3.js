/* Way 3 "Nebenbei": it comes to you. There is no setup surface. You write what you want; if something for it is off here, Snotra offers
   exactly that, before it answers. Every change becomes a sentence in the Raumbuch, tidying up means answering prepared proposals, and
   whoever asks "Was gibt es hier alles?" gets the complete view: the kinds of docs/architecture/agent-text-sources.svg.
   Rail, chat, tags, symbols and the system's question are the shared ones (setup-shared.js). The conversation is rs().talk.said: my own
   entries stand between the shared ones, { k } says what they are, `a` draws them. */
{
  /* ================= state of this way; the model itself lives in M ================= */
  let W;
  const fresh = () => { if (!W || W.m !== M) W = { m: M, seen: {}, nein: {}, kept: {}, tidied: {}, book: {}, todo: {}, page: '', kind: '', rows: null, session: {}, older: false, away: '', signs: false, hint: false, setup: 'open', begin: null, modeNo: false, turn: 0, mark: 0 }; return W; };
  const said = () => rs().talk.said, begun = () => said().some((x) => x.q);
  const own = (x) => (x.k ? Object.defineProperty(x, 'a', { get: () => item(x), configurable: true }) : x);
  const put = (...l) => { said().push(...l.map(own)); W.down = true; };
  const pull = (keep) => { const l = said(), n = l.length; rs().talk.said = l.filter(keep); W.seen[T.room] = Math.max(0, (W.seen[T.room] ?? n) - (n - rs().talk.said.length)); };
  const isNew = () => T.room === 'hofladen' && !M.hofladen.done;
  /* the server has a line of its own only where Snotra uses it */
  const USES = ['kundenportal'], SID = SERVER.id, MODE = 'mode:Immer fragen', MEM = 'memory:Gedächtnis dieses Raums';

  /* ================= words ================= */
  const list = (a) => a.join(', ').replace(/, ([^,]*)$/, ' und $1');
  const short = (s, n = 46) => (s.length > n ? s.slice(0, n - 2).replace(/\s+\S*$/, '') + ' …' : s);
  /* three folders side by side would all say "Nebenan lesen" */
  const eff = (t) => (t.effect === 'Nebenan lesen' ? `Ordner ${plainName(t)} lesen` : t.effect), alias = (t) => (t.effect === 'Nebenan lesen' ? 'Liegt nebenan' : called(t));
  const nm = (id) => esc(plainName(find1(id))), low = (s) => s.charAt(0).toLowerCase() + s.slice(1);
  const quote = (t) => (t ? `Du hattest geschrieben: „${esc(short(t))}“` : '');
  /* "9 Skills, 6 Regeln und 12 Fakten"; the memory is counted by what is in it, as above the file tree */
  const each = (l) => { const by = new Map(); l.forEach((t) => by.set(t.type, [...(by.get(t.type) || []), t])); return [...by.values()].map((x) => { if (x.length === 1 && !['memory', 'agents'].includes(x[0].type)) return x[0].type === 'folder' ? `Ordner ${plainName(x[0])}` : called(x[0]); if (x[0].type !== 'memory') return amounts(x).replace(/(\d) /, '$1\u00a0'); const n = x.reduce((a, t) => a + (t.count || 0), 0); return n ? `${n}\u00a0${n === 1 ? 'Fakt' : 'Fakten'}` : x[0].name; }); };
  const count = (n) => (n === 1 ? 'einen Eintrag' : `${n} Einträge`);
  const WR = list(SERVER.onNames.slice(-SERVER.on.w));
  const srvLine = (v, again) => ({ read: '<b>Jira und Confluence</b> lese ich hier nur noch.', off: '<b>Jira und Confluence</b> ist hier aus.', all: `<b>Jira und Confluence</b> gilt hier ${again ? 'wieder ' : ''}wie überall.` })[v];
  const noteOf = () => (T.room === 'kundenportal' ? '„Rechnungsliste ist fertig, Merge Request folgt.“' : '„Ist erledigt, die Einzelheiten liegen im Ordner.“');

  /* ================= what Snotra says around a thing =================
     lead before the offer · done with it · no without it · meant if the offer was wrong · ask: what the skill needs, asked in the chat when
     it is needed, never before · file: it changes a file · over: what it is about */
  const needs = (skill, prog, host) => ({ ids: [`program:${prog}`, `host:${host}`], text: `Der Skill ${skill} braucht dafür das Programm ${prog} und die Adresse ${host}.` });
  const SAY = {
    'skill:kalender': (s) => (/\btrag|eintrag|verschieb|leg .*termin/.test(s) ? { lead: 'Dafür brauche ich deinen Kalender.', shared: true, done: CAL.done, no: 'Ohne Kalender kann ich nichts eintragen. Den Termin nennst du dir am besten selbst: <b>7. Januar, 10 Uhr</b>.', over: 'Termine' }
      : { lead: 'Dafür muss ich in deinen Kalender sehen.', ask: { ...needs('kalender', 'kalender-cli', 'kalender.example.com'), title: 'Darf Snotra in deinen Kalender sehen?', no: 'Gut, ich sehe nicht nach.' }, done: { t: 'Kalender gelesen', a: 'Morgen, am 23. Dezember, stehen drei Termine an:<ul><li>9:30 Abstimmung zur Rechnungsliste</li><li>11:00 Telefonat mit Kai</li><li>14:00 Jahresabschluss</li></ul>Ab 15 Uhr bist du frei.' }, no: 'Ohne Kalender kenne ich nur diesen Ordner. Für morgen steht darin nichts.', over: 'Termine' }),
    'skill:mail': (s) => (/geantwortet|hat .*(geschrieben|gemailt|gemeldet)|\b(such|find|lies|zeig|gibt|welche|neue)/.test(s)
      ? { lead: 'Dafür muss ich in dein Postfach sehen.', ask: { ...needs('mail', 'mail-cli', 'mail.example.com'), title: 'Darf Snotra in dein Postfach sehen?', no: 'Gut, ich sehe nicht nach.' }, done: { t: 'Postfach durchsucht', a: 'Eine Mail passt, von gestern, 16:20 Uhr. Anna schreibt: Sie prüft den Merge Request und will ihn am <b>7. Januar</b> mit dir durchgehen.' }, no: 'Ohne dein Postfach kann ich das nicht sehen.', meant: ['skill:teams', 'skill:kalender'], over: 'Mails' }
      : { lead: 'Dafür brauche ich dein Postfach.', ask: { ...needs('mail', 'mail-cli', 'mail.example.com'), title: 'Darf Snotra einen Entwurf in dein Postfach legen?', no: 'Gut, ich lege nichts ab.' }, done: { t: 'Entwurf abgelegt', a: 'Der Entwurf liegt in deinem Postfach. Verschicken musst du ihn selbst, so steht es in der Regel <b>mails-als-entwurf</b>.' }, no: 'Dann hier zum Einfügen: „Hallo Anna, die Rechnungsliste ist fertig. Magst du sie prüfen?“', meant: ['skill:teams', 'skill:docx'], over: 'Mails' }),
    'skill:teams': { lead: 'Dafür muss ich deine Teams-Nachrichten lesen.', ask: { ...needs('teams', 'teams-cli', 'teams.example.com'), title: 'Darf Snotra deine Teams-Nachrichten lesen?', no: 'Gut, ich lese dort nichts.' }, done: { t: 'Teams-Nachrichten gelesen', a: 'Gestern ging es um den Umzug des Testservers. Ihr habt euch auf den <b>11. Januar</b> geeinigt.' }, no: 'Ohne deine Teams-Nachrichten weiß ich das nicht.', meant: ['skill:mail', 'skill:protokoll'], over: 'Teams' },
    'skill:protokoll': { lead: 'Daraus kann ich ein Protokoll machen.', done: { a: 'Dafür brauche ich die Mitschrift. In diesem Ordner liegt keine von gestern, zieh sie einfach hier herein.' }, no: 'In diesem Ordner finde ich keine Mitschrift von gestern.', meant: ['skill:teams', 'skill:kalender'], over: 'Protokolle' },
    'skill:docx': () => ({ lead: 'Dafür müsste ich Word-Dateien schreiben können.', file: { name: T.room === 'hofladen' ? 'aushaenge/aushang-samstag.docx' : 'aushang-samstag.docx', isNew: true, what: 'Eine Seite: Äpfel, Lauch, frisches Brot, geöffnet bis 13 Uhr.' }, done: { t: 'aushang-samstag.docx angelegt', a: `Der Aushang für Samstag ist fertig${T.room === 'hofladen' ? ' und liegt in <code>aushaenge</code>' : ''}.` }, no: 'Dann hier als Text: „Samstag frisch vom Hof: Äpfel, Lauch und Brot. Geöffnet bis 13 Uhr.“', meant: ['skill:pptx', 'skill:md-zu-pdf'], over: 'Word-Dateien' }),
    'skill:pptx': { lead: 'Dafür müsste ich Folien bauen können.', file: { name: 'folien.pptx', isNew: true, what: 'Acht Folien nach deiner Gliederung.' }, done: { t: 'folien.pptx angelegt', a: 'Acht Folien sind fertig, mit deiner Gliederung als Notizen.' }, no: 'Dann bekommst du die Gliederung hier als Text.', meant: ['skill:infografik', 'skill:docx'], over: 'Folien' },
    'skill:xlsx': (s) => (/\btrag|\bander|aktualisier|erhoh|\bsetz/.test(s) ? { file: { name: 'preisliste.xlsx', what: 'Drei Preise ändern sich: Äpfel, Eier und Butter.' }, done: { t: 'preisliste.xlsx geändert', a: 'Die drei Preise stehen in der Liste, mit Einheit.' }, no: 'Gut, die Liste bleibt, wie sie ist.' }
      : /vorwoche|vergleich/.test(s) ? { done: { t: 'preisliste.xlsx gelesen', a: 'Zwölf Preise sind gleich geblieben. Drei sind gestiegen: Äpfel, Eier und Butter.' } } : { done: { t: 'Tabelle nachgerechnet', a: 'In drei Zeilen passt die Summe nicht: 14, 27 und 31. Geändert habe ich nichts.' } }),
    'folder:../hofladen-fotos': { lead: 'Die Fotos liegen nebenan, außerhalb dieses Raums.', done: { t: 'hofladen-fotos durchgesehen', a: 'Darin liegen 48 Fotos, die neuesten sind vom Samstagsmarkt.' }, no: 'Dann kenne ich nur, was in diesem Raum liegt. Fotos sind nicht dabei.', over: 'die Fotos' },
    'skill:aufgaben': { done: { t: 'Aufgabe angelegt', a: 'Steht auf deiner Liste. Soll sie bis zu einem bestimmten Tag fertig sein?' } },
    'skill:pdf': { file: { name: 'README.pdf', isNew: true, what: 'Aus README.md, zwei Seiten.' }, done: { t: 'README.pdf angelegt', a: 'Das PDF liegt neben der Vorlage.' }, no: 'Gut, ich lege nichts an.' },
    'web:Websuche': (s, raw) => ({ lead: 'Dafür müsste ich ins Internet.', ask: { ids: [], title: 'Darf Snotra im Internet suchen?', text: `Die Suche nach „${short(raw.replace(/^.*?\b(nach|über)\s+/i, '').replace(/[.?!]+$/, ''), 60)}“ geht an den Suchdienst.`, no: 'Gut, ich suche nicht.' }, done: { t: '3 Seiten gelesen', a: /wetter/.test(s) ? 'Morgen 4 Grad, ab Mittag Regen.' : /schrift/.test(s) ? 'Drei Quellen sagen dasselbe: Eine Schrift darf nur ins PDF, wenn ihre Lizenz das Einbetten erlaubt.' : 'Drei Quellen passen. Zwei sagen dasselbe, die dritte ist von 2021 und überholt.' }, no: 'Dann antworte ich aus dem, was ich weiß und was hier liegt. Es kann veraltet sein.', over: 'das Internet' }),
    'web:Seiten abrufen': (s, raw) => ({ lead: 'Dafür müsste ich die Seite abrufen.', ask: { ids: [], title: 'Darf Snotra diese Seite abrufen?', text: (raw.match(/(https?:|www\.)\S+/) || ['Die Adresse, die du nennst.'])[0], no: 'Gut, ich rufe nichts ab.' }, done: { t: '1 Seite gelesen', a: 'Die Seite nennt drei Fristen. Die nächste ist der 31. Januar.' }, no: 'Dann kopier mir den Text der Seite hier herein.', over: 'Webseiten' }),
    'image:Bilder erzeugen': { lead: 'Dafür müsste ich ein Bild malen.', ask: { ids: [], title: 'Darf Snotra das Bild malen?', text: 'Die Beschreibung geht an den Bilddienst, das Bild liegt danach als Datei in diesem Ordner.', no: 'Gut, ich male nichts.' }, done: { t: 'Bild gemalt', a: 'Ein erster Entwurf ist fertig. Heller, dunkler, anderer Ausschnitt?' }, no: 'Dann beschreibe ich dir das Bild in Worten.', meant: ['skill:infografik', 'skill:illustration'], over: 'Bilder' },
    'chats:Chats anderer Räume': { lead: 'Dafür müsste ich in anderen Räumen nachlesen.', done: { t: '2 Chats aus gartenplaner gelesen', a: 'Zuletzt ging es dort um Beet 3: zwei Reihen Mangold, dazu Buschbohnen ab dem 10. Juni.' }, no: 'Dann weiß ich nur, was wir in diesem Raum besprochen haben.', over: 'andere Räume' },
    'chats:Chats dieses Raums': () => ({ lead: 'Dafür müsste ich in den Chats dieses Raums nachlesen.', done: { t: '3 frühere Chats gelesen', a: { kundenportal: 'Zuletzt ging es um die Rechnungsliste: erst um den Filter, dann um den Export als PDF.', gartenplaner: 'Zuletzt ging es um Beet 3 und die Fruchtfolge für Beet 1.', 'steuer-2026': 'Zuletzt ging es um die Belege für Oktober. Die Spendenquittung fehlte da schon.', segelschein: 'Zuletzt haben wir die Lichterführung geübt.' }[T.room] || 'Wir haben hier noch nichts besprochen.' }, no: 'Dann weiß ich nur, was in diesem Chat steht.', over: 'frühere Chats' }),
  };
  const sayOf = (id, text = '') => { const t = find1(id), s = SAY[id], x = typeof s === 'function' ? s(norm(text), text) : s; return { lead: 'Dafür gibt es hier etwas, das noch aus ist.', done: { a: `Dafür ist etwas da: <b>${esc(t.effect)}</b>, ${esc(called(t))}. Was dabei herauskommt, zeigt dieses Mockup nicht.` }, no: 'Dann versuche ich es mit dem, was hier an ist.', over: `„${plainName(t)}“`, ...x }; };
  /* what the folder itself answers: nothing has to be switched on for it */
  const ABOUT = { kundenportal: 'Das Kundenportal ist die Oberfläche für Verträge, Rechnungen und Meldungen. Die Rechnungsliste ist fertig, der Export als PDF wartet auf die Schriften aus dem Styleguide.', gartenplaner: 'Hier planst du, was wann in welches Beet kommt. Beet 3 steht für den Sommer, die Fruchtfolge für Beet 1 fehlt noch.', 'steuer-2026': 'Hier liegt alles für die Steuererklärung 2026, nach Monaten. Fertig sind die Belege bis Oktober und die Fahrten bis November.', segelschein: 'Hier lernst du für den Segelschein. 40 von 72 Fragen beantwortest du schon sicher.', hofladen: 'Hier liegen Preise, Lieferanten und Aushänge für den Laden. Preise stehen immer mit Einheit, ein Aushang passt auf eine Seite.' };

  /* ================= understanding a message =================
     In the app the model does this. Here it is a list of cases, and what is not on it gets an honest answer instead of a guess.
     Only nouns lead to an offer: "Prüf …" or "Erklär …" alone say nothing about what is needed. */
  const WORK = [[/besprochen|mitschrift|protokoll/, 'skill:protokoll'], [/\bteams\b/, 'skill:teams'], [/e-?mail|\bmails?\b|postfach|posteingang|geantwortet|gemailt|\bantworte\b/, 'skill:mail'],
    [/steht .*\ban\b|termin|kalender|verabredet|\bhab(e)? ich\b.*\bzeit\b|\bfreie? zeit/, 'skill:kalender'], [/https?:|www\.|webseite/, 'web:Seiten abrufen'], [/internet|google|im netz\b|online/, 'web:Websuche'],
    [/wetter\b|was kostet|\baktuell/, 'web:Websuche'], [/ubersetz/, 'skill:uebersetzung'], [/aushang|\bword\b|\bbrief\b/, 'skill:docx'], [/\bfolien?\b|prasentation|powerpoint/, 'skill:pptx'], [/preis|tabelle|excel|\brechne\b/, 'skill:xlsx'], [/\bmal(e|st)?\b.*\b(ein|das|mir)\b|\bbild(er)?\b/, 'image:Bilder erzeugen'],
    [/erinner(e)? mich|\baufgabe|\bto-?do/, 'skill:aufgaben'], [/\bals pdf\b|\bein pdf\b/, 'skill:pdf'], [/letzte woche|letztes mal|neulich|fruher(e)? (chat|besproch|gesprach)/, 'chats:Chats dieses Raums']];
  SAY['host:wetter.example.com'] = { done: { t: 'wetter.example.com erreicht', a: 'Morgen 4 Grad, ab Mittag Regen. Zum Gießen musst du nicht hinaus.' } };
  const VAGUE = new Set('projekt code seite seiten datei dateien liste text texte name ort zeit frage kunde kunden sache raum ordner idee punkt teil art hilfe woche monat jahr fehler'.split(' '));
  const stem = (w) => w.replace(/(en|er|es|em|e|n|s)$/, ''), nouns = (s) => s.split(/[^\wäöüÄÖÜß-]+/).filter((w) => /^[A-ZÄÖÜ]/.test(w)).map(norm);
  const byNoun = (text) => {
    const w = nouns(text.trim().replace(/^\S+/, '')).filter((x) => x.length > 3 && !VAGUE.has(x)), same = (l, x) => l.some((y) => y.length > 3 && stem(y) === stem(x)); if (!w.length) return [];
    return known().filter((t) => ['skill', 'program', 'image', 'web', 'mcp', 'chats'].includes(t.type)).map((t) => { const name = bits(t.name), eff = nouns(t.effect), ws = bits(t.words); return { id: t.id, s: w.reduce((a, x) => a + (same(name, x) ? 9 : same(eff, x) ? 6 : same(ws, x) ? 4 : 0), 0) + (isOn(t.id) ? 1.5 : 0) }; }).filter((x) => x.s >= 4).sort((a, b) => b.s - a.s);
  };
  const FILLER = /\b(schalte?|mache?|stelle?|hole?|leg|brauche?|ich|bitte|mal|hier|doch|wieder|dazu|ein|an|aus|ab|die|den|das|der|fur|in|diesem|diesen|raum|noch|auch|jetzt)\b/g;
  /* → { set } a change you ask for · { all } or { kind } what is there · { need: id } work · … · {} not prepared */
  const read = (text) => {
    const s = norm(text).trim(), has = (re) => re.test(s), n = s.split(/\s+/).length, jira = has(/\b(jira|confluence|wiki|ticket)/), r = theRoom();
    if (r.q && s === norm(r.q)) return { again: true };
    if (has(/^(hallo|hi|hey|moin|guten (morgen|tag|abend))\b/) && n < 4) return { chat: 'Hallo. Was hast du vor?' }; if (has(/^(danke|super|prima|perfekt)\b/) && n < 3) return { chat: 'Gern.' };
    if (jira && (has(/\b(nur|bloss)\b/) && has(/\b(lies|lese|lesen|les)\b/) || has(/\bnichts (mehr )?(schreib|ander)/))) return { set: 'read' };
    if (jira && has(/\b(schalt|mach|stell)/) && has(/\b(aus|ab)\b/)) return { set: 'off' }; if (jira && has(/uberall|wieder/)) return { set: 'all' };
    if (has(/^(bitte )?frag/) && has(/\b(nicht|seltener|weniger)\b/) || has(/\b(keine|weniger)\b.*\b(ruck)?fragen\b/)) return { set: 'loose' };
    if (has(/^(bitte )?frag/) && has(/\b(immer|jedes|jeder|vorher)\b/)) return { set: 'strict' };
    const m = text.match(/^\s*(?:bitte\s+)?merk(?:e)?\s+dir\b[\s,:]*(.*)$/i); if (m && m[1]) return { fact: text.trim() };
    if (has(/^(hilfe|help)\b|wie (geht|funktioniert) das|kannst du mir helfen/)) return { help: true };
    /* what is there: all of it, or one kind */
    if (has(/\bgemerkt\b|was weisst du/)) return { kind: 'memory' };
    if (has(/\b(was|wobei|wofur) (alles )?(kannst|konntest|kann|hast) (du|ich)\b(?!.*\b(gesagt|gemacht|geschrieben)\b)|was (gibt|ist|liegt|steht) .*\b(hier|raum|bereit)\b.*\balles\b|was gibt es( hier| in diesem raum)?\W*$|alles (an)?(zeigen|sehen)|zeig .*\balles\b|\bwas geht hier|worauf hast du zugriff|was siehst du/) && !has(/\ban\b.*(morgen|heute)/)) return { all: true };
    if (has(/^(was|welche[rs]?|wie viele|zeig|zeige|liste?|gibt|habe?|hast)\b/)) { const kw = wordsOf(text).map(kindWord).find(Boolean); if (kw && !has(/\b(such|find|schreib|mach)/)) return { kind: kindOf(kw.type).id }; }
    if (has(/^(warum|wieso|weshalb)\b/)) { const h = wordsOf(text).slice(1).filter((x) => x.length > 3).flatMap((x) => search(x).hits).find((x) => x.st === 'offhere' && x.t.id !== SID); return h ? { why: h.t.id } : { tell: true }; }
    if (has(/\banders\b.*\b(hier|raum|uberall)\b|\b(hier|raum)\b.*\banders\b|raumbuch/)) return { tell: true };
    if (has(/^(bitte )?raum\b.*\bauf\b|\baufraumen\b|\bwegraumen\b/)) return { tidy: true };
    if (has(/\b(schalt|mach|stell)\w*\b.*\b(ein|an|aus|ab)\s*[.!]?$/) || has(/\bhol\w*\b.*\bdazu\b/) || (has(/\bbrauch/) && has(/\bhier\b/))) { const x = search(s.replace(FILLER, ' ')), off = has(/\b(aus|ab)\s*[.!]?$/); if (x.hits[0] && !x.kind) return { set: off ? 'thingoff' : 'thingon', id: x.hits[0].t.id }; if (x.kind) return { kind: x.kind.id }; return { none: s.replace(FILLER, ' ').trim() }; }
    if (n < 3 && !has(/https?:|www\./)) { const w = search(text); if (w.kind) return { kind: w.kind.id }; return { word: text.trim().replace(/[?!.]+$/, ''), hits: w.hits }; }
    /* work */
    if (T.room === 'hofladen' && has(/\bfotos?\b/)) return { need: 'folder:../hofladen-fotos' };
    if (jira && has(/schreib|trag|kommentier|ander|leg |aktualisier/)) return { write: true };
    if (has(new RegExp(`\\b(${roomIds().filter((x) => x !== T.room).join('|')}|anderen raum(en)?)\\b`))) return { need: 'chats:Chats anderer Räume' };
    const h = s.match(/\b[a-z0-9-]+(\.[a-z0-9-]+)*\.(com|de|org|net)\b/); if (h && !has(/https?:|www\./)) return { host: h[0] };
    if (has(/^(schreib|erstell|mach|leg|stell)\w*\b.*\brechnung(en)?\b/)) return { none: 'Rechnungen' };
    if (has(/wetter\b/) && find1('host:wetter.example.com') && isOn('host:wetter.example.com')) return { need: 'host:wetter.example.com' };
    if (has(/\bteams\b/) && has(/\b(schick|schreib|antwort)/)) return { chat: 'In Teams kann ich nur lesen, nicht schreiben. Ich mache dir gern den Text, einfügen musst du ihn selbst.' };
    const w = WORK.find(([re, id]) => has(re) && find1(id)); if (w) return { need: w[1] };
    if (/^\s*(schreibe?|antworte|frage?)\s+(an\s+)?[A-ZÄÖÜ][a-zäöüß]+\b(\s*,|\s+(dass|ob|eine|kurz|bitte)\b)/i.test(text) && /^\s*\S+\s+(an\s+)?[A-ZÄÖÜ]/.test(text)) return { need: 'skill:mail' };
    if (has(/rechtschreib|tippfehler/)) return { spell: true }; if (has(/\b(erklar|worum geht|fass|zusammenfass|was macht|uberblick)/)) return { about: true }; if (T.room === 'kundenportal' && has(/\btests?\b/) && has(/\b(mach|lauf|lass|fuhr|start|prob)/)) return { tests: true };
    const l = byNoun(text); if (l.length > 1 && l[0].s - l[1].s < 1 && !isOn(l[0].id)) return { choose: l.slice(0, 3).map((x) => x.id) }; return l.length ? { need: l[0].id } : {};
  };

  /* ================= the conversation ================= */
  /* an answer that is still being written: it waits for you when you look into another room meanwhile */
  const wait = (ms, fn) => { const t = ++W.turn, r = T.room, m = M; W.todo[r] = { t, fn }; setTimeout(() => { if (M !== m || way().id !== 'w3' || T.room !== r || W.todo[r]?.t !== t) return; delete W.todo[r]; fn(); }, calm() ? Math.min(ms, 120) : ms); };
  const think = (fn, ms = 620) => { put({ k: 'dots' }); wait(ms, () => { pull((x) => x.k !== 'dots'); fn(); }); };
  const reply = (...l) => { put(...l); paint('talk'); }, tell = (a, x) => reply(x ? { k: 'say', text: a, ...x } : { a });
  const openOne = () => { const x = said().at(-1); return ['card', 'ask', 'choose'].includes(x?.k) ? x : null; };
  /* whoever writes on leaves an open question behind: nothing has changed then */
  const shelve = () => { delete W.todo[T.room]; pull((x) => x.k !== 'dots'); const x = openOne(); if (x) { said().pop(); put({ k: 'note', text: `Offen gelassen: ${x.title || x.o?.title || 'die Auswahl'}. Es hat sich nichts geändert.` }); } };
  /* the shared chat has taken the sentence out of the message field and hands it over */
  const heard = (text) => { fresh(); text = text.trim(); W.hint = false; if (isNew()) W.setup = 'line'; shelve(); put({ q: text }); think(() => answer(text)); paint('talk'); return true; };
  /* a sentence from a button; what stands half-written in the message field stays there */
  const sendThis = (text) => { const d = rs().talk.draft; say(text); rs().talk.draft = d; paint('draft'); };
  const card = (o) => reply({ k: 'card', o });
  const answer = (text) => {
    const u = read(text), r = theRoom();
    if (u.again) return reply({ t: r.tool, a: LAST[r.id]?.a || r.a }); if (u.chat) return tell(u.chat);
    if (u.help) return reply({ k: 'lost', help: true }); if (u.all || u.kind) return show(u.kind || '');
    if (u.set) {
      if (['read', 'off', 'all'].includes(u.set) && rs().server === u.set) return tell({ read: 'Das ist hier schon so: Jira und Confluence lese ich nur.', off: 'Jira und Confluence ist hier schon aus.', all: 'Jira und Confluence gilt hier schon wie überall.' }[u.set]);
      if (u.set === 'loose' && !rs().mode) return tell('Hier gilt schon der Modus Intelligent, wie überall.'); if (u.set === 'strict' && rs().mode) return tell('Das mache ich hier schon: Bei jedem Schritt frage ich dich.');
      if (u.id === SID) return u.set === 'thingoff' ? card(offerSet('off', text)) : reply({ k: 'srv' }); if (u.set === 'thingon' && isOn(u.id)) return tell(already(u.id)); if (u.set === 'thingoff' && !isOn(u.id)) return tell(`<b>${nm(u.id)}</b> ist hier schon aus${stateOf(u.id) === 'off' ? ', wie überall' : ''}.`);
      return card(offerSet(u.set, text, u.id));
    }
    if (u.fact) return remember(u.fact);
    if (u.why) return tell(whyOff(u.why), { buttons: [`Schalt hier ${u.why === 'web:Websuche' ? 'die Websuche' : plainName(find1(u.why))} wieder ein`] }); if (u.tell) return tell(tellRoom(), { book: true });
    if (u.tidy) { const n = idle().length; return tell(n ? `Im Raumbuch ${n > 1 ? `liegen ${n} Vorschläge` : 'liegt ein Vorschlag'} dazu. Weg kommt nur, was du dort wegräumst.` : 'Gerade habe ich nichts zum Wegräumen. Was hier gilt, steht im Raumbuch.', { book: true }); }
    if (u.host) return isOn('host:' + u.host) ? reply(pinged(u.host)) : reply({ k: 'ask', ids: ['host:' + u.host], title: `Darf Snotra ${u.host} erreichen?`, text: 'Der Befehl curl fragt dort nach, ob jemand antwortet.', done: pinged(u.host), no: 'Dann kann ich es von hier aus nicht prüfen.' });
    if (u.write) {
      if (rs().server === 'off') return card(offerSet('all', text)); if (rs().server === 'read') return tell(`In Jira lese ich hier nur, deshalb schreibe ich nichts hinein. Zum Einfügen: ${noteOf()}`, { buttons: ['Jira wieder wie überall'] });
      return reply({ k: 'ask', ids: [], title: 'Darf Snotra einen Kommentar in Jira schreiben?', text: `${T.room === 'kundenportal' ? 'Ticket KP-214: ' : ''}${noteOf()}`, done: { t: 'Kommentar in Jira geschrieben', a: 'Der Stand steht im Ticket.' }, no: `Gut, im Ticket steht nichts Neues. Zum Einfügen: ${noteOf()}`, third: ['In diesem Raum nur lesen', `${WR} sind dann hier aus.`] });
    }
    if (u.word) {
      const [one, two] = u.hits; if (!one) return nothing(u.word); if (one.server) { said().forEach((x) => { if (x.k === 'srv') x.past = true; }); return reply({ k: 'srv' }); }
      if (!two || [one.t.name, one.t.effect].some((x) => norm(x) === norm(u.word))) return isOn(one.t.id) ? tell(already(one.t.id)) : card(offerOn(one.t.id, ''));
      return reply({ k: 'choose', lead: `Zu „${u.word}“ gibt es mehreres:`, ids: u.hits.slice(0, 4).map((h) => h.t.id), text: '' });
    }
    if (u.none) return nothing(u.none, true); if (u.choose) return reply({ k: 'choose', lead: 'Dafür kommt mehreres infrage. Was soll ich nehmen?', ids: u.choose, text });
    if (u.about) return reply({ t: things().some((x) => x.type === 'agents') ? 'README.md und AGENTS.md gelesen' : '3 Dateien gelesen', a: ABOUT[T.room] }); if (u.spell) return reply({ t: `${r.file} gelesen`, a: 'Ich habe keinen Fehler gefunden.' });
    if (u.tests) return reply({ k: 'ask', ids: [], title: 'Darf Snotra npm test ausführen?', text: 'Der Befehl läuft in diesem Ordner.', done: { t: 'npm test ausgeführt', a: 'Alle 214 Tests laufen durch.' }, no: 'Gut, die Tests laufen nicht.' });
    if (!u.need) return reply({ k: 'lost' });
    if (isOn(u.need)) return work(u.need, text, stateOf(u.need) === 'here' ? 'hier an' : 'an, wie überall');
    if ((W.nein[T.room]?.[u.need] || 0) > 1) return reply({ k: 'say', text: sayOf(u.need, text).no, quiet: u.need });
    card(offerOn(u.need, text));
  };
  const pinged = (h) => ({ t: `${esc(h)} erreicht`, a: 'Die Adresse antwortet, in 80 Millisekunden.' });
  const nothing = (what, work1) => tell(`Für „${esc(what)}“ liegt nichts bereit, weder hier noch anderswo.${work1 ? ' Ich versuche es trotzdem: Hast du ein altes Beispiel, an das ich mich halten kann?' : ''}`, { all: true });
  const whyOff = (id) => { const w = whenOf(id); return `${w && w !== 'gerade eben' ? `Das hast du am ${w} für diesen Raum so eingestellt.` : w ? 'Das hast du heute so eingestellt.' : 'Seit wann das so ist, weiß ich nicht.'} Überall sonst ist <b>${nm(id)}</b> an.`; };
  const already = (id) => `<b>${nm(id)}</b> ist schon an${stateOf(id) === 'base' ? ', wie überall' : ', nur in diesem Raum'}. Schreib einfach, was du vorhast.`;
  const tellRoom = () => { const a = now().filter((x) => x.different), more = things(); return a.length ? `In diesem Raum ist anders als überall:<ul>${a.map((x) => `<li>${x.text}</li>`).join('')}</ul>` : `Hier ist nichts ausgeschaltet, und ich frage wie überall.${more.length ? ` Dazu kommt: ${list(each(more))}.` : ''}`; };

  /* it does what was asked, once everything for it is there. What a skill needs beyond that is asked here, not when it is switched on */
  const work = (id, text, tag = '') => {
    const s = sayOf(id, text), done = tag && s.done.t ? { ...s.done, t: `${s.done.t} <small>${tag}</small>` } : s.done;
    if (!isOn(id)) return tell(s.no); if (s.shared && CAL.ids.some((x) => needsYes(x))) return reply({ card: 'cal' });
    if (s.ask && (!s.ask.ids.length || s.ask.ids.some((x) => needsYes(x)))) return reply({ k: 'ask', ...s.ask, done });
    if (!s.file) return reply(done); if (guarded()) return card({ kind: 'guard', id: MODE, type: 'mode', title: 'Bei jedem Schritt fragen', sub: 'Andere sehen in der geteilten Bibliothek jede Änderung', then: () => work(id, text, tag) });
    return rs().mode || !W.session[T.room] ? reply({ k: 'ask', ids: [], session: !rs().mode, title: `Darf Snotra diese Datei ${s.file.isNew ? 'anlegen' : 'ändern'}?`, file: s.file.name, text: s.file.what, done, no: s.no }) : reply(done);
  };
  /* the first change in a shared library: the proposal that is still waiting comes before it */
  const guarded = () => isNew() && !rs().mode && !W.modeNo;
  /* nothing is written into the memory or the rules without a yes. What can be followed or broken is a rule, what is true or false is a fact */
  const said2 = (text) => { const x = text.replace(/^\s*(?:bitte\s+)?merke?\s+dir\b[\s,:]*/i, '').replace(/[\s.!]+$/, ''), m = x.match(/^dass ((?:(?:der|die|das|ein|eine|mein|meine|unser|unsere) )?\S+) (?:(.+) )?(\S+)$/i); return m ? `${cap(m[1])} ${m[3]}${m[2] ? ` ${m[2]}` : ''}` : cap(x); };
  const isRule = (what) => { const s = norm(what); return /^du\b|\b(nie|niemals|muss|mussen|sollst|soll|sollen|darf|darfst|durfen|wenn)\b|^(antworte|schreibe?|nenne?|frage?|benutze?|verwende|nimm|sprich)\b/.test(s) || !/\b(ist|sind|hat|haben|kommt)\b/.test(s) && /\bimmer\b/.test(s); };
  const remember = (text) => {
    const what = said2(text), rule = isRule(what); if (!rule && stateOf(MEM) === 'offhere') return card(offerOn(MEM, text));
    reply({ k: 'ask', ids: [], keep: { text, rule, what }, title: rule ? 'Darf Snotra sich das als Regel merken?' : 'Darf Snotra sich diesen Fakt merken?', text: `„${what}.“ ${rule ? 'Gilt nur in diesem Raum. Snotra liest die Regel dann immer mit.' : 'Kommt in das Gedächtnis dieses Raums. Snotra liest es immer mit.'}`, no: 'Gut, ich merke mir nichts.' });
  };
  const store = ({ text, rule, what }) => {
    if (rule) { let i = 1; while (find1(`rules:gemerkt-${i}`)) i++; const id = `rules:gemerkt-${i}`; note1(id, { said: text }); put({ k: 'done', text: `Als Regel <b>gemerkt-${i}</b> abgelegt, nur für diesen Raum.`, back: 'Die Regel ist wieder weg.', n: rs().log.length + 1 }); return change('Eine Regel gemerkt', (m) => { m.folder = [...m.folder, thing(id, { effect: what, desc: what, always: true })]; }); }
    const n = (find1(MEM)?.count || 0) + 1;
    note1(MEM, { fact: true, said: text, n: rs().log.length + 1 }); put({ k: 'done', text: `Gemerkt, nur für diesen Raum. Das Gedächtnis hat jetzt ${count(n)}.`, back: 'Das habe ich wieder vergessen.', n: rs().log.length + 1 });
    change('Etwas gemerkt', (m) => { m.folder = m.folder.some((t) => t.id === MEM) ? m.folder.map((t) => (t.id === MEM ? { ...t, count: n } : t)) : [...itsMemory(n), ...m.folder]; });
  };

  /* ================= offers: something is off, and one click changes that ================= */
  const offerOn = (id, text, x = {}) => { const t = find1(id), st = stateOf(id), also = id === 'skill:docx' && guarded(); return { kind: 'on', id, type: t.type, text, lead: sayOf(id, text).lead, title: eff(t), sub: `${alias(t)}, ${st === 'offhere' ? 'hier aus' : 'hier noch aus'}`, body: needsYes(id) ? 'Dein System fragt gleich einmal nach.' : t.type === 'skill' ? 'Gilt nur in diesem Raum. Was er sonst braucht, frage ich dich hier im Chat.' : 'Gilt nur in diesem Raum.', off: st === 'offhere', also, tick: also, ...x }; };
  const offerSet = (set, text, id) => {
    const o = { kind: 'set', set, text, lead: 'Das würde sich in diesem Raum ändern:' }, was = rs().server;
    if (['read', 'off', 'all'].includes(set)) return { ...o, id: SID, type: 'mcp', title: { read: 'Jira und Confluence nur lesen', off: 'Jira und Confluence aus', all: 'Jira und Confluence wie überall' }[set], sub: { all: 'Bisher wie überall, lesen und schreiben', read: 'Bisher hier nur lesen', off: 'Bisher hier ganz aus' }[was], body: serverSays(set) };
    if (set === 'loose') return { ...o, id: MODE, type: 'mode', title: 'Nicht mehr immer fragen', sub: 'Modus Intelligent, wie überall', body: 'Was du schon erlaubt hast, gilt dann auch hier. Vor allem anderen frage ich weiterhin.' };
    if (set === 'strict') return { ...o, id: MODE, type: 'mode', title: 'Bei jedem Schritt fragen', sub: 'Modus Immer fragen, überall gilt Intelligent', body: 'Ich frage dann vor jedem Schritt, auch vor dem Lesen.' };
    const t = find1(id); return set === 'thingoff' ? { ...o, id, type: t.type, title: eff(t), sub: `${alias(t)}, hier an`, body: BYID[id]?.base ? 'Nur in diesem Raum, überall sonst bleibt es an.' : 'Im Raumbuch kannst du es zurückholen.' } : { ...offerOn(id, text, { also: false }), kind: 'set', set, lead: o.lead };
  };
  const YES = { read: 'Hier nur lesen', off: 'Hier ausschalten', all: 'Wie überall', loose: 'Wie überall', strict: 'Immer fragen', thingon: 'Hier einschalten', thingoff: 'Hier ausschalten' };
  const note1 = (id, e = {}) => { (W.book[T.room] ||= []).unshift({ id, ...e }); };
  const boxOf = () => { const o = $$('.w3-card .w3-o', view()).at(-1); return o && rect(o); };
  /* the card becomes one line with "Rückgängig", the thing flies to the room, the answer goes on */
  const settle = (o, text, back, fn, next) => { const from = boxOf(); W.fly = o.kind === 'guard' || o.set === 'loose' ? null : { from, id: o.id }; if (openOne()) said().pop(); put({ k: 'done', text, back, n: rs().log.length + 1 }); think(next, 900); fn(); };
  const ack = (a) => () => reply({ a, ack: true });
  const accept = () => {
    const o = openOne()?.o; if (!o) return; const n = `<b>${nm(o.id)}</b>`, t = find1(o.id);
    if (o.kind === 'guard') return settle(o, 'Ich frage hier <b>bei jedem Schritt</b>.', 'Hier gilt wieder der Modus <b>Intelligent</b>.', () => { note1(MODE); turnOn(MODE); }, o.then);
    if (o.kind === 'on' || o.set === 'thingon') return askSystem(o.id, () => {
      if (o.also && !o.tick) W.modeNo = true; const both = o.also && o.tick; note1(o.id, { said: o.text });
      settle(o, both ? `${n} ist jetzt hier an, und ich frage <b>bei jedem Schritt</b>.` : `${n} ist jetzt hier an.`, `${n} ist hier wieder aus${both ? ', und es gilt wieder der Modus Intelligent' : ''}.`, () => (both ? change(`${t.name} ist hier an, ich frage bei jedem Schritt`, (m) => [o.id, MODE].forEach((id) => onIn(m, id, T.room))) : turnOn(o.id)), o.kind === 'set' || !o.text ? ack('Schreib einfach, was du damit vorhast.') : o.id === MEM ? () => remember(o.text) : () => work(o.id, o.text));
    }, () => { if (o.kind !== 'set') return refuse('Nicht erlaubt'); said().pop(); reply({ k: 'note', text: 'Nicht erlaubt. Es bleibt, wie es war.' }); });
    if (['read', 'off', 'all'].includes(o.set)) return settle(o, srvLine(o.set, true), srvLine(rs().server, true), () => setServer(o.set), ack({ read: 'Lesen und Suchen geht weiter. Kommt ein neues schreibendes Werkzeug dazu, bleibt es hier draußen.', off: 'In diesem Raum fasse ich beide nicht mehr an.', all: 'Dann darf ich dort wieder schreiben. Vorher frage ich dich.' }[o.set]));
    if (o.set === 'loose') return settle(o, 'Ich frage hier <b>nicht mehr jedes Mal</b>.', 'Ich frage hier wieder <b>bei jedem Schritt</b>.', () => { note1(MODE, { base: true }); turnOff('mode:' + rs().mode); }, ack('Was du schon erlaubt hast, gilt jetzt auch hier.'));
    if (o.set === 'strict') return settle(o, 'Ich frage hier <b>bei jedem Schritt</b>.', 'Hier gilt wieder der Modus <b>Intelligent</b>.', () => { note1(MODE, { said: o.text }); turnOn(MODE); }, ack('Gut, auch bei dem, was du schon erlaubt hast.'));
    if (o.set === 'thingoff') return settle(o, `${n} ist hier aus.`, `${n} ist hier wieder an.`, () => { note1(o.id, { off: [o.id], said: o.text }); turnOff(o.id); }, ack(BYID[o.id]?.base ? 'Überall sonst bleibt es an.' : 'Im Raumbuch kannst du es zurückholen.'));
  };
  const refuse = (word = 'Gut') => {
    const x = openOne(), o = x?.o; if (!x) return; said().pop();
    if (x.k === 'choose') { put({ k: 'note', text: 'Gut, nichts davon. Es bleibt alles, wie es ist.' }); if (x.text) think(() => tell('Dann versuche ich es mit dem, was hier an ist.')); return paint('talk'); }
    if (o.kind === 'guard') { W.modeNo = true; put({ k: 'note', text: 'Gut, hier gilt der Modus wie überall.' }); think(o.then); return paint('talk'); }
    if (o.kind === 'set') return reply({ k: 'note', text: 'Gut, es bleibt, wie es ist.' }); if (!o.text) return reply({ k: 'note', text: `${word}, ${plainName(find1(o.id))} bleibt hier aus.` });
    const n = ((W.nein[T.room] ||= {})[o.id] = (W.nein[T.room][o.id] || 0) + 1), name = plainName(find1(o.id));
    put({ k: 'note', text: n > 1 ? `Gut. Für ${sayOf(o.id).over} frage ich hier nicht mehr nach. Schreib „Schalt hier ${name} ein“, wenn du es doch willst.` : `${word}, ${name} bleibt hier aus.` }); think(() => work(o.id, o.text)); paint('talk');
  };
  /* one of several: the click on it is the decision */
  const choose = (id) => { const x = openOne(); if (!x) return; if (id === SID) { said().pop(); return reply({ k: 'srv' }); } x.k = 'card'; x.o = { ...offerOn(id, x.text), tick: false }; accept(); };

  /* ================= approvals: today's card in the chat ================= */
  const once = (all) => { const x = openOne(); if (!x) return; said().pop(); if (x.keep) return store(x.keep); if (all) W.session[T.room] = true; put({ k: 'note', text: all ? 'In diesem Chat erlaubt: Dateien anlegen und ändern.' : 'Einmal erlaubt.' }); think(() => reply(x.done)); paint('talk'); };
  const deny = () => { const x = openOne(); if (!x) return; said().pop(); put({ k: 'note', text: 'Abgelehnt.' }); think(() => tell(x.no)); paint('talk'); };
  const always = () => { const x = openOne(); if (!x) return; askSystem(x.ids, () => { const l = x.ids.filter((id) => !isOn(id)), names = list(l.map((id) => `<b>${nm(id)}</b>`)); said().pop(); put({ k: 'done', text: `${names} ${l.length > 1 ? 'sind' : 'ist'} ab jetzt hier erlaubt.`, back: `${names} ${l.length > 1 ? 'sind' : 'ist'} hier nicht mehr erlaubt.`, n: rs().log.length + 1 }); think(() => reply(x.done)); change(`${list(l.map((id) => plainName(find1(id))))} hier erlaubt`, (m) => l.forEach((id) => onIn(m, id, T.room))); }); };
  /* the third answer: settled for this room, and it only gets stricter */
  const third = () => { const x = openOne(); if (!x) return; note1(SID); settle({ id: SID }, srvLine('read'), srvLine('all', true), () => setServer('read'), () => tell(`Ich schreibe nichts in das Ticket. Zum Einfügen: ${noteOf()}`)); };

  /* ================= the new room: the proposals are the first message ================= */
  /* what was taken in the chat meanwhile is no proposal any more */
  const waiting = () => OFFERS.filter((o) => !isOn(o.id, 'hofladen') && !(o.key === 'mode' && W.modeNo)), picked = () => waiting().filter((o) => rs('hofladen').picks[o.key]);
  const NOW = { docx: ['lese und schreibe', 'Word-Dateien'], fotos: ['lese', 'die Fotos von nebenan'], mode: ['frage', 'bei jedem Schritt'] }, nowI = (l) => `Ab jetzt ${list(['docx', 'fotos', 'mode'].filter((k) => l.some((o) => o.key === k)).map((k, i) => `${NOW[k][0]}${i ? '' : ' ich hier'} <b>${NOW[k][1]}</b>`))}.`;
  const take = () => {
    const l = picked(), from = Object.fromEntries(l.map((o) => [o.id, rect($(`[data-row="${o.key}"] .w3-o`, view()))]));
    const go = (without = []) => {
      const got = l.filter((o) => !without.includes(o.id)), line = { k: 'done', text: got.length ? nowI(got) + (without.length ? ' Die Fotos von nebenan bleiben draußen.' : '') : 'Hier bleibt alles wie überall.', back: 'Zurückgenommen, es ist wieder wie vorher.', n: rs().log.length + 1 };
      if (W.modeNo) rs('hofladen').picks.mode = false; W.flies = got.map((o) => ({ id: o.id, from: from[o.id] })); got.slice().reverse().forEach((o) => note1(o.id, { sub: o.why.replace(' Liegt außerhalb, deshalb entscheidest du.', '') }));
      shelve(); if (begun()) put(line); else W.begin = own(line); W.setup = 'line'; moveIn({ without });
    };
    askSystem(l.map((o) => o.id), () => go(), go);
  };

  /* ================= the Raumbuch ================= */
  const since = (id) => { const w = whenOf(id), e = (W.book[T.room] || []).find((x) => x.id === id && x.said != null); return e?.said ? `Seit heute. ${quote(e.said)}` : w === 'gerade eben' || (W.book[T.room] || []).some((x) => x.id === id) ? 'Seit heute' : w ? `Seit ${w}` : ''; };
  const offText = (t) => (t.id === 'web:Websuche' ? 'Die Websuche ist hier aus.' : t.id === 'web:Seiten abrufen' ? 'Webseiten rufe ich hier nicht ab.' : t.type === 'host' ? `${t.name} erreiche ich hier nicht.` : t.type === 'memory' ? `${t.name === 'Gedächtnis dieses Raums' ? 'Das Gedächtnis dieses Raums' : 'Das Gedächtnis für alle Räume'} lese ich hier nicht.` : t.type === 'agents' ? 'AGENTS.md lese ich hier nicht.' : `${plainName(t)} ist hier aus.`);
  /* the control beside it already says "Wie überall" */
  const srvShort = (v) => serverSays(v).replace(/, so wie du.*$/, '.');
  /* what is different, as sentences: { text, sub, id | kind | server } */
  const now = () => {
    const m = rs(), off = [...m.off].map((id) => find1(id)), a = [], many = [];
    const line = (t) => a.push({ id: t.id, text: esc(offText(t)), sub: since(t.id) || (['host', 'skill', 'rules'].includes(t.type) ? esc(t.effect) : ''), different: true, back: BYID[t.id] ? 'Wie überall' : 'Einschalten' });
    /* from five on, those of one kind share a line, which leads to their compartment */
    if (off.length < 5) off.forEach(line); else for (const k of KINDS) { const l = off.filter((t) => t.fach === k.id); if (l.length === 1) line(l[0]); else if (l.length) many.push({ kind: k.id, text: `${esc(three(l.map(plainName)))} sind hier aus.`, sub: k.name, different: true }); }
    a.push(...many);
    if (m.mode) a.push({ id: MODE, text: 'Ich frage bei jedem Schritt.', sub: since(MODE) || 'Überall gilt der Modus Intelligent', different: true, back: 'Wie überall' });
    if (m.server !== 'all' || USES.includes(T.room)) a.push({ server: true, different: m.server !== 'all', text: { all: 'Jira und Confluence lese und bearbeite ich.', read: 'Jira und Confluence lese ich hier nur.', off: 'Jira und Confluence ist hier aus.' }[m.server], sub: srvShort(m.server) });
    return a;
  };
  /* changes with a date, newest first; what stands above as a difference is not repeated */
  const entries = () => {
    const m = rs(), seen = new Set(), out = [], add = (id, when, sub, x) => { const t = find1(id); seen.add(id); out.push({ id, when, type: t.type, title: esc(eff(t)), sub, on: true, ...x }); };
    (W.book[T.room] || []).forEach((e, i) => {
      if (e.fact) { if (isOn(MEM) && !e.gone) out.push({ id: `fact-${i}`, when: 'Heute', type: 'memory', title: 'Etwas gemerkt', sub: `„${esc(short(e.said, 60))}“`, forget: i }); return; }
      if (e.off) { const l = e.off.filter((id) => !seen.has(id) && stateOf(id) === 'off'); l.forEach((id) => seen.add(id)); if (l.length) out.push({ id: `off-${i}`, when: 'Heute', type: find1(l[0]).type, title: `${esc(list(l.map((id) => plainName(find1(id)))))} weggeräumt`, sub: e.unused ? 'Seit 20 Chats hier nicht gebraucht' : quote(e.said) || esc(called(find1(l[0]))), away: l }); return; }
      if (seen.has(e.id) || e.id === SID) return; if (e.id === MODE) { seen.add(MODE); if (!m.mode && e.base) out.push({ id: MODE, when: 'Heute', type: 'mode', title: 'Ich frage nicht mehr jedes Mal', sub: 'Modus Intelligent, wieder wie überall', strict: true }); return; }
      if (!isOn(e.id)) return; const back = stateOf(e.id) === 'base'; add(e.id, 'Heute', [e.sub ? esc(e.sub) : e.said && `Für „${esc(short(e.said, 34))}“`, !e.sub && esc(called(find1(e.id))) + (back ? ', wieder wie überall' : '')].filter(Boolean).join('<br>'));
    });
    for (const [id, w] of Object.entries(m.when)) { if (seen.has(id) || !isOn(id) || id === SID || id.startsWith('mode:')) continue; const [d, how] = w === 'gerade eben' ? ['Heute', ''] : w.split(', '); add(id, d, esc(called(find1(id))) + (stateOf(id) === 'base' ? ', wieder wie überall' : how ? `, ${how}` : '')); }
    return out.slice(0, 8);
  };
  /* everything without a date */
  const older = () => { const dated = new Set(entries().map((e) => e.id)); return things().filter((t) => !dated.has(t.id)); };
  const idle = () => rs().unused.filter((id) => isOn(id) && !W.kept[T.room]?.has(id));

  /* ================= drawing ================= */
  const btn = (attr, text, cls = '') => `<button class="btn ${cls}" ${attr}>${text}</button>`, lnk = (attr, text) => `<button class="link" ${attr}>${text}</button>`;
  /* one object in the colour of its kind: in "Zeichen" it stands on a board, in "Postkarten" it is a small picture */
  const obj = (x, st = 'off', px = 44) => { const s = kindSym(x, { px, st }); return T.look === 'zeichen' ? `<span class="w3-o" style="--o:${px}px">${s}</span>` : `<span class="w3-o w3-pic p-k" style="--o:${px}px"><i class="w3-wa"></i><i class="w3-ta"></i>${s}</span>`; };
  const starts = (l) => `<div class="starts">${l.join('')}</div>`, sayBtn = (s) => btn(`data-say="${esc(s)}"`, esc(s));
  const EXAMPLES = () => ['Was steht morgen an?', ...(isOn('web:Websuche') ? ['Schreib Anna eine E-Mail'] : ['Such im Internet nach PDF-Schriften'])];
  const cardHTML = (o) => {
    const st = o.set === 'thingoff' || o.set === 'loose' || (o.type === 'mcp' && o.set !== 'all') ? 'here' : 'off', t = find1(o.id), mk = o.kind === 'on' && ['web', 'mcp'].includes(o.type) ? `<div class="w3-tags">${tags(t)}</div>` : '';
    return `<div>${esc(o.kind === 'guard' ? 'Bevor ich hier zum ersten Mal etwas ändere, eine Frage:' : o.lead)}</div><section class="w3-card" aria-label="Vorschlag"><div class="w3-hd">${obj(t, st)}<div><b>${esc(o.title)}</b><small>${esc(o.sub)}</small></div></div>${o.kind === 'guard' ? '' : `<p>${esc(o.body)}</p>`}${mk}${o.whyShown ? `<p class="w3-why">${whyOff(o.id)}</p>` : ''}
      ${o.also ? `<button class="w3-row w3-also" role="checkbox" aria-checked="${o.tick}" data-also data-f="also"><i class="w3-ck">${o.tick ? ic('check') : ''}</i><span><b>Und bei jedem Schritt fragen</b><small>Andere sehen in der geteilten Bibliothek jede Änderung</small></span></button>` : ''}
      <div class="w3-bt">${btn('data-yes data-f="yes"', o.kind === 'guard' ? 'Ja, frag mich vorher' : o.kind === 'set' ? YES[o.set] : o.text ? 'Hier einschalten und weitermachen' : 'Hier einschalten', 'p')}${btn('data-no data-f="no"', o.kind === 'guard' ? 'Wie überall' : o.kind === 'set' || !o.text ? 'Nein' : 'Weiter ohne')}${o.kind !== 'on' || !o.text ? '' : o.off ? (o.whyShown ? '' : lnk('data-why data-f="why"', 'Warum aus?')) : lnk('data-wrong data-f="wrong"', 'Das meine ich nicht')}</div></section>`;
  };
  const chooseHTML = (x) => `<div>${esc(x.lead)}</div><section class="w3-card w3-ch" aria-label="Auswahl">${x.ids.map((id) => { const t = find1(id), on = isOn(id), in1 = `${kindSym(t, { px: 30, st: stateOf(id) })}<span><b>${esc(eff(t))}</b><small>${esc(alias(t))}</small></span>`; return on && id !== SID ? `<div class="w3-alt">${in1}<em>${stateOf(id) === 'base' ? 'An' : 'Hier an'}</em></div>` : `<button class="w3-alt" data-choose="${esc(id)}" data-f="ch-${esc(id)}">${in1}<em>${id === SID ? 'Ansehen' : 'Einschalten'}</em></button>`; }).join('')}<div class="w3-bt">${btn('data-no data-f="no"', x.text ? 'Nichts davon, weiter ohne' : 'Nichts davon')}</div></section>`;
  const askHTML = (x) => `<div class="ask s-ask w3-ask"><b>${esc(x.title)}</b>${x.file ? `<code>${esc(x.file)}</code>` : '<br>'}<span class="muted">${esc(x.text)}</span><div class="acts">${btn('data-once data-f="once"', x.keep ? 'Merken' : 'Einmal erlauben', 'p')}${x.ids.length ? btn('data-always data-f="always"', 'Immer in diesem Raum') : x.session ? btn('data-session data-f="session"', 'Für diesen Chat') : ''}${btn('data-deny data-f="deny"', x.keep ? 'Nicht merken' : 'Ablehnen')}</div>${x.third ? `<button class="w3-third" data-third data-f="third"><span><b>${x.third[0]}</b><small>${esc(x.third[1])}</small></span>${ic('right')}</button>` : ''}</div>`;
  const stop = () => `<div class="w3-stop" role="group" aria-label="Jira und Confluence in diesem Raum">${STOPS.map(([v, n]) => `<button data-stop="${v}" data-f="stop-${v}" aria-pressed="${rs().server === v}">${n}</button>`).join('')}</div>`;
  const undoBtn = (n) => (n === rs().log.length ? ` ${lnk('data-undo data-f="undo"', 'Rückgängig')}` : '');
  /* one entry of the conversation that is not one of the shared ones */
  const item = (x) => {
    const last = said().at(-1) === x;
    if (x.k === 'dots') return '<div class="w3-dots" role="status" aria-label="Snotra denkt nach"><i></i><i></i><i></i></div>'; if (x.k === 'note') return `<div class="t"><span>${esc(x.text)}</span></div>`;
    if (x.k === 'done') return `<div class="w3-done">${x.undone ? '' : ic('check')}<span>${x.undone ? x.back : x.text + undoBtn(x.n)}</span></div>`;
    if (x.k === 'card') return `<div class="w3-turn">${cardHTML(x.o)}</div>`; if (x.k === 'choose') return `<div class="w3-turn">${chooseHTML(x)}</div>`; if (x.k === 'ask') return askHTML(x);
    if (x.k === 'srv') return x.past ? '<div class="t"><span>Der Schalter für Jira und Confluence steht weiter unten.</span></div>' : `<div class="w3-turn"><div>${{ all: 'Das ist hier an, wie überall. Nur für diesen Raum kannst du es enger stellen:', read: 'In diesem Raum lese ich dort nur:', off: 'In diesem Raum ist das aus:' }[rs().server]}</div><section class="w3-card" aria-label="Jira und Confluence in diesem Raum"><div class="w3-hd">${obj(find1(SID), rs().server === 'off' ? 'offhere' : 'here')}<div><b>Jira und Confluence</b><small>MCP-Server, 60 Werkzeuge</small></div></div>${stop()}<p>${serverSays(rs().server)}</p><div class="w3-tags">${tags(find1(SID))}</div></section></div>`;
    if (x.k === 'lost') return `<div class="w3-turn"><div>${x.help ? 'Schreib einfach, was du vorhast. Ist etwas dafür in diesem Raum aus, biete ich es dir an, bevor ich antworte.' : 'Auf diesen Satz ist das Mockup nicht vorbereitet. In der App würde ich ihn jetzt einfach beantworten.'}</div>${last ? `<div class="w3-kn"><small>${x.help ? 'Zum Beispiel:' : 'Diese Sätze kennt es zum Beispiel:'}</small>${starts([...EXAMPLES(), 'Was gibt es hier alles?'].map(sayBtn))}</div>` : ''}</div>`;
    return `<div class="w3-turn"><div>${x.text}</div>${x.quiet && !isOn(x.quiet) ? `<div class="t"><span>${nm(x.quiet)} ist hier aus. ${lnk(`data-say="Schalt hier ${nm(x.quiet)} ein"`, 'Doch einschalten')}</span></div>` : ''}${last && (x.book || x.all || x.buttons) ? starts([...(x.buttons || []).map(sayBtn), x.book && W.page !== 'book' ? btn('data-page data-f="tobook"', 'Raumbuch öffnen') : '', x.all && W.page !== 'all' ? btn('data-all data-f="toall"', 'Alles ansehen') : '']) : ''}</div>`;
  };
  const setupHTML = () => {
    const n = picked().length, w = waiting(), lead = w.length === 3 ? 'Ich habe mich umgesehen. Zwei Dinge würde ich hier ändern, eins entscheidest du:' : w.length > 1 ? 'Das hatte ich dir noch vorgeschlagen:' : 'Eins hatte ich dir noch vorgeschlagen:';
    return `<div class="w3-turn w3-first"><div>${lead}</div><section class="w3-card w3-set" aria-label="Vorschläge für hofladen">${w.map((o) => { const on = rs().picks[o.key]; return `<button class="w3-row" role="checkbox" aria-checked="${on}" data-offer="${o.key}" data-row="${o.key}" data-f="offer-${o.key}"><i class="w3-ck">${on ? ic('check') : ''}</i><span><b>${o.effect}</b><small>${o.why}</small></span>${obj(find1(o.id), on ? 'here' : 'off', T.look === 'zeichen' ? 34 : 29)}</button>`; }).join('')}<p>${ALREADY.text} Alles andere ist wie überall.</p><div class="w3-pk"><small>Daran erkennst du den Raum</small>${look().picks(TALK[0].choices, theRoom().emblem, { px: T.look === 'zeichen' ? 40 : 38 })}</div><div class="w3-bt">${btn('data-take data-f="take"', n ? (n === 1 ? (w.length > 1 ? 'Nur das übernehmen' : 'Übernehmen') : `${n === 2 ? 'Beides' : 'Alle drei'} übernehmen`) : 'Alles wie überall lassen', 'p')}${n ? lnk('data-later data-f="later"', 'Einfach loslegen') : ''}</div></section></div>`;
  };
  /* the shared chat; only in the new room its first words are the proposals */
  const FIRST1 = /<div>[^<]*Womit fangen wir an\?<\/div>(?:<div class="starts">.*?<\/div>)?/s;
  const chat = () => {
    const open = isNew() && W.setup === 'open', o = openOne()?.o, w = isNew() && !open ? waiting().filter((x) => x.id !== o?.id && !(o?.also && x.id === MODE)) : []; let h = roomChat(theRoom(), { after: open && begun() ? `<div data-after>${setupHTML()}</div>` : '' });
    if (T.room === 'hofladen') h = h.replace(FIRST1, (was) => (open && !begun() ? setupHTML() : isNew() ? (begun() ? '' : was.replace(/<div>[^<]*Womit/, '<div>Gut, erst einmal bleibt alles wie überall. Womit')) : W.begin ? `<div>${W.begin.a}</div>${was}` : begun() ? '' : was));
    const line = w.length ? `<button class="w3-line" data-look data-f="look"><span>${w.map((o) => kindSym(find1(o.id), { px: 24, st: 'off' })).join('')}</span><b>${w.length > 1 ? `${w.length} Vorschläge warten` : 'Ein Vorschlag wartet'}</b><em>Ansehen</em></button>` : '';
    return h + line + (W.hint ? hint() : '');
  };
  /* the door leads to the message field: here you fetch things by saying what you want to do */
  const hint = () => `<div class="w3-hint" role="note"><b>Schreib einfach, was du vorhast.</b><p>Ist etwas dafür in diesem Raum noch aus, biete ich es dir an, bevor ich antworte. Oder schreib nur das Wort, zum Beispiel „Folien“.</p>${starts(EXAMPLES().map(sayBtn))}<div class="w3-or">Lieber erst umsehen? ${lnk('data-all data-f="hintall"', 'Alles ansehen')}</div></div>`;

  /* ---- the bar above both pages: where you are, what just changed, and out ---- */
  const pageBar = (title, back = '') => { const l = rs().log, did = l.length > W.mark && l[0]; return `<div class="mh w3-bh">${back}<b>${title}</b>${did ? `<span class="w3-did" role="status">${ic('check')}<i>${esc(did.text.replace(/\.\.\//g, '').replace(/^(.*) weggeräumt$/, 'Weggeräumt: $1').replace('Jira und Confluence liest hier nur', 'Jira und Confluence: hier nur lesen'))}</i>${lnk('data-undo data-f="undo"', 'Rückgängig')}</span>` : ''}<button class="ib" data-close data-f="close" aria-label="Schließen">${ic('x')}</button></div>`; };
  const pmark = (d, n) => { const [a, b] = d.split(' '); return `<svg class="w3-pm" width="64" height="64" viewBox="0 0 68 68" role="img" aria-label="${d}"><g transform="rotate(${[-9, 6, -4, 8][n % 4]} 34 34)"><circle cx="34" cy="34" r="32"/><circle class="fine" cx="34" cy="34" r="28.5"/><path d="M7 ${b ? 18.5 : 23}H61M7 ${b ? 49.5 : 45}H61"/><path class="fine" d="M22 14V10M28 14V7.500M34 14V6.500M40 14V7.500M46 14V10M22 54V58M28 54V60.500M34 54V61.500M40 54V60.500M46 54V58"/>${b ? `<text class="day" x="34" y="34">${parseInt(a, 10)}</text><text x="34" y="46">${b.length > 6 ? b.slice(0, 3) + '.' : b}</text>` : `<text class="now" x="34" y="38.500">${a.toLowerCase()}</text>`}</g></svg>`; };
  /* what was here before the book began: a few things one by one, many by their amount, and opened by kind */
  const oldHTML = (pk) => {
    const l = older(), when = pk ? '<small>Schon vorher hier</small>' : ''; if (!l.length) return '';
    if (l.length < 5) return l.map((t, i) => `<div class="w3-en old" data-en="${esc(t.id)}">${pk ? '<span></span>' : `<time>${i ? '' : 'Schon vorher'}</time>`}<span class="w3-eo">${kindSym(t, { px: 34 })}</span><div>${i ? '' : when}<b>${esc(eff(t))}</b><small>${esc(alias(t))}</small></div>${btn(`data-takeback="${esc(t.id)}" data-f="tb-${esc(t.id)}" aria-label="${esc(called(t))} hier ausschalten"`, 'Ausschalten')}</div>`).join('');
    const mine = l.filter((t) => originOf(t.id) === 'ordner'), yours = l.filter((t) => originOf(t.id) !== 'ordner'), sums = (x) => esc(list(each(x)));
    return `<div class="w3-en old">${pk ? '<span></span>' : '<time>Schon vorher</time>'}<div class="wide">${when}<b>${sums(mine.length ? mine : yours)}</b><small>${mine.length && yours.length ? `Dazu ${sums(yours)}` : mine.length ? 'Aus dem Ordner' : 'Von dir erlaubt'}</small></div>${btn(`data-older data-f="older" aria-expanded="${W.older}"`, W.older ? 'Zuklappen' : 'Zeigen')}</div>
      ${W.older ? `<div class="w3-old">${KINDS.map((k) => [k, l.filter((t) => t.fach === k.id)]).filter(([, x]) => x.length).map(([k, x]) => `<div>${kindSym(k, { px: 28 })}<span><b>${k.name}</b><span class="w3-nm">${x.map((t) => `<button data-takeback="${esc(t.id)}" data-f="tb-${esc(t.id)}" data-tip="${esc(t.effect)}" aria-label="${esc(called(t))} hier ausschalten">${esc(plainName(t))}${ic('x')}</button>`).join('')}</span></span></div>`).join('')}</div>` : ''}`;
  };
  const bookHTML = () => {
    const a = now(), e = entries(), free = idle(), pk = T.look === 'postkarten', r = theRoom(), names = [...new Set([r.emblem, ...TALK[0].choices])].slice(0, 6), old = oldHTML(pk);
    const lines = a.map((x) => (x.server ? `<div class="w3-ln srv"><div><b>Jira und Confluence</b></div>${stop()}<small>${x.sub}</small></div>` : `<div class="w3-ln"><div><b>${x.text}</b>${x.sub ? `<small>${x.sub}</small>` : ''}</div>${x.kind ? btn(`data-open="${x.kind}" data-f="base-${x.kind}"`, 'Ansehen') : btn(`data-base="${esc(x.id)}" data-f="base-${esc(x.id)}" aria-label="${x.text} ${x.back}"`, x.back)}</div>`)).join('') || `<p>${e.length || old ? 'Nichts ist aus. Dazu kommt, was unten steht.' : 'Nichts ist aus, nichts ist dazugekommen.'}</p>`;
    const act = (x) => (x.away ? (x.away.length > 1 ? btn(`data-gone="${x.id}" data-f="gone-${x.id}" aria-expanded="${W.away === x.id}"`, W.away === x.id ? 'Zuklappen' : 'Zurückholen …') : btn(`data-fetch="${esc(x.away[0])}" data-f="fetch-${esc(x.away[0])}" aria-label="${nm(x.away[0])} zurückholen"`, 'Zurückholen')) : x.forget != null ? btn(`data-forget="${x.forget}" data-f="${x.id}"`, 'Vergessen') : x.strict ? btn('data-strict data-f="strict"', 'Zurücknehmen') : btn(`data-takeback="${esc(x.id)}" data-f="tb-${esc(x.id)}" aria-label="${x.title} zurücknehmen"`, 'Zurücknehmen'));
    const rows = e.map((x, n) => `<div class="w3-en" data-en="${esc(x.id)}">${pk ? pmark(x.when, n) : `<time>${x.when}</time>`}<span class="w3-eo">${kindSym(x, { px: 34, st: x.away ? 'offhere' : 'here' })}</span><div><b>${x.title}</b><small>${x.sub}</small></div>${act(x)}</div>${x.away?.length > 1 && W.away === x.id ? `<div class="w3-old"><div><span></span><span class="w3-nm">${x.away.map((id) => `<button data-fetch="${esc(id)}" data-f="fetch-${esc(id)}" data-tip="${esc(called(find1(id)))}" aria-label="${nm(id)} zurückholen">${nm(id)}${ic('plus')}</button>`).join('')}</span></div></div>` : ''}`).join('');
    const none = rows ? '' : `<p class="w3-day1">${old || a.some((x) => x.different && !since(x.id)) ? 'Seit wann das so ist, weiß ich nicht. Ab jetzt steht hier alles mit Datum.' : 'Noch nichts. Sobald du etwas dazuholst, steht es hier mit Datum.'}</p>`;
    const t = free[0] && find1(free[0]), kept = [...(W.kept[T.room] || [])].map(nm);
    const tidy = t ? `<section class="w3-tidy" aria-label="Vorschlag zum Aufräumen"><h3>${free.length === 1 ? 'Ein Vorschlag' : `${free.length} Vorschläge`} zum Aufräumen${free.length > 1 ? `<span>danach ${list(free.slice(1).map(nm))}</span>` : ''}</h3><div class="w3-card">${free.length > 2 ? '<i class="w3-un two"></i>' : ''}${free.length > 1 ? '<i class="w3-un"></i>' : ''}<div class="w3-hd">${obj(t, 'here')}<div><b>${esc(eff(t))}</b><small>${esc(alias(t))}. Seit 20 Chats hier nicht gebraucht</small></div></div><div class="w3-bt">${btn('data-put data-f="put"', 'Wegräumen', 'p')}${btn('data-keep data-f="keep"', 'Behalten')}${free.length > 1 ? btn('data-putall data-f="putall"', `${free.length === 2 ? 'Beide' : free.length === 3 ? 'Alle drei' : `Alle ${free.length}`} wegräumen`, 'w3-allb') : ''}</div></div></section>` : W.tidied[T.room] ? `<section class="w3-tidy"><h3>Aufgeräumt</h3><p>${kept.length ? `${list(kept)} ${kept.length > 1 ? 'bleiben' : 'bleibt'} hier. ` : ''}Ich melde mich wieder, wenn etwas 20 Chats lang liegen geblieben ist.</p></section>` : '';
    const sign = `<button class="w3-sg" data-signs data-f="signs" aria-expanded="${W.signs}" aria-label="${pk ? 'Andere Marke' : 'Anderes Zeichen'} für den Raum" ${W.signs ? '' : `data-tip="${pk ? 'Andere Marke' : 'Anderes Zeichen'}" data-side="below"`}>${look().mark(r, { px: pk ? 84 : 112, on: true })}</button>`;
    return `${pageBar('Raumbuch')}<div class="w3-bk" data-scroll="book"><article class="w3-pg" aria-label="Raumbuch von ${esc(T.room)}"><header class="w3-tp">${sign}<div class="w3-now"><h2>${a.some((x) => x.different) || a.length ? 'So arbeite ich in diesem Raum' : 'Hier arbeite ich wie überall'}</h2>${lines}${W.signs ? `<div class="w3-pk"><small>Daran erkennst du den Raum</small>${look().picks(names, r.emblem, { px: 44 })}</div>` : ''}</div></header>
      <section class="w3-log"><h3>Was sich geändert hat</h3>${rows}${old}${none}</section>${tidy}<footer>${lnk('data-all data-f="all"', 'Alles ansehen')}<span>Auch das, was überall gilt oder aus ist</span></footer></article></div>`;
  };

  /* ================= the complete view: the kinds of the graphic in its two columns ================= */
  const GROUPS = [['Hier aus', (id) => stateOf(id) === 'offhere'], ['Liegt im Ordner', (id) => stateOf(id) === 'here' && originOf(id) === 'ordner'], ['Hier an', (id) => stateOf(id) === 'here'], ['An, wie überall', (id) => stateOf(id) === 'base'], ['Aus', () => true]];
  /* the groups as they were when the compartment was opened: no row runs away under the pointer */
  const sorted = (kind) => { const left = faecher().find((f) => f.id === kind).all.map((t) => t.id).filter((id) => find1(id).type !== 'mode'), out = []; for (const [name, is] of GROUPS) { const l = left.filter(is); l.forEach((id) => left.splice(left.indexOf(id), 1)); if (l.length) out.push([name, l]); } return out; };
  const show = (kind = '') => {
    const f = faecher(), k = kind && f.find((x) => x.id === kind), mine = things(), off = [...rs().off].map((id) => plainName(find1(id))); W.mark = W.page ? W.mark : rs().log.length; W.from = W.page === 'book' ? 'book' : W.page ? W.from : ''; W.in = true; W.page = 'all'; W.kind = kind; W.rows = kind ? sorted(kind) : null; W.hint = false;
    if (!k && mine.length && !off.length && !rs().mode) return tell(`Links steht alles: was ich immer dabeihabe und was ich mir bei Bedarf hole. In diesem Raum kommt dazu: ${esc(list(each(mine)))}.`, { all: true });
    if (!k) return tell(mine.length || off.length || rs().mode ? `Links steht alles: was ich immer dabeihabe und was ich mir bei Bedarf hole. Nur in diesem Raum gilt:<ul>${mine.length ? `<li>dazu: ${esc(list(each(mine)))}</li>` : ''}${off.length ? `<li>aus: ${esc(list(off))}</li>` : ''}${rs().mode ? '<li>ich frage bei jedem Schritt</li>' : ''}</ul>` : 'Links steht alles: was ich immer dabeihabe und was ich mir bei Bedarf hole. In diesem Raum ist es wie überall.', { all: true });
    if (kind === 'app') return tell(`In diesem Raum: ${settingsOf().map((x) => `${x.name} <b>${x.value}</b>`).join(', ')}.`, { all: true });
    const parts = [k.here.length && `hier dazu: ${esc(list(each(k.here)))}`, k.base.length && `wie überall: ${esc(list(k.base.length > 2 ? each(k.base) : k.base.map(plainName)))}`, k.off.length && `hier aus: ${esc(three(k.off.map(plainName)))}`, k.rest.length && `aus: ${esc(k.rest.length > 2 ? list(each(k.rest)) : list(k.rest.map(plainName)))}`].filter(Boolean);
    return tell(parts.length ? `<b>${k.name}</b>, links aufgeschlagen:<ul>${parts.map((p) => `<li>${p}</li>`).join('')}</ul>` : `<b>${k.name}</b> gibt es in diesem Raum nicht. Legst du eine in den Ordner, lese ich sie immer mit.`, { all: true });
  };
  /* what "immer dabei" costs, where it is not simply everything */
  const costOf = (f) => { if (f.id !== 'rules') return f.when === 'immer' ? f.cost : ''; const on = [...f.here, ...f.base], a = on.filter((t) => t.always).length; return on.length ? `${a} von ${on.length} liest Snotra immer ganz, die anderen, wenn sie greifen.` : ''; };
  const stOf = (f) => (f.special ? (f.off.length && !f.here.length && !f.base.length ? 'offhere' : 'here') : f.base.length || f.id === 'app' ? 'base' : 'off');
  const fach = (f) => { const st = stOf(f); return `<button class="w3-fa ${f.cls} ${f.special ? 'sp' : ''}" data-open="${f.id}" data-f="fa-${f.id}">${obj(f, st, T.look === 'zeichen' ? 40 : 32)}<span><b>${f.name}</b>${f.when === 'immer' ? `<i>${f.sub}</i>` : ''}<small>${esc(f.says)}</small>${costOf(f) ? `<i class="w3-cost">${costOf(f)}</i>` : ''}${f.marks.length ? `<span class="w3-tags">${tags(f)}</span>` : ''}</span></button>`; };
  const allHTML = () => {
    const f = faecher(); if (W.kind) return kindHTML(f.find((x) => x.id === W.kind));
    return `${pageBar('Alles ansehen', W.from === 'book' ? `<button class="w3-back" data-book data-f="back">${ic('left')}Raumbuch</button>` : '')}<div class="w3-bk w3-all" data-scroll="all"><div class="w3-sheet"><div class="w3-cols">${COLUMNS.slice(0, 2).map(([when, name, sub]) => `<section aria-label="${name}"><h3>${name}</h3><p>${sub}</p>${f.filter((x) => x.when === when).map(fach).join('')}</section>`).join('')}</div><button class="w3-app k-app" data-open="app" data-f="fa-app">${kindSym('mode', { px: 28, st: rs().mode ? 'here' : 'base' })}<b>Einstellungen</b>${settingsOf().map((s) => `<span class="${s.here ? 'here' : ''}">${s.name} <i>${s.value}</i></span>`).join('')}</button><p class="w3-tip">Etwas Bestimmtes gesucht? Schreib nur das Wort in die Nachricht, etwa „Kalender“.</p></div></div>`;
  };
  const row = (id) => {
    const t = find1(id), st = stateOf(id), srv = id === SID, load = loadedOf(t), mk = id === 'files:Schreiben' ? tags(t) : '';
    return `<div class="w3-it ${st}" data-en="${esc(id)}"><span class="w3-eo">${kindSym(t, { px: 28, st })}</span><div><b>${esc(eff(t))}</b><small>${esc(alias(t))}${load === 'Immer' ? '<em>Immer</em>' : load ? `, ${low(load)}` : ''}${mk ? ` ${mk}` : ''}</small></div>${srv ? `${stop()}<small class="w3-srv">${srvShort(rs().server)}</small>` : `<button class="btn" data-flip="${esc(id)}" data-f="flip-${esc(id)}" aria-label="${esc(called(t))}: ${verbOf(st)}">${verbOf(st).replace('Hier a', 'A').replace('Hier e', 'E')}</button>`}</div>`;
  };
  const kindHTML = (f) => {
    const [, name, sub] = COLUMNS.find((c) => c[0] === f.when), app = f.id === 'app', on = !!rs().mode;
    const body = app ? `<section class="w3-gr"><h3>In diesem Raum</h3>${settingsOf().map((s) => `<div class="w3-it ${s.here ? 'here' : 'base'}"><span class="w3-eo">${kindSym(s, { px: 28, st: s.here ? 'here' : 'base' })}</span><div><b>${s.name}: ${s.value}</b><small>${s.type === 'mode' ? (on ? 'Fragt bei jedem Schritt, überall gilt Intelligent' : 'Wie überall. Was du schon erlaubt hast, gilt') : 'Wie überall'}</small></div>${s.type === 'mode' ? btn('data-mode data-f="mode"', on ? 'Wie überall' : 'Immer fragen') : ''}</div>`).join('')}</section>` : (W.rows || (W.rows = sorted(f.id))).map(([g, l]) => `<section class="w3-gr"><h3>${g}</h3>${l.map(row).join('')}</section>`).join('') || `<p class="w3-day1">${f.id === 'agents' ? 'In diesem Ordner liegt keine. Legst du eine an, steht sie hier.' : 'Hier gibt es nichts.'}</p>`;
    return `${pageBar('', `<button class="w3-back" data-up data-f="back">${ic('left')}Alles ansehen</button>`)}<div class="w3-bk w3-all" data-scroll="kind-${f.id}"><div class="w3-sheet"><header class="w3-kh ${f.cls}">${obj(f, stOf(f), 52)}<div><h2>${f.name} <small>${f.sub}</small></h2><p>${app ? 'Wie Snotra in diesem Raum arbeitet.' : costOf(f) ? costOf(f) : `${name}: ${sub}.${f.cost ? ` ${f.cost}` : ''}`}</p>${f.marks.length ? `<div class="w3-tags">${tags(f)}</div>` : ''}</div></header>${body}</div></div>`;
  };

  /* ================= motion ================= */
  const pop = (el) => el && anim(el, [{ transform: 'scale(1)' }, { transform: 'scale(1.14)' }, { transform: 'scale(1)' }], 320);
  const flash = (l) => { const p = $('.z-hd > p,.p-hd > p', l); if (p) anim(p, [{ color: 'var(--ds-blue-strong)' }, { color: 'var(--ds-blue-strong)', offset: .7 }, { color: 'var(--ds-text-secondary)' }], 1800, 'ease'); };
  const ghost = (l, b, id) => { const g = document.createElement('div'); g.style.cssText = `position:absolute;left:${b.x}px;top:${b.y}px;width:${b.w}px;height:${b.h}px`; g.innerHTML = kindSym(find1(id), { px: Math.round(b.h) }); l.append(g); return g; };
  /* a thing goes from where it was offered to its place above the file tree */
  const carry = async (l, { from, id }, delay = 0, ms = 820) => {
    const spot = look().spot($('.left', l), id); if (!spot || !from || calm()) return; const many = (spot.dataset.ids || '').includes('|'), g = ghost(l, from, id), b = rect(spot), h = Math.min(b.h, 60);
    if (!many) spot.style.opacity = 0; if (delay) await new Promise((d) => setTimeout(d, delay)); const p = flyTo(g, { x: b.x + Math.min(b.w, 60) / 2 - h / 2, y: b.y + (b.h - h) / 2, w: h, h }, ms); g.remove(); await p; spot.style.opacity = ''; pop(spot);
  };
  const appear = (l, sel) => { if (!calm()) $$(sel, l).forEach((e, i) => anim(e, [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], 300, EASE, 60 + i * 24)); };
  const flip = (l) => { /* the book grows out of the room's sign; the card turns over */
    const h = $('.left > *', l), pg = $('.w3-pg', l); if (!pg || calm()) return;
    if (T.look === 'zeichen') { const m = $('.s-rail .on .z-sg', l), s = $('.w3-sg .z-sg', l); if (m && s) { s.style.opacity = 0; flyTo(m, rect(s), 460).then(() => { s.style.opacity = ''; }); } return appear(l, '.w3-now > *,.w3-log > *,.w3-tidy,.w3-pg > footer'); }
    const pic = $('.p-hp', h), a = rect(pic), b = rect(pg); pg.style.transformOrigin = '50% 50%'; const c = pic.cloneNode(true); c.className = 'w3-turnp'; c.style.cssText = `left:${a.x}px;top:${a.y}px;width:${a.w}px;height:${a.h}px`; l.append(c);
    const dx = b.x + b.w / 2 - (a.x + a.w / 2), dy = b.y + Math.min(b.h, 640) / 2 - (a.y + a.h / 2), z = b.w / a.w * .8; anim(pg, [{ transform: 'perspective(1600px) rotateY(-90deg) scale(.86)', opacity: 1 }, { transform: 'none', opacity: 1 }], 320, EASE, 300); anim(c, [{ transform: 'none' }, { transform: `translate(${dx}px,${dy}px) perspective(1600px) scale(${z}) rotateY(90deg)` }], 310, 'cubic-bezier(.5,0,.8,.6)').then(() => c.remove());
  };
  /* the last n entries of the conversation come in; a shared answer with a tool line is two elements */
  const comeIn1 = (l) => { const box = $('.s-msgs', l), s = said(), seen = W.seen[T.room] ?? s.length, n = s.slice(seen).reduce((a, x) => a + (x.q || x.card || !x.t ? 1 : 2), 0), kids = [...box.children].filter((e) => !e.matches('[data-after]')); if (n) kids.slice(-n).forEach((e) => e.classList.add('w3-new')); W.seen[T.room] = s.length; return box; };

  /* ================= the way ================= */
  const page = (p, kind = '') => { if (!W.page) { W.mark = rs().log.length; W.from = ''; } if (p === 'all' && W.page === 'book') W.from = 'book'; Object.assign(W, { page: p, kind, rows: p === 'all' && kind ? sorted(kind) : null, signs: false, hint: false, older: p === 'book' ? W.older : false }); paint(p === 'book' ? 'page' : p ? 'pagein' : 'close'); };
  const away = (ids) => { W.tidied[T.room] = true; const at = $('.w3-tidy', view()); W.keepY = at && rect(at).y; const spot = look().spot($('.left', view()), ids[0]); W.gone = spot && { from: rect(spot), id: ids[0] }; note1(ids[0], { off: ids, unused: true }); if (ids.length > 1) putAway(ids); else { const keep = rs().unused; turnOff(ids[0]); rs().unused = keep.filter((x) => x !== ids[0]); } };
  const tries = (l) => `<span class="w3-try">${l.map(([t, why]) => `<button data-w3="${esc(t)}">${esc(t)} <small>${why}</small></button>`).join('')}</span>`;
  WAY({
    id: 'w3', name: 'Nebenbei',
    caps: {
      neu: 'Du bist sofort drin. Das Einrichten ist die erste Nachricht im Chat, ein Klick übernimmt sie. Wer lieber losschreibt, darf das, dann warten die Vorschläge in einer Zeile. „Einrichten wie …“ aus der heutigen App ist hier nur nicht gezeichnet, es soll bleiben.' + tries([['Schreib den Aushang für Samstag', 'gleich losschreiben'], ['Trag die neuen Preise ein', 'die erste Änderung'], ['Was gibt es hier alles?', 'alles ansehen']]),
      dazu: 'Du suchst nichts, du schreibst, was du vorhast. Schick die angefangene Nachricht ab: Fehlt etwas dafür, kommt das Angebot vor der Antwort. „Dazuholen …“ führt ins Nachrichtenfeld. In der App versteht ein Modell den Satz, das Mockup kennt nur eine Liste:' + tries([['Schreib Anna eine E-Mail', 'fehlt hier'], ['Such im Internet nach PDF-Schriften', 'hier aus'], ['Was gibt es hier alles?', 'alles ansehen'], ['Schreib den Stand in das Jira-Ticket', 'Rückfrage'], ['Lies in Jira hier nur', 'du sagst es'], ['Rechne die Tabelle nach', 'schon an'], ['Was wurde gestern besprochen?', 'falsch geraten'], ['Welche Skills habe ich?', 'eine Art'], ['Merk dir, dass Anna montags nicht da ist', 'ein Fakt'], ['Erklär mir das Projekt', 'nichts fehlt'], ['Schreib eine Rechnung', 'nichts da'], ['Folien', 'nur ein Wort'], ['Frag hier nicht mehr jedes Mal', 'lockert']]),
      auf: 'Das Raumbuch: oben, was hier anders ist, darunter, was wann dazukam, unten Vorschläge zum Aufräumen. Ein Klick auf den Namen oder das Bild des Raums öffnet es. „Alles ansehen“ zeigt, was Snotra immer mitliest und was es bei Bedarf holt.',
    },
    tasks: {
      neu: ['click [data-take]'], neuAnders: ['click [data-pick=teapot]', 'click [data-offer=fotos]', 'click [data-take]', 'click [data-sys=ok]'],
      kalender: ['click [data-chat=send]', 'wait 700', 'click [data-yes]'], nurlesen: ['click [data-page]', 'click [data-stop=read]'],
      warum: ["click [data-base='web:Websuche']"], weg: ['click [data-putall]'],
    },
    open: (sit) => { fresh(); const todo = W.todo[T.room]; Object.assign(W, { page: sit === 'auf' ? 'book' : '', kind: '', rows: null, from: '', older: false, away: '', signs: false, hint: false, mark: rs().log.length }); if (todo) { delete W.todo[T.room]; setTimeout(() => way().id === 'w3' && todo.fn()); } },
    view: () => { fresh(); return windowOf({ door: W.hint ? 'open' : true, mid: W.page === 'book' ? bookHTML() : W.page === 'all' ? allHTML() : undefined, right: chat() }); },
    said: heard,
    /* something was taken back: what the conversation and the book say about it changes before both are drawn again */
    update: (what) => {
      if (what !== 'undone') return; fresh(); const n = rs().log.length; delete W.todo[T.room]; pull((x) => x.k !== 'dots' && !x.card && x.k !== 'ask'); W.mark = Math.min(W.mark, n);
      said().filter((x) => x.k === 'done' && !x.undone && x.n > n).forEach((x) => { x.undone = true; const i = said().indexOf(x); if (said()[i + 1]?.ack) said().splice(i + 1, 1); });
      (W.book[T.room] || []).forEach((e) => { if (e.n > n) e.gone = e.n; else if (e.gone > n) e.gone = 0; }); if (isNew()) Object.assign(W, { begin: null, modeNo: false, setup: 'open', down: begun() }); W.seen[T.room] = said().length;
    },
    mounted: (l, what) => {
      if (W.page) $$('.p-hd [data-emblem]', l).forEach((e) => e.removeAttribute('data-tip')); else $$('.z-nm,.p-nm', l).forEach((e) => Object.assign(e.dataset, { tip: 'Raumbuch öffnen', side: 'right' }));
      const s = comeIn1(l); if (W.down) { s.scrollTop = 1e5; W.down = false; } edge(s);
      const tidying = !!W.keepY; if (W.keepY) { const b = $('.w3-tidy', l), k2 = $('[data-scroll=book]', l); if (b && k2) k2.scrollTop += rect(b).y - W.keepY; W.keepY = 0; }
      const says = T.room + inShort(), turned = W.says && W.says !== says && W.says.startsWith(T.room); W.says = says; if (system) return;
      if (W.flies) { const f = W.flies; W.flies = null; f.forEach((x, i) => carry(l, x, i * 80, 560)); } if (W.fly) { const f = W.fly; W.fly = null; if (what === 'changed') carry(l, f); }
      if (W.gone) { const g = W.gone, e = $('.w3-en .w3-eo', l); W.gone = null; if (e && !calm()) { const d = ghost(l, { ...g.from, w: Math.min(60, g.from.h), h: Math.min(60, g.from.h) }, g.id); e.style.opacity = 0; flyTo(d, rect(e), 700).then(() => { e.style.opacity = ''; }); d.remove(); } }
      if (what === 'page') flip(l); if (what === 'pagein' || W.in) appear(l, '.w3-fa,.w3-app,.w3-kh,.w3-gr'); W.in = false; if (turned && ['changed', 'undone', 'movedin'].includes(what)) flash(l);
      if (['open', 'room', 'focus', 'close', 'draft'].includes(what) && !W.page) return toChat();
      /* the button that was pressed is gone: go on where the work goes on */
      if (['talk', 'changed', 'undone', 'page', 'pagein', 'kept', 'movedin'].includes(what) && !l.contains(document.activeElement)) (W.page && what !== 'talk' ? (tidying && $('[data-put]', l)) || $('[data-up],[data-book],[data-close]', l) : $('#say', l))?.focus({ preventScroll: true });
    },
    click: (e, c) => {
      let x; fresh();
      if ((x = c('[data-offer]'))) { const p = rs().picks; p[x.dataset.offer] = !p[x.dataset.offer]; return paint('pick'); }
      if ((x = c('[data-pick]'))) { const from = rect(x), n = x.dataset.pick; rs().emblem = n === ROOM[T.room].emblem ? null : n; paint('sign'); const to = $('.z-bd.one .z-sg,.s-rail .on .z-sg,.p-hp .em', view()), el = $(`[data-pick="${n}"] svg`, view()); if (to && el && from) flyTo(el, rect(to), 460).then(() => pop(to)); return; }
      if (c('[data-take]')) return take(); if (c('[data-later]')) { shelve(); W.setup = 'line'; return paint('talk'); } if (c('[data-look]')) { shelve(); W.setup = 'open'; W.down = begun(); return paint('talk'); }
      if (c('[data-yes]')) return accept(); if (c('[data-no]')) return refuse(); if (c('[data-once]')) return once(); if (c('[data-session]')) return once(true); if (c('[data-deny]')) return deny(); if (c('[data-always]')) return always(); if (c('[data-third]')) return third(); if ((x = c('[data-choose]'))) return choose(x.dataset.choose);
      if (c('[data-also]')) { const o = openOne()?.o; if (o) o.tick = !o.tick; return paint('pick'); } if (c('[data-why]')) { const o = openOne()?.o; if (o) o.whyShown = true; W.down = true; return paint('talk'); }
      if (c('[data-wrong]')) { const o = openOne()?.o; if (!o) return; said().pop(); return reply({ k: 'choose', lead: 'Was meinst du stattdessen?', text: o.text, ids: (sayOf(o.id, o.text).meant || ['skill:mail', 'skill:kalender', 'skill:teams']).filter((id) => id !== o.id).slice(0, 2) }); }
      if ((x = c('[data-say]'))) return sendThis(x.dataset.say); if (c('[data-door]')) { W.hint = !W.hint; W.page = ''; return paint('focus'); }
      if (c('[data-page]')) return page(W.page === 'book' ? '' : 'book'); if (c('[data-close]')) return page(''); if (c('[data-all]') || c('[data-up]')) return page('all'); if (c('[data-book]')) return page('book'); if ((x = c('[data-open]'))) return page('all', x.dataset.open);
      if (c('[data-older]')) { W.older = !W.older; return paint('older'); } if ((x = c('[data-gone]'))) { W.away = W.away === x.dataset.gone ? '' : x.dataset.gone; return paint('older'); } if (c('[data-signs]')) { W.signs = !W.signs; return paint('signs'); }
      if ((x = c('[data-flip]'))) { const id = x.dataset.flip; if (isOn(id)) { note1(id, { off: [id] }); return turnOff(id); } return askSystem(id, () => { note1(id); turnOn(id); }); }
      if ((x = c('[data-base]'))) { const id = x.dataset.base; return askSystem(id, () => { note1(id, { base: true }); if (id === MODE) turnOff(id); else turnOn(id); }); } if (c('[data-mode]')) { const on = !!rs().mode; note1(MODE, { base: on }); return on ? turnOff('mode:' + rs().mode) : turnOn(MODE); }
      if ((x = c('[data-stop]'))) { if (x.dataset.stop !== rs().server) setServer(x.dataset.stop); return; } if (c('[data-strict]')) { note1(MODE); return turnOn(MODE); }
      if ((x = c('[data-takeback]'))) { const id = x.dataset.takeback; note1(id, { off: [id] }); return turnOff(id); } if ((x = c('[data-fetch]'))) { const id = x.dataset.fetch, from = rect($('.w3-eo', x.closest('.w3-en') || x) || x); return askSystem(id, () => { note1(id); W.fly = { from, id }; turnOn(id); }); }
      if ((x = c('[data-forget]'))) { W.book[T.room][+x.dataset.forget].gone = rs().log.length + 1; return change('Wieder vergessen', (m) => { m.folder = m.folder.map((t) => (t.id === MEM ? { ...t, count: t.count - 1 } : t)).filter((t) => t.id !== MEM || t.count > 0); }); }
      if (c('[data-put]')) return away([idle()[0]]); if (c('[data-putall]')) return away(idle()); if (c('[data-keep]')) { const id = idle()[0]; W.tidied[T.room] = true; (W.kept[T.room] ||= new Set()).add(id); W.keepY = rect($('.w3-tidy', view())).y; return paint('kept'); }
      if (W.hint && !c('.w3-hint,.s-comp')) { W.hint = false; paint('hint'); }
    },
    key: (e) => {
      if (!W) return; if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'j') { e.preventDefault(); W.hint = !W.hint; W.page = ''; return paint('focus'); }
      if (e.key !== 'Escape') return; if (W.hint) { W.hint = false; return paint('focus'); } if (W.page === 'all' && W.kind) return page('all'); if (W.page === 'all' && W.from === 'book') return page('book'); if (W.page) page('');
    },
  });
  /* text that runs under the head of the chat gets an edge */
  const edge = (e) => e?.closest('.right')?.classList.toggle('w3-over', e.scrollTop > 2);
  stage.addEventListener('scroll', (e) => { if (e.target.matches?.('.w3 .s-msgs')) edge(e.target); }, true);
  /* Esc also works while the cursor is in the message field, and ⌘ J; the examples under the mockup go straight into the conversation */
  $('#cap').addEventListener('click', (e) => { const b = e.target.closest('[data-w3]'); if (!b || system) return; if (W?.page) W.page = ''; sendThis(b.dataset.w3); });
}
