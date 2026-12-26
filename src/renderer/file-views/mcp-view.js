// The MCP servers, as lists in the preview (#1691, #1696). The workspace's has
// a switch for each global server and one more for how far it goes, *Read
// only* or *Read & write* (#1685); a server of its own stands below them. The
// global list is where servers are set up, taken out of use and removed, and
// where one says which of its tools a server offers at all.
//
// A server is set up in its dialog; its name opens that.

import contracts from '../generated/contracts.js';
import { t, tPlural } from '../i18n.js';
import { createListView } from './list-view.js';
import { mcpRows } from '../utils/workspace-page-view.js';
import { applyMenuItem } from '../utils/workspace-changes.js';
import { keepServerHere, promoteScopeItems, switchServerEverywhere } from '../utils/workspace-promotion.js';
import { REACH_STOPS } from '../utils/mcp-reach-view.js';
import { mcpToolsToggle, renderMcpTools } from '../components/McpReach.js';
import { endpointLine } from '../components/McpPanel.js';
import { CUBE_ICON, GLOBE_ICON, HOME_ICON, cancellable, followPermissions } from './reach-items.js';

const { ITEM_SCOPES, KNOWLEDGE_REF_KINDS, WORKSPACE_SCOPE_CHOICES, WORKSPACE_SCOPE_KINDS } = contracts;

const PLACE = { panel: 'tools', target: 'heading-mcp-servers' };

/** Whose tools are shown, for as long as a list is mounted. */
const memories = new WeakMap();

function openToolsOf(context) {
  if (!memories.has(context)) memories.set(context, new Set());
  return memories.get(context);
}

/** The dialog of a server in the settings; without an id the one for a new server. */
const openServer = (context, id = '') => context.openSettings?.({ ...PLACE, mcpServer: id });

/** The server's tools below its row, behind a button: they can be many. */
function toolsBelow(context, server, groups, { switchLabel, change }) {
  const count = groups.reduce((sum, group) => sum + group.tools.length, 0);
  if (count === 0) return null;
  const openTools = openToolsOf(context);
  return ({ act, redraw }) => {
    const box = document.createElement('div');
    const open = openTools.has(server.id);
    box.append(mcpToolsToggle({
      id: server.id,
      name: server.name,
      count,
      open,
      onToggle() {
        if (open) openTools.delete(server.id);
        else openTools.add(server.id);
        redraw();
      },
    }));
    if (open) box.append(...renderMcpTools(groups, { switchLabel, onPick: (item) => act(() => change(item)) }));
    return box;
  };
}

// ── This workspace ──

/** How far it goes here: only with what reads, or with everything the user lets it. */
function accessOf(server, change) {
  const readsOnly = server.reach.value === REACH_STOPS.READ;
  const itemOf = (stop) => server.reach.stops.find((candidate) => candidate.id === stop).item;
  return {
    on: !readsOnly,
    text: t(readsOnly ? 'fileView.folders.access.read' : 'fileView.folders.access.write'),
    label: t('fileView.mcp.access.switch', { name: server.name }),
    set: (write) => change(itemOf(write ? REACH_STOPS.ALL : REACH_STOPS.READ)),
  };
}

/** Whether it runs; one that could not be reached has its alert instead. */
function stateHere(server) {
  if (!server.available || server.failedConnection) return '';
  return server.state.kind === 'on' ? t('fileView.mcp.connected') : server.description;
}

/** How many of its tools are on where that is not all of them. */
function wordsHere(server) {
  const lines = [];
  const on = server.tools.filter((tool) => tool.on === true).length;
  if (server.available && on < server.tools.length) lines.push(tPlural('fileView.mcp.toolsOnHere', server.tools.length, { on }));
  if (server.keptReadOnly) lines.push(t('mcpReach.left.offReadOnly'));
  return lines;
}

function hereItem(context, server) {
  const { api, workspaceRoot } = context;
  const change = async (item) => cancellable(await applyMenuItem(api, workspaceRoot, server, item));
  // The one choice that changes whether it is on here: what else the menu holds is an action.
  const flip = server.menu?.items.find((item) => !item.action) ?? null;
  return {
    key: server.id,
    name: server.name,
    plainName: true,
    description: server.available ? stateHere(server) : t('fileView.grant.asks'),
    // One that could not be reached says why, with the sign that led here.
    alert: server.failedConnection ? server.description : '',
    lines: wordsHere(server),
    on: server.available,
    disabled: !flip,
    switchLabel: t('fileView.grant.switch', { name: server.name }),
    toggle: () => change(flip),
    open: () => openServer(context, server.serverId),
    access: server.available && server.reach ? accessOf(server, change) : null,
    below: toolsBelow(context, server, server.reach?.groups ?? [], { change }),
  };
}

/** A server only this workspace uses: no switch, it can go to every workspace, out of use or away. */
function ownItem(context, server) {
  const { api, workspaceRoot } = context;
  const { name, serverId } = server;
  const { on: _on, disabled: _disabled, toggle: _toggle, switchLabel: _label, ...item } = hereItem(context, server);
  return {
    ...item,
    on: null,
    icon: CUBE_ICON,
    tools: [{
      icon: GLOBE_ICON,
      label: t('fileView.grant.promote'),
      async run() {
        const answer = await promoteScopeItems({ api, root: workspaceRoot, kind: WORKSPACE_SCOPE_KINDS.MCP_SERVERS, names: [serverId] });
        return answer?.ok ? { ...answer, said: () => t('fileView.grant.promoted', { name }) } : answer;
      },
    }],
    ...takeOut(context, server, () => api.setWorkspaceScope({
      root: workspaceRoot, kind: WORKSPACE_SCOPE_KINDS.MCP_SERVERS, names: [serverId], scope: WORKSPACE_SCOPE_CHOICES.FOLLOW,
    })),
  };
}

// ── Every workspace ──

/** Out of use, or removed: its command and its secrets go with it, more than a grant one gives again. */
function takeOut({ api }, { name, serverId }, stop) {
  const remove = async () => {
    const answer = await api.deleteMcpServer(serverId);
    return answer?.ok
      ? { ok: true, said: () => t('fileView.grant.removed', { name }) }
      : { ok: false, error: answer?.errors?.[0] || answer?.error };
  };
  const answers = [{ label: t('fileView.grant.remove'), run: remove }];
  if (stop) {
    answers.unshift({
      label: t('fileView.knowledge.stop'),
      async run() {
        const answer = await stop();
        return answer?.ok ? { ok: true, said: () => t('fileView.knowledge.stopped', { name }) } : answer;
      },
    });
  }
  return { removeLabel: t('fileView.grant.remove'), confirm: t(stop ? 'fileView.mcp.remove.ask' : 'fileView.mcp.remove.askUnused'), answers, remove };
}

/** Its tools: which of them the server offers, to every workspace that uses it. */
function toolsOffered(server, disabledTools) {
  if (server.tools.length === 0) return [];
  const tools = server.tools.map((tool) => {
    const on = !disabledTools.includes(tool.name);
    return { name: tool.name, title: tool.title, note: '', on, item: { name: tool.name, on: !on } };
  });
  return [{ id: 'own', title: t('mcpReach.group.offered', { on: tools.filter((tool) => tool.on).length, count: tools.length }), note: '', tools }];
}

/** The workspaces that alone use a server. */
function onlyIn(serverId, prefs) {
  return Object.entries(prefs?.workspaceScopes ?? {})
    .filter(([, scope]) => scope?.mcpServers?.on?.includes(serverId))
    .map(([root]) => root.split(/[\\/]/).filter(Boolean).pop());
}

function globalItem(context, server, prefs) {
  const { api, workspaceRoot } = context;
  const { name, serverId } = server;
  const disabledTools = Array.isArray(prefs?.disabledTools) ? prefs.disabledTools : [];
  const groups = server.enabled ? toolsOffered(server, disabledTools) : [];
  const off = groups.flatMap((group) => group.tools).filter((tool) => !tool.on).length;
  const rooms = server.enabled ? [] : onlyIn(serverId, prefs);
  const use = (on) => switchServerEverywhere(api, serverId, on);
  return {
    key: server.id,
    name,
    plainName: true,
    description: endpointLine(server.server),
    lines: [
      ...(off > 0 ? [tPlural('fileView.mcp.toolsOffered', server.tools.length, { on: server.tools.length - off })] : []),
      ...(rooms.length ? [t('fileView.mcp.onlyIn', { names: rooms.join(', ') })] : []),
    ],
    on: null,
    icon: CUBE_ICON,
    open: () => openServer(context, serverId),
    links: server.enabled ? [] : [{ label: t(rooms.length ? 'fileView.grant.promote' : 'fileView.knowledge.add'), beside: true, run: () => use(true) }],
    tools: server.enabled && workspaceRoot ? [{
      icon: HOME_ICON,
      label: t('fileView.grant.keepHere'),
      confirm: t('fileView.grant.keepHere.ask'),
      confirmLabel: t('fileView.grant.keepHere.yes'),
      async run() {
        const answer = await keepServerHere({ api, root: workspaceRoot, id: serverId });
        return answer?.ok ? { ...answer, said: () => t('fileView.grant.keptHere', { name }) } : answer;
      },
    }] : [],
    ...takeOut(context, server, server.enabled ? () => use(false) : null),
    below: toolsBelow(context, server, groups, {
      switchLabel: 'fileView.mcp.offerTool',
      async change({ name: tool, on }) {
        const current = (await api.getUIPrefs())?.disabledTools;
        // Preferences that cannot be read are not an empty list: nothing is written then.
        if (!Array.isArray(current)) return { ok: false };
        const others = current.filter((entry) => entry !== tool);
        const saved = await api.setUIPrefs({ disabledTools: on ? others : [...others, tool] });
        return { ok: Boolean(saved) && !saved.error, error: saved?.error };
      },
    }),
  };
}

/** The switches for the global servers, and what is this workspace's own. */
function roomSections(context, servers) {
  const global = servers.filter((server) => server.enabled);
  const own = servers.filter((server) => !server.enabled && server.itemScope === ITEM_SCOPES.HERE);
  return [
    { key: 'switches', title: global.length ? t('fileView.global.switches') : '', items: global.map((server) => hereItem(context, server)) },
    { key: 'own', own: true, title: t('fileView.mcp.own'), items: own.map((server) => ownItem(context, server)), empty: t('fileView.mcp.own.empty') },
  ];
}

/** The servers every workspace has, and those that are set up and not used by every one. */
function globalSections(context, servers, prefs) {
  const itemsOf = (enabled) => servers.filter((server) => server.enabled === enabled).map((server) => globalItem(context, server, prefs));
  return [
    { key: 'own', own: true, items: itemsOf(true), empty: t('workspacePage.mcp.empty') },
    { key: 'unused', title: t('fileView.mcp.unused'), items: itemsOf(false) },
  ];
}

export const mcpView = createListView({
  id: 'mcp',
  kind: KNOWLEDGE_REF_KINDS.MCP,
  prefix: 'mcp',
  settings: PLACE,
  follow: followPermissions,

  async load(context) {
    const { api, knowledge } = context;
    const everywhere = knowledge.source === 'user';
    const [catalog, config, prefs] = await Promise.all([
      api.getMcpCatalog(),
      api.getChatConfiguration({ invokedSkills: [], scope: 'workspace' }),
      everywhere ? api.getUIPrefs() : null,
    ]);
    if (!catalog) return null;
    // By name: a server that is saved goes to the end of what is stored, and its row must not jump.
    const servers = mcpRows(catalog, config).sort((a, b) => a.name.localeCompare(b.name));
    return {
      sections: everywhere ? globalSections(context, servers, prefs) : roomSections(context, servers),
      note: catalog.loadFailed === true ? t('settings.mcp.loadFailed') : null,
    };
  },

  create: {
    direct: true,
    async run(context) {
      openServer(context);
      return { ok: true };
    },
  },
});
