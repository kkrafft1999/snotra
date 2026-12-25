import contracts from './generated/contracts.js';
import { appStore } from './state/store.js';
import { initTheme } from './components/ThemeManager.js';
import { initSidebarResizer } from './components/SidebarResizer.js';
import { initFileTree } from './components/FileTree.js';
import { initVoiceRecorder } from './voice/VoiceRecorder.js';
import { initChatModelPicker } from './components/ChatModelPicker.js';
import { initChatTaskKind } from './components/ChatTaskKind.js';
import { initChatDistilAction } from './components/ChatDistilAction.js';
import { initChatStream } from './components/ChatStream.js';
import { initMentionAutocomplete } from './components/MentionAutocomplete.js';
import { createWorkspacePathSource } from './tree/workspacePaths.js';
import { initSkillAutocomplete } from './components/SkillAutocomplete.js';
import { initSkillSuggestion } from './components/SkillSuggestion.js';
import { createSkillCatalogSource } from './chat/skillCatalogSource.js';
import { SANDBOX_SETTINGS_EVENT } from './chat/sandboxBlocked.js';
import { INJECTION_HELP_EVENT, openInjectionHelp } from './chat/injectionFlags.js';
import { initChatHistoryPanel } from './components/ChatHistoryPanel.js';
import { initSettingsModal } from './components/SettingsModal.js';
import { initUpdateDialog } from './components/UpdateDialog.js';
import { initAppNotices } from './components/AppNotices.js';
import { initFileInfoDialog } from './components/FileInfoDialog.js';
import { initFeedbackDialog } from './components/FeedbackDialog.js';
import { initUsageReportDialog } from './components/UsageReportDialog.js';
import { initToolPermissionState } from './state/tool-permissions.js';
import { initToolModePicker } from './components/ToolModePicker.js';
import { initChatConfigIndicator } from './components/ChatConfigIndicator.js';
import { initFolderSandboxShield } from './components/FolderSandboxShield.js';
import { initComposerBarLayout } from './components/ComposerBarLayout.js';
import { initToolApprovalCards } from './components/ToolApprovalCard.js';
import { initToolPermissionsPanel } from './components/ToolPermissionsPanel.js';
import { initMcpPanel } from './components/McpPanel.js';
import { initMemoryPanel } from './components/MemoryPanel.js';
import { initKnowledgePanel } from './components/KnowledgePanel.js';
import { createKnowledgeHints } from './components/KnowledgeHints.js';
import { initAppVersionBadge } from './components/AppVersionBadge.js';
import { initRemoteIndicator } from './components/RemoteIndicator.js';
import { initWorkspaceHeader } from './components/WorkspaceHeader.js';
import { createWorkspacePage } from './components/WorkspacePage.js';
import { createWorkspaceSigns } from './state/workspace-signs.js';
import { initWorkspaceBar } from './components/WorkspaceBar.js';
import { initWorkspaceDialog } from './components/WorkspaceDialog.js';
import { initKitPanel } from './components/KitPanel.js';
import { initSetupListPrompt } from './components/SetupListDialog.js';
import { initWorkspaceMovePrompt } from './components/WorkspaceMoveDialog.js';
import { initWorkspaceWelcome } from './components/WorkspaceWelcome.js';
import { createWorkspaceReadiness } from './utils/workspace-readiness.js';
import { contentPaneVisibleOnStart } from './utils/startupLayout.js';
import { restoreMarkdownZoom } from './file-views/markdown-zoom.js';
import { t, setLocale, onLocaleChange } from './i18n.js';
import { reportUncaughtErrors } from './utils/uncaught-errors.js';
import { pinDocumentScroll } from './utils/pin-document-scroll.js';

const api = window.electronAPI;

// First thing, so that whatever goes wrong while the rest starts up is
// counted too (#978): main logs it and shows the background-error notice.
reportUncaughtErrors(window, (report) => api?.reportUncaughtError?.(report));
// The panes scroll, the window does not (#1639).
pinDocumentScroll(document);
const DEFAULT_MAX_TOOL_ROUNDS = 14;

// app.js hält nur noch die Elemente, die es selbst bedient (Input-Höhe,
// Content-Pane-Toggle, Öffnen-Buttons) — alle anderen Selektoren leben in
// den jeweiligen Components.
const appRoot = document.getElementById('app');
const btnToggleSidebar = document.getElementById('btn-toggle-sidebar');
const btnToggleContentPane = document.getElementById('btn-toggle-content-pane');
const btnToggleChatPanel = document.getElementById('btn-toggle-chat-panel');
const chatInput = document.getElementById('chat-input');
const chatInputRow = document.getElementById('chat-input-row');
const btnChatNew = document.getElementById('btn-chat-new');

const theme = initTheme();

let syncInputHeightRaf = null;
function syncChatInputHeight() {
  if (syncInputHeightRaf !== null) return;
  syncInputHeightRaf = requestAnimationFrame(() => {
    syncInputHeightRaf = null;
    const el = chatInput;
    el.style.height = '0px';
    const h = el.scrollHeight;
    el.style.height = `${h}px`;
    if (chatInputRow) {
      chatInputRow.classList.toggle('chat-input-row--multiline', h > 52);
    }
  });
}

chatInput.addEventListener('input', syncChatInputHeight);
window.addEventListener('resize', syncChatInputHeight);
let chatInputRowResizeObserver = null;
if (typeof ResizeObserver !== 'undefined' && chatInputRow) {
  chatInputRowResizeObserver = new ResizeObserver(() => syncChatInputHeight());
  chatInputRowResizeObserver.observe(chatInputRow);
}

window.addEventListener('beforeunload', () => {
  if (syncInputHeightRaf !== null) {
    cancelAnimationFrame(syncInputHeightRaf);
    syncInputHeightRaf = null;
  }
  chatInputRowResizeObserver?.disconnect();
  if (sidebarAnimationTimer !== null) {
    clearTimeout(sidebarAnimationTimer);
    sidebarAnimationTimer = null;
  }
});

/** A column that is hidden must not take the focus with it (#586). */
function keepFocusOutOf(columnId, toggle) {
  if (document.getElementById(columnId)?.contains(document.activeElement)) toggle?.focus();
}

function setContentPaneVisible(visible) {
  if (!visible) keepFocusOutOf('content', btnToggleContentPane);
  if (visible) {
    appRoot.classList.remove('app--no-preview');
    btnToggleContentPane.title = t('titlebar.preview.hide');
    btnToggleContentPane.setAttribute('aria-label', t('titlebar.preview.hide'));
    btnToggleContentPane.setAttribute('aria-pressed', 'true');
  } else {
    appRoot.classList.add('app--no-preview');
    btnToggleContentPane.title = t('titlebar.preview.show');
    btnToggleContentPane.setAttribute('aria-label', t('titlebar.preview.show'));
    btnToggleContentPane.setAttribute('aria-pressed', 'false');
  }
}

// Die mittlere Spalte startet zu und klappt erst auf, wenn feststeht, dass kein
// Chat wiederhergestellt wird (Issue #208). Andersherum blitzte der Startschirm
// jedes Mal kurz auf und spraenge gleich wieder weg.
setContentPaneVisible(false);

// Beide Merker gehoeren nur dem Start: ob der geladene Ordner eine Konversation
// zurueckgebracht hat, und ob der Nutzer waehrend des Starts schon selbst
// geschaltet hat — dann hat seine Hand Vorrang.
let chatRestoredOnLoad = false;
let contentPaneToggledByUser = false;
// The stored choice from the title-bar switch, read once at the start; every
// folder opened later is decided against it as well (#351).
let storedContentPanePreference;
// Until the start has laid out the column, a folder switch leaves it alone:
// the start decides once it knows its folder and its chat.
let startupLayoutApplied = false;

function contentPaneShown() {
  return !appRoot.classList.contains('app--no-preview');
}

/**
 * A folder was opened — at the start or by a switch (#351). The column
 * follows the rule in startupLayout.js unless the user's hand has shaped it in
 * this session, and a visible column with nothing in it shows the folder's
 * README instead of the start screen.
 */
async function applyFolderContentPane({ hasFolder, chatWidthRemembered = true }) {
  // A new workspace is welcomed instead of its README (#1585) — once, also
  // where the column is kept shut. A folder found with *Find…* is no new one.
  if (hasFolder && foundFor?.folder !== appStore.rootPath && !chatRestoredOnLoad && await workspaceWelcome.showIfDue(appStore.rootPath)) return;
  const readme = hasFolder ? await fileTree.readableFolderReadme().catch(() => null) : null;
  if (!contentPaneToggledByUser) {
    const visible = contentPaneVisibleOnStart({
      preference: storedContentPanePreference,
      chatRestored: chatRestoredOnLoad,
      hasFolder,
      folderHasReadme: readme !== null,
    });
    setContentPaneVisible(visible);
    // Ohne Ordner steht in der Spalte der Startschirm, und der braucht nicht
    // mehr als seine 624 px (Issue #258). Den Rest bekommt der Chat — ausser die
    // Breite ist gemerkt, dann gilt sie.
    if (visible && hasFolder !== true && !chatWidthRemembered) {
      panelResizer?.fitChatToWelcome();
    }
  }
  if (readme && contentPaneShown()) await fileTree.showFolderReadme(readme).catch(() => {});
}

btnToggleContentPane.addEventListener('click', async () => {
  contentPaneToggledByUser = true;
  const wasVisible = !appRoot.classList.contains('app--no-preview');
  const visibleAfterToggle = !wasVisible;
  setContentPaneVisible(visibleAfterToggle);
  // Shown with nothing in it, the column has the folder's README rather than
  // the start screen (#351).
  if (visibleAfterToggle) {
    void fileTree.readableFolderReadme()
      .then((readme) => fileTree.showFolderReadme(readme))
      .catch(() => {});
  }
  try {
    await api.setUIPrefs({ contentPaneVisible: visibleAfterToggle });
  } catch {
    setContentPaneVisible(wasVisible);
  }
});

// ── Chat-Spalte ein-/ausblenden ────────────────────────────────────────────
// Spiegelbild zur mittleren Anzeige: derselbe Mechanismus, dieselbe Klasse an
// #app, derselbe Knopf — nur auf der anderen Seite der Titelzeile. Bleibt der
// Chat weg, steht rechts nur noch der Verlauf.
function setChatPanelVisible(visible) {
  if (!visible) keepFocusOutOf('chat-panel', btnToggleChatPanel);
  const label = t(visible ? 'titlebar.chat.hide' : 'titlebar.chat.show');
  appRoot.classList.toggle('app--no-chat', !visible);
  btnToggleChatPanel.title = label;
  btnToggleChatPanel.setAttribute('aria-label', label);
  btnToggleChatPanel.setAttribute('aria-pressed', visible ? 'true' : 'false');
  // Die Eingabezeile misst ihre Hoehe an sich selbst; weggeschaltet misst sie
  // 0. Ohne dieses Nachmessen kaeme sie einzeilig zurueck, auch wenn ein
  // langer Entwurf drinsteht.
  if (visible) syncChatInputHeight();
}

function revealChatPanel() {
  if (!appRoot.classList.contains('app--no-chat')) return;
  setChatPanelVisible(true);
  panelResizer?.ensureRoomForWorkspace();
  void api.setUIPrefs({ chatPanelVisible: true }).catch(() => {});
}

btnToggleChatPanel.addEventListener('click', async () => {
  const wasVisible = !appRoot.classList.contains('app--no-chat');
  const visibleAfterToggle = !wasVisible;
  setChatPanelVisible(visibleAfterToggle);
  panelResizer?.ensureRoomForWorkspace();
  try {
    await api.setUIPrefs({ chatPanelVisible: visibleAfterToggle });
  } catch {
    setChatPanelVisible(wasVisible);
    panelResizer?.ensureRoomForWorkspace();
  }
});

// ── Seitenleiste ein-/ausblenden (Issue #167) ──────────────────────────────
// Der Zustand steht am Knopf (aria-pressed) und an #app; das Aussehen kommt
// vollstaendig aus dem CSS. Das Kuerzel steht im Tooltip, weil der Knopf sonst
// nichts davon verraet — geschaltet wird es im Menue des Main-Prozesses.
// Off the Mac the key name follows the interface language (#586): "Ctrl+B"
// in English, "Strg+B" in German.
const sidebarShortcut = () => (navigator.userAgent.includes('Mac') ? '\u2318B' : t('titlebar.sidebar.shortcut'));

// Nur fuer die Dauer des Umschaltens laeuft die Breiten-Transition; danach muss
// sie wieder weg, sonst haengt der Trenner beim Ziehen hinterher.
let sidebarAnimationTimer = null;
function runSidebarTransition() {
  appRoot.classList.add('app--sidebar-animating');
  if (sidebarAnimationTimer !== null) clearTimeout(sidebarAnimationTimer);
  // Etwas mehr als --ds-motion-medium (0,3 s) — transitionend feuert nicht
  // zuverlaessig, wenn der Wert sich rechnerisch nicht aendert.
  sidebarAnimationTimer = setTimeout(() => {
    sidebarAnimationTimer = null;
    appRoot.classList.remove('app--sidebar-animating');
  }, 360);
}

function setSidebarVisible(visible, { animate = true } = {}) {
  // Cmd/Ctrl+B with the focus in the tree, say.
  if (!visible) keepFocusOutOf('sidebar', btnToggleSidebar);
  if (animate) runSidebarTransition();
  appRoot.classList.toggle('app--no-sidebar', !visible);
  const label = t(visible ? 'titlebar.sidebar.hide' : 'titlebar.sidebar.show');
  btnToggleSidebar.title = `${label} (${sidebarShortcut()})`;
  btnToggleSidebar.setAttribute('aria-label', label);
  btnToggleSidebar.setAttribute('aria-pressed', visible ? 'true' : 'false');
}

async function toggleSidebar() {
  const wasVisible = !appRoot.classList.contains('app--no-sidebar');
  const visibleAfterToggle = !wasVisible;
  setSidebarVisible(visibleAfterToggle);
  try {
    await api.setUIPrefs({ sidebarVisible: visibleAfterToggle });
  } catch {
    setSidebarVisible(wasVisible);
  }
}

// A folder chosen on the start screen is opened to be looked at: a hidden
// sidebar comes back with it, and stays back.
function revealSidebar() {
  if (!appRoot.classList.contains('app--no-sidebar')) return;
  void toggleSidebar();
}

btnToggleSidebar.addEventListener('click', () => {
  void toggleSidebar();
});

/**
 * Asks the focused element whether it takes a formatting key (#1422): the
 * Markdown preview, while it is edited, answers `snotra:format-shortcut` by
 * cancelling it. True when it did.
 */
function formatShortcutTaken(command) {
  const target = document.activeElement;
  if (!target || target === document.body) return false;
  const event = new CustomEvent('snotra:format-shortcut', { detail: { command }, bubbles: true, cancelable: true });
  return !target.dispatchEvent(event);
}

// Menue "Ansicht > Seitenleiste ein-/ausblenden" bzw. Cmd/Ctrl+B — the key
// means bold in a text that is being formatted (#1422).
api.onToggleSidebar?.((detail) => {
  if (detail?.viaShortcut && formatShortcutTaken('bold')) return;
  void toggleSidebar();
});

// The three column toggles carry their text in JavaScript, not in the markup —
// it depends on state. `applyTranslations` therefore does not catch them on a
// language change; this follow-up does (epic #277).
onLocaleChange(() => {
  setContentPaneVisible(!appRoot.classList.contains('app--no-preview'));
  setChatPanelVisible(!appRoot.classList.contains('app--no-chat'));
  setSidebarVisible(!appRoot.classList.contains('app--no-sidebar'), { animate: false });
});

// Parts further down that follow the active model (#1013); set once they exist.
let afterLlmStateChange = () => {};
let modelReady = () => true;
// The kind of task in the chat header (#1282) is drawn with the title.
const chatTaskKind = initChatTaskKind({ api, appStore });
// "Distil into knowledge…" in the chat header (#1317). `chatStream` exists by
// the time anyone clicks.
const chatDistil = initChatDistilAction({
  appStore,
  send: (text) => chatStream.sendChatMessage({ text }),
  modelReady: () => modelReady(),
});
const modelPicker = initChatModelPicker({
  api,
  appStore,
  onLlmStateChanged: () => afterLlmStateChange(),
  onChatTitleShown: () => {
    chatTaskKind.sync();
    chatDistil.sync();
  },
});
// A phone set the level of the chat on screen (#1304): the model button shows it.
api.onChatReasoningChanged?.((payload) => {
  if (payload?.chatId && payload.chatId === appStore.currentChatId) void modelPicker.refreshLLMState().catch(() => {
    // The button keeps the old level until the next read; the phone was answered already.
  });
});

/**
 * Chat switches still on their way (#564): the start-up, a folder's chat being
 * loaded, a chat being activated. Until main has applied the chat's stored
 * mode, a mode chosen in the chat bar waits — otherwise the switch overwrites
 * it, and the chat on screen silently runs under a mode nobody chose.
 */
const pendingChatSwitches = new Set();
function trackChatSwitch(promise) {
  pendingChatSwitches.add(promise);
  // `finally`, so that a failure still reaches whoever awaits the switch.
  return promise.finally(() => pendingChatSwitches.delete(promise));
}
async function chatSwitchesSettled() {
  while (pendingChatSwitches.size > 0) await Promise.allSettled([...pendingChatSwitches]);
}

// Tool-Berechtigungen (Issue #67): ein geteilter Stand für Chat-Pille und
// Einstellungen, Freigabe-Karten melden sich beim Main als Oberfläche an.
const toolPermissions = initToolPermissionState({ api, whenChatSettled: chatSwitchesSettled });
// The way to the sandbox switch — from the card (#357), the mode menu (#396),
// the shield next to the folder name (#398) and the blocked-resource box.
// Since #1583 a workspace's sandbox and programs are set on its page: the
// dialog opens at the row. Without a folder, the base kit in the settings.
// Both are built further down and only reached on a click.
const openSandboxSettings = () => {
  if (appStore.rootPath && workspaceDialog.open({ reveal: { kind: 'settings', id: 'sandbox' } })) return;
  settingsModal.openSettingsModal({ panel: 'sandbox', focus: 'sandbox' });
};
const openAllowanceSettings = () => {
  if (appStore.rootPath && workspaceDialog.open({ reveal: { kind: 'shell', id: 'add:program' } })) return;
  settingsModal.openSettingsModal({ panel: 'sandbox', focus: 'programs' });
};
// The box "The sandbox blocked …" under a message asks for it with an event
// (#1119): it is drawn deep inside the chat, which knows nothing of the settings.
document.addEventListener(SANDBOX_SETTINGS_EVENT, () => openSandboxSettings());
// The help link of a flagged tool result (#1011).
document.addEventListener(INJECTION_HELP_EVENT, () => openInjectionHelp(api));
const openSecuritySettings = () => settingsModal.openSettingsModal({ panel: 'security' });
initToolModePicker({ toolPermissions, onOpenSandboxSettings: openSandboxSettings, onOpenSecuritySettings: openSecuritySettings });
// Skills and tools of the open chat (#773). The settings are built further
// down and only reached on a click.
const chatConfig = initChatConfigIndicator({
  api,
  appStore,
  onOpenSettings: ({ panel, target }) => settingsModal.openSettingsModal({ panel, target }),
});
// An entry without tools says so at the composer (#1013).
afterLlmStateChange = () => chatConfig.redraw();
modelReady = () => modelPicker.activeProviderConfigured();
// A tool switched in the settings changes the list.
toolPermissions.subscribe(() => void chatConfig.refresh());
// A narrow chat puts the pills on a row of their own (#400).
initComposerBarLayout();
initFolderSandboxShield({ toolPermissions, onOpenSandboxSettings: openSandboxSettings });
// Runs per chat (#320): cards and runs report changes, the history column
// marks its rows. It is built further down, hence the indirection.
let syncRunMarkers = () => {};
// The user and the agent never write the same file at once (#863): while a
// chat run is active the preview does not edit. The tree is built further
// down as well.
let syncPreviewEditingLock = () => {};
const approvalCards = initToolApprovalCards({
  api,
  appStore,
  onPendingChanged: () => syncRunMarkers(),
  onOpenSandboxSettings: openSandboxSettings,
  getHomeDir: () => toolPermissions.get()?.homeDir || '',
  onOpenAllowanceSettings: openAllowanceSettings,
  // A chat without a title yet goes by its first message, as in the history.
  getChatTitle: (chatId) => {
    const onScreen = chatId && chatId === appStore.currentChatId;
    const chat = onScreen
      ? { title: appStore.currentChatTitle, messages: appStore.chatMessages }
      : appStore.chatRuns.get(chatId)?.chat;
    return chat?.title || contracts.inferChatTitleText(chat?.messages) || '';
  },
});
const toolPermissionsPanel = initToolPermissionsPanel({ toolPermissions });
const mcpPanel = initMcpPanel({ api, getRoot: () => appStore.rootPath || null });
// Settings › Knowledge (#1278): the facts and the rest of the page refresh
// together — the rest first, since it brings the review's hints (#1279) the
// facts draw under their entries.
const knowledgeHints = createKnowledgeHints({ api });
const facts = initMemoryPanel({ api, hints: knowledgeHints });
const knowledgePanel = initKnowledgePanel({ api, hints: knowledgeHints });
const memoryPanel = { ...facts, refresh: async () => { await knowledgePanel.refresh(); await facts.refresh?.(); } };
knowledgeHints.reload = () => knowledgePanel.refresh();
knowledgeHints.refreshAll = () => memoryPanel.refresh();

/**
 * Chat wird zum aktiven (Issue #211): Der Main stellt Modell und Freigabemodus
 * dieses Chats her, danach ziehen die beiden Pillen nach. `activation` trennt
 * den ausdruecklichen Wechsel im Verlauf vom automatischen Wiederherstellen
 * beim Start oder Ordnerwechsel — nur der ausdrueckliche holt „Auto“ zurueck.
 */
function activateChatSession(chatId, activation = contracts.CHAT_ACTIVATION.EXPLICIT) {
  return trackChatSwitch((async () => {
    try {
      await api.activateChatSession?.(chatId, activation);
    } catch {
      // Bleibt es beim gerade eingestellten Modell und Modus, laeuft der Chat
      // weiter — die Pillen zeigen dann eben den unveraenderten Stand.
    }
    await Promise.all([modelPicker.refreshLLMState(), toolPermissions.refresh()]);
  })());
}

const voice = initVoiceRecorder({
  api,
  onInputChanged: syncChatInputHeight,
});

// @-Vervollständigung (Issue #52); hängt sich per Capture-Listener ans Eingabefeld,
// die Reihenfolge zu initChatStream ist daher unkritisch.
// The workspace's paths, read by the `@` menu and by the tree's filter
// (#350) alike — so both find the same files.
const workspacePaths = createWorkspacePathSource({ api, appStore });

const mentionAutocomplete = initMentionAutocomplete({
  api,
  appStore,
  onInputChanged: syncChatInputHeight,
  paths: workspacePaths,
});

// Beide Skill-Teile im Chat lesen denselben Katalog (Issue #125).
const skillCatalog = createSkillCatalogSource({ api, appStore });

// /-Vervollstaendigung fuer Skills (Issue #124); wie die @-Variante per
// Capture-Listener, die beiden Listen schliessen sich durch ihre Suchmuster
// gegenseitig aus.
const skillAutocomplete = initSkillAutocomplete({
  catalog: skillCatalog,
  onInputChanged: syncChatInputHeight,
});

// Vorschlag unter dem Eingabefeld (Issue #125). Erscheint nur, solange eine
// „/“-Abfrage offen ist — die Liste steht ueber dem Feld, der Hinweis
// darunter.
const skillSuggestion = initSkillSuggestion({
  catalog: skillCatalog,
  api,
  onInputChanged: syncChatInputHeight,
  onApplied: () => skillAutocomplete.close(),
  // The chat the round is booked on (#1266).
  getChatId: () => appStore.currentChatId,
});

// Der Datei-Watcher im Main meldet neue, geaenderte und entfernte Skills
// (Issue #126). Liste und Vorschlag ziehen dadurch sofort nach, statt auf das
// Ablaufen der Cache-Frist zu warten (Issue #130) — die Liste bleibt dabei
// offen, falls die Meldung mitten in der Eingabe eintrifft.
skillCatalog.onInvalidated(() => {
  skillAutocomplete.refresh();
  skillSuggestion.refresh();
  // A new folder and a changed skill folder both end up here (#773).
  void chatConfig.refresh();
});
api.onSkillsChanged?.(() => skillCatalog.invalidate());

const chatStream = initChatStream({
  api,
  appStore,
  // The pill follows what a proposal card switched (#774).
  onConfigChanged: () => void chatConfig.refresh(),
  onSendStateShown: () => {
    chatDistil.sync();
    // The first message ends the way back to a new workspace's selection (#1683).
    if (appStore.chatInFlight) workspaceWelcome.chatStarted();
  },
  onInputChanged: syncChatInputHeight,
  stopChatVoiceListening: voice.stopChatVoiceListening,
  activeProviderConfigured: () => modelPicker.activeProviderConfigured(),
  activeProviderSupportsImages: () => modelPicker.activeProviderSupportsImages(),
  activeImageLimit: () => modelPicker.activeImageLimit(),
  activeImageFormats: () => modelPicker.activeImageFormats(),
  syncLiveDot: () => modelPicker.syncLiveDot(),
  syncChatTitle: () => modelPicker.syncChatTitle(),
  refreshLlmState: () => modelPicker.refreshLLMState(),
  onWorkspaceFileWritten: (relativePath, chatId, change) => {
    mentionAutocomplete.invalidate();
    // Marked before the redraw, so the new row is drawn with its mark (#347),
    // and with what changed, for "Show changes" (#348).
    fileTree.recordAgentFile('write', relativePath, chatId, change);
    return fileTree.notifyExternalFileWrite(relativePath);
  },
  onWorkspaceFileRead: (relativePath, chatId) => fileTree.recordAgentFile('read', relativePath, chatId),
  onChatSwitched: () => {
    fileTree.syncAgentMarks();
    // A skill invoked with "/name" is on in its own chat only (#773).
    void chatConfig.refresh();
  },
  showFileChanges: (request) => fileTree.showFileChanges(request),
  openWorkspaceFile: (path, options) => fileTree.openWorkspaceFile(path, options),
  getHomeDir: () => toolPermissions.get()?.homeDir || '',
  approvalCards,
  // Sprung von einer Skill-Zeile der Token-Aufschlüsselung zu ihrem Schalter
  // (Issue #174). settingsModal entsteht weiter unten — der Aufruf passiert
  // erst zur Laufzeit.
  openSkillSettings: (skillName) => settingsModal.openSettingsModal({ panel: 'skills', skillName }),
  // From the cost popover to the price of a model (#949).
  openPriceSettings: (model) => settingsModal.openSettingsModal({ panel: 'models', target: 'heading-model-prices', priceModel: model }),
  activateChatSession,
  // Steht die Verlaufsspalte offen, soll sie den neuen Titel und den neuen
  // Zeitpunkt gleich zeigen statt erst beim naechsten Einblenden.
  onChatPersisted: () => {
    if (chatHistory.isHistoryOpen()) void chatHistory.renderHistoryList();
    void chatConfig.refresh();
  },
  onRunsChanged: () => {
    syncRunMarkers();
    syncPreviewEditingLock();
  },
});
// From here on the token counter follows the chat's budget as well (#1565):
// a chat switch or a step chosen in the panel brings the chat's own step with
// main's state, and the figures follow it at once.
afterLlmStateChange = () => {
  chatConfig.redraw();
  chatStream.syncTokenUsage();
};

// Der Resizer entsteht erst in der Startsequenz, der Verlauf braucht ihn aber
// schon beim ersten Umschalten — deshalb ueber diesen Merker statt direkt.
let panelResizer = null;

const chatHistory = initChatHistoryPanel({
  api,
  appStore,
  stopChatVoiceListening: voice.stopChatVoiceListening,
  renderChatMessages: chatStream.renderChatMessages,
  updateChatChrome: () => modelPicker.updateChatChrome(),
  onInputChanged: syncChatInputHeight,
  setChatTokenUsage: (usage, options) => chatStream.setChatTokenUsage(usage, options),
  resetChatTokenUsage: () => chatStream.resetChatTokenUsage(),
  seedGreetingIfWorkspace: (workspaceRoot) => chatStream.seedGreetingIfWorkspace(workspaceRoot),
  activateChatSession,
  onNewChatStarted: async () => {
    await chatStream.startNewChat();
    modelPicker.updateChatChrome();
  },
  // Nach dem Umschalten teilt der Resizer die Breiten neu auf — sonst stuende
  // die neue Spalte ueber dem Arbeitsbereich.
  onVisibilityChanged: (_open, meta) => panelResizer?.handleHistoryVisibility(meta),
  // Wer einen Chat im Verlauf anklickt, will ihn sehen — genau wie der Klick
  // auf eine Datei die mittlere Spalte zurueckholt.
  revealChatPanel,
  runs: chatStream.runs,
});
syncRunMarkers = () => chatHistory.syncRunMarkers();
// A click on the notification about a waiting card (#792, step 5): main has
// brought the window up; the chat the card waits in comes on screen.
api.onApprovalNotificationOpen?.((payload) => {
  const chatId = typeof payload?.chatId === 'string' ? payload.chatId : '';
  if (chatId && chatId !== appStore.currentChatId) void chatHistory.openChatSession(chatId);
});

const updateDialog = initUpdateDialog({ api });
// Files a store could not read and put aside, or cannot save (#1001).
initAppNotices({ api });
// "Information" from the tree's context menu, in Snotra's own dialog (#849).
initFileInfoDialog({ api });

// "Manage usage" next to the input while the chat runs on the ChatGPT plan (#1449).
document.getElementById('chat-plan-manage')?.addEventListener('click', (event) => {
  event.preventDefault();
  api.openExternal?.('https://chatgpt.com/settings/usage')
    ?.catch?.((err) => console.error('[chat] Opening the usage page failed:', err));
});

const settingsModal = initSettingsModal({
  api,
  appStore,
  // A column header of All workspaces › Overview (#1583): that workspace's
  // page, its folder opened first when another one is open.
  openWorkspace: async (root, reveal = null) => {
    if (typeof root !== 'string' || !root) return;
    if (root !== appStore.rootPath && !(await fileTree.openProject(root))) return;
    workspaceDialog.open(reveal ? { reveal } : {});
  },
  stopChatVoiceListening: voice.stopChatVoiceListening,
  closeChatModelMenu: () => modelPicker.closeChatModelMenu(),
  refreshLLMState: () => modelPicker.refreshLLMState(),
  findProviderMeta: (id) => modelPicker.findProviderMeta(id),
  updateChatChrome: () => modelPicker.updateChatChrome(),
  onCheckUpdates: () => updateDialog.checkNow(),
  toolPermissionsPanel,
  toolPermissions,
  mcpPanel,
  memoryPanel,
  onSkillSuggestionModeChanged: (mode) => skillSuggestion.setMode(mode),
  getTheme: theme.getTheme,
  setTheme: theme.setTheme,
  DEFAULT_MAX_TOOL_ROUNDS,
  onClosed: () => {
    void chatConfig.refresh();
    // What was changed there shows on the workspace page at once (#1579).
    workspaceDialog.refresh().catch((err) => console.warn('[workspace page] could not follow the settings:', err));
    refreshKitPanel();
    workspaceWelcome.refresh().catch((err) => console.warn('[welcome] could not follow the settings:', err));
  },
});

// The feedback form (#1045), and the sidebar's foot that opens it and the
// settings (the only button for them; the menu has both as well).
const feedbackDialog = initFeedbackDialog({ api, appStore });
document.getElementById('btn-sidebar-feedback')?.addEventListener('click', () => feedbackDialog.open());
document.getElementById('btn-sidebar-settings')?.addEventListener('click', () => settingsModal.openSettingsModal());
// The paired phone in the title bar while it is connected; a click goes to where it is removed (#1196).
initRemoteIndicator({ api, openSettings: () => settingsModal.openSettingsModal({ panel: 'remote' }) });

// Grundrauschen gegen den Chromium-Default (Issue #101): ein Drop *neben*
// der Drop-Zone im Dateibaum darf die Datei nicht im Fenster oeffnen. Bewusst
// nur fuer Dateien — Text irgendwohin zu ziehen (etwa in die Chat-Eingabe)
// bleibt die normale Browser-Geste. Die Drop-Zonen im Baum rufen selbst
// preventDefault(); dieser Handler laeuft am Dokument zuletzt und aendert
// daran nichts. Der will-navigate-Handler im Main-Prozess (src/main/window.js)
// bleibt das Netz darunter, ist aber nicht der eigentliche Schutz.
const dragCarriesFiles = (e) => Array.from(e.dataTransfer?.types ?? []).includes('Files');
for (const type of ['dragover', 'drop']) {
  document.addEventListener(type, (e) => {
    if (dragCarriesFiles(e)) e.preventDefault();
  });
}

// The signs the workspaces are recognised by (#1679), shared by the header,
// the switcher and the workspace page.
const workspaceSigns = createWorkspaceSigns({ api });
// The workspace page (#1579): what the open folder has, in a dialog over the
// window (#1640). Its rows lead to the settings, which open above it; the
// pill in the composer opens it, and so does the folder menu.
const workspacePage = createWorkspacePage({
  api,
  getRoot: () => appStore.rootPath || null,
  getHomeDir: () => toolPermissions.get()?.homeDir || '',
  openSettings: (request) => settingsModal.openSettingsModal(request),
  // *Add program…* on the page opens the dialog of the settings (#1583).
  allowanceDialog: settingsModal.programAllowanceDialog || null,
  // The folder's setup list, every request still open (#1584).
  openSetupList: (options) => setupListPrompt.open(options),
  // The welcome with its suggestions, again (#1585): in the pane behind the dialog.
  openWelcome: async () => {
    if (await workspaceWelcome.open()) workspaceDialog.close({ returnFocus: false });
  },
  signs: workspaceSigns,
  // A memory, a rule or a skill in the preview (#1691); behind the dialog nobody would see it.
  openFile: (file) => {
    if (workspaceDialog.isOpen()) workspaceDialog.close({ returnFocus: false });
    fileTree.openKnowledgeFile(file)
      .catch((err) => console.warn('[preview] the knowledge file could not be shown:', err?.message ?? err));
  },
  // A rule or skill open from a level's list keeps that list's row marked (#1691).
  shownFile: () => contracts.knowledgeRefKey(listOf(shownKnowledge)),
});
/** The list a rules file, a skill or an AGENTS.md stands in; everything else is itself. */
function listOf(ref) {
  const { RULE, RULES, SKILL, SKILLS, AGENTS, INSTRUCTIONS } = contracts.KNOWLEDGE_REF_KINDS;
  const folder = ref?.source === 'workspace' || ref?.source === 'workspace-agents';
  if (ref?.kind === RULE) return { kind: RULES, source: folder ? 'workspace' : 'user' };
  if (ref?.kind === SKILL) return { kind: SKILLS, source: folder ? 'workspace' : 'user' };
  if (ref?.kind === AGENTS) return { kind: INSTRUCTIONS, source: ref.source === 'workspace-agents' ? 'workspace' : 'user' };
  return ref;
}
/** The knowledge file the preview shows, by its reference, or null (#1691). */
let shownKnowledge = null;
const workspaceDialog = initWorkspaceDialog({
  page: workspacePage,
  getRoot: () => appStore.rootPath || null,
  // Opened from the welcome of a new workspace, it may have changed what stands there (#1683).
  onClosed: () => {
    refreshKitPanel();
    workspaceWelcome.refresh().catch((err) => console.warn('[welcome] could not follow the workspace page:', err));
  },
});
// The kit above the file tree (#1690): the same page, in the sidebar.
const kitPanel = initKitPanel({
  api,
  page: workspacePage,
  getRoot: () => appStore.rootPath || null,
});
function refreshKitPanel() {
  kitPanel.refresh().catch((err) => console.warn('[kit panel] could not follow:', err?.message ?? err));
}
// The setup list of the open folder (#1584): put to the user when a folder
// is opened whose `.agents/workspace.json` asks for something not answered
// yet. What it granted shows on the page and in the mode pill at once.
const setupListPrompt = initSetupListPrompt({
  api,
  getRoot: () => appStore.rootPath || null,
  openSettings: (request) => settingsModal.openSettingsModal(request),
  onChanged: () => {
    Promise.resolve(toolPermissions.refresh())
      .catch((err) => console.warn('[setup list] the permission state could not follow:', err?.message ?? err));
    Promise.resolve(chatConfig.refresh())
      .catch((err) => console.warn('[setup list] the chat configuration could not follow:', err?.message ?? err));
    workspaceDialog.refresh().catch((err) => console.warn('[workspace page] could not follow the setup list:', err));
    refreshKitPanel();
  },
});
/** What the open workspace has changed at once: everything that shows it reads again. */
function refreshWorkspaceViews(source) {
  skillCatalog.invalidate();
  const views = {
    'the permission state': () => toolPermissions.refresh(),
    'the chat configuration': () => chatConfig.refresh(),
    'the workspace page': () => workspaceDialog.refresh(),
    'the kit panel': () => kitPanel.refresh(),
    'the chat history': () => chatHistory.refreshIfOpen(),
    'the switcher': () => Promise.all([fileTree.refreshFolderHistory(), fileTree.refreshWelcomeRecent()]),
  };
  for (const [what, refresh] of Object.entries(views)) {
    Promise.resolve().then(refresh).catch((err) => console.warn(`[${source}] ${what} could not follow:`, err?.message ?? err));
  }
}
// A workspace that was moved (#1585): recognised by its list's id, or found
// by hand from the switcher, and its setup offered to come along.
const workspaceMovePrompt = initWorkspaceMovePrompt({
  api,
  getRoot: () => appStore.rootPath || null,
  getHomeDir: () => toolPermissions.get()?.homeDir || '',
  onMoved: () => refreshWorkspaceViews('workspace move'),
});
// The welcome of a new workspace (#1585, #1683), in the centre pane.
const workspaceWelcome = initWorkspaceWelcome({
  api,
  host: document.getElementById('workspace-welcome'),
  getRoot: () => appStore.rootPath || null,
  getHomeDir: () => toolPermissions.get()?.homeDir || '',
  ticket: () => fileTree.paneTicket(),
  present: async (since) => {
    if (!(await fileTree.showWorkspaceWelcome(since))) return false;
    setContentPaneVisible(true);
    return true;
  },
  leave: () => {
    fileTree.clearPane();
    applyFolderContentPane({ hasFolder: true })
      .catch((err) => console.warn('[welcome] the README could not follow:', err?.message ?? err));
    // What comes next is the first message.
    chatInput.focus({ preventScroll: true });
  },
  openPage: (reveal) => workspaceDialog.open(reveal ? { reveal } : {}),
  openSettings: (request) => settingsModal.openSettingsModal(request),
  onTaken: () => refreshWorkspaceViews('welcome'),
  signs: workspaceSigns,
  wayBack: {
    sidebarSlot: document.getElementById('way-back-sidebar'),
    wideSlot: document.getElementById('way-back-wide'),
    app: appRoot,
  },
});
/** *Find …*: the missing folder and the one found for it, until that one is open. */
let foundFor = null;
/** What is put to the user when a folder opens, one after the other. */
async function arriveIn(root) {
  // Another folder may have been opened meanwhile; the offer is not for it.
  const from = foundFor?.folder === root ? foundFor.missing : null;
  foundFor = null;
  if (from) await workspaceMovePrompt.found(from);
  else await workspaceMovePrompt.check(root);
  // A list in the folder that asks for something new (#1584).
  if (root && root === appStore.rootPath) await setupListPrompt.check(root);
}

// `~` for the home folder in the header's path (#676).
const workspaceHeader = initWorkspaceHeader({
  getHomeDir: () => toolPermissions.get()?.homeDir || '',
  subscribeHomeDir: (listener) => toolPermissions.subscribe(listener),
  signs: workspaceSigns,
});
const fileTree = initFileTree({
  api,
  appStore,
  workspaceDialog,
  kitPanel,
  // "ready" or "1 missing" for each workspace in the switcher (#1579).
  workspaceReadiness: createWorkspaceReadiness({ api }),
  workspaceSigns,
  // The room of a chat that waits or works opens with that chat (#1680).
  openChat: (chatId) => chatHistory.openChatSession(chatId),
  getHomeDir: () => toolPermissions.get()?.homeDir || '',
  workspaceHeader,
  openSettings: (request) => settingsModal.openSettingsModal(request),
  onPreviewShown: (item) => {
    shownKnowledge = item?.knowledge ?? null;
    kitPanel.markShown();
  },
  // How many facts and which rules there are stands in the kit.
  // *Add program…* in the preview's list opens the dialog of the settings (#1691).
  dialogs: { programAllowance: () => settingsModal.programAllowanceDialog || null },
  onKnowledgeSaved: () => {
    refreshKitPanel();
    // A skill switched or written in the preview reaches the composer too (#1691).
    skillCatalog.invalidate();
  },
  onInputChanged: syncChatInputHeight,
  // *Find …* on a missing folder (#1585): the found one opens as any other,
  // then the setup of the missing one is offered to it.
  onFolderFound: (missing, folder) => { foundFor = missing ? { missing, folder } : null; },
  onWorkspaceChanged: async (folderPath) => {
    workspaceWelcome.folderChanged(folderPath);
    mentionAutocomplete.invalidate();
    // Ordner-Skills haengen am Workspace, der Katalog ist damit hinfaellig.
    skillCatalog.invalidate();
    skillAutocomplete.close();
    skillSuggestion.hide();
    const loaded = await trackChatSwitch(chatStream.loadChatForWorkspace(folderPath));
    chatRestoredOnLoad = loaded?.restored === true;
    // Every folder switch is decided like the start (#351); the start itself
    // does it once it knows whether it opened a folder at all.
    if (startupLayoutApplied) await applyFolderContentPane({ hasFolder: true });
    // Der Verlauf ist nach Ordnern gebucht — der neue Ordner bringt eine
    // andere Liste mit. Ohne dieses Nachziehen stuenden dort die Chats des
    // vorigen Ordners, beim Start gar keine.
    await chatHistory.refreshIfOpen();
  },
  onProjectOpened: () => {
    modelPicker.updateChatChrome();
    // The sandbox opt-out is per folder (#357): the mode pill and the
    // settings follow the folder that is open now.
    void toolPermissions.refresh();
    arriveIn(appStore.rootPath || null)
      .catch((err) => console.warn('[arriving] could not be put to you:', err?.message ?? err));
  },
  sendChatMessage: () => chatStream.sendChatMessage(),
  // *Create README* on the start screen (#1692): a chat of its own, unless the
  // one on screen has not begun. Without a provider the request waits in the
  // input, like a quick start.
  startChatWith: async (prompt) => {
    revealChatPanel();
    if (appStore.chatMessages.some((message) => message.role === 'user')) {
      await chatHistory.startNewChatWithHistory();
    }
    if (modelPicker.activeProviderConfigured()) {
      chatStream.sendChatMessage({ text: prompt })
        .catch((err) => console.warn('[start screen] the request could not be sent:', err?.message ?? err));
    } else {
      chatInput.value = prompt;
      syncChatInputHeight();
    }
    chatInput.focus();
  },
  holdChatSwitch: () => chatStream.runs.holdSwitch(),
  activeProviderConfigured: () => modelPicker.activeProviderConfigured(),
  // @-Referenz aus dem Baum in die Chat-Eingabe (Issue #56); die Einfüge-Logik
  // bleibt beim Textfeld, der Baum liefert nur den Pfad.
  insertChatReference: (relPath, kind) => mentionAutocomplete.insertReference(relPath, kind),
  // Wer eine Datei anklickt, will sie sehen — auch wenn die mittlere Spalte
  // gerade zu ist (Issue #208).
  revealContentPane: () => {
    contentPaneToggledByUser = true;
    setContentPaneVisible(true);
  },
  // The start screen's links open the column they lead to: a recent folder
  // the sidebar, a quick action the chat.
  revealSidebar,
  revealChatPanel,
  workspacePaths,
});
// The bar of workspace signs at the left edge (#1689). It stays when the
// sidebar is hidden, and goes with its own entry in the menu "View". Shown
// once the preferences are read, so that a bar switched off never flashes up.
const workspaceBar = initWorkspaceBar({
  workspaces: fileTree.workspaces,
  signs: workspaceSigns,
  getOpenRoot: () => appStore.rootPath || null,
  persist: (visible) => api.setUIPrefs({ workspaceBarVisible: visible }),
  // The sign in the header beside it steps back, and the name has its room.
  onShown: () => workspaceHeader.refit(),
});
api.onToggleWorkspaceBar?.(() => workspaceBar.toggle());
syncPreviewEditingLock = () => fileTree.setPreviewEditingBlocked(chatStream.runs.anyRunning());

// The usage report (#1258): the sidebar's foot, View > Usage & Cost… and
// Cmd/Ctrl+Shift+K open it. A chat it lists opens in its own folder, which is
// switched to first when another one is open.
const usageReport = initUsageReportDialog({
  api,
  getActiveRoot: () => appStore.rootPath || null,
  openFolder: (root) => fileTree.openProject(root),
  openChat: (chatId) => chatHistory.openChatSession(chatId),
});
document.getElementById('btn-sidebar-usage')?.addEventListener('click', () => usageReport.open());

// A chat link in an HTML page of the preview (#1542): a new chat, in the
// folder main checked, with the prompt in the input. Enter stays the user's.
let chatLinkPending = false;
async function openChatFromPreview({ prompt, folder }) {
  if (typeof prompt !== 'string' || chatLinkPending) return;
  if (document.querySelector('.modal:not(.hidden)')) return;
  chatLinkPending = true;
  try {
    if (typeof folder === 'string' && folder && folder !== appStore.rootPath) {
      if (!(await fileTree.openProject(folder))) return;
    }
    revealChatPanel();
    await chatHistory.startNewChatWithHistory();
    chatInput.value = prompt;
    chatInput.dispatchEvent(new Event('input', { bubbles: true }));
    syncChatInputHeight();
    chatInput.focus();
    chatInput.setSelectionRange(prompt.length, prompt.length);
  } finally {
    chatLinkPending = false;
  }
}
api.htmlPreview?.onEvent?.((event) => {
  if (event?.type !== 'open-chat') return;
  openChatFromPreview(event).catch((err) => console.error('[preview] Opening the chat from a link failed:', err));
});

// Menu "View > Preview or Source" or Cmd/Ctrl+Shift+M (#344). The file view
// decides; for anything but a Markdown file or an SVG (#345) it is a no-op.
api.onToggleMarkdownSource?.(() => {
  fileTree.runPreviewCommand('toggle-source');
});

// Menu "View > Show Hidden Files" or Cmd+Shift+. / Ctrl+Shift+. (#436) — the
// same as the entry in the `⋯` menu of the files' line (#676, #1690).
api.onToggleHiddenFiles?.(() => {
  void fileTree.toggleHiddenFiles();
});

// Menu "View > Filter Files…" or Cmd/Ctrl+P (#350) — the same as the
// entry in the `⋯` menu of the files' line, from anywhere. A closed sidebar
// opens first, and an open kit makes room: the filter lives there.
api.onFilterFiles?.(() => {
  if (!appStore.rootPath) return;
  if (appRoot.classList.contains('app--no-sidebar')) void toggleSidebar();
  kitPanel.showTree();
  fileTree.openFilter();
});

// Menu "View > Add to This Workspace…" or Cmd/Ctrl+J (#1682): the field that
// finds everything the workspace can have. It stands in the sidebar (#1690),
// and in a small dialog while that is hidden. Behind another dialog it does
// nothing — the field would open out of sight — and without a folder there is
// no workspace to add to, so the list of workspaces comes first.
api.onFindForWorkspace?.(() => {
  const covering = [...document.querySelectorAll('.modal:not(.hidden), .add-model-overlay:not(.hidden)')];
  if (covering.some((node) => node.id !== 'modal-workspace')) return;
  // A new workspace has the field on its own screen (#1683).
  if (covering.length === 0 && workspaceWelcome.find()) return;
  const inSidebar = covering.length === 0 && !appRoot.classList.contains('app--no-sidebar');
  if (inSidebar && kitPanel.find()) return;
  if (!workspaceDialog.find()) fileTree.openWorkspaceList();
});

// Back and forward through the files the preview showed (#822): menu "View",
// Cmd+[ / Cmd+] or Alt+Left / Alt+Right — main matches the key — and the
// mouse's side buttons over the tree or the middle column.
api.onPreviewBack?.(() => {
  void fileTree.previewBack();
});
api.onPreviewForward?.(() => {
  void fileTree.previewForward();
});
api.onPreviewHistoryChoice?.((choice) => {
  void fileTree.choosePreviewHistory(choice?.token, choice?.index);
});
document.addEventListener('mouseup', (event) => {
  if (event.button !== 3 && event.button !== 4) return;
  if (!event.target?.closest?.('#sidebar, #content')) return;
  event.preventDefault();
  void (event.button === 3 ? fileTree.previewBack() : fileTree.previewForward());
});

async function openFolderViaDialog() {
  const folderPath = await api.openFolder();
  if (folderPath) {
    await fileTree.openProject(folderPath);
  }
}

const welcomeCta = document.getElementById('welcome-cta');
if (welcomeCta) {
  welcomeCta.addEventListener('click', openFolderViaDialog);
}

btnChatNew.addEventListener('click', () => chatHistory.startNewChatWithHistory());
// The same action from the chat header (#1363), there also while the history
// column is hidden.
document.getElementById('btn-chat-new-header')
  ?.addEventListener('click', () => chatHistory.startNewChatWithHistory());

// Menu "File > New Chat" or Cmd/Ctrl+N (issue #381): the same as the button,
// plus what a keyboard user needs — a hidden chat column comes back, and the
// cursor lands in the input. Behind an open dialog the shortcut does nothing:
// the chat would be reset out of sight.
api.onNewChat?.(async () => {
  if (document.querySelector('.modal:not(.hidden)')) return;
  revealChatPanel();
  await chatHistory.startNewChatWithHistory();
  chatInput.focus();
});

modelPicker.refreshLLMState();
void toolPermissions.refresh();
void initAppVersionBadge({ api });

// The start-up counts as a chat switch until its chat is on screen (#564).
const startup = trackChatSwitch((async () => {
  let uiPrefs = {
    // Faellt das Lesen der Prefs aus, bleibt `contentPaneVisible` ungesetzt —
    // genau wie im Contract, wenn nichts gespeichert ist (Issues #255, #258).
    // Der Start entscheidet dann am Ordner.
    sidebarVisible: true,
    chatPanelVisible: true,
  };
  try {
    uiPrefs = await api.getUIPrefs();
    // Beim Start ohne Animation: die Leiste soll gleich richtig stehen und
    // nicht erst ins Bild fahren.
    setSidebarVisible(uiPrefs.sidebarVisible !== false, { animate: false });
    workspaceBar.setVisible(uiPrefs.workspaceBarVisible !== false);
    // Der gemerkte Zustand ist kein neuer Wunsch — deshalb nicht zurueck-
    // schreiben. Gefuellt wird die Liste hier noch nicht: Welcher Ordner aktiv
    // ist, entscheidet sich erst weiter unten, und vorher liefert der Verlauf
    // nichts. Das Nachziehen uebernimmt `refreshIfOpen` nach dem Oeffnen.
    if (uiPrefs.chatHistoryVisible === true) {
      chatHistory.setHistoryOpen(true, { persist: false });
    }
    // Der Chat startet sichtbar, ausser der Nutzer hat ihn weggeschaltet.
    // Kein Zurueckschreiben: Der gemerkte Stand ist kein neuer Wunsch.
    setChatPanelVisible(uiPrefs.chatPanelVisible !== false);
    skillSuggestion.setMode(uiPrefs.skillSuggestionMode);
    // Forced, so the catalogue paints over the markup in English as well:
    // otherwise an English start keeps the static fallback, and the two drift
    // apart unseen (CR-B15-01).
    setLocale(uiPrefs.appLocale, { force: true });
    // Before the folder opens, so its first listing already follows the
    // switch (#436). The stored value is no new wish: not written back.
    // Before a Markdown file can be on show, which would open at 100 % (#829).
    restoreMarkdownZoom(uiPrefs.markdownZoom);
    await fileTree.setShowHiddenFiles(uiPrefs.showHiddenFiles === true, { persist: false });
  } catch {
    setSidebarVisible(true, { animate: false });
    workspaceBar.setVisible(true);
  }
  // The resizer lays the columns out as it is built and again after every
  // column switch — it watches the classes on #app, so the switches above and
  // applyFolderContentPane() below need no call of their own (#637).
  panelResizer = initSidebarResizer({
    api,
    initialSidebarWidth: uiPrefs.sidebarWidth,
    initialChatPanelWidth: uiPrefs.chatPanelWidth,
    initialChatHistoryWidth: uiPrefs.chatHistoryWidth,
    // Wird es zu eng, klappt die Spalte weg und im breiteren Fenster wieder
    // auf — ohne den gemerkten Wunsch des Nutzers zu ueberschreiben.
    setHistoryVisible: (open) => chatHistory.setHistoryOpen(open, { persist: false }),
  });
  // Ob am Ende ein Ordner offen ist, entscheidet ueber den Startschirm — und
  // damit ueber die Spalte (Issue #258). Deshalb vor dem try, es wird im
  // finally gebraucht.
  let folderOpened = false;
  try {
    const { folderPath } = await api.getLastFolder();
    // openProject meldet false, wenn der Main-Prozess den Ordner nicht mehr
    // aktiviert (geloescht, nicht mehr im Verlauf) — dann ohne Ordner starten.
    folderOpened = folderPath ? await fileTree.openProject(folderPath) : false;
    if (!folderOpened) {
      const loaded = await chatStream.loadChatForWorkspace(null);
      chatRestoredOnLoad = loaded?.restored === true;
      await fileTree.refreshWelcomeRecent();
      modelPicker.updateChatChrome();
      // Ohne Ordner laeuft kein `onWorkspaceChanged` — die Liste der Chats
      // ohne Workspace muss hier selbst angestossen werden.
      await chatHistory.refreshIfOpen();
    }
  } finally {
    // Erst jetzt steht fest, ob ein Chat zurueckgekommen ist — vorher waere die
    // Spalte nur geraten. Im `finally`, damit sie auch nach einem Fehler beim
    // Laden nicht eingeklappt haengen bleibt.
    storedContentPanePreference = uiPrefs.contentPaneVisible;
    await applyFolderContentPane({
      hasFolder: folderOpened,
      chatWidthRemembered: typeof uiPrefs.chatPanelWidth === 'number',
    });
    startupLayoutApplied = true;
  }
  syncChatInputHeight();
  // The chat and its folder are known now (#773).
  void chatConfig.refresh();
})());
// "Usable" in PERF-1: the folder and its chat are restored, including a chat
// load the folder's opening started on its own. The mark stays in this
// window's performance timeline; e2e/perf-report.mjs reads it, nothing sends
// it anywhere (#984).
void startup.then(chatSwitchesSettled).then(() => performance.mark('snotra:ready'));
