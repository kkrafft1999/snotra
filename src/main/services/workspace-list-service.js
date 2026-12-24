'use strict';

/**
 * The list of workspaces (#1680): every folder of the history with the chat
 * it stopped in, for the list that took the place of the folder menu.
 *
 *  1. **No chat file is opened for it.** The sentence, the last question and
 *     the time come from the index the history keeps in memory. A chat saved
 *     before #1680 has no last question there: its row comes with `pending`,
 *     and `details` reads that one file, once.
 *  2. **The chat shown is the one the folder opens with**, or the one that
 *     needs the user: waiting for an answer before working before stored as
 *     the folder's active one before the newest. Archived chats are put away
 *     and never show, unless they are running.
 *  3. **Main names the folders.** The renderer sends no path here; it gets
 *     the ones the history holds and the open one (#68).
 */

const { createSettingsOk } = require('../../shared/contracts/settings');
const { isMessage } = require('../../shared/contracts/message');
const { WORKSPACE_ROOM_STATES } = require('../../shared/contracts/workspace-list');


/**
 * @typedef {import('../ports/chat-history-store-port').SessionMeta} SessionMeta
 *
 * @typedef {Object} WorkspaceRoom
 * @property {string} root
 * @property {string} name
 * @property {boolean} missing
 * @property {boolean} open       the folder on screen
 * @property {number|null} at     ms, the later of the last chat and the last opening
 * @property {'waiting'|'working'|null} state
 * @property {{ id: string, title: unknown, recap: string, lastQuestion: string, updatedAt: number }|null} chat
 * @property {boolean} pending    its last question has yet to be looked up
 */

/**
 * @param {object} deps
 * @param {{ listSessions: () => Promise<SessionMeta[]>, getActiveChatId: (bucket: string) => Promise<string|null>,
 *   normalizeWorkspaceRoot: (root: unknown) => string|null, workspaceBucketKey: (root: string|null) => string }} deps.chatHistoryStore
 * @param {Pick<ReturnType<typeof import('./chat-history-service').createChatHistoryService>,
 *   'fillLastQuestions'|'unusedIn'|'settleUnused'>} deps.chatHistory
 * @param {Pick<import('../ports/workspace-folder-store-port').WorkspaceFolderStorePort, 'getFolderHistoryEntries'>} deps.workspaceFolderStore
 * @param {() => string|null} deps.getActiveWorkspaceRoot
 * @param {() => Iterable<string|null>} deps.runningChatIds
 * @param {() => Array<{ chatId?: unknown }>} deps.listPendingApprovals
 * @param {{ describe: (folders: Array<{ root: string, missing: boolean }>) => Promise<Record<string, unknown[]>>,
 *   offEverywhere: () => Promise<string[]> }} deps.own
 * @param {Pick<typeof import('path'), 'resolve'|'basename'>} deps.path
 */
function createWorkspaceListService({
  chatHistoryStore, chatHistory, workspaceFolderStore, getActiveWorkspaceRoot, runningChatIds, listPendingApprovals, own, path,
}) {
  /** The folders of the history in its order; the open one is always there. */
  async function folders() {
    const entries = (await workspaceFolderStore.getFolderHistoryEntries())
      .map((entry) => ({ root: path.resolve(entry.path), missing: entry.missing === true, openedAt: Date.parse(entry.openedAt ?? '') || null }));
    const active = getActiveWorkspaceRoot();
    const open = typeof active === 'string' && active ? path.resolve(active) : null;
    if (open && !entries.some((entry) => entry.root === open)) entries.unshift({ root: open, missing: false, openedAt: null });
    return entries.map((entry) => ({ ...entry, open: entry.root === open }));
  }

  /**
   * @param {string} bucket
   * @param {SessionMeta[]} chats
   * @param {Map<string, 'waiting'|'working'>} states
   */
  async function chatOf(bucket, chats, states) {
    const newestFirst = [...chats].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    for (const state of [WORKSPACE_ROOM_STATES.WAITING, WORKSPACE_ROOM_STATES.WORKING]) {
      const busy = newestFirst.find((chat) => states.get(chat.id) === state);
      if (busy) return busy;
    }
    const shown = newestFirst.filter((chat) => chat.archived !== true);
    const activeId = shown.length > 0 ? await chatHistoryStore.getActiveChatId(bucket) : null;
    return shown.find((chat) => chat.id === activeId) || shown[0] || null;
  }

  /** @returns {Promise<{ ok: true, rooms: WorkspaceRoom[] }>} */
  async function list() {
    const [entries, sessions] = await Promise.all([folders(), chatHistoryStore.listSessions()]);
    /** @type {Map<string, 'waiting'|'working'>} */
    const states = new Map();
    for (const chatId of runningChatIds()) if (chatId) states.set(chatId, WORKSPACE_ROOM_STATES.WORKING);
    for (const request of listPendingApprovals()) {
      if (typeof request?.chatId === 'string') states.set(request.chatId, WORKSPACE_ROOM_STATES.WAITING);
    }
    /** @type {Map<string, SessionMeta[]>} */
    const byBucket = new Map();
    const bucketOf = (/** @type {unknown} */ root) => chatHistoryStore.workspaceBucketKey(chatHistoryStore.normalizeWorkspaceRoot(root));
    for (const session of sessions) {
      const bucket = bucketOf(session.workspaceRoot ?? null);
      const chats = byBucket.get(bucket);
      if (chats) chats.push(session);
      else byBucket.set(bucket, [session]);
    }
    const rooms = await Promise.all(entries.map(async ({ root, missing, open, openedAt }) => {
      const bucket = bucketOf(root);
      const chats = byBucket.get(bucket) || [];
      const chat = await chatOf(bucket, chats, states);
      const at = Math.max(openedAt || 0, ...chats.filter((entry) => entry.archived !== true).map((entry) => entry.updatedAt || 0));
      return {
        root,
        name: path.basename(root) || root,
        missing,
        open,
        at: at || null,
        state: (chat && states.get(chat.id)) || null,
        chat: chat && {
          id: chat.id,
          title: chat.title || (isMessage(chat.untitled) ? chat.untitled : ''),
          recap: chat.recap || '',
          lastQuestion: chat.lastQuestion || '',
          updatedAt: chat.updatedAt || 0,
        },
        pending: Boolean(chat) && !chat?.recap && typeof chat?.lastQuestion !== 'string',
      };
    }));
    return { ...createSettingsOk(), rooms };
  }

  /**
   * The part that takes longer, asked for once the list is on screen: what
   * each folder has of its own, what is off in every one, and the last
   * questions still missing. The rooms come along, so that one answer is one state.
   */
  async function details() {
    const before = await list();
    const [ownThings, offEverywhere] = await Promise.all([
      own.describe(before.rooms.map(({ root, missing }) => ({ root, missing }))),
      own.offEverywhere(),
      chatHistory.fillLastQuestions(before.rooms.flatMap((room) => (room.pending && room.chat ? [room.chat.id] : []))),
    ]);
    return { ...(await list()), own: ownThings, offEverywhere };
  }

  /**
   * The same for the open folder alone (#1690): what stands above its files.
   * Main says which folder that is; without one there is nothing to name.
   */
  async function openKit() {
    const root = getActiveWorkspaceRoot();
    if (!root) return { ...createSettingsOk(), root: null, own: [], offEverywhere: [] };
    const [ownThings, offEverywhere] = await Promise.all([own.describe([{ root, missing: false }]), own.offEverywhere()]);
    return { ...createSettingsOk(), root, own: ownThings[root] || [], offEverywhere };
  }

  /**
   * What the workspace's last chats had no use for (#1686). Names alone, and
   * how many chats were counted: no chat, no time.
   *
   * @param {unknown} root
   */
  async function unused(root) {
    return { ...createSettingsOk(), ...(await chatHistory.unusedIn(root)) };
  }

  /** @param {any} request  `{ root, keys, on }`, straight from the renderer */
  async function settleUnused(request) {
    const keys = (Array.isArray(request?.keys) ? request.keys : []).filter((/** @type {unknown} */ key) => typeof key === 'string');
    return chatHistory.settleUnused(request?.root, keys, request?.on === true);
  }

  return { list, details, openKit, unused, settleUnused };
}

module.exports = { createWorkspaceListService };
