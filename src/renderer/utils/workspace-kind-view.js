// A kind of the workspace page (#1681) as it stands in the complete view, and
// the order of its rows once it is open. Pure: it reads the rows
// `workspace-page-view.js` made and knows neither main nor the DOM.
//
// **What is tinted is the difference, not the kind.** The mockup tinted a
// whole compartment as soon as something in it was different here, and in a
// well-furnished workspace nearly every compartment was. So the tint lies on
// the words that say what is different: *Only here: 2 programs, 5 hosts* and
// *Off here: Search the web*, the same two chips a row carries. However many
// kinds differ, each still says something of its own.

import { t, tPlural } from '../i18n.js';

/** Up to this many things of one sort are named; more are counted. */
const MAX_NAMED = 2;
/** A list longer than this is divided by where its rows stand. */
const UNDIVIDED_ROWS = 9;
/** Up to this many characters of names that are off stand in the complete view. */
const MAX_OFF_NAME_CHARS = 190;

/** The parts of a long list, in this order. */
export const ROW_PARTS = Object.freeze(['attention', 'here', 'on', 'off']);

/** The symbols whose things are named one by one while they are few. */
const NAMED_SYMBOLS = new Set(['rules', 'skill', 'mcp']);

/** The settings with a shorter name than their row's, which says *Default mode*. */
const SHORT_LABELS = new Set(['mode', 'model']);

/** The kinds that say how many are on as everywhere. */
const COUNTED_KINDS = new Set(['memory', 'rules', 'skill', 'mcp']);

const rowsOf = (kind) => kind.sections.flatMap((section) => section.rows);
const isOn = (row) => row.state.kind !== 'off';

/** Is the row's thing on here and nowhere else, or left out here alone? */
export function differsHere(row) {
  return row.differs === true;
}

/** Which part of a long list a row stands in. */
export function partOf(row) {
  if (row.state.kind === 'attention') return 'attention';
  if (differsHere(row)) return 'here';
  return isOn(row) ? 'on' : 'off';
}

const symbolsIn = (rows) => [...new Set(rows.map((row) => row.symbol).filter(Boolean))];

/** What is on only here, in a few words: names while they are few, else "5 hosts". */
function wordsOf(rows) {
  const words = [];
  for (const symbol of [...symbolsIn(rows), null]) {
    const mine = rows.filter((row) => (row.symbol || null) === symbol && !row.phrase);
    if (mine.length === 0) continue;
    if (symbol === 'memory') words.push(tPlural('workspaceList.own.facts', mine.reduce((sum, row) => sum + (row.count || 0), 0)));
    else if (symbol === 'agents') words.push(t('workspaceKind.agents.fromFolder'));
    else if (symbol === null) words.push(tPlural('workspaceKind.count.permission', mine.length));
    else if (mine.every((row) => row.tool) || (NAMED_SYMBOLS.has(symbol) && mine.length <= MAX_NAMED)) words.push(...mine.map((row) => row.name));
    else {
      const tools = mine.filter((row) => row.tool);
      words.push(...tools.map((row) => row.name));
      const things = mine.length - tools.length;
      words.push(symbol === 'python' ? t('workspaceKind.python.own') : tPlural(`workspaceKind.count.${symbol}`, things));
    }
  }
  // A choice made here says itself what it is: *Search with Perplexity*.
  words.push(...rows.filter((row) => row.phrase).map((row) => row.phrase));
  return words.join(', ');
}

/** What is left out here, by name while it is little. */
function offWordsOf(rows) {
  if (rows.length <= MAX_NAMED) return rows.map((row) => row.name).join(', ');
  const [symbol] = symbolsIn(rows);
  return NAMED_SYMBOLS.has(symbol) && symbolsIn(rows).length === 1
    ? tPlural(`workspaceKind.count.${symbol}`, rows.length)
    : tPlural('workspaceKind.count.tool', rows.length);
}

/** The line for what is no different here. */
function restOf(kind, rows, { differs }) {
  const base = rows.filter((row) => row.scope === 'everywhere' && partOf(row) === 'on');
  if (COUNTED_KINDS.has(kind.id)) {
    const count = kind.id === 'memory' ? base.reduce((sum, row) => sum + (row.count || 0), 0) : base.length;
    if (count > 0) return t('workspaceKind.rest.count', { count });
    if (differs) return '';
    const any = kind.id === 'memory' ? base.length === 0 : rows.some((row) => !row.pinned);
    return any ? t('workspaceKind.rest.off') : t('workspaceKind.rest.none');
  }
  if (differs) return '';
  if (kind.id === 'agents' && base.length === 0) {
    return rows.some((row) => row.state.kind === 'off') ? t('workspaceKind.rest.off') : t('workspacePage.agents.none');
  }
  return rows.length === 0 || rows.some((row) => isOn(row) && !row.choiceOnly && partOf(row) !== 'attention') ? t('workspaceKind.rest.same') : t('workspaceKind.rest.off');
}

/** What needs a look: the first one by name, and how many more. */
export function attentionOf(rows) {
  const open = rows.filter((row) => row.state.kind === 'attention');
  if (open.length === 0) return null;
  const text = t('workspaceKind.attention', { name: open[0].name, state: open[0].state.text });
  return {
    text: open.length > 1 ? t('workspaceKind.attention.more', { text, count: open.length - 1 }) : text,
    // A key nobody entered yet is something to set up, not something broken.
    broken: open.some((row) => !row.unset),
  };
}

/** The names of what is off, as many as have room; each leads to its row. */
function offNamesOf(kind, rows) {
  if (kind.id !== 'skill') return null;
  const off = rows.filter((row) => partOf(row) === 'off');
  if (off.length === 0) return null;
  const shown = [];
  let room = MAX_OFF_NAME_CHARS;
  for (const row of off) {
    room -= row.name.length + 2;
    if (shown.length > 0 && room < 0) break;
    shown.push({ id: row.id, name: row.name });
  }
  return { shown, more: off.length - shown.length };
}

/**
 * One compartment of the complete view.
 *
 * @param {{ id: string, symbol: string, sections: Array<{ rows: object[] }>, failed?: boolean }} kind
 */
export function describeCell(kind) {
  const rows = rowsOf(kind);
  const here = rows.filter((row) => differsHere(row) && row.scope !== 'offHere');
  const offHere = rows.filter((row) => differsHere(row) && row.scope === 'offHere');
  // On as everywhere, but with its reading tools only (#1685).
  const readOnly = here.filter((row) => row.readsOnly && row.scope === 'everywhere');
  const added = here.filter((row) => !readOnly.includes(row));
  const differs = here.length + offHere.length > 0;
  const anyOn = rows.some((row) => isOn(row) && !row.unset && !row.choiceOnly && row.scope !== null && !(row.symbol === 'memory' && !row.count));
  // Struck through only once nothing of it is left: one server of five that
  // is off here says so in its chip.
  let look = 'base';
  if (here.length > 0) look = 'own';
  else if (!anyOn) look = offHere.length > 0 ? 'offHere' : 'off';
  const what = { here: wordsOf(added), readOnly: wordsOf(readOnly), offHere: offHere.length ? offWordsOf(offHere) : '' };
  return {
    // The bare words as well, for the overview in at most eight lines (#1686).
    what,
    here: added.length ? t('workspaceKind.pill.here', { what: what.here }) : '',
    readOnly: readOnly.length ? t('workspaceKind.pill.readOnly', { what: what.readOnly }) : '',
    offHere: offHere.length ? t('workspaceKind.pill.offHere', { what: what.offHere }) : '',
    rest: kind.failed ? '' : restOf(kind, rows, { differs }),
    failed: kind.failed === true,
    attention: attentionOf(rows),
    look,
    // What else stands in the compartment: a chest for the folders outside, a hammer for a program.
    extra: symbolsIn(here).filter((symbol) => symbol !== kind.symbol),
    offNames: offNamesOf(kind, rows),
    differs,
  };
}

/** The row of settings: each value of its own, with what is different here marked. */
export function describeSettingsCell(kind) {
  const rows = rowsOf(kind);
  const values = rows.filter((row) => row.symbol);
  const rules = rows.filter((row) => !row.symbol);
  return {
    what: { here: wordsOf(rules), readOnly: '', offHere: '' },
    values: values.map((row) => ({
      id: row.id, symbol: row.symbol, label: SHORT_LABELS.has(row.symbol) ? t(`workspaceKind.settings.${row.symbol}`) : row.name, text: row.state.text, state: row.state.kind, differs: differsHere(row),
    })),
    here: rules.length ? t('workspaceKind.pill.here', { what: wordsOf(rules) }) : '',
    failed: kind.failed === true,
    differs: rows.some(differsHere),
  };
}

/** An empty memory of where the rows of an open kind stand. */
export function createPlaces() {
  return { rows: new Map(), divided: new Map(), next: 0 };
}

/**
 * The rows of a section in the order they are shown: what needs a look, what
 * is different here, what is on as everywhere, what is off. A long list says
 * so with a heading per part.
 *
 * `places` remembers where a row stood when the kind was opened, and changes
 * nothing about it until the kind is opened again: a row that is switched on
 * says so where it is, instead of running away from under the pointer.
 * A `fixed` list — the few built-in tools, mode, model and sandbox — is the
 * same in every workspace and keeps its order.
 *
 * @param {{ id: string, fixed?: boolean, rows: object[] }} section
 * @param {ReturnType<typeof createPlaces>} places
 * @returns {{ divided: boolean, parts: Array<{ id: string, rows: object[] }> }}
 */
export function arrangeSection(section, places) {
  for (const row of section.rows) {
    if (places.rows.has(row.id)) continue;
    places.rows.set(row.id, { part: row.pinned || section.fixed ? '' : partOf(row), at: places.next });
    places.next += 1;
  }
  const place = (row) => places.rows.get(row.id);
  const sorted = [...section.rows].sort((a, b) => place(a).at - place(b).at);
  const parts = ['', ...ROW_PARTS]
    .map((id) => ({ id, rows: sorted.filter((row) => place(row).part === id) }))
    .filter((part) => part.rows.length > 0);
  if (!places.divided.has(section.id)) {
    places.divided.set(section.id, section.rows.length > UNDIVIDED_ROWS && parts.filter((part) => part.id).length > 1);
  }
  const divided = places.divided.get(section.id);
  return { divided, parts: divided ? parts : [{ id: '', rows: parts.flatMap((part) => part.rows) }].filter((part) => part.rows.length > 0) };
}
