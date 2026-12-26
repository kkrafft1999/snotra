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

/** What flipping a tool's switch asks main for. */
const flip = (choice, tool) => ({ kind: WORKSPACE_SCOPE_KINDS.TOOLS, choice, names: [tool.name] });

/**
 * The server's tools, each with the item its switch carries out. Empty while
 * nothing is known about them, and for a server that is off.
 *
 * The groups are such that a tool stays where it is when its switch is
 * flipped: what the server offers here; where it only reads, what may change
 * something, which the user can say only reads; and what is off everywhere,
 * without a switch.
 *
 * @param {{ readOnly?: boolean, scope?: string }} server
 * @param {object[]} tools
 * @returns {Array<{ id: string, title: string, note: string,
 *   tools: Array<{ name: string, title: string, note: string, on: boolean, item: object|null }> }>}
 */
export function reachToolGroups(server, tools) {
  if (!server || ![ITEM_SCOPES.EVERYWHERE, ITEM_SCOPES.HERE].includes(server.scope)) return [];
  const byUser = (tool) => server.readOnly === true && tool.reads === 'user';
  const isLocked = (tool) => !isOnHere(tool) && ![ITEM_SCOPES.READ_ONLY, ITEM_SCOPES.OFF_HERE].includes(tool.scope);
  const mayChange = (tool) => tool.scope === ITEM_SCOPES.READ_ONLY || byUser(tool);
  const { INHERIT, OFF_HERE, READS, READS_NOT } = WORKSPACE_SCOPE_CHOICES;
  const choiceOf = (tool) => {
    if (isOnHere(tool)) return byUser(tool) ? READS_NOT : OFF_HERE;
    return tool.scope === ITEM_SCOPES.READ_ONLY ? READS : INHERIT;
  };
  const groups = [
    { id: server.readOnly ? 'reading' : 'own', tools: tools.filter((tool) => !isLocked(tool) && !mayChange(tool)) },
    { id: 'changing', tools: tools.filter((tool) => !isLocked(tool) && mayChange(tool)) },
    // Switched off for every workspace: one of them only takes away from a server.
    { id: 'off', tools: tools.filter(isLocked) },
  ];
  return groups.filter((group) => group.tools.length > 0).map((group) => ({
    id: group.id,
    title: t(`mcpReach.group.${group.id}`, { on: group.tools.filter(isOnHere).length, count: group.tools.length }),
    note: group.id === 'changing' || group.id === 'off' ? t(`mcpReach.group.${group.id}.note`) : '',
    tools: group.tools.map((tool) => ({
      name: tool.name,
      title: tool.title,
      note: isOnHere(tool) && byUser(tool) ? t('mcpReach.tool.byYou') : '',
      on: isOnHere(tool),
      item: group.id === 'off' ? null : flip(choiceOf(tool), tool),
    })),
  }));
}
