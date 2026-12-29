const test = require('node:test');
const assert = require('node:assert/strict');
const {
  CHAT_RECAP_MAX_CHARS,
  LAST_QUESTION_MAX_CHARS,
  lastQuestionOf,
  sameQuestionsAsked,
  sanitizeChatRecap,
} = require('../src/shared/contracts/chat-recap');
const { createConversationService } = require('../src/application/chat/conversation-service');
const { mergeSessionCost } = require('../src/shared/contracts/cost');

// Where a chat stopped (#1680): what is kept as the sentence and the last
// question, and when the conversation service asks for the sentence at all.

test('the sentence is kept as plain text: no Markdown, no link, one line, within its limit', () => {
  assert.equal(sanitizeChatRecap('You planned the summer sowing.'), 'You planned the summer sowing.');
  assert.equal(sanitizeChatRecap('\n  "You planned the summer sowing."  \nMore of it.'), 'You planned the summer sowing.');
  assert.equal(sanitizeChatRecap('„Du hast die Sommersaat geplant.“'), 'Du hast die Sommersaat geplant.');
  assert.equal(sanitizeChatRecap('**You** read [the notes](https://example.com/a?b=1).'), 'You read the notes.');
  assert.equal(sanitizeChatRecap('- You changed `app.js`.'), 'You changed app.js.');
  assert.equal(sanitizeChatRecap('You <b>changed</b> it.<img src=x>'), 'You changed it.');
  assert.equal(sanitizeChatRecap('You <<b>script>changed<<b>/script> it, and 2 < 3.'), 'You changed it, and 2 < 3.', 'nor one put together by taking out another');
  assert.equal(sanitizeChatRecap('You\u202e turned\u0007 it.'), 'You turned it.');
  assert.ok([...sanitizeChatRecap('word '.repeat(200))].length <= CHAT_RECAP_MAX_CHARS);
  for (const nothing of [null, undefined, 7, {}, '', '  \n ', '**']) assert.equal(sanitizeChatRecap(nothing), '');
});

test('the last question is the user\'s own, on one line and cut short', () => {
  const messages = [
    { role: 'user', content: 'First?' },
    { role: 'assistant', content: 'Yes.' },
    { role: 'user', content: 'Second\n\n  one?' },
    { role: 'assistant', content: 'No.' },
    // A task's answer handed on (#1475) is not something the user asked.
    { role: 'user', content: 'The task has ended.', origin: { kind: 'task' } },
  ];
  assert.equal(lastQuestionOf(messages), 'Second one?');
  assert.equal(lastQuestionOf([]), '');
  assert.equal(lastQuestionOf(null), '');
  assert.ok([...lastQuestionOf([{ role: 'user', content: 'x'.repeat(5000) }])].length <= LAST_QUESTION_MAX_CHARS);
});

test('a chat counts as unchanged while the same questions stand in it', () => {
  const asked = [{ role: 'user', content: 'One?' }, { role: 'assistant', content: 'A' }];
  assert.equal(sameQuestionsAsked(asked, [{ role: 'user', content: 'One?' }, { role: 'assistant', content: 'B' }]), true);
  assert.equal(sameQuestionsAsked(asked, [...asked, { role: 'user', content: 'Two?' }]), false);
  assert.equal(sameQuestionsAsked(asked, []), false);
});

const round = (rounds) => ({
  models: [{
    providerId: 'openai',
    model: 'gpt-x',
    tokens: { input: 100, cacheRead: 0, cacheWrite: 0, output: 10, reasoning: 0 },
    usd: { input: 0.001, cacheRead: 0, cacheWrite: 0, output: 0.0002 },
    priceSource: 'table',
    rounds,
    unpricedRounds: 0,
  }],
});

function memoryHistory() {
  const store = new Map();
  return {
    store,
    load: async (id) => (store.has(id) ? structuredClone(store.get(id)) : null),
    addCost: async (id, cost) => {
      const chat = store.get(id);
      const next = mergeSessionCost(chat?.cost, cost);
      if (chat) chat.cost = next;
      return next;
    },
    setTitle: async () => true,
    setRecap: async (id, recap) => {
      if (!store.has(id)) return false;
      store.get(id).recap = recap;
      return true;
    },
    save: async (chat) => {
      store.set(chat.id, { ...(store.get(chat.id) || {}), ...structuredClone(chat) });
      return { ok: true };
    },
    readAttachment: async () => ({ ok: false }),
  };
}

const TARGET = { providerId: 'openai', model: 'gpt-x', presetId: 'p1' };

/** An engine whose turns answer at once; `describe` plays the request for the sentence. */
function fakeEngine({ result = { content: 'Four.' }, runsLocally = false, describe = async () => ({ recap: 'You added two numbers.' }) } = {}) {
  const asked = [];
  return {
    asked,
    send: async ({ payload, onTarget }) => {
      onTarget?.({ target: TARGET, runsLocally });
      return typeof result === 'function' ? result(payload) : result;
    },
    abort: () => {},
    generateTitle: async () => ({ error: 'no title' }),
    describeLastTurn: async (input) => {
      asked.push(input);
      return describe(input);
    },
  };
}

async function quietly(work) {
  const original = console.error;
  console.error = () => {};
  try {
    return await work();
  } finally {
    console.error = original;
  }
}

const ask = (conversation, content = 'What is 2+2?', more = {}) => (
  conversation.runTurn({ sessionId: 1, chatId: 'c1', message: { content }, ...more })
);

test('after an answer the sentence is asked for with that turn alone, from the model that ran, and booked on the chat', async () => {
  const history = memoryHistory();
  const engine = fakeEngine({ describe: async () => ({ recap: 'You added two numbers.', cost: round(1) }) });
  const conversation = createConversationService({ engine, history });
  const events = [];
  await ask(conversation, 'What is 2+2?', { onEvent: (event) => events.push(event.payload) });
  await conversation.settled();
  assert.equal(engine.asked.length, 1);
  const [{ question, answer, ranOn }] = engine.asked;
  assert.deepEqual({ question, answer, ranOn }, { question: 'What is 2+2?', answer: 'Four.', ranOn: { target: TARGET, runsLocally: false } });
  assert.equal(history.store.get('c1').recap, 'You added two numbers.');
  assert.equal(history.store.get('c1').cost.models[0].rounds, 1);
  const told = events.find((payload) => payload?.type === 'chat-recap');
  assert.equal(told.chatCost.models[0].rounds, 1);
});

test('the answer does not wait for the sentence, and a request that fails or throws changes nothing about it', async () => {
  const history = memoryHistory();
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  const slow = createConversationService({ engine: fakeEngine({ describe: () => held }), history });
  assert.equal((await ask(slow)).content, 'Four.');
  release({ error: 'timed out', code: 'NETWORK', cost: round(1) });
  await slow.settled();
  assert.equal(history.store.get('c1').recap, undefined);
  assert.equal(history.store.get('c1').cost.models[0].rounds, 1, 'a round the provider billed still counts');

  const throwing = createConversationService({ engine: fakeEngine({ describe: async () => { throw new Error('down'); } }), history: memoryHistory() });
  await quietly(async () => {
    assert.equal((await ask(throwing)).content, 'Four.');
    await throwing.settled();
  });
});

test('no request for a run that was stopped, failed or gave no text', async () => {
  for (const result of [
    { content: '', cancelled: true },
    { content: 'Half of', cancelled: true },
    { error: 'No connection.', code: 'NETWORK' },
    { content: '   ' },
  ]) {
    const engine = fakeEngine({ result });
    const conversation = createConversationService({ engine, history: memoryHistory() });
    await ask(conversation);
    await conversation.settled();
    assert.equal(engine.asked.length, 0, JSON.stringify(result));
  }
  // The engine did not get as far as a model.
  const engine = fakeEngine();
  engine.send = async () => { throw new Error('gone'); };
  const conversation = createConversationService({ engine, history: memoryHistory() });
  await quietly(async () => {
    await assert.rejects(ask(conversation));
    await conversation.settled();
  });
  assert.equal(engine.asked.length, 0);
});

test('a new question takes back the request about the one before', async () => {
  const history = memoryHistory();
  const signals = [];
  const engine = fakeEngine({
    describe: ({ signal, question }) => {
      signals.push(signal);
      if (question !== 'First?') return Promise.resolve({ recap: 'You asked a second time.' });
      // Answers although it was taken back: too late to be kept.
      return new Promise((resolve) => signal.addEventListener('abort', () => resolve({ recap: 'You asked first.' })));
    },
  });
  const conversation = createConversationService({ engine, history });
  await ask(conversation, 'First?');
  while (signals.length === 0) await new Promise((resolve) => setImmediate(resolve));
  await ask(conversation, 'Second?');
  await conversation.settled();
  assert.equal(signals[0].aborted, true);
  assert.equal(history.store.get('c1').recap, 'You asked a second time.');
});

test('a model on this computer is left to the turn: another chat\'s question takes the request back', async () => {
  const history = memoryHistory();
  const engine = fakeEngine({
    runsLocally: true,
    describe: ({ signal, question }) => (question === 'In B?'
      ? Promise.resolve({ recap: 'B.' })
      : new Promise((resolve) => signal.addEventListener('abort', () => resolve({ error: 'aborted' })))),
  });
  const conversation = createConversationService({ engine, history });
  await ask(conversation, 'In A?');
  while (engine.asked.length === 0) await new Promise((resolve) => setImmediate(resolve));
  await conversation.runTurn({ sessionId: 1, chatId: 'c2', message: { content: 'In B?' } });
  await conversation.settled();
  assert.equal(engine.asked[0].signal.aborted, true);
  assert.equal(history.store.get('c1').recap, undefined);
  assert.equal(history.store.get('c2').recap, 'B.');
});

test('switched off, nothing is kept and nothing is said', async () => {
  const history = memoryHistory();
  const conversation = createConversationService({ engine: fakeEngine({ describe: async () => ({ off: true }) }), history });
  const events = [];
  await ask(conversation, 'What is 2+2?', { onEvent: (event) => events.push(event.payload?.type) });
  await conversation.settled();
  assert.equal(history.store.get('c1').recap, undefined);
  assert.equal(events.includes('chat-recap'), false);
});
