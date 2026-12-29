'use strict';

// *Make available everywhere* for a workspace's own grant (#1583): a host, a
// kept folder, a program allowance or an environment variable moves into the
// base kit through main — asked natively with the dialog for every workspace,
// stored with its receipt, taken out of the workspace afterwards. The
// renderer names only kind, workspace and key; what moves is read from the
// signed policy.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const { createToolPolicyStore, MAX_WORKSPACE_HOSTS } = require('../src/main/services/tool-policy-store');
const { registerToolPermissionsForTest: registerToolPermissionHandlers } = require('./helpers/tool-permission-handlers');
const { createToolApprovalAdapter } = require('../src/main/adapters/tool-approval-adapter');
const { createSessionGrants } = require('../src/application/permissions/session-grants');
const { REQUEST_CHANNELS: REQ, PUSH_CHANNELS: PUSH } = require('../src/shared/ipc-channels');
const { createMockIpcMain } = require('./helpers/mock-ipc');
const { createTestConfirmations, ACCEPT_EVERY_RECEIPT } = require('./helpers/confirmations');
const { removeTempDir } = require('./helpers/temp-dir');
const { normalizeGrantRequest } = require('../src/main/services/workspace-grant-promotion');

const A = path.resolve('/tmp/snotra-promote-a');
const GLAB = '/opt/homebrew/bin/glab';

function makeSafeStorage(available = true) {
  return {
    isEncryptionAvailable: () => available,
    encryptString: (plain) => Buffer.from(`enc:${plain}`, 'utf8'),
    decryptString: (buf) => buf.toString('utf8').slice(4),
  };
}

function storeAt(dir, confirmationReceipts, available = true) {
  return createToolPolicyStore({
    userDataPath: dir, secretStore: makeSafeStorage(available), fs, path, crypto, log: { warn() {} }, confirmationReceipts,
  });
}

/** Workspace A with one grant of each kind, written as if every card had been confirmed. */
async function seed(dir) {
  const store = storeAt(dir, ACCEPT_EVERY_RECEIPT);
  const ok = (result) => assert.equal(result.ok, true, JSON.stringify(result.error));
  ok(await store.addWorkspaceHosts(A, ['gitlab.example.com'], { confirmation: {} }));
  ok(await store.addReadFolders([{ path: '/Users/u/Templates', write: true }], { root: A, confirmation: {} }));
  ok(await store.setProgramAllowance(
    { path: GLAB, domains: ['gitlab.example.com'], writePaths: [], credentials: [{ name: 'GITLAB_TOKEN', id: 'abcdefgh' }] },
    { root: A, confirmation: {}, secrets: { abcdefgh: 'glpat-secret' } },
  ));
  ok(await store.setEnvironmentVariable({ name: 'LANG', value: 'C' }, { root: A, confirmation: {} }));
}

async function setupMain(t, { dialogResponse = 0, available = true, keepable = () => true } = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'snotra-promote-'));
  t.after(() => removeTempDir(dir));
  await seed(dir);
  const dialogCalls = [];
  const dialog = {
    async showMessageBox(_win, options) {
      dialogCalls.push(options || _win);
      return { response: dialogResponse };
    },
  };
  const getMainWindow = () => ({ isDestroyed: () => false });
  const { confirmations, storeReceipts } = createTestConfirmations({ dialog, getMainWindow });
  const toolPolicyStore = storeAt(dir, storeReceipts, available);
  const ipcMain = createMockIpcMain();
  registerToolPermissionHandlers({
    ipcMain,
    dialog,
    confirmations,
    getMainWindow,
    toolPolicyStore,
    approvals: createToolApprovalAdapter({ randomUUID: () => crypto.randomUUID(), PUSH, log: { warn() {} } }),
    sessionGrants: createSessionGrants(),
    getActiveWorkspaceRoot: () => A,
    REQ,
    PUSH,
    getLocale: () => 'en',
    listKnownWorkspaces: async () => [],
    listRecentWorkspaces: async () => [],
    folderExists: async () => true,
    outsideAccess: { isKeepable: async (folderPath) => keepable(folderPath) },
    platform: 'darwin',
    homeDir: '/Users/u',
  });
  let notified = 0;
  const sender = { id: 1, sent: [], send() { notified += 1; }, isDestroyed: () => false, once() {} };
  const call = (...args) => ipcMain.handlers.get(REQ.TOOL_PERMISSIONS_MAKE_GRANT_GLOBAL)({ sender }, ...args);
  const callLocal = (...args) => ipcMain.handlers.get(REQ.TOOL_PERMISSIONS_MAKE_GRANT_LOCAL)({ sender }, ...args);
  return { toolPolicyStore, dialogCalls, call, callLocal, notified: () => notified };
}

test('the request: a known kind and a key, nothing else', () => {
  assert.deepEqual(normalizeGrantRequest({ kind: 'host', root: A, key: 'x.org' }), { kind: 'host', root: A, key: 'x.org' });
  assert.equal(normalizeGrantRequest({ kind: 'rule', root: A, key: 'x' }), null);
  assert.equal(normalizeGrantRequest({ kind: 'host', root: A, key: '' }), null);
  assert.equal(normalizeGrantRequest({ kind: 'host', root: A, key: 'x'.repeat(5000) }), null);
  assert.equal(normalizeGrantRequest(null), null);
});

test('a host moves into the base kit, asked as a host for every workspace', async (t) => {
  const s = await setupMain(t);
  const result = await s.call({ kind: 'host', root: A, key: 'gitlab.example.com' });
  assert.equal(result.ok, true);
  assert.equal(s.dialogCalls.length, 1);
  assert.match(s.dialogCalls[0].detail, /gitlab\.example\.com/);
  const state = await s.toolPolicyStore.read();
  assert.deepEqual(state.globalHosts, ['gitlab.example.com']);
  assert.equal(state.workspaceHosts[A], undefined, 'gone from the workspace');
});

test('a kept folder moves with its access; the dialog speaks of every workspace', async (t) => {
  const s = await setupMain(t);
  const result = await s.call({ kind: 'folder', root: A, key: '/Users/u/Templates' });
  assert.equal(result.ok, true);
  assert.equal(s.dialogCalls.length, 1);
  assert.match(`${s.dialogCalls[0].message}\n${s.dialogCalls[0].detail}`, /every workspace/i);
  const state = await s.toolPolicyStore.read();
  assert.deepEqual(state.globalReadFolders, [{ path: '/Users/u/Templates', write: true }]);
  assert.equal(state.workspaceReadFolders[A], undefined);
});

test('a folder the lines refuse for every workspace stays where it is, without a dialog', async (t) => {
  const s = await setupMain(t, { keepable: () => false });
  const result = await s.call({ kind: 'folder', root: A, key: '/Users/u/Templates' });
  assert.equal(result.ok, false);
  assert.equal(result.error.key, 'permissions.writeFolders.error.notAllowed');
  assert.equal(s.dialogCalls.length, 0);
  assert.equal((await s.toolPolicyStore.read()).workspaceReadFolders[A].length, 1);
});

test('a program allowance moves in one write and keeps its stored token', async (t) => {
  const s = await setupMain(t);
  const result = await s.call({ kind: 'program', root: A, key: GLAB });
  assert.equal(result.ok, true);
  assert.equal(s.dialogCalls.length, 1);
  const state = await s.toolPolicyStore.read();
  assert.deepEqual(state.programAllowances.map((entry) => entry.path), [GLAB]);
  assert.equal(state.workspaceProgramAllowances[A], undefined);
  const combined = await s.toolPolicyStore.readProgramAllowances(null);
  assert.deepEqual(combined.map((entry) => entry.path), [GLAB]);
  assert.deepEqual(combined[0].credentials.map((c) => c.id), ['abcdefgh'], 'the same credential, so the same stored value');
});

test('a variable moves with its value', async (t) => {
  const s = await setupMain(t);
  const result = await s.call({ kind: 'environment', root: A, key: 'LANG' });
  assert.equal(result.ok, true);
  assert.equal(s.dialogCalls.length, 1);
  assert.match(s.dialogCalls[0].detail, /LANG=C/);
  assert.deepEqual(await s.toolPolicyStore.readEnvironment(A), [{ name: 'LANG', value: 'C', scope: 'global' }]);
});

test('a cancelled dialog moves nothing and says so as cancelled', async (t) => {
  const s = await setupMain(t, { dialogResponse: 1 });
  const result = await s.call({ kind: 'host', root: A, key: 'gitlab.example.com' });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'cancelled');
  assert.equal(result.error.key, 'permissions.makeGlobal.error.notConfirmed');
  const state = await s.toolPolicyStore.read();
  assert.deepEqual(state.globalHosts, []);
  assert.deepEqual(state.workspaceHosts[A], ['gitlab.example.com']);
});

test('what the workspace does not hold, an unknown root and no encryption are refused before any dialog', async (t) => {
  const s = await setupMain(t);
  const missing = await s.call({ kind: 'host', root: A, key: 'evil.example.com' });
  assert.equal(missing.error.key, 'permissions.makeGlobal.error.notFound');
  const unknown = await s.call({ kind: 'host', root: '/somewhere/else', key: 'gitlab.example.com' });
  assert.equal(unknown.error.key, 'permissions.error.noWorkspace');
  const invalid = await s.call({ kind: 'rule', root: A, key: 'x' });
  assert.equal(invalid.error.key, 'permissions.makeGlobal.error.invalid');
  assert.equal(s.dialogCalls.length, 0);
});

test('without encrypted storage nothing is asked or moved', async (t) => {
  const s = await setupMain(t, { available: false });
  const result = await s.call({ kind: 'environment', root: A, key: 'LANG' });
  assert.equal(result.ok, false);
  assert.equal(result.error.key, 'permissions.makeGlobal.error.needsEncryption');
  assert.equal(s.dialogCalls.length, 0);
});

// ── The way back (#1691): *Allow in this workspace only* ──

const GRANTS = [['host', 'gitlab.example.com'], ['folder', '/Users/u/Templates'], ['program', GLAB], ['environment', 'LANG']];

/** What the policy holds, without what every write changes. */
const holdings = (state) => ({
  hosts: [state.globalHosts, state.workspaceHosts],
  folders: [state.globalReadFolders, state.workspaceReadFolders],
  programs: [state.programAllowances, state.workspaceProgramAllowances],
  variables: [state.environment, state.workspaceEnvironment],
});

test('each kind goes to every workspace and back to where it was, without a second dialog', async (t) => {
  const s = await setupMain(t);
  const before = holdings(await s.toolPolicyStore.read());
  for (const [kind, key] of GRANTS) assert.equal((await s.call({ kind, root: A, key })).ok, true, kind);
  assert.equal(s.dialogCalls.length, 4);
  const notified = s.notified();
  for (const [kind, key] of GRANTS) assert.equal((await s.callLocal({ kind, root: A, key })).ok, true, kind);
  assert.equal(s.dialogCalls.length, 4, 'it only takes away: main asks nothing');
  assert.ok(s.notified() > notified);
  assert.deepEqual(holdings(await s.toolPolicyStore.read()), before);
  assert.deepEqual(await s.toolPolicyStore.readAllowanceSecretValues(), ['glpat-secret'], 'the token came along');
});

test('what the workspace holds as well stays as wide as it was here', async (t) => {
  const s = await setupMain(t);
  const dir = path.dirname(s.toolPolicyStore.getPolicyPath());
  const open = storeAt(dir, ACCEPT_EVERY_RECEIPT);
  await open.addGlobalHosts(['gitlab.example.com'], { confirmation: {} });
  await open.addReadFolders([{ path: '/Users/u/Templates' }], { root: null, confirmation: {} });
  await open.addReadFolders([{ path: '/Users/u/Notes' }], { root: A, confirmation: {} });
  await open.addReadFolders([{ path: '/Users/u/Notes', write: true }], { root: null, confirmation: {} });
  await open.setProgramAllowance({ path: GLAB, domains: ['other.example.com'], writePaths: [], credentials: [] }, { root: null, confirmation: {} });
  await open.setEnvironmentVariable({ name: 'LANG', value: 'de' }, { root: null, confirmation: {} });
  const applied = await s.toolPolicyStore.readProgramAllowances(A);

  for (const [kind, key] of [...GRANTS, ['folder', '/Users/u/Notes']]) assert.equal((await s.callLocal({ kind, root: A, key })).ok, true, key);
  const state = await s.toolPolicyStore.read();
  assert.deepEqual(state.workspaceHosts[A], ['gitlab.example.com']);
  assert.deepEqual(state.workspaceReadFolders[A], [{ path: '/Users/u/Templates', write: true }, { path: '/Users/u/Notes', write: true }]);
  assert.deepEqual(await s.toolPolicyStore.readProgramAllowances(A), applied);
  assert.deepEqual(state.workspaceEnvironment[A], [{ name: 'LANG', value: 'C' }], 'its own value stands');
  assert.deepEqual([state.globalHosts, state.globalReadFolders, state.programAllowances, state.environment], [[], [], [], []]);
});

test('the way back works without encrypted storage, and refuses what is not global, unknown or made up', async (t) => {
  const s = await setupMain(t, { available: false });
  const open = storeAt(path.dirname(s.toolPolicyStore.getPolicyPath()), ACCEPT_EVERY_RECEIPT);
  await open.addGlobalHosts(['example.org'], { confirmation: {} });
  const refused = async (request) => (await s.callLocal(request)).error.key;
  assert.equal(await refused({ kind: 'host', root: A, key: 'gitlab.example.com' }), 'permissions.makeLocal.error.notFound');
  assert.equal(await refused({ kind: 'host', root: '/somewhere/else', key: 'example.org' }), 'permissions.error.noWorkspace');
  assert.equal(await refused({ kind: 'rule', root: A, key: 'x' }), 'permissions.makeLocal.error.invalid');
});

test('a full workspace refuses the move, and nothing is lost', async (t) => {
  const s = await setupMain(t);
  const open = storeAt(path.dirname(s.toolPolicyStore.getPolicyPath()), ACCEPT_EVERY_RECEIPT);
  await open.addGlobalHosts(['example.org'], { confirmation: {} });
  for (let i = 1; i < MAX_WORKSPACE_HOSTS; i += 1) await open.addWorkspaceHosts(A, [`h${i}.example.com`], { confirmation: {} });
  const result = await s.callLocal({ kind: 'host', root: A, key: 'example.org' });
  assert.equal(result.error.key, 'permissions.workspaceHosts.error.tooMany');
  assert.deepEqual((await s.toolPolicyStore.read()).globalHosts, ['example.org']);
});
