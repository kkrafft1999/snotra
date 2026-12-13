/**
 * A task the model handed to a sub-agent (#264).
 *
 * The model calls `delegate_task` with a self-contained prompt and a short
 * title. The chat engine runs a second loop — on the model set for tasks, or
 * the chat's own (#1477) — with the same
 * tools and the same permission mode, but with a history of its own: only the
 * sub-agent's closing text comes back as the tool result, so that broad tool
 * output stays out of the chat's context.
 *
 * What the user sees of it travels on the tool row as `task` — status, the
 * steps the sub-agent took, its result, its cost — and is kept with the
 * stored history like the other fields of a row. Nothing here decides what
 * the sub-agent may do: that stays with the policy of the chat.
 */
'use strict';

const { normalizeSessionCost } = require('./cost');

const DELEGATE_TASK_TOOL = 'delegate_task';

/**
 * Where a task stands. `stopped` is the user's stop on the card; `queued` is a
 * task of a round that waits for one of the parallel slots (#1476).
 */
const DELEGATED_TASK_STATUS = Object.freeze({
  QUEUED: 'queued',
  RUNNING: 'running',
  DONE: 'done',
  STOPPED: 'stopped',
  FAILED: 'failed',
});

const DELEGATED_TASK_LIMITS = Object.freeze({
  /** The title as the card shows it. */
  TITLE_CHARS: 120,
  /** The prompt the model hands over; longer is refused, not cut. */
  PROMPT_CHARS: 20000,
  /** What of the sub-agent's answer goes back to the model. */
  RESULT_CHARS: 8000,
  /** Steps kept on the card and in the history; the count stays exact. */
  STEPS: 60,
  /** Characters of one step line. */
  STEP_CHARS: 240,
  /** Characters of an error message. */
  ERROR_CHARS: 500,
  /** Characters of the id. */
  ID_CHARS: 64,
  /** Characters of the model's name. */
  MODEL_CHARS: 120,
  /** Tasks of one round that run at the same time; the next one waits (#1476). */
  PARALLEL: 3,
  /** The highest number a task of a round is shown with. */
  NUMBER_MAX: 99,
});

/** @type {Set<unknown>} */
const STATUS_VALUES = new Set(Object.values(DELEGATED_TASK_STATUS));

/**
 * @typedef {(typeof DELEGATED_TASK_STATUS)[keyof typeof DELEGATED_TASK_STATUS]} DelegatedTaskStatus
 *
 * @typedef {Object} DelegatedTaskStep
 * @property {string} line   the sub-agent's tool line, as the chat would show it
 * @property {string} [tool] the tool's name, for the icon
 *
 * @typedef {Object} DelegatedTask
 * @property {string} id
 * @property {string} title
 * @property {DelegatedTaskStatus} status
 * @property {DelegatedTaskStep[]} steps   at most `STEPS`, the latest ones
 * @property {number} stepCount            every step, also those not kept
 * @property {string} [model]              the model the task ran on (#1477)
 * @property {number} [number]             its place in a round of several tasks, from 1 (#1476)
 * @property {true} [awaiting]             a card below waits for the user's answer (#1476)
 * @property {true} [background]           runs in the background: the turn did not wait for it (#1475)
 * @property {string} [current]            the step running right now
 * @property {number} [startedAt]          epoch ms
 * @property {number} [durationMs]         once it ended
 * @property {string} [result]             the sub-agent's closing text
 * @property {string} [error]              why it failed
 * @property {import('./cost').SessionCost} [cost]
 */

/**
 * @param {unknown} value
 * @param {number} max
 * @returns {string}
 */
function cleanText(value, max) {
  if (typeof value !== 'string') return '';
  const text = value.trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/**
 * @param {unknown} value
 * @returns {number | undefined}
 */
function nonNegative(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.round(value) : undefined;
}

/**
 * A task from an untrusted source — the renderer's store, a stored chat —
 * in its checked form, or null when it is not one.
 *
 * @param {unknown} value
 * @returns {DelegatedTask | null}
 */
function normalizeDelegatedTask(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const raw = /** @type {Record<string, unknown>} */ (value);
  const id = cleanText(raw.id, DELEGATED_TASK_LIMITS.ID_CHARS);
  const title = cleanText(raw.title, DELEGATED_TASK_LIMITS.TITLE_CHARS);
  if (!id || !title || !STATUS_VALUES.has(raw.status)) return null;
  const steps = (Array.isArray(raw.steps) ? raw.steps : [])
    .map((step) => {
      if (!step || typeof step !== 'object') return null;
      const line = cleanText(/** @type {any} */ (step).line, DELEGATED_TASK_LIMITS.STEP_CHARS);
      if (!line) return null;
      const tool = cleanText(/** @type {any} */ (step).tool, 120);
      return tool ? { line, tool } : { line };
    })
    .filter(Boolean)
    .slice(-DELEGATED_TASK_LIMITS.STEPS);
  /** @type {DelegatedTask} */
  const task = {
    id,
    title,
    status: /** @type {DelegatedTaskStatus} */ (raw.status),
    steps: /** @type {DelegatedTaskStep[]} */ (steps),
    stepCount: Math.max(nonNegative(raw.stepCount) ?? 0, steps.length),
  };
  const model = cleanText(raw.model, DELEGATED_TASK_LIMITS.MODEL_CHARS);
  if (model) task.model = model;
  const number = raw.number;
  if (Number.isInteger(number) && /** @type {number} */ (number) >= 1 && /** @type {number} */ (number) <= DELEGATED_TASK_LIMITS.NUMBER_MAX) {
    task.number = /** @type {number} */ (number);
  }
  if (raw.awaiting === true && task.status === DELEGATED_TASK_STATUS.RUNNING) task.awaiting = true;
  if (raw.background === true) task.background = true;
  const current = cleanText(raw.current, DELEGATED_TASK_LIMITS.STEP_CHARS);
  if (current && task.status === DELEGATED_TASK_STATUS.RUNNING) task.current = current;
  const startedAt = nonNegative(raw.startedAt);
  if (startedAt !== undefined) task.startedAt = startedAt;
  const durationMs = nonNegative(raw.durationMs);
  const ended = task.status !== DELEGATED_TASK_STATUS.RUNNING && task.status !== DELEGATED_TASK_STATUS.QUEUED;
  if (durationMs !== undefined && ended) task.durationMs = durationMs;
  const result = cleanText(raw.result, DELEGATED_TASK_LIMITS.RESULT_CHARS);
  if (result) task.result = result;
  const error = cleanText(raw.error, DELEGATED_TASK_LIMITS.ERROR_CHARS);
  if (error) task.error = error;
  const cost = normalizeSessionCost(raw.cost);
  if (cost) task.cost = cost;
  return task;
}

module.exports = {
  DELEGATE_TASK_TOOL,
  DELEGATED_TASK_LIMITS,
  DELEGATED_TASK_STATUS,
  normalizeDelegatedTask,
};
