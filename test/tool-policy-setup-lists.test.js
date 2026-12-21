// Accepting a setup list into the signed policy (#1584): one write for the
// grants and the record, a receipt for exactly those grants, nothing narrowed.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { createToolPolicyStore, POLICY_FILENAME } = require('../src/main/services/tool-policy-store');
const {
  CONFIRMATION_ACTIONS,
  createConfirmationReceipts,
  setupListSubject,
} = require('../src/application/permissions/user-confirmation');
const { normalizeSetupGrants } = require('../src/application/permissions/tool-policy-rules');
const { removeTempDir } = require('./helpers/temp-dir');

const HASH = 'a'.repeat(64);
const ROOT = '/work/customer-portal';

function makeSafeStorage(available = true) {
  return {
    isEncryptionAvailable: () => available,
    encryptString: (plain) => Buffer.from(`enc:${plain}`, 'utf8'),
    decryptString: (buf) => {
      const s = buf.toString('utf8');
      if (!s.startsWith('enc:')) throw new Error('bad cipher');
      return s.slice(4);
    },
  };
}

async function makeStore(t, { available = true } = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'snotra-setup-policy-'));
  t.after(() => removeTempDir(dir));
  const receipts = createConfirmationReceipts();
  const store = createToolPolicyStore({
    confirmationReceipts: receipts,
    userDataPath: dir,
    secretStore: makeSafeStorage(available),
    fs,
    path,
    crypto,
    uiPrefsPath: path.join(dir, 'ui-preferences.json'),
    log: { warn() {} },
    now: () => 5000,
  });
  /** A receipt as the native dialog hands it out for exactly these grants. */
  const confirm = (root, grants) => receipts.issue({
    action: CONFIRMATION_ACTIONS.SETUP_LIST,
    subject: setupListSubject(root, normalizeSetupGrants(grants)),
  });
  return { dir, store, confirm };
}

const GRANTS = {
  hosts: ['gitlab.example.com'],
  folders: [{ path: '/work/shared/styleguide' }],
  programs: [{ path: '/opt/homebrew/bin/glab', domains: ['gitlab.example.com'] }],
  mode: null,
};
const RECORD = { id: 'ws_3f9c2a71', hash: HASH, seen: ['host:gitlab.example.com', 'program:glab'] };

test('accepting grants hosts, folders and programs for the workspace and records the review in one write', async (t) => {
  const { store, confirm } = await makeStore(t);
  const before = (await store.read()).revision;
  const result = await store.acceptSetupList(ROOT, GRANTS, RECORD, { confirmation: confirm(ROOT, GRANTS) });
  assert.equal(result.ok, true, JSON.stringify(result.error));
  assert.equal(result.revision, before + 1);
  assert.deepEqual(result.workspaceHosts[ROOT], ['gitlab.example.com']);
  assert.deepEqual(result.workspaceReadFolders[ROOT], [{ path: '/work/shared/styleguide' }]);
  assert.deepEqual(result.workspaceProgramAllowances[ROOT].map((a) => [a.path, a.domains]), [['/opt/homebrew/bin/glab', ['gitlab.example.com']]]);
  assert.deepEqual(result.setupLists[ROOT], { id: 'ws_3f9c2a71', hash: HASH, reviewedAt: 5000, seen: RECORD.seen });
  // Nothing outside the workspace moved: no global grant, no sandbox off, no mode.
  assert.deepEqual(result.globalHosts, []);
  assert.deepEqual(result.unsandboxedWorkspaces, []);
  assert.deepEqual(result.workspaceModes, {});
  assert.deepEqual(store.setupListRecordOf(await store.read(), ROOT), result.setupLists[ROOT]);
});

test('without a receipt for exactly these grants nothing is written', async (t) => {
  const { store, confirm } = await makeStore(t);
  const none = await store.acceptSetupList(ROOT, GRANTS, RECORD);
  assert.equal(none.ok, false);
  assert.equal(none.error.key, 'permissions.error.notConfirmed');
  // A receipt for fewer hosts is not one for more.
  const fewer = { ...GRANTS, hosts: [] };
  const wider = await store.acceptSetupList(ROOT, GRANTS, RECORD, { confirmation: confirm(ROOT, fewer) });
  assert.equal(wider.ok, false);
  // Nor one for another workspace.
  const elsewhere = await store.acceptSetupList(ROOT, GRANTS, RECORD, { confirmation: confirm('/work/other', GRANTS) });
  assert.equal(elsewhere.ok, false);
  const state = await store.read();
  assert.deepEqual(state.workspaceHosts, {});
  assert.deepEqual(state.setupLists, {});
});

test('a review that grants nothing needs no receipt, and a tightening mode none either', async (t) => {
  const { store } = await makeStore(t);
  const empty = { hosts: [], folders: [], programs: [], mode: null };
  assert.equal((await store.acceptSetupList(ROOT, empty, RECORD)).ok, true);
  const askAll = await store.acceptSetupList(ROOT, { ...empty, mode: 'ask-all' }, RECORD);
  assert.equal(askAll.ok, true);
  assert.equal(askAll.workspaceModes[ROOT], 'ask-all');
});

test('a request that lost an entry on the way is refused, not half stored', async (t) => {
  const { store, confirm } = await makeStore(t);
  const bad = { ...GRANTS, hosts: ['gitlab.example.com', '*.com'] };
  const result = await store.acceptSetupList(ROOT, bad, RECORD, { confirmation: confirm(ROOT, bad) });
  assert.equal(result.ok, false);
  assert.equal(result.error.key, 'setupList.error.invalid');
  const auto = await store.acceptSetupList(ROOT, { hosts: [], folders: [], programs: [], mode: 'auto' }, RECORD);
  assert.equal(auto.ok, false, 'Auto never comes from a list');
  const noHash = await store.acceptSetupList(ROOT, { hosts: [], folders: [], programs: [], mode: null }, { seen: [] });
  assert.equal(noHash.ok, false);
});

test('without encrypted storage no grant is stored', async (t) => {
  const { store, confirm } = await makeStore(t, { available: false });
  const result = await store.acceptSetupList(ROOT, GRANTS, RECORD, { confirmation: confirm(ROOT, GRANTS) });
  assert.equal(result.ok, false);
  assert.equal(result.error.key, 'setupList.error.needsEncryption');
});

test('a program gets the hosts added to what it had here; a writable folder is never narrowed', async (t) => {
  const { store, confirm } = await makeStore(t);
  const firstGrants = {
    hosts: [],
    folders: [{ path: '/work/shared', write: true }],
    programs: [{ path: '/opt/homebrew/bin/glab', domains: ['gitlab.example.com'] }],
    mode: null,
  };
  assert.equal((await store.acceptSetupList(ROOT, firstGrants, RECORD, { confirmation: confirm(ROOT, firstGrants) })).ok, true);
  const second = {
    hosts: [],
    folders: [{ path: '/work/shared' }],
    programs: [{ path: '/opt/homebrew/bin/glab', domains: ['registry.example.com'] }],
    mode: null,
  };
  const result = await store.acceptSetupList(ROOT, second, RECORD, { confirmation: confirm(ROOT, second) });
  assert.equal(result.ok, true);
  assert.deepEqual(result.workspaceProgramAllowances[ROOT][0].domains, ['gitlab.example.com', 'registry.example.com']);
  assert.deepEqual(result.workspaceReadFolders[ROOT], [{ path: '/work/shared', write: true }]);
});

test('a failed signature drops the records with the grants; a reset of the workspace drops its record', async (t) => {
  const { dir, store, confirm } = await makeStore(t);
  await store.acceptSetupList(ROOT, GRANTS, RECORD, { confirmation: confirm(ROOT, GRANTS) });
  await store.acceptSetupList('/work/b', { hosts: [], folders: [], programs: [], mode: null }, RECORD);
  assert.ok((await store.read()).setupLists['/work/b']);
  assert.ok((await store.resetWorkspaceRules('/work/b')).setupLists['/work/b'] === undefined);
  const file = path.join(dir, POLICY_FILENAME);
  const stored = JSON.parse(await fs.readFile(file, 'utf8'));
  stored.payload.setupLists[ROOT].seen.push('host:evil.example.com');
  await fs.writeFile(file, JSON.stringify(stored), 'utf8');
  const tampered = await store.read();
  assert.equal(tampered.integrity, 'invalid');
  assert.deepEqual(tampered.setupLists, {});
  assert.deepEqual(tampered.workspaceHosts, {});
});
