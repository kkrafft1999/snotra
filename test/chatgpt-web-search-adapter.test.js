'use strict';

// Web search on the ChatGPT plan (#1597): the request it sends on the plan's
// sign-in, how the answer's URL citations become hits, and the plan's
// refusals as the port's errors.

const test = require('node:test');
const assert = require('node:assert/strict');
const { createChatGptWebSearchAdapter, hitsFromOutput } = require('../src/main/adapters/chatgpt-web-search-adapter');
const { WEB_SEARCH_ERROR_CODES } = require('../src/shared/contracts/web-search');
const { sseResponse } = require('./helpers/sse');

const MODELS = {
  models: [
    { slug: 'gpt-6-luna', visibility: 'list', priority: 2 },
    { slug: 'gpt-6.3-astra', visibility: 'list', priority: 1, supported_reasoning_levels: [{ effort: 'low' }, { effort: 'high' }] },
    { slug: 'gpt-reserve', visibility: 'hide', priority: 0 },
  ],
};

const ANSWER = 'Snotra 1.39 came out on 18 December. ([github.com](https://github.com/kkrafft1999/snotra/releases?utm_source=openai)) '
  + 'It added chats on the ChatGPT plan. ([docs.snotra-ai.dev](https://docs.snotra-ai.dev/models/?utm_source=openai))';

/** The annotation OpenAI puts on an inline citation link `([site](url))`. */
function citation(text, url, title) {
  const start = text.lastIndexOf('([', text.indexOf(url));
  const end = text.indexOf('))', start) + 2;
  return { type: 'url_citation', url, title, start_index: start, end_index: end };
}

const OUTPUT = [
  { type: 'reasoning', summary: [] },
  {
    type: 'web_search_call',
    status: 'completed',
    action: {
      type: 'search',
      query: 'snotra release',
      sources: [{ type: 'url', url: 'https://snotra-ai.dev/' }, { type: 'url', url: 'https://github.com/kkrafft1999/snotra/releases' }],
    },
  },
  {
    type: 'message',
    role: 'assistant',
    content: [{
      type: 'output_text',
      text: ANSWER,
      annotations: [
        citation(ANSWER, 'https://github.com/kkrafft1999/snotra/releases?utm_source=openai', 'Releases · snotra'),
        citation(ANSWER, 'https://docs.snotra-ai.dev/models/?utm_source=openai', 'Models – Snotra manual'),
      ],
    }],
  },
];

function sse(event, payload) {
  return `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
}

function json(value, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: `HTTP ${status}`,
    headers: { get: () => 'application/json' },
    json: async () => value,
    text: async () => JSON.stringify(value),
  };
}

function fakeAccount({ token = 'plan-token', error = '' } = {}) {
  const calls = { invalidated: 0, notEligible: 0, tokens: 0 };
  return {
    calls,
    getAccessToken: async () => {
      calls.tokens += 1;
      if (error) throw Object.assign(new Error(error), { code: error });
      return token;
    },
    invalidate: async () => { calls.invalidated += 1; },
    markNotEligible: () => { calls.notEligible += 1; },
  };
}

/**
 * @param {(url: string, options: any) => any} responses  answers `/responses`
 */
function setUp({ responses, account = fakeAccount(), ready = true, models = () => json(MODELS) } = {}) {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url, options });
    if (url.endsWith('/models')) return models();
    return responses(url, options);
  };
  const adapter = createChatGptWebSearchAdapter({ account, isReady: () => ready, fetchImpl, apiBase: 'https://fake.test/v1/' });
  return { adapter, calls, account };
}

test('a search on the plan: its own Responses request with the hosted web_search tool, on the plan token', async () => {
  const { adapter, calls } = setUp({
    responses: () => sseResponse([
      sse('response.created', { response: { id: 'r1' } }),
      sse('response.output_text.delta', { delta: 'Snotra' }),
      sse('response.completed', { response: { id: 'r1', output: OUTPUT } }),
    ]),
  });

  const result = await adapter.search({ query: '  snotra release  ', maxResults: 4, language: 'de' });

  assert.equal(result.ok, true);
  assert.equal(result.query, 'snotra release');
  assert.deepEqual(result.results, [
    {
      title: 'Releases · snotra',
      url: 'https://github.com/kkrafft1999/snotra/releases',
      snippet: 'Snotra 1.39 came out on 18 December.',
    },
    {
      title: 'Models – Snotra manual',
      url: 'https://docs.snotra-ai.dev/models/',
      snippet: 'It added chats on the ChatGPT plan.',
    },
    // A source the search found but the answer did not cite comes last, without an excerpt.
    { title: 'https://snotra-ai.dev/', url: 'https://snotra-ai.dev/', snippet: '' },
  ]);
  assert.equal(result.answer, 'Snotra 1.39 came out on 18 December. It added chats on the ChatGPT plan.');

  assert.equal(calls[0].url, 'https://fake.test/v1/models');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer plan-token');
  const request = calls[1];
  assert.equal(request.url, 'https://fake.test/v1/responses');
  assert.equal(request.options.headers.Authorization, 'Bearer plan-token');
  const body = JSON.parse(request.options.body);
  assert.equal(body.model, 'gpt-6.3-astra', 'the first model the plan lists');
  assert.deepEqual(body.tools, [{ type: 'web_search' }]);
  assert.deepEqual(body.input, [{ role: 'user', content: 'snotra release' }]);
  assert.equal(body.store, false, 'plan requests are refused without store: false');
  assert.equal(body.stream, true);
  assert.match(body.instructions, /at most 4 sources/);
  assert.match(body.instructions, /language "de"/);
  assert.deepEqual(body.reasoning, { effort: 'low' });
  for (const field of ['max_output_tokens', 'temperature', 'top_p']) assert.equal(field in body, false, field);
});

test('the plan\'s model list is asked once, not for every search', async () => {
  const { adapter, calls } = setUp({ responses: () => json({ output: OUTPUT }) });
  await adapter.search({ query: 'one' });
  await adapter.search({ query: 'two' });
  assert.deepEqual(calls.map((call) => call.url.replace('https://fake.test/v1', '')), ['/models', '/responses', '/responses']);
});

test('an answer in one piece (JSON) is read like a stream; a hit list is capped at max_results', async () => {
  const { adapter } = setUp({ responses: () => json({ output: OUTPUT }) });
  const result = await adapter.search({ query: 'snotra', maxResults: 1 });
  assert.equal(result.ok, true);
  assert.deepEqual(result.results.map((hit) => hit.url), ['https://github.com/kkrafft1999/snotra/releases']);
});

test('items that only arrive as output_item.done still give hits', async () => {
  const { adapter } = setUp({
    responses: () => sseResponse([
      sse('response.output_item.done', { item: OUTPUT[2] }),
      sse('response.completed', { response: { id: 'r1', output: [] } }),
    ]),
  });
  const result = await adapter.search({ query: 'snotra' });
  assert.equal(result.results.length, 2);
});

test('an answer without citations is a valid result with no hits', async () => {
  const { adapter } = setUp({
    responses: () => json({ output: [{ type: 'message', content: [{ type: 'output_text', text: 'Nothing found.', annotations: [] }] }] }),
  });
  assert.deepEqual(await adapter.search({ query: 'nothing' }), { ok: true, query: 'nothing', results: [], answer: 'Nothing found.' });
});

test('the nested citation shape and non-http addresses are handled', () => {
  const text = 'A fact. Another fact.';
  const { results } = hitsFromOutput([{
    type: 'message',
    content: [{
      type: 'output_text',
      text,
      annotations: [
        { type: 'url_citation', url_citation: { url: 'https://a.example/', title: 'A', start_index: 7, end_index: 7 } },
        { type: 'url_citation', url: 'javascript:alert(1)', title: 'X', start_index: 0, end_index: 0 },
        { type: 'file_citation', file_id: 'f' },
      ],
    }],
  }], 5);
  assert.deepEqual(results, [{ title: 'A', url: 'https://a.example/', snippet: 'A fact.' }]);
});

test('ready only while the plan\'s sign-in holds; nothing leaves without a query', async () => {
  let ready = false;
  const calls = [];
  const adapter = createChatGptWebSearchAdapter({
    account: fakeAccount(),
    isReady: () => ready,
    fetchImpl: async (url) => { calls.push(url); return json(MODELS); },
  });
  assert.equal(adapter.isConfigured(), false);
  ready = true;
  assert.equal(adapter.isConfigured(), true);
  const empty = await adapter.search({ query: '   ' });
  assert.equal(empty.code, WEB_SEARCH_ERROR_CODES.INVALID_QUERY);
  assert.equal(calls.length, 0);

  const noAccount = createChatGptWebSearchAdapter({ account: null, isReady: () => true });
  assert.equal(noAccount.isConfigured(), false);
  assert.equal((await noAccount.search({ query: 'x' })).code, WEB_SEARCH_ERROR_CODES.SIGNED_OUT);
});

test('signed out: the search says so and sends nothing', async () => {
  for (const code of ['signedOut', 'expired', 'planUsageMissing']) {
    const { adapter, calls } = setUp({ account: fakeAccount({ error: code }), responses: () => json({}) });
    const result = await adapter.search({ query: 'snotra' });
    assert.equal(result.ok, false);
    assert.equal(result.code, WEB_SEARCH_ERROR_CODES.SIGNED_OUT, code);
    assert.match(result.error, /sign in with ChatGPT .*\{menu:settings\.models\}/);
    assert.equal(calls.length, 0);
  }
  const { adapter } = setUp({ account: fakeAccount({ error: 'offline' }), responses: () => json({}) });
  assert.equal((await adapter.search({ query: 'snotra' })).code, WEB_SEARCH_ERROR_CODES.NETWORK);
});

test('the plan\'s refusals in the port\'s words; the account learns what it has to', async () => {
  const cases = [
    { status: 429, body: { error: { code: 'subscription_sharing_usage_limit_exceeded', message: 'Usage limit reached.' } }, code: 'RATE_LIMITED', text: /usage limit is reached.*chatgpt\.com\/settings\/usage/ },
    { status: 429, body: {}, code: 'RATE_LIMITED', text: /usage limit/ },
    { status: 403, body: { error: { code: 'subscription_sharing_user_not_eligible', message: 'Not eligible.' } }, code: 'NOT_ELIGIBLE', text: /cannot use its plan in other apps/, notEligible: 1 },
    { status: 400, body: { error: { code: 'subscription_sharing_unsupported_capability', message: "The tool 'web_search' is not supported." } }, code: 'NOT_ELIGIBLE', text: /does not offer web search .*not supported/ },
    { status: 401, body: { error: { code: 'subscription_sharing_invalid_user', message: 'Invalid.' } }, code: 'SIGNED_OUT', text: /expired/, invalidated: 1 },
    { status: 503, body: { error: { code: 'subscription_sharing_usage_unavailable', message: 'Down.' } }, code: 'SERVICE', text: /not available right now/ },
    { status: 500, body: { error: { message: 'Boom' } }, code: 'SERVICE', text: /failed: HTTP 500, Boom/ },
  ];
  for (const c of cases) {
    const account = fakeAccount();
    const { adapter } = setUp({ account, responses: () => json(c.body, c.status) });
    const result = await adapter.search({ query: 'snotra' });
    assert.equal(result.ok, false, String(c.status));
    assert.equal(result.code, c.code, JSON.stringify(c.body));
    assert.match(result.error, c.text);
    assert.equal(account.calls.notEligible, c.notEligible || 0);
    assert.equal(account.calls.invalidated, c.invalidated || 0);
  }
});

test('a refusal of the model list counts like one of the search', async () => {
  const { adapter } = setUp({
    models: () => json({ error: { code: 'subscription_sharing_usage_limit_exceeded' } }, 429),
    responses: () => json({}),
  });
  assert.equal((await adapter.search({ query: 'snotra' })).code, WEB_SEARCH_ERROR_CODES.RATE_LIMITED);
});

test('a stream that fails or stops early is a service error, not an empty hit list', async () => {
  const failed = setUp({
    responses: () => sseResponse([
      sse('response.failed', { response: { error: { code: 'server_error', message: 'Search backend down' } } }),
    ]),
  });
  const result = await failed.adapter.search({ query: 'snotra' });
  assert.equal(result.code, WEB_SEARCH_ERROR_CODES.SERVICE);
  assert.match(result.error, /Search backend down/);

  const limit = setUp({
    responses: () => sseResponse([sse('error', { error: { code: 'subscription_sharing_usage_limit_exceeded', message: 'limit' } })]),
  });
  assert.equal((await limit.adapter.search({ query: 'snotra' })).code, WEB_SEARCH_ERROR_CODES.RATE_LIMITED);

  const cut = setUp({ responses: () => sseResponse([sse('response.output_text.delta', { delta: 'Sn' })]) });
  const cutResult = await cut.adapter.search({ query: 'snotra' });
  assert.equal(cutResult.code, WEB_SEARCH_ERROR_CODES.SERVICE);
  assert.match(cutResult.error, /stopped before it was complete/);
});

test('a network failure and a cancelled turn are reported, not thrown', async () => {
  const { adapter } = setUp({ responses: () => { throw new TypeError('fetch failed'); } });
  const result = await adapter.search({ query: 'snotra' });
  assert.equal(result.code, WEB_SEARCH_ERROR_CODES.NETWORK);

  const controller = new AbortController();
  controller.abort();
  const aborted = await setUp({ responses: () => json({ output: OUTPUT }) }).adapter.search({ query: 'snotra', abortSignal: controller.signal });
  assert.equal(aborted.ok, false);
});

test('the plan\'s limit inside a 200 stream, as the live check on #1597 recorded it', async () => {
  // Events as they came from OpenAI on 2026-12-19 (trimmed): data-only lines
  // with the type in the JSON, the limit as an `error` event, then `response.failed`.
  const data = (payload) => `data: ${JSON.stringify(payload)}\n\n`;
  const { adapter } = setUp({
    responses: () => sseResponse([
      data({ type: 'response.created', response: { id: 'resp_1', status: 'in_progress', store: false, output: [], tools: [{ type: 'web_search' }] }, sequence_number: 0 }),
      data({ type: 'response.in_progress', response: { id: 'resp_1', status: 'in_progress', output: [] }, sequence_number: 1 }),
      data({ type: 'response.metadata', response_id: 'resp_1', sequence_number: 2, metadata: {} }),
      data({
        type: 'error',
        error: {
          type: 'invalid_request_error',
          code: 'subscription_sharing_usage_limit_exceeded',
          message: 'The ChatGPT user has reached their Subscription Sharing usage limit.',
          param: null,
        },
        sequence_number: 3,
      }),
      data({
        type: 'response.failed',
        response: { id: 'resp_1', status: 'failed', output: [], error: { code: 'subscription_sharing_usage_limit_exceeded', message: 'limit' } },
        sequence_number: 4,
      }),
    ]),
  });
  const result = await adapter.search({ query: 'snotra' });
  assert.equal(result.ok, false);
  assert.equal(result.code, WEB_SEARCH_ERROR_CODES.RATE_LIMITED);
  assert.match(result.error, /usage limit is reached/);
});
