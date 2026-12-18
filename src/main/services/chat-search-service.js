'use strict';

/**
 * The model's look into earlier chats (#1315): `search_chats`, behind
 * `application/ports/chat-search-port.js`.
 *
 * The chats are the episodic memory (knowledge concept, *Episodes*), and they
 * are read here under three boundaries:
 *
 * - **The open workspace.** Only chats kept under the run's folder are
 *   searched; with no folder open, the chats without one. A chat of another
 *   folder — a customer project, say — does not exist for this search, the
 *   same boundary as for the folder's memory.
 * - **Not the asking chat.** Its own messages are in the prompt already.
 * - **Local chats stay local** (decision 13). A chat whose turns all ran on a
 *   model on this computer is found only from a turn that is local itself and
 *   from a chat that never went to the cloud. For any other turn such a chat is
 *   left out before anything is searched, and nothing in the answer counts what
 *   was left out — a count would itself tell the provider something.
 *
 * `read_chats` (#1569) is the one way past the first boundary: it lists the
 * folders with their last chat, lists chats of every folder by time, and
 * reads one. The tool asks with a card before each call; the other two
 * boundaries hold for it as well.
 *
 * Keyword search: a chat is found when every word of the query occurs in its
 * title or its messages, case-insensitive. The answer carries excerpts with
 * title, date and the chat's reference; `read` gives more of one chat, within
 * a size limit. Everything goes back as JSON, as data: the adapter checks it
 * for secrets and the engine for injections like any other tool result.
 */

const { CHAT_LOCALITY } = require('./chat-history-normalization');

const LIMITS = Object.freeze({
  /** Chats in one answer, unless the model asks for fewer or more. */
  DEFAULT_RESULTS: 5,
  MAX_RESULTS: 10,
  /** Words of a query that count; a longer query finds nothing anyway. */
  MAX_WORDS: 8,
  /** Excerpts per chat, and how long each is. */
  EXCERPTS_PER_CHAT: 3,
  EXCERPT_CHARS: 280,
  /** What one `read` returns at most, and of one message. */
  READ_CHARS: 12_000,
  MESSAGE_CHARS: 6_000,
  /** Chats in one page of `read_chats` (#1569), and folders it may name. */
  DEFAULT_LIST: 20,
  MAX_LIST: 50,
  MAX_FOLDERS: 20,
});

/** The answer for a chat that is not there for this search — whatever the reason. */
const NOT_FOUND = 'There is no earlier chat with this reference in this folder. Take `chat` from a search result.';
/** The same for `read_chats` (#1569), which looks in every folder. */
const NOT_FOUND_ANYWHERE = 'There is no chat with this reference. Take `chat` from `action: "list"`.';

/**
 * @typedef {import('../ports/chat-history-store-port').ChatHistoryStorePort} ChatHistoryStorePort
 * @typedef {import('./chat-history-normalization').SessionMeta} SessionMeta
 * @typedef {import('../../application/ports/chat-search-port').ChatSearchScope} ChatSearchScope
 * @typedef {{ index: number, role: string, text: string, at?: string }} ChatLine
 */

/**
 * The words of a query, lower case, without the punctuation around them.
 *
 * @param {unknown} query
 * @returns {string[]}
 */
function queryWords(query) {
  if (typeof query !== 'string') return [];
  const words = query
    .normalize('NFC')
    .toLocaleLowerCase()
    .split(/\s+/)
    .map((word) => word.replace(/^[\p{P}\p{S}]+|[\p{P}\p{S}]+$/gu, ''))
    .filter((word) => word.length > 0);
  return [...new Set(words)].slice(0, LIMITS.MAX_WORDS);
}

/**
 * The messages of a chat that carry text: what the user wrote and what the
 * model answered, numbered as `read` numbers them. Error messages and tool
 * steps are not part of it.
 *
 * @param {unknown} messages
 * @returns {ChatLine[]}
 */
function chatLines(messages) {
  if (!Array.isArray(messages)) return [];
  /** @type {ChatLine[]} */
  const lines = [];
  for (const message of messages) {
    if (!message || typeof message !== 'object') continue;
    const { role, content, isError, at } = /** @type {Record<string, unknown>} */ (message);
    if ((role !== 'user' && role !== 'assistant') || isError === true) continue;
    if (typeof content !== 'string' || !content.trim()) continue;
    // When it was written (#1576); a chat from before has no time per message.
    const time = localTime(at);
    lines.push({ index: lines.length, role, ...(time ? { at: time } : {}), text: content });
  }
  return lines;
}

/**
 * A piece of the text around the first word found in it.
 *
 * @param {string} text
 * @param {string} lower  the same text in lower case
 * @param {string[]} words
 */
function excerptOf(text, lower, words) {
  const positions = words.map((word) => lower.indexOf(word)).filter((at) => at >= 0);
  const first = positions.length > 0 ? Math.min(...positions) : 0;
  const flat = (/** @type {string} */ value) => value.replace(/\s+/g, ' ').trim();
  if (text.length <= LIMITS.EXCERPT_CHARS) return flat(text);
  let start = Math.max(0, first - Math.floor(LIMITS.EXCERPT_CHARS / 3));
  let end = Math.min(text.length, start + LIMITS.EXCERPT_CHARS);
  start = Math.max(0, end - LIMITS.EXCERPT_CHARS);
  // At a word boundary, not in the middle of a word.
  if (start > 0) {
    const space = text.indexOf(' ', start);
    if (space >= 0 && space < first) start = space + 1;
  }
  if (end < text.length) {
    const space = text.lastIndexOf(' ', end);
    if (space > first) end = space;
  }
  return `${start > 0 ? '…' : ''}${flat(text.slice(start, end))}${end < text.length ? '…' : ''}`;
}

/** @param {SessionMeta} meta */
function titleOf(meta) {
  return meta.title || '(untitled)';
}

/** @param {SessionMeta} meta */
function dateOf(meta) {
  return localTime(meta.updatedAt);
}

/**
 * A moment in the user's local time, with its offset (#1576):
 * `2026-12-17T14:05:00+01:00`. The model reads the user's clock directly —
 * `since` and `until` are local too — and the offset keeps it unambiguous.
 * `null` for no time.
 *
 * @param {unknown} ms  epoch milliseconds
 * @returns {string|null}
 */
function localTime(ms) {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0) return null;
  const date = new Date(ms);
  const two = (/** @type {number} */ n) => String(n).padStart(2, '0');
  const offset = -date.getTimezoneOffset();
  const sign = offset >= 0 ? '+' : '-';
  const abs = Math.abs(offset);
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`
    + `T${two(date.getHours())}:${two(date.getMinutes())}:${two(date.getSeconds())}`
    + `${sign}${two(Math.floor(abs / 60))}:${two(abs % 60)}`;
}

/**
 * @param {object} deps
 * @param {Pick<ChatHistoryStorePort, 'listSessions' | 'getSessionMeta' | 'getSession' | 'normalizeWorkspaceRoot' | 'sessionMatchesWorkspace'>} deps.chatHistoryStore
 * @param {(presetId: string|null) => Promise<{ runsLocally: boolean }|null>} deps.describeModel
 *   where a chat's model runs, for a chat saved before #1315: such a chat counts
 *   as local when its current model is local
 * @param {{ warn?: (message: string) => void }|null} [deps.log]
 * @returns {import('../../application/ports/chat-search-port').ChatSearchPort}
 */
function createChatSearchService({ chatHistoryStore, describeModel, log = console }) {
  /**
   * Whether a chat is local (decision 13). A chat with a marker says so; one
   * from before #1315 goes by its current model. A model that cannot be
   * resolved counts as local: wrongly hidden is the cheaper mistake.
   *
   * @param {SessionMeta} meta
   * @param {Map<string, Promise<boolean>>} byModel  one look per model entry and search
   */
  function isLocalChat(meta, byModel) {
    if (meta.locality === CHAT_LOCALITY.CLOUD) return Promise.resolve(false);
    if (meta.locality === CHAT_LOCALITY.LOCAL) return Promise.resolve(true);
    const presetId = typeof meta.modelPresetId === 'string' && meta.modelPresetId ? meta.modelPresetId : null;
    const key = presetId ?? '';
    let known = byModel.get(key);
    if (!known) {
      known = describeModel(presetId)
        .then((model) => (model ? model.runsLocally === true : true))
        .catch((error) => {
          log?.warn?.(`[chat-search] the model of a chat could not be resolved: ${error?.message || error}`);
          return true;
        });
      byModel.set(key, known);
    }
    return known;
  }

  /**
   * The chats this request may see: the folder's, not the asking one, and the
   * local ones only for a local asker. Newest first.
   *
   * @param {ChatSearchScope} scope
   * @returns {Promise<SessionMeta[]>}
   */
  async function visibleChats({ workspaceRoot, chatId, runsLocally }, { allFolders = false } = {}) {
    const root = chatHistoryStore.normalizeWorkspaceRoot(workspaceRoot);
    const all = /** @type {SessionMeta[]} */ (await chatHistoryStore.listSessions());
    // `read_chats` (#1569) crosses the folder boundary — behind a card — and
    // keeps the other two: never the asking chat, local chats stay local.
    const inFolder = all.filter((meta) => meta.id !== chatId
      && (allFolders || chatHistoryStore.sessionMatchesWorkspace(meta, root)));
    // A local turn in a chat that went to the cloud before is not a local
    // chat: what it finds would leave with the next cloud turn.
    const asker = chatId ? all.find((meta) => meta.id === chatId) : null;
    const askerIsLocal = runsLocally === true && asker?.locality !== CHAT_LOCALITY.CLOUD;
    if (askerIsLocal) return inFolder;
    /** @type {Map<string, Promise<boolean>>} */
    const byModel = new Map();
    const local = await Promise.all(inFolder.map((meta) => isLocalChat(meta, byModel)));
    return inFolder.filter((_meta, i) => !local[i]);
  }

  /** @type {import('../../application/ports/chat-search-port').ChatSearchPort['search']} */
  async function search({ query, limit, ...scope }) {
    const words = queryWords(query);
    if (words.length === 0) return { error: 'Give one or more words to search for in `query`.' };
    const max = Number.isInteger(limit) && /** @type {number} */ (limit) > 0
      ? Math.min(/** @type {number} */ (limit), LIMITS.MAX_RESULTS)
      : LIMITS.DEFAULT_RESULTS;
    const scopeName = scope.workspaceRoot ? 'this folder' : 'the chats without a folder';
    const results = [];
    let more = false;
    for (const meta of await visibleChats(scope)) {
      const session = await chatHistoryStore.getSession(meta.id);
      if (!session) continue;
      const lines = chatLines(session.messages);
      const title = titleOf(meta);
      const haystack = [title, ...lines.map((line) => line.text)].join('\n').toLocaleLowerCase();
      if (!words.every((word) => haystack.includes(word))) continue;
      if (results.length === max) {
        more = true;
        break;
      }
      const hits = lines
        .map((line) => {
          const lower = line.text.toLocaleLowerCase();
          return { line, lower, found: words.filter((word) => lower.includes(word)).length };
        })
        .filter((hit) => hit.found > 0)
        .sort((a, b) => b.found - a.found || a.line.index - b.line.index)
        .slice(0, LIMITS.EXCERPTS_PER_CHAT)
        .sort((a, b) => a.line.index - b.line.index);
      results.push({
        chat: meta.id,
        title,
        date: dateOf(meta),
        messages: lines.length,
        excerpts: hits.map(({ line, lower }) => ({
          message: line.index,
          role: line.role,
          text: excerptOf(line.text, lower, words),
        })),
      });
    }
    if (results.length === 0) {
      return { results, note: `No earlier chat in ${scopeName} contains every word. Try fewer or other words.` };
    }
    return {
      results,
      ...(more ? { more: true } : {}),
      note: `Earlier chats in ${scopeName}, newest first. Read more of one with \`chat\` and \`from\`.`,
    };
  }

  /** @type {import('../../application/ports/chat-search-port').ChatSearchPort['read']} */
  async function read({ chat, from, ...scope }) {
    return readOne({ chat, from }, await visibleChats(scope), NOT_FOUND, false);
  }

  /**
   * More of one chat, from the chats this request may see.
   *
   * @param {{ chat: unknown, from?: unknown }} request
   * @param {SessionMeta[]} visible
   * @param {string} notFound
   * @param {boolean} withFolder  whether the answer names the chat's folder
   */
  async function readOne({ chat, from }, visible, notFound, withFolder) {
    const id = typeof chat === 'string' ? chat.trim() : '';
    // A chat of another folder, the asking one, or a local one hidden from
    // this turn gets the same answer as one that does not exist.
    const meta = id ? visible.find((candidate) => candidate.id === id) : null;
    const session = meta ? await chatHistoryStore.getSession(meta.id) : null;
    if (!meta || !session) return { error: notFound };
    const lines = chatLines(session.messages);
    const start = Number.isInteger(from) && /** @type {number} */ (from) > 0 ? /** @type {number} */ (from) : 0;
    /** @type {Array<ChatLine & { cut?: true }>} */
    const out = [];
    let room = LIMITS.READ_CHARS;
    let next = null;
    for (const line of lines.slice(start)) {
      const allowed = Math.min(LIMITS.MESSAGE_CHARS, room);
      if (out.length > 0 && allowed < Math.min(line.text.length, 200)) {
        next = line.index;
        break;
      }
      if (line.text.length > allowed) {
        out.push({ ...line, text: `${line.text.slice(0, allowed)}…`, cut: true });
      } else {
        out.push(line);
      }
      room -= Math.min(line.text.length, allowed);
      if (room <= 0) {
        next = line.index + 1 < lines.length ? line.index + 1 : null;
        break;
      }
    }
    // The chat's first message with a time: when it began, as far as known.
    const started = lines.find((line) => line.at)?.at;
    return {
      chat: meta.id,
      title: titleOf(meta),
      ...(withFolder ? folderOf(meta) : {}),
      ...(started ? { started } : {}),
      date: dateOf(meta),
      total: lines.length,
      messages: out,
      next,
    };
  }

  /**
   * The chats of every folder within the time range, newest first (#1569).
   *
   * @param {ChatSearchScope & { since?: unknown, until?: unknown }} request
   * @returns {Promise<{ error: string } | { chats: SessionMeta[], range: TimeRange }>}
   */
  async function chatsInRange({ since, until, ...scope }) {
    const range = timeRange(since, until);
    if ('error' in range) return range;
    const visible = await visibleChats(scope, { allFolders: true });
    const chats = visible
      .filter((meta) => inRange(meta.updatedAt, range))
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    return { chats, range };
  }

  /** @type {import('../../application/ports/chat-search-port').ChatSearchPort['folders']} */
  async function folders(request) {
    const found = await chatsInRange(request);
    if ('error' in found) return found;
    /** @type {Map<string, { folder: string|null, name: string, lastChat: number, chats: number }>} */
    const byFolder = new Map();
    for (const meta of found.chats) {
      const key = meta.workspaceRoot ?? '';
      const entry = byFolder.get(key);
      if (entry) {
        entry.chats += 1;
        entry.lastChat = Math.max(entry.lastChat, meta.updatedAt || 0);
      } else {
        byFolder.set(key, { ...folderOf(meta), lastChat: meta.updatedAt || 0, chats: 1 });
      }
    }
    const list = [...byFolder.values()]
      .sort((a, b) => b.lastChat - a.lastChat)
      .map((entry) => ({ ...entry, lastChat: localTime(entry.lastChat) }));
    return {
      folders: list,
      ...rangeFields(found.range),
      note: list.length > 0
        ? 'Folders with chats in this range, most recently used first; `chats` counts the chats in the range. List them with `action: "list"`.'
        : 'No chat in any folder falls into this range.',
    };
  }

  /** @type {import('../../application/ports/chat-search-port').ChatSearchPort['list']} */
  async function list({ folders: wanted, limit, offset, ...request }) {
    const found = await chatsInRange(request);
    if ('error' in found) return found;
    const filter = folderFilter(wanted);
    if ('error' in filter) return filter;
    const matching = found.chats.filter((meta) => filter.matches(meta.workspaceRoot ?? null));
    const max = Number.isInteger(limit) && /** @type {number} */ (limit) > 0
      ? Math.min(/** @type {number} */ (limit), LIMITS.MAX_LIST)
      : LIMITS.DEFAULT_LIST;
    const start = Number.isInteger(offset) && /** @type {number} */ (offset) > 0 ? /** @type {number} */ (offset) : 0;
    const page = matching.slice(start, start + max);
    const next = start + page.length < matching.length ? start + page.length : null;
    return {
      chats: page.map((meta) => ({
        chat: meta.id,
        title: titleOf(meta),
        ...folderOf(meta),
        date: dateOf(meta),
        messages: Number.isInteger(meta.messageCount) ? meta.messageCount : null,
      })),
      total: matching.length,
      next,
      ...rangeFields(found.range),
      note: matching.length > 0
        ? 'Chats by last activity, newest first. Read one with `action: "read"` and its `chat`; get the next page with `offset: next`.'
        : 'No chat matches these folders and this range.',
    };
  }

  /** @type {import('../../application/ports/chat-search-port').ChatSearchPort['readAny']} */
  async function readAny({ chat, from, ...scope }) {
    return readOne({ chat, from }, await visibleChats(scope, { allFolders: true }), NOT_FOUND_ANYWHERE, true);
  }

  /**
   * Which folders a list keeps: every one, or those named — by path, by
   * the folder's name, or `null` / "" for the chats without a folder.
   *
   * @param {unknown} wanted
   * @returns {{ error: string } | { matches: (root: string|null) => boolean }}
   */
  function folderFilter(wanted) {
    if (wanted === undefined || wanted === null) return { matches: () => true };
    if (!Array.isArray(wanted)) return { error: '`folders` is a list of folder paths or names.' };
    if (wanted.length === 0) return { matches: () => true };
    const paths = new Set();
    const names = new Set();
    let withoutFolder = false;
    for (const item of wanted.slice(0, LIMITS.MAX_FOLDERS)) {
      if (item === null || (typeof item === 'string' && !item.trim())) {
        withoutFolder = true;
        continue;
      }
      if (typeof item !== 'string') return { error: '`folders` is a list of folder paths or names.' };
      const value = item.trim();
      const normalized = chatHistoryStore.normalizeWorkspaceRoot(value);
      if (normalized && /[\\/]/.test(value)) paths.add(normalized);
      else names.add(value.toLocaleLowerCase());
    }
    return {
      matches: (root) => {
        if (root === null) return withoutFolder;
        return paths.has(root) || names.has(folderName(root).toLocaleLowerCase());
      },
    };
  }

  return { search, read, folders, list, readAny };
}

/**
 * @typedef {{ since: number|null, until: number|null }} TimeRange
 */

/**
 * One end of a time range: an ISO date (`2026-12-01`, local midnight — for
 * `until` the end of that day) or an ISO date and time (`2026-12-01T14:30`,
 * local unless it carries `Z` or an offset).
 *
 * @param {unknown} value
 * @param {'since'|'until'} edge
 * @returns {number|null|{ error: string }}
 */
function timeBound(value, edge) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') return { error: `\`${edge}\` is an ISO date or date and time, e.g. "2026-12-01" or "2026-12-01T14:30".` };
  const text = value.trim();
  const date = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (date) {
    const [year, month, day] = [Number(date[1]), Number(date[2]) - 1, Number(date[3])];
    const at = edge === 'until'
      ? new Date(year, month, day + 1).getTime() - 1
      : new Date(year, month, day).getTime();
    const check = new Date(year, month, day);
    if (check.getFullYear() === year && check.getMonth() === month && check.getDate() === day) return at;
  } else if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/.test(text)) {
    const at = Date.parse(text.replace(' ', 'T'));
    if (Number.isFinite(at)) return at;
  }
  return { error: `\`${edge}\` is not a valid ISO date or date and time: "${text.slice(0, 40)}". Use e.g. "2026-12-01" or "2026-12-01T14:30".` };
}

/**
 * @param {unknown} since
 * @param {unknown} until
 * @returns {TimeRange | { error: string }}
 */
function timeRange(since, until) {
  const from = timeBound(since, 'since');
  if (from && typeof from === 'object') return from;
  const to = timeBound(until, 'until');
  if (to && typeof to === 'object') return to;
  if (from !== null && to !== null && from > to) return { error: '`since` lies after `until`.' };
  return { since: from, until: to };
}

/**
 * @param {number} at
 * @param {TimeRange} range
 */
function inRange(at, range) {
  const value = Number.isFinite(at) ? at : 0;
  if (range.since !== null && value < range.since) return false;
  if (range.until !== null && value > range.until) return false;
  return true;
}

/** @param {TimeRange} range */
function rangeFields(range) {
  return {
    ...(range.since !== null ? { since: localTime(range.since) } : {}),
    ...(range.until !== null ? { until: localTime(range.until) } : {}),
  };
}

/** @param {string} root */
function folderName(root) {
  const parts = root.split(/[\\/]+/).filter(Boolean);
  return parts.length > 0 ? parts[parts.length - 1] : root;
}

/** @param {{ workspaceRoot?: string|null }} meta */
function folderOf(meta) {
  const root = typeof meta.workspaceRoot === 'string' && meta.workspaceRoot ? meta.workspaceRoot : null;
  return { folder: root, name: root ? folderName(root) : '(no folder)' };
}

module.exports = { createChatSearchService, queryWords, timeRange, localTime, CHAT_SEARCH_LIMITS: LIMITS };
