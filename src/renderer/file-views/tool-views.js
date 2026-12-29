// The web, the images and the earlier chats, as lists in the preview (#1691):
// the switch of a tool in this workspace, what it is set up with, and — for the
// chats of this workspace — the chats it can look into. Searching the web and
// reading its pages share one list, with the search provider asked here.

import contracts from '../generated/contracts.js';
import { t, tMessage } from '../i18n.js';
import { createListView } from './list-view.js';
import { toolName } from '../utils/workspace-kind-words.js';
import { GLOBE_ICON, followPermissions, readReach, segmentedChoice, toolSwitchItem } from './reach-items.js';

const {
  APP_LOCALES, HTML_PREVIEW_CDNS, PLACES, KNOWLEDGE_LIST_TOOLS, KNOWLEDGE_REF_KINDS, TOOL_OFFER_REASONS, WEB_SEARCH_PROVIDER_NAMES, WORKSPACE_SETTING_KEYS,
} = contracts;
const { WEB, IMAGES, CHATS } = KNOWLEDGE_REF_KINDS;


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
        context.openSettings?.(place);
        return { ok: true };
      },
    }],
  };
}

/** Which key is missing for the choice of the provider. */
function providerWords({ effective, keys }) {
  const name = (id) => WEB_SEARCH_PROVIDER_NAMES[id];
  const words = [];
  if (keys[effective] !== true) words.push(t('fileView.web.provider.missing', { provider: name(effective) }));
  for (const id of Object.keys(WEB_SEARCH_PROVIDER_NAMES)) {
    if (id !== effective && keys[id] !== true) words.push(t('fileView.web.provider.noKey', { provider: name(id) }));
  }
  return words.join(' ');
}

/**
 * The provider the search asks in this workspace, in the search's own row
 * (#1696). The keys hold for every workspace, so one without a key cannot be
 * chosen here.
 */
function providerChoice({ api, workspaceRoot, openSettings }, view, act) {
  const box = segmentedChoice({
    id: 'web-provider',
    label: t('fileView.web.provider'),
    about: providerWords(view),
    options: Object.entries(WEB_SEARCH_PROVIDER_NAMES).map(([id, name]) => ({
      value: id, text: name, lang: APP_LOCALES.EN, checked: id === view.effective, disabled: view.keys[id] !== true && id !== view.effective,
    })),
    choose: (id) => act(() => api.setWorkspaceSetting({
      root: workspaceRoot, key: WORKSPACE_SETTING_KEYS.WEB_SEARCH_PROVIDER, value: id,
    })),
  });
  const keys = document.createElement('button');
  keys.type = 'button';
  keys.className = 'memory-view__link web-provider__keys';
  keys.dataset.focusKey = 'provider-keys';
  keys.textContent = t('fileView.web.provider.keys');
  keys.addEventListener('click', () => openSettings?.(PLACES.WEB_SEARCH_KEYS));
  box.append(keys);
  return box;
}

async function imageSetup(context) {
  const state = await context.api.getImageGenerationState?.();
  if (!state || state.available === false) return null;
  const key = t(state.hasApiKey ? 'fileView.grant.keySet' : 'fileView.grant.keyMissing');
  return setupItem(context, {
    key: 'image-model', name: t('fileView.images.model'), description: [state.model, key].filter(Boolean).join(' · '), place: PLACES.IMAGE_MODEL,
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

/** What belongs to a list besides the switches of its tools. */
const MORE = {
  [IMAGES]: async (context) => ({ item: await imageSetup(context) }),
  [CHATS]: async (context) => {
    const { items, total } = await chatItems(context);
    if (!items.length) return {};
    const title = total > items.length
      ? t('fileView.chats.newest', { shown: items.length, total })
      : t('fileView.chats.here');
    return { section: { key: 'chats', title, items } };
  },
};

/** The images and the chats: a switch for each of the kind's tools, and what belongs to them. */
function toolListView(kind) {
  return createListView({
    id: kind,
    kind,
    prefix: kind,
    follow: followPermissions,

    async load(context) {
      const [{ config }, more] = await Promise.all([readReach(context), MORE[kind](context)]);
      const items = Object.values(KNOWLEDGE_LIST_TOOLS[kind])
        .map((name) => (config?.tools ?? []).find((entry) => entry?.name === name && !entry.mcpServer))
        .filter(Boolean)
        .map((tool) => switchItem(context, tool));
      if (!items.length) return null;
      return {
        sections: [
          { key: 'switches', title: t('fileView.global.switches'), items: [...items, ...(more.item ? [more.item] : [])] },
          ...(more.section ? [more.section] : []),
        ],
        canCreate: false,
      };
    },

    create: { run: async () => ({ ok: true }) },
  });
}

/**
 * The servers the user allowed for this workspace's HTML pages (#1709). A new
 * one is allowed where a page asks for it, above the page.
 */
function previewSection({ api }, hosts) {
  return {
    key: 'preview',
    title: t('fileView.web.preview'),
    about: t('fileView.web.preview.about', { names: HTML_PREVIEW_CDNS.map((cdn) => cdn.name).join(', ') }),
    empty: t('fileView.web.preview.empty'),
    items: hosts.map((host) => ({
      key: `preview:${host}`,
      name: host,
      compact: true,
      on: null,
      icon: GLOBE_ICON,
      removeLabel: t('fileView.grant.remove'),
      async remove() {
        const answer = await api.htmlPreview.setHosts([host], false);
        if (!answer?.ok) return { ok: false };
        return { ok: true, said: () => t('fileView.grant.removed', { name: host }), undo: () => api.htmlPreview.setHosts([host], true) };
      },
    })),
  };
}

/** Everything about the web in one list (the user, 2026-12-25). */
export const webView = createListView({
  id: WEB,
  kind: WEB,
  prefix: WEB,
  follow: followPermissions,

  async load(context) {
    const { config } = await readReach(context);
    const toolOf = (name) => (config?.tools ?? []).find((entry) => entry?.name === name && !entry.mcpServer);
    const { search, fetch } = KNOWLEDGE_LIST_TOOLS[WEB];
    const provider = config?.workspaceSettings?.webSearch ?? null;
    const items = [search, fetch].map(toolOf).filter(Boolean).map((tool) => {
      const item = switchItem(context, tool);
      if (tool.name !== search || !provider) return item;
      // The provider's own words say which key is missing.
      return { ...item, lines: item.lines.filter((words) => words !== reasonLine(tool)), extra: ({ act }) => providerChoice(context, provider, act) };
    });
    if (!items.length) return null;
    return {
      sections: [
        { key: 'switches', title: t('fileView.global.switches'), items },
        previewSection(context, config?.workspaceSettings?.previewHosts ?? []),
      ],
      canCreate: false,
    };
  },

  create: { run: async () => ({ ok: true }) },
});
export const imagesView = toolListView(IMAGES);
export const chatsView = toolListView(CHATS);
