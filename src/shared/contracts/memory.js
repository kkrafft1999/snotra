/**
 * Contracts für das Gedächtnis (Issue #166).
 *
 * Snotra merkt sich Dinge in einer `memory.md` je Ebene — im geöffneten Ordner
 * und im Benutzerverzeichnis. Beide Dateien stehen im Systemprompt und sind
 * damit dasselbe Muster wie die Projektanweisungen (#212/#253); die Ablage ist
 * bewusst eine **sichtbare Datei** und kein App-interner Speicher:
 *
 * - Sie zieht mit dem Ordner um. Ein Speicher, der den Pfad als Schlüssel
 *   nimmt, verwaist beim Umbenennen — genau das Problem, das der Chat-Verlauf
 *   heute schon hat.
 * - Sie ist im Editor lesbar. Ein Gedächtnis, das von selbst wächst, muss
 *   nachprüfbar sein, sonst ist es eine Blackbox.
 *
 * Der Preis: Die Projektdatei liegt im Ordner des Nutzers und kann in ein
 * Repository geraten. Das ist eine bewusste Entscheidung (2026-09-21) und
 * weicht von der früheren Festlegung in #166 ab.
 *
 * **Der Inhalt ist Anweisung, nicht Daten** — wie bei den Projektanweisungen,
 * und anders als bei Tool-Ergebnissen. Was hier steht, hat der Nutzer selbst
 * gesagt oder zumindest freigegeben.
 *
 * CommonJS, damit Main (require) und der Renderer (generiertes ESM-Bundle)
 * dieselben Werte sehen.
 */
'use strict';

const { APP_LOCALES } = require('./enums');
const { isRecord } = require('../runtime/is-record');

/**
 * One entry line of a memory file, as the settings list it.
 *
 * @typedef {Object} MemoryEntry
 * @property {number} line  0-based line number, the key for forgetting it
 * @property {string|null} date  `YYYY-MM-DD`
 * @property {'requested'|'self'} origin
 * @property {string} text
 */

/** Dateiname beider Ebenen — derselbe Name, zwei Orte. */
const MEMORY_FILE = 'memory.md';

/**
 * Die beiden Ebenen. Reihenfolge = Lesereihenfolge im Prompt: erst das
 * Speziellere (der Ordner), dann das Allgemeine. Sie ergänzen einander,
 * keine ersetzt die andere — wie bei den AGENTS.md-Dateien (#253).
 */
const MEMORY_SCOPES = Object.freeze({
  /** `<Ordner>/.agents/memory.md` — gilt für den geöffneten Ordner. */
  WORKSPACE: 'workspace',
  /** `~/.snotra/memory.md` — gilt überall. */
  USER: 'user',
});

/** @type {readonly ('workspace'|'user')[]} */
const MEMORY_SCOPE_ORDER = Object.freeze([MEMORY_SCOPES.WORKSPACE, MEMORY_SCOPES.USER]);

/**
 * Heading of the section in the context breakdown, as a catalogue key — the
 * text is chosen where it is shown, not where it is produced (issue #293).
 *
 * @type {Readonly<Record<string, string>>}
 */
const MEMORY_SCOPE_LABEL_KEYS = Object.freeze({
  [MEMORY_SCOPES.WORKSPACE]: 'memory.scope.workspace',
  [MEMORY_SCOPES.USER]: 'memory.scope.user',
});

/**
 * Dieselben Ebenen als Zwischenueberschrift **im System-Prompt** — englisch,
 * weil sie dort beim Modell landen (Issue #276). Bis dahin trug eine Tabelle
 * beide Leser; das war der Grund, warum die Prompt-Sprache nicht zu aendern
 * war, ohne die Einstellungen mitzuziehen.
 *
 * @type {Readonly<Record<string, string>>}
 */
const MEMORY_SCOPE_PROMPT_LABELS = Object.freeze({
  [MEMORY_SCOPES.WORKSPACE]: 'Memory (project)',
  [MEMORY_SCOPES.USER]: 'Memory (global)',
});

/**
 * Pfad zur Anzeige — nie zum Auflösen; die echten Pfade baut der Adapter.
 * The project file is given relative to the open folder; the `<folder>/`
 * in front of it is a word and comes from the catalogue (#353).
 *
 * @type {Readonly<Record<string, string>>}
 */
const MEMORY_SCOPE_PATHS = Object.freeze({
  [MEMORY_SCOPES.WORKSPACE]: '.agents/memory.md',
  [MEMORY_SCOPES.USER]: '~/.snotra/memory.md',
});

/**
 * Kurzform für die Oberfläche. Der absolute Pfad wandert in den Tooltip: In
 * der Karte steht er sonst zweimal so breit wie alles andere und sagt weniger
 * als der Ordnername daneben.
 *
 * @type {Readonly<Record<string, string>>}
 */
const MEMORY_SCOPE_SHORT_PATHS = Object.freeze({
  [MEMORY_SCOPES.WORKSPACE]: '.agents/memory.md',
  [MEMORY_SCOPES.USER]: '~/.snotra/memory.md',
});

/**
 * Obergrenze je Datei. Großzügiger als ein einzelner Skill-Body (20.000), aber
 * eng genug, dass ein vollgelaufenes Gedächtnis den Prompt nicht auffrisst:
 * Beide Ebenen zusammen kosten im schlechtesten Fall rund 4.000 Token, und das
 * bei **jeder** Nachricht. Wer mehr braucht, schreibt einen Skill.
 */
const MAX_MEMORY_CHARS = 8000;

/** Obergrenze für einen einzelnen Eintrag — ein Merksatz, kein Aufsatz. */
const MAX_MEMORY_ENTRY_CHARS = 500;

/** Wer den Eintrag veranlasst hat. Steht in der Datei und in der Anzeige. */
const MEMORY_ORIGINS = Object.freeze({
  /** Der Nutzer hat ausdrücklich darum gebeten („bitte merke dir …“). */
  REQUESTED: 'requested',
  /** Snotra hielt es von sich aus für merkenswert. */
  SELF: 'self',
});

/**
 * Klammerzusatz hinter dem Datum für selbst gemerkte Einträge. The file is the
 * user's to read and edit, so it is written in the interface language (#579)
 * — the same words as the badge in the settings. Every spelling is read back,
 * whichever language the file was started in.
 */
const SELF_ORIGIN_MARKERS = /** @type {Readonly<Record<string, string>>} */ (Object.freeze({
  [APP_LOCALES.EN]: 'remembered on its own',
  [APP_LOCALES.DE]: 'selbst gemerkt',
}));

/** @type {Set<string>} */
const KNOWN_SELF_ORIGIN_MARKERS = new Set(Object.values(SELF_ORIGIN_MARKERS));

/** Heading of a freshly created file, in the interface language (#579). */
const MEMORY_FILE_HEADINGS = /** @type {Readonly<Record<string, Readonly<{ user: string, workspace: string }>>>} */ (Object.freeze({
  [APP_LOCALES.EN]: Object.freeze({ user: '# Memory · global', workspace: '# Memory · project' }),
  [APP_LOCALES.DE]: Object.freeze({ user: '# Gedächtnis · global', workspace: '# Gedächtnis · Projekt' }),
}));

/**
 * The language of the file's wording: one of the languages the tables above
 * have words for; anything else is English, as in the rest of the app.
 * `test/locale-literals.test.js` keeps the tables complete for every
 * registered language.
 *
 * @param {unknown} locale
 * @returns {string}
 */
function memoryLanguage(locale) {
  return typeof locale === 'string' && Object.hasOwn(MEMORY_FILE_HEADINGS, locale) ? locale : APP_LOCALES.EN;
}

/**
 * Kopfzeile einer frisch angelegten Datei.
 *
 * @param {unknown} scope
 * @param {unknown} locale
 */
function memoryFileHeading(scope, locale) {
  const headings = MEMORY_FILE_HEADINGS[memoryLanguage(locale)];
  return scope === MEMORY_SCOPES.USER ? headings.user : headings.workspace;
}

/**
 * The line ending a file already uses, so an edit keeps it (#579).
 *
 * @param {unknown} text
 */
function lineEndingOf(text) {
  return typeof text === 'string' && text.includes('\r\n') ? '\r\n' : '\n';
}

/**
 * @param {unknown} value
 * @returns {value is 'workspace'|'user'}
 */
function isMemoryScope(value) {
  return value === MEMORY_SCOPES.WORKSPACE || value === MEMORY_SCOPES.USER;
}

/**
 * Eine Eintragszeile: `- 2026-09-21 — Text` bzw. mit Herkunft
 * `- 2026-09-21 (selbst gemerkt) — Text`.
 *
 * Der Gedankenstrich trennt, die Klammer ist optional. Absichtlich ein Format,
 * das man von Hand tippen kann, ohne eine Regel nachzuschlagen.
 */
const ENTRY_LINE = /^[-*]\s+(?:(\d{4}-\d{2}-\d{2})\s*(?:\(([^)]*)\)\s*)?[—–-]\s+)?(.+?)\s*$/;

/**
 * Datum als `YYYY-MM-DD` — ohne Zeitzone, weil der Tag genügt.
 *
 * @param {Date} [date]
 */
function formatMemoryDate(date) {
  const d = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
  const pad = (/** @type {number} */ n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * Ein Eintrag als Markdown-Zeile.
 *
 * @param {{ text?: unknown, date?: string, origin?: string, locale?: unknown }} entry
 */
function formatMemoryEntryLine({ text, date, origin, locale }) {
  const body = String(text || '').replace(/\s+/g, ' ').trim();
  if (!body) return '';
  const marker = origin === MEMORY_ORIGINS.SELF ? ` (${SELF_ORIGIN_MARKERS[memoryLanguage(locale)]})` : '';
  return `- ${date || formatMemoryDate()}${marker} — ${body}`;
}

/**
 * Die Einträge einer Datei, in Dateireihenfolge.
 *
 * Gelesen werden **nur Listenzeilen**. Alles andere — Überschrift, Prosa,
 * eine Tabelle — bleibt unangetastet und wandert trotzdem in den Prompt: Der
 * Prompt bekommt den ganzen Text, die Einträge dienen der Anzeige und dem
 * gezielten Vergessen. Wer von Hand schreibt, kann damit nichts kaputt machen,
 * er verliert höchstens die Einzellöschung für seine Zeile.
 *
 * @param {unknown} text
 * @returns {MemoryEntry[]}
 */
function parseMemoryEntries(text) {
  if (typeof text !== 'string' || !text.trim()) return [];
  /** @type {MemoryEntry[]} */
  const entries = [];
  const lines = text.split(/\r?\n/);
  for (let index = 0; index < lines.length; index += 1) {
    const match = ENTRY_LINE.exec(lines[index]);
    if (!match) continue;
    const [, date, marker, body] = match;
    const value = body.trim();
    if (!value) continue;
    entries.push({
      /** Zeilennummer (0-basiert) — der Schlüssel zum Löschen. */
      line: index,
      date: date || null,
      origin:
        marker && KNOWN_SELF_ORIGIN_MARKERS.has(marker.trim().toLowerCase())
          ? MEMORY_ORIGINS.SELF
          : MEMORY_ORIGINS.REQUESTED,
      text: value,
    });
  }
  return entries;
}

/**
 * Einen Eintrag anhängen und den neuen Dateitext liefern.
 *
 * Neue Einträge kommen **ans Ende**, nicht an den Anfang: So bleibt eine von
 * Hand gepflegte Datei in der Reihenfolge, die ihr Autor gewählt hat, und der
 * Anhang ist ein reines Anfügen ohne Umbau.
 *
 * @param {unknown} currentText
 * @param {{ text?: unknown, date?: string, origin?: string, locale?: unknown, scope?: unknown }} entry
 */
function appendMemoryEntry(currentText, entry) {
  const line = formatMemoryEntryLine(entry);
  if (!line) return typeof currentText === 'string' ? currentText : '';
  const base = typeof currentText === 'string' ? currentText.replace(/\s+$/, '') : '';
  if (!base) {
    return `${memoryFileHeading(entry?.scope, entry?.locale)}\n\n${line}\n`;
  }
  const eol = lineEndingOf(currentText);
  return `${base}${eol}${line}${eol}`;
}

/**
 * The text of an entry line, or null when the line is not one.
 *
 * @param {string} rawLine
 */
function entryTextOf(rawLine) {
  const match = ENTRY_LINE.exec(rawLine);
  const value = match ? match[3].trim() : '';
  return value || null;
}

/**
 * Where the entry `wanted` stands: in `line`, or wherever it moved to; -1 without one.
 *
 * @param {string[]} lines
 * @param {number} line
 * @param {string} wanted
 */
function indexOfEntry(lines, line, wanted) {
  if (line >= 0 && line < lines.length && entryTextOf(lines[line]) === wanted) return line;
  return lines.findIndex((candidate) => entryTextOf(candidate) === wanted);
}

/**
 * Den Eintrag mit dem Text `text` entfernen, der zuletzt in Zeile `line`
 * stand. Die Nummer allein reicht nicht (#577): Zwischen Anzeige und Klick
 * kann eine Zeile davor verschwunden sein — ein zweiter Klick, eine Änderung
 * im Editor —, und dann stünde dort ein anderer Eintrag. Steht der Text noch
 * in dieser Zeile, geht sie; ist er gewandert, geht die Zeile, die ihn trägt;
 * sonst bleibt alles, wie es ist — ein Vergessen, das den falschen Eintrag
 * trifft, wäre schlimmer als eines, das nichts tut.
 *
 * @param {unknown} currentText
 * @param {unknown} line
 * @param {unknown} text
 * @returns {{ text: string, removed: boolean }}
 */
function removeMemoryEntryLine(currentText, line, text) {
  const unchanged = { text: typeof currentText === 'string' ? currentText : '', removed: false };
  const wanted = typeof text === 'string' ? text.trim() : '';
  if (typeof currentText !== 'string' || !wanted || typeof line !== 'number' || !Number.isInteger(line) || line < 0) {
    return unchanged;
  }
  const lines = currentText.split(/\r?\n/);
  const index = indexOfEntry(lines, line, wanted);
  if (index === -1) return unchanged;
  lines.splice(index, 1);
  return { text: lines.join(lineEndingOf(currentText)), removed: true };
}

/**
 * The entry with the text `text`, last seen in `line`, says `next` instead
 * (#1691). Found the way `removeMemoryEntryLine` finds it; its date and its
 * origin stay, and so does every other line.
 *
 * @param {unknown} currentText
 * @param {unknown} line
 * @param {unknown} text
 * @param {unknown} next
 * @returns {{ text: string, replaced: boolean }}
 */
function replaceMemoryEntryLine(currentText, line, text, next) {
  const unchanged = { text: typeof currentText === 'string' ? currentText : '', replaced: false };
  const wanted = typeof text === 'string' ? text.trim() : '';
  const body = typeof next === 'string' ? next.replace(/\s+/g, ' ').trim() : '';
  if (typeof currentText !== 'string' || !wanted || !body || typeof line !== 'number') return unchanged;
  const lines = currentText.split(/\r?\n/);
  const index = indexOfEntry(lines, line, wanted);
  if (index === -1) return unchanged;
  const at = lines[index].lastIndexOf(wanted);
  lines[index] = `${lines[index].slice(0, at)}${body}`;
  return { text: lines.join(lineEndingOf(currentText)), replaced: true };
}

/**
 * Does the file say more than its headings and entries — prose, a table, the
 * second line of an entry? A list of the entries would not show that.
 *
 * @param {unknown} text
 */
function holdsOtherMemoryText(text) {
  if (typeof text !== 'string') return false;
  return text.split(/\r?\n/).some((line) => line.trim() && !/^#{1,6}\s/.test(line) && entryTextOf(line) === null);
}

/**
 * Nur Dateien mit Inhalt; alles andere ist kein Fehler, sondern leer.
 *
 * @template {{ scope: string, text: string }} F
 * @param {F[]} files
 * @returns {F[]}
 */
function normalizeMemoryFiles(files) {
  if (!Array.isArray(files)) return [];
  return files.filter(
    (file) => isRecord(file) && isMemoryScope(file.scope) && typeof file.text === 'string' && file.text.trim()
  );
}

module.exports = {
  MEMORY_FILE,
  MEMORY_SCOPES,
  MEMORY_SCOPE_ORDER,
  MEMORY_SCOPE_LABEL_KEYS,
  MEMORY_SCOPE_PROMPT_LABELS,
  MEMORY_SCOPE_PATHS,
  MEMORY_SCOPE_SHORT_PATHS,
  MEMORY_ORIGINS,
  MEMORY_FILE_HEADINGS,
  SELF_ORIGIN_MARKERS,
  MAX_MEMORY_CHARS,
  MAX_MEMORY_ENTRY_CHARS,
  isMemoryScope,
  memoryFileHeading,
  formatMemoryDate,
  formatMemoryEntryLine,
  parseMemoryEntries,
  appendMemoryEntry,
  removeMemoryEntryLine,
  replaceMemoryEntryLine,
  holdsOtherMemoryText,
  normalizeMemoryFiles,
};
