const test = require('node:test');
const assert = require('node:assert/strict');
const providers = require('../src/main/providers');
const {
  createProviderRuntimeAdapter,
  createProviderCatalogAdapter,
} = require('../src/main/adapters/provider-catalog-adapter');
const { createSettingsPresentationService } = require('../src/main/services/settings-presentation-service');
const { isMessage } = require('../src/shared/contracts/message');

const providerCatalog = createProviderCatalogAdapter(createProviderRuntimeAdapter(providers));

const presentation = createSettingsPresentationService({
  providerCatalog,
  defaultProviderId: 'openai',
});

test('every registered provider exposes presentation metadata', () => {
  for (const id of providers.PROVIDER_ORDER) {
    const p = providers.getProvider(id);
    assert.ok(p.presentation, `${id} must define presentation`);
    if (p.fields?.apiKey) {
      // A proper placeholder ("sk-…") or a catalogue message (#310).
      const placeholder = p.presentation.apiKeyPlaceholder;
      assert.ok(typeof placeholder === 'string' || isMessage(placeholder), `${id}: apiKeyPlaceholder`);
    }
    if (p.fields?.baseUrl) {
      assert.equal(typeof p.presentation.baseUrlPlaceholder, 'string');
      assert.equal(p.presentation.connectionDetail, true);
    }
  }
});

test('buildLlmStateDto returns normalized preset and provider views', () => {
  const dto = presentation.buildLlmStateDto({
    config: {
      activeProvider: 'openai',
      activePresetId: 'p1',
      presets: [
        {
          id: 'p1',
          providerId: 'openai',
          model: 'gpt-5-mini',
          reasoningEffort: 'medium',
          menuVisible: true,
        },
        {
          id: 'p2',
          providerId: 'ollama',
          model: 'llama3.2',
          menuVisible: true,
        },
      ],
      providers: {
        openai: { apiKeyEnc: 'abc', model: 'gpt-5-mini' },
        ollama: { baseUrl: 'http://127.0.0.1:11434' },
      },
    },
    chatTarget: {
      providerId: 'openai',
      model: 'gpt-5-mini',
      reasoningEffort: 'medium',
    },
    locale: 'de',
  });

  // Encrypted storage reaches the window through the platform register only (#1156).
  assert.equal('encryptionAvailable' in dto, false);
  assert.equal(dto.activePresetId, 'p1');
  assert.equal(dto.presets.length, 2);

  const openaiPreset = dto.presets.find((p) => p.id === 'p1');
  // The entry carries no level since #726; the chat does.
  assert.equal(openaiPreset.label, 'OpenAI · gpt-5-mini');
  // The chat names the entry by its model; the name tells twins apart (#727).
  assert.equal(openaiPreset.entryName, 'OpenAI');
  assert.equal('optionSuffix' in openaiPreset, false);
  assert.equal(openaiPreset.reasoningEffort, undefined);
  assert.equal(openaiPreset.sublabel, 'https://api.openai.com/v1');
  assert.equal(openaiPreset.sublabelStyle, 'default');
  assert.equal(openaiPreset.configured, true);

  const ollamaPreset = dto.presets.find((p) => p.id === 'p2');
  // Provider ohne Suffix-Feld: Label bleibt unveraendert, kein Zusatz.
  assert.match(ollamaPreset.sublabel, /Server: 127\.0\.0\.1:11434/);
  assert.match(ollamaPreset.sublabel, /TLS geprüft/);

  const openaiProvider = dto.providers.find((p) => p.id === 'openai');
  assert.equal(openaiProvider.form.showApiKey, true);
  assert.equal(openaiProvider.form.apiKeyPlaceholder, 'sk-…');
  // The level left the entry (#726); the summary stays, off/on as a switch (#414).
  assert.deepEqual(openaiProvider.presetFields.map((f) => f.key), ['reasoningSummary']);
  assert.equal(openaiProvider.presetFields[0].control, 'switch');
  assert.equal(openaiProvider.isActiveChatProvider, true);
  assert.equal(openaiProvider.fields, undefined);

  const ollamaProvider = dto.providers.find((p) => p.id === 'ollama');
  assert.equal(ollamaProvider.form.showBaseUrl, true);
  assert.equal(ollamaProvider.connectionDetail, true);
  assert.equal(ollamaProvider.fields, undefined);

  // Der Composer liest die Bild-Faehigkeit aus dieser Sicht (Issue #93).
  assert.equal(openaiProvider.capabilities.images, true);
  assert.equal(ollamaProvider.capabilities.images, true);
  // …and which formats, where a provider takes fewer than all (#91).
  assert.deepEqual(openaiProvider.capabilities, { images: true, reasoningLevels: true });
  assert.deepEqual(dto.providers.find((p) => p.id === 'google').capabilities,
    { images: true, imageMediaTypes: ['image/png', 'image/jpeg', 'image/webp'], reasoningLevels: true });
  // Every entry carries its own capabilities, so the renderer reads instead
  // of deriving them (#996); without a connection of its own, the provider's.
  assert.deepEqual(openaiPreset.capabilities, openaiProvider.capabilities);
  assert.deepEqual(ollamaPreset.capabilities, ollamaProvider.capabilities);
});

test('buildPresetView respects connection draft overrides', () => {
  const providerViewsById = {
    ollama: {
      id: 'ollama',
      name: 'Ollama (lokal)',
      defaultModel: 'llama3.2',
      baseUrl: 'http://127.0.0.1:11434',
      insecureTls: false,
      configured: true,
      connectionDetail: true,
    },
  };
  const view = presentation.buildPresetView(
    { id: 'p1', providerId: 'ollama', model: 'llama3.2', menuVisible: true },
    providerViewsById,
    { ollama: { baseUrl: 'https://draft.local', insecureTls: true } }
  );
  assert.match(view.sublabel, /draft\.local/);
  assert.match(view.sublabel, /TLS insecure/);
});

test('a stored but undecryptable API key marks provider and presets as not configured', () => {
  const build = (apiKeyDecryptable) => presentation.buildLlmStateDto({
    config: {
      version: 3,
      activeProvider: 'openai',
      activePresetId: 'p1',
      presets: [{ id: 'p1', providerId: 'openai', model: 'gpt-4o-mini', menuVisible: true }],
      providers: { openai: { apiKeyEnc: 'abc', model: 'gpt-4o-mini' } },
    },
    chatTarget: { providerId: 'openai', model: 'gpt-4o-mini' },
    apiKeyDecryptable,
  });

  const broken = build({ openai: false });
  const brokenProvider = broken.providers.find((p) => p.id === 'openai');
  assert.equal(brokenProvider.hasKey, true, 'Key ist gespeichert');
  assert.equal(brokenProvider.keyUnreadable, true);
  assert.equal(brokenProvider.configured, false);
  assert.equal(broken.presets.find((p) => p.id === 'p1').configured, false);

  const fine = build({ openai: true });
  const fineProvider = fine.providers.find((p) => p.id === 'openai');
  assert.equal(fineProvider.keyUnreadable, false);
  assert.equal(fineProvider.configured, true);

  const legacyCaller = build(undefined);
  assert.equal(legacyCaller.providers.find((p) => p.id === 'openai').configured, true, 'ohne Map wie bisher');
});

// --- Provider „OpenAI-kompatibel" (Issue #193) ----------------------------

function compatView(entry) {
  const meta = providerCatalog.listProviderMeta().find((m) => m.id === 'openai-compatible');
  return presentation.buildProviderView(meta, entry, { chatProviderId: 'openai' });
}

test('ohne API-Key gilt der generische Anbieter mit Server-URL als konfiguriert', () => {
  const view = compatView({ baseUrl: 'http://localhost:1234/v1' });
  assert.equal(view.configured, true);
  assert.equal(view.hasKey, false);
  assert.equal(view.optionalApiKey, true);
  assert.equal(view.form.apiKeyOptional, true);
});

// --- Verbindung je Eintrag (Issue #202) -----------------------------------

function compatPresetView(connection, { model = 'qwen2.5', apiKeyDecryptable } = {}) {
  const meta = providerCatalog.listProviderMeta().find((m) => m.id === 'openai-compatible');
  const providerView = presentation.buildProviderView(meta, {}, {});
  return presentation.buildPresetView(
    { id: 'p1', providerId: 'openai-compatible', model, menuVisible: true, connection },
    { 'openai-compatible': providerView },
    undefined,
    apiKeyDecryptable
  );
}

test('der Anzeigename der Zeile ersetzt den Anbieternamen in den Beschriftungen', () => {
  const preset = compatPresetView({ displayName: 'LM Studio', baseUrl: 'http://localhost:1234/v1' });
  assert.equal(preset.label, 'LM Studio \u00b7 qwen2.5');
  assert.match(preset.sublabel, /localhost:1234/);
});

test('ohne Anzeigename bleibt es beim eingebauten Namen', () => {
  const preset = compatPresetView({ displayName: '   ', baseUrl: 'http://localhost:1234/v1' });
  assert.equal(preset.label, 'OpenAI-compatible \u00b7 qwen2.5');
});

test('zwei Zeilen fuehren zwei verschiedene Ziele nebeneinander', () => {
  const gateway = compatPresetView(
    { displayName: 'Firmen-Gateway', baseUrl: 'https://gateway.firma.example/v1' },
    { model: 'gpt-4o-mini' }
  );
  const lokal = compatPresetView(
    { displayName: 'LM Studio', baseUrl: 'http://localhost:1234/v1' },
    { model: 'qwen2.5-coder' }
  );
  assert.equal(gateway.label, 'Firmen-Gateway \u00b7 gpt-4o-mini');
  assert.equal(lokal.label, 'LM Studio \u00b7 qwen2.5-coder');
  assert.notEqual(gateway.sublabel, lokal.sublabel);
  assert.match(gateway.sublabel, /gateway\.firma\.example/);
});

test('ein Eintrag mit Server-URL gilt ohne Schluessel als vollstaendig', () => {
  assert.equal(compatPresetView({ baseUrl: 'http://localhost:1234/v1' }).configured, true);
  assert.equal(compatPresetView({ baseUrl: '   ' }).configured, false);
});

test('ein unlesbarer Schluessel macht die Zeile unvollstaendig', () => {
  const preset = compatPresetView(
    { baseUrl: 'http://localhost:1234/v1', apiKeyEnc: 'Y2lwaGVy' },
    { apiKeyDecryptable: { 'preset:p1': false } }
  );
  assert.equal(preset.connection.keyUnreadable, true);
  assert.equal(preset.configured, false);
});

test('die Zeile meldet nur, OB Geheimnisse liegen - nie welche', () => {
  const preset = compatPresetView({
    baseUrl: 'x',
    apiKeyEnc: 'S0VZ',
    extraHeadersEnc: 'Y2lwaGVy',
  });
  assert.equal(preset.connection.hasKey, true);
  assert.equal(preset.connection.hasExtraHeaders, true);
  assert.equal('apiKeyEnc' in preset.connection, false);
  assert.equal('extraHeadersEnc' in preset.connection, false);
  assert.doesNotMatch(JSON.stringify(preset), /Y2lwaGVy|S0VZ/);
});

test('API-Stil und Schalter der Zeile kommen mit ihren Voreinstellungen heraus', () => {
  const fresh = compatPresetView({ baseUrl: 'x' });
  assert.equal(fresh.connection.apiStyle, 'chat');
  assert.equal(fresh.connection.sendTools, true);
  assert.equal(fresh.connection.supportsImages, false);

  const set = compatPresetView({
    baseUrl: 'x', apiStyle: 'full', sendTools: false, supportsImages: true,
  });
  assert.equal(set.connection.apiStyle, 'full');
  assert.equal(set.connection.sendTools, false);
  assert.equal(set.connection.supportsImages, true);
});

test('an entry with a connection of its own carries the capabilities of that connection (#996)', () => {
  const off = compatPresetView({ baseUrl: 'x' });
  assert.equal(off.capabilities.images, false);
  // The composer says it is the user's switch, not Snotra (#995).
  assert.equal(off.capabilities.gaps.images.limitedBy, 'connection');
  const on = compatPresetView({ baseUrl: 'x', supportsImages: true });
  assert.equal(on.capabilities.images, true);
  assert.equal(on.capabilities.gaps.images, undefined);
  // Reasoning levels follow a switch of their own (#1148).
  assert.equal(on.capabilities.reasoningLevels, false);
  assert.equal(on.capabilities.gaps.reasoningLevels.limitedBy, 'connection');
  const reasoning = compatPresetView({ baseUrl: 'x', supportsReasoning: true });
  assert.equal(reasoning.capabilities.reasoningLevels, true);
  assert.equal(reasoning.capabilities.images, false);
  assert.equal(reasoning.connection.supportsReasoning, true);
  assert.equal(off.connection.supportsReasoning, false);
});

test('Eintraege der uebrigen Anbieter tragen keine eigene Verbindung', () => {
  const meta = providerCatalog.listProviderMeta().find((m) => m.id === 'ollama');
  const providerView = presentation.buildProviderView(meta, { baseUrl: 'http://127.0.0.1:11434' }, {});
  const preset = presentation.buildPresetView(
    { id: 'o1', providerId: 'ollama', model: 'llama3.2', menuVisible: true },
    { ollama: providerView }
  );
  assert.equal('connection' in preset, false);
  assert.equal(preset.label, 'Ollama (local) \u00b7 llama3.2');
});

// #310: what a provider definition says reaches the renderer in the stored
// language — names, hints, option labels, templates and the connection line.
test('buildLlmStateDto speaks the stored language', () => {
  const config = {
    activeProvider: 'ollama',
    activePresetId: 'o1',
    presets: [{ id: 'o1', providerId: 'ollama', model: 'llama3.2', menuVisible: true }],
    providers: { ollama: { baseUrl: 'http://127.0.0.1:11434' } },
  };
  const build = (locale) => presentation.buildLlmStateDto({
    config,
    chatTarget: { providerId: 'ollama', model: 'llama3.2' },
    locale,
  });
  const en = build('en');
  const de = build('de');
  const view = (dto, id) => dto.providers.find((p) => p.id === id);

  assert.equal(en.presets[0].label, 'Ollama (local) · llama3.2');
  assert.equal(de.presets[0].label, 'Ollama (lokal) · llama3.2');
  assert.match(en.presets[0].sublabel, /TLS verified/);
  assert.match(de.presets[0].sublabel, /TLS geprüft/);
  assert.equal(view(en, 'ollama').name, 'Ollama (local)');
  assert.equal(view(en, 'mlx-lm'), undefined, 'MLX-LM is a template now, not a provider (#194)');
  assert.equal(view(de, 'openai-compatible').builtInName, 'OpenAI-kompatibel');

  const summaryEn = view(en, 'openai').presetFields.find((f) => f.key === 'reasoningSummary');
  const summaryDe = view(de, 'openai').presetFields.find((f) => f.key === 'reasoningSummary');
  assert.equal(summaryEn.label, 'Summary');
  assert.equal(summaryDe.label, 'Zusammenfassung');
  assert.equal(summaryEn.toggleLabel, 'Show in chat');
  assert.equal(summaryDe.toggleLabel, 'Im Chat zeigen');
  assert.deepEqual(summaryEn.options.map((o) => o.label), ['off', 'auto']);
  assert.deepEqual(summaryDe.options.map((o) => o.label), ['aus', 'auto']);

  const formEn = view(en, 'openai-compatible').form;
  const formDe = view(de, 'openai-compatible').form;
  assert.equal(formEn.apiKeyPlaceholder, 'leave empty if the server needs no key');
  assert.equal(formEn.displayNamePlaceholder, 'OpenAI-compatible');
  assert.deepEqual(formDe.apiStyleOptions.map((o) => o.label), ['Nur Chat Completions', 'Responses, sonst Chat Completions']);
  const customEn = formEn.templates.find((t) => t.id === 'custom');
  const lmStudioDe = formDe.templates.find((t) => t.id === 'lm-studio');
  assert.equal(customEn.label, 'Custom endpoint');
  assert.equal(lmStudioDe.label, 'LM Studio');
  assert.equal(lmStudioDe.hint, 'Lokaler Server von LM Studio, ohne API-Key.');
  // Nothing in the views is left as a descriptor.
  assert.equal(JSON.stringify(en).includes('"key":"provider.'), false);
});


test('das Formular meldet alle acht Felder und die Vorlagen', () => {
  const form = compatView({ baseUrl: 'x' }).form;
  assert.deepEqual(
    {
      showApiKey: form.showApiKey,
      showBaseUrl: form.showBaseUrl,
      showInsecureTls: form.showInsecureTls,
      showDisplayName: form.showDisplayName,
      showApiStyle: form.showApiStyle,
      showExtraHeaders: form.showExtraHeaders,
      showSupportsImages: form.showSupportsImages,
      showSendTools: form.showSendTools,
    },
    {
      showApiKey: true,
      showBaseUrl: true,
      showInsecureTls: true,
      showDisplayName: true,
      showApiStyle: true,
      showExtraHeaders: true,
      showSupportsImages: true,
      showSendTools: true,
    }
  );
  assert.equal(form.allowManualModel, true);
  assert.ok(form.templates.length >= 7);
  assert.ok(form.templates.every((tpl) => tpl.id && tpl.label && ['chat', 'full'].includes(tpl.apiStyle)));
});

test('die bestehenden Anbieter zeigen keines der neuen Felder', () => {
  for (const id of ['openai', 'anthropic', 'google', 'ollama']) {
    const meta = providerCatalog.listProviderMeta().find((m) => m.id === id);
    const view = presentation.buildProviderView(meta, {}, {});
    assert.equal(view.form.showDisplayName, false, id);
    assert.equal(view.form.showApiStyle, false, id);
    assert.equal(view.form.showExtraHeaders, false, id);
    assert.equal(view.form.showSupportsImages, false, id);
    assert.equal(view.form.showSendTools, false, id);
    assert.equal(view.form.allowManualModel, false, id);
    assert.deepEqual(view.form.templates, [], id);
    assert.equal(view.optionalApiKey, false, id);
  }
});

test('an entry with an older OpenAI model shows no level and says it is no longer offered (#724)', () => {
  const dto = presentation.buildLlmStateDto({
    config: {
      activeProvider: 'openai',
      activePresetId: 'old',
      presets: [
        { id: 'old', providerId: 'openai', model: 'gpt-4o-mini', reasoningEffort: 'high', menuVisible: true },
      ],
      providers: { openai: { apiKeyEnc: 'abc' } },
    },
    chatTarget: { providerId: 'openai', model: 'gpt-4o-mini' },
    locale: 'en',
  });

  const preset = dto.presets.find((p) => p.id === 'old');
  assert.equal(preset.label, 'OpenAI · gpt-4o-mini');
  assert.equal(preset.sublabel, 'Older model, no longer offered');
  assert.equal(preset.sublabelStyle, 'default');

  const provider = dto.providers.find((p) => p.id === 'openai');
  assert.equal(typeof provider.form.offeredModels, 'string');
  assert.ok(provider.form.offeredModels.length > 0);
  assert.equal(
    provider.form.offeredModelsHint,
    'Snotra offers GPT-5 and newer. This older model keeps working, without a reasoning level.',
  );
});

// Das Budget des Verlaufs reist im selben Zustand wie das Reasoning-Level
// (#1555). Ohne diese Zeilen kam es in den Tests nie bis in den Renderer: die
// Flaeche bekam es im Test von Hand, die App gar nicht.
test('buildLlmStateDto carries the chat history budget (#1555)', () => {
  const base = { config: { activeProvider: 'openai', presets: [] }, chatTarget: { providerId: 'openai' } };

  const withBudget = presentation.buildLlmStateDto({
    ...base,
    historyBudget: { chars: 500_000, prefChars: 300_000, steps: [40_000, 200_000, 500_000, 2_000_000] },
  });
  assert.deepEqual(withBudget.historyBudget, {
    chars: 500_000,
    prefChars: 300_000,
    steps: [40_000, 200_000, 500_000, 2_000_000],
  });

  // Ein Chat ohne eigenes Budget traegt keines — die Flaeche zeigt dann den
  // Stand der letzten Anfrage und sonst nichts.
  const without = presentation.buildLlmStateDto(base);
  assert.deepEqual(without.historyBudget, { chars: null, prefChars: null, steps: [] });
});
