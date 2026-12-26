/**
 * Zentrale Definition aller IPC-Kanaele zwischen Main und Renderer.
 *
 * Single Source of Truth fuer die Kanalnamen: muss exakt dem entsprechen, was
 * main/index.js (bzw. IPC-Handler) registriert und preload.js verbindet —
 * beim Refactoring nicht stillschweigend umbenennen.
 *
 * CommonJS, damit main.js und preload.js die Datei direkt per require nutzen
 * koennen, solange das Projekt kein "type": "module" gesetzt hat.
 */

// Request/Response (ipcMain.handle <-> ipcRenderer.invoke)
const REQUEST_CHANNELS = Object.freeze({
  DIALOG_OPEN_FOLDER: 'dialog:openFolder',
  DIALOG_FIND_FOLDER: 'dialog:findFolder',

  FS_READ_DIRECTORY: 'fs:readDirectory',
  FS_READ_FILE: 'fs:readFile',
  /**
   * A text file the user edited in the preview (#863): `(path, content,
   * { baseHash, force })`, answered with `{ ok, size, modified }`, a
   * `conflict` or an `error` with its `reason`.
   */
  FS_WRITE_FILE: 'fs:writeFile',
  /**
   * Bytes eines Bildes aus dem Arbeitsordner als `{ mime, base64 }` (Issue
   * #244). Braucht einen eigenen Kanal, weil `FS_READ_FILE` Text vorschaut und
   * hier Typ, Groesse und Symlink-Ausbruch anders geprueft werden.
   */
  FS_READ_WORKSPACE_IMAGE: 'fs:readWorkspaceImage',
  /**
   * Bytes of a PDF from the open folder for the file preview (#346), checked
   * like an image, returned as a Uint8Array. `PDF_READ_ASSET` hands pdf.js
   * the CMaps, fonts and decoders it ships with, from fixed folders only.
   */
  FS_READ_WORKSPACE_PDF: 'fs:readWorkspacePdf',
  PDF_READ_ASSET: 'pdf:readAsset',
  /**
   * A comment the user added in the PDF view (#1386): the new bytes, which
   * pdf.js made by appending to the file the view had read. Main writes them
   * only if the file on disk is still that one, byte for byte.
   * `COMMENT_ACCOUNT_NAME` is the system account's full name — what a
   * comment in a PDF or a Markdown file is signed with while *Name for
   * comments* in the settings is empty (#1391).
   */
  FS_WRITE_WORKSPACE_PDF: 'fs:writeWorkspacePdf',
  COMMENT_ACCOUNT_NAME: 'comment:accountName',
  /**
   * An HTML file as a live page (#479), in a view of its own that main lays
   * over the preview column. The renderer names the file and says where the
   * view goes; what the page may load, and where its links lead, main
   * decides. `HTML_PREVIEW_OPEN_IN_BROWSER` hands the file to the system.
   */
  HTML_PREVIEW_OPEN: 'htmlPreview:open',
  HTML_PREVIEW_SET_BOUNDS: 'htmlPreview:setBounds',
  HTML_PREVIEW_RELOAD: 'htmlPreview:reload',
  HTML_PREVIEW_CHECK: 'htmlPreview:check',
  HTML_PREVIEW_FOCUS: 'htmlPreview:focus',
  HTML_PREVIEW_CLOSE: 'htmlPreview:close',
  HTML_PREVIEW_OPEN_IN_BROWSER: 'htmlPreview:openInBrowser',
  FS_MOVE_ITEM: 'fs:moveItem',
  /** New file or folder, and rename, from the tree (#349); main checks path and name. */
  FS_CREATE_ITEM: 'fs:createItem',
  FS_RENAME_ITEM: 'fs:renameItem',
  /** Flache Pfadliste des Workspace für die @-Vervollständigung im Chat. */
  FS_LIST_WORKSPACE_PATHS: 'fs:listWorkspacePaths',
  /** Natives Kontextmenü für Datei oder Ordner im Dateibaum (Issues #58, #120). */
  FS_SHOW_FILE_CONTEXT_MENU: 'fs:showFileContextMenu',
  /** "Reveal" from the information dialog (#849); main checks the path against the workspace. */
  FS_REVEAL_ITEM: 'fs:revealItem',
  /** The entries behind ‹ or › in the preview header, as a native menu (#822). */
  UI_SHOW_PREVIEW_HISTORY_MENU: 'ui:showPreviewHistoryMenu',
  /**
   * Import von außen (Issue #101): Drop aus Finder/Explorer in den Dateibaum.
   * Eigene Kanäle, weil hier bewusst nur das **Ziel** gegen den Workspace
   * geprüft wird — die Quelle liegt per Definition außerhalb. `inspectImport`
   * zählt nur (beratend für den Renderer), `importItems` bestätigt nativ und
   * kopiert.
   */
  FS_INSPECT_IMPORT: 'fs:inspectImport',
  FS_IMPORT_ITEMS: 'fs:importItems',

  SETTINGS_GET_LLM_STATE: 'settings:getLLMState',
  SETTINGS_SET_ACTIVE_PRESET: 'settings:setActivePreset',
  SETTINGS_SET_REASONING_EFFORT: 'settings:setReasoningEffort',
  SETTINGS_SET_HISTORY_BUDGET: 'settings:setHistoryBudget',
  SETTINGS_COMMIT_SETTINGS: 'settings:commitSettings',
  SETTINGS_CANCEL_MODELS: 'settings:cancelModels',
  SETTINGS_LIST_MODELS: 'settings:listModels',

  SETTINGS_GET_LAST_FOLDER: 'settings:getLastFolder',
  /**
   * Bereits bekannten Ordner (Verlauf oder letzter Ordner) zum aktiven
   * Workspace machen. Nimmt bewusst KEINEN freien Pfad an — der Main-Prozess
   * prüft gegen den gespeicherten Verlauf (Issue #68). Neue Ordner kommen
   * ausschließlich über DIALOG_OPEN_FOLDER herein.
   */
  SETTINGS_ACTIVATE_FOLDER: 'settings:activateFolder',
  /** Developer mode (#1213): `{ on }`, and the shortcut's switch, which answers the same. */
  DEVELOPER_MODE_GET: 'developerMode:get',
  DEVELOPER_MODE_TOGGLE: 'developerMode:toggle',
  /** The window's answer to `workspace:switch-requested` (#1194): `{ requestId, outcome }`. */
  WORKSPACE_SWITCH_ANSWER: 'workspace:switch-answer',
  SETTINGS_GET_FOLDER_HISTORY: 'settings:getFolderHistory',
  /** Einzelnen Eintrag aus „Zuletzt geöffnete Ordner“ entfernen (Issue #57). */
  SETTINGS_REMOVE_FOLDER_FROM_HISTORY: 'settings:removeFolderFromHistory',
  SETTINGS_GET_UI_PREFS: 'settings:getUIPrefs',
  SETTINGS_SET_UI_PREFS: 'settings:setUIPrefs',
  /**
   * Tools, MCP servers and skills per workspace (#1581):
   * `{ root, kind: 'tools'|'mcpServers'|'skills', names, scope: 'inherit'|'here'|'offHere' }`,
   * for an MCP server also 'readOnly', 'allTools' and 'follow', with `reads` (#1685).
   * Only the open folder or one opened before; an execution tool switched on
   * here is confirmed like the global switch (#1104).
   */
  SETTINGS_SET_WORKSPACE_SCOPE: 'settings:setWorkspaceScope',
  // A workspace's own knowledge switches, interpreter and default model (#1582).
  SETTINGS_SET_WORKSPACE_SETTING: 'settings:setWorkspaceSetting',
  // The sign each workspace is recognised by (#1679).
  SETTINGS_GET_WORKSPACE_SIGNS: 'settings:getWorkspaceSigns',
  SETTINGS_SET_WORKSPACE_SIGN: 'settings:setWorkspaceSign',
  /**
   * The list of workspaces with where each one stopped (#1680). `details` is
   * the slower second half: what each workspace has of its own.
   */
  WORKSPACES_LIST: 'workspaces:list',
  WORKSPACES_DETAILS: 'workspaces:details',
  WORKSPACES_OPEN_KIT: 'workspaces:openKit',
  /** What a workspace's last chats had no use for, and what the user decided about it (#1686). */
  WORKSPACES_UNUSED: 'workspaces:unused',
  WORKSPACES_SETTLE_UNUSED: 'workspaces:settleUnused',
  SETTINGS_GET_TOOL_CATALOG: 'settings:getToolCatalog',
  /**
   * Websuche (Issue #63): Ob ein Schluessel des Suchdienstes hinterlegt ist,
   * und das Setzen bzw. Loeschen. Der Schluessel selbst geht nie an den
   * Renderer zurueck — nur die Ja/Nein-Auskunft.
   */
  /**
   * MCP-Server (Issue #108). Der Katalog liefert die Serverliste in
   * Anzeigeform — env-Werte, die als geheim abgelegt sind, kommen nur als
   * „vorhanden“ zurueck, nie als Wert. Gespeichert wird je Server; „neu
   * laden“ uebernimmt die Datei in den laufenden Dienst, ohne App-Neustart.
   * „Testen“ startet den Server einmal und meldet Status und Tool-Liste.
   */
  SETTINGS_GET_MCP_CATALOG: 'settings:getMcpCatalog',
  SETTINGS_SAVE_MCP_SERVER: 'settings:saveMcpServer',
  SETTINGS_DELETE_MCP_SERVER: 'settings:deleteMcpServer',
  SETTINGS_RELOAD_MCP_SERVERS: 'settings:reloadMcpServers',
  SETTINGS_TEST_MCP_SERVER: 'settings:testMcpServer',
  SETTINGS_GET_WEB_SEARCH_STATE: 'settings:getWebSearchState',
  SETTINGS_SET_WEB_SEARCH_API_KEY: 'settings:setWebSearchApiKey',
  SETTINGS_SET_WEB_SEARCH_PROVIDER: 'settings:setWebSearchProvider',
  /**
   * Image generation (#85): whether an OpenAI key is there and which model
   * draws, and the image models the key can reach. The model is chosen
   * through the UI prefs (`imageModel`).
   */
  SETTINGS_GET_IMAGE_GENERATION_STATE: 'settings:getImageGenerationState',
  SETTINGS_LIST_IMAGE_MODELS: 'settings:listImageModels',
  SETTINGS_CANCEL_IMAGE_MODELS: 'settings:cancelImageModels',
  /**
   * Python-Ausfuehrung (Issue #86): gefundener Interpreter, dessen Version und
   * ob die Einstellung eingeschaltet ist. Nur Auskunft — geschaltet wird ueber
   * die UI-Prefs.
   */
  SETTINGS_GET_PYTHON_STATE: 'settings:getPythonState',
  SETTINGS_GET_SHELL_STATE: 'settings:getShellState',
  /** Skill-Katalog (System-Skills + gefundene Ordner-Skills), Issue #18. */
  SETTINGS_GET_SKILL_CATALOG: 'settings:getSkillCatalog',
  /** Skill-Verzeichnisse sofort erneut scannen — Ausweg neben dem Watcher (#126). */
  SETTINGS_RELOAD_SKILLS: 'settings:reloadSkills',
  /** Passenden Skill zur Eingabe vom Modell vorschlagen lassen (Issue #125). */
  SKILLS_SUGGEST: 'skills:suggest',
  /** Move a skill of the open folder to ~/.snotra/skills, after a native confirmation (#764). */
  SKILLS_MAKE_GLOBAL: 'skills:makeGlobal',
  /** Which skills and tools the open chat has, for the indicator at the composer (#773). */
  CHAT_GET_CONFIGURATION: 'chat:getConfiguration',
  /** Gedaechtnis beider Ebenen samt Eintraegen und Pfaden lesen (Issue #166). */
  SETTINGS_GET_MEMORY: 'settings:getMemory',
  /** Einen einzelnen Gedaechtnis-Eintrag vergessen (Issue #166). */
  SETTINGS_FORGET_MEMORY: 'settings:forgetMemory',
  /** Settings › Knowledge (#1278): rules files, AGENTS.md and the agent's last changes. */
  KNOWLEDGE_GET_STATE: 'knowledge:getState',
  /** Switch a level of rules files, or one file, on or off (#1278). */
  KNOWLEDGE_SET_RULE_SWITCH: 'knowledge:setRuleSwitch',
  /** Open a rules file or an AGENTS.md the page lists, in the system's editor (#1278). */
  KNOWLEDGE_OPEN_FILE: 'knowledge:openFile',
  /** Read a memory, a rule, an AGENTS.md or an own skill for the preview, named by source and name (#1691). */
  KNOWLEDGE_READ_FILE: 'knowledge:readFile',
  /** Write the user's edit of such a file back, against the text it started from (#1691). */
  KNOWLEDGE_WRITE_FILE: 'knowledge:writeFile',
  /** Create a rules file with its front matter filled in, and open it (#1278). */
  KNOWLEDGE_NEW_RULE_FILE: 'knowledge:newRuleFile',
  KNOWLEDGE_DELETE_RULE_FILE: 'knowledge:deleteRuleFile',
  KNOWLEDGE_RESTORE_RULE_FILE: 'knowledge:restoreRuleFile',
  KNOWLEDGE_DELETE_SKILL: 'knowledge:deleteSkill',
  KNOWLEDGE_NEW_SKILL: 'knowledge:newSkill',
  // One AGENTS.md switched, created or moved to the trash (#1691).
  KNOWLEDGE_SET_INSTRUCTIONS_SWITCH: 'knowledge:setInstructionsSwitch',
  KNOWLEDGE_NEW_INSTRUCTIONS: 'knowledge:newInstructions',
  KNOWLEDGE_DELETE_INSTRUCTIONS: 'knowledge:deleteInstructions',
  /** Undo one of the agent's changes to a knowledge file (#1278). */
  KNOWLEDGE_UNDO: 'knowledge:undo',
  /** Dismiss one hint of the review for its entry (#1279). */
  KNOWLEDGE_DISMISS_HINT: 'knowledge:dismissHint',
  /** Carry out one hint's action — remove, edit, move to rules, create a skill, merge (#1279). */
  KNOWLEDGE_HINT_ACTION: 'knowledge:hintAction',
  // The old system prompt into the global AGENTS.md, and back (#1696).
  KNOWLEDGE_MOVE_SYSTEM_PROMPT: 'knowledge:moveSystemPrompt',

  /**
   * Link im Standardbrowser öffnen (Issue #64). Muss über den Main laufen:
   * das Fenster ist sandboxed, dort gibt es im Preload kein `shell`.
   */
  SHELL_OPEN_EXTERNAL: 'shell:openExternal',
  /** Text in die Zwischenablage legen — aus demselben Grund über den Main. */
  SHELL_WRITE_CLIPBOARD_TEXT: 'shell:writeClipboardText',
  /** ({ slug, fragment }) → opens the help window at that page and section (#848). */
  MANUAL_OPEN: 'help:openManual',

  /**
   * Tool-Berechtigungen (Issue #66). Modus, Regeln und sensible Pfadmuster
   * liegen in einer signierten Policy-Datei im Main; der Renderer liest den
   * Stand und stoesst Aenderungen an. Schutzlockernde Aktionen (Auto,
   * dauerhafte Erlaubnis, Sperre loeschen) bestaetigt Main nativ.
   */
  TOOL_PERMISSIONS_GET_STATE: 'toolPermissions:getState',
  /** The effective state of the open workspace per risk class (#448). */
  TOOL_PERMISSIONS_GET_SECURITY_OVERVIEW: 'toolPermissions:getSecurityOverview',
  TOOL_PERMISSIONS_SET_MODE: 'toolPermissions:setMode',
  TOOL_PERMISSIONS_ADD_RULE: 'toolPermissions:addRule',
  TOOL_PERMISSIONS_REMOVE_RULE: 'toolPermissions:removeRule',
  TOOL_PERMISSIONS_SET_SENSITIVE_PATHS: 'toolPermissions:setSensitivePaths',
  TOOL_PERMISSIONS_CLEAR_SESSION_GRANTS: 'toolPermissions:clearSessionGrants',
  TOOL_PERMISSIONS_REVOKE_SESSION_GRANT: 'toolPermissions:revokeSessionGrant',
  TOOL_PERMISSIONS_REMOVE_WORKSPACE_HOST: 'toolPermissions:removeWorkspaceHost',
  TOOL_PERMISSIONS_RESET_WORKSPACE_RULES: 'toolPermissions:resetWorkspaceRules',
  TOOL_PERMISSIONS_RESET_ALL: 'toolPermissions:resetAll',
  TOOL_PERMISSIONS_SET_WORKSPACE_SANDBOX: 'toolPermissions:setWorkspaceSandbox',
  TOOL_PERMISSIONS_SET_WORKSPACE_MODE: 'toolPermissions:setWorkspaceMode',
  /** Program allowances (#408): widening is confirmed natively by main. */
  TOOL_PERMISSIONS_SET_PROGRAM_ALLOWANCE: 'toolPermissions:setProgramAllowance',
  TOOL_PERMISSIONS_REMOVE_PROGRAM_ALLOWANCE: 'toolPermissions:removeProgramAllowance',
  /**
   * Environment variables for every shell and Python run (#1560):
   * `{ scope: 'workspace'|'global', root, name, value, previousName }`, a new
   * one or another value confirmed natively; removing takes `{ scope, root, name }`.
   */
  TOOL_PERMISSIONS_SET_ENVIRONMENT_VARIABLE: 'toolPermissions:setEnvironmentVariable',
  TOOL_PERMISSIONS_REMOVE_ENVIRONMENT_VARIABLE: 'toolPermissions:removeEnvironmentVariable',
  // *Make available everywhere* for a workspace's host, folder, program or variable (#1583).
  TOOL_PERMISSIONS_MAKE_GRANT_GLOBAL: 'toolPermissions:makeGrantGlobal',
  // The way back (#1691): what every workspace has, from now on only in one.
  TOOL_PERMISSIONS_MAKE_GRANT_LOCAL: 'toolPermissions:makeGrantLocal',
  // The open folder's setup list (#1584): what it asks for, and what the user ticked granted.
  TOOL_PERMISSIONS_REVIEW_SETUP_LIST: 'toolPermissions:reviewSetupList',
  TOOL_PERMISSIONS_ACCEPT_SETUP_LIST: 'toolPermissions:acceptSetupList',
  // A workspace found again under a new path (#1585).
  TOOL_PERMISSIONS_OFFER_WORKSPACE_MOVE: 'toolPermissions:offerWorkspaceMove',
  TOOL_PERMISSIONS_DESCRIBE_WORKSPACE_MOVE: 'toolPermissions:describeWorkspaceMove',
  TOOL_PERMISSIONS_MOVE_WORKSPACE: 'toolPermissions:moveWorkspace',
  // The welcome of a new workspace and its suggestions (#1585).
  TOOL_PERMISSIONS_REVIEW_ARRIVAL: 'toolPermissions:reviewWorkspaceArrival',
  TOOL_PERMISSIONS_NOTE_WELCOMED: 'toolPermissions:noteWorkspaceWelcomed',
  TOOL_PERMISSIONS_ACCEPT_SUGGESTIONS: 'toolPermissions:acceptWorkspaceSuggestions',
  // *Set up like…*: another workspace's own items (#1585).
  TOOL_PERMISSIONS_DESCRIBE_SET_UP_LIKE: 'toolPermissions:describeSetUpLike',
  TOOL_PERMISSIONS_ACCEPT_SET_UP_LIKE: 'toolPermissions:acceptSetUpLike',
  TOOL_PERMISSIONS_RESOLVE_PROGRAM: 'toolPermissions:resolveProgram',
  TOOL_PERMISSIONS_CHOOSE_ALLOWANCE_FOLDER: 'toolPermissions:chooseAllowanceFolder',
  /** Whether allowances' programs exist on this computer (#1579); reading only. */
  TOOL_PERMISSIONS_CHECK_PROGRAM_FILES: 'toolPermissions:checkProgramFiles',
  // Settings › Tools › Security (#1119): every workspace's sandbox, and what
  // applies in every workspace.
  TOOL_PERMISSIONS_GET_SANDBOX_OVERVIEW: 'toolPermissions:getSandboxOverview',
  TOOL_PERMISSIONS_ADD_HOSTS: 'toolPermissions:addHosts',
  TOOL_PERMISSIONS_REMOVE_GLOBAL_HOST: 'toolPermissions:removeGlobalHost',
  TOOL_PERMISSIONS_ADD_READ_FOLDER: 'toolPermissions:addReadFolder',
  TOOL_PERMISSIONS_REMOVE_READ_FOLDER: 'toolPermissions:removeReadFolder',
  TOOL_PERMISSIONS_RESTORE_READ_FOLDERS: 'toolPermissions:restoreReadFolders',
  TOOL_PERMISSIONS_SET_READ_FOLDER_ACCESS: 'toolPermissions:setReadFolderAccess',
  TOOL_PERMISSIONS_SET_NEW_WORKSPACE_SANDBOX: 'toolPermissions:setNewWorkspaceSandbox',
  TOOL_PERMISSIONS_RESET_WORKSPACE_SANDBOX: 'toolPermissions:resetWorkspaceSandbox',
  TOOL_PERMISSIONS_RESET_SANDBOX_EVERYWHERE: 'toolPermissions:resetSandboxEverywhere',
  /** Renderer meldet sich als freigabefaehig an (Karten koennen angezeigt werden). */
  TOOL_APPROVAL_SUBSCRIBE: 'toolApproval:subscribe',
  /** Antwort auf eine Freigabe-Karte: nur requestId + Entscheidung. */
  TOOL_APPROVAL_RESPOND: 'toolApproval:respond',
  /** Offene Anfragen dieses Fensters (z. B. nach Reload). */
  TOOL_APPROVAL_LIST_PENDING: 'toolApproval:listPending',
  /**
   * A card waits while Snotra is in the background or in another chat
   * (#792, step 5): a system notification, and closing it once decided.
   */
  APPROVAL_NOTIFICATION_SHOW: 'approvalNotification:show',
  APPROVAL_NOTIFICATION_CLOSE: 'approvalNotification:close',

  /**
   * Prices for the estimated chat cost (#949): what the settings show, a
   * user's own price per model, and the update of the price table. Only the
   * last one goes online, and only on the user's click.
   */
  MODEL_PRICES_DESCRIBE: 'modelPrices:describe',
  MODEL_PRICES_SET_OVERRIDE: 'modelPrices:setOverride',
  MODEL_PRICES_UPDATE: 'modelPrices:update',
  // The ChatGPT account behind "ChatGPT (your plan)" (#1449).
  CHATGPT_ACCOUNT_STATUS: 'chatgptAccount:status',
  CHATGPT_ACCOUNT_SIGN_IN: 'chatgptAccount:signIn',
  CHATGPT_ACCOUNT_CANCEL: 'chatgptAccount:cancel',
  CHATGPT_ACCOUNT_SIGN_OUT: 'chatgptAccount:signOut',
  CHATGPT_ACCOUNT_CONFIRM_NOTICE: 'chatgptAccount:confirmNotice',
  /**
   * The usage report (#1258): `({ from, to })`, days as `YYYY-MM-DD` or null
   * for an open side, answered with a `UsageReport` built from the history's
   * index.
   */
  USAGE_REPORT: 'usage:report',

  /** The notices posted so far (#1001), oldest first; posted ones arrive over PUSH.NOTICE_POSTED. */
  NOTICES_LIST: 'notices:list',
  /** Hide a notice for the rest of this start: `(id)`. */
  NOTICES_DISMISS: 'notices:dismiss',
  /** Show a notice's kept copy in the file manager: `(id)` — the renderer never names the path. */
  NOTICES_REVEAL: 'notices:reveal',
  /** An error the window's global handlers caught (#978): `{ source, message, stack, at }`, logged and counted by main. */
  DIAGNOSTICS_REPORT_ERROR: 'diagnostics:report-error',
  /** Put the diagnostics report on the clipboard (#978) — the same as *Help › Copy diagnostics*. */
  DIAGNOSTICS_COPY: 'diagnostics:copy',

  UPDATE_CHECK: 'update:check',
  UPDATE_GET_VERSION: 'update:getVersion',
  UPDATE_IGNORE_VERSION: 'update:ignoreVersion',
  /**
   * Selbst-Update (Issue #232). Bewusst drei getrennte Schritte statt eines
   * „update jetzt": Der Nutzer bestaetigt Laden und Installieren einzeln und
   * kann dazwischen aussteigen. Die Download-Adresse nennt immer der Main —
   * der Renderer stoesst nur an.
   */
  UPDATE_DOWNLOAD: 'update:download',
  UPDATE_CANCEL_DOWNLOAD: 'update:cancelDownload',
  UPDATE_DISCARD_DOWNLOAD: 'update:discardDownload',
  UPDATE_INSTALL: 'update:install',
  /** The feedback form (#1045): the diagnostics it shows, and sending it. */
  FEEDBACK_GET_DIAGNOSTICS: 'feedback:getDiagnostics',
  FEEDBACK_SEND: 'feedback:send',
  /**
   * Pairing a phone as the mobile remote (#1114, for *Settings › Remote
   * access*, #1110). The window starts, cancels and removes; it reads the
   * state and gets every change over PUSH_CHANNELS.REMOTE_STATE. The *Allow*
   * is not among them: main asks for it in a native dialog (#980).
   */
  REMOTE_GET_STATE: 'remote:getState',
  REMOTE_PAIR_START: 'remote:pair:start',
  REMOTE_PAIR_CANCEL: 'remote:pair:cancel',
  REMOTE_UNPAIR: 'remote:unpair',
  /**
   * Whether a phone is connected and the computer kept awake for it (#1196),
   * for the indicator in the title bar; changes arrive over
   * PUSH_CHANNELS.REMOTE_PRESENCE.
   */
  REMOTE_GET_PRESENCE: 'remote:getPresence',
  /**
   * Which workspaces are open to the paired phone (#1195): read, and one
   * opened or closed by its root. Opening is confirmed by main in a native
   * dialog (#980); changes arrive over PUSH_CHANNELS.REMOTE_RELEASE_CHANGED.
   */
  REMOTE_RELEASE_GET: 'remote:release:get',
  REMOTE_RELEASE_SET: 'remote:release:set',

  CHAT_HISTORY_GET: 'chatHistory:get',
  /** One chat with its messages, when it is opened; the list has none (#985). */
  CHAT_HISTORY_GET_SESSION: 'chatHistory:getSession',
  CHAT_HISTORY_DELETE: 'chatHistory:delete',
  CHAT_HISTORY_SET_ACTIVE: 'chatHistory:setActive',
  /**
   * Chat wird zum aktiven (Issue #211): Der Main stellt Modell und
   * Freigabemodus dieses Chats her. Der Renderer nennt nur die Kennung und ob
   * der Wechsel ausdruecklich war — die Werte selbst liegen im Main.
   */
  CHAT_HISTORY_ACTIVATE: 'chatHistory:activate',
  /**
   * Bilddaten eines gespeicherten Anhangs (Issue #94). Der Verlauf traegt nur
   * die Datei-Referenz; der Renderer holt das Bild erst beim Anzeigen nach.
   */
  CHAT_ATTACHMENT_READ: 'chatHistory:readAttachment',
  /**
   * The user sets a chat's kind of task (#1281): the renderer names the chat
   * and one of the six ids, main stores it as the user's choice.
   */
  CHAT_HISTORY_SET_TASK_KIND: 'chatHistory:setTaskKind',
  /**
   * The user marks a chat *Keep* or takes the mark off (#1320): a kept chat
   * is exempt from every limit of the history. The renderer names the chat
   * and a boolean; only a chat of the open folder is marked.
   */
  CHAT_HISTORY_SET_KEEP: 'chatHistory:setKeep',
  CHAT_HISTORY_SET_ARCHIVED: 'chatHistory:setArchived',
  CHAT_HISTORY_LIST_ARCHIVED: 'chatHistory:listArchived',
  /**
   * A chat whose folder is gone moves into the open folder (#1320). The
   * renderer names the chat alone; the target is main's word.
   */
  CHAT_HISTORY_ASSIGN_TO_FOLDER: 'chatHistory:assignToFolder',
  /**
   * Every chat of a folder that is gone moves into the open folder (#1320):
   * the renderer names the old folder as the list showed it.
   */
  CHAT_HISTORY_ASSIGN_ALL_TO_FOLDER: 'chatHistory:assignAllToFolder',

  /** A question for a chat (#981): main keeps the history, saves the turn and names the chat. */
  CHAT_SEND: 'chat:send',
  /** Renderer → Main (ipcRenderer.send), bricht laufenden CHAT_SEND ab. */
  CHAT_ABORT: 'chat:abort',
  /** Renderer → Main (ipcRenderer.send): stops one delegated task, not the chat's run (#264). */
  CHAT_STOP_TASK: 'chat:stop-task',
  /** What one or more writing calls changed in a file (#348). */
  CHAT_FILE_CHANGES: 'chat:file-changes',

  /**
   * Live voice input (#859). START (invoke, `{ id }`) opens the transcription
   * and answers once it is up; AUDIO (send, `{ id, audio }`) carries 100 ms of
   * 16-bit PCM; STOP (invoke, `{ id }`) answers with the settled turns; CANCEL
   * (invoke) drops the recording. The transcript comes back over
   * PUSH_CHANNELS.VOICE_TRANSCRIPT.
   */
  VOICE_START: 'voice:start',
  VOICE_AUDIO: 'voice:audio',
  VOICE_STOP: 'voice:stop',
  VOICE_CANCEL: 'voice:cancel',
  /** The fallback when live voice input fails (#859): one recording, in one piece, to Whisper. */
  WHISPER_CANCEL: 'whisper:cancel',
  WHISPER_TRANSCRIBE: 'whisper:transcribe',
});

// Push-Kanaele (webContents.send -> ipcRenderer.on).
// Werden vom Main aktiv an den Renderer gepusht und sind kein invoke().
const PUSH_CHANNELS = Object.freeze({
  CHAT_DELTA: 'chat:delta',
  CHAT_TOOL_LINE: 'chat:tool-line',
  CHAT_PROGRESS: 'chat:progress',
  /**
   * A turn the window did not start — a phone's (#1194) — has saved its
   * question: `{ chatId, runId, content }`. Its events follow on the three
   * channels above, under that `runId`, up to its `run-end`.
   */
  CHAT_TURN_STARTED: 'chat:turn-started',
  /**
   * A delegated task in the background changed (#1475): `{ chatId, task }`,
   * and `chatCost` once it ended and its cost was booked to the chat. Its
   * turn may be over; the task's card and the bar above the input follow it.
   */
  CHAT_TASK: 'chat:task',
  /** A phone set a chat's reasoning level (#1304): `{ chatId }`. The window reads its state again. */
  CHAT_REASONING_CHANGED: 'chat:reasoning-changed',
  /** Developer mode was switched (#1213): `{ on }`. */
  DEVELOPER_MODE_CHANGED: 'developerMode:changed',
  /**
   * The phone asks the window to open another known folder (#1194, step 2c):
   * `{ requestId, folderPath }`. The window answers on `workspace:switch-answer`.
   */
  WORKSPACE_SWITCH_REQUESTED: 'workspace:switch-requested',
  /** The transcript of a recording so far (#859): `{ id, turns }` or `{ id, error }`. */
  VOICE_TRANSCRIPT: 'voice:transcript',
  /** A notice for the window (#1001): a normalized notice, see contracts/notices.js. */
  NOTICE_POSTED: 'notices:posted',
  /** A notice whose cause is gone, e.g. a file saved again: `{ id }`. */
  NOTICE_WITHDRAWN: 'notices:withdrawn',
  /** The pairing state changed (#1114): a normalized state, see contracts/remote/pairing-state.js. */
  REMOTE_STATE: 'remote:state',
  /** A phone connected or left, or staying awake began or ended (#1196): `{ connected, keepingAwake }`. */
  REMOTE_PRESENCE: 'remote:presence',
  /** A workspace was opened to the phone or closed again (#1195); no payload, the window reads again. */
  REMOTE_RELEASE_CHANGED: 'remote:release:changed',
  UPDATE_AVAILABLE: 'update:available',
  /** Fortschritt des laufenden Update-Downloads (Issue #232). */
  UPDATE_PROGRESS: 'update:progress',
  /** Main hat eine Datei aus dem Workspace gelöscht (Kontextmenü, Issue #59); Renderer aktualisiert den Baum. */
  FS_ITEM_DELETED: 'fs:item-deleted',
  /** "Remove mark" in the tree's context menu (#347); payload { path }, the path the renderer asked for. */
  FS_CLEAR_AGENT_MARK: 'fs:clear-agent-mark',
  /** "Show changes" in the context menu of a file (#348). */
  FS_SHOW_CHANGES: 'fs:show-changes',
  /**
   * "Information" in the context menu (#849): `{ itemPath, name, path, kind,
   * type, summary, details, revealLabel }`, already worded in the interface
   * language; the renderer draws its own dialog from it.
   */
  FS_SHOW_INFO: 'fs:show-info',
  /**
   * What happened in an HTML page (#479): `{ id, type, … }` with type
   * `blocked` (the refused requests so far), `open-file` (a link to another
   * file, after a click), `focus-leave` (F6 inside the page), `loaded`,
   * `unresponsive`, `responsive` and `gone`.
   */
  HTML_PREVIEW_EVENT: 'htmlPreview:event',
  // Every change of the ChatGPT account's status (#1449).
  CHATGPT_ACCOUNT_STATUS: 'chatgptAccount:statusChanged',
  /**
   * "New File…" / "New Folder…" / "Rename…" in the context menu (#349): the
   * renderer opens the name field in the tree. Payloads { path, kind } — the
   * folder to create in — and { path }; nothing is written before the name
   * comes back over FS_CREATE_ITEM / FS_RENAME_ITEM.
   */
  FS_BEGIN_CREATE: 'fs:begin-create',
  FS_BEGIN_RENAME: 'fs:begin-rename',
  /**
   * Im Projektordner hat sich etwas geändert (Issue #158) — von wem auch
   * immer: KI, Terminal, Finder, anderer Editor. Nutzlast ist ein
   * WorkspaceTreeChanged-DTO ({ directories, complete }); der Renderer lädt
   * die betroffenen, gerade sichtbaren Ordner neu.
   */
  FS_TREE_CHANGED: 'fs:tree-changed',
  /** Freigabe-Karte anzeigen (Issue #66); Payload ist ein ToolApprovalRequest-DTO. */
  TOOL_APPROVAL_REQUEST: 'toolApproval:request',
  /** Anfrage beantwortet oder verfallen; Karte schliessen. */
  TOOL_APPROVAL_RESOLVED: 'toolApproval:resolved',
  /** The notification about a waiting card was clicked (#792, step 5): open its chat. */
  APPROVAL_NOTIFICATION_OPEN: 'approvalNotification:open',
  /** Modus, Regeln oder Muster haben sich geaendert; Anzeige aktualisieren. */
  TOOL_PERMISSIONS_CHANGED: 'toolPermissions:changed',
  /** Ein Skill-Verzeichnis hat sich geaendert (Issue #126); Katalog neu holen. */
  SKILLS_CHANGED: 'skills:changed',
  /** Menue "Ansicht > Seitenleiste ein-/ausblenden" bzw. Cmd/Ctrl+B (Issue #167). */
  UI_TOGGLE_SIDEBAR: 'ui:toggle-sidebar',
  /** Menu "View > Toggle Workspace Bar" (#1689). */
  UI_TOGGLE_WORKSPACE_BAR: 'ui:toggle-workspace-bar',
  /** Menueeintrag "Einstellungen…" bzw. Cmd/Ctrl+Komma. */
  UI_OPEN_SETTINGS: 'ui:open-settings',
  /** Menu "Help > Send Feedback…" (#1045). */
  UI_OPEN_FEEDBACK: 'ui:open-feedback',
  /** Menu "View > Usage & Cost…" or Cmd/Ctrl+Shift+K (#1258). */
  UI_OPEN_USAGE_REPORT: 'ui:open-usage-report',
  /** Menu "File > New Chat" or Cmd/Ctrl+N (issue #381). */
  UI_NEW_CHAT: 'ui:new-chat',
  /** Menu "Edit > Voice Input" or Cmd/Ctrl+D (#859): start or stop a recording. */
  UI_TOGGLE_VOICE_INPUT: 'ui:toggle-voice-input',
  /** Menu "View > Preview or Source" or Cmd/Ctrl+Shift+M (#344, #345). */
  UI_TOGGLE_MARKDOWN_SOURCE: 'ui:toggle-markdown-source',
  /** Menu "View > Show Hidden Files" or Cmd+Shift+. / Ctrl+Shift+. (#436). */
  UI_TOGGLE_HIDDEN_FILES: 'ui:toggle-hidden-files',
  /** The developer mode shortcut was pressed (#1213); the window switches it through main. */
  UI_TOGGLE_DEVELOPER_MODE: 'ui:toggle-developer-mode',
  /** Menu "View > Filter Files…" or Cmd/Ctrl+P (#350). */
  UI_FILTER_FILES: 'ui:filter-files',
  /** Menu "View > Add to This Workspace…" or Cmd/Ctrl+J (#1682). */
  UI_FIND_FOR_WORKSPACE: 'ui:find-for-workspace',
  /** Menu "View > Back / Forward", Cmd+[ / Cmd+] or Alt+Left / Alt+Right (#822). */
  UI_PREVIEW_BACK: 'ui:preview-back',
  UI_PREVIEW_FORWARD: 'ui:preview-forward',
  /** The entry picked in the menu behind ‹ or ›: `{ token, index }` (#822). */
  UI_PREVIEW_HISTORY_CHOICE: 'ui:preview-history-choice',
});

module.exports = {
  REQUEST_CHANNELS,
  PUSH_CHANNELS,
};
