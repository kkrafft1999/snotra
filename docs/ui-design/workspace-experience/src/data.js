/* Rooms. Furnishing grammar: type:name, a trailing * = only here, a leading - = off here.
   The kinds, their names and colours are those of docs/architecture/agent-text-sources.svg (ALIGNMENT.md): [name, types, colour]. What you
   allowed is the reach of a source: a folder outside belongs to the files; programs, addresses and variables belong to the commands. */
const AREAS = [
  ['Fakten', ['memory'], 'k-fact'], ['Regeln', ['rules'], 'k-rule'], ['Abläufe', ['skill'], 'k-proc'], ['AGENTS.md', ['agents'], 'k-instr'],
  ['Dateien', ['files', 'folder'], 'k-data'], ['Befehle', ['shell', 'python', 'program', 'host', 'env'], 'k-data'], ['Web', ['web'], 'k-data'], ['MCP-Server', ['mcp'], 'k-data'], ['Bilder', ['image'], 'k-data'],
  ['Frühere Chats', ['chats'], 'k-conv'], ['Einstellungen', ['mode', 'model', 'sandbox', 'phone'], 'k-app'],
];
const KIND_CLS = Object.fromEntries(AREAS.flatMap(([, types, cls]) => types.map((t) => [t, cls])));
/* what one thing of a type is called */
const TYPE_DE = { folder: 'Ordner nebenan', files: 'Dateien', shell: 'Befehle', python: 'Befehle', web: 'Websuche', image: 'Bilder erzeugen', mcp: 'MCP-Server', program: 'Programm', env: 'Variablen', agents: 'Projektanweisungen', skill: 'Skill', rules: 'Regel', memory: 'Gedächtnis', host: 'Adresse', chats: 'Frühere Chats', phone: 'Handy', mode: 'Modus', model: 'Modell', sandbox: 'Sandbox' };
/* in a room with very much, several things of one type stand together, as on the setup page: two by their names, more as "9 Skills" */
const MANY_DE = { skill: 'Skills', rules: 'Regeln', folder: 'Ordner', program: 'Programme', host: 'Adressen', mcp: 'Server' };
const together = (l) => { if (l.length < 7) return l; const by = {}; l.forEach((i) => (by[i.type] ??= []).push(i)); return Object.values(by).flatMap((g) => { if (g.length < 2 || !MANY_DE[g[0].type]) return g; const names = g.map((i) => i.name).join(', '), sum = `${g.length} ${MANY_DE[g[0].type]}`; return [{ ...g[0], n: g.length, name: g.length < 3 ? names : sum, sub: g.length < 3 ? sum : names }]; }); };
/* on in every room, in the order of the kinds */
const BASE = 'memory:Gedächtnis_für_alle_Räume rules:Regeln_für_alle_Räume skill:pdf skill:xlsx skill:notizen files:Dateien shell:Befehle host:pypi.org web:Websuche mode:Intelligent model:gpt-5 sandbox:Sandbox';
/* AGENTS.md lies in the folder, so it is always the room's own */
const parseItems = (s) => s.split(' ').filter(Boolean).map((t) => { const off = t[0] === '-', [type, name] = t.replace(/^-|\*$/g, '').split(':'), own = t.endsWith('*') || type === 'agents'; return { type, name: (name || TYPE_DE[type]).replace(/_/g, ' '), own, off }; });
const furnish = (extra = '') => { const add = parseItems(extra), base = parseItems(BASE).filter((b) => !add.some((a) => (a.off && a.type === b.type && a.name === b.name) || (a.own && ['mode', 'model'].includes(a.type) && a.type === b.type))); return base.concat(add); };
const ul = (...x) => `<ul>${x.map((t) => `<li>${t}</li>`).join('')}</ul>`;

const RICH = [
  { id: 'gartenplaner', emblem: 'plant', tint: 2, path: '~/Projekte', when: 'heute, 09:12', group: 'Diese Woche', last: 'Du hast die Sommeraussaat für Beet 3 geplant.', extra: 'program:gnuplot* host:wetter.example.com* skill:pflanzplan* memory:4_Fakten*',
    tree: 'd notizen,d src,f beete.json,f pflanzen.csv,f README.md,s sommer-2026.md', file: 'sommer-2026.md', changed: 'pflanzen.csv', open: 'Fruchtfolge für Beet 1',
    doc: `<h1>Sommer 2026</h1><p>Was ab Juni in welches Beet kommt, wenn die Frühkartoffeln draußen sind.</p><h2>Beet 3</h2>${ul('Mangold, zwei Reihen, Abstand 30 cm', 'Buschbohnen ab 10. Juni', 'Feldsalat als Nachsaat im August')}<h2>Offen</h2><p>Die Fruchtfolge für Beet 1 fehlt noch. Dort standen zwei Jahre lang Tomaten.</p>`,
    q: 'Passt der Mangold noch in Beet 3?', a: 'Ja, zwei Reihen passen. Bei 30 cm Abstand bleiben am Rand <b>40 cm</b> frei, genug für die Buschbohnen ab dem 10. Juni.', tool: '2 Dateien gelesen', ask: ['curl', 'Darf curl auf wetter.example.com zugreifen?'] },
  { id: 'kundenportal', emblem: 'globe', tint: 1, path: '~/Projekte', when: 'gestern, 17:40', group: 'Diese Woche', state: 'works', last: 'Snotra prüft gerade die Links in docs.', extra: 'folder:../styleguide* host:gitlab.example.com* env:3_Variablen* mcp:GitLab* skill:mr-review* skill:styleguide* rules:code-stil* memory:12_Fakten* agents:AGENTS.md',
    tree: 'd docs,d src,d tests,f AGENTS.md,f package.json,s README.md', file: 'README.md', changed: 'docs/export.md', open: 'Merge Request für die Rechnungsliste',
    doc: `<h1>Kundenportal</h1><p>Oberfläche für Verträge, Rechnungen und Meldungen.</p><h2>Loslegen</h2>${ul('Abhängigkeiten holen und den Testserver starten', 'Änderungen gehen als Merge Request nach GitLab')}<h2>Stand</h2><p>Die Rechnungsliste ist fertig. Der Export als PDF wartet auf die Schriften aus dem Styleguide.</p>`,
    q: 'Leg den Merge Request für die Rechnungsliste an.', a: 'Der Branch ist gepusht. Für den Merge Request brauche ich <code>glab</code> mit Zugriff auf GitLab.', tool: '4 Befehle ausgeführt', ask: ['glab', 'Darf glab auf gitlab.example.com zugreifen?'] },
  { id: 'messestand-2027', emblem: 'flag', tint: 3, path: '~/Dokumente', when: 'gestern, 11:05', group: 'Diese Woche', state: 'asks', last: 'Snotra wartet auf deine Antwort zum Transport.', extra: 'folder:../messefotos* image:Bilder_erzeugen* skill:docx*',
    tree: 'd angebote,d fotos,f budget.xlsx,f standplan.pdf,s ablauf.md', file: 'ablauf.md', changed: 'budget.xlsx', open: 'Transportkosten für die Stellwände',
    doc: `<h1>Ablauf</h1><p>Aufbau am 2. März ab 7 Uhr, Halle 5, Stand C12.</p><h2>Aufbau</h2>${ul('Stellwände und Strom bis 10 Uhr', 'Bildschirme ab 11 Uhr', 'Probelauf der Vorführung um 15 Uhr')}<h2>Noch zu klären</h2><p>Zwei Angebote für die Stellwände liegen vor, eines ohne Transport.</p>`,
    q: 'Vergleiche die beiden Angebote für die Stellwände.', a: 'Das zweite ist günstiger, aber ohne Transport. Soll ich die Transportkosten <b>mit 380 €</b> ansetzen?', tool: '2 Dateien gelesen', ask: ['curl', 'Darf curl auf spedition.example.com zugreifen?'] },
  { id: 'steuer-2026', emblem: 'safe', tint: 5, path: '~/Dokumente', when: '14. Dezember', group: 'Dezember', last: 'Du hast die Belege für Oktober einsortiert.', extra: '-web:Websuche -host:pypi.org mode:Immer_fragen* rules:belege-ablegen*',
    tree: 'd belege,d bescheide,f fahrten.csv,s uebersicht.md', file: 'uebersicht.md', changed: 'fahrten.csv', open: 'Spendenquittung',
    doc: `<h1>Übersicht 2026</h1><p>Alles, was in die Erklärung muss, nach Monaten.</p><h2>Fertig</h2>${ul('Belege Januar bis Oktober', 'Fahrten bis einschließlich November')}<h2>Fehlt</h2><p>Die Spendenquittung und der Beleg für den neuen Bildschirm.</p>`,
    q: 'Welche Belege fehlen mir noch?', a: 'Zwei: die <b>Spendenquittung</b> und die Rechnung für den Bildschirm vom 3. November.', tool: '31 Dateien gelesen', ask: ['pdftotext', 'Darf pdftotext deine Belege lesen?'] },
  { id: 'werkstattbuch', emblem: 'bike', tint: 6, path: '~/Dokumente', when: '9. Dezember', group: 'Dezember', last: 'Du hast die Anleitung für die Nabe ergänzt.', extra: 'program:ffmpeg* image:Bilder_erzeugen*',
    tree: 'd anleitungen,d fotos,f teileliste.csv,s nabe.md', file: 'nabe.md', changed: 'teileliste.csv', open: 'Foto vom Konus',
    doc: `<h1>Nabe hinten</h1><p>Lager tauschen, ohne das Laufrad auszuspeichen.</p><h2>Werkzeug</h2>${ul('Konusschlüssel 15 und 17', 'Fett, Lappen, neue Kugeln')}<h2>Schritte</h2><p>Kassette ab, Kontermutter lösen, Konus herausdrehen. Die Kugeln fallen dabei heraus.</p>`,
    q: 'Welche Kugeln brauche ich für die Nabe?', a: 'Neun Stück je Seite, <b>1/4 Zoll</b>. In der Teileliste sind noch 14 auf Lager.', tool: '1 Datei gelesen', ask: ['ffmpeg', 'Darf ffmpeg die Fotos verkleinern?'] },
];
/* tint is the number of the outline in "Zeichen", 1 to 6, not a colour: no two rooms have the same pair of emblem and outline.
   id | emblem | tint | parent | when | group | last | file | question | extra furnishing */
const MORE = `vortrag-ki-forum|mic|4|~/Dokumente|gestern, 08:20|Diese Woche|Du hast die Einleitung auf drei Minuten gekürzt.|gliederung.md|Wie lange dauert die Einleitung jetzt?|skill:pptx*
familienfotos|camera|3|~/Bilder|Sonntag, 20:14|Diese Woche|Snotra hat 212 Fotos nach Orten sortiert.|orte.md|Welche Fotos haben keinen Ort?|program:exiftool*
snotra|rocket|1|~/Projekte|Sonntag, 16:02|Diese Woche|Du hast das Kreuz im Ordnermenü abgenommen.|README.md|Was fehlt noch für das nächste Release?|program:gh* host:github.com* mcp:GitHub* skill:release* agents:AGENTS.md
haushaltsbuch|clock|5|~/Dokumente|12. Dezember|Dezember|Du hast den November abgeschlossen.|2026.csv|Wo haben wir im November mehr ausgegeben?|-web:Websuche
angebot-rahmenvertrag-energieversorger-sued-2027|chess|1|~/Dokumente/angebote|11. Dezember|Dezember|Du hast die Tagessätze in Abschnitt 4 angepasst.|angebot.md|Passt der Abschnitt 4 zu den neuen Tagessätzen?|skill:docx* mode:Immer_fragen* rules:preise-netto*
schottland-rundreise|tent|6|~/Dokumente/reisen|10. Dezember|Dezember|Snotra hat die Fähre nach Mull verglichen.|route.md|Welche Fähre passt am Dienstag?|host:ferry.example.com* memory:6_Fakten*
gitarrenkurs|guitar|3|~/Dokumente|8. Dezember|Dezember|Du hast Lektion 7 mit den Barrégriffen begonnen.|lektion-07.md|Welche Griffe übe ich diese Woche?|
rezepte|teapot|4|~/Dokumente|6. Dezember|Dezember|Du hast den Stollen auf 1,5 kg umgerechnet.|stollen.md|Rechne den Stollen auf 1,5 kg um.|image:Bilder_erzeugen*
vereinsheft-herbst|typewriter|2|~/OneDrive/verein|5. Dezember|Dezember|Du hast den Bericht vom Sommerfest gekürzt.|sommerfest.md|Kürz den Bericht auf eine Seite.|skill:docx* mode:Immer_fragen*
labordaten-q4|microscope|6|~/Projekte|4. Dezember|Dezember|Snotra hat drei Messreihen mit Lücken gefunden.|auswertung.py|Welche Messreihen haben Lücken?|program:gnuplot* env:2_Variablen*
segelschein|anchor|3|~/Dokumente|3. Dezember|Dezember|Du hast 40 von 72 Fragen sicher beantwortet.|fragen.md|Frag mich die Lichterführung ab.|
umzug-friedrichshafen|suitcase|5|~/Dokumente|2. Dezember|Dezember|Du hast den Stromvertrag umgemeldet.|checkliste.md|Was muss ich noch ummelden?|
balkonkraftwerk|umbrella|3|~/Projekte|1. Dezember|Dezember|Snotra hat den Ertrag für Südwest berechnet.|ertrag.md|Lohnt sich die Ausrichtung nach Südwest?|host:wetter.example.com*
logo-entwurf|palette|4|~/Projekte|28. November|November|Du hast zwei Entwürfe verworfen und einen behalten.|entwurf-c.svg|Zeig mir Entwurf C in Schwarz.|image:Bilder_erzeugen* skill:illustration*
wanderkarte|compass|2|~/Dokumente|26. November|November|Du hast die Etappe über den Pfänder ergänzt.|etappen.md|Wie viele Höhenmeter hat Etappe 3?|
modellschiff|bottleship|6|~/Dokumente|24. November|November|Du hast die Takelage in sechs Schritte geteilt.|takelage.md|In welcher Reihenfolge kommen die Wanten?|
drachenfest|kite|3|~/OneDrive/verein|21. November|November|Du hast die Helferliste an Kai geschickt.|helfer.csv|Wer hat am Samstag noch keine Schicht?|
nachtwanderung|lantern|5|~/Dokumente|19. November|November|Snotra hat die Route auf 6 km gekürzt.|route.md|Kürz die Route auf sechs Kilometer.|
onboarding-neue|plant|1|~/OneDrive/team|18. November|November|Du hast die erste Woche für Anna geplant.|erste-woche.md|Was braucht Anna am ersten Tag?|skill:docx*
apfelernte|crate|2|~/Dokumente|14. November|November|Du hast 184 kg eingetragen, 20 mehr als 2025.|ernte.csv|Welche Sorte trug am besten?|
podcast-folge-12|mic|5|~/Projekte|11. November|November|Snotra hat das Transkript in Kapitel geteilt.|transkript.md|Teil das Transkript in Kapitel.|program:ffmpeg*
hausbau-unterlagen|safe|3|~/Dokumente|6. November|November|Du hast die Abnahme vom Dach abgelegt.|abnahmen.md|Welche Abnahmen fehlen noch?|-web:Websuche rules:abnahmen-ablegen*
sprachkurs-italienisch|globe|4|~/Dokumente|2. November|November|Du hast die unregelmäßigen Verben wiederholt.|verben.md|Frag mich zehn Verben ab.|
wetterstation|clock|1|~/Projekte|30. Oktober|Älter|Snotra hat den Ausfall vom 12. Oktober erklärt.|station.py|Warum fehlen Daten am 12. Oktober?|env:4_Variablen* host:wetter.example.com*
flohmarkt|suitcase|2|~/Dokumente|24. Oktober|Älter|Du hast die Preisschilder gedruckt.|preise.csv|Mach Preisschilder aus der Liste.|
chronik-familie|typewriter|5|~/Dokumente|17. Oktober|Älter|Du hast das Kapitel über 1953 überarbeitet.|1953.md|Prüf die Jahreszahlen in Kapitel 4.|memory:21_Fakten*
theaterprojekt|lantern|4|~/OneDrive/schule|9. Oktober|Älter|Du hast die Rollen neu verteilt.|rollen.md|Wer spielt in Szene 2 und 5?|
schachverein|chess|6|~/OneDrive/verein|3. Oktober|Älter|Snotra hat die Tabelle nach Runde 3 gerechnet.|tabelle.csv|Rechne die Tabelle nach Runde 3.|
kajak-tour|anchor|2|~/Dokumente/reisen|21. September|Älter|Du hast die Packliste abgehakt.|packliste.md|Was fehlt auf der Packliste?|
imkerei|teapot|3|~/Dokumente|14. September|Älter|Du hast die Varroa-Behandlung notiert.|voelker.csv|Wann war die letzte Behandlung?|memory:9_Fakten*
drohnenbilder|camera|6|~/Bilder|2. September|Älter|Snotra hat 38 Bilder zusammengesetzt.|panorama.md|Setz die Bilder vom Hang zusammen.|program:hugin*
bachelorarbeit-lena|microscope|4|~/OneDrive/team|28. August|Älter|Du hast Kapitel 3 kommentiert.|kapitel-3.md|Stimmt die Auswertung in Kapitel 3?|mode:Immer_fragen*
sommerkonzert|guitar|5|~/Dokumente|19. August|Älter|Du hast die Setliste festgelegt.|setliste.md|Wie lange dauert die Setliste?|
altes-projekt|umbrella|1|~/Projekte|3. August|Älter|Der Ordner ist nicht mehr da.|README.md|Was macht dieses Projekt?|MISSING
regenwasser|umbrella|2|~/Projekte|30. Juli|Älter|Snotra hat die Zisterne auf 4.000 Liter gerechnet.|zisterne.md|Wie groß muss die Zisterne sein?|`;
const cap = (t) => t[0].toUpperCase() + t.slice(1);
const light = MORE.split('\n').map((l) => { const [id, emblem, tint, path, when, group, last, file, q, extra] = l.split('|'); return {
  id, emblem, tint: +tint, path, when, group, last, file, q, extra: extra === 'MISSING' ? '' : extra, missing: extra === 'MISSING',
  tree: `d ablage,d notizen,${/agents:/.test(extra) ? 'f AGENTS.md,' : ''}f liste.csv,f README.md,s ${file}`.replace('f README.md,s README.md', 's README.md'), changed: 'liste.csv', open: q.length > 34 ? q.slice(0, 32) + ' …' : q,
  doc: `<h1>${cap(id.replace(/-/g, ' '))}</h1><p>${last}</p><h2>Stand</h2>${ul('Notizen liegen in notizen', 'Alles Ältere liegt in ablage')}<h2>Als Nächstes</h2><p>${q}</p>`,
  a: `Das steht jetzt in <code>${file}</code>. Eine Stelle war unklar, die habe ich markiert.`, tool: '2 Dateien gelesen', ask: ['pandoc', 'Darf pandoc in diesem Raum laufen?'] }; });
const HOF = { id: 'hofladen', emblem: 'crate', tint: 2, path: '~/OneDrive', when: 'gerade eben', group: 'Diese Woche', last: 'Gerade eingerichtet.', extra: '', fresh: true,
  tree: 'd aushaenge,f AGENTS.md,f lieferanten.csv,f preisliste.xlsx,s README.md', file: 'README.md', changed: '', open: 'Neuer Chat', tool: '',
  doc: `<h1>Hofladen</h1><p>Preise, Lieferanten und Aushänge für den Laden.</p><h2>Was hier liegt</h2>${ul('Die Preisliste, jede Woche neu', 'Lieferanten mit Liefertagen', 'Aushänge als Word-Dateien')}<h2>Gewohnheiten</h2><p>Preise immer mit Einheit, Aushänge auf eine Seite.</p>`,
  q: '', a: '', ask: ['soffice', 'Darf soffice den Aushang als PDF speichern?'] };
const ALL = [...RICH, ...light], ROOM = Object.fromEntries([...ALL, HOF].map((r) => { r.items = furnish(r.extra); r.full = `${r.path}/${r.id}`; return [r.id, r]; }));

/* setting up hofladen: found by simple rules, not by a model */
const TALK = [
  { id: 'emblem', text: 'Ich habe mich kurz umgesehen: Preise, Lieferanten, Aushänge. Woran willst du den Raum erkennen?', short: 'Erkennungsstück', choices: ['crate', 'plant', 'teapot', 'umbrella', 'suitcase', 'palette'] },
  { id: 'docx', text: 'In <code>aushaenge</code> liegen 6 Word-Dateien. Soll ich dafür den Skill <b>docx</b> hier einschalten? Was er sonst braucht, frage ich im Chat.', short: 'Skill docx', why: '6 Word-Dateien in aushaenge', yes: 'Ja, einschalten', no: 'Nein', item: 'skill:docx*', suggested: true },
  { id: 'mode', text: 'Der Ordner liegt in einer geteilten OneDrive-Bibliothek. Soll ich hier bei jedem Schritt fragen?', short: 'Immer fragen', why: 'Geteilte OneDrive-Bibliothek', yes: 'Ja, immer fragen', no: 'Nein, wie überall', item: 'mode:Immer_fragen*', suggested: true },
  { id: 'fotos', text: '<code>AGENTS.md</code> verweist auf den Ordner <b>hofladen-fotos</b> nebenan. Darf ich dort lesen?', short: 'hofladen-fotos lesen', why: 'Liegt außerhalb, deshalb nicht vorausgewählt', yes: 'Lesen erlauben', no: 'Nein', item: 'folder:../hofladen-fotos*', suggested: false },
];
