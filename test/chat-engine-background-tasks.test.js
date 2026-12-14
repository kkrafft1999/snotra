// Delegated tasks in the background (#1475): the call returns at once, the
// task outlives its turn, reports to main, and stops with its window.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { createChatEngine, CHAT_ENGINE_EVENTS } = require('../src/application/chat/chat-engine');
const { formatLine } = require('./helpers/tool-descriptors');
const { CHAT_PROGRESS_TYPES } = require('../src/shared/contracts/enums');
const { DELEGATE_TASK_TOOL, DELEGATED_TASK_STATUS } = require('../src/shared/contracts/delegated-task');

const ROOT = path.resolve('/tmp/snotra-background-root');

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

const delegate = (id, name, extra = {}) => [id, DELEGATE_TASK_TOOL, { title: `Task ${name}`, prompt: promptOf(name), ...extra }];

function makeEngine({ parent, task, approvals = null, toolPolicy = null, onBackgroundTask = undefined }) {
  const log = [];
  const requests = [];
  const counters = new Map();
  const llm = {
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
    preferences: { async read() { return {}; } },
    workspacePaths: {
      resolveRoot: (raw) => (typeof raw === 'string' && raw ? path.resolve(raw) : null),
      resolveSelection: () => null,
      basename: (abs) => path.basename(abs),
    },
    toolPolicy,
    approvals,
    maxToolRounds: 5,
    ...(onBackgroundTask === undefined ? {} : { onBackgroundTask }),
  });
  return { engine, log, requests };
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


const { createCostEntry } = require('../src/shared/contracts/cost');

const background = (id, name) => delegate(id, name, { background: true });

test('a task in the background: the call returns at once, the turn ends, the task reports its end (#1475)', async () => {
  const reports = [];
  let release = null;
  const gate = new Promise((resolve) => { release = resolve; });
  const events = [];
  const { engine, requests } = makeEngine({
    parent: (index, params) => (index === 0 ? calls([background('c1', 'A')]) : text(`started: ${toolMessagesOf(params)[0].content.slice(0, 40)}`)),
    task: async (_name, index) => {
      if (index === 0) await gate;
      return {
        ...text('answer A'),
        usage: { prompt: 10, completion: 5, total: 15 },
        cost: { entry: createCostEntry({ providerId: 'openai', model: 'gpt-x', usage: { prompt: 10, completion: 5 } }), priceTable: null },
      };
    },
    onBackgroundTask: (event) => reports.push(event),
  });
  const result = await send(engine, events);

  // The turn did not wait: the model heard that the task started.
  assert.match(result.content, /^started: \{"started":true,"task_id":"task-/);
  assert.equal(result.cost, undefined, 'the task\'s cost is not the turn\'s');
  const row = result.toolTrace[0].task;
  assert.equal(row.background, true);
  assert.equal(row.number, 1);
  assert.ok(engine.runningChatIds().has('chat-1'), 'the chat counts as running while its task does');

  release();
  await until(() => reports.some((event) => event.type === 'end'), 'the end report');
  const end = reports.find((event) => event.type === 'end');
  assert.equal(end.chatId, 'chat-1');
  assert.equal(end.sessionId, 'w1');
  assert.equal(end.task.status, DELEGATED_TASK_STATUS.DONE);
  assert.equal(end.task.result, 'answer A');
  assert.equal(end.content, 'answer A');
  assert.equal(end.abandoned, false);
  assert.ok(end.cost, 'the end carries the task\'s cost');
  assert.ok(reports.some((event) => event.type === 'update' && event.task.status === DELEGATED_TASK_STATUS.RUNNING));
  assert.ok(!engine.runningChatIds().has('chat-1'));
  // Two requests of the chat and one of the task: no third chat request waited.
  assert.equal(requests.filter((params) => !taskOf(params)).length, 2);
});

test('without a listener in main, or without a chat, a task runs in the turn as before (#1475)', async () => {
  const { engine } = makeEngine({
    parent: (index) => (index === 0 ? calls([background('c1', 'A')]) : text('done')),
    task: () => text('answer A'),
  });
  const result = await send(engine);
  assert.equal(result.toolTrace[0].task.status, DELEGATED_TASK_STATUS.DONE);
  assert.equal(result.toolTrace[0].task.background, undefined);
});

test('the window going away stops its tasks in the background; they report as abandoned (#1475)', async () => {
  const reports = [];
  const { engine } = makeEngine({
    parent: (index) => (index === 0 ? calls([background('c1', 'A')]) : text('started')),
    task: (_name, _index, params) => new Promise((resolve, reject) => {
      params.abortSignal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
    }),
    onBackgroundTask: (event) => reports.push(event),
  });
  await send(engine);
  await until(() => reports.some((event) => event.type === 'update' && event.task.status === DELEGATED_TASK_STATUS.RUNNING), 'the task to run');
  engine.stopBackgroundTasks('other-window');
  await delay(10);
  assert.ok(!reports.some((event) => event.type === 'end'), 'another window\'s end does not touch it');
  // The chat's own stop does not end it either: it is not part of a turn.
  engine.abort('w1', 'chat-1');
  await delay(10);
  assert.ok(!reports.some((event) => event.type === 'end'));
  engine.stopBackgroundTasks('w1');
  await until(() => reports.some((event) => event.type === 'end'), 'the end report');
  const end = reports.find((event) => event.type === 'end');
  assert.equal(end.abandoned, true);
  assert.equal(end.task.status, DELEGATED_TASK_STATUS.STOPPED);
});

test('the card\'s stop ends a task in the background, and the model is not handed anything (#1475)', async () => {
  const reports = [];
  const { engine } = makeEngine({
    parent: (index) => (index === 0 ? calls([background('c1', 'A')]) : text('started')),
    task: (_name, _index, params) => new Promise((resolve, reject) => {
      params.abortSignal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
    }),
    onBackgroundTask: (event) => reports.push(event),
  });
  const result = await send(engine);
  const taskId = result.toolTrace[0].task.id;
  await until(() => reports.some((event) => event.type === 'update'), 'the task to run');
  assert.equal(engine.stopTask('other-window', taskId), false);
  assert.equal(engine.stopTask('w1', taskId), true);
  await until(() => reports.some((event) => event.type === 'end'), 'the end report');
  const end = reports.find((event) => event.type === 'end');
  assert.equal(end.task.status, DELEGATED_TASK_STATUS.STOPPED);
  assert.equal(end.abandoned, false);
  assert.match(end.content, /stopped this task/);
});

test('tasks in the background are numbered per chat, and share three slots per window (#1475)', async () => {
  const reports = [];
  let release = null;
  const gate = new Promise((resolve) => { release = resolve; });
  let running = 0;
  let most = 0;
  const { engine } = makeEngine({
    parent: (index) => (index === 0
      ? calls([background('c1', 'A'), background('c2', 'B'), background('c3', 'C'), background('c4', 'D')])
      : text('started four')),
    task: async (name) => {
      running += 1;
      most = Math.max(most, running);
      await gate;
      running -= 1;
      return text(`answer ${name}`);
    },
    onBackgroundTask: (event) => reports.push(event),
  });
  const result = await send(engine);
  assert.deepEqual(result.toolTrace.map((entry) => entry.task.number), [1, 2, 3, 4]);
  await until(() => reports.some((event) => event.task.number === 4 && event.task.status === DELEGATED_TASK_STATUS.QUEUED)
    || result.toolTrace[3].task.status === DELEGATED_TASK_STATUS.QUEUED, 'the fourth to wait');
  release();
  await until(() => reports.filter((event) => event.type === 'end').length === 4, 'four ends');
  assert.equal(most, 3);
});

test('while a task runs, the next turn of its chat is told about it (#1525)', async () => {
  const reports = [];
  let release = null;
  const gate = new Promise((resolve) => { release = resolve; });
  const { engine, requests } = makeEngine({
    parent: (index) => {
      if (index === 0) return calls([background('c1', 'A')]);
      if (index === 1) return text('started it');
      return text(`turn ${index}`);
    },
    task: async (_name, index) => {
      if (index === 0) await gate;
      return text('answer A');
    },
    onBackgroundTask: (event) => reports.push(event),
  });
  const parentRequests = () => requests.filter((params) => !taskOf(params));
  const systemOf = (params) => params.messages.find((message) => message.role === 'system')?.content || '';

  await send(engine);
  // The turn that started the task is over; the task itself is not.
  await send(engine);
  const whileRunning = systemOf(parentRequests().at(-1));
  assert.match(whileRunning, /Background tasks running right now/);
  assert.match(whileRunning, /One task you started earlier is still running/);
  assert.match(whileRunning, /Task 1: “Task A”/);
  assert.match(whileRunning, /not another chat, not another agent, not the user/);

  // The sub-agent is not told about itself: it is the task.
  const taskSystem = requests.filter((params) => taskOf(params)).map(systemOf);
  assert.ok(taskSystem.every((text) => !text.includes('Background tasks running right now')));

  release();
  await until(() => reports.some((event) => event.type === 'end'), 'the end report');
  // Once it has ended, the block is gone again.
  await send(engine);
  assert.doesNotMatch(systemOf(parentRequests().at(-1)), /Background tasks running right now/);
});

test('a task of another chat is not named in this one (#1525)', async () => {
  const reports = [];
  let release = null;
  const gate = new Promise((resolve) => { release = resolve; });
  const { engine, requests } = makeEngine({
    parent: (index) => (index === 0 ? calls([background('c1', 'A')]) : text(`turn ${index}`)),
    task: async (_name, index) => {
      if (index === 0) await gate;
      return text('answer A');
    },
    onBackgroundTask: (event) => reports.push(event),
  });
  await send(engine);
  await engine.send({
    sessionId: 'w1',
    payload: { chatId: 'chat-2', workspaceRoot: ROOT, messages: [{ role: 'user', content: 'Something else.' }] },
    onEvent: () => {},
  });
  const last = requests.filter((params) => !taskOf(params)).at(-1);
  assert.doesNotMatch(last.messages.find((message) => message.role === 'system')?.content || '', /Background tasks/);
  release();
  await until(() => reports.some((event) => event.type === 'end'), 'the end report');
});
