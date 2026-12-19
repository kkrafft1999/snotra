'use strict';
/**
 * The history, counted instead of estimated (#1599).
 *
 * A provider reports one number for a request: the tokens of the whole
 * prompt. How they split between the fixed parts (system prompt, skills, tool
 * schemas) and the history nobody reports. But two requests of the same chat
 * that went out with the same fixed parts differ by exactly what the history
 * grew by — so the difference in the reported input is the real count of the
 * messages that came in between.
 *
 * The ledger keeps, per chat, the fixed parts' tokens and the counted tokens of
 * every history message it has seen. With each reported request it learns the
 * new messages' tokens; the history is then the sum of its messages, and the
 * fixed parts are the rest of the reported total. What was in the history
 * before the ledger first saw the chat — the first request, a restart of the
 * app, a request that went out with other fixed parts — is estimated, and the
 * ledger says how many of its tokens are.
 *
 * Kept in memory only. After a restart a chat starts over with an estimate of
 * its history, which the next requests then count around.
 */

/** Chats the ledger remembers at most; the oldest is forgotten first. */
const MAX_LEDGER_CHATS = 200;

/**
 * FNV-1a over a string — enough to tell messages apart, not a security hash.
 *
 * @param {string} text
 */
function fnv1a(text) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

/**
 * A key for a text: its hash and its length, so that two texts have to agree
 * on both to be taken for the same.
 *
 * @param {string} text
 */
function contentKey(text) {
  return `${fnv1a(text)}.${text.length.toString(36)}`;
}

/** @param {unknown} value */
function serialise(value) {
  if (typeof value === 'string') return value;
  if (value == null) return '';
  try {
    return JSON.stringify(value);
  } catch {
    // A value that cannot be serialised cannot be sent either; as a key it
    // only has to stay the same from one request to the next.
    return '';
  }
}

/**
 * The key of one history message as it went out: everything that reaches the
 * provider, so that a shortened tool output is a different message.
 *
 * @param {Record<string, any>} message
 */
function messageKey(message) {
  return contentKey([
    message?.role ?? '',
    serialise(message?.content),
    serialise(message?.tool_calls),
    message?.tool_call_id ?? '',
    serialise(message?.attachments),
  ].join('\u0000'));
}

/**
 * @typedef {Object} LedgerMessage
 * @property {string} key    the message's key, unique within one history
 * @property {number} estimate  its estimated tokens, for when it cannot be counted
 *
 * @typedef {Object} LedgerEntry
 * @property {number} tokens
 * @property {boolean} estimated  whether the tokens are an estimate
 *
 * @typedef {Object} LedgerChat
 * @property {string} fixedKey
 * @property {number} fixedTokens
 * @property {Map<string, LedgerEntry>} messages
 *
 * @typedef {Object} CountedHistory
 * @property {number} tokens            the history's tokens
 * @property {number} estimatedTokens   how many of them are estimated
 */

/**
 * Keys for the messages of one history, in order. A message that occurs twice
 * — two identical "ok" — gets its occurrence appended, so that each counts.
 *
 * @param {Array<Record<string, any>>} messages
 * @param {(message: Record<string, any>) => number} estimate
 * @returns {LedgerMessage[]}
 */
function ledgerMessages(messages, estimate) {
  /** @type {Map<string, number>} */
  const seen = new Map();
  /** @type {LedgerMessage[]} */
  const out = [];
  for (const message of Array.isArray(messages) ? messages : []) {
    if (!message || message.role === 'system') continue;
    const base = messageKey(message);
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    out.push({ key: `${base}#${n}`, estimate: Math.max(0, Math.round(Number(estimate(message)) || 0)) });
  }
  return out;
}

/**
 * Shares `total` among `items` in proportion to their estimates; the rounding
 * remainder goes to the last one. Items without an estimate share evenly.
 *
 * @param {LedgerMessage[]} items
 * @param {number} total
 * @returns {number[]}
 */
function share(items, total) {
  if (items.length === 0) return [];
  const weights = items.map((item) => item.estimate);
  const sum = weights.reduce((a, b) => a + b, 0);
  const parts = items.map((_, i) => Math.round(sum > 0 ? (total * weights[i]) / sum : total / items.length));
  parts[parts.length - 1] += total - parts.reduce((a, b) => a + b, 0);
  return parts;
}

function createContextLedger({ maxChats = MAX_LEDGER_CHATS } = {}) {
  /** @type {Map<string, LedgerChat>} */
  const chats = new Map();
  // Characters per reported token of each chat's last request: what the
  // windowing converts the budget with (#1599).
  /** @type {Map<string, number>} */
  const ratios = new Map();

  /**
   * @param {string} chatKey
   * @param {LedgerChat} chat
   */
  function keep(chatKey, chat) {
    chats.delete(chatKey);
    chats.set(chatKey, chat);
    while (chats.size > maxChats) chats.delete(chats.keys().next().value);
  }

  /**
   * Learns from one reported request and returns its history's tokens.
   * `null` when there is nothing to learn from: no key, no reported total.
   *
   * @param {{ chatKey: string|null|undefined, fixedKey: string, messages: LedgerMessage[],
   *   promptTokens: number }} request
   * @returns {CountedHistory|null}
   */
  function record({ chatKey, fixedKey, messages, promptTokens }) {
    const total = Math.round(Number(promptTokens) || 0);
    if (!chatKey || total <= 0) return null;
    const list = Array.isArray(messages) ? messages : [];
    const before = chats.get(chatKey) ?? null;

    let known = 0;
    let knownEstimated = 0;
    /** @type {LedgerMessage[]} */
    const fresh = [];
    /** @type {Map<string, LedgerEntry>} */
    const next = new Map();
    for (const item of list) {
      const entry = before?.messages.get(item.key);
      if (entry) {
        known += entry.tokens;
        if (entry.estimated) knownEstimated += entry.tokens;
        next.set(item.key, entry);
      } else {
        fresh.push(item);
      }
    }

    // Same fixed parts as last time: what is left over belongs to the new
    // messages, and it is counted.
    if (before && before.fixedKey === fixedKey) {
      const rest = total - before.fixedTokens - known;
      if (rest >= 0 && (fresh.length > 0 || rest === 0)) {
        const counted = share(fresh, rest);
        fresh.forEach((item, i) => next.set(item.key, { tokens: counted[i], estimated: false }));
        keep(chatKey, { fixedKey, fixedTokens: before.fixedTokens, messages: next });
        return { tokens: known + rest, estimatedTokens: knownEstimated };
      }
      // A total that does not fit — fewer tokens than the parts it already
      // knows, or more with nothing new to put them on — is not taken apart:
      // the fixed parts are counted again below.
    }

    // Other fixed parts, or the first request: what the ledger knows of the
    // history stays counted, the new messages are estimated, and the fixed
    // parts are what is left of the total.
    const freshEstimate = fresh.reduce((sum, item) => sum + item.estimate, 0);
    const fixedTokens = total - known - freshEstimate;
    if (fixedTokens < 0) {
      // Even the estimate does not fit; start over rather than guess.
      chats.delete(chatKey);
      return null;
    }
    for (const item of fresh) next.set(item.key, { tokens: item.estimate, estimated: true });
    keep(chatKey, { fixedKey, fixedTokens, messages: next });
    return { tokens: known + freshEstimate, estimatedTokens: knownEstimated + freshEstimate };
  }

  /**
   * Notes how many characters a reported token stood for in this chat.
   *
   * @param {string|null|undefined} chatKey
   * @param {number} chars
   * @param {number} promptTokens
   */
  function observe(chatKey, chars, promptTokens) {
    const c = Number(chars);
    const t = Number(promptTokens);
    if (!chatKey || !(c > 0) || !(t > 0)) return;
    ratios.delete(chatKey);
    ratios.set(chatKey, c / t);
    while (ratios.size > maxChats) ratios.delete(ratios.keys().next().value);
  }

  /**
   * The characters a token stood for in this chat's last reported request,
   * or `null` before the first.
   *
   * @param {string|null|undefined} chatKey
   */
  function charsPerToken(chatKey) {
    return chatKey ? ratios.get(chatKey) ?? null : null;
  }

  /** @param {string} chatKey */
  function forget(chatKey) {
    chats.delete(chatKey);
    ratios.delete(chatKey);
  }

  return { record, observe, charsPerToken, forget };
}

module.exports = {
  MAX_LEDGER_CHATS,
  contentKey,
  messageKey,
  ledgerMessages,
  createContextLedger,
};
