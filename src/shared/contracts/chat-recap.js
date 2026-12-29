'use strict';

/**
 * Where a chat stopped (#1680): what the list of workspaces shows of it
 * without opening its file. Two texts, both kept in the chat's index entry:
 *
 * - `lastQuestion`  the user's own last question, cut short. Worked out from
 *                   the messages at every save. An entry from before #1680 has
 *                   none; `''` means there is none to show — a chat that
 *                   starts with an image alone, say.
 * - `recap`         one sentence by the chat's model about what happened last.
 *                   It is written after a run and goes with the next question,
 *                   so it never describes an older turn than the last one.
 *
 * Both are plain text. The sentence can carry words from files and web pages
 * the model read, so it is cleaned here and must be shown as text, never as
 * Markdown or a link.
 */

const { MESSAGE_ORIGIN_KINDS } = require('./remote/message-origin');

/** The longest question kept; the list shows a line of it, the preview a few. */
const LAST_QUESTION_MAX_CHARS = 240;

/** The longest sentence kept. The model is asked for about twelve words. */
const CHAT_RECAP_MAX_CHARS = 160;

/** Control characters, and the ones that turn the direction of the text around them. */
const INVISIBLE_RE = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]+/g;

/**
 * One line of plain text, cut by characters so that no emoji is split.
 *
 * @param {unknown} raw
 * @param {number} max
 * @returns {string}
 */
function plainLine(raw, max) {
  if (typeof raw !== 'string') return '';
  // Far more than is kept: a question can carry a whole pasted file.
  const text = raw.slice(0, max * 8).replace(INVISIBLE_RE, ' ').replace(/\s+/g, ' ').trim();
  const chars = Array.from(text);
  if (chars.length <= max) return text;
  return `${chars.slice(0, max - 1).join('').trimEnd()}…`;
}

/**
 * The user's last question as the index keeps it. A message Snotra wrote
 * itself — the one that hands a background task's answer on (#1475) — is
 * nobody's question.
 *
 * @param {unknown} messages
 * @returns {string}  `''` when there is none with text
 */
function lastQuestionOf(messages) {
  const list = Array.isArray(messages) ? messages : [];
  for (let i = list.length - 1; i >= 0; i -= 1) {
    const message = list[i];
    if (message?.role !== 'user' || message.origin?.kind === MESSAGE_ORIGIN_KINDS.TASK) continue;
    return normalizeLastQuestion(message.content);
  }
  return '';
}

/**
 * A question as the index keeps it, or reads it back.
 *
 * @param {unknown} raw
 * @returns {string}
 */
function normalizeLastQuestion(raw) {
  return plainLine(raw, LAST_QUESTION_MAX_CHARS);
}

/**
 * The sentence as the model wrote it, made fit to keep: its first line with
 * text, without the marks of a list, a heading, emphasis, code or a link, and
 * without quotation marks around it. `''` when nothing is left.
 *
 * @param {unknown} raw
 * @returns {string}
 */
function sanitizeChatRecap(raw) {
  if (typeof raw !== 'string') return '';
  let text = raw.split('\n').find((line) => line.trim()) || '';
  // Again until none is left: one taken out can put the next one together.
  for (let before = null; before !== text;) {
    before = text;
    text = text.replace(/<\/?[a-z][^>]*>/gi, '');
  }
  text = text
    .replace(/^\s*(?:[-*+•]|#{1,6}|>|\d+[.)])\s+/, '')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\*\*|__|`/g, '')
    .trim()
    .replace(/^["«»„“”]+([^"«»„“”]*)["«»„“”]+$/, '$1');
  return plainLine(text, CHAT_RECAP_MAX_CHARS);
}

/**
 * Whether both histories end with the same question: then a sentence written
 * about one still describes the other. A renamed chat, a changed model or a
 * background task that finished leave it standing.
 *
 * @param {unknown} before
 * @param {unknown} after
 * @returns {boolean}
 */
function sameQuestionsAsked(before, after) {
  const asked = (/** @type {unknown} */ messages) => (Array.isArray(messages) ? messages : []).filter((m) => m?.role === 'user').length;
  return asked(before) === asked(after) && lastQuestionOf(before) === lastQuestionOf(after);
}

module.exports = {
  LAST_QUESTION_MAX_CHARS,
  CHAT_RECAP_MAX_CHARS,
  lastQuestionOf,
  normalizeLastQuestion,
  sanitizeChatRecap,
  sameQuestionsAsked,
};
