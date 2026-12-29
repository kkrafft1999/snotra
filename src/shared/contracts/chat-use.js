'use strict';

/**
 * What a chat used, and which of its workspace's own things it did not (#1686).
 *
 * The history's index keeps this next to a chat's title and cost, so that the
 * workspace page can offer to put away what the last chats had no use for. It
 * is bounded and holds names alone: which tool, MCP server or skill, and the
 * program, host or folder exactly as its grant already stores it. No
 * arguments, no contents, no times.
 *
 * A thing is written as `kind:name`, for example `skill:release-notes`:
 *
 * - `used`: what a run of this chat really used, whoever switched it on.
 * - `idle`: things this workspace fetched for itself that were at hand in a
 *   run of this chat and that no run of it used.
 * - `unseen`: kinds whose use this chat could not see in full. A command
 *   reaches hosts and folders through the sandbox without Snotra learning
 *   which, so a chat that ran one says nothing about them being unused.
 * - `counted`: at least one run got an answer from the model.
 * - `late`: the chat began before Snotra kept this, or came from another
 *   workspace. What it used counts, what it did not use does not.
 * - `kept`: things the user decided about on the page; that decision stands
 *   until enough newer chats went by.
 *
 * What is left out on purpose, because its use cannot be counted: rules,
 * facts and `AGENTS.md` (sent with every request, and whether the model
 * needed them nobody can tell), the workspace's model, mode, variables and
 * Python (settings, not things one uses), and permission rules (one that
 * forbids is most useful when nothing happens).
 */

const { isRecord } = require('../runtime/is-record');

/** The kinds whose use can be told at all. */
const CHAT_USE_KINDS = Object.freeze({
  TOOL: 'tool',
  SERVER: 'server',
  SKILL: 'skill',
  PROGRAM: 'program',
  HOST: 'host',
  FOLDER: 'folder',
});
/** @typedef {(typeof CHAT_USE_KINDS)[keyof typeof CHAT_USE_KINDS]} ChatUseKind */

/** @type {readonly string[]} */
const KINDS = Object.values(CHAT_USE_KINDS);

/** How many chats in a row have to do without a thing before it is offered. */
const UNUSED_AFTER_CHATS = 20;

/**
 * How many of a workspace's newest counted chats keep what they did *not* use:
 * the ones the rule reads, and as many again for when some are deleted. Older
 * ones keep what they used alone, so the index does not grow by lists nobody
 * reads.
 */
const IDLE_KEPT_CHATS = 2 * UNUSED_AFTER_CHATS;

/** Bounds of one entry: names per list, characters per name. */
const CHAT_USE_LIMITS = Object.freeze({ USED: 80, IDLE: 120, KEPT: 120, KEY_CHARS: 400 });

/**
 * @typedef {Object} ChatUse
 * @property {string[]} [used]
 * @property {string[]} [idle]
 * @property {ChatUseKind[]} [unseen]
 * @property {string[]} [kept]
 * @property {true} [counted]
 * @property {true} [late]
 */

/**
 * @param {ChatUseKind} kind
 * @param {string} name
 */
const chatUseKey = (kind, name) => `${kind}:${name}`;

/**
 * @param {string} key
 * @returns {{ kind: ChatUseKind, name: string }|null}
 */
function parseChatUseKey(key) {
  const at = typeof key === 'string' ? key.indexOf(':') : -1;
  const kind = at > 0 ? key.slice(0, at) : '';
  const name = at > 0 ? key.slice(at + 1) : '';
  return KINDS.includes(kind) && name ? { kind: /** @type {ChatUseKind} */ (kind), name } : null;
}

/**
 * @param {unknown} value
 * @param {number} limit
 * @returns {string[]}
 */
function keysOf(value, limit) {
  if (!Array.isArray(value)) return [];
  const out = new Set();
  for (const key of value) {
    if (out.size >= limit) break;
    // A name too long is dropped, not cut: cut, it would name something else.
    if (typeof key === 'string' && key.length <= CHAT_USE_LIMITS.KEY_CHARS && parseChatUseKey(key)) out.add(key);
  }
  return [...out];
}

/**
 * @param {unknown} value
 * @returns {ChatUse|null}  null for a chat that has none, which is one from before
 */
function normalizeChatUse(value) {
  if (!isRecord(value) || Array.isArray(value)) return null;
  /** @type {ChatUse} */
  const out = {};
  const used = keysOf(value.used, CHAT_USE_LIMITS.USED);
  const seen = new Set(used);
  const idle = keysOf(value.idle, CHAT_USE_LIMITS.IDLE).filter((key) => !seen.has(key));
  const kept = keysOf(value.kept, CHAT_USE_LIMITS.KEPT);
  const unseen = Array.isArray(value.unseen) ? KINDS.filter((kind) => /** @type {unknown[]} */ (value.unseen).includes(kind)) : [];
  if (used.length) out.used = used;
  if (idle.length) out.idle = idle;
  if (unseen.length) out.unseen = /** @type {ChatUseKind[]} */ (unseen);
  if (kept.length) out.kept = kept;
  if (value.counted === true) out.counted = true;
  if (value.late === true) out.late = true;
  return out;
}

/**
 * Adds what a run found to what the chat already has. Used once is used for
 * good; a thing is idle only while no run of the chat used it.
 *
 * @param {unknown} before
 * @param {unknown} run
 * @returns {ChatUse}
 */
function mergeChatUse(before, run) {
  const a = normalizeChatUse(before) || {};
  const b = normalizeChatUse(run) || {};
  return normalizeChatUse({
    used: [...(a.used || []), ...(b.used || [])],
    idle: [...(a.idle || []), ...(b.idle || [])],
    unseen: [...(a.unseen || []), ...(b.unseen || [])],
    kept: [...(a.kept || []), ...(b.kept || [])],
    counted: a.counted || b.counted,
    late: a.late || b.late,
  }) || {};
}

/**
 * A chat that goes into another workspace on its own: what it did not use
 * there says nothing about what is here.
 *
 * @param {unknown} use
 * @returns {ChatUse|undefined}
 */
function chatUseElsewhere(use) {
  const own = normalizeChatUse(use);
  if (!own) return undefined;
  return { ...(own.used ? { used: own.used } : {}), ...(own.counted ? { counted: own.counted } : {}), late: true };
}

/**
 * Whether what a chat did *not* use may be counted. Not for one from before,
 * for one the model never answered, nor for one whose list is full: beyond
 * the bound it no longer knows what it used.
 *
 * @param {ChatUse|null|undefined} use
 */
const tellsUnused = (use) => Boolean(use && use.counted && !use.late && (use.used?.length || 0) < CHAT_USE_LIMITS.USED);

/**
 * What the workspace's last chats had no use for.
 *
 * The rule: a thing is unused when it was at hand in **every one** of the
 * last 20 counted chats of the workspace and none of them used it. A thing
 * that came later is missing from the older ones and is therefore not named
 * until it has had 20 chats of its own — no date is needed for that, and none
 * is kept. A chat from before this was counted never counts towards the 20,
 * but something it used is not called unused.
 *
 * @param {Iterable<{ use?: unknown }>} chats  the workspace's chats, newest first
 * @param {{ needed?: number }} [options]
 * @returns {{ counted: number, needed: number, unused: string[] }}
 */
function unusedInChats(chats, { needed = UNUSED_AFTER_CHATS } = {}) {
  let counted = 0;
  let candidates = /** @type {Set<string>|null} */ (null);
  const ruledOut = new Set();
  for (const chat of chats) {
    const use = normalizeChatUse(chat?.use);
    if (!use) continue;
    for (const key of [...(use.used || []), ...(use.kept || [])]) ruledOut.add(key);
    if (!tellsUnused(use)) continue;
    counted += 1;
    const unseen = new Set(use.unseen || []);
    const idle = (use.idle || []).filter((key) => !unseen.has(/** @type {any} */ (parseChatUseKey(key)?.kind)));
    const known = candidates;
    candidates = new Set(known ? idle.filter((key) => known.has(key)) : idle);
    if (counted >= needed) break;
  }
  const unused = counted >= needed ? [...(candidates || [])].filter((key) => !ruledOut.has(key)) : [];
  return { counted, needed, unused };
}

module.exports = {
  IDLE_KEPT_CHATS,
  CHAT_USE_KINDS,
  CHAT_USE_LIMITS,
  UNUSED_AFTER_CHATS,
  chatUseElsewhere,
  chatUseKey,
  mergeChatUse,
  normalizeChatUse,
  parseChatUseKey,
  tellsUnused,
  unusedInChats,
};
