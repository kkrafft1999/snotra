// The web search port follows the provider the user chose (#1470).

const test = require('node:test');
const assert = require('node:assert/strict');
const { createWebSearchSettings } = require('../src/main/services/web-search-settings');
const { TAVILY_ENDPOINT } = require('../src/main/adapters/tavily-web-search-adapter');
const { PERPLEXITY_SEARCH_ENDPOINT } = require('../src/main/adapters/perplexity-web-search-adapter');

function fakeStore(initial) {
  const store = { provider: 'tavily', keys: {}, ...initial };
  return {
    store,
    port: {
      getWebSearchApiKey: async (provider) => store.keys[provider || store.provider] || null,
      getWebSearchState: async () => ({
        provider: store.provider,
        keys: { tavily: !!store.keys.tavily, perplexity: !!store.keys.perplexity },
      }),
      setWebSearchApiKey: async (plaintext, provider) => {
        const which = provider || store.provider;
        if (plaintext) store.keys[which] = plaintext;
        else delete store.keys[which];
        return { ok: true, hasApiKey: !!plaintext };
      },
      setWebSearchProvider: async (provider) => {
        store.provider = provider;
        return { ok: true, provider };
      },
    },
  };
}

test('web_search asks the chosen provider with that provider\'s key, and is offered only with it', async () => {
  const { port } = fakeStore({ keys: { tavily: 'tvly-a' } });
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, auth: options.headers.Authorization });
    return { ok: true, status: 200, json: async () => ({ results: [] }), text: async () => '' };
  };
  const settings = createWebSearchSettings({ webSearchStore: port, fetchImpl });
  assert.equal(settings.webSearch.isConfigured(), false, 'nothing known before the first refresh');

  assert.equal(await settings.refresh(), true);
  assert.equal(settings.webSearch.providerName(), 'Tavily');
  await settings.webSearch.search({ query: 'one' });
  assert.deepEqual(calls.at(-1), { url: TAVILY_ENDPOINT, auth: 'Bearer tvly-a' });

  const switched = await settings.setProvider('perplexity');
  assert.deepEqual(switched, { ok: true, provider: 'perplexity', keys: { tavily: true, perplexity: false } });
  assert.equal(settings.webSearch.isConfigured(), false, 'Perplexity has no key yet');
  assert.equal(settings.webSearch.providerName(), 'Perplexity');

  const saved = await settings.setApiKey('pplx-b');
  assert.equal(saved.ok, true);
  assert.deepEqual(saved.keys, { tavily: true, perplexity: true });
  assert.equal(settings.webSearch.isConfigured(), true);
  await settings.webSearch.search({ query: 'two' });
  assert.deepEqual(calls.at(-1), { url: PERPLEXITY_SEARCH_ENDPOINT, auth: 'Bearer pplx-b' });
});

function fakeAccount(status) {
  let current = { state: 'signedOut', email: '', planUsage: false, error: '', ...status };
  return {
    set(next) { current = { ...current, ...next }; },
    status: async () => current,
    getAccessToken: async () => 'plan-token',
    invalidate: async () => {},
    markNotEligible: () => {},
  };
}

test('the ChatGPT plan is chosen only while its sign-in holds, and web_search follows the sign-in (#1597)', async () => {
  const { port, store } = fakeStore({ keys: { tavily: 'tvly-a' } });
  const account = fakeAccount();
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url, auth: options.headers?.Authorization });
    if (url.endsWith('/models')) {
      return { ok: true, status: 200, json: async () => ({ models: [{ slug: 'gpt-6.3-astra', visibility: 'list' }] }) };
    }
    return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({ output: [] }) };
  };
  const settings = createWebSearchSettings({ webSearchStore: port, fetchImpl, chatgptAccount: account, chatgptApiBase: 'https://fake.test/v1' });
  await settings.refresh();

  const refused = await settings.setProvider('chatgptPlan');
  assert.equal(refused.ok, false);
  assert.equal(refused.error.key, 'settings.webSearch.chatgpt.signInFirst');
  assert.equal(store.provider, 'tavily', 'nothing was stored');

  account.set({ state: 'signedIn', email: 'you@example.com', planUsage: true });
  const chosen = await settings.setProvider('chatgptPlan');
  assert.deepEqual(chosen, { ok: true, provider: 'chatgptPlan', keys: { tavily: true, perplexity: false } });
  assert.equal(settings.webSearch.isConfigured(), true);
  assert.equal(settings.webSearch.providerName(), 'ChatGPT');
  const result = await settings.webSearch.search({ query: 'snotra' });
  assert.equal(result.ok, true);
  assert.deepEqual(calls.map((c) => c.url), ['https://fake.test/v1/models', 'https://fake.test/v1/responses']);
  assert.equal(calls[1].auth, 'Bearer plan-token');

  // A sign-out the account announces takes the tool away at once.
  settings.noteChatGptStatus({ state: 'signedOut', planUsage: false, error: '' });
  assert.equal(settings.webSearch.isConfigured(), false);
  settings.noteChatGptStatus({ state: 'signedIn', planUsage: true, error: 'notEligible' });
  assert.equal(settings.webSearch.isConfigured(), false, 'an ineligible account does not search');

  account.set({ error: 'notEligible' });
  const ineligible = await settings.setProvider('chatgptPlan');
  assert.equal(ineligible.error.key, 'settings.webSearch.chatgpt.notEligible');
});

test('without the ChatGPT account the plan is never ready (#1597)', async () => {
  const { port } = fakeStore({ provider: 'chatgptPlan' });
  const settings = createWebSearchSettings({ webSearchStore: port, fetchImpl: async () => { throw new Error('no request expected'); } });
  assert.equal(await settings.refresh(), false);
  assert.equal((await settings.setProvider('chatgptPlan')).ok, false);
});
