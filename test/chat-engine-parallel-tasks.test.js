// Delegated tasks of one round run side by side (#1476): at most three at a
// time, a fourth waits; their results go back in the order the model asked,
// and the other calls of the round keep their place.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { createChatEngine, CHAT_ENGINE_EVENTS } = require('../src/application/chat/chat-engine');
const { formatLine } = require('./helpers/tool-descriptors');
const { CHAT_PROGRESS_TYPES } = require('../src/shared/contracts/enums');
const { DELEGATE_TASK_TOOL, DELEGATED_TASK_STATUS } = require('../src/shared/contracts/delegated-task');

const ROOT = path.resolve('/tmp/snotra-parallel-root');

/** The prompt of task `name`; a sub-agent's request is known by it. */
const promptOf = (name) => `TASK-${name}: do the part of the work called ${name}.`;
const taskOf = (params) => {
  const user = params.messages.find((message) => message.role === 'user');
  const match = /^TASK-(\w+):/.exec(typeof user?.content === 'string' ? user.content : '');
  return match ? match[1] : null;
};

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function makeTools(log) {
  const defs = [{ name: 'read_file_text' }, { name: 'shell_execute' }, { name: DELEGATE_TASK_TOOL }];
  return {
    getTools: () => defs.map((def) => ({ type: 'function', function: { name: def.name } })),
    buildSystemPrompt: () => `Tools: ${defs.map((def) => def.name).join(', ')}`,
    requiresWorkspace: () => false,
    async plan(toolName, args) {
      const riskClasses = [toolName === 'shell_execute' ? 'execute' : 'read'];
      return { tool: toolName, riskClasses, targets: [], planKey: JSON.stringify([toolName, args]) };
    },
    buildTraceEntry: (toolName, args, extra = {}) => ({ tool: toolName, args, ...extra }),
    formatDisplayLine: (entry, phase) => formatLine(entry, phase, 'en'),
    async execute(toolName, args) {
      log.push(`${toolName}:${args.relative_path || args.command}`);
      return { output: `out of ${args.relative_path || args.command}`, progressEvents: [] };
    },
  };
}

const text = (content) => ({ message: { role: 'assistant', content }, finishReason: 'stop', usage: null });

/** One assistant message with several tool calls. */
function calls(list) {
  return {
    message: {
      role: 'assistant',
      content: null,
      tool_calls: list.map(([id, name, args]) => ({ id, type: 'function', function: { name, arguments: JSON.stringify(args) } })),
    },
    finishReason: 'tool_calls',
    usage: null,
  };
}

const delegate = (id, name) => [id, DELEGATE_TASK_TOOL, { title: `Task ${name}`, prompt: promptOf(name) }];

function makeEngine({ parent, task, approvals = null, toolPolicy = null }) {
  const log = [];
  const requests = [];
  const forgotten = [];
  const counters = new Map();
  const llm = {
    forgetChat: (cacheKey) => { forgotten.push(cacheKey); },
    async resolveChatTarget() { return { providerId: 'openai', model: 'gpt-x' }; },
    async validateTarget() { return null; },
    async prepareSendBundle(target) { return { config: {}, model: target.model, providerName: 'Test', capabilities: {} }; },
    async streamRound(params) {
      requests.push(params);
      const name = taskOf(params) || 'parent';
      const index = counters.get(name) || 0;
      counters.set(name, index + 1);
      return name === 'parent' ? parent(index, params) : task(name, index, params);
    },
    formatRoundError: (error) => String(error?.message || error),
  };
  const engine = createChatEngine({
    llm,
    tools: makeTools(log),
    preferences: { async read() { return { shellExecutionEnabled: true, pythonExecutionEnabled: true }; } },
    workspacePaths: {
      resolveRoot: (raw) => (typeof raw === 'string' && raw ? path.resolve(raw) : null),
      resolveSelection: () => null,
      basename: (abs) => path.basename(abs),
    },
    toolPolicy,
    approvals,
    maxToolRounds: 5,
  });
  return { engine, log, requests, forgotten };
}

function send(engine, events = []) {
  return engine.send({
    sessionId: 'w1',
    payload: { chatId: 'chat-1', workspaceRoot: ROOT, messages: [{ role: 'user', content: 'Look into it.' }] },
    onEvent: (event) => events.push(event),
  });
}

const taskEvents = (events) => events
  .filter((event) => event.type === CHAT_ENGINE_EVENTS.PROGRESS && event.payload?.type === CHAT_PROGRESS_TYPES.TASK)
  .map((event) => event.payload.task);

const toolMessagesOf = (params) => params.messages.filter((message) => message.role === 'tool');

async function until(check, what) {
  for (let i = 0; i < 400; i += 1) {
    if (check()) return;
    await delay(5);
  }
  assert.fail(`timed out waiting for ${what}`);
}

test('a task runs on a cache key of its own and gives it up when it ends (#1552)', async () => {
  const { engine, requests, forgotten } = makeEngine({
    parent: (index) => (index === 0
      ? calls([delegate('d1', 'alpha'), delegate('d2', 'beta')])
      : text('Both done.')),
    task: (name) => text(`${name} done`),
  });
  await send(engine);

  const keyOf = (params) => params.cacheKey;
  const chatKeys = requests.filter((params) => !taskOf(params)).map(keyOf);
  const taskKeys = requests.filter((params) => taskOf(params)).map(keyOf);

  assert.deepEqual([...new Set(chatKeys)], ['chat-1'], 'the chat keeps its own key');
  assert.equal(taskKeys.length, 2, 'both tasks asked the model');
  assert.equal(new Set(taskKeys).size, 2, 'and neither borrowed the other\u2019s key');
  for (const key of taskKeys) {
    assert.ok(key.startsWith('chat-1#'), `${key} says which chat it belongs to`);
  }
  // A key that is given up frees what a provider held for it; the chat's own
  // key stays, because the chat goes on.
  assert.deepEqual([...forgotten].sort(), [...taskKeys].sort());
});

test('four tasks of one round: three run at once, the fourth waits, results come back in order (#1476)', async () => {
  let running = 0;
  let most = 0;
  const started = [];
  // Ends in a different order than asked: B first, D last.
  // D waits at least B's 20 ms; that gap is what tells its own time from
  // the round's below.
  const takes = { A: 60, B: 20, C: 40, D: 5 };
  const at = {};
  const events = [];
  const { engine, requests } = makeEngine({
    parent: (index) => (index === 0
      ? calls([delegate('c1', 'A'), delegate('c2', 'B'), delegate('c3', 'C'), delegate('c4', 'D')])
      : text('all four done')),
    task: async (name) => {
      started.push(name);
      at[name] = { start: Date.now() };
      running += 1;
      most = Math.max(most, running);
      await delay(takes[name]);
      at[name].end = Date.now();
      running -= 1;
      return text(`answer ${name}`);
    },
  });
  const result = await send(engine, events);

  assert.equal(result.content, 'all four done');
  assert.equal(most, 3, 'never more than three sub-agents at once');
  // D starts only after one of the first three ended — the first to end is B.
  assert.deepEqual(started.slice(0, 3).sort(), ['A', 'B', 'C']);
  assert.equal(started[3], 'D');

  // The model gets the results in the order it asked, under the right ids.
  const second = requests.filter((params) => !taskOf(params))[1];
  assert.deepEqual(
    toolMessagesOf(second).map((message) => [message.tool_call_id, message.content]),
    [['c1', 'answer A'], ['c2', 'answer B'], ['c3', 'answer C'], ['c4', 'answer D']]
  );

  // Each task carries its number; the fourth was shown as waiting first.
  assert.deepEqual(result.toolTrace.map((entry) => [entry.task.number, entry.task.status]), [
    [1, DELEGATED_TASK_STATUS.DONE],
    [2, DELEGATED_TASK_STATUS.DONE],
    [3, DELEGATED_TASK_STATUS.DONE],
    [4, DELEGATED_TASK_STATUS.DONE],
  ]);
  const fourth = taskEvents(events).filter((task) => task.number === 4);
  assert.equal(fourth[0].status, DELEGATED_TASK_STATUS.QUEUED);
  assert.equal(fourth[0].startedAt, undefined, 'a waiting task has not started yet');
  assert.ok(fourth.some((task) => task.status === DELEGATED_TASK_STATUS.RUNNING));
  // A waiting task's time counts from its start, not from the round's:
  // measured from the round it would reach at least from A's start to D's
  // end. Against the clock, not a fixed bound — a busy Windows runner took
  // longer than 40 ms for D's 5 (PR #1627).
  assert.ok(
    result.toolTrace[3].task.durationMs < at.D.end - at.A.start,
    `D took ${result.toolTrace[3].task.durationMs} ms, the round ${at.D.end - at.A.start} ms up to its end`
  );
});

test('the other calls of the round keep their order around the tasks (#1476)', async () => {
  const order = [];
  const { engine, requests, log } = makeEngine({
    parent: (index) => (index === 0
      ? calls([
        ['r1', 'read_file_text', { relative_path: 'before.md' }],
        delegate('c1', 'A'),
        delegate('c2', 'B'),
        ['r2', 'read_file_text', { relative_path: 'after.md' }],
      ])
      : text('done')),
    task: async (name) => {
      order.push(`start ${name}`);
      await delay(10);
      order.push(`end ${name}`);
      return text(`answer ${name}`);
    },
  });
  const originalPush = log.push.bind(log);
  log.push = (line) => {
    order.push(line);
    return originalPush(line);
  };
  await send(engine);

  assert.equal(order[0], 'read_file_text:before.md');
  // Both tasks ran side by side, and the read after them waited for both.
  assert.deepEqual(order.slice(1, 3).sort(), ['start A', 'start B']);
  assert.equal(order[order.length - 1], 'read_file_text:after.md');
  const second = requests.filter((params) => !taskOf(params))[1];
  assert.deepEqual(toolMessagesOf(second).map((message) => message.tool_call_id), ['r1', 'c1', 'c2', 'r2']);
});

test('a single task is not numbered (#1476)', async () => {
  const { engine } = makeEngine({
    parent: (index) => (index === 0 ? calls([delegate('c1', 'A')]) : text('done')),
    task: () => text('answer A'),
  });
  const result = await send(engine);
  assert.equal(result.toolTrace[0].task.number, undefined);
});

test('two tasks asking at once: each card names its task, and one answer leaves the other open (#1476)', async () => {
  const asked = [];
  const approvals = {
    isAvailable: () => true,
    requestApproval({ request }) {
      return new Promise((resolve) => asked.push({ request, resolve }));
    },
  };
  const events = [];
  const { engine, log } = makeEngine({
    parent: (index) => (index === 0 ? calls([delegate('c1', 'A'), delegate('c2', 'B')]) : text('both done')),
    task: (name, index) => (index === 0
      ? calls([[`t-${name}`, 'shell_execute', { command: `make ${name}` }]])
      : text(`answer ${name}`)),
    approvals,
    toolPolicy: { async read() { return { mode: 'smart', rules: [], policyVersion: '1' }; } },
  });
  const done = send(engine, events);

  await until(() => asked.length === 2, 'both cards');
  const [first, second] = [...asked].sort((a, b) => a.request.taskNumber - b.request.taskNumber);
  assert.deepEqual([first.request.task, first.request.taskNumber], ['Task A', 1]);
  assert.deepEqual([second.request.task, second.request.taskNumber], ['Task B', 2]);
  const ids = taskEvents(events);
  const idOf = (number) => ids.find((task) => task.number === number).id;
  assert.equal(first.request.taskId, idOf(1));
  assert.equal(second.request.taskId, idOf(2));
  assert.notEqual(first.request.taskId, second.request.taskId);

  // Both task cards say that they wait for the user.
  const latest = (number) => taskEvents(events).filter((task) => task.number === number).at(-1);
  assert.equal(latest(1).awaiting, true);
  assert.equal(latest(2).awaiting, true);

  // Answering B's card runs B's command and ends B; A still waits.
  second.resolve({ response: 'allow-once' });
  await until(() => latest(2).status === DELEGATED_TASK_STATUS.DONE, 'task B to end');
  assert.deepEqual(log, ['shell_execute:make B']);
  assert.equal(latest(1).status, DELEGATED_TASK_STATUS.RUNNING);
  assert.equal(latest(1).awaiting, true);
  assert.equal(latest(2).awaiting, undefined);

  first.resolve({ response: 'deny' });
  const result = await done;
  assert.equal(result.content, 'both done');
  assert.deepEqual(log, ['shell_execute:make B'], 'the denied command never ran');
  assert.equal(result.toolTrace[0].task.awaiting, undefined);
});

test('a task stopped while it waits never starts, and the model hears so (#1476)', async () => {
  let engineRef = null;
  const events = [];
  const started = [];
  let release = null;
  const gate = new Promise((resolve) => { release = resolve; });
  const { engine, requests } = makeEngine({
    parent: (index) => (index === 0
      ? calls([delegate('c1', 'A'), delegate('c2', 'B'), delegate('c3', 'C'), delegate('c4', 'D')])
      : text('three done')),
    task: async (name) => {
      started.push(name);
      await gate;
      return text(`answer ${name}`);
    },
  });
  engineRef = engine;
  const done = send(engine, events);
  await until(() => taskEvents(events).some((task) => task.number === 4 && task.status === DELEGATED_TASK_STATUS.QUEUED), 'the fourth to wait');
  const waiting = taskEvents(events).find((task) => task.number === 4);
  assert.equal(engineRef.stopTask('w1', waiting.id), true);
  await until(() => taskEvents(events).some((task) => task.number === 4 && task.status === DELEGATED_TASK_STATUS.STOPPED), 'the stop');
  release();
  const result = await done;

  assert.deepEqual(started.sort(), ['A', 'B', 'C']);
  assert.equal(result.content, 'three done');
  const second = requests.filter((params) => !taskOf(params))[1];
  const stopped = toolMessagesOf(second).find((message) => message.tool_call_id === 'c4');
  assert.match(stopped.content, /before it started/);
});

test('the chat\'s stop ends every task of the round, the waiting one too (#1476)', async () => {
  let engineRef = null;
  const events = [];
  const { engine } = makeEngine({
    parent: (index) => (index === 0
      ? calls([delegate('c1', 'A'), delegate('c2', 'B'), delegate('c3', 'C'), delegate('c4', 'D')])
      : text('never')),
    task: (_name, _index, params) => new Promise((resolve, reject) => {
      params.abortSignal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
    }),
  });
  engineRef = engine;
  const done = send(engine, events);
  await until(() => taskEvents(events).some((task) => task.status === DELEGATED_TASK_STATUS.QUEUED), 'a waiting task');
  engineRef.abort('w1', 'chat-1');
  const result = await done;
  assert.equal(result.cancelled, true);
  const last = new Map(taskEvents(events).map((task) => [task.number, task.status]));
  assert.deepEqual([...last.values()], Array(4).fill(DELEGATED_TASK_STATUS.STOPPED));
});
