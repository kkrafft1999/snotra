'use strict';

// The remote dispatcher (#1194), steps 1 and 2 of docs/remote/remote-interface.md
// §10: the methods of §8.1 and the events of §8.2 against a fake desktop and
// release list — what a connection may see (§7.5), how a method is refused
// (§6.3), that nothing it is told carries a path, a tool argument or a chat
// it may not see, and that it writes only in the workspace open at the
// desktop, once per clientMessageId.

const test = require('node:test');
const assert = require('node:assert/strict');

const { createRemoteDispatcher, DISPATCHER_LIMITS } = require('../src/application/remote/remote-dispatcher');
const { REMOTE_RPC_ERRORS } = require('../src/shared/contracts/remote/rpc-errors');
const { createMessage } = require('../src/shared/contracts/message');
const { translateMessage } = require('../src/shared/i18n');
const { DEFAULT_LOCALE } = require('../src/shared/i18n/locales');

const ALPHA = '/home/user/projects/alpha';
const BETA = '/home/user/projects/beta';
const HIDDEN = '/home/user/projects/hidden';

const settle = async () => {
  for (let i = 0; i < 6; i += 1) await new Promise((resolve) => setImmediate(resolve));
};

/** @param {string} chatId @param {string} root @param {number} updatedAt @param {object[]} [messages] */
const chat = (chatId, root, updatedAt, messages = [], title = `Chat ${chatId}`) => ({ chatId, root, title, updatedAt, messages });

function fakeDesktop({ known = [ALPHA, BETA, HIDDEN], active = ALPHA, chats = [] } = {}) {
  const listeners = new Set();
  const state = { known, active, chats, running: new Set(), awaiting: new Set(), loads: [], turns: [], stops: [], available: true, switches: [], switchOutcome: 'switched', cards: [], answers: [], levels: new Map() };
  return {
    state,
    port: {
      knownWorkspaces: async () => [...state.known],
      activeWorkspace: () => state.active,
      listChats: async (roots) => state.chats
        .filter((c) => roots.includes(c.root))
        .map(({ messages, ...row }) => ({ ...row, messageCount: messages.length })),
      loadChat: async (chatId) => {
        state.loads.push(chatId);
        const found = state.chats.find((c) => c.chatId === chatId);
        return found ? { ...found } : null;
      },
      runningChats: () => state.running,
      awaitingApproval: () => state.awaiting,
      subscribe: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      startTurn: async (turn) => {
        if (!state.available) return { ok: false, reason: 'unavailable' };
        state.turns.push(turn);
        return { ok: true };
      },
      stopChat: (chatId) => {
        state.stops.push(chatId);
        return state.running.has(chatId);
      },
      pendingApprovals: () => state.cards.map((card) => ({ ...card })),
      respondToApproval: (requestId, answer, by) => {
        state.answers.push({ requestId, answer, by });
        const card = state.cards.find((c) => c.requestId === requestId);
        if (!card) return { ok: false, reason: 'not-found' };
        if (!['allow-once', 'deny'].includes(answer.response)) return { ok: false, reason: 'refused' };
        state.cards = state.cards.filter((c) => c !== card);
        return { ok: true, response: answer.response };
      },
      activateWorkspace: async (root) => {
        state.switches.push(root);
        if (state.switchOutcome !== 'switched') return { ok: false, reason: state.switchOutcome };
        state.active = root;
        return { ok: true };
      },
      setReasoning: async (chatId, level) => {
        if (!['low', 'medium', 'high'].includes(level)) return { ok: false, reason: 'invalid' };
        state.levels.set(chatId, level);
        return { ok: true, reasoning: level };
      },
      chatConfiguration: async (chatId, root) => ({
        model: { label: `model of ${chatId}` },
        mode: 'smart',
        reasoning: root === ALPHA ? state.levels.get(chatId) ?? 'high' : null,
        reasoningLevels: root === ALPHA ? ['low', 'medium', 'high'] : [],
        skills: [{ name: 'docs', state: 'on' }],
        tools: [{ name: 'shell_execute', on: false }],
      }),
    },
    emit: (activity) => { for (const listener of listeners) listener(activity); },
    listeners,
  };
}

function fakeReleases(entries = [{ workspaceId: 'id-alpha', root: ALPHA }, { workspaceId: 'id-beta', root: BETA }]) {
  const listeners = new Set();
  let list = [...entries];
  return {
    port: {
      isAvailable: () => true,
      list: async () => [...list],
      release: async () => ({ ok: false, reason: 'unconfirmed' }),
      withdraw: async (root) => {
        list = list.filter((entry) => entry.root !== root);
        for (const listener of listeners) listener();
      },
      subscribe: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    },
    listeners,
  };
}

function manualTimers() {
  const queue = [];
  return {
    setTimer: (fn, ms) => {
      const timer = { fn, ms };
      queue.push(timer);
      return timer;
    },
    clearTimer: (timer) => {
      const at = queue.indexOf(timer);
      if (at >= 0) queue.splice(at, 1);
    },
    fire() {
      for (const timer of queue.splice(0)) timer.fn();
    },
    queue,
  };
}

/**
 * A dispatcher on fakes, with one connection open whose events are recorded.
 * @param {object} [options]
 */
async function setup({ desktop = fakeDesktop(), releases = fakeReleases(), kind = 'relay', deltaBatchMs = 0, timers = manualTimers(), open = true, capabilities = [] } = {}) {
  const warnings = [];
  let uuids = 0;
  const dispatcher = createRemoteDispatcher({
    desktop: desktop.port,
    releases: releases.port,
    word: translateMessage,
    randomUUID: () => `uuid-${(uuids += 1)}`,
    deltaBatchMs,
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
    log: { warn: (line) => warnings.push(String(line)) },
  });
  const connection = Object.freeze({ id: 'conn-1', kind, client: { name: 'test', version: '1' }, locale: DEFAULT_LOCALE, capabilities });
  const events = [];
  const outlet = { accept: true, send: (event) => { events.push(event); return outlet.accept; } };
  if (open) dispatcher.open(connection, outlet);
  await settle();
  let ids = 0;
  const call = (method, params = {}) => dispatcher.handle(connection, { id: (ids += 1), method, params });
  const named = (method) => events.filter((e) => e.method === method).map((e) => e.params);
  return { dispatcher, connection, events, outlet, call, named, desktop, releases, timers, warnings };
}

/** @param {object} answer @param {string} reason */
function assertError(answer, reason) {
  assert.ok(answer.error, `expected an error, got ${JSON.stringify(answer)}`);
  assert.equal(answer.error.code, REMOTE_RPC_ERRORS[reason]);
  assert.equal(answer.error.data.reason, reason);
  assert.equal(typeof answer.error.message, 'string');
}

const noPaths = (value) => {
  const text = JSON.stringify(value);
  for (const root of [ALPHA, BETA, HIDDEN, '/home/user']) assert.ok(!text.includes(root), `a path in ${text}`);
};

test('session.hello learns the methods to watch, write and decide, the answers to a card and the limits', async () => {
  const { dispatcher, connection } = await setup({ open: false });
  assert.deepEqual(dispatcher.describe(connection), {
    methods: [
      'workspaces.list', 'chats.list', 'chat.open', 'chat.more', 'chat.close',
      'approval.list', 'approval.respond',
      'workspace.activate', 'chat.new', 'message.send', 'run.abort', 'chat.configuration', 'chat.setReasoning',
    ],
    approvalResponses: ['allow-once', 'deny'],
    limits: { ...DISPATCHER_LIMITS },
  });
  assert.deepEqual(dispatcher.describe({ ...connection, kind: 'desktop' }).methods, [], 'the window keeps IPC');
});

test('a connection that opens is welcomed, then told the state', async () => {
  const { events } = await setup();
  assert.deepEqual(events.map((e) => e.method), ['session.welcome', 'state']);
  assert.deepEqual(events[0].params, { connectionId: 'conn-1', seq: 0 });
  assert.deepEqual(events[1].params, { activeWorkspaceId: 'id-alpha', running: [], busy: false });
  for (const event of events) assert.equal(event.jsonrpc, '2.0');
});

test('workspaces.list names the released folders the desktop knows, never their paths', async () => {
  const desktop = fakeDesktop({ known: [ALPHA, HIDDEN], active: HIDDEN });
  const { call } = await setup({ desktop });
  const answer = await call('workspaces.list');
  // BETA is released but no longer known; HIDDEN is known but not released.
  assert.deepEqual(answer.result, { workspaces: [{ workspaceId: 'id-alpha', name: 'alpha', active: false }] });
  noPaths(answer);
});

test('chats.list pages the visible chats, newest first, with their state', async () => {
  const desktop = fakeDesktop({
    chats: [
      chat('a1', ALPHA, 300), chat('a2', ALPHA, 100), chat('b1', BETA, 200),
      chat('h1', HIDDEN, 999), { ...chat('a3', ALPHA, 50), title: createMessage('chat.title.new') },
    ],
  });
  desktop.state.running = new Set(['a1', 'b1']);
  desktop.state.awaiting = new Set(['b1']);
  const { call } = await setup({ desktop });

  const first = await call('chats.list', { limit: 2 });
  assert.deepEqual(first.result.chats.map((c) => [c.chatId, c.state]), [['a1', 'running'], ['b1', 'needs-approval']]);
  assert.equal(typeof first.result.before, 'string');
  const second = await call('chats.list', { limit: 2, before: first.result.before });
  assert.deepEqual(second.result.chats.map((c) => c.chatId), ['a2', 'a3']);
  assert.equal(second.result.before, undefined);
  assert.equal(second.result.chats[1].title, translateMessage(DEFAULT_LOCALE, createMessage('chat.title.new')));
  assert.deepEqual(Object.keys(second.result.chats[0]).sort(), ['chatId', 'messageCount', 'state', 'title', 'updatedAt']);

  const alpha = await call('chats.list', { workspaceId: 'id-alpha' });
  assert.deepEqual(alpha.result.chats.map((c) => c.chatId), ['a1', 'a2', 'a3']);
  noPaths([first, second, alpha]);
});

test('chats.list refuses a workspace it may not see as it refuses an unknown one, and bad params', async () => {
  const { call } = await setup();
  assertError(await call('chats.list', { workspaceId: 'id-hidden' }), 'not-found');
  assertError(await call('chats.list', { workspaceId: 42 }), 'not-found');
  assertError(await call('chats.list', { limit: 0 }), 'invalid-params');
  assertError(await call('chats.list', { limit: 201 }), 'invalid-params');
  assertError(await call('chats.list', { before: 'not a cursor' }), 'invalid-params');
});

test('chat.open shows the latest messages as the desktop shows them, and nothing else', async () => {
  const messages = [
    { role: 'user', content: 'Look at this', attachments: [{ kind: 'image', mediaType: 'image/png', file: 'secret-file-name.png', name: 'chart.png' }] },
    {
      role: 'assistant',
      content: 'Done.',
      toolTrace: [
        'Read README.md',
        { line: 'Wrote notes.md', tool: 'write_file', args: { path: `${ALPHA}/notes.md`, content: 'TOP SECRET' }, schema: { x: 1 }, sandboxLive: [{ host: 'x' }] },
      ],
      reasoningText: 'my private reasoning',
      streaming: false,
      isError: false,
    },
    { role: 'user', content: 'Again', origin: { kind: 'relay', client: 'iPhone' } },
    { role: 'assistant', content: 'Cut off', toolTrace: [], interrupted: true },
  ];
  const desktop = fakeDesktop({ chats: [chat('a1', ALPHA, 10, messages)] });
  const { call } = await setup({ desktop });

  const opened = await call('chat.open', { chatId: 'a1', limit: 3 });
  assert.deepEqual(opened.result, {
    chatId: 'a1',
    title: 'Chat a1',
    state: 'idle',
    messages: [
      {
        messageId: 'm1', role: 'assistant', text: 'Done.',
        toolLines: [{ line: 'Read README.md', tool: null, status: 'done' }, { line: 'Wrote notes.md', tool: 'write_file', status: 'done' }],
      },
      // A question written from the phone says so (#1197).
      { messageId: 'm2', role: 'user', text: 'Again', origin: { kind: 'relay', client: 'iPhone' } },
      { messageId: 'm3', role: 'assistant', text: 'Cut off', interrupted: true },
    ],
    before: 'm1',
    pendingApprovals: [],
  });
  const more = await call('chat.more', { chatId: 'a1', before: 'm1' });
  assert.deepEqual(more.result, {
    messages: [{ messageId: 'm0', role: 'user', text: 'Look at this', attachments: [{ kind: 'image', placeholder: true, name: 'chart.png' }] }],
  });
  const text = JSON.stringify([opened, more]);
  for (const secret of ['TOP SECRET', 'secret-file-name', 'my private reasoning', 'schema', 'sandbox', ALPHA]) {
    assert.ok(!text.includes(secret), `"${secret}" reached the phone`);
  }
});

test('a chat outside the release answers exactly as one that does not exist', async () => {
  const desktop = fakeDesktop({ chats: [chat('h1', HIDDEN, 10, [{ role: 'user', content: 'hidden' }]), chat('n1', null, 10)] });
  const { call } = await setup({ desktop });
  const hidden = await call('chat.open', { chatId: 'h1' });
  const unknown = await call('chat.open', { chatId: 'zz' });
  const folderless = await call('chat.open', { chatId: 'n1' });
  assertError(hidden, 'not-found');
  assert.deepEqual({ ...hidden, id: 0 }, { ...unknown, id: 0 });
  assert.deepEqual({ ...folderless, id: 0 }, { ...unknown, id: 0 });
  assertError(await call('chat.more', { chatId: 'h1', before: 'm1' }), 'not-found');
  assertError(await call('chat.open', { chatId: '' }), 'invalid-params');
  assertError(await call('chat.open', { chatId: 'x'.repeat(129) }), 'invalid-params');
  assertError(await call('chat.more', { chatId: 'h1', before: 'later' }), 'invalid-params');
});

test('unknown methods, other kinds and stale connections are refused in the shape of §6.3', async () => {
  const { call, dispatcher, connection } = await setup();
  assertError(await call('approval.withdraw', { requestId: 'r1' }), 'unknown-method');
  assertError(await call('toString'), 'unknown-method');
  assertError(await call('__proto__'), 'unknown-method');
  const window = await setup({ kind: 'desktop' });
  assertError(await window.call('chats.list'), 'refused');
  assertError(await dispatcher.handle({ ...connection, id: 'stale' }, { id: 9, method: 'chats.list', params: {} }), 'connection-unknown');
});

test('a method that fails says internal, and nothing of what it was asked', async () => {
  const desktop = fakeDesktop();
  desktop.port.listChats = async () => { throw new Error(`EACCES ${ALPHA}`); };
  const { call, warnings } = await setup({ desktop });
  const answer = await call('chats.list');
  assertError(answer, 'internal');
  noPaths(answer);
  assert.deepEqual(warnings, ['[remote] chats.list failed (Error)']);
});

test('events of a turn reach the connections following its chat, without arguments', async () => {
  const desktop = fakeDesktop({ chats: [chat('a1', ALPHA, 10), chat('a2', ALPHA, 20)] });
  const { call, named, events } = await setup({ desktop });
  await call('chat.open', { chatId: 'a1' });
  const run = (chatId, type, payload) => desktop.emit({ kind: 'run', chatId, runId: 'r1', type, payload });

  run('a1', 'delta', { text: 'Hel' });
  run('a1', 'delta', { text: 'lo' });
  run('a2', 'delta', { text: 'not followed' });
  run('a1', 'tool-line', {
    phase: 'done', line: 'Wrote notes.md', tool: 'write_file', callIndex: 2, args: { path: `${ALPHA}/notes.md` },
    permission: { decision: 'allowed', source: 'rule', rule: 'secret-rule' },
    changes: [{ id: 'ab-1', relativePath: 'notes.md', status: 'text', created: true, added: 3, removed: 0 }],
  });
  run('a1', 'progress', { type: 'chat-saved', ok: true });
  run('a1', 'progress', { type: 'phase', phase: 'thinking' });
  run('a1', 'progress', { type: 'run-end' });

  assert.deepEqual(named('chat.delta'), [{ chatId: 'a1', runId: 'r1', text: 'Hel' }, { chatId: 'a1', runId: 'r1', text: 'lo' }]);
  assert.deepEqual(named('chat.tool-line'), [{
    chatId: 'a1', runId: 'r1', phase: 'done', line: 'Wrote notes.md', callIndex: 2, tool: 'write_file',
    permission: { decision: 'allowed', source: 'rule' },
    changes: [{ relativePath: 'notes.md', status: 'text', added: 3, removed: 0 }],
  }]);
  assert.deepEqual(named('chat.progress'), [
    { chatId: 'a1', runId: 'r1', type: 'phase', phase: 'thinking' },
    { chatId: 'a1', runId: 'r1', type: 'run-end' },
  ]);
  noPaths(events);

  await call('chat.close', { chatId: 'a1' });
  run('a1', 'delta', { text: 'after close' });
  assert.equal(named('chat.delta').length, 2);
});

test('on the relay, streamed text is batched per chat and sent before what follows it', async () => {
  const desktop = fakeDesktop({ chats: [chat('a1', ALPHA, 10)] });
  const timers = manualTimers();
  const { call, named, events } = await setup({ desktop, deltaBatchMs: 150, timers });
  await call('chat.open', { chatId: 'a1' });
  const run = (type, payload, runId = 'r1') => desktop.emit({ kind: 'run', chatId: 'a1', runId, type, payload });

  run('delta', { text: 'a' });
  run('delta', { text: 'b' });
  assert.equal(named('chat.delta').length, 0);
  assert.deepEqual(timers.queue.map((t) => t.ms), [150]);
  timers.fire();
  assert.deepEqual(named('chat.delta'), [{ chatId: 'a1', runId: 'r1', text: 'ab' }]);

  run('delta', { text: 'c' });
  run('tool-line', { phase: 'start', line: 'Reading' });
  const order = events.filter((e) => e.method.startsWith('chat.')).map((e) => e.method);
  assert.deepEqual(order.slice(-2), ['chat.delta', 'chat.tool-line']);
  assert.equal(timers.queue.length, 0, 'the timer of a flushed batch is cleared');

  run('delta', { text: 'old run' }, 'r1');
  run('delta', { text: 'new run' }, 'r2');
  assert.deepEqual(named('chat.delta').slice(-1), [{ chatId: 'a1', runId: 'r1', text: 'old run' }]);
});

test('state follows turns and the open workspace, and says nothing of a hidden one', async () => {
  const desktop = fakeDesktop({ chats: [chat('a1', ALPHA, 10), chat('h1', HIDDEN, 10)] });
  const { named } = await setup({ desktop });

  desktop.state.running = new Set(['h1']);
  desktop.emit({ kind: 'run', chatId: 'h1', runId: null, type: 'delta', payload: { text: 'x' } });
  await settle();
  assert.deepEqual(named('state').at(-1), { activeWorkspaceId: 'id-alpha', running: [], busy: true });

  desktop.state.running = new Set(['h1', 'a1']);
  desktop.emit({ kind: 'run', chatId: 'a1', runId: 'r', type: 'progress', payload: { type: 'phase', phase: 'x' } });
  await settle();
  assert.deepEqual(named('state').at(-1), { activeWorkspaceId: 'id-alpha', running: [{ chatId: 'a1', workspaceId: 'id-alpha', state: 'running' }], busy: true });

  desktop.state.running = new Set();
  desktop.emit({ kind: 'run', chatId: 'a1', runId: 'r', type: 'progress', payload: { type: 'run-end' } });
  desktop.emit({ kind: 'run', chatId: 'h1', runId: null, type: 'progress', payload: { type: 'run-end' } });
  await settle();
  assert.deepEqual(named('state').at(-1), { activeWorkspaceId: 'id-alpha', running: [], busy: false });

  const before = named('state').length;
  desktop.state.active = HIDDEN;
  desktop.emit({ kind: 'workspace' });
  await settle();
  assert.deepEqual(named('state').at(-1), { activeWorkspaceId: null, running: [], busy: false });
  desktop.emit({ kind: 'workspace' });
  await settle();
  assert.equal(named('state').length, before + 1, 'a state that did not change is not said again');
  noPaths(named('state'));
});

test('a workspace withdrawn from the release ends what follows its chats', async () => {
  const desktop = fakeDesktop({ chats: [chat('b1', BETA, 10)] });
  const releases = fakeReleases();
  const { call, named } = await setup({ desktop, releases });
  await call('chat.open', { chatId: 'b1' });
  await releases.port.withdraw(BETA);
  await settle();
  desktop.emit({ kind: 'run', chatId: 'b1', runId: 'r', type: 'delta', payload: { text: 'gone' } });
  assert.equal(named('chat.delta').length, 0);
  assertError(await call('chat.open', { chatId: 'b1' }), 'not-found');
});

test('an event the transport cannot carry is followed by session.resync', async () => {
  const desktop = fakeDesktop({ chats: [chat('a1', ALPHA, 10)] });
  const { call, named, outlet } = await setup({ desktop });
  await call('chat.open', { chatId: 'a1' });
  outlet.accept = false;
  desktop.emit({ kind: 'run', chatId: 'a1', runId: 'r', type: 'delta', payload: { text: 'x'.repeat(10) } });
  assert.deepEqual(named('session.resync'), [{ reason: 'dropped' }]);
});

test('closeAll tells every connection why; close stops listening once none is left', async () => {
  const desktop = fakeDesktop({ chats: [chat('a1', ALPHA, 10)] });
  const timers = manualTimers();
  const { dispatcher, connection, call, named } = await setup({ desktop, deltaBatchMs: 150, timers });
  await call('chat.open', { chatId: 'a1' });
  desktop.emit({ kind: 'run', chatId: 'a1', runId: 'r', type: 'delta', payload: { text: 'last words' } });
  dispatcher.closeAll('quit');
  assert.deepEqual(named('chat.delta'), [{ chatId: 'a1', runId: 'r', text: 'last words' }]);
  assert.deepEqual(named('session.closing'), [{ reason: 'quit' }]);
  assert.equal(desktop.listeners.size, 1);
  dispatcher.close(connection, 'bye');
  assert.equal(desktop.listeners.size, 0);
  assertError(await call('chats.list'), 'connection-unknown');
});

test('chat.open never changes the chat on the desktop\'s screen', async () => {
  const desktop = fakeDesktop({ chats: [chat('a1', ALPHA, 10)] });
  const { call } = await setup({ desktop });
  await call('chat.open', { chatId: 'a1' });
  // The fake port has no way to activate a chat; the dispatcher only loaded it.
  assert.deepEqual(desktop.state.loads, ['a1']);
  assert.equal(desktop.state.active, ALPHA);
});

// ---------------------------------------------------------------- step 2: writing

const turnChats = () => [
  chat('a1', ALPHA, 300, [{ role: 'user', content: 'first' }, { role: 'assistant', content: 'answer' }]),
  chat('b1', BETA, 200, [{ role: 'user', content: 'in beta' }]),
  chat('h1', HIDDEN, 100, [{ role: 'user', content: 'hidden' }]),
];

test('message.send starts a turn in a chat of the open workspace and answers with its run and message', async () => {
  const desktop = fakeDesktop({ chats: turnChats() });
  const { call } = await setup({ desktop });
  const answer = await call('message.send', { chatId: 'a1', text: 'next question', clientMessageId: 'c-1' });
  assert.deepEqual(answer.result, { runId: 'uuid-1', messageId: 'm2' });
  // The text and the chat, never a history, a path or a model (§8.1).
  // …and where it came from, for the mark in the chat (#1197).
  assert.deepEqual(desktop.state.turns, [{ connectionId: 'conn-1', chatId: 'a1', text: 'next question', runId: 'uuid-1', origin: { kind: 'relay', client: 'test' } }]);
});

test('a repeated clientMessageId answers again and starts nothing, also on another connection', async () => {
  const desktop = fakeDesktop({ chats: turnChats() });
  const { call, dispatcher, connection } = await setup({ desktop });
  const first = await call('message.send', { chatId: 'a1', text: 'once', clientMessageId: 'c-1' });
  const again = await call('message.send', { chatId: 'a1', text: 'once', clientMessageId: 'c-1' });
  assert.deepEqual(again.result, first.result);
  const other = { ...connection, id: 'conn-2' };
  dispatcher.open(other, { send: () => true });
  const reconnected = await dispatcher.handle(other, { id: 1, method: 'message.send', params: { chatId: 'a1', text: 'once', clientMessageId: 'c-1' } });
  assert.deepEqual(reconnected.result, first.result);
  assert.equal(desktop.state.turns.length, 1);
  // The same id for another chat is a client's mistake, not a repeat.
  assertError(await call('message.send', { chatId: 'b1', text: 'once', clientMessageId: 'c-1' }), 'invalid-params');
});

test('message.send is refused outside the open workspace and unknown outside the released ones', async () => {
  const desktop = fakeDesktop({ chats: turnChats() });
  const { call } = await setup({ desktop });
  // BETA is released but not open at the desktop: its tools would work elsewhere (§7.3).
  assertError(await call('message.send', { chatId: 'b1', text: 'hi', clientMessageId: 'c-1' }), 'refused');
  // HIDDEN is not released: exactly as an unknown chat (§7.5).
  const hidden = await call('message.send', { chatId: 'h1', text: 'hi', clientMessageId: 'c-2' });
  assertError(hidden, 'not-found');
  assert.deepEqual(hidden.error, (await call('message.send', { chatId: 'nope', text: 'hi', clientMessageId: 'c-3' })).error);
  desktop.state.active = BETA;
  assert.ok((await call('message.send', { chatId: 'b1', text: 'hi', clientMessageId: 'c-4' })).result);
  assert.deepEqual(desktop.state.turns.map((t) => t.chatId), ['b1']);
});

test('message.send is busy while the chat runs or waits, and checks its params', async () => {
  const desktop = fakeDesktop({ chats: turnChats() });
  const { call } = await setup({ desktop });
  desktop.state.running.add('a1');
  assertError(await call('message.send', { chatId: 'a1', text: 'hi', clientMessageId: 'c-1' }), 'busy');
  desktop.state.running.clear();
  desktop.state.awaiting.add('a1');
  assertError(await call('message.send', { chatId: 'a1', text: 'hi', clientMessageId: 'c-2' }), 'busy');
  desktop.state.awaiting.clear();
  assertError(await call('message.send', { chatId: 'a1', text: '   ', clientMessageId: 'c-3' }), 'invalid-params');
  assertError(await call('message.send', { chatId: 'a1', text: 'hi' }), 'invalid-params');
  assertError(await call('message.send', { chatId: 'a1', text: 'hi', clientMessageId: 'x'.repeat(65) }), 'invalid-params');
  assertError(await call('message.send', { chatId: 'a1', text: 'x'.repeat(DISPATCHER_LIMITS.maxTextChars + 1), clientMessageId: 'c-4' }), 'too-large');
  assert.equal(desktop.state.turns.length, 0);
});

test('a second send waits for the first turn of a chat to end, and no provider means unavailable', async () => {
  const desktop = fakeDesktop({ chats: turnChats() });
  const { call } = await setup({ desktop });
  const first = await call('message.send', { chatId: 'a1', text: 'one', clientMessageId: 'c-1' });
  // The desktop has not reported the turn as running yet; the dispatcher knows it started it.
  assertError(await call('message.send', { chatId: 'a1', text: 'two', clientMessageId: 'c-2' }), 'busy');
  desktop.emit({ kind: 'run', chatId: 'a1', runId: first.result.runId, type: 'progress', payload: { type: 'run-end' } });
  desktop.state.available = false;
  assertError(await call('message.send', { chatId: 'a1', text: 'two', clientMessageId: 'c-2' }), 'unavailable');
  desktop.state.available = true;
  // A refused send is not remembered: the same id may try again.
  assert.ok((await call('message.send', { chatId: 'a1', text: 'two', clientMessageId: 'c-2' })).result);
});

test('chat.new makes a chat in the open workspace that the first send writes into', async () => {
  const desktop = fakeDesktop({ chats: turnChats() });
  const { call } = await setup({ desktop });
  const made = await call('chat.new');
  assert.deepEqual(made.result, { chatId: 'uuid-1' });
  assert.deepEqual((await call('chat.new', { workspaceId: 'id-alpha' })).result, { chatId: 'uuid-2' });
  assertError(await call('chat.new', { workspaceId: 'id-beta' }), 'refused');
  assertError(await call('chat.new', { workspaceId: 'id-unknown' }), 'not-found');
  const sent = await call('message.send', { chatId: 'uuid-1', text: 'hello', clientMessageId: 'c-1' });
  assert.deepEqual(sent.result, { runId: 'uuid-3', messageId: 'm0' });
  // Not written yet, so not listed either.
  assert.deepEqual((await call('chats.list')).result.chats.map((c) => c.chatId), ['a1', 'b1']);
});

test('the sender of a new chat hears its turn from the first event, without chat.open (#1228)', async () => {
  const desktop = fakeDesktop({ chats: turnChats() });
  const { call, named } = await setup({ desktop });
  const { chatId } = (await call('chat.new')).result;
  // Not saved yet: chat.open cannot find it, so only the send can subscribe.
  assertError(await call('chat.open', { chatId }), 'not-found');
  const { runId } = (await call('message.send', { chatId, text: 'hello', clientMessageId: 'c-1' })).result;
  const run = (type, payload) => desktop.emit({ kind: 'run', chatId, runId, type, payload });

  run('delta', { text: 'Hi' });
  run('tool-line', { phase: 'start', line: 'Reading notes.md', tool: 'read_file', callIndex: 0 });
  run('progress', { type: 'phase', phase: 'thinking' });
  run('progress', { type: 'chat-saved', ok: true, problem: null });
  run('progress', { type: 'run-end' });
  await settle();

  assert.deepEqual(named('chat.delta'), [{ chatId, runId, text: 'Hi' }]);
  assert.deepEqual(named('chat.tool-line').map((e) => e.line), ['Reading notes.md']);
  assert.deepEqual(named('chat.progress').map((e) => e.type), ['phase', 'run-end']);
  assert.deepEqual(named('chat.message'), [], 'the connection that asked knows its question');

  // The subscription is an ordinary one: chat.close ends it.
  await call('chat.close', { chatId });
  desktop.emit({ kind: 'run', chatId, runId: 'r-later', type: 'delta', payload: { text: 'after close' } });
  assert.equal(named('chat.delta').length, 1);
});

test('a send that does not start leaves no subscription behind', async () => {
  const desktop = fakeDesktop({ chats: turnChats() });
  const { call, named } = await setup({ desktop });
  desktop.state.available = false;
  assertError(await call('message.send', { chatId: 'a1', text: 'hi', clientMessageId: 'c-1' }), 'unavailable');
  desktop.emit({ kind: 'run', chatId: 'a1', runId: 'desk-1', type: 'delta', payload: { text: 'from the desktop' } });
  assert.deepEqual(named('chat.delta'), []);

  // A chat the connection already followed stays followed.
  await call('chat.open', { chatId: 'a1' });
  assertError(await call('message.send', { chatId: 'a1', text: 'hi', clientMessageId: 'c-2' }), 'unavailable');
  desktop.emit({ kind: 'run', chatId: 'a1', runId: 'desk-1', type: 'delta', payload: { text: 'still followed' } });
  assert.deepEqual(named('chat.delta').map((e) => e.text), ['still followed']);
});

test('a send counts towards the chats a connection may follow, as chat.open does', async () => {
  const desktop = fakeDesktop({ chats: turnChats() });
  const { call } = await setup({ desktop });
  let refusedAt = -1;
  for (let i = 0; i < 40 && refusedAt < 0; i += 1) {
    const { chatId } = (await call('chat.new')).result;
    const sent = await call('message.send', { chatId, text: 'hi', clientMessageId: `c-${i}` });
    if (sent.error) {
      assertError(sent, 'busy');
      refusedAt = i;
    }
  }
  assert.equal(refusedAt, 32, 'SUBSCRIPTIONS_MAX in remote-dispatcher.js');
  assert.equal(desktop.state.turns.length, 32, 'the refused send started nothing');
  // A chat it already follows takes a send at the limit.
  const followed = desktop.state.turns[0].chatId;
  desktop.emit({ kind: 'run', chatId: followed, runId: 'uuid-2', type: 'progress', payload: { type: 'run-end' } });
  assert.ok((await call('message.send', { chatId: followed, text: 'again', clientMessageId: 'c-again' })).result);
  assertError(await call('chat.open', { chatId: 'a1' }), 'busy');
});

test('chat.new is not-found while the open workspace is not released', async () => {
  const desktop = fakeDesktop({ active: HIDDEN });
  const { call } = await setup({ desktop });
  assertError(await call('chat.new'), 'not-found');
});

test('run.abort stops the turn of a visible chat, and a hidden one is unknown', async () => {
  const desktop = fakeDesktop({ chats: turnChats() });
  const { call } = await setup({ desktop });
  desktop.state.running.add('b1');
  // Stopping is never a loosening: also in a released workspace not open at the desktop.
  assert.deepEqual((await call('run.abort', { chatId: 'b1' })).result, { aborted: true });
  assert.deepEqual((await call('run.abort', { chatId: 'a1' })).result, { aborted: false });
  assertError(await call('run.abort', { chatId: 'h1' }), 'not-found');
  assert.deepEqual(desktop.state.stops, ['b1', 'a1']);
});

test('chat.configuration describes a visible chat, read only and without paths', async () => {
  const desktop = fakeDesktop({ chats: turnChats() });
  const { call } = await setup({ desktop });
  const answer = await call('chat.configuration', { chatId: 'a1' });
  assert.deepEqual(answer.result, {
    model: { label: 'model of a1' },
    mode: 'smart',
    reasoning: 'high',
    reasoningLevels: ['low', 'medium', 'high'],
    skills: [{ name: 'docs', state: 'on' }],
    tools: [{ name: 'shell_execute', on: false }],
  });
  assert.equal('reasoning' in (await call('chat.configuration', { chatId: 'b1' })).result, false);
  assertError(await call('chat.configuration', { chatId: 'h1' }), 'not-found');
  noPaths(answer);
});

test('chat.configuration describes a chat from chat.new before its first question (#1256)', async () => {
  const desktop = fakeDesktop({ chats: turnChats() });
  const releases = fakeReleases();
  const { call } = await setup({ desktop, releases });
  const { chatId } = (await call('chat.new')).result;
  // What the chat would start with, in the workspace chat.new recorded.
  assert.deepEqual((await call('chat.configuration', { chatId })).result, {
    model: { label: `model of ${chatId}` },
    mode: 'smart',
    reasoning: 'high',
    reasoningLevels: ['low', 'medium', 'high'],
    skills: [{ name: 'docs', state: 'on' }],
    tools: [{ name: 'shell_execute', on: false }],
  });
  assertError(await call('chat.configuration', { chatId: 'uuid-unknown' }), 'not-found');
  await releases.port.withdraw(ALPHA);
  assertError(await call('chat.configuration', { chatId }), 'not-found');
});

test('chat.setReasoning keeps a level for a visible chat and refuses anything else (#1304)', async () => {
  const desktop = fakeDesktop({ chats: turnChats() });
  const { call } = await setup({ desktop });
  assert.deepEqual((await call('chat.setReasoning', { chatId: 'a1', level: 'low' })).result, { reasoning: 'low' });
  assert.equal((await call('chat.configuration', { chatId: 'a1' })).result.reasoning, 'low');
  assertError(await call('chat.setReasoning', { chatId: 'a1', level: 'max' }), 'invalid-params');
  assertError(await call('chat.setReasoning', { chatId: 'a1', level: 'LOW ' }), 'invalid-params');
  assertError(await call('chat.setReasoning', { chatId: 'a1', level: 3 }), 'invalid-params');
  assertError(await call('chat.setReasoning', { chatId: 'h1', level: 'low' }), 'not-found');
  assert.deepEqual([...desktop.state.levels], [['a1', 'low']]);
});

test('a saved question goes to the other followers as chat.message, marked when a remote asked', async () => {
  const desktop = fakeDesktop({ chats: turnChats() });
  const { call, dispatcher, connection, named } = await setup({ desktop });
  const otherEvents = [];
  const other = { ...connection, id: 'conn-2', client: { name: 'cli', version: '2' } };
  dispatcher.open(other, { send: (event) => { otherEvents.push(event); return true; } });
  await call('chat.open', { chatId: 'a1' });
  await dispatcher.handle(other, { id: 1, method: 'chat.open', params: { chatId: 'a1' } });

  const sent = await call('message.send', { chatId: 'a1', text: 'from the phone', clientMessageId: 'c-1' });
  // The core stored the question with its mark (#1197).
  desktop.state.chats[0].messages.push({ role: 'user', content: 'from the phone', origin: { kind: 'relay', client: 'test' } }, { role: 'assistant', content: '' });
  desktop.emit({ kind: 'run', chatId: 'a1', runId: sent.result.runId, type: 'progress', payload: { type: 'chat-saved', ok: true, problem: null } });
  // The next save of the same turn announces nothing again.
  desktop.emit({ kind: 'run', chatId: 'a1', runId: sent.result.runId, type: 'progress', payload: { type: 'chat-saved', ok: true, problem: null } });
  await settle();
  assert.deepEqual(named('chat.message'), [], 'the connection that asked knows its question');
  const told = otherEvents.filter((e) => e.method === 'chat.message').map((e) => e.params);
  assert.deepEqual(told, [{
    chatId: 'a1',
    message: { messageId: 'm2', role: 'user', text: 'from the phone', origin: { kind: 'relay', client: 'test' } },
  }]);

  // A question asked at the desktop reaches both, without a mark.
  desktop.state.chats[0].messages.push({ role: 'user', content: 'from the desktop' });
  desktop.emit({ kind: 'run', chatId: 'a1', runId: 'desk-1', type: 'progress', payload: { type: 'chat-saved', ok: true, problem: null } });
  // A save that did not go through announces nothing.
  desktop.emit({ kind: 'run', chatId: 'a1', runId: 'desk-2', type: 'progress', payload: { type: 'chat-saved', ok: false, problem: 'failed' } });
  await settle();
  assert.deepEqual(named('chat.message'), [{ chatId: 'a1', message: { messageId: 'm4', role: 'user', text: 'from the desktop' } }]);
});

test('a chat that got its name is chat.updated for its followers, and stays out of the turn events', async () => {
  const desktop = fakeDesktop({ chats: turnChats() });
  const { call, named, events } = await setup({ desktop });
  await call('chat.open', { chatId: 'a1' });
  const before = events.length;
  desktop.emit({ kind: 'run', chatId: 'a1', runId: 'r1', type: 'progress', payload: { type: 'chat-named', title: 'Trip planning' } });
  desktop.emit({ kind: 'run', chatId: 'b1', runId: 'r2', type: 'progress', payload: { type: 'chat-named', title: 'Not followed' } });
  await settle();
  assert.deepEqual(named('chat.updated'), [{ chatId: 'a1', title: 'Trip planning' }]);
  assert.deepEqual(events.slice(before).map((e) => e.method), ['chat.updated'], 'no state, no progress');
});

test('the sentence for the list of workspaces stays at the desktop and looks like no turn (#1680)', async () => {
  const desktop = fakeDesktop({ chats: turnChats() });
  const { call, events } = await setup({ desktop });
  await call('chat.open', { chatId: 'a1' });
  const before = events.length;
  desktop.emit({ kind: 'run', chatId: 'a1', runId: 'r1', type: 'progress', payload: { type: 'chat-recap' } });
  await settle();
  assert.deepEqual(events.slice(before), []);
});

// ---------------------------------------------------------------- step 2c: switching the open workspace

test('workspace.activate opens a released workspace at the desktop, by id', async () => {
  const desktop = fakeDesktop({ chats: turnChats() });
  const { call, named } = await setup({ desktop });
  const answer = await call('workspace.activate', { workspaceId: 'id-beta' });
  assert.deepEqual(answer.result, { workspaceId: 'id-beta' });
  assert.deepEqual(desktop.state.switches, [BETA], 'the path from the release list, never from the client');
  // The open one again is no switch at all.
  assert.deepEqual((await call('workspace.activate', { workspaceId: 'id-beta' })).result, { workspaceId: 'id-beta' });
  assert.equal(desktop.state.switches.length, 1);
  // Writing follows the switch.
  assert.ok((await call('message.send', { chatId: 'b1', text: 'now here', clientMessageId: 'c-1' })).result);
  noPaths(named('state'));
});

test('workspace.activate refuses an unknown or hidden workspace and bad params', async () => {
  const desktop = fakeDesktop({ chats: turnChats() });
  const { call } = await setup({ desktop });
  assertError(await call('workspace.activate', { workspaceId: 'id-hidden' }), 'not-found');
  assertError(await call('workspace.activate', {}), 'invalid-params');
  assertError(await call('workspace.activate', { workspaceId: 42 }), 'invalid-params');
  assert.deepEqual(desktop.state.switches, []);
});

test('workspace.activate is busy while a turn works or waits (R6), and says why', async () => {
  const desktop = fakeDesktop({ chats: turnChats() });
  const { call } = await setup({ desktop });
  desktop.state.running.add('a1');
  const running = await call('workspace.activate', { workspaceId: 'id-beta' });
  assertError(running, 'busy');
  assert.equal(running.error.data.why, 'running');
  desktop.state.running.clear();
  desktop.state.awaiting.add('a1');
  assertError(await call('workspace.activate', { workspaceId: 'id-beta' }), 'busy');
  desktop.state.awaiting.clear();
  // A turn the phone just started counts before the desktop reports it.
  await call('message.send', { chatId: 'a1', text: 'go', clientMessageId: 'c-1' });
  assertError(await call('workspace.activate', { workspaceId: 'id-beta' }), 'busy');
  assert.deepEqual(desktop.state.switches, []);
});

test('workspace.activate passes on what the window answered', async () => {
  const desktop = fakeDesktop({ chats: turnChats() });
  const { call } = await setup({ desktop });
  desktop.state.switchOutcome = 'unsaved';
  const unsaved = await call('workspace.activate', { workspaceId: 'id-beta' });
  assertError(unsaved, 'busy');
  assert.equal(unsaved.error.data.why, 'unsaved-changes', 'a file with unsaved changes is open at the desktop');
  desktop.state.switchOutcome = 'refused';
  assertError(await call('workspace.activate', { workspaceId: 'id-beta' }), 'not-found');
  desktop.state.switchOutcome = 'no-answer';
  const silent = await call('workspace.activate', { workspaceId: 'id-beta' });
  assertError(silent, 'busy');
  assert.equal('why' in silent.error.data, false);
  assert.equal(desktop.state.active, ALPHA, 'nothing switched');
});

// ---------------------------------------------------------------- step 3: cards

/** A card as the window's DTO has it: absolute paths, a reason as descriptors, the wider options. */
const card = (requestId, chatId, root, extra = {}) => ({
  contractVersion: 1,
  requestId,
  chatId,
  tool: 'write_file_text',
  riskClasses: ['write'],
  targets: [{ path: `${root}/notes/todo.md`, kind: 'file', exists: true, sensitive: false }],
  reason: 'fallback',
  reasonParts: [createMessage('approval.reason.askAll')],
  mode: 'smart',
  sessionAllowed: true,
  alwaysAllowed: true,
  sessionScopeLabel: 'this chat',
  checkpoint: 'access',
  preview: { kind: 'diff', text: '+ milk', truncated: false, masked: false, cwd: `${root}/notes` },
  ...extra,
});

test('a connection that takes cards gets those of its chats, with only allow once and deny, and no paths of the workspace', async () => {
  const desktop = fakeDesktop({ chats: turnChats() });
  desktop.state.cards = [card('r1', 'a1', ALPHA), card('r2', 'b1', BETA), card('r3', 'h1', HIDDEN)];
  const { call } = await setup({ desktop, capabilities: ['approvals'] });
  const opened = await call('chat.open', { chatId: 'a1' });
  const [shown] = opened.result.pendingApprovals;
  assert.equal(opened.result.pendingApprovals.length, 1);
  assert.deepEqual(shown.options, ['allow-once', 'deny']);
  assert.deepEqual(shown.targets, [{ path: 'notes/todo.md', kind: 'file', exists: true, sensitive: false }]);
  assert.equal(shown.preview.cwd, 'notes');
  assert.equal(typeof shown.reason, 'string');
  for (const wider of ['sessionAllowed', 'alwaysAllowed', 'sessionScopeLabel', 'workspaceAllowed', 'mode']) {
    assert.equal(wider in shown, false, `${wider} is not offered to a remote`);
  }
  noPaths(opened.result);

  const listed = await call('approval.list');
  assert.deepEqual(listed.result.requests.map((r) => r.requestId).sort(), ['r1', 'r2'], 'not the card of a hidden workspace');
  assert.deepEqual((await call('approval.list', { chatId: 'b1' })).result.requests.map((r) => r.requestId), ['r2']);
  assertError(await call('approval.list', { chatId: 'h1' }), 'not-found');
});

test('a connection without the approvals capability sees no cards and cannot answer', async () => {
  const desktop = fakeDesktop({ chats: turnChats() });
  desktop.state.cards = [card('r1', 'a1', ALPHA)];
  const { call } = await setup({ desktop });
  assert.deepEqual((await call('chat.open', { chatId: 'a1' })).result.pendingApprovals, []);
  assertError(await call('approval.list'), 'refused');
  assertError(await call('approval.respond', { requestId: 'r1', response: 'allow-once' }), 'refused');
  assert.deepEqual(desktop.state.answers, []);
});

test('approval.respond answers a card of a followed chat, naming the connection; anything wider is refused (SEC-6)', async () => {
  const desktop = fakeDesktop({ chats: turnChats() });
  desktop.state.cards = [card('r1', 'a1', ALPHA), card('r2', 'b1', BETA)];
  const { call } = await setup({ desktop, capabilities: ['approvals'] });
  await call('chat.open', { chatId: 'a1' });

  // Not followed: not this connection's card (§7.4).
  assertError(await call('approval.respond', { requestId: 'r2', response: 'allow-once' }), 'not-found');
  assertError(await call('approval.respond', { requestId: 'gone', response: 'deny' }), 'not-found');
  for (const wider of ['allow-session', 'allow-always', 'allow-workspace']) {
    assertError(await call('approval.respond', { requestId: 'r1', response: wider }), 'refused');
  }
  assertError(await call('approval.respond', { requestId: 'r1' }), 'invalid-params');
  assertError(await call('approval.respond', { requestId: 'r1', response: 'deny', sandboxPaths: 'all' }), 'invalid-params');

  const answered = await call('approval.respond', { requestId: 'r1', response: 'allow-once' });
  assert.deepEqual(answered.result, { response: 'allow-once' });
  assert.deepEqual(desktop.state.answers.at(-1), {
    requestId: 'r1', answer: { response: 'allow-once', sandboxPaths: undefined }, by: { kind: 'relay', client: 'test' },
  });
});

test('a sandbox card is answered with the offers as the connection saw them', async () => {
  const desktop = fakeDesktop({ chats: turnChats() });
  desktop.state.cards = [card('r1', 'a1', ALPHA, {
    checkpoint: 'sandbox',
    sandbox: { entries: [{ kind: 'write', target: `${ALPHA}/build/out`, count: 2, folder: true, allow: [`${ALPHA}/build/out`, `${ALPHA}/build`] }] },
  })];
  const { call } = await setup({ desktop, capabilities: ['approvals'] });
  const opened = await call('chat.open', { chatId: 'a1' });
  assert.deepEqual(opened.result.pendingApprovals[0].sandbox.entries[0].allow, ['build/out', 'build']);
  await call('approval.respond', { requestId: 'r1', response: 'allow-once', sandboxPaths: ['build'] });
  assert.deepEqual(desktop.state.answers.at(-1).answer.sandboxPaths, [`${ALPHA}/build`], 'back to the path the card holds');
});

test('cards that go out and are settled reach the connections that follow the chat and take cards', async () => {
  const desktop = fakeDesktop({ chats: turnChats() });
  const { call, named, dispatcher, connection } = await setup({ desktop, capabilities: ['approvals'] });
  const otherEvents = [];
  dispatcher.open({ ...connection, id: 'conn-2', capabilities: [] }, { send: (e) => { otherEvents.push(e); return true; } });
  await call('chat.open', { chatId: 'a1' });
  await dispatcher.handle({ ...connection, id: 'conn-2', capabilities: [] }, { id: 1, method: 'chat.open', params: { chatId: 'a1' } });

  desktop.emit({ kind: 'approval', type: 'request', chatId: 'a1', dto: card('r1', 'a1', ALPHA) });
  desktop.emit({ kind: 'approval', type: 'request', chatId: 'b1', dto: card('r2', 'b1', BETA) });
  desktop.emit({ kind: 'approval', type: 'resolved', requestId: 'r1', chatId: 'a1', response: 'allow-once', invalidated: false, reason: null, by: { kind: 'desktop' } });
  desktop.emit({ kind: 'approval', type: 'resolved', requestId: 'r9', chatId: 'a1', response: null, invalidated: true, reason: 'request_invalidated', by: null });
  await settle();

  assert.deepEqual(named('approval.request').map((r) => [r.requestId, r.options]), [['r1', ['allow-once', 'deny']]]);
  assert.deepEqual(named('approval.resolved'), [
    { requestId: 'r1', chatId: 'a1', response: 'allow-once', invalidated: false, reason: null, by: { kind: 'desktop' } },
    { requestId: 'r9', chatId: 'a1', response: null, invalidated: true, reason: 'request_invalidated' },
  ]);
  assert.equal(otherEvents.some((e) => e.method.startsWith('approval.')), false, 'a connection without the capability hears of no card');
  noPaths(named('approval.request'));
});

test('a chat has someone to answer its cards only while a connection that takes them follows it (#1251)', async () => {
  const desktop = fakeDesktop({ chats: turnChats() });
  const taking = await setup({ desktop, capabilities: ['approvals'] });
  assert.equal(taking.dispatcher.answersCards('a1'), false, 'not before it opens the chat');
  await taking.call('chat.open', { chatId: 'a1' });
  assert.equal(taking.dispatcher.answersCards('a1'), true);
  assert.equal(taking.dispatcher.answersCards('b1'), false, 'only the chats it follows');
  assert.equal(taking.dispatcher.answersCards(null), false);
  await taking.call('chat.close', { chatId: 'a1' });
  assert.equal(taking.dispatcher.answersCards('a1'), false);
  await taking.call('chat.open', { chatId: 'a1' });
  taking.dispatcher.close(taking.connection);
  assert.equal(taking.dispatcher.answersCards('a1'), false, 'nor once it is gone');

  const watching = await setup({ desktop: fakeDesktop({ chats: turnChats() }) });
  await watching.call('chat.open', { chatId: 'a1' });
  assert.equal(watching.dispatcher.answersCards('a1'), false, 'a connection without the capability only watches');
});

test('a knowledge card goes to the phone in full, and only a client that shows it may allow it (#1319)', async () => {
  const knowledgeCard = card('r1', 'a1', ALPHA, {
    knowledge: true,
    knowledgeWarning: true,
    targets: [{ path: `${ALPHA}/AGENTS.md`, kind: 'file', exists: true, sensitive: false, knowledge: 'agents' }],
  });
  const desktop = fakeDesktop({ chats: turnChats() });
  desktop.state.cards = [knowledgeCard];
  const plain = await setup({ desktop, capabilities: ['approvals'] });
  const [shown] = (await plain.call('chat.open', { chatId: 'a1' })).result.pendingApprovals;
  assert.deepEqual(shown.options, ['deny']);
  assert.equal(shown.knowledge, true);
  assert.equal(shown.knowledgeWarning, true);
  assert.equal(shown.targets[0].knowledge, 'agents');
  assertError(await plain.call('approval.respond', { requestId: 'r1', response: 'allow-once' }), 'refused');

  const able = fakeDesktop({ chats: turnChats() });
  able.state.cards = [knowledgeCard];
  const full = await setup({ desktop: able, capabilities: ['approvals', 'knowledge-cards'] });
  const [offered] = (await full.call('chat.open', { chatId: 'a1' })).result.pendingApprovals;
  assert.deepEqual(offered.options, ['allow-once', 'deny']);
  assert.equal((await full.call('approval.respond', { requestId: 'r1', response: 'allow-once' })).result.response, 'allow-once');
});

test('a card that lifts a block of the workspace is only denied on the phone, whatever the phone can show (#1684)', async () => {
  const desktop = fakeDesktop({ chats: turnChats() });
  desktop.state.cards = [card('r1', 'a1', ALPHA, {
    tool: 'propose_config_change', targets: [], preview: undefined, checkpoint: 'config', workspaceAllowed: true,
    config: { kind: 'tool', name: 'shell_execute', enable: true, here: true, label: 'shell_execute' },
    reasonParts: [createMessage('approval.here.elsewhere', { name: 'shell_execute' })],
  })];
  const { call } = await setup({ desktop, capabilities: ['approvals', 'knowledge-cards'] });
  const [shown] = (await call('chat.open', { chatId: 'a1' })).result.pendingApprovals;
  assert.deepEqual(shown.options, ['deny']);
  assert.equal('config' in shown, false, 'or a front end would call it a change for this chat');
  assert.match(shown.reason, /shell_execute.*window of Snotra on the computer|shell_execute.*Fenster von Snotra/);
  assertError(await call('approval.respond', { requestId: 'r1', response: 'allow-once' }), 'refused');
  assert.equal((await call('approval.respond', { requestId: 'r1', response: 'deny' })).result.response, 'deny');
});

test('a rules file changed or removed from the chat, or a file under ~/.snotra, is only denied on the phone (#1495)', async () => {
  const removal = card('r1', 'a1', ALPHA, {
    tool: 'remember', knowledge: true, targets: [],
    knowledgeCard: { kind: 'rule', scope: 'user', entry: '', origin: 'requested', operation: 'remove-file', target: { path: '~/.snotra/rules/x.md', exists: true, file: 'rules' }, alternatives: {} },
  });
  const global = card('r2', 'a1', ALPHA, {
    knowledge: true,
    targets: [{ path: '~/.snotra/rules/x.md', kind: 'file', exists: true, sensitive: false, knowledge: 'rules', knowledgeGlobal: true }],
  });
  const desktop = fakeDesktop({ chats: turnChats() });
  desktop.state.cards = [removal, global];
  const full = await setup({ desktop, capabilities: ['approvals', 'knowledge-cards'] });
  const shown = (await full.call('chat.open', { chatId: 'a1' })).result.pendingApprovals;
  assert.deepEqual(shown.map((entry) => entry.options), [['deny'], ['deny']]);
  assertError(await full.call('approval.respond', { requestId: 'r1', response: 'allow-once' }), 'refused');
  assertError(await full.call('approval.respond', { requestId: 'r2', response: 'allow-once' }), 'refused');
});
