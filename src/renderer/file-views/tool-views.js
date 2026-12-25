// The web, the images and the earlier chats, as lists in the preview (#1691):
// the switch of a tool in this workspace, what it is set up with, and — for the
// chats of this workspace — the chats it can look into.

import contracts from '../generated/contracts.js';
import { t, tMessage } from '../i18n.js';
import { createListView } from './list-view.js';
import { toolName } from '../utils/workspace-kind-words.js';
import { followPermissions, readReach, toolSwitchItem } from './reach-items.js';

const { KNOWLEDGE_LIST_TOOLS, KNOWLEDGE_REF_KINDS, TOOL_OFFER_REASONS, WEB_SEARCH_PROVIDER_NAMES } = contracts;
const { WEB, IMAGES, CHATS } = KNOWLEDGE_REF_KINDS;

const WEB_SEARCH_PLACE = { panel: 'tools', target: 'heading-web-search' };
const IMAGE_PLACE = { panel: 'tools', target: 'heading-image-generation' };
const SWITCH_PLACE = { panel: 'security' };

/** As many chats as are worth a look here; the history has them all. */
const MAX_CHATS = 30;

const line = (paths) => `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" focusable="false">${paths}</svg>`;
const KEY_ICON = line('<circle cx="8" cy="15" r="4"/><path d="m10.8 12.2 8.200-8.200M16 7l3 3"/>');
const CHAT_ICON = line('<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2Z"/>');

/** Why a tool that is switched on is not offered all the same. */
function reasonLine(tool) {
  if (tool.on || !tool.reason || tool.reason === TOOL_OFFER_REASONS.SWITCHED_OFF) return null;
  if (tool.reason === TOOL_OFFER_REASONS.NOT_CONFIGURED) return t('fileView.grant.reason.notConfigured');
  if (tool.reason === TOOL_OFFER_REASONS.NO_IMAGE_INPUT) return t('fileView.grant.reason.noImageInput');
  return null;
}

/** The tool's switch for this workspace, with what keeps it from working. */
function switchItem(context, tool) {
  const item = toolSwitchItem(context, {
    key: tool.name, name: toolName(tool.name) || tool.name, description: t(`tools.short.${tool.name}`), members: [tool],
  });
  const why = item.on ? reasonLine(tool) : null;
  return why ? { ...item, lines: [...item.lines, why] } : item;
}

/** What a tool is set up with: one for every workspace, changed in the settings. */
function setupItem(context, { key, name, description, place }) {
  return {
    key,
    name,
    plainName: true,
    description,
    lines: [t('fileView.grant.forEveryRoom')],
    on: null,
    icon: KEY_ICON,
    links: [{
      label: t('workspacePage.tools.setUp'),
      always: true,
      async run() {
        context.openSettings?.({ ...place });
        return { ok: true };
      },
    }],
  };
}

async function webSetup(context) {
  const state = await context.api.getWebSearchState?.();
  if (!state || state.available === false) return null;
  const provider = WEB_SEARCH_PROVIDER_NAMES[state.provider] ?? '';
  const key = t(state.hasApiKey ? 'fileView.grant.keySet' : 'fileView.grant.keyMissing');
  return setupItem(context, {
    key: 'web-provider', name: t('fileView.web.provider'), description: [provider, key].filter(Boolean).join(' · '), place: WEB_SEARCH_PLACE,
  });
}

async function imageSetup(context) {
  const state = await context.api.getImageGenerationState?.();
  if (!state || state.available === false) return null;
  const key = t(state.hasApiKey ? 'fileView.grant.keySet' : 'fileView.grant.keyMissing');
  return setupItem(context, {
    key: 'image-model', name: t('fileView.images.model'), description: [state.model, key].filter(Boolean).join(' · '), place: IMAGE_PLACE,
  });
}

/** The chats of this workspace, newest first — without the one that is open. */
async function chatItems(context) {
  const history = await context.api.getChatHistory?.();
  const chats = (Array.isArray(history?.sessions) ? history.sessions : [])
    .filter((chat) => chat?.id && chat.id !== history.activeChatId)
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  const lang = document.documentElement.lang || undefined;
  const items = chats.slice(0, MAX_CHATS).map((chat) => {
    const name = tMessage(chat.title) || t('chat.title.new');
    return {
      key: `chat:${chat.id}`,
      name,
      plainName: true,
      description: chat.updatedAt ? new Date(chat.updatedAt).toLocaleDateString(lang, { dateStyle: 'medium' }) : '',
      on: null,
      icon: CHAT_ICON,
      open: context.openChat ? () => context.openChat(chat.id) : null,
    };
  });
  return { items, total: chats.length };
}

/** What stands below the switch of each list. */
const MORE = {
  [WEB]: { search: async (context) => ({ item: await webSetup(context) }) },
  [IMAGES]: { generate: async (context) => ({ item: await imageSetup(context) }) },
  [CHATS]: {
    workspace: async (context) => {
      const { items, total } = await chatItems(context);
      if (!items.length) return { line: t('fileView.chats.none') };
      const title = total > items.length
        ? t('fileView.chats.newest', { shown: items.length, total })
        : t('fileView.chats.here');
      return { section: { title, items } };
    },
  },
};

function toolListView({ kind, settings }) {
  return createListView({
    id: kind,
    kind,
    prefix: kind,
    settings,
    follow: followPermissions,

    async load(context) {
      const { config } = await readReach(context);
      const { source } = context.knowledge;
      const tool = (config?.tools ?? []).find((entry) => entry?.name === KNOWLEDGE_LIST_TOOLS[kind][source] && !entry.mcpServer);
      if (!tool) return null;
      const more = await MORE[kind]?.[source]?.(context);
      const first = switchItem(context, tool);
      if (more?.line) first.lines = [...first.lines, more.line];
      return {
        sections: [
          { items: [first, ...(more?.item ? [more.item] : [])] },
          ...(more?.section ? [more.section] : []),
        ],
        canCreate: false,
      };
    },

    create: { run: async () => ({ ok: true }) },
  });
}

export const webView = toolListView({ kind: WEB, settings: (source) => (source === 'search' ? WEB_SEARCH_PLACE : SWITCH_PLACE) });
export const imagesView = toolListView({ kind: IMAGES, settings: (source) => (source === 'generate' ? IMAGE_PLACE : SWITCH_PLACE) });
export const chatsView = toolListView({ kind: CHATS, settings: SWITCH_PLACE });
