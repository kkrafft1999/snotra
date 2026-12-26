'use strict';

// A workspace's own values on top of the base kit (#1582, concept decision 6):
// the knowledge switches, the Python interpreter and the default model, and
// reading other workspaces' chats as a *Connection* that is off unless a
// workspace has it. Precedence is the point of these tests: the workspace
// over the base kit, a chat's choice over the workspace's default model, and
// a folder switch takes the new folder's values.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');

const { REQUEST_CHANNELS: REQ } = require('../src/shared/ipc-channels');
const { normalizeUiPrefs, normalizeUiPrefsPatch, DEFAULT_OFF_TOOLS } = require('../src/shared/contracts/settings');
const {
  MAX_WORKSPACE_SCOPE_ROOTS,
  applyWorkspaceScope,
  applyWorkspaceSetting,
  chatDisabledToolNames,
  effectiveDisabledToolNames,
  isToolOffHere,
  normalizeWorkspaceScopes,
  toolScope,
  workspaceBlockedToolNames,
} = require('../src/shared/contracts/workspace-scopes');
const {
  INTERPRETER_PATH_PROBLEMS,
  effectiveKnowledgeSwitch,
  interpreterPathProblem,
  normalizeWorkspaceSettingRequest,
  resolveWorkspaceInterpreter,
  withWorkspaceKnowledge,
  workspaceSettingsFor,
} = require('../src/shared/contracts/workspace-settings');
const { createStorageService } = require('../src/main/services/storage-service');
const { createWorkspaceSettingsService, createInterpreterOverrideReader } = require('../src/main/services/workspace-settings-service');
const { registerWorkspaceScopeHandlers } = require('../src/main/ipc/workspace-scope-handlers');
const { registerChatConfigurationHandlers } = require('../src/main/ipc/chat-configuration-handlers');
const { createChatSessionSettings } = require('../src/application/chat/chat-session-settings');
const { createPythonRunnerService } = require('../src/main/services/python-runner-service');
const { createChatEngine } = require('../src/application/chat/chat-engine');
const { createSessionGrants } = require('../src/application/permissions/session-grants');
const { translateMessage } = require('../src/shared/i18n');
const { createMockIpcMain } = require('./helpers/mock-ipc');
const { createMockProviderCatalog } = require('./helpers/provider-ports');
const { removeTempDir } = require('./helpers/temp-dir');
const { formatLine: formatToolDisplayLine } = require('./helpers/tool-descriptors');

const A = path.resolve('/work/a');
const B = path.resolve('/work/b');
const STRANGER = path.resolve('/work/stranger');

// ── Storage shape ───────────────────────────────────────────────────────────

test('a workspace\'s own values live under `settings` in its scope entry; cleared, the entry is pruned', () => {
  let scopes = applyWorkspaceSetting(null, A, 'projectInstructionsEnabled', false);
  assert.deepEqual(scopes, { [A]: { settings: { projectInstructionsEnabled: false } } });
  scopes = applyWorkspaceSetting(scopes, A, 'pythonInterpreterPath', './.venv/bin/python');
  scopes = applyWorkspaceSetting(scopes, A, 'defaultPresetId', 'preset-x');
  // A tool scope next to it keeps the values, and the values keep the tool scope.
  scopes = applyWorkspaceScope(scopes, A, 'tools', ['read_chats'], 'here');
  assert.deepEqual(workspaceSettingsFor(scopes, A), {
    projectInstructionsEnabled: false, pythonInterpreterPath: './.venv/bin/python', defaultPresetId: 'preset-x',
  });
  assert.deepEqual(scopes[A].tools, { on: ['read_chats'], off: [] });
  scopes = applyWorkspaceScope(scopes, A, 'tools', ['read_chats'], 'inherit');
  for (const key of ['projectInstructionsEnabled', 'pythonInterpreterPath', 'defaultPresetId']) {
    scopes = applyWorkspaceSetting(scopes, A, key, null);
  }
  assert.equal(scopes, null, 'nothing of its own left: no entry, no file key');
});

test('normalising keeps valid values only, and never one that climbs out of the folder', () => {
  const scopes = normalizeWorkspaceScopes({
    [A]: { settings: { memoryWorkspaceEnabled: 'no', rulesWorkspaceEnabled: true, pythonInterpreterPath: './../evil', defaultPresetId: '  ', extra: 1 } },
    [B]: { settings: { pythonInterpreterPath: '/usr/bin/python3\u0000' } },
  });
  assert.deepEqual(scopes, {
    [A]: { settings: { rulesWorkspaceEnabled: true } },
    [B]: { settings: { pythonInterpreterPath: '/usr/bin/python3' } },
  });
  // The renderer's patch never carries them.
  assert.equal('workspaceScopes' in normalizeUiPrefsPatch({ workspaceScopes: scopes }), false);
});

test('an interpreter path: absolute, a program name or ./… inside the folder; nothing else', () => {
  for (const ok of ['/opt/py/bin/python3', 'C:\\Python312\\python.exe', 'python3.12', './.venv/bin/python', './a/../b/python']) {
    assert.equal(interpreterPathProblem(ok), null, ok);
  }
  for (const escapes of ['./../python', './a/../../python', '.\\..\\python', './', './.']) {
    assert.equal(interpreterPathProblem(escapes), INTERPRETER_PATH_PROBLEMS.ESCAPES, escapes);
  }
  for (const relative of ['.venv/bin/python', '../python', '~/py/bin/python']) {
    assert.equal(interpreterPathProblem(relative), INTERPRETER_PATH_PROBLEMS.RELATIVE, relative);
  }
});

test('a request is checked field by field; null or an empty text means "As everywhere"', () => {
  assert.equal(normalizeWorkspaceSettingRequest({ root: A, key: 'disabledTools', value: [] }), null);
  assert.equal(normalizeWorkspaceSettingRequest({ root: A, key: 'memoryWorkspaceEnabled', value: 'yes' }), null);
  assert.equal(normalizeWorkspaceSettingRequest({ key: 'memoryWorkspaceEnabled', value: true }), null);
  // Whether a workspace uses the global memory is its own switch (#1696).
  assert.deepEqual(normalizeWorkspaceSettingRequest({ root: A, key: 'memoryUserEnabled', value: false }),
    { root: A, key: 'memoryUserEnabled', value: false });
  assert.deepEqual(normalizeWorkspaceSettingRequest({ root: A, key: 'rulesWorkspaceEnabled', value: false }),
    { root: A, key: 'rulesWorkspaceEnabled', value: false });
  assert.deepEqual(normalizeWorkspaceSettingRequest({ root: A, key: 'pythonInterpreterPath', value: '  ' }),
    { root: A, key: 'pythonInterpreterPath', value: null });
  assert.deepEqual(normalizeWorkspaceSettingRequest({ root: A, key: 'defaultPresetId', value: null }),
    { root: A, key: 'defaultPresetId', value: null });
  assert.equal(normalizeWorkspaceSettingRequest({ root: A, key: 'pythonInterpreterPath', value: './../x' }).problem,
    INTERPRETER_PATH_PROBLEMS.ESCAPES);
});

// ── Knowledge switches ──────────────────────────────────────────────────────

test('knowledge: the workspace\'s own value wins over the base kit, both ways; absent, the base kit applies', () => {
  const prefs = {
    memoryWorkspaceEnabled: true,
    rulesWorkspaceEnabled: false,
    projectInstructionsEnabled: true,
    workspaceScopes: {
      [A]: { settings: { memoryWorkspaceEnabled: false, rulesWorkspaceEnabled: true } },
    },
  };
  assert.equal(effectiveKnowledgeSwitch(prefs, A, 'memoryWorkspaceEnabled'), false, 'Off here beats the base kit\'s on');
  assert.equal(effectiveKnowledgeSwitch(prefs, A, 'rulesWorkspaceEnabled'), true, 'On here beats the base kit\'s off');
  assert.equal(effectiveKnowledgeSwitch(prefs, A, 'projectInstructionsEnabled'), true, 'as everywhere');
  assert.equal(effectiveKnowledgeSwitch(prefs, B, 'memoryWorkspaceEnabled'), true);
  assert.equal(effectiveKnowledgeSwitch(prefs, B, 'rulesWorkspaceEnabled'), false);
  assert.equal(effectiveKnowledgeSwitch({}, null, 'projectInstructionsEnabled'), true, 'the base kit is on unless switched off');

  const inA = withWorkspaceKnowledge(prefs, A);
  assert.equal(inA.memoryWorkspaceEnabled, false);
  assert.equal(inA.rulesWorkspaceEnabled, true);
  assert.equal(prefs.memoryWorkspaceEnabled, true, 'the stored base kit is not touched');
  assert.equal(withWorkspaceKnowledge(prefs, B), prefs, 'a folder without values gets the preferences as they are');
});

/** A provider that answers once and keeps the system prompt. */
function makeLlm(results = [{ message: { role: 'assistant', content: 'ok' }, finishReason: 'stop', usage: null }]) {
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

function makeTools(names = ['read_chats', 'edit_file']) {
  const executed = [];
  const offered = [];
  const providers = [];
  return {
    executed,
    offered,
    /** The search provider the tool list and each call were given. */
    providers,
    async prepare() {},
    listToolNames: () => names,
    getTools(options) {
      offered.push([...(options?.disabledNames || [])]);
      providers.push(options?.webSearchProvider ?? null);
      return names.filter((name) => !(options?.disabledNames || []).includes(name)).map((name) => ({ type: 'function', function: { name } }));
    },
    buildSystemPrompt: () => 'Tools',
    async plan(toolName, args) {
      return { tool: toolName, riskClasses: ['read'], targets: [], planKey: JSON.stringify([toolName, args]) };
    },
    buildTraceEntry: (toolName, args, extra = {}) => ({ tool: toolName, args, ...extra }),
    formatDisplayLine: (entry, phase) => formatToolDisplayLine(entry, phase),
    async execute(toolName, args, context) {
      executed.push({ toolName, workspaceRoot: context.workspaceRoot });
      providers.push(context.webSearchProvider ?? null);
      return { output: JSON.stringify({ ok: true }), progressEvents: [] };
    },
  };
}

const AUTO = { async read() { return { mode: 'auto', rules: [], sensitivePathPatterns: [], policyVersion: '1:ok', rulesVersion: 'r1' }; } };

function makeEngine({ llm, tools = makeTools(), prefs, projectInstructions = null }) {
  return createChatEngine({
    llm,
    tools,
    preferences: { async read() { return structuredClone(prefs); } },
    workspacePaths: {
      resolveRoot: (raw) => (typeof raw === 'string' && raw.trim() ? path.resolve(raw.trim()) : null),
      resolveSelection: () => null,
      basename: (p) => path.basename(p),
    },
    toolPolicy: AUTO,
    projectInstructions,
    sessionGrants: createSessionGrants(),
    maxToolRounds: 4,
  });
}

const send = (engine, root) => engine.send({
  sessionId: 'renderer-1',
  payload: { messages: [{ role: 'user', content: 'go' }], workspaceRoot: root, chatId: 'chat-1' },
});

test('a run reads AGENTS.md by its own folder\'s switch: Off here in A, the base kit in B', async () => {
  const prefs = {
    projectInstructionsEnabled: true,
    workspaceScopes: { [A]: { settings: { projectInstructionsEnabled: false } } },
  };
  const loaded = [];
  const projectInstructions = {
    async load({ workspaceRoot }) {
      loaded.push(workspaceRoot);
      return [{ source: 'workspace-agents', text: 'Always answer in haiku.' }];
    },
  };
  const llmA = makeLlm();
  await send(makeEngine({ llm: llmA, prefs, projectInstructions }), A);
  assert.deepEqual(loaded, [], 'left out in A: not even read');
  assert.doesNotMatch(String(llmA.rounds[0].messages[0].content), /haiku/);

  const llmB = makeLlm();
  await send(makeEngine({ llm: llmB, prefs, projectInstructions }), B);
  assert.deepEqual(loaded, [B]);
  assert.match(String(llmB.rounds[0].messages[0].content), /haiku/);
});

// ── read_chats: a Connection, off unless the workspace has it ───────────────

test('read_chats starts off for everyone, existing installations included, and only once', () => {
  assert.deepEqual(DEFAULT_OFF_TOOLS, ['read_chats']);
  // A file from before #1582: read_chats was on, web_search switched off by the user.
  const existing = normalizeUiPrefs({ appLocale: 'en', disabledTools: ['web_search'] });
  assert.deepEqual(existing.disabledTools, ['web_search', 'read_chats']);
  assert.deepEqual(existing.toolDefaultsApplied, ['read_chats']);
  assert.deepEqual(normalizeUiPrefs({}).disabledTools, ['read_chats'], 'a new installation too');
  // Switched back on in the base kit: it stays on, and what the user switched off stays off.
  const enabled = normalizeUiPrefs({ ...existing, disabledTools: ['web_search'] });
  assert.deepEqual(enabled.disabledTools, ['web_search']);
  assert.deepEqual(normalizeUiPrefs(normalizeUiPrefs(enabled)).disabledTools, ['web_search']);
  // The marker is main's: the renderer's patch cannot set or clear it.
  assert.equal('toolDefaultsApplied' in normalizeUiPrefsPatch({ toolDefaultsApplied: [] }), false);
});

async function storage(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'snotra-ws-settings-'));
  t.after(() => removeTempDir(dir));
  return createStorageService({
    userDataPath: dir,
    secretStore: { isEncryptionAvailable: () => false },
    fs,
    path,
    providerCatalog: createMockProviderCatalog(() => null),
    maxChatSessions: 3,
    maxFolderHistory: 5,
    defaultProviderId: 'openai',
  });
}

test('an explicit base-kit enable of read_chats survives a write and a read', async (t) => {
  const store = await storage(t);
  assert.ok((await store.readUIPrefs()).disabledTools.includes('read_chats'), 'off before anything was written');
  // Settings › All workspaces › Autonomy ticks it on: the dialog sends its list without read_chats.
  await store.updateUIPrefs((prefs) => ({ ...prefs, disabledTools: prefs.disabledTools.filter((name) => name !== 'read_chats') }));
  assert.equal((await store.readUIPrefs()).disabledTools.includes('read_chats'), false);
  // Any later write keeps it on.
  await store.updateUIPrefs((prefs) => ({ ...prefs, appLocale: 'de' }));
  assert.equal((await store.readUIPrefs()).disabledTools.includes('read_chats'), false);
});

test('read_chats is blocked in a workspace without the connection, and a card cannot bring it back', () => {
  const prefs = normalizeUiPrefs({ workspaceScopes: { [A]: { tools: { on: ['read_chats'], off: [] } } } });
  assert.equal(effectiveDisabledToolNames(prefs, A).includes('read_chats'), false, 'On here only: connected in A');
  assert.equal(effectiveDisabledToolNames(prefs, B).includes('read_chats'), true);
  assert.equal(effectiveDisabledToolNames(prefs, null).includes('read_chats'), true, 'and without a folder');
  const card = { tools: { on: ['read_chats'], off: [] } };
  assert.equal(chatDisabledToolNames(prefs, B, card).includes('read_chats'), true, 'the card stops at the workspace\'s wall');
  assert.equal(workspaceBlockedToolNames(prefs, B).includes('read_chats'), true);
  assert.equal(isToolOffHere(prefs, B, 'read_chats'), true, 'refused with the workspace page as the way to change it');
  assert.equal(toolScope(prefs, A, 'read_chats'), 'here');
  assert.equal(toolScope(prefs, B, 'read_chats'), 'offHere', 'Snotra can ask for it here (#1696)');

  // Switched on in the base kit, it is connected everywhere — except where left out.
  const everywhere = normalizeUiPrefs({ ...prefs, disabledTools: [], workspaceScopes: { [B]: { tools: { on: [], off: ['read_chats'] } } } });
  assert.equal(effectiveDisabledToolNames(everywhere, A).includes('read_chats'), false);
  assert.equal(chatDisabledToolNames(everywhere, null, null).includes('read_chats'), false);
  assert.equal(effectiveDisabledToolNames(everywhere, B).includes('read_chats'), true);
});

test('a run refuses read_chats in a workspace without the connection and runs it with On here only', async () => {
  const call = { message: { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'read_chats', arguments: '{}' } }] }, finishReason: 'tool_calls', usage: null };
  const done = { message: { role: 'assistant', content: 'ok' }, finishReason: 'stop', usage: null };
  const prefs = { disabledTools: ['read_chats'], workspaceScopes: { [A]: { tools: { on: ['read_chats'], off: [] } } } };

  const toolsB = makeTools();
  const llmB = makeLlm([call, done]);
  await send(makeEngine({ llm: llmB, tools: toolsB, prefs }), B);
  assert.deepEqual(toolsB.executed, [], 'not connected in B: refused when it runs');
  assert.ok(toolsB.offered.at(-1).includes('read_chats'), 'and not offered');

  const toolsA = makeTools();
  await send(makeEngine({ llm: makeLlm([call, done]), tools: toolsA, prefs }), A);
  assert.deepEqual(toolsA.executed, [{ toolName: 'read_chats', workspaceRoot: A }]);
});

// ── Search provider (#1691) ─────────────────────────────────────────────────

test('a run searches with the provider of its own workspace, whichever folder is open', async () => {
  const call = { message: { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'edit_file', arguments: '{}' } }] }, finishReason: 'tool_calls', usage: null };
  const done = { message: { role: 'assistant', content: 'ok' }, finishReason: 'stop', usage: null };
  const prefs = { workspaceScopes: { [A]: { settings: { webSearchProvider: 'perplexity' } } } };
  for (const [root, provider] of [[A, 'perplexity'], [B, null]]) {
    const tools = makeTools();
    await send(makeEngine({ llm: makeLlm([call, done]), tools, prefs }), root);
    assert.equal(tools.executed.length, 1);
    assert.deepEqual([...new Set(tools.providers)], [provider], 'offered and run with the same one');
  }
});

test('the search provider: a known one with a key; the page hears base kit, own value and keys', async (t) => {
  assert.equal(normalizeWorkspaceSettingRequest({ root: A, key: 'webSearchProvider', value: 'nobody' }), null);
  assert.equal(normalizeWorkspaceScopes({ [A]: { settings: { webSearchProvider: 'nobody' } } }), null);
  const webSearch = { provider: 'tavily', keys: { tavily: true, perplexity: false } };
  const { store, service, calls } = await setupService(t, { webSearch });
  const set = (value) => service.setSetting({ root: A, key: 'webSearchProvider', value });
  assert.equal(errorText(await set('perplexity')), 'There is no key for Perplexity. Store one under Settings › Models and keys first.');
  assert.equal((await store.readUIPrefs()).workspaceScopes, undefined);

  webSearch.keys.perplexity = true;
  const chosen = await set('perplexity');
  assert.deepEqual(chosen.settings.webSearch, { base: 'tavily', workspace: 'perplexity', effective: 'perplexity', keys: { tavily: true, perplexity: true } });
  assert.equal(calls.changed, 1);
  assert.equal((await service.describe(B)).webSearch.effective, 'tavily', 'the other workspaces keep the default');

  // Its key went: it stays chosen, the queries do not go elsewhere — and the way back is open.
  webSearch.keys.perplexity = false;
  assert.equal((await service.describe(A)).webSearch.effective, 'perplexity');
  assert.equal((await set(null)).settings.webSearch.workspace, null);
  assert.equal((await store.readUIPrefs()).workspaceScopes, undefined);
});

// ── Python interpreter ──────────────────────────────────────────────────────

test('interpreter: the workspace\'s path wins, ./… is resolved inside its folder, another folder gets the base kit', () => {
  const prefs = {
    pythonInterpreterPath: '/usr/local/bin/python3',
    workspaceScopes: { [A]: { settings: { pythonInterpreterPath: './.venv/bin/python' } } },
  };
  assert.deepEqual(resolveWorkspaceInterpreter(path, prefs, A), { path: path.join(A, '.venv', 'bin', 'python'), source: 'workspace' });
  assert.deepEqual(resolveWorkspaceInterpreter(path, prefs, B), { path: '/usr/local/bin/python3', source: 'base' });
  assert.deepEqual(resolveWorkspaceInterpreter(path, {}, null), { path: '', source: 'base' });
});

function fakePython(version) {
  const child = new EventEmitter();
  child.pid = 4242;
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.stdin = { end() {} };
  setImmediate(() => {
    child.stdout.emit('data', Buffer.from(`${version}\n`));
    child.emit('close', 0);
  });
  return child;
}

test('the setup check runs against the open folder\'s interpreter, and a switch takes the new folder\'s', async () => {
  let active = A;
  const prefs = {
    pythonInterpreterPath: '/usr/bin/python3',
    workspaceScopes: { [A]: { settings: { pythonInterpreterPath: './.venv/bin/python' } } },
  };
  const probed = [];
  const service = createPythonRunnerService({
    spawn: (command) => { probed.push(command); return fakePython('Python 3.12.1'); },
    fs, path, os,
    readInterpreterOverride: createInterpreterOverrideReader({ readUIPrefs: async () => prefs, path, getActiveWorkspaceRoot: () => active }),
    platform: 'darwin',
  });
  const inA = await service.detect();
  assert.equal(inA.command, path.join(A, '.venv', 'bin', 'python'));
  assert.equal(inA.source, 'workspace');
  active = B;
  const inB = await service.detect();
  assert.equal(inB.command, '/usr/bin/python3');
  assert.equal(inB.source, 'override');
  assert.deepEqual(probed, [path.join(A, '.venv', 'bin', 'python'), '/usr/bin/python3']);
});

// ── The service behind settings:setWorkspaceSetting ─────────────────────────

async function setupService(t, { usablePresets = ['preset-a', 'preset-b'], webSearch = null } = {}) {
  const store = await storage(t);
  const calls = { refreshed: 0, changed: 0 };
  const service = createWorkspaceSettingsService({
    uiPrefsStore: store,
    path,
    getActiveWorkspaceRoot: () => A,
    isKnownWorkspaceRoot: async (root) => root === B,
    isPresetUsable: async (id) => usablePresets.includes(id),
    readDefaultPresetId: async () => 'preset-a',
    pythonSettings: { refresh: async () => { calls.refreshed += 1; } },
    readWebSearchState: async () => webSearch,
    onChanged: () => { calls.changed += 1; },
  });
  const ipcMain = createMockIpcMain();
  registerWorkspaceScopeHandlers({ ipcMain, workspaceScopes: { setScope: async () => null, setSetting: service.setSetting }, REQ });
  return { store, service, calls, ipcMain };
}

const errorText = (result) => translateMessage('en', result.error);

test('a known folder only; a refused path and an unknown model are named, and nothing is stored', async (t) => {
  const { store, ipcMain } = await setupService(t);
  const set = (request) => ipcMain.invoke(REQ.SETTINGS_SET_WORKSPACE_SETTING, request);
  assert.equal((await set({ root: STRANGER, key: 'memoryWorkspaceEnabled', value: false })).ok, false);
  assert.match(errorText(await set({ root: A, key: 'pythonInterpreterPath', value: './../../usr/bin/python' })), /inside this workspace/);
  assert.match(errorText(await set({ root: A, key: 'pythonInterpreterPath', value: 'venv/bin/python' })), /full path/);
  assert.match(errorText(await set({ root: A, key: 'defaultPresetId', value: 'gone' })), /not set up/);
  assert.equal(errorText(await set({ root: A, key: 'bogus', value: 1 })), 'This change cannot be made: the request is incomplete.');
  assert.equal((await store.readUIPrefs()).workspaceScopes, undefined);
});

test('set and cleared: the page sees base kit, own value and what applies; the open folder\'s interpreter is detected again', async (t) => {
  const { store, ipcMain, calls } = await setupService(t);
  const set = (request) => ipcMain.invoke(REQ.SETTINGS_SET_WORKSPACE_SETTING, request);
  let answer = await set({ root: A, key: 'memoryWorkspaceEnabled', value: false });
  assert.equal(answer.ok, true);
  assert.deepEqual(answer.settings.knowledge.memoryWorkspaceEnabled, { base: true, workspace: false, effective: false });
  assert.deepEqual(answer.settings.knowledge.rulesWorkspaceEnabled, { base: true, workspace: null, effective: true });

  answer = await set({ root: A, key: 'pythonInterpreterPath', value: './.venv/bin/python' });
  assert.deepEqual(answer.settings.pythonInterpreter, {
    base: '', workspace: './.venv/bin/python', effective: path.join(A, '.venv', 'bin', 'python'), source: 'workspace',
  });
  assert.equal(calls.refreshed, 1, 'the open folder\'s interpreter changed');
  await set({ root: B, key: 'pythonInterpreterPath', value: '/opt/py' });
  assert.equal(calls.refreshed, 1, 'another folder\'s is detected when it is opened');

  answer = await set({ root: A, key: 'defaultPresetId', value: 'preset-b' });
  assert.deepEqual(answer.settings.defaultModel, { base: 'preset-a', workspace: 'preset-b', workspaceUsable: true, effective: 'preset-b' });
  assert.deepEqual(answer.settings.readChats, { base: false, workspace: null, effective: false });

  for (const key of ['memoryWorkspaceEnabled', 'pythonInterpreterPath', 'defaultPresetId']) {
    answer = await set({ root: A, key, value: null });
  }
  assert.equal(answer.settings.defaultModel.effective, 'preset-a');
  const stored = await store.readUIPrefs();
  assert.equal(stored.workspaceScopes[A], undefined, 'an emptied workspace is pruned');
  assert.deepEqual(stored.workspaceScopes[B], { settings: { pythonInterpreterPath: '/opt/py' } });
  assert.ok(calls.changed >= 5);
});

test('a default model that went away falls back to today\'s default on the page', async (t) => {
  const { service, store } = await setupService(t, { usablePresets: ['preset-a'] });
  await store.updateUIPrefs((prefs) => ({ ...prefs, workspaceScopes: { [A]: { settings: { defaultPresetId: 'removed' } } } }));
  const view = await service.describe(A);
  assert.deepEqual(view.defaultModel, { base: 'preset-a', workspace: 'removed', workspaceUsable: false, effective: 'preset-a' });
});

test('at the cap a new workspace is refused, and no kept one is dropped for it', async (t) => {
  const { store, service } = await setupService(t);
  const full = {};
  for (let i = 0; i < MAX_WORKSPACE_SCOPE_ROOTS; i += 1) full[path.resolve(`/work/w${i}`)] = { settings: { rulesWorkspaceEnabled: false } };
  await store.updateUIPrefs((prefs) => ({ ...prefs, workspaceScopes: full }));
  const answer = await service.setSetting({ root: A, key: 'rulesWorkspaceEnabled', value: false });
  assert.equal(answer.ok, false);
  assert.equal(Object.keys((await store.readUIPrefs()).workspaceScopes).length, MAX_WORKSPACE_SCOPE_ROOTS);
});

test('chat:getConfiguration carries the four values for the workspace page only', async () => {
  const ipcMain = createMockIpcMain();
  registerChatConfigurationHandlers({
    ipcMain,
    chatConfiguration: { describe: async () => ({ tools: [] }) },
    getActiveWorkspaceRoot: () => A,
    describeWorkspaceSettings: async (root) => ({ root }),
    REQ,
  });
  assert.deepEqual(await ipcMain.invoke(REQ.CHAT_GET_CONFIGURATION, { scope: 'workspace' }), { tools: [], workspaceSettings: { root: A } });
  assert.deepEqual(await ipcMain.invoke(REQ.CHAT_GET_CONFIGURATION, {}), { tools: [] });
});

// ── Default model ───────────────────────────────────────────────────────────

function sessionSettings({ sessions = [], workspaceDefault, usable = () => true }) {
  const find = (id) => sessions.find((s) => s.id === id) || null;
  return createChatSessionSettings({
    chatHistoryStore: {
      withChatHistoryLock: (fn) => fn(),
      getSessionMeta: async (id) => find(id),
      patchSession: async () => true,
    },
    applyPreset: async () => {},
    // The last explicit choice: what a new chat got before #1582.
    getDefaultPresetId: async () => 'last-choice',
    getWorkspaceDefaultPresetId: async () => workspaceDefault(),
    isPresetUsable: usable,
    applyMode: async () => {},
    log: { warn() {} },
  });
}

test('model: a chat\'s own choice over the workspace default over the last choice', async () => {
  let open = A;
  const defaults = { [A]: 'ws-a-model', [B]: null };
  const settings = sessionSettings({
    sessions: [{ id: 'chosen', modelPresetId: 'picked-in-chat' }],
    workspaceDefault: () => defaults[open],
  });
  assert.equal((await settings.activate('new-chat')).modelPresetId, 'ws-a-model', 'a new chat in A');
  assert.equal((await settings.activate('chosen')).modelPresetId, 'picked-in-chat', 'the chat\'s choice wins');
  open = B;
  assert.equal((await settings.activate('another-new-chat')).modelPresetId, 'last-choice', 'B has none: unchanged behaviour');
});

test('model: a workspace default that is no longer set up falls back to the last choice', async () => {
  const settings = sessionSettings({ workspaceDefault: () => 'removed', usable: (id) => id !== 'removed' });
  assert.equal((await settings.activate('new-chat')).modelPresetId, 'last-choice');
});

test('model: choosing in the chat keeps the workspace default as it was', async () => {
  let stored = 'ws-a-model';
  const settings = sessionSettings({ workspaceDefault: () => stored });
  await settings.activate('new-chat');
  await settings.rememberPreset('picked-in-chat');
  assert.equal(stored, 'ws-a-model');
  assert.equal((await settings.activate('second-new-chat')).modelPresetId, 'ws-a-model');
});

/** A runner whose probes answer from `answers` (path -> version, or null for "not there"). */
function scriptedRunner({ prefs, active, answers = {}, delays = {} }) {
  const spawned = [];
  const service = createPythonRunnerService({
    spawn: (command) => {
      spawned.push(command);
      const answer = Object.prototype.hasOwnProperty.call(answers, command) ? answers[command] : 'Python 3.12.1';
      if (answer === null) {
        const child = new EventEmitter();
        child.stdout = new EventEmitter();
        child.stderr = new EventEmitter();
        setImmediate(() => child.emit('error', Object.assign(new Error(`spawn ${command} ENOENT`), { code: 'ENOENT' })));
        return child;
      }
      const child = fakePython(answer);
      if (delays[command]) {
        // Hold the answer back: the probe of a slow interpreter.
        const { emit } = child;
        child.emit = (...args) => { setTimeout(() => emit.apply(child, args), delays[command]); return true; };
      }
      return child;
    },
    fs, path, os,
    readInterpreterOverride: createInterpreterOverrideReader({ readUIPrefs: async () => prefs, path, getActiveWorkspaceRoot: () => active() }),
    platform: 'darwin',
  });
  return { service, spawned };
}

function scopesWiring({ prefs, active, runner, onRefresh = () => {} }) {
  const { createWorkspaceScopes } = require('../src/main/composition/create-workspace-scopes');
  return createWorkspaceScopes({
    uiPrefsStore: { readUIPrefs: async () => prefs, updateUIPrefs: async (fn) => Object.assign(prefs, fn(prefs)) },
    confirmations: { confirm: async () => ({ confirmed: false }) },
    path,
    workspaceState: { getActiveWorkspaceRoot: () => active() },
    workspaceActivation: { isKnownFolder: async () => true },
    shellSettings: { refresh: async () => {} },
    pythonSettings: { refresh: async () => { onRefresh(); return runner.detect(); } },
    pythonInterpreter: runner,
    mcpService: { pruneConnections: async () => {} },
    chatEngine: { runningWorkspaceRoots: () => new Set() },
    toolRegistry: { getDefinition: () => null },
    llmPresets: { isPresetUsable: async () => true },
    llmConfigStore: { readLLMConfig: async () => ({}) },
    onChanged: () => {},
  });
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

test('a folder switch detects the interpreter again only when the new folder\'s differs', async () => {
  const prefs = { workspaceScopes: { [A]: { settings: { pythonInterpreterPath: './.venv/bin/python' } } } };
  let open = B;
  let refreshed = 0;
  const { service } = scriptedRunner({ prefs, active: () => open });
  const wiring = scopesWiring({ prefs, active: () => open, runner: service, onRefresh: () => { refreshed += 1; } });
  wiring.workspaceChanged(B);
  await settle();
  assert.equal(refreshed, 0, 'before the start\'s detection there is nothing to compare: that one reads the open folder');
  await service.detect();
  wiring.workspaceChanged(B);
  await settle();
  assert.equal(refreshed, 0, 'B has none of its own: the start\'s detection stands');
  open = A;
  wiring.workspaceChanged(A);
  await settle();
  assert.equal(refreshed, 1, 'A has its own interpreter');
  wiring.workspaceChanged(A);
  await settle();
  assert.equal(refreshed, 1, 'the same one again: nothing to detect');
  open = B;
  wiring.workspaceChanged(B);
  await settle();
  assert.equal(refreshed, 2, 'back to the base kit\'s');
  open = A;
  prefs.workspaceScopes[A].settings.defaultPresetId = 'ws-model';
  assert.equal(await wiring.workspaceDefaultPresetId(), 'ws-model', 'the open folder\'s default model');
});

test('after a workspace setting changed the interpreter, the next switch compares with that, not with the switch before', async () => {
  // A and B have no path of their own; A gets one from its page, then B is opened.
  const prefs = { workspaceScopes: {} };
  let open = A;
  const { service } = scriptedRunner({ prefs, active: () => open });
  const wiring = scopesWiring({ prefs, active: () => open, runner: service });
  await service.detect();
  wiring.workspaceChanged(A);
  await settle();
  const answer = await wiring.setSetting({ root: A, key: 'pythonInterpreterPath', value: './.venv/bin/python' });
  assert.equal(answer.ok, true);
  assert.equal(service.describe().command, path.join(A, '.venv', 'bin', 'python'), 'the open folder\'s new interpreter is detected');
  open = B;
  wiring.workspaceChanged(B);
  await settle();
  assert.equal(service.describe().source, 'auto', 'B describes its own interpreter, not A\'s venv');
});

test('an interpreter not there yet is looked for again, not remembered as missing', async () => {
  const venvA = path.join(A, '.venv', 'bin', 'python');
  const venvB = path.join(B, '.venv', 'bin', 'python');
  const prefs = { workspaceScopes: { [A]: { settings: { pythonInterpreterPath: './.venv/bin/python' } }, [B]: { settings: { pythonInterpreterPath: './.venv/bin/python' } } } };
  const answers = { [venvA]: null, [venvB]: null };
  const { service, spawned } = scriptedRunner({ prefs, active: () => A, answers });
  assert.equal((await service.detect()).found, false);
  assert.equal(service.isAvailable(), false);
  assert.equal(service.needsDetectionFor(venvA), true, 'the same path that found nothing: a switch back looks again');

  // A run in B, whose venv is not made yet, is refused; once it exists the next run starts it.
  assert.match((await service.run({ code: 'print(1)', workspaceRoot: B })).error, /No Python 3/);
  answers[venvB] = 'Python 3.12.1';
  let before = spawned.length;
  assert.equal((await service.run({ code: 'print(1)', workspaceRoot: B, cwd: os.tmpdir() })).error, undefined);
  assert.deepEqual(spawned.slice(before), [venvB, venvB], 'probed again, then run');

  // The open folder's venv made later: a run there finds it and the detection takes it over.
  answers[venvA] = 'Python 3.12.1';
  before = spawned.length;
  assert.equal((await service.run({ code: 'print(1)', workspaceRoot: A, cwd: os.tmpdir() })).error, undefined);
  assert.deepEqual(spawned.slice(before), [venvA, venvA]);
  assert.equal(service.isAvailable(), true);
  assert.equal(service.needsDetectionFor(venvA), false);
});

test('quick switches A → B → C: the last folder\'s detection is the one that stays', async () => {
  const own = (root) => path.join(root, '.venv', 'bin', 'python');
  const C = path.resolve('/work/c');
  const prefs = { workspaceScopes: Object.fromEntries([A, B, C].map((root) => [root, { settings: { pythonInterpreterPath: own(root) } }])) };
  let open = A;
  const { service } = scriptedRunner({ prefs, active: () => open, delays: { [own(B)]: 60 } });
  await service.detect();
  open = B;
  const slow = service.detect();
  await new Promise((resolve) => setTimeout(resolve, 5));
  open = C;
  const last = service.detect();
  assert.equal(service.detect(), last, 'a detection asked for while one waits shares the waiting one');
  await Promise.all([slow, last]);
  assert.equal(service.describe().command, own(C), 'B\'s slow probe does not overwrite C\'s');
  assert.equal(service.needsDetectionFor(own(C)), false);
});

test('a run that outlived a folder switch keeps its own folder\'s interpreter', async () => {
  const prefs = {
    pythonInterpreterPath: '/usr/bin/python3',
    workspaceScopes: { [B]: { settings: { pythonInterpreterPath: './.venv/bin/python' } } },
  };
  const { service, spawned } = scriptedRunner({ prefs, active: () => A });
  await service.detect();
  assert.equal(service.describe().command, '/usr/bin/python3', 'A, the open folder, has the base kit\'s');
  const before = spawned.length;
  assert.equal((await service.run({ code: 'print(1)', workspaceRoot: B, cwd: os.tmpdir() })).error, undefined);
  assert.equal(spawned.at(-1), path.join(B, '.venv', 'bin', 'python'), 'the run in B starts B\'s venv');
  assert.equal((await service.run({ code: 'print(1)', workspaceRoot: A, cwd: os.tmpdir() })).error, undefined);
  assert.equal(spawned.at(-1), '/usr/bin/python3', 'a run in A the open folder\'s');
  assert.equal(spawned.length - before, 3, 'B\'s interpreter was probed once, A\'s not again');
  assert.equal(service.describe().command, '/usr/bin/python3', 'the open folder\'s detection is untouched');
});
