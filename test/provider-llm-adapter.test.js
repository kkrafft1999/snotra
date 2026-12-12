const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { createProviderLlmAdapter } = require('../src/main/adapters/provider-llm-adapter');

// The level is the chat's since #726; the summary stays an entry option.
const OPENAI_PRESET_FIELDS = [
  {
    key: 'reasoningSummary',
    type: 'select',
    options: [
      { value: 'off', label: 'off' },
      { value: 'auto', label: 'auto' },
    ],
  },
];

// The levels a chat can choose (#725); without `appliesTo` every model takes them.
const OPENAI_REASONING = { levels: ['low', 'medium', 'high'], defaultLevel: 'medium' };

function makeProviders(overrides = {}) {
  const base = {
    test: {
      id: 'test',
      name: 'Test Provider',
      defaultModel: 'test-model',
      fields: {},
      async streamChatRound() {
        return { message: { role: 'assistant', content: 'ok' }, finishReason: 'stop' };
      },
    },
    openai: {
      id: 'openai',
      name: 'OpenAI',
      defaultModel: 'gpt-4o',
      fields: { apiKey: true },
      presentation: { presetFields: OPENAI_PRESET_FIELDS },
    reasoning: OPENAI_REASONING,
      reasoning: OPENAI_REASONING,
      async streamChatRound() {
        return { message: { role: 'assistant', content: 'ok' }, finishReason: 'stop' };
      },
    },
    ollama: {
      id: 'ollama',
      name: 'Ollama',
      defaultModel: 'llama3',
      defaultBaseUrl: 'http://127.0.0.1:11434',
      fields: { baseUrl: true },
      async streamChatRound() {
        return { message: { role: 'assistant', content: 'ok' }, finishReason: 'stop' };
      },
    },
  };
  return {
    getProvider(id) {
      return overrides[id] || base[id] || null;
    },
  };
}

function makeLlmConfigStore(overrides = {}) {
  return {
    readLLMConfig: async () => ({}),
    resolveChatModelTarget: () => ({
      providerId: 'test',
      model: 'test-model',
      reasoningEffort: null,
    }),
    ...overrides,
  };
}

function makeProviderSecrets(overrides = {}) {
  let configCall = 0;
  const secrets = {
    getEffectiveProviderConfig: async () => {
      configCall += 1;
      return { apiKey: 'sk-test', model: 'stored-model', baseUrl: 'http://stored' };
    },
    get configCalls() {
      return configCall;
    },
    ...overrides,
  };
  return secrets;
}

function makeAdapterDeps(overrides = {}) {
  const llmOverrides = overrides.llmConfigStore || {};
  const secretsOverrides = overrides.providerSecrets || {};
  return {
    providerRuntime: overrides.providerRuntime || makeProviders(),
    llmConfigStore: makeLlmConfigStore(llmOverrides),
    providerSecrets: makeProviderSecrets(secretsOverrides),
    ...(overrides.reasoningLevelFor ? { reasoningLevelFor: overrides.reasoningLevelFor } : {}),
    ...(overrides.modelPrices ? { modelPrices: overrides.modelPrices } : {}),
  };
}

test('adapter resolves unknown provider as INVALID chat error', async () => {
  const llm = createProviderLlmAdapter(makeAdapterDeps({
    llmConfigStore: {
      resolveChatModelTarget: () => ({ providerId: 'ghost', model: 'x' }),
    },
  }));

  const result = await llm.resolveChatTarget();
  assert.equal(result.code, 'INVALID');
  assert.deepEqual(result.error, { key: 'provider.error.unknown', params: { id: 'ghost' } });
});

test('adapter merges only declared preset option keys into provider config', async () => {
  let capturedConfig = null;
  const providers = makeProviders();
  providers.getProvider = (id) => {
    if (id !== 'openai') return null;
    return {
      id: 'openai',
      name: 'OpenAI',
      defaultModel: 'gpt-4o',
      fields: { apiKey: true },
      presentation: { presetFields: OPENAI_PRESET_FIELDS },
    reasoning: OPENAI_REASONING,
      reasoning: OPENAI_REASONING,
      async streamChatRound({ config }) {
        capturedConfig = config;
        return { message: { role: 'assistant', content: 'ok' }, finishReason: 'stop' };
      },
    };
  };

  const llm = createProviderLlmAdapter(makeAdapterDeps({
    providerRuntime: providers,
    llmConfigStore: {
      resolveChatModelTarget: () => ({
        providerId: 'openai',
        model: 'gpt-4o',
        providerOptions: {
          reasoningEffort: 'high',
          reasoningSummary: 'auto',
          secretBackdoor: 'nope',
        },
        reasoningEffort: 'high',
      }),
    },
    providerSecrets: {
      getEffectiveProviderConfig: async () => ({ apiKey: 'sk-test', model: 'gpt-4o' }),
    },
  }));

  const target = await llm.resolveChatTarget();
  // The level is the chat's (#725), an entry's leftover one counts for nothing (#726).
  assert.equal(target.reasoningEffort, 'medium');
  assert.deepEqual(target.providerOptions, { reasoningSummary: 'auto' });

  const bundle = await llm.prepareSendBundle(target);
  await llm.streamRound({
    target,
    sendBundle: bundle,
    messages: [{ role: 'user', content: 'Hi' }],
    callbacks: {},
    abortSignal: new AbortController().signal,
  });

  assert.equal(capturedConfig.reasoningEffort, 'medium');
  assert.equal(capturedConfig.reasoningSummary, 'auto');
  assert.equal(capturedConfig.secretBackdoor, undefined);
});

test('adapter prepareSendBundle snapshots config and model for multi-round reuse', async () => {
  let configCalls = 0;
  const providerSecrets = makeProviderSecrets({
    getEffectiveProviderConfig: async () => {
      configCalls += 1;
      return {
        apiKey: 'sk-test',
        model: configCalls === 1 ? 'stored-model' : 'mutated-model',
      };
    },
  });

  const captured = [];
  let round = 0;
  const providers = makeProviders();
  providers.getProvider = () => ({
    id: 'openai',
    name: 'OpenAI',
    defaultModel: 'gpt-4o',
    fields: { apiKey: true },
    presentation: { presetFields: OPENAI_PRESET_FIELDS },
    reasoning: OPENAI_REASONING,
    async streamChatRound({ config, model }) {
      captured.push({ config, model });
      round += 1;
      if (round === 1) {
        return {
          message: {
            role: 'assistant',
            content: null,
            tool_calls: [{ id: 'c1', type: 'function', function: { name: 't', arguments: '{}' } }],
          },
          finishReason: 'tool_calls',
        };
      }
      return { message: { role: 'assistant', content: 'ok' }, finishReason: 'stop' };
    },
  });

  const llm = createProviderLlmAdapter(makeAdapterDeps({
    providerRuntime: providers,
    llmConfigStore: {
      resolveChatModelTarget: () => ({
        providerId: 'openai',
        model: 'preset-model',
        providerOptions: { reasoningEffort: 'medium' },
      }),
    },
    providerSecrets,
  }));
  const target = await llm.resolveChatTarget();
  const bundle = await llm.prepareSendBundle(target);

  await llm.streamRound({
    target,
    sendBundle: bundle,
    messages: [{ role: 'user', content: 'a' }],
    callbacks: {},
    abortSignal: new AbortController().signal,
  });
  await llm.streamRound({
    target,
    sendBundle: bundle,
    messages: [{ role: 'user', content: 'a' }, { role: 'tool', tool_call_id: 'c1', content: '{}' }],
    callbacks: {},
    abortSignal: new AbortController().signal,
  });

  assert.equal(configCalls, 1);
  assert.equal(captured.length, 2);
  assert.deepEqual(captured[0].config, captured[1].config);
  assert.equal(captured[0].model, 'preset-model');
  assert.equal(captured[1].model, 'preset-model');
  assert.equal(captured[0].config.reasoningEffort, 'medium');
});

test('adapter falls back to stored model and base URL when target omits them', async () => {
  let captured = null;
  const providers = makeProviders();
  providers.getProvider = (id) => {
    const p = makeProviders().getProvider(id);
    if (!p) return null;
    return {
      ...p,
      async streamChatRound(args) {
        captured = args;
        return { message: { role: 'assistant', content: 'ok' }, finishReason: 'stop' };
      },
    };
  };
  const llm = createProviderLlmAdapter(makeAdapterDeps({
    providerRuntime: providers,
    llmConfigStore: {
      resolveChatModelTarget: () => ({ providerId: 'ollama', model: '' }),
    },
    providerSecrets: {
      getEffectiveProviderConfig: async () => ({
        baseUrl: 'http://127.0.0.1:11434',
        model: 'stored-ollama-model',
      }),
    },
  }));

  const target = await llm.resolveChatTarget();
  const bundle = await llm.prepareSendBundle(target);
  await llm.streamRound({
    target,
    sendBundle: bundle,
    messages: [{ role: 'user', content: 'Hi' }],
    callbacks: {},
    abortSignal: new AbortController().signal,
  });

  assert.equal(captured.model, 'stored-ollama-model');
  assert.equal(captured.config.baseUrl, 'http://127.0.0.1:11434');
});

test('an entry\'s leftover level is no longer passed on (#726)', async () => {
  const llm = createProviderLlmAdapter(makeAdapterDeps({
    llmConfigStore: {
      resolveChatModelTarget: () => ({
        providerId: 'openai',
        model: 'gpt-4o',
        reasoningEffort: 'low',
      }),
    },
  }));

  const target = await llm.resolveChatTarget();
  assert.equal(target.reasoningEffort, 'medium');
  assert.equal(target.providerOptions, undefined);
});

// The level belongs to the chat (#725).
function levelAdapter({ entryLevel, own, model = 'gpt-5', appliesTo, storedConfig = {} } = {}) {
  const asked = [];
  let sent = null;
  const providers = makeProviders({
    openai: {
      id: 'openai',
      name: 'OpenAI',
      defaultModel: 'gpt-5',
      fields: { apiKey: true },
      presentation: { presetFields: OPENAI_PRESET_FIELDS },
      reasoning: { ...OPENAI_REASONING, ...(appliesTo ? { appliesTo } : {}) },
      async streamChatRound({ config }) {
        sent = config;
        return { message: { role: 'assistant', content: 'ok' }, finishReason: 'stop' };
      },
    },
  });
  const llm = createProviderLlmAdapter(makeAdapterDeps({
    providerRuntime: providers,
    llmConfigStore: {
      resolveChatModelTarget: () => ({
        providerId: 'openai',
        model,
        ...(entryLevel ? { providerOptions: { reasoningEffort: entryLevel } } : {}),
      }),
    },
    providerSecrets: {
      getEffectiveProviderConfig: async () => ({ apiKey: 'sk-test', ...storedConfig }),
    },
    reasoningLevelFor: async (chatId) => {
      asked.push(chatId);
      if (own instanceof Error) throw own;
      return own;
    },
  }));
  return {
    llm,
    asked,
    async send(target) {
      await llm.streamRound({
        target,
        sendBundle: await llm.prepareSendBundle(target),
        messages: [{ role: 'user', content: 'Hi' }],
        callbacks: {},
        abortSignal: new AbortController().signal,
      });
      return sent;
    },
  };
}

test('the chat\'s own level wins over the entry\'s, for the chat the round is for (#725)', async () => {
  const { llm, asked, send } = levelAdapter({ entryLevel: 'low', own: 'high' });
  const target = await llm.resolveChatTarget({ chatId: 'chat-1' });
  assert.deepEqual(asked, ['chat-1']);
  assert.equal(target.reasoningEffort, 'high');
  assert.equal((await send(target)).reasoningEffort, 'high');

  // Without a chat id the adapter asks for the chat on screen.
  await llm.resolveChatTarget();
  assert.deepEqual(asked, ['chat-1', undefined]);
});

test('a chat without a level of its own runs with the default (#726)', async () => {
  // An entry's leftover level does not count any more.
  assert.equal((await levelAdapter({ entryLevel: 'low', own: null }).llm.resolveChatTarget()).reasoningEffort, 'medium');
  assert.equal((await levelAdapter({ own: null }).llm.resolveChatTarget()).reasoningEffort, 'medium');
  // A stored level the model does not take falls through as well.
  assert.equal((await levelAdapter({ entryLevel: 'low', own: 'max' }).llm.resolveChatTarget()).reasoningEffort, 'medium');
  // A history that cannot be read costs the level, not the round.
  assert.equal((await levelAdapter({ own: new Error('unreadable') }).llm.resolveChatTarget()).reasoningEffort, 'medium');
});

test('a model that takes no level gets none, not even one left in the stored config (#725)', async () => {
  const { llm, send } = levelAdapter({
    entryLevel: 'high',
    own: 'high',
    model: 'gpt-4o-mini',
    appliesTo: (model) => model.startsWith('gpt-5'),
    storedConfig: { reasoningEffort: 'high' },
  });
  const target = await llm.resolveChatTarget({ chatId: 'chat-1' });
  assert.equal(target.reasoningEffort, undefined);
  assert.equal('reasoningEffort' in (await send(target)), false);
});

test('a provider without levels gets none (#725)', async () => {
  const llm = createProviderLlmAdapter(makeAdapterDeps({
    llmConfigStore: { resolveChatModelTarget: () => ({ providerId: 'ollama', model: 'llama3' }) },
    reasoningLevelFor: async () => 'high',
  }));
  assert.equal((await llm.resolveChatTarget({ chatId: 'chat-1' })).reasoningEffort, undefined);
});

test('adapter validateTarget returns NO_API_KEY with send-specific suffix', async () => {
  const llm = createProviderLlmAdapter(makeAdapterDeps({
    providerSecrets: {
      getEffectiveProviderConfig: async () => ({}),
    },
    llmConfigStore: {
      resolveChatModelTarget: () => ({ providerId: 'openai', model: 'gpt-4o' }),
    },
  }));

  const target = await llm.resolveChatTarget();
  const sendErr = await llm.validateTarget(target, { forSend: true });
  const explainErr = await llm.validateTarget(target, { forSend: false });

  assert.equal(sendErr.code, 'NO_API_KEY');
  assert.equal(sendErr.error.key, 'provider.error.noApiKeyFor.send');
  assert.equal(explainErr.code, 'NO_API_KEY');
  assert.equal(explainErr.error.key, 'provider.error.noApiKeyFor');
});

// --- Provider „OpenAI-kompatibel" (Issue #193) ----------------------------

const COMPAT_PROVIDER = {
  id: 'openai-compatible',
  name: 'OpenAI-kompatibel',
  defaultModel: '',
  defaultBaseUrl: 'http://localhost:1234/v1',
  optionalApiKey: true,
  fields: { apiKey: true, baseUrl: true, supportsImages: true, supportsReasoning: true, maxOutputTokens: true },
  connectionPerPreset: true,
  capabilities: {
    images: { supported: 'per-connection', setting: 'supportsImages', reason: 'chat.image.error.connectionWithoutImages' },
    reasoningLevels: { supported: 'per-connection', setting: 'supportsReasoning', reason: 'provider.compatible.reasoning.connectionOff' },
  },
  reasoning: { levels: ['low', 'medium', 'high'], defaultLevel: 'medium' },
  async streamChatRound() {
    return { message: { role: 'assistant', content: 'ok' }, finishReason: 'stop' };
  },
};

function compatAdapter(storedConfig) {
  return createProviderLlmAdapter(
    makeAdapterDeps({
      providerRuntime: { getProvider: (id) => (id === 'openai-compatible' ? COMPAT_PROVIDER : null) },
      providerSecrets: { getEffectiveProviderConfig: async () => storedConfig },
    })
  );
}

test('ein optionaler API-Key blockiert den Versand nicht (#193)', async () => {
  const llm = compatAdapter({ baseUrl: 'http://localhost:1234/v1', model: 'qwen2.5' });
  const error = await llm.validateTarget(
    { providerId: 'openai-compatible', model: 'qwen2.5' },
    { forSend: true }
  );
  assert.equal(error, null);
});

test('eine fehlende Server-URL bleibt ein Fehler', async () => {
  const llm = compatAdapter({ model: 'qwen2.5' });
  const error = await llm.validateTarget({ providerId: 'openai-compatible', model: 'qwen2.5' });
  assert.equal(error.code, 'NO_BASE_URL');
});

test('prepareSendBundle nimmt Anzeigenamen und Bild-Faehigkeit aus der Konfiguration', async () => {
  const withImages = await compatAdapter({
    baseUrl: 'http://localhost:1234/v1',
    displayName: '  LM Studio  ',
    supportsImages: true,
  }).prepareSendBundle({ providerId: 'openai-compatible', model: 'qwen2.5' });
  assert.equal(withImages.providerName, 'LM Studio');
  assert.equal(withImages.capabilities.images, true);
  assert.equal(withImages.capabilities.gaps.images, undefined);

  const plain = await compatAdapter({ baseUrl: 'http://localhost:1234/v1' })
    .prepareSendBundle({ providerId: 'openai-compatible', model: 'qwen2.5' });
  assert.equal(plain.providerName, 'OpenAI-kompatibel');
  assert.equal(plain.capabilities.images, false);
  assert.equal(plain.capabilities.gaps.images.limitedBy, 'connection');
});

/** An OpenAI-compatible entry whose stored connection is `connection`. */
function compatTargetAdapter(connection, ownLevel = null) {
  return createProviderLlmAdapter(makeAdapterDeps({
    providerRuntime: { getProvider: (id) => (id === 'openai-compatible' ? COMPAT_PROVIDER : null) },
    llmConfigStore: {
      readLLMConfig: async () => ({
        presets: [{ id: 'p1', providerId: 'openai-compatible', model: 'gpt-oss-20b', connection }],
      }),
      resolveChatModelTarget: () => ({ providerId: 'openai-compatible', presetId: 'p1', model: 'gpt-oss-20b' }),
    },
    reasoningLevelFor: async () => ownLevel,
  }));
}

test('an OpenAI-compatible entry gets a level only with its switch on (#1148)', async () => {
  const off = await compatTargetAdapter({ baseUrl: 'http://localhost:1234/v1' }, 'high').resolveChatTarget();
  assert.equal(off.reasoningEffort, undefined);
  const on = await compatTargetAdapter({ baseUrl: 'http://localhost:1234/v1', supportsReasoning: true })
    .resolveChatTarget();
  assert.equal(on.reasoningEffort, 'medium');
  const own = await compatTargetAdapter({ baseUrl: 'http://localhost:1234/v1', supportsReasoning: true }, 'high')
    .resolveChatTarget();
  assert.equal(own.reasoningEffort, 'high');
  // A level the entry does not offer falls back to its default.
  const foreign = await compatTargetAdapter({ baseUrl: 'http://localhost:1234/v1', supportsReasoning: true }, 'xhigh')
    .resolveChatTarget();
  assert.equal(foreign.reasoningEffort, 'medium');
});

test('prepareSendBundle hands the engine the traits instead of the provider ID (#996)', async () => {
  const local = await compatAdapter({ baseUrl: 'http://localhost:1234/v1' })
    .prepareSendBundle({ providerId: 'openai-compatible', model: 'qwen2.5' });
  assert.deepEqual(local.traits, {
    runsLocally: true,
    billedByPlan: false,
    tokenizerProfile: 'local',
    outputLimitSetting: true,
    priceTable: { litellmProviders: [], keyPrefixes: [] },
  });
  const remote = await compatAdapter({ baseUrl: 'https://gw.example/v1' })
    .prepareSendBundle({ providerId: 'openai-compatible', model: 'qwen2.5' });
  assert.equal(remote.traits.runsLocally, false);
});

test('prepareSendBundle passes on the image formats a provider narrows to (#91)', async () => {
  const narrowing = {
    ...COMPAT_PROVIDER,
    id: 'narrow',
    capabilities: {
      images: { supported: true, mediaTypes: ['image/webp', 'image/png', 'image/tiff'] },
      reasoningLevels: { supported: true },
    },
  };
  const llm = createProviderLlmAdapter(
    makeAdapterDeps({
      providerRuntime: { getProvider: (id) => (id === 'narrow' ? narrowing : null) },
      providerSecrets: { getEffectiveProviderConfig: async () => ({ baseUrl: 'http://localhost:1234/v1' }) },
    })
  );
  const bundle = await llm.prepareSendBundle({ providerId: 'narrow', model: 'm' });
  // In the contract's order, and nothing Snotra does not attach.
  assert.deepEqual(bundle.capabilities, { images: true, imageMediaTypes: ['image/png', 'image/webp'], reasoningLevels: true });
});

// ── Estimated cost per round (#949) ───────────────────────────────────────

function usageProviders(usage) {
  const providers = makeProviders();
  return {
    getProvider(id) {
      const p = providers.getProvider(id);
      return p && {
        ...p,
        async streamChatRound() {
          return { message: { role: 'assistant', content: 'ok' }, finishReason: 'stop', usage };
        },
      };
    },
  };
}

async function oneRound(llm) {
  const target = await llm.resolveChatTarget();
  const bundle = await llm.prepareSendBundle(target);
  return llm.streamRound({
    target,
    sendBundle: bundle,
    messages: [{ role: 'user', content: 'a' }],
    callbacks: {},
    abortSignal: new AbortController().signal,
  });
}

test('adapter prices a round with the model and base URL that served it (#949)', async () => {
  const asked = [];
  const llm = createProviderLlmAdapter(makeAdapterDeps({
    providerRuntime: usageProviders({ prompt: 1000, completion: 100, total: 1100, cached: 0 }),
    llmConfigStore: { resolveChatModelTarget: () => ({ providerId: 'openai', model: 'gpt-x' }) },
    modelPrices: {
      async resolve(query) {
        asked.push(query);
        return { price: { input: 1e-6, output: 2e-6 }, priceSource: 'table' };
      },
      async tableInfo() {
        return { date: '2026-10-15', origin: 'bundled' };
      },
    },
  }));
  const round = await oneRound(llm);
  assert.deepEqual(asked, [{ providerId: 'openai', model: 'gpt-x', baseUrl: 'http://stored' }]);
  assert.equal(round.cost.entry.model, 'gpt-x');
  assert.equal(round.cost.entry.priceSource, 'table');
  assert.ok(Math.abs(round.cost.entry.usd.input - 0.001) < 1e-12);
  assert.ok(Math.abs(round.cost.entry.usd.output - 0.0002) < 1e-12);
  assert.deepEqual(round.cost.priceTable, { date: '2026-10-15', origin: 'bundled' });
  // The round itself is passed on as the provider returned it.
  assert.equal(round.message.content, 'ok');
});

test('adapter leaves a round without usage unpriced, and a failing price lookup costs no answer (#949)', async () => {
  const noUsage = createProviderLlmAdapter(makeAdapterDeps({
    providerRuntime: usageProviders(null),
    modelPrices: { resolve: async () => ({ price: null, priceSource: null }), tableInfo: async () => null },
  }));
  assert.equal((await oneRound(noUsage)).cost, undefined);

  const broken = createProviderLlmAdapter(makeAdapterDeps({
    providerRuntime: usageProviders({ prompt: 10, completion: 1, total: 11, cached: 0 }),
    modelPrices: { resolve: async () => { throw new Error('disk'); }, tableInfo: async () => null },
  }));
  const round = await broken.streamRound({
    target: await broken.resolveChatTarget(),
    messages: [],
    callbacks: {},
    abortSignal: new AbortController().signal,
  });
  assert.equal(round.message.content, 'ok');
  assert.equal(round.cost, undefined);

  // Without a price service a round is still counted, only without a price.
  const unpriced = createProviderLlmAdapter(makeAdapterDeps({
    providerRuntime: usageProviders({ prompt: 10, completion: 1, total: 11, cached: 0 }),
  }));
  const counted = await oneRound(unpriced);
  assert.equal(counted.cost.entry.usd, null);
  assert.equal(counted.cost.entry.tokens.input, 10);
});

test('a chat off screen is resolved with its own model entry, the chat on screen with the active one (#1194)', async () => {
  const seen = [];
  const llm = createProviderLlmAdapter({
    ...makeAdapterDeps({
      llmConfigStore: {
        readLLMConfig: async () => ({ activePresetId: 'on-screen' }),
        resolveChatModelTarget: (config) => {
          seen.push(config.activePresetId);
          return { providerId: 'test', model: `model-${config.activePresetId}`, reasoningEffort: null };
        },
      },
    }),
    presetFor: async (chatId) => (chatId === 'chat-off' ? 'its-own' : null),
  });
  assert.equal((await llm.resolveChatTarget({ chatId: 'chat-off' })).model, 'model-its-own');
  assert.equal((await llm.resolveChatTarget({ chatId: 'chat-on' })).model, 'model-on-screen');
  assert.equal((await llm.resolveChatTarget()).model, 'model-on-screen');
  assert.deepEqual(seen, ['its-own', 'on-screen', 'on-screen']);
});

test('a failing lookup of the chat\'s entry costs the round nothing: the active entry applies (#1194)', async () => {
  const llm = createProviderLlmAdapter({
    ...makeAdapterDeps({
      llmConfigStore: {
        readLLMConfig: async () => ({ activePresetId: 'on-screen' }),
        resolveChatModelTarget: (config) => ({ providerId: 'test', model: `model-${config.activePresetId}`, reasoningEffort: null }),
      },
    }),
    presetFor: async () => { throw new Error('history unreadable'); },
  });
  assert.equal((await llm.resolveChatTarget({ chatId: 'chat-off' })).model, 'model-on-screen');
});

// The model a delegated task runs on (#1477).
function menuAdapter() {
  const config = {
    activePresetId: 'big',
    presets: [
      { id: 'big', providerId: 'openai', model: 'gpt-5', menuVisible: true },
      { id: 'mini', providerId: 'openai', model: 'gpt-5-mini' },
      { id: 'off', providerId: 'openai', model: 'gpt-4o', menuVisible: false },
      { id: 'lost', providerId: 'gone', model: 'x' },
      { id: 'plain', providerId: 'test' },
    ],
  };
  const asked = [];
  const llm = createProviderLlmAdapter(makeAdapterDeps({
    llmConfigStore: {
      readLLMConfig: async () => config,
      resolveChatModelTarget: (cfg) => {
        const preset = cfg.presets.find((p) => p.id === cfg.activePresetId);
        return { providerId: preset.providerId, presetId: preset.id, model: preset.model };
      },
    },
    reasoningLevelFor: async (chatId) => {
      asked.push(chatId);
      return 'high';
    },
  }));
  return { llm, asked };
}

test('the menu lists the entries switched on, each with its model (#1477)', async () => {
  const { llm } = menuAdapter();
  assert.deepEqual(await llm.listMenuModels(), [
    { presetId: 'big', model: 'gpt-5' },
    { presetId: 'mini', model: 'gpt-5-mini' },
    { presetId: 'plain', model: 'test-model' },
  ]);
});

test('a task\'s entry is resolved without the chat\'s level (#1477)', async () => {
  const { llm, asked } = menuAdapter();
  const target = await llm.resolveChatTarget({ chatId: 'chat-1', presetId: 'mini' });
  assert.equal(target.presetId, 'mini');
  assert.equal(target.model, 'gpt-5-mini');
  assert.deepEqual(asked, []);
  assert.equal(target.reasoningEffort, 'medium');
});

test('an entry switched off or unknown leaves the chat\'s model (#1477)', async () => {
  const { llm, asked } = menuAdapter();
  for (const presetId of ['off', 'nope']) {
    const target = await llm.resolveChatTarget({ chatId: 'chat-1', presetId });
    assert.equal(target.presetId, 'big');
  }
  assert.deepEqual(asked, ['chat-1', 'chat-1']);
});
