// The MCP servers, as lists in the preview (#1691): what this workspace does
// with each of them, and what holds for every workspace. Both lists show every
// server that is set up, like Python and the shell in the commands: a switch in
// front, in the workspace's list one more for how far the server goes, *Read
// only* or *Read & write* (#1685), and its tools below, a switch each.
//
// A server is set up once, in its dialog in the settings; its name opens that.

import contracts from '../generated/contracts.js';
import { t, tPlural } from '../i18n.js';
import { createListView } from './list-view.js';
import { mcpRows } from '../utils/workspace-page-view.js';
import { applyMenuItem } from '../utils/workspace-changes.js';
import { keepServerHere, promoteScopeItems, switchServerEverywhere } from '../utils/workspace-promotion.js';
import { REACH_STOPS } from '../utils/mcp-reach-view.js';
import { mcpToolsToggle, renderMcpTools } from '../components/McpReach.js';
import { endpointLine } from '../components/McpPanel.js';
import { GLOBE_ICON, HOME_ICON, cancellable, everywhereRemoval, followPermissions } from './reach-items.js';

const { ITEM_SCOPES, KNOWLEDGE_REF_KINDS, WORKSPACE_SCOPE_KINDS } = contracts;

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

/** How many of its tools are on where that is not all of them, and what is different here: a short line each. */
function wordsHere(server) {
  const lines = [];
  const on = server.tools.filter((tool) => tool.on === true).length;
  if (server.available && on < server.tools.length) lines.push(tPlural('fileView.mcp.toolsOnHere', server.tools.length, { on }));
  if (server.itemScope === ITEM_SCOPES.HERE) lines.push(t('fileView.grant.onHere'));
  else if (server.itemScope === ITEM_SCOPES.OFF_HERE) lines.push(t('fileView.grant.offHere'));
  else if (!server.available) lines.push(t('fileView.mcp.offGlobal'));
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
    description: stateHere(server),
    // One that could not be reached says why, with the sign that led here.
    alert: server.failedConnection ? server.description : '',
    lines: wordsHere(server),
    on: server.available,
    disabled: !flip,
    switchLabel: t('fileView.grant.switch', { name: server.name }),
    toggle: () => change(flip),
    open: () => openServer(context, server.serverId),
    access: server.available && server.reach ? accessOf(server, change) : null,
    tools: server.itemScope === ITEM_SCOPES.HERE ? [{
      icon: GLOBE_ICON,
      label: t('fileView.grant.promote'),
      async run() {
        const answer = await promoteScopeItems({ api, root: workspaceRoot, kind: WORKSPACE_SCOPE_KINDS.MCP_SERVERS, names: [server.serverId] });
        return answer?.ok ? { ...answer, said: () => t('fileView.grant.promoted', { name: server.name }) } : answer;
      },
    }] : [],
    below: toolsBelow(context, server, server.reach?.groups ?? [], { change }),
  };
}

// ── Every workspace ──

/** Its tools with the switch of the settings: off there is off in every workspace. */
function toolsEverywhere(server, disabledTools) {
  if (!server.enabled || server.tools.length === 0) return [];
  const tools = server.tools.map((tool) => {
    const on = !disabledTools.includes(tool.name);
    return { name: tool.name, title: tool.title, note: '', on, item: { name: tool.name, on: !on } };
  });
  return [{ id: 'own', title: t('mcpReach.group.own', { on: tools.filter((tool) => tool.on).length, count: tools.length }), note: '', tools }];
}

function everywhereItem(context, server, disabledTools) {
  const { api, workspaceRoot } = context;
  const { name, serverId } = server;
  const groups = toolsEverywhere(server, disabledTools);
  const lines = [];
  const off = groups.flatMap((group) => group.tools).filter((tool) => !tool.on).length;
  if (off > 0) lines.push(tPlural('fileView.mcp.toolsOn', server.tools.length, { on: server.tools.length - off }));
  if (server.itemScope === ITEM_SCOPES.HERE) lines.push(t('fileView.grant.onHere'));
  else if (server.itemScope === ITEM_SCOPES.OFF_HERE) lines.push(t('fileView.grant.offHere'));
  return {
    key: server.id,
    name,
    plainName: true,
    description: endpointLine(server.server),
    lines,
    on: server.enabled,
    switchLabel: t('fileView.mcp.switchEverywhere', { name }),
    toggle: (on) => switchServerEverywhere(api, serverId, on),
    open: () => openServer(context, serverId),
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
    ...everywhereRemoval(name, async () => {
      const answer = await api.deleteMcpServer(serverId);
      return answer?.ok ? { ok: true } : { ok: false, error: answer?.errors?.[0] || answer?.error };
    }),
    // Its command and its secrets go with it: more than a grant one gives again.
    confirm: t('fileView.mcp.remove.ask'),
    below: toolsBelow(context, server, groups, {
      switchLabel: 'fileView.mcp.switchEverywhere',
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
    const disabledTools = Array.isArray(prefs?.disabledTools) ? prefs.disabledTools : [];
    // By name: a server that is saved goes to the end of what is stored, and its row must not jump with its switch.
    const servers = mcpRows(catalog, config).sort((a, b) => a.name.localeCompare(b.name));
    return {
      sections: [{ key: 'switches', title: !everywhere && servers.length ? t('fileView.global.switches') : '', items: servers.map((server) => (everywhere ? everywhereItem(context, server, disabledTools) : hereItem(context, server))) }],
      note: catalog.loadFailed === true ? t('settings.mcp.loadFailed') : null,
      emptyLabel: t('workspacePage.mcp.empty'),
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
