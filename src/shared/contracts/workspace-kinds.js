'use strict';

/**
 * The kinds everything in a workspace is sorted by (#1681), and the only order
 * there is: the workspace page, *All workspaces at a glance* and the names in
 * the settings all take it from here. They are the kinds of
 * `docs/architecture/agent-text-sources.svg`, simplified: what goes along with
 * every message, what is fetched on demand, and one row of settings.
 *
 * What the user allowed is the reach of a source and has no kind of its own:
 * folders outside belong to the files; programs, hosts and variables to the
 * commands. Each thing keeps the symbol of its own (`FURNISHING_KINDS`).
 */

/**
 * When a kind reaches the model: with every message, when it is needed, or not
 * as text at all. The user reads *Knowledge* and *Tools & data* over the first
 * two: when something is loaded says nothing about whether it is on.
 */
const WORKSPACE_KIND_COLUMNS = Object.freeze({ ALWAYS: 'always', DEMAND: 'demand', SETTINGS: 'settings' });

const { ALWAYS, DEMAND, SETTINGS } = WORKSPACE_KIND_COLUMNS;

/**
 * `symbols` names the furnishing kinds that belong to a kind; the first one
 * is the kind's own.
 *
 * @type {ReadonlyArray<{ id: string, column: string, symbols: readonly string[] }>}
 */
const WORKSPACE_KINDS = Object.freeze([
  { id: 'memory', column: ALWAYS, symbols: ['memory'] },
  // `AGENTS.md` is one file; it stands among the rules (#1696).
  { id: 'rules', column: ALWAYS, symbols: ['rules', 'agents'] },
  { id: 'skill', column: ALWAYS, symbols: ['skill'] },
  { id: 'files', column: DEMAND, symbols: ['files', 'folder'] },
  { id: 'shell', column: DEMAND, symbols: ['shell', 'python', 'program', 'host', 'env'] },
  { id: 'web', column: DEMAND, symbols: ['web'] },
  { id: 'mcp', column: DEMAND, symbols: ['mcp'] },
  { id: 'image', column: DEMAND, symbols: ['image'] },
  { id: 'chats', column: DEMAND, symbols: ['chats'] },
  { id: 'settings', column: SETTINGS, symbols: ['mode', 'model', 'sandbox', 'phone'] },
]);

/**
 * The built-in tools with a symbol of their own; every other one works on
 * files. These are few enough to stand alone, so they have a name for people
 * as well (`workspaceKind.tool.*`).
 */
const TOOL_SYMBOLS = new Map([
  ['shell_execute', 'shell'],
  ['run_python', 'python'],
  ['generate_image', 'image'],
  ['view_image', 'image'],
  ['web_search', 'web'],
  ['fetch_url', 'web'],
  ['read_chats', 'chats'],
  ['search_chats', 'chats'],
]);

/**
 * The furnishing kind of a built-in tool.
 *
 * @param {unknown} name
 * @returns {string}
 */
function furnishingKindOfTool(name) {
  return (typeof name === 'string' && TOOL_SYMBOLS.get(name)) || 'files';
}

/**
 * Whether a built-in tool stands under a name for people, instead of its own.
 *
 * @param {unknown} name
 * @returns {boolean}
 */
function isNamedTool(name) {
  return typeof name === 'string' && TOOL_SYMBOLS.has(name);
}

/**
 * The built-in tools of a kind that have a name for people.
 *
 * @param {string} id  the id of a WORKSPACE_KINDS entry
 * @returns {string[]}
 */
function namedToolsOf(id) {
  return [...TOOL_SYMBOLS].filter(([, symbol]) => workspaceKindOf(symbol) === id).map(([name]) => name);
}

/**
 * The kind a furnishing kind belongs to, or null for a name that is none.
 *
 * @param {unknown} furnishingKind
 * @returns {string|null}
 */
function workspaceKindOf(furnishingKind) {
  return WORKSPACE_KINDS.find((kind) => kind.symbols.some((symbol) => symbol === furnishingKind))?.id ?? null;
}

module.exports = { WORKSPACE_KIND_COLUMNS, WORKSPACE_KINDS, furnishingKindOfTool, isNamedTool, namedToolsOf, workspaceKindOf };
