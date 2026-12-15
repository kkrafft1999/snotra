'use strict';

const {
  formatPresetSublabelFromView,
  buildPresetFieldViews,
  buildProviderFormView,
  hasPresetConnection,
  isMaxOutputTokens,
} = require('../../shared/contracts/settings');
const { createTranslator } = require('../../shared/i18n');
const { resolveProviderCapabilities } = require('../../shared/contracts/provider-capabilities');

/**
 * @typedef {import('../ports/provider-catalog-port').ProviderCatalogEntry} ProviderMeta
 * @typedef {import('../../shared/contracts/settings').PresetWire} PresetWire
 * @typedef {import('../../shared/contracts/settings').Say} Say
 * @typedef {{ activeProvider?: string, activePresetId?: string|null, providers?: Record<string, StoredProviderEntry>,
 *   presets?: PresetWire[] }} PresentedLlmConfig  what of the LLM configuration the state is built from
 * @typedef {import('./storage-service').JsonObject} StoredProviderEntry  one provider's stored connection, as parsed
 * @typedef {Record<string, boolean>} ApiKeyDecryptable  provider id (or `preset:<id>`) → whether the stored key decrypts
 *
 * What the renderer reads of a provider: the stored connection with the
 * provider's own defaults filled in. Secrets are never part of it.
 * @typedef {Object} ProviderView
 * @property {string} id
 * @property {string} name
 * @property {string} builtInName
 * @property {string} [displayName]
 * @property {string} [apiStyle]
 * @property {boolean} [hasExtraHeaders]
 * @property {boolean} [supportsImages]
 * @property {boolean} [supportsReasoning]
 * @property {boolean} [sendTools]
 * @property {string} defaultModel
 * @property {string} defaultBaseUrl
 * @property {boolean} defaultInsecureTls
 * @property {string} apiBase
 * @property {import('../../shared/contracts/provider-capabilities').ProviderCapabilities} capabilities
 * @property {boolean} optionalApiKey
 * @property {boolean} configured
 * @property {boolean} hasKey
 * @property {boolean} keyUnreadable
 * @property {string} model
 * @property {string} baseUrl
 * @property {boolean} insecureTls
 * @property {boolean} isActiveChatProvider
 * @property {boolean} connectionDetail
 * @property {ReturnType<typeof buildProviderFormView>} form
 * @property {import('../../shared/contracts/settings').PresetFieldView[]} presetFields
 */

/**
 * @param {Object} deps
 * @param {import('../ports/provider-catalog-port').ProviderCatalogPort} deps.providerCatalog
 * @param {string} deps.defaultProviderId
 * @param {import('../../shared/contracts/platform-capabilities').PlatformCapabilities|null} [deps.platformCapabilities]
 *   the platform register resolved at start (#1149); it travels next to the
 *   provider capabilities
 */
function createSettingsPresentationService({ providerCatalog, defaultProviderId, platformCapabilities = null }) {
  /** @param {string} id */
  function getProvider(id) {
    return providerCatalog.getProvider(id);
  }

  // apiKeyDecryptable: { [providerId]: boolean } aus dem Handler; fehlt der
  // Eintrag (z. B. aeltere Aufrufer), gilt ein gespeicherter Key als lesbar.
  /**
   * @param {ProviderMeta} meta
   * @param {StoredProviderEntry} entry
   * @param {ApiKeyDecryptable} [apiKeyDecryptable]
   */
  function resolveConfigured(meta, entry, apiKeyDecryptable) {
    const hasKey = meta.fields?.apiKey ? !!entry.apiKeyEnc : false;
    const keyUnreadable = hasKey && apiKeyDecryptable?.[meta.id] === false;
    const baseUrl = meta.fields?.baseUrl ? (entry.baseUrl || meta.defaultBaseUrl || '') : '';
    // Bei optionalem Key (Issue #193) entscheidet die Server-URL: „kein Key" ist
    // dort der Normalfall eines lokalen Servers, kein unvollstaendiger Zugang.
    const needsKey = meta.fields?.apiKey && meta.optionalApiKey !== true;
    const configured = needsKey
      ? hasKey && !keyUnreadable
      : meta.fields?.baseUrl
        ? !!String(baseUrl).trim()
        : true;
    const insecureTls = meta.fields?.insecureTls
      ? (typeof entry.insecureTls === 'boolean' ? entry.insecureTls : meta.defaultInsecureTls === true)
      : false;
    return { hasKey, keyUnreadable, baseUrl, configured, insecureTls };
  }

  /**
   * Felder des Providers „OpenAI-kompatibel" (Issue #193) fuer die Oberflaeche.
   * Die Zusatz-Header sind ein Geheimnis: Die View sagt nur, **ob** welche
   * gespeichert sind — der Inhalt verlaesst den Main-Prozess nie.
   *
   * @param {ProviderMeta} meta
   * @param {StoredProviderEntry} entry
   */
  function resolveExtendedFields(meta, entry) {
    /** @type {Pick<ProviderView, 'displayName' | 'apiStyle' | 'hasExtraHeaders' | 'supportsImages' | 'supportsReasoning' | 'sendTools'>} */
    const out = {};
    if (meta.fields?.displayName) {
      out.displayName = typeof entry.displayName === 'string' ? entry.displayName : '';
    }
    if (meta.fields?.apiStyle) {
      out.apiStyle = typeof entry.apiStyle === 'string' && entry.apiStyle
        ? entry.apiStyle
        : (meta.defaultApiStyle || 'chat');
    }
    if (meta.fields?.extraHeaders) {
      out.hasExtraHeaders = typeof entry.extraHeadersEnc === 'string' && entry.extraHeadersEnc.length > 0;
    }
    if (meta.fields?.supportsImages) {
      out.supportsImages = typeof entry.supportsImages === 'boolean'
        ? entry.supportsImages
        : meta.defaultSupportsImages === true;
    }
    if (meta.fields?.supportsReasoning) {
      out.supportsReasoning = entry.supportsReasoning === true;
    }
    if (meta.fields?.sendTools) {
      out.sendTools = typeof entry.sendTools === 'boolean'
        ? entry.sendTools
        : meta.defaultSendTools !== false;
    }
    return out;
  }

  /**
   * `say` puts what the provider definition says into words — the name of a
   * local provider, the hints, the option labels (#310). Everything the view
   * carries is finished text in the language of the interface, the way the
   * tool catalogue does it (#291); the renderer fetches the state again when
   * the language changes.
   *
   * @param {ProviderMeta} meta
   * @param {StoredProviderEntry} entry
   * @param {{ chatProviderId?: string, apiKeyDecryptable?: ApiKeyDecryptable, say?: Say }} [options]
   * @returns {ProviderView}
   */
  function buildProviderView(meta, entry, { chatProviderId, apiKeyDecryptable, say = createTranslator().message } = {}) {
    const provider = getProvider(meta.id) || meta;
    const builtInName = say(meta.name);
    const { hasKey, keyUnreadable, baseUrl, configured, insecureTls } = resolveConfigured(meta, entry, apiKeyDecryptable);
    const model = entry.model || meta.defaultModel || '';
    const extended = resolveExtendedFields(meta, entry);
    // Der Anzeigename steht ueberall dort, wo sonst der Anbietername steht —
    // im Modell-Picker, in der Pille und in der Kopfzeile des Chats. Bei
    // wechselnden Zielen ist das die einzige Stelle, an der man sieht, mit wem
    // man spricht (Issue #193).
    const name = typeof extended.displayName === 'string' && extended.displayName.trim()
      ? extended.displayName.trim()
      : builtInName;
    // Resolved against the provider's stored entry (#996): a capability can
    // follow a connection setting rather than the adapter.
    const capabilities = resolveProviderCapabilities(provider, entry);

    return {
      id: meta.id,
      name,
      // Der fest eingebaute Name bleibt sichtbar, damit das Formular ihn als
      // Rueckfall anzeigen kann, wenn der Anzeigename leer ist.
      builtInName,
      ...extended,
      defaultModel: meta.defaultModel || '',
      defaultBaseUrl: meta.defaultBaseUrl || '',
      defaultInsecureTls: meta.defaultInsecureTls === true,
      apiBase: meta.apiBase || '',
      // Bild-Anhaenge (Issue #93): Der Composer lehnt sie ab, wenn der aktive
      // Anbieter sie nicht weiterreicht.
      capabilities,
      optionalApiKey: meta.optionalApiKey === true,
      configured,
      hasKey,
      keyUnreadable,
      model,
      baseUrl,
      insecureTls,
      isActiveChatProvider: meta.id === chatProviderId,
      connectionDetail: !!(getProvider(meta.id)?.presentation?.connectionDetail),
      form: buildProviderFormView(provider, say),
      presetFields: buildPresetFieldViews(provider, say),
    };
  }

  /**
   * Verbindung eines Eintrags fuer den Renderer (Issue #202).
   *
   * Nur die unkritischen Felder plus zwei Ja/Nein-Angaben: Der Renderer soll
   * anzeigen und bearbeiten koennen, ohne je einen Schluessel oder einen
   * Zusatz-Header im Klartext zu sehen.
   *
   * @param {PresetWire} preset
   * @param {ProviderMeta|null} provider
   * @param {ApiKeyDecryptable} [apiKeyDecryptable]
   */
  function buildPresetConnectionView(preset, provider, apiKeyDecryptable) {
    /** @type {import('../../shared/contracts/settings').PresetConnection} */
    const conn = (preset && typeof preset.connection === 'object' && preset.connection) || {};
    const hasKey = typeof conn.apiKeyEnc === 'string' && conn.apiKeyEnc.length > 0;
    return {
      displayName: typeof conn.displayName === 'string' ? conn.displayName : '',
      baseUrl: conn.baseUrl || provider?.defaultBaseUrl || '',
      apiStyle: typeof conn.apiStyle === 'string' && conn.apiStyle
        ? conn.apiStyle
        : (provider?.defaultApiStyle || 'chat'),
      insecureTls: typeof conn.insecureTls === 'boolean'
        ? conn.insecureTls
        : provider?.defaultInsecureTls === true,
      supportsImages: typeof conn.supportsImages === 'boolean'
        ? conn.supportsImages
        : provider?.defaultSupportsImages === true,
      // Off unless switched on: a server that takes no level rejects one (#1148).
      supportsReasoning: conn.supportsReasoning === true,
      sendTools: typeof conn.sendTools === 'boolean'
        ? conn.sendTools
        : provider?.defaultSendTools !== false,
      // null = not set, the server's default applies (#931).
      maxOutputTokens: isMaxOutputTokens(conn.maxOutputTokens) ? conn.maxOutputTokens : null,
      hasKey,
      keyUnreadable: hasKey && apiKeyDecryptable?.[`preset:${preset.id}`] === false,
      hasExtraHeaders: typeof conn.extraHeadersEnc === 'string' && conn.extraHeadersEnc.length > 0,
    };
  }

  /**
   * @param {PresetWire} preset
   * @param {Record<string, ProviderView>} providerViewsById
   * @param {Record<string, { baseUrl?: string, insecureTls?: boolean }>} [connectionOverrides]
   * @param {ApiKeyDecryptable} [apiKeyDecryptable]
   * @param {Say} [say]
   */
  function buildPresetView(preset, providerViewsById, connectionOverrides, apiKeyDecryptable, say = createTranslator().message) {
    const providerView = providerViewsById[preset.providerId];
    if (!providerView) return null;
    const provider = getProvider(preset.providerId);
    const perPreset = hasPresetConnection(provider);

    // Bei Verbindung je Eintrag beschreibt die Zeile sich selbst: eigener
    // Anzeigename, eigene Adresse, eigener Zustand (Issue #202).
    const presetConnection = perPreset
      ? buildPresetConnectionView(preset, provider, apiKeyDecryptable)
      : null;
    const connection = presetConnection || connectionOverrides?.[preset.providerId];
    // What this entry can do (#996). With a connection of its own the entry
    // decides — two entries of one provider can point at different servers —
    // otherwise the provider does. The renderer reads it as it is.
    const capabilities = presetConnection
      ? resolveProviderCapabilities(provider, presetConnection)
      : providerView.capabilities;
    const sublabel = formatPresetSublabelFromView(preset, providerView, connection, say);
    const name = presetConnection?.displayName?.trim()
      || providerView.builtInName
      || providerView.name;
    const label = `${name} · ${preset.model || providerView.defaultModel}`;

    return {
      id: preset.id,
      providerId: preset.providerId,
      model: preset.model,
      menuVisible: preset.menuVisible !== false,
      label,
      // The chat names an entry by its model alone (#727); the name tells two
      // entries with the same model apart.
      entryName: name,
      sublabel: sublabel.text,
      sublabelStyle: sublabel.style,
      // Vollstaendig ist ein Eintrag mit eigener Verbindung, sobald er eine
      // Server-URL hat; der Schluessel ist bei diesem Anbieter optional.
      configured: presetConnection
        ? !!String(presetConnection.baseUrl || '').trim() && !presetConnection.keyUnreadable
        : providerView.configured,
      capabilities,
      ...(presetConnection ? { connection: presetConnection } : {}),
      ...extractPresetOptionFields(preset, provider),
    };
  }

  /**
   * @param {PresetWire} preset
   * @param {ProviderMeta|null} provider
   */
  function extractPresetOptionFields(preset, provider) {
    const fields = provider?.presentation?.presetFields;
    if (!Array.isArray(fields)) return {};
    /** @type {Record<string, string>} */
    const out = {};
    for (const field of fields) {
      if (!field?.key) continue;
      const value = preset[field.key];
      if (typeof value === 'string' && value) {
        out[field.key] = value;
      }
    }
    return out;
  }

  /**
   * @param {{
   *   config: PresentedLlmConfig,
   *   chatTarget: { providerId: string, model?: string, presetId?: string, providerOptions?: Record<string, unknown> },
   *   connectionOverrides?: Record<string, { baseUrl?: string, insecureTls?: boolean }>,
   *   apiKeyDecryptable?: ApiKeyDecryptable,
   *   locale?: unknown,
   *   reasoning?: { level?: string|null, levels?: string[], defaultLevel?: string|null }|null,
   *   historyBudget?: { chars?: number|null, prefChars?: number|null, steps?: number[] }|null,
   * }} input
   */
  function buildLlmStateDto({
    config,
    chatTarget,
    connectionOverrides,
    apiKeyDecryptable,
    locale,
    reasoning,
    historyBudget,
  }) {
    const say = createTranslator(locale).message;
    const active = config.activeProvider || defaultProviderId;
    const providerMetaList = providerCatalog.listProviderMeta();
    const providerViews = providerMetaList.map((meta) => {
      const entry = (config.providers && config.providers[meta.id]) || {};
      return buildProviderView(meta, entry, {
        chatProviderId: chatTarget.providerId,
        apiKeyDecryptable,
        say,
      });
    });
    const providerViewsById = Object.fromEntries(providerViews.map((p) => [p.id, p]));

    const presetsWire = Array.isArray(config.presets) ? config.presets : [];
    const presets = presetsWire
      .map((row) => buildPresetView(row, providerViewsById, connectionOverrides, apiKeyDecryptable, say))
      .filter(Boolean);

    return {
      activeProvider: active,
      activePresetId: config.activePresetId || null,
      chatTarget,
      // The chat on screen's level and the levels its model takes (#725);
      // no levels, no choice.
      reasoning: {
        level: reasoning?.level || null,
        levels: Array.isArray(reasoning?.levels) ? [...reasoning.levels] : [],
        defaultLevel: reasoning?.defaultLevel || null,
      },
      // How much history the chat on screen sends per request, and the steps
      // the panel at the token counter offers (#1555). Without steps there is
      // nothing to choose from, and the panel draws none.
      historyBudget: {
        chars: Number(historyBudget?.chars) || null,
        prefChars: Number(historyBudget?.prefChars) || null,
        steps: Array.isArray(historyBudget?.steps) ? [...historyBudget.steps] : [],
      },
      presets,
      providers: providerViews,
      ...(platformCapabilities ? { platformCapabilities } : {}),
    };
  }

  return {
    buildLlmStateDto,
    buildProviderView,
    buildPresetView,
  };
}

module.exports = {
  createSettingsPresentationService,
};
