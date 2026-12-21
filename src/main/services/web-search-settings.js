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
 *
 * Since #1597 the ChatGPT plan is the third choice. It has no key; it is ready
 * while the "ChatGPT (your plan)" sign-in holds with plan usage allowed, which
 * this file learns from the account's status — at every refresh and whenever
 * the account announces a change.
 */

const { createTavilyWebSearchAdapter } = require('../adapters/tavily-web-search-adapter');
const { createPerplexityWebSearchAdapter } = require('../adapters/perplexity-web-search-adapter');
const { createChatGptWebSearchAdapter } = require('../adapters/chatgpt-web-search-adapter');
const { createMessage } = require('../../shared/contracts/message');
const {
  DEFAULT_WEB_SEARCH_PROVIDER,
  WEB_SEARCH_PROVIDER_NAMES,
} = require('../../shared/contracts/web-search');

/** @typedef {import('../../application/ports/web-search-port').WebSearchPort} WebSearchPort */
/** @typedef {{ signedIn: boolean, eligible: boolean }} ChatGptSearchState */
/** @typedef {{ provider: string, keys: Record<string, boolean> }} WebSearchState */
/**
 * The ChatGPT account as far as the search needs it (#1597).
 * @typedef {Object} ChatGptSearchAccount
 * @property {() => Promise<string>} getAccessToken
 * @property {() => Promise<void>} invalidate
 * @property {() => void} markNotEligible
 * @property {() => Promise<{ state: string, planUsage: boolean, error: string }>} [status]
 */

/**
 * What the account's status means for the search: signed in with plan usage
 * allowed, and not refused as ineligible.
 * @param {unknown} status
 * @returns {ChatGptSearchState}
 */
function chatGptSearchState(status) {
  const s = /** @type {{ state?: unknown, planUsage?: unknown, error?: unknown }} */ (status || {});
  return {
    signedIn: s.state === 'signedIn' && s.planUsage === true,
    eligible: s.error !== 'notEligible',
  };
}

/**
 * @param {Object} deps
 * @param {{
 *   getWebSearchApiKey: (provider?: string) => Promise<string|null>,
 *   getWebSearchState: () => Promise<WebSearchState>,
 *   setWebSearchApiKey: (plaintext: unknown, provider?: string) => Promise<{ ok: boolean, error?: import('../../shared/contracts/message').Message, hasApiKey?: boolean }>,
 *   setWebSearchProvider: (provider: unknown) => Promise<{ ok: boolean, provider: string }>,
 * }} deps.webSearchStore
 * @param {typeof fetch} [deps.fetchImpl]
 * @param {ChatGptSearchAccount|null} [deps.chatgptAccount]  the plan's sign-in (#1597)
 * @param {string} [deps.chatgptApiBase]  only for tests against a fake OpenAI
 */
function createWebSearchSettings({ webSearchStore, fetchImpl, chatgptAccount = null, chatgptApiBase }) {
  /** @type {WebSearchState} */
  let state = { provider: DEFAULT_WEB_SEARCH_PROVIDER, keys: {} };
  /** @type {ChatGptSearchState} */
  let chatgpt = { signedIn: false, eligible: true };
  const chatgptReady = () => chatgpt.signedIn && chatgpt.eligible;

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
    chatgptPlan: createChatGptWebSearchAdapter({
      account: chatgptAccount,
      isReady: chatgptReady,
      ...(fetchImpl ? { fetchImpl } : {}),
      ...(chatgptApiBase ? { apiBase: chatgptApiBase } : {}),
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

  /** Re-reads the store and the account; answers whether the chosen provider is ready. */
  async function refresh() {
    state = await webSearchStore.getWebSearchState();
    if (typeof chatgptAccount?.status === 'function') {
      try {
        chatgpt = chatGptSearchState(await chatgptAccount.status());
      } catch {
        // An unreadable account is no sign-in to search with.
        chatgpt = { signedIn: false, eligible: true };
      }
    }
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
      // The plan is chosen only while its sign-in holds (#1597).
      if (provider === 'chatgptPlan') {
        await refresh();
        if (!chatgptReady()) {
          return {
            ok: false,
            error: createMessage(chatgpt.signedIn ? 'settings.webSearch.chatgpt.notEligible' : 'settings.webSearch.chatgpt.signInFirst'),
            ...(await getState()),
          };
        }
      }
      const result = await webSearchStore.setWebSearchProvider(provider);
      return { ok: result?.ok === true, ...(await getState()) };
    },
    /**
     * The account announced a new status (#1597): web_search follows a
     * sign-in or sign-out without waiting for the next refresh.
     * @param {unknown} status
     */
    noteChatGptStatus(status) {
      chatgpt = chatGptSearchState(status);
    },
  };
}

module.exports = { createWebSearchSettings };
