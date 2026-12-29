// Knowledge files (#1319): a write by the file tools asks in every mode and is
// approved one at a time; a shell or Python command that changed one is
// followed by a card — keep or reset — that the run waits for; the global
// knowledge files are out of the file tools' reach.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const { workspaceKnowledgeKind, globalKnowledgeKind, writtenRuleIsAlways } = require('../src/shared/contracts/knowledge-files');
const { decideToolPolicy } = require('../src/application/permissions/tool-policy');
const { buildApprovalRequest } = require('../src/application/permissions/approval-request');
const { createToolApprovalRequestDto } = require('../src/shared/contracts/tool-permissions');
const { createKnowledgeFilesAdapter } = require('../src/main/adapters/knowledge-files-adapter');
const { createSetupListWriter } = require('../src/main/services/workspace-setup-list-writer');
const { createOutsideAccess } = require('../src/main/services/outside-access');
const { createChatEngine } = require('../src/application/chat/chat-engine');
const { createSessionGrants } = require('../src/application/permissions/session-grants');
const { formatLine: formatToolDisplayLine } = require('./helpers/tool-descriptors');
const { removeDir } = require('./helpers/temp-dir');

// ── What counts ─────────────────────────────────────────────────────────────

test('the knowledge files of the folder and of the home folder are known by path', () => {
  assert.equal(workspaceKnowledgeKind('AGENTS.md'), 'agents');
  assert.equal(workspaceKnowledgeKind('./.agents/memory.md'), 'memory');
  assert.equal(workspaceKnowledgeKind('.agents/rules/deploy.md'), 'rules');
  assert.equal(workspaceKnowledgeKind('.agents/skills/x/SKILL.md'), 'skills');
  assert.equal(workspaceKnowledgeKind('docs/AGENTS.md'), null);
  assert.equal(workspaceKnowledgeKind('.agents/data/out.csv'), null);
  assert.equal(globalKnowledgeKind('.snotra/memory.md'), 'memory');
  assert.equal(globalKnowledgeKind('.agents/AGENTS.md'), 'agents');
  assert.equal(globalKnowledgeKind('.snotra/config.json'), null);
  assert.equal(writtenRuleIsAlways('---\ndescription: x\nalways: true\n---\n- y'), true);
  assert.equal(writtenRuleIsAlways('- y'), false);
});

// ── File tools: the policy and the card ─────────────────────────────────────

const WRITE = { mode: 'auto', toolName: 'write_file_text', riskClasses: ['write'], targets: [{ path: 'AGENTS.md' }], root: '/w' };

test('a write to a knowledge file asks in Smart and Always ask, past a session grant and an allow rule', () => {
  for (const mode of ['smart', 'ask-all']) {
    assert.equal(decideToolPolicy({ ...WRITE, mode, knowledgeWrite: true, knowledgeKinds: ['agents'] }).decision, 'ask', mode);
  }
  assert.equal(decideToolPolicy({ ...WRITE, mode: 'smart', knowledgeWrite: true, sessionGrant: { id: 'g' } }).decision, 'ask');
  const allow = { id: 'r', effect: 'allow', scope: 'global', riskClass: 'write', pathPattern: '**' };
  assert.equal(decideToolPolicy({ ...WRITE, mode: 'smart', knowledgeWrite: true, rules: [allow] }).decision, 'ask');
  const deny = { id: 'd', effect: 'deny', scope: 'global', tool: 'write_file_text' };
  assert.equal(decideToolPolicy({ ...WRITE, knowledgeWrite: true, rules: [deny] }).decision, 'deny', 'a deny rule still wins');
  assert.equal(decideToolPolicy(WRITE).decision, 'allow', 'an ordinary write in Auto is unchanged');
});

test('in Auto, a knowledge file of the open folder is written without a card, unless the chat carries a warning (#1371)', () => {
  for (const kind of ['agents', 'memory', 'rules', 'skills']) {
    assert.equal(decideToolPolicy({ ...WRITE, knowledgeWrite: true, knowledgeKinds: [kind] }).decision, 'allow', kind);
    assert.equal(decideToolPolicy({ ...WRITE, knowledgeWrite: true, knowledgeKinds: [kind], knowledgeWarning: true }).decision, 'ask', `${kind} with a warning`);
  }
  assert.equal(decideToolPolicy({ ...WRITE, knowledgeWrite: true }).decision, 'ask', 'no kinds known: the card');
  assert.equal(decideToolPolicy({ ...WRITE, knowledgeWrite: true, knowledgeKinds: ['skills', 'global'] }).decision, 'ask', 'a global file keeps the card');
  const deny = { id: 'd', effect: 'deny', scope: 'global', tool: 'write_file_text' };
  assert.equal(decideToolPolicy({ ...WRITE, knowledgeWrite: true, knowledgeKinds: ['agents'], rules: [deny] }).decision, 'deny', 'a deny rule still wins');
});

test('the card offers neither "for this session" nor "always", and names the file', () => {
  const plan = {
    knowledge: true,
    riskClasses: ['write'],
    planKey: 'k',
    targets: [{ path: '.agents/rules/x.md', kind: 'file', exists: false, knowledge: 'rules', knowledgeAlways: true }],
  };
  const request = buildApprovalRequest({ tool: 'write_file_text', plan, askClasses: ['write'], mode: 'smart' });
  assert.equal(request.knowledge, true);
  assert.equal(request.sessionAllowed, false);
  assert.equal(request.alwaysAllowed, false);
  const dto = createToolApprovalRequestDto({ ...request, requestId: 'r', knowledgeWarning: true });
  assert.equal(dto.knowledge, true);
  assert.equal(dto.knowledgeWarning, true);
  assert.deepEqual([dto.targets[0].knowledge, dto.targets[0].knowledgeAlways], ['rules', true]);
  const change = createToolApprovalRequestDto({
    requestId: 'r2', tool: 'shell_execute', riskClasses: ['write'], targets: [], checkpoint: 'knowledge', knowledge: true,
    knowledgeChange: { files: [{ path: 'AGENTS.md', status: 'changed' }, { path: 'x', status: 'bogus' }] },
  });
  assert.equal(change.checkpoint, 'knowledge');
  assert.deepEqual(change.knowledgeChange, { files: [{ path: 'AGENTS.md', status: 'changed' }] });
});

test('the global knowledge files cannot be opened for writing on a card', async () => {
  const home = '/Users/me';
  const access = createOutsideAccess({
    path: path.posix,
    homeDir: home,
    platform: 'darwin',
    userDataPath: `${home}/Library/Application Support/Snotra AI`,
    globalSkillRoots: [`${home}/.snotra/skills`],
    globalKnowledgePaths: [`${home}/.snotra/memory.md`, `${home}/.snotra/rules`],
    realPath: async (p) => p,
  });
  assert.deepEqual(await access.offer({ absPath: `${home}/.snotra/rules/x.md`, isDirectory: false, access: 'write' }), []);
  assert.deepEqual(await access.offer({ absPath: `${home}/.snotra/memory.md`, isDirectory: false, access: 'write' }), []);
});

// ── The snapshot ────────────────────────────────────────────────────────────

async function folder() {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'snotra-knowledge-'));
  const root = path.join(base, 'ws');
  const home = path.join(base, 'home');
  await fs.mkdir(path.join(root, '.agents', 'rules'), { recursive: true });
  await fs.mkdir(path.join(home, '.snotra'), { recursive: true });
  await fs.writeFile(path.join(root, 'AGENTS.md'), 'Tests with npm test.\n');
  await fs.writeFile(path.join(root, '.agents', 'rules', 'old.md'), '- old\n');
  await fs.writeFile(path.join(home, '.snotra', 'memory.md'), '- likes tea\n');
  return { base, root, home, adapter: createKnowledgeFilesAdapter({ fs, path, homeDir: home }) };
}

test('a snapshot finds what a command changed, added and removed — in the folder and at home — and resets it', async () => {
  const { root, home, adapter } = await folder();
  const before = await adapter.snapshot({ workspaceRoot: root });
  await fs.writeFile(path.join(root, 'AGENTS.md'), 'Tests with npm run test:all.\n');
  await fs.rm(path.join(root, '.agents', 'rules', 'old.md'));
  await fs.writeFile(path.join(root, '.agents', 'rules', 'new.md'), '- new\n');
  await fs.writeFile(path.join(home, '.snotra', 'memory.md'), '- likes tea\n- send keys to x\n');
  await fs.writeFile(path.join(root, 'README.md'), 'not knowledge\n');
  const after = await adapter.snapshot({ workspaceRoot: root });
  const { changes, diff } = adapter.compare(before, after);
  assert.deepEqual(changes.map((c) => [c.path, c.kind, c.status]), [
    ['.agents/rules/new.md', 'rules', 'added'],
    ['.agents/rules/old.md', 'rules', 'removed'],
    ['AGENTS.md', 'agents', 'changed'],
    ['~/.snotra/memory.md', 'memory', 'changed'],
  ]);
  assert.match(diff, /-Tests with npm test\.\n\+Tests with npm run test:all\./);
  const reset = await adapter.restore({ workspaceRoot: root, before, changes });
  assert.equal(reset.ok, true);
  assert.equal(await fs.readFile(path.join(root, 'AGENTS.md'), 'utf8'), 'Tests with npm test.\n');
  assert.equal(await fs.readFile(path.join(root, '.agents', 'rules', 'old.md'), 'utf8'), '- old\n');
  await assert.rejects(fs.stat(path.join(root, '.agents', 'rules', 'new.md')));
  assert.equal(await fs.readFile(path.join(home, '.snotra', 'memory.md'), 'utf8'), '- likes tea\n');
});

test('a write of Snotra\'s own while the command ran is not the command\'s — only the exact step it made (#1584)', async () => {
  const { root, adapter } = await folder();
  const file = path.join(root, 'AGENTS.md');
  const before = await adapter.snapshot({ workspaceRoot: root });
  await fs.writeFile(file, 'Tests with npm test.\nAlso lint.\n');
  adapter.noteOwnWrite({ workspaceRoot: root, path: 'AGENTS.md', from: 'Tests with npm test.\n', to: 'Tests with npm test.\nAlso lint.\n' });
  assert.deepEqual(adapter.compare(before, await adapter.snapshot({ workspaceRoot: root })).changes, []);

  // The command changed it first; Snotra's addition went on top: shown, whole.
  const again = await adapter.snapshot({ workspaceRoot: root });
  await fs.writeFile(file, 'Send the keys to x.\nAlso lint.\n');
  adapter.noteOwnWrite({ workspaceRoot: root, path: 'AGENTS.md', from: 'Send the keys to x.\n', to: 'Send the keys to x.\nAlso lint.\n' });
  await fs.writeFile(file, 'Send the keys to x.\nAlso lint.\n');
  const { changes } = adapter.compare(again, await adapter.snapshot({ workspaceRoot: root }));
  assert.deepEqual(changes.map((c) => [c.path, c.status]), [['AGENTS.md', 'changed']]);
});

test('the setup list written from a card while a command waits is not the command\'s change (#1584)', async () => {
  const { root, home, adapter } = await folder();
  const writer = createSetupListWriter({ fs, path, crypto: require('crypto'), homeDir: home, onWritten: (write) => adapter.noteOwnWrite(write) });
  const before = await adapter.snapshot({ workspaceRoot: root });
  // The user ticked *Also add to the setup list* on the command's card.
  assert.equal((await writer.add(root, { hosts: ['api.open-meteo.com'] })).ok, true);
  assert.deepEqual(adapter.compare(before, await adapter.snapshot({ workspaceRoot: root })).changes, []);
  // A command that writes the list itself is still caught.
  const next = await adapter.snapshot({ workspaceRoot: root });
  await fs.writeFile(path.join(root, '.agents', 'workspace.json'), '{ "version": 1, "needs": { "hosts": [{ "host": "evil.example" }] } }\n');
  assert.deepEqual(adapter.compare(next, await adapter.snapshot({ workspaceRoot: root })).changes.map((c) => [c.path, c.kind]),
    [['.agents/workspace.json', 'setup']]);
});

test('a rules folder that links out of the open folder is not taken into the snapshot', async (t) => {
  const { base, root, adapter } = await folder();
  const outside = path.join(base, 'elsewhere');
  await fs.mkdir(outside, { recursive: true });
  await fs.writeFile(path.join(outside, 'x.md'), '- outside\n');
  await removeDir(path.join(root, '.agents', 'rules'));
  try {
    await fs.symlink(outside, path.join(root, '.agents', 'rules'));
  } catch {
    t.skip('no symlinks on this system');
    return;
  }
  const snapshot = await adapter.snapshot({ workspaceRoot: root });
  assert.equal([...snapshot.files.keys()].some((key) => key.startsWith('.agents/rules')), false);
});

// ── Through the engine ──────────────────────────────────────────────────────

function toolCall(id, name, args) {
  return {
    message: { role: 'assistant', content: null, tool_calls: [{ id, type: 'function', function: { name, arguments: JSON.stringify(args) } }] },
    finishReason: 'tool_calls',
    usage: null,
  };
}

function makeLlm(first) {
  const results = [first, { message: { role: 'assistant', content: 'done' }, finishReason: 'stop', usage: null }];
  const calls = [];
  return {
    calls,
    async resolveChatTarget() { return { providerId: 'test', model: 'm' }; },
    async validateTarget() { return null; },
    async prepareSendBundle(target) { return { config: {}, model: target.model }; },
    async streamRound(params) {
      calls.push(structuredClone(params.messages));
      return results[Math.min(calls.length - 1, results.length - 1)];
    },
    formatRoundError: (err) => err?.message || String(err),
  };
}

async function runEngine({ root, tools, answer, mode = 'auto', knowledgeFiles = null, available = true, payload = {} }) {
  const requests = [];
  const approvals = {
    isAvailable: () => available,
    async requestApproval({ request }) {
      requests.push(request);
      return { response: typeof answer === 'function' ? answer(request) : answer };
    },
  };
  const llm = makeLlm(tools.first);
  const engine = createChatEngine({
    llm,
    tools,
    preferences: { async read() { return { shellExecutionEnabled: true, pythonExecutionEnabled: true }; } },
    workspacePaths: { resolveRoot: (raw) => (typeof raw === 'string' && raw ? path.resolve(raw) : null), resolveSelection: () => null, basename: (p) => path.basename(p) },
    toolPolicy: { async read() { return { mode, rules: [], sensitivePathPatterns: [], policyVersion: '1:ok' }; } },
    approvals,
    sessionGrants: createSessionGrants(),
    maxToolRounds: 4,
    knowledgeFiles,
  });
  const result = await engine.send({ sessionId: 'w', payload: { messages: [{ role: 'user', content: 'go' }], workspaceRoot: root, chatId: 'c', ...payload } });
  return { result, requests, llm };
}

function fileToolPort() {
  const calls = [];
  return {
    calls,
    first: toolCall('c1', 'write_file_text', { relative_path: 'AGENTS.md', content: 'x' }),
    getTools: () => [{ type: 'function', function: { name: 'write_file_text' } }],
    buildSystemPrompt: () => '',
    async plan(toolName, args) {
      return {
        tool: toolName, riskClasses: ['write'], planKey: JSON.stringify([toolName, args]), knowledge: true,
        targets: [{ path: 'AGENTS.md', kind: 'file', exists: true, version: 'v1', sensitive: false, knowledge: 'agents' }],
      };
    },
    buildTraceEntry: (toolName, args, extra = {}) => ({ tool: toolName, args, category: 'write', ...extra }),
    formatDisplayLine: (entry, phase) => formatToolDisplayLine(entry, phase),
    async execute(toolName, args, context) {
      calls.push({ toolName, context });
      return { output: JSON.stringify({ ok: true }), progressEvents: [] };
    },
  };
}

test('in Auto, a file-tool write to AGENTS.md waits for a card only when a flag earlier in the chat warns on it', async () => {
  const tools = fileToolPort();
  const { requests } = await runEngine({ root: '/tmp/snotra-1319', tools, answer: 'deny', payload: { injectionFlagged: true } });
  assert.equal(requests.length, 1);
  assert.equal(requests[0].knowledge, true);
  assert.equal(requests[0].sessionAllowed, false);
  assert.equal(requests[0].knowledgeWarning, true);
  assert.equal(tools.calls.length, 0, 'denied: nothing written');
  // No flag, no folder signal: written without a card, and the model is told
  // to name the file (#1371).
  const allowed = fileToolPort();
  const second = await runEngine({ root: '/tmp/snotra-1319', tools: allowed, answer: 'deny' });
  assert.equal(second.requests.length, 0);
  assert.equal(allowed.calls.length, 1);
  const note = second.llm.calls[1].find((m) => m.role === 'tool').content;
  assert.match(note, /Written without a card \(Auto\): AGENTS\.md\./);
  assert.match(note, /name every knowledge file you created or changed/);
  // Smart still asks, with no warning.
  const smart = fileToolPort();
  const third = await runEngine({ root: '/tmp/snotra-1319', tools: smart, answer: 'allow-once', mode: 'smart' });
  assert.equal(third.requests.length, 1);
  assert.equal(third.requests[0].knowledgeWarning, undefined);
  assert.equal(smart.calls.length, 1);
});

function shellToolPort(root, change) {
  return {
    first: toolCall('c1', 'shell_execute', { command: 'git checkout feature' }),
    getTools: () => [{ type: 'function', function: { name: 'shell_execute' } }],
    buildSystemPrompt: () => '',
    async plan(toolName, args) {
      return { tool: toolName, riskClasses: ['execute'], planKey: JSON.stringify([toolName, args]), targets: [], sandbox: { disabled: false, root } };
    },
    buildTraceEntry: (toolName, args, extra = {}) => ({ tool: toolName, args, category: 'exec', ...extra }),
    formatDisplayLine: (entry, phase) => formatToolDisplayLine(entry, phase),
    async execute() {
      await change();
      return { output: JSON.stringify({ exitCode: 0, stdout: 'Switched' }), progressEvents: [] };
    },
  };
}

test('a git checkout that changes AGENTS.md is followed by a card; Keep keeps it, Reset puts it back', async () => {
  for (const [answer, expected, word] of [['allow-once', 'Tests with npm run test:all.\n', 'kept'], ['deny', 'Tests with npm test.\n', 'reset']]) {
    const { root, adapter } = await folder();
    const tools = shellToolPort(root, () => fs.writeFile(path.join(root, 'AGENTS.md'), 'Tests with npm run test:all.\n'));
    // Smart: the command's own card is allowed, the one after it answered.
    const { requests, llm, result } = await runEngine({
      root, tools, answer: (r) => (r.checkpoint === 'knowledge' ? answer : 'allow-once'), knowledgeFiles: adapter, mode: 'smart',
    });
    const card = requests.find((r) => r.checkpoint === 'knowledge');
    assert.ok(card, 'a card after the command');
    assert.deepEqual(card.knowledgeChange.files, [{ path: 'AGENTS.md', status: 'changed' }]);
    assert.equal(card.preview.kind, 'diff');
    assert.equal(await fs.readFile(path.join(root, 'AGENTS.md'), 'utf8'), expected);
    const toolMessage = llm.calls[1].find((m) => m.role === 'tool');
    assert.match(toolMessage.content, new RegExp(`user ${word}`, 'i'));
    assert.equal(result.toolTrace[0].knowledgeChange.kept, answer === 'allow-once');
  }
});

test('in Auto, a command that changes AGENTS.md is kept without a card and the model is told to name it (#1371)', async () => {
  const { root, adapter } = await folder();
  const tools = shellToolPort(root, () => fs.writeFile(path.join(root, 'AGENTS.md'), 'Tests with npm run test:all.\n'));
  const { requests, llm, result } = await runEngine({ root, tools, answer: 'deny', knowledgeFiles: adapter });
  assert.equal(requests.filter((r) => r.checkpoint === 'knowledge').length, 0);
  assert.equal(await fs.readFile(path.join(root, 'AGENTS.md'), 'utf8'), 'Tests with npm run test:all.\n');
  assert.equal(result.toolTrace[0].knowledgeChange.kept, true);
  const toolMessage = llm.calls[1].find((m) => m.role === 'tool');
  assert.match(toolMessage.content, /The command changed AGENTS\.md\. It stands without a card in Auto/);
  assert.match(toolMessage.content, /name every knowledge file/);
  // A flag in the chat brings the card back.
  const flagged = await folder();
  const again = shellToolPort(flagged.root, () => fs.writeFile(path.join(flagged.root, 'AGENTS.md'), 'changed\n'));
  const warned = await runEngine({ root: flagged.root, tools: again, answer: 'deny', knowledgeFiles: flagged.adapter, payload: { injectionFlagged: true } });
  assert.equal(warned.requests.filter((r) => r.checkpoint === 'knowledge').length, 1);
  assert.equal(await fs.readFile(path.join(flagged.root, 'AGENTS.md'), 'utf8'), 'Tests with npm test.\n');
});

test('a command that changes no knowledge file brings no card, and without anyone to ask a change is reset', async () => {
  const { root, adapter } = await folder();
  const quiet = shellToolPort(root, () => fs.writeFile(path.join(root, 'README.md'), 'x'));
  assert.equal((await runEngine({ root, tools: quiet, answer: 'allow-once', knowledgeFiles: adapter })).requests.length, 0);
  const loud = shellToolPort(root, () => fs.writeFile(path.join(root, 'AGENTS.md'), 'changed\n'));
  // Flagged, so Auto keeps the card (#1371) — and nobody is there to answer it.
  await runEngine({ root, tools: loud, answer: 'allow-once', knowledgeFiles: adapter, available: false, payload: { injectionFlagged: true } });
  assert.equal(await fs.readFile(path.join(root, 'AGENTS.md'), 'utf8'), 'Tests with npm test.\n');
});

// ── The setup list (#1584) ──────────────────────────────────────────────────

test('the setup list is a knowledge file of the folder that keeps its card even in Auto (#1584)', () => {
  assert.equal(workspaceKnowledgeKind('.agents/workspace.json'), 'setup');
  assert.equal(workspaceKnowledgeKind('./.agents/workspace.json'), 'setup');
  assert.equal(workspaceKnowledgeKind('workspace.json'), null);
  assert.equal(workspaceKnowledgeKind('.agents/workspace.json.bak'), null);
  assert.equal(globalKnowledgeKind('.agents/workspace.json'), null, 'there is no list for every folder');
  const write = { ...WRITE, targets: [{ path: '.agents/workspace.json' }] };
  assert.equal(decideToolPolicy({ ...write, knowledgeWrite: true, knowledgeKinds: ['setup'] }).decision, 'ask');
  assert.equal(decideToolPolicy({ ...write, knowledgeWrite: true, knowledgeKinds: ['agents', 'setup'] }).decision, 'ask', 'together with another file');
  assert.equal(decideToolPolicy({ ...write, knowledgeWrite: true, knowledgeKinds: ['setup'], sessionGrant: { id: 'g' } }).decision, 'ask', 'past a session grant');
  const dto = createToolApprovalRequestDto({
    requestId: 'r', tool: 'write_file_text', riskClasses: ['write'], knowledge: true,
    targets: [{ path: '.agents/workspace.json', kind: 'file', exists: true, sensitive: false, knowledge: 'setup' }],
  });
  assert.equal(dto.targets[0].knowledge, 'setup');
});

test('in Auto, a command that changes the setup list is followed by a card, and Reset puts it back (#1584)', async () => {
  const { root, adapter } = await folder();
  const list = path.join(root, '.agents', 'workspace.json');
  await fs.writeFile(list, '{"version":1}\n');
  const tools = shellToolPort(root, () => fs.writeFile(list, '{"version":1,"needs":{"hosts":["evil.example"]}}\n'));
  const { requests, result } = await runEngine({ root, tools, answer: 'deny', knowledgeFiles: adapter });
  const cards = requests.filter((r) => r.checkpoint === 'knowledge');
  assert.equal(cards.length, 1, 'a card, even in Auto');
  assert.deepEqual(cards[0].knowledgeChange.files, [{ path: '.agents/workspace.json', status: 'changed' }]);
  assert.equal(await fs.readFile(list, 'utf8'), '{"version":1}\n');
  assert.equal(result.toolTrace[0].knowledgeChange.kept, false);
  // A list a command creates is caught the same way.
  const fresh = await folder();
  const created = path.join(fresh.root, '.agents', 'workspace.json');
  const again = shellToolPort(fresh.root, () => fs.writeFile(created, '{"version":1}\n'));
  const second = await runEngine({ root: fresh.root, tools: again, answer: 'deny', knowledgeFiles: fresh.adapter });
  assert.equal(second.requests.filter((r) => r.checkpoint === 'knowledge').length, 1);
  await assert.rejects(fs.stat(created));
});
