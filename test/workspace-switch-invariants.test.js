'use strict';

// A workspace switch separates cleanly (#1581, invariants from #1250,
// concept §9). The interpretation, unchanged by #1581: a run is bound to the
// chat and the folder it started in (#320), and a switch does not stop runs
// in the background. So:
//
//  (a) switching during an approval — the card of a run still going stays
//      with its run; approved, the call runs in that run's folder, and the
//      approval never authorises a call in the new folder. Cards of idle chats
//      off screen are voided, as before.
//  (b) switching while a call is queued — it runs later, still in the old
//      folder.
//  (c) switching while a call runs — its result arrives in its own run and
//      chat, never in a run of the new folder.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { createChatEngine } = require('../src/application/chat/chat-engine');
const { createSessionGrants } = require('../src/application/permissions/session-grants');
const { createToolApprovalAdapter } = require('../src/main/adapters/tool-approval-adapter');
const { formatLine: formatToolDisplayLine } = require('./helpers/tool-descriptors');

const A = path.resolve('/tmp/snotra-switch-a');
const B = path.resolve('/tmp/snotra-switch-b');

const text = (content) => ({ message: { role: 'assistant', content }, finishReason: 'stop', usage: null });
const toolCalls = (...calls) => ({
  message: {
    role: 'assistant',
    content: null,
    tool_calls: calls.map(([id, name, args]) => ({ id, type: 'function', function: { name, arguments: JSON.stringify(args) } })),
  },
  finishReason: 'tool_calls',
  usage: null,
});

/** One script per chat: each chat's run plays its own rounds. */
function makeLlm(scripts) {
  const rounds = new Map();
  const sent = new Map();
  return {
    sent,
    async resolveChatTarget() { return { providerId: 'test', model: 'm' }; },
    async validateTarget() { return null; },
    async prepareSendBundle(target) { return { config: {}, model: target.model }; },
    async streamRound({ messages, cacheKey }) {
      // The prompt-cache key is the chat's id (#179).
      const key = cacheKey || 'none';
      const index = rounds.get(key) || 0;
      rounds.set(key, index + 1);
      sent.set(key, messages);
      const script = scripts[key];
      return script[Math.min(index, script.length - 1)];
    },
    formatRoundError: (err) => err?.message || String(err),
  };
}

function makeTools({ hold = null } = {}) {
  const planned = [];
  const executed = [];
  return {
    planned,
    executed,
    getTools: () => [{ type: 'function', function: { name: 'edit_file' } }],
    buildSystemPrompt: () => 'Tools: edit_file',
    async plan(toolName, args, context) {
      planned.push({ path: args.relative_path, workspaceRoot: context.workspaceRoot });
      const targets = [{ path: args.relative_path, kind: 'file', exists: true, version: 'v1', sensitive: false }];
      return { tool: toolName, riskClasses: ['write'], targets, planKey: JSON.stringify([toolName, args, context.workspaceRoot]) };
    },
    buildTraceEntry: (toolName, args, extra = {}) => ({ tool: toolName, args, ...extra }),
    formatDisplayLine: (entry, phase) => formatToolDisplayLine(entry, phase),
    async execute(toolName, args, context) {
      executed.push({ path: args.relative_path, workspaceRoot: context.workspaceRoot });
      if (hold) await hold(args);
      return { output: JSON.stringify({ ok: true, root: context.workspaceRoot }), progressEvents: [] };
    },
  };
}

function makeApprovals() {
  let counter = 0;
  const adapter = createToolApprovalAdapter({
    randomUUID: () => `req-${++counter}`,
    PUSH: { TOOL_APPROVAL_REQUEST: 'request', TOOL_APPROVAL_RESOLVED: 'resolved' },
    log: { warn() {} },
  });
  const cards = [];
  adapter.subscribe('renderer-1', {
    send: (channel, payload) => { if (channel === 'request') cards.push(payload); },
    isDestroyed: () => false,
  });
  return { adapter, cards };
}

const SMART = { async read() { return { mode: 'smart', rules: [], sensitivePathPatterns: [], policyVersion: '1:ok', rulesVersion: 'r1' }; } };
const AUTO = { async read() { return { mode: 'auto', rules: [], sensitivePathPatterns: [], policyVersion: '1:ok', rulesVersion: 'r1' }; } };

function makeEngine({ llm, tools, toolPolicy = SMART, approvals = null, sessionGrants = createSessionGrants() }) {
  return createChatEngine({
    llm,
    tools,
    preferences: { async read() { return {}; } },
    workspacePaths: {
      resolveRoot: (raw) => (typeof raw === 'string' && raw.trim() ? path.resolve(raw.trim()) : null),
      resolveSelection: () => null,
      basename: (p) => path.basename(p),
    },
    toolPolicy,
    approvals,
    sessionGrants,
    maxToolRounds: 4,
  });
}

function send(engine, chatId, root, events = []) {
  return engine.send({
    sessionId: 'renderer-1',
    payload: { messages: [{ role: 'user', content: 'go' }], workspaceRoot: root, chatId },
    onEvent: (event) => events.push(event),
  });
}

const until = async (check) => {
  for (let i = 0; i < 200 && !check(); i += 1) await new Promise((resolve) => setImmediate(resolve));
  assert.ok(check(), 'condition not reached');
};

/**
 * What the composition root does on a switch (create-core.js,
 * `pruneChatScopedPermissions`): cards and session approvals of chats that
 * neither run nor are on screen go.
 */
function switchWorkspace(engine, approvals, sessionGrants, chatOnScreen) {
  const live = new Set(engine.runningChatIds());
  live.add(chatOnScreen);
  approvals.invalidateExceptChats(live, 'request_invalidated');
  sessionGrants.retainChats(live);
}

test('(a) switching during an approval: approved, the call runs in its own folder and authorises nothing in the new one', async () => {
  const { adapter, cards } = makeApprovals();
  const sessionGrants = createSessionGrants();
  const tools = makeTools();
  const llm = makeLlm({
    'chat-a': [toolCalls(['c1', 'edit_file', { relative_path: 'notes.md' }]), text('done in A')],
    'chat-b': [toolCalls(['c1', 'edit_file', { relative_path: 'notes.md' }]), text('done in B')],
  });
  const engine = makeEngine({ llm, tools, approvals: adapter, sessionGrants });

  const runA = send(engine, 'chat-a', A);
  await until(() => cards.length === 1);
  assert.equal(cards[0].chatId, 'chat-a');

  // The user opens folder B; chat B comes on screen. A's run goes on in the background.
  switchWorkspace(engine, adapter, sessionGrants, 'chat-b');
  assert.equal(adapter.pendingCount(), 1, 'the card of a run still going stays with its run');

  // "Allow for this session" on A's card.
  adapter.respond('renderer-1', { requestId: cards[0].requestId, response: 'allow-session' });
  assert.equal((await runA).content, 'done in A');
  assert.deepEqual(tools.executed, [{ path: 'notes.md', workspaceRoot: A }]);

  // The same call in folder B asks for itself: A's approval is bound to A.
  const runB = send(engine, 'chat-b', B);
  await until(() => cards.length === 2);
  assert.equal(cards[1].chatId, 'chat-b');
  adapter.respond('renderer-1', { requestId: cards[1].requestId, response: 'deny' });
  await runB;
  assert.deepEqual(tools.executed, [{ path: 'notes.md', workspaceRoot: A }], 'nothing ran in B');
});

test('(a) the same chat moved to another folder does not inherit its session approval', async () => {
  const { adapter, cards } = makeApprovals();
  const sessionGrants = createSessionGrants();
  const tools = makeTools();
  const call = toolCalls(['c1', 'edit_file', { relative_path: 'notes.md' }]);
  const llm = makeLlm({ 'chat-a': [call, text('done'), call, text('done')] });
  const engine = makeEngine({ llm, tools, approvals: adapter, sessionGrants });

  const first = send(engine, 'chat-a', A);
  await until(() => cards.length === 1);
  adapter.respond('renderer-1', { requestId: cards[0].requestId, response: 'allow-session' });
  await first;

  const second = send(engine, 'chat-a', B);
  await until(() => cards.length === 2);
  adapter.respond('renderer-1', { requestId: cards[1].requestId, response: 'deny' });
  await second;
  assert.deepEqual(tools.executed.map((entry) => entry.workspaceRoot), [A]);
});

test('(a) a card of an idle chat off screen is voided by the switch, as before', async () => {
  const { adapter } = makeApprovals();
  const sessionGrants = createSessionGrants();
  const engine = makeEngine({ llm: makeLlm({}), tools: makeTools(), approvals: adapter, sessionGrants });
  const card = adapter.requestApproval({
    sessionId: 'renderer-1',
    request: { tool: 'edit_file', riskClasses: ['write'], targets: [], mode: 'smart', planKey: 'p', policyVersion: '1:ok', chatId: 'chat-idle' },
  });
  sessionGrants.grant({ scopeKey: 's', tool: 'edit_file', targets: [{ path: 'a.js' }], riskClasses: ['write'], chatId: 'chat-idle' });
  switchWorkspace(engine, adapter, sessionGrants, 'chat-b');
  assert.equal((await card).invalidated, true);
  assert.equal(sessionGrants.count(), 0);
});

test('(b) a call queued behind a card when the folder changes still runs in the old folder', async () => {
  const { adapter, cards } = makeApprovals();
  const sessionGrants = createSessionGrants();
  const tools = makeTools();
  const llm = makeLlm({
    'chat-a': [
      toolCalls(['c1', 'edit_file', { relative_path: 'first.md' }], ['c2', 'edit_file', { relative_path: 'second.md' }]),
      text('done'),
    ],
  });
  const engine = makeEngine({ llm, tools, approvals: adapter, sessionGrants });

  const run = send(engine, 'chat-a', A);
  await until(() => cards.length === 1);
  switchWorkspace(engine, adapter, sessionGrants, 'chat-b');
  adapter.respond('renderer-1', { requestId: cards[0].requestId, response: 'allow-once' });
  await until(() => cards.length === 2);
  assert.equal(cards[1].chatId, 'chat-a', 'the queued call asks in its own chat');
  adapter.respond('renderer-1', { requestId: cards[1].requestId, response: 'allow-once' });
  await run;
  assert.ok(tools.planned.length >= 2);
  assert.ok(tools.planned.every((entry) => entry.workspaceRoot === A), 'every plan, before and after the switch, in A');
  assert.deepEqual(tools.executed, [
    { path: 'first.md', workspaceRoot: A },
    { path: 'second.md', workspaceRoot: A },
  ]);
});

test('(c) a call running when the folder changes delivers its result to its own run and chat, never to the new one', async () => {
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  const tools = makeTools({ hold: (args) => (args.relative_path === 'slow.md' ? held : null) });
  const llm = makeLlm({
    'chat-a': [toolCalls(['c1', 'edit_file', { relative_path: 'slow.md' }]), text('done in A')],
    'chat-b': [text('hello from B')],
  });
  const engine = makeEngine({ llm, tools, toolPolicy: AUTO });

  const eventsA = [];
  const eventsB = [];
  const runA = send(engine, 'chat-a', A, eventsA);
  await until(() => tools.executed.length === 1);

  // The user opens B and starts a chat there while A's call is still running.
  const resultB = await send(engine, 'chat-b', B, eventsB);
  assert.equal(resultB.content, 'hello from B');
  assert.deepEqual([...engine.runningWorkspaceRoots()], [A], 'A\'s run is still bound to A');

  release();
  const resultA = await runA;
  assert.equal(resultA.content, 'done in A');
  // The tool result went back into A's conversation …
  const toolMessage = llm.sent.get('chat-a').find((message) => message.role === 'tool');
  assert.equal(JSON.parse(toolMessage.content).root, A);
  assert.equal(resultA.toolTrace?.length ?? 1, 1);
  // … and only A's run heard of the tool; B's saw none of it.
  const toolEvents = (events) => events.filter((event) => /tool/i.test(event.type));
  assert.ok(toolEvents(eventsA).length > 0);
  assert.deepEqual(toolEvents(eventsB), []);
  assert.equal(llm.sent.get('chat-b').some((message) => message.role === 'tool'), false);
});
