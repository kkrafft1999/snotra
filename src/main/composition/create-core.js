'use strict';

const nodeOs = require('os');
const nodeCrypto = require('crypto');
const nodeChildProcess = require('child_process');

const { createStorageService } = require('../services/storage-service');
const { createRemoteActivity } = require('../services/remote-activity');
const { createRemoteDesktopAdapter, isRemoteSessionId } = require('../remote/desktop-adapter');
const { createWindowFollower } = require('../remote/window-follow');
const { createWindowWorkspaceSwitch } = require('../remote/window-workspace-switch');
const { createModelPriceService } = require('../services/model-price-service');
const { createChatAttachmentStore } = require('../services/chat-attachment-store');
const { createFsService } = require('../services/fs-service');
const { createFileChangeRecorder } = require('../services/file-change-recorder');
const { createWhisperService } = require('../services/whisper-service');
const { createRealtimeTranscriptionService } = require('../services/realtime-transcription-service');
const { createSkillsService } = require('../services/skills-service');
const { createSkillsWatcher } = require('../services/skills-watcher');
const { createWorkspaceWatcher } = require('../services/workspace-watcher');
const { createSkillSuggestionService } = require('../../application/skills/skill-suggestion-service');
const { createWorkspaceActivation } = require('../services/workspace-activation');
const { createWorkspaceSandboxDefault } = require('../services/workspace-sandbox-default');
const { createToolPolicyStore } = require('../services/tool-policy-store');
const { KEY_ALWAYS_DURABLE } = require('../services/safe-storage-key-durability');
const { createToolApprovalAdapter } = require('../adapters/tool-approval-adapter');
const { createConfigProposalAdapter } = require('../adapters/config-proposal-adapter');
const {
  createConfirmationReceipts,
  createRefusingConfirmation,
} = require('../../application/permissions/user-confirmation');
const { createSessionGrants } = require('../../application/permissions/session-grants');
const { PERMISSION_DENIAL_REASONS } = require('../../shared/contracts/tool-permissions');
const { createWorkspaceTreeChangedEvent } = require('../../shared/contracts/workspace-tree');
const { TOOL_SETUPS } = require('../../shared/contracts/chat-configuration');
const { createWorkspaceToolRegistry } = require('../../application/tools/workspace-tool-registry');
const { createFileToolsAdapter } = require('../adapters/file-tools-adapter');
const { createToolImageStoreAdapter } = require('../adapters/tool-image-store-adapter');
const { createLookupTools } = require('./create-lookup-tools');
const { createMcpService } = require('../services/mcp-service');
const { createMcpAdapter } = require('../adapters/mcp-adapter');
const { createWebSearchSettings } = require('../services/web-search-settings');
const { createImageGenerationSettings } = require('../services/image-generation-settings');
const { createHttpUrlFetchAdapter } = require('../adapters/http-url-fetch-adapter');
const { createPythonRunnerService } = require('../services/python-runner-service');
const { createShellRunnerService } = require('../services/shell-runner-service');
const { createSandboxService, sensitiveReadPaths } = require('../services/sandbox-service');
const { createOutsideAccess } = require('../services/outside-access');
const { createApprovalNotifier } = require('../services/approval-notifier');
const { createProgramAllowances } = require('../services/program-allowances-service');
const { existsSync } = require('fs');
const { createSettingsPresentationService } = require('../services/settings-presentation-service');
const { resolveRunningPlatform } = require('../platforms/running-platform');
const {
  createProviderRuntimeAdapter,
  createProviderCatalogAdapter,
} = require('../adapters/provider-catalog-adapter');
const { createProviderModelListingAdapter } = require('../adapters/provider-model-listing-adapter');
const {
  createLlmConfigStorePort,
  createUiPrefsStorePort,
  createChatHistoryStorePort,
  createWebSearchStorePort,
  createMcpConfigStorePort,
  createMcpSecretsPort,
  createWorkspaceFolderStorePort,
} = require('../adapters/persistence-store-adapters');
const { createOwnSecrets } = require('../services/own-secrets');
const { createMcpSettings } = require('../services/mcp-settings');
const { createSecurityPageData } = require('../../application/permissions/security-page-data');
const { createActiveTokenizerProfile } = require('../../application/chat/active-tokenizer-profile');
const { createProviderSecretsPort } = require('../adapters/provider-secrets-adapter');
const { createCredentialAdapter } = require('../adapters/credential-adapter');
const { createFilesystemIpcAdapter } = require('../adapters/filesystem-ipc-adapter');
const { createSpeechAdapter } = require('../adapters/speech-adapter');
const { createPdfAssetReader } = require('../services/pdf-assets');
const { createDocumentTextExtractor } = require('../services/document-text-worker');
const { createDocumentTextService } = require('../services/document-text-service');
const { withHomeDir } = require('../services/home-dir');
const { createRememberedUiPrefs } = require('../services/remembered-ui-prefs');
const { createWatcherWarning } = require('../services/watcher-warning');
const { defaultOnSwitch } = require('../services/ui-pref-switches');
const { createExecutionToolSettings, pythonCommandForSandbox } = require('../services/execution-tool-settings');
const { createLlmPresets } = require('../services/llm-settings');
const { createSettingsService } = require('../services/settings-service');
const { createWorkspaceScopes } = require('./create-workspace-scopes');
const { createWorkspaceList } = require('./create-workspace-list');
const { createSetupListSources, createWorkspaceMoveSources } = require('./create-setup-list');
const { createInterpreterOverrideReader, createInterpreterPathsReader } = require('../services/workspace-settings-service');
const { createChatHistoryService } = require('../services/chat-history-service');
const { createUsageReportService } = require('../services/usage-report-service');
const { createToolPermissionService } = require('../services/tool-permission-service');
const { createConversationService } = require('../../application/chat/conversation-service');
const { createBackgroundTaskFollower } = require('../services/background-task-follower');
const { translateMessage } = require('../../shared/i18n');
const { createChatHistoryAdapter } = require('../adapters/chat-history-adapter');
const { createChatSessionSettings } = require('../../application/chat/chat-session-settings');
const { createFeedbackService, osVersionReader, resolveFeedbackEndpoint } = require('../services/feedback-service');
const { createAppNotices, postStoreFileEvent, postRemoteWorkspaceSwitch, developerModeNotices } = require('../services/app-notices');
const { createDeveloperMode } = require('../services/developer-mode');
const { createChatConfigurationService } = require('../../application/chat/chat-configuration-service');
const { createChatApplication } = require('./create-chat-application');
const { startToolRuntimes } = require('./start-tool-runtimes');
const { createEnvironmentAdapter } = require('../adapters/environment-adapter');
const { createKnowledge } = require('./create-knowledge');
const { globalKnowledgePaths } = require('../../shared/contracts/knowledge-files');
const { createMemoryAdapter } = require('../adapters/memory-adapter');
const { APP_NAME } = require('../app-identity');
const { createRemoteBridge } = require('./create-remote-bridge');

/**
 * The application without Electron and without IPC (#983, AR-08): every
 * service, the stores, the tools and the chat engine, built from ports and
 * plain values. It runs under plain Node; `create-application.js` wraps it
 * with the desktop's adapters and registers the IPC handlers on what it
 * returns. A second host — a CLI, a headless server — would do the same with
 * its own.
 *
 * @param {import('./core-options').CoreOptions} options
 */
function createCore({
  fs,
  path,
  os: baseOs = nodeOs,
  crypto = nodeCrypto,
  childProcess = nodeChildProcess,
  fetchImpl,
  providersModule,
  workspaceState,
  PUSH,
  LIMITS,
  userDataPath,
  getAppVersion = () => '0.0.0',
  getSystemLocale = () => '',
  secretStore,
  safeStorageKey = KEY_ALWAYS_DURABLE,
  confirmationReceipts = createConfirmationReceipts(),
  confirmations = createRefusingConfirmation(),
  notifications = null,
  eventPush = { push: () => false },
  trashItem = null,
  imageProcessing = null,
  platformCapabilities = resolveRunningPlatform({ secretStore }),
  defaultProviderId = 'openai',
  speechProviderId = 'openai',
  systemSkillsDir = null,
  watchFile = null,
  realpathNative = null,
  manual = null,
  onAppLocaleChanged = null,
  onShowHiddenFilesChanged = null,
  env = process.env,
  notices: givenNotices = null,
  remoteRelay = null,
  powerSave = null,
  providerHost = {},
}) {
  // Every adapter below asks this `os` for the home folder (#707).
  const os = withHomeDir(baseOs);
  const providerRuntime = createProviderRuntimeAdapter(providersModule);
  const providerCatalog = createProviderCatalogAdapter(providerRuntime);

  // Notices for the window (#1001). Created first: the stores report what
  // they set aside while they are read, before the window exists.
  const notices = givenNotices || createAppNotices();
  // The pushes wired here: none before the window opens or after it closes.
  const pushToWindow = eventPush.push;

  const storage = createStorageService({
    userDataPath,
    secretStore,
    getSystemLocale,
    safeStorageKey,
    fs,
    path,
    providerCatalog,
    maxChatSessions: LIMITS.MAX_CHAT_SESSIONS, maxChatSessionsPerFolder: LIMITS.MAX_CHAT_SESSIONS_PER_FOLDER,
    maxFolderHistory: LIMITS.MAX_FOLDER_HISTORY,
    defaultProviderId,
    onStoreFileEvent: (event) => postStoreFileEvent(notices, event),
    confirmationReceipts: { redeem: confirmationReceipts.redeem },
  });

  // Prices for the estimated chat cost (#949).
  const modelPrices = createModelPriceService({ fs, path, userDataPath, providers: providersModule });

  // Bilder eines Chats liegen als Dateien neben der Verlaufsdatei, nicht als
  // Base64 darin (Issue #94).
  const chatAttachments = createChatAttachmentStore({ userDataPath, fs, path });

  const llmConfigStore = createLlmConfigStorePort(storage);
  const providerSecrets = createProviderSecretsPort(storage);
  const uiPrefsStore = createUiPrefsStorePort(storage);
  // Developer mode (#1213): read from the preferences, switched with its shortcut.
  const developerMode = createDeveloperMode({ uiPrefsStore });
  const chatHistoryStore = createChatHistoryStorePort(storage);
  const workspaceFolderStore = createWorkspaceFolderStorePort(storage);
  const webSearchStore = createWebSearchStorePort(storage);

  // The interface language (epic #277) and the hidden-files switch (#436),
  // remembered for the menus the caller builds synchronously.
  const rememberedUiPrefs = createRememberedUiPrefs({ uiPrefsStore, onAppLocaleChanged, onShowHiddenFilesChanged });
  const { getAppLocale, getShowHiddenFiles } = rememberedUiPrefs;

  // Websuche (#63, #1470): the chosen provider's adapter behind one port.
  const webSearchSettings = createWebSearchSettings({ webSearchStore, fetchImpl, onChanged: () => notifyToolPermissionsChanged() });
  const { webSearch } = webSearchSettings;

  // Tool-Berechtigungen (Issue #66): signierter Policy-Speicher, Karten-Adapter
  // und Sitzungsfreigaben leben im Main; der Renderer stoesst nur an.
  const toolPolicyStore = createToolPolicyStore({
    userDataPath,
    secretStore,
    safeStorageKey,
    fs,
    path,
    crypto,
    uiPrefsPath: storage.getUIPrefsPath(),
    confirmationReceipts: { redeem: confirmationReceipts.redeem },
  });
  // Nobody answers a card remotely before the remote bridge is built (#1251).
  /** @type {(chatId: string|null) => boolean} */
  let remoteAnswersCards = () => false;
  const approvals = createToolApprovalAdapter({
    randomUUID: () => crypto.randomUUID(),
    PUSH,
    // A phone's turn shows its cards in the window until the phone can answer them (#1194).
    answeredByWindow: isRemoteSessionId,
    // And a phone that takes cards answers them when no window is open (#1251).
    answeredRemotely: (chatId) => remoteAnswersCards(chatId),
  });
  const sessionGrants = createSessionGrants({ nextId: () => crypto.randomUUID() });

  // Modell und Freigabemodus gehoeren zum Chat (Issue #211). Gesetzt wird
  // beides weiterhin ueber die bestehenden Wege — „Auto“ also nur nach dem
  // nativen Dialog; hier wird es je Chat gemerkt und beim Wechsel hergestellt.
  const llmPresets = createLlmPresets({ llmConfigStore, providerCatalog, secretStore });
  const chatSessionSettings = createChatSessionSettings({
    chatHistoryStore,
    applyPreset: (presetId) => llmPresets.applyActivePreset(presetId),
    getDefaultPresetId: async () => {
      const config = await llmConfigStore.readLLMConfig();
      return config.defaultPresetId || config.activePresetId || null;
    },
    isPresetUsable: (presetId) => llmPresets.isPresetUsable(presetId),
    getWorkspaceDefaultPresetId: async () => workspaceScopeWiring?.workspaceDefaultPresetId() ?? null, // per workspace (#1582)
    getPresetAlias: async (presetId) => (await llmConfigStore.readLLMConfig()).presetAliases?.[presetId] || null,
    getActivePresetId: async () => (await llmConfigStore.readLLMConfig()).activePresetId || null,
    getActiveMode: async () => (await toolPolicyStore.read()).mode,
    getWorkspaceMode: () => toolPolicyStore.readWorkspaceMode(workspaceState.getActiveWorkspaceRoot()),
    // Mirrors the chat on screen into the store. Until #320 this also dropped
    // every open card and session approval — which ended a run that waited for
    // an approval in the chat just left. Now each chat keeps its own: the new
    // chat inherits nothing because approvals are bound to their chat, and
    // what the left chat no longer needs goes in `onActivated`.
    // A chat whose "Auto" the store refuses falls back to "Smart" there (#419)
    // — the store gives it "Auto" only where it was confirmed before (#980).
    applyMode: (mode, { chatId }) => toolPolicyStore.restoreMode(mode, {
      chatId,
      workspaceRoot: workspaceState.getActiveWorkspaceRoot(),
    }),
    onChatModeChanged: (chatId) => invalidateChatPermissions(chatId),
    onActivated: (chatId) => { pruneChatScopedPermissions(); lookups.localChatNotice.chatChanged(chatId); },
    onPresetChosen: (change) => lookups.localChatNotice.presetChosen(change),
  });

  // The engine is built further down; until then no chat is running.
  /** @type {() => Iterable<string | null>} */
  let runningChatIds = () => [];
  // And nobody follows them before the remote bridge is built (#1196).
  let onRunsChanged = () => {};
  /** Tasks in the background report here once the conversation service is built (#1475). @type {(event: any) => void} */
  let onBackgroundTask = () => {};

  /**
   * Open cards and session approvals belong to a chat (concept §7, #320). They
   * live as long as that chat is on screen or still has a run going; a chat the
   * user has left and that is idle loses them.
   */
  function pruneChatScopedPermissions() {
    const live = new Set(runningChatIds());
    live.add(chatSessionSettings.getCurrentChatId());
    approvals.invalidateExceptChats(live, PERMISSION_DENIAL_REASONS.REQUEST_INVALIDATED);
    sessionGrants.retainChats(live);
  }

  /**
   * One chat's mode changed: only its own cards and approvals go.
   *
   * @param {string | null} chatId
   */
  function invalidateChatPermissions(chatId) {
    approvals.invalidateChat(chatId, PERMISSION_DENIAL_REASONS.REQUEST_INVALIDATED);
    sessionGrants.clearChat(chatId);
  }

  // Erst weiter unten gebaut (der Dienst braucht den Skill-Service), aber
  // schon hier benannt: Der Workspace-Wechsel direkt darunter greift darauf zu.
  /** @type {ReturnType<typeof createSkillsWatcher> | null} */
  let skillsWatcher = null;
  // Dasselbe fuer den Dateibaum-Watcher (Issue #158).
  /** @type {ReturnType<typeof createWorkspaceWatcher> | null} */
  let workspaceWatcher = null;
  // And for the skill scans: set once the skill service exists (#578).
  let dropSkillScans = () => {};
  let workspaceScopeWiring = /** @type {ReturnType<typeof createWorkspaceScopes> | null} */ (null); // set further down (#1581)

  // The turns' events and the workspace switches the remote front ends follow (#1194).
  const remoteActivity = createRemoteActivity();

  const noteWorkspaceOpened = createWorkspaceSandboxDefault({ toolPolicyStore, onChanged: () => notifyToolPermissionsChanged() });

  // Einziger Weg, auf dem der aktive Workspace gesetzt wird (Issue #68).
  // Ein Workspace-Wechsel verwirft offene Freigaben und Sitzungsfreigaben (Konzept §7).
  const workspaceActivation = createWorkspaceActivation({
    fs,
    path,
    workspaceFolderStore,
    setActiveWorkspaceRoot: workspaceState.setActiveWorkspaceRoot,
    getActiveWorkspaceRoot: workspaceState.getActiveWorkspaceRoot,
    onWorkspaceChanged: (root) => {
      // A run keeps working in its own folder when the user opens another
      // one (#320), and keeps its cards and approvals with it. Everything
      // else of the folder just left goes, as before (concept §7).
      pruneChatScopedPermissions();
      // The folder skills of the workspace just left are none of our
      // business any more; the watcher moves along (#126). So does the
      // tree's: it closes the old folder's watches, or a handle would stay
      // behind (#158), and drops what it had not reported yet, or a report
      // naming the old folder would still arrive (#650).
      skillsWatcher?.watchWorkspace(root);
      workspaceWatcher?.watchWorkspace(root);
      // The watcher follows only the open folder, so a cached scan of the
      // one just left would go stale unnoticed and be served again when it
      // comes back (#578). Dropped here, it is read afresh then.
      dropSkillScans();
      // A folder opened for the first time while new workspaces start
      // without the sandbox gets that setting (#1119).
      noteWorkspaceOpened(root);
      // A phone following the desktop hears which workspace is open (#1194).
      remoteActivity.workspaceChanged();
      workspaceScopeWiring?.workspaceChanged(root); // MCP servers needed nowhere any more close (#1581)
    },
  });

  const credentials = createCredentialAdapter({ providerSecrets });
  const providerModels = createProviderModelListingAdapter({ providerRuntime, providerSecrets });

  // Image generation (#85) draws with the OpenAI key voice input borrows as
  // well; the image model is a preference of its own.
  const imageGenerationSettings = createImageGenerationSettings({
    readApiKey: () => credentials.getApiKey('openai'),
    readUIPrefs: () => uiPrefsStore.readUIPrefs(),
  });

  // Global skills and knowledge: closed to commands and outside grants (#548, #650, #1319); ~/.snotra behind a card (#1495).
  const globalSkillRoots = [path.join(os.homedir(), '.snotra', 'skills'), path.join(os.homedir(), '.agents', 'skills')];
  const globalKnowledge = globalKnowledgePaths(path, os.homedir());
  const fsService = createFsService({
    fs,
    path,
    maxReadFileBytes: LIMITS.MAX_READ_FILE_BYTES,
    maxWriteFileBytes: LIMITS.MAX_WRITE_FILE_BYTES,
    globalSkillRoots,
    globalKnowledgePaths: globalKnowledge, knowledgeCard: true,
    // Nur für die Wege, die beim Nutzer enden — Baum, Vorschau, Drag & Drop
    // (#292). Was an das Modell zurückgeht, bleibt englisch.
    getLocale: getAppLocale,
    // A tool path like `~/notes/todo.md` (#792, step 4).
    homeDir: os.homedir(),
  });
  const outsideAccess = createOutsideAccess({ // what a card may open outside the open folder (#792, step 4)
    path,
    homeDir: os.homedir(),
    userDataPath,
    globalSkillRoots,
    globalKnowledgePaths: globalKnowledge,
    realPath: (p) => fsService.resolveExistingRealPath(p),
  });
  // Before and after of every write, in memory, for "Show changes" (#348).
  const fileChangeRecorder = createFileChangeRecorder({ fs, maxBytesPerFile: LIMITS.MAX_READ_FILE_BYTES });
  const filesystem = createFilesystemIpcAdapter({
    fsService,
    getActiveWorkspaceRoot: workspaceState.getActiveWorkspaceRoot,
    getLocale: getAppLocale,
  });
  // Isolation for both execution tools (#329). Detection — dependency check,
  // proxy start, self-test — runs once per app start, on the first card or
  // run, or when the settings show a switched-on tool. Nothing of it runs for
  // someone who never enables either tool.
  const sandboxService = createSandboxService({
    os,
    path,
    fs,
    existsSync,
    spawn: childProcess.spawn,
    userDataPath,
    protectedWritePaths: [...globalSkillRoots, ...globalKnowledge],
    readScriptPaths: (workspaceRoot) => programAllowances.scriptPaths(workspaceRoot), // #1418: kept unwritable
    readInterpreterPaths: createInterpreterPathsReader({ readUIPrefs: () => uiPrefsStore.readUIPrefs(), path, fs }), // #1582: likewise
    readShellPath: async () => (await shellRunnerService.detect()).path || '',
    // run_python's interpreter decides whether pip needs its certifi fallback (decision 2b on #329).
    readPythonCommand: async () => pythonCommandForSandbox(pythonRunnerService),
  });
  // Program allowances (#408): a program found through the user's PATH, and
  // folders checked against Snotra's own storage and what the sandbox keeps
  // unreadable.
  const programAllowances = createProgramAllowances({
    fs,
    path,
    os,
    platform: process.platform,
    readUserPath: async () => (await shellRunnerService.detect()).path || '',
    readAllowances: (workspaceRoot) => toolPolicyStore.readProgramAllowances(workspaceRoot),
    protectedRoots: [userDataPath],
    sensitivePaths: sensitiveReadPaths({ platform: process.platform, userDataPath }),
  });
  const shellRunnerService = createShellRunnerService({
    spawn: childProcess.spawn,
    os,
    fs,
    path,
    sandbox: sandboxService,
    // A program allowance's credentials (#1262), decrypted for the run.
    readAllowanceCredentials: (programPath, options) => toolPolicyStore.readAllowanceCredentials(programPath, options),
  });
  providerRuntime.configureHost?.({ readShellPath: async () => (await shellRunnerService.detect()).path || '', ...providerHost });
  // Shell execution (#102): the same two conditions as for Python, with a
  // wider reach — a command can do whatever the signed-in user can.
  const { runner: shellRunner, settings: shellSettings } = createExecutionToolSettings({
    runnerService: shellRunnerService,
    sandboxService,
    readUIPrefs: () => uiPrefsStore.readUIPrefs(),
    enabledPref: 'shellExecutionEnabled',
    setup: TOOL_SETUPS.SHELL,
    switchSetup: TOOL_SETUPS.SHELL_SWITCH,
  });

  // Python execution (#86): a found interpreter and the switch, off by default.
  const pythonRunnerService = createPythonRunnerService({
    spawn: childProcess.spawn,
    fs,
    path,
    os,
    readInterpreterOverride: createInterpreterOverrideReader({ readUIPrefs: () => uiPrefsStore.readUIPrefs(), path, getActiveWorkspaceRoot: () => workspaceState.getActiveWorkspaceRoot() }), // per workspace (#1582)
    // PATH aus dem Shell-Profil (Issue #111). `detect()` merkt sich seinen
    // Lauf, dieser Zugriff startet also keine zweite Login-Shell — auch nicht,
    // wenn beide Erkennungen nebenlaeufig angestossen werden.
    readShellPath: async () => (await shellRunnerService.detect()).path || '',
    sandbox: sandboxService,
  });
  const { runner: pythonRunner, settings: pythonSettings } = createExecutionToolSettings({
    runnerService: pythonRunnerService,
    sandboxService,
    readUIPrefs: () => uiPrefsStore.readUIPrefs(),
    enabledPref: 'pythonExecutionEnabled',
    setup: TOOL_SETUPS.PYTHON,
    switchSetup: TOOL_SETUPS.PYTHON_SWITCH,
  });

  // Der Seitenabruf braucht keinen Schluessel und keine Einrichtung; die
  // Adressregeln stecken im Adapter (Issue #95).
  const urlFetch = createHttpUrlFetchAdapter({ getLocale: getAppLocale });

  // Gedaechtnis (Issue #166). Ob Snotra ungefragt merken darf, wird bei jedem
  // Aufruf frisch gelesen — ein Schalter, der erst nach einem Neustart wirkt, waere keiner.
  const memory = createMemoryAdapter({
    fs,
    path,
    os,
    isSelfMemoryAllowed: defaultOnSwitch(uiPrefsStore, 'memorySelfEnabled'),
    // Die Meldungen ans Modell zitieren eine Einstellungsseite; sie soll so
    // heissen, wie der Nutzer sie sieht (#294).
    getLocale: getAppLocale,
  });
  const knowledge = createKnowledge({ fs, path, os, userDataPath, memory, getLocale: getAppLocale, isSelfMemoryAllowed: defaultOnSwitch(uiPrefsStore, 'memorySelfEnabled') });
  const { projectInstructions, rules } = knowledge;

  // The vendored pdf.js (#346), read by the preview and by extract_document_text (#42).
  const PDFJS_VENDOR_DIR = path.join(__dirname, '..', '..', 'renderer', 'vendor', 'pdfjs');
  // Text out of PDF and Office files (#42), in a worker. PDFs go through the
  // pdf.js the preview ships (#346); Office files need no library at all.
  const documentText = createDocumentTextService({
    fs,
    fsService,
    extractor: createDocumentTextExtractor({ pdfjsDir: PDFJS_VENDOR_DIR }),
  });
  // #346: pdf.js data files, next to the renderer code they belong to.
  const pdfAssets = createPdfAssetReader({
    fs,
    path,
    rootDir: PDFJS_VENDOR_DIR,
  });
  // The manual, the release notes and the folder's earlier chats (#947, #1191, #1315).
  const lookups = createLookupTools({
    manual, fetchImpl: fetchImpl || globalThis.fetch, getAppVersion, getAppLocale, chatHistoryStore, notices,
    describeModel: (presetId) => chatLlm.describePreset(presetId),
    providerLabel: (name) => translateMessage(getAppLocale(), name),
    markCloudTurn: (chatId) => chatHistory.markCloudTurn(chatId),
  });
  /** @type {ReturnType<typeof createChatConfigurationService>} Which skills and tools a chat has (#773); assigned below. */
  let chatConfiguration;
  const toolRegistry = createWorkspaceToolRegistry({
    rules,
    fsService: createFileToolsAdapter(fsService),
    webSearch,
    pythonRunner,
    urlFetch,
    shellRunner,
    memory,
    knowledgeWriter: knowledge.knowledgeWriter,
    documentText,
    imageGeneration: imageGenerationSettings.adapter,
    imageProcessing,
    imageStore: createToolImageStoreAdapter(chatAttachments),
    // Built further down: it needs the skills and the MCP servers (#773).
    configuration: { describeForModel: (input) => chatConfiguration.describeForModel(input) },
    manual: lookups.manual,
    releaseNotes: lookups.releaseNotes,
    chats: lookups.chats,
  });

  // MCP-Server (Issue #106/#107). Verbunden wird traege — `setServers` startet
  // nichts, erst der erste Lauf mit Tool-Bedarf tut es. Den PATH bekommt der
  // Dienst wie der Python-Runner aus dem Shell-Profil (Issue #111): ohne ihn
  // faende eine aus dem Finder gestartete App weder `npx` noch `uvx`.
  const mcpConfigStore = createMcpConfigStorePort(storage);
  const mcpService = createMcpService({
    spawn: childProcess.spawn,
    readShellPath: async () => (await shellRunnerService.detect()).path || '',
    clientInfo: { name: APP_NAME, version: getAppVersion() },
    // The catalogue is kept so Settings can show it while the server is off (#170).
    rememberTools: (id, names) => mcpConfigStore.updateMcpServerKnownTools(id, names),
    readWorkspaceScopes: async () => (await uiPrefsStore.readUIPrefs()).workspaceScopes, // per workspace (#1581)
    ...require('../services/mcp-sandbox-network').mcpSandboxDeps({ sandbox: sandboxService, os, path, userDataPath }), // #1272
  });
  const mcpAdapter = createMcpAdapter({ mcpService });
  const mcpSecrets = createMcpSecretsPort(storage);

  // Every secret Snotra keeps, in every form it can turn up in (concept §5, #505).
  const ownSecrets = createOwnSecrets({
    llmConfigStore, providerSecrets, mcpSecrets, webSearchStore,
    allowanceSecrets: { getAllowanceSecretValues: () => toolPolicyStore.readAllowanceSecretValues() },
    accountSecrets: providerHost.chatgptAccount || null, // the ChatGPT plan's tokens (#1449)
  });

  // What Settings › MCP reads and does, and the take-over of the saved
  // servers (#108); statuses go out masked (CR-B14-01).
  const mcpSettings = createMcpSettings({ mcpService, mcpAdapter, mcpConfigStore, mcpSecrets, ownSecrets, uiPrefsStore, platform: process.platform });

  // Folder skills come from the workspace and the home folder.
  const skillsService = createSkillsService({ fs, path, os, systemSkillsDir });

  // Aenderungen an den Skill-Verzeichnissen verwerfen den Scan-Cache und
  // melden sich beim Renderer (Issue #126) — „Skills neu laden“ bleibt als
  // Ausweg, ist aber nicht mehr noetig. Ohne watch-Implementierung (Tests)
  // laeuft alles wie vorher, nur ohne Watcher.
  dropSkillScans = () => skillsService.reload();

  chatConfiguration = createChatConfigurationService({
    skills: skillsService,
    toolRegistry,
    uiPrefsStore,
    mcpConfigStore,
  });

  // A failing watch is logged, at most one line per watcher and minute (#648).
  skillsWatcher = watchFile
    ? createSkillsWatcher({
        watch: watchFile,
        path,
        os,
        fs,
        onError: createWatcherWarning('skills-watcher'),
        onChange: () => {
          skillsService.reload();
          pushToWindow(PUSH.SKILLS_CHANGED);
        },
      })
    : null;
  // Gleich anwerfen: Die Home-Quelle gilt auch ohne geoeffneten Ordner, und
  // ein beim Start wiederhergestellter Workspace setzt den Root womoeglich,
  // bevor es den Watcher gab.
  skillsWatcher?.watchWorkspace(workspaceState.getActiveWorkspaceRoot());

  // Der Dateibaum zeigte bis Issue #158 nur den Stand vom letzten Mal, als die
  // App selbst etwas angefasst hat. Jetzt meldet der Watcher jede Aenderung im
  // Projektordner — von der KI, aus dem Terminal, aus dem Finder — und der
  // Renderer laedt die betroffenen, sichtbaren Ordner nach. Ohne
  // watch-Implementierung (Tests) laeuft alles wie vorher, nur ohne Watcher.
  workspaceWatcher = watchFile
    ? createWorkspaceWatcher({
        watch: watchFile,
        path,
        // Nur zum Beobachten: Ein 8.3-Kurzname im Pfad bringt libuv unter
        // Windows zum Abbruch des ganzen Prozesses (siehe workspace-watcher).
        realpath: realpathNative,
        fs,
        onError: createWatcherWarning('workspace-watcher'),
        onChange: ({ directories, complete }) =>
          pushToWindow(PUSH.FS_TREE_CHANGED, createWorkspaceTreeChangedEvent({ directories, complete })),
      })
    : null;
  workspaceWatcher?.watchWorkspace(workspaceState.getActiveWorkspaceRoot());

  // Live voice input (#859), and Whisper as its fallback.
  const speechLocale = async () => (await uiPrefsStore.readUIPrefs()).appLocale;
  const realtimeTranscription = createRealtimeTranscriptionService({
    credentials,
    speechProviderId,
    getAppLocale: speechLocale,
  });
  const whisperService = createWhisperService({
    fetchImpl,
    credentials,
    speechProviderId,
    getAppLocale: speechLocale,
  });
  const speech = createSpeechAdapter(realtimeTranscription, whisperService);

  const settingsPresentation = createSettingsPresentationService({ providerCatalog, defaultProviderId, platformCapabilities });

  // Umgebungsangaben fuer den Systemprompt (Issue #138). Die Shell kommt aus
  // derselben Erkennung wie `shell_execute` selbst — sonst nennt der Prompt
  // eine andere Shell, als ein Befehl spaeter startet.
  const environment = createEnvironmentAdapter({
    fs,
    path,
    os,
    appName: APP_NAME,
    getAppVersion,
    describeShell: () => shellSettings.describe(),
  });


  const { engine: chatEngine, llm: chatLlm, toolPolicy: chatToolPolicy } = createChatApplication({
    llmConfigStore,
    mcpConfigStore, // a server's availability per workspace (#1581)
    providerRuntime,
    providerSecrets,
    uiPrefsStore,
    toolRegistry,
    skillsService,
    environment,
    projectInstructions,
    memory,
    rules,
    knowledgeFiles: knowledge.knowledgeFiles,
    knowledgeJournal: knowledge.journal,
    path,
    maxToolRounds: LIMITS.MAX_TOOL_ROUNDS,
    toolPolicyStore,
    approvals,
    sessionGrants,
    // A run off screen keeps its own chat's mode, model, level and history budget — a phone's too (#320, #1194, #1555).
    resolveChatMode: (chatId) => chatSessionSettings.runModeFor(chatId),
    resolveChatPreset: (chatId) => chatSessionSettings.presetFor(chatId),
    resolveReasoningLevel: (chatId) => chatSessionSettings.reasoningEffortFor(chatId),
    resolveHistoryBudget: (chatId) => chatSessionSettings.historyBudgetFor(chatId),
    modelPrices,
    // A run that ended off screen takes its approvals with it.
    onRunStarted: () => onRunsChanged(),
    onRunSettled: () => {
      pruneChatScopedPermissions();
      onRunsChanged();
    },
    // A turn about to go to a cloud model: the chat is no longer local (#1315).
    onCloudTurn: (chatId) => lookups.cloudTurn(chatId),
    // A delegated task in the background reports to main (#1475), see below.
    onBackgroundTask: (event) => onBackgroundTask(event),
    // The chat's own skills and tools, and the card that changes them (#774).
    configProposals: createConfigProposalAdapter({
      chatSessionSettings,
      prepareProposal: (input) => chatConfiguration.prepareProposal(input),
    }),
    toolAdapterDeps: {
      fsService,
      fileChangeRecorder,
      fs,
      path,
      // Harte Grenze: Snotra-eigener Speicher (Konfiguration, Policy, Verlauf).
      protectedRoots: [userDataPath],
      outsideAccess,
      trashItem,
      readOwnSecrets: ownSecrets.readOwnSecrets,
      // Die Freigabekarte nennt die Shell, mit der ein Befehl laufen wuerde (#102).
      describeShell: () => shellRunnerService.describe(),
      // …and whether it would run isolated, with which domains (#329). Waiting for the shell's
      // detection here keeps a card shown early after startup from lacking it.
      describeSandbox: async () => {
        await shellRunnerService.detect();
        return sandboxService.detect();
      },
      // Sandbox opt-out (#357), allowances (#408), environment (#1560): signed policy; a card's candidate (#1471).
      isSandboxDisabled: (workspaceRoot) => toolPolicyStore.isWorkspaceSandboxDisabled(workspaceRoot),
      matchProgramAllowance: (request) => programAllowances.match(request),
      programAllowanceCandidate: (request) => programAllowances.candidateFor(request),
      readProgramAllowances: (workspaceRoot) => toolPolicyStore.readProgramAllowances(workspaceRoot),
      readEnvironment: (workspaceRoot) => toolPolicyStore.readEnvironment(workspaceRoot),
      fingerprintScript: (filePath) => programAllowances.fingerprint(filePath),
      maxScanBytes: LIMITS.MAX_READ_FILE_BYTES,
      // Einmal je Lauf: Tool-Katalog der MCP-Server neu einlesen (Issue #107); the run's folder's (#1581).
      refreshDynamicTools: async (/** @type {{ workspaceRoot?: string|null }|undefined} */ options) => {
        toolRegistry.setDynamicDefinitions(await mcpAdapter.buildToolDefinitions(options));
      },
    },
  });
  runningChatIds = () => chatEngine.runningChatIds();

  // A card waiting while Snotra is in the background or in another chat
  // (#792, step 5). The renderer knows when and writes the words; main shows
  // it, keeps the switch, and on a click brings the window and the chat up.
  const approvalNotifier = createApprovalNotifier({
    notifications,
    isEnabled: defaultOnSwitch(uiPrefsStore, 'approvalNotificationsEnabled'),
    openChat: (chatId) => pushToWindow(PUSH.APPROVAL_NOTIFICATION_OPEN, { chatId }),
  });

  // The feedback form (#1045): sent from here, never from the window.
  const feedback = createFeedbackService({
    fetchImpl: fetchImpl || globalThis.fetch,
    getAppVersion,
    platform: process.platform,
    arch: process.arch,
    getOsVersion: osVersionReader(process, os),
    isKnownProvider: (id) => providerCatalog.exists(id),
    endpoint: resolveFeedbackEndpoint(env),
  });

  // What Settings › Security and the mode pill read (#357, #447, #448).
  const securityPageData = createSecurityPageData({
    chatHistoryStore,
    uiPrefsStore,
    toolRegistry,
    mcpConfigStore,
    pythonRunner,
    shellRunner,
    sandboxService,
    workspaceFolderStore,
    fs,
    onSandboxDetected: notifyToolPermissionsChanged,
    // The tokenizer the tools' context cost is estimated with (#1219).
    tokenizerProfile: createActiveTokenizerProfile(chatLlm),
    getActiveWorkspaceRoot: workspaceState.getActiveWorkspaceRoot, // whose execution tools count (#1581)
  });

  // What the settings, the chat history and the tool permissions decide —
  // reached through IPC by the desktop, directly by any other front end (#1006).
  const settings = createSettingsService({
    secretStore,
    safeStorageKey,
    llmConfigStore,
    uiPrefsStore,
    providerCatalog,
    presets: llmPresets,
    chatSessionSettings,
    skillCatalog: skillsService,
    getActiveWorkspaceRoot: workspaceState.getActiveWorkspaceRoot,
    imageGenerationSettings,
    pythonSettings,
    shellSettings,
    onAppLocaleChanged: rememberedUiPrefs.setAppLocale,
    onShowHiddenFilesChanged: rememberedUiPrefs.setShowHiddenFiles,
    confirmations,
  });
  // Only here / Off here per workspace (#1581), and the MCP servers on a switch.
  const workspaceScopes = (workspaceScopeWiring = createWorkspaceScopes({ uiPrefsStore, confirmations, path, workspaceState, workspaceActivation, workspaceFolderStore, shellSettings, pythonSettings, pythonInterpreter: pythonRunnerService, mcpService, chatEngine, toolRegistry, llmPresets, llmConfigStore, webSearchSettings, onChanged: notifyToolPermissionsChanged }));
  const chatHistory = createChatHistoryService({
    chatHistoryStore,
    chatAttachments,
    getActiveWorkspaceRoot: workspaceState.getActiveWorkspaceRoot,
    isKnownWorkspaceRoot: (folderPath) => workspaceActivation.isKnownFolder(folderPath),
    chatSessionSettings,
    toolCategoryOf: (name) => toolRegistry.getDefinition(name)?.category || null,
  });
  // The list of workspaces, with where each one stopped (#1680).
  const workspaceList = createWorkspaceList({ fs, path, chatHistoryStore, chatHistory, workspaceFolderStore, workspaceState, chatEngine, approvals, uiPrefsStore, toolPolicyStore, llmConfigStore });
  // Cost and tokens across the history, per model and workspace (#1258).
  const usageReport = createUsageReportService({
    chatHistoryStore,
    providerName: (providerId) => providerCatalog.getProvider(providerId)?.name,
  });
  // What a turn means for the stored chat: its cost, its name (#981).
  const conversation = createConversationService({
    engine: chatEngine,
    history: createChatHistoryAdapter(chatHistory),
    // An error is kept in the chat as the interface says it, like the renderer did.
    describeError: (error) => translateMessage(getAppLocale(), error),
  });
  // A task in the background (#1475): card, saved end, hand-over turn.
  onBackgroundTask = createBackgroundTaskFollower({
    conversation,
    push: pushToWindow, PUSH,
    followInWindow: createWindowFollower({ push: pushToWindow, PUSH }),
    chatFolder: async (chatId) => (await chatHistory.load(chatId))?.workspaceRoot ?? null,
    getActiveWorkspaceRoot: workspaceState.getActiveWorkspaceRoot,
    normalizeRoot: storage.normalizeWorkspaceRoot,
  });
  // Skill-Vorschlag durch das Modell (Issue #125, Modus `model`). Its round is
  // paid by the chat the question is typed in (#1266).
  const skillSuggestionService = createSkillSuggestionService({
    llm: chatLlm,
    skillCatalog: skillsService,
    getActiveWorkspaceRoot: workspaceState.getActiveWorkspaceRoot,
    uiPrefsStore,
    bookCost: conversation.bookCost,
  });
  const toolPermissions = createToolPermissionService({
    confirmations,
    toolPolicyStore,
    approvals,
    sessionGrants,
    getActiveWorkspaceRoot: workspaceState.getActiveWorkspaceRoot,
    chatSessionSettings,
    getLocale: getAppLocale,
    describeExecutionTools: securityPageData.describeExecutionTools,
    programAllowances,
    describeChats: securityPageData.describeChats,
    describeTools: securityPageData.describeTools,
    describeWorkspaceChats: securityPageData.describeWorkspaceChats,
    listKnownWorkspaces: securityPageData.listKnownWorkspaces,
    folderExists: securityPageData.folderExists,
    // Read on demand only, so `remote` below is there by then (#1195).
    listRemoteWorkspaces: async () => (await remote.releases.list()).map((entry) => entry.root),
    // The workspace switcher's folders, listed whether or not they hold a setting (#1247).
    listRecentWorkspaces: () => workspaceFolderStore.getValidatedFolderHistory(),
    platform: process.platform, platformCapabilities,
    homeDir: os.homedir(),
    outsideAccess, isFile: (target) => fs.stat(target).then((stat) => stat.isFile(), () => false),
    setupList: createSetupListSources({ fs, path, crypto, chatConfiguration, workspaceScopes, toolRegistry, knowledgeFiles: knowledge.knowledgeFiles }), // a workspace's setup list (#1584)
    workspaceMove: createWorkspaceMoveSources({ uiPrefsStore, chatHistoryStore, chatHistory, workspaceFolderStore, workspaceActivation, fsService, fs, path }), // arriving in a workspace (#1585)
  });

  // Pairing a phone as the mobile remote (#1114), and the channel to it (#1192).
  // Nothing of it runs before the user starts a pairing or the application
  // starts it with a phone already paired (R7); its Allow comes from the
  // user-confirmation port.
  // Switching developer mode says so in a notice; reading it at start does not (#1213).
  developerMode.subscribe(developerModeNotices(notices));
  // Never rejects: a preference that cannot be read counts as off, with a warning.
  void developerMode.load();

  // The cards a phone follows, and who answered them (#1194, step 3).
  approvals.observe((event) => remoteActivity.publishApproval(event));

  // The phone opens another folder through the window (#1194, step 2c); its answer comes over IPC.
  const remoteWorkspaceSwitch = createWindowWorkspaceSwitch({ push: pushToWindow, PUSH, randomUUID: () => crypto.randomUUID() });

  const remote = createRemoteBridge({
    // Opens Settings › Remote access and pairing while it is on (#1213).
    developerMode,
    userDataPath,
    secretStore,
    safeStorageKey,
    fs,
    path,
    fetchImpl,
    confirmations,
    receipts: { redeem: confirmationReceipts.redeem },
    getLocale: getAppLocale,
    getAppVersion,
    relay: remoteRelay,
    // What the phone may read of the desktop and ask of it (#1194): chats of
    // the released workspaces, and turns in them through the conversation
    // service, with each chat's own model, mode and level (§7.3).
    desktop: createRemoteDesktopAdapter({
      chatHistory,
      workspaceFolderStore,
      getActiveWorkspaceRoot: workspaceState.getActiveWorkspaceRoot,
      normalizeRoot: (root) => storage.normalizeWorkspaceRoot(root),
      runningChatIds: () => chatEngine.runningChatIds(),
      listPendingApprovals: () => approvals.listPending(),
      // A phone answers a card with allow once or deny only (#1194, step 3).
      respondToApproval: (requestId, answer, by) => approvals.respondFromRemote(requestId, answer, by),
      activity: remoteActivity,
      conversation,
      llm: chatLlm,
      // The mode a run of the chat would read, through the same adapter.
      chatMode: async (chatId) => (await /** @type {NonNullable<typeof chatToolPolicy>} */ (chatToolPolicy).read({ chatId })).mode,
      rememberReasoning: (chatId, level) => chatSessionSettings.rememberReasoningEffortFor(chatId, level), // #1304
      describeConfiguration: async ({ chatId, workspaceRoot }) => chatConfiguration.describe({
        workspaceRoot,
        // The skills a chat called with "/name" only its window knows.
        chatSkillNames: [],
        overrides: await chatSessionSettings.configOverridesFor(chatId),
      }),
      // The window shows a phone's turn as it runs (#1194, step 2b).
      followInWindow: createWindowFollower({ push: pushToWindow, PUSH }),
      // And opens the folder the phone asks for, saying so in a notice (step 2c).
      switchInWindow: (root) => remoteWorkspaceSwitch.switchTo(root),
      activateKnownFolder: (root) => workspaceActivation.activateKnownFolder(root),
      onSwitched: (root) => postRemoteWorkspaceSwitch(notices, path.basename(root)),
    }),
    normalizeRoot: (root) => storage.normalizeWorkspaceRoot(root),
    // Awake while the phone follows a run that works (#1196).
    powerSave,
  });
  onRunsChanged = () => remote.presence.setRunningChats(runningChatIds());
  remoteAnswersCards = remote.answersCards;

  // A card granted for the session, a chat left, a rule changed: the settings
  // list of session approvals follows at once (#447).
  sessionGrants.onChange(notifyToolPermissionsChanged);

  /** Makes the renderer read the permission state again — the mode pill (#357). */
  function notifyToolPermissionsChanged() {
    pushToWindow(PUSH.TOOL_PERMISSIONS_CHANGED);
  }

  function dispose() {
    providerRuntime.disposeAll();
    skillsWatcher?.close();
    workspaceWatcher?.close();
    // Synchron und hart: `will-quit` wartet auf nichts, und die MCP-Prozesse
    // laufen in einer eigenen Prozessgruppe — ohne das hier ueberlebten sie
    // die App (Issue #106).
    mcpService.disposeSync();
    // The same for a command or script still running (#506): both start it
    // in a process group of their own, and the timer that would end it goes
    // with this process.
    shellRunnerService.disposeSync();
    pythonRunnerService.disposeSync();
    // A pairing still running is cancelled at the relay (#1114), the
    // presence record of the channel deleted (#1192).
    remote.dispose();
    // The proxy servers live in this process and go with it; this only
    // tidies up what the runtime keeps on disk.
    void sandboxService.shutdown();
  }

  return {
    // What the IPC handlers of a front end are registered on.
    os,
    knowledge,
    remoteActivity,
    notices,
    secretStore,
    safeStorageKey,
    confirmations,
    platformCapabilities,
    storage,
    modelPrices,
    chatAttachments,
    llmConfigStore,
    uiPrefsStore,
    chatHistoryStore,
    workspaceFolderStore,
    providerCatalog,
    providerModels,
    rememberedUiPrefs,
    getAppLocale,
    getShowHiddenFiles,
    webSearchSettings,
    imageGenerationSettings,
    toolPolicyStore,
    approvals,
    sessionGrants,
    chatSessionSettings,
    workspaceActivation,
    fsService,
    filesystem,
    fileChangeRecorder,
    pdfAssets,
    programAllowances,
    pythonSettings,
    shellSettings,
    memory,
    toolRegistry,
    mcpSettings,
    skillsService,
    chatConfiguration,
    workspaceScopes,
    workspaceList,
    speech,
    settingsPresentation,
    chatEngine,
    approvalNotifier,
    feedback,
    skillSuggestionService,
    securityPageData,
    settings,
    chatHistory,
    usageReport,
    conversation,
    toolPermissions,
    remote,
    remoteWorkspaceSwitch,
    developerMode,
    notifyToolPermissionsChanged,
    dispose,
    /** The quit waits for this before the process ends (#679). */
    whenWritesSettled: () => storage.whenWritesSettled(),
    /** Beim Start einmal Interpreter suchen und die Einstellung uebernehmen (Issue #86). */
    initToolRuntimes: () =>
      startToolRuntimes({
        runtimes: [
          { name: 'python', start: () => pythonSettings.refresh() },
          { name: 'shell', start: () => shellSettings.refresh() },
          { name: 'web search', start: () => webSearchSettings.refresh() },
          { name: 'image generation', start: () => imageGenerationSettings.refresh() },
          // The saved MCP servers (#108), lazily: no process starts yet.
          { name: 'MCP', start: () => mcpSettings.start() },
        ],
        // Only now is it known which execution tools are there and whether
        // they run isolated; the mode pill read its state before that (#357).
        // Also after a failure: the others did start (#1002).
        onSettled: notifyToolPermissionsChanged,
      }),
    getValidatedLastFolder: () => workspaceFolderStore.getValidatedLastFolder(),
  };
}

module.exports = {
  createCore,
};
