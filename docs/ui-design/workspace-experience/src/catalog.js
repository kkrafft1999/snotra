/* Everything a well-used installation could hold. Names and amounts are made up.
   The kinds and their colours are those of docs/architecture/agent-text-sources.svg, see ALIGNMENT.md. */

/* ---- the kinds: one row per source of the graphic, one compartment in the complete view, always in this order ----
   id | name (heading) | sub | sym | cls (colour) | when: 'immer' at every message, 'bedarf' on demand, 'app' settings | marks: 'asks', 'net' */
const KINDS = [
  ['memory', 'Fakten', 'Gedächtnis', 'memory', 'k-fact', 'immer', []],
  ['rules', 'Regeln', '„wenn …, dann …“', 'rules', 'k-rule', 'immer', []],
  ['skill', 'Abläufe', 'Skills, Schritt für Schritt', 'skill', 'k-proc', 'immer', []],
  ['agents', 'AGENTS.md', 'Projektanweisungen', 'agents', 'k-instr', 'immer', []],
  ['files', 'Dateien', 'lesen, suchen, schreiben', 'files', 'k-data', 'bedarf', []],
  ['shell', 'Befehle', 'Programme und Python', 'shell', 'k-data', 'bedarf', ['asks']],
  ['web', 'Web', 'suchen und Seiten lesen', 'web', 'k-data', 'bedarf', ['asks', 'net']],
  ['mcp', 'MCP-Server', 'Werkzeuge anderer Dienste', 'mcp', 'k-data', 'bedarf', ['asks', 'net']],
  ['image', 'Bilder', 'aus einer Beschreibung', 'image', 'k-data', 'bedarf', ['asks', 'net']],
  ['chats', 'Frühere Chats', 'dieses Raums und anderer Räume', 'chats', 'k-conv', 'bedarf', []],
  ['app', 'Einstellungen', 'Modus, Modell, Sandbox', 'mode', 'k-app', 'app', []],
].map(([id, name, sub, sym, cls, when, marks]) => ({ id, name, sub, sym, cls, when, marks }));
const COLUMNS = [['immer', 'Immer dabei', 'liest Snotra bei jeder Nachricht mit'], ['bedarf', 'Bei Bedarf', 'holt sich Snotra, wenn es passt'], ['app', 'Einstellungen', '']];
/* every type of thing: its kind, what one is called, what several are called. What you allowed is the reach of a source: a folder outside
   belongs to the files, programs, addresses and variables belong to the commands. They keep their own symbol, in the colour of the kind */
const TYPES = {
  memory: ['memory', 'Gedächtnis', 'Gedächtnis'], rules: ['rules', 'Regel', 'Regeln'], skill: ['skill', 'Skill', 'Skills'], agents: ['agents', 'AGENTS.md', 'AGENTS.md'],
  files: ['files', 'Werkzeug', 'Werkzeuge'], folder: ['files', 'Ordner', 'Ordner nebenan'],
  shell: ['shell', 'Werkzeug', 'Werkzeuge'], python: ['shell', 'Werkzeug', 'Werkzeuge'], program: ['shell', 'Programm', 'Programme'], host: ['shell', 'Adresse', 'Adressen'], env: ['shell', 'Variable', 'Variablen'],
  web: ['web', 'Werkzeug', 'Werkzeuge'], mcp: ['mcp', 'Server', 'Server'], image: ['image', 'Werkzeug', 'Werkzeuge'], chats: ['chats', 'Chats', 'Chats'],
  mode: ['app', 'Modus', 'Modus'], model: ['app', 'Modell', 'Modell'], sandbox: ['app', 'Sandbox', 'Sandbox'], phone: ['app', 'Handy', 'Handy'],
};
/* the kind of a type, a thing or an id, as its row of KINDS: kindOf('host').name is 'Befehle' */
const kindOf = (x) => { const type = (x.type || x).split(':')[0]; return KINDS.find((k) => k.id === (TYPES[type]?.[0] ?? type)); };
/* the words people say for a kind, or for one type of it: [type, words] */
const KINDWORDS = [['memory', 'fakten fakt gedachtnis gemerktes'], ['rules', 'regeln regel'], ['skill', 'ablaufe ablauf skills skill'], ['agents', 'agents.md agents projektanweisungen projektanweisung anweisungen anweisung'],
  ['files', 'dateien datei'], ['folder', 'ordner verzeichnis nebenan'], ['shell', 'befehle befehl'], ['program', 'programme programm'], ['host', 'adressen adresse verbindungen verbindung'], ['env', 'variablen variable umgebungsvariablen'],
  ['web', 'web'], ['mcp', 'mcp mcp-server server'], ['image', 'bilder bild'], ['chats', 'chats chat verlauf'], ['app', 'einstellungen einstellung'], ['model', 'modell'], ['sandbox', 'sandbox']].map(([type, w]) => ({ type, words: w.split(' ') }));

/* type | name | effect, as a verb | what it does | everyday words | on everywhere 1/0 | a rule that is always read along */
const CATALOG_SRC = `skill|pdf|PDFs lesen und füllen|PDF-Dateien lesen, teilen und Formulare füllen|formular scan|1|
skill|xlsx|Tabellen lesen und rechnen|Excel-Tabellen lesen, rechnen und schreiben|tabelle excel preisliste rechnen|1|
skill|docx|Word-Dateien lesen und schreiben|Word-Dokumente lesen und nach Vorlage schreiben|word brief aushang vorlage dokument|0|
skill|pptx|Folien bauen|Folien aus einer Gliederung bauen|powerpoint präsentation vortrag folie|0|
skill|md-zu-pdf|Markdown als PDF ausgeben|Aus Markdown ein PDF im Hausstil machen|drucken export umwandeln|0|
skill|md-zu-word|Markdown als Word ausgeben|Aus Markdown ein Word-Dokument machen|export umwandeln word|0|
skill|kalender|Termine lesen und eintragen|Termine auflisten, freie Zeiten finden, Einladungen vorbereiten|termin outlook besprechung einladung meeting|0|
skill|mail|Mails suchen und entwerfen|Mails suchen, zusammenfassen und als Entwurf ablegen|post outlook postfach nachricht antworten email emails|0|
skill|teams|Teams-Nachrichten lesen|Nachrichten und Mitschriften aus Teams lesen|chat besprechung nachricht|0|
skill|aufgaben|Aufgaben anlegen und abhaken|Aufgabenlisten lesen, anlegen und abhaken|todo liste erledigen|1|
skill|protokoll|Protokolle schreiben|Aus einer Mitschrift ein Protokoll machen|besprechung meeting mitschrift|0|
skill|zeiterfassung|Zeiten buchen|Stunden auf Projekte buchen|arbeitszeit stunden projekt|0|
skill|jira-stand|Stand eines Tickets zusammenfassen|Den Stand eines Tickets und die letzten Kommentare zusammenfassen|ticket vorgang jira|0|
skill|wiki-export|Wiki-Seiten holen|Eine Confluence-Seite als Markdown holen|wiki confluence seite|0|
skill|gitlab|Merge Requests anlegen|Merge Requests, Issues und Pipelines bearbeiten|git code merge request|0|
skill|git-hilfe|Git erklären und ausführen|Änderungen holen, festhalten und hochladen, Schritt für Schritt|commit branch konflikt|0|
skill|go-richtlinien|Go-Code schreiben|Regeln und Werkzeuge für Go-Projekte|golang programmieren|0|
skill|code-pruefen|Änderungen prüfen|Eine Änderung nach festen Punkten prüfen|review merge code|0|
skill|infografik|Schaubilder zeichnen|Schaubilder als SVG zeichnen|diagramm grafik bild|0|
skill|illustration|Bildaufträge schreiben|Aufträge für Illustrationen im Hausstil schreiben|bild zeichnung grafik|0|
skill|notizen|Notizen ablegen|Notizen im Ordner notizen ablegen|merken zettel|1|
skill|ausfragen|Pläne hinterfragen|Rückfragen stellen, bis ein Plan steht|plan interview klären|0|
skill|interview|Interviews vorbereiten|Fragen für ein Interview sammeln und ordnen|gespräch fragen leitfaden|0|
skill|recherche|Quellen sammeln|Quellen suchen, vergleichen und mit Beleg zusammenfassen|suchen internet quelle|0|
skill|snotra-hilfe|Fragen zu Snotra beantworten|Das Handbuch von Snotra kennen|hilfe anleitung|1|
skill|snotra-merken|Gemerktes aufräumen|Aufräumen, was Snotra sich merkt|gedächtnis erinnern|1|
skill|snotra-skills|Skills schreiben|Neue Skills schreiben und prüfen|skill anlegen|1|
mcp|Jira und Confluence|Tickets und Wiki bearbeiten|Tickets und Wiki-Seiten ansehen und ändern, 60 Werkzeuge|ticket wiki jira confluence vorgang|1|
mcp|Zeiterfassung|Gebuchte Zeiten abrufen|Projekte und gebuchte Zeiten, 3 Werkzeuge|stunden buchen arbeitszeit|0|
files|Lesen und Suchen|Dateien lesen und durchsuchen|Dateien im Raum lesen, suchen und vergleichen|datei finden öffnen|1|
files|Schreiben|Dateien anlegen und ändern|Dateien im Raum anlegen und ändern|datei speichern|1|
shell|Befehle|Befehle ausführen|Befehle in der Shell ausführen|kommando konsole shell|1|
shell|Python|Rechnen und auswerten|Rechnen und Daten auswerten mit Python|rechnen statistik auswertung|1|
web|Websuche|Im Internet suchen|Im Internet suchen und Treffer lesen|internet google netz suchen recherche|1|
web|Seiten abrufen|Eine Webseite lesen|Eine Webseite lesen, deren Adresse du nennst|internet url link|1|
image|Bilder erzeugen|Bilder malen lassen|Bilder aus einer Beschreibung erzeugen|bild foto zeichnen malen grafik|0|
chats|Chats dieses Raums|Hier früher Besprochenes nachlesen|Frühere Gespräche in diesem Raum durchsuchen|verlauf erinnern|1|
chats|Chats anderer Räume|In anderen Räumen nachlesen|Frühere Gespräche aus anderen Räumen lesen|verlauf erinnern|0|
program|git|Änderungen holen und hochladen|Darf das Repository auf dem Server erreichen|code|1|
program|gh|GitHub bedienen|Issues und Pull Requests auf GitHub|github code|0|
program|glab|GitLab bedienen|Merge Requests und Pipelines auf GitLab|gitlab code|0|
program|npm|JavaScript-Pakete holen|Pakete für JavaScript holen|node paket|1|
program|node|JavaScript ausführen|Skripte ausführen|javascript|1|
program|pandoc|Dokumente umwandeln|Dokumente von einem Format ins andere umwandeln|word pdf umwandeln|1|
program|ffmpeg|Ton und Video umwandeln|Ton und Video schneiden und umwandeln|video ton schneiden musik audio film|0|
program|gnuplot|Diagramme zeichnen|Diagramme aus Daten zeichnen|diagramm kurve|0|
program|exiftool|Angaben in Fotos lesen|Ort, Zeit und Kamera aus Fotos lesen|foto ort kamera|0|
host|pypi.org|Python-Pakete laden|Pakete für Python|python paket|1|
host|registry.npmjs.org|JavaScript-Pakete laden|Pakete für JavaScript|node paket|1|
host|wetter.example.com|Wetterdaten laden|Wetterdaten|regen temperatur vorhersage|0|
rules|ton-und-anrede|Du statt Sie, kurze Sätze|Du statt Sie, kurze Sätze|schreiben sprache stil|1|immer
rules|deutsch-im-chat|Antworten auf Deutsch|Antworten auf Deutsch|sprache|1|immer
rules|datumsformat|Datum immer als 2026-12-22|Datum immer als 2026-12-22|zeit|1|
rules|quellen-nennen|Jede Zahl mit Quelle|Jede Zahl mit Quelle|beleg zitat|1|
rules|kommas-statt-striche|Kommas statt langer Striche|Kommas und Punkte statt langer Striche|schreiben stil|1|
rules|vor-loeschen-fragen|Nie ohne Rückfrage löschen|Nie ohne Rückfrage löschen|papierkorb|1|immer
rules|dateinamen|Kleinbuchstaben und Bindestriche|Dateinamen klein und mit Bindestrich|name ablage|1|
rules|tabellen-schlicht|Höchstens fünf Spalten|Tabellen mit höchstens fünf Spalten|excel darstellung|1|
rules|mails-als-entwurf|Mails nur als Entwurf|Mails nur als Entwurf ablegen|post senden|1|immer
rules|commit-text|Commits auf Englisch|Commits auf Englisch, Betreff bis 60 Zeichen|git code|1|
rules|vertraulich|Keine Namen nach draußen|Keine Namen nach draußen geben|geheim datenschutz|1|immer
rules|tests-zuerst|Erst der Test, dann der Code|Erst der Test, dann der Code|programmieren|0|
rules|go-stil|Fehler einwickeln|Fehler einwickeln, Kontext durchreichen|golang|0|
rules|protokoll-aufbau|Beschlüsse zuerst|Protokolle: Beschlüsse zuerst, dann Aufgaben|besprechung|0|
rules|preise-mit-einheit|Preise immer mit Einheit|Preise immer mit Einheit|preisliste laden|0|
agents|AGENTS.md für alle Räume|Hält sich an deine Anweisungen für alle Räume|Projektanweisungen, die in jedem Raum gelten|anweisungen projekt agents|1|
memory|Gedächtnis für alle Räume|Weiß, was überall gilt|Fakten, die in jedem Raum gelten|merken erinnern gemerkt|1|
mode|Immer fragen|Bei jedem Schritt fragen|Fragt bei jedem Schritt, überall gilt der Modus Intelligent|nachfragen rechte berechtigung modus erlaubnis rückfrage bestätigen vorsicht intelligent|0|`;
const thing = (id, o) => { const i = id.indexOf(':'), type = id.slice(0, i); return { type, name: id.slice(i + 1), effect: '', desc: '', words: '', base: false, always: false, ...o, id, fach: kindOf(type).id }; };
const CATALOG = CATALOG_SRC.split('\n').map((l) => { const [type, name, effect, desc, words, on, always] = l.split('|'); return thing(`${type}:${name}`, { effect, desc, words, base: on === '1', always: always === 'immer' }); });
/* the big server: 60 tools, 9 of them on everywhere (chosen by hand). r reads, w writes, d deletes */
const SERVER = { id: 'mcp:Jira und Confluence', total: { r: 34, w: 23, d: 3 }, on: { r: 6, w: 3, d: 0 }, parts: [['Jira', 38], ['Confluence', 22]],
  onNames: ['Ticket lesen', 'Tickets suchen', 'Seite lesen', 'Seiten suchen', 'Kommentare lesen', 'Anhänge lesen', 'Kommentar schreiben', 'Ticket ändern', 'Seite ändern'] };
/* the compartments of the complete view are the kinds */
const FAECHER = KINDS;

const own = (type, list) => list.map(([name, effect, o]) => thing(`${type}:${name}`, { effect, desc: effect, ...o }));
const itsMemory = (count) => own('memory', [['Gedächtnis dieses Raums', 'Weiß, was hier schon geklärt ist', { count }]]), itsAgents = () => own('agents', [['AGENTS.md', 'Hält sich an die Projektanweisungen']]);
/* what differs in the example rooms. folder = the folder brought it, given = you allowed it; when = only where the app knows it */
const SETUPS = {
  /* new: six Word files, a price list, a shared library, AGENTS.md naming a folder next door */
  hofladen: { folder: itsAgents(), given: [], here: [], off: [], mode: null },
  /* the big one: 25 things of its own, a memory, AGENTS.md and two differences */
  kundenportal: {
    folder: [...itsMemory(12), ...own('rules', [['code-stil', 'Code nach Hausregeln'], ['texte-oberflaeche', 'Kurze Texte in der Oberfläche'], ['keine-kundendaten', 'Keine echten Kundendaten', { always: true }], ['branch-namen', 'Branches nach Muster'], ['tests-pflicht', 'Keine Änderung ohne Test'], ['barrierefrei', 'Barrierefrei bauen']]),
      ...own('skill', [['mr-review', 'Merge Requests prüfen'], ['komponenten', 'Bausteine der Oberfläche kennen'], ['api-doku', 'Schnittstellen beschreiben'], ['testdaten', 'Testdaten erzeugen'], ['release-notizen', 'Release-Notizen schreiben'], ['styleguide', 'Farben und Schriften kennen'], ['uebersetzung', 'Texte übersetzen'], ['fehlerbericht', 'Fehler beschreiben'], ['vertragstexte', 'Vertragstexte nach Muster schreiben']]), ...itsAgents()],
    given: [...own('host', [['gitlab.example.com', 'GitLab erreichen'], ['styleguide.example.com', 'Bausteine laden'], ['test.example.com', 'Testserver erreichen'], ['schriften.example.com', 'Schriften laden'], ['pakete.example.com', 'Pakete laden']]), ...own('folder', [['../styleguide', 'Nebenan lesen'], ['../schriften', 'Nebenan lesen'], ['../vertragsmuster', 'Nebenan lesen']])],
    here: ['program:glab', 'program:ffmpeg'], off: ['web:Websuche'], mode: 'Immer fragen', unused: ['program:ffmpeg', 'host:schriften.example.com', 'folder:../vertragsmuster'], when: { 'program:glab': '4. Dezember, im Chat erlaubt', 'web:Websuche': '3. November' } },
  gartenplaner: { folder: [...itsMemory(4), ...own('skill', [['pflanzplan', 'Beete planen']])], given: [], here: ['host:wetter.example.com', 'program:gnuplot'], off: [], mode: null, when: { 'program:gnuplot': '18. Dezember, im Chat erlaubt' } },
  'steuer-2026': { folder: own('rules', [['belege-ablegen', 'Belege nach Monat ablegen']]), given: [], here: [], off: ['web:Websuche', 'web:Seiten abrufen', 'host:pypi.org'], mode: 'Immer fragen' },
  segelschein: { folder: [], given: [], here: [], off: [], mode: null },
};
/* what Snotra offers for the new room; pre = ticked. Only what restricts or is harmless is ticked */
const OFFERS = [
  { key: 'docx', id: 'skill:docx', effect: 'Word-Dateien lesen und schreiben', why: 'Skill docx, weil 6 Word-Dateien in aushaenge liegen', pre: true },
  { key: 'mode', id: 'mode:Immer fragen', effect: 'Bei jedem Schritt fragen', why: 'Andere sehen in der geteilten Bibliothek jede Änderung', pre: true },
  { key: 'fotos', id: 'folder:../hofladen-fotos', effect: 'Fotos von nebenan lesen', why: 'AGENTS.md verweist auf ../hofladen-fotos. Liegt außerhalb, deshalb entscheidest du.', pre: false },
];
const ALREADY = { id: 'skill:xlsx', text: 'Für die Preisliste ist xlsx schon da.' };
