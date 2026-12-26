const test = require('node:test');
const assert = require('node:assert/strict');
const {
  createLlmPresets,
  describeKeyReadability,
  isProviderConfigured,
} = require('../src/main/services/llm-settings');
const { createSettingsService } = require('../src/main/services/settings-service');

// The settings rules without IPC (#1006): the service is driven directly,
// against stores held in memory.

const PROVIDERS = {
  openai: { id: 'openai', name: 'OpenAI', defaultModel: 'gpt-4o', fields: { apiKey: true } },
  ollama: { id: 'ollama', name: 'Ollama', defaultModel: 'llama3', defaultBaseUrl: 'http://127.0.0.1:11434', fields: { baseUrl: true } },
};
const providerCatalog = { getProvider: (/** @type {string} */ id) => PROVIDERS[id] || null };

const secretStore = {
  isEncryptionAvailable: () => true,
  encryptString: (/** @type {string} */ plain) => Buffer.from(`enc:${plain}`, 'utf8'),
  decryptString: (/** @type {Buffer} */ buf) => {
    const s = buf.toString('utf8');
    if (!s.startsWith('enc:')) throw new Error('bad cipher');
    return s.slice(4);
  },
};
const enc = (/** @type {string} */ plain) => Buffer.from(`enc:${plain}`, 'utf8').toString('base64');

function memoryLlmConfigStore(initial) {
  let config = structuredClone(initial);
  return {
    readLLMConfig: async () => structuredClone(config),
    updateLLMConfig: async (update) => {
      config = structuredClone(await update(structuredClone(config)));
      return structuredClone(config);
    },
    resolveChatModelTarget: (doc) => {
      const preset = (doc.presets || []).find((p) => p.id === doc.activePresetId) || doc.presets?.[0];
      return { providerId: preset?.providerId, model: preset?.model, presetId: preset?.id };
    },
    normalizePresetEntry: (row) => (row && typeof row.id === 'string' && row.providerId
      ? { id: row.id.trim(), providerId: row.providerId, model: row.model || '' }
      : null),
  };
}

function memoryUiPrefsStore({ failWrites = false } = {}) {
  let prefs = { appLocale: 'en' };
  return {
    readUIPrefs: async () => ({ ...prefs }),
    updateUIPrefs: async (update) => {
      if (failWrites) throw new Error('disk full');
      const out = { ...prefs };
      await update(out);
      prefs = out;
      return { ...prefs };
    },
  };
}

const TWO_ENTRIES = {
  presets: [
    { id: 'p1', providerId: 'openai', model: 'gpt-4o' },
    { id: 'p2', providerId: 'ollama', model: 'llama3' },
  ],
  activePresetId: 'p1',
  defaultPresetId: 'p1',
  providers: { openai: { apiKeyEnc: enc('sk-1') }, ollama: {} },
};

function setup({ config = TWO_ENTRIES, uiPrefs = memoryUiPrefsStore() } = {}) {
  const llmConfigStore = memoryLlmConfigStore(config);
  const presets = createLlmPresets({ llmConfigStore, providerCatalog, secretStore });
  /** @type {string[]} */
  const remembered = [];
  const service = createSettingsService({
    secretStore,
    llmConfigStore,
    uiPrefsStore: uiPrefs,
    providerCatalog,
    presets,
    chatSessionSettings: {
      reasoningEffortFor: async () => null,
      rememberReasoningEffort: async () => true,
      rememberPreset: async (id) => { remembered.push(id); },
    },
  });
  return { service, presets, llmConfigStore, remembered };
}

test('an entry is usable with a readable key or, for a local server, a URL', async () => {
  assert.equal(await isProviderConfigured({ secretStore }, PROVIDERS.openai, { apiKeyEnc: enc('k') }), true);
  assert.equal(await isProviderConfigured({ secretStore }, PROVIDERS.openai, { apiKeyEnc: 'not-ours' }), false);
  assert.equal(await isProviderConfigured({ secretStore }, PROVIDERS.openai, {}), false);
  assert.equal(await isProviderConfigured({ secretStore }, PROVIDERS.ollama, {}), true, 'the default URL counts');
});

test('key readability is reported per provider and, separately, per entry', async () => {
  const readable = await describeKeyReadability(secretStore, {
    providers: { openai: { apiKeyEnc: enc('k') }, other: { apiKeyEnc: 'garbage' } },
    presets: [{ id: 'openai', providerId: 'x', connection: { apiKeyEnc: 'garbage' } }],
  });
  assert.deepEqual(readable, { openai: true, other: false, 'preset:openai': false });
});

test('setting the active entry from the chat bar makes it the default and the chat remembers it', async () => {
  const { service, llmConfigStore, remembered } = setup();
  assert.equal((await service.setActivePreset(' p2 ')).ok, true);
  const config = await llmConfigStore.readLLMConfig();
  assert.equal(config.activePresetId, 'p2');
  assert.equal(config.defaultPresetId, 'p2');
  assert.deepEqual(remembered, ['p2']);
});

test('restoring a chat sets the entry but leaves the default; an unusable entry is refused', async () => {
  const { presets, llmConfigStore } = setup({
    config: { ...TWO_ENTRIES, providers: { openai: {}, ollama: {} }, activePresetId: 'p2', defaultPresetId: 'p2' },
  });
  assert.equal((await presets.applyActivePreset('p1')).ok, false, 'p1 has no key');
  assert.equal(await presets.isPresetUsable('p1'), false);
  assert.equal(await presets.isPresetUsable('p2'), true);
  assert.equal(await presets.isPresetUsable('gone'), false);
  assert.equal((await llmConfigStore.readLLMConfig()).activePresetId, 'p2');
});

test('a save without entries refuses the model part and still writes the preferences', async () => {
  const { service } = setup();
  const result = await service.commitSettings({ presets: [], uiPrefs: { baseSystemPrompt: 'Be brief.' } });
  assert.equal(result.ok, false);
  assert.equal(result.uiPrefsSaved, true);
});

test('a key is encrypted on save, and providers no entry uses are dropped', async () => {
  const { service, llmConfigStore, remembered } = setup({
    config: { ...TWO_ENTRIES, providers: { openai: {}, ollama: {} } },
  });
  const result = await service.commitSettings({
    presets: [{ id: 'p1', providerId: 'openai', model: 'gpt-4o' }],
    activePresetId: 'p1',
    providerPatches: { openai: { apiKey: 'sk-new' } },
  });
  assert.equal(result.ok, true);
  const config = await llmConfigStore.readLLMConfig();
  assert.equal(config.providers.openai.apiKeyEnc, enc('sk-new'));
  assert.equal(config.providers.ollama, undefined);
  assert.deepEqual(remembered, ['p1']);
});

test('Apply leaves the default for new chats alone when another entry is active (#1693)', async () => {
  // A workspace's own default model, or a chat from the history: p2 is
  // active, p1 is what new chats start with.
  const { service, llmConfigStore, remembered } = setup({ config: { ...TWO_ENTRIES, activePresetId: 'p2' } });
  const result = await service.commitSettings({
    presets: TWO_ENTRIES.presets,
    activePresetId: 'p2',
    uiPrefs: { commentAuthor: 'Robin' },
  });
  assert.equal(result.ok, true);
  const config = await llmConfigStore.readLLMConfig();
  assert.equal(config.defaultPresetId, 'p1');
  assert.equal(config.activePresetId, 'p2', 'the chat on screen keeps its entry');
  assert.deepEqual(remembered, ['p2']);
});

test('a default removed in the dialog hands over to the active entry (#1693)', async () => {
  const { service, llmConfigStore } = setup({ config: { ...TWO_ENTRIES, activePresetId: 'p2' } });
  const result = await service.commitSettings({
    presets: [{ id: 'p2', providerId: 'ollama', model: 'llama3' }],
    activePresetId: 'p2',
  });
  assert.equal(result.ok, true);
  assert.equal((await llmConfigStore.readLLMConfig()).defaultPresetId, 'p2');
});

test('removing the active entry leaves another default alone (#1693)', async () => {
  const third = { id: 'p3', providerId: 'ollama', model: 'qwen3' };
  const { service, llmConfigStore } = setup({
    config: { ...TWO_ENTRIES, presets: [third, ...TWO_ENTRIES.presets], activePresetId: 'p2' },
  });
  // The dialog moves on to the first row that is left.
  const result = await service.commitSettings({ presets: [third, TWO_ENTRIES.presets[0]], activePresetId: 'p3' });
  assert.equal(result.ok, true);
  const config = await llmConfigStore.readLLMConfig();
  assert.equal(config.activePresetId, 'p3');
  assert.equal(config.defaultPresetId, 'p1');
});

test('the first entry ever saved becomes the default (#1693)', async () => {
  const { service, llmConfigStore } = setup({
    config: { presets: [], activePresetId: null, defaultPresetId: null, providers: {} },
  });
  const result = await service.commitSettings({
    presets: [{ id: 'p2', providerId: 'ollama', model: 'llama3' }],
    activePresetId: 'p2',
  });
  assert.equal(result.ok, true);
  const config = await llmConfigStore.readLLMConfig();
  assert.equal(config.activePresetId, 'p2');
  assert.equal(config.defaultPresetId, 'p2');
});

test('a default whose key cannot be read right now stays the default (#1693)', async () => {
  const { service, llmConfigStore } = setup({
    config: { ...TWO_ENTRIES, activePresetId: 'p2', providers: { openai: { apiKeyEnc: 'not-ours' }, ollama: {} } },
  });
  const result = await service.commitSettings({ presets: TWO_ENTRIES.presets, activePresetId: 'p2' });
  assert.equal(result.ok, true);
  assert.equal((await llmConfigStore.readLLMConfig()).defaultPresetId, 'p1');
});

test('when the preferences cannot be written the model part is rolled back', async () => {
  const { service, llmConfigStore } = setup({ uiPrefs: memoryUiPrefsStore({ failWrites: true }) });
  const before = await llmConfigStore.readLLMConfig();
  const result = await service.commitSettings({
    presets: [{ id: 'p2', providerId: 'ollama', model: 'llama3' }],
    activePresetId: 'p2',
    uiPrefs: { baseSystemPrompt: 'Be brief.' },
  });
  assert.equal(result.ok, false);
  assert.equal(result.error.key, 'settings.error.uiNotSaved.rolledBack');
  assert.deepEqual(await llmConfigStore.readLLMConfig(), before);
});

test('the reasoning level is refused for a model without levels', async () => {
  const { service } = setup();
  const result = await service.setReasoningEffort('high');
  assert.equal(result.ok, false);
});

test('an OpenAI-compatible entry offers levels only with its switch on (#1148)', async () => {
  const compat = require('../src/main/providers/openai-compatible');
  const withCompat = { getProvider: (/** @type {string} */ id) => (id === compat.id ? compat : PROVIDERS[id] || null) };
  const build = (/** @type {Record<string, unknown>} */ connection) => {
    const llmConfigStore = memoryLlmConfigStore({
      presets: [{ id: 'c1', providerId: compat.id, model: 'gpt-oss-20b', connection }],
      activePresetId: 'c1',
    });
    return createSettingsService({
      secretStore,
      llmConfigStore,
      uiPrefsStore: memoryUiPrefsStore(),
      providerCatalog: withCompat,
      presets: createLlmPresets({ llmConfigStore, providerCatalog: withCompat, secretStore }),
      chatSessionSettings: {
        reasoningEffortFor: async () => null,
        rememberReasoningEffort: async () => true,
        rememberPreset: async () => {},
      },
    });
  };

  const off = build({ baseUrl: 'http://localhost:1234/v1' });
  assert.deepEqual((await off.describeLlmState()).reasoning, { level: null, levels: [], defaultLevel: null });
  assert.equal((await off.setReasoningEffort('high')).ok, false);

  const on = build({ baseUrl: 'http://localhost:1234/v1', supportsReasoning: true });
  assert.deepEqual((await on.describeLlmState()).reasoning, {
    level: 'medium',
    levels: ['low', 'medium', 'high'],
    defaultLevel: 'medium',
  });
  assert.equal((await on.setReasoningEffort('high')).ok, true);
  assert.equal((await on.setReasoningEffort('xhigh')).ok, false);
});
