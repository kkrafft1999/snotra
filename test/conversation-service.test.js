const test = require('node:test');
const assert = require('node:assert/strict');
const { createConversationService } = require('../src/application/chat/conversation-service');
const { mergeSessionCost } = require('../src/shared/contracts/cost');
const { mayReplaceTaskKind } = require('../src/shared/contracts/task-kind');

// The conversation around a turn (#981), in plain Node: an engine and a
// history held in memory, no Electron, no DOM.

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

function memoryHistory(chats = {}) {
  const store = new Map(Object.entries(chats));
  return {
    store,
    load: async (id) => (store.has(id) ? structuredClone(store.get(id)) : null),
    addCost: async (id, cost) => {
      const chat = store.get(id);
      const next = mergeSessionCost(chat?.cost, cost);
      if (chat) chat.cost = next;
      return next;
    },
    setTitle: async (id, title) => {
      if (!store.has(id)) return false;
      store.get(id).title = title;
      return true;
    },
    setTaskKind: async (id, { id: kindId, source }) => {
      const chat = store.get(id);
      if (!chat || (source !== 'user' && !mayReplaceTaskKind(chat.taskKind, source))) return null;
      chat.taskKind = { id: kindId, source, at: '2026-10-30T10:00:00.000Z' };
      return structuredClone(chat.taskKind);
    },
    save: async (chat) => {
      store.set(chat.id, { ...(store.get(chat.id) || {}), ...structuredClone(chat) });
      return { ok: true };
    },
    readAttachment: async () => ({ ok: false }),
  };
}

function fakeEngine({ result = { content: 'ok' }, title = 'A name', titleCost = null, kind = null } = {}) {
  const calls = [];
  return {
    calls,
    send: async (request) => {
      calls.push(['send', request.payload.chatId]);
      return result;
    },
    abort: () => {},
    generateTitle: async ({ messages, withTaskKind }) => {
      calls.push([withTaskKind ? 'title+kind' : 'title', messages.map((m) => m.content)]);
      const named = { ...(title ? { title } : { error: 'no title' }), ...(withTaskKind && kind ? { taskKind: kind } : {}) };
      return titleCost ? { ...named, cost: titleCost } : named;
    },
    classifyTaskKind: async ({ messages }) => {
      calls.push(['kind', messages.map((m) => m.content)]);
      const classified = kind ? { taskKind: kind } : { error: 'no kind' };
      return titleCost ? { ...classified, cost: titleCost } : classified;
    },
  };
}

const TURN = [{ role: 'user', content: 'What is 2+2?' }, { role: 'assistant', content: 'Four.' }];

test('a turn\'s cost is added to the chat, and the reply carries the new sum', async () => {
  const history = memoryHistory({ c1: { id: 'c1', messages: TURN, cost: round(1) } });
  const engine = fakeEngine({ result: { content: 'ok', cost: round(2) } });
  const conversation = createConversationService({ engine, history });
  const reply = await conversation.runTurn({ sessionId: 1, chatId: 'c1', message: { content: 'More?' } });
  assert.equal(reply.content, 'ok');
  assert.equal(reply.chatCost.models[0].rounds, 3);
  assert.equal(history.store.get('c1').cost.models[0].rounds, 3);
});

test('a turn without cost leaves the sum alone', async () => {
  const history = memoryHistory({ c1: { id: 'c1', messages: TURN, cost: round(1) } });
  const conversation = createConversationService({ engine: fakeEngine({ result: { error: 'boom' } }), history });
  const reply = await conversation.runTurn({ sessionId: 1, chatId: 'c1', message: { content: 'More?' } });
  assert.equal('chatCost' in reply, false);
  assert.equal(history.store.get('c1').cost.models[0].rounds, 1);
});

test('a sum that cannot be written does not cost the turn its answer', async () => {
  const history = { ...memoryHistory(), addCost: async () => { throw new Error('disk gone'); } };
  const conversation = createConversationService({ engine: fakeEngine({ result: { content: 'ok', cost: round(1) } }), history });
  const original = console.error;
  console.error = () => {};
  try {
    const reply = await conversation.runTurn({ sessionId: 1, chatId: 'c1', message: { content: 'More?' } });
    assert.equal(reply.content, 'ok');
    assert.equal('chatCost' in reply, false);
  } finally {
    console.error = original;
  }
});

test('a chat is named from its first question and answer, once', async () => {
  const history = memoryHistory({ c1: { id: 'c1', title: '', messages: [...TURN, { role: 'user', content: 'And 3+3?' }] } });
  const engine = fakeEngine({ title: 'Simple sums', kind: 'data' });
  const conversation = createConversationService({ engine, history });
  const named = await conversation.nameChat('c1');
  assert.equal(named.title, 'Simple sums');
  assert.equal(named.taskKind.id, 'data');
  assert.deepEqual(engine.calls.at(-1), ['title+kind', ['What is 2+2?', 'Four.']]);
  assert.equal(history.store.get('c1').title, 'Simple sums');
  assert.equal(history.store.get('c1').taskKind.source, 'model');

  // Named now: no second request.
  assert.deepEqual(await conversation.nameChat('c1'), { title: null });
  assert.equal(engine.calls.length, 1);
});

test('the naming round is added to the chat\'s cost, named or not (#1266)', async () => {
  const history = memoryHistory({ c1: { id: 'c1', title: '', messages: TURN, cost: round(1) } });
  const conversation = createConversationService({ engine: fakeEngine({ title: 'Simple sums', titleCost: round(1) }), history });
  const named = await conversation.nameChat('c1');
  assert.equal(named.title, 'Simple sums');
  assert.equal(named.chatCost.models[0].rounds, 2);
  assert.equal(history.store.get('c1').cost.models[0].rounds, 2);

  // A round the provider billed but that gave no name still counts.
  const failedHistory = memoryHistory({ c2: { id: 'c2', title: '', messages: TURN, cost: round(1) } });
  const failing = createConversationService({ engine: fakeEngine({ title: '', titleCost: round(1) }), history: failedHistory });
  const failed = await failing.nameChat('c2');
  assert.equal(failed.title, null);
  assert.equal(failedHistory.store.get('c2').cost.models[0].rounds, 2);
});

test('a finished turn tells the screen the new sum along with the name (#1266)', async () => {
  const history = memoryHistory({ c1: { id: 'c1', title: '', messages: TURN } });
  const engine = fakeEngine({ result: { content: 'ok', cost: round(1) }, title: 'Simple sums', titleCost: round(1) });
  const conversation = createConversationService({ engine, history });
  const events = [];
  await conversation.runTurn({ sessionId: 1, chatId: 'c1', message: { content: 'More?' }, onEvent: (event) => events.push(event) });
  await conversation.settled();
  const named = events.find((event) => event.payload?.type === 'chat-named');
  assert.equal(named.payload.chatCost.models[0].rounds, 2);
  assert.equal(history.store.get('c1').cost.models[0].rounds, 2);
});

test('bookCost adds a round\'s cost to the chat and ignores a missing chat or cost (#1266)', async () => {
  const history = memoryHistory({ c1: { id: 'c1', messages: TURN } });
  const conversation = createConversationService({ engine: fakeEngine(), history });
  assert.equal((await conversation.bookCost('c1', { cost: round(1) })).models[0].rounds, 1);
  assert.equal(await conversation.bookCost('', { cost: round(1) }), undefined);
  assert.equal(await conversation.bookCost('c1', {}), undefined);
  assert.equal(history.store.get('c1').cost.models[0].rounds, 1);
});

test('no name without an answer, for an unknown chat, or when the model gives none', async () => {
  const history = memoryHistory({
    asked: { id: 'asked', title: '', messages: [{ role: 'user', content: 'Hi' }, { role: 'assistant', content: 'Failed', isError: true }] },
    plain: { id: 'plain', title: '', messages: TURN },
  });
  const conversation = createConversationService({ engine: fakeEngine({ title: '' }), history });
  assert.deepEqual(await conversation.nameChat('asked'), { title: null });
  assert.deepEqual(await conversation.nameChat('missing'), { title: null });
  assert.deepEqual(await conversation.nameChat('plain'), { title: null });
  assert.equal(history.store.get('plain').title, '');
});

const CODING_TURN = [
  { role: 'user', content: 'Fix the failing test' },
  {
    role: 'assistant',
    content: 'Fixed.',
    toolTrace: [
      { line: 'Edited src/a.js', tool: 'edit_file', changes: [{ id: 'chg-1', relativePath: 'src/a.js' }] },
      { line: 'Ran npm test', tool: 'shell_execute' },
    ],
  },
];

test('a chat that has a title but no kind is asked for the kind alone (#1281)', async () => {
  const history = memoryHistory({ c1: { id: 'c1', title: 'Renamed by me', messages: TURN } });
  const engine = fakeEngine({ kind: 'research', titleCost: round(1) });
  const conversation = createConversationService({ engine, history });
  const named = await conversation.nameChat('c1');
  assert.equal(named.title, null);
  assert.equal(named.taskKind.id, 'research');
  assert.equal(named.chatCost.models[0].rounds, 1, 'the kind-only round is booked like the title');
  assert.deepEqual(engine.calls, [['kind', ['What is 2+2?', 'Four.']]]);
  assert.equal(history.store.get('c1').title, 'Renamed by me');
});

test('without a kind from the model, the estimate from the tools applies, and a later model answer replaces it (#1281)', async () => {
  const history = memoryHistory({ c1: { id: 'c1', title: '', messages: CODING_TURN } });
  const conversation = createConversationService({ engine: fakeEngine({ title: 'Fix a test' }), history });
  const named = await conversation.nameChat('c1');
  assert.equal(named.title, 'Fix a test');
  assert.deepEqual([named.taskKind.id, named.taskKind.source], ['coding', 'estimate']);

  // The next turn asks again; the model's answer takes the estimate's place.
  const later = createConversationService({ engine: fakeEngine({ kind: 'planning' }), history });
  assert.deepEqual([(await later.nameChat('c1')).taskKind.id, history.store.get('c1').taskKind.source], ['planning', 'model']);

  // Classified by the model now: no further request.
  const engine = fakeEngine({ kind: 'other' });
  assert.deepEqual(await createConversationService({ engine, history }).nameChat('c1'), { title: null });
  assert.equal(engine.calls.length, 0);
});

test('the model is asked for a kind once per chat in a run of the app; the estimate keeps following (#1281)', async () => {
  const history = memoryHistory({ c1: { id: 'c1', title: '', messages: structuredClone(TURN) } });
  const engine = fakeEngine({ title: 'Simple sums', titleCost: round(1) });
  const conversation = createConversationService({ engine, history });
  assert.equal((await conversation.nameChat('c1')).title, 'Simple sums');
  assert.equal(history.store.get('c1').taskKind, undefined);

  // The next turn sends nothing, but the tools it used now point somewhere.
  history.store.get('c1').messages.push(...CODING_TURN);
  const later = await conversation.nameChat('c1');
  assert.deepEqual([later.title, later.taskKind.id, later.taskKind.source], [null, 'coding', 'estimate']);
  assert.deepEqual(engine.calls.map(([kind]) => kind), ['title+kind']);
  assert.equal(history.store.get('c1').cost.models[0].rounds, 1, 'no further round is booked');
});

test('a kind the user chose is never asked for or replaced (#1281)', async () => {
  const userKind = { id: 'writing', source: 'user', at: '2026-10-29T08:00:00.000Z' };
  const history = memoryHistory({ c1: { id: 'c1', title: '', messages: CODING_TURN, taskKind: userKind } });
  const engine = fakeEngine({ title: 'Fix a test', kind: 'coding' });
  const named = await createConversationService({ engine, history }).nameChat('c1');
  assert.deepEqual(named, { title: 'Fix a test' });
  assert.deepEqual(engine.calls.map(([kind]) => kind), ['title'], 'the title request asks for no kind');
  assert.deepEqual(history.store.get('c1').taskKind, userKind);
});

test('no kind at all leaves the chat unclassified, and a kind from a newer version stays (#1281)', async () => {
  const history = memoryHistory({
    plain: { id: 'plain', title: '', messages: TURN },
    newer: { id: 'newer', title: 'Kept', messages: TURN, taskKind: { id: 'translation', source: 'model', at: '2026-10-29T08:00:00.000Z' } },
  });
  const engine = fakeEngine({ title: 'Sums' });
  const conversation = createConversationService({ engine, history });
  assert.deepEqual(await conversation.nameChat('plain'), { title: 'Sums' });
  assert.equal(history.store.get('plain').taskKind, undefined);
  assert.deepEqual(await conversation.nameChat('newer'), { title: null });
  assert.equal(history.store.get('newer').taskKind.id, 'translation');
});

test('a finished turn tells the screen the kind along with the name (#1281)', async () => {
  const history = memoryHistory({ c1: { id: 'c1', title: '', messages: TURN } });
  const conversation = createConversationService({ engine: fakeEngine({ title: 'Simple sums', kind: 'data' }), history });
  const events = [];
  await conversation.runTurn({ sessionId: 1, chatId: 'c1', message: { content: 'More?' }, onEvent: (event) => events.push(event) });
  await conversation.settled();
  const named = events.find((event) => event.payload?.type === 'chat-named');
  assert.equal(named.payload.title, 'Simple sums');
  assert.equal(named.payload.taskKind.id, 'data');
});

test('a question from the phone is stored with its origin, and the model never sees it (#1197)', async () => {
  const history = memoryHistory({ c1: { id: 'c1', messages: TURN } });
  /** @type {any[]} */
  let sent = [];
  const engine = { ...fakeEngine(), send: async (request) => { sent = request.payload.messages; return { content: 'ok' }; } };
  const conversation = createConversationService({ engine, history });
  await conversation.runTurn({ sessionId: 'remote:c', chatId: 'c1', message: { content: 'From the train', origin: { kind: 'relay', client: 'iPhone' } } });
  const question = history.store.get('c1').messages[2];
  assert.equal(typeof question.at, 'number', 'stamped when it arrived (#1576)');
  assert.deepEqual(question, { role: 'user', content: 'From the train', at: question.at, origin: { kind: 'relay', client: 'iPhone' } });
  assert.deepEqual(sent.at(-1), { role: 'user', content: 'From the train' });
  assert.ok(sent.every((message) => !('origin' in message)));

  // A question from the window, or one with a mark nobody gives, carries none.
  await conversation.runTurn({ sessionId: 1, chatId: 'c1', message: { content: 'At the desk', origin: { kind: 'desktop' } } });
  const desk = history.store.get('c1').messages[4];
  assert.deepEqual(desk, { role: 'user', content: 'At the desk', at: desk.at });
});

test('what a turn used goes to the history and not to the window (#1686)', async () => {
  const kept = [];
  const history = { ...memoryHistory(), addUse: async (id, use) => { kept.push([id, use]); return true; } };
  const use = { counted: true, used: ['tool:read_file'], idle: [] };
  const conversation = createConversationService({ engine: fakeEngine({ result: { content: 'Four.', use } }), history });
  const reply = await conversation.runTurn({ sessionId: 1, chatId: 'c1', message: { content: 'What is 2+2?' } });
  assert.deepEqual(kept, [['c1', use]]);
  assert.equal(JSON.stringify(reply).includes('read_file'), false);
  assert.equal(JSON.stringify(history.store.get('c1').messages).includes('idle'), false);

  history.addUse = async () => { throw new Error('disk full'); };
  const { error } = console;
  console.error = () => {};
  try {
    const next = await conversation.runTurn({ sessionId: 1, chatId: 'c1', message: { content: 'And 3+3?' } });
    assert.equal(next.content, 'Four.', 'counting never costs the user the answer');
  } finally {
    console.error = error;
  }
});
