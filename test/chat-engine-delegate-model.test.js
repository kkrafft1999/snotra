// The model a delegated task runs on (#1477): the entry set for tasks, or
// the chat's own; and, where the user allowed it, one the chat's model names.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { createChatEngine, CHAT_ENGINE_EVENTS } = require('../src/application/chat/chat-engine');
const { formatLine } = require('./helpers/tool-descriptors');
const { CHAT_PROGRESS_TYPES } = require('../src/shared/contracts/enums');
const { DELEGATE_TASK_TOOL } = require('../src/shared/contracts/delegated-task');

const ROOT = path.resolve('/tmp/snotra-task-model-root');
const TASK_PROMPT = 'List the files under src/ that read plants.csv.';

const MENU = [
  { presetId: 'big', model: 'gpt-big' },
  { presetId: 'mini', model: 'gpt-mini' },
  { presetId: 'cloud', model: 'cloud-model' },
];

function makeTools() {
  const offers = [];
  const defs = [{ name: 'read_file_text' }, { name: DELEGATE_TASK_TOOL }];
  const visible = ({ disabledNames = [] } = {}) => defs.filter((def) => !disabledNames.includes(def.name));
  return {
    offers,
    getTools: (options) => {
      offers.push(options);
      return visible(options).map((def) => ({ type: 'function', function: { name: def.name } }));
    },
    buildSystemPrompt: (options) => `Tools: ${visible(options).map((def) => def.name).join(', ')}`,
    requiresWorkspace: () => false,
    async plan(toolName, args) {
      return { tool: toolName, riskClasses: ['read'], targets: [], planKey: JSON.stringify([toolName, args]) };
    },
    buildTraceEntry: (toolName, args, extra = {}) => ({ tool: toolName, args, ...extra }),
    formatDisplayLine: (entry, phase) => formatLine(entry, phase, 'en'),
    async execute() {
      return { output: JSON.stringify({ ok: true }), progressEvents: [] };
    },
  };
}

const text = (content) => ({ message: { role: 'assistant', content }, finishReason: 'stop', usage: null });
const call = (id, name, args) => ({
  message: { role: 'assistant', content: null, tool_calls: [{ id, type: 'function', function: { name, arguments: JSON.stringify(args) } }] },
  finishReason: 'tool_calls',
  usage: null,
});
const isTaskRequest = (params) => params.messages.some((message) => message.role === 'user' && message.content === TASK_PROMPT);

/**
 * @param {Record<string, unknown>} taskArgs  what the chat's model passes to delegate_task
 * @param {Record<string, unknown>} prefs
 */
function makeEngine(taskArgs, prefs = {}) {
  const resolved = [];
  const cloudTurns = [];
  const toolResults = [];
  let parentRounds = 0;
  const llm = {
    async resolveChatTarget(params = {}) {
      resolved.push(params);
      const entry = MENU.find((option) => option.presetId === params.presetId);
      return entry
        ? { providerId: 'openai', presetId: entry.presetId, model: entry.model }
        : { providerId: 'openai', presetId: 'big', model: 'gpt-big' };
    },
    async listMenuModels() { return MENU; },
    async validateTarget() { return null; },
    async prepareSendBundle(target) {
      return { config: {}, model: target.model, providerName: 'Test', capabilities: {}, traits: { runsLocally: target.model !== 'cloud-model' } };
    },
    async streamRound(params) {
      if (isTaskRequest(params)) return text('src/plants.js');
      parentRounds += 1;
      if (parentRounds === 1) return call('c1', DELEGATE_TASK_TOOL, { title: 'Find readers', prompt: TASK_PROMPT, ...taskArgs });
      const toolMessage = params.messages.find((message) => message.role === 'tool');
      toolResults.push(toolMessage?.content);
      return text('Done.');
    },
    formatRoundError: (error) => String(error?.message || error),
  };
  const tools = makeTools();
  const engine = createChatEngine({
    llm,
    tools,
    preferences: { async read() { return prefs; } },
    workspacePaths: {
      resolveRoot: (raw) => (typeof raw === 'string' && raw ? path.resolve(raw) : null),
      resolveSelection: () => null,
      basename: (abs) => path.basename(abs),
    },
    onCloudTurn: async (chatId) => { cloudTurns.push(chatId); },
    maxToolRounds: 5,
  });
  return { engine, resolved, cloudTurns, toolResults, tools };
}

async function run(engine) {
  const events = [];
  await engine.send({
    sessionId: 'w1',
    payload: { chatId: 'chat-1', workspaceRoot: ROOT, messages: [{ role: 'user', content: 'Who reads plants.csv?' }] },
    onEvent: (event) => events.push(event),
  });
  const tasks = events
    .filter((event) => event.type === CHAT_ENGINE_EVENTS.PROGRESS && event.payload?.type === CHAT_PROGRESS_TYPES.TASK)
    .map((event) => event.payload.task);
  return { last: tasks.at(-1) };
}

/** The presetId each resolve asked for: the chat's run first, then the task's. */
const presetIds = (resolved) => resolved.map((params) => params.presetId ?? null);

test('without a setting, a task runs on the chat\'s model and the card names it (#1477)', async () => {
  const { engine, resolved, tools } = makeEngine({});
  const { last } = await run(engine);
  assert.deepEqual(presetIds(resolved), [null, null]);
  assert.equal(last.model, 'gpt-big');
  assert.equal(last.status, 'done');
  // No choice allowed: the schema carries no model to pick.
  assert.equal(tools.offers[0].delegateModels, undefined);
});

test('the entry set for tasks is the one the sub-agent runs on (#1477)', async () => {
  const { engine, resolved } = makeEngine({}, { delegatePresetId: 'mini' });
  const { last } = await run(engine);
  assert.deepEqual(presetIds(resolved), [null, 'mini']);
  assert.equal(last.model, 'gpt-mini');
});

test('an entry that is not in the menu leaves the task on the chat\'s model (#1477)', async () => {
  const { engine, resolved } = makeEngine({}, { delegatePresetId: 'gone' });
  const { last } = await run(engine);
  assert.deepEqual(presetIds(resolved), [null, null]);
  assert.equal(last.model, 'gpt-big');
});

test('the chat\'s own entry set for tasks runs as the chat\'s model, with its level (#1477)', async () => {
  const { engine, resolved } = makeEngine({}, { delegatePresetId: 'big' });
  await run(engine);
  assert.deepEqual(presetIds(resolved), [null, null]);
});

test('a model hint is ignored while the user has not allowed a choice (#1477)', async () => {
  const { engine, resolved } = makeEngine({ model: 'gpt-mini' }, {});
  const { last } = await run(engine);
  assert.deepEqual(presetIds(resolved), [null, null]);
  assert.equal(last.model, 'gpt-big');
});

test('with the choice allowed, the schema lists the menu\'s models and a hint picks one (#1477)', async () => {
  const { engine, resolved, tools } = makeEngine({ model: 'gpt-mini' }, { delegateModelChoice: true, delegatePresetId: 'big' });
  const { last } = await run(engine);
  assert.deepEqual(tools.offers[0].delegateModels, ['gpt-big', 'gpt-mini', 'cloud-model']);
  assert.deepEqual(presetIds(resolved), [null, 'mini']);
  assert.equal(last.model, 'gpt-mini');
});

test('a hint outside the menu is refused with the models that may be named (#1477)', async () => {
  const { engine, resolved, toolResults } = makeEngine({ model: 'gpt-huge' }, { delegateModelChoice: true });
  await run(engine);
  // The sub-agent never ran: only the chat's run resolved a target.
  assert.equal(resolved.length, 1);
  const result = JSON.parse(toolResults[0]);
  assert.match(result.error, /"gpt-huge" is not one of the models/);
  assert.match(result.error, /gpt-big, gpt-mini, cloud-model/);
});

test('a task on a cloud model marks a local chat as sent to the cloud (#1477)', async () => {
  const { engine, cloudTurns } = makeEngine({}, { delegatePresetId: 'cloud' });
  await run(engine);
  assert.deepEqual(cloudTurns, ['chat-1']);
});

test('a task on the chat\'s local model marks nothing (#1477)', async () => {
  const { engine, cloudTurns } = makeEngine({});
  await run(engine);
  assert.deepEqual(cloudTurns, []);
});
