// WICHTIG: Das Fenster laeuft mit `sandbox: true`. Ein sandboxed Preload
// bekommt aus 'electron' nur contextBridge, crashReporter, ipcRenderer,
// nativeImage, sharedTexture, webFrame und webUtils — `shell` und `clipboard`
// gibt es hier nicht. Alles andere laeuft ueber IPC (Issue #64).
const { contextBridge, ipcRenderer, webUtils } = require('electron');
const { REQUEST_CHANNELS: REQ, PUSH_CHANNELS: PUSH } = require('../shared/ipc-channels');

// Drag & Drop von aussen (Issue #101). In Electron 44 gibt es File.path
// nicht mehr; webUtils.getPathForFile ist der dokumentierte Ersatz und einer
// der wenigen Bausteine, die ein sandboxed Preload bekommt.
//
// The sources of an import are the dropped File objects and nothing else
// (#646): the preload resolves each path itself, so page script cannot name
// one — a compromised page would otherwise copy `~/.git-credentials` in
// without a dialog. A string or any other non-File makes getPathForFile
// throw, a File made by the page (or dragged out of a browser) has no path;
// both are dropped here.
function droppedFilePaths(files) {
  if (!Array.isArray(files)) return [];
  return files
    .map((file) => {
      try {
        return webUtils.getPathForFile(file) || '';
      } catch {
        return '';
      }
    })
    .filter((filePath) => typeof filePath === 'string' && filePath);
}

// A drop with nothing from the file system in it does not reach main at all;
// the answer is the one main gives for an empty drop.
function invokeImport(channel, files, destDir) {
  const sources = droppedFilePaths(files);
  if (sources.length === 0) return Promise.resolve({ ok: true, copied: [], dirs: 0, files: 0, bytes: 0 });
  return ipcRenderer.invoke(channel, sources, destDir);
}

/** A knowledge file as main knows it: what it is and its name, no path (#1278, #1691). */
function knowledgeFileRef(file) {
  return { kind: String(file?.kind || ''), source: String(file?.source || ''), name: String(file?.name || '') };
}

contextBridge.exposeInMainWorld('electronAPI', {
  openFolder: () => ipcRenderer.invoke(REQ.DIALOG_OPEN_FOLDER),
  // *Find …* on a workspace whose folder is gone (#1585): the folder it is in now.
  findFolder: (missingPath) => ipcRenderer.invoke(REQ.DIALOG_FIND_FOLDER, missingPath),
  // `showHidden` lists dot files as well (#436); only the flag crosses over.
  readDirectory: (dirPath, options) =>
    ipcRenderer.invoke(REQ.FS_READ_DIRECTORY, dirPath, { showHidden: options?.showHidden === true }),
  readFile: (filePath) => ipcRenderer.invoke(REQ.FS_READ_FILE, filePath),
  // The user's own edit of a text file in the preview (#863); only the flags cross over.
  writeFile: (filePath, content, options) => ipcRenderer.invoke(REQ.FS_WRITE_FILE, filePath, content, {
    baseHash: typeof options?.baseHash === 'string' ? options.baseHash : '',
    force: options?.force === true,
  }),
  // Bild aus dem Arbeitsordner fuer eine Chat-Antwort (Issue #244).
  readWorkspaceImage: (imagePath) => ipcRenderer.invoke(REQ.FS_READ_WORKSPACE_IMAGE, imagePath),
  // PDF in the file preview (#346): the file's bytes, and the data pdf.js asks for.
  readWorkspacePdf: (pdfPath) => ipcRenderer.invoke(REQ.FS_READ_WORKSPACE_PDF, pdfPath),
  readPdfAsset: (kind, filename) => ipcRenderer.invoke(REQ.PDF_READ_ASSET, kind, filename),
  // A comment written into the shown PDF (#1386): pdf.js's appended bytes.
  writeWorkspacePdf: (pdfPath, bytes) => ipcRenderer.invoke(REQ.FS_WRITE_WORKSPACE_PDF, pdfPath, bytes),
  // The system account's full name, which every comment falls back to (#1391).
  commentAccountName: () => ipcRenderer.invoke(REQ.COMMENT_ACCOUNT_NAME),
  // An HTML file as a live page (#479), in a view main lays over the preview.
  // The renderer names the file and the place; main decides the rest.
  htmlPreview: {
    open: (filePath, options) => ipcRenderer.invoke(REQ.HTML_PREVIEW_OPEN, filePath, {
      fragment: typeof options?.fragment === 'string' ? options.fragment : '',
    }),
    setBounds: (id, bounds) => ipcRenderer.invoke(REQ.HTML_PREVIEW_SET_BOUNDS, id, bounds ? {
      x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height,
    } : null),
    reload: (id) => ipcRenderer.invoke(REQ.HTML_PREVIEW_RELOAD, id),
    check: (id) => ipcRenderer.invoke(REQ.HTML_PREVIEW_CHECK, id),
    focus: (id) => ipcRenderer.invoke(REQ.HTML_PREVIEW_FOCUS, id),
    close: (id) => ipcRenderer.invoke(REQ.HTML_PREVIEW_CLOSE, id),
    openInBrowser: (filePath) => ipcRenderer.invoke(REQ.HTML_PREVIEW_OPEN_IN_BROWSER, filePath),
    onEvent: (callback) => {
      const listener = (_event, payload) => callback(payload);
      ipcRenderer.on(PUSH.HTML_PREVIEW_EVENT, listener);
      return () => ipcRenderer.removeListener(PUSH.HTML_PREVIEW_EVENT, listener);
    },
  },
  moveItem: (sourcePath, destDir) => ipcRenderer.invoke(REQ.FS_MOVE_ITEM, sourcePath, destDir),
  // #349: the name as typed; main checks it and the path.
  createItem: (parentDir, name, kind) => ipcRenderer.invoke(REQ.FS_CREATE_ITEM, parentDir, name, kind),
  renameItem: (itemPath, newName) => ipcRenderer.invoke(REQ.FS_RENAME_ITEM, itemPath, newName),
  // Both take the dropped File objects, not paths (#646).
  inspectImport: (files, destDir) => invokeImport(REQ.FS_INSPECT_IMPORT, files, destDir),
  importItems: (files, destDir) => invokeImport(REQ.FS_IMPORT_ITEMS, files, destDir),
  listWorkspacePaths: (options) =>
    ipcRenderer.invoke(REQ.FS_LIST_WORKSPACE_PATHS, { showHidden: options?.showHidden === true }),
  // Only the path: whether it is a folder main looks up itself (#649). The
  // options say whether the row carries an agent mark (#347), whether the
  // agent changed the file in the conversation on screen (#348) and, from the
  // keyboard, where the menu opens (#74); main checks the numbers.
  showFileContextMenu: (filePath, options) =>
    ipcRenderer.invoke(REQ.FS_SHOW_FILE_CONTEXT_MENU, filePath, {
      agentMark: options?.agentMark === true,
      changes: options?.changes === true,
      ...(options?.position
        ? { position: { x: options.position.x, y: options.position.y } }
        : {}),
    }),
  revealItem: (filePath) => ipcRenderer.invoke(REQ.FS_REVEAL_ITEM, filePath),
  onFsShowInfo: (callback) => {
    const channel = PUSH.FS_SHOW_INFO;
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },
  onFsShowChanges: (callback) => {
    const channel = PUSH.FS_SHOW_CHANGES;
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },
  onFsBeginCreate: (callback) => {
    const channel = PUSH.FS_BEGIN_CREATE;
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },
  onFsBeginRename: (callback) => {
    const channel = PUSH.FS_BEGIN_RENAME;
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },
  onFsClearAgentMark: (callback) => {
    const channel = PUSH.FS_CLEAR_AGENT_MARK;
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },
  onFsItemDeleted: (callback) => {
    const channel = PUSH.FS_ITEM_DELETED;
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },
  // Der Projektordner hat sich geaendert (Issue #158) — egal durch wen.
  onFsTreeChanged: (callback) => {
    const channel = PUSH.FS_TREE_CHANGED;
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },

  // LLM provider settings (multi-provider)
  getLLMState: () => ipcRenderer.invoke(REQ.SETTINGS_GET_LLM_STATE),
  setActivePreset: (presetId) => ipcRenderer.invoke(REQ.SETTINGS_SET_ACTIVE_PRESET, presetId),
  // The reasoning level of the chat on screen (#725); main checks it.
  setReasoningEffort: (level) => ipcRenderer.invoke(REQ.SETTINGS_SET_REASONING_EFFORT, level),
  // How much history the chat on screen sends per request (#1555); main clamps it.
  setHistoryBudget: (chars) => ipcRenderer.invoke(REQ.SETTINGS_SET_HISTORY_BUDGET, chars),
  commitSettings: (payload) => ipcRenderer.invoke(REQ.SETTINGS_COMMIT_SETTINGS, payload),
  cancelModelListing: () => ipcRenderer.invoke(REQ.SETTINGS_CANCEL_MODELS),
  listModels: (payload) => ipcRenderer.invoke(REQ.SETTINGS_LIST_MODELS, payload),

  getLastFolder: () => ipcRenderer.invoke(REQ.SETTINGS_GET_LAST_FOLDER),
  // Aktiviert einen bereits bekannten Ordner. Der Main-Prozess prueft gegen
  // den gespeicherten Verlauf; neue Ordner kommen nur ueber openFolder()
  // herein (Issue #68).
  activateFolder: (folderPath) => ipcRenderer.invoke(REQ.SETTINGS_ACTIVATE_FOLDER, folderPath),
  getFolderHistory: () => ipcRenderer.invoke(REQ.SETTINGS_GET_FOLDER_HISTORY),
  removeFolderFromHistory: (folderPath) =>
    ipcRenderer.invoke(REQ.SETTINGS_REMOVE_FOLDER_FROM_HISTORY, folderPath),
  getUIPrefs: () => ipcRenderer.invoke(REQ.SETTINGS_GET_UI_PREFS),
  setUIPrefs: (partial) => ipcRenderer.invoke(REQ.SETTINGS_SET_UI_PREFS, partial),
  // Only here / Off here for a workspace (#1581); main checks the root.
  setWorkspaceScope: (request) => ipcRenderer.invoke(REQ.SETTINGS_SET_WORKSPACE_SCOPE, request),
  // `{ root, key, value }`: one of the workspace's own values; `value: null` is "As everywhere" (#1582).
  setWorkspaceSetting: (request) => ipcRenderer.invoke(REQ.SETTINGS_SET_WORKSPACE_SETTING, request),
  // The sign each workspace is recognised by (#1679).
  getWorkspaceSigns: () => ipcRenderer.invoke(REQ.SETTINGS_GET_WORKSPACE_SIGNS),
  setWorkspaceSign: (request) => ipcRenderer.invoke(REQ.SETTINGS_SET_WORKSPACE_SIGN, request),
  // The list of workspaces with where each one stopped, and its slower half (#1680).
  listWorkspaces: () => ipcRenderer.invoke(REQ.WORKSPACES_LIST),
  getWorkspaceDetails: () => ipcRenderer.invoke(REQ.WORKSPACES_DETAILS),
  // What only the open workspace has, for the strip above its files (#1690).
  getOpenWorkspaceKit: () => ipcRenderer.invoke(REQ.WORKSPACES_OPEN_KIT),
  // What its last chats had no use for (#1686), and `{ root, keys, on }`: the user decided about it.
  getUnusedInWorkspace: (root) => ipcRenderer.invoke(REQ.WORKSPACES_UNUSED, root),
  settleUnusedInWorkspace: (request) => ipcRenderer.invoke(REQ.WORKSPACES_SETTLE_UNUSED, request),
  getToolCatalog: () => ipcRenderer.invoke(REQ.SETTINGS_GET_TOOL_CATALOG),
  // Skill-Katalog und Chat-Verlauf haengen am aktiven Workspace. Den kennt
  // der Main-Prozess selbst — er wird hier bewusst nicht mitgeschickt (#68).
  getSkillCatalog: () => ipcRenderer.invoke(REQ.SETTINGS_GET_SKILL_CATALOG),
  reloadSkills: () => ipcRenderer.invoke(REQ.SETTINGS_RELOAD_SKILLS),
  suggestSkills: (text, chatId) => ipcRenderer.invoke(REQ.SKILLS_SUGGEST, text, chatId),
  // Only the name: the folder, the target and the confirmation are main's (#764).
  makeSkillGlobal: (name) => ipcRenderer.invoke(REQ.SKILLS_MAKE_GLOBAL, name),
  getChatConfiguration: (request) => ipcRenderer.invoke(REQ.CHAT_GET_CONFIGURATION, request),
  // Gedaechtnis (Issue #166). Wie beim Skill-Katalog kennt der Main den
  // aktiven Ordner selbst — der Renderer schickt ihn bewusst nicht mit.
  getMemory: () => ipcRenderer.invoke(REQ.SETTINGS_GET_MEMORY),
  forgetMemoryEntry: (scope, line, text) => ipcRenderer.invoke(REQ.SETTINGS_FORGET_MEMORY, { scope, line, text }),
  // Settings › Knowledge (#1278): rules files, AGENTS.md, the agent's last changes.
  getKnowledgeState: () => ipcRenderer.invoke(REQ.KNOWLEDGE_GET_STATE),
  setRuleSwitch: (change) => ipcRenderer.invoke(REQ.KNOWLEDGE_SET_RULE_SWITCH, {
    level: typeof change?.level === 'string' ? change.level : undefined,
    key: typeof change?.key === 'string' ? change.key : undefined,
    enabled: change?.enabled === true,
  }),
  openKnowledgeFile: (file) => ipcRenderer.invoke(REQ.KNOWLEDGE_OPEN_FILE, knowledgeFileRef(file)),
  // For the preview (#1691): what the file is, never where; the answers are those of readFile and writeFile.
  readKnowledgeFile: (file) => ipcRenderer.invoke(REQ.KNOWLEDGE_READ_FILE, knowledgeFileRef(file)),
  writeKnowledgeFile: (file, content, options) => ipcRenderer.invoke(REQ.KNOWLEDGE_WRITE_FILE, {
    file: knowledgeFileRef(file),
    content,
    options: { baseHash: String(options?.baseHash || ''), force: options?.force === true },
  }),
  deleteRuleFile: (file) => ipcRenderer.invoke(REQ.KNOWLEDGE_DELETE_RULE_FILE, file),
  restoreRuleFile: (file) => ipcRenderer.invoke(REQ.KNOWLEDGE_RESTORE_RULE_FILE, file),
  deleteSkill: (skill) => ipcRenderer.invoke(REQ.KNOWLEDGE_DELETE_SKILL, skill),
  newSkill: (skill) => ipcRenderer.invoke(REQ.KNOWLEDGE_NEW_SKILL, skill),
  setInstructionsSwitch: (change) => ipcRenderer.invoke(REQ.KNOWLEDGE_SET_INSTRUCTIONS_SWITCH, change),
  newInstructions: (file) => ipcRenderer.invoke(REQ.KNOWLEDGE_NEW_INSTRUCTIONS, file),
  deleteInstructions: (file) => ipcRenderer.invoke(REQ.KNOWLEDGE_DELETE_INSTRUCTIONS, file),
  newRuleFile: (file) => ipcRenderer.invoke(REQ.KNOWLEDGE_NEW_RULE_FILE, {
    level: String(file?.level || ''), name: String(file?.name || ''), description: String(file?.description || ''), always: file?.always === true,
  }),
  undoKnowledgeChange: (id) => ipcRenderer.invoke(REQ.KNOWLEDGE_UNDO, { id: String(id || '') }),
  dismissKnowledgeHint: (key) => ipcRenderer.invoke(REQ.KNOWLEDGE_DISMISS_HINT, { key: String(key || '') }),
  moveSystemPrompt: ({ back = false } = {}) => ipcRenderer.invoke(REQ.KNOWLEDGE_MOVE_SYSTEM_PROMPT, { back: back === true }),
  knowledgeHintAction: (ref, action, choice) => ipcRenderer.invoke(REQ.KNOWLEDGE_HINT_ACTION, {
    ref: String(ref || ''),
    action: String(action || ''),
    choice: choice && typeof choice === 'object'
      ? {
        level: String(choice.level || ''),
        topic: String(choice.topic || ''),
        description: String(choice.description || ''),
        always: choice.always === true,
        name: String(choice.name || ''),
        keep: String(choice.keep || ''),
      }
      : {},
  }),
  onSkillsChanged: (callback) => {
    const channel = PUSH.SKILLS_CHANGED;
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },
  getChatHistory: () => ipcRenderer.invoke(REQ.CHAT_HISTORY_GET),
  // A chat's messages, read when it is opened (#985).
  getChatSession: (id) => ipcRenderer.invoke(REQ.CHAT_HISTORY_GET_SESSION, id),
  // The diff of one or more changes to a file, by the ids of their summaries (#348).
  getFileChanges: (ids) => ipcRenderer.invoke(REQ.CHAT_FILE_CHANGES, { ids: Array.isArray(ids) ? ids : [] }),
  deleteChatSession: (id) => ipcRenderer.invoke(REQ.CHAT_HISTORY_DELETE, id),
  // Bild eines gespeicherten Anhangs nachladen (Issue #94).
  readChatAttachment: (chatId, file) => ipcRenderer.invoke(REQ.CHAT_ATTACHMENT_READ, chatId, file),
  setActiveChatId: (id) => ipcRenderer.invoke(REQ.CHAT_HISTORY_SET_ACTIVE, id),
  // The user's choice of a chat's kind of task (#1281); answers with the stored kind or null.
  setChatTaskKind: (chatId, kindId) => ipcRenderer.invoke(REQ.CHAT_HISTORY_SET_TASK_KIND, chatId, kindId),
  // *Keep* exempts a chat from every limit of the history (#1320); answers { ok, keep }.
  setChatKeep: (chatId, keep) => ipcRenderer.invoke(REQ.CHAT_HISTORY_SET_KEEP, chatId, keep === true),
  setChatArchived: (chatId, archived) => ipcRenderer.invoke(REQ.CHAT_HISTORY_SET_ARCHIVED, chatId, archived === true),
  getArchivedChats: () => ipcRenderer.invoke(REQ.CHAT_HISTORY_LIST_ARCHIVED),
  // A chat whose folder is gone moves into the open folder (#1320); answers { ok, workspaceRoot }.
  assignChatToFolder: (chatId) => ipcRenderer.invoke(REQ.CHAT_HISTORY_ASSIGN_TO_FOLDER, chatId),
  // Every chat of a folder that is gone, by its old path (#1320); answers { ok, count, workspaceRoot }.
  assignFolderChatsToFolder: (oldRoot) => ipcRenderer.invoke(REQ.CHAT_HISTORY_ASSIGN_ALL_TO_FOLDER, oldRoot),
  // Modell und Freigabemodus des Chats herstellen (Issue #211). `activation`
  // trennt den ausdruecklichen Wechsel im Verlauf vom automatischen
  // Wiederherstellen beim Start oder Ordnerwechsel.
  activateChatSession: (id, activation) =>
    ipcRenderer.invoke(REQ.CHAT_HISTORY_ACTIVATE, id, activation),
  // The question alone — main keeps the chat's history (#981).
  chat: (message, options) =>
    ipcRenderer.invoke(REQ.CHAT_SEND, {
      message: {
        content: typeof message?.content === 'string' ? message.content : '',
        ...(Array.isArray(message?.attachments) ? { attachments: message.attachments } : {}),
      },
      selectedPath: options?.selectedPath ?? null,
      selectedIsDirectory: options?.selectedIsDirectory ?? false,
      chatId: typeof options?.chatId === 'string' ? options.chatId : null,
      // Comes back on every event of this turn, so that a late event of an
      // earlier turn cannot land in the next one (#320).
      runId: typeof options?.runId === 'string' ? options.runId : null,
    }),
  // Stops the run of this chat only; the other chats keep theirs (#320).
  abortChat: (chatId) =>
    ipcRenderer.send(REQ.CHAT_ABORT, { chatId: typeof chatId === 'string' ? chatId : null }),
  // Stops one delegated task; the chat's run goes on (#264).
  stopChatTask: (taskId) =>
    ipcRenderer.send(REQ.CHAT_STOP_TASK, { taskId: typeof taskId === 'string' ? taskId : null }),
  onChatDelta: (callback) => {
    const channel = PUSH.CHAT_DELTA;
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },
  onChatToolLine: (callback) => {
    const channel = PUSH.CHAT_TOOL_LINE;
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },
  onChatProgress: (callback) => {
    const channel = PUSH.CHAT_PROGRESS;
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },
  // Developer mode (#1213): read, switch with its shortcut, follow.
  developerMode: {
    get: () => ipcRenderer.invoke(REQ.DEVELOPER_MODE_GET),
    toggle: () => ipcRenderer.invoke(REQ.DEVELOPER_MODE_TOGGLE),
    // ⌘⌥⇧D / Ctrl+Alt+Shift+D, caught by main before the page sees the key.
    onShortcut: (callback) => {
      const listener = () => callback();
      ipcRenderer.on(PUSH.UI_TOGGLE_DEVELOPER_MODE, listener);
      return () => ipcRenderer.removeListener(PUSH.UI_TOGGLE_DEVELOPER_MODE, listener);
    },
    onChange: (callback) => {
      const listener = (_event, payload) => callback(payload);
      ipcRenderer.on(PUSH.DEVELOPER_MODE_CHANGED, listener);
      return () => ipcRenderer.removeListener(PUSH.DEVELOPER_MODE_CHANGED, listener);
    },
  },
  // The phone asks to open another folder (#1194); the window answers with the outcome.
  onWorkspaceSwitchRequested: (callback) => {
    const channel = PUSH.WORKSPACE_SWITCH_REQUESTED;
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },
  answerWorkspaceSwitch: (answer) => ipcRenderer.send(REQ.WORKSPACE_SWITCH_ANSWER, {
    requestId: typeof answer?.requestId === 'string' ? answer.requestId : null,
    outcome: typeof answer?.outcome === 'string' ? answer.outcome : null,
  }),
  // A turn another front end started, a phone's (#1194): the window follows it.
  onChatTurnStarted: (callback) => {
    const channel = PUSH.CHAT_TURN_STARTED;
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },
  // A delegated task in the background changed (#1475).
  onChatTask: (callback) => {
    const channel = PUSH.CHAT_TASK;
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },
  // A phone set a chat's reasoning level (#1304): the model button follows.
  onChatReasoningChanged: (callback) => {
    const channel = PUSH.CHAT_REASONING_CHANGED;
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },
  // Live voice input (#859). The renderer numbers its recordings; main opens
  // the connection and holds the key.
  startVoice: (id) => ipcRenderer.invoke(REQ.VOICE_START, { id }),
  sendVoiceAudio: (id, audio) => ipcRenderer.send(REQ.VOICE_AUDIO, { id, audio }),
  stopVoice: (id) => ipcRenderer.invoke(REQ.VOICE_STOP, { id }),
  cancelVoice: () => ipcRenderer.invoke(REQ.VOICE_CANCEL),
  // The fallback when live fails: the recording to Whisper in one piece.
  transcribeAudio: (audioBuffer) => ipcRenderer.invoke(REQ.WHISPER_TRANSCRIBE, audioBuffer),
  cancelTranscription: () => ipcRenderer.invoke(REQ.WHISPER_CANCEL),
  onVoiceTranscript: (callback) => {
    const channel = PUSH.VOICE_TRANSCRIPT;
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },
  onToggleVoiceInput: (callback) => {
    const channel = PUSH.UI_TOGGLE_VOICE_INPUT;
    const listener = () => callback();
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },

  // Estimated chat cost (#949). The renderer never names the price source.
  describeModelPrices: (models) => ipcRenderer.invoke(REQ.MODEL_PRICES_DESCRIBE, models),
  setModelPriceOverride: (model, price) => ipcRenderer.invoke(REQ.MODEL_PRICES_SET_OVERRIDE, { model, price }),
  updateModelPrices: () => ipcRenderer.invoke(REQ.MODEL_PRICES_UPDATE),
  // The ChatGPT account (#1449): status and sign-in only, never a token.
  chatgptAccount: {
    status: () => ipcRenderer.invoke(REQ.CHATGPT_ACCOUNT_STATUS),
    signIn: () => ipcRenderer.invoke(REQ.CHATGPT_ACCOUNT_SIGN_IN),
    cancel: () => ipcRenderer.invoke(REQ.CHATGPT_ACCOUNT_CANCEL),
    signOut: () => ipcRenderer.invoke(REQ.CHATGPT_ACCOUNT_SIGN_OUT),
    confirmNotice: () => ipcRenderer.invoke(REQ.CHATGPT_ACCOUNT_CONFIRM_NOTICE),
    onStatus: (callback) => {
      const listener = (_event, status) => callback(status);
      ipcRenderer.on(PUSH.CHATGPT_ACCOUNT_STATUS, listener);
      return () => ipcRenderer.removeListener(PUSH.CHATGPT_ACCOUNT_STATUS, listener);
    },
  },
  // The usage report (#1258): the renderer names the days, main adds up.
  getUsageReport: (period) => ipcRenderer.invoke(REQ.USAGE_REPORT, period),

  // Notices for the window (#1001): what is there already, and what comes.
  // A notice is named by its id only; main knows which file it points to.
  listNotices: () => ipcRenderer.invoke(REQ.NOTICES_LIST),
  dismissNotice: (id) => ipcRenderer.invoke(REQ.NOTICES_DISMISS, id),
  revealNotice: (id) => ipcRenderer.invoke(REQ.NOTICES_REVEAL, id),
  onNoticePosted: (callback) => {
    const channel = PUSH.NOTICE_POSTED;
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },
  onNoticeWithdrawn: (callback) => {
    const channel = PUSH.NOTICE_WITHDRAWN;
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },

  // Pairing a phone as the mobile remote (#1114, for #1110). Nothing but the
  // request crosses over; the Allow is asked by main in a native dialog
  // (#980) and cannot be sent from here.
  remote: {
    getState: () => ipcRenderer.invoke(REQ.REMOTE_GET_STATE),
    startPairing: () => ipcRenderer.invoke(REQ.REMOTE_PAIR_START),
    cancelPairing: () => ipcRenderer.invoke(REQ.REMOTE_PAIR_CANCEL),
    unpair: () => ipcRenderer.invoke(REQ.REMOTE_UNPAIR),
    onState: (callback) => {
      const listener = (_event, payload) => callback(payload);
      ipcRenderer.on(PUSH.REMOTE_STATE, listener);
      return () => ipcRenderer.removeListener(PUSH.REMOTE_STATE, listener);
    },
    // Whether a phone is connected, for the indicator in the title bar (#1196).
    getPresence: () => ipcRenderer.invoke(REQ.REMOTE_GET_PRESENCE),
    onPresence: (callback) => {
      const listener = (_event, payload) => callback(payload);
      ipcRenderer.on(PUSH.REMOTE_PRESENCE, listener);
      return () => ipcRenderer.removeListener(PUSH.REMOTE_PRESENCE, listener);
    },
    // The workspaces open to the phone (#1195). Opening one is asked by main
    // in a native dialog; the root is checked there against the known folders.
    getReleases: () => ipcRenderer.invoke(REQ.REMOTE_RELEASE_GET),
    setReleased: (root, released) => ipcRenderer.invoke(REQ.REMOTE_RELEASE_SET, root ?? null, released),
    onReleasesChanged: (callback) => {
      const listener = () => callback();
      ipcRenderer.on(PUSH.REMOTE_RELEASE_CHANGED, listener);
      return () => ipcRenderer.removeListener(PUSH.REMOTE_RELEASE_CHANGED, listener);
    },
  },

  // The error path (#978): what the window's global handlers caught goes to
  // main's log; the diagnostics report is built and copied by main.
  reportUncaughtError: (report) => ipcRenderer.invoke(REQ.DIAGNOSTICS_REPORT_ERROR, report),
  copyDiagnostics: () => ipcRenderer.invoke(REQ.DIAGNOSTICS_COPY),

  // Selbst-Update (Issue #232). Der Renderer nennt nie eine Adresse — er
  // stoesst nur an; was geladen wird, entscheidet der Main-Prozess.
  getAppVersion: () => ipcRenderer.invoke(REQ.UPDATE_GET_VERSION),
  checkForUpdate: () => ipcRenderer.invoke(REQ.UPDATE_CHECK),
  ignoreUpdateVersion: (version) => ipcRenderer.invoke(REQ.UPDATE_IGNORE_VERSION, version),
  downloadUpdate: () => ipcRenderer.invoke(REQ.UPDATE_DOWNLOAD),
  cancelUpdateDownload: () => ipcRenderer.invoke(REQ.UPDATE_CANCEL_DOWNLOAD),
  discardUpdateDownload: () => ipcRenderer.invoke(REQ.UPDATE_DISCARD_DOWNLOAD),
  installUpdate: () => ipcRenderer.invoke(REQ.UPDATE_INSTALL),
  // Feedback (#1045). The window hands over what the user typed and the
  // provider of the chat on screen; main picks the diagnostics and sends.
  getFeedbackDiagnostics: (providerId) => ipcRenderer.invoke(REQ.FEEDBACK_GET_DIAGNOSTICS, providerId),
  sendFeedback: (payload) => ipcRenderer.invoke(REQ.FEEDBACK_SEND, payload),
  onUpdateAvailable: (callback) => {
    const channel = PUSH.UPDATE_AVAILABLE;
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },
  onUpdateProgress: (callback) => {
    const channel = PUSH.UPDATE_PROGRESS;
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },
  // Seitenleiste umschalten (Issue #167). Das Kuerzel Cmd/Ctrl+B haengt am
  // Menueeintrag im Main-Prozess — der Renderer bekommt nur das Signal, den
  // Zustand haelt er selbst.
  // Since #1422 with `{ viaShortcut }`: the key, rather than a click in the menu.
  onToggleSidebar: (callback) => {
    const channel = PUSH.UI_TOGGLE_SIDEBAR;
    const listener = (_event, detail) => callback({ viaShortcut: detail?.viaShortcut === true });
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },
  // The bar of workspace signs (#1689): menu "View". The renderer holds the state.
  onToggleWorkspaceBar: (callback) => {
    const channel = PUSH.UI_TOGGLE_WORKSPACE_BAR;
    const listener = () => callback();
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },
  // Hidden files in the tree (#436): menu "View" or Cmd+Shift+. / Ctrl+Shift+.
  // Like the sidebar, the renderer holds the state and only gets the signal.
  onToggleHiddenFiles: (callback) => {
    const channel = PUSH.UI_TOGGLE_HIDDEN_FILES;
    const listener = () => callback();
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },
  // Back and forward in the preview (#822): menu "View", Cmd+[ / Cmd+] or
  // Alt+Left / Alt+Right. The renderer holds the history.
  onPreviewBack: (callback) => {
    const channel = PUSH.UI_PREVIEW_BACK;
    const listener = () => callback();
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },
  onPreviewForward: (callback) => {
    const channel = PUSH.UI_PREVIEW_FORWARD;
    const listener = () => callback();
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },
  // The menu behind ‹ or › (#822): what to list goes over, the entry picked
  // comes back as `{ token, index }` through onPreviewHistoryChoice.
  showPreviewHistoryMenu: (request) =>
    ipcRenderer.invoke(REQ.UI_SHOW_PREVIEW_HISTORY_MENU, {
      token: request?.token,
      entries: Array.isArray(request?.entries)
        ? request.entries.map((entry) => ({
          index: entry?.index,
          name: entry?.name,
          folder: entry?.folder,
          gone: entry?.gone === true,
        }))
        : [],
      ...(request?.position ? { position: { x: request.position.x, y: request.position.y } } : {}),
    }),
  onPreviewHistoryChoice: (callback) => {
    const channel = PUSH.UI_PREVIEW_HISTORY_CHOICE;
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },
  // The tree's filter (#350): menu "View" or Cmd/Ctrl+P.
  onFilterFiles: (callback) => {
    const channel = PUSH.UI_FILTER_FILES;
    const listener = () => callback();
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },
  // The field that finds what a workspace can have (#1682): menu "View" or Cmd/Ctrl+J.
  onFindForWorkspace: (callback) => {
    const channel = PUSH.UI_FIND_FOR_WORKSPACE;
    const listener = () => callback();
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },
  // Markdown preview or source (#344): menu "View" or Cmd/Ctrl+Shift+M. The
  // renderer knows which file is on show and whether it is Markdown.
  onToggleMarkdownSource: (callback) => {
    const channel = PUSH.UI_TOGGLE_MARKDOWN_SOURCE;
    const listener = () => callback();
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },
  // New chat (issue #381): menu "File > New Chat" or Cmd/Ctrl+N. As with the
  // sidebar, the shortcut hangs on the menu item; the renderer only gets the
  // signal.
  onNewChat: (callback) => {
    const channel = PUSH.UI_NEW_CHAT;
    const listener = () => callback();
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },
  // Einstellungen oeffnen (Menueeintrag "Einstellungen…" bzw. Cmd/Ctrl+Komma).
  // Wie oben: Das Kuerzel haengt am Menueeintrag, der Renderer bekommt nur das
  // Signal.
  onOpenSettings: (callback) => {
    const channel = PUSH.UI_OPEN_SETTINGS;
    const listener = () => callback();
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },
  // Menu "Help > Send Feedback…" (#1045): opens the feedback form.
  onOpenFeedback: (callback) => {
    const channel = PUSH.UI_OPEN_FEEDBACK;
    const listener = () => callback();
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },
  // Menu "View > Usage & Cost…" or Cmd/Ctrl+Shift+K (#1258): opens the report.
  onOpenUsageReport: (callback) => {
    const channel = PUSH.UI_OPEN_USAGE_REPORT;
    const listener = () => callback();
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },
  // Tool-Berechtigungen (Issue #66). Der Renderer liest den Stand, stoesst
  // Aenderungen an und beantwortet Freigabe-Karten; die Entscheidung selbst
  // trifft der Main-Prozess (Policy, native Bestaetigung fuer Auto/Allow/Deny-Loeschen).
  // Websuche (Issue #63): nur Ja/Nein-Auskunft und Setzen; der Schluessel
  // selbst kommt nie in den Renderer zurueck.
  getWebSearchState: () => ipcRenderer.invoke(REQ.SETTINGS_GET_WEB_SEARCH_STATE),
  // Since #1470 a key belongs to a provider; without one, to the chosen provider.
  setWebSearchApiKey: (apiKey, provider) =>
    ipcRenderer.invoke(REQ.SETTINGS_SET_WEB_SEARCH_API_KEY, String(apiKey ?? ''), typeof provider === 'string' ? provider : undefined),
  setWebSearchProvider: (provider) => ipcRenderer.invoke(REQ.SETTINGS_SET_WEB_SEARCH_PROVIDER, String(provider ?? '')),
  // Image generation (#85): the OpenAI key stays in main as well; the
  // renderer learns whether there is one and which image models it reaches.
  getImageGenerationState: () => ipcRenderer.invoke(REQ.SETTINGS_GET_IMAGE_GENERATION_STATE),
  listImageModels: () => ipcRenderer.invoke(REQ.SETTINGS_LIST_IMAGE_MODELS),
  cancelImageModelListing: () => ipcRenderer.invoke(REQ.SETTINGS_CANCEL_IMAGE_MODELS),
  // MCP-Server (Issue #108). Der Katalog ist bereits maskiert — ein als geheim
  // abgelegter env-Wert kommt nur als „vorhanden" zurueck, nie als Wert. Beim
  // Speichern schickt die Oberflaeche fuer unveraenderte Geheimnisse
  // `{ keep: true }` statt eines Wertes, den sie ohnehin nicht kennt.
  getMcpCatalog: () => ipcRenderer.invoke(REQ.SETTINGS_GET_MCP_CATALOG),
  saveMcpServer: (server) => ipcRenderer.invoke(REQ.SETTINGS_SAVE_MCP_SERVER, server),
  deleteMcpServer: (id) => ipcRenderer.invoke(REQ.SETTINGS_DELETE_MCP_SERVER, String(id ?? '')),
  reloadMcpServers: () => ipcRenderer.invoke(REQ.SETTINGS_RELOAD_MCP_SERVERS),
  testMcpServer: (id) => ipcRenderer.invoke(REQ.SETTINGS_TEST_MCP_SERVER, String(id ?? '')),
  getPythonState: () => ipcRenderer.invoke(REQ.SETTINGS_GET_PYTHON_STATE),
  getShellState: () => ipcRenderer.invoke(REQ.SETTINGS_GET_SHELL_STATE),
  getToolPermissionState: () => ipcRenderer.invoke(REQ.TOOL_PERMISSIONS_GET_STATE),
  getSecurityOverview: () => ipcRenderer.invoke(REQ.TOOL_PERMISSIONS_GET_SECURITY_OVERVIEW),
  setToolPermissionMode: (mode) => ipcRenderer.invoke(REQ.TOOL_PERMISSIONS_SET_MODE, mode),
  addToolPermissionRule: (rule) => ipcRenderer.invoke(REQ.TOOL_PERMISSIONS_ADD_RULE, rule),
  removeToolPermissionRule: (ruleId) => ipcRenderer.invoke(REQ.TOOL_PERMISSIONS_REMOVE_RULE, ruleId),
  setSensitivePathPatterns: (patterns) =>
    ipcRenderer.invoke(REQ.TOOL_PERMISSIONS_SET_SENSITIVE_PATHS, patterns),
  clearToolSessionGrants: () => ipcRenderer.invoke(REQ.TOOL_PERMISSIONS_CLEAR_SESSION_GRANTS),
  revokeToolSessionGrant: (grantId) => ipcRenderer.invoke(REQ.TOOL_PERMISSIONS_REVOKE_SESSION_GRANT, grantId),
  removeWorkspaceToolHost: (host, root) => ipcRenderer.invoke(REQ.TOOL_PERMISSIONS_REMOVE_WORKSPACE_HOST, host, root ?? null),
  resetWorkspaceToolRules: () => ipcRenderer.invoke(REQ.TOOL_PERMISSIONS_RESET_WORKSPACE_RULES),
  resetAllToolPermissions: () => ipcRenderer.invoke(REQ.TOOL_PERMISSIONS_RESET_ALL),
  setWorkspaceSandbox: (enabled, root) => ipcRenderer.invoke(REQ.TOOL_PERMISSIONS_SET_WORKSPACE_SANDBOX, enabled, root ?? null),
  setWorkspaceMode: (mode) => ipcRenderer.invoke(REQ.TOOL_PERMISSIONS_SET_WORKSPACE_MODE, mode),
  setProgramAllowance: (payload) => ipcRenderer.invoke(REQ.TOOL_PERMISSIONS_SET_PROGRAM_ALLOWANCE, payload),
  removeProgramAllowance: (programPath, scope) =>
    ipcRenderer.invoke(REQ.TOOL_PERMISSIONS_REMOVE_PROGRAM_ALLOWANCE, String(programPath ?? ''), scope ?? undefined),
  // Environment variables for every run (#1560): `{ scope, root, name, value, previousName }`.
  setEnvironmentVariable: (payload) => ipcRenderer.invoke(REQ.TOOL_PERMISSIONS_SET_ENVIRONMENT_VARIABLE, payload),
  removeEnvironmentVariable: (payload) => ipcRenderer.invoke(REQ.TOOL_PERMISSIONS_REMOVE_ENVIRONMENT_VARIABLE, payload),
  // `{ kind: 'host'|'folder'|'program'|'environment', root, key }`: one workspace's grant into the base kit (#1583).
  makeGrantGlobal: (payload) => ipcRenderer.invoke(REQ.TOOL_PERMISSIONS_MAKE_GRANT_GLOBAL, payload),
  // The same, back again (#1691): what every workspace has, from now on only in `root`.
  makeGrantLocal: (payload) => ipcRenderer.invoke(REQ.TOOL_PERMISSIONS_MAKE_GRANT_LOCAL, payload),
  // The open folder's setup list (#1584): `reviewSetupList(root?)` reads it against this computer;
  // `acceptSetupList({ root, hash, grant })` grants the ticked rows, confirmed natively.
  reviewSetupList: (root) => ipcRenderer.invoke(REQ.TOOL_PERMISSIONS_REVIEW_SETUP_LIST, root ?? null),
  acceptSetupList: (payload) => ipcRenderer.invoke(REQ.TOOL_PERMISSIONS_ACCEPT_SETUP_LIST, payload),
  offerWorkspaceMove: (root) => ipcRenderer.invoke(REQ.TOOL_PERMISSIONS_OFFER_WORKSPACE_MOVE, root ?? null),
  describeWorkspaceMove: (from) => ipcRenderer.invoke(REQ.TOOL_PERMISSIONS_DESCRIBE_WORKSPACE_MOVE, from),
  moveWorkspace: (payload) => ipcRenderer.invoke(REQ.TOOL_PERMISSIONS_MOVE_WORKSPACE, payload),
  reviewWorkspaceArrival: (request) => ipcRenderer.invoke(REQ.TOOL_PERMISSIONS_REVIEW_ARRIVAL, request),
  noteWorkspaceWelcomed: (root) => ipcRenderer.invoke(REQ.TOOL_PERMISSIONS_NOTE_WELCOMED, root),
  acceptWorkspaceSuggestions: (payload) => ipcRenderer.invoke(REQ.TOOL_PERMISSIONS_ACCEPT_SUGGESTIONS, payload),
  describeSetUpLike: (request) => ipcRenderer.invoke(REQ.TOOL_PERMISSIONS_DESCRIBE_SET_UP_LIKE, request),
  acceptSetUpLike: (payload) => ipcRenderer.invoke(REQ.TOOL_PERMISSIONS_ACCEPT_SET_UP_LIKE, payload),
  // Settings › Tools › Security (#1119).
  getSandboxOverview: () => ipcRenderer.invoke(REQ.TOOL_PERMISSIONS_GET_SANDBOX_OVERVIEW),
  addSandboxHosts: (payload) => ipcRenderer.invoke(REQ.TOOL_PERMISSIONS_ADD_HOSTS, payload),
  removeGlobalToolHost: (host) => ipcRenderer.invoke(REQ.TOOL_PERMISSIONS_REMOVE_GLOBAL_HOST, host),
  // Read folders outside the open folder (#1461): main picks the folder natively.
  addReadFolder: (scope) => ipcRenderer.invoke(REQ.TOOL_PERMISSIONS_ADD_READ_FOLDER, scope),
  removeReadFolder: (folderPath, scope) => ipcRenderer.invoke(REQ.TOOL_PERMISSIONS_REMOVE_READ_FOLDER, folderPath, scope),
  // `{ root, paths }`: folders main took away in this run of the app (#1686); confirmed natively.
  restoreReadFolders: (request) => ipcRenderer.invoke(REQ.TOOL_PERMISSIONS_RESTORE_READ_FOLDERS, request),
  // `{ scope, root, path, write }` for one already kept (#1691); writing is confirmed natively.
  setReadFolderAccess: (request) => ipcRenderer.invoke(REQ.TOOL_PERMISSIONS_SET_READ_FOLDER_ACCESS, request),
  setNewWorkspaceSandbox: (enabled) => ipcRenderer.invoke(REQ.TOOL_PERMISSIONS_SET_NEW_WORKSPACE_SANDBOX, enabled),
  resetWorkspaceSandbox: (root) => ipcRenderer.invoke(REQ.TOOL_PERMISSIONS_RESET_WORKSPACE_SANDBOX, root ?? null),
  resetSandboxEverywhere: () => ipcRenderer.invoke(REQ.TOOL_PERMISSIONS_RESET_SANDBOX_EVERYWHERE),
  // Whether allowances' programs exist here (#1579): absolute paths in, a state per path out.
  checkProgramFiles: (paths) => ipcRenderer.invoke(REQ.TOOL_PERMISSIONS_CHECK_PROGRAM_FILES, Array.isArray(paths) ? paths : []),
  resolveAllowanceProgram: (text, asScript = false) => ipcRenderer.invoke(REQ.TOOL_PERMISSIONS_RESOLVE_PROGRAM, String(text ?? ''), asScript === true),
  // `access: 'read'` picks a read folder of an allowance (#1538); with
  // `file: true` a single file instead of a folder.
  chooseAllowanceFolder: (request = {}) => ipcRenderer.invoke(REQ.TOOL_PERMISSIONS_CHOOSE_ALLOWANCE_FOLDER, {
    access: request?.access === 'read' ? 'read' : 'write',
    file: request?.file === true,
  }),
  onToolPermissionsChanged: (callback) => {
    const channel = PUSH.TOOL_PERMISSIONS_CHANGED;
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },
  // Freigabe-Karten: erst nach subscribeToolApprovals() schickt der Main
  // Anfragen; ohne Anmeldung werden Rueckfragen sicher abgelehnt.
  subscribeToolApprovals: () => ipcRenderer.invoke(REQ.TOOL_APPROVAL_SUBSCRIBE),
  // `extra.sandboxPaths`: what a sandbox card opens, per resource (#792);
  // `extra.knowledgeChoice`: the kind and reader a `remember` card was re-sorted to (#1276).
  respondToolApproval: (requestId, response, extra = {}) =>
    ipcRenderer.invoke(REQ.TOOL_APPROVAL_RESPOND, {
      requestId,
      response,
      ...(Array.isArray(extra?.sandboxPaths) ? { sandboxPaths: extra.sandboxPaths } : {}),
      ...(extra?.knowledgeChoice && typeof extra.knowledgeChoice === 'object'
        ? { knowledgeChoice: { kind: String(extra.knowledgeChoice.kind), scope: String(extra.knowledgeChoice.scope) } }
        : {}),
      // `extra.setupList`: *Also add to the setup list* ticked (#1584).
      ...(extra?.setupList === true ? { setupList: true } : {}),
      // `extra.readOnlyHere`: *Only read in this workspace* (#1685); main knows which server and folder.
      ...(extra?.readOnlyHere === true ? { readOnlyHere: true } : {}),
    }),
  listPendingToolApprovals: () => ipcRenderer.invoke(REQ.TOOL_APPROVAL_LIST_PENDING),
  onToolApprovalRequest: (callback) => {
    const channel = PUSH.TOOL_APPROVAL_REQUEST;
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },
  onToolApprovalResolved: (callback) => {
    const channel = PUSH.TOOL_APPROVAL_RESOLVED;
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },
  // A system notification about a card waiting out of sight (#792, step 5).
  showApprovalNotification: ({ requestId, chatId, title, body } = {}) =>
    ipcRenderer.invoke(REQ.APPROVAL_NOTIFICATION_SHOW, { requestId, chatId, title, body }),
  closeApprovalNotification: (requestId) => ipcRenderer.invoke(REQ.APPROVAL_NOTIFICATION_CLOSE, { requestId }),
  onApprovalNotificationOpen: (callback) => {
    const channel = PUSH.APPROVAL_NOTIFICATION_OPEN;
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },
  // Beides geht ueber den Main-Prozess; die Protokollpruefung sitzt dort.
  openExternal: (url) => ipcRenderer.invoke(REQ.SHELL_OPEN_EXTERNAL, url),
  writeClipboardText: (text) =>
    ipcRenderer.invoke(REQ.SHELL_WRITE_CLIPBOARD_TEXT, String(text ?? '')),
  // The help links next to the settings (#848).
  openManual: (target) => ipcRenderer.invoke(REQ.MANUAL_OPEN, target),
});
