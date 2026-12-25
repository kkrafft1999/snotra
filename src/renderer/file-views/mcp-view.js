// The MCP servers, as lists in the preview (#1691): one for those that are on
// here with all their tools, one for those that only read, one for those that
// are off. Each server has the control of how far it reaches here (#1685); what
// is set up once for every workspace stays in the settings.

import contracts from '../generated/contracts.js';
import { t } from '../i18n.js';
import { createListView } from './list-view.js';
import { mcpRows } from '../utils/workspace-page-view.js';
import { applyMenuItem } from '../utils/workspace-changes.js';
import { renderMcpReach } from '../components/McpReach.js';
import { cancellable, followPermissions } from './reach-items.js';

const { KNOWLEDGE_REF_KINDS, WORKSPACE_SCOPE_CHOICES } = contracts;

const PLACE = { panel: 'tools', target: 'heading-mcp-servers' };
const SERVER_ICON = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" focusable="false"><path d="M12 22v-5M9 8V2M15 8V2M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8Z"/></svg>';

/**
 * What a mounted list remembers: the servers it has shown, so that one whose
 * reach was changed stays where the user's hand is, and whose tools are open.
 */
const memories = new WeakMap();

function memoryOf(context) {
  if (!memories.has(context)) memories.set(context, { seen: new Set(), open: new Set() });
  return memories.get(context);
}

function serverItem(context, server, source) {
  const { api, workspaceRoot } = context;
  const { open } = memoryOf(context);
  const openSettings = () => context.openSettings?.({ ...PLACE });
  const change = async (item) => cancellable(await applyMenuItem(api, workspaceRoot, server, item));
  return {
    key: server.id,
    name: server.name,
    plainName: true,
    // A server that failed says why, with the sign that led here.
    description: server.failedConnection ? '' : server.description,
    alert: server.failedConnection ? server.description : '',
    lines: server.level === source ? [] : [t('fileView.mcp.moved', { name: t(`fileView.mcp.line.${server.level}`) })],
    on: null,
    icon: SERVER_ICON,
    open: openSettings,
    // What the control does already is not offered a second time.
    links: (server.menu?.items ?? []).filter((item) => !item.inControl).map((item) => ({
      label: item.label,
      // The one way to a server that is off everywhere must be in sight.
      always: item.choice === WORKSPACE_SCOPE_CHOICES.HERE && !server.reach,
      run: () => change(item),
    })),
    extra: server.reach ? ({ act, redraw }) => renderMcpReach(server, {
      idFor: (key) => `preview-${key}`,
      open: open.has(server.id),
      onToggle() {
        if (open.has(server.id)) open.delete(server.id);
        else open.add(server.id);
        redraw();
      },
      onPick: (item) => act(() => change(item)),
    }) : null,
  };
}

export const mcpView = createListView({
  id: 'mcp',
  kind: KNOWLEDGE_REF_KINDS.MCP,
  prefix: 'mcp',
  settings: PLACE,
  follow: followPermissions,

  async load(context) {
    const [catalog, config] = await Promise.all([
      context.api.getMcpCatalog(),
      context.api.getChatConfiguration({ invokedSkills: [], scope: 'workspace' }),
    ]);
    if (!catalog) return null;
    const { source } = context.knowledge;
    const { seen } = memoryOf(context);
    const servers = mcpRows(catalog, config).filter((server) => server.level === source || seen.has(server.id));
    for (const server of servers) seen.add(server.id);
    return {
      sections: [{ items: servers.map((server) => serverItem(context, server, source)) }],
      emptyLabel: t(catalog.servers?.length ? `fileView.mcp.empty.${source}` : 'workspacePage.mcp.empty'),
      addLabel: t('fileView.mcp.add'),
    };
  },

  create: {
    direct: true,
    async run(context) {
      context.openSettings?.({ ...PLACE });
      return { ok: true };
    },
  },
});
