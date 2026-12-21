import contracts from '../generated/contracts.js';
import {
  t, tPlural, tMessage, setLocale, getLocale, applyTranslations, onLocaleChange,
  APP_LOCALES, DEFAULT_LOCALE, LOCALE_INFO, LOCALES,
} from '../i18n.js';
import { invokeErrorDetail, invokeErrorMessage } from '../utils/invoke-error.js';
import { bindInstantSwitch, bindInstantChoice, INSTANT_DECLINED } from './InstantSetting.js';
import { normalizeAppearance } from './ThemeManager.js';
import { describeSandboxStatus } from '../utils/sandbox-status-view.js';
import { initProgramAllowanceDialog } from './ProgramAllowanceDialog.js';
import { initToolSecurityPanel } from './ToolSecurityPanel.js';
import { settingsPageName } from '../utils/settings-pages.js';
import { initSecurityPanel } from './SecurityPanel.js';
import { initSettingsHelp } from './SettingsHelp.js';
import { initModelPricesSettings } from './ModelPricesSettings.js';
import { initRemoteAccessSettings, initRemoteSectionVisibility } from './RemoteAccessSettings.js';
import { initModelNameCombobox } from './ModelNameCombobox.js';
import { initChatGptAccountRow } from './ChatGptAccountRow.js';
import { accountName } from '../file-views/comment-author.js';
import { NO_SCOPE_HINTS, interpreterHintElement, readWorkspaceScopeHints, scopeHintElement } from '../utils/workspace-scope-hints.js';
import { basenameOf } from '../utils/nativePath.js';

/**
 * Sections that take effect **at once** rather than on Apply: permissions
 * (issue #67), MCP (issue #109) and, since issue #297, memory. All of them
 * write on the click. The hint in the footer has to say so — otherwise it
 * promises a safety net that is not there.
 */
// Security (#448) shows the state and carries one instant control, the
// workspace default mode; Tools › Security (#1119) applies everything at
// once. MCP is no section of its own since #767: its servers sit on
// Tool setup, whose hint names them.
// Remote access (#1110): pairing and removing a phone take effect at once.
const IMMEDIATE_PANELS = new Set(['security', 'sandbox', 'memory', 'remote']);

/**
 * The hint in the footer depends on the section. Since issue #297 memory is
 * immediate throughout (forgetting and its switches), while tools and general
 * are split: their switches — and in general the appearance and language —
 * save at once, their text fields and lists wait for Apply. Either standard
 * sentence would be half the truth there.
 */
const APPLY_HINT_KEYS = {
  deferred: 'settings.applyHint.deferred',
  immediate: 'settings.applyHint.immediate',
  tools: 'settings.applyHint.tools',
  general: 'settings.applyHint.general',
};

// `security` is Tools › Autonomy (once "Tools & security"), `sandbox` is
// Tools › Security (#1119), `tools` is Tools › Setup with the MCP servers
// (#767); the keys stayed so that links and ids did not move.
const SETTINGS_NAV_KEYS = ['models', 'security', 'sandbox', 'tools', 'memory', 'remote', 'general'];

/** Disclosure arrow of the skill rows (#98); turns by CSS. */
const CHEVRON_ICON_HTML =
  '<svg class="settings-tool-row__chevron" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>';

const {
  formatPresetSublabelFromView,
  presetIdentityKey,
  parseMaxOutputTokensInput,
  MAX_OUTPUT_TOKENS_MAX,
  isModelOffered,
  normalizeBaseUrl,
  PRESET_DETAIL_STYLES,
  PRESET_FIELD_CONTROLS,
  SKILL_SOURCES,
  SKILL_SOURCE_ORDER,
  SKILL_SOURCE_LABEL_KEYS,
  SKILL_STATUS,
  DEFAULT_SKILL_SUGGESTION_MODE,
  isSkillSuggestionMode,
  TOOL_EXECUTION_KINDS,
} = contracts;

/**
 * One radio per registered language, each labelled in its own name — a reader
 * who cannot read the current interface language still finds theirs (AR-32).
 * The `lang` attribute lets a screen reader pronounce the name in its language.
 */
function buildLocaleOptions(group) {
  if (!group) return;
  group.replaceChildren(...LOCALE_INFO.map(({ code, name }) => {
    const label = document.createElement('label');
    label.className = 'ds-segmented__option';
    label.setAttribute('lang', code);
    const input = document.createElement('input');
    input.type = 'radio';
    input.className = 'ds-segmented__input';
    input.name = 'app-locale';
    input.value = code;
    const text = document.createElement('span');
    text.textContent = name;
    label.append(input, text);
    return label;
  }));
}

export function initSettingsModal(deps) {
  const {
    api,
    appStore,
    stopChatVoiceListening,
    closeChatModelMenu,
    refreshLLMState,
    findProviderMeta,
    updateChatChrome,
    onCheckUpdates,
    toolPermissionsPanel = null,
    // Shared permission state; the sandbox switch of the workspace reads and
    // writes it (#357), and the mode pill follows the tool switches.
    toolPermissions = null,
    mcpPanel = null,
    memoryPanel = null,
    onSkillSuggestionModeChanged = null,
    getTheme = null,
    setTheme = null,
    DEFAULT_MAX_TOOL_ROUNDS = 14,
    // Called once the dialog is closed — whatever changed in it, the chat's
    // skills and tools are read again (#773).
    onClosed = null,
  } = deps;

  // The drafts of one opening. Each open starts them afresh (CR-B14-06): a
  // cancelled session must not reach the next Apply.
  let settingsDraftPresets = [];
  let settingsDraftActivePresetId = null;
  let settingsCredentialDraft = {};
  let popupPresetFieldValues = {};
  let settingsToolCatalog = [];
  let settingsDisabledToolsDraft = new Set();
  let settingsSkillCatalog = [];
  let settingsActiveSkillsDraft = new Set();
  /** Whether the skill catalogue arrived; until then Apply leaves the skills alone. */
  let settingsSkillCatalogLoaded = false;
  /** Which section is open — needed to relabel it after a language change. */
  let activePanelKey = 'models';

  function resetDrafts() {
    settingsDraftPresets = [];
    settingsDraftActivePresetId = null;
    settingsCredentialDraft = {};
    popupPresetFieldValues = {};
    settingsToolCatalog = [];
    settingsDisabledToolsDraft = new Set();
    settingsSkillCatalog = [];
    settingsActiveSkillsDraft = new Set();
    settingsSkillCatalogLoaded = false;
  }

  /**
   * One opening of the dialog. A close (or the next open) moves the
   * generation on, and the open sequence still running stops at its next
   * step. `settingsReady` is true once the whole sequence has finished
   * without a failed load — only then may Apply write anything (CR-B14-06).
   */
  let openGeneration = 0;
  let settingsReady = false;

  const modalSettings = document.getElementById('modal-settings');
  const modalSettingsBackdrop = document.getElementById('modal-settings-backdrop');
  const settingsPanelHeadingEl = document.getElementById('settings-panel-heading');
  // The `?` next to the headings and the one in the header (#848).
  const settingsHelp = initSettingsHelp({ root: modalSettings, api });
  // Prices for the cost estimate (#949), per model of the list above.
  const modelPricesSettings = initModelPricesSettings({
    root: document.getElementById('settings-model-prices-card'),
    api,
    getModels: () => settingsDraftPresets.map((preset) => ({
      providerId: preset.providerId,
      model: preset.model,
      baseUrl: preset.connection?.baseUrl || findProviderView(preset.providerId)?.defaultBaseUrl || '',
    })),
  });
  // The phone of the mobile remote (#1110), drawn from main's pairing state.
  const remoteAccessSettings = initRemoteAccessSettings({
    root: document.getElementById('settings-remote-body'),
    api,
    openPanel: (panelKey) => (panelKey === 'sandbox' ? openSandboxPage() : activateSettingsPanel(panelKey)),
  });
  // Shown in developer mode, or while a phone is paired (#1213).
  initRemoteSectionVisibility({
    api,
    tab: document.getElementById('tab-settings-remote'),
    leave: () => activateSettingsPanel('models'),
    isActive: () => activePanelKey === 'remote',
  });
  const panelHelpButton = document.getElementById('btn-settings-panel-help');
  const settingsNavTabs = [...document.querySelectorAll('.settings-nav-item[role="tab"]')];
  const prefModelList = document.getElementById('pref-model-list');
  const prefListEmpty = document.getElementById('pref-list-empty');
  const btnOpenAddModel = document.getElementById('btn-open-add-model');
  const addModelOverlay = document.getElementById('add-model-overlay');
  const selectProvider = document.getElementById('select-provider');
  const providerStatus = document.getElementById('provider-status');
  const providerNotice = document.getElementById('provider-notice');
  const providerKeyRow = document.getElementById('provider-key-row');
  // "ChatGPT (your plan)" signs in instead of taking a key (#1449). Once the
  // account is there, its models are loaded without another click.
  const chatgptAccountRow = initChatGptAccountRow({
    api,
    row: document.getElementById('provider-account-row'),
    field: document.getElementById('provider-account-field'),
    onSignedIn: () => {
      if (findProviderView(selectProvider.value)?.form?.account === 'chatgpt') {
        loadModelsForPopup().catch((err) => console.error('[settings] Loading the plan models failed:', err));
      }
    },
  });
  const providerBaseUrlRow = document.getElementById('provider-baseurl-row');
  const inputApiKey = document.getElementById('input-api-key');
  const btnRemoveApiKey = document.getElementById('btn-remove-api-key');
  const inputBaseUrl = document.getElementById('input-base-url');
  const providerInsecureRow = document.getElementById('provider-insecure-row');
  const inputInsecureTls = document.getElementById('input-insecure-tls');
  // Felder des Providers „OpenAI-kompatibel" (Issue #193). Sie stehen fest im
  // Markup und werden je Anbieter ein- oder ausgeblendet — genau wie die drei
  // bestehenden Verbindungsfelder.
  const providerTemplateRow = document.getElementById('provider-template-row');
  const selectProviderTemplate = document.getElementById('select-provider-template');
  const providerTemplateHint = document.getElementById('provider-template-hint');
  const providerDisplayNameRow = document.getElementById('provider-display-name-row');
  const inputDisplayName = document.getElementById('input-display-name');
  const providerKeyHint = document.getElementById('provider-key-hint');
  const providerExtraHeadersRow = document.getElementById('provider-extra-headers-row');
  const inputExtraHeaders = document.getElementById('input-extra-headers');
  const btnRemoveExtraHeaders = document.getElementById('btn-remove-extra-headers');
  const providerApiStyleRow = document.getElementById('provider-api-style-row');
  const selectApiStyle = document.getElementById('select-api-style');
  const providerSendToolsRow = document.getElementById('provider-send-tools-row');
  const inputSendTools = document.getElementById('input-send-tools');
  const providerMaxOutputTokensRow = document.getElementById('provider-max-output-tokens-row');
  const inputMaxOutputTokens = document.getElementById('input-max-output-tokens');
  const maxOutputTokensError = document.getElementById('provider-max-output-tokens-error');
  const providerSupportsImagesRow = document.getElementById('provider-supports-images-row');
  const inputSupportsImages = document.getElementById('input-supports-images');
  const providerSupportsReasoningRow = document.getElementById('provider-supports-reasoning-row');
  const inputSupportsReasoning = document.getElementById('input-supports-reasoning');
  const presetFieldsPopup = document.getElementById('preset-fields-popup');
  const selectModel = document.getElementById('select-model');
  const inputModel = document.getElementById('input-model');
  const modelOfferHint = document.getElementById('model-offer-hint');
  const modelCombobox = document.getElementById('model-combobox');
  const modelNameCombobox = initModelNameCombobox({
    input: inputModel,
    toggle: document.getElementById('btn-model-options'),
    listbox: document.getElementById('model-name-options'),
  });
  const btnLoadModels = document.getElementById('btn-load-models');
  const modelLoadProviderLabel = document.getElementById('model-load-provider-label');
  const modelStatus = document.getElementById('model-status');
  const btnAddPresetRow = document.getElementById('btn-add-preset-row');
  const addModelTitle = document.getElementById('dialog-add-model-title');
  const addModelIntroLead = document.getElementById('add-model-intro-lead');
  const btnAddModelCloseX = document.getElementById('btn-add-model-close-x');
  const btnAddModelClose = document.getElementById('btn-add-model-close');
  const btnSettingsSave = document.getElementById('btn-settings-save');
  const btnSettingsClose = document.getElementById('btn-settings-close');
  const btnSettingsFooterClose = document.getElementById('btn-settings-footer-close');
  const inputGlobalSystemPrompt = document.getElementById('input-global-system-prompt');
  // The name a comment in a PDF or Markdown file is signed with (#1388,
  // #1391). Empty, the account name applies — and stands in the field as its
  // placeholder, so that what will be written is visible without typing it.
  const inputCommentAuthor = document.getElementById('input-comment-author');
  let commentAccountName = '';
  function showCommentAuthorPlaceholder() {
    if (!inputCommentAuthor) return;
    inputCommentAuthor.placeholder = commentAccountName || t('settings.general.commentAuthor.placeholder');
  }
  // Appearance and interface language take effect at once (issue #297).
  const choiceAppLocale = document.getElementById('choice-app-locale');
  const choiceAppTheme = document.getElementById('choice-app-theme');
  const selectSkillSuggestionMode = document.getElementById('settings-skill-suggestion-mode');
  const inputMaxToolRounds = document.getElementById('input-max-tool-rounds');
  // The model delegated tasks run on (#1477): part of the draft, saved with "Apply".
  const selectDelegateModel = document.getElementById('select-delegate-model');
  const inputDelegateModelChoice = document.getElementById('input-delegate-model-choice');
  // Websuche (Issue #63): eigener Schluessel, wirkt sofort und haengt nicht am
  // Entwurf, der mit „Uebernehmen" gespeichert wird.
  const inputWebSearchKey = document.getElementById('input-web-search-key');
  const btnWebSearchSave = document.getElementById('btn-web-search-save');
  const btnWebSearchClear = document.getElementById('btn-web-search-clear');
  const webSearchStatusEl = document.getElementById('settings-web-search-status');
  // Since #1470 the user picks the provider; each keeps its own key.
  const choiceWebSearchProvider = document.getElementById('choice-web-search-provider');
  const labelWebSearchKey = document.getElementById('label-web-search-key');
  // Since #1597 the ChatGPT plan is a third choice: no key, the plan's sign-in.
  const webSearchKeyGroup = document.getElementById('settings-web-search-key-group');
  const webSearchActions = document.getElementById('settings-web-search-actions');
  const webSearchChatGptHint = document.getElementById('settings-web-search-chatgpt-hint');
  const WEB_SEARCH_PROVIDERS = ['tavily', 'perplexity', 'chatgptPlan'];
  /** The providers with a key of their own, by product name. */
  const WEB_SEARCH_PROVIDER_NAMES = { tavily: 'Tavily', perplexity: 'Perplexity' };
  const WEB_SEARCH_KEY_PLACEHOLDERS = { tavily: 'tvly-…', perplexity: 'pplx-…' };
  let webSearchProvider = 'tavily';
  /** The ChatGPT sign-in as far as the search needs it (#1597). */
  let webSearchChatGpt = { signedIn: false, eligible: true, email: '' };
  /** @type {Record<string, boolean>} which providers have a key */
  let webSearchKeys = {};
  let webSearchHasKey = false;
  // What main last reported besides the key: whether one can be stored, and
  // whether the state could be read at all (CR-B14-09).
  let webSearchEncryption = true;
  let webSearchStateUnknown = false;
  // Image generation (#85): borrows the OpenAI key from Models; the image
  // model is part of the draft that Apply saves.
  const selectImageModel = document.getElementById('select-image-model');
  const imageGenerationStatusEl = document.getElementById('settings-image-generation-status');
  /** What main last reported, or null while unknown. */
  let imageGenerationState = null;
  let imageGenerationStateUnknown = false;
  /** The model in the draft: '' for the default. */
  let imageModelDraft = '';
  // '' is the chat's own model (#1477).
  let delegatePresetDraft = '';
  /** The models the key reaches, once listed in this opening of the dialog. */
  let listedImageModels = null;
  let imageModelListError = null;
  let imageModelListing = null;
  // Python execution (issue #86). The switch saves at once (issue #297); the
  // interpreter path is still part of the draft that Apply saves. The
  // interpreter that was found comes straight from main.
  const inputPythonEnabled = document.getElementById('input-python-enabled');
  const inputPythonInterpreter = document.getElementById('input-python-interpreter');
  const pythonStatusEl = document.getElementById('settings-python-status');
  let pythonReady = false;
  // Shell-Ausfuehrung (Issue #102): nur ein Schalter — welche Shell benutzt
  // wird, erkennt der Main und meldet es hier als Status.
  const inputShellEnabled = document.getElementById('input-shell-enabled');
  const shellStatusEl = document.getElementById('settings-shell-status');
  const shellSandboxEl = document.getElementById('settings-shell-sandbox');
  const pythonSandboxEl = document.getElementById('settings-python-sandbox');
  let shellReady = false;
  // Last sandbox state main reported with each tool, for redrawing the
  // isolation lines when the workspace switch changes (#357).
  let pythonSandboxState = null;
  let shellSandboxState = null;
  // A workspace without sandbox says so in both isolation lines (#357).
  toolPermissions?.subscribe?.(() => renderSandboxLines());
  // Program allowances (#408), for one workspace or every one (#1119).
  const programAllowanceDialog = initProgramAllowanceDialog({ api, toolPermissions });
  // Settings › Tools › Security (#1119): the sandbox of every workspace.
  const toolSecurityPanel = initToolSecurityPanel({ api, toolPermissions, allowanceDialog: programAllowanceDialog });
  // Settings › Tools › Autonomy (#448, #449): the state per risk class,
  // computed by main, with every control that changes it.
  const securityPanel = initSecurityPanel({
    api,
    toolPermissions,
    permissionsPanel: toolPermissionsPanel,
    onNavigate: navigateToSetting,
    onOpenSandbox: () => openSandboxPage('sandbox'),
    onToggleTool: setToolEnabled,
    getRoot: () => appStore.rootPath || null,
  });
  // Umgebungsangaben im Systemprompt (Issue #138). Voreingestellt an — der
  // Schalter ist da, weil der absolute Pfad den Benutzernamen enthaelt.
  const inputEnvironmentInfo = document.getElementById('input-environment-info');
  const inputApprovalNotifications = document.getElementById('input-approval-notifications');
  const inputAutoUpdateCheck = document.getElementById('input-auto-update-check');
  const inputProjectInstructions = document.getElementById('input-project-instructions');
  const settingsSkillList = document.getElementById('settings-skill-list');
  const settingsSkillListEmpty = document.getElementById('settings-skill-list-empty');
  const btnReloadSkills = document.getElementById('btn-reload-skills');
  const modalEncryptionWarning = document.getElementById('modal-encryption-warning');
  const modalSaveError = document.getElementById('modal-save-error');
  const settingsVersionLabel = document.getElementById('settings-version-label');
  const btnCheckUpdates = document.getElementById('btn-check-updates');

  /** Anbieter, dessen Werte gerade im Popup stehen (siehe stashPopupCredentialInputs). */
  let popupProviderId = null;
  /**
   * Verbindung je Eintrag (Issue #202): Bei Anbietern mit
   * `form.connectionPerPreset` bearbeitet das Popup **eine Zeile**, nicht den
   * Anbieter. `popupEditPresetId` sagt welche (null = neue Zeile),
   * `popupConnectionDraft` haelt die Werte der laufenden Bearbeitung.
   */
  let popupEditPresetId = null;
  let popupConnectionDraft = null;

  function usesPresetConnection(providerView) {
    return providerView?.form?.connectionPerPreset === true;
  }

  /** Leerer Verbindungs-Entwurf aus den Voreinstellungen des Anbieters. */
  function emptyConnectionDraft(pv) {
    return {
      apiKey: '',
      removeApiKey: false,
      baseUrl: (pv.defaultBaseUrl || '').trim(),
      insecureTls: pv.defaultInsecureTls === true,
      displayName: '',
      apiStyle: pv.form?.defaultApiStyle || 'chat',
      extraHeaders: '',
      removeExtraHeaders: false,
      supportsImages: false,
      supportsReasoning: false,
      sendTools: true,
      // The field as typed (#931); parsed only when the entry is applied, so a
      // wrong value stays visible instead of being reset.
      maxOutputTokens: '',
    };
  }

  /** Entwurf aus einer bestehenden Zeile; Geheimnisse bleiben leer. */
  function connectionDraftFromRow(pv, row) {
    const conn = row?.connection || {};
    return {
      ...emptyConnectionDraft(pv),
      baseUrl: (conn.baseUrl || pv.defaultBaseUrl || '').trim(),
      insecureTls: conn.insecureTls === true,
      displayName: typeof conn.displayName === 'string' ? conn.displayName : '',
      apiStyle: conn.apiStyle || pv.form?.defaultApiStyle || 'chat',
      supportsImages: conn.supportsImages === true,
      supportsReasoning: conn.supportsReasoning === true,
      sendTools: conn.sendTools !== false,
      maxOutputTokens: Number.isInteger(conn.maxOutputTokens) ? String(conn.maxOutputTokens) : '',
    };
  }

  /** Der Entwurf, auf den die Formularfelder gerade schreiben. */
  function activeDraft(providerId) {
    const pv = findProviderView(providerId);
    if (usesPresetConnection(pv)) return popupConnectionDraft;
    return settingsCredentialDraft[providerId];
  }

  /**
   * Was zu diesem Entwurf **gespeichert** ist. Bei Verbindung je Eintrag steht
   * das an der Zeile, sonst am Anbieter — die Oberflaeche fragt nur, ob ein
   * Geheimnis liegt, nie welches.
   */
  function activeStored(providerId) {
    const pv = findProviderView(providerId);
    if (!usesPresetConnection(pv)) {
      return { hasKey: !!pv.hasKey, keyUnreadable: !!pv.keyUnreadable, hasExtraHeaders: !!pv.hasExtraHeaders };
    }
    const row = settingsDraftPresets.find((r) => r.id === popupEditPresetId);
    const conn = row?.connection || {};
    return {
      hasKey: conn.hasKey === true,
      keyUnreadable: conn.keyUnreadable === true,
      hasExtraHeaders: conn.hasExtraHeaders === true,
      addressChanged: addressChangedSinceSave(pv),
    };
  }

  /**
   * Does the entry being edited point somewhere else than when it was saved?
   * Then main drops its stored key and headers on saving — a stored secret
   * goes only to the endpoint it was stored with (#537, #560).
   */
  function addressChangedSinceSave(pv) {
    const saved = (appStore.llmState.presets || []).find((p) => p.id === popupEditPresetId);
    if (!saved || !popupConnectionDraft) return false;
    const before = normalizeBaseUrl(saved.connection?.baseUrl || pv.defaultBaseUrl);
    return normalizeBaseUrl(popupConnectionDraft.baseUrl || pv.defaultBaseUrl) !== before;
  }

  function findProviderView(providerId) {
    return findProviderMeta(providerId);
  }

  function draftConnectionFor(providerId) {
    const pv = findProviderView(providerId);
    const draft = settingsCredentialDraft[providerId];
    if (!pv || !draft) return undefined;
    return {
      baseUrl: (draft.baseUrl || pv.baseUrl || pv.defaultBaseUrl || '').trim(),
      insecureTls: typeof draft.insecureTls === 'boolean' ? draft.insecureTls : !!pv.insecureTls,
    };
  }

  /**
   * Anbietername, wie er nach dem Speichern dastuende: Der Anzeigename aus dem
   * Entwurf sticht den gespeicherten (Issue #193) — sonst behielte die Liste
   * beim Tippen den alten Namen.
   */
  function draftProviderName(providerId) {
    const pv = findProviderView(providerId);
    if (!pv) return '';
    const draft = settingsCredentialDraft[providerId];
    if (pv.form?.showDisplayName && draft && typeof draft.displayName === 'string') {
      const typed = draft.displayName.trim();
      if (typed) return typed;
      return pv.builtInName || pv.name;
    }
    return pv.name;
  }

  /**
   * Verbindung, gegen die eine Zeile beschriftet wird: die eigene der Zeile
   * (Issue #202), sonst der Entwurf des Anbieters.
   */
  function connectionForRow(pr) {
    if (pr?.connection) return pr.connection;
    return settingsCredentialDraft[pr.providerId] ? draftConnectionFor(pr.providerId) : undefined;
  }

  function presetSublabelForDraft(pr) {
    const pv = findProviderView(pr.providerId);
    if (!pv) return pr.sublabel || '';
    const formatted = formatPresetSublabelFromView(pr, pv, connectionForRow(pr), tMessage);
    return formatted.text || pr.sublabel || '';
  }

  function presetDetailClassForDraft(pr) {
    const pv = findProviderView(pr.providerId);
    if (!pv) {
      return pr.sublabelStyle === PRESET_DETAIL_STYLES.MONO
        ? 'settings-pref-detail settings-pref-detail--mono'
        : 'settings-pref-detail';
    }
    const formatted = formatPresetSublabelFromView(pr, pv, connectionForRow(pr), tMessage);
    const style = formatted.text ? formatted.style : pr.sublabelStyle;
    return style === PRESET_DETAIL_STYLES.MONO
      ? 'settings-pref-detail settings-pref-detail--mono'
      : 'settings-pref-detail';
  }

  function presetToWireRow(pr) {
    const row = {
      id: pr.id,
      providerId: pr.providerId,
      model: pr.model,
      menuVisible: pr.menuVisible !== false,
    };
    const pv = findProviderView(pr.providerId);
    for (const field of pv?.presetFields || []) {
      if (field.key && pr[field.key]) {
        row[field.key] = pr[field.key];
      }
    }
    // Verbindung je Eintrag (Issue #202): Die unkritischen Felder plus die
    // Klartext-Geheimnisse, die gerade eingetippt wurden. Die Ja/Nein-Angaben
    // (`hasKey`, `hasExtraHeaders`) bleiben hier — der Main-Prozess weiss
    // selbst, was gespeichert ist.
    if (pr.connection && usesPresetConnection(pv)) {
      const {
        displayName, baseUrl, apiStyle, insecureTls, supportsImages, supportsReasoning, sendTools, maxOutputTokens, draft,
      } = pr.connection;
      row.connection = {
        displayName,
        baseUrl,
        apiStyle,
        insecureTls,
        supportsImages,
        supportsReasoning,
        sendTools,
        // null removes a stored limit (#931).
        maxOutputTokens: Number.isInteger(maxOutputTokens) ? maxOutputTokens : null,
        ...(draft || {}),
      };
    }
    return row;
  }

  /**
   * The output limit's error line (#931). While typing only a fix is reported
   * at once; a new complaint waits for the field to be left or the entry to be
   * applied, so a half-typed number is not called wrong. Returns whether the
   * value is usable.
   */
  function showMaxOutputTokensError(force) {
    const invalid = parseMaxOutputTokensInput(inputMaxOutputTokens.value).error === true;
    const shown = !maxOutputTokensError.classList.contains('hidden');
    if (!invalid) {
      maxOutputTokensError.textContent = '';
      maxOutputTokensError.classList.add('hidden');
    } else if (force || shown) {
      maxOutputTokensError.textContent = t('addModel.maxOutputTokens.invalid', {
        max: MAX_OUTPUT_TOKENS_MAX.toLocaleString(getLocale()),
      });
      maxOutputTokensError.classList.remove('hidden');
    }
    inputMaxOutputTokens.setAttribute(
      'aria-invalid',
      invalid && !maxOutputTokensError.classList.contains('hidden') ? 'true' : 'false'
    );
    return !invalid;
  }

  function setModalError(text) {
    if (text) {
      modalSaveError.textContent = text;
      modalSaveError.classList.remove('hidden');
    } else {
      modalSaveError.textContent = '';
      modalSaveError.classList.add('hidden');
    }
  }

  function setProviderStatus(text, isError = false) {
    providerStatus.textContent = text || '';
    providerStatus.classList.toggle('error', !!isError);
  }

  function setModelStatus(text, isError = false) {
    modelStatus.textContent = text || '';
    modelStatus.classList.toggle('error', !!isError);
  }

  /** Entwurf eines Provider-Zugangs aus der gespeicherten Sicht. */
  function credentialDraftFor(pv) {
    return {
      apiKey: '',
      removeApiKey: false,
      baseUrl: (pv.baseUrl || pv.defaultBaseUrl || '').trim(),
      insecureTls: !!pv.insecureTls,
      // Issue #193: Anzeigename, API-Stil und die beiden Schalter sind
      // gespeicherte Werte; die Zusatz-Header sind ein Geheimnis und kommen wie
      // der API-Key leer herein — die View sagt nur, ob welche liegen.
      displayName: typeof pv.displayName === 'string' ? pv.displayName : '',
      apiStyle: typeof pv.apiStyle === 'string' ? pv.apiStyle : (pv.form?.defaultApiStyle || 'chat'),
      extraHeaders: '',
      removeExtraHeaders: false,
      supportsImages: pv.supportsImages === true,
      supportsReasoning: pv.supportsReasoning === true,
      sendTools: pv.sendTools !== false,
    };
  }

  function hydrateCredentialDraftFromLlmState() {
    settingsCredentialDraft = {};
    for (const p of appStore.llmState.providers || []) {
      settingsCredentialDraft[p.id] = credentialDraftFor(p);
    }
  }

  function stashPopupCredentialInputs() {
    // Der Entwurf des **angezeigten** Anbieters, nicht der des ausgewaehlten:
    // Beim Anbieterwechsel steht im Auswahlfeld schon der neue, in den Feldern
    // aber noch der alte — ohne diese Unterscheidung wanderte die Server-URL
    // des vorigen Anbieters in den neuen Entwurf.
    const id = popupProviderId || selectProvider?.value;
    if (!id) return;
    const draft = activeDraft(id);
    if (!draft) return;
    const form = findProviderView(id)?.form || {};
    draft.apiKey = (inputApiKey.value || '').trim();
    if (draft.apiKey) draft.removeApiKey = false;
    draft.baseUrl = (inputBaseUrl.value || '').trim();
    draft.insecureTls = !!inputInsecureTls.checked;
    if (form.showDisplayName) draft.displayName = (inputDisplayName.value || '').trim();
    if (form.showApiStyle && selectApiStyle.value) draft.apiStyle = selectApiStyle.value;
    if (form.showExtraHeaders) {
      draft.extraHeaders = inputExtraHeaders.value || '';
      if (draft.extraHeaders.trim()) draft.removeExtraHeaders = false;
    }
    if (form.showSupportsImages) draft.supportsImages = !!inputSupportsImages.checked;
    if (form.showSupportsReasoning) draft.supportsReasoning = !!inputSupportsReasoning.checked;
    if (form.showSendTools) draft.sendTools = !!inputSendTools.checked;
    if (form.showMaxOutputTokens) draft.maxOutputTokens = inputMaxOutputTokens.value || '';
    stashPopupPresetFieldValues(id);
  }

  function stashPopupPresetFieldValues(providerId) {
    const pv = findProviderView(providerId);
    if (!pv) return;
    if (!popupPresetFieldValues[providerId]) popupPresetFieldValues[providerId] = {};
    for (const field of pv.presetFields || []) {
      const value = readPresetFieldControl(field);
      if (value != null) popupPresetFieldValues[providerId][field.key] = value;
    }
  }

  /**
   * What a preset field's control shows right now (#414): the dropdown and the
   * segmented control hold one of the options, the switch the first (off) or
   * the second (on). `null` when the control is not in the popup.
   */
  function readPresetFieldControl(field) {
    const el = document.getElementById(`preset-field-${field.key}`);
    if (!el) return null;
    if (field.control === PRESET_FIELD_CONTROLS.SEGMENTED) {
      return [...el.querySelectorAll('input')].find((input) => input.checked)?.value ?? null;
    }
    if (field.control === PRESET_FIELD_CONTROLS.SWITCH) {
      return field.options[el.checked ? 1 : 0].value;
    }
    return el.value;
  }

  /**
   * The provider's own options as rows of the popup form (#414): the label on
   * the left, the control and its hint on the right. The provider decides the
   * control; the value is one of the field's options in every case.
   */
  function renderPresetFieldsPopup(providerView) {
    if (!presetFieldsPopup) return;
    presetFieldsPopup.innerHTML = '';
    const fields = providerView?.presetFields || [];
    if (fields.length === 0) {
      presetFieldsPopup.classList.add('hidden');
      syncModelOffer();
      return;
    }
    presetFieldsPopup.classList.remove('hidden');
    const providerId = providerView.id;
    if (!popupPresetFieldValues[providerId]) popupPresetFieldValues[providerId] = {};
    const values = popupPresetFieldValues[providerId];

    for (const field of fields) {
      const id = `preset-field-${field.key}`;
      const options = field.options || [];
      const stored = values[field.key];
      const current = options.some((o) => o.value === stored)
        ? stored
        : (field.defaultValue || options[0]?.value);
      values[field.key] = current;

      const row = document.createElement('div');
      row.className = 'popup-form__row';
      // A radio group has no single element to point `for` at; it names
      // itself through aria-labelledby instead.
      const segmented = field.control === PRESET_FIELD_CONTROLS.SEGMENTED;
      const label = document.createElement(segmented ? 'span' : 'label');
      label.className = 'popup-form__label';
      label.id = `${id}-label`;
      label.textContent = field.label;
      if (!segmented) label.htmlFor = id;

      const cell = document.createElement('div');
      cell.className = 'popup-form__field';
      const hintId = field.hint ? `${id}-hint` : '';
      const onChange = (value) => {
        values[field.key] = value;
      };
      cell.appendChild(buildPresetFieldControl(field, id, current, hintId, onChange));
      if (field.hint) {
        const hint = document.createElement('p');
        hint.className = 'modal-hint';
        hint.id = hintId;
        appendHintText(hint, field.hint);
        cell.appendChild(hint);
      }

      row.append(label, cell);
      presetFieldsPopup.appendChild(row);
    }
    syncModelOffer();
  }

  /**
   * An entry whose model the provider no longer offers (#724) keeps working,
   * but its preset fields no longer apply: they are hidden, and the provider's
   * hint says why. Only an edited entry gets here — the list offers nothing
   * else, and choosing a model from it brings the fields back.
   */
  function syncModelOffer() {
    const pv = findProviderView(popupProviderId);
    const model = pv ? currentModelValue(pv) : '';
    const offered = !pv || !model || isModelOffered(pv, model);
    if (presetFieldsPopup && (pv?.presetFields || []).length > 0) {
      presetFieldsPopup.classList.toggle('hidden', !offered);
    }
    const hint = offered ? '' : (pv?.form?.offeredModelsHint || '');
    if (!modelOfferHint) return;
    modelOfferHint.textContent = hint;
    modelOfferHint.classList.toggle('hidden', !hint);
    // Described by the hint only while it is there; a hidden element that is
    // referenced would still be read out.
    for (const el of [selectModel, inputModel]) {
      const ids = (el.getAttribute('aria-describedby') || '')
        .split(/\s+/)
        .filter((id) => id && id !== modelOfferHint.id);
      if (hint) ids.splice(1, 0, modelOfferHint.id);
      el.setAttribute('aria-describedby', ids.join(' '));
    }
  }

  function buildPresetFieldControl(field, id, current, hintId, onChange) {
    const options = field.options || [];
    if (field.control === PRESET_FIELD_CONTROLS.SEGMENTED) {
      const group = document.createElement('div');
      group.id = id;
      group.className = 'ds-segmented ds-segmented--compact';
      group.setAttribute('role', 'radiogroup');
      group.setAttribute('aria-labelledby', `${id}-label`);
      if (hintId) group.setAttribute('aria-describedby', hintId);
      for (const opt of options) {
        const option = document.createElement('label');
        option.className = 'ds-segmented__option';
        const input = document.createElement('input');
        input.type = 'radio';
        input.className = 'ds-segmented__input';
        input.name = id;
        input.value = opt.value;
        input.checked = opt.value === current;
        input.addEventListener('change', () => {
          if (input.checked) onChange(opt.value);
        });
        const text = document.createElement('span');
        text.textContent = opt.label || opt.value;
        option.append(input, text);
        group.appendChild(option);
      }
      return group;
    }

    if (field.control === PRESET_FIELD_CONTROLS.SWITCH) {
      const [off, on] = options;
      const wrap = document.createElement('label');
      wrap.className = 'popup-form__switch';
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.id = id;
      input.className = 'ds-switch';
      input.setAttribute('role', 'switch');
      if (hintId) input.setAttribute('aria-describedby', hintId);
      input.checked = current === on.value;
      input.addEventListener('change', () => onChange(input.checked ? on.value : off.value));
      const text = document.createElement('span');
      text.textContent = field.toggleLabel || on.label || on.value;
      wrap.append(input, text);
      return wrap;
    }

    const select = document.createElement('select');
    select.id = id;
    select.className = 'modal-input';
    if (hintId) select.setAttribute('aria-describedby', hintId);
    for (const opt of options) {
      const option = document.createElement('option');
      option.value = opt.value;
      option.textContent = opt.label || opt.value;
      select.appendChild(option);
    }
    select.value = current;
    select.addEventListener('change', () => onChange(select.value));
    return select;
  }

  /**
   * Hint text from a provider view: plain text in which `backticks` mark an
   * API parameter name. Built from text nodes, so nothing in the hint is ever
   * read as markup.
   */
  function appendHintText(target, text) {
    String(text).split('`').forEach((part, index) => {
      if (!part) return;
      if (index % 2 === 1) {
        const code = document.createElement('code');
        code.textContent = part;
        target.appendChild(code);
      } else {
        target.appendChild(document.createTextNode(part));
      }
    });
  }

  function renderProviderSelect() {
    selectProvider.innerHTML = '';
    for (const p of appStore.llmState.providers || []) {
      const opt = document.createElement('option');
      opt.value = p.id;
      // The tags are in the language of the interface, so no `lang` here (#310).
      const tags = [];
      if (p.isActiveChatProvider) tags.push(t('settings.models.provider.tag.active'));
      // An account provider's state is its sign-in, shown in its own row (#1449).
      if (p.configured && !p.form?.account) tags.push(t('settings.models.provider.tag.configured'));
      if (p.keyUnreadable) tags.push(t('settings.models.provider.tag.keyUnreadable'));
      opt.textContent = tags.length ? `${p.name} – ${tags.join(', ')}` : p.name;
      selectProvider.appendChild(opt);
    }
    const presetFromActive = settingsDraftPresets.find((x) => x.id === settingsDraftActivePresetId);
    selectProvider.value =
      presetFromActive?.providerId ||
      appStore.llmState.chatTarget?.providerId ||
      appStore.llmState.activeProvider;
  }

  /**
   * Ob der Modellname frei eingetippt werden darf (Issue #193). Bei Anbietern,
   * deren Modellliste nicht garantiert erreichbar ist, waere ein reines
   * Auswahlfeld eine Sackgasse: Ohne Liste gaebe es nichts auszuwaehlen.
   */
  function allowsManualModel(providerView) {
    return providerView?.form?.allowManualModel === true;
  }

  /** Der gerade sichtbare Modellname — je nach Anbieter aus Liste oder Feld. */
  function currentModelValue(providerView) {
    return allowsManualModel(providerView)
      ? (inputModel.value || '').trim()
      : (selectModel.value || '').trim();
  }

  function renderModelSelect(currentValue, options, providerView) {
    const manual = allowsManualModel(providerView);
    selectModel.classList.toggle('hidden', manual);
    modelCombobox.classList.toggle('hidden', !manual);

    const seen = new Set();
    const known = [];
    if (Array.isArray(options)) {
      for (const m of options) {
        const id = m?.id;
        if (!id || seen.has(id)) continue;
        seen.add(id);
        known.push({ id, label: m.label || id });
      }
    }

    if (manual) {
      // Der eingetippte Name hat Vorrang vor allem, was spaeter noch laedt —
      // sonst verschwaende er, sobald die Liste doch ankommt.
      const typed = (inputModel.value || '').trim();
      inputModel.value = typed || currentValue || '';
      inputModel.placeholder = known.length
        ? known[0].id
        : t('addModel.model.manualPlaceholder');
      modelNameCombobox.setModels(known);
      syncModelOffer();
      return;
    }

    selectModel.innerHTML = '';
    const added = new Set();
    const add = (id, label) => {
      if (!id || added.has(id)) return;
      added.add(id);
      const opt = document.createElement('option');
      opt.value = id;
      opt.setAttribute('lang', APP_LOCALES.EN);
      opt.textContent = label || id;
      selectModel.appendChild(opt);
    };
    for (const m of known) add(m.id, m.label);
    if (currentValue) add(currentValue, currentValue);
    if (selectModel.children.length === 0) {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = t('addModel.model.empty');
      opt.disabled = true;
      selectModel.appendChild(opt);
    } else if (currentValue) {
      selectModel.value = currentValue;
    }
    syncModelOffer();
  }

  /**
   * Redraws what the provider views put into words after a language change
   * (#310) — without touching what the user has typed or picked. A full
   * `syncPopupProviderUI` would also reset a model list loaded a moment ago.
   */
  function retranslateModels() {
    renderDraftPresetList();
    const popupOpen = addModelOverlay && !addModelOverlay.classList.contains('hidden');
    const chosen = selectProvider.value;
    renderProviderSelect();
    if (!popupOpen) return;
    selectProvider.value = chosen;
    const pv = findProviderView(popupProviderId);
    if (!pv) return;
    const form = pv.form || {};
    renderProviderTemplates(pv);
    renderPresetFieldsPopup(pv);
    for (const option of selectApiStyle.options) {
      const label = (form.apiStyleOptions || []).find((o) => o.value === option.value)?.label;
      if (label) option.textContent = label;
    }
    if (form.showDisplayName) {
      inputDisplayName.placeholder = form.displayNamePlaceholder || pv.builtInName || pv.name;
    }
    if (form.showApiKey && !activeStored(popupProviderId).hasKey) {
      inputApiKey.placeholder = form.apiKeyPlaceholder || '••••••';
    }
    if (modelLoadProviderLabel) {
      modelLoadProviderLabel.textContent = draftProviderName(popupProviderId) || pv.name;
    }
    // Without loaded suggestions the name field's placeholder is a sentence.
    if (allowsManualModel(pv) && !modelNameCombobox.hasModels()) {
      inputModel.placeholder = t('addModel.model.manualPlaceholder');
    }
    renderProviderStatusLine(popupProviderId);
  }

  /** Vorlagen-Auswahl (Issue #193): belegt Felder vor, speichert sich nie. */
  function renderProviderTemplates(providerView) {
    const templates = providerView?.form?.templates || [];
    if (templates.length === 0) {
      providerTemplateRow.classList.add('hidden');
      selectProviderTemplate.innerHTML = '';
      providerTemplateHint.textContent = '';
      return;
    }
    providerTemplateRow.classList.remove('hidden');
    selectProviderTemplate.innerHTML = '';
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = t('addModel.template.placeholder');
    selectProviderTemplate.appendChild(placeholder);
    for (const template of templates) {
      const opt = document.createElement('option');
      opt.value = template.id;
      opt.textContent = template.label;
      selectProviderTemplate.appendChild(opt);
    }
    selectProviderTemplate.value = '';
    providerTemplateHint.textContent =
      t('addModel.template.hint');
  }

  function applyProviderTemplate(providerId, templateId) {
    const pv = findProviderView(providerId);
    const template = (pv?.form?.templates || []).find((t) => t.id === templateId);
    const draft = activeDraft(providerId);
    if (!template || !draft) return;
    draft.baseUrl = template.baseUrl || '';
    draft.apiStyle = template.apiStyle || 'chat';
    syncPopupProviderUI(providerId, true);
    // Die Auswahl selbst bleibt sichtbar, damit klar ist, woher die Werte
    // kommen — gespeichert wird sie nicht.
    selectProviderTemplate.value = templateId;
    providerTemplateHint.textContent = template.hint
      || t('addModel.template.applied');
    renderDraftPresetList();
  }

  function syncPopupProviderUI(providerId, skipStash, { resetModel = !skipStash } = {}) {
    const pv = findProviderView(providerId);
    if (!pv) return;
    if (!skipStash) stashPopupCredentialInputs();

    popupProviderId = providerId;
    selectProvider.value = providerId;

    const form = pv.form || {};
    if (usesPresetConnection(pv)) {
      // Beim Wechsel auf diesen Anbieter beginnt eine neue Zeile, sofern nicht
      // gerade eine bestehende bearbeitet wird (Issue #202).
      if (!popupConnectionDraft) {
        const row = settingsDraftPresets.find((r) => r.id === popupEditPresetId);
        popupConnectionDraft = row ? connectionDraftFromRow(pv, row) : emptyConnectionDraft(pv);
      }
    } else if (!settingsCredentialDraft[providerId]) {
      settingsCredentialDraft[providerId] = credentialDraftFor(pv);
    }
    const draft = activeDraft(providerId) || credentialDraftFor(pv);

    renderProviderTemplates(pv);
    // What using this provider means, said before anything runs (#428).
    providerNotice.textContent = form.notice || '';
    providerNotice.classList.toggle('hidden', !form.notice);
    chatgptAccountRow.show(form.account === 'chatgpt')
      .catch((err) => console.error('[settings] The ChatGPT account could not be read:', err));

    if (form.showDisplayName) {
      providerDisplayNameRow.classList.remove('hidden');
      inputDisplayName.value = draft.displayName || '';
      inputDisplayName.placeholder = form.displayNamePlaceholder || pv.builtInName || pv.name;
    } else {
      providerDisplayNameRow.classList.add('hidden');
      inputDisplayName.value = '';
    }

    if (form.showApiKey) {
      providerKeyRow.classList.remove('hidden');
      inputApiKey.value = draft.apiKey || '';
      syncSecretPlaceholders(providerId);
      syncSecretTrash(providerId);
      // Ein optionaler Key braucht die Ansage, dass leer in Ordnung ist —
      // sonst liest sich das leere Feld wie eine fehlende Angabe (Issue #193).
      providerKeyHint?.classList.toggle('hidden', form.apiKeyOptional !== true);
    } else {
      providerKeyRow.classList.add('hidden');
      inputApiKey.value = '';
      btnRemoveApiKey?.classList.add('hidden');
      providerKeyHint?.classList.add('hidden');
    }

    if (form.showExtraHeaders) {
      providerExtraHeadersRow.classList.remove('hidden');
      inputExtraHeaders.value = draft.extraHeaders || '';
      syncSecretPlaceholders(providerId);
      syncSecretTrash(providerId);
    } else {
      providerExtraHeadersRow.classList.add('hidden');
      inputExtraHeaders.value = '';
      btnRemoveExtraHeaders?.classList.add('hidden');
    }

    if (form.showApiStyle) {
      providerApiStyleRow.classList.remove('hidden');
      selectApiStyle.innerHTML = '';
      for (const option of form.apiStyleOptions || []) {
        const opt = document.createElement('option');
        opt.value = option.value;
        opt.textContent = option.label;
        selectApiStyle.appendChild(opt);
      }
      selectApiStyle.value = draft.apiStyle || form.defaultApiStyle || 'chat';
    } else {
      providerApiStyleRow.classList.add('hidden');
      selectApiStyle.innerHTML = '';
    }

    if (form.showBaseUrl) {
      providerBaseUrlRow.classList.remove('hidden');
      inputBaseUrl.value = draft.baseUrl || pv.baseUrl || pv.defaultBaseUrl || '';
      inputBaseUrl.placeholder = form.baseUrlPlaceholder || '';
    } else {
      providerBaseUrlRow.classList.add('hidden');
      inputBaseUrl.value = '';
    }

    if (form.showInsecureTls) {
      providerInsecureRow.classList.remove('hidden');
      inputInsecureTls.checked = !!draft.insecureTls;
    } else {
      providerInsecureRow.classList.add('hidden');
      inputInsecureTls.checked = false;
    }

    if (form.showSendTools) {
      providerSendToolsRow.classList.remove('hidden');
      inputSendTools.checked = draft.sendTools !== false;
    } else {
      providerSendToolsRow.classList.add('hidden');
      inputSendTools.checked = false;
    }

    if (form.showMaxOutputTokens) {
      providerMaxOutputTokensRow.classList.remove('hidden');
      inputMaxOutputTokens.value = typeof draft.maxOutputTokens === 'string' ? draft.maxOutputTokens : '';
    } else {
      providerMaxOutputTokensRow.classList.add('hidden');
      inputMaxOutputTokens.value = '';
    }
    showMaxOutputTokensError(false);

    if (form.showSupportsImages) {
      providerSupportsImagesRow.classList.remove('hidden');
      inputSupportsImages.checked = draft.supportsImages === true;
    } else {
      providerSupportsImagesRow.classList.add('hidden');
      inputSupportsImages.checked = false;
    }

    if (form.showSupportsReasoning) {
      providerSupportsReasoningRow.classList.remove('hidden');
      inputSupportsReasoning.checked = draft.supportsReasoning === true;
    } else {
      providerSupportsReasoningRow.classList.add('hidden');
      inputSupportsReasoning.checked = false;
    }

    renderPresetFieldsPopup(pv);

    if (modelLoadProviderLabel) {
      modelLoadProviderLabel.textContent = draftProviderName(providerId) || pv.name;
    }

    // Beim Anbieterwechsel und beim Oeffnen steht der gespeicherte Name im
    // Feld, nicht der stehengebliebene des vorigen Anbieters.
    if (resetModel) inputModel.value = '';
    renderModelSelect(pv.model || pv.defaultModel || '', null, pv);

    renderProviderStatusLine(providerId);
    setModelStatus('');
    setModalError('');
  }

  /**
   * What happens to the stored key and headers on saving, as the placeholder
   * of their (empty) fields. Called again on every keystroke in the address
   * field: a changed address drops both (#560).
   */
  function syncSecretPlaceholders(providerId) {
    const pv = findProviderView(providerId);
    if (!pv) return;
    const form = pv.form || {};
    const draft = activeDraft(providerId) || credentialDraftFor(pv);
    const stored = activeStored(providerId);
    if (form.showApiKey) {
      if (draft.removeApiKey && stored.hasKey) {
        inputApiKey.placeholder = t('settings.models.row.keyWillBeRemoved');
      } else if (stored.hasKey && stored.addressChanged) {
        inputApiKey.placeholder = t('settings.models.row.keyDroppedByAddress');
      } else if (stored.hasKey) {
        inputApiKey.placeholder = t('settings.models.row.keyKept');
      } else {
        inputApiKey.placeholder = form.apiKeyPlaceholder || '••••••';
      }
    }
    if (form.showExtraHeaders) {
      if (draft.removeExtraHeaders && stored.hasExtraHeaders) {
        inputExtraHeaders.placeholder = t('settings.models.row.headersWillBeRemoved');
      } else if (stored.hasExtraHeaders && stored.addressChanged) {
        inputExtraHeaders.placeholder = t('settings.models.row.headersDroppedByAddress');
      } else if (stored.hasExtraHeaders) {
        inputExtraHeaders.placeholder = t('settings.models.row.headersKept');
      } else {
        inputExtraHeaders.placeholder = 'X-Gateway-Token: …';
      }
    }
  }

  /** The trash next to the key and the header field: shown while there is something to remove. */
  function syncSecretTrash(providerId) {
    const pv = findProviderView(providerId);
    if (!pv) return;
    const form = pv.form || {};
    const draft = activeDraft(providerId) || credentialDraftFor(pv);
    const stored = activeStored(providerId);
    if (form.showApiKey) {
      const showTrash = stored.hasKey || !!(draft.apiKey || '').trim() || draft.removeApiKey;
      btnRemoveApiKey?.classList.toggle('hidden', !showTrash);
    }
    if (form.showExtraHeaders) {
      const showTrash =
        stored.hasExtraHeaders || !!(draft.extraHeaders || '').trim() || draft.removeExtraHeaders;
      btnRemoveExtraHeaders?.classList.toggle('hidden', !showTrash);
    }
  }

  /**
   * What a keystroke in the key or header field changes: the trash, the
   * placeholders and the status line — never the model list, which a full
   * `syncPopupProviderUI` would reset to the stored model (CR-B14-05).
   */
  function syncSecretControls(providerId) {
    syncSecretTrash(providerId);
    syncSecretPlaceholders(providerId);
    renderProviderStatusLine(providerId);
    // An error ("Enter an API key first", a refused key) was about the value
    // before this keystroke; "3 models found" still holds and stays.
    if (modelStatus.classList.contains('error')) setModelStatus('');
  }

  /** The line below the provider choice: where it goes and what is stored. */
  function renderProviderStatusLine(providerId) {
    const pv = findProviderView(providerId);
    if (!pv) return;
    const form = pv.form || {};
    const draft = activeDraft(providerId) || credentialDraftFor(pv);
    const stored = activeStored(providerId);
    const lines = [];
    // Bei einem Anbieter mit Server-URL steht dort, wohin es wirklich geht —
    // die Standard-URL waere bei einem geaenderten Ziel schlicht falsch.
    const shownApiBase = form.showBaseUrl ? (draft.baseUrl || pv.apiBase) : pv.apiBase;
    if (shownApiBase) lines.push(`API: ${shownApiBase}`);
    if (pv.isActiveChatProvider) lines.push(t('settings.models.row.activeProvider'));
    // A new address drops what was stored for the old one (#560); when both
    // go, one sentence says so instead of two.
    const keyDropped = form.showApiKey && !draft.removeApiKey && stored.hasKey
      && stored.addressChanged && !draft.apiKey;
    const headersDropped = form.showExtraHeaders && !draft.removeExtraHeaders && stored.hasExtraHeaders
      && stored.addressChanged && !(draft.extraHeaders || '').trim();
    if (form.showApiKey) {
      if (draft.removeApiKey && stored.hasKey) {
        lines.push(t('settings.models.row.keyWillBeRemoved'));
      } else if (keyDropped) {
        lines.push(t(headersDropped
          ? 'settings.models.row.secretsDroppedByAddress'
          : 'settings.models.row.keyDroppedByAddress'));
      } else if (stored.keyUnreadable && !draft.apiKey) {
        lines.push(t('settings.models.row.keyUndecryptable'));
      } else if (stored.hasKey && !draft.apiKey) {
        lines.push(t('settings.models.row.keyStored'));
      } else if (draft.apiKey) {
        lines.push(t('settings.models.row.keyWillBeSet'));
      } else if (form.apiKeyOptional) {
        // Kein Key ist hier ein gueltiger Zustand und soll auch so dastehen.
        lines.push(t('settings.models.row.noKey'));
      }
    } else if (pv.configured && !form.account) {
      lines.push(t('settings.models.row.configured'));
    }
    if (form.showExtraHeaders) {
      if (draft.removeExtraHeaders && stored.hasExtraHeaders) {
        lines.push(t('settings.models.row.headersWillBeRemoved'));
      } else if ((draft.extraHeaders || '').trim()) {
        lines.push(t('settings.models.row.headersWillBeSet'));
      } else if (headersDropped) {
        if (!keyDropped) lines.push(t('settings.models.row.headersDroppedByAddress'));
      } else if (stored.hasExtraHeaders) {
        lines.push(t('settings.models.row.headersStored'));
      }
    }
    setProviderStatus(lines.join(' · '), false);
  }

  function renderDraftPresetList() {
    if (!prefModelList) return;
    void modelPricesSettings.refresh();
    prefModelList.innerHTML = '';
    const empty = settingsDraftPresets.length === 0;
    prefListEmpty.classList.toggle('hidden', !empty);
    const editSvg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4Z"/></svg>';
    const trashSvg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>';

    for (const pr of settingsDraftPresets) {
      const pv = findProviderView(pr.providerId);
      if (!pv) continue;
      const li = document.createElement('li');

      const row = document.createElement('div');
      row.className = 'settings-pref-row-inner';
      row.dataset.presetId = pr.id;
      if (pr.menuVisible === false) row.setAttribute('data-pref-menu-off', 'true');
      else row.removeAttribute('data-pref-menu-off');

      const main = document.createElement('div');
      main.className = 'settings-pref-main';
      const title = document.createElement('strong');
      // No `lang`: the title holds the provider name in the interface language
      // ("OpenAI-kompatibel") or a name the user gave it (CR-B14-08).
      // The buttons below are named after what the row shows, not after the
      // label stored with the draft: that one keeps the language it was made in.
      const rowTitle = draftRowTitle(pr);
      title.textContent = rowTitle;
      const detail = document.createElement('span');
      detail.className = presetDetailClassForDraft(pr);
      detail.textContent = presetSublabelForDraft(pr);
      main.appendChild(title);
      main.appendChild(detail);

      const actions = document.createElement('div');
      actions.className = 'settings-pref-actions';

      // The same native switch as the instant settings (#336). Its name stays
      // put and says what "on" means; whether it is on is the checked state.
      const sw = document.createElement('input');
      sw.type = 'checkbox';
      sw.className = 'ds-switch';
      sw.setAttribute('role', 'switch');
      sw.checked = pr.menuVisible !== false;
      sw.setAttribute('aria-label', t('settings.models.row.visible', { name: rowTitle }));
      sw.dataset.presetId = pr.id;

      const rm = document.createElement('button');
      rm.type = 'button';
      rm.className = 'settings-icon-trash';
      rm.setAttribute(
        'aria-label',
        t('settings.models.row.remove', { name: rowTitle })
      );
      rm.dataset.presetId = pr.id;
      rm.innerHTML = trashSvg;

      // Bearbeiten (Issue #202): Seit die Verbindung zur Zeile gehoert, muss
      // sich eine bestehende Zeile aendern lassen. Ein eigener Knopf statt
      // einer klickbaren Zeile — die Zeile traegt schon Schalter und
      // Papierkorb, und ineinander verschachtelte Bedienelemente sind fuer
      // Tastatur und Screenreader kaputt.
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.className = 'settings-icon-edit';
      edit.setAttribute('aria-label', t('settings.models.row.edit', { name: rowTitle }));
      edit.dataset.editPresetId = pr.id;
      edit.innerHTML = editSvg;

      actions.appendChild(edit);
      actions.appendChild(sw);
      actions.appendChild(rm);
      row.appendChild(main);
      row.appendChild(actions);
      li.appendChild(row);
      prefModelList.appendChild(li);
    }
    renderDelegateModelSelect();
  }

  /**
   * The choice of model for delegated tasks (#1477): the chat's own, or one
   * of the entries switched on above. An entry switched off or removed in
   * the draft leaves the list, and the choice falls back to the chat's
   * model — which is what a task would run on then anyway.
   */
  function renderDelegateModelSelect() {
    if (!selectDelegateModel) return;
    const option = (label, value) => {
      const node = document.createElement('option');
      node.value = value;
      node.textContent = label;
      return node;
    };
    const options = [option(t('settings.delegateModel.sameAsChat'), '')];
    for (const pr of settingsDraftPresets) {
      if (pr.menuVisible === false) continue;
      options.push(option(draftRowTitle(pr), pr.id));
    }
    selectDelegateModel.replaceChildren(...options);
    const known = options.some((option) => option.value === delegatePresetDraft);
    selectDelegateModel.value = known ? delegatePresetDraft : '';
  }

  function renderSkillList() {
    if (!settingsSkillList) return;
    // A redraw (file watcher, "Reload skills", a language change) replaces
    // every node. The control that had the focus gets it back, found by the
    // skill's name, and an open description stays open (CR-B14-07).
    const focused = settingsSkillList.contains(document.activeElement) ? document.activeElement : null;
    const focusName = focused?.closest('li[data-skill-item]')?.dataset.skillItem ?? null;
    const focusOn = focused?.closest('[data-skill-make-global]') ? 'action'
      : focused?.closest('.settings-skill-item__summary') ? 'summary' : 'checkbox';
    const expanded = new Set(
      [...settingsSkillList.querySelectorAll('li.settings-tool-row--open[data-skill-item]')]
        .map((li) => li.dataset.skillItem)
    );
    settingsSkillList.innerHTML = '';
    settingsSkillListEmpty?.classList.toggle('hidden', settingsSkillCatalog.length > 0);

    for (const source of SKILL_SOURCE_ORDER) {
      const group = settingsSkillCatalog.filter((skill) => skill.source === source);
      if (group.length === 0) continue;

      const heading = document.createElement('li');
      heading.className = 'settings-skill-group';
      heading.textContent = SKILL_SOURCE_LABEL_KEYS[source] ? t(SKILL_SOURCE_LABEL_KEYS[source]) : source;
      settingsSkillList.appendChild(heading);

      for (const skill of group) {
        settingsSkillList.appendChild(renderSkillItem(skill, expanded.has(skill.name)));
      }
    }
    if (focusName !== null) restoreSkillFocus(focusName, focusOn);
  }

  /**
   * Focus back onto a redrawn skill row, on the control it was on: the
   * checkbox, the summary or "Make global" (#764). A control the row no longer
   * has hands it to the summary; a skill that is gone, to "Reload skills".
   */
  function restoreSkillFocus(name, on = 'checkbox') {
    const li = settingsSkillList.querySelector(`li[data-skill-item="${CSS.escape(name)}"]`);
    const checkbox = li?.querySelector('input[type="checkbox"]:not(:disabled)');
    const summary = li?.querySelector('.settings-skill-item__summary');
    const action = li?.querySelector('button[data-skill-make-global]:not(:disabled)');
    const preferred = on === 'action' ? action || summary : on === 'summary' ? summary : checkbox;
    const target = preferred || checkbox || summary || btnReloadSkills;
    target?.focus();
  }

  let skillBodyId = 0;
  /** Where the open workspace differs from the ticked skills (#1581). */
  let skillScopeHints = NO_SCOPE_HINTS;

  function isUsableSkill(skill) {
    return skill.status === SKILL_STATUS.ACTIVE || skill.status === SKILL_STATUS.AVAILABLE;
  }

  function renderSkillItem(skill, open = false) {
    const li = document.createElement('li');
    li.className = 'settings-tool-item';
    li.dataset.skillItem = skill.name;
    const usable = isUsableSkill(skill);

    const label = document.createElement('label');
    label.className = 'modal-checkbox settings-tool-item__checkbox';

    const input = document.createElement('input');
    input.type = 'checkbox';
    input.dataset.skillName = skill.name;
    input.checked = usable && settingsActiveSkillsDraft.has(skill.name);
    input.disabled = !usable;

    const main = document.createElement('span');
    main.className = 'settings-tool-item__main';
    const name = document.createElement('code');
    name.className = 'settings-tool-item__name';
    name.setAttribute('lang', APP_LOCALES.EN);
    name.textContent = skill.name;
    main.appendChild(name);

    if (!usable) {
      const badge = document.createElement('span');
      badge.className = 'settings-tool-item__badge';
      badge.textContent = skill.status === SKILL_STATUS.SHADOWED ? t('settings.rules.state.shadowed') : t('settings.rules.state.invalid');
      if (skill.detail) badge.title = tMessage(skill.detail);
      main.appendChild(badge);
    }

    label.appendChild(input);
    label.appendChild(main);
    li.appendChild(label);

    // The tick is the base kit; the open workspace may add the skill or
    // leave it out (#1581).
    const scopeHint = scopeHintElement(skillScopeHints.skills.get(skill.name), skillScopeHints.name);
    if (scopeHint) {
      scopeHint.classList.add('settings-scope-hint--skill');
      li.appendChild(scopeHint);
    }

    const detailText = usable ? skill.description : tMessage(skill.detail) || skill.description;
    if (!detailText && !skill.path) return li;

    // Wie im Tool-Katalog (Issue #98/#104): in der Zeile steht eine Zeile
    // Kurztext, Beschreibung und Pfad kommen erst beim Aufklappen.
    const bodyId = `skill-desc-${skillBodyId += 1}`;
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'settings-tool-row__summary settings-skill-item__summary';
    toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    toggle.setAttribute('aria-controls', bodyId);
    li.classList.toggle('settings-tool-row--open', open);

    const shortEl = document.createElement('span');
    shortEl.className = 'settings-tool-row__short';
    shortEl.textContent = detailText || skill.path;
    toggle.appendChild(shortEl);
    toggle.insertAdjacentHTML('beforeend', CHEVRON_ICON_HTML);
    li.appendChild(toggle);

    const body = document.createElement('div');
    body.className = 'settings-skill-item__body';
    body.id = bodyId;
    body.hidden = !open;
    if (detailText) {
      const desc = document.createElement('p');
      desc.className = 'settings-tool-item__desc';
      desc.textContent = detailText;
      body.appendChild(desc);
    }
    if (skill.path) {
      const pathEl = document.createElement('p');
      pathEl.className = 'settings-tool-item__desc settings-skill-item__path';
      pathEl.textContent = skill.path;
      body.appendChild(pathEl);
    }
    if (usable && skill.source === SKILL_SOURCES.WORKSPACE_AGENTS && typeof api.makeSkillGlobal === 'function') {
      body.appendChild(renderMakeGlobalAction(skill));
    }
    li.appendChild(body);

    toggle.addEventListener('click', () => {
      const open = toggle.getAttribute('aria-expanded') === 'true';
      toggle.setAttribute('aria-expanded', open ? 'false' : 'true');
      body.hidden = open;
      li.classList.toggle('settings-tool-row--open', !open);
    });

    return li;
  }

  /**
   * "Make global" under a skill of the open folder (#764). The button only
   * names the skill; main confirms natively with both paths and moves it. Once
   * moved, the skill is drawn under its new source with the focus on its row —
   * the button it was on is gone, since a global skill has none.
   */
  /** Skills whose move is under way: a redraw meanwhile keeps their button off. */
  const makingGlobal = new Set();

  function renderMakeGlobalAction(skill) {
    const actions = document.createElement('div');
    actions.className = 'settings-skill-item__actions';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn-secondary';
    button.dataset.skillMakeGlobal = skill.name;
    button.textContent = t('settings.skills.makeGlobal');
    button.setAttribute('aria-label', t('settings.skills.makeGlobal.label', { name: skill.name }));
    button.disabled = makingGlobal.has(skill.name);
    button.addEventListener('click', async () => {
      if (makingGlobal.has(skill.name)) return;
      makingGlobal.add(skill.name);
      button.disabled = true;
      let result = null;
      try {
        result = await api.makeSkillGlobal(skill.name);
      } catch {
        result = null;
      } finally {
        makingGlobal.delete(skill.name);
      }
      if (result?.ok) {
        await refreshSkillCatalogKeepingSelection({ reload: true });
        restoreSkillFocus(skill.name, 'summary');
        return;
      }
      // Cancelled or refused: main has said why in its own dialog. A skill
      // that is gone in the meantime leaves the list with the next redraw.
      if (!result?.cancelled) await refreshSkillCatalogKeepingSelection({ reload: true });
      const again = settingsSkillList.querySelector(`button[data-skill-make-global="${CSS.escape(skill.name)}"]`);
      if (again) {
        again.disabled = false;
        again.focus();
      } else {
        restoreSkillFocus(skill.name, 'summary');
      }
    });
    actions.appendChild(button);
    return actions;
  }

  function adoptSkillCatalog(result) {
    // An unreadable catalogue is not an empty selection: Apply would switch
    // off every skill, the system skills included (CR-B14-06).
    settingsSkillCatalogLoaded = Array.isArray(result?.skills);
    settingsSkillCatalog = Array.isArray(result?.skills) ? result.skills : [];
    // Der Katalog kennt bereits die Voreinstellung (System-Skills an), wenn in
    // den Prefs noch nichts gespeichert ist — daher den Entwurf daraus ableiten.
    settingsActiveSkillsDraft = new Set(
      settingsSkillCatalog
        .filter((skill) => skill.status === SKILL_STATUS.ACTIVE)
        .map((skill) => skill.name)
    );
    renderSkillList();
  }

  async function loadSkillCatalog({ reload = false } = {}) {
    try {
      // Der Workspace-Root kommt aus dem Main-Prozess (Issue #68).
      const call = reload ? api.reloadSkills : api.getSkillCatalog;
      const [result, hints] = await Promise.all([
        typeof call === 'function' ? call() : null,
        readWorkspaceScopeHints(api, appStore.rootPath || null),
      ]);
      skillScopeHints = hints;
      adoptSkillCatalog(result);
    } catch {
      adoptSkillCatalog(null);
    }
  }

  /**
   * Katalog neu holen, ohne die noch nicht gespeicherten Haekchen zu
   * verlieren — sowohl fuer „Skills neu laden“ als auch fuer die Meldung des
   * Datei-Watchers (Issue #126).
   *
   * `reload` leert zusaetzlich den Scan-Cache im Main. Beim Watcher ist das
   * schon passiert, beim Knopfdruck ist es der ganze Zweck.
   */
  async function refreshSkillCatalogKeepingSelection({ reload = false } = {}) {
    const previous = new Set(settingsActiveSkillsDraft);
    const wasUsable = new Set(settingsSkillCatalog.filter(isUsableSkill).map((skill) => skill.name));
    await loadSkillCatalog({ reload });
    // The fresh catalogue starts from what is saved. A skill that was
    // already usable keeps what the user has ticked *or unticked* since; only
    // a skill new to the list takes the saved state (CR-B14-09).
    for (const skill of settingsSkillCatalog) {
      if (!wasUsable.has(skill.name) || !isUsableSkill(skill)) continue;
      if (previous.has(skill.name)) settingsActiveSkillsDraft.add(skill.name);
      else settingsActiveSkillsDraft.delete(skill.name);
    }
    renderSkillList();
  }

  /** The tool that starts this kind of process, as the catalogue says (#1008). */
  function executionToolName(kind) {
    return settingsToolCatalog.find((tool) => tool?.execution === kind)?.name || '';
  }

  async function loadToolCatalog() {
    try {
      const result = typeof api.getToolCatalog === 'function' ? await api.getToolCatalog() : null;
      settingsToolCatalog = Array.isArray(result?.tools) ? result.tools : [];
    } catch {
      settingsToolCatalog = [];
    }
  }

  function setWebSearchStatus(text, isError = false) {
    if (!webSearchStatusEl) return;
    webSearchStatusEl.textContent = text || '';
    webSearchStatusEl.classList.toggle('error', !!isError);
  }

  /**
   * Draws the web search card from what main last reported. `keepInput`
   * leaves a typed key that is not saved yet in its field: a language change
   * only rewords the card (CR-B14-09).
   */
  function syncWebSearchUI({ keepInput = false } = {}) {
    if (!inputWebSearchKey) return;
    if (!keepInput) inputWebSearchKey.value = '';
    const provider = WEB_SEARCH_PROVIDERS.includes(webSearchProvider) ? webSearchProvider : 'tavily';
    const chatgptReady = webSearchChatGpt.signedIn && webSearchChatGpt.eligible;
    for (const radio of choiceWebSearchProvider?.querySelectorAll('input[type="radio"]') || []) {
      radio.checked = radio.value === provider;
      // The plan is chosen only while its sign-in holds; chosen already, it
      // stays checked so the card can say why it does not search (#1597).
      if (radio.value === 'chatgptPlan') radio.disabled = !chatgptReady && provider !== 'chatgptPlan';
    }
    const place = t('settings.nav.models');
    if (webSearchChatGptHint) {
      const showHint = !chatgptReady && provider !== 'chatgptPlan';
      webSearchChatGptHint.classList.toggle('hidden', !showHint);
      webSearchChatGptHint.textContent = !showHint ? ''
        : webSearchChatGpt.signedIn
          ? t('settings.webSearch.chatgpt.hintNotEligible')
          : t('settings.webSearch.chatgpt.hint', { place });
    }
    // No key for the plan: the key field and its buttons step aside.
    webSearchKeyGroup?.classList.toggle('hidden', provider === 'chatgptPlan');
    webSearchActions?.classList.toggle('hidden', provider === 'chatgptPlan');
    if (provider === 'chatgptPlan') {
      if (webSearchStateUnknown) setWebSearchStatus(t('settings.webSearch.status.loadFailed'), true);
      else if (chatgptReady) {
        setWebSearchStatus(t('settings.webSearch.status.chatgpt.ready', { email: webSearchChatGpt.email || 'ChatGPT' }));
      } else if (webSearchChatGpt.signedIn) setWebSearchStatus(t('settings.webSearch.status.chatgpt.notEligible'), true);
      else setWebSearchStatus(t('settings.webSearch.status.chatgpt.signedOut', { place }), true);
      return;
    }
    const name = WEB_SEARCH_PROVIDER_NAMES[provider];
    if (labelWebSearchKey) labelWebSearchKey.textContent = t('settings.webSearch.key.label', { provider: name });
    inputWebSearchKey.placeholder = webSearchHasKey ? t('settings.webSearch.key.stored') : WEB_SEARCH_KEY_PLACEHOLDERS[provider];
    // With the state unknown, removing stays possible: removing a key that is
    // not there costs nothing.
    if (btnWebSearchClear) btnWebSearchClear.disabled = !webSearchHasKey && !webSearchStateUnknown;
    if (!webSearchEncryption) {
      if (btnWebSearchSave) btnWebSearchSave.disabled = true;
      setWebSearchStatus(
        t('settings.webSearch.status.noEncryption'),
        true,
      );
      return;
    }
    if (btnWebSearchSave) btnWebSearchSave.disabled = false;
    if (webSearchStateUnknown) {
      setWebSearchStatus(t('settings.webSearch.status.loadFailed'), true);
      return;
    }
    if (webSearchHasKey) {
      setWebSearchStatus(t('settings.webSearch.status.present', { provider: name }));
      return;
    }
    // The key of the other provider is still there: say so, or switching
    // looks like it threw it away.
    const other = Object.keys(WEB_SEARCH_PROVIDER_NAMES).find((id) => id !== provider && webSearchKeys[id] === true);
    const missing = t('settings.webSearch.status.missing', { provider: name });
    setWebSearchStatus(other
      ? `${missing} ${t('settings.webSearch.status.otherKey', { other: WEB_SEARCH_PROVIDER_NAMES[other] })}`
      : missing);
  }

  /** Takes over what main reported: the chosen provider and its keys. */
  function takeWebSearchState(state) {
    if (typeof state?.provider === 'string' && WEB_SEARCH_PROVIDERS.includes(state.provider)) webSearchProvider = state.provider;
    if (state?.keys && typeof state.keys === 'object') webSearchKeys = { ...state.keys };
    webSearchHasKey = state?.keys && typeof state.keys === 'object'
      ? webSearchKeys[webSearchProvider] === true
      : state?.hasApiKey === true;
  }

  function setImageGenerationStatus(text, isError = false) {
    if (!imageGenerationStatusEl) return;
    imageGenerationStatusEl.textContent = text || '';
    imageGenerationStatusEl.classList.toggle('error', !!isError);
  }

  /** Draws the image generation card from the state, the draft and the list. */
  function syncImageGenerationUI() {
    if (!selectImageModel) return;
    const state = imageGenerationState;
    const hasKey = state?.hasApiKey === true;
    const defaultModel = state?.defaultModel || '';
    const ids = new Set(listedImageModels || []);
    // The stored choice stays selectable even when the list does not name it
    // (not loaded yet, or the key lost access): dropping it silently would
    // change the model on the next Apply.
    if (imageModelDraft) ids.add(imageModelDraft);
    ids.delete(defaultModel);
    const options = [{ value: '', label: defaultModel ? t('settings.imageGeneration.model.default', { model: defaultModel }) : '—' }];
    for (const id of [...ids].sort((a, b) => a.localeCompare(b))) options.push({ value: id, label: id });
    selectImageModel.replaceChildren(...options.map(({ value, label }) => {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = label;
      return option;
    }));
    selectImageModel.value = imageModelDraft;
    selectImageModel.disabled = !hasKey;
    const place = t('settings.nav.models');
    if (imageGenerationStateUnknown) {
      setImageGenerationStatus(t('settings.imageGeneration.status.loadFailed'), true);
    } else if (!hasKey) {
      setImageGenerationStatus(t('settings.imageGeneration.status.missing', { place }));
    } else if (imageModelListing) {
      setImageGenerationStatus(t('settings.imageGeneration.status.loading'));
    } else if (imageModelListError) {
      setImageGenerationStatus(
        t('settings.imageGeneration.status.listFailed', { reason: tMessage(imageModelListError) || '' }),
        true,
      );
    } else {
      setImageGenerationStatus(t('settings.imageGeneration.status.present', { place }));
    }
  }

  async function loadImageGenerationState() {
    let state = null;
    try {
      state = typeof api.getImageGenerationState === 'function' ? await api.getImageGenerationState() : null;
    } catch {
      state = null;
    }
    imageGenerationStateUnknown = !state || typeof state !== 'object' || state.available === false;
    imageGenerationState = imageGenerationStateUnknown ? null : state;
    syncImageGenerationUI();
  }

  /**
   * Asks OpenAI which image models the key reaches — once per opening of the
   * dialog, and only when the Tools section is shown: the request carries the
   * key, so nobody who never looks at the card pays for it.
   */
  function listImageModelsOnce() {
    if (listedImageModels || imageModelListing || imageModelListError) return;
    if (imageGenerationState?.hasApiKey !== true || typeof api.listImageModels !== 'function') return;
    const generation = openGeneration;
    imageModelListing = Promise.resolve()
      .then(() => api.listImageModels())
      .catch((err) => ({ error: invokeErrorDetail(err) }))
      .then((result) => {
        if (generation !== openGeneration) return;
        imageModelListing = null;
        if (Array.isArray(result?.models)) listedImageModels = result.models;
        else imageModelListError = result?.error || '';
        syncImageGenerationUI();
      });
    syncImageGenerationUI();
  }

  selectImageModel?.addEventListener('change', () => {
    imageModelDraft = selectImageModel.value || '';
  });

  function describePythonState(state) {
    if (state?.loadFailed) {
      return { text: t('settings.python.status.loadFailed'), isError: true };
    }
    if (!state || state.available === false) {
      return { text: t('settings.python.status.unavailable'), isError: true };
    }
    if (!state.found) {
      const reason = state.error ? ` (${tMessage(state.error)})` : '';
      if (state.source === 'workspace') {
        return { text: t('settings.python.status.workspaceStartFailed', { reason }), isError: true };
      }
      return state.source === 'override'
        ? { text: t('settings.python.status.startFailed', { reason }), isError: true }
        : { text: t('settings.python.status.notFound', { reason }), isError: true };
    }
    // The check runs for the open folder, which can have an interpreter of its own (#1582).
    const wo = t(state.source === 'workspace' ? 'settings.python.status.workspace'
      : state.source === 'override' ? 'settings.python.status.custom' : 'settings.python.status.found');
    const version = state.version ? ` — ${state.version}` : '';
    // Woher der PATH kam, gehoert sichtbar dazu (Issue #111): aus dem Finder
    // gestartet faende die App sonst still einen anderen Python als im
    // Terminal, und niemand koennte sich erklaeren, warum.
    const woher = state.pathSource === 'login-shell'
      ? t('settings.python.status.pathFromProfile')
      : '';
    const params = { where: wo, command: state.command, version, origin: woher };
    return {
      text: t(state.enabled ? 'settings.python.status.enabled' : 'settings.python.status.disabled', params),
    };
  }

  function setPythonStatus({ text, isError = false }) {
    if (!pythonStatusEl) return;
    pythonStatusEl.textContent = text || '';
    pythonStatusEl.classList.toggle('error', !!isError);
  }

  async function loadPythonState() {
    let state = null;
    try {
      state = typeof api.getPythonState === 'function' ? await api.getPythonState() : null;
    } catch {
      // The check itself failed — not the same as "not in this installation" (#1002).
      state = { loadFailed: true };
    }
    pythonReady = state?.found === true && state?.enabled === true;
    setPythonStatus(describePythonState(state));
    showInterpreterHint(state);
    pythonSandboxState = state?.sandbox || null;
    syncExecutionTools();
  }

  /**
   * The field holds the base kit's interpreter; the open workspace may run
   * Python with one of its own (#1582). Said under the field, as the other
   * places say where a workspace differs.
   */
  function showInterpreterHint(state) {
    const group = inputPythonInterpreter?.closest('.modal-field-group');
    if (!group) return;
    group.querySelector('.settings-scope-hint--interpreter')?.remove();
    const root = appStore.rootPath || null;
    if (state?.source !== 'workspace' || !root || !state.command) {
      inputPythonInterpreter.removeAttribute('aria-describedby');
      return;
    }
    const hint = interpreterHintElement(basenameOf(root) || root, state.command);
    if (!hint) return;
    hint.id = 'settings-python-interpreter-scope';
    group.append(hint);
    inputPythonInterpreter.setAttribute('aria-describedby', hint.id);
  }

  /** Both isolation lines; a workspace without sandbox says so in each (#357). */
  function renderSandboxLines() {
    const workspaceDisabled = toolPermissions?.get?.()?.workspaceSandboxDisabled === true;
    setSandboxStatus(pythonSandboxEl, describeSandboxStatus(pythonSandboxState, pythonReady, { workspaceDisabled }));
    setSandboxStatus(shellSandboxEl, describeSandboxStatus(shellSandboxState, shellReady, { workspaceDisabled }));
  }

  /** After a tool state arrived: the isolation lines. */
  function syncExecutionTools() {
    renderSandboxLines();
  }

  /** Isolation line under a tool's status (#329); hidden when there is nothing to say. */
  function setSandboxStatus(el, status) {
    if (!el) return;
    el.hidden = !status;
    el.textContent = status?.text || '';
    el.classList.toggle('warning', status?.isWarning === true);
  }

  function describeShellState(state) {
    if (state?.loadFailed) {
      return { text: t('settings.shell.status.loadFailed'), isError: true };
    }
    if (!state || state.available === false) {
      return { text: t('settings.shell.status.unavailable'), isError: true };
    }
    if (!state.found) {
      const reason = state.error ? ` (${tMessage(state.error)})` : '';
      return { text: t('settings.shell.status.notFound', { reason }), isError: true };
    }
    // Login-Shell heisst: dein Profil wird gelesen, Homebrew & Co. sind da.
    // Interaktiv erkannt heisst zusaetzlich: auch `.zshrc` war dabei (#111).
    const wie = state.login ? t('settings.shell.status.asLoginShell') : '';
    const path = state.path
      ? t(state.interactive ? 'settings.shell.status.loginShell' : 'settings.shell.status.plainShell')
      : '';
    const wo = t('settings.shell.status.found', { shell: `${state.label || state.command}${wie}${path}` });
    return {
      text: t(state.enabled ? 'settings.shell.status.enabled' : 'settings.shell.status.disabled', { where: wo }),
    };
  }

  function setShellStatus({ text, isError = false }) {
    if (!shellStatusEl) return;
    shellStatusEl.textContent = text || '';
    shellStatusEl.classList.toggle('error', !!isError);
  }

  async function loadShellState() {
    let state = null;
    try {
      state = typeof api.getShellState === 'function' ? await api.getShellState() : null;
    } catch {
      // The check itself failed — not the same as "not in this installation" (#1002).
      state = { loadFailed: true };
    }
    shellReady = state?.found === true && state?.enabled === true;
    setShellStatus(describeShellState(state));
    shellSandboxState = state?.sandbox || null;
    syncExecutionTools();
  }

  async function loadWebSearchState() {
    let state = null;
    try {
      state = typeof api.getWebSearchState === 'function' ? await api.getWebSearchState() : null;
    } catch {
      state = null;
    }
    // No answer is not "no key": the card says the state is unknown rather
    // than inviting a key that may well be stored (CR-B14-09).
    webSearchStateUnknown = !state || typeof state !== 'object';
    if (webSearchStateUnknown) webSearchHasKey = false;
    else takeWebSearchState(state);
    // Whether a key can be stored is the platform's, read once at start (#1156).
    webSearchEncryption = appStore.llmState.platformCapabilities?.secureStorage !== false;
    await loadWebSearchChatGpt();
    syncWebSearchUI();
  }

  /**
   * What the ChatGPT account says, for the plan's choice (#1597). The account
   * gives a status only, never a token.
   * @param {any} status
   */
  function takeChatGptStatus(status) {
    webSearchChatGpt = {
      signedIn: status?.state === 'signedIn' && status?.planUsage === true,
      eligible: status?.error !== 'notEligible',
      email: typeof status?.email === 'string' ? status.email : '',
    };
  }

  async function loadWebSearchChatGpt() {
    if (typeof api.chatgptAccount?.status !== 'function') return;
    try {
      takeChatGptStatus(await api.chatgptAccount.status());
    } catch {
      // Unreadable is not signed in: the plan stays unselectable.
      takeChatGptStatus(null);
    }
  }

  // A sign-in or sign-out elsewhere (the model dialog) redraws the card.
  api.chatgptAccount?.onStatus?.((status) => {
    takeChatGptStatus(status);
    syncWebSearchUI({ keepInput: true });
  });

  async function saveWebSearchApiKey(value) {
    if (typeof api.setWebSearchApiKey !== 'function') return;
    let result = null;
    try {
      result = await api.setWebSearchApiKey(value, webSearchProvider);
    } catch (e) {
      setWebSearchStatus(tMessage(invokeErrorMessage(e, 'settings.webSearch.saveFailed')), true);
      return;
    }
    if (!result?.ok) {
      setWebSearchStatus(tMessage(result?.error) || t('settings.webSearch.saveFailed'), true);
      return;
    }
    takeWebSearchState(result);
    webSearchStateUnknown = false;
    syncWebSearchUI();
    // Without a key web_search is not offered; the Security page says so.
    void securityPanel.refresh();
  }

  // Choosing the provider takes effect at once, like the theme; the typed key
  // stays in the field — it may well be the one for the provider just picked.
  choiceWebSearchProvider?.addEventListener('change', async (event) => {
    const wanted = event.target?.value;
    if (!WEB_SEARCH_PROVIDERS.includes(wanted) || wanted === webSearchProvider) return;
    const previous = webSearchProvider;
    let result = null;
    try {
      result = typeof api.setWebSearchProvider === 'function' ? await api.setWebSearchProvider(wanted) : null;
    } catch (e) {
      result = { ok: false, error: invokeErrorMessage(e, 'settings.webSearch.providerFailed') };
    }
    if (!result?.ok) {
      webSearchProvider = previous;
      syncWebSearchUI({ keepInput: true });
      setWebSearchStatus(tMessage(result?.error) || t('settings.webSearch.providerFailed'), true);
      return;
    }
    takeWebSearchState(result);
    webSearchStateUnknown = false;
    syncWebSearchUI({ keepInput: true });
    // The Security page names the provider the query goes to.
    securityPanel.refresh().catch(() => {
      // The page reads the state again when it is opened; the switch itself is done.
    });
  });

  btnWebSearchSave?.addEventListener('click', () => {
    const value = String(inputWebSearchKey?.value ?? '').trim();
    if (!value) {
      setWebSearchStatus(t('settings.webSearch.needKey'), true);
      return;
    }
    saveWebSearchApiKey(value);
  });

  btnWebSearchClear?.addEventListener('click', () => {
    saveWebSearchApiKey('');
  });

  /**
   * A link on the Security page (#448): open the section and bring the card
   * into view, its heading focused. A card hidden in the current state (the
   * sandbox while execution is off) falls back to the one that explains it.
   */
  function navigateToSetting(panelKey, targetId, fallbackId = null) {
    activateSettingsPanel(panelKey);
    const visible = (node) => !!node && !node.closest('[hidden], .hidden');
    let target = document.getElementById(targetId);
    if (!visible(target) && fallbackId) target = document.getElementById(fallbackId);
    if (!visible(target)) target = document.getElementById(`tab-settings-${panelKey}`);
    if (!target) return;
    if (target.tabIndex < 0 && !target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
    try {
      target.scrollIntoView({ block: 'start' });
    } catch { /* happy-dom and older engines */ }
    target.focus();
  }

  /**
   * "Tools › Security": an entry of the group Tools is named with the group
   * (#1119), as the menu paths in the manual name it.
   */
  function settingsPanelHeading(panelKey) {
    return settingsPageName(panelKey);
  }

  /**
   * Tools › Security with the open workspace selected (#1119), from the line
   * on Tools › Autonomy — and from the folder shield, the approval card and
   * the blocked-resource box through `openSettingsModal`.
   */
  function openSandboxPage(target = 'sandbox') {
    activateSettingsPanel('sandbox');
    return toolSecurityPanel.reveal(target).catch(reportSandboxPageFailure);
  }

  /** The page could not be drawn; it says so where its error line sits. */
  function reportSandboxPageFailure(error) {
    const line = document.getElementById('settings-sandbox-error');
    if (!line) return;
    line.textContent = error?.message || t('settings.permissions.unreadable');
    line.classList.remove('hidden');
  }

  function activateSettingsPanel(requestedKey) {
    // The skills moved onto the knowledge page (#1278): the old key opens it
    // at its procedures.
    const panelKey = requestedKey === 'skills' ? 'memory' : requestedKey;
    if (requestedKey === 'skills') requestAnimationFrame(() => document.getElementById('knowledge-section-skills')?.scrollIntoView({ block: 'start' }));
    document.querySelectorAll('.settings-panel').forEach((p) => {
      const on = p.id === `panel-settings-${panelKey}`;
      p.classList.toggle('settings-panel--active', on);
      p.hidden = !on;
      p.toggleAttribute('hidden', !on);
    });
    settingsNavTabs.forEach((tab) => {
      const on = tab.dataset.settingsPanel === panelKey;
      tab.setAttribute('aria-selected', on ? 'true' : 'false');
      tab.tabIndex = on ? 0 : -1;
    });
    activePanelKey = SETTINGS_NAV_KEYS.includes(panelKey) ? panelKey : 'models';
    settingsPanelHeadingEl.textContent = settingsPanelHeading(activePanelKey);
    panelHelpButton.dataset.manualHelp = `panel.${activePanelKey}`;
    settingsHelp.refresh();
    // A tool switched in Tools a moment ago changes the page: read it again
    // whenever it comes into view.
    if (activePanelKey === 'security' && !modalSettings.classList.contains('hidden')) void securityPanel.refresh();
    if (activePanelKey === 'sandbox' && !modalSettings.classList.contains('hidden')) toolSecurityPanel.open().catch(reportSandboxPageFailure);
    if (activePanelKey === 'tools' && !modalSettings.classList.contains('hidden')) listImageModelsOnce();
    if (activePanelKey === 'remote' && !modalSettings.classList.contains('hidden')) {
      remoteAccessSettings.open().catch((error) => console.error('[settings] the remote access panel could not be drawn:', error));
    }
    const applyHint = document.getElementById('settings-apply-hint');
    if (applyHint) {
      let hintKey = APPLY_HINT_KEYS.deferred;
      if (IMMEDIATE_PANELS.has(activePanelKey)) hintKey = APPLY_HINT_KEYS.immediate;
      else if (APPLY_HINT_KEYS[activePanelKey]) hintKey = APPLY_HINT_KEYS[activePanelKey];
      // The key moves into the attribute so that a language change with the
      // dialog open hits the same hint in the new language.
      applyHint.setAttribute('data-i18n-html', hintKey);
      applyHint.innerHTML = t(hintKey);
    }
  }

  function setupDraftFromServerState() {
    const raw = appStore.llmState.presets || [];
    try {
      settingsDraftPresets = structuredClone(raw);
    } catch {
      settingsDraftPresets = JSON.parse(JSON.stringify(raw));
    }
    settingsDraftActivePresetId =
      appStore.llmState.activePresetId || settingsDraftPresets[0]?.id || null;
    hydrateCredentialDraftFromLlmState();
    popupPresetFieldValues = {};
  }

  /**
   * Der gerade offene Unterdialog — es gibt inzwischen zwei („Modell
   * hinzufuegen" und MCP, Issue #109). Frueher stand hier fest das
   * Modell-Overlay; ein offener MCP-Dialog haette den Tab-Fokus dann in den
   * Dialog dahinter entkommen lassen.
   */
  function openNestedOverlay() {
    return [...document.querySelectorAll('.add-model-overlay')].find(
      (node) => !node.classList.contains('hidden')
    ) || null;
  }

  function getFocusableInSettingsModal() {
    const overlay = openNestedOverlay();
    if (overlay) {
      const nested = overlay.querySelector('.add-model-dialog');
      if (!nested) return [];
      return [...nested.querySelectorAll(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      )].filter((el) => el.offsetParent !== null);
    }
    const dlg = modalSettings.querySelector('.modal-dialog.settings-dialog');
    if (!dlg) return [];
    return [...dlg.querySelectorAll(
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )].filter((el) => {
      const inOverlay = !!el.closest('.add-model-overlay');
      return !inOverlay && el.offsetParent !== null;
    });
  }

  function handleModalKeydown(e) {
    if (e.key === 'Escape') {
      e.preventDefault();
      // Ein offener Unterdialog schliesst zuerst sich selbst. Fremde
      // Unterdialoge (MCP) behandeln Escape in ihrer eigenen Komponente und
      // stoppen das Ereignis vorher — hier kommt dann gar nichts mehr an.
      if (addModelOverlay && !addModelOverlay.classList.contains('hidden')) {
        closeAddModelOverlay();
        return;
      }
      if (openNestedOverlay()) return;
      closeSettingsModal();
      return;
    }
    if (e.key !== 'Tab') return;
    const focusable = getFocusableInSettingsModal();
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement;
    if (e.shiftKey && active === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && active === last) {
      e.preventDefault();
      first.focus();
    }
  }

  /**
   * Oeffnet das Popup. Mit `presetId` bearbeitet es eine bestehende Zeile
   * (Issue #202) — bei Verbindung je Eintrag der einzige Weg, Server-URL oder
   * Schluessel einer schon angelegten Zeile zu aendern.
   */
  function openAddModelOverlay({ presetId = null } = {}) {
    stashPopupCredentialInputs();
    popupEditPresetId = presetId;
    popupConnectionDraft = null;
    addModelOverlay.classList.remove('hidden');
    addModelOverlay.setAttribute('aria-hidden', 'false');
    renderProviderSelect();

    const row = presetId ? settingsDraftPresets.find((r) => r.id === presetId) : null;
    if (row) {
      selectProvider.value = row.providerId;
      const pv = findProviderView(row.providerId);
      if (usesPresetConnection(pv)) popupConnectionDraft = connectionDraftFromRow(pv, row);
    }
    const pid = selectProvider.value;
    syncPopupProviderUI(pid, true, { resetModel: true });
    if (row) {
      const pv = findProviderView(row.providerId);
      if (allowsManualModel(pv)) inputModel.value = row.model || '';
      else renderModelSelect(row.model || '', null, pv);
    }
    setDialogMode(!!row);
    // Beim Bearbeiten steht der Anbieter fest: Ein Wechsel waere ein anderer
    // Eintrag, kein bearbeiteter.
    selectProvider.disabled = !!row;
    focusFirstPopupField();
  }

  /**
   * Into the popup, onto its first field: the provider choice when adding,
   * the row's first field when editing, where the choice is disabled. Left
   * on the button behind the `aria-modal` popup, Tab would walk on in the
   * list behind it (CR-B14-07).
   */
  function focusFirstPopupField() {
    const dialog = addModelOverlay.querySelector('.add-model-dialog');
    const field = [...(dialog?.querySelectorAll('select, input, textarea') || [])]
      .find((el) => !el.disabled && el.type !== 'hidden' && !el.closest('.hidden, [hidden]'));
    field?.focus();
  }

  /** Beschriftungen des Popups: anlegen oder bearbeiten. */
  function setDialogMode(editing) {
    // The three strings depend on the mode, not on the markup — the key
    // therefore travels into `data-i18n` so that a language change with the
    // popup open does not lose the mode (epic #277).
    const setKey = (el, key, html = false) => {
      if (!el) return;
      el.setAttribute(html ? 'data-i18n-html' : 'data-i18n', key);
      if (html) el.innerHTML = t(key);
      else el.textContent = t(key);
    };
    setKey(addModelTitle, editing ? 'addModel.title.edit' : 'addModel.title.add');
    setKey(btnAddPresetRow, editing ? 'addModel.apply.edit' : 'addModel.apply');
    // Die Einleitung spricht sonst weiter vom Hinzufuegen, waehrend man
    // gerade eine bestehende Zeile aendert.
    setKey(addModelIntroLead, editing ? 'addModel.intro.edit' : 'addModel.intro.add', true);
  }

  let modelRequestGeneration = 0;
  function cancelModelListing() {
    modelRequestGeneration += 1;
    void api.cancelModelListing?.().catch(() => {});
    btnLoadModels.disabled = false;
    setModelStatus('');
  }

  function closeAddModelOverlay() {
    const wasOpen = !addModelOverlay.classList.contains('hidden');
    const editedPresetId = popupEditPresetId;
    cancelModelListing();
    modelNameCombobox.close();
    stashPopupCredentialInputs();
    popupEditPresetId = null;
    popupConnectionDraft = null;
    selectProvider.disabled = false;
    setDialogMode(false);
    addModelOverlay.classList.add('hidden');
    addModelOverlay.setAttribute('aria-hidden', 'true');
    if (!wasOpen) return;
    // Back to where the popup was opened from: an edited row's edit button —
    // redrawn by now, so found again by the row's id — otherwise "Add model"
    // (CR-B14-07).
    const editButton = editedPresetId
      ? prefModelList?.querySelector(`.settings-icon-edit[data-edit-preset-id="${CSS.escape(editedPresetId)}"]`)
      : null;
    (editButton || btnOpenAddModel)?.focus?.();
  }

  /**
   * @param {{ panel?: string, skillName?: string }} [request]
   *   Optionaler Sprung an eine bestimmte Stelle — heute aus der
   *   Token-Aufschlüsselung im Composer zum Schalter eines Skills (Issue #174).
   *   Der Knopf im Chat haengt direkt als Click-Handler dran und liefert ein
   *   Event; deshalb wird nur ein echtes Options-Objekt beachtet.
   */
  async function openSettingsModal(request) {
    const jump =
      request && typeof request === 'object' && typeof request.panel === 'string' ? request : null;
    const generation = ++openGeneration;
    // The list belongs to one opening: a key changed in the meantime may
    // reach other models.
    listedImageModels = null;
    imageModelListError = null;
    imageModelListing = null;
    // Every step below waits; a close or the next open in the meantime ends
    // this opening, and it touches nothing more (CR-B14-06).
    const stale = () => generation !== openGeneration;
    settingsReady = false;
    resetDrafts();
    stopChatVoiceListening();
    setModalError('');
    setProviderStatus('');
    setModelStatus('');
    // Apply waits for the whole sequence: until the skill catalogue is in, it
    // would send an empty selection, and after a failed load it would write
    // defaults over what is stored (CR-B14-06).
    btnSettingsSave.disabled = true;
    closeChatModelMenu(false);
    appStore.lastFocusBeforeModal = document.activeElement;
    modalSettings.classList.remove('hidden');
    modalSettings.setAttribute('aria-hidden', 'false');
    modalSettings.addEventListener('keydown', handleModalKeydown);
    // The section is chosen before the first wait, not after it: the dialog
    // is on screen from here, and a section picked while it is still loading
    // must not be switched back (#469).
    activateSettingsPanel(jump && SETTINGS_NAV_KEYS.includes(jump.panel) ? jump.panel : 'models');
    try {
      await refreshLLMState();
    } catch (err) {
      if (stale()) return;
      showLoadFailed(err);
      // Nothing of a previous opening stays on screen as if it were loaded,
      // and no list claims to be empty.
      renderDraftPresetList();
      prefListEmpty.classList.add('hidden');
      renderSkillList();
      settingsSkillListEmpty?.classList.add('hidden');
      modalEncryptionWarning.classList.add('hidden');
      return;
    }
    if (stale()) return;
    try {
      await loadRestOfSettings(jump, stale);
    } catch (err) {
      if (!stale()) showLoadFailed(err);
    }
  }

  function showLoadFailed(err) {
    setModalError(t('settings.loadFailed', { error: invokeErrorDetail(err) || t('settings.loadFailed.unknown') }));
  }

  /**
   * A sub-panel that finished opening after the dialog was closed: the close
   * already ran its `close()`, so it runs again — unless a newer opening owns
   * the dialog by now.
   */
  function abandonPanel(panel) {
    if (modalSettings.classList.contains('hidden')) panel?.close?.();
  }

  /** The open sequence after the model state is in; returns early once `stale()`. */
  async function loadRestOfSettings(jump, stale) {
    setupDraftFromServerState();
    renderDraftPresetList();
    let loadError = null;
    modalEncryptionWarning.classList.toggle('hidden', appStore.llmState.platformCapabilities?.secureStorage !== false);
    for (const setting of instantSettings) setting.status.clear();
    // The appearance is not in the UI prefs but in the renderer's
    // localStorage (see ThemeManager.js). "System" is a choice of its own
    // (#999), shown as such rather than as the theme it currently gives.
    themeChoice.set(normalizeAppearance(getTheme?.()));
    try {
      const up = await api.getUIPrefs();
      if (stale()) return;
      inputGlobalSystemPrompt.value = typeof up.baseSystemPrompt === 'string' ? up.baseSystemPrompt : '';
      if (inputCommentAuthor) inputCommentAuthor.value = typeof up.commentAuthor === 'string' ? up.commentAuthor : '';
      showCommentAuthorPlaceholder();
      accountName(api).then((name) => {
        if (stale()) return;
        commentAccountName = name;
        showCommentAuthorPlaceholder();
      }).catch((err) => console.warn('Settings: no account name for the comment field:', err?.message ?? err));
      localeChoice.set(LOCALES.includes(up.appLocale) ? up.appLocale : DEFAULT_LOCALE);
      if (selectSkillSuggestionMode) {
        selectSkillSuggestionMode.value = isSkillSuggestionMode(up.skillSuggestionMode)
          ? up.skillSuggestionMode
          : DEFAULT_SKILL_SUGGESTION_MODE;
      }
      const mtr =
        typeof up.maxToolRounds === 'number' && Number.isFinite(up.maxToolRounds)
          ? up.maxToolRounds
          : DEFAULT_MAX_TOOL_ROUNDS;
      if (inputMaxToolRounds) inputMaxToolRounds.value = String(mtr);
      settingsDisabledToolsDraft = new Set(
        Array.isArray(up.disabledTools) ? up.disabledTools.filter((n) => typeof n === 'string') : []
      );
      pythonSwitch.set(up.pythonExecutionEnabled === true);
      if (inputPythonInterpreter) {
        inputPythonInterpreter.value =
          typeof up.pythonInterpreterPath === 'string' ? up.pythonInterpreterPath : '';
      }
      imageModelDraft = typeof up.imageModel === 'string' ? up.imageModel : '';
      delegatePresetDraft = typeof up.delegatePresetId === 'string' ? up.delegatePresetId : '';
      if (selectDelegateModel) {
        // Set before the list is drawn, so the redraw keeps the stored entry.
        selectDelegateModel.value = '';
        renderDelegateModelSelect();
      }
      if (inputDelegateModelChoice) inputDelegateModelChoice.checked = up.delegateModelChoice === true;
      shellSwitch.set(up.shellExecutionEnabled === true);
      environmentSwitch.set(up.environmentInfoEnabled !== false);
      projectInstructionsSwitch.set(up.projectInstructionsEnabled !== false);
      approvalNotificationsSwitch.set(up.approvalNotificationsEnabled !== false);
      autoUpdateCheckSwitch.set(up.autoUpdateCheckEnabled !== false);
    } catch (err) {
      if (stale()) return;
      // The fields below show defaults, not what is stored; Apply would write
      // them over the system prompt, the interpreter path and the round
      // limit. It stays off, and the footer says why (CR-B14-06).
      loadError = err || new Error('');
      showLoadFailed(loadError);
      inputGlobalSystemPrompt.value = '';
      if (inputCommentAuthor) inputCommentAuthor.value = '';
      // Without readable preferences the dialog shows the language it is
      // currently standing in — not a third one nobody picked.
      localeChoice.set(getLocale());
      if (inputMaxToolRounds) inputMaxToolRounds.value = String(DEFAULT_MAX_TOOL_ROUNDS);
      settingsDisabledToolsDraft = new Set();
      pythonSwitch.set(false);
      if (inputPythonInterpreter) inputPythonInterpreter.value = '';
      imageModelDraft = '';
      shellSwitch.set(false);
      // On a read error show the default, not "off": the switch should not
      // claim a state nobody chose.
      environmentSwitch.set(true);
      projectInstructionsSwitch.set(true);
    }
    await loadPythonState();
    if (stale()) return;
    await loadShellState();
    if (stale()) return;
    await loadWebSearchState();
    if (stale()) return;
    await loadImageGenerationState();
    if (stale()) return;
    if (activePanelKey === 'tools') listImageModelsOnce();
    await loadToolCatalog();
    if (stale()) return;
    // Berechtigungen (Issue #67) lesen ihren Stand direkt vom Main und wirken
    // sofort – sie hängen nicht am Entwurf, der mit „Übernehmen“ gespeichert wird.
    await toolPermissionsPanel?.open?.(settingsToolCatalog);
    if (stale()) return abandonPanel(toolPermissionsPanel);
    await securityPanel.open();
    if (stale()) return abandonPanel(securityPanel);
    // MCP (Issue #109) liest wie die Berechtigungen direkt vom Main und
    // wirkt sofort — die Serverliste haengt nicht am Entwurf.
    await mcpPanel?.open?.();
    if (stale()) return abandonPanel(mcpPanel);
    // Memory (#166) reads its entries straight from main as well. Since #297
    // forgetting and the three switches all take effect at once; none of it
    // is part of the draft that Apply saves.
    await memoryPanel?.refresh?.();
    if (stale()) return;
    await loadSkillCatalog();
    if (stale()) return;
    renderDraftPresetList();
    renderProviderSelect();
    syncPopupProviderUI(selectProvider.value, true);
    // The popup sync clears the footer; a failed load has to stay said there.
    if (loadError) showLoadFailed(loadError);
    settingsReady = !loadError;
    btnSettingsSave.disabled = !settingsReady;

    queueMicrotask(() => {
      if (stale()) return;
      // With a jump target the focus is on the switch it means, otherwise on
      // the selected section's tab.
      if (jump?.skillName && focusSkillSwitch(jump.skillName)) return;
      // From the skills and tools of a chat (#773): the section that sets
      // up what is missing, its heading focused.
      if (jump?.target) {
        navigateToSetting(jump.panel, jump.target);
        // From the cost popover (#949): straight into that model's price.
        if (jump.priceModel) void modelPricesSettings.refresh().then(() => modelPricesSettings.reveal(jump.priceModel));
        return;
      }
      // From the approval card's "Sandbox setting" and "Programs with more
      // room" links, the mode pill, the folder shield and the blocked-resource
      // box (#357, #408, #449): Tools › Security, the open workspace selected,
      // on the control (#1119).
      if (jump?.panel === 'sandbox') {
        openSandboxPage(['programs', 'environment'].includes(jump.focus) ? jump.focus : 'sandbox');
        return;
      }
      // Loading takes a moment; whoever is already working in the dialog
      // keeps the focus where they put it (#469).
      if (modalSettings.contains(document.activeElement)) return;
      try {
        (settingsNavTabs.find((tab) => tab.getAttribute('aria-selected') === 'true') || settingsNavTabs[0])?.focus();
      } catch {
        const fb = getFocusableInSettingsModal();
        fb[0]?.focus();
      }
    });
  }

  /**
   * Schalter eines Skills in die Sicht holen und fokussieren. Liefert false,
   * wenn es ihn nicht (mehr) gibt — dann bleibt es beim Standardfokus.
   */
  function focusSkillSwitch(skillName) {
    if (!settingsSkillList) return false;
    const input = settingsSkillList.querySelector(
      `input[type="checkbox"][data-skill-name="${CSS.escape(skillName)}"]`
    );
    if (!input) return false;
    input.scrollIntoView({ block: 'center' });
    input.focus();
    return true;
  }

  function closeSettingsModal() {
    // Ends an open sequence that is still loading (CR-B14-06).
    openGeneration += 1;
    if (imageModelListing) void api.cancelImageModelListing?.().catch(() => {});
    imageModelListing = null;
    settingsReady = false;
    toolPermissionsPanel?.close?.();
    securityPanel.close();
    toolSecurityPanel.close();
    mcpPanel?.close?.();
    closeChatModelMenu(false);
    stashPopupCredentialInputs();
    closeAddModelOverlay();
    modalSettings.classList.add('hidden');
    modalSettings.setAttribute('aria-hidden', 'true');
    modalSettings.removeEventListener('keydown', handleModalKeydown);
    if (appStore.lastFocusBeforeModal && typeof appStore.lastFocusBeforeModal.focus === 'function') {
      try { appStore.lastFocusBeforeModal.focus(); } catch { /* ignore */ }
    }
    appStore.lastFocusBeforeModal = null;
    onClosed?.();
  }

  async function loadModelsForPopup() {
    const generation = ++modelRequestGeneration;
    const providerId = selectProvider.value;
    const pv = findProviderView(providerId);
    if (!pv) return;
    stashPopupCredentialInputs();

    // The connection on screen: for a provider with a connection per entry
    // that is the row being edited, not the provider (#202, CR-B14-05).
    const d = activeDraft(providerId) || {};
    const stored = activeStored(providerId);
    const perPreset = usesPresetConnection(pv);
    const form = pv.form || {};
    const apiKey = (d.apiKey || '').trim();
    const baseUrl = (d.baseUrl || '').trim();
    const insecureTls = form.showInsecureTls ? !!d.insecureTls : undefined;
    const extraHeaders = form.showExtraHeaders && !d.removeExtraHeaders ? (d.extraHeaders || '') : '';

    // Ein optionaler Key darf fehlen (Issue #193) — dort ist die Server-URL die
    // einzige Voraussetzung.
    if (form.showApiKey && !form.apiKeyOptional && !apiKey && (!stored.hasKey || d.removeApiKey)) {
      setModelStatus(t('addModel.needKey'), true);
      return;
    }
    if (form.showBaseUrl && !baseUrl && !pv.baseUrl) {
      setModelStatus(t('addModel.needBaseUrl'), true);
      return;
    }
    // The list comes from the account (#1449): sign in first.
    if (form.account === 'chatgpt' && !chatgptAccountRow.isSignedIn()) {
      setModelStatus(t('addModel.account.modelHint'), false);
      return;
    }

    btnLoadModels.disabled = true;
    setModelStatus(t('addModel.models.loading'));
    try {
      // `presetId` names the stored connection main may fall back on; main
      // hands its key and headers only to the address they were stored with
      // (#537).
      const result = await api.listModels({
        providerId,
        apiKey: apiKey || undefined,
        baseUrl: baseUrl || undefined,
        insecureTls,
        extraHeaders: extraHeaders.trim() ? extraHeaders : undefined,
        presetId: perPreset && popupEditPresetId ? popupEditPresetId : undefined,
      });
      if (generation !== modelRequestGeneration) return;
      // Eine fehlgeschlagene oder leere Liste ist bei einem frei gewaehlten
      // Endpunkt kein Fehler, sondern ein Zustand (Issue #193): Der Anbieter
      // bleibt per Hand eingetragenem Modellnamen nutzbar. Die Meldung sagt
      // trotzdem, warum die Liste leer blieb — sonst raet man.
      const manual = allowsManualModel(pv);
      if (result?.error) {
        setModelStatus(
          manual
            ? t('addModel.models.errorManual', { error: tMessage(result.error) })
            : t('addModel.models.error', { error: tMessage(result.error) }),
          !manual
        );
        return;
      }
      const models = Array.isArray(result?.models) ? result.models : [];
      if (models.length === 0) {
        setModelStatus(
          manual
            ? t('addModel.models.emptyManual')
            : t('addModel.models.emptyList'),
          !manual
        );
        renderModelSelect(currentModelValue(pv) || pv.model || pv.defaultModel || '', null, pv);
        return;
      }
      const current = currentModelValue(pv) || pv.model || pv.defaultModel || models[0].id;
      renderModelSelect(current, models, pv);
      if (!manual) {
        if ([...selectModel.options].some((o) => o.value === current)) {
          selectModel.value = current;
        } else {
          selectModel.value = models[0].id;
        }
      }
      setModelStatus(tPlural('addModel.models.found', models.length), false);
    } catch (err) {
      if (generation !== modelRequestGeneration) return;
      setModelStatus(t('addModel.models.error', { error: invokeErrorDetail(err) || t('addModel.models.loadFailed') }), true);
    } finally {
      if (generation === modelRequestGeneration) btnLoadModels.disabled = false;
    }
  }

  function buildDraftPresetCandidate(providerId) {
    const pv = findProviderView(providerId);
    if (!pv) return null;
    const model = currentModelValue(pv) || pv.defaultModel || '';
    const row = {
      id: 'draft',
      providerId,
      model,
      menuVisible: true,
      label: `${draftProviderName(providerId) || pv.name} · ${model}`,
    };
    for (const field of pv.presetFields || []) {
      const value = popupPresetFieldValues[providerId]?.[field.key] || field.defaultValue;
      if (value) row[field.key] = value;
    }
    // With a connection per entry the server is part of what makes a row
    // unique (#202): the same model on a second server is a second entry.
    if (usesPresetConnection(pv)) {
      row.connection = { baseUrl: (activeDraft(providerId)?.baseUrl || pv.defaultBaseUrl || '').trim() };
    }
    return row;
  }

  function addPresetDraftFromPopup() {
    stashPopupCredentialInputs();
    const pv = selectProvider.value;
    const providerView = findProviderView(pv);
    if (!providerView) return false;
    const candidate = buildDraftPresetCandidate(pv);
    if (!candidate) return false;
    // Bei frei eintragbarem Modellnamen (Issue #193) gibt es keine Liste, die
    // einen Wert erzwingt — ein leerer Eintrag waere im Chat-Menue eine Zeile
    // ohne Modell und beim Senden ein Fehler.
    if (allowsManualModel(providerView) && !candidate.model) {
      setModelStatus(t('addModel.needModelName'), true);
      inputModel.focus();
      return false;
    }
    if (providerView.form?.showMaxOutputTokens && !showMaxOutputTokensError(true)) {
      inputMaxOutputTokens.focus();
      return false;
    }

    // Die bearbeitete Zeile ist keine Dublette ihrer selbst.
    const dup = settingsDraftPresets.find((row) => {
      if (row.id === popupEditPresetId) return false;
      const rowProvider = findProviderView(row.providerId);
      if (!rowProvider) return false;
      return presetIdentityKey(presetToWireRow(row), rowProvider) === presetIdentityKey(candidate, providerView);
    });
    if (dup) {
      // An entry that only lacks its key is completed rather than refused
      // (#807): a fresh profile lists OpenAI · gpt-5-mini without one, and
      // adding exactly that with a key is the obvious first step.
      if (popupEditPresetId || !completesKeylessRow(dup, providerView)) {
        setModelStatus(t('addModel.duplicate', { name: draftRowTitle(dup) }), true);
        return false;
      }
      popupEditPresetId = dup.id;
    }
    setModalError('');

    const editing = settingsDraftPresets.find((row) => row.id === popupEditPresetId);
    const id = editing
      ? editing.id
      : (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `p-${Date.now()}`);
    const model = candidate.model;
    const connection = usesPresetConnection(providerView)
      ? connectionViewFromDraft(providerView, activeDraft(pv), editing)
      : null;
    const formatted = formatPresetSublabelFromView(
      candidate,
      providerView,
      connection || draftConnectionFor(pv),
      tMessage
    );
    const row = {
      id,
      providerId: pv,
      model,
      menuVisible: editing ? editing.menuVisible !== false : true,
      label: `${connection?.displayName?.trim() || draftProviderName(pv) || providerView.name} · ${model}`,
      sublabel: formatted.text,
      sublabelStyle: formatted.style,
      ...(connection ? { connection } : {}),
    };
    for (const field of providerView.presetFields || []) {
      if (candidate[field.key]) {
        row[field.key] = candidate[field.key];
      }
    }

    if (editing) settingsDraftPresets[settingsDraftPresets.indexOf(editing)] = row;
    else settingsDraftPresets.push(row);
    if (!settingsDraftActivePresetId) settingsDraftActivePresetId = id;
    renderDraftPresetList();
    return true;
  }

  /**
   * Whether the popup brings the key an existing entry is missing (#807): a
   * key was typed, and the entry has none it could use — none stored, one
   * about to be removed, or one that can no longer be decrypted.
   */
  function completesKeylessRow(row, providerView) {
    if (!providerView.form?.showApiKey) return false;
    const draft = activeDraft(providerView.id);
    if (!(draft?.apiKey || '').trim()) return false;
    if (usesPresetConnection(providerView)) {
      const conn = row.connection || {};
      return conn.hasKey !== true || conn.keyUnreadable === true;
    }
    // The key belongs to the provider, and the popup has just written the
    // typed one into its draft — so only what is stored can tell.
    const stored = activeStored(providerView.id);
    return !stored.hasKey || stored.keyUnreadable;
  }

  /** A row's name as the list shows it. */
  function draftRowTitle(row) {
    const pv = findProviderView(row.providerId);
    // With a connection per entry the row carries a name of its own (#202).
    const name = row.connection
      ? (row.connection.displayName?.trim() || pv?.builtInName || pv?.name)
      : (draftProviderName(row.providerId) || pv?.name);
    return `${name} · ${row.model || pv?.defaultModel || ''}`;
  }

  /**
   * Entwurf -> Verbindung der Zeile. Die Ja/Nein-Angaben zu Geheimnissen
   * kommen aus dem bisherigen Zustand und werden vom Entwurf nur fortgeschrieben
   * — der Renderer kennt die Werte selbst nie (Issue #202).
   */
  function connectionViewFromDraft(providerView, draft, previous) {
    const alt = previous?.connection || {};
    const typedKey = !!(draft?.apiKey || '').trim();
    const typedHeaders = !!(draft?.extraHeaders || '').trim();
    return {
      displayName: (draft?.displayName || '').trim(),
      baseUrl: (draft?.baseUrl || providerView.defaultBaseUrl || '').trim(),
      apiStyle: draft?.apiStyle || providerView.form?.defaultApiStyle || 'chat',
      insecureTls: draft?.insecureTls === true,
      supportsImages: draft?.supportsImages === true,
      supportsReasoning: draft?.supportsReasoning === true,
      sendTools: draft?.sendTools !== false,
      maxOutputTokens: parseMaxOutputTokensInput(draft?.maxOutputTokens).value ?? null,
      hasKey: typedKey || (alt.hasKey === true && !draft?.removeApiKey),
      keyUnreadable: alt.keyUnreadable === true && !typedKey && !draft?.removeApiKey,
      hasExtraHeaders: typedHeaders || (alt.hasExtraHeaders === true && !draft?.removeExtraHeaders),
      // Nur fuer den Weg zum Main-Prozess; nicht Teil der Ansicht.
      draft: {
        ...(typedKey ? { apiKey: draft.apiKey.trim() } : {}),
        ...(draft?.removeApiKey ? { removeApiKey: true } : {}),
        ...(typedHeaders ? { extraHeaders: draft.extraHeaders } : {}),
        ...(draft?.removeExtraHeaders ? { removeExtraHeaders: true } : {}),
      },
    };
  }

  let settingsSaving = false;

  async function commitSettingsFromModal() {
    // Apply writes only what the dialog has completely loaded, and one save
    // at a time (CR-B14-06). The button is disabled in both cases; this holds
    // even for a call that does not come through it.
    if (!settingsReady || settingsSaving) return;
    stashPopupCredentialInputs();
    setModalError('');
    // Eine leere Liste lehnt der Main-Prozess ab — und speichert dabei System-
    // Prompt, Sprache und Tool-Auswahl trotzdem. Ein frueher return hier wuerde
    // genau das wieder verhindern (Issue #97).
    let activePresetId = settingsDraftActivePresetId || settingsDraftPresets[0]?.id || null;
    if (!settingsDraftPresets.some((p) => p.id === activePresetId)) {
      activePresetId = settingsDraftPresets[0]?.id || null;
    }

    const providerPatches = {};
    const ids = new Set(settingsDraftPresets.map((p) => p.providerId));
    for (const pid of ids) {
      const pv = findProviderView(pid);
      // Bei Verbindung je Eintrag gibt es keinen Anbieter-Zugang mehr, der
      // gespeichert werden koennte (Issue #202) — die Werte reisen an der
      // Zeile mit.
      if (!pv || usesPresetConnection(pv)) continue;
      const d = settingsCredentialDraft[pid];
      if (!d) continue;
      const patch = {};
      if (d.removeApiKey) patch.removeApiKey = true;
      if (typeof d.apiKey === 'string' && d.apiKey.trim()) patch.apiKey = d.apiKey.trim();
      const bu = typeof d.baseUrl === 'string' ? d.baseUrl.trim() : '';
      if (bu && pv.form?.showBaseUrl) patch.baseUrl = bu;
      if (pv.form?.showInsecureTls) patch.insecureTls = !!d.insecureTls;
      // Felder des Providers „OpenAI-kompatibel" (Issue #193). Der Anzeigename
      // geht auch leer mit — sonst liesse er sich nie wieder loeschen.
      if (pv.form?.showDisplayName) patch.displayName = (d.displayName || '').trim();
      if (pv.form?.showApiStyle && d.apiStyle) patch.apiStyle = d.apiStyle;
      if (pv.form?.showExtraHeaders) {
        if (d.removeExtraHeaders) patch.removeExtraHeaders = true;
        if (typeof d.extraHeaders === 'string' && d.extraHeaders.trim()) {
          patch.extraHeaders = d.extraHeaders;
        }
      }
      if (pv.form?.showSupportsImages) patch.supportsImages = d.supportsImages === true;
      if (pv.form?.showSupportsReasoning) patch.supportsReasoning = d.supportsReasoning === true;
      if (pv.form?.showSendTools) patch.sendTools = d.sendTools !== false;
      providerPatches[pid] = patch;
    }

    const generation = openGeneration;
    settingsSaving = true;
    btnSettingsSave.disabled = true;
    try {
      let res;
      try {
        res = await api.commitSettings({
          presets: settingsDraftPresets.map(presetToWireRow),
          activePresetId,
          providerPatches,
          uiPrefs: {
            baseSystemPrompt: inputGlobalSystemPrompt.value || '',
            ...(inputCommentAuthor ? { commentAuthor: inputCommentAuthor.value } : {}),
            skillSuggestionMode: selectSkillSuggestionMode?.value || DEFAULT_SKILL_SUGGESTION_MODE,
            maxToolRounds: (() => {
              const n = parseInt(inputMaxToolRounds?.value || '', 10);
              return Number.isFinite(n) ? n : DEFAULT_MAX_TOOL_ROUNDS;
            })(),
            // Without a catalogue there is no selection to send — an empty
            // list would switch every skill off (CR-B14-06).
            ...(settingsSkillCatalogLoaded ? { activeSkills: [...settingsActiveSkillsDraft] } : {}),
            pythonInterpreterPath: inputPythonInterpreter?.value || '',
            // Only what was read can be written back: with the state unknown
            // the stored choice stays as it is.
            ...(imageGenerationState ? { imageModel: imageModelDraft } : {}),
            ...(selectDelegateModel ? { delegatePresetId: selectDelegateModel.value || '' } : {}),
            ...(inputDelegateModelChoice ? { delegateModelChoice: inputDelegateModelChoice.checked } : {}),
          },
        });
      } catch {
        if (generation === openGeneration) setModalError(t('settings.saveFailed'));
        return;
      }
      if (res?.ok || res?.uiPrefsSaved) {
        // Sofort wirksam, ohne Neustart — wie die Sprache (Issue #97).
        onSkillSuggestionModeChanged?.(
          selectSkillSuggestionMode?.value || DEFAULT_SKILL_SUGGESTION_MODE
        );
      }
      if (generation !== openGeneration) return;
      if (!res?.ok) {
        setModalError(tMessage(res?.error) || t('settings.saveFailed'));
        return;
      }
      try {
        await refreshLLMState();
      } catch (err) {
        // Saved, but the app could not read the new state back: the dialog
        // stays open and says so rather than closing over a stale model menu.
        if (generation === openGeneration) {
          setModalError(t('settings.savedButNotReloaded', {
            error: invokeErrorDetail(err) || t('settings.loadFailed.unknown'),
          }));
        }
        return;
      }
      // Closed, or closed and opened again, while saving: that dialog is not
      // this one's to close.
      if (generation !== openGeneration) return;
      closeSettingsModal();
    } finally {
      settingsSaving = false;
      btnSettingsSave.disabled = !settingsReady;
    }
  }

  modalSettingsBackdrop.addEventListener('click', closeSettingsModal);
  btnSettingsClose.addEventListener('click', closeSettingsModal);
  btnSettingsFooterClose?.addEventListener('click', closeSettingsModal);

  // Until the version is known the markup's `settings.version.unknown`
  // stands there. The known one carries a value, which `data-i18n` cannot,
  // so it leaves the attribute and is redrawn on a language change.
  let appVersion = null;
  function renderVersionLabel() {
    if (!settingsVersionLabel || !appVersion) return;
    settingsVersionLabel.removeAttribute('data-i18n');
    settingsVersionLabel.textContent = t('settings.version.known', { version: appVersion });
  }

  if (settingsVersionLabel && api.getAppVersion) {
    Promise.resolve()
      .then(() => api.getAppVersion())
      .then((info) => {
        if (info && typeof info.version === 'string') {
          appVersion = info.version;
          renderVersionLabel();
        }
      })
      .catch(() => { /* the label keeps settings.version.unknown */ });
  }

  btnCheckUpdates?.addEventListener('click', () => {
    closeSettingsModal();
    if (typeof onCheckUpdates === 'function') onCheckUpdates();
  });

  settingsNavTabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      const key = tab.dataset.settingsPanel;
      if (key) activateSettingsPanel(key);
    });
    // The list turns into a row below 640 px, so both arrow axes move.
    tab.addEventListener('keydown', (e) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      // A section shown only in developer mode (#1213) is skipped while hidden.
      const shown = settingsNavTabs.filter((candidate) => !candidate.hidden);
      const i = shown.indexOf(tab);
      const n = shown.length;
      let next;
      if (e.key === 'ArrowDown' || e.key === 'ArrowRight') next = (i + 1) % n;
      else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') next = (i - 1 + n) % n;
      else if (e.key === 'Home') next = 0;
      else if (e.key === 'End') next = n - 1;
      else return;
      e.preventDefault();
      const target = shown[next];
      activateSettingsPanel(target.dataset.settingsPanel);
      target.focus();
    });
  });

  btnOpenAddModel?.addEventListener('click', () => {
    openAddModelOverlay();
  });

  btnAddModelCloseX?.addEventListener('click', closeAddModelOverlay);
  btnAddModelClose?.addEventListener('click', closeAddModelOverlay);

  addModelOverlay?.addEventListener('click', (e) => {
    if (e.target === addModelOverlay) closeAddModelOverlay();
  });

  selectModel.addEventListener('change', syncModelOffer);
  inputModel.addEventListener('input', syncModelOffer);

  selectProvider.addEventListener('change', () => {
    cancelModelListing();
    syncPopupProviderUI(selectProvider.value);
  });

  inputApiKey.addEventListener('input', () => {
    const id = selectProvider.value;
    const draft = activeDraft(id);
    if (!draft) return;
    draft.apiKey = inputApiKey.value;
    if (inputApiKey.value.trim()) draft.removeApiKey = false;
    syncSecretControls(id);
  });

  btnRemoveApiKey?.addEventListener('click', () => {
    const id = selectProvider.value;
    const draft = activeDraft(id);
    if (!draft) return;
    draft.apiKey = '';
    draft.removeApiKey = true;
    inputApiKey.value = '';
    syncSecretControls(id);
  });

  inputBaseUrl.addEventListener('input', () => {
    const id = selectProvider.value;
    const draft = activeDraft(id);
    if (!draft) return;
    draft.baseUrl = inputBaseUrl.value;
    renderDraftPresetList();
    syncSecretPlaceholders(id);
    renderProviderStatusLine(id);
  });

  inputInsecureTls.addEventListener('change', () => {
    const draft = activeDraft(selectProvider.value);
    if (!draft) return;
    draft.insecureTls = !!inputInsecureTls.checked;
    renderDraftPresetList();
  });

  // --- Felder des Providers „OpenAI-kompatibel" (Issue #193) ---------------

  selectProviderTemplate?.addEventListener('change', () => {
    const id = selectProvider.value;
    const templateId = selectProviderTemplate.value;
    if (!id || !templateId) return;
    applyProviderTemplate(id, templateId);
  });

  inputDisplayName?.addEventListener('input', () => {
    const draft = activeDraft(selectProvider.value);
    if (!draft) return;
    draft.displayName = inputDisplayName.value;
    renderDraftPresetList();
  });

  selectApiStyle?.addEventListener('change', () => {
    const draft = activeDraft(selectProvider.value);
    if (!draft) return;
    draft.apiStyle = selectApiStyle.value;
  });

  inputExtraHeaders?.addEventListener('input', () => {
    const id = selectProvider.value;
    const draft = activeDraft(id);
    if (!draft) return;
    draft.extraHeaders = inputExtraHeaders.value;
    if (inputExtraHeaders.value.trim()) draft.removeExtraHeaders = false;
    syncSecretControls(id);
  });

  btnRemoveExtraHeaders?.addEventListener('click', () => {
    const id = selectProvider.value;
    const draft = activeDraft(id);
    if (!draft) return;
    draft.extraHeaders = '';
    draft.removeExtraHeaders = true;
    inputExtraHeaders.value = '';
    syncSecretControls(id);
    inputExtraHeaders.focus();
  });

  inputSendTools?.addEventListener('change', () => {
    const draft = activeDraft(selectProvider.value);
    if (!draft) return;
    draft.sendTools = !!inputSendTools.checked;
  });

  inputMaxOutputTokens?.addEventListener('input', () => {
    const draft = activeDraft(selectProvider.value);
    if (draft) draft.maxOutputTokens = inputMaxOutputTokens.value || '';
    showMaxOutputTokensError(false);
  });

  inputMaxOutputTokens?.addEventListener('blur', () => {
    showMaxOutputTokensError(true);
  });

  inputSupportsImages?.addEventListener('change', () => {
    const draft = activeDraft(selectProvider.value);
    if (!draft) return;
    draft.supportsImages = !!inputSupportsImages.checked;
  });

  inputSupportsReasoning?.addEventListener('change', () => {
    const draft = activeDraft(selectProvider.value);
    if (!draft) return;
    draft.supportsReasoning = !!inputSupportsReasoning.checked;
  });

  btnLoadModels.addEventListener('click', () => {
    loadModelsForPopup();
  });

  btnAddPresetRow?.addEventListener('click', () => {
    if (addPresetDraftFromPopup()) {
      closeAddModelOverlay();
    }
  });

  btnSettingsSave.addEventListener('click', () => {
    // Its own failures are caught inside; anything else still reaches the
    // footer instead of becoming an unhandled rejection (CR-B14-06).
    commitSettingsFromModal().catch(() => setModalError(t('settings.saveFailed')));
  });

  prefModelList?.addEventListener('click', (e) => {
    const edit = e.target.closest('.settings-icon-edit');
    if (edit && prefModelList.contains(edit)) {
      openAddModelOverlay({ presetId: edit.dataset.editPresetId });
      return;
    }
    const rm = e.target.closest('.settings-icon-trash');
    if (rm && prefModelList.contains(rm)) {
      // The second click of a double click lands on the next row's trash,
      // which has just moved up under the pointer (CR-B14-09). A keyboard
      // press has detail 0, a single click 1.
      if (e.detail > 1) return;
      const id = rm.dataset.presetId;
      const trashes = [...prefModelList.querySelectorAll('.settings-icon-trash')];
      const at = trashes.indexOf(rm);
      const neighbourId = (trashes[at + 1] || trashes[at - 1])?.dataset.presetId || null;
      settingsDraftPresets = settingsDraftPresets.filter((p) => p.id !== id);
      if (settingsDraftActivePresetId === id) {
        settingsDraftActivePresetId = settingsDraftPresets[0]?.id || null;
      }
      renderDraftPresetList();
      // The trash went with its row. The focus moves to the next row's trash,
      // else the previous one's, else to "Add model" (CR-B14-07).
      const neighbour = neighbourId
        ? prefModelList.querySelector(`.settings-icon-trash[data-preset-id="${CSS.escape(neighbourId)}"]`)
        : null;
      (neighbour || btnOpenAddModel)?.focus();
    }
  });

  // Only the row changes, the list is not redrawn: a redraw would drop the
  // focus from the switch that was just toggled by keyboard.
  prefModelList?.addEventListener('change', (e) => {
    const sw = e.target.closest('.ds-switch');
    if (!sw || !prefModelList.contains(sw)) return;
    const row = settingsDraftPresets.find((p) => p.id === sw.dataset.presetId);
    if (!row) return;
    row.menuVisible = sw.checked;
    const inner = sw.closest('.settings-pref-row-inner');
    if (sw.checked) inner?.removeAttribute('data-pref-menu-off');
    else inner?.setAttribute('data-pref-menu-off', 'true');
    renderDelegateModelSelect();
  });
  selectDelegateModel?.addEventListener('change', () => {
    delegatePresetDraft = selectDelegateModel.value || '';
  });

  // Instant settings (issue #297): each one is written on its own through
  // setUIPrefs, and the answer is checked — a store that did not take the
  // value must not leave the switch saying it did. Switching an execution
  // tool on asks in a native dialog first (#1104); a "Cancel" there is
  // answered as declined, not as a failure.
  async function saveUiPref(key, value) {
    const prefs = await api.setUIPrefs({ [key]: value });
    if (prefs?.[key] === value) return true;
    return Array.isArray(prefs?.notConfirmed) && prefs.notConfirmed.includes(key) ? INSTANT_DECLINED : false;
  }

  /**
   * A tool switch on the Security page (#449): at once, like every
   * permission. Each call reads the whole `disabledTools` list and writes it
   * back, so the calls run one after another — two overlapping ones would
   * both read the old list and the second would undo the first (CR-B14-09).
   * The answer is checked like any other instant pref.
   */
  let toolSwitchQueue = Promise.resolve();
  function setToolEnabled(name, on) {
    const run = toolSwitchQueue.then(() => writeToolEnabled(name, on));
    // A failed write must not stop the ones queued behind it.
    toolSwitchQueue = run.catch(() => {});
    return run;
  }

  async function writeToolEnabled(name, on) {
    let current = [];
    try {
      const prefs = await api.getUIPrefs();
      current = Array.isArray(prefs?.disabledTools) ? prefs.disabledTools : [];
    } catch {
      current = [...settingsDisabledToolsDraft];
    }
    const next = new Set(current);
    if (on) next.delete(name);
    else next.add(name);
    if (next.size === current.length && current.every((entry) => next.has(entry))) return true;
    const prefs = await api.setUIPrefs({ disabledTools: [...next] });
    const saved = Array.isArray(prefs?.disabledTools) ? prefs.disabledTools : null;
    const ok = !!saved && saved.includes(name) !== on;
    if (ok) settingsDisabledToolsDraft = new Set(saved);
    // The pill and the folder shield follow the execution tools (#357, #398).
    void toolPermissions?.refresh?.();
    return ok;
  }

  function bindPrefSwitch(input, statusId, key, after) {
    return bindInstantSwitch(input, document.getElementById(statusId), async (value) => {
      const ok = await saveUiPref(key, value);
      if (ok === true) await after?.(value);
      return ok;
    });
  }

  buildLocaleOptions(choiceAppLocale);
  const localeChoice = bindInstantChoice(
    choiceAppLocale,
    document.getElementById('status-app-locale'),
    async (lc) => {
      const ok = (await saveUiPref('appLocale', lc)) === true;
      // Switch first, then report — the status speaks the new language.
      // Since epic #277 `setLocale` redraws the whole interface, inside the
      // dialog and outside it, without a restart.
      if (ok) setLocale(lc);
      return ok;
    }
  );
  const themeChoice = bindInstantChoice(
    choiceAppTheme,
    document.getElementById('status-app-theme'),
    (mode) => (setTheme ? setTheme(mode) === mode : false)
  );
  const environmentSwitch = bindPrefSwitch(
    inputEnvironmentInfo, 'status-environment-info', 'environmentInfoEnabled'
  );
  const projectInstructionsSwitch = bindPrefSwitch(
    inputProjectInstructions, 'status-project-instructions', 'projectInstructionsEnabled'
  );
  // A card waiting out of sight (#792, step 5).
  const approvalNotificationsSwitch = bindPrefSwitch(
    inputApprovalNotifications, 'status-approval-notifications', 'approvalNotificationsEnabled'
  );
  // The silent check after the start (#987); the menu check ignores it.
  const autoUpdateCheckSwitch = bindPrefSwitch(
    inputAutoUpdateCheck, 'status-auto-update-check', 'autoUpdateCheckEnabled'
  );
  // Both decide whether the execution tools are offered; the status
  // line and the tool list follow what main now reports.
  // The mode pill turns amber for "Auto" with an unisolated execution tool
  // (#357, amber since #396), so it has to hear about both switches too.
  //
  // Since #449 the switch is the one control of its tool: switching it on
  // also clears an old tick-off from the tool list, which no longer exists.
  const pythonSwitch = bindPrefSwitch(
    inputPythonEnabled, 'status-python-enabled', 'pythonExecutionEnabled', async (on) => {
      const tool = executionToolName(TOOL_EXECUTION_KINDS.PYTHON);
      if (on && tool) await setToolEnabled(tool, true);
      await loadPythonState();
      void toolPermissions?.refresh?.();
    }
  );
  const shellSwitch = bindPrefSwitch(
    inputShellEnabled, 'status-shell-enabled', 'shellExecutionEnabled', async (on) => {
      const tool = executionToolName(TOOL_EXECUTION_KINDS.SHELL);
      if (on && tool) await setToolEnabled(tool, true);
      await loadShellState();
      void toolPermissions?.refresh?.();
    }
  );
  const instantSettings = [
    localeChoice,
    themeChoice,
    environmentSwitch,
    projectInstructionsSwitch,
    pythonSwitch,
    shellSwitch,
  ];

  settingsSkillList?.addEventListener('change', (e) => {
    const input = e.target.closest('input[type="checkbox"][data-skill-name]');
    if (!input) return;
    const name = input.dataset.skillName;
    if (!name) return;
    if (!input.checked) {
      settingsActiveSkillsDraft.delete(name);
      return;
    }
    settingsActiveSkillsDraft.add(name);
  });

  btnReloadSkills?.addEventListener('click', async () => {
    // Disabled while it runs, which drops the keyboard focus in Chromium; it
    // comes back once the button is usable again (CR-B14-07).
    const hadFocus = document.activeElement === btnReloadSkills;
    btnReloadSkills.disabled = true;
    try {
      // Neu gefundene Skills sollen die bisherige Auswahl nicht verlieren.
      await refreshSkillCatalogKeepingSelection({ reload: true });
    } finally {
      btnReloadSkills.disabled = false;
      const active = document.activeElement;
      if (hadFocus && (!active || active === document.body)) btnReloadSkills.focus();
    }
  });

  // Der Datei-Watcher im Main hat eine Aenderung gemeldet (Issue #126). Der
  // Scan-Cache dort ist schon verworfen; hier muss nur die angezeigte Liste
  // nachziehen — und auch nur, solange der Dialog ueberhaupt offen ist, sonst
  // holt ihn das naechste Oeffnen ohnehin frisch.
  api.onSkillsChanged?.(() => {
    if (modalSettings.classList.contains('hidden')) return;
    void refreshSkillCatalogKeepingSelection();
  });

  // Der einzige Weg in den Dialog: der Menueeintrag "Einstellungen…" bzw.
  // Cmd/Ctrl+Komma. Wo er steht, entscheidet die Plattform — auf macOS im
  // App-Menue, sonst unter "Ansicht" (siehe services/application-menu.js). Das Zahnrad im Chat-Kopf ist entfallen — es war mit der
  // Chat-Spalte weg, und eine Einstellung des ganzen Programms gehoert nicht in
  // die Kopfzeile einer Spalte. Steht der Dialog schon offen, passiert nichts:
  // Ein zweiter Aufruf ueberschriebe nur den gemerkten Fokus von vor dem
  // Oeffnen mit einem Element aus dem Dialog selbst.
  api.onOpenSettings?.(() => {
    if (!modalSettings.classList.contains('hidden')) return;
    void openSettingsModal();
  });

  // Language change with the dialog open (epic #277): `applyTranslations`
  // covers the static markup, nothing built here. With the dialog closed this
  // costs nothing — the next open draws afresh anyway.
  onLocaleChange(() => {
    if (modalSettings.classList.contains('hidden')) return;
    showCommentAuthorPlaceholder();
    activateSettingsPanel(activePanelKey);
    renderDraftPresetList();
    // Provider names, hints and option labels come from the main process in
    // the stored language as well (#310): fetch, then redraw what shows them.
    // A failed read keeps the views it has; what the interface words itself
    // is redrawn all the same.
    void Promise.resolve().then(refreshLLMState).catch(() => {}).then(retranslateModels);
    // The tool catalogue is not fetched again here: only the permission
    // panel's rule form reads it, by tool name, which no language changes.
    renderSkillList();
    syncWebSearchUI({ keepInput: true });
    syncImageGenerationUI();
    void loadPythonState();
    void loadShellState();
    // The open popup keeps its mode by itself: `setDialogMode` puts the key
    // into `data-i18n`, `applyTranslations` does the rest.
    applyTranslations(modalSettings);
    renderVersionLabel();
    // A "Not saved" left standing would keep the language it was written in;
    // it belongs to an attempt that is over, so it goes rather than lingering
    // half-translated. The one next to the language itself is written after
    // the switch and is already in the new language — it stays.
    for (const setting of instantSettings) {
      if (setting !== localeChoice) setting.status.clear();
    }
  });

  return { openSettingsModal, closeSettingsModal };
}
