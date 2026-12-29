'use strict';

// `settings:setWorkspaceScope` (#1581): Only here / Off here for a
// workspace's tools, MCP servers and skills. A known folder only; an
// execution tool switched on for a workspace is confirmed like its global
// switch (#1104); what changes outside the file follows at once.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const { REQUEST_CHANNELS: REQ } = require('../src/shared/ipc-channels');
const { MAX_WORKSPACE_SCOPE_ROOTS } = require('../src/shared/contracts/workspace-scopes');
const { createStorageService } = require('../src/main/services/storage-service');
const { createWorkspaceScopeService } = require('../src/main/services/workspace-scope-service');
const { registerWorkspaceScopeHandlers } = require('../src/main/ipc/workspace-scope-handlers');
const { createMcpWorkspaceLifecycle } = require('../src/main/services/mcp-workspace-lifecycle');
const { createMockIpcMain } = require('./helpers/mock-ipc');
const { createMockProviderCatalog } = require('./helpers/provider-ports');
const { createTestConfirmations } = require('./helpers/confirmations');
const { removeTempDir } = require('./helpers/temp-dir');

const ACTIVE = path.resolve('/work/active');
const KNOWN = path.resolve('/work/known');
const STRANGER = path.resolve('/work/stranger');

/** `dialogResponse` answers every confirmation: 0 confirms, 1 cancels. */
async function setup(t, { dialogResponse = 0, isEssentialTool } = {}) {
  const prompts = [];
  const { confirmations, storeReceipts, confirmed } = createTestConfirmations({
    dialog: { showMessageBox: async (options) => { prompts.push(options); return { response: dialogResponse }; } },
  });
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'snotra-scope-ipc-'));
  t.after(() => removeTempDir(dir));
  const storage = createStorageService({
    userDataPath: dir,
    secretStore: { isEncryptionAvailable: () => false },
    fs,
    path,
    providerCatalog: createMockProviderCatalog(() => null),
    maxChatSessions: 3,
    maxFolderHistory: 5,
    defaultProviderId: 'openai',
    confirmationReceipts: storeReceipts,
  });
  const calls = { refreshed: [], pruned: 0, changed: 0 };
  const service = createWorkspaceScopeService({
    uiPrefsStore: storage,
    confirmations,
    path,
    getActiveWorkspaceRoot: () => ACTIVE,
    isKnownWorkspaceRoot: async (root) => root === KNOWN,
    executionSettings: {
      shell_execute: { refresh: async () => { calls.refreshed.push('shell_execute'); } },
      run_python: { refresh: async () => { calls.refreshed.push('run_python'); } },
    },
    pruneMcpConnections: async () => { calls.pruned += 1; },
    onChanged: () => { calls.changed += 1; },
    ...(isEssentialTool ? { isEssentialTool } : {}),
    platform: 'darwin',
  });
  const ipcMain = createMockIpcMain();
  registerWorkspaceScopeHandlers({ ipcMain, workspaceScopes: service, REQ });
  const set = (request) => ipcMain.invoke(REQ.SETTINGS_SET_WORKSPACE_SCOPE, request);
  return { set, storage, prompts, calls, confirmed };
}

test('the open folder and a folder opened before take a scope; any other path is refused', async (t) => {
  const { set, storage, calls } = await setup(t);
  const active = await set({ root: ACTIVE, kind: 'tools', names: ['web_search'], scope: 'offHere' });
  assert.equal(active.ok, true);
  assert.deepEqual(active.scope.tools, { on: [], off: ['web_search'] });
  const known = await set({ root: KNOWN, kind: 'skills', names: ['notes'], scope: 'here' });
  assert.equal(known.ok, true);

  const refused = await set({ root: STRANGER, kind: 'tools', names: ['web_search'], scope: 'offHere' });
  assert.equal(refused.ok, false);
  assert.equal(refused.error.key, 'settings.error.workspaceScope.unknownRoot');
  const stored = (await storage.readUIPrefs()).workspaceScopes;
  assert.deepEqual(Object.keys(stored).sort(), [ACTIVE, KNOWN].sort());
  assert.equal(calls.changed, 2, 'open views hear of each change, not of the refusal');
});

test('a malformed request changes nothing', async (t) => {
  const { set, storage } = await setup(t);
  for (const request of [null, { root: ACTIVE }, { root: ACTIVE, kind: 'tools', names: ['x'], scope: 'on' }]) {
    const result = await set(request);
    assert.equal(result.ok, false);
    assert.equal(result.error.key, 'settings.error.workspaceScope.invalid');
  }
  assert.equal((await storage.readUIPrefs()).workspaceScopes, undefined);
});

test('an execution tool switched on for a workspace asks, like its global switch, and is bound to that root', async (t) => {
  const { set, storage, prompts, calls } = await setup(t);
  const result = await set({ root: ACTIVE, kind: 'tools', names: ['shell_execute', 'web_search'], scope: 'here' });
  assert.equal(result.ok, true);
  assert.equal(prompts.length, 1, 'one prompt, for the execution tool only');
  assert.deepEqual(result.scope.tools.on, ['shell_execute', 'web_search']);
  assert.deepEqual(calls.refreshed, ['shell_execute'], 'the runner re-reads its switch at once');
  // Already on here: no second prompt.
  await set({ root: ACTIVE, kind: 'tools', names: ['shell_execute'], scope: 'here' });
  assert.equal(prompts.length, 1);
  assert.deepEqual((await storage.readUIPrefs()).workspaceScopes[ACTIVE].tools.on.sort(), ['shell_execute', 'web_search']);
});

test('declined, the execution tool stays out and the rest goes through', async (t) => {
  const { set, storage, prompts } = await setup(t, { dialogResponse: 1 });
  const result = await set({ root: ACTIVE, kind: 'tools', names: ['run_python', 'web_search'], scope: 'here' });
  assert.equal(prompts.length, 1);
  assert.deepEqual(result.notConfirmed, ['run_python']);
  assert.deepEqual((await storage.readUIPrefs()).workspaceScopes[ACTIVE].tools.on, ['web_search']);
});

test('leaving an execution tool out asks nothing', async (t) => {
  const { set, prompts } = await setup(t, { dialogResponse: 1 });
  const result = await set({ root: ACTIVE, kind: 'tools', names: ['shell_execute'], scope: 'offHere' });
  assert.equal(result.ok, true);
  assert.equal(prompts.length, 0);
  // Granted or not: there is nothing to leave out (#1696).
  assert.deepEqual(result.scope.tools.off, []);
});

test('an MCP server\'s scope closes what is needed nowhere any more', async (t) => {
  const { set, calls } = await setup(t);
  await set({ root: ACTIVE, kind: 'mcpServers', names: ['github'], scope: 'offHere' });
  assert.equal(calls.pruned, 1);
  await set({ root: ACTIVE, kind: 'skills', names: ['notes'], scope: 'offHere' });
  assert.equal(calls.pruned, 1, 'a skill closes no server');
});

test('on a workspace switch the servers of the new folder and of running runs stay (#1581)', async () => {
  const asked = [];
  const lifecycle = createMcpWorkspaceLifecycle({
    mcpService: { pruneConnections: async (roots) => { asked.push([...roots]); } },
    runningWorkspaceRoots: () => new Set([KNOWN]),
  });
  await lifecycle.prune(ACTIVE);
  assert.deepEqual(asked, [[ACTIVE, KNOWN]]);
  // A failure is logged, never thrown into the switch.
  const warned = [];
  const failing = createMcpWorkspaceLifecycle({
    mcpService: { pruneConnections: async () => { throw new Error('gone'); } },
    runningWorkspaceRoots: () => [],
    log: { warn: (line) => warned.push(line) },
  });
  await failing.prune(ACTIVE);
  assert.equal(warned.length, 1);
});

test('the global switch on, Only here still asks: declined, nothing is stored (#1581)', async (t) => {
  const { set, storage, prompts, confirmed } = await setup(t, { dialogResponse: 1 });
  const { CONFIRMATION_ACTIONS } = require('../src/application/permissions/user-confirmation');
  await storage.updateUIPrefs((prefs) => ({ ...prefs, shellExecutionEnabled: true }), {
    confirmations: { shellExecutionEnabled: confirmed(CONFIRMATION_ACTIONS.SHELL_EXECUTION).confirmation },
  });
  assert.equal((await storage.readUIPrefs()).shellExecutionEnabled, true);
  const result = await set({ root: ACTIVE, kind: 'tools', names: ['shell_execute'], scope: 'here' });
  assert.equal(prompts.length, 1);
  assert.deepEqual(result.notConfirmed, ['shell_execute']);
  assert.equal((await storage.readUIPrefs()).workspaceScopes, undefined);
});

test('an essential tool cannot be left out of a workspace (#195)', async (t) => {
  const { set, storage } = await setup(t, { isEssentialTool: (name) => name === 'load_skill' });
  const result = await set({ root: ACTIVE, kind: 'tools', names: ['web_search', 'load_skill'], scope: 'offHere' });
  assert.equal(result.ok, false);
  assert.equal(result.error.key, 'settings.error.workspaceScope.essential');
  assert.equal((await storage.readUIPrefs()).workspaceScopes, undefined, 'nothing of the request is stored');
  const ok = await set({ root: ACTIVE, kind: 'tools', names: ['load_skill'], scope: 'here' });
  assert.equal(ok.ok, true, 'Only here on an essential tool is harmless and goes through');
});

test('at the cap a new workspace is refused, and no workspace kept so far is dropped for it', async (t) => {
  const { set, storage } = await setup(t);
  /** @type {Record<string, unknown>} */
  const full = {};
  for (let index = 0; index < MAX_WORKSPACE_SCOPE_ROOTS; index += 1) {
    full[path.resolve(`/work/old-${index}`)] = { skills: { off: ['notes'] } };
  }
  await storage.updateUIPrefs((prefs) => ({ ...prefs, workspaceScopes: full }));
  const refused = await set({ root: ACTIVE, kind: 'skills', names: ['notes'], scope: 'offHere' });
  assert.equal(refused.ok, false);
  assert.equal(refused.error.key, 'settings.error.workspaceScope.full');
  assert.deepEqual(refused.error.params, { count: MAX_WORKSPACE_SCOPE_ROOTS });
  const kept = (await storage.readUIPrefs()).workspaceScopes;
  assert.equal(Object.keys(kept).length, MAX_WORKSPACE_SCOPE_ROOTS);
  assert.equal(kept[ACTIVE], undefined);
  assert.ok(kept[path.resolve('/work/old-0')], 'the oldest stays');

  // Inherit on a new workspace stores nothing, so it is no error at the cap.
  const known = await set({ root: ACTIVE, kind: 'skills', names: ['notes'], scope: 'inherit' });
  assert.equal(known.ok, true);
});
