// Delegated tasks (#264): the model hands a job to a sub-agent with
// `delegate_task`; a second loop of the engine runs it with a history of its
// own, and only its answer comes back as the tool result.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { createChatEngine, CHAT_ENGINE_EVENTS } = require('../src/application/chat/chat-engine');
const { formatLine } = require('./helpers/tool-descriptors');
const { createCostEntry, summarizeSessionCost } = require('../src/shared/contracts/cost');
const { CHAT_PROGRESS_TYPES } = require('../src/shared/contracts/enums');
const { DELEGATE_TASK_TOOL, DELEGATED_TASK_LIMITS, DELEGATED_TASK_STATUS } = require('../src/shared/contracts/delegated-task');

const ROOT = path.resolve('/tmp/snotra-task-root');
const TASK_PROMPT = 'Find every call of fetch_url without a timeout and list file:line.';

function makeTools(execute = async () => JSON.stringify({ ok: true })) {
  const calls = [];
  const defs = [
    { name: 'read_file_text' },
    { name: 'shell_execute' },
    { name: DELEGATE_TASK_TOOL },
  ];
  const visible = ({ disabledNames = [] } = {}) => defs.filter((def) => !disabledNames.includes(def.name));
  return {
    calls,
    getTools: (options) => visible(options).map((def) => ({ type: 'function', function: { name: def.name } })),
    buildSystemPrompt: (options) => `Tools: ${visible(options).map((def) => def.name).join(', ')}`,
    requiresWorkspace: () => false,
    async plan(toolName, args) {
      const riskClasses = [toolName === 'shell_execute' ? 'execute' : 'read'];
      return { tool: toolName, riskClasses, targets: [], planKey: JSON.stringify([toolName, args]) };
    },
    buildTraceEntry: (toolName, args, extra = {}) => ({ tool: toolName, args, ...extra }),
    formatDisplayLine: (entry, phase) => formatLine(entry, phase, 'en'),
    async execute(toolName, args, context) {
      calls.push({ toolName, args, context });
      return { output: await execute(toolName, args, context), progressEvents: [] };
    },
  };
}

function text(content, extra = {}) {
  return { message: { role: 'assistant', content }, finishReason: 'stop', usage: null, ...extra };
}

function call(id, name, args, extra = {}) {
  return {
    message: { role: 'assistant', content: null, tool_calls: [{ id, type: 'function', function: { name, arguments: JSON.stringify(args) } }] },
    finishReason: 'tool_calls',
    usage: null,
    ...extra,
  };
}

const priced = (prompt, completion) => ({
  usage: { prompt, completion, total: prompt + completion },
  cost: { entry: createCostEntry({ providerId: 'openai', model: 'gpt-x', usage: { prompt, completion } }), priceTable: null },
});

/** True for a request of the sub-agent: its only user message is the task's prompt. */
const isTaskRequest = (params) => params.messages.some((message) => message.role === 'user' && message.content === TASK_PROMPT);

function makeEngine(script, { tools = makeTools(), approvals = null, toolPolicy = null, maxToolRounds = 5 } = {}) {
  const requests = [];
  const counters = { parent: 0, task: 0 };
  const llm = {
    async resolveChatTarget() { return { providerId: 'openai', model: 'gpt-x' }; },
    async validateTarget() { return null; },
    async prepareSendBundle(target) { return { config: {}, model: target.model, providerName: 'Test', capabilities: {} }; },
    async streamRound(params) {
      requests.push(params);
      const side = isTaskRequest(params) ? 'task' : 'parent';
      const index = counters[side];
      counters[side] += 1;
      return script[side](index, params);
    },
    formatRoundError: (error) => String(error?.message || error),
  };
  const engine = createChatEngine({
    llm,
    tools,
    preferences: { async read() { return { shellExecutionEnabled: true, pythonExecutionEnabled: true }; } },
    workspacePaths: {
      resolveRoot: (raw) => (typeof raw === 'string' && raw ? path.resolve(raw) : null),
      resolveSelection: () => null,
      basename: (abs) => path.basename(abs),
    },
    toolPolicy,
    approvals,
    maxToolRounds,
  });
  return { engine, requests, tools };
}

async function send(engine, events = []) {
  return engine.send({
    sessionId: 'w1',
    payload: { chatId: 'chat-1', workspaceRoot: ROOT, messages: [{ role: 'user', content: 'Which calls lack a timeout?' }] },
    onEvent: (event) => events.push(event),
  });
}

const taskEvents = (events) => events
  .filter((event) => event.type === CHAT_ENGINE_EVENTS.PROGRESS && event.payload?.type === CHAT_PROGRESS_TYPES.TASK)
  .map((event) => event.payload.task);

test('a delegated task returns only its answer; its steps stay out of the chat (#264)', async () => {
  const { engine, requests, tools } = makeEngine({
    parent: (index) => (index === 0
      ? call('c1', DELEGATE_TASK_TOOL, { title: 'Find fetch_url calls', prompt: TASK_PROMPT })
      : text('Two calls lack a timeout.')),
    task: (index) => (index === 0
      ? call('t1', 'read_file_text', { relative_path: 'src/web.js' })
      : text('src/web.js:88 and src/feed.js:41')),
  });
  const events = [];
  const result = await send(engine, events);

  assert.equal(result.content, 'Two calls lack a timeout.');
  // The sub-agent read the file; the chat did not.
  assert.deepEqual(tools.calls.map((entry) => entry.toolName), ['read_file_text']);
  // The chat's second request carries the task's answer as the tool result —
  // and nothing of the sub-agent's read.
  const second = requests.filter((params) => !isTaskRequest(params))[1];
  const toolMessages = second.messages.filter((message) => message.role === 'tool');
  assert.equal(toolMessages.length, 1);
  assert.equal(toolMessages[0].content, 'src/web.js:88 and src/feed.js:41');
  assert.ok(!JSON.stringify(second.messages.filter((message) => message.role !== 'system')).includes('read_file_text'));
  // The sub-agent sees the prompt, not the chat.
  const firstTask = requests.find(isTaskRequest);
  assert.ok(!firstTask.messages.some((message) => message.content === 'Which calls lack a timeout?'));

  // The chat's trace holds one row for the task, with the task on it.
  assert.equal(result.toolTrace.length, 1);
  const { task } = result.toolTrace[0];
  assert.equal(task.status, DELEGATED_TASK_STATUS.DONE);
  assert.equal(task.title, 'Find fetch_url calls');
  assert.equal(task.stepCount, 1);
  assert.equal(task.steps.length, 1);
  assert.match(task.steps[0].line, /src\/web\.js/);
  assert.equal(task.result, 'src/web.js:88 and src/feed.js:41');
  assert.ok(Number.isFinite(task.durationMs));

  // Live: running first, then the step, then done.
  const statuses = taskEvents(events).map((entry) => entry.status);
  assert.equal(statuses[0], DELEGATED_TASK_STATUS.RUNNING);
  assert.equal(statuses.at(-1), DELEGATED_TASK_STATUS.DONE);
  assert.ok(taskEvents(events).some((entry) => entry.current && /src\/web\.js/.test(entry.current)));
  // None of the sub-agent's text or tool lines reaches the chat as its own.
  const toolLines = events.filter((event) => event.type === CHAT_ENGINE_EVENTS.TOOL_LINE);
  assert.ok(toolLines.every((event) => event.payload.tool === DELEGATE_TASK_TOOL));
  assert.ok(!events.some((event) => event.type === CHAT_ENGINE_EVENTS.DELTA));
});

test('a sub-agent cannot delegate: the tool is not offered and a call is refused (#264)', async () => {
  const { engine, requests } = makeEngine({
    parent: (index) => (index === 0
      ? call('c1', DELEGATE_TASK_TOOL, { title: 'Nested', prompt: TASK_PROMPT })
      : text('done')),
    task: (index) => (index === 0
      ? call('t1', DELEGATE_TASK_TOOL, { title: 'Deeper', prompt: 'again' })
      : text('did it myself')),
  });
  const result = await send(engine);
  assert.equal(result.content, 'done');
  const taskRequests = requests.filter(isTaskRequest);
  assert.ok(taskRequests.every((params) => !(params.tools || []).some((def) => def.function.name === DELEGATE_TASK_TOOL)));
  assert.ok(!String(taskRequests[0].messages[0].content).includes(DELEGATE_TASK_TOOL));
  const refusal = taskRequests[1].messages.find((message) => message.role === 'tool');
  assert.match(refusal.content, /cannot start tasks of its own/);
  // Only one task ran: no second loop below the first.
  assert.equal(taskRequests.length, 2);
});

test('the sub-agent asks on the chat\'s cards, naming its task (#264)', async () => {
  const asked = [];
  const approvals = {
    isAvailable: () => true,
    async requestApproval({ request }) {
      asked.push(request);
      return { response: 'allow-once' };
    },
  };
  const { engine, tools } = makeEngine({
    parent: (index) => (index === 0
      ? call('c1', DELEGATE_TASK_TOOL, { title: 'Run the tests', prompt: TASK_PROMPT })
      : text('ok')),
    task: (index) => (index === 0 ? call('t1', 'shell_execute', { command: 'npm test' }) : text('green')),
  }, {
    approvals,
    toolPolicy: { async read() { return { mode: 'smart', rules: [], policyVersion: '1' }; } },
  });
  await send(engine);
  assert.equal(asked.length, 1);
  assert.equal(asked[0].tool, 'shell_execute');
  assert.equal(asked[0].task, 'Run the tests');
  assert.equal(asked[0].chatId, 'chat-1');
  assert.deepEqual(tools.calls.map((entry) => entry.toolName), ['shell_execute']);
});

test('stopping a task ends the sub-agent only; the chat hears it and goes on (#264)', async () => {
  let engineRef = null;
  const events = [];
  const tools = makeTools(async (_name, _args, context) => {
    // The user presses the card's stop while the step runs; the card has
    // the id from the first task event.
    const taskId = taskEvents(events)[0]?.id;
    assert.ok(taskId);
    assert.equal(engineRef.stopTask('other-window', taskId), false);
    assert.equal(engineRef.stopTask('w1', taskId), true);
    await new Promise((resolve) => setTimeout(resolve, 5));
    return context.abortSignal?.aborted ? 'aborted' : 'late';
  });
  const { engine, requests } = makeEngine({
    parent: (index) => (index === 0
      ? call('c1', DELEGATE_TASK_TOOL, { title: 'Slow task', prompt: TASK_PROMPT })
      : text('Understood, I stopped there.')),
    task: () => call('t1', 'read_file_text', { relative_path: 'a.txt' }),
  }, { tools });
  engineRef = engine;
  const result = await send(engine, events);
  const taskId = taskEvents(events)[0].id;
  assert.equal(result.content, 'Understood, I stopped there.');
  assert.equal(result.toolTrace[0].task.status, DELEGATED_TASK_STATUS.STOPPED);
  const toolMessage = requests.filter((params) => !isTaskRequest(params))[1].messages.find((message) => message.role === 'tool');
  assert.match(toolMessage.content, /stopped this task/);
  // A stop after the end finds nothing to stop.
  assert.equal(engine.stopTask('w1', taskId), false);
});

test('stopping the chat stops its task as well (#264)', async () => {
  let engineRef = null;
  const tools = makeTools(async () => {
    engineRef.abort('w1', 'chat-1');
    return 'x';
  });
  const { engine } = makeEngine({
    parent: () => call('c1', DELEGATE_TASK_TOOL, { title: 'Task', prompt: TASK_PROMPT }),
    task: () => call('t1', 'read_file_text', { relative_path: 'a.txt' }),
  }, { tools });
  engineRef = engine;
  const result = await send(engine);
  assert.equal(result.cancelled, true);
  assert.equal(result.toolTrace[0].task.status, DELEGATED_TASK_STATUS.STOPPED);
});

test('the task\'s cost counts for the chat and stands on the task (#264)', async () => {
  const { engine } = makeEngine({
    parent: (index) => (index === 0
      ? call('c1', DELEGATE_TASK_TOOL, { title: 'Task', prompt: TASK_PROMPT }, priced(100, 10))
      : text('done', priced(120, 5))),
    task: () => text('answer', priced(1000, 50)),
  });
  const result = await send(engine);
  const chat = summarizeSessionCost(result.cost);
  const task = summarizeSessionCost(result.toolTrace[0].task.cost);
  assert.equal(task.tokens.input, 1000);
  assert.equal(task.tokens.output, 50);
  assert.equal(chat.tokens.input, 1220);
  assert.equal(chat.tokens.output, 65);
  assert.equal(result.usage.prompt, 1220);
});

test('a failed task, a long answer and a bad call each come back to the model (#264)', async () => {
  const long = 'x'.repeat(DELEGATED_TASK_LIMITS.RESULT_CHARS + 50);
  let round = 0;
  const { engine, requests } = makeEngine({
    parent: (index) => {
      if (index === 0) return call('c1', DELEGATE_TASK_TOOL, { title: '', prompt: TASK_PROMPT });
      if (index === 1) return call('c2', DELEGATE_TASK_TOOL, { title: 'Long', prompt: TASK_PROMPT });
      if (index === 2) return call('c3', DELEGATE_TASK_TOOL, { title: 'Broken', prompt: TASK_PROMPT });
      return text('end');
    },
    task: () => {
      round += 1;
      if (round === 1) return text(long);
      return { error: 'provider down', code: 'api' };
    },
  });
  const result = await send(engine);
  assert.equal(result.content, 'end');
  const last = requests.filter((params) => !isTaskRequest(params)).at(-1);
  const toolResults = last.messages.filter((message) => message.role === 'tool').map((message) => message.content);
  assert.match(toolResults[0], /needs a title and a prompt/);
  assert.ok(toolResults[1].startsWith('x'.repeat(100)));
  assert.match(toolResults[1], /cut to 8000 characters/);
  assert.match(toolResults[2], /The task failed: provider down/);
  assert.equal(result.toolTrace[0].task, undefined);
  assert.equal(result.toolTrace[1].task.status, DELEGATED_TASK_STATUS.DONE);
  assert.equal(result.toolTrace[1].task.result.length, DELEGATED_TASK_LIMITS.RESULT_CHARS);
  assert.equal(result.toolTrace[2].task.status, DELEGATED_TASK_STATUS.FAILED);
  assert.equal(result.toolTrace[2].task.error, 'provider down');
});

test('what a task changed travels with its answer and onto its card (#1525)', async () => {
  // The sub-agent's writing calls report their paths (#348); the task gathers
  // them, so the run that started it can place the changes in its folder.
  const tools = makeTools();
  const plain = tools.execute;
  tools.execute = async (toolName, args, context) => {
    const outcome = await plain(toolName, args, context);
    if (toolName !== 'shell_execute') return outcome;
    const touched = String(args.command).split(' ').slice(1);
    return { ...outcome, fileChanges: touched.map((relativePath) => ({ relativePath })) };
  };
  const { engine, requests } = makeEngine({
    parent: (index) => (index === 0
      ? call('c1', DELEGATE_TASK_TOOL, { title: 'Tidy the notes', prompt: TASK_PROMPT })
      : text('Done.')),
    task: (index) => {
      if (index === 0) return call('t1', 'shell_execute', { command: 'patch notes.md src/web.js' });
      if (index === 1) return call('t2', 'shell_execute', { command: 'patch notes.md docs/readme.md' });
      return text('Tidied up.');
    },
  }, {
    tools,
    approvals: { isAvailable: () => true, async requestApproval() { return { response: 'allow-once' }; } },
    toolPolicy: { async read() { return { mode: 'smart', rules: [], policyVersion: '1' }; } },
  });
  const events = [];
  const result = await send(engine, events);

  // Every path once, in the order it was first touched; the count is exact.
  const { task } = result.toolTrace[0];
  assert.deepEqual(task.files, ['notes.md', 'src/web.js', 'docs/readme.md']);
  assert.equal(task.fileCount, 3);
  // The card had them while the task ran, not only at its end.
  assert.ok(taskEvents(events).some((entry) => entry.status === DELEGATED_TASK_STATUS.RUNNING
    && Array.isArray(entry.files) && entry.files.includes('notes.md')));
  // The answer stays the sub-agent's own text; the files follow it as a line
  // of their own, which is what the chat's model gets as the tool result.
  assert.equal(task.result, 'Tidied up.');
  const toolMessage = requests.filter((params) => !isTaskRequest(params))[1]
    .messages.filter((message) => message.role === 'tool')[0];
  assert.match(toolMessage.content, /^Tidied up\.\n\n\[This task changed 3 files: notes\.md, src\/web\.js, docs\/readme\.md\./);
  assert.match(toolMessage.content, /not the user's, and not another agent's/);
});

test('a task that was stopped still says what it changed (#1525)', async () => {
  // Half-finished work is the kind a run is most likely to stumble over, so
  // the stop carries the paths as well.
  let engineRef = null;
  const events = [];
  const tools = makeTools();
  const plain = tools.execute;
  tools.execute = async (toolName, args, context) => {
    const outcome = await plain(toolName, args, context);
    if (toolName !== 'shell_execute') return outcome;
    const taskId = taskEvents(events)[0]?.id;
    assert.ok(taskId);
    assert.equal(engineRef.stopTask('w1', taskId), true);
    return { ...outcome, fileChanges: [{ relativePath: 'half-done.md' }] };
  };
  const { engine, requests } = makeEngine({
    parent: (index) => (index === 0
      ? call('c1', DELEGATE_TASK_TOOL, { title: 'Half a job', prompt: TASK_PROMPT })
      : text('Stopped, understood.')),
    task: () => call('t1', 'shell_execute', { command: 'patch half-done.md' }),
  }, {
    tools,
    approvals: { isAvailable: () => true, async requestApproval() { return { response: 'allow-once' }; } },
    toolPolicy: { async read() { return { mode: 'smart', rules: [], policyVersion: '1' }; } },
  });
  engineRef = engine;
  const result = await send(engine, events);

  const { task } = result.toolTrace[0];
  assert.equal(task.status, DELEGATED_TASK_STATUS.STOPPED);
  assert.deepEqual(task.files, ['half-done.md']);
  const toolMessage = requests.filter((params) => !isTaskRequest(params))[1]
    .messages.find((message) => message.role === 'tool');
  const reported = JSON.parse(toolMessage.content);
  assert.equal(reported.stopped, true);
  assert.deepEqual(reported.changed_files, ['half-done.md']);
});
