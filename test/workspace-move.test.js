// A workspace found again under a new path (#1585), against real folders and
// the real signed policy store. The security line of the issue: a copied
// workspace id never carries grants over without the user's confirmation —
// finding the id only offers, a folder that is still there is never taken
// for moved, and a cancelled system dialog leaves everything where it was.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { createToolPolicyStore } = require('../src/main/services/tool-policy-store');
const { createSetupListFiles } = require('../src/main/services/workspace-setup-list-files');
const { createWorkspaceMove } = require('../src/main/services/workspace-move');
const {
  CONFIRMATION_ACTIONS,
  createConfirmationReceipts,
  setupListSubject,
} = require('../src/application/permissions/user-confirmation');
const { normalizeSetupGrants } = require('../src/application/permissions/tool-policy-rules');
const { removeDir, removeTempDir } = require('./helpers/temp-dir');

const ID = 'ws_5b2e9d41c7a03f68';

function makeSafeStorage() {
  return {
    isEncryptionAvailable: () => true,
    encryptString: (plain) => Buffer.from(`enc:${plain}`, 'utf8'),
    decryptString: (buf) => buf.toString('utf8').slice(4),
  };
}

async function writeList(root, list) {
  await fs.mkdir(path.join(root, '.agents'), { recursive: true });
  await fs.writeFile(path.join(root, '.agents', 'workspace.json'), JSON.stringify(list), 'utf8');
}

/**
 * The old folder with an accepted setup list and grants, a new folder with
 * the same list, the policy store, preferences, chats and the switcher's
 * history as fakes of their ports, and the service wired to them.
 */
async function setup(t, { decline = false, unconfirmedTool = false } = {}) {
  const base = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'snotra-move-')));
  t.after(() => removeTempDir(base));
  const from = path.join(base, 'old-portal');
  const to = path.join(base, 'customer-portal');
  const list = { version: 1, id: ID, name: 'customer-portal' };
  await writeList(from, list);
  await writeList(to, list);
  const userData = path.join(base, 'user-data');
  await fs.mkdir(userData);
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
  const files = createSetupListFiles({ fs, path, crypto });
  const file = await files.read(from);
  const grants = { hosts: ['gitlab.example.com'], folders: [], programs: [], mode: null };
  const accepted = await store.acceptSetupList(from, grants, { id: ID, hash: file.hash, seen: ['host:gitlab.example.com'] }, {
    confirmation: receipts.issue({ action: CONFIRMATION_ACTIONS.SETUP_LIST, subject: setupListSubject(from, normalizeSetupGrants(grants)) }),
  });
  assert.equal(accepted.ok, true, JSON.stringify(accepted.error));

  let prefs = {
    workspaceScopes: {
      [from]: {
        tools: { on: ['shell_execute', 'web_search'], off: ['read_chats'] },
        skills: { on: ['docx'], off: [] },
        settings: { defaultPresetId: 'p1' },
        mcpReadOnly: { desk: ['run_report'] },
      },
      [to]: { mcpReadOnly: { wiki: [] } },
    },
    activeWorkspaceSkills: { [from]: ['mr-review'] },
    disabledRules: [`workspace:${from}#deploy`, 'user-snotra:style'],
    dismissedKnowledgeHints: [`memory:workspace:${from}`],
    // The new path was given a sign when it was opened (#1679).
    workspaceSigns: { [from]: { object: 'rocket', shape: 'tag' }, [to]: { object: 'plant', shape: 'arch' } },
  };
  const chats = [{ id: 'c1', workspaceRoot: from }, { id: 'c2', workspaceRoot: from }, { id: 'c3', workspaceRoot: to }];
  let history = [{ path: from, missing: false }, { path: to, missing: false }];
  const asked = [];
  const scopeCalls = [];
  const open = { root: to };
  const service = createWorkspaceMove({
    files,
    toolPolicyStore: store,
    uiPrefsStore: {
      readUIPrefs: async () => prefs,
      updateUIPrefs: async (updater) => {
        prefs = await updater(prefs);
        return prefs;
      },
    },
    chats: {
      count: async (root) => chats.filter((chat) => chat.workspaceRoot === root).length,
      moveAll: async (old, target) => {
        const moving = chats.filter((chat) => chat.workspaceRoot === old);
        for (const chat of moving) chat.workspaceRoot = target;
        return { ok: moving.length > 0, count: moving.length };
      },
    },
    folderHistory: {
      entries: async () => history,
      remove: async (folder) => {
        history = history.filter((entry) => entry.path !== folder);
        return true;
      },
    },
    folderExists: async (root) => {
      try {
        return (await fs.stat(root)).isDirectory();
      } catch {
        return false;
      }
    },
    volumePresent: async () => open.volume !== false,
    getActiveWorkspaceRoot: () => open.root,
    setWorkspaceScope: async (request) => {
      scopeCalls.push(request);
      if (open.switchTo) open.root = open.switchTo;
      return unconfirmedTool ? { ok: true, notConfirmed: request.names } : { ok: true };
    },
    confirmLoosening: async (action, subject, prompt) => {
      asked.push({ action, subject, prompt });
      return decline ? null : receipts.issue({ action, subject });
    },
    canStoreLoosening: async () => true,
    afterPolicyChange: (notify) => notify(),
    path,
    homeDir: base,
    getLocale: () => 'en',
  });
  return {
    base, from, to, store, service, asked, scopeCalls, chats, open,
    prefs: () => prefs,
    setPrefs: (change) => { prefs = change(prefs); },
    history: () => history,
  };
}

test('a folder whose list id was reviewed under a path that is gone is offered as moved, and nothing changes', async (t) => {
  const { from, to, store, service, asked } = await setup(t);
  await removeDir(from);
  const before = await store.read();

  const offer = await service.offer(null);
  assert.equal(offer.ok, true);
  assert.equal(offer.state, 'moved');
  assert.equal(offer.from, from);
  assert.equal(offer.root, to);
  assert.equal(offer.name, 'customer-portal');
  assert.deepEqual(offer.summary.policy.hosts, ['gitlab.example.com']);
  assert.equal(offer.summary.chats, 2);
  assert.deepEqual(offer.summary.items.tools, { on: ['shell_execute', 'web_search'], off: ['read_chats'] });

  const after = await store.read();
  assert.equal(after.revision, before.revision, 'offering writes nothing');
  assert.equal(Object.hasOwn(after.workspaceHosts, to), false, 'the open folder gets nothing by being recognised');
  assert.equal(asked.length, 0, 'no dialog for an offer');
});

test('a copied id — the old folder still there — is not taken for a move, and cannot be moved from', async (t) => {
  const { from, to, store, service, asked } = await setup(t);
  const offer = await service.offer(null);
  assert.equal(offer.state, 'none');

  const moved = await service.move(() => {}, { root: to, from });
  assert.equal(moved.ok, false);
  assert.equal(moved.error.key, 'workspaceMove.error.notGone');
  assert.equal(asked.length, 0, 'not even asked');
  const policy = await store.read();
  assert.equal(Object.hasOwn(policy.workspaceHosts, to), false);
  assert.deepEqual(policy.workspaceHosts[from], ['gitlab.example.com']);
});

test('a copied id carries no grant when the system dialog is cancelled', async (t) => {
  const { from, to, store, service, asked, chats, prefs, history } = await setup(t, { decline: true });
  await removeDir(from);
  const before = await store.read();

  const moved = await service.move(() => {}, { root: to, from });
  assert.equal(moved.ok, false);
  assert.equal(moved.error.key, 'workspaceMove.error.notConfirmed');
  assert.equal(asked.length, 1);
  assert.equal(asked[0].action, CONFIRMATION_ACTIONS.MOVE_WORKSPACE);

  const after = await store.read();
  assert.equal(after.revision, before.revision, 'nothing written');
  assert.equal(Object.hasOwn(after.workspaceHosts, to), false);
  assert.deepEqual(after.workspaceHosts[from], ['gitlab.example.com']);
  assert.equal(chats.filter((chat) => chat.workspaceRoot === to).length, 1, 'the chats stay where they were');
  assert.ok(prefs().workspaceScopes[from], 'the preferences stay where they were');
  assert.equal(history().some((entry) => entry.path === from), true);
});

test('confirmed, the move carries grants, own items, switches, chats and the switcher entry', async (t) => {
  const { from, to, store, service, asked, scopeCalls, chats, prefs, history } = await setup(t);
  await removeDir(from);
  let notified = 0;

  const moved = await service.move(() => { notified += 1; }, { root: to, from });
  assert.equal(moved.ok, true, JSON.stringify(moved.error));
  assert.equal(moved.chats, 2);
  assert.equal(notified, 1);
  assert.equal(asked.length, 1);
  assert.match(asked[0].prompt.detail, /gitlab\.example\.com/);

  const policy = await store.read();
  assert.deepEqual(policy.workspaceHosts[to], ['gitlab.example.com']);
  assert.equal(Object.hasOwn(policy.workspaceHosts, from), false);
  assert.equal(policy.setupLists[to].id, ID, 'the record travels: the list does not ask again for what was answered');

  const scopes = prefs().workspaceScopes;
  assert.equal(Object.hasOwn(scopes, from), false);
  // `shell_execute` is switched on again through its own confirmation, not copied.
  assert.deepEqual(scopes[to].tools, { on: ['web_search'], off: ['read_chats'] });
  assert.deepEqual(scopeCalls, [{ root: to, kind: 'tools', names: ['shell_execute'], scope: 'here' }]);
  assert.deepEqual(scopes[to].mcpReadOnly, { wiki: [], desk: ['run_report'] }, 'a server that only reads goes on only reading (#1685)');
  assert.deepEqual(scopes[to].skills.on, ['docx']);
  assert.equal(scopes[to].settings.defaultPresetId, 'p1');
  assert.deepEqual(prefs().activeWorkspaceSkills, { [to]: ['mr-review'] });
  assert.deepEqual(prefs().disabledRules, [`workspace:${to}#deploy`, 'user-snotra:style']);
  assert.deepEqual(prefs().dismissedKnowledgeHints, [`memory:workspace:${to}`]);
  assert.deepEqual(prefs().workspaceSigns, { [to]: { object: 'rocket', shape: 'tag' } }, 'recognised by the sign it had (#1679)');

  assert.equal(chats.every((chat) => chat.workspaceRoot === to), true);
  assert.equal(history().some((entry) => entry.path === from), false);

  // Answered: the folder no longer looks moved.
  assert.equal((await service.offer(null)).state, 'none');
});

test('Find …: a folder that is gone and known can be described; a made-up one cannot', async (t) => {
  const { base, from, service } = await setup(t);
  await removeDir(from);
  const found = await service.describe(from);
  assert.equal(found.ok, true);
  assert.equal(found.from, from);
  assert.equal(found.summary.policy.hosts.length, 1);

  const unknown = await service.describe(path.join(base, 'never-opened'));
  assert.equal(unknown.ok, false);
  assert.equal(unknown.error.key, 'workspaceMove.error.notGone');
  const relative = await service.describe('old-portal');
  assert.equal(relative.ok, false);
});

test('a sign is nothing to be asked about, and comes along with the rest (#1679)', async (t) => {
  const { base, to, service, asked, prefs, setPrefs } = await setup(t);
  const plain = path.join(base, 'plain');
  setPrefs(() => ({ workspaceSigns: { [plain]: { object: 'kite', shape: 'shield' }, [to]: { object: 'plant', shape: 'arch' } } }));
  // Neither in the switcher nor with anything else kept for it.
  const described = await service.describe(plain);
  assert.equal(described.ok, false, 'a sign alone does not make a folder a workspace that is gone');
  setPrefs((now) => ({ ...now, workspaceScopes: { [plain]: { skills: { on: ['docx'], off: [] } } } }));
  assert.equal((await service.describe(plain)).summary.items.settings.length, 0, 'the sign is not listed among what comes along');
  assert.equal((await service.move(() => {}, { root: to, from: plain })).ok, true);
  assert.equal(asked.length, 0);
  assert.deepEqual(prefs().workspaceSigns, { [to]: { object: 'kite', shape: 'shield' } });
});

test('only the open folder can take a workspace over', async (t) => {
  const { from, service, base } = await setup(t);
  await removeDir(from);
  const elsewhere = await service.move(() => {}, { root: path.join(base, 'elsewhere'), from });
  assert.equal(elsewhere.ok, false);
  assert.equal(elsewhere.error.key, 'permissions.error.noWorkspace');
});

test('a tool this folder left out stays out until it is confirmed here', async (t) => {
  const { from, to, service, prefs, setPrefs } = await setup(t, { unconfirmedTool: true });
  setPrefs((current) => ({ ...current, workspaceScopes: { ...current.workspaceScopes, [to]: { tools: { on: [], off: ['shell_execute'] } } } }));
  await removeDir(from);
  const moved = await service.move(() => {}, { root: to, from });
  assert.deepEqual(moved.notConfirmed, ['shell_execute']);
  assert.equal(prefs().workspaceScopes[to].tools.off.includes('shell_execute'), true, 'not on by way of the switch for every workspace');
});

test('the chats go where the grants went, also when another folder is open by then', async (t) => {
  const { base, from, to, service, chats, open } = await setup(t);
  await removeDir(from);
  open.switchTo = path.join(base, 'elsewhere');
  assert.equal((await service.move(() => {}, { root: to, from })).ok, true);
  assert.equal(chats.every((chat) => chat.workspaceRoot === to), true);
});

test('a folder on a drive that is not connected is not offered as moved; the user can still say so', async (t) => {
  const { from, service, open } = await setup(t);
  await removeDir(from);
  open.volume = false;
  assert.equal((await service.offer(null)).state, 'none');
  assert.equal((await service.describe(from)).state, 'moved');
});

test('the drive of a folder is told from the folder', async () => {
  const { createVolumePresent } = require('../src/main/composition/create-setup-list');
  const there = (list, pathMod) => createVolumePresent({
    path: pathMod, fs: { stat: async (p) => { if (!list.includes(p)) throw new Error('ENOENT'); return {}; } },
  });
  const posix = there(['/', '/Volumes/USB', '/mnt/data'], path.posix);
  assert.equal(await posix('/Volumes/USB/x/y'), true);
  assert.equal(await posix('/Volumes/Other/x'), false);
  assert.equal(await posix('/media/u/stick/x'), false);
  assert.equal(await posix('/mnt/data/x'), true);
  assert.equal(await posix('/Users/u/x'), true);
  const windows = there(['C:\\'], path.win32);
  assert.equal(await windows('C:\\work\\x'), true);
  assert.equal(await windows('E:\\x'), false);
  assert.equal(await windows('\\\\host\\share\\x'), false);
});
