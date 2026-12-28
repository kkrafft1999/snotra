// What a kind of the workspace page (#1681) says in few words: what is
// different here, for the welcome of a workspace (#1683), and what needs a
// look, for the kit (#1691). Pure: it reads the rows `workspace-page-view.js`
// made and knows neither main nor the DOM.

import { t, tPlural } from '../i18n.js';
import contracts from '../generated/contracts.js';

const { WORKSPACE_KIND_COLUMNS } = contracts;

/** Up to this many things of one sort are named; more are counted. */
const MAX_NAMED = 2;

/** The symbols whose things are named one by one while they are few. */
const NAMED_SYMBOLS = new Set(['rules', 'skill', 'mcp']);

/** The settings with a shorter name than their row's, which says *Default mode*. */
const SHORT_LABELS = new Set(['mode', 'model']);

const rowsOf = (kind) => kind.sections.flatMap((section) => section.rows);

const symbolsIn = (rows) => [...new Set(rows.map((row) => row.symbol).filter(Boolean))];

/** What is on only here, in a few words: names while they are few, else "5 hosts". */
function wordsOf(rows) {
  const words = [];
  for (const symbol of [...symbolsIn(rows), null]) {
    const mine = rows.filter((row) => (row.symbol || null) === symbol && !row.phrase);
    if (mine.length === 0) continue;
    if (symbol === 'memory') words.push(tPlural('workspaceList.own.facts', mine.reduce((sum, row) => sum + (row.count || 0), 0)));
    else if (symbol === 'agents') words.push('AGENTS.md');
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

/**
 * What needs a look, in words: the first one by name, and how many more. Empty
 * for nothing — and for a key nobody entered yet, which is something to set
 * up and not something broken.
 */
export function attentionOf(rows) {
  const open = rows.filter((row) => row.state.kind === 'attention');
  if (open.every((row) => row.unset)) return '';
  const text = t('workspaceKind.attention', { name: open[0].name, state: open[0].state.text });
  return open.length > 1 ? t('workspaceKind.attention.more', { text, count: open.length - 1 }) : text;
}

/**
 * What is different here in one kind, a few words each: what only this
 * workspace has, what only reads here, what is off here; of the settings
 * each value that was chosen here.
 *
 * @param {{ column: string, sections: Array<{ rows: object[] }> }} kind
 * @returns {string[]}
 */
export function differencesOf(kind) {
  const rows = rowsOf(kind).filter((row) => row.differs === true);
  const pill = (key, what) => (what ? [t(`workspaceKind.pill.${key}`, { what })] : []);
  if (kind.column === WORKSPACE_KIND_COLUMNS.SETTINGS) {
    return [
      ...pill('here', wordsOf(rows.filter((row) => !row.symbol))),
      ...rows.filter((row) => row.symbol)
        .map((row) => `${SHORT_LABELS.has(row.symbol) ? t(`workspaceKind.settings.${row.symbol}`) : row.name}: ${row.state.text}`),
    ];
  }
  const offHere = rows.filter((row) => row.scope === 'offHere');
  // On as everywhere, but with its reading tools only (#1685).
  const readOnly = rows.filter((row) => row.readsOnly && row.scope === 'everywhere');
  const added = rows.filter((row) => !offHere.includes(row) && !readOnly.includes(row));
  return [...pill('here', wordsOf(added)), ...pill('readOnly', wordsOf(readOnly)), ...pill('offHere', offHere.length ? offWordsOf(offHere) : '')];
}
