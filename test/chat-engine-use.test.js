'use strict';

// What a turn used, as the engine reports it (#1686): what really ran, its
// delegated tasks included, and nothing that was refused.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { createChatEngine } = require('../src/application/chat/chat-engine');
const { DELEGATE_TASK_TOOL } = require('../src/shared/contracts/delegated-task');
const { formatLine } = require('./helpers/tool-descriptors');

const ROOT = path.resolve('/tmp/snotra-use-root');
const GLAB = '/opt/tools/bin/glab';
const text = (content) => ({ message: { role: 'assistant', content }, finishReason: 'stop', usage: null });
const calls = (...list) => ({
  message: { role: 'assistant', content: null, tool_calls: list.map(([name, args = {}], i) => ({ id: `c${i}`, type: 'function', function: { name, arguments: JSON.stringify(args) } })) },
  finishReason: 'tool_calls',
  usage: null,
});

function makeEngine({ parent, task = [text('done')], mode = 'auto', rules = [], execute = null, onBackgroundTask = undefined }) {
  const seen = { parent: 0, task: 0 };
  const names = ['read_file', 'web_search', 'shell_execute', 'mcp__tickets__read', DELEGATE_TASK_TOOL];
  return createChatEngine({
    llm: {
      async resolveChatTarget() { return { providerId: 'openai', model: 'm' }; },
      async validateTarget() { return null; },
      async prepareSendBundle(target) { return { config: {}, model: target.model, capabilities: {} }; },
      async streamRound({ messages }) {
        const who = messages.some((m) => m.role === 'user' && m.content === 'PART') ? 'task' : 'parent';
        const list = who === 'task' ? task : parent;
        const round = list[Math.min(seen[who]++, list.length - 1)];
        return typeof round === 'function' ? round() : round;
      },
      formatRoundError: (error) => String(error?.message || error),
    },
    tools: {
      getTools: (options) => names.filter((name) => !(options?.disabledNames || []).includes(name)).map((name) => ({ type: 'function', function: { name } })),
      listToolNames: () => names,
      executionOf: (name) => (name === 'shell_execute' ? 'shell' : null),
      buildSystemPrompt: () => 'Tools',
      requiresWorkspace: () => false,
      async plan(tool, args) {
        const sandbox = tool === 'shell_execute' ? { sandbox: { disabled: false, root: ROOT, environment: [] } } : {};
        return { tool, riskClasses: [tool === 'shell_execute' ? 'execute' : 'read'], targets: [], planKey: JSON.stringify([tool, args]), ...sandbox };
      },
      buildTraceEntry: (tool, args, extra = {}) => ({ tool, args, ...extra }),
      formatDisplayLine: (entry, phase) => formatLine(entry, phase, 'en'),
      async execute(tool, args) {
        if (execute) return execute(tool, args);
        return { output: '{"ok":true}', progressEvents: [] };
      },
    },
    preferences: { async read() { return { shellExecutionEnabled: true, pythonExecutionEnabled: true, disabledTools: ['web_search'], workspaceScopes: { [ROOT]: { tools: { on: ['web_search'], off: [] }, mcpServers: { on: ['tickets'], off: [] } } } }; } },
    workspacePaths: { resolveRoot: (raw) => (raw ? path.resolve(raw) : null), resolveSelection: () => null, basename: (p) => path.basename(p) },
    toolPolicy: {
      async read() {
        return { mode, rules, sensitivePathPatterns: [], policyVersion: '1', rulesVersion: 'r', workspaceProgramPaths: { [ROOT]: [GLAB] }, workspaceHosts: { [ROOT]: ['a.example.com:443'] } };
      },
    },
    maxToolRounds: 5,
    ...(onBackgroundTask ? { onBackgroundTask } : {}),
  });
}
const send = (engine) => engine.send({ sessionId: 'w', payload: { chatId: 'c', workspaceRoot: ROOT, messages: [{ role: 'user', content: 'go' }] } });

test('an answer without a call: everything was at hand and nothing used', async () => {
  const { use } = await send(makeEngine({ parent: [text('hi')] }));
  assert.deepEqual(use, { counted: true, used: [], unseen: [], idle: ['tool:web_search', 'server:tickets', `program:${GLAB}`, 'host:a.example.com:443'] });
});

test('what ran counts, a tool that failed as well; what was refused does not', async () => {
  const { use } = await send(makeEngine({
    parent: [calls(['web_search', { query: 'very private words' }], ['mcp__tickets__read']), text('ok')],
    rules: [{ id: 'r1', effect: 'deny', tool: 'mcp__tickets__read', riskClass: null, pathPattern: '**', scope: 'global', root: null, createdAt: 1 }],
    execute: async () => ({ output: '{"error":"no network"}', progressEvents: [] }),
  }));
  assert.deepEqual(use.used, ['tool:web_search']);
  assert.equal(use.idle.includes('server:tickets'), true);
  assert.equal(JSON.stringify(use).includes('private'), false, 'no argument is kept');
});

test('a command counts for its program, and says it cannot tell hosts and folders', async () => {
  const { use } = await send(makeEngine({ parent: [calls(['shell_execute', { command: 'glab mr list' }]), text('ok')] }));
  assert.deepEqual(use.used, ['tool:shell_execute', `program:${GLAB}`]);
  assert.deepEqual(use.unseen, ['host', 'folder']);
});

test('a provider that never answers leaves nothing to count', async () => {
  const result = await send(makeEngine({ parent: [() => { throw new Error('down'); }] }));
  assert.ok(result.error);
  assert.equal('use' in result, false);
});

test('what a delegated task used is the turn\'s use', async () => {
  const { use } = await send(makeEngine({ parent: [calls([DELEGATE_TASK_TOOL, { title: 'Part', prompt: 'PART' }]), text('ok')], task: [calls(['mcp__tickets__read']), text('found')] }));
  assert.deepEqual(use.used, [`tool:${DELEGATE_TASK_TOOL}`, 'tool:mcp__tickets__read', 'server:tickets']);
  assert.equal(use.counted, true);
});

test('a task in the background brings its use, and what stayed unused, with its end', async () => {
  let release = null;
  const gate = new Promise((resolve) => { release = resolve; });
  const ends = [];
  const engine = makeEngine({
    parent: [calls([DELEGATE_TASK_TOOL, { title: 'Part', prompt: 'PART', background: true }]), text('started')],
    task: [async () => { await gate; return calls(['mcp__tickets__read']); }, text('found')],
    onBackgroundTask: (event) => { if (event.type === 'end') ends.push(event); },
  });
  const { use } = await send(engine);
  assert.deepEqual(use, { used: [`tool:${DELEGATE_TASK_TOOL}`], unseen: [] }, 'not known yet what is idle');
  release();
  for (let i = 0; i < 400 && ends.length === 0; i += 1) await new Promise((resolve) => { setTimeout(resolve, 5); });
  assert.equal(ends[0].use.counted, true);
  assert.equal(ends[0].use.used.includes('server:tickets'), true);
  assert.deepEqual(ends[0].use.idle, ['tool:web_search', `program:${GLAB}`, 'host:a.example.com:443']);
});
