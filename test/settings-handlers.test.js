const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const { registerSettingsForTest: registerSettingsHandlers } = require('./helpers/settings-handlers');
const {
  mergeProviderPatchIntoConfig: mergeProviderPatchIntoConfigImpl,
  createLlmPresets,
} = require('../src/main/services/llm-settings');
const presetsOf = (deps) => createLlmPresets({ ...deps, secretStore: deps.secretStore ?? deps.safeStorage });
const applyActivePreset = (deps, presetId, options) => presetsOf(deps).applyActivePreset(presetId, options);
const isPresetUsable = (deps, presetId) => presetsOf(deps).isPresetUsable(presetId);
const { createStorageService } = require('../src/main/services/storage-service');
const { createTestConfirmations } = require('./helpers/confirmations');
const { createSkillsService } = require('../src/main/services/skills-service');
const { translateMessage } = require('../src/shared/i18n');
const { createWorkspaceActivation } = require('../src/main/services/workspace-activation');
const {
  createLlmConfigStorePort,
  createUiPrefsStorePort,
  createWorkspaceFolderStorePort,
} = require('../src/main/adapters/persistence-store-adapters');
// The handlers answer with keys since #308; the assertions read the German
// sentence the settings dialog would show.
const say = (message) => translateMessage('de', message);
const {
  createMockProviderRuntime,
  createMockProviderCatalog,
} = require('./helpers/provider-ports');
const { createProviderModelListingAdapter } = require('../src/main/adapters/provider-model-listing-adapter');
const { createProviderSecretsPort } = require('../src/main/adapters/provider-secrets-adapter');
const { createSettingsPresentationService } = require('../src/main/services/settings-presentation-service');
const { REQUEST_CHANNELS: REQ } = require('../src/shared/ipc-channels');
const { createMockIpcMain } = require('./helpers/mock-ipc');
const { removeDir, removeTempDir } = require('./helpers/temp-dir');

const mockProviders = {
  getProvider(id) {
    if (id === 'openai') {
      return { defaultModel: 'gpt-4o', fields: { apiKey: true } };
    }
    if (id === 'ollama') {
      return { defaultModel: 'llama3', fields: { baseUrl: true } };
    }
    // Der generische Anbieter aus Issue #193 — optionaler Key, Zusatz-Header
    // als Geheimnis, dazu die Schalter.
    if (id === 'openai-compatible') {
      return {
        defaultModel: '',
        optionalApiKey: true,
        defaultBaseUrl: 'http://localhost:1234/v1',
        defaultApiStyle: 'chat',
        defaultSendTools: true,
        defaultSupportsImages: false,
        fields: {
          apiKey: true,
          baseUrl: true,
          insecureTls: true,
          displayName: true,
          apiStyle: true,
          extraHeaders: true,
          supportsImages: true,
          sendTools: true,
        },
      };
    }
    return null;
  },
};

function makeDeps(encryptionAvailable = true) {
  const runtime = createMockProviderRuntime((id) => mockProviders.getProvider(id));
  return {
    secretStore: {
      isEncryptionAvailable: () => encryptionAvailable,
      encryptString(plaintext) {
        return Buffer.from(`enc:${plaintext}`, 'utf8');
      },
    },
    providerCatalog: createMockProviderCatalog((id) => mockProviders.getProvider(id)),
  };
}

test('mergeProviderPatchIntoConfigImpl removes apiKeyEnc when removeApiKey is true', async () => {
  const config = {
    providers: {
      openai: {
        apiKeyEnc: 'stored-key',
        model: 'gpt-4o',
      },
    },
  };

  const res = await mergeProviderPatchIntoConfigImpl(makeDeps(), config, 'openai', {
    removeApiKey: true,
  });

  assert.equal(res.ok, true);
  assert.equal(config.providers.openai.apiKeyEnc, undefined);
  assert.equal(config.providers.openai.model, 'gpt-4o');
});

test('mergeProviderPatchIntoConfigImpl replaces key after removal when new apiKey is set', async () => {
  const config = {
    providers: {
      openai: {
        apiKeyEnc: 'stored-key',
      },
    },
  };

  const res = await mergeProviderPatchIntoConfigImpl(makeDeps(), config, 'openai', {
    removeApiKey: true,
    apiKey: 'new-secret',
  });

  assert.equal(res.ok, true);
  assert.equal(config.providers.openai.apiKeyEnc, Buffer.from('enc:new-secret', 'utf8').toString('base64'));
});

test('mergeProviderPatchIntoConfigImpl does not require encryption for removal only', async () => {
  const config = {
    providers: {
      openai: {
        apiKeyEnc: 'stored-key',
      },
    },
  };

  const res = await mergeProviderPatchIntoConfigImpl(makeDeps(false), config, 'openai', {
    removeApiKey: true,
  });

  assert.equal(res.ok, true);
  assert.equal(config.providers.openai.apiKeyEnc, undefined);
});

// --- registerSettingsHandlers: commitSettings flow + listModels error paths ---

function makeHandlerProviders({ listModelsImpl } = {}) {
  const metaById = {
    openai: {
      id: 'openai',
      name: 'OpenAI',
      fields: { apiKey: true },
      defaultModel: 'gpt-4o',
      // The real levels and rule (#725): GPT-5 and newer take the seven.
      reasoning: require('../src/main/providers/openai').reasoning,
      presentation: {
        apiKeyPlaceholder: 'sk-…',
        presetFields: [{
          key: 'reasoningEffort',
          type: 'select',
          defaultValue: 'medium',
          affectsPresetIdentity: true,
          detailStyle: 'mono',
          detailPrefix: 'reasoning_effort: ',
          options: [{ value: 'low' }, { value: 'medium' }, { value: 'high' }],
          formatDetail: (v) => `reasoning_effort: ${v}`,
        }],
      },
      listModels: listModelsImpl || (async () => ({ models: [] })),
    },
    ollama: {
      id: 'ollama',
      name: 'Ollama',
      fields: { baseUrl: true },
      defaultModel: 'llama3',
      defaultBaseUrl: 'http://127.0.0.1:11434',
      presentation: {
        baseUrlPlaceholder: 'http://localhost:11434',
        connectionDetail: true,
      },
      listModels: listModelsImpl || (async () => ({ models: [] })),
    },
  };
  return {
    getProvider: (id) => metaById[id] || null,
    listProviderMeta: () => Object.values(metaById),
  };
}

/**
 * `dialogResponse` answers every native confirmation (#1104): 0 confirms,
 * 1 cancels; null leaves the port without a dialog, which confirms nothing.
 */
async function setupHandlers(t, { encryptionAvailable = true, listModelsImpl, toolCatalog, skillCatalog, storageFs = fs, shellSettings = null, chatSessionSettings = null, dialogResponse = 0, platform = 'darwin' } = {}) {
  const prompts = [];
  const { confirmations, storeReceipts } = createTestConfirmations({
    dialog: dialogResponse === null ? null : {
      showMessageBox: async (options) => {
        prompts.push(options);
        return { response: dialogResponse };
      },
    },
  });
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'snotra-settings-'));
  t.after(() => removeTempDir(tmpDir));
  const safeStorage = {
    isEncryptionAvailable: () => encryptionAvailable,
    encryptString: (plaintext) => Buffer.from(`enc:${plaintext}`, 'utf8'),
    decryptString: (buf) => {
      const s = buf.toString('utf8');
      if (!s.startsWith('enc:')) throw new Error('bad cipher');
      return s.slice(4);
    },
  };
  const providers = makeHandlerProviders({ listModelsImpl });
  const providerRuntime = createMockProviderRuntime(
    (id) => providers.getProvider(id),
    { listMeta: () => providers.listProviderMeta() }
  );
  const providerCatalog = createMockProviderCatalog(
    (id) => providers.getProvider(id),
    { listMeta: () => providers.listProviderMeta() }
  );
  const storage = createStorageService({
    userDataPath: tmpDir,
    secretStore: safeStorage,
    fs: storageFs,
    path,
    providerCatalog,
    maxChatSessions: 10,
    maxFolderHistory: 5,
    defaultProviderId: 'openai',
    confirmationReceipts: storeReceipts,
  });
  const llmConfigStore = createLlmConfigStorePort(storage);
  const providerSecrets = createProviderSecretsPort(storage);
  const uiPrefsStore = createUiPrefsStorePort(storage);
  const workspaceFolderStore = createWorkspaceFolderStorePort(storage);
  const providerModels = createProviderModelListingAdapter({ providerRuntime, providerSecrets });
  const presentation = createSettingsPresentationService({
    providerCatalog,
    defaultProviderId: 'openai',
  });
  const ipcMain = createMockIpcMain();
  // Der aktive Workspace lebt seit Issue #68 im Main-Prozess; hier steht die
  // echte Aktivierung, damit die Verlaufspruefung mitgetestet wird.
  let activeWorkspaceRoot = null;
  const workspaceActivation = createWorkspaceActivation({
    fs,
    path,
    workspaceFolderStore,
    setActiveWorkspaceRoot: (root) => {
      activeWorkspaceRoot = root;
    },
  });
  registerSettingsHandlers({
    ipcMain,
    safeStorage,
    llmConfigStore,
    uiPrefsStore,
    workspaceFolderStore,
    providerCatalog,
    providerModels,
    REQ,
    workspaceActivation,
    getActiveWorkspaceRoot: () => activeWorkspaceRoot,
    presentation,
    toolCatalog,
    skillCatalog,
    shellSettings,
    chatSessionSettings,
    confirmations,
    platform,
  });
  return {
    ipcMain,
    storage,
    prompts,
    llmConfigStore,
    uiPrefsStore,
    workspaceActivation,
    getActiveWorkspaceRoot: () => activeWorkspaceRoot,
    providerCatalog,
    safeStorage,
  };
}

/** Zwei vollstaendig konfigurierte Eintraege desselben Anbieters. */
async function seedTwoPresets(llmConfigStore) {
  await llmConfigStore.updateLLMConfig(async (config) => {
    config.providers = { openai: { apiKeyEnc: Buffer.from('enc:sk-test', 'utf8').toString('base64'), model: 'gpt-4o' } };
    config.presets = [
      { id: 'p1', providerId: 'openai', model: 'gpt-4o', menuVisible: true },
      { id: 'p2', providerId: 'openai', model: 'gpt-4o-mini', menuVisible: true },
    ];
    config.activePresetId = 'p1';
    config.defaultPresetId = 'p1';
    config.activeProvider = 'openai';
    return config;
  });
}

test('getToolCatalog returns the registry catalog, or an empty list without one', async (t) => {
  const catalog = [
    { name: 'list_directory', description: 'Listet Einträge.', requiresWrite: false },
    { name: 'write_file_text', description: 'Schreibt Dateien.', requiresWrite: true },
  ];
  const { ipcMain } = await setupHandlers(t, {
    toolCatalog: { listCatalog: () => catalog },
  });
  assert.deepEqual(await ipcMain.invoke(REQ.SETTINGS_GET_TOOL_CATALOG), { tools: catalog });

  const { ipcMain: withoutCatalog } = await setupHandlers(t);
  assert.deepEqual(await withoutCatalog.invoke(REQ.SETTINGS_GET_TOOL_CATALOG), { tools: [] });
});

// Shell-Ausfuehrung (Issue #102): der Renderer erfaehrt den Stand ueber
// einen eigenen Kanal, geschaltet wird ueber die UI-Prefs.
test('getShellState meldet die erkannte Shell — ohne Dienst einen ehrlichen Leerstand', async (t) => {
  const { ipcMain: ohne } = await setupHandlers(t);
  assert.deepEqual(await ohne.invoke(REQ.SETTINGS_GET_SHELL_STATE), {
    found: false,
    enabled: false,
    available: false,
  });

  let refreshes = 0;
  const shellSettings = {
    async refresh() {
      refreshes += 1;
      return { found: true, command: '/bin/zsh', label: 'zsh', login: true, enabled: true };
    },
  };
  const { ipcMain } = await setupHandlers(t, { shellSettings });
  assert.deepEqual(await ipcMain.invoke(REQ.SETTINGS_GET_SHELL_STATE), {
    found: true,
    command: '/bin/zsh',
    label: 'zsh',
    login: true,
    enabled: true,
    available: true,
  });
  assert.equal(refreshes, 1);
});

test('das Häkchen für Shell-Befehle wirkt sofort, nicht erst beim nächsten Start (#102)', async (t) => {
  let refreshes = 0;
  const shellSettings = { async refresh() { refreshes += 1; return { found: true, enabled: true }; } };
  const { ipcMain, storage } = await setupHandlers(t, { shellSettings });

  await ipcMain.invoke(REQ.SETTINGS_SET_UI_PREFS, { shellExecutionEnabled: true });
  assert.equal((await storage.readUIPrefs()).shellExecutionEnabled, true);
  assert.equal(refreshes, 1);

  // Eine Einstellung ohne Shell-Bezug loest keine erneute Erkennung aus.
  await ipcMain.invoke(REQ.SETTINGS_SET_UI_PREFS, { appLocale: 'en' });
  assert.equal(refreshes, 1);
});

test('registerSettingsHandlers requires injected presentation service', () => {
  const ipcMain = createMockIpcMain();
  assert.throws(
    () => registerSettingsHandlers({
      ipcMain,
      safeStorage: { isEncryptionAvailable: () => false },
      llmConfigStore: {},
      uiPrefsStore: {},
      workspaceFolderStore: {},
      providerCatalog: { getProvider: () => null, listProviderMeta: () => [] },
      providerModels: { listModels: async () => ({ models: [] }) },
      REQ,
    }),
    /requires an injected settings presentation service/
  );
});

test('commitSettings rejects an empty preset list', async (t) => {
  const { ipcMain } = await setupHandlers(t);
  const res = await ipcMain.invoke(REQ.SETTINGS_COMMIT_SETTINGS, { presets: [] });
  assert.equal(res.ok, false);
  assert.match(say(res.error), /Mindestens ein Modell-Eintrag/);
});

test('commitSettings rejects duplicate preset ids', async (t) => {
  const { ipcMain } = await setupHandlers(t);
  const res = await ipcMain.invoke(REQ.SETTINGS_COMMIT_SETTINGS, {
    presets: [
      { id: 'p1', providerId: 'ollama', model: 'llama3' },
      { id: 'p1', providerId: 'ollama', model: 'mistral' },
    ],
  });
  assert.equal(res.ok, false);
  assert.match(say(res.error), /dieselbe Eintrags-ID doppelt/);
});

test('commitSettings fails early when a key arrives without encrypted storage', async (t) => {
  const { ipcMain } = await setupHandlers(t, { encryptionAvailable: false });
  const res = await ipcMain.invoke(REQ.SETTINGS_COMMIT_SETTINGS, {
    presets: [{ id: 'p1', providerId: 'openai', model: 'gpt-4o' }],
    providerPatches: { openai: { apiKey: 'sk-test' } },
  });
  assert.equal(res.ok, false);
  assert.match(say(res.error), /Verschlüsselter Speicher/);
});

test('commitSettings rejects presets whose provider is not configured', async (t) => {
  const { ipcMain, storage } = await setupHandlers(t);
  const res = await ipcMain.invoke(REQ.SETTINGS_COMMIT_SETTINGS, {
    presets: [{ id: 'p1', providerId: 'openai', model: 'gpt-4o' }],
  });
  assert.equal(res.ok, false);
  assert.match(say(res.error), /unvollständig/);
  const config = await storage.readLLMConfig();
  assert.equal(
    config.presets.some((p) => p.id === 'p1'),
    false,
    'failed commit must not persist presets'
  );
});

test('commitSettings does not persist provider patches when preset validation fails', async (t) => {
  const { ipcMain, storage } = await setupHandlers(t);
  await storage.updateLLMConfig(async (config) => {
    config.providers = {
      openai: { apiKeyEnc: 'stored-key' },
      ollama: { baseUrl: 'http://old:1' },
    };
    return config;
  });

  const res = await ipcMain.invoke(REQ.SETTINGS_COMMIT_SETTINGS, {
    presets: [{ id: 'p1', providerId: 'openai', model: 'gpt-4o' }],
    providerPatches: { openai: { removeApiKey: true } },
  });
  assert.equal(res.ok, false);
  assert.match(say(res.error), /unvollständig/);

  const config = await storage.readLLMConfig();
  assert.equal(config.providers.openai?.apiKeyEnc, 'stored-key', 'provider patch must not persist');
  assert.equal(config.providers.ollama?.baseUrl, 'http://old:1', 'existing provider entries must stay unchanged');
  assert.equal(config.presets.some((p) => p.id === 'p1'), false);
});

// Issue #97: Der Modellteil und die uebrigen Einstellungen haengen nicht
// zusammen. Eine abgelehnte Modell-Eingabe darf System-Prompt, Sprache,
// Tool-Runden und Tool-Auswahl nicht mehr mit blockieren.
test('commitSettings speichert die übrigen Einstellungen trotz unvollständigem Zugang (#97)', async (t) => {
  const { ipcMain, storage } = await setupHandlers(t);
  const res = await ipcMain.invoke(REQ.SETTINGS_COMMIT_SETTINGS, {
    presets: [{ id: 'p1', providerId: 'openai', model: 'gpt-4o' }],
    uiPrefs: { baseSystemPrompt: 'Sei knapp.', appLocale: 'en', pythonExecutionEnabled: true },
  });

  assert.equal(res.ok, false);
  assert.match(say(res.error), /unvollständig/);
  assert.match(say(res.error), /übrigen Einstellungen wurden gespeichert/);
  assert.equal(res.uiPrefsSaved, true);

  const prefs = await storage.readUIPrefs();
  assert.equal(prefs.baseSystemPrompt, 'Sei knapp.');
  assert.equal(prefs.appLocale, 'en');
  assert.equal(prefs.pythonExecutionEnabled, true);

  const config = await storage.readLLMConfig();
  assert.equal(config.presets.some((p) => p.id === 'p1'), false, 'der Modellteil bleibt ungespeichert');
});

test('commitSettings speichert die übrigen Einstellungen auch bei leerer Präferenzliste (#97)', async (t) => {
  const { ipcMain, storage } = await setupHandlers(t);
  const res = await ipcMain.invoke(REQ.SETTINGS_COMMIT_SETTINGS, {
    presets: [],
    uiPrefs: { baseSystemPrompt: 'Antworte auf Deutsch.', disabledTools: ['run_python'] },
  });

  assert.equal(res.ok, false);
  assert.match(say(res.error), /Mindestens ein Modell-Eintrag/);
  assert.match(say(res.error), /übrigen Einstellungen wurden gespeichert/);
  assert.equal(res.uiPrefsSaved, true);

  const prefs = await storage.readUIPrefs();
  assert.equal(prefs.baseSystemPrompt, 'Antworte auf Deutsch.');
  assert.deepEqual(prefs.disabledTools, ['run_python']);
});

test('commitSettings meldet einen gescheiterten UI-Schreibversuch auch im Ablehnungsfall (#97)', async (t) => {
  const { ipcMain, uiPrefsStore } = await setupHandlers(t);
  uiPrefsStore.updateUIPrefs = async () => {
    throw new Error('UI write failed');
  };
  const res = await ipcMain.invoke(REQ.SETTINGS_COMMIT_SETTINGS, {
    presets: [],
    uiPrefs: { baseSystemPrompt: 'egal' },
  });

  assert.equal(res.ok, false);
  assert.match(say(res.error), /ebenfalls nicht gespeichert/);
  assert.equal(res.uiPrefsSaved, undefined);
});

test('commitSettings persists presets, encrypts keys, prunes unused providers and writes UI prefs', async (t) => {
  const { ipcMain, storage } = await setupHandlers(t);
  await storage.updateLLMConfig(async (config) => {
    config.providers = { ollama: { baseUrl: 'http://old:1' } };
    return config;
  });

  const res = await ipcMain.invoke(REQ.SETTINGS_COMMIT_SETTINGS, {
    presets: [
      { id: 'p1', providerId: 'openai', model: 'gpt-4o-mini' },
      { id: 'p2', providerId: 'openai', model: 'gpt-4o' },
    ],
    activePresetId: 'p2',
    providerPatches: { openai: { apiKey: ' sk-secret ' } },
    uiPrefs: { maxToolRounds: 9999, appLocale: 'en' },
  });
  assert.deepEqual(res, { ok: true });

  const config = await storage.readLLMConfig();
  // v4 seit Issue #202: Verbindung im Eintrag statt am Anbieter; v5 since #194,
  // v6 since #726.
  assert.equal(config.version, 6);
  assert.deepEqual(config.presets.map((p) => p.id), ['p1', 'p2']);
  assert.equal(config.activePresetId, 'p2');
  assert.equal(config.activeProvider, 'openai');
  assert.equal(config.providers.openai.model, 'gpt-4o');
  assert.equal(
    config.providers.openai.apiKeyEnc,
    Buffer.from('enc:sk-secret', 'utf8').toString('base64'),
    'key must be trimmed and encrypted'
  );
  assert.equal(config.providers.ollama, undefined, 'unused provider entries must be pruned');

  const prefs = await storage.readUIPrefs();
  assert.equal(prefs.maxToolRounds, 500, 'maxToolRounds must be clamped');
  assert.equal(prefs.appLocale, 'en');
});

test('commitSettings falls back to the first preset when activePresetId is unknown', async (t) => {
  const { ipcMain, storage } = await setupHandlers(t);
  const res = await ipcMain.invoke(REQ.SETTINGS_COMMIT_SETTINGS, {
    presets: [{ id: 'p1', providerId: 'ollama', model: 'llama3' }],
    activePresetId: 'does-not-exist',
  });
  assert.deepEqual(res, { ok: true });
  const config = await storage.readLLMConfig();
  assert.equal(config.activePresetId, 'p1');
  assert.equal(config.activeProvider, 'ollama');
});

test('listModels returns an error for unknown providers', async (t) => {
  const { ipcMain } = await setupHandlers(t);
  const res = await ipcMain.invoke(REQ.SETTINGS_LIST_MODELS, { providerId: 'nope' });
  assert.deepEqual(res, { error: { key: 'settings.error.provider.unknown' } });
});

test('listModels surfaces provider exceptions as error results', async (t) => {
  const { ipcMain } = await setupHandlers(t, {
    listModelsImpl: async () => {
      throw new Error('Server nicht erreichbar');
    },
  });
  const res = await ipcMain.invoke(REQ.SETTINGS_LIST_MODELS, { providerId: 'ollama' });
  assert.deepEqual(res, { error: 'Server nicht erreichbar' });
});

test('listModels prefers incoming credentials over stored config', async (t) => {
  let seenConfig = null;
  const { ipcMain, storage } = await setupHandlers(t, {
    listModelsImpl: async (config) => {
      seenConfig = config;
      return { models: [{ id: 'm1', label: 'm1' }] };
    },
  });
  await storage.updateLLMConfig(async (config) => {
    config.providers = {
      openai: { apiKeyEnc: Buffer.from('enc:stored-key', 'utf8').toString('base64') },
    };
    return config;
  });

  const res = await ipcMain.invoke(REQ.SETTINGS_LIST_MODELS, {
    providerId: 'openai',
    apiKey: ' incoming-key ',
  });
  assert.deepEqual(res, { models: [{ id: 'm1', label: 'm1' }] });
  assert.equal(seenConfig.apiKey, 'incoming-key');

  await ipcMain.invoke(REQ.SETTINGS_LIST_MODELS, { providerId: 'openai' });
  assert.equal(seenConfig.apiKey, 'stored-key', 'stored key must be decrypted as fallback');
});

test('setUIPrefs persists a clamped historyCharLimit', async (t) => {
  const { ipcMain, storage } = await setupHandlers(t);
  await ipcMain.invoke(REQ.SETTINGS_SET_UI_PREFS, { historyCharLimit: 100 });
  let prefs = await storage.readUIPrefs();
  assert.equal(prefs.historyCharLimit, 4000, 'limit must be clamped to the minimum');

  await ipcMain.invoke(REQ.SETTINGS_SET_UI_PREFS, { historyCharLimit: 50_000 });
  prefs = await storage.readUIPrefs();
  assert.equal(prefs.historyCharLimit, 50_000);

  await ipcMain.invoke(REQ.SETTINGS_SET_UI_PREFS, { historyCharLimit: 'nope' });
  prefs = await storage.readUIPrefs();
  assert.equal(prefs.historyCharLimit, 50_000, 'invalid values must not overwrite the stored limit');
});

test('getLLMState returns normalized preset and provider view DTOs', async (t) => {
  const { ipcMain, storage } = await setupHandlers(t);
  await storage.updateLLMConfig(async (config) => {
    config.providers = {
      openai: {
        apiKeyEnc: Buffer.from('enc:key', 'utf8').toString('base64'),
        model: 'gpt-4o',
      },
    };
    config.presets = [
      { id: 'p1', providerId: 'openai', model: 'gpt-4o', reasoningEffort: 'low', menuVisible: true },
    ];
    config.activePresetId = 'p1';
    return config;
  });

  const state = await ipcMain.invoke(REQ.SETTINGS_GET_LLM_STATE);
  assert.equal('encryptionAvailable' in state, false);
  assert.equal(state.presets.length, 1);
  assert.equal(state.presets[0].label, 'OpenAI · gpt-4o');
  assert.equal(state.presets[0].sublabel, 'reasoning_effort: low');
  assert.equal(state.providers.find((p) => p.id === 'openai').form.showApiKey, true);
  assert.equal(state.providers.find((p) => p.id === 'openai').configured, true);
  assert.equal(state.providers.find((p) => p.id === 'openai').fields, undefined);
});

// --- Gespeicherter, aber nicht entschluesselbarer Key (#54) ---

async function seedUnreadableOpenAiKey(storage) {
  await storage.updateLLMConfig(async (config) => {
    config.providers = {
      openai: {
        // Ciphertext eines fremden Schluessels: decryptString wirft.
        apiKeyEnc: Buffer.from('garbage-from-other-key', 'utf8').toString('base64'),
        model: 'gpt-4o',
      },
    };
    config.presets = [{ id: 'p1', providerId: 'openai', model: 'gpt-4o', menuVisible: true }];
    config.activePresetId = 'p1';
    config.activeProvider = 'openai';
    return config;
  });
}

test('getLLMState reports a stored but undecryptable key as not configured', async (t) => {
  const { ipcMain, storage } = await setupHandlers(t);
  await seedUnreadableOpenAiKey(storage);

  const state = await ipcMain.invoke(REQ.SETTINGS_GET_LLM_STATE);
  const openai = state.providers.find((p) => p.id === 'openai');
  assert.equal(openai.hasKey, true);
  assert.equal(openai.keyUnreadable, true);
  assert.equal(openai.configured, false);
  assert.equal(state.presets.find((p) => p.id === 'p1').configured, false);
});

test('setActivePreset refuses a provider whose stored key cannot be decrypted', async (t) => {
  const { ipcMain, storage } = await setupHandlers(t);
  await seedUnreadableOpenAiKey(storage);

  const res = await ipcMain.invoke(REQ.SETTINGS_SET_ACTIVE_PRESET, 'p1');
  assert.equal(res.ok, false);
  assert.match(say(res.error), /noch nicht konfiguriert/);
});

test('commitSettings treats an undecryptable key as incomplete access', async (t) => {
  const { ipcMain, storage } = await setupHandlers(t);
  await seedUnreadableOpenAiKey(storage);

  // A new entry on the unreadable key is refused like any incomplete one.
  const res = await ipcMain.invoke(REQ.SETTINGS_COMMIT_SETTINGS, {
    presets: [
      { id: 'p1', providerId: 'openai', model: 'gpt-4o', menuVisible: true },
      { id: 'p2', providerId: 'openai', model: 'gpt-4o-mini', menuVisible: true },
    ],
  });
  assert.equal(res.ok, false);
  assert.match(say(res.error), /unvollständig/);
});

// #670: a fresh profile comes with an OpenAI entry without a key. Adding a
// first working model next to it has to save, and the chat has to run on it.
async function seedFirstRun(storage) {
  await storage.updateLLMConfig(async (config) => {
    config.providers = {};
    config.presets = [{ id: 'default', providerId: 'openai', model: 'gpt-4o-mini', menuVisible: true }];
    config.activePresetId = 'default';
    config.defaultPresetId = 'default';
    config.activeProvider = 'openai';
    return config;
  });
}

test('first run: a stored entry without a key does not block adding a working one (#670)', async (t) => {
  const { ipcMain, storage } = await setupHandlers(t);
  await seedFirstRun(storage);

  const res = await ipcMain.invoke(REQ.SETTINGS_COMMIT_SETTINGS, {
    presets: [
      { id: 'default', providerId: 'openai', model: 'gpt-4o-mini', menuVisible: true },
      { id: 'local', providerId: 'ollama', model: 'llama3', menuVisible: true },
    ],
    activePresetId: 'default',
  });
  assert.deepEqual(res, { ok: true });

  const config = await storage.readLLMConfig();
  assert.deepEqual(config.presets.map((p) => p.id), ['default', 'local'], 'the default entry stays');
  assert.equal(config.activePresetId, 'local', 'the usable entry becomes the active one');
  assert.equal(config.defaultPresetId, 'local');
  assert.equal(config.activeProvider, 'ollama');
});

test('first run: an untouched entry without a key saves on its own and stays active (#670)', async (t) => {
  const { ipcMain, storage } = await setupHandlers(t);
  await seedFirstRun(storage);

  const res = await ipcMain.invoke(REQ.SETTINGS_COMMIT_SETTINGS, {
    presets: [{ id: 'default', providerId: 'openai', model: 'gpt-4o', menuVisible: true }],
    activePresetId: 'default',
    uiPrefs: { baseSystemPrompt: 'Be brief.' },
  });
  assert.deepEqual(res, { ok: true });
  const config = await storage.readLLMConfig();
  assert.equal(config.activePresetId, 'default');
  assert.equal(config.presets[0].model, 'gpt-4o');
  assert.equal((await storage.readUIPrefs()).baseSystemPrompt, 'Be brief.');
});

test('an entry that was complete still may not lose its access (#670)', async (t) => {
  const { ipcMain, storage } = await setupHandlers(t);
  await seedTwoPresets(storage);

  const res = await ipcMain.invoke(REQ.SETTINGS_COMMIT_SETTINGS, {
    presets: [
      { id: 'p1', providerId: 'openai', model: 'gpt-4o', menuVisible: true },
      { id: 'local', providerId: 'ollama', model: 'llama3', menuVisible: true },
    ],
    activePresetId: 'p1',
    providerPatches: { openai: { removeApiKey: true } },
  });
  assert.equal(res.ok, false);
  assert.match(say(res.error), /unvollständig/);
  const config = await storage.readLLMConfig();
  assert.ok(config.providers.openai.apiKeyEnc, 'the key stays');
  assert.equal(config.activePresetId, 'p1');
});

test('an unreadable stored key does not block the save; the chat moves to a usable entry (#670)', async (t) => {
  const { ipcMain, storage } = await setupHandlers(t);
  await seedUnreadableOpenAiKey(storage);

  const res = await ipcMain.invoke(REQ.SETTINGS_COMMIT_SETTINGS, {
    presets: [
      { id: 'p1', providerId: 'openai', model: 'gpt-4o', menuVisible: true },
      { id: 'local', providerId: 'ollama', model: 'llama3', menuVisible: true },
    ],
    activePresetId: 'p1',
  });
  assert.deepEqual(res, { ok: true });
  const config = await storage.readLLMConfig();
  assert.equal(config.activePresetId, 'local');
  assert.ok(config.providers.openai.apiKeyEnc, 'the unreadable key is kept, not thrown away');
});

/** The history without the times of opening (#1680), which must be there and are never the same. */
function withoutTimes(answer) {
  return {
    ...answer,
    entries: answer.entries.map(({ openedAt, ...entry }) => {
      assert.ok(Number.isFinite(Date.parse(openedAt)), `${entry.path} has the time it was opened`);
      return entry;
    }),
  };
}

test('removeFolderFromHistory drops one entry and returns the remaining list', async (t) => {
  const { ipcMain, workspaceActivation } = await setupHandlers(t);
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'snotra-ws-'));
  t.after(() => removeTempDir(base));
  const a = path.join(base, 'a');
  const b = path.join(base, 'b');
  await fs.mkdir(a);
  await fs.mkdir(b);
  await workspaceActivation.activateChosenFolder(a);
  await workspaceActivation.activateChosenFolder(b);
  assert.deepEqual(withoutTimes(await ipcMain.invoke(REQ.SETTINGS_GET_FOLDER_HISTORY)), { paths: [b, a], entries: [{ path: b, missing: false }, { path: a, missing: false }] });

  assert.deepEqual(withoutTimes(await ipcMain.invoke(REQ.SETTINGS_REMOVE_FOLDER_FROM_HISTORY, a)), { ok: true, paths: [b], entries: [{ path: b, missing: false }] });
  assert.deepEqual(withoutTimes(await ipcMain.invoke(REQ.SETTINGS_GET_FOLDER_HISTORY)), { paths: [b], entries: [{ path: b, missing: false }] });

  // Unbekannter Eintrag: ok=false, Liste unverändert.
  assert.deepEqual(withoutTimes(await ipcMain.invoke(REQ.SETTINGS_REMOVE_FOLDER_FROM_HISTORY, a)), { ok: false, paths: [b], entries: [{ path: b, missing: false }] });

  // Der aktuell geöffnete Ordner darf aus dem Verlauf, bleibt aber last folder.
  assert.deepEqual(withoutTimes(await ipcMain.invoke(REQ.SETTINGS_REMOVE_FOLDER_FROM_HISTORY, b)), { ok: true, paths: [], entries: [] });
  assert.deepEqual(await ipcMain.invoke(REQ.SETTINGS_GET_LAST_FOLDER), { folderPath: b });
});

test('a folder that has gone stays in the history, marked as missing (#1579)', async (t) => {
  const { ipcMain, workspaceActivation } = await setupHandlers(t);
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'snotra-ws-'));
  t.after(() => removeTempDir(base));
  const a = path.join(base, 'a');
  const b = path.join(base, 'b');
  await fs.mkdir(a);
  await fs.mkdir(b);
  await workspaceActivation.activateChosenFolder(a);
  await workspaceActivation.activateChosenFolder(b);
  await removeTempDir(a);

  const expected = { paths: [b], entries: [{ path: b, missing: false }, { path: a, missing: true }] };
  assert.deepEqual(withoutTimes(await ipcMain.invoke(REQ.SETTINGS_GET_FOLDER_HISTORY)), expected);
  // Read twice: the first read does not drop it either.
  assert.deepEqual(withoutTimes(await ipcMain.invoke(REQ.SETTINGS_GET_FOLDER_HISTORY)), expected);

  // A gone folder cannot be activated, but it can be removed.
  assert.equal((await ipcMain.invoke(REQ.SETTINGS_ACTIVATE_FOLDER, a)).ok, false);
  assert.deepEqual(withoutTimes(await ipcMain.invoke(REQ.SETTINGS_REMOVE_FOLDER_FROM_HISTORY, a)), {
    ok: true,
    paths: [b],
    entries: [{ path: b, missing: false }],
  });

  // Back on the disk, it is a folder of the history like any other.
  await fs.mkdir(a);
  await workspaceActivation.activateChosenFolder(a);
  assert.deepEqual((withoutTimes(await ipcMain.invoke(REQ.SETTINGS_GET_FOLDER_HISTORY))).paths, [a, b]);
});

test('getSkillCatalog reicht die gespeicherte Auswahl an den Skill-Service durch', async (t) => {
  const calls = [];
  const { ipcMain, workspaceActivation } = await setupHandlers(t, {
    skillCatalog: {
      listCatalog: async (options) => {
        calls.push(options);
        return { skills: [{ name: 'snotra-capabilities', source: 'system', status: 'active' }] };
      },
      reload: () => calls.push('reload'),
    },
  });

  const ws = await fs.mkdtemp(path.join(os.tmpdir(), 'snotra-skills-'));
  t.after(() => removeTempDir(ws));
  await workspaceActivation.activateChosenFolder(ws);

  // Auch ein mitgeschickter Pfad aendert nichts: es zaehlt der aktive Root.
  const result = await ipcMain.invoke(REQ.SETTINGS_GET_SKILL_CATALOG, '/tmp/fremd');
  assert.equal(result.skills[0].name, 'snotra-capabilities');
  assert.deepEqual(calls, [{ workspaceRoot: ws, activeSkills: null, activeWorkspaceSkills: null, locale: 'en' }]);

  await ipcMain.invoke(REQ.SETTINGS_SET_UI_PREFS, { activeSkills: ['snotra-capabilities'] });
  await ipcMain.invoke(REQ.SETTINGS_GET_SKILL_CATALOG);
  assert.deepEqual(calls[1], { workspaceRoot: ws, activeSkills: ['snotra-capabilities'], activeWorkspaceSkills: null, locale: 'en' });
});

test('reloadSkills verwirft den Cache und liefert den frischen Katalog', async (t) => {
  const calls = [];
  const { ipcMain } = await setupHandlers(t, {
    skillCatalog: {
      listCatalog: async () => ({ skills: [] }),
      reload: () => calls.push('reload'),
    },
  });

  assert.deepEqual(await ipcMain.invoke(REQ.SETTINGS_RELOAD_SKILLS, null), { skills: [] });
  assert.deepEqual(calls, ['reload']);
});

test('a ticked workspace skill is stored for the open folder, never in the global list (#576)', async (t) => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'snotra-skill-bind-'));
  t.after(() => removeTempDir(base));
  const home = path.join(base, 'home');
  const ws = path.join(base, 'ws');
  const writeSkill = async (dir, name) => {
    await fs.mkdir(path.join(dir, name), { recursive: true });
    await fs.writeFile(path.join(dir, name, 'SKILL.md'), `---\nname: ${name}\ndescription: d\n---\nbody\n`);
  };
  await writeSkill(path.join(home, '.snotra', 'skills'), 'notes');
  await writeSkill(path.join(ws, '.agents', 'skills'), 'local');
  const skillCatalog = createSkillsService({ fs, path, os: { homedir: () => home } });
  const { ipcMain, uiPrefsStore, workspaceActivation } = await setupHandlers(t, { skillCatalog });
  await workspaceActivation.activateChosenFolder(ws);

  await ipcMain.invoke(REQ.SETTINGS_SET_UI_PREFS, { activeSkills: ['notes', 'local'] });

  const prefs = await uiPrefsStore.readUIPrefs();
  assert.deepEqual(prefs.activeSkills, ['notes']);
  assert.deepEqual(prefs.activeWorkspaceSkills, { [path.resolve(ws)]: ['local'] });
  const { skills } = await ipcMain.invoke(REQ.SETTINGS_GET_SKILL_CATALOG);
  assert.deepEqual(skills.map((skill) => [skill.name, skill.status]), [['local', 'active'], ['notes', 'active']]);
});

test('ohne Skill-Service liefern beide Kanäle eine leere Liste', async (t) => {
  const { ipcMain } = await setupHandlers(t);
  assert.deepEqual(await ipcMain.invoke(REQ.SETTINGS_GET_SKILL_CATALOG, null), { skills: [] });
  assert.deepEqual(await ipcMain.invoke(REQ.SETTINGS_RELOAD_SKILLS, null), { skills: [] });
});

test('activeSkills überleben den Weg durch setUIPrefs', async (t) => {
  const { ipcMain } = await setupHandlers(t);
  const saved = await ipcMain.invoke(REQ.SETTINGS_SET_UI_PREFS, { activeSkills: ['a', 'a', 'b'] });
  assert.deepEqual(saved.activeSkills, ['a', 'b']);
  const reread = await ipcMain.invoke(REQ.SETTINGS_GET_UI_PREFS);
  assert.deepEqual(reread.activeSkills, ['a', 'b']);
});

test('activateFolder nimmt nur bekannte Ordner an (#68)', async (t) => {
  const { ipcMain, workspaceActivation, getActiveWorkspaceRoot } = await setupHandlers(t);
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'snotra-activate-'));
  t.after(() => removeTempDir(base));
  const known = path.join(base, 'known');
  const fremd = path.join(base, 'fremd');
  await fs.mkdir(known);
  await fs.mkdir(fremd);

  // Nur der Dialogweg darf einen neuen Ordner in den Verlauf bringen.
  await workspaceActivation.activateChosenFolder(known);
  assert.equal(getActiveWorkspaceRoot(), known);

  // Ein anderer Ordner nach dem Wechsel: der Root bleibt stehen.
  for (const evil of [fremd, os.homedir(), path.parse(base).root, '', null, path.join(known, '..')]) {
    const res = await ipcMain.invoke(REQ.SETTINGS_ACTIVATE_FOLDER, evil);
    assert.equal(res.ok, false, `${evil} darf nicht aktivierbar sein`);
    assert.equal(getActiveWorkspaceRoot(), known);
  }

  // Der bekannte Ordner laesst sich erneut aktivieren.
  const ok = await ipcMain.invoke(REQ.SETTINGS_ACTIVATE_FOLDER, known);
  assert.equal(ok.ok, true);
  assert.equal(ok.folderPath, known);
  assert.equal(getActiveWorkspaceRoot(), known);
});

test('activateFolder akzeptiert den letzten Ordner auch ohne Verlaufseintrag (#68)', async (t) => {
  const { ipcMain, workspaceActivation, getActiveWorkspaceRoot } = await setupHandlers(t);
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'snotra-last-'));
  t.after(() => removeTempDir(dir));

  await workspaceActivation.activateChosenFolder(dir);
  assert.deepEqual(await ipcMain.invoke(REQ.SETTINGS_REMOVE_FOLDER_FROM_HISTORY, dir), {
    ok: true,
    paths: [],
    entries: [],
  });

  const res = await ipcMain.invoke(REQ.SETTINGS_ACTIVATE_FOLDER, dir);
  assert.equal(res.ok, true);
  assert.equal(getActiveWorkspaceRoot(), dir);
});

test('activateFolder lehnt einen geloeschten Ordner ab (#68)', async (t) => {
  const { ipcMain, workspaceActivation } = await setupHandlers(t);
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'snotra-gone-'));
  t.after(() => removeTempDir(base));
  const gone = path.join(base, 'gone');
  await fs.mkdir(gone);
  await workspaceActivation.activateChosenFolder(gone);
  await removeDir(gone);

  const res = await ipcMain.invoke(REQ.SETTINGS_ACTIVATE_FOLDER, gone);
  assert.equal(res.ok, false);
});

test('activateChosenFolder lehnt eine Datei ab (#68)', async (t) => {
  const { workspaceActivation, getActiveWorkspaceRoot } = await setupHandlers(t);
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'snotra-file-'));
  t.after(() => removeTempDir(base));
  const file = path.join(base, 'notes.md');
  await fs.writeFile(file, 'hallo', 'utf8');

  assert.equal(await workspaceActivation.activateChosenFolder(file), null);
  assert.equal(getActiveWorkspaceRoot(), null);
});

// Issue #80: exercise failures at the atomic file replacement boundary.
for (const failure of ['ui', 'llm', 'rollback']) {
  test(`commitSettings handles ${failure} write failure without hiding partial saves`, async (t) => {
    let enabled = false;
    let llmWrites = 0;
    const storageFs = {
      ...fs,
      async rename(from, to) {
        if (enabled) {
          if (path.basename(to) === 'llm-config.json') {
            llmWrites += 1;
            if (failure === 'llm' || (failure === 'rollback' && llmWrites === 2)) {
              throw new Error('EACCES: private path must not reach the renderer');
            }
          }
          if (path.basename(to) === 'ui-preferences.json') {
            throw new Error('EACCES: private path must not reach the renderer');
          }
        }
        return fs.rename(from, to);
      },
    };
    const { ipcMain, storage } = await setupHandlers(t, { storageFs });
    const original = await storage.updateLLMConfig(async (config) => {
      config.providers = { openai: { apiKeyEnc: Buffer.from('enc:old-key').toString('base64') } };
      return config;
    });
    const originalUi = await storage.updateUIPrefs(async (prefs) => ({ ...prefs, appLocale: 'de' }));
    enabled = true;
    const res = await ipcMain.invoke(REQ.SETTINGS_COMMIT_SETTINGS, {
      presets: [{ id: 'new', providerId: 'ollama', model: 'mistral' }],
      providerPatches: { ollama: { baseUrl: 'http://new:11434' } },
      uiPrefs: { appLocale: 'en' },
    });
    assert.equal(res.ok, false);
    assert.doesNotMatch(say(res.error), /private path/);
    assert.deepEqual(await storage.readUIPrefs(), originalUi);
    if (failure === 'rollback') {
      assert.match(say(res.error), /bereits gespeichert.*Rücknahme ist fehlgeschlagen/);
      assert.equal((await storage.readLLMConfig()).presets[0].id, 'new');
    } else {
      assert.deepEqual(await storage.readLLMConfig(), original);
      assert.match(say(res.error), failure === 'ui' ? /zurückgenommen/ : /UI-Einstellungen wurden nicht geändert/);
    }
  });
}

test('commitSettings rollback preserves a newer concurrent LLM update', async (t) => {
  const { ipcMain, storage, uiPrefsStore } = await setupHandlers(t);
  await storage.readLLMConfig();
  uiPrefsStore.updateUIPrefs = async () => {
    await storage.updateLLMConfig(async (config) => ({ ...config, activePresetId: 'newer-selection' }));
    throw new Error('UI write failed');
  };
  const res = await ipcMain.invoke(REQ.SETTINGS_COMMIT_SETTINGS, {
    presets: [{ id: 'new', providerId: 'ollama', model: 'mistral' }],
    uiPrefs: { appLocale: 'en' },
  });
  assert.equal(res.ok, false);
  assert.match(say(res.error), /zwischenzeitlicher Änderungen/);
  assert.equal((await storage.readLLMConfig()).activePresetId, 'newer-selection');
});

test('cancelModelListing forwards cancellation through IPC and adapter to the provider', async (t) => {
  let notifyStarted;
  const started = new Promise((resolve) => { notifyStarted = resolve; });
  const { ipcMain } = await setupHandlers(t, {
    listModelsImpl: async ({ signal }) => {
      notifyStarted(signal);
      return new Promise((resolve) => signal.addEventListener('abort', () => resolve({ error: 'Anfrage abgebrochen.' }), { once: true }));
    },
  });
  const pending = ipcMain.invoke(REQ.SETTINGS_LIST_MODELS, { providerId: 'ollama' });
  const signal = await started;
  await ipcMain.invoke(REQ.SETTINGS_CANCEL_MODELS);
  assert.equal(signal.aborted, true);
  assert.deepEqual(await pending, { error: 'Anfrage abgebrochen.' });
});

// --- Provider „OpenAI-kompatibel" (Issue #193) ----------------------------

test('mergeProviderPatchIntoConfigImpl speichert die neuen Felder', async () => {
  const config = { providers: {} };
  const res = await mergeProviderPatchIntoConfigImpl(makeDeps(), config, 'openai-compatible', {
    baseUrl: 'http://localhost:1234/v1',
    displayName: '  LM Studio  ',
    apiStyle: 'full',
    extraHeaders: 'X-Tenant: acme',
    supportsImages: true,
    sendTools: false,
    insecureTls: true,
  });

  assert.equal(res.ok, true);
  assert.deepEqual(config.providers['openai-compatible'], {
    baseUrl: 'http://localhost:1234/v1',
    displayName: 'LM Studio',
    apiStyle: 'full',
    // Zusatz-Header liegen verschluesselt, nie im Klartext.
    extraHeadersEnc: Buffer.from('enc:X-Tenant: acme', 'utf8').toString('base64'),
    supportsImages: true,
    sendTools: false,
    insecureTls: true,
  });
});

test('ein leerer Anzeigename loescht ihn wieder', async () => {
  const config = { providers: { 'openai-compatible': { displayName: 'Alt', baseUrl: 'x' } } };
  await mergeProviderPatchIntoConfigImpl(makeDeps(), config, 'openai-compatible', { displayName: '   ' });
  assert.equal('displayName' in config.providers['openai-compatible'], false);
  assert.equal(config.providers['openai-compatible'].baseUrl, 'x');
});

test('removeExtraHeaders loescht die gespeicherten Header', async () => {
  const config = { providers: { 'openai-compatible': { extraHeadersEnc: 'abc', baseUrl: 'x' } } };
  await mergeProviderPatchIntoConfigImpl(makeDeps(), config, 'openai-compatible', {
    removeExtraHeaders: true,
  });
  assert.equal(config.providers['openai-compatible'].extraHeadersEnc, undefined);
});

test('ohne verschluesselten Speicher werden keine Zusatz-Header abgelegt', async () => {
  const config = { providers: {} };
  const res = await mergeProviderPatchIntoConfigImpl(makeDeps(false), config, 'openai-compatible', {
    extraHeaders: 'X-Tenant: acme',
  });
  assert.equal(res.ok, false);
  assert.match(say(res.error), /Verschlüsselter Speicher/);
});

test('ein unbekannter API-Stil wird nicht uebernommen', async () => {
  const config = { providers: { 'openai-compatible': { apiStyle: 'chat' } } };
  await mergeProviderPatchIntoConfigImpl(makeDeps(), config, 'openai-compatible', { apiStyle: 'azure' });
  assert.equal(config.providers['openai-compatible'].apiStyle, 'chat');
});

test('die neuen Felder gehen an einem Anbieter vorbei, der sie nicht kennt', async () => {
  const config = { providers: {} };
  await mergeProviderPatchIntoConfigImpl(makeDeps(), config, 'ollama', {
    baseUrl: 'http://127.0.0.1:11434',
    displayName: 'Nicht speichern',
    apiStyle: 'full',
    extraHeaders: 'X-Tenant: acme',
    supportsImages: true,
    sendTools: false,
  });
  assert.deepEqual(config.providers.ollama, { baseUrl: 'http://127.0.0.1:11434' });
});

/**
 * Der zuletzt ausdruecklich gewaehlte Eintrag ist der Standard fuer neue Chats
 * (Issue #211) — das Herstellen eines alten Chats aendert ihn nicht.
 */
test('eine ausdrueckliche Wahl setzt den Standard fuer neue Chats mit', async (t) => {
  const remembered = [];
  const { ipcMain, llmConfigStore } = await setupHandlers(t, {
    chatSessionSettings: { rememberPreset: async (id) => remembered.push(id) },
  });
  await seedTwoPresets(llmConfigStore);

  const res = await ipcMain.invoke(REQ.SETTINGS_SET_ACTIVE_PRESET, 'p2');
  assert.equal(res.ok, true);

  const config = await llmConfigStore.readLLMConfig();
  assert.equal(config.activePresetId, 'p2');
  assert.equal(config.defaultPresetId, 'p2');
  // Und der laufende Chat merkt sich denselben Eintrag.
  assert.deepEqual(remembered, ['p2']);
});

test('das Herstellen eines Chats laesst den Standard stehen', async (t) => {
  const { ipcMain, llmConfigStore, providerCatalog, safeStorage } = await setupHandlers(t);
  await seedTwoPresets(llmConfigStore);
  await ipcMain.invoke(REQ.SETTINGS_SET_ACTIVE_PRESET, 'p2');

  const res = await applyActivePreset({ llmConfigStore, providerCatalog, safeStorage }, 'p1');
  assert.equal(res.ok, true);

  const config = await llmConfigStore.readLLMConfig();
  assert.equal(config.activePresetId, 'p1');
  assert.equal(config.defaultPresetId, 'p2');
});

test('isPresetUsable erkennt geloeschte und unvollstaendige Eintraege', async (t) => {
  const { llmConfigStore, providerCatalog, safeStorage } = await setupHandlers(t);
  await seedTwoPresets(llmConfigStore);
  const deps = { llmConfigStore, providerCatalog, safeStorage };

  assert.equal(await isPresetUsable(deps, 'p1'), true);
  assert.equal(await isPresetUsable(deps, 'gibt-es-nicht'), false);
  assert.equal(await isPresetUsable(deps, ''), false);
});

// The reasoning level of the chat on screen (#725).
async function seedReasoningPresets(llmConfigStore, activePresetId = 'p5') {
  await llmConfigStore.updateLLMConfig(async (config) => {
    config.providers = { openai: { apiKeyEnc: Buffer.from('enc:sk-test', 'utf8').toString('base64') } };
    config.presets = [
      { id: 'p5', providerId: 'openai', model: 'gpt-5-mini', reasoningEffort: 'low', menuVisible: true },
      { id: 'p4', providerId: 'openai', model: 'gpt-4o-mini', menuVisible: true },
    ];
    config.activePresetId = activePresetId;
    config.defaultPresetId = activePresetId;
    config.activeProvider = 'openai';
    return config;
  });
}

function fakeLevelSettings(own = null) {
  const kept = [];
  return {
    kept,
    rememberPreset: async () => {},
    reasoningEffortFor: async () => own,
    rememberReasoningEffort: async (level) => {
      kept.push(level);
      return true;
    },
  };
}

test('setReasoningEffort keeps a level the model takes and refuses any other (#725)', async (t) => {
  const chatSessionSettings = fakeLevelSettings();
  const { ipcMain, llmConfigStore } = await setupHandlers(t, { chatSessionSettings });
  await seedReasoningPresets(llmConfigStore);

  assert.equal((await ipcMain.invoke(REQ.SETTINGS_SET_REASONING_EFFORT, 'xhigh')).ok, true);
  for (const bad of ['HIGH', 'ultra', '', null, 7]) {
    const res = await ipcMain.invoke(REQ.SETTINGS_SET_REASONING_EFFORT, bad);
    assert.equal(res.ok, false, String(bad));
    assert.equal(res.error.key, 'settings.error.reasoningLevel');
  }
  assert.deepEqual(chatSessionSettings.kept, ['xhigh']);
});

test('setReasoningEffort refuses a level for a model that takes none (#725)', async (t) => {
  const chatSessionSettings = fakeLevelSettings();
  const { ipcMain, llmConfigStore } = await setupHandlers(t, { chatSessionSettings });
  await seedReasoningPresets(llmConfigStore, 'p4');

  const res = await ipcMain.invoke(REQ.SETTINGS_SET_REASONING_EFFORT, 'high');
  assert.equal(res.ok, false);
  assert.deepEqual(chatSessionSettings.kept, []);
});

test('setReasoningEffort says so when no chat is on screen (#725)', async (t) => {
  const chatSessionSettings = { ...fakeLevelSettings(), rememberReasoningEffort: async () => false };
  const { ipcMain, llmConfigStore } = await setupHandlers(t, { chatSessionSettings });
  await seedReasoningPresets(llmConfigStore);

  const res = await ipcMain.invoke(REQ.SETTINGS_SET_REASONING_EFFORT, 'high');
  assert.equal(res.ok, false);
  assert.equal(res.error.key, 'settings.error.reasoningNoChat');
});

test('the LLM state carries the chat\'s level and the levels its model takes (#725)', async (t) => {
  const own = await setupHandlers(t, { chatSessionSettings: fakeLevelSettings('high') });
  await seedReasoningPresets(own.llmConfigStore);
  const state = await own.ipcMain.invoke(REQ.SETTINGS_GET_LLM_STATE);
  assert.deepEqual(state.reasoning, {
    level: 'high',
    levels: ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'],
    defaultLevel: 'medium',
  });
});

test('without a level of its own the chat shows the default; an older model shows none (#726)', async (t) => {
  const fallback = await setupHandlers(t, { chatSessionSettings: fakeLevelSettings(null) });
  await seedReasoningPresets(fallback.llmConfigStore);
  // The entry's leftover `low` counts for nothing since #726.
  assert.equal((await fallback.ipcMain.invoke(REQ.SETTINGS_GET_LLM_STATE)).reasoning.level, 'medium');

  await seedReasoningPresets(fallback.llmConfigStore, 'p4');
  assert.deepEqual((await fallback.ipcMain.invoke(REQ.SETTINGS_GET_LLM_STATE)).reasoning, {
    level: null,
    levels: [],
    defaultLevel: null,
  });
});

// --- Execution tools switched on only with a person at the machine (#1104) ---

test('switching shell_execute on asks in a native dialog; cancel is the default (#1104)', async (t) => {
  const { ipcMain, storage, prompts } = await setupHandlers(t);
  await ipcMain.invoke(REQ.SETTINGS_SET_UI_PREFS, { appLocale: 'en' });

  const prefs = await ipcMain.invoke(REQ.SETTINGS_SET_UI_PREFS, { shellExecutionEnabled: true });
  assert.equal(prefs.shellExecutionEnabled, true);
  assert.equal(prefs.notConfirmed, undefined);
  assert.equal((await storage.readUIPrefs()).shellExecutionEnabled, true);

  assert.equal(prompts.length, 1);
  assert.equal(prompts[0].message, 'Switch on shell_execute?');
  assert.deepEqual(prompts[0].buttons, ['Switch on', 'Cancel']);
  assert.equal(prompts[0].defaultId, 1);
  assert.equal(prompts[0].cancelId, 1);
  assert.match(prompts[0].detail, /runs in the sandbox/);
  assert.match(prompts[0].detail, /Settings › All workspaces › Autonomy/);
});

test('cancelled, the switch stays off and the answer names it as not confirmed (#1104)', async (t) => {
  const { ipcMain, storage } = await setupHandlers(t, { dialogResponse: 1 });
  const prefs = await ipcMain.invoke(REQ.SETTINGS_SET_UI_PREFS, { pythonExecutionEnabled: true });
  assert.equal(prefs.pythonExecutionEnabled, false);
  assert.deepEqual(prefs.notConfirmed, ['pythonExecutionEnabled']);
  assert.equal((await storage.readUIPrefs()).pythonExecutionEnabled, false);
});

test('a declined switch does not hold up the rest of the same write (#1104)', async (t) => {
  const { ipcMain, storage } = await setupHandlers(t, { dialogResponse: 1 });
  await ipcMain.invoke(REQ.SETTINGS_SET_UI_PREFS, { shellExecutionEnabled: true, markdownZoom: 1.25 });
  const stored = await storage.readUIPrefs();
  assert.equal(stored.shellExecutionEnabled, false);
  assert.equal(stored.markdownZoom, 1.25);
});

test('without a person at the machine nothing is switched on (#1104)', async (t) => {
  const { ipcMain, storage } = await setupHandlers(t, { dialogResponse: null });
  const prefs = await ipcMain.invoke(REQ.SETTINGS_SET_UI_PREFS, { shellExecutionEnabled: true, pythonExecutionEnabled: true });
  assert.deepEqual(prefs.notConfirmed, ['shellExecutionEnabled', 'pythonExecutionEnabled']);
  const stored = await storage.readUIPrefs();
  assert.equal(stored.shellExecutionEnabled, false);
  assert.equal(stored.pythonExecutionEnabled, false);
});

test('commitSettings asks for an execution tool in its preferences as well (#1104)', async (t) => {
  const { ipcMain, storage, llmConfigStore, prompts } = await setupHandlers(t, { dialogResponse: 1 });
  await seedTwoPresets(llmConfigStore);
  await ipcMain.invoke(REQ.SETTINGS_COMMIT_SETTINGS, {
    presets: [{ id: 'p1', providerId: 'openai', model: 'gpt-4o' }],
    activePresetId: 'p1',
    uiPrefs: { baseSystemPrompt: 'Sei knapp.', shellExecutionEnabled: true },
  });
  assert.equal(prompts.length, 1);
  const stored = await storage.readUIPrefs();
  assert.equal(stored.baseSystemPrompt, 'Sei knapp.');
  assert.equal(stored.shellExecutionEnabled, false);
});

test('switching off, or on when already on, asks nothing (#1104)', async (t) => {
  const { ipcMain, storage, prompts } = await setupHandlers(t);
  await ipcMain.invoke(REQ.SETTINGS_SET_UI_PREFS, { shellExecutionEnabled: true });
  await ipcMain.invoke(REQ.SETTINGS_SET_UI_PREFS, { shellExecutionEnabled: true });
  await ipcMain.invoke(REQ.SETTINGS_SET_UI_PREFS, { shellExecutionEnabled: false });
  assert.equal(prompts.length, 1);
  assert.equal((await storage.readUIPrefs()).shellExecutionEnabled, false);
});

test('on Windows the prompt says there is no sandbox, in the language of the interface (#1104)', async (t) => {
  const { ipcMain, prompts } = await setupHandlers(t, { platform: 'win32', dialogResponse: 1 });
  await ipcMain.invoke(REQ.SETTINGS_SET_UI_PREFS, { appLocale: 'de' });
  await ipcMain.invoke(REQ.SETTINGS_SET_UI_PREFS, { pythonExecutionEnabled: true });
  assert.equal(prompts[0].message, 'run_python einschalten?');
  assert.match(prompts[0].detail, /keine Sandbox/);
  assert.match(prompts[0].detail, /Einstellungen › Alle Arbeitsräume › Autonomie/);
  assert.deepEqual(prompts[0].buttons, ['Einschalten', 'Abbrechen']);
});

test('the preferences store switches no execution tool on without a receipt (#1104)', async (t) => {
  const { storage } = await setupHandlers(t);
  const written = await storage.updateUIPrefs((prefs) => ({ ...prefs, shellExecutionEnabled: true, pythonExecutionEnabled: true }));
  assert.equal(written.shellExecutionEnabled, false);
  assert.equal(written.pythonExecutionEnabled, false);
  const forged = await storage.updateUIPrefs(
    (prefs) => ({ ...prefs, shellExecutionEnabled: true }),
    { confirmations: { shellExecutionEnabled: {} } }
  );
  assert.equal(forged.shellExecutionEnabled, false);
});
