import contracts from '../generated/contracts.js';
import { t } from '../i18n.js';
import { basenameOf } from './nativePath.js';
import { tildePath } from './program-allowance-view.js';
import { kindName, toolName } from './workspace-kind-words.js';
import { FILE_TOOL_GROUPS, fileGroupName, fileGroupOf, inKindOrder, kindOfTool } from './workspace-page-view.js';

/**
 * *Settings › All workspaces › Overview* (#1583, concept section 7): what can
 * be switched per workspace as rows, sorted by the kinds of the workspace page
 * (#1681), the base kit and every workspace as columns. Each cell says what applies there — *on*, *only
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
  ITEM_SCOPES,
  SKILL_SOURCES,
  SKILL_STATUS,
  WORKSPACE_KINDS,
  WORKSPACE_SCOPE_CHOICES,
  WORKSPACE_SCOPE_KINDS,
  classifyItemScope,
  isToolOnInBaseKit,
  readOnlyServerIn,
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
function scopeSteps(names, scopes, turnOn, kind) {
  // A server keeps what the user chose about reading (#1685), whichever way it is switched here.
  const back = kind === WORKSPACE_SCOPE_KINDS.MCP_SERVERS ? WORKSPACE_SCOPE_CHOICES.FOLLOW : WORKSPACE_SCOPE_CHOICES.INHERIT;
  const by = (scope) => names.filter((_, i) => scopes[i] === scope);
  const steps = turnOn
    ? [
      { scope: back, names: by(ITEM_SCOPES.OFF_HERE) },
      { scope: WORKSPACE_SCOPE_CHOICES.HERE, names: by(ITEM_SCOPES.OFF) },
    ]
    : [
      { scope: back, names: by(ITEM_SCOPES.HERE) },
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
    // On, but with its reading tools only (#1685): it counts as on, and the page is where that is changed.
    const readsOnly = kind === WORKSPACE_SCOPE_KINDS.MCP_SERVERS && names.every((name) => readOnlyServerIn(scopes, column.root, name));
    const all = aggregate(each);
    const state = readsOnly && all.checked === true ? cellOf('readOnly', t('workspacesOverview.state.readOnly'), true) : all;
    if (column.missing) return { column: column.key, ...state, action: null };
    const turnOn = state.checked !== true;
    return {
      column: column.key,
      ...state,
      action: { type: CELL_ACTIONS.SCOPE, root: column.root, kind, steps: scopeSteps(names, each, turnOn, kind), on: turnOn },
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
  /** @type {Record<string, object[]>} */
  const rowsOf = {};
  const into = (kind, ...rows) => { (rowsOf[kind] ??= []).push(...rows); };

  const inBaseTools = (name) => isToolOnInBaseKit(prefs, name);
  const toolRow = (id, name, names) => ({
    id,
    name,
    detail: names.join(', '),
    cells: scopedCells({
      kind: WORKSPACE_SCOPE_KINDS.TOOLS,
      names,
      inBase: inBaseTools,
      baseAction: { type: CELL_ACTIONS.BASE_TOOLS, names },
      columns,
      scopes,
    }),
  });
  const tools = list(config?.tools).filter((tool) => tool && typeof tool.name === 'string'
    && tool.group !== CONFIG_TOOL_GROUPS.MCP && !tool.mcpServer);
  // The many tools that work on files by their group, as on the workspace
  // page; the few of any other kind one by one.
  const onFiles = tools.filter((tool) => kindOfTool(tool) === 'files');
  for (const group of FILE_TOOL_GROUPS) {
    const names = onFiles.filter((tool) => fileGroupOf(tool) === group).map((tool) => tool.name);
    if (names.length) into('files', toolRow(`tools:${group}`, fileGroupName(group), names));
  }
  for (const tool of inKindOrder(tools)) {
    if (onFiles.includes(tool)) continue;
    // The tool that reads other workspaces' chats (#1569) says so itself.
    const id = tool.otherWorkspaces === true ? 'read-chats' : `tool:${tool.name}`;
    const name = toolName(tool.name);
    into(kindOfTool(tool), { ...toolRow(id, name || tool.name, [tool.name]), code: !name });
  }

  const servers = list(catalog?.servers).filter((server) => server && typeof server.id === 'string');
  into('mcp', ...servers.map((server) => ({
    id: `mcp:${server.id}`,
    name: server.label || server.id,
    cells: scopedCells({
      kind: WORKSPACE_SCOPE_KINDS.MCP_SERVERS,
      names: [server.id],
      inBase: () => server.enabled === true,
      baseAction: { type: CELL_ACTIONS.BASE_MCP, id: server.id },
      columns,
      scopes,
    }),
  })));

  // Your own skills and the system's; a folder's skills belong to it alone.
  into('skill', ...list(skills?.skills)
    .filter((skill) => skill && typeof skill.name === 'string'
      && skill.status !== SKILL_STATUS.INVALID && skill.status !== SKILL_STATUS.SHADOWED
      && skill.source !== SKILL_SOURCES.WORKSPACE_AGENTS)
    .map((skill) => ({
      id: `skill:${skill.name}`,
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
    })));

  const globalHosts = list(overview?.global?.hosts).filter((host) => typeof host === 'string');
  const hosts = [...new Set([...globalHosts, ...workspaces.flatMap((ws) => list(ws.hosts)), ...list(seenHosts)])]
    .filter((host) => typeof host === 'string' && host)
    .sort((a, b) => a.localeCompare(b));
  // Hosts add up (concept section 2, rule 4): one kept open everywhere is
  // open in every workspace and cannot be left out of one.
  for (const host of hosts) {
    const everywhere = globalHosts.includes(host);
    into('shell', {
      id: `host:${host}`,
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
  const sections = WORKSPACE_KINDS.filter(({ id }) => rowsOf[id]?.length)
    .map(({ id, symbols }) => ({ id, symbol: symbols[0], label: kindName(id), rows: rowsOf[id] }));
  return { columns, sections, empty: workspaces.length === 0 };
}
