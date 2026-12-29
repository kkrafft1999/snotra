'use strict';

// When the switches move into the workspaces (#1696), in the real preferences
// file: once at a start, with a copy of what was there; and what a folder that
// is opened for the first time gets.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const { createStorageService } = require('../src/main/services/storage-service');
const { createWorkspaceKit } = require('../src/main/services/workspace-kit-service');
const { effectiveDisabledToolNames } = require('../src/shared/contracts/workspace-scopes');
const { removeTempDir } = require('./helpers/temp-dir');

const quiet = { warn() {} };

async function setup(t, { prefs, history = [], last = null, policy = {} } = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'snotra-kit-'));
  t.after(() => removeTempDir(dir));
  const file = path.join(dir, 'ui-preferences.json');
  if (prefs) await fs.writeFile(file, JSON.stringify(prefs), 'utf8');
  const secretStore = { isEncryptionAvailable: () => true, encryptString: (text) => Buffer.from(text), decryptString: (buffer) => buffer.toString() };
  const storage = createStorageService({ userDataPath: dir, secretStore, fs, path });
  const kit = createWorkspaceKit({
    uiPrefsStore: storage,
    workspaceFolderStore: {
      getFolderHistoryEntries: async () => history.map((entry) => ({ path: entry })),
      getValidatedLastFolder: async () => last,
    },
    toolPolicyStore: { read: async () => policy },
    rules: { load: async () => ({ files: [] }) },
    log: quiet,
  });
  return { dir, file, storage, kit, read: async (name) => JSON.parse(await fs.readFile(path.join(dir, name), 'utf8')) };
}

test('a start moves the switches once and keeps a copy of the file as it was', async (t) => {
  const garden = path.resolve('/work/garden');
  const shed = path.resolve('/work/shed');
  const old = { disabledTools: ['web_search'], shellExecutionEnabled: true };
  const { kit, storage, read, dir } = await setup(t, { prefs: old, history: [garden], last: garden, policy: { workspaceHosts: { [shed]: ['example.com'] } } });
  await kit.prepare();
  const now = await storage.readUIPrefs();
  // The folder history is not the only trace a workspace leaves.
  for (const root of [garden, shed]) {
    const off = effectiveDisabledToolNames(now, root);
    assert.ok(off.includes('web_search'), root);
    assert.equal(off.includes('shell_execute'), false, root);
  }
  assert.deepEqual(await read('ui-preferences.json.before-workspace-kit'), old);

  await kit.prepare();
  assert.deepEqual(await storage.readUIPrefs(), now, 'a second start changes nothing');
  assert.equal((await fs.readdir(dir)).filter((name) => name.includes('before-workspace-kit')).length, 1);
});

test('a folder opened for the first time starts like the last one, without what runs commands', async (t) => {
  const garden = path.resolve('/work/garden');
  const fresh = path.resolve('/work/fresh');
  const { kit, storage } = await setup(t, { prefs: { disabledTools: ['web_search'], shellExecutionEnabled: true }, history: [garden], last: garden });
  await kit.prepare();
  await kit.open(garden);
  await kit.open(fresh);
  const now = await storage.readUIPrefs();
  const off = effectiveDisabledToolNames(now, fresh);
  assert.ok(off.includes('web_search'));
  assert.ok(off.includes('shell_execute'));
  assert.deepEqual(now.workspaceKit.fresh, { root: fresh, like: garden });
});

test('an installation without any folder starts with everything but what is granted', async (t) => {
  const { kit, storage } = await setup(t);
  await kit.prepare();
  await kit.open(path.resolve('/work/first'));
  const off = effectiveDisabledToolNames(await storage.readUIPrefs(), path.resolve('/work/first'));
  assert.deepEqual(off.sort(), ['read_chats', 'run_python', 'shell_execute']);
});

test('preferences that cannot be read hold up neither the start nor a folder', async (t) => {
  const { kit, storage } = await setup(t);
  storage.readUIPrefs = async () => { throw new Error('unreadable'); };
  await kit.prepare();
  await kit.open(path.resolve('/work/first'));
});
