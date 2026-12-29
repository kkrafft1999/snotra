'use strict';

// The sign each workspace is recognised by (#1679): the rule that gives it,
// how it is stored, and who may change it. What matters: a sign once given
// stays, no pair is given twice, and what happens past the last free pair is
// said here. The move that keeps a sign is in `workspace-move.test.js`.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');

const { REQUEST_CHANNELS: REQ } = require('../src/shared/ipc-channels');
const { normalizeUiPrefs, normalizeUiPrefsPatch } = require('../src/shared/contracts/settings');
const {
  SIGN_OBJECTS,
  SIGN_SHAPES,
  assignWorkspaceSigns,
  moveWorkspaceSign,
  normalizeWorkspaceSigns,
  normalizeWorkspaceSignRequest,
  workspaceSignOf,
  workspaceWithSign,
} = require('../src/shared/contracts/workspace-signs');
const { createStorageService } = require('../src/main/services/storage-service');
const { createWorkspaceSignsService } = require('../src/main/services/workspace-signs-service');
const { registerWorkspaceScopeHandlers } = require('../src/main/ipc/workspace-scope-handlers');
const { translateMessage } = require('../src/shared/i18n');
const { createMockIpcMain } = require('./helpers/mock-ipc');
const { removeTempDir } = require('./helpers/temp-dir');

const A = path.resolve('/work/garden');
const B = path.resolve('/work/portal');
const GONE = path.resolve('/work/gone');
const STRANGER = path.resolve('/work/stranger');

const PAIRS = SIGN_OBJECTS.length * SIGN_SHAPES.length;
const nameOf = (root) => path.basename(root);
const rootsOf = (count, prefix = 'w') => Array.from({ length: count }, (_, i) => `/${prefix}/${prefix}${i}`);
const pairs = (signs) => Object.values(signs).map((sign) => `${sign.object}/${sign.shape}`);

// ── The rule ────────────────────────────────────────────────────────────────

test('the first workspaces, as many as there are objects, differ in the object alone', () => {
  const { signs, changed } = assignWorkspaceSigns(null, rootsOf(SIGN_OBJECTS.length), nameOf);
  assert.equal(changed, true);
  assert.equal(new Set(Object.values(signs).map((sign) => sign.object)).size, SIGN_OBJECTS.length);
});

test('the objects added for the office leave the sign alone that a name starts with', () => {
  // As given while there were only the 24 objects before them.
  const { signs } = assignWorkspaceSigns(null, [A, B], nameOf);
  assert.deepEqual(signs, { [A]: { object: 'microscope', shape: 'shield' }, [B]: { object: 'palette', shape: 'circle' } });
  for (const root of rootsOf(200)) {
    const { object } = assignWorkspaceSigns(null, [root], nameOf).signs[root];
    assert.ok(SIGN_OBJECTS.indexOf(object) < 24, `${root}: ${object}`);
  }
});

test('no pair is given twice, up to the last one', () => {
  const { signs } = assignWorkspaceSigns(null, rootsOf(PAIRS), nameOf);
  assert.equal(Object.keys(signs).length, PAIRS);
  assert.equal(new Set(pairs(signs)).size, PAIRS);
});

test('who has a sign keeps it, whoever comes after', () => {
  const first = assignWorkspaceSigns(null, [A, B], nameOf).signs;
  const later = assignWorkspaceSigns(first, [...rootsOf(30), B, A], nameOf).signs;
  assert.deepEqual(later[A], first[A]);
  assert.deepEqual(later[B], first[B]);
  assert.equal(assignWorkspaceSigns(later, [A, B], nameOf).changed, false);
});

test('the rule goes by the folder\'s name, not by its path; composed and decomposed umlauts are one name', () => {
  const sign = (root) => assignWorkspaceSigns(null, [root], nameOf).signs[root];
  assert.deepEqual(sign('/a/garden'), sign('/somewhere/else/garden'));
  assert.deepEqual(sign('/a/B\u00fccher'), sign('/a/Bu\u0308cher'));
});

test('workspaces shown together differ in the object, though others have it', () => {
  const old = assignWorkspaceSigns(null, rootsOf(24, 'old'), nameOf).signs;
  const shown = rootsOf(10, 'new');
  const { signs } = assignWorkspaceSigns(old, shown, nameOf);
  assert.equal(new Set(shown.map((root) => signs[root].object)).size, 10);
});

test('past the last pair, the workspace that got its sign first and is not shown gives it up', () => {
  const full = assignWorkspaceSigns(null, rootsOf(PAIRS), nameOf).signs;
  const { signs, changed } = assignWorkspaceSigns(full, ['/w/w0', '/new/one'], nameOf);
  assert.equal(changed, true);
  assert.deepEqual(signs['/w/w0'], full['/w/w0'], 'the first one is shown and keeps its sign');
  assert.equal(signs['/w/w1'], undefined);
  assert.deepEqual(signs['/new/one'], full['/w/w1']);
  assert.equal(new Set(pairs(signs)).size, PAIRS);
});

test('with every pair on show, one more workspace stays without a sign', () => {
  const roots = rootsOf(PAIRS + 1);
  const { signs } = assignWorkspaceSigns(null, roots, nameOf);
  assert.equal(Object.keys(signs).length, PAIRS);
  assert.equal(workspaceSignOf(signs, roots.at(-1)), null);
  assert.equal(assignWorkspaceSigns(signs, roots, nameOf).changed, false, 'and nothing is written for it again and again');
});

// ── Stored shape ────────────────────────────────────────────────────────────

test('stored signs are cleaned: unknown ones dropped, a pair kept by the first that has it', () => {
  const raw = {
    [A]: { object: 'plant', shape: 'arch', extra: 1 },
    [B]: { object: 'plant', shape: 'arch' },
    '/c': { object: 'dragon', shape: 'arch' },
    '/d': { object: 'globe', shape: 'constructor' },
    '/e': 'plant',
  };
  Object.defineProperty(raw, '__proto__', { value: { object: 'kite', shape: 'tag' }, enumerable: true });
  assert.deepEqual(normalizeWorkspaceSigns(raw), { [A]: { object: 'plant', shape: 'arch' } });
  for (const nothing of [null, [], 'x', {}]) assert.equal(normalizeWorkspaceSigns(nothing), null);
});

test('the preferences keep the signs, and the renderer cannot write them with its patch', () => {
  const workspaceSigns = { [A]: { object: 'plant', shape: 'arch' } };
  assert.deepEqual(normalizeUiPrefs({ workspaceSigns }).workspaceSigns, workspaceSigns);
  assert.equal('workspaceSigns' in normalizeUiPrefs({}), false);
  assert.equal('workspaceSigns' in normalizeUiPrefsPatch({ workspaceSigns }), false);
});

test('a move takes the sign along and frees the one the new path was given', () => {
  const signs = { [A]: { object: 'plant', shape: 'arch' }, [B]: { object: 'globe', shape: 'tag' }, '/c': { object: 'kite', shape: 'tag' } };
  assert.deepEqual(moveWorkspaceSign(signs, A, B), { [B]: { object: 'plant', shape: 'arch' }, '/c': { object: 'kite', shape: 'tag' } });
  assert.deepEqual(moveWorkspaceSign(signs, '/none', B), signs, 'one that had none leaves the other its own');
  assert.equal(workspaceWithSign(signs, { object: 'globe', shape: 'tag' }), B);
  assert.equal(workspaceWithSign(signs, { object: 'globe', shape: 'arch' }), null);
});

test('a request names a folder, a known object and a known shape', () => {
  assert.deepEqual(normalizeWorkspaceSignRequest({ root: ` ${A} `, object: 'plant', shape: 'tag' }), { root: A, sign: { object: 'plant', shape: 'tag' } });
  for (const bad of [null, {}, { root: '', object: 'plant', shape: 'tag' }, { root: A, object: 'plant' }, { root: A, object: 'x', shape: 'tag' }]) {
    assert.equal(normalizeWorkspaceSignRequest(bad), null);
  }
});

// ── Main: given on sight, kept on disk, changed by hand ─────────────────────

async function setup(t, { prefs = null } = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'snotra-signs-'));
  t.after(() => removeTempDir(dir));
  const file = path.join(dir, 'ui-preferences.json');
  if (prefs) await fs.writeFile(file, JSON.stringify(prefs), 'utf8');
  const state = { active: A, folders: [{ path: A, missing: false }, { path: B, missing: false }, { path: GONE, missing: true }] };
  const start = ({ failWrite = false } = {}) => {
    const store = createStorageService({ userDataPath: dir, secretStore: null, fs, path, maxFolderHistory: 10 });
    const service = createWorkspaceSignsService({
      uiPrefsStore: failWrite ? { ...store, updateUIPrefs: async () => { throw new Error('disk full'); } } : store,
      path,
      getActiveWorkspaceRoot: () => state.active,
      listFolders: async () => {
        if (state.unreadable) throw new Error('unreadable');
        return state.folders;
      },
      isKnownWorkspaceRoot: async (root) => root === B,
      log: { warn() {} },
    });
    const ipcMain = createMockIpcMain();
    registerWorkspaceScopeHandlers({
      ipcMain, workspaceScopes: { setScope: async () => null, setSetting: async () => null, listSigns: service.list, setSign: service.setSign }, REQ,
    });
    return {
      store,
      list: async () => (await ipcMain.invoke(REQ.SETTINGS_GET_WORKSPACE_SIGNS)).signs,
      set: (request) => ipcMain.invoke(REQ.SETTINGS_SET_WORKSPACE_SIGN, request),
    };
  };
  return { file, state, start };
}

const errorText = (result) => translateMessage('en', result.error);

test('after the update every workspace of the switcher has a sign, a missing one too, and keeps it over a restart', async (t) => {
  // A profile from before this version: preferences, and no sign in them.
  const { file, start } = await setup(t, { prefs: { appLocale: 'en', sidebarWidth: 300 } });
  const signs = await start().list();
  assert.deepEqual(Object.keys(signs), [A, B, GONE]);
  assert.equal(new Set(pairs(signs)).size, 3);
  assert.deepEqual(JSON.parse(await fs.readFile(file, 'utf8')).workspaceSigns, signs);
  assert.deepEqual(await start().list(), signs);
  assert.equal((await start().store.readUIPrefs()).sidebarWidth, 300, 'nothing else changed');
});

test('a read with nobody new writes nothing; a folder removed from the list keeps its sign for its return', async (t) => {
  const { file, state, start } = await setup(t);
  const first = await start().list();
  const before = (await fs.stat(file)).mtimeMs;
  state.folders = [{ path: A, missing: false }];
  assert.deepEqual(await start().list(), first);
  assert.equal((await fs.stat(file)).mtimeMs, before);
  state.folders.push({ path: B, missing: false });
  assert.deepEqual((await start().list())[B], first[B]);
});

test('signs that cannot be stored are shown all the same; an unreadable list still gives the open folder its own', async (t) => {
  const { state, start } = await setup(t);
  const unsaved = await start({ failWrite: true }).list();
  assert.equal(Object.keys(unsaved).length, 3);
  assert.deepEqual(await start().list(), unsaved, 'the rule gives the same ones again');
  state.unreadable = true;
  state.active = path.resolve('/work/another');
  assert.ok((await start().list())[state.active]);
});

test('changed by hand: a free pair for a known folder, stored; a taken pair and a stranger are refused', async (t) => {
  const { start } = await setup(t);
  const { list, set, store } = start();
  const signs = await list();
  const free = { object: signs[A].object, shape: SIGN_SHAPES.find((shape) => shape !== signs[A].shape) };
  const answer = await set({ root: A, ...free });
  assert.equal(answer.ok, true);
  assert.deepEqual(answer.signs[A], free);
  assert.deepEqual((await start().list())[A], free);

  assert.match(errorText(await set({ root: B, ...free })), /already/);
  assert.match(errorText(await set({ root: STRANGER, object: 'plant', shape: 'tag' })), /does not know/);
  assert.equal((await set({ root: B, object: 'dragon', shape: 'tag' })).ok, false);
  assert.deepEqual((await store.readUIPrefs()).workspaceSigns[B], signs[B]);
  // Its own pair again is no clash.
  assert.equal((await set({ root: A, ...free })).ok, true);
});

test('a sign is no setting of the workspace: it leaves no entry among the scopes', async (t) => {
  const { start } = await setup(t);
  const { list, store } = start();
  await list();
  assert.equal('workspaceScopes' in (await store.readUIPrefs()), false);
});
