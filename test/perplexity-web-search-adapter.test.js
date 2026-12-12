// Perplexity web search adapter (#1470). No network: fetch is handed in.

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  createPerplexityWebSearchAdapter,
  PERPLEXITY_SEARCH_ENDPOINT,
} = require('../src/main/adapters/perplexity-web-search-adapter');
const { WEB_SEARCH_ERROR_CODES, WEB_SEARCH_LIMITS } = require('../src/shared/contracts/web-search');

function jsonResponse(body, { status = 200 } = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() { return body; },
    async text() { return typeof body === 'string' ? body : JSON.stringify(body); },
  };
}

function setup({ apiKey = 'pplx-test', response, fetchImpl } = {}) {
  const calls = [];
  const adapter = createPerplexityWebSearchAdapter({
    readApiKey: async () => apiKey,
    hasApiKey: () => !!apiKey,
    fetchImpl: fetchImpl || (async (url, options) => {
      calls.push({ url, options, body: JSON.parse(options.body) });
      return response || jsonResponse({ results: [], id: 'x' });
    }),
  });
  return { adapter, calls };
}

test('isConfigured mirrors the remembered key state', () => {
  assert.equal(setup({ apiKey: 'pplx-x' }).adapter.isConfigured(), true);
  assert.equal(setup({ apiKey: '' }).adapter.isConfigured(), false);
});

test('a search maps title, URL, snippet and date onto the port and sends the key as a bearer token', async () => {
  const { adapter, calls } = setup({
    response: jsonResponse({
      id: 'abc',
      results: [
        { title: '  Node  24 ', url: 'https://nodejs.org/en', snippet: 'Node.js\n24 is out.', date: '2026-04-22', last_updated: '2026-05-01' },
        { title: 'No date', url: 'http://example.org', snippet: 'Plain.' },
      ],
    }),
  });
  const result = await adapter.search({ query: '  node 24 release  ', maxResults: 3 });
  assert.deepEqual(result, {
    ok: true,
    query: 'node 24 release',
    results: [
      { title: 'Node 24', url: 'https://nodejs.org/en', snippet: 'Node.js 24 is out.', publishedAt: '2026-04-22' },
      { title: 'No date', url: 'http://example.org', snippet: 'Plain.' },
    ],
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, PERPLEXITY_SEARCH_ENDPOINT);
  assert.equal(calls[0].options.method, 'POST');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer pplx-test');
  assert.equal(calls[0].body.query, 'node 24 release');
  assert.equal(calls[0].body.max_results, 3);
  assert.equal(typeof calls[0].body.max_tokens_per_page, 'number');
  assert.equal('search_language_filter' in calls[0].body, false);
  assert.equal('answer' in result, false, 'the Search API has no short answer');
});

test('max_results is clamped to the port limits', async () => {
  const { adapter, calls } = setup();
  await adapter.search({ query: 'a', maxResults: 99 });
  await adapter.search({ query: 'b', maxResults: 0 });
  await adapter.search({ query: 'c' });
  assert.deepEqual(calls.map((c) => c.body.max_results), [WEB_SEARCH_LIMITS.MAX_MAX_RESULTS, 1, WEB_SEARCH_LIMITS.DEFAULT_MAX_RESULTS]);
});

test('a language hint goes out as an ISO 639-1 filter, an unusable one not at all', async () => {
  const { adapter, calls } = setup();
  await adapter.search({ query: 'a', language: 'de' });
  await adapter.search({ query: 'b', language: 'en-GB' });
  await adapter.search({ query: 'c', language: 'German' });
  assert.deepEqual(calls[0].body.search_language_filter, ['de']);
  assert.deepEqual(calls[1].body.search_language_filter, ['en']);
  assert.equal('search_language_filter' in calls[2].body, false);
});

test('only http/https hits come through, snippets are clamped, the list is cut to the limit', async () => {
  const long = 'x'.repeat(WEB_SEARCH_LIMITS.MAX_SNIPPET_CHARS + 50);
  const { adapter } = setup({
    response: jsonResponse({
      results: [
        { title: 'js', url: 'javascript:alert(1)', snippet: 'no' },
        { title: 'file', url: 'file:///etc/passwd', snippet: 'no' },
        'not an object',
        { title: 'ok', url: 'https://a.example', snippet: long },
        { title: 'two', url: 'https://b.example', snippet: 'b' },
        { title: 'three', url: 'https://c.example', snippet: 'c' },
      ],
    }),
  });
  const result = await adapter.search({ query: 'q', maxResults: 2 });
  assert.equal(result.ok, true);
  assert.deepEqual(result.results.map((r) => r.url), ['https://a.example', 'https://b.example']);
  assert.equal(result.results[0].snippet.length, WEB_SEARCH_LIMITS.MAX_SNIPPET_CHARS);
  assert.ok(result.results[0].snippet.endsWith('…'));
});

test('no key: nothing goes out', async () => {
  const { adapter, calls } = setup({ apiKey: null });
  const result = await adapter.search({ query: 'q' });
  assert.equal(result.ok, false);
  assert.equal(result.code, WEB_SEARCH_ERROR_CODES.NO_API_KEY);
  assert.match(result.error, /Perplexity/);
  assert.equal(calls.length, 0);
});

test('an empty or too long query is refused before anything goes out', async () => {
  const { adapter, calls } = setup();
  assert.equal((await adapter.search({ query: '   ' })).code, WEB_SEARCH_ERROR_CODES.INVALID_QUERY);
  assert.equal((await adapter.search({ query: 'x'.repeat(WEB_SEARCH_LIMITS.MAX_QUERY_CHARS + 1) })).code, WEB_SEARCH_ERROR_CODES.INVALID_QUERY);
  assert.equal(calls.length, 0);
});

test('401 is a rejected key', async () => {
  const { adapter } = setup({
    response: jsonResponse({ error: { message: 'Invalid API key', type: 'invalid_api_key', code: 401 } }, { status: 401 }),
  });
  const result = await adapter.search({ query: 'q' });
  assert.equal(result.code, WEB_SEARCH_ERROR_CODES.UNAUTHORIZED);
  assert.match(result.error, /Perplexity key was rejected/);
});

test('429 is a rate limit, 402 an empty balance — both a quota for the model', async () => {
  const limited = await setup({ response: jsonResponse({ error: { message: 'slow down' } }, { status: 429 }) }).adapter.search({ query: 'q' });
  assert.equal(limited.code, WEB_SEARCH_ERROR_CODES.RATE_LIMITED);
  const broke = await setup({ response: jsonResponse({ error: { message: 'no credit' } }, { status: 402 }) }).adapter.search({ query: 'q' });
  assert.equal(broke.code, WEB_SEARCH_ERROR_CODES.RATE_LIMITED);
  assert.match(broke.error, /credit/);
});

test('another status is a service error carrying Perplexity\'s own message', async () => {
  const result = await setup({
    response: jsonResponse({ error: { message: 'Invalid country code', type: 'invalid_country_code', code: 400 } }, { status: 400 }),
  }).adapter.search({ query: 'q' });
  assert.equal(result.code, WEB_SEARCH_ERROR_CODES.SERVICE);
  assert.match(result.error, /HTTP 400 \(Invalid country code\)/);
  const plain = await setup({ response: jsonResponse('Bad Gateway', { status: 502 }) }).adapter.search({ query: 'q' });
  assert.match(plain.error, /HTTP 502 \(Bad Gateway\)/);
});

test('a network failure or a timeout is a network error', async () => {
  const result = await setup({ fetchImpl: async () => { throw new Error('getaddrinfo ENOTFOUND api.perplexity.ai'); } }).adapter.search({ query: 'q' });
  assert.equal(result.code, WEB_SEARCH_ERROR_CODES.NETWORK);
  assert.match(result.error, /ENOTFOUND/);

  const controller = new AbortController();
  const hanging = setup({
    fetchImpl: (_url, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason || new Error('aborted')));
    }),
  }).adapter.search({ query: 'q', abortSignal: controller.signal });
  controller.abort(new Error('stopped'));
  assert.equal((await hanging).code, WEB_SEARCH_ERROR_CODES.NETWORK);
});

test('a malformed answer is a service error, not a crash', async () => {
  const notJson = await setup({
    response: { ok: true, status: 200, async json() { throw new SyntaxError('Unexpected token'); }, async text() { return '<html>'; } },
  }).adapter.search({ query: 'q' });
  assert.equal(notJson.code, WEB_SEARCH_ERROR_CODES.SERVICE);
  const noList = await setup({ response: jsonResponse({ choices: [] }) }).adapter.search({ query: 'q' });
  assert.equal(noList.code, WEB_SEARCH_ERROR_CODES.SERVICE);
  assert.match(noList.error, /no result list/);
});

// Against a local stand-in for api.perplexity.ai: real fetch, real HTTP, the
// request and answer shapes from the API reference (#1470).
test('a round trip against a fake Perplexity server', async (t) => {
  const http = require('node:http');
  const seen = [];
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => { raw += chunk; });
    req.on('end', () => {
      seen.push({ method: req.method, url: req.url, auth: req.headers.authorization, body: JSON.parse(raw) });
      if (req.headers.authorization !== 'Bearer pplx-good') {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'Invalid API key', type: 'invalid_api_key', code: 401 } }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        id: 'e2a1',
        results: [{ title: 'Snotra', url: 'https://snotra-ai.dev', snippet: 'A desktop agent.', date: '2026-12-01', last_updated: '2026-12-02' }],
      }));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const endpoint = `http://127.0.0.1:${server.address().port}/search`;

  const good = createPerplexityWebSearchAdapter({ readApiKey: async () => 'pplx-good', hasApiKey: () => true, endpoint });
  assert.deepEqual(await good.search({ query: 'snotra', maxResults: 2, language: 'de' }), {
    ok: true,
    query: 'snotra',
    results: [{ title: 'Snotra', url: 'https://snotra-ai.dev', snippet: 'A desktop agent.', publishedAt: '2026-12-01' }],
  });
  assert.equal(seen[0].method, 'POST');
  assert.equal(seen[0].url, '/search');
  assert.deepEqual(seen[0].body, { query: 'snotra', max_results: 2, max_tokens_per_page: 256, search_language_filter: ['de'] });

  const bad = createPerplexityWebSearchAdapter({ readApiKey: async () => 'pplx-bad', hasApiKey: () => true, endpoint });
  assert.equal((await bad.search({ query: 'snotra' })).code, WEB_SEARCH_ERROR_CODES.UNAUTHORIZED);
});
