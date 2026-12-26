'use strict';

// Tools, MCP servers and skills per workspace in a run (#1581). What the
// model is offered is the effective set of the run's folder, and "Off here is
// a block, not a hiding place": a call is checked again immediately before it
// runs, against what holds in that folder right then.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { createChatEngine } = require('../src/application/chat/chat-engine');
const { createSessionGrants } = require('../src/application/permissions/session-grants');
const { selectActiveSkills } = require('../src/application/skills/skill-selection');
const { formatLine: formatToolDisplayLine } = require('./helpers/tool-descriptors');

const A = path.resolve('/tmp/snotra-scopes-a');
const B = path.resolve('/tmp/snotra-scopes-b');

const text = (content) => ({ message: { role: 'assistant', content }, finishReason: 'stop', usage: null });
const toolCall = (id, name, args) => ({
  message: { role: 'assistant', content: null, tool_calls: [{ id, type: 'function', function: { name, arguments: JSON.stringify(args) } }] },
  finishReason: 'tool_calls',
  usage: null,
});

/** A provider that plays `results` round by round and keeps what each round was sent. */
function makeLlm(results) {
  const rounds = [];
  return {
    rounds,
    async resolveChatTarget() { return { providerId: 'test', model: 'm' }; },
    async validateTarget() { return null; },
    async prepareSendBundle(target) { return { config: {}, model: target.model }; },
    async streamRound({ messages, tools }) {
      rounds.push({ messages, tools });
      return results[Math.min(rounds.length - 1, results.length - 1)];
    },
    formatRoundError: (err) => err?.message || String(err),
  };
}

function makeTools({ names = ['edit_file', 'web_search', 'mcp__github__issues'], onPlan = null } = {}) {
  const executed = [];
  const offered = [];
  const prepared = [];
  return {
    executed,
    offered,
    prepared,
    async prepare(options) { prepared.push(options?.workspaceRoot ?? null); },
    listToolNames: () => names,
    getTools(options) {
      offered.push([...(options?.disabledNames || [])]);
      return names.filter((name) => !(options?.disabledNames || []).includes(name)).map((name) => ({ type: 'function', function: { name } }));
    },
    buildSystemPrompt: () => 'Tools',
    async plan(toolName, args) {
      if (onPlan) await onPlan(toolName);
      const targets = [{ path: args.relative_path || 'x', kind: 'file', exists: true, version: 'v1', sensitive: false }];
      return { tool: toolName, riskClasses: ['write'], targets, planKey: JSON.stringify([toolName, args]) };
    },
    buildTraceEntry: (toolName, args, extra = {}) => ({ tool: toolName, args, ...extra }),
    formatDisplayLine: (entry, phase) => formatToolDisplayLine(entry, phase),
    async execute(toolName, args, context) {
      executed.push({ toolName, workspaceRoot: context.workspaceRoot });
      return { output: JSON.stringify({ ok: true }), progressEvents: [] };
    },
  };
}

const AUTO = { async read() { return { mode: 'auto', rules: [], sensitivePathPatterns: [], policyVersion: '1:ok', rulesVersion: 'r1' }; } };

function makeEngine({ llm, tools, prefs, toolPolicy = AUTO, approvals = null, skills = null }) {
  return createChatEngine({
    llm,
    tools,
    preferences: { async read() { return structuredClone(prefs); } },
    workspacePaths: {
      resolveRoot: (raw) => (typeof raw === 'string' && raw.trim() ? path.resolve(raw.trim()) : null),
      resolveSelection: () => null,
      basename: (p) => path.basename(p),
    },
    toolPolicy,
    approvals,
    skills,
    sessionGrants: createSessionGrants(),
    maxToolRounds: 4,
  });
}

const send = (engine, root, chatId = 'chat-1') => engine.send({
  sessionId: 'renderer-1',
  payload: { messages: [{ role: 'user', content: 'go' }], workspaceRoot: root, chatId },
});

/** The tool message the model got back for its call. */
function toolResult(llm) {
  const last = llm.rounds[llm.rounds.length - 1].messages;
  const message = [...last].reverse().find((entry) => entry.role === 'tool');
  return message ? JSON.parse(message.content) : null;
}

test('the model is offered the effective set of the run\'s folder', async () => {
  const prefs = {
    shellExecutionEnabled: true,
    pythonExecutionEnabled: true,
    disabledTools: ['web_search'],
    workspaceScopes: { [A]: { tools: { on: ['web_search'], off: ['edit_file'] } } },
  };
  const toolsA = makeTools();
  await send(makeEngine({ llm: makeLlm([text('ok')]), tools: toolsA, prefs }), A);
  assert.deepEqual(toolsA.offered.at(-1).sort(), ['edit_file']);
  assert.deepEqual(toolsA.prepared, [A], 'the MCP servers of the run\'s folder are the ones prepared');

  const toolsB = makeTools();
  await send(makeEngine({ llm: makeLlm([text('ok')]), tools: toolsB, prefs }), B);
  assert.deepEqual(toolsB.offered.at(-1).sort(), ['web_search']);
});

test('the tools of an MCP server not available in the run\'s folder are not offered, and refused when called', async () => {
  const prefs = {
    mcpServers: [{ id: 'github', enabled: true }],
    workspaceScopes: { [A]: { mcpServers: { off: ['github'] } } },
  };
  const tools = makeTools();
  const llm = makeLlm([toolCall('c1', 'mcp__github__issues', {}), text('done')]);
  await send(makeEngine({ llm, tools, prefs }), A);
  assert.ok(tools.offered[0].includes('mcp__github__issues'));
  assert.deepEqual(tools.executed, [], 'the call did not run');
  const result = toolResult(llm);
  assert.equal(result.reason, 'tool_disabled');
  assert.match(result.message, /switched off in this workspace/);

  // In another folder the same server is there.
  const other = makeTools();
  const llmB = makeLlm([toolCall('c1', 'mcp__github__issues', {}), text('done')]);
  await send(makeEngine({ llm: llmB, tools: other, prefs }), B);
  assert.deepEqual(other.executed, [{ toolName: 'mcp__github__issues', workspaceRoot: B }]);
});

test('a tool left out of the folder while the run goes on is refused when it is called (Off here is a block)', async () => {
  const prefs = { workspaceScopes: {} };
  // The user switches edit_file off for this workspace after the run started.
  const tools = makeTools({ onPlan: async () => { prefs.workspaceScopes = { [A]: { tools: { off: ['edit_file'] } } }; } });
  const llm = makeLlm([toolCall('c1', 'edit_file', { relative_path: 'a.js' }), text('done')]);
  await send(makeEngine({ llm, tools, prefs }), A);
  assert.equal(tools.offered[0].includes('edit_file'), false, 'it was offered when the run started');
  assert.deepEqual(tools.executed, []);
  assert.equal(toolResult(llm).reason, 'tool_disabled');
  assert.match(toolResult(llm).message, /switched off in this workspace/);
});

test('a tool left out while its card waited does not run, though the card was approved', async () => {
  const prefs = {};
  const approvals = {
    isAvailable: () => true,
    async requestApproval() {
      prefs.workspaceScopes = { [A]: { tools: { off: ['edit_file'] } } };
      return { response: 'allow-once' };
    },
  };
  const smart = { async read() { return { mode: 'smart', rules: [], sensitivePathPatterns: [], policyVersion: '1:ok', rulesVersion: 'r1' }; } };
  const tools = makeTools();
  const llm = makeLlm([toolCall('c1', 'edit_file', { relative_path: 'a.js' }), text('done')]);
  await send(makeEngine({ llm, tools, prefs, toolPolicy: smart, approvals }), A);
  assert.deepEqual(tools.executed, [], 'the card approved the call, not the tool');
  assert.equal(toolResult(llm).reason, 'tool_disabled');
});

test('a switch-off in another folder leaves a run in this one alone', async () => {
  const prefs = {};
  const tools = makeTools({ onPlan: async () => { prefs.workspaceScopes = { [B]: { tools: { off: ['edit_file'] } } }; } });
  const llm = makeLlm([toolCall('c1', 'edit_file', { relative_path: 'a.js' }), text('done')]);
  await send(makeEngine({ llm, tools, prefs }), A);
  assert.deepEqual(tools.executed, [{ toolName: 'edit_file', workspaceRoot: A }]);
});

test('the run hands the workspace scopes to the skills, so a skill is on or off per folder', async () => {
  const asked = [];
  const skills = { async getActiveSkills(options) { asked.push(options); return []; } };
  const prefs = { workspaceScopes: { [A]: { skills: { off: ['notes'] } } } };
  await send(makeEngine({ llm: makeLlm([text('ok')]), tools: makeTools(), prefs, skills }), A);
  assert.deepEqual(asked[0].workspaceScopes, prefs.workspaceScopes);
  assert.equal(asked[0].workspaceRoot, A);
});

test('skills: Off here takes a global skill out of the folder, even when called by name; Only here adds one', () => {
  const skill = (name, source) => ({ name, source, status: 'available', description: '', path: `/s/${name}`, detail: '', body: 'x' });
  const scanned = [skill('snotra-capabilities', 'system'), skill('notes', 'global'), skill('release', 'workspace-agents')];
  const scopes = { [A]: { skills: { on: ['notes'], off: ['snotra-capabilities'] } } };
  const names = (list) => list.map((entry) => entry.skill.name);

  const inA = selectActiveSkills(scanned, { workspaceKey: A, activeSkills: null, activeWorkspaceSkills: null, workspaceScopes: scopes, invokedSkills: ['snotra-capabilities'] });
  assert.deepEqual(names(inA), ['notes'], 'off here even though called with "/name"');
  const inB = selectActiveSkills(scanned, { workspaceKey: B, activeSkills: null, activeWorkspaceSkills: null, workspaceScopes: scopes });
  assert.deepEqual(names(inB), ['snotra-capabilities']);
  // A folder skill keeps its own list: a global scope entry of the same name does not touch it.
  const folder = selectActiveSkills(scanned, {
    workspaceKey: A, activeSkills: [], activeWorkspaceSkills: { [A]: ['release'] },
    workspaceScopes: { [A]: { skills: { off: ['release'] } } },
  });
  assert.deepEqual(names(folder), ['release']);
});

test('the engine reports the folders its runs work in, for the MCP servers they keep (#1581)', async () => {
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  const llm = makeLlm([text('ok')]);
  const original = llm.streamRound;
  llm.streamRound = async (args) => { await held; return original(args); };
  const engine = makeEngine({ llm, tools: makeTools(), prefs: {} });
  const run = send(engine, A, 'chat-a');
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual([...engine.runningWorkspaceRoots()], [A]);
  release();
  await run;
  assert.deepEqual([...engine.runningWorkspaceRoots()], []);
});

test('a run without a folder is reported as null, so its servers stay on a switch (#1581)', async () => {
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  const llm = makeLlm([text('ok')]);
  const original = llm.streamRound;
  llm.streamRound = async (args) => { await held; return original(args); };
  const engine = makeEngine({ llm, tools: makeTools(), prefs: {} });
  const run = send(engine, null, 'chat-none');
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual([...engine.runningWorkspaceRoots()], [null]);
  release();
  await run;
  assert.deepEqual([...engine.runningWorkspaceRoots()], []);
});

test('preferences that cannot be read fall back on the last good read, never on "nothing is off"', async () => {
  const state = { mode: 'on' };
  const llm = makeLlm([toolCall('c1', 'edit_file', { relative_path: 'a.js' }), toolCall('c2', 'edit_file', { relative_path: 'b.js' }), text('done')]);
  const original = llm.streamRound;
  llm.streamRound = async (args) => {
    // Left out after the run started; from the second round on the file is unreadable.
    state.mode = llm.rounds.length === 0 ? 'off' : 'broken';
    return original(args);
  };
  const tools = makeTools();
  const engine = createChatEngine({
    llm,
    tools,
    preferences: {
      async read() {
        if (state.mode === 'broken') throw new Error('EIO');
        return state.mode === 'off' ? { workspaceScopes: { [A]: { tools: { off: ['edit_file'] } } } } : {};
      },
    },
    workspacePaths: { resolveRoot: (raw) => (typeof raw === 'string' && raw ? path.resolve(raw) : null), resolveSelection: () => null, basename: (p) => path.basename(p) },
    toolPolicy: AUTO,
    sessionGrants: createSessionGrants(),
    maxToolRounds: 4,
  });
  await send(engine, A);
  assert.deepEqual(tools.executed, [], 'neither call runs: the unreadable read keeps the last good one');
  assert.equal(llm.rounds.length, 3, 'the run went on to answer both calls');
  const results = llm.rounds[2].messages.filter((entry) => entry.role === 'tool').map((entry) => JSON.parse(entry.content).reason);
  assert.deepEqual(results, ['tool_disabled', 'tool_disabled']);
});

test('load_skill refuses a global skill left out of the folder after the run started', async () => {
  const prefs = {};
  const skills = {
    async getActiveSkills() {
      return [{ name: 'notes', source: 'global', status: 'available', description: 'Notes', path: '/s/notes', detail: '', body: 'Use notes.' }];
    },
  };
  const llm = makeLlm([toolCall('c1', 'load_skill', { name: 'notes' }), text('done')]);
  const original = llm.streamRound;
  llm.streamRound = async (args) => {
    if (llm.rounds.length === 0) prefs.workspaceScopes = { [A]: { skills: { off: ['notes'] } } };
    return original(args);
  };
  const tools = makeTools({ names: ['load_skill', 'edit_file'] });
  await send(makeEngine({ llm, tools, prefs, skills }), A);
  assert.deepEqual(tools.executed, []);
  assert.equal(toolResult(llm).reason, 'tool_disabled');
  assert.match(toolResult(llm).message, /skill "notes" is switched off in this workspace/);
});

test('load_skill still loads a folder skill: its own list decides, not the workspace scope', async () => {
  const prefs = { workspaceScopes: { [A]: { skills: { off: ['release'] } } } };
  const skills = {
    async getActiveSkills() {
      return [{ name: 'release', source: 'workspace-agents', status: 'available', description: 'Release', path: '/s/release', detail: '', body: 'Ship it.' }];
    },
  };
  const llm = makeLlm([toolCall('c1', 'load_skill', { name: 'release' }), text('done')]);
  const tools = makeTools({ names: ['load_skill'] });
  await send(makeEngine({ llm, tools, prefs, skills }), A);
  assert.notEqual(toolResult(llm)?.reason, 'tool_disabled');
});

test('a tool a read-only server brings while the run goes on is neither listed for loading nor offered (#1685)', async () => {
  const names = ['load_tools', 'mcp__github__list_issues'];
  const tools = makeTools({ names });
  const lists = [];
  tools.listDeferredTools = ({ disabledNames = [] } = {}) => names.filter((name) => name.startsWith('mcp__') && !disabledNames.includes(name));
  const { execute } = tools;
  tools.execute = async (toolName, args, context) => {
    lists.push(context.disabledNames);
    return execute(toolName, args, context);
  };
  // It appears while the call is being planned.
  const { plan } = tools;
  tools.plan = async (...args) => {
    if (!names.includes('mcp__github__close_issue')) names.push('mcp__github__close_issue');
    return plan(...args);
  };
  const prefs = { workspaceScopes: { [A]: { mcpReadOnly: { github: [] } } } };
  const both = ['mcp__github__close_issue', 'mcp__github__list_issues'];
  const llm = makeLlm([toolCall('c1', 'load_tools', { names: both }), text('ok')]);
  await send(makeEngine({ llm, tools, prefs }), A);
  assert.equal(lists[0].includes('mcp__github__close_issue'), true, 'what load_tools goes by');
  assert.deepEqual(llm.rounds[1].tools.map((tool) => tool.function.name), ['load_tools', 'mcp__github__list_issues']);
});
