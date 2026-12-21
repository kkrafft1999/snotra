// A workspace's grants carried to the folder it was moved to (#1585): one
// signed write, a receipt for exactly this pair of folders when anything
// loosens, nothing half carried over, and nothing left under the old path.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { createToolPolicyStore } = require('../src/main/services/tool-policy-store');
const {
  CONFIRMATION_ACTIONS,
  createConfirmationReceipts,
  setupListSubject,
  moveWorkspaceSubject,
} = require('../src/application/permissions/user-confirmation');
const { workspaceHoldings } = require('../src/main/services/tool-policy-workspace-move');
const { normalizeSetupGrants } = require('../src/application/permissions/tool-policy-rules');
const { removeTempDir } = require('./helpers/temp-dir');

const FROM = path.resolve('/work/old-portal');
const TO = path.resolve('/work/customer-portal');
const HASH = 'b'.repeat(64);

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
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'snotra-move-policy-'));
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
    now: () => 7000,
  });
  const issue = (action, subject) => receipts.issue({ action, subject });
  /** A receipt as the dialog hands it out for what `from` holds right now. */
  const confirmMove = async (from = FROM, to = TO) => issue(CONFIRMATION_ACTIONS.MOVE_WORKSPACE,
    moveWorkspaceSubject(from, to, workspaceHoldings(await store.read(), from)));
  return { store, issue, confirmMove };
}

/** The workspace at FROM as a user set it up: a list accepted, the sandbox off, a block. */
async function seed(store, issue) {
  const grants = {
    hosts: ['gitlab.example.com'],
    folders: [{ path: path.resolve('/work/shared/styleguide') }, { path: path.join(FROM, 'vendor'), write: true }],
    programs: [{ path: '/opt/homebrew/bin/glab', domains: ['gitlab.example.com'] }],
    mode: null,
  };
  const accepted = await store.acceptSetupList(FROM, grants, { id: 'ws_1234abcd5678ef90', hash: HASH, seen: ['host:gitlab.example.com'] }, {
    confirmation: issue(CONFIRMATION_ACTIONS.SETUP_LIST, setupListSubject(FROM, normalizeSetupGrants(grants))),
  });
  assert.equal(accepted.ok, true, JSON.stringify(accepted.error));
  const off = await store.setWorkspaceSandbox(FROM, false, { confirmation: issue(CONFIRMATION_ACTIONS.SANDBOX_OFF, FROM) });
  assert.equal(off.ok, true, JSON.stringify(off.error));
  const block = await store.addRule({ effect: 'deny', scope: 'workspace', root: FROM, riskClass: 'write', pathPattern: 'secrets/**' });
  assert.equal(block.ok, true, JSON.stringify(block.error));
}

test('a move carries every grant of the workspace to the new path, in one write, and forgets the old one', async (t) => {
  const { store, issue, confirmMove } = await makeStore(t);
  await seed(store, issue);
  const before = (await store.read()).revision;

  const moved = await store.moveWorkspace(FROM, TO, { confirmation: await confirmMove() });
  assert.equal(moved.ok, true, JSON.stringify(moved.error));
  assert.equal(moved.revision, before + 1);
  assert.deepEqual(moved.workspaceHosts[TO], ['gitlab.example.com']);
  assert.deepEqual(moved.workspaceReadFolders[TO].map((f) => [f.path, f.write === true]), [
    [path.resolve('/work/shared/styleguide'), false],
    // A folder inside the old path moves along with it.
    [path.join(TO, 'vendor'), true],
  ]);
  assert.deepEqual(moved.workspaceProgramAllowances[TO].map((a) => [a.path, a.domains]), [['/opt/homebrew/bin/glab', ['gitlab.example.com']]]);
  assert.deepEqual(moved.unsandboxedWorkspaces, [TO]);
  assert.deepEqual(moved.workspaceRules[TO].map((rule) => [rule.effect, rule.root, rule.pathPattern]), [['deny', TO, 'secrets/**']]);
  assert.equal(moved.setupLists[TO].id, 'ws_1234abcd5678ef90');

  for (const key of ['workspaceHosts', 'workspaceReadFolders', 'workspaceProgramAllowances', 'workspaceRules', 'setupLists', 'workspaceModes']) {
    assert.equal(Object.hasOwn(moved[key], FROM), false, `${key} keeps nothing for the old path`);
  }
});

test('a copied workspace id carries nothing without the confirmation of the move', async (t) => {
  const { store, issue, confirmMove } = await makeStore(t);
  await seed(store, issue);
  const before = await store.read();

  const without = await store.moveWorkspace(FROM, TO);
  assert.equal(without.ok, false);
  assert.equal(without.error.key, 'permissions.error.notConfirmed');

  // A receipt for another pair of folders is no receipt for this one.
  const elsewhere = await store.moveWorkspace(FROM, TO, { confirmation: await confirmMove(FROM, path.resolve('/work/other')) });
  assert.equal(elsewhere.ok, false);
  // Nor is a receipt for another action on the same folders.
  const sideways = await store.moveWorkspace(FROM, TO, { confirmation: issue(CONFIRMATION_ACTIONS.SETUP_LIST, moveWorkspaceSubject(FROM, TO, workspaceHoldings(before, FROM))) });
  assert.equal(sideways.ok, false);

  const after = await store.read();
  assert.equal(after.revision, before.revision, 'nothing written');
  assert.equal(Object.hasOwn(after.workspaceHosts, TO), false);
  assert.equal(after.unsandboxedWorkspaces.includes(TO), false);
  assert.deepEqual(after.workspaceHosts[FROM], ['gitlab.example.com'], 'the old workspace keeps its grants');
});

test('a block moves without a receipt, even without encrypted storage', async (t) => {
  const { store } = await makeStore(t, { available: false });
  await store.addRule({ effect: 'deny', scope: 'workspace', root: FROM, riskClass: 'write', pathPattern: 'secrets/**' });
  const moved = await store.moveWorkspace(FROM, TO);
  assert.equal(moved.ok, true, JSON.stringify(moved.error));
  assert.deepEqual(moved.workspaceRules[TO].map((rule) => rule.root), [TO]);
});

test('what only tightens moves without a receipt', async (t) => {
  const { store } = await makeStore(t);
  await store.addRule({ effect: 'deny', scope: 'workspace', root: FROM, riskClass: 'write', pathPattern: 'secrets/**' });
  await store.setWorkspaceMode(FROM, 'ask-all');
  const moved = await store.moveWorkspace(FROM, TO);
  assert.equal(moved.ok, true, JSON.stringify(moved.error));
  assert.equal(moved.workspaceModes[TO], 'ask-all');
  assert.equal(moved.workspaceRules[TO][0].root, TO);
});

test('what the new folder has already stays, and a move past the limits is refused whole', async (t) => {
  const { store, issue, confirmMove } = await makeStore(t);
  await seed(store, issue);
  const own = await store.addWorkspaceHosts(TO, ['api.example.com'], { confirmation: issue(CONFIRMATION_ACTIONS.WORKSPACE_HOSTS, TO) });
  assert.equal(own.ok, true);
  const moved = await store.moveWorkspace(FROM, TO, { confirmation: await confirmMove() });
  assert.equal(moved.ok, true);
  assert.deepEqual(moved.workspaceHosts[TO], ['api.example.com', 'gitlab.example.com']);

  const other = path.resolve('/work/third');
  const many = Array.from({ length: 10 }, (_, i) => `h${i}.example.com`);
  await store.addWorkspaceHosts(other, many, { confirmation: issue(CONFIRMATION_ACTIONS.WORKSPACE_HOSTS, other) });
  const before = await store.read();
  const tooMany = await store.moveWorkspace(other, TO, { confirmation: await confirmMove(other, TO) });
  assert.equal(tooMany.ok, false);
  assert.equal(tooMany.error.key, 'permissions.workspaceHosts.error.tooMany');
  const after = await store.read();
  assert.equal(after.revision, before.revision);
  assert.equal(after.workspaceHosts[other].length, 10, 'nothing half carried over');
});

test('a folder Snotra keeps nothing for moves nothing', async (t) => {
  const { store } = await makeStore(t);
  const result = await store.moveWorkspace(FROM, TO);
  assert.equal(result.ok, true);
  assert.equal(result.unchanged, true);
});

test('a helper script in the folder keeps its fingerprint at the new place (#1418)', {
  // Allowances name programs by POSIX paths only: without a sandbox, Windows has none.
  skip: process.platform === 'win32' && 'no program allowances on Windows',
}, async (t) => {
  const { store, issue, confirmMove } = await makeStore(t);
  const { programAllowanceSubject } = require('../src/application/permissions/user-confirmation');
  const { normalizeProgramAllowance } = require('../src/shared/contracts/program-allowances');
  const entry = normalizeProgramAllowance({
    path: path.join(FROM, 'tools', 'run.py'),
    domains: ['api.example.com'], writePaths: [], readPaths: [], trustd: false, credentials: [], variables: [],
    script: { interpreter: path.join(FROM, '.venv', 'bin', 'python'), sha256: 'c'.repeat(64) },
  });
  const set = await store.setProgramAllowance(entry, {
    root: FROM, confirmation: issue(CONFIRMATION_ACTIONS.PROGRAM_ALLOWANCE, programAllowanceSubject(entry.path, FROM)),
  });
  assert.equal(set.ok, true, JSON.stringify(set.error));
  const moved = await store.moveWorkspace(FROM, TO, { confirmation: await confirmMove() });
  assert.equal(moved.ok, true, JSON.stringify(moved.error));
  const [there] = moved.workspaceProgramAllowances[TO];
  assert.equal(there.path, path.join(TO, 'tools', 'run.py'));
  assert.deepEqual(there.script, { interpreter: path.join(TO, '.venv', 'bin', 'python'), sha256: 'c'.repeat(64) });
});

test('a grant added while the dialog was open is not covered by its receipt', async (t) => {
  const { store, issue, confirmMove } = await makeStore(t);
  await seed(store, issue);
  const confirmation = await confirmMove();
  await store.addWorkspaceHosts(FROM, ['late.example.com'], { confirmation: issue(CONFIRMATION_ACTIONS.WORKSPACE_HOSTS, FROM) });
  const moved = await store.moveWorkspace(FROM, TO, { confirmation });
  assert.equal(moved.ok, false);
  assert.equal(moved.error.key, 'permissions.error.notConfirmed');
});

test('the system dialog names everything a move grants', () => {
  const { createTranslator } = require('../src/shared/i18n');
  const { moveWorkspaceDialog } = require('../src/main/services/tool-permission-dialogs');
  const holdings = workspaceHoldings({
    workspaceProgramAllowances: {
      [FROM]: [{
        path: '/opt/bin/glab', domains: ['a.example'], writePaths: ['/home/u/out'], readPaths: ['/home/u/priv'], trustd: true,
        credentials: [{ id: 'c1', name: 'TOK' }], variables: [{ name: 'MODE', value: 'fast' }],
      }],
    },
    workspaceRules: {
      [FROM]: [
        { effect: 'allow', tool: 'shell_execute', riskClass: null, pathPattern: '', command: 'curl -d @x', cwd: '', networkDomains: ['b.example'] },
        ...Array.from({ length: 25 }, (_, i) => ({ effect: 'allow', tool: null, riskClass: 'write', pathPattern: `docs/${i}/**` })),
      ],
    },
    workspaceEnvironment: { [FROM]: [{ name: 'HTTP_PROXY', value: 'http://c.example' }] },
  }, FROM);
  assert.equal(JSON.stringify(holdings).includes('c1'), false, 'a credential goes by its name');
  for (const locale of ['en', 'de']) {
    const { detail } = moveWorkspaceDialog({ from: FROM, to: TO, holdings }, createTranslator(locale), '/home/u');
    for (const named of ['a.example', '~/out', '~/priv', 'TOK', 'MODE=fast', 'macOS', 'curl -d @x → b.example', 'docs/0/**', 'HTTP_PROXY=http://c.example']) {
      assert.equal(detail.includes(named), true, `${locale}: ${named}`);
    }
    assert.match(detail, /… (and|und) 6 /, 'the rest is counted, not dropped');
  }
});
