'use strict';

/**
 * The condensed beginning of a chat (#1621).
 *
 * Once a chat's history no longer fits its budget, the oldest messages are not
 * simply left out of the request any more: the chat's model condenses them
 * into a summary, and the summary goes out in their place. It is kept with the
 * chat, so the next turn reuses it, and it is extended when more messages fall
 * out later — nothing is summarised twice.
 *
 * - `summary`      what the model wrote, Markdown, in the chat's language
 * - `through`      how many of the chat's messages it stands for, counted from
 *                  the first: messages `0 … through - 1`
 * - `fingerprint`  what those messages were, so that a summary of a chat that
 *                  changed since is not taken for the chat as it is now
 * - `at`           when it was written, ISO 8601
 */

/** The longest summary a chat keeps; what the model is asked for is shorter. */
const CHAT_COMPACTION_SUMMARY_MAX_CHARS = 40_000;

/**
 * @typedef {Object} ChatCompaction
 * @property {string} summary
 * @property {number} through
 * @property {string} fingerprint
 * @property {string} at
 */

/**
 * A compaction as it is stored and shown, or null for anything that is not one.
 *
 * @param {unknown} raw
 * @returns {ChatCompaction|null}
 */
function normalizeChatCompaction(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const value = /** @type {Record<string, unknown>} */ (raw);
  const summary = typeof value.summary === 'string' ? value.summary.trim() : '';
  if (!summary) return null;
  const through = Number(value.through);
  if (!Number.isInteger(through) || through < 1) return null;
  const fingerprint = typeof value.fingerprint === 'string' ? value.fingerprint : '';
  if (!fingerprint) return null;
  const at = typeof value.at === 'string' && !Number.isNaN(Date.parse(value.at)) ? value.at : new Date(0).toISOString();
  return {
    summary: summary.slice(0, CHAT_COMPACTION_SUMMARY_MAX_CHARS),
    through,
    fingerprint,
    at,
  };
}

module.exports = {
  CHAT_COMPACTION_SUMMARY_MAX_CHARS,
  normalizeChatCompaction,
};
