// *Set up like…* (#1585) against the real signed policy store: the other
// workspace's own items come over, its allowances only as far as the user
// ticked them and confirmed the system dialog, and what loosens a whole
// workspace — sandbox off, Auto, allow rules, variables — never does.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { createToolPolicyStore } = require('../src/main/services/tool-policy-store');
const { createWorkspaceSetUpLike } = require('../src/main/services/workspace-set-up-like');
const {
  CONFIRMATION_ACTIONS,
  createConfirmationReceipts,
  environmentVariableSubject,
  programAllowanceSubject,
  setupListSubject,
} = require('../src/application/permissions/user-confirmation');
const { normalizeSetupGrants } = require('../src/application/permissions/tool-policy-rules');
const { normalizeProgramAllowance } = require('../src/shared/contracts/program-allowances');
const { removeTempDir } = require('./helpers/temp-dir');

const NEW = path.resolve('/work/proposal-new');
const OLD = path.resolve('/work/proposal-old');
const GONE = path.resolve('/work/gone');
const SHARED = path.resolve('/work/shared');
// Allowances name programs by POSIX paths only: without a sandbox, Windows has none.
const GLAB = '/opt/bin/glab';

async function setup(t, { decline = false, notConfirmed = [], script = false, scopes: scopesOf = {} } = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'snotra-like-'));
  t.after(() => removeTempDir(dir));
  const receipts = createConfirmationReceipts();
  const issue = (action, subject) => receipts.issue({ action, subject });
  const store = createToolPolicyStore({
    confirmationReceipts: receipts,
    userDataPath: dir,
    secretStore: {
      isEncryptionAvailable: () => true,
      encryptString: (plain) => Buffer.from(`enc:${plain}`, 'utf8'),
      decryptString: (buf) => buf.toString('utf8').slice(4),
    },
    fs, path, crypto,
    uiPrefsPath: path.join(dir, 'ui-preferences.json'),
    log: { warn() {} },
  });
  const grants = {
    hosts: ['gitlab.example.com', 'api.example.com'],
    folders: [{ path: SHARED, write: true }],
    programs: [{ path: GLAB, domains: ['gitlab.example.com'] }],
    mode: null,
  };
  const ok = (result) => assert.equal(result.ok, true, JSON.stringify(result.error));
  ok(await store.acceptSetupList(OLD, grants, { id: null, hash: 'a'.repeat(64), seen: [] }, {
    confirmation: issue(CONFIRMATION_ACTIONS.SETUP_LIST, setupListSubject(OLD, normalizeSetupGrants(grants))),
  }));
  ok(await store.setWorkspaceSandbox(OLD, false, { confirmation: issue(CONFIRMATION_ACTIONS.SANDBOX_OFF, OLD) }));
  ok(await store.addRule({ effect: 'deny', scope: 'workspace', root: OLD, riskClass: 'write', pathPattern: 'signed/**' }));
  ok(await store.setEnvironmentVariable({ name: 'TZ', value: 'UTC' }, {
    root: OLD, confirmation: issue(CONFIRMATION_ACTIONS.ENVIRONMENT_VARIABLE, environmentVariableSubject('TZ', 'UTC', OLD)),
  }));

  if (script) {
    const entry = normalizeProgramAllowance({
      path: '/work/tools/run.py', domains: ['api.example.com'], writePaths: [], readPaths: [], trustd: false, credentials: [], variables: [],
      script: { interpreter: '/usr/bin/python3', sha256: 'c'.repeat(64) },
    });
    ok(await store.setProgramAllowance(entry, {
      root: OLD, confirmation: issue(CONFIRMATION_ACTIONS.PROGRAM_ALLOWANCE, programAllowanceSubject(entry.path, OLD)),
    }));
  }

  const prefs = {
    workspaceScopes: {
      [OLD]: {
        tools: { on: ['shell_execute'], off: ['web_search', 'tool_of_the_past'] },
        mcpServers: { on: ['srv1'], off: [] },
        settings: { defaultPresetId: 'p1', pythonInterpreterPath: './.venv/bin/python' },
      },
      [GONE]: { skills: { on: ['docx'], off: [] } },
      ...scopesOf,
    },
  };
  const asked = [];
  const scopes = [];
  const settings = [];
  const service = createWorkspaceSetUpLike({
    toolPolicyStore: store,
    uiPrefsStore: { readUIPrefs: async () => prefs, updateUIPrefs: async () => prefs },
    folderHistory: { entries: async () => [{ path: OLD, missing: false }] },
    folderExists: async (root) => root !== GONE,
    describeConfiguration: async () => ({
      tools: [{ name: 'shell_execute' }, { name: 'web_search' }], mcpServers: [{ id: 'srv1', label: 'GitLab', available: scopesOf.available !== false }], skills: [],
    }),
    setWorkspaceScope: async (request) => { scopes.push(request); return { ok: true, notConfirmed }; },
    setWorkspaceSetting: async (request) => { settings.push(request); return { ok: true }; },
    askAlways: async () => ({ ok: true }),
    folderAllowed: async () => true,
    confirmLoosening: async (action, subject, prompt) => { asked.push({ action, prompt }); return decline ? null : issue(action, subject); },
    canStoreLoosening: async () => true,
    afterPolicyChange: (notify) => notify(),
    getActiveWorkspaceRoot: () => NEW,
    path,
    homeDir: path.resolve('/home/u'),
    getLocale: () => 'en',
  });
  return { store, service, asked, scopes, settings, issue };
}

test('offered are the workspaces that are there and have something of their own', async (t) => {
  const { service } = await setup(t);
  assert.deepEqual(await service.sources(NEW), [{ root: OLD, name: 'proposal-old' }]);
  assert.deepEqual(await service.sources(OLD), [], 'not itself, and a folder that is gone is moved, not copied');
});

test('what comes over is ticked, no allowance is, and what is not copied says so', async (t) => {
  const { service, store } = await setup(t);
  const before = (await store.read()).revision;
  const { rows, name, like } = await service.describe({ from: OLD });
  assert.deepEqual([name, like], ['proposal-new', 'proposal-old']);
  const of = (group) => rows.filter((row) => row.group === group).map((row) => row.id);
  assert.deepEqual(of('item'), ['tool:on:shell_execute', 'tool:off:web_search', 'mcp:on:srv1', 'setting:defaultPresetId', 'setting:pythonInterpreterPath', 'blocks']);
  assert.deepEqual(of('grant'), ['host:gitlab.example.com', 'host:api.example.com', `program:${GLAB}`, `folder:write:${SHARED}`]);
  assert.deepEqual(of('left'), ['left:sandbox', 'left:variables']);
  assert.equal(rows.some((row) => row.group === 'grant' && row.preselected), false, 'allowances come up one by one, unticked');
  assert.equal(rows.find((row) => row.id === 'setting:pythonInterpreterPath').preselected, false, 'an interpreter inside the folder is another one here');
  assert.equal((await store.read()).revision, before, 'looking writes nothing');
});

test('only the ticked allowances are granted, behind a system dialog that names them', async (t) => {
  const { service, store, asked, scopes, settings } = await setup(t);
  const answer = await service.accept(() => {}, {
    root: NEW, from: OLD, ids: ['host:api.example.com', `folder:write:${SHARED}`, 'tool:off:web_search', 'setting:defaultPresetId', 'blocks'],
  });
  assert.deepEqual([answer.ok, answer.taken, answer.failed], [true, 5, []]);
  assert.equal(asked.length, 1);
  assert.equal(asked[0].action, CONFIRMATION_ACTIONS.SET_UP_LIKE);
  assert.match(asked[0].prompt.detail, /proposal-old/);
  assert.match(asked[0].prompt.detail, /api\.example\.com/);
  assert.doesNotMatch(asked[0].prompt.detail, /gitlab/);

  const policy = await store.read();
  assert.deepEqual(policy.workspaceHosts[NEW], ['api.example.com']);
  assert.deepEqual(policy.workspaceReadFolders[NEW], [{ path: SHARED, write: true }]);
  assert.equal(Object.hasOwn(policy.workspaceProgramAllowances, NEW), false);
  assert.deepEqual(policy.workspaceRules[NEW].map((rule) => [rule.effect, rule.root, rule.pathPattern]), [['deny', NEW, 'signed/**']]);
  assert.equal(policy.unsandboxedWorkspaces.includes(NEW), false);
  assert.equal(Object.hasOwn(policy.setupLists, NEW), false, 'no list was reviewed here');
  assert.deepEqual(policy.workspaceHosts[OLD].length, 2, 'a copy: the other workspace keeps all of it');
  assert.deepEqual(scopes, [{ root: NEW, kind: 'tools', names: ['web_search'], scope: 'offHere' }]);
  assert.deepEqual(settings, [{ root: NEW, key: 'defaultPresetId', value: 'p1' }]);

  const { rows } = await service.describe({ from: OLD });
  assert.equal(rows.some((row) => row.id === 'host:api.example.com' || row.id === 'blocks'), false, 'what is here is not offered again');
});

test('a helper script is not copied: its allowance hangs on a fingerprint (#1418)', async (t) => {
  const { service } = await setup(t, { script: true });
  const { rows } = await service.describe({ from: OLD });
  assert.equal(rows.some((row) => row.group === 'grant' && row.name === 'run.py'), false);
  assert.equal(rows.find((row) => row.id === 'left:programExtra').name, 'run.py');
});

test('a cancelled system dialog copies nothing at all', async (t) => {
  const { service, store, scopes } = await setup(t, { decline: true });
  const before = (await store.read()).revision;
  const answer = await service.accept(() => {}, { root: NEW, from: OLD, ids: ['host:api.example.com', 'tool:off:web_search'] });
  assert.equal(answer.ok, false);
  assert.equal(answer.error.key, 'setupList.error.notConfirmed');
  assert.equal((await store.read()).revision, before);
  assert.equal(scopes.length, 0);
});

test('what is not offered cannot be taken: the sandbox off, a made-up host, another folder', async (t) => {
  const { service, asked } = await setup(t);
  for (const request of [
    { root: NEW, from: OLD, ids: ['left:sandbox'] },
    { root: NEW, from: OLD, ids: ['host:evil.example'] },
    { root: NEW, from: GONE, ids: ['skill:on:docx'] },
    { root: OLD, from: OLD, ids: ['blocks'] },
    { root: NEW, from: OLD, ids: [] },
  ]) {
    assert.equal((await service.accept(() => {}, request)).ok, false, JSON.stringify(request.ids));
  }
  assert.equal(asked.length, 0);
});

test('an execution tool not confirmed is said, the rest stands', async (t) => {
  const { service } = await setup(t, { notConfirmed: ['shell_execute'] });
  const answer = await service.accept(() => {}, { root: NEW, from: OLD, ids: ['tool:on:shell_execute', 'setting:defaultPresetId'] });
  assert.deepEqual([answer.taken, answer.failed], [1, ['tool:on:shell_execute']]);
});

test('the store grants nothing without the receipt for exactly this', async (t) => {
  const { store, issue } = await setup(t);
  const grants = { hosts: ['api.example.com'], folders: [], programs: [], mode: null };
  const subject = setupListSubject(NEW, normalizeSetupGrants(grants));
  for (const confirmation of [null, issue(CONFIRMATION_ACTIONS.SETUP_LIST, subject), issue(CONFIRMATION_ACTIONS.SET_UP_LIKE, setupListSubject(OLD, normalizeSetupGrants(grants)))]) {
    assert.equal((await store.grantLike(NEW, grants, { confirmation })).ok, false);
  }
  assert.equal((await store.grantLike(NEW, grants, { confirmation: issue(CONFIRMATION_ACTIONS.SET_UP_LIKE, subject) })).ok, true);
});

test('*Read only* of a server comes over, with what the user said reads, and never loosens what is set here (#1685)', async (t) => {
  const mcpReadOnly = { srv1: ['run_report'] };
  const everywhere = await setup(t, { scopes: { [OLD]: { mcpReadOnly } } });
  const { rows } = await everywhere.service.describe({ from: OLD });
  assert.deepEqual(rows.filter((row) => row.kind === 'mcp').map(({ id, name, readOnly, reads }) => ({ id, name, readOnly, reads })),
    [{ id: 'mcp:read:srv1', name: 'GitLab', readOnly: true, reads: ['run_report'] }]);
  assert.equal((await everywhere.service.accept(() => {}, { root: NEW, from: OLD, ids: ['mcp:read:srv1'] })).ok, true);
  assert.deepEqual(everywhere.scopes, [{ root: NEW, kind: 'mcpServers', names: ['srv1'], scope: 'readOnly', reads: ['run_report'] }]);

  const added = await setup(t, { scopes: { [OLD]: { mcpServers: { on: ['srv1'], off: [] }, mcpReadOnly } } });
  assert.equal((await added.service.accept(() => {}, { root: NEW, from: OLD, ids: ['mcp:on:srv1'] })).ok, true);
  assert.deepEqual(added.scopes, [{ root: NEW, kind: 'mcpServers', names: ['srv1'], scope: 'here', reads: ['run_report'] }], 'on here, and only reading like there');

  const own = await setup(t, { scopes: { [OLD]: { mcpServers: { on: ['srv1'], off: [] }, mcpReadOnly }, [NEW]: { mcpReadOnly: { srv1: [] } } } });
  const [row] = (await own.service.describe({ from: OLD })).rows.filter((entry) => entry.kind === 'mcp');
  assert.deepEqual([row.id, row.readOnly, row.reads], ['mcp:on:srv1', true, undefined]);
  await own.service.accept(() => {}, { root: NEW, from: OLD, ids: ['mcp:on:srv1'] });
  assert.deepEqual(own.scopes, [{ root: NEW, kind: 'mcpServers', names: ['srv1'], scope: 'here' }], 'what is chosen here stays as strict as it is');
});
