const { isDerivedChatTitle } = require('../../shared/contracts/chat');
const { CHAT_PROGRESS_TYPES } = require('../../shared/contracts/enums');
const { createMessage } = require('../../shared/contracts/message');
const { MESSAGE_ORIGIN_KINDS, messageOriginKind, normalizeMessageOrigin } = require('../../shared/contracts/remote/message-origin');
const { classifiedTaskKindId, isTaskKindId, wantsModelTaskKind } = require('../../shared/contracts/task-kind');
const { estimateTaskKind } = require('./task-kind-estimate');
const { contentWithSteps } = require('./history-steps');
const { createTurnAnswer, applyTurnEvent, answerForCheckpoint, settleTurn } = require('./turn-messages');

/**
 * The conversation around a turn (#981). The engine runs one turn; the chat it
 * belongs to is kept here, through the chat-history port, so that no front end
 * has to repeat it: the question and the answer appended and saved — after
 * every finished step as well (#979) —, the turn's cost added to the chat's
 * sum (#949), the chat named after its first answer and given its kind of
 * task (#1281), and after every answer a sentence about where it stopped (#1680).
 *
 * @typedef {import('../ports/chat-history-port').ChatHistoryPort} ChatHistoryPort
 * @typedef {import('../ports/chat-history-port').StoredChatMessage} StoredChatMessage
 * @typedef {import('../ports/chat-history-port').StoredChat} StoredChat
 * @typedef {import('../../shared/contracts/cost').SessionCost} SessionCost
 * @typedef {import('../../shared/contracts/task-kind').TaskKind} TaskKind
 * @typedef {Pick<ReturnType<typeof import('./chat-engine').createChatEngine>, 'send' | 'generateTitle' | 'classifyTaskKind' | 'abort'>
 *   & { describeLastTurn?: ReturnType<typeof import('./chat-engine').createChatEngine>['describeLastTurn'],
 *     stopTask?: (sessionId: string|number, taskId: string) => boolean, stopBackgroundTasks?: (sessionId: string|number) => void }} ConversationEngine
 * @typedef {import('./turn-messages').EngineEvent} EngineEvent
 * @typedef {import('./turn-messages').ChatMessage} ChatMessage
 *
 * @typedef {Object} TurnInput
 * @property {string|number} sessionId  the front end's window or connection
 * @property {string} chatId
 * @property {{ content?: unknown, attachments?: unknown[], origin?: unknown }} message  the new question; attachments with their data,
 *   and where it came from when a remote front end asked (#1197)
 * @property {string|null} [workspaceRoot]
 * @property {string|null} [selectedPath]
 * @property {boolean} [selectedIsDirectory]
 * @property {(event: EngineEvent) => void} [onEvent]
 * @property {boolean} [waitForPrevious]  waits for a turn still going in the chat instead of stopping it (#1475)
 *
 * @typedef {Object} RunningTurn
 * @property {boolean} stopped    the user stopped it: it settles as far as it had come
 * @property {boolean} abandoned  its front end went away (#979): nothing more is written
 * @property {number} startedAt   when the question arrived, by the service's clock (#1254)
 */

/**
 * The first question and the first answer of a chat, when the chat has both —
 * what a title is made from.
 *
 * @param {StoredChatMessage[]} messages
 * @returns {{ firstUser: StoredChatMessage, firstAnswer: StoredChatMessage } | null}
 */
function titleSource(messages) {
  const said = (Array.isArray(messages) ? messages : []).filter((m) => m && !m.isError);
  const firstUser = said.find((m) => m.role === 'user');
  const firstAnswer = said.find((m) => m.role === 'assistant');
  return firstUser && firstAnswer ? { firstUser, firstAnswer } : null;
}

/**
 * The summary a `done` compaction event carries (#1621), or null.
 *
 * @param {EngineEvent} event
 */
function compactionOf(event) {
  const payload = /** @type {any} */ (event)?.payload;
  if (event?.type !== 'progress' || payload?.type !== CHAT_PROGRESS_TYPES.HISTORY_COMPACTION) return null;
  return payload.state === 'done' && payload.compaction && typeof payload.compaction === 'object' ? payload.compaction : null;
}

/**
 * A progress event for the front end that names its own type.
 *
 * @param {string} type
 * @param {Record<string, unknown>} fields
 * @returns {EngineEvent}
 */
function progressEvent(type, fields) {
  return { type: 'progress', payload: { type, ...fields } };
}

/**
 * @param {object} deps
 * @param {ConversationEngine} deps.engine
 * @param {ChatHistoryPort} deps.history
 * @param {(error: unknown) => string} [deps.describeError]  an engine error as the chat shows it, in the interface's language
 * @param {() => number} [deps.now]  the clock a turn's duration is taken with (#1254)
 */
function createConversationService({ engine, history, describeError = (error) => String(error ?? ''), now = () => Date.now() }) {
  if (!engine || !history) throw new Error('createConversationService requires an engine and a chat-history port.');

  /** @type {Set<Promise<void>>} names still being made */
  const background = new Set();
  /**
   * Chats whose model was asked for a kind of task in this run of the app
   * (#1281): once each. A model that gives no valid id would otherwise cost
   * a round on every turn; after a restart the chat is asked once more.
   *
   * @type {Set<string>}
   */
  const kindAsked = new Set();
  /**
   * Chats whose last save did not go through (#977): what they hold since, by
   * chat id. The next turn goes on from here rather than from the older copy
   * on disk, and its first save that goes through takes all of it along — as
   * when the renderer held the chat in memory.
   *
   * @type {Map<string, ChatMessage[]>}
   */
  const unsaved = new Map();
  /**
   * The latest turn of each chat, until it has saved for the last time: the
   * next turn in the same chat waits for it.
   *
   * @type {Map<string, { turn: RunningTurn, sessionId: string|number, finished: Promise<unknown>, done: boolean }>}
   */
  const lastTurn = new Map();
  /**
   * Requests for the sentence about where a chat stopped (#1680) that are
   * still out, by chat. A new turn takes its chat's back — the sentence would
   * be about the turn before — and any that a model on this computer works
   * on: such a model answers one request at a time, and the turn would wait.
   *
   * @type {Map<string, { controller: AbortController, runsLocally: boolean }>}
   */
  const recaps = new Map();
  /** @type {Map<string, RunningTurn>} the turns under way, by front end and chat */
  const running = new Map();
  /**
   * Tasks in the background that ended (#1475), by task id: their last state
   * goes into every save of their chat from now on, so that a turn that was
   * running meanwhile, and wrote its own copy of the chat, does not bring
   * the running task back.
   *
   * @type {Map<string, { chatId: string, task: Record<string, unknown> }>}
   */
  const taskPatches = new Map();

  /**
   * The chat's messages with every ended task in its last state.
   *
   * @param {string} chatId
   * @param {ChatMessage[]} messages
   * @returns {ChatMessage[]}
   */
  function withTaskPatches(chatId, messages) {
    const patches = [...taskPatches.values()].filter((patch) => patch.chatId === chatId);
    if (patches.length === 0) return messages;
    const byId = new Map(patches.map((patch) => [patch.task.id, patch.task]));
    return messages.map((message) => {
      const trace = /** @type {any} */ (message)?.toolTrace;
      if (!Array.isArray(trace) || !trace.some((step) => step && typeof step === 'object' && byId.has(step.task?.id))) return message;
      return {
        ...message,
        toolTrace: trace.map((step) => (step && typeof step === 'object' && byId.has(step.task?.id) ? { ...step, task: byId.get(step.task.id) } : step)),
      };
    });
  }
  /** @param {string|number} sessionId @param {string} chatId */
  const runKey = (sessionId, chatId) => `${sessionId}\u0000${chatId}`;

  /**
   * Adds the cost a run brought to the chat (#949) — a turn's, the name's or a
   * skill suggestion's (#1266). Undefined when there was none or it could not
   * be written: the reply then carries no sum, and the chat keeps the one it had.
   *
   * @param {string} chatId
   * @param {unknown} result
   * @returns {Promise<SessionCost|null|undefined>}
   */
  async function addTurnCost(chatId, result) {
    const turnCost = result && typeof result === 'object' && 'cost' in result ? result.cost : null;
    if (!turnCost || typeof chatId !== 'string' || !chatId) return undefined;
    try {
      return await history.addCost(chatId, turnCost);
    } catch (error) {
      // The turn stands without its sum; the error goes to main's log.
      console.error('[conversation] the turn\'s cost was not added:', error);
      return undefined;
    }
  }

  /**
   * Keeps the names of what a run used in the chat's entry (#1686). The turn
   * stands without them: the workspace then only learns less about itself.
   *
   * @param {string} chatId
   * @param {unknown} use
   */
  async function addTurnUse(chatId, use) {
    if (!use || typeof chatId !== 'string' || !chatId || typeof history.addUse !== 'function') return;
    try {
      await history.addUse(chatId, /** @type {import('../../shared/contracts/chat-use').ChatUse} */ (use));
    } catch (error) {
      console.error('[conversation] what the turn used was not kept:', error);
    }
  }

  /**
   * A stored chat's messages as the model is sent them: role, text and the
   * images, read back from where the history keeps them (#94) — the images
   * of earlier turns go along as they did when the renderer held them. An
   * answer that ran steps carries a short note of them before its text
   * (#1496): without it, the next turn forgets what it did.
   *
   * @param {string} chatId
   * @param {ChatMessage[]} messages
   */
  async function messagesForModel(chatId, messages) {
    return Promise.all(messages.map(async (message) => {
      /** @type {{ role: string, content: unknown, attachments?: unknown[] }} */
      const out = { role: message.role, content: contentWithSteps(message) };
      const attachments = Array.isArray(message.attachments) ? message.attachments : [];
      if (attachments.length === 0) return out;
      out.attachments = await Promise.all(attachments.map(async (/** @type {any} */ attachment) => {
        if (!attachment || typeof attachment !== 'object' || attachment.dataBase64 || !attachment.file) return attachment;
        const read = await history.readAttachment(chatId, attachment.file);
        return read?.ok ? { ...attachment, mediaType: read.mediaType || attachment.mediaType, dataBase64: read.dataBase64 } : attachment;
      }));
      return out;
    }));
  }

  /**
   * Runs a turn in a stored chat (#981): the chat is loaded, the question
   * appended and saved, the turn run on the stored history, saved after each
   * finished step while it runs (#979), and saved once more when it settles,
   * with its cost. The front end sends only the question and the chat id.
   *
   * Events go to `onEvent` as the engine sends them, plus `chat-saved` after
   * every save (whether it went through, #977) and `chat-named` when the chat
   * got its name or its kind of task (#1281).
   *
   * @param {TurnInput} input
   */
  async function runTurn(input) {
    const { sessionId, chatId } = input;
    // The clock starts when the question arrives (#1254): waiting for the
    // turn before it to stop is part of what the user waits for.
    /** @type {RunningTurn} */
    const turn = { stopped: false, abandoned: false, startedAt: now() };
    const key = runKey(sessionId, chatId);
    // Known from the first moment: a stop pressed while the chat is still
    // being loaded must not be lost.
    running.set(key, turn);
    for (const [id, recap] of recaps) {
      if (id === chatId || recap.runsLocally) recap.controller.abort();
    }
    const previous = lastTurn.get(chatId);
    /** @type {() => void} */
    let finish = () => {};
    const finished = new Promise((resolve) => { finish = () => resolve(undefined); });
    const mine = { turn, sessionId, finished, done: false };
    lastTurn.set(chatId, mine);
    try {
      if (previous) {
        // A new turn in the same chat replaces one still going, as the engine
        // does: it is stopped and saved first, and this one goes on from what
        // it left — not from an older copy on disk. A turn that hands on a
        // task's answer (#1475) waits for it instead.
        if (!previous.done && input.waitForPrevious !== true) {
          previous.turn.stopped = true;
          engine.abort(previous.sessionId, chatId);
        }
        await previous.finished;
      }
      return await runOneTurn(input, turn, key, mine);
    } finally {
      mine.done = true;
      finish();
      if (lastTurn.get(chatId) === mine) lastTurn.delete(chatId);
    }
  }

  /**
   * @param {TurnInput} input
   * @param {RunningTurn} turn
   * @param {string} key
   * @param {{ turn: RunningTurn, done: boolean }} mine  its entry in `lastTurn`
   */
  async function runOneTurn({ sessionId, chatId, message, workspaceRoot = null, selectedPath = null, selectedIsDirectory = false, onEvent = () => {} }, turn, key, mine) {
    const stored = await history.load(chatId);
    /** @type {ChatMessage} */
    const question = { role: 'user', content: typeof message?.content === 'string' ? message.content : '' };
    // When it arrived (#1576): `read_chats` places a message by it.
    question.at = turn.startedAt;
    if (Array.isArray(message?.attachments) && message.attachments.length > 0) question.attachments = message.attachments;
    const origin = normalizeMessageOrigin(message?.origin);
    if (origin) question.origin = origin;
    /** @type {ChatMessage[]} */
    const asked = [...(unsaved.get(chatId) || stored?.messages || []), question];
    const answer = createTurnAnswer();
    // A stored chat stays under its folder; a new one goes under the open one.
    const base = stored ? { id: chatId, workspaceRoot: stored.workspaceRoot ?? null } : { id: chatId };
    // The chat's condensed beginning (#1621): handed to the engine, which
    // reuses or extends it, and kept with the next save once it has changed.
    /** @type {unknown} */
    let compaction = stored?.compaction ?? null;
    let compactionChanged = false;

    /**
     * @param {ChatMessage[]} messages
     * @param {{ markActive?: boolean, tokenUsage?: unknown, contextBreakdown?: unknown }} [options]
     */
    const save = async (messages, options = {}) => {
      if (turn.abandoned) return;
      // What the front end's banner says (#977): `unreadable` when main skipped
      // the save rather than write over a file it could not read (#473),
      // `failed` when the write itself went wrong, nothing otherwise.
      /** @type {{ ok: boolean, problem: 'unreadable'|'failed'|null }} */
      let saved;
      try {
        messages = withTaskPatches(chatId, messages);
        const outcome = await history.save({
          ...base,
          messages,
          ...(options.tokenUsage ? { tokenUsage: options.tokenUsage } : {}),
          ...('contextBreakdown' in options ? { contextBreakdown: options.contextBreakdown } : {}),
          ...(compactionChanged ? { compaction } : {}),
        }, { markActive: options.markActive === true });
        saved = { ok: outcome?.ok === true, problem: outcome?.unreadable ? 'unreadable' : null };
      } catch (error) {
        console.error('[conversation] the chat was not saved:', error);
        saved = { ok: false, problem: 'failed' };
      }
      if (saved.problem) unsaved.set(chatId, messages);
      else if (saved.ok) unsaved.delete(chatId);
      onEvent(progressEvent(CHAT_PROGRESS_TYPES.CHAT_SAVED, saved));
    };

    // One write at a time; steps that finish meanwhile go with the next one.
    /** @type {Promise<void>} */
    let writing = Promise.resolve();
    let checkpointDue = false;
    const checkpoint = () => {
      if (checkpointDue) return;
      checkpointDue = true;
      writing = writing.then(async () => {
        checkpointDue = false;
        if (answer.streaming) await save([...asked, answerForCheckpoint(answer)]);
      });
    };

    /** @type {any} */
    let result;
    /** @type {import('./chat-engine').RunTarget|null} the model this turn went to (#1680) */
    let ranOn = null;
    /** @type {unknown} */
    let thrown = null;
    try {
      // The question is part of the chat from now on, and the chat the one
      // its folder opens with.
      await save([...asked, answerForCheckpoint(answer)], { markActive: true });
      // Stopped before the engine had the turn: it never starts. From here on
      // the engine knows the run at once, and a stop reaches it.
      result = turn.stopped || turn.abandoned ? { cancelled: true, content: '', toolTrace: [] } : await engine.send({
        sessionId,
        payload: {
          messages: await messagesForModel(chatId, asked),
          // A likely injection earlier in this chat (#1280): knowledge cards warn about it.
          injectionFlagged: asked.some((message) => Array.isArray(message?.toolTrace)
            && message.toolTrace.some((step) => step && typeof step === 'object' && step.injectionFlag)),
          workspaceRoot,
          selectedPath,
          selectedIsDirectory,
          chatId,
          // Not every way in may lead to a card that lifts a block of the workspace (#1684).
          askedBy: messageOriginKind(message?.origin),
          ...(compaction ? { compaction } : {}),
        },
        onTarget: (/** @type {import('./chat-engine').RunTarget} */ settled) => { ranOn = settled; },
        onEvent: (/** @type {EngineEvent} */ event) => {
          // A new summary is kept at once (#1621): written with the question,
          // it survives a turn that never ends.
          const compacted = compactionOf(event);
          if (compacted) {
            compaction = compacted;
            compactionChanged = true;
            writing = writing.then(() => save([...asked, answerForCheckpoint(answer)]));
          }
          // Once stopped, the answer stays as it was at the stop (the screen
          // takes nothing more either); the events still go out.
          if (!turn.stopped && applyTurnEvent(answer, event)) checkpoint();
          onEvent(event);
        },
      });
    } catch (error) {
      // A run that throws still leaves its turn in the chat, as the renderer
      // wrote it before #981: the steps so far and the error below them.
      thrown = error;
      result = { error: createMessage('chat.error.runLost') };
    } finally {
      if (running.get(key) === turn) running.delete(key);
    }
    // Wall-clock time until the run ended (#1254), approval waits included;
    // the saves after it are not part of the answer.
    const settledAt = now();
    const durationMs = Math.max(0, settledAt - turn.startedAt);
    await writing;
    const chatCost = await addTurnCost(chatId, result);
    await addTurnUse(chatId, result?.use);
    if (!turn.abandoned) {
      const settled = settleTurn(asked, answer, result, { describeError, stopped: turn.stopped, durationMs, settledAt });
      const usage = result && typeof result === 'object' ? ('contextUsage' in result && result.contextUsage) || result.usage : null;
      // The breakdown belongs to exactly this usage (#174, #1565): a turn that
      // brought a usage brings its breakdown or none, and one that brought no
      // usage leaves the stored pair as it was.
      await save(settled, usage
        ? { tokenUsage: usage, contextBreakdown: result?.contextBreakdown ?? null }
        : { tokenUsage: stored?.tokenUsage });
      // In the background: the name must not hold up the answer, and its
      // failure must not disturb the chat.
      const naming = nameChat(chatId).then(({ title, taskKind, chatCost: namedCost }) => {
        if (!title && !taskKind && !namedCost) return;
        onEvent(progressEvent(CHAT_PROGRESS_TYPES.CHAT_NAMED, {
          ...(title ? { title } : {}),
          ...(taskKind ? { taskKind } : {}),
          ...(namedCost ? { chatCost: namedCost } : {}),
        }));
      }, (error) => console.error('[conversation] the chat was not named:', error));
      // Where the chat stopped (#1680), after the name: one small request at
      // a time. Only for a turn that ran to its answer — a stopped or failed
      // one leaves the user's question standing in the list instead.
      const answered = !thrown && !turn.stopped && !result?.error && !result?.cancelled;
      const after = answered && ranOn
        ? naming.then(() => recapChat(chatId, settled, /** @type {import('./chat-engine').RunTarget} */ (ranOn), mine, onEvent))
          .catch((error) => console.error('[conversation] the chat got no sentence about where it stopped:', error))
        : naming;
      background.add(after);
      void after.finally(() => background.delete(after));
    }
    if (thrown) throw thrown;
    // The names stay in main (#1686): no front end is told them.
    const { use: _use, ...reply } = result;
    return { ...reply, durationMs, ...(chatCost === undefined ? {} : { chatCost }) };
  }

  /**
   * Asks for one sentence about where the chat stopped and keeps it with the
   * chat (#1680). It is nobody's turn: it holds nothing up, and when it fails
   * or takes too long, the list shows the last question. Booked on the chat
   * like the name, whatever came of it.
   *
   * @param {string} chatId
   * @param {ChatMessage[]} messages  the chat as the turn left it
   * @param {import('./chat-engine').RunTarget} ranOn
   * @param {{ turn: RunningTurn, done: boolean }} mine  the turn it is about
   * @param {(event: EngineEvent) => void} onEvent
   */
  async function recapChat(chatId, messages, ranOn, mine, onEvent) {
    if (typeof engine.describeLastTurn !== 'function') return;
    // A newer turn has begun while the chat was being named.
    const latest = lastTurn.get(chatId);
    if (latest && latest !== mine) return;
    // A model on this computer is at work for another chat: it goes first.
    if (ranOn.runsLocally && [...running.values()].some((turn) => turn !== mine.turn)) return;
    const last = messages.at(-1);
    const answer = last?.role === 'assistant' && !last.isError && typeof last.content === 'string' ? last.content : '';
    if (!answer.trim()) return;
    // A message that hands on a task's answer (#1475) is not the user's question.
    const question = messages.findLast((m) => m.role === 'user' && normalizeMessageOrigin(m.origin)?.kind !== MESSAGE_ORIGIN_KINDS.TASK);
    const request = { controller: new AbortController(), runsLocally: ranOn.runsLocally };
    recaps.set(chatId, request);
    try {
      const reply = await engine.describeLastTurn({ question: question?.content, answer, ranOn, signal: request.controller.signal });
      const chatCost = await addTurnCost(chatId, reply);
      // Not once a newer turn took it back; a turn that starts from here on
      // saves its question after this, and that save drops the sentence.
      const kept = 'recap' in reply && !request.controller.signal.aborted && await history.setRecap(chatId, reply.recap);
      if (kept || chatCost) onEvent(progressEvent(CHAT_PROGRESS_TYPES.CHAT_RECAP, chatCost ? { chatCost } : {}));
    } finally {
      if (recaps.get(chatId) === request) recaps.delete(chatId);
    }
  }

  /**
   * The user stopped the turn of a chat (or every turn of the front end): it
   * settles as far as it had come.
   *
   * @param {string|number} sessionId
   * @param {string|null} [chatId]  undefined: every turn of the front end; null: the one without a chat (#532)
   */
  function stop(sessionId, chatId) {
    for (const [key, turn] of running) {
      if (chatId === undefined ? key.startsWith(`${sessionId}\u0000`) : chatId !== null && key === runKey(sessionId, chatId)) turn.stopped = true;
    }
    engine.abort(sessionId, chatId);
  }

  /**
   * Stops the turn of a chat, whichever front end started it (#1194): a
   * phone stops a turn begun at the desktop as well as its own
   * (`docs/remote/remote-interface.md` §7.3). It settles as far as it had come.
   *
   * @param {string} chatId
   * @returns {boolean} whether a turn was under way
   */
  function stopChat(chatId) {
    const last = typeof chatId === 'string' && chatId ? lastTurn.get(chatId) : undefined;
    if (!last || last.done) return false;
    last.turn.stopped = true;
    engine.abort(last.sessionId, chatId);
    return true;
  }

  /**
   * The front end went away under its turns — a reload, a crash (#979). They
   * stop, and what was saved after their last finished step stays, marked as
   * cut off; nothing of them is written any more.
   *
   * @param {string|number} sessionId
   */
  function abandon(sessionId) {
    for (const [key, turn] of running) {
      if (key.startsWith(`${sessionId}\u0000`)) turn.abandoned = true;
    }
    engine.abort(sessionId);
    // Its tasks in the background go with it (#1475, decision 3).
    stopBackgroundTasks(sessionId);
  }

  /**
   * Lets the model name the chat once its first answer stands (#359). Runs
   * once per chat: afterwards the title is no longer the one derived from the
   * question. Older chats with a derived title are named on their next turn.
   *
   * The same round asks for the chat's kind of task (#1281). A chat that has a
   * title of its own but no kind — renamed early, or from before the kinds —
   * is asked for the kind alone; one whose kind is only Snotra's estimate is
   * asked again, since a model answer replaces it — but each chat only once
   * per run of the app. When the model gives none, the estimate from the
   * chat's tools applies. A kind the user chose is never asked for.
   *
   * @param {string} chatId
   * @returns {Promise<{ title: string|null, taskKind?: TaskKind, chatCost?: SessionCost }>}  the chat's new sum when the round cost something (#1266)
   */
  async function nameChat(chatId) {
    const chat = typeof chatId === 'string' && chatId ? await history.load(chatId) : null;
    if (!chat) return { title: null };
    const source = titleSource(chat.messages);
    if (!source) return { title: null };
    // A German fallback stored before #359 still counts as "not named yet".
    const needsTitle = isDerivedChatTitle(chat.title, chat.messages.filter((m) => m && !m.isError));
    const wantsKind = wantsModelTaskKind(chat.taskKind);
    const needsKind = wantsKind && !kindAsked.has(chatId);
    if (!needsTitle && !needsKind) {
      // Asked already in this run: the estimate still follows the chat's tools, without a request.
      const estimated = wantsKind ? await settleTaskKind(chat, null) : null;
      return estimated ? { title: null, taskKind: estimated } : { title: null };
    }
    if (needsKind) kindAsked.add(chatId);
    const messages = [
      { role: 'user', content: String(source.firstUser.content ?? '') },
      { role: 'assistant', content: String(source.firstAnswer.content ?? '') },
    ];
    /** @type {any} */
    const answer = needsTitle
      ? await engine.generateTitle({ messages, withTaskKind: needsKind })
      : await engine.classifyTaskKind({ messages });
    // The round is paid whether or not it gave a name (#1266).
    const chatCost = await addTurnCost(chatId, answer);
    const taskKind = needsKind ? await settleTaskKind(chat, answer?.taskKind) : null;
    const extras = { ...(taskKind ? { taskKind } : {}), ...(chatCost ? { chatCost } : {}) };
    const title = needsTitle && typeof answer?.title === 'string' ? answer.title.trim() : '';
    if (!title) return { title: null, ...extras };
    // Deleted in the meantime: nothing is brought back.
    return { title: (await history.setTitle(chatId, title)) ? title : null, ...extras };
  }

  /**
   * Gives the chat the kind its model named, or else Snotra's estimate from
   * its tools (#1281). The history keeps the precedence: a kind the user set
   * in the meantime stays.
   *
   * @param {StoredChat} chat
   * @param {unknown} modelKind  what the model answered
   * @returns {Promise<TaskKind|null>}  the kind written, or null
   */
  async function settleTaskKind(chat, modelKind) {
    try {
      if (isTaskKindId(modelKind)) return await history.setTaskKind(chat.id, { id: modelKind, source: 'model' });
      const estimate = estimateTaskKind(chat.messages);
      // The same estimate again changes nothing.
      if (!estimate || estimate === classifiedTaskKindId(chat.taskKind)) return null;
      return await history.setTaskKind(chat.id, { id: estimate, source: 'estimate' });
    } catch (error) {
      // The chat stays as it was; the error goes to main's log.
      console.error('[conversation] the chat\'s kind of task was not stored:', error);
      return null;
    }
  }

  /** Resolves once no chat is being named or described any more — for a quit, and for tests. */
  async function settled() {
    while (background.size > 0) await Promise.all([...background]);
  }

  /**
   * Stops one delegated task (#264): its sub-agent, not the turn.
   *
   * @param {string|number} sessionId
   * @param {string} taskId
   * @returns {boolean}
   */
  function stopTask(sessionId, taskId) {
    return typeof engine.stopTask === 'function' ? engine.stopTask(sessionId, taskId) === true : false;
  }

  /**
   * A task in the background ended (#1475): its card's last state goes into
   * the stored chat — now, when no turn of the chat is running, else with
   * that turn's saves.
   *
   * @param {string} chatId
   * @param {Record<string, unknown>} task  in its checked form
   * @returns {Promise<boolean>} whether it was written now
   */
  async function patchTask(chatId, task) {
    if (typeof chatId !== 'string' || !chatId || !task || typeof task.id !== 'string') return false;
    taskPatches.set(task.id, { chatId, task });
    const last = lastTurn.get(chatId);
    if (last && !last.done) return false;
    try {
      const stored = await history.load(chatId);
      if (!stored) return false;
      const messages = withTaskPatches(chatId, unsaved.get(chatId) || stored.messages || []);
      const outcome = await history.save({ id: chatId, workspaceRoot: stored.workspaceRoot ?? null, messages, ...(stored.tokenUsage ? { tokenUsage: stored.tokenUsage } : {}) }, { markActive: false });
      if (outcome?.ok === true) unsaved.delete(chatId);
      return outcome?.ok === true;
    } catch (error) {
      console.error('[conversation] the task was not saved:', error);
      return false;
    }
  }

  /**
   * The front end went away (#1475, decision 3): its tasks in the
   * background stop with its turns.
   *
   * @param {string|number} sessionId
   */
  function stopBackgroundTasks(sessionId) {
    if (typeof engine.stopBackgroundTasks === 'function') engine.stopBackgroundTasks(sessionId);
  }

  return { runTurn, stop, stopChat, stopTask, abandon, nameChat, bookCost: addTurnCost, bookUse: addTurnUse, settled, patchTask, stopBackgroundTasks };
}

module.exports = { createConversationService, titleSource };
