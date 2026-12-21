import contracts from '../generated/contracts.js';
import { t } from '../i18n.js';
import { basenameOf } from './nativePath.js';
import { tildePath } from './program-allowance-view.js';
import { BUILT_IN_GROUPS, GROUP_ICONS } from './workspace-page-view.js';

/**
 * *Settings › All workspaces › Overview* (#1583, concept section 7): tools,
 * MCP servers, skills and connections as rows, the base kit and every
 * workspace as columns. Each cell says what applies there — *on*, *only
 * here*, *off here*, *2 of 3* or nothing — and names what a click changes.
 *
 * Pure: it reads what the settings already read (the preferences with the
 * workspaces' scopes, the chat configuration for the tool list, the MCP and
 * skill catalogues, the security overview for the workspaces and their
 * hosts) and decides nothing main would decide differently: what a click
 * asks for still goes through the calls the workspace page and the settings
 * use, with their confirmations.
 */

const {
  CONFIG_TOOL_GROUPS,
  CONNECTION_TOOLS,
  ITEM_SCOPES,
  SKILL_SOURCES,
  SKILL_STATUS,
  WORKSPACE_SCOPE_CHOICES,
  WORKSPACE_SCOPE_KINDS,
  classifyItemScope,
  isToolOnInBaseKit,
  scopeFor,
} = contracts;

/** The column of the base kit; every other column is keyed by its root. */
export const BASE_COLUMN = 'base';

/** What a click on a cell asks for. */
export const CELL_ACTIONS = Object.freeze({
  /** The workspace's scope for the names, in one or two steps. */
  SCOPE: 'scope',
  /** Tools switched in the base kit. */
  BASE_TOOLS: 'base-tools',
  /** An MCP server switched in the base kit. */
  BASE_MCP: 'base-mcp',
  /** A skill ticked or unticked in the base kit. */
  BASE_SKILL: 'base-skill',
  /** A host kept open, for every workspace or for one. */
  HOST_ADD: 'host-add',
  /** A host no longer kept open. */
  HOST_REMOVE: 'host-remove',
});

const list = (value) => (Array.isArray(value) ? value : []);

/** The words of a state, and whether the cell counts as on. */
function cellOf(kind, words, checked) {
  return { kind, text: words, checked };
}

/**
 * The state of `names` in a workspace, from their scopes: on as everywhere,
 * on only here, off here, off, or some of them on.
 *
 * @param {string[]} scopes  one ITEM_SCOPES value per name
 */
function aggregate(scopes) {
  const on = scopes.filter((scope) => scope === ITEM_SCOPES.EVERYWHERE || scope === ITEM_SCOPES.HERE).length;
  const total = scopes.length;
  if (on === total) {
    return scopes.includes(ITEM_SCOPES.HERE)
      ? cellOf('here', t('workspacesOverview.state.here'), true)
      : cellOf('on', t('workspacesOverview.state.on'), true);
  }
  if (on === 0) {
    return scopes.includes(ITEM_SCOPES.OFF_HERE)
      ? cellOf('offHere', t('workspacesOverview.state.offHere'), false)
      : cellOf('off', t('workspacesOverview.state.off'), false);
  }
  return cellOf('partly', t('workspacesOverview.state.partly', { on, total }), 'mixed');
}

/** The base kit's state of `names`: on, off, or some of them. */
function baseState(flags) {
  const on = flags.filter(Boolean).length;
  if (on === flags.length) return cellOf('on', t('workspacesOverview.state.on'), true);
  if (on === 0) return cellOf('off', t('workspacesOverview.state.off'), false);
  return cellOf('partly', t('workspacesOverview.state.partly', { on, total: flags.length }), 'mixed');
}

/**
 * The steps that switch `names` on or off in a workspace, from their scopes
 * there: what is left out comes back, what is off in the base kit is added
 * here — or the other way round.
 */
function scopeSteps(names, scopes, turnOn) {
  const by = (scope) => names.filter((_, i) => scopes[i] === scope);
  const steps = turnOn
    ? [
      { scope: WORKSPACE_SCOPE_CHOICES.INHERIT, names: by(ITEM_SCOPES.OFF_HERE) },
      { scope: WORKSPACE_SCOPE_CHOICES.HERE, names: by(ITEM_SCOPES.OFF) },
    ]
    : [
      { scope: WORKSPACE_SCOPE_CHOICES.INHERIT, names: by(ITEM_SCOPES.HERE) },
      { scope: WORKSPACE_SCOPE_CHOICES.OFF_HERE, names: by(ITEM_SCOPES.EVERYWHERE) },
    ];
  return steps.filter((step) => step.names.length > 0);
}

/**
 * One row of switchable items: the base kit's cell, then one per workspace.
 *
 * @param {object} options
 * @param {string} options.kind  a WORKSPACE_SCOPE_KINDS value
 * @param {string[]} options.names
 * @param {(name: string) => boolean} options.inBase
 * @param {object} options.baseAction  what the base cell asks for, without `on`
 * @param {Array<object>} options.columns
 * @param {unknown} options.scopes
 */
function scopedCells({ kind, names, inBase, baseAction, columns, scopes }) {
  return columns.map((column) => {
    if (column.base) {
      const state = baseState(names.map(inBase));
      return { column: column.key, ...state, action: { ...baseAction, on: state.checked !== true } };
    }
    const lists = scopeFor(scopes, column.root, kind);
    const each = names.map((name) => classifyItemScope(inBase(name), lists, name));
    const state = aggregate(each);
    if (column.missing) return { column: column.key, ...state, action: null };
    const turnOn = state.checked !== true;
    return {
      column: column.key,
      ...state,
      action: { type: CELL_ACTIONS.SCOPE, root: column.root, kind, steps: scopeSteps(names, each, turnOn), on: turnOn },
    };
  });
}

/**
 * @param {object} sources
 * @param {any} sources.prefs  the UI preferences, with `workspaceScopes`
 * @param {any} sources.config  the chat configuration: the tool list
 * @param {any} sources.catalog  the MCP catalogue
 * @param {any} sources.skills  the skill catalogue
 * @param {any} sources.overview  the security overview: workspaces and hosts
 * @param {string[]} [sources.seenHosts]  hosts shown since the page opened:
 *   one closed everywhere keeps its row, so a click does not take it away
 */
export function describeWorkspacesOverview({ prefs, config, catalog, skills, overview, seenHosts = [] }) {
  const homeDir = overview?.homeDir || '';
  const workspaces = list(overview?.workspaces).filter((ws) => ws && typeof ws.root === 'string');
  const columns = [
    { key: BASE_COLUMN, base: true, name: t('workspacesOverview.base'), sub: t('workspacesOverview.base.sub') },
    ...workspaces.map((ws) => ({
      key: ws.root,
      root: ws.root,
      name: basenameOf(ws.root) || ws.root,
      path: tildePath(ws.root, homeDir),
      open: ws.open === true,
      missing: ws.missing === true,
      sub: ws.missing
        ? t('workspacesOverview.column.missing')
        : ws.open ? t('workspacesOverview.column.open') : '',
    })),
  ];
  const scopes = prefs?.workspaceScopes;
  const sections = [];

  // Tools, by the groups the workspace page shows; reading other workspaces'
  // chats is a connection (#1582) and has a row of its own there.
  const tools = list(config?.tools).filter((tool) => tool && typeof tool.name === 'string'
    && tool.group !== CONFIG_TOOL_GROUPS.MCP && !tool.mcpServer && tool.otherWorkspaces !== true
    && !CONNECTION_TOOLS.includes(tool.name));
  const byGroup = new Map();
  for (const tool of tools) {
    const group = BUILT_IN_GROUPS.includes(tool.group) ? tool.group : CONFIG_TOOL_GROUPS.OTHER;
    if (!byGroup.has(group)) byGroup.set(group, []);
    byGroup.get(group).push(tool.name);
  }
  const inBaseTools = (name) => isToolOnInBaseKit(prefs, name);
  const toolRows = BUILT_IN_GROUPS.filter((group) => byGroup.has(group)).map((group) => {
    const names = byGroup.get(group);
    return {
      id: `tools:${group}`,
      icon: GROUP_ICONS[group],
      name: t(`chat.config.group.${group}`),
      detail: names.join(', '),
      cells: scopedCells({
        kind: WORKSPACE_SCOPE_KINDS.TOOLS,
        names,
        inBase: inBaseTools,
        baseAction: { type: CELL_ACTIONS.BASE_TOOLS, names },
        columns,
        scopes,
      }),
    };
  });
  if (toolRows.length) sections.push({ id: 'tools', label: t('workspacesOverview.section.tools'), rows: toolRows });

  const servers = list(catalog?.servers).filter((server) => server && typeof server.id === 'string');
  if (servers.length) {
    sections.push({
      id: 'mcp',
      label: t('workspacesOverview.section.mcp'),
      rows: servers.map((server) => ({
        id: `mcp:${server.id}`,
        icon: 'plug',
        name: server.label || server.id,
        cells: scopedCells({
          kind: WORKSPACE_SCOPE_KINDS.MCP_SERVERS,
          names: [server.id],
          inBase: () => server.enabled === true,
          baseAction: { type: CELL_ACTIONS.BASE_MCP, id: server.id },
          columns,
          scopes,
        }),
      })),
    });
  }

  // Your own skills and the system's; a folder's skills belong to it alone.
  const skillRows = list(skills?.skills)
    .filter((skill) => skill && typeof skill.name === 'string'
      && skill.status !== SKILL_STATUS.INVALID && skill.status !== SKILL_STATUS.SHADOWED
      && skill.source !== SKILL_SOURCES.WORKSPACE_AGENTS)
    .map((skill) => ({
      id: `skill:${skill.name}`,
      icon: 'book',
      name: skill.name,
      code: true,
      cells: scopedCells({
        kind: WORKSPACE_SCOPE_KINDS.SKILLS,
        names: [skill.name],
        inBase: () => skill.status === SKILL_STATUS.ACTIVE,
        baseAction: { type: CELL_ACTIONS.BASE_SKILL, name: skill.name },
        columns,
        scopes,
      }),
    }));
  if (skillRows.length) sections.push({ id: 'skills', label: t('workspacesOverview.section.skills'), rows: skillRows });

  const connections = [];
  // The tool that reads other workspaces' chats (#1569) says so itself.
  const readChats = list(config?.tools).find((tool) => tool?.otherWorkspaces === true && typeof tool.name === 'string');
  if (readChats) {
    connections.push({
      id: 'read-chats',
      icon: 'chat',
      name: t('workspacePage.readChats.name'),
      cells: scopedCells({
        kind: WORKSPACE_SCOPE_KINDS.TOOLS,
        names: [readChats.name],
        inBase: inBaseTools,
        baseAction: { type: CELL_ACTIONS.BASE_TOOLS, names: [readChats.name] },
        columns,
        scopes,
      }),
    });
  }
  const globalHosts = list(overview?.global?.hosts).filter((host) => typeof host === 'string');
  const hosts = [...new Set([...globalHosts, ...workspaces.flatMap((ws) => list(ws.hosts)), ...list(seenHosts)])]
    .filter((host) => typeof host === 'string' && host)
    .sort((a, b) => a.localeCompare(b));
  // Hosts add up (concept section 2, rule 4): one kept open everywhere is
  // open in every workspace and cannot be left out of one.
  for (const host of hosts) {
    const everywhere = globalHosts.includes(host);
    connections.push({
      id: `host:${host}`,
      icon: 'link',
      name: host,
      code: true,
      cells: columns.map((column) => {
        if (column.base) {
          return everywhere
            ? { column: column.key, ...cellOf('on', t('workspacesOverview.state.on'), true), action: { type: CELL_ACTIONS.HOST_REMOVE, host, root: null, on: false } }
            : { column: column.key, ...cellOf('off', t('workspacesOverview.state.off'), false), action: { type: CELL_ACTIONS.HOST_ADD, host, root: null, on: true } };
        }
        if (everywhere) return { column: column.key, ...cellOf('on', t('workspacesOverview.state.on'), true), action: null, inherited: true };
        const own = list(workspaces.find((ws) => ws.root === column.root)?.hosts).includes(host);
        const state = own
          ? cellOf('here', t('workspacesOverview.state.here'), true)
          : cellOf('off', t('workspacesOverview.state.off'), false);
        if (column.missing) return { column: column.key, ...state, action: null };
        return {
          column: column.key,
          ...state,
          action: { type: own ? CELL_ACTIONS.HOST_REMOVE : CELL_ACTIONS.HOST_ADD, host, root: column.root, on: !own },
        };
      }),
    });
  }
  if (connections.length) sections.push({ id: 'connections', label: t('workspacesOverview.section.connections'), rows: connections });

  return { columns, sections, empty: workspaces.length === 0 };
}
