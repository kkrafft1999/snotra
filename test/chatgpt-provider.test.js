'use strict';

// "ChatGPT (your plan)" (#1449): what a plan-backed request looks like, the
// plan's model list, and OpenAI's plan errors in the app's words.

const test = require('node:test');
const assert = require('node:assert/strict');
const chatgpt = require('../src/main/providers/chatgpt');
const { sseResponse, mockFetch, collectCallbacks } = require('./helpers/sse');

function sse(event, payload) {
  return `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
}

function fakeAccount({ token = 'plan-token', error = null } = {}) {
  const calls = { invalidated: 0, notEligible: 0 };
  return {
    calls,
    getAccessToken: async () => {
      if (error) throw Object.assign(new Error(error), { code: error });
      return token;
    },
    invalidate: async () => { calls.invalidated += 1; },
    markNotEligible: () => { calls.notEligible += 1; },
  };
}

function withAccount(t, account) {
  chatgpt.configureHost({ chatgptAccount: account });
  t.after(() => chatgpt.configureHost({ chatgptAccount: null }));
}

const COMPLETED = sse('response.completed', { response: { usage: { input_tokens: 3, output_tokens: 2 } } });

test('a plan-backed request: store false, the system prompt as instructions, no output limit', async (t) => {
  withAccount(t, fakeAccount());
  const calls = mockFetch(t, () => sseResponse([sse('response.output_text.delta', { delta: 'Hi' }), COMPLETED]));
  const sink = collectCallbacks();

  const res = await chatgpt.streamChatRound({
    config: { reasoningEffort: 'high', maxOutputTokens: 500 },
    model: 'gpt-6.3-astra',
    messages: [
      { role: 'system', content: 'You are Snotra.' },
      { role: 'user', content: 'Hello' },
    ],
    callbacks: sink.callbacks,
    cacheKey: 'chat-1',
  });

  assert.equal(res.message.content, 'Hi');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.openai.com/v1/responses');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer plan-token');
  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.store, false);
  assert.equal(body.stream, true);
  assert.equal(body.instructions, 'You are Snotra.');
  assert.deepEqual(body.input, [{ role: 'user', content: 'Hello' }]);
  assert.equal(body.max_output_tokens, undefined);
  assert.equal(body.temperature, undefined);
  assert.deepEqual(body.reasoning, { effort: 'high' });
  assert.equal(body.prompt_cache_key, 'chat-1');
});

test('without a sign-in the round says so instead of sending', async (t) => {
  withAccount(t, fakeAccount({ error: 'signedOut' }));
  const calls = mockFetch(t, () => { throw new Error('must not be called'); });
  const res = await chatgpt.streamChatRound({ config: {}, model: 'gpt-6.3-astra', messages: [] });
  assert.equal(calls.length, 0);
  assert.equal(res.error.key, 'provider.chatgpt.error.signedOut');

  withAccount(t, fakeAccount({ error: 'expired' }));
  const expired = await chatgpt.streamChatRound({ config: {}, model: 'gpt-6.3-astra', messages: [] });
  assert.equal(expired.error.key, 'provider.chatgpt.error.expired');
});

/** @param {number} status @param {object} body */
function errorResponse(status, body) {
  return sseResponse([JSON.stringify(body)], { status });
}

test('the plan limit: paused, with the usage page, no guessed reset time', async (t) => {
  withAccount(t, fakeAccount());
  mockFetch(t, () => errorResponse(429, { error: { code: 'subscription_sharing_usage_limit_exceeded', message: 'Usage limit exceeded' } }));
  const res = await chatgpt.streamChatRound({ config: {}, model: 'gpt-6.3-astra', messages: [{ role: 'user', content: 'x' }] });
  assert.equal(res.error.key, 'provider.chatgpt.error.limit');
  assert.equal(res.error.params.url, 'https://chatgpt.com/settings/usage');
  assert.equal(res.code, '429');
});

test('an invalid user forgets the sign-in; a user who is not eligible is remembered', async (t) => {
  const account = fakeAccount();
  withAccount(t, account);
  mockFetch(t, () => errorResponse(401, { error: { code: 'subscription_sharing_invalid_user', message: 'no' } }));
  const invalid = await chatgpt.streamChatRound({ config: {}, model: 'm', messages: [{ role: 'user', content: 'x' }] });
  assert.equal(invalid.error.key, 'provider.chatgpt.error.expired');
  assert.equal(account.calls.invalidated, 1);

  mockFetch(t, () => errorResponse(403, { error: { code: 'subscription_sharing_user_not_eligible', message: 'no' } }));
  const ineligible = await chatgpt.streamChatRound({ config: {}, model: 'm', messages: [{ role: 'user', content: 'x' }] });
  assert.equal(ineligible.error.key, 'provider.chatgpt.error.notEligible');
  assert.equal(account.calls.notEligible, 1);
});

test('an error before the stream can come as { detail }', async (t) => {
  withAccount(t, fakeAccount());
  mockFetch(t, () => errorResponse(400, { detail: 'Store must be set to false' }));
  const res = await chatgpt.streamChatRound({ config: {}, model: 'm', messages: [{ role: 'user', content: 'x' }] });
  assert.equal(res.error, 'Store must be set to false');
});

test('the plan model list: models[].slug, listed ones only, in OpenAI order', () => {
  const parsed = chatgpt.parseModelList({
    models: [
      { slug: 'gpt-6.2-sol', display_name: 'GPT-6.2-Sol', visibility: 'list', priority: 3, supported_reasoning_levels: [{ effort: 'low' }, { effort: 'high' }] },
      { slug: 'gpt-reserve', visibility: 'hide', priority: 4 },
      { slug: 'gpt-6.3-astra', display_name: 'GPT-6.3-Astra', visibility: 'list', priority: 1, supported_reasoning_levels: [{ effort: 'low' }, { effort: 'medium' }, { effort: 'persistent' }] },
      { display_name: 'no slug' },
    ],
  });
  assert.deepEqual(parsed.models, [
    { id: 'gpt-6.3-astra', label: 'GPT-6.3-Astra' },
    { id: 'gpt-6.2-sol', label: 'GPT-6.2-Sol' },
  ]);
  // A model's own levels win; levels Snotra does not know are left out.
  assert.deepEqual(chatgpt.reasoning.levels('gpt-6.3-astra'), ['low', 'medium']);
  assert.equal(chatgpt.reasoning.defaultLevel('gpt-6.2-sol'), 'low');
  assert.deepEqual(chatgpt.reasoning.levels('unknown'), ['low', 'medium', 'high', 'xhigh', 'max']);

  assert.equal(chatgpt.parseModelList({ data: [] }).error.key, 'provider.error.unexpectedAnswer.api');
});

test('a level the model does not take is not sent', async (t) => {
  withAccount(t, fakeAccount());
  chatgpt.parseModelList({ models: [{ slug: 'm', visibility: 'list', supported_reasoning_levels: [{ effort: 'low' }] }] });
  const calls = mockFetch(t, () => sseResponse([COMPLETED]));
  await chatgpt.streamChatRound({ config: { reasoningEffort: 'max' }, model: 'm', messages: [{ role: 'user', content: 'x' }] });
  assert.equal(JSON.parse(calls[0].options.body).reasoning, undefined);
});

test('listModels asks with the plan token', async (t) => {
  withAccount(t, fakeAccount({ token: 'tok' }));
  const calls = mockFetch(t, () => ({
    ok: true,
    status: 200,
    json: async () => ({ models: [{ slug: 'gpt-6-luna', visibility: 'list', priority: 9 }] }),
  }));
  const res = await chatgpt.listModels({});
  assert.deepEqual(res.models, [{ id: 'gpt-6-luna', label: 'gpt-6-luna' }]);
  assert.equal(calls[0].url, 'https://api.openai.com/v1/models');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer tok');
});

test('the provider declares itself billed by plan and without a key', () => {
  assert.equal(chatgpt.traits.billedByPlan, true);
  assert.deepEqual(chatgpt.fields, {});
  assert.equal(chatgpt.presentation.account, 'chatgpt');
});
