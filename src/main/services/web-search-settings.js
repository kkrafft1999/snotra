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
 * to the chosen adapter — the web_search handler never learns which one.
 */

const { createTavilyWebSearchAdapter } = require('../adapters/tavily-web-search-adapter');
const { createPerplexityWebSearchAdapter } = require('../adapters/perplexity-web-search-adapter');
const {
  DEFAULT_WEB_SEARCH_PROVIDER,
  WEB_SEARCH_PROVIDER_NAMES,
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
 */
function createWebSearchSettings({ webSearchStore, fetchImpl }) {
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
  const selected = () => adapters[state.provider] || adapters[DEFAULT_WEB_SEARCH_PROVIDER];
  /** @type {Record<string, string>} */
  const names = WEB_SEARCH_PROVIDER_NAMES;

  /** The port web_search uses: always the chosen provider. */
  /** @type {WebSearchPort} */
  const webSearch = {
    isConfigured: () => selected().isConfigured(),
    providerName: () => names[state.provider] || names[DEFAULT_WEB_SEARCH_PROVIDER],
    search: (request) => selected().search(request),
  };

  /** Re-reads the store; answers whether the chosen provider has a key. */
  async function refresh() {
    state = await webSearchStore.getWebSearchState();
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
    /** The provider web_search asks right now. */
    provider: () => state.provider,
    refresh,
    getState,
    /**
     * @param {string} plaintext  empty removes the key
     * @param {string} [provider]  defaults to the chosen one
     */
    async setApiKey(plaintext, provider) {
      const result = await webSearchStore.setWebSearchApiKey(plaintext, provider);
      return { ...result, ...(await getState()) };
    },
    /** @param {string} provider */
    async setProvider(provider) {
      const result = await webSearchStore.setWebSearchProvider(provider);
      return { ok: result?.ok === true, ...(await getState()) };
    },
  };
}

module.exports = { createWebSearchSettings };
