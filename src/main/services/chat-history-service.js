// Chats are booked by workspace. Which workspace is active, main knows (#68)
// — the renderer no longer names it.
//
// A folder switch needs one exception (#131): the renderer saves the running
// conversation only once the new folder is already active in main. Were every
// chat stamped with the active root, the old folder's chat would move into
// the new bucket. So a chat may name the root it was held under — but only
// when that is a folder opened before (`isKnownWorkspaceRoot`). Anything else
// falls back to the active root; the trust boundary of #68 stays as it was.
//
// Until #1006 these rules lived in `ipc/chat-history-handlers.js`; the
// handlers now parse and delegate.

const { DEFAULT_REASONING_LEVEL } = require('../../shared/contracts/reasoning');
const { CHAT_ACTIVATION, sanitizeChatId } = require('../../shared/contracts/chat');
const { datedSessionCost, dayKeyOf, mergeSessionCost, normalizeSessionCost, withCostDays } = require('../../shared/contracts/cost');
const { isTaskKindId, mayReplaceTaskKind } = require('../../shared/contracts/task-kind');
const { lastQuestionOf, sameQuestionsAsked, sanitizeChatRecap } = require('../../shared/contracts/chat-recap');
const { IDLE_KEPT_CHATS, chatUseElsewhere, mergeChatUse, normalizeChatUse, tellsUnused, unusedInChats } = require('../../shared/contracts/chat-use');
const { CHAT_HISTORY_UNREADABLE } = require('./chat-history-store');
const { CHAT_LOCALITY } = require('./chat-history-normalization');

/**
 * Without an attachment store the history behaves as before #94: image data
 * never lands in the chat's file, and there is no file next to it either.
 */
/** @type {ReturnType<typeof import('./chat-attachment-store').createChatAttachmentStore>} */
const NO_ATTACHMENT_STORE = {
  persistMessages: async (_chatId, messages) => messages,
  storeImage: async () => null,
  readAttachment: async () => ({ ok: false }),
  deleteChat: async () => {},
  pruneChats: async () => {},
};

/** @param {unknown} messages */
const hasEarlierQuestions = (messages) => Array.isArray(messages) && messages.filter((m) => m?.role === 'user').length > 1;

/**
 * What the history uses of the chat settings service. Without it (tests, a
 * minimal set-up) the history behaves as before #211: nothing is remembered
 * per chat and nothing restored.
 *
 * @typedef {Object} ChatSessionSettingsLike
 * @property {(chatId: unknown, options?: { activation?: string }) => Promise<object>} activate
 * @property {(chatId: unknown) => object} valuesFor
 * @property {(chatId: unknown) => void} forget
 */

/** @type {ChatSessionSettingsLike} */
const NO_CHAT_SESSION_SETTINGS = {
  activate: async () => ({}),
  valuesFor: () => ({}),
  forget: () => {},
};

/**
 * @param {object} deps
 * @param {import('../ports/chat-history-store-port').ChatHistoryStorePort} deps.chatHistoryStore
 * @param {ReturnType<typeof import('./chat-attachment-store').createChatAttachmentStore>} [deps.chatAttachments]
 * @param {() => string|null} [deps.getActiveWorkspaceRoot]
 * @param {(root: string) => Promise<boolean>} [deps.isKnownWorkspaceRoot]
 * @param {ChatSessionSettingsLike} [deps.chatSessionSettings]
 * @param {(toolName: string) => (string|null)} [deps.toolCategoryOf]
 * @param {() => number} [deps.now]
 */
function createChatHistoryService({
  chatHistoryStore,
  chatAttachments = NO_ATTACHMENT_STORE,
  getActiveWorkspaceRoot = () => null,
  isKnownWorkspaceRoot = async () => false,
  chatSessionSettings = NO_CHAT_SESSION_SETTINGS,
  // A tool's category from its descriptor, for entries stored before they
  // carried one (#1008).
  toolCategoryOf = () => null,
  // A chat's time stamp is made here since #245, not in the renderer.
  // Injectable, so tests can fix an order.
  now = () => Date.now(),
}) {
  /**
   * The cost of turns in chats that have no row yet (#981): a chat is first
   * saved by the renderer, and a fast first turn can end before that save is
   * in. Its first save takes the sum along.
   *
   * @type {Map<string, import('../../shared/contracts/cost').SessionCost>}
   */
  const pendingCost = new Map();
  /**
   * Chats with a turn on a cloud model before their first save (#1315): the
   * first save stores them as `cloud` rather than `local`.
   *
   * @type {Set<string>}
   */
  const pendingCloud = new Set();
  /**
   * What runs used in chats that have no row yet (#1686); their first save
   * takes it along, like the cost.
   *
   * @type {Map<string, import('../../shared/contracts/chat-use').ChatUse>}
   */
  const pendingUse = new Map();
  /**
   * Chats deleted in this run of the app (#981): a turn still under way in one
   * of them must not write it back.
   *
   * @type {Set<string>}
   */
  const deletedIds = new Set();

  /**
   * @param {unknown} sessionRow
   * @returns {Promise<string|null>}
   */
  async function resolveSessionWorkspaceRoot(sessionRow) {
    const activeRoot = getActiveWorkspaceRoot();
    if (!sessionRow || typeof sessionRow !== 'object' || !('workspaceRoot' in sessionRow)) {
      return activeRoot;
    }
    const claimed = chatHistoryStore.normalizeWorkspaceRoot(sessionRow.workspaceRoot);
    if (claimed === null) {
      // An explicit `null` means "held without a folder" and gets its own
      // bucket. An unusable string is no wish but an error — it lands with
      // the active root.
      const raw = sessionRow.workspaceRoot;
      return typeof raw === 'string' && raw.trim() ? activeRoot : null;
    }
    if (claimed === chatHistoryStore.normalizeWorkspaceRoot(activeRoot)) return activeRoot;
    return (await isKnownWorkspaceRoot(claimed)) ? claimed : activeRoot;
  }

  /**
   * The history file is there but could not be read (#473), so the store
   * refuses to write its empty stand-in over it. The chat goes on in memory
   * and this one save is skipped — the new chat or the folder switch that
   * asked for it must not fail over it. `unreadable` tells the renderer that
   * nothing was saved, so it can say so in the chat (#977).
   *
   * @template T
   * @param {() => Promise<T>} run
   * @returns {Promise<T | { ok: false, unreadable: true }>}
   */
  async function skipWhenUnreadable(run) {
    try {
      return await run();
    } catch (error) {
      if (error?.code !== CHAT_HISTORY_UNREADABLE) throw error;
      return { ok: false, unreadable: true };
    }
  }

  /**
   * Which bucket gets the active chat id? The chat's own — otherwise the
   * `setActiveChatId` right after a save would write the old conversation
   * into the new folder's bucket (#131).
   *
   * @param {unknown} id
   */
  async function bucketKeyForSession(id) {
    const session = typeof id === 'string' ? await chatHistoryStore.getSessionMeta(id) : null;
    const root = session
      ? chatHistoryStore.normalizeWorkspaceRoot(session.workspaceRoot)
      : chatHistoryStore.normalizeWorkspaceRoot(getActiveWorkspaceRoot());
    return chatHistoryStore.workspaceBucketKey(root);
  }

  /**
   * The chats whose folder is gone (#1320) — renamed, moved or deleted. They
   * are offered to the open folder; with no folder open there is nothing to
   * assign them to. Each folder is looked at once, however many chats it has.
   *
   * @param {import('../ports/chat-history-store-port').SessionMeta[]} all
   * @param {string|null} wsRoot  the open folder, normalised
   */
  async function orphanedChats(all, wsRoot) {
    if (!wsRoot) return [];
    const roots = new Set();
    for (const s of all) {
      const root = chatHistoryStore.normalizeWorkspaceRoot(s.workspaceRoot);
      if (root && root !== wsRoot) roots.add(root);
    }
    const gone = new Set();
    await Promise.all([...roots].map(async (root) => {
      if (!(await chatHistoryStore.workspaceRootExists(root))) gone.add(root);
    }));
    return all.filter((s) => gone.has(chatHistoryStore.normalizeWorkspaceRoot(s.workspaceRoot)));
  }

  /**
   * @param {import('../ports/chat-history-store-port').SessionMeta} meta
   * @param {string|null} wsRoot
   */
  async function isOrphaned(meta, wsRoot) {
    return (await orphanedChats([meta], wsRoot)).length === 1;
  }

  /**
   * The list carries no messages (#985): every chat of the folder with what
   * its row shows, and which one the folder opens with. Since #1320 also the
   * chats whose folder is gone, and where the limits stand: the folder's
   * count against its limit (chats marked *Keep* do not count), and the
   * whole history against the ceiling, which is reported here instead of
   * being applied by dropping chats.
   */
  async function listForActiveFolder() {
    const wsRoot = chatHistoryStore.normalizeWorkspaceRoot(getActiveWorkspaceRoot());
    const all = await chatHistoryStore.listSessions();
    const own = all.filter((s) => chatHistoryStore.sessionMatchesWorkspace(s, wsRoot));
    const toRow = (/** @type {import('../ports/chat-history-store-port').SessionMeta} */ s) => chatHistoryStore.normalizeSessionMetaForList(s);
    // Archived chats are put away, not gone (#1508): they leave the column
    // and the folder's count, and come back through `listArchived`.
    const sessions = own.filter((s) => s.archived !== true).map(toRow).filter(Boolean);
    const orphaned = (await orphanedChats(all, wsRoot)).filter((s) => s.archived !== true).map(toRow).filter(Boolean);
    const activeChatId = await chatHistoryStore.getActiveChatId(chatHistoryStore.workspaceBucketKey(wsRoot));
    const limits = {
      folder: {
        count: own.filter((s) => s.keep !== true && s.archived !== true).length,
        max: chatHistoryStore.MAX_CHAT_SESSIONS_PER_FOLDER,
      },
      overall: { count: all.length, max: chatHistoryStore.MAX_CHAT_SESSIONS, reached: all.length >= chatHistoryStore.MAX_CHAT_SESSIONS },
    };
    return { sessions, orphaned, activeChatId, workspaceRoot: wsRoot, limits, archivedCount: own.filter((s) => s.archived === true).length };
  }

  /**
   * The archive (#1508): the open folder's archived chats, newest first and
   * without messages, as the dialog lists them. Only the open folder's, as
   * every other reader here (#68).
   */
  async function listArchived() {
    const wsRoot = chatHistoryStore.normalizeWorkspaceRoot(getActiveWorkspaceRoot());
    const sessions = (await chatHistoryStore.listSessions())
      .filter((s) => s.archived === true && chatHistoryStore.sessionMatchesWorkspace(s, wsRoot))
      .map((s) => chatHistoryStore.normalizeSessionMetaForList(s))
      .filter(Boolean);
    return { sessions, workspaceRoot: wsRoot };
  }

  /**
   * One chat with its messages, as the list used to carry every chat (#985).
   * Only one of the active folder's — the same chats the list hands out (#68).
   *
   * @param {unknown} rawId
   */
  async function getSession(rawId) {
    const id = sanitizeChatId(rawId);
    if (!id) return null;
    const wsRoot = chatHistoryStore.normalizeWorkspaceRoot(getActiveWorkspaceRoot());
    const session = await chatHistoryStore.getSession(id);
    if (!session || !chatHistoryStore.sessionMatchesWorkspace(session, wsRoot)) return null;
    return chatHistoryStore.normalizeSessionForLoad(session, { toolCategoryOf });
  }

  // --- Reading for the remote front ends (#1194) ----------------------------
  // Which folders a remote may see is the release list's word; these only
  // read, and never touch the chat on the desktop's screen.

  /**
   * The rows of every chat kept under one of `roots`, without messages.
   * @param {unknown[]} roots
   */
  async function listForRoots(roots) {
    const wanted = (Array.isArray(roots) ? roots : [])
      .map((root) => chatHistoryStore.normalizeWorkspaceRoot(root))
      .filter((root) => root !== null);
    if (wanted.length === 0) return [];
    return (await chatHistoryStore.listSessions())
      // Archived chats are out of the list here too (#1508): a remote front
      // end sees what the column shows, and the archive lives on the desktop.
      .filter((s) => s.archived !== true && wanted.some((root) => chatHistoryStore.sessionMatchesWorkspace(s, root)))
      .map((s) => chatHistoryStore.normalizeSessionMetaForList(s))
      .filter(Boolean);
  }

  /**
   * One chat with its messages as the window loads it, in whichever folder it is kept.
   * @param {unknown} rawId
   */
  async function loadForDisplay(rawId) {
    const id = sanitizeChatId(rawId);
    const session = id ? await chatHistoryStore.getSession(id) : null;
    return session ? chatHistoryStore.normalizeSessionForLoad(session, { toolCategoryOf }) : null;
  }

  /**
   * Saves a chat as the renderer holds it. Model, mode, level and overrides
   * are main's word, the time stamp is set here, and the oldest chats of its
   * folder beyond `MAX_CHAT_SESSIONS_PER_FOLDER` go with their images (#1320).
   *
   * @param {any} sessionRow  straight from the renderer
   * @param {{ compaction?: unknown }} [fromMain]  what only main writes (#1621):
   *   the chat's condensed beginning; left out, the stored one stays
   */
  function saveSession(sessionRow, fromMain = {}) {
    return skipWhenUnreadable(() => chatHistoryStore.withChatHistoryLock(async () => {
      const sessionId = typeof sessionRow?.id === 'string' ? sessionRow.id.trim() : '';
      const existing = sessionId ? await chatHistoryStore.getSession(sessionId) : null;
      const titleProvided =
        typeof sessionRow?.title === 'string' && sessionRow.title.trim().length > 0;
      // Images to the disk first, normalised afterwards: normalising takes
      // only file references, so base64 never reaches the history file (#94).
      const messages = sessionId
        ? await chatAttachments.persistMessages(sessionId, sessionRow?.messages)
        : sessionRow?.messages;
      // Model and permission mode come from main alone (#211). Whatever the
      // renderer sends along is dropped — otherwise it would be the source of
      // the right to "Auto" (concept §5). Known is the value remembered last,
      // else the one already stored.
      const sessionSettings = {
        modelPresetId: existing?.modelPresetId,
        toolPermissionMode: existing?.toolPermissionMode,
        // The reasoning level likewise (#725): main's word, never the
        // renderer's. A chat saved for the first time gets the default if
        // nothing was chosen: a row without a level is one from before #726,
        // which takes the level of its old entry when it comes on screen.
        reasoningEffort: existing ? existing.reasoningEffort : DEFAULT_REASONING_LEVEL,
        // What the chat switched for itself (#774) — accepted on a card in
        // main, never sent by the renderer.
        configOverrides: existing?.configOverrides,
        ...chatSessionSettings.valuesFor(sessionId),
      };
      const normalized = chatHistoryStore.normalizeSessionForStore(
        {
          ...(sessionRow || {}),
          messages,
          // A stored chat stays in its folder (#1320): only *Assign to this
          // folder* moves it, and a save from a turn that began before the move
          // must not carry it back.
          workspaceRoot: existing
            ? chatHistoryStore.normalizeWorkspaceRoot(existing.workspaceRoot)
            : await resolveSessionWorkspaceRoot(sessionRow),
          ...sessionSettings,
          // The cost is main's word as well (#981): summed per turn by the
          // conversation service, never taken from the renderer.
          cost: mergeSessionCost(existing?.cost, pendingCost.get(sessionId)),
          // The breakdown of the last request (#1565) comes with the save that
          // ends a turn; a save without one (a checkpoint, a task patch, a
          // rename) keeps the one stored, which still describes that request.
          contextBreakdown: sessionRow && 'contextBreakdown' in sessionRow
            ? sessionRow.contextBreakdown
            : existing?.contextBreakdown,
          // The condensed beginning (#1621) is the engine's, handed on by the
          // conversation service; a save from the renderer keeps the stored one.
          compaction: fromMain && 'compaction' in fromMain ? fromMain.compaction : existing?.compaction,
          // The kind of task likewise (#1281): set by `setTaskKind` alone.
          taskKind: existing?.taskKind,
          // *Keep* likewise (#1320): set by `setKeep` alone.
          keep: existing?.keep,
          // Archived likewise (#1508): set by `setArchived` alone.
          archived: existing?.archived,
          // The sentence about where it stopped likewise (#1680): set by
          // `setRecap` alone, and gone with the next question.
          recap: existing && sameQuestionsAsked(existing.messages, messages) ? existing.recap : undefined,
          // Where its turns ran (#1315): `local` from the first save, `cloud`
          // from `markCloudTurn` alone. A chat from before keeps having none.
          locality: existing
            ? existing.locality
            : (pendingCloud.has(sessionId) ? CHAT_LOCALITY.CLOUD : CHAT_LOCALITY.LOCAL),
          // What it used likewise (#1686): `addUse` alone writes it. A chat
          // saved for the first time starts an empty list; one from before
          // keeps having none, so nothing is concluded from it. One that
          // arrives with several questions had runs nobody counted.
          use: existing
            ? existing.use
            : mergeChatUse(hasEarlierQuestions(messages) ? { late: true } : {}, pendingUse.get(sessionId)),
          // A time the renderer sends does not count (#245): it writes the chat
          // also when nothing was said — on leaving, on a model switch, for a
          // title that came later. Main sets the stamp just below, and only for
          // a turn.
          updatedAt: undefined,
        },
        {
          existingTitle: titleProvided ? undefined : existing?.title,
          requireMessages: true,
        }
      );
      if (!normalized) return { ok: false };
      const previousUpdatedAt = typeof existing?.updatedAt === 'number' && Number.isFinite(existing.updatedAt) ? existing.updatedAt : null;
      normalized.updatedAt =
        existing && previousUpdatedAt !== null && !chatHistoryStore.storedChatMessagesChanged(existing.messages, normalized.messages)
          ? previousUpdatedAt
          : now();
      // The store drops the oldest chats of the folder beyond its limit, with
      // their folder pointers; chats marked *Keep* stay (#1320).
      const { droppedIds } = await chatHistoryStore.saveSession(normalized);
      // Under the same lock: the images of the chats this save dropped go by
      // id. Everything else without a session is swept only while no history
      // lies moved aside next to this one — the folders may belong to its
      // chats, and the copy is kept so that it can be recovered (#565).
      pendingCost.delete(sessionId);
      pendingCloud.delete(sessionId);
      pendingUse.delete(sessionId);
      for (const id of droppedIds) await chatAttachments.deleteChat(id);
      if (!(await chatHistoryStore.hasSetAsideChatHistory())) {
        await chatAttachments.pruneChats((await chatHistoryStore.listSessions()).map((s) => s.id));
      }
      return { ok: true };
    }));
  }

  /**
   * @param {unknown} rawId
   */
  function deleteSession(rawId) {
    return skipWhenUnreadable(() => chatHistoryStore.withChatHistoryLock(async () => {
      // One id for the list, the pointers, the folder and the settings (#567).
      const id = sanitizeChatId(rawId);
      if (!id) return { ok: false };
      // The chat's file, its entry and every folder pointer to it.
      deletedIds.add(id);
      await chatHistoryStore.deleteSession(id);
      pendingCost.delete(id);
      pendingUse.delete(id);
      await chatAttachments.deleteChat(id);
      chatSessionSettings.forget(id);
      return { ok: true };
    }));
  }

  /**
   * @param {unknown} id  a chat id, or null/empty for none
   */
  function setActive(id) {
    return skipWhenUnreadable(() => chatHistoryStore.withChatHistoryLock(async () => {
      const wsKey = await bucketKeyForSession(id);
      if (id === null || id === undefined || id === '') {
        await chatHistoryStore.setActiveChatId(wsKey, null);
      } else if (typeof id === 'string') {
        // A pointer that stays as it was is not written again (#1060, #564).
        await chatHistoryStore.setActiveChatId(wsKey, id);
      }
      return { ok: true };
    }));
  }

  /**
   * Marks a chat of the open folder *Keep*, or takes the mark off (#1320). A
   * kept chat is exempt from every limit; one that loses the mark counts
   * again from the folder's next save on.
   *
   * @param {unknown} rawId
   * @param {unknown} keep
   */
  function setKeep(rawId, keep) {
    return skipWhenUnreadable(() => chatHistoryStore.withChatHistoryLock(async () => {
      const id = sanitizeChatId(rawId);
      if (!id || typeof keep !== 'boolean') return { ok: false };
      const wsRoot = chatHistoryStore.normalizeWorkspaceRoot(getActiveWorkspaceRoot());
      const meta = await chatHistoryStore.getSessionMeta(id);
      // Only the open folder's chats, as the list hands them out (#68).
      if (!meta || !chatHistoryStore.sessionMatchesWorkspace(meta, wsRoot)) return { ok: false };
      if ((meta.keep === true) === keep) return { ok: true, keep };
      const written = await chatHistoryStore.patchSession(id, { keep: keep ? true : undefined }, { withFile: true });
      return written ? { ok: true, keep } : { ok: false };
    }));
  }

  /**
   * Archives a chat or takes it back out (#1508). The same shape as *Keep*:
   * the flag goes to the index and the chat's file, so putting a chat away
   * survives the loss of the index. One click, no question — nothing is
   * lost, and `setArchived(id, false)` is the way back.
   *
   * @param {unknown} rawId
   * @param {unknown} archived
   */
  function setArchived(rawId, archived) {
    return skipWhenUnreadable(() => chatHistoryStore.withChatHistoryLock(async () => {
      const id = sanitizeChatId(rawId);
      if (!id || typeof archived !== 'boolean') return { ok: false };
      const wsRoot = chatHistoryStore.normalizeWorkspaceRoot(getActiveWorkspaceRoot());
      const meta = await chatHistoryStore.getSessionMeta(id);
      // Only the open folder's chats, as the list hands them out (#68).
      if (!meta || !chatHistoryStore.sessionMatchesWorkspace(meta, wsRoot)) return { ok: false };
      if ((meta.archived === true) === archived) return { ok: true, archived };
      const written = await chatHistoryStore.patchSession(id, { archived: archived ? true : undefined }, { withFile: true });
      if (!written) return { ok: false };
      // An archived chat is no folder's open chat any more: the pointer would
      // bring it back on the next start, out of a column that no longer
      // shows it.
      if (archived) {
        const bucket = chatHistoryStore.workspaceBucketKey(chatHistoryStore.normalizeWorkspaceRoot(meta.workspaceRoot));
        if ((await chatHistoryStore.getActiveChatId(bucket)) === id) await chatHistoryStore.setActiveChatId(bucket, null);
      }
      return { ok: true, archived };
    }));
  }

  /**
   * Moves one chat into the open folder, its file with it, and drops the old
   * folder's pointer to it. Runs under the history lock.
   *
   * @param {import('../ports/chat-history-store-port').SessionMeta} meta
   * @param {string} wsRoot
   * @param {{ asWorkspace?: boolean }} [options]  the whole workspace moves, its grants with it (#1585)
   */
  async function moveIntoFolder(meta, wsRoot, { asWorkspace = false } = {}) {
    const previousKey = chatHistoryStore.workspaceBucketKey(chatHistoryStore.normalizeWorkspaceRoot(meta.workspaceRoot));
    if (!(await chatHistoryStore.patchSession(meta.id, {
      workspaceRoot: wsRoot,
      // What it did not use elsewhere says nothing about this workspace (#1686).
      ...(asWorkspace || !meta.use ? {} : { use: chatUseElsewhere(meta.use) }),
    }, { withFile: true }))) return false;
    if ((await chatHistoryStore.getActiveChatId(previousKey)) === meta.id) await chatHistoryStore.setActiveChatId(previousKey, null);
    return true;
  }

  /**
   * Moves a chat whose folder is gone into the open folder (#1320). The
   * renderer names the chat alone: the target is always the open folder, and
   * only a chat whose folder is certainly gone moves — a chat of a folder
   * that is still there is not taken from it this way. The folder's limit is
   * applied at its next save, as for every chat.
   *
   * @param {unknown} rawId
   */
  function assignToActiveFolder(rawId) {
    return skipWhenUnreadable(() => chatHistoryStore.withChatHistoryLock(async () => {
      const id = sanitizeChatId(rawId);
      const wsRoot = chatHistoryStore.normalizeWorkspaceRoot(getActiveWorkspaceRoot());
      if (!id || !wsRoot) return { ok: false };
      const meta = await chatHistoryStore.getSessionMeta(id);
      if (!meta || !(await isOrphaned(meta, wsRoot))) return { ok: false };
      if (!(await moveIntoFolder(meta, wsRoot))) return { ok: false };
      return { ok: true, workspaceRoot: wsRoot };
    }));
  }

  /**
   * Moves every chat of a folder that is gone into the open folder (#1320):
   * a rename leaves all of a folder's chats behind at once. The renderer
   * names the old folder as the list showed it; the same rules hold as for
   * one chat. `count` is how many moved.
   *
   * @param {unknown} rawRoot
   */
  function assignFolderToActiveFolder(rawRoot) {
    return moveFolderChats(rawRoot, getActiveWorkspaceRoot());
  }

  /**
   * The same into a folder main names (#1585): a moved workspace's chats go
   * where its grants went, whichever folder is open by then.
   *
   * @param {unknown} rawRoot
   * @param {unknown} rawTarget
   */
  function assignFolderToFolder(rawRoot, rawTarget) {
    return moveFolderChats(rawRoot, rawTarget, { asWorkspace: true });
  }

  /**
   * @param {unknown} rawRoot
   * @param {unknown} rawTarget
   * @param {{ asWorkspace?: boolean }} [options]
   */
  function moveFolderChats(rawRoot, rawTarget, options) {
    return skipWhenUnreadable(() => chatHistoryStore.withChatHistoryLock(async () => {
      const from = chatHistoryStore.normalizeWorkspaceRoot(rawRoot);
      const wsRoot = chatHistoryStore.normalizeWorkspaceRoot(rawTarget);
      if (!from || !wsRoot || from === wsRoot) return { ok: false, count: 0 };
      if (await chatHistoryStore.workspaceRootExists(from)) return { ok: false, count: 0 };
      const chats = (await chatHistoryStore.listSessions()).filter((s) => chatHistoryStore.sessionMatchesWorkspace(s, from));
      let count = 0;
      for (const meta of chats) if (await moveIntoFolder(meta, wsRoot, options)) count += 1;
      return count > 0 ? { ok: true, count, workspaceRoot: wsRoot } : { ok: false, count: 0 };
    }));
  }

  /**
   * Restores the chat's model and permission mode (#211). The renderer names
   * only the id; which values stand behind it, main knows.
   *
   * @param {unknown} id
   * @param {unknown} activation
   */
  async function activate(id, activation) {
    const chatId = sanitizeChatId(id);
    // Only exactly `explicit` may bring a stored "Auto" back; a missing or
    // unknown value is the automatic restore (#567).
    const explicit = activation === CHAT_ACTIVATION.EXPLICIT;
    const applied = await chatSessionSettings.activate(chatId, {
      activation: explicit ? CHAT_ACTIVATION.EXPLICIT : CHAT_ACTIVATION.AUTO,
    });
    return { ok: true, ...applied };
  }

  /**
   * The image data of a stored attachment (#94), asked for only when shown.
   *
   * @param {unknown} chatId
   * @param {unknown} file
   */
  async function readAttachment(chatId, file) {
    if (typeof chatId !== 'string' || !chatId.trim()) return { ok: false };
    if (typeof file !== 'string' || !file) return { ok: false };
    return chatAttachments.readAttachment(chatId.trim(), file);
  }

  // --- The chat-history port of the core (#981) -----------------------------

  /**
   * A chat with its messages for the conversation service — in whichever
   * folder it is kept: a run that ended in the background may belong to a
   * folder that is no longer open.
   *
   * @param {string} chatId
   * @returns {Promise<import('../../application/ports/chat-history-port').StoredChat|null>}
   */
  async function load(chatId) {
    const id = sanitizeChatId(chatId);
    const session = id ? await chatHistoryStore.getSession(id) : null;
    if (!session) return null;
    return {
      id: session.id,
      title: session.title,
      messages: Array.isArray(session.messages) ? session.messages : [],
      cost: normalizeSessionCost(session.cost),
      ...(session.taskKind ? { taskKind: session.taskKind } : {}),
      workspaceRoot: chatHistoryStore.normalizeWorkspaceRoot(session.workspaceRoot),
      ...(session.tokenUsage ? { tokenUsage: session.tokenUsage } : {}),
      ...(session.contextBreakdown ? { contextBreakdown: session.contextBreakdown } : {}),
      ...(session.compaction ? { compaction: session.compaction } : {}),
    };
  }

  /**
   * Writes a chat for the conversation service (#981) — the same rules as a
   * save from the renderer, and never one deleted in this run of the app.
   *
   * @param {import('../../application/ports/chat-history-port').ChatToSave} chat
   * @param {{ markActive?: boolean }} [options]
   * @returns {Promise<{ ok: boolean, unreadable?: boolean }>}
   */
  async function save(chat, { markActive = false } = {}) {
    const id = sanitizeChatId(chat?.id);
    if (!id || deletedIds.has(id)) return { ok: false };
    const { compaction, ...rest } = /** @type {any} */ (chat);
    const saved = /** @type {{ ok: boolean, unreadable?: boolean }} */ (await saveSession(
      { ...rest, id },
      chat && 'compaction' in chat ? { compaction } : {}
    ));
    if (saved.ok && markActive) await setActive(id);
    return saved;
  }

  /**
   * Adds a turn's cost to the chat's sum (#949, #981), booked on today's date
   * for the usage report (#1258). A sum from before that has no days yet: it
   * is pinned to the chat's last save first, so it does not move to today.
   *
   * @param {string} chatId
   * @param {unknown} cost
   */
  function addCost(chatId, cost) {
    return /** @type {Promise<import('../../shared/contracts/cost').SessionCost|null>} */ (chatHistoryStore.withChatHistoryLock(async () => {
      const id = sanitizeChatId(chatId);
      if (!id) return null;
      const turnCost = datedSessionCost(cost, dayKeyOf(now()));
      const meta = await chatHistoryStore.getSessionMeta(id);
      if (!meta) {
        const pending = mergeSessionCost(pendingCost.get(id), turnCost);
        if (pending) pendingCost.set(id, pending);
        return pending;
      }
      const next = mergeSessionCost(withCostDays(meta.cost, dayKeyOf(meta.updatedAt)), turnCost);
      if (next) await chatHistoryStore.patchSession(id, { cost: next });
      return next;
    }));
  }

  /**
   * Adds what a run used to the chat's entry (#1686), in the index alone. A
   * chat saved before this was kept has no list: what it uses now counts,
   * what it does not use says nothing, since its earlier runs are unknown.
   *
   * @param {string} chatId
   * @param {unknown} use
   */
  function addUse(chatId, use) {
    return /** @type {Promise<boolean>} */ (chatHistoryStore.withChatHistoryLock(async () => {
      const id = sanitizeChatId(chatId);
      const run = normalizeChatUse(use);
      if (!id || !run || deletedIds.has(id)) return false;
      const meta = await chatHistoryStore.getSessionMeta(id);
      if (!meta) {
        pendingUse.set(id, mergeChatUse(pendingUse.get(id), run));
        return true;
      }
      const next = mergeChatUse(meta.use || { late: true }, run);
      // Most turns of a chat use what an earlier one did: nothing to write then.
      if (JSON.stringify(next) === JSON.stringify(meta.use)) return true;
      const written = await chatHistoryStore.patchSession(id, { use: next });
      if (tellsUnused(next) && !tellsUnused(meta.use)) await forgetOldIdle(meta);
      return written;
    }));
  }

  /**
   * One more chat of a workspace is counted: the one that fell out of the
   * newest gives up what it did not use, which no rule reads any more. A few
   * at most, so a turn never waits for a long tidying.
   *
   * @param {{ workspaceRoot?: unknown }} counted
   */
  async function forgetOldIdle(counted) {
    const root = chatHistoryStore.normalizeWorkspaceRoot(counted.workspaceRoot);
    if (!root) return;
    const old = (await chatHistoryStore.listSessions())
      .filter((s) => tellsUnused(s.use) && chatHistoryStore.sessionMatchesWorkspace(s, root))
      .slice(IDLE_KEPT_CHATS, IDLE_KEPT_CHATS + 3);
    for (const chat of old) await chatHistoryStore.patchSession(chat.id, { use: chatUseElsewhere(chat.use) });
  }

  /**
   * What the last chats of a workspace had no use for (#1686). Archived chats
   * count like the others: putting a chat away does not undo what it used.
   *
   * @param {unknown} rawRoot
   */
  async function unusedIn(rawRoot) {
    return unusedInChats(await chatsOf(rawRoot));
  }

  /** @param {unknown} rawRoot */
  async function chatsOf(rawRoot) {
    const root = chatHistoryStore.normalizeWorkspaceRoot(rawRoot);
    // The renderer names the workspace; only one the app knows is answered (#68).
    const known = root && (root === chatHistoryStore.normalizeWorkspaceRoot(getActiveWorkspaceRoot()) || await isKnownWorkspaceRoot(root));
    if (!known) return [];
    return (await chatHistoryStore.listSessions()).filter((s) => chatHistoryStore.sessionMatchesWorkspace(s, root));
  }

  /**
   * Notes on the workspace's newest counted chat that the user decided about
   * these things (#1686), or takes that back. While that chat is among the
   * last ones counted they are not offered again — a decision that runs out
   * by itself, without a date.
   *
   * @param {unknown} rawRoot
   * @param {string[]} keys
   * @param {boolean} on
   */
  function settleUnused(rawRoot, keys, on) {
    return skipWhenUnreadable(() => chatHistoryStore.withChatHistoryLock(async () => {
      const chats = await chatsOf(rawRoot);
      if (on) {
        const newest = chats.find((s) => tellsUnused(s.use));
        if (!newest) return { ok: false };
        await chatHistoryStore.patchSession(newest.id, { use: mergeChatUse(newest.use, { kept: keys }) });
        return { ok: true };
      }
      const gone = new Set(keys);
      for (const chat of chats) {
        if (!chat.use?.kept?.some((key) => gone.has(key))) continue;
        await chatHistoryStore.patchSession(chat.id, { use: { ...chat.use, kept: chat.use.kept.filter((key) => !gone.has(key)) } });
      }
      return { ok: true };
    }));
  }

  /**
   * A turn of this chat goes to a cloud model (#1315, decision 13): from now
   * on the chat is no longer local, for good. Called before the turn is sent;
   * a chat not saved yet takes it along with its first save.
   *
   * @param {unknown} chatId
   * @returns {Promise<boolean>} whether the chat is marked (or will be, on its first save)
   */
  function markCloudTurn(chatId) {
    return /** @type {Promise<boolean>} */ (chatHistoryStore.withChatHistoryLock(async () => {
      const id = sanitizeChatId(chatId);
      if (!id) return false;
      const meta = await chatHistoryStore.getSessionMeta(id);
      if (!meta) {
        pendingCloud.add(id);
        return true;
      }
      if (meta.locality === CHAT_LOCALITY.CLOUD) return true;
      return chatHistoryStore.patchSession(id, { locality: CHAT_LOCALITY.CLOUD });
    }));
  }

  /**
   * Names a stored chat (#359, #981). A chat deleted meanwhile is not brought back.
   *
   * @param {string} chatId
   * @param {string} title
   */
  function setTitle(chatId, title) {
    return /** @type {Promise<boolean>} */ (chatHistoryStore.withChatHistoryLock(async () => {
      const id = sanitizeChatId(chatId);
      if (!id || !(await chatHistoryStore.getSessionMeta(id))) return false;
      return chatHistoryStore.patchSession(id, { title });
    }));
  }

  /**
   * Keeps the model's sentence about where a stored chat stopped (#1680), in
   * the index alone like the title. A chat deleted meanwhile is not brought
   * back. That no newer question was asked is the caller's to know: a turn
   * that starts takes back the request for the sentence.
   *
   * @param {string} chatId
   * @param {string} recap
   */
  function setRecap(chatId, recap) {
    return /** @type {Promise<boolean>} */ (chatHistoryStore.withChatHistoryLock(async () => {
      const id = sanitizeChatId(chatId);
      const text = sanitizeChatRecap(recap);
      if (!id || !text || !(await chatHistoryStore.getSessionMeta(id))) return false;
      return chatHistoryStore.patchSession(id, { recap: text });
    }));
  }

  /**
   * Looks up the last question of chats saved before #1680, whose entries
   * hold none, and keeps it there: each file is read once. A chat whose file
   * cannot be read now is asked again the next time.
   *
   * @param {string[]} chatIds
   */
  async function fillLastQuestions(chatIds) {
    for (const chatId of chatIds) {
      await chatHistoryStore.withChatHistoryLock(async () => {
        const meta = await chatHistoryStore.getSessionMeta(chatId);
        if (!meta || typeof meta.lastQuestion === 'string') return;
        const session = await chatHistoryStore.getSession(chatId);
        if (session) await chatHistoryStore.patchSession(chatId, { lastQuestion: lastQuestionOf(session.messages) });
      });
    }
  }

  /**
   * Gives a stored chat its kind of task (#1281), unless the kind it has
   * outranks the source: `user` > `model` > `estimate`. The user's choice
   * always goes through. Null when nothing was written — no such chat, an
   * unknown id, or a kind that stays.
   *
   * @param {string} chatId
   * @param {{ id: unknown, source: import('../../shared/contracts/task-kind').TaskKindSource }} kind
   * @returns {Promise<import('../../shared/contracts/task-kind').TaskKind|null>}
   */
  function setTaskKind(chatId, { id: kindId, source }) {
    return /** @type {Promise<import('../../shared/contracts/task-kind').TaskKind|null>} */ (chatHistoryStore.withChatHistoryLock(async () => {
      const id = sanitizeChatId(chatId);
      if (!id || !isTaskKindId(kindId)) return null;
      const meta = await chatHistoryStore.getSessionMeta(id);
      if (!meta) return null;
      if (source !== 'user' && !mayReplaceTaskKind(meta.taskKind, source)) return null;
      const taskKind = { id: kindId, source, at: new Date(now()).toISOString() };
      return (await chatHistoryStore.patchSession(id, { taskKind })) ? taskKind : null;
    }));
  }

  return {
    listForActiveFolder,
    listArchived,
    getSession,
    listForRoots,
    loadForDisplay,
    saveSession,
    deleteSession,
    setActive,
    setKeep,
    setArchived,
    assignToActiveFolder,
    assignFolderToActiveFolder,
    assignFolderToFolder,
    activate,
    readAttachment,
    load,
    save,
    addCost,
    addUse,
    unusedIn,
    settleUnused,
    markCloudTurn,
    setTitle,
    setRecap,
    fillLastQuestions,
    setTaskKind,
  };
}

module.exports = { createChatHistoryService };
