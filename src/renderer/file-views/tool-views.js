// The web, the images and the earlier chats, as lists in the preview (#1691):
// the switch of a tool in this workspace, what it is set up with, and — for the
// chats of this workspace — the chats it can look into. Searching the web and
// reading its pages share one list, with the search provider asked here.

import contracts from '../generated/contracts.js';
import { t, tMessage } from '../i18n.js';
import { createListView } from './list-view.js';
import { toolName } from '../utils/workspace-kind-words.js';
import { followPermissions, readReach, toolSwitchItem } from './reach-items.js';

const {
  APP_LOCALES, KNOWLEDGE_LIST_TOOLS, KNOWLEDGE_REF_KINDS, TOOL_OFFER_REASONS, WEB_SEARCH_PROVIDER_NAMES, WORKSPACE_SETTING_KEYS,
} = contracts;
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

/** What the choice of the provider means here, and which key is missing. */
function providerWords({ base, workspace, effective, keys }) {
  const name = (id) => WEB_SEARCH_PROVIDER_NAMES[id];
  const words = [];
  if (keys[effective] !== true) words.push(t('fileView.web.provider.missing', { provider: name(effective) }));
  else if (workspace) words.push(t('fileView.web.provider.here', { provider: name(base) }));
  else words.push(t('fileView.web.provider.everywhere'));
  for (const id of Object.keys(WEB_SEARCH_PROVIDER_NAMES)) {
    if (id !== effective && keys[id] !== true) words.push(t('fileView.web.provider.noKey', { provider: name(id) }));
  }
  return words.join(' ');
}

/**
 * The provider the search asks in this workspace, in the search's own row. The
 * keys are the settings' and hold for every workspace, so one without a key
 * cannot be chosen here. The one of every workspace is no choice of its own:
 * picking it follows the settings again.
 */
function providerChoice({ api, workspaceRoot, openSettings }, view, act) {
  const box = document.createElement('div');
  box.className = 'web-provider';
  const label = document.createElement('div');
  label.className = 'web-provider__label';
  label.id = 'web-provider-label';
  label.textContent = t('fileView.web.provider');
  const about = document.createElement('p');
  about.className = 'rule-entry__desc web-provider__about';
  about.id = 'web-provider-about';
  about.textContent = providerWords(view);

  const group = document.createElement('div');
  group.className = 'ds-segmented';
  group.setAttribute('role', 'radiogroup');
  group.setAttribute('aria-labelledby', label.id);
  group.setAttribute('aria-describedby', about.id);
  for (const [id, name] of Object.entries(WEB_SEARCH_PROVIDER_NAMES)) {
    const option = document.createElement('label');
    option.className = 'ds-segmented__option';
    const input = document.createElement('input');
    input.type = 'radio';
    input.className = 'ds-segmented__input';
    input.name = 'web-provider-here';
    input.value = id;
    input.checked = id === view.effective;
    input.disabled = view.keys[id] !== true && !input.checked;
    input.dataset.focusKey = `provider:${id}`;
    input.addEventListener('change', () => act(() => api.setWorkspaceSetting({
      root: workspaceRoot, key: WORKSPACE_SETTING_KEYS.WEB_SEARCH_PROVIDER, value: id === view.base ? null : id,
    })));
    const words = document.createElement('span');
    words.lang = APP_LOCALES.EN;
    words.textContent = name;
    option.append(input, words);
    group.append(option);
  }

  const keys = document.createElement('button');
  keys.type = 'button';
  keys.className = 'memory-view__link web-provider__keys';
  keys.dataset.focusKey = 'provider-keys';
  keys.textContent = t('fileView.web.provider.keys');
  keys.addEventListener('click', () => openSettings?.({ ...WEB_SEARCH_PLACE }));
  box.append(label, group, about, keys);
  return box;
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

/** Everything about the web in one list (the user, 2026-12-25). */
export const webView = createListView({
  id: WEB,
  kind: WEB,
  prefix: WEB,
  settings: WEB_SEARCH_PLACE,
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
    return items.length ? { sections: [{ items }], canCreate: false } : null;
  },

  create: { run: async () => ({ ok: true }) },
});
export const imagesView = toolListView({ kind: IMAGES, settings: (source) => (source === 'generate' ? IMAGE_PLACE : SWITCH_PLACE) });
export const chatsView = toolListView({ kind: CHATS, settings: SWITCH_PLACE });
