// Tasks in the background, seen from main (#1475): the stored chat takes a
// task's end also while a turn of the chat runs, a turn that hands an answer
// on waits for the one before it, and the follower publishes, books, saves
// and starts that turn — or not, for a stopped task, a gone window or another
// folder.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createConversationService } = require('../src/application/chat/conversation-service');
const { createBackgroundTaskFollower, handOverText } = require('../src/main/services/background-task-follower');

function memoryHistory(chats = {}) {
  const store = new Map(Object.entries(chats));
  const saves = [];
  return {
    store,
    saves,
    load: async (id) => (store.has(id) ? structuredClone(store.get(id)) : null),
    addCost: async () => null,
    setTitle: async () => false,
    setTaskKind: async () => null,
    save: async (chat, options) => {
      saves.push({ chat: structuredClone(chat), options });
      store.set(chat.id, { ...(store.get(chat.id) || {}), ...structuredClone(chat) });
      return { ok: true };
    },
    readAttachment: async () => ({ ok: false }),
  };
}

const running = { id: 'task-1', title: 'Look around', status: 'running', steps: [], stepCount: 0, background: true, number: 1 };
const done = { ...running, status: 'done', result: 'found it', durationMs: 900 };
const startedTurn = [
  { role: 'user', content: 'Look around in the background.' },
  { role: 'assistant', content: 'Started.', toolTrace: [{ line: 'Task started', tool: 'delegate_task', task: running }] },
];

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('a task\'s end goes into the stored chat at once when no turn runs (#1475)', async () => {
  const history = memoryHistory({ c1: { id: 'c1', workspaceRoot: '/w', messages: startedTurn } });
  const conversation = createConversationService({ engine: { send: async () => ({}), abort: () => {} }, history });
  assert.equal(await conversation.patchTask('c1', done), true);
  const stored = history.store.get('c1');
  assert.equal(stored.messages[1].toolTrace[0].task.status, 'done');
  assert.equal(stored.messages[1].toolTrace[0].task.result, 'found it');
  assert.equal(history.saves[0].options.markActive, false, 'the chat does not become the folder\'s active one');
});

test('a task\'s end that comes while a turn runs goes into that turn\'s saves (#1475)', async () => {
  const history = memoryHistory({ c1: { id: 'c1', workspaceRoot: '/w', messages: startedTurn } });
  let finish = null;
  const engine = {
    send: () => new Promise((resolve) => { finish = () => resolve({ content: 'later answer', toolTrace: [] }); }),
    abort: () => {},
    generateTitle: async () => ({ error: 'none' }),
    classifyTaskKind: async () => ({ error: 'none' }),
  };
  const conversation = createConversationService({ engine, history });
  const turn = conversation.runTurn({ sessionId: 1, chatId: 'c1', message: { content: 'Another question' } });
  while (!finish) await delay(1);
  // The turn holds its own copy of the chat, with the task still running.
  assert.equal(await conversation.patchTask('c1', done), false, 'not written alone while the turn runs');
  finish();
  await turn;
  const stored = history.store.get('c1');
  assert.equal(stored.messages[1].toolTrace[0].task.status, 'done', 'the turn\'s save carries the task\'s end');
  assert.equal(stored.messages.at(-1).content, 'later answer');
});

test('a turn that hands an answer on waits for the turn before it instead of stopping it (#1475)', async () => {
  const history = memoryHistory({ c1: { id: 'c1', messages: [] } });
  const aborted = [];
  const order = [];
  let releaseFirst = null;
  const engine = {
    send: async ({ payload }) => {
      const question = payload.messages.at(-1).content;
      order.push(`start ${question}`);
      if (question === 'first') await new Promise((resolve) => { releaseFirst = resolve; });
      order.push(`end ${question}`);
      return { content: `answer to ${question}`, toolTrace: [] };
    },
    abort: (...args) => aborted.push(args),
    generateTitle: async () => ({ error: 'none' }),
    classifyTaskKind: async () => ({ error: 'none' }),
  };
  const conversation = createConversationService({ engine, history });
  const first = conversation.runTurn({ sessionId: 1, chatId: 'c1', message: { content: 'first' } });
  while (!releaseFirst) await delay(1);
  const handed = conversation.runTurn({ sessionId: 1, chatId: 'c1', message: { content: 'handed on' }, waitForPrevious: true });
  await delay(5);
  assert.deepEqual(aborted, [], 'the running turn is not stopped');
  releaseFirst();
  await Promise.all([first, handed]);
  assert.deepEqual(order, ['start first', 'end first', 'start handed on', 'end handed on']);
});

test('abandoning a window stops its tasks in the background too (#1475)', () => {
  const stopped = [];
  const conversation = createConversationService({
    engine: { send: async () => ({}), abort: () => {}, stopBackgroundTasks: (id) => stopped.push(id) },
    history: memoryHistory(),
  });
  conversation.abandon(7);
  assert.deepEqual(stopped, [7]);
});

function follower({ chatFolder = async () => '/w', activeRoot = '/w' } = {}) {
  const pushed = [];
  const followed = [];
  const turns = [];
  const conversation = {
    booked: [],
    patched: [],
    bookCost: async (chatId, result) => { conversation.booked.push([chatId, result]); return { models: [] }; },
    patchTask: async (chatId, task) => { conversation.patched.push([chatId, task.status]); return true; },
    runTurn: async (input) => {
      turns.push(input);
      input.onEvent({ type: 'progress', payload: { type: 'chat-saved', ok: true } });
      input.onEvent({ type: 'delta', payload: { text: 'Here is what came out.' } });
      return {};
    },
  };
  const onEvent = createBackgroundTaskFollower({
    conversation,
    push: (channel, payload) => { pushed.push([channel, payload]); return true; },
    PUSH: { CHAT_TASK: 'chat:task' },
    followInWindow: (event) => followed.push(event),
    chatFolder,
    getActiveWorkspaceRoot: () => activeRoot,
    log: { warn: () => {} },
  });
  return { onEvent, pushed, followed, turns, conversation };
}

test('an update goes to the window as it is (#1475)', () => {
  const { onEvent, pushed } = follower();
  onEvent({ type: 'update', sessionId: 1, chatId: 'c1', task: running });
  assert.deepEqual(pushed, [['chat:task', { task: running, chatId: 'c1' }]]);
});

test('a finished task: cost booked, end saved and shown, then a turn hands its answer on (#1475)', async () => {
  const { onEvent, pushed, followed, turns, conversation } = follower();
  onEvent({ type: 'end', sessionId: 1, chatId: 'c1', task: done, content: 'found it', cost: { models: [] }, abandoned: false });
  for (let i = 0; i < 50 && turns.length === 0; i += 1) await delay(2);
  assert.deepEqual(conversation.booked, [['c1', { cost: { models: [] } }]]);
  assert.deepEqual(conversation.patched, [['c1', 'done']]);
  assert.deepEqual(pushed[0][1].task, done);
  assert.ok(pushed[0][1].chatCost, 'the chat\'s new sum goes along');
  assert.equal(turns.length, 1);
  const [turn] = turns;
  assert.equal(turn.sessionId, 1);
  assert.equal(turn.chatId, 'c1');
  assert.equal(turn.waitForPrevious, true);
  assert.equal(turn.workspaceRoot, '/w');
  assert.deepEqual(turn.message.origin, { kind: 'task', client: 'Look around' });
  assert.equal(turn.message.content, handOverText(done, 'found it'));
  assert.match(turn.message.content, /^\[The background task 1 “Look around” that you started has finished\. This message is not from the user/);
  assert.match(turn.message.content, /\n\nfound it$/);
  // The window follows the turn from its saved question on, and hears its end.
  assert.deepEqual(followed.map((event) => event.type), ['turn-started', 'progress', 'delta', 'progress']);
  assert.equal(followed[0].payload.origin.kind, 'task');
  assert.equal(followed.at(-1).payload.type, 'run-end');
});

test('a stopped task, a gone window and another folder start no turn (#1475)', async () => {
  const stopped = { ...running, status: 'stopped' };
  for (const [event, setup] of [
    [{ type: 'end', sessionId: 1, chatId: 'c1', task: stopped, content: 'x', cost: null, abandoned: false }, {}],
    [{ type: 'end', sessionId: 1, chatId: 'c1', task: done, content: 'x', cost: null, abandoned: true }, {}],
    [{ type: 'end', sessionId: 1, chatId: 'c1', task: done, content: 'x', cost: null, abandoned: false }, { activeRoot: '/other' }],
  ]) {
    const { onEvent, turns, conversation } = follower(setup);
    onEvent(event);
    await delay(10);
    assert.equal(turns.length, 0, JSON.stringify(event));
    assert.equal(conversation.patched.length, 1, 'the card\'s end is saved all the same');
  }
});
