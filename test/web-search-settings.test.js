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

test('a workspace that names another provider asks that one; the default stays (#1691)', async () => {
  const { port } = fakeStore({ keys: { tavily: 'tvly-a', perplexity: 'pplx-b' } });
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push([url, options.headers.Authorization, 'provider' in JSON.parse(options.body)]);
    return { ok: true, status: 200, json: async () => ({ results: [] }), text: async () => '' };
  };
  let changed = 0;
  const settings = createWebSearchSettings({ webSearchStore: port, fetchImpl, onChanged: () => { changed += 1; } });
  await settings.refresh();
  assert.equal(settings.webSearch.providerName('perplexity'), 'Perplexity');
  await settings.webSearch.search({ query: 'one', provider: 'perplexity' });
  await settings.webSearch.search({ query: 'two' });
  await settings.webSearch.search({ query: 'three', provider: 'nobody' });
  assert.deepEqual(calls, [
    [PERPLEXITY_SEARCH_ENDPOINT, 'Bearer pplx-b', false],
    [TAVILY_ENDPOINT, 'Bearer tvly-a', false],
    [TAVILY_ENDPOINT, 'Bearer tvly-a', false],
  ]);
  assert.equal(changed, 0);
  await settings.setApiKey('', 'perplexity');
  assert.equal(changed, 1, 'open views hear of a key that went');
  assert.equal(settings.webSearch.isConfigured('perplexity'), false, 'and nothing falls back to the other one');
  assert.equal(settings.webSearch.isConfigured(), true);
});
