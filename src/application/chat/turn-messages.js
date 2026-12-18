/**
 * What a turn leaves in its chat (#981): the answer as it grows from the
 * engine's events, and as it stands once the run is settled. The rules are
 * the ones the renderer applied until #981 (`onChatDelta`, `onChatToolLine`,
 * `settleRunMessages` in `ChatStream.js`), without what only the screen needs
 * — phases, pending lines, the thinking clock.
 *
 * The messages are in the form the history stores; main's store normalises
 * each trace entry and marks a message still `streaming` as cut off (#979).
 */

/**
 * @typedef {{ type?: string, payload?: any }} EngineEvent
 * @typedef {Object} TurnAnswer
 * @property {'assistant'} role
 * @property {string} content
 * @property {Array<string|Record<string, unknown>>} toolTrace
 * @property {string} reasoningText
 * @property {boolean} streaming
 * @property {boolean} [toolRunning]  a step has started and not finished yet
 * @property {boolean} [isError]
 * @property {number} [durationMs]  how long the turn took, on its last message (#1254)
 * @property {true} [stopped]  the turn was stopped or cancelled before it answered (#1254)
 *
 * @typedef {Record<string, unknown> & { role: string, content?: unknown }} ChatMessage
 */

/** The event types of `CHAT_ENGINE_EVENTS`, named here so the module needs no engine. */
const EVENT = Object.freeze({ DELTA: 'delta', PROGRESS: 'progress', TOOL_LINE: 'tool-line' });

/**
 * The text a step carries from before it (#1488), or ''. Only the first step
 * after some text has one; it opens a group of steps in the chat.
 *
 * @param {unknown} entry
 * @returns {string}
 */
function leadOf(entry) {
  if (!entry || typeof entry !== 'object') return '';
  const lead = /** @type {Record<string, unknown>} */ (entry).lead;
  return typeof lead === 'string' && lead.trim() ? lead : '';
}

/**
 * `entry` with the lead `lead`, unless it has one of its own. A step stored
 * as its bare line becomes an object for it.
 *
 * @param {string|Record<string, unknown>} entry
 * @param {string} lead
 * @returns {string|Record<string, unknown>}
 */
function withLead(entry, lead) {
  if (!lead || leadOf(entry)) return entry;
  if (typeof entry === 'string') return { line: entry, lead };
  return entry && typeof entry === 'object' ? { ...entry, lead } : entry;
}

/**
 * The engine's steps with the leads the answer gathered on the way (#1488):
 * where the engine's step has none — a round whose message text differed
 * from what it streamed — the streamed text stays, as the screen showed it.
 *
 * @param {Array<string|Record<string, unknown>>} steps
 * @param {Array<string|Record<string, unknown>>} streamed
 */
function keepLeads(steps, streamed) {
  return steps.map((entry, index) => withLead(entry, leadOf(streamed[index])));
}

/** @returns {TurnAnswer} */
function createTurnAnswer() {
  return { role: 'assistant', content: '', toolTrace: [], reasoningText: '', streaming: true };
}

/**
 * A step's line as the history keeps it: the display line and what the store
 * normalises — tool, skill, category, audit, changes, what the sandbox
 * refused. Arguments never come along.
 *
 * @param {Record<string, unknown>} payload
 */
function traceEntryOf(payload) {
  const { phase: _phase, callIndex: _callIndex, chatId: _chatId, runId: _runId, args: _args, ...entry } = payload;
  return entry;
}

/**
 * Which trace row each call of the running round has, per answer (#1476).
 * Kept beside the answer, never in it: the answer is saved.
 *
 * @type {WeakMap<object, Map<number, number>>}
 */
const callRows = new WeakMap();

/**
 * Applies one engine event to the growing answer. Returns true when a step
 * has just finished — the moment the renderer saved the turn so far (#979).
 *
 * @param {TurnAnswer} answer
 * @param {EngineEvent} event
 * @returns {boolean}
 */
function applyTurnEvent(answer, event) {
  if (!answer.streaming || !event || typeof event.type !== 'string') return false;
  const payload = event.payload && typeof event.payload === 'object' ? event.payload : {};
  if (event.type === EVENT.DELTA) {
    answer.content += typeof payload.text === 'string' ? payload.text : '';
    return false;
  }
  if (event.type === EVENT.PROGRESS) {
    if (payload.type === 'reasoning' && typeof payload.text === 'string') answer.reasoningText += payload.text;
    return false;
  }
  if (event.type !== EVENT.TOOL_LINE || typeof payload.line !== 'string' || !payload.line) return false;
  const phase = payload.phase || 'start';
  const callIndex = Number.isInteger(payload.callIndex) ? payload.callIndex : null;
  if (phase === 'start') {
    // The text so far belongs before this step (#1488): it leaves the answer
    // and goes with the step, and what the model writes after it is new text.
    const lead = answer.content;
    answer.content = '';
    answer.toolTrace.push(withLead(traceEntryOf(payload), lead.trim() ? lead : ''));
    answer.toolRunning = true;
    if (callIndex !== null) {
      if (!callRows.has(answer)) callRows.set(answer, new Map());
      callRows.get(answer)?.set(callIndex, answer.toolTrace.length - 1);
    }
    return false;
  }
  if (phase === 'done') {
    const entry = traceEntryOf(payload);
    // The row of its call: the delegated tasks of a round end together,
    // after all of them started (#1476). It keeps the text before it (#1488).
    const row = callIndex === null ? undefined : callRows.get(answer)?.get(callIndex);
    const at = row !== undefined && row < answer.toolTrace.length ? row : answer.toolTrace.length - 1;
    if (at >= 0) answer.toolTrace[at] = withLead(entry, leadOf(answer.toolTrace[at]));
    else answer.toolTrace.push(entry);
    delete answer.toolRunning;
    return true;
  }
  return false;
}

/**
 * The answer as it may be written while the run goes on (#979): the step
 * still running has no result yet; written down, it would come back after a
 * crash looking finished.
 *
 * @param {TurnAnswer} answer
 * @returns {TurnAnswer}
 */
function answerForCheckpoint(answer) {
  if (!answer.streaming || !answer.toolRunning) return { ...answer, toolTrace: [...answer.toolTrace] };
  // Its text before it is not left out with it (#1488): it is the answer's
  // text again, as it was until the step started.
  const lead = leadOf(answer.toolTrace[answer.toolTrace.length - 1]);
  const content = [lead, answer.content].filter((text) => text).join('\n\n');
  return { ...answer, content, toolTrace: answer.toolTrace.slice(0, -1) };
}

/** @param {TurnAnswer} answer */
function finish(answer) {
  answer.streaming = false;
  delete answer.toolRunning;
}

/**
 * The messages a settled turn leaves behind, after `history` (everything up to
 * and including the question).
 *
 * - Stopped by the user: the answer as far as it had come when the stop was
 *   pressed, the step that was running included — what the screen showed.
 * - Cancelled otherwise: the engine's text and steps, if it has them.
 * - Failed: the steps done until then and a text cut off mid-way stay (#527,
 *   #538), and the error follows as a message of its own.
 * - Answered: the engine's text and steps.
 *
 * The turn's last message — the answer, or the error below it — carries how
 * long the turn took (#1254); a stopped or cancelled answer says so.
 *
 * @param {ChatMessage[]} history
 * @param {TurnAnswer} answer
 * @param {any} result  the engine's result
 * Every message the turn adds carries when it was written (#1576): `settledAt`,
 * the moment the run ended.
 *
 * @param {{ describeError: (error: unknown) => string, stopped?: boolean, durationMs?: number, settledAt?: number }} options
 * @returns {ChatMessage[]}
 */
function settleTurn(history, answer, result, { describeError, stopped = false, durationMs, settledAt }) {
  const settled = settleMessages(history, answer, result, { describeError, stopped });
  if (Number.isFinite(settledAt) && /** @type {number} */ (settledAt) > 0) {
    for (const message of settled.slice(history.length)) message.at = settledAt;
  }
  const last = settled[settled.length - 1];
  if (last === answer && (stopped || result?.cancelled)) answer.stopped = true;
  if (settled.length > history.length && Number.isFinite(durationMs) && /** @type {number} */ (durationMs) >= 0) {
    last.durationMs = Math.round(/** @type {number} */ (durationMs));
  }
  return settled;
}

/**
 * @param {ChatMessage[]} history
 * @param {TurnAnswer} answer
 * @param {any} result
 * @param {{ describeError: (error: unknown) => string, stopped: boolean }} options
 * @returns {ChatMessage[]}
 */
function settleMessages(history, answer, result, { describeError, stopped }) {
  const trace = (/** @type {unknown} */ list) => (Array.isArray(list)
    ? keepLeads(list.map((entry) => (entry && typeof entry === 'object' ? traceEntryOf(/** @type {Record<string, unknown>} */ (entry)) : entry)), answer.toolTrace)
    : answer.toolTrace);
  if (stopped) {
    finish(answer);
    return [...history, answer];
  }
  if (result?.cancelled) {
    finish(answer);
    if (typeof result.content === 'string' && result.content.length > 0) answer.content = result.content;
    if (Array.isArray(result.toolTrace)) answer.toolTrace = trace(result.toolTrace);
    return [...history, answer];
  }
  if (result?.error) {
    const errorMessage = { role: 'assistant', content: describeError(result.error), isError: true };
    const ranTools = Array.isArray(result.toolTrace) && result.toolTrace.length > 0;
    const keepsPartial = result.partial === true && !!answer.content;
    if (!ranTools && !keepsPartial) return [...history, errorMessage];
    finish(answer);
    if (ranTools) answer.toolTrace = trace(result.toolTrace);
    return [...history, answer, errorMessage];
  }
  finish(answer);
  answer.content = typeof result?.content === 'string' ? result.content : '';
  answer.toolTrace = trace(result?.toolTrace);
  return [...history, answer];
}

module.exports = { createTurnAnswer, applyTurnEvent, answerForCheckpoint, settleTurn, traceEntryOf, leadOf };
