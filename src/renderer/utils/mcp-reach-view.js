// How far an MCP server reaches in a workspace (#1685): *Off*, *Read only* or
// all its tools, what that leaves of it, and its tools one by one. Pure: it
// reads what main reports about the server and its tools (`describe()` of the
// configuration service) and knows neither main nor the DOM.
//
// Which tool reads is main's word (`tool.reads`): the rule stands in one place
// and is not worked out a second time here. In a workspace the control only
// goes down — a server that is off everywhere has none, and stays off until it
// is switched on *here only* from its menu.

import contracts from '../generated/contracts.js';
import { t, tPlural } from '../i18n.js';

const { ITEM_SCOPES, WORKSPACE_SCOPE_CHOICES, WORKSPACE_SCOPE_KINDS } = contracts;

/** The stops of the control, from nothing to everything. */
export const REACH_STOPS = Object.freeze({ OFF: 'off', READ: 'read', ALL: 'all' });

const list = (value) => (Array.isArray(value) ? value : []);
const isOnHere = (tool) => tool.on === true;

/** The tools main lists for a server, sorted by what the server calls them. */
export function toolsOfServer(config, serverId) {
  return list(config?.tools)
    .filter((tool) => tool?.serverId === serverId && typeof tool.title === 'string')
    .sort((a, b) => a.title.localeCompare(b.title));
}

/**
 * The control's stops, each with the item that `applyMenuItem()` carries out.
 * Null for a server main says nothing about, and for one that is off everywhere.
 *
 * @param {{ id: string, scope?: string, readOnly?: boolean }|null} server
 * @returns {{ value: string, stops: Array<{ id: string, label: string, item: { choice: string, names: string[] } }> }|null}
 */
export function reachOf(server) {
  if (!server || ![ITEM_SCOPES.EVERYWHERE, ITEM_SCOPES.HERE, ITEM_SCOPES.OFF_HERE].includes(server.scope)) return null;
  const names = [server.id];
  const added = server.scope === ITEM_SCOPES.HERE;
  let value = REACH_STOPS.ALL;
  if (server.scope === ITEM_SCOPES.OFF_HERE) value = REACH_STOPS.OFF;
  else if (server.readOnly) value = REACH_STOPS.READ;
  return {
    value,
    stops: [
      // One the workspace added itself is off again with the base kit.
      { id: REACH_STOPS.OFF, label: t('mcpReach.stop.off'), item: { choice: added ? WORKSPACE_SCOPE_CHOICES.FOLLOW : WORKSPACE_SCOPE_CHOICES.OFF_HERE, names } },
      { id: REACH_STOPS.READ, label: t('mcpReach.stop.read'), item: { choice: WORKSPACE_SCOPE_CHOICES.READ_ONLY, names } },
      {
        id: REACH_STOPS.ALL,
        label: t(added ? 'mcpReach.stop.allHere' : 'mcpReach.stop.all'),
        item: { choice: added ? WORKSPACE_SCOPE_CHOICES.ALL_TOOLS : WORKSPACE_SCOPE_CHOICES.INHERIT, names },
      },
    ],
  };
}

/**
 * How many tools are left here, in a sentence — and where that is only what
 * the last connection showed, or not known yet, it says so.
 *
 * @param {{ readOnly?: boolean }} server
 * @param {object[]} tools  `toolsOfServer()`
 * @param {{ value: string, connected: boolean }} state
 */
export function reachSentence(server, tools, { value, connected }) {
  if (value === REACH_STOPS.OFF) return server.readOnly ? t('mcpReach.left.offReadOnly') : '';
  const total = tools.length;
  const on = tools.filter(isOnHere).length;
  if (value === REACH_STOPS.ALL) {
    return on < total ? tPlural(connected ? 'mcpReach.left.all' : 'mcpReach.left.allLast', total, { on }) : '';
  }
  if (total === 0) return t('mcpReach.left.unknown');
  const when = connected ? '' : 'Last';
  if (on === 0) return tPlural(`mcpReach.left.none${when}`, total);
  return `${tPlural(`mcpReach.left.reads${when}`, total, { on })} ${t('mcpReach.left.new')}`;
}

/** How a server that only reads is said in a word or two: *reads with 12 of 31 tools*. */
export function readsShort(tools) {
  return tools.length === 0 ? t('mcpReach.short.unknown') : tPlural('mcpReach.short.reads', tools.length, { on: tools.filter(isOnHere).length });
}

/** What can be said about a single tool: the item, and the words of its button. */
function toolAction(key, choice, tool) {
  return {
    label: t(`mcpReach.tool.${key}`),
    ariaLabel: t(`mcpReach.tool.${key}.label`, { name: tool.title }),
    item: { kind: WORKSPACE_SCOPE_KINDS.TOOLS, choice, names: [tool.name] },
  };
}

/**
 * The server's tools, by whether they are on here and why not. Empty while
 * nothing is known about them, and for a server that is off.
 *
 * @param {{ readOnly?: boolean, scope?: string }} server
 * @param {object[]} tools
 * @returns {Array<{ id: string, title: string, note: string, tools: Array<{ name: string, title: string, note: string, action: object|null }> }>}
 */
export function reachToolGroups(server, tools) {
  if (!server || ![ITEM_SCOPES.EVERYWHERE, ITEM_SCOPES.HERE].includes(server.scope)) return [];
  const groups = [
    {
      id: 'on',
      tools: tools.filter(isOnHere),
      entry: (tool) => (server.readOnly && tool.reads === 'user'
        ? { note: t('mcpReach.tool.byYou'), action: toolAction('takeBack', WORKSPACE_SCOPE_CHOICES.READS_NOT, tool) }
        : { note: '', action: toolAction('off', WORKSPACE_SCOPE_CHOICES.OFF_HERE, tool) }),
    },
    {
      id: 'readOnly',
      tools: tools.filter((tool) => !isOnHere(tool) && tool.scope === ITEM_SCOPES.READ_ONLY),
      entry: (tool) => ({ note: '', action: toolAction('reads', WORKSPACE_SCOPE_CHOICES.READS, tool) }),
    },
    {
      id: 'offHere',
      tools: tools.filter((tool) => !isOnHere(tool) && tool.scope === ITEM_SCOPES.OFF_HERE),
      entry: (tool) => ({ note: '', action: toolAction('on', WORKSPACE_SCOPE_CHOICES.INHERIT, tool) }),
    },
    // Switched off in the settings: a workspace only takes away from a server, so there is nothing to do about it here.
    {
      id: 'off',
      tools: tools.filter((tool) => !isOnHere(tool) && ![ITEM_SCOPES.READ_ONLY, ITEM_SCOPES.OFF_HERE].includes(tool.scope)),
      entry: () => ({ note: '', action: null }),
    },
  ];
  return groups.filter((group) => group.tools.length > 0).map((group) => ({
    id: group.id,
    title: t(`mcpReach.group.${group.id}`, { count: group.tools.length }),
    note: group.id === 'readOnly' || group.id === 'off' ? t(`mcpReach.group.${group.id}.note`) : '',
    tools: group.tools.map((tool) => ({ name: tool.name, title: tool.title, ...group.entry(tool) })),
  }));
}
