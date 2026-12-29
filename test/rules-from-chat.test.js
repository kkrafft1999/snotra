// Rules adjusted and removed from the chat, and the file tools writing into
// ~/.snotra behind a card (#1495): `remember` changes a rules file's
// description and `always` without a new entry, removes one entry or the
// whole file; a file-tool write under ~/.snotra waits for the knowledge card
// in every mode. Commands, ~/.agents and Snotra's own storage stay closed.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const { adjustRuleFrontmatter, appendRuleEntry } = require('../src/shared/contracts/knowledge-write');
const { globalKnowledgeKind, globalKnowledgePaths, snotraKnowledgePaths } = require('../src/shared/contracts/knowledge-files');
const { createKnowledgeWriterAdapter } = require('../src/main/adapters/knowledge-writer-adapter');
const { createMemoryAdapter } = require('../src/main/adapters/memory-adapter');
const { createKnowledgeJournal } = require('../src/main/services/knowledge-journal');
const { createToolApprovalRequestDto } = require('../src/shared/contracts/tool-permissions');
const { createFsService } = require('../src/main/services/fs-service');
const { createOutsideAccess } = require('../src/main/services/outside-access');
const { createWorkspaceToolRegistry } = require('../src/application/tools/workspace-tool-registry');
const { createWorkspaceToolAdapter } = require('../src/main/adapters/workspace-tool-adapter');
const { createChatEngine } = require('../src/application/chat/chat-engine');
const { createSessionGrants } = require('../src/application/permissions/session-grants');
const { decideToolPolicy } = require('../src/application/permissions/tool-policy');
const { removeDir } = require('./helpers/temp-dir');

const read = (file) => fs.readFile(file, 'utf8');

// ── The text ────────────────────────────────────────────────────────────────

test('the front matter changes alone: description, always on and off; the body stays byte for byte', () => {
  const file = '---\ndescription: When git talks to github.com\nx: 1\n---\n\n# GitHub\n\n- 2026-12-01 — Use port 443.\n';
  assert.equal(adjustRuleFrontmatter(file, { description: 'When on the VPN' }),
    '---\ndescription: When on the VPN\nx: 1\n---\n\n# GitHub\n\n- 2026-12-01 — Use port 443.\n');
  assert.equal(adjustRuleFrontmatter(file, { always: true }),
    '---\ndescription: When git talks to github.com\nalways: true\nx: 1\n---\n\n# GitHub\n\n- 2026-12-01 — Use port 443.\n');
  assert.equal(adjustRuleFrontmatter('---\ndescription: d\nalways: true\n---\n- a\n', { always: false }), '---\ndescription: d\n---\n- a\n');
  assert.equal(adjustRuleFrontmatter('- a\n', { description: 'd' }), '---\ndescription: d\n---\n\n- a\n');
  assert.equal(adjustRuleFrontmatter(file, {}), file, 'nothing given: nothing changes');
  assert.equal(appendRuleEntry('---\ndescription: d\n---\n\n- a\n', { line: '- b', always: true }), '---\ndescription: d\nalways: true\n---\n\n- a\n- b\n');
});

test('the folders themselves count as global knowledge; ~/.agents is not among what the file tools may write', () => {
  assert.equal(globalKnowledgeKind('.snotra/rules'), 'rules');
  assert.equal(globalKnowledgeKind('.snotra/skills'), 'skills');
  assert.equal(globalKnowledgeKind('.snotra/config.json'), null);
  const home = '/Users/me';
  assert.deepEqual(snotraKnowledgePaths(path.posix, home), [
    '/Users/me/.snotra/memory.md', '/Users/me/.snotra/AGENTS.md', '/Users/me/.snotra/rules', '/Users/me/.snotra/skills',
  ]);
  const closed = globalKnowledgePaths(path.posix, home);
  for (const p of snotraKnowledgePaths(path.posix, home)) assert.ok(closed.includes(p), `${p} stays closed to commands`);
  assert.ok(closed.includes('/Users/me/.agents/rules'));
});

// ── The writer ──────────────────────────────────────────────────────────────

async function writer({ trash = true } = {}) {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'snotra-1495-'));
  const root = path.join(base, 'ws');
  const home = path.join(base, 'home');
  await fs.mkdir(path.join(home, '.snotra', 'rules'), { recursive: true });
  await fs.mkdir(path.join(root, '.agents', 'rules'), { recursive: true });
  const fakeOs = { homedir: () => home };
  const journal = createKnowledgeJournal({ fs, path, file: path.join(base, 'journal.json'), homeDir: home });
  const memory = createMemoryAdapter({ fs, path, os: fakeOs, isSelfMemoryAllowed: async () => true, getLocale: () => 'en' });
  const trashDir = path.join(base, 'trash');
  await fs.mkdir(trashDir);
  const moveToTrash = trash === true ? (file) => fs.rename(file, path.join(trashDir, path.basename(file))) : trash;
  const port = createKnowledgeWriterAdapter({ fs, path, os: fakeOs, memory, isSelfMemoryAllowed: async () => true, getLocale: () => 'en', journal, moveToTrash });
  const userRule = path.join(home, '.snotra', 'rules', 'github-ssh.md');
  await fs.writeFile(userRule, '---\ndescription: When git talks to github.com\n---\n\n- 2026-12-01 — Use ssh.github.com on port 443.\n- 2026-12-02 — Never change ~/.ssh/config.\n');
  const folderRule = path.join(root, '.agents', 'rules', 'deploy.md');
  await fs.writeFile(folderRule, '---\ndescription: When you deploy\nalways: true\n---\n\n- Deploy on Fridays never.\n');
  return { base, root, home, port, journal, userRule, folderRule, trashDir };
}

const RULE = { kind: 'rule', text: '', origin: 'requested' };

test('the condition of a global rule changes without a new entry, through describe and write; nothing else in the file', async (t) => {
  const { base, root, port, userRule } = await writer();
  t.after(() => removeDir(base));
  const request = { ...RULE, scope: 'user', workspaceRoot: root, topic: 'github-ssh', description: 'When git talks to github.com over SSH and the user is on the VPN' };
  const before = await read(userRule);
  const described = await port.describe(request);
  assert.equal(described.refusal, undefined);
  assert.equal(described.operation, 'adjust');
  assert.deepEqual(described.target, { path: '~/.snotra/rules/github-ssh.md', exists: true, file: 'rules' });
  assert.deepEqual(described.ruleFile, { description: 'When git talks to github.com', always: false });
  const result = await port.write(request);
  assert.equal(result.operation, 'adjust');
  const after = await read(userRule);
  assert.equal(after, before.replace('description: When git talks to github.com\n', `description: ${request.description}\n`));
});

test('always alone, and both together, at the folder level', async (t) => {
  const { base, root, port, folderRule } = await writer();
  t.after(() => removeDir(base));
  const level = { ...RULE, scope: 'workspace', workspaceRoot: root, topic: 'deploy' };
  await port.write({ ...level, always: false });
  assert.equal(await read(folderRule), '---\ndescription: When you deploy\n---\n\n- Deploy on Fridays never.\n');
  await port.write({ ...level, always: true, description: 'When you deploy to production' });
  assert.equal(await read(folderRule), '---\ndescription: When you deploy to production\nalways: true\n---\n\n- Deploy on Fridays never.\n');
  assert.match((await port.describe({ ...level, always: true })).refusal, /already says this/);
});

test('one entry is removed with replaces and no text; the card names it', async (t) => {
  const { base, root, port, userRule } = await writer();
  t.after(() => removeDir(base));
  const request = { ...RULE, scope: 'user', workspaceRoot: root, replaces: 'Never change ~/.ssh/config.' };
  const described = await port.describe(request);
  assert.equal(described.operation, 'remove-entry');
  assert.deepEqual(described.replaced, { text: 'Never change ~/.ssh/config.', where: 'github-ssh', count: 1 });
  const result = await port.write(request);
  assert.deepEqual([result.operation, result.removed, result.text], ['remove-entry', 1, 'Never change ~/.ssh/config.']);
  assert.doesNotMatch(await read(userRule), /ssh\/config/);
  assert.match(await read(userRule), /port 443/);
  assert.match((await port.describe(request)).refusal, /not found in a rules file at this level/);
});

test('a whole rules file goes to the trash as it was; the card shows its description and every entry', async (t) => {
  const { base, root, port, userRule, trashDir } = await writer();
  t.after(() => removeDir(base));
  const request = { ...RULE, scope: 'user', workspaceRoot: root, topic: 'github-ssh', remove: true };
  const described = await port.describe(request);
  assert.equal(described.operation, 'remove-file');
  assert.deepEqual(described.ruleFile, {
    description: 'When git talks to github.com',
    always: false,
    entries: ['Use ssh.github.com on port 443.', 'Never change ~/.ssh/config.'],
  });
  const original = await read(userRule);
  const result = await port.write(request);
  assert.deepEqual([result.operation, result.trashed], ['remove-file', true]);
  await assert.rejects(fs.stat(userRule), { code: 'ENOENT' });
  assert.equal(await read(path.join(trashDir, 'github-ssh.md')), original);
});

test('a rules file the trash does not take stays where it is, and nothing is noted (#1696)', async (t) => {
  const refusing = await writer({ trash: async () => { throw new Error('no permission'); } });
  t.after(() => removeDir(refusing.base));
  const request = { ...RULE, scope: 'user', workspaceRoot: refusing.root, topic: 'github-ssh', remove: true };
  const original = await read(refusing.userRule);
  await assert.rejects(refusing.port.write(request), /could not be moved to the trash \(no permission\)\. Nothing was removed/);
  assert.equal(await read(refusing.userRule), original);
  assert.deepEqual(await refusing.journal.list(), []);

  // Without a trash nobody is asked: the card would promise what cannot happen.
  const none = await writer({ trash: null });
  t.after(() => removeDir(none.base));
  assert.match((await none.port.describe({ ...request, workspaceRoot: none.root })).refusal, /no trash.*Nothing was removed/);
  await assert.rejects(none.port.write({ ...request, workspaceRoot: none.root }), /no trash/);
  assert.equal(await read(none.userRule), original);
  await none.port.write({ ...RULE, scope: 'user', workspaceRoot: none.root, replaces: 'Never change ~/.ssh/config.' });
  assert.doesNotMatch(await read(none.userRule), /ssh\/config/, 'an entry needs no trash');
});

test('a rules file that leads out of the open folder does not reach the trash', { skip: process.platform === 'win32' && 'needs symlink rights' }, async (t) => {
  const { base, root, port, trashDir } = await writer();
  t.after(() => removeDir(base));
  const outside = path.join(base, 'outside.md');
  await fs.writeFile(outside, '- theirs\n');
  await fs.symlink(outside, path.join(root, '.agents', 'rules', 'linked.md'));
  await assert.rejects(port.write({ ...RULE, scope: 'workspace', workspaceRoot: root, topic: 'linked', remove: true }));
  assert.equal(await read(outside), '- theirs\n');
  assert.deepEqual(await fs.readdir(trashDir), []);
});

test('the answer to the model says where a removed rules file is', async () => {
  const saved = { kind: 'rule', scope: 'user', file: '/h/.snotra/rules/x.md', text: '', operation: 'remove-file', trashed: true };
  const registry = createWorkspaceToolRegistry({ fsService: {}, knowledgeWriter: { describe: async () => null, write: async () => saved } });
  const answer = JSON.parse(await registry.execute('remember', { kind: 'rule', scope: 'user', topic: 'x', remove: true, origin: 'requested' }, { approved: true }));
  assert.deepEqual([answer.changed, answer.moved_to], ['remove-file', 'trash']);
});

test('refused: a missing file, a description too long, team, ~/.agents never, and removal with anything else', async (t) => {
  const { base, root, home, port } = await writer();
  t.after(() => removeDir(base));
  await fs.mkdir(path.join(home, '.agents', 'rules'), { recursive: true });
  await fs.writeFile(path.join(home, '.agents', 'rules', 'legacy.md'), '- old\n');
  const user = { ...RULE, scope: 'user', workspaceRoot: root };
  assert.match((await port.describe({ ...user, topic: 'missing', description: 'x' })).refusal, /no rules file "missing".*needs an entry/);
  assert.match((await port.describe({ ...user, topic: 'missing', remove: true })).refusal, /no rules file "missing".*Nothing was removed/);
  assert.match((await port.describe({ ...user, topic: 'github-ssh', description: 'x'.repeat(201) })).refusal, /at most 200 characters/);
  assert.match((await port.describe({ ...user, topic: 'x', text: 'When x, y.', description: 'x'.repeat(201) })).refusal, /at most 200/);
  assert.match((await port.describe({ ...user, scope: 'team', topic: 'github-ssh', description: 'x' })).refusal, /AGENTS\.md/);
  assert.match((await port.describe({ ...user, topic: 'legacy', remove: true })).refusal, /no rules file "legacy"/, '~/.agents is not a home the writer knows');
  assert.match((await port.describe({ ...user, topic: 'github-ssh', remove: true, description: 'x' })).refusal, /takes only its topic/);
  assert.match((await port.describe({ ...user, replaces: 'Use ssh.github.com on port 443.', description: 'x' })).refusal, /replaces alone/);
  assert.match((await port.describe({ ...user, replaces: 'x', replacesIn: 'memory' })).refusal, /the user edits memory and AGENTS\.md in the kit/);
  await assert.rejects(port.write({ ...user, topic: 'missing', description: 'x' }), /no rules file/);
  assert.equal(await read(path.join(home, '.agents', 'rules', 'legacy.md')), '- old\n');
});

test('every change lands in the journal, and undo puts it back — a removed file included', async (t) => {
  const { base, root, port, journal, userRule } = await writer();
  t.after(() => removeDir(base));
  const original = await read(userRule);
  await port.write({ ...RULE, scope: 'user', workspaceRoot: root, topic: 'github-ssh', description: 'When on the VPN' });
  const adjusted = await read(userRule);
  await port.write({ ...RULE, scope: 'user', workspaceRoot: root, replaces: 'Never change ~/.ssh/config.' });
  await port.write({ ...RULE, scope: 'user', workspaceRoot: root, topic: 'github-ssh', remove: true });
  const entries = await journal.list();
  assert.equal(entries.length, 3);
  assert.deepEqual(entries.map((entry) => [entry.path, entry.kind, entry.source, entry.undoable]), [
    ['~/.snotra/rules/github-ssh.md', 'rules', 'remember', true],
    ['~/.snotra/rules/github-ssh.md', 'rules', 'remember', true],
    ['~/.snotra/rules/github-ssh.md', 'rules', 'remember', true],
  ]);
  assert.deepEqual(await journal.undo(entries[0].id), { ok: true });
  assert.match(await read(userRule), /When on the VPN[\s\S]*port 443/);
  assert.deepEqual(await journal.undo(entries[1].id), { ok: true });
  assert.equal(await read(userRule), adjusted);
  assert.deepEqual(await journal.undo(entries[2].id), { ok: true });
  assert.equal(await read(userRule), original);
});

test('the card travels with the operation, always turned off, and what a removed file holds', () => {
  const dto = createToolApprovalRequestDto({
    requestId: 'r', tool: 'remember', riskClasses: ['write'], targets: [], knowledge: true,
    knowledgeCard: {
      kind: 'rule', scope: 'user', entry: '', origin: 'requested', topic: 'github-ssh', always: false, operation: 'remove-file',
      target: { path: '~/.snotra/rules/github-ssh.md', exists: true, file: 'rules' },
      ruleFile: { description: 'When git', always: true, entries: Array.from({ length: 105 }, (_, i) => `entry ${i}`), text: '' },
      alternatives: {}, folderInstructions: { agentsMd: true, rulesFiles: 2 },
    },
  });
  assert.equal(dto.knowledgeCard.operation, 'remove-file');
  assert.equal(dto.knowledgeCard.always, false);
  assert.equal(dto.knowledgeCard.ruleFile.entries.length, 100);
  assert.equal(dto.knowledgeCard.ruleFile.moreEntries, 5);
  const bogus = createToolApprovalRequestDto({
    requestId: 'r', tool: 'remember', riskClasses: ['write'], targets: [], knowledge: true,
    knowledgeCard: { kind: 'rule', scope: 'user', entry: 'x', origin: 'self', operation: 'wipe', always: false, target: null, alternatives: {} },
  });
  assert.equal(bogus.knowledgeCard.operation, undefined);
  assert.equal(bogus.knowledgeCard.always, undefined, '`false` only means something for an existing file');
});

// ── File tools under ~/.snotra ──────────────────────────────────────────────

function toolCall(id, name, args) {
  return {
    message: { role: 'assistant', content: null, tool_calls: [{ id, type: 'function', function: { name, arguments: JSON.stringify(args) } }] },
    finishReason: 'tool_calls',
    usage: null,
  };
}

function makeLlm(calls) {
  const results = [...calls.map((call, index) => toolCall(`c${index}`, call.name, call.args)), { message: { role: 'assistant', content: 'done' }, finishReason: 'stop', usage: null }];
  const seen = [];
  return {
    seen,
    async resolveChatTarget() { return { providerId: 'test', model: 'm' }; },
    async validateTarget() { return null; },
    async prepareSendBundle(target) { return { config: {}, model: target.model }; },
    async streamRound(params) {
      seen.push(structuredClone(params.messages));
      return results[Math.min(seen.length - 1, results.length - 1)];
    },
    formatRoundError: (err) => err?.message || String(err),
  };
}

async function fileToolSetup() {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'snotra-1495-files-'));
  const root = path.join(base, 'ws');
  const home = path.join(base, 'home');
  const userData = path.join(home, 'Library', 'Application Support', 'Snotra AI');
  await fs.mkdir(path.join(home, '.snotra', 'rules'), { recursive: true });
  await fs.mkdir(path.join(home, '.agents', 'rules'), { recursive: true });
  await fs.mkdir(userData, { recursive: true });
  await fs.mkdir(root, { recursive: true });
  await fs.writeFile(path.join(root, 'AGENTS.md'), 'Tests with npm test.\n');
  await fs.writeFile(path.join(home, '.snotra', 'rules', 'github-ssh.md'), '---\ndescription: When git talks to github.com\n---\n\n- Use port 443.\n');
  const globalKnowledge = globalKnowledgePaths(path, home);
  const globalSkillRoots = [path.join(home, '.snotra', 'skills'), path.join(home, '.agents', 'skills')];
  const fsService = createFsService({
    fs, path, maxReadFileBytes: 1e6, maxWriteFileBytes: 1e6, homeDir: home, globalSkillRoots, globalKnowledgePaths: globalKnowledge, knowledgeCard: true,
  });
  const outsideAccess = createOutsideAccess({ path, homeDir: home, userDataPath: userData, globalSkillRoots, globalKnowledgePaths: globalKnowledge, realPath: (p) => fsService.resolveExistingRealPath(p) });
  const journal = createKnowledgeJournal({ fs, path, file: path.join(base, 'journal.json'), homeDir: home });
  const tools = createWorkspaceToolAdapter(createWorkspaceToolRegistry({ fsService }), {
    fsService, fs, path, outsideAccess, protectedRoots: [userData], trashItem: async (p) => fs.rm(p, { force: true }),
  });
  return { base, root, home, userData, tools, journal };
}

async function run({ setup, calls, answer, mode = 'auto', rules = [] }) {
  const requests = [];
  const approvals = {
    isAvailable: () => true,
    async requestApproval({ request }) {
      requests.push(request);
      return { response: typeof answer === 'function' ? answer(request) : answer };
    },
  };
  const llm = makeLlm(calls);
  const engine = createChatEngine({
    llm,
    tools: setup.tools,
    preferences: { async read() { return { shellExecutionEnabled: true, pythonExecutionEnabled: true }; } },
    workspacePaths: { resolveRoot: (raw) => (typeof raw === 'string' && raw ? path.resolve(raw) : null), resolveSelection: () => null, basename: (p) => path.basename(p) },
    toolPolicy: { async read() { return { mode, rules, sensitivePathPatterns: [], policyVersion: '1:ok' }; } },
    approvals,
    sessionGrants: createSessionGrants(),
    maxToolRounds: 6,
    knowledgeJournal: setup.journal,
  });
  await engine.send({ sessionId: 'w', payload: { messages: [{ role: 'user', content: 'go' }], workspaceRoot: setup.root, chatId: 'c' } });
  const toolResults = (llm.seen.at(-1) || []).filter((m) => m.role === 'tool').map((m) => m.content);
  return { requests, toolResults };
}

const NEW_RULE = '---\ndescription: When git talks to github.com over SSH and the user is on the VPN\n---\n\n- Use port 443.\n';

test('a file-tool write under ~/.snotra waits for the knowledge card even in Auto; a denied card writes nothing', async (t) => {
  const setup = await fileToolSetup();
  t.after(() => removeDir(setup.base));
  const file = path.join(setup.home, '.snotra', 'rules', 'github-ssh.md');
  const before = await read(file);
  const { requests } = await run({ setup, calls: [{ name: 'write_file_text', args: { relative_path: file, content: NEW_RULE } }], answer: 'deny' });
  assert.equal(requests.length, 1, 'Auto asks');
  assert.equal(requests[0].knowledge, true);
  assert.equal(requests[0].sessionAllowed, false);
  assert.equal(requests[0].alwaysAllowed, false);
  assert.deepEqual(requests[0].targets.map((target) => [target.knowledge, target.knowledgeGlobal]), [['rules', true]]);
  assert.deepEqual(requests[0].knowledgeFolder, { agentsMd: true, rulesFiles: 0 });
  assert.equal(await read(file), before, 'denied: nothing written');
});

test('an approved card writes the file — by ~/ path as well — and the write lands in the undo list', async (t) => {
  const setup = await fileToolSetup();
  t.after(() => removeDir(setup.base));
  const file = path.join(setup.home, '.snotra', 'rules', 'github-ssh.md');
  const fresh = path.join(setup.home, '.snotra', 'rules', 'new-rule.md');
  const { requests, toolResults } = await run({
    setup,
    calls: [
      { name: 'write_file_text', args: { relative_path: '~/.snotra/rules/github-ssh.md', content: NEW_RULE } },
      { name: 'edit_file', args: { relative_path: file, old_string: 'Use port 443.', new_string: 'Use ssh.github.com on port 443.' } },
      { name: 'write_file_text', args: { relative_path: fresh, content: '---\ndescription: When x\nalways: true\n---\n\n- y\n' } },
    ],
    answer: 'allow-once',
    mode: 'smart',
  });
  assert.equal(requests.length, 3, 'one card per write');
  assert.equal(requests[2].targets[0].knowledgeAlways, true);
  for (const result of toolResults) assert.doesNotMatch(result, /"error"/, result);
  assert.match(await read(file), /over SSH and the user is on the VPN[\s\S]*ssh\.github\.com on port 443/);
  assert.match(await read(fresh), /always: true/);
  const entries = await setup.journal.list();
  assert.deepEqual(entries.map((entry) => [entry.path, entry.source]), [
    ['~/.snotra/rules/new-rule.md', 'file-tool'],
    ['~/.snotra/rules/github-ssh.md', 'file-tool'],
    ['~/.snotra/rules/github-ssh.md', 'file-tool'],
  ]);
});

test('neither an allow rule nor a session grant covers a write under ~/.snotra', () => {
  const call = { toolName: 'write_file_text', riskClasses: ['write'], targets: [{ path: '/h/.snotra/rules/x.md' }], root: '/w', knowledgeWrite: true, knowledgeKinds: ['global'] };
  const allow = { id: 'r', effect: 'allow', scope: 'global', riskClass: 'write', pathPattern: '**' };
  for (const mode of ['auto', 'smart', 'ask-all']) {
    assert.equal(decideToolPolicy({ ...call, mode }).decision, 'ask', mode);
    assert.equal(decideToolPolicy({ ...call, mode, rules: [allow] }).decision, 'ask', `${mode} with an allow rule`);
    assert.equal(decideToolPolicy({ ...call, mode, sessionGrant: { id: 'g' } }).decision, 'ask', `${mode} with a session grant`);
  }
});

test('the file tools stay out of ~/.agents and Snotra\'s own storage, and no outside grant opens ~/.snotra', async (t) => {
  const setup = await fileToolSetup();
  t.after(() => removeDir(setup.base));
  const legacy = path.join(setup.home, '.agents', 'rules', 'x.md');
  const own = path.join(setup.userData, 'settings.json');
  const { requests, toolResults } = await run({
    setup,
    calls: [
      { name: 'write_file_text', args: { relative_path: legacy, content: '- x\n' } },
      { name: 'write_file_text', args: { relative_path: own, content: '{}' } },
    ],
    answer: 'allow-once',
    mode: 'auto',
  });
  assert.equal(requests.length, 0, 'nothing a card could offer');
  assert.equal(toolResults.length, 2);
  for (const result of toolResults) assert.match(result, /error|denied/i);
  await assert.rejects(fs.stat(legacy));
  await assert.rejects(fs.stat(own));
  const access = createOutsideAccess({
    path, homeDir: setup.home, userDataPath: setup.userData, globalKnowledgePaths: globalKnowledgePaths(path, setup.home),
  });
  assert.deepEqual(await access.offer({ absPath: path.join(setup.home, '.snotra', 'rules', 'x.md'), isDirectory: false, access: 'write' }), []);
  assert.equal(await access.isAllowed({ path: path.join(setup.home, '.snotra'), access: 'write' }, { exact: false }), false);
});

test('a write the card did not approve for this call is refused by the file service itself', async (t) => {
  const setup = await fileToolSetup();
  t.after(() => removeDir(setup.base));
  const fsService = createFsService({
    fs, path, maxReadFileBytes: 1e6, homeDir: setup.home, globalKnowledgePaths: globalKnowledgePaths(path, setup.home), knowledgeCard: true,
  });
  const file = path.join(setup.home, '.snotra', 'rules', 'github-ssh.md');
  const refused = JSON.parse(await fsService.runWriteFileTextTool({ relative_path: file, content: 'x' }, setup.root, {}));
  assert.match(refused.error, /approves every write on a card/);
  const other = JSON.parse(await fsService.runWriteFileTextTool({ relative_path: file, content: 'x' }, setup.root, { knowledgePaths: [path.join(setup.home, '.snotra', 'memory.md')] }));
  assert.match(other.error, /approves every write on a card/, 'approval is per path');
  // A link inside ~/.snotra does not carry the write out of it.
  await fs.symlink(path.join(setup.root, 'AGENTS.md'), path.join(setup.home, '.snotra', 'rules', 'link.md'));
  const link = path.join(setup.home, '.snotra', 'rules', 'link.md');
  const escaped = JSON.parse(await fsService.runWriteFileTextTool({ relative_path: link, content: 'x' }, setup.root, { knowledgePaths: [link] }));
  assert.match(escaped.error, /leads outside ~\/\.snotra/);
  assert.equal(await read(path.join(setup.root, 'AGENTS.md')), 'Tests with npm test.\n');
});

// ── What the cards show ─────────────────────────────────────────────────────

const { pathToFileURL } = require('url');

const loadView = () => import(pathToFileURL(path.join(__dirname, '..', 'src', 'renderer', 'utils', 'tool-approval-view.js')).href);

function rememberDto(card) {
  return createToolApprovalRequestDto({
    requestId: 'r', tool: 'remember', riskClasses: ['write'], targets: [], knowledge: true, mode: 'smart',
    reasonParts: [], sessionAllowed: false,
    knowledgeCard: {
      kind: 'rule', scope: 'user', entry: '', origin: 'requested', topic: 'github-ssh',
      target: { path: '~/.snotra/rules/github-ssh.md', exists: true, file: 'rules' },
      alternatives: {}, folderInstructions: { agentsMd: true, rulesFiles: 0 },
      ...card,
    },
  });
}

test('the card of a change shows the condition and always old → new, without pills, and says "Change"', async () => {
  const { buildApprovalCardView, rememberState } = await loadView();
  const dto = rememberDto({
    operation: 'adjust', description: 'When on the VPN', always: true,
    ruleFile: { description: 'When git talks to github.com', always: false },
  });
  const view = buildApprovalCardView(dto, { homeDir: '/Users/me' });
  assert.equal(view.title, 'Confirm change');
  assert.equal(view.headline.text, 'Snotra wants to change a rules file.');
  assert.equal(view.remember.fixed, true);
  assert.equal(view.actions.once.label, 'Change');
  assert.notEqual(view.actions.once.destructive, true);
  assert.deepEqual(view.actionOrder, ['once', 'deny']);
  const state = rememberState(view.remember.card, 'rule', 'user');
  assert.deepEqual(state.rows.map((row) => [row.term, row.value]), [
    ['Who reads it', 'Only you'],
    ['Applies when', 'When git talks to github.com → When on the VPN'],
    ['Always', 'off → on: applies in every folder, in every conversation'],
  ]);
  assert.equal(state.entry, false, 'no entry row: nothing is added');
  assert.ok(state.notes.includes('This folder brings its own instructions: AGENTS.md.'));
});

test('the card of a removal names what goes, every entry of a whole file, and where the file goes — and is black', async () => {
  const { buildApprovalCardView, rememberState } = await loadView();
  const entry = buildApprovalCardView(rememberDto({
    operation: 'remove-entry', replaced: { text: 'Never change ~/.ssh/config.', where: 'github-ssh', count: 1 },
    ruleFile: { description: 'When git talks to github.com', always: false },
  }), { homeDir: '/Users/me' });
  assert.equal(entry.title, 'Confirm removal');
  assert.equal(entry.headline.text, 'Snotra wants to remove a rule.');
  assert.equal(entry.actions.once.label, 'Remove');
  assert.equal(entry.actions.once.destructive, true);
  const entryState = rememberState(entry.remember.card, 'rule', 'user');
  assert.deepEqual(entryState.rows.at(-1), { term: 'Removes', value: 'Never change ~/.ssh/config.', old: true });
  assert.deepEqual(entryState.notes, [], 'one entry has no way back, and the card promises none');
  const file = buildApprovalCardView(rememberDto({
    operation: 'remove-file',
    ruleFile: { description: 'When git talks to github.com', always: true, entries: ['Use port 443.', 'Never change ~/.ssh/config.'] },
  }), { homeDir: '/Users/me' });
  assert.equal(file.headline.text, 'Snotra wants to remove a rules file.');
  const fileState = rememberState(file.remember.card, 'rule', 'user');
  assert.deepEqual(fileState.rows.map((row) => row.term), ['Who reads it', 'Applies when', 'Always', 'Removes']);
  assert.deepEqual(fileState.rows.at(-1).list, ['Use port 443.', 'Never change ~/.ssh/config.']);
  assert.deepEqual(fileState.notes, ['The file goes to the trash.']);
});

test('a file-tool write under ~/.snotra says it applies in every folder, and what the open folder brings', async () => {
  const { buildApprovalCardView } = await loadView();
  const dto = createToolApprovalRequestDto({
    requestId: 'r', tool: 'write_file_text', riskClasses: ['write'], mode: 'auto', knowledge: true, knowledgeWarning: true,
    targets: [{ path: '~/.snotra/rules/github-ssh.md', kind: 'file', exists: true, knowledge: 'rules', knowledgeGlobal: true, knowledgeAlways: true }],
    knowledgeFolder: { agentsMd: true, rulesFiles: 2 },
  });
  const view = buildApprovalCardView(dto, { homeDir: '/Users/me' });
  assert.deepEqual(view.targets[0].notes, ['rules file — applies in every folder, in every conversation', 'always: goes along with every message']);
  assert.equal(view.knowledgeFolderNote, 'This folder brings its own instructions: AGENTS.md, 2 rules files.');
  assert.notEqual(view.knowledgeWarning, '');
});
