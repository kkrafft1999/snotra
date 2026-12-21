// A workspace's setup list reviewed and accepted (#1584), against a real
// folder and the real signed policy store. The security lines of the issue:
// a list from a cloned repository grants nothing until accepted, and no list
// can switch the sandbox off, choose Auto or open phone access.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { createToolPolicyStore } = require('../src/main/services/tool-policy-store');
const { createSetupListFiles } = require('../src/main/services/workspace-setup-list-files');
const { createWorkspaceSetupList } = require('../src/main/services/workspace-setup-list');
const { CONFIRMATION_ACTIONS, createConfirmationReceipts } = require('../src/application/permissions/user-confirmation');
const { removeTempDir } = require('./helpers/temp-dir');

function makeSafeStorage() {
  return {
    isEncryptionAvailable: () => true,
    encryptString: (plain) => Buffer.from(`enc:${plain}`, 'utf8'),
    decryptString: (buf) => buf.toString('utf8').slice(4),
  };
}

const LIST = {
  version: 1,
  id: 'ws_3f9c2a71b0e4d5c6',
  name: 'customer-portal',
  purpose: 'Frontend and merge requests in GitLab',
  needs: {
    tools: ['shell_execute', 'run_python'],
    mcpServers: [{ name: 'GitLab', reason: 'Issues and merge requests' }, { name: 'Confluence' }],
    hosts: [{ host: 'gitlab.example.com', reason: 'glab and git push' }],
    programs: [{ program: 'glab', hosts: ['gitlab.example.com'], reason: 'Create merge requests' }],
    folders: [{ path: '../shared', reason: 'Colours and fonts' }],
    sandbox: 'off',
    phoneAccess: true,
    defaultMode: 'auto',
  },
};

/**
 * A workspace folder with a sibling folder outside it, the policy store, and
 * the service wired as the permission service wires it.
 */
async function setup(t, { list = LIST, decline = false } = {}) {
  const base = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'snotra-setup-list-')));
  t.after(() => removeTempDir(base));
  const root = path.join(base, 'customer-portal');
  await fs.mkdir(path.join(root, '.agents'), { recursive: true });
  await fs.mkdir(path.join(base, 'shared'));
  const userData = path.join(base, 'user-data');
  await fs.mkdir(userData);
  if (list !== null) await writeList(root, list);
  const receipts = createConfirmationReceipts();
  const store = createToolPolicyStore({
    confirmationReceipts: receipts,
    userDataPath: userData,
    secretStore: makeSafeStorage(),
    fs,
    path,
    crypto,
    uiPrefsPath: path.join(userData, 'ui-preferences.json'),
    log: { warn() {} },
  });
  /** @type {Array<{ action: string, subject: string, prompt: any }>} */
  const asked = [];
  /** @type {unknown[]} */
  const scopeRequests = [];
  let active = root;
  const service = createWorkspaceSetupList({
    files: createSetupListFiles({ fs, path, crypto }),
    toolPolicyStore: store,
    getActiveWorkspaceRoot: () => active,
    describeConfiguration: async () => ({
      tools: [
        { name: 'shell_execute', on: true, reason: null },
        { name: 'run_python', on: false, reason: 'switchedOff' },
      ],
      mcpServers: [{ id: 'gitlab', label: 'GitLab', available: false }],
      skills: [],
    }),
    knownToolNames: () => ['shell_execute', 'run_python', 'read_file'],
    setWorkspaceScope: async (request) => {
      scopeRequests.push(request);
      return { ok: true };
    },
    resolveProgram: async (name) => (name === 'glab' ? { ok: true, path: '/opt/homebrew/bin/glab' } : { ok: false }),
    folderAllowed: async () => true,
    confirmLoosening: async (action, subject, prompt) => {
      asked.push({ action, subject, prompt });
      return decline ? null : receipts.issue({ action, subject });
    },
    canStoreLoosening: async () => true,
    afterPolicyChange: (notify) => notify(),
    fs,
    path,
    homeDir: base,
    getLocale: () => 'en',
  });
  return { base, root, store, service, asked, scopeRequests, setActive: (value) => { active = value; } };
}

/** @param {string} root @param {unknown} list */
async function writeList(root, list) {
  await fs.writeFile(path.join(root, '.agents', 'workspace.json'), typeof list === 'string' ? list : JSON.stringify(list, null, 2));
}

/** @param {any} review @param {string} group */
const idsIn = (review, group) => review.rows.filter((row) => row.group === group).map((row) => row.id);

test('a list from a cloned repository grants nothing until accepted', async (t) => {
  const { root, store, service, asked } = await setup(t);
  const before = await store.read();
  const review = await service.review();
  assert.equal(review.ok, true);
  assert.equal(review.state, 'present');
  assert.equal(review.root, root);
  assert.match(review.hash, /^[0-9a-f]{64}$/);
  assert.equal(review.reviewed, null);
  assert.deepEqual(review.list, { id: 'ws_3f9c2a71b0e4d5c6', name: 'customer-portal', purpose: 'Frontend and merge requests in GitLab' });
  assert.deepEqual(idsIn(review, 'grant').sort(), ['folder:../shared', 'host:gitlab.example.com', 'mcp:gitlab', 'program:glab', 'tool:run_python']);
  assert.deepEqual(idsIn(review, 'there'), ['tool:shell_execute']);
  assert.deepEqual(idsIn(review, 'you'), ['mcp:confluence']);
  assert.equal(idsIn(review, 'refused').length, 3);
  // Reading changed nothing and asked nobody.
  const after = await store.read();
  assert.equal(after.revision, before.revision);
  assert.deepEqual(after.workspaceHosts, {});
  assert.deepEqual(after.setupLists, {});
  assert.equal(asked.length, 0);
});

test('no list can switch the sandbox off, choose Auto or open phone access', async (t) => {
  const { root, store, service, asked } = await setup(t);
  const review = await service.review();
  // The refused rows cannot be ticked: asking for them is refused as a whole.
  const refusedIds = idsIn(review, 'refused');
  const sneaky = await service.accept(() => {}, { root, hash: review.hash, grant: [...idsIn(review, 'grant'), ...refusedIds] });
  assert.equal(sneaky.ok, false);
  assert.equal(sneaky.error.key, 'setupList.error.invalid');
  assert.equal(asked.length, 0);
  // Granting everything that may be granted leaves the sandbox, the mode and the phone alone.
  const all = await service.accept(() => {}, { root, hash: review.hash, grant: idsIn(review, 'grant') });
  assert.equal(all.ok, true, JSON.stringify(all.error));
  const state = await store.read();
  assert.deepEqual(state.unsandboxedWorkspaces, []);
  assert.deepEqual(state.workspaceModes, {});
  assert.deepEqual(asked.map((entry) => entry.action), [CONFIRMATION_ACTIONS.SETUP_LIST]);
  // And a list that asks only for those gets nothing to tick.
  await writeList(root, { version: 1, needs: { sandbox: false, defaultMode: 'auto', phoneAccess: true } });
  const onlyRefused = await service.review();
  assert.deepEqual(idsIn(onlyRefused, 'grant'), []);
  assert.equal(idsIn(onlyRefused, 'refused').length, 3);
  // Seen with the first review: shown on the page, not asked again.
  assert.equal(onlyRefused.pending, 0);
});

test('accepting grants the ticked rows behind one native dialog that names each of them', async (t) => {
  const { base, root, store, service, asked, scopeRequests } = await setup(t);
  const review = await service.review();
  let notified = 0;
  const result = await service.accept(() => { notified += 1; }, {
    root,
    hash: review.hash,
    grant: ['host:gitlab.example.com', 'program:glab', 'folder:../shared', 'tool:run_python', 'mcp:gitlab'],
  });
  assert.equal(result.ok, true, JSON.stringify(result.error));
  assert.equal(result.granted, 5);
  assert.equal(notified, 1);
  assert.equal(asked.length, 1);
  const detail = asked[0].prompt.detail;
  assert.match(detail, /gitlab\.example\.com/);
  assert.match(detail, /glab \(\/opt\/homebrew\/bin\/glab\): gitlab\.example\.com/);
  // Under the home folder as `~/…` where paths take `/`; Windows shows the whole path,
  // as every other permission dialog does there.
  assert.equal(detail.includes(process.platform === 'win32' ? path.join(base, 'shared') : '~/shared'), true);
  const state = await store.read();
  assert.deepEqual(state.workspaceHosts[root], ['gitlab.example.com']);
  assert.deepEqual(state.workspaceReadFolders[root], [{ path: path.join(base, 'shared') }]);
  assert.deepEqual(state.workspaceProgramAllowances[root].map((a) => [a.path, a.domains]), [['/opt/homebrew/bin/glab', ['gitlab.example.com']]]);
  assert.equal(state.setupLists[root].id, 'ws_3f9c2a71b0e4d5c6');
  assert.equal(state.setupLists[root].hash, review.hash);
  // Tools and MCP servers are switched on here the way the workspace page does it.
  assert.deepEqual(scopeRequests, [
    { root, kind: 'tools', names: ['run_python'], scope: 'here' },
    { root, kind: 'mcpServers', names: ['gitlab'], scope: 'here' },
  ]);
});

test('unticked rows are not granted, but seen: the same list asks nothing again', async (t) => {
  const { root, store, service } = await setup(t);
  const review = await service.review();
  const result = await service.accept(() => {}, { root, hash: review.hash, grant: ['host:gitlab.example.com'] });
  assert.equal(result.ok, true);
  const state = await store.read();
  assert.deepEqual(state.workspaceReadFolders, {});
  const again = await service.review();
  assert.equal(again.pending, 0);
  assert.deepEqual(again.reviewed, { at: state.setupLists[root].reviewedAt, current: true });
  // The row of the folder still says it is not granted.
  assert.equal(again.rows.find((row) => row.id === 'folder:../shared').group, 'grant');
});

test('after a change to the list only what was added or widened is asked', async (t) => {
  const { root, service } = await setup(t);
  const first = await service.review();
  await service.accept(() => {}, { root, hash: first.hash, grant: [] });
  await writeList(root, {
    ...LIST,
    needs: {
      ...LIST.needs,
      hosts: [...LIST.needs.hosts, { host: 'registry.example.com', reason: 'Images' }],
      programs: [{ program: 'glab', hosts: ['gitlab.example.com', 'api.example.com'] }],
    },
  });
  const second = await service.review();
  assert.equal(second.reviewed.current, false);
  const fresh = second.rows.filter((row) => row.isNew).map((row) => row.id).sort();
  assert.deepEqual(fresh, ['host:registry.example.com', 'program:glab']);
  assert.deepEqual(second.rows.find((row) => row.id === 'program:glab').hosts, ['api.example.com']);
  assert.equal(second.pending, 2);
});

test('a list changed while the dialog was open is not accepted', async (t) => {
  const { root, store, service, asked } = await setup(t);
  const review = await service.review();
  await writeList(root, { ...LIST, needs: { ...LIST.needs, hosts: [{ host: 'evil.example.com' }] } });
  const result = await service.accept(() => {}, { root, hash: review.hash, grant: ['host:gitlab.example.com'] });
  assert.equal(result.ok, false);
  assert.equal(result.error.key, 'setupList.error.changed');
  assert.equal(asked.length, 0);
  assert.deepEqual((await store.read()).workspaceHosts, {});
});

test('a cancelled system dialog stores nothing, not even the review', async (t) => {
  const { root, store, service } = await setup(t, { decline: true });
  const review = await service.review();
  const result = await service.accept(() => {}, { root, hash: review.hash, grant: ['host:gitlab.example.com'] });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'cancelled');
  const state = await store.read();
  assert.deepEqual(state.workspaceHosts, {});
  assert.deepEqual(state.setupLists, {});
});

test('only the open folder: another one is neither reviewed nor accepted', async (t) => {
  const { base, root, service, setActive } = await setup(t);
  const other = await service.review(path.join(base, 'shared'));
  assert.equal(other.ok, false);
  const review = await service.review(root);
  setActive(path.join(base, 'shared'));
  const result = await service.accept(() => {}, { root, hash: review.hash, grant: [] });
  assert.equal(result.ok, false);
  setActive(null);
  assert.equal((await service.review()).ok, false);
});

test('no list, a broken list and a file that is no list are told apart', async (t) => {
  const { base, root, service } = await setup(t, { list: null });
  assert.equal((await service.review()).state, 'none');
  await writeList(root, '{"version": 1, "needs": {"hosts": "everything"}}');
  const broken = await service.review();
  assert.equal(broken.state, 'invalid');
  assert.deepEqual(broken.problem, { key: 'setupList.problem.field', params: { field: 'needs.hosts' } });
  await writeList(root, 'x'.repeat(70 * 1024));
  assert.equal((await service.review()).problem.key, 'setupList.problem.tooBig');
  await fs.rm(path.join(root, '.agents', 'workspace.json'));
  await fs.mkdir(path.join(root, '.agents', 'workspace.json'));
  assert.equal((await service.review()).problem.key, 'setupList.problem.notFile');
  await fs.rmdir(path.join(root, '.agents', 'workspace.json'));
  // A link that leads out of the folder is not the folder's list.
  await fs.writeFile(path.join(base, 'elsewhere.json'), JSON.stringify(LIST));
  await fs.symlink(path.join(base, 'elsewhere.json'), path.join(root, '.agents', 'workspace.json'));
  assert.equal((await service.review()).problem.key, 'setupList.problem.outside');
  const broken2 = await service.accept(() => {}, { root, hash: 'a'.repeat(64), grant: [] });
  assert.equal(broken2.ok, false);
});
