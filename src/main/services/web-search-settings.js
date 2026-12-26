'use strict';

/**
 * Web search in the main process (#63, #1470): the adapter web_search runs and
 * the state the tool list and the settings read.
 *
 * Whether the tool is offered has to be known synchronously while the tool
 * list is built, so the chosen provider and which providers have a key are
 * remembered here and brought up to date at start and whenever the settings
 * change them. Since #1470 the user chooses between Tavily and Perplexity;
 * each keeps its own key, and the port handed to the tool registry forwards
 * to the chosen adapter. A workspace may have chosen another one for itself
 * (#1691): whoever asks names it, from the settings of the run's own folder,
 * so a chat in the background keeps to its workspace.
 */

const { createTavilyWebSearchAdapter } = require('../adapters/tavily-web-search-adapter');
const { createPerplexityWebSearchAdapter } = require('../adapters/perplexity-web-search-adapter');
const {
  DEFAULT_WEB_SEARCH_PROVIDER,
  WEB_SEARCH_PROVIDER_NAMES,
  isWebSearchProvider,
} = require('../../shared/contracts/web-search');

/** @typedef {import('../../application/ports/web-search-port').WebSearchPort} WebSearchPort */
/** @typedef {{ provider: string, keys: Record<string, boolean> }} WebSearchState */

/**
 * @param {Object} deps
 * @param {{
 *   getWebSearchApiKey: (provider?: string) => Promise<string|null>,
 *   getWebSearchState: () => Promise<WebSearchState>,
 *   setWebSearchApiKey: (plaintext: unknown, provider?: string) => Promise<{ ok: boolean, error?: import('../../shared/contracts/message').Message, hasApiKey?: boolean }>,
 *   setWebSearchProvider: (provider: unknown) => Promise<{ ok: boolean, provider: string }>,
 * }} deps.webSearchStore
 * @param {typeof fetch} [deps.fetchImpl]
 * @param {() => void} [deps.onChanged]  a key or the provider changed: open views refresh
 */
function createWebSearchSettings({ webSearchStore, fetchImpl, onChanged = () => {} }) {
  /** @type {WebSearchState} */
  let state = { provider: DEFAULT_WEB_SEARCH_PROVIDER, keys: {} };

  /** @type {Record<string, WebSearchPort>} */
  const adapters = {
    tavily: createTavilyWebSearchAdapter({
      readApiKey: () => webSearchStore.getWebSearchApiKey('tavily'),
      hasApiKey: () => state.keys.tavily === true,
      fetchImpl,
    }),
    perplexity: createPerplexityWebSearchAdapter({
      readApiKey: () => webSearchStore.getWebSearchApiKey('perplexity'),
      hasApiKey: () => state.keys.perplexity === true,
      fetchImpl,
    }),
  };
  /** The one that is named, else the one for every workspace. @param {unknown} [provider] */
  const chosen = (provider) => {
    if (isWebSearchProvider(provider)) return provider;
    return isWebSearchProvider(state.provider) ? state.provider : DEFAULT_WEB_SEARCH_PROVIDER;
  };
  /** @type {Record<string, string>} */
  const names = WEB_SEARCH_PROVIDER_NAMES;

  /** The port web_search uses. */
  /** @type {WebSearchPort} */
  const webSearch = {
    isConfigured: (provider) => adapters[chosen(provider)].isConfigured(),
    providerName: (provider) => names[chosen(provider)],
    search: ({ provider, ...request }) => adapters[chosen(provider)].search(request),
  };

  /** Re-reads the store; answers whether the chosen provider has a key. */
  async function refresh() {
    const stored = await webSearchStore.getWebSearchState();
    // Nobody picks a provider for every workspace any more (#1696): without a
    // key of its own the stored one gives way to the one that has one.
    const ready = stored.keys[stored.provider] === true ? null : Object.keys(stored.keys).find((id) => stored.keys[id] === true);
    state = ready ? { ...stored, provider: ready } : stored;
    return webSearch.isConfigured();
  }

  /** @returns {Promise<WebSearchState>} the chosen provider and which providers have a key */
  async function getState() {
    await refresh();
    return { provider: state.provider, keys: { ...state.keys } };
  }

  return {
    webSearch,
    isConfigured: () => webSearch.isConfigured(),
    /** The provider web_search asks where a workspace names none. */
    provider: () => state.provider,
    refresh,
    getState,
    /**
     * @param {string} plaintext  empty removes the key
     * @param {string} [provider]  defaults to the chosen one
     */
    async setApiKey(plaintext, provider) {
      const result = await webSearchStore.setWebSearchApiKey(plaintext, provider);
      const now = await getState();
      onChanged();
      return { ...result, ...now };
    },
    /** @param {string} provider */
    async setProvider(provider) {
      const result = await webSearchStore.setWebSearchProvider(provider);
      const now = await getState();
      onChanged();
      return { ok: result?.ok === true, ...now };
    },
  };
}

module.exports = { createWebSearchSettings };
