'use strict';

/**
 * What a run is told about the background tasks of its chat (#1525).
 *
 * A background task (#1475) is a second loop of this engine in the *same*
 * folder as the run that started it. Without this block a run hears of such a
 * task exactly twice: when it starts it, and when the task's answer arrives as
 * a turn of its own. In between it may look at the folder, find files it never
 * wrote, and take them for the work of another chat, another agent or the
 * user — which is what happened on 2026-12-13, when a run asked the user
 * whether somebody else was editing the files its own sub-agent had just
 * written.
 *
 * Deliberately *not* part of the environment block (`environment-prompt.js`):
 * that one is held stable for a whole day so the providers' prompt caching
 * does not break on every message. This one changes when a task starts or
 * ends — which is exactly when the run has to hear about it, and rare enough
 * that the broken cache is worth the hundred tokens.
 *
 * A pure function over the tasks the engine knows: the application layer stays
 * free of runtime, and the block stays testable.
 */

/** Tasks named one by one; beyond that the block says how many there are. */
const NAMED_TASKS = 5;

/** A title comes from the model, so it is cut like every other borrowed text. */
const TITLE_CHARS = 120;

/**
 * @typedef {Object} RunningBackgroundTask
 * @property {string} title
 * @property {number} [number]  its number in the chat, as the card shows it
 */

/**
 * @param {unknown} value
 * @returns {string}
 */
function cleanTitle(value) {
  if (typeof value !== 'string') return '';
  const text = value.replace(/\s+/g, ' ').trim();
  if (!text) return '';
  return text.length > TITLE_CHARS ? `${text.slice(0, TITLE_CHARS - 1)}…` : text;
}

/**
 * The block for the tasks running right now, or '' when none are.
 *
 * @param {unknown} tasks  the running tasks of this chat
 * @returns {string}
 */
function buildBackgroundTasksSystemPrompt(tasks) {
  const rows = (Array.isArray(tasks) ? tasks : [])
    .map((task) => {
      const title = cleanTitle(/** @type {any} */ (task)?.title);
      if (!title) return null;
      const number = /** @type {any} */ (task)?.number;
      return { title, number: Number.isInteger(number) && number >= 1 ? number : 0 };
    })
    .filter((row) => row !== null);
  if (rows.length === 0) return '';
  const named = rows.slice(0, NAMED_TASKS);
  const lines = named.map((row) => `- ${row.number ? `Task ${row.number}: ` : ''}“${row.title}”`);
  if (rows.length > named.length) lines.push(`- …and ${rows.length - named.length} more`);
  const opening = rows.length === 1
    ? 'One task you started earlier is still running in the background, in this same folder:'
    : `${rows.length} tasks you started earlier are still running in the background, in this same folder:`;
  return [
    'Background tasks running right now',
    '',
    opening,
    ...lines,
    '',
    'They write in the folder while you work. Changes you come across and cannot place are '
      + 'most likely theirs — not another chat, not another agent, not the user. Do not undo them, '
      + 'and do not ask the user who made them: each task reports what it changed when it ends, '
      + 'and its answer reaches you as a message of its own.',
  ].join('\n');
}

module.exports = { buildBackgroundTasksSystemPrompt, NAMED_TASKS };
