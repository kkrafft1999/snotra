'use strict';

// What a chat used stays with its entry in the history's index (#1686):
// main's word alone, bounded, moved and deleted with the chat, never sent to
// the renderer.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const { createStorageService } = require('../src/main/services/storage-service');
const { createChatHistoryStorePort } = require('../src/main/adapters/persistence-store-adapters');
const { createChatHistoryService } = require('../src/main/services/chat-history-service');
const { createWorkspaceListService } = require('../src/main/services/workspace-list-service');
const { createMockProviderCatalog } = require('./helpers/provider-ports');
const { removeTempDir } = require('./helpers/temp-dir');

const A = path.resolve('/work/a');
const B = path.resolve('/work/b');
const HOST = 'host:a.example.com:443';
const turn = (...asked) => asked.flatMap((text) => [{ role: 'user', content: text }, { role: 'assistant', content: `re: ${text}` }]);

async function setup(t, { gone = [] } = {}) {
  let clock = 1_000_000;
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'snotra-use-'));
  t.after(() => removeTempDir(dir));
  const open = () => {
    const store = createChatHistoryStorePort(createStorageService({
      userDataPath: dir, secretStore: { isEncryptionAvailable: () => false }, fs, path,
      providerCatalog: createMockProviderCatalog(() => null), maxChatSessions: 100, maxFolderHistory: 5, defaultProviderId: 'openai',
    }));
    const chatHistoryStore = { ...store, workspaceRootExists: async (root) => !gone.includes(root) };
    let active = A;
    const history = createChatHistoryService({
      chatHistoryStore,
      getActiveWorkspaceRoot: () => active,
      isKnownWorkspaceRoot: async (root) => root === B,
      now: () => (clock += 1000),
    });
    return { history, store: chatHistoryStore, use: async (id) => (await store.getSessionMeta(id))?.use, open: (root) => { active = root; } };
  };
  return { ...open(), again: open };
}
const RUN = { counted: true, used: ['tool:read_file'], idle: [HOST] };

test('a new chat is counted from its first save on; the renderer can neither set nor see it', async (t) => {
  const { history, use, again } = await setup(t);
  await history.saveSession({ id: 'c1', messages: turn('hi'), use: { counted: true, used: ['skill:made-up'] } });
  assert.deepEqual(await use('c1'), {});
  await history.addUse('c1', RUN);
  await history.saveSession({ id: 'c1', messages: turn('hi', 'more') });
  assert.deepEqual(await use('c1'), RUN, 'a later save keeps it');
  assert.equal('use' in (await history.getSession('c1')), false);
  assert.equal(JSON.stringify(await history.listForActiveFolder()).includes('read_file'), false);
  assert.deepEqual(await again().use('c1'), RUN, 'and the next start of the app');
});

test('a turn that ends before the first save is not lost', async (t) => {
  const { history, use } = await setup(t);
  await history.addUse('c1', RUN);
  await history.addUse('c1', { used: [HOST] });
  await history.saveSession({ id: 'c1', messages: turn('hi') });
  assert.deepEqual(await use('c1'), { counted: true, used: ['tool:read_file', HOST] });
});

test('a chat from before keeps having no list until it goes on, and then only what it uses counts', async (t) => {
  const { history, store, use } = await setup(t);
  await history.saveSession({ id: 'old', messages: turn('hi') });
  await store.patchSession('old', { use: undefined }, { withFile: true });
  await history.saveSession({ id: 'old', messages: turn('hi', 'more') });
  assert.equal(await use('old'), undefined);
  await history.addUse('old', RUN);
  assert.deepEqual(await use('old'), { ...RUN, late: true });
  await history.saveSession({ id: 'taken-over', messages: turn('one', 'two') });
  assert.deepEqual(await use('taken-over'), { late: true }, 'several questions at once: earlier runs nobody counted');
});

test('a deleted chat takes it along, and nothing brings it back', async (t) => {
  const { history, use } = await setup(t);
  await history.saveSession({ id: 'c1', messages: turn('hi') });
  await history.deleteSession('c1');
  assert.equal(await history.addUse('c1', RUN), false);
  assert.equal(await use('c1'), undefined);
});

test('a chat assigned to another workspace no longer says what was not used; one that moves with its workspace does', async (t) => {
  const { history, use, open } = await setup(t, { gone: [B] });
  for (const id of ['c1', 'c2']) {
    await history.saveSession({ id, workspaceRoot: B, messages: turn('hi') });
    await history.addUse(id, RUN);
  }
  open(A);
  await history.assignToActiveFolder('c1');
  assert.deepEqual(await use('c1'), { counted: true, used: ['tool:read_file'], late: true });
  await history.assignFolderToFolder(B, A);
  assert.deepEqual(await use('c2'), RUN);
});

test('what the last chats of a workspace had no use for, and a decision about it', async (t) => {
  const { history, use } = await setup(t);
  for (let i = 0; i < 21; i += 1) {
    await history.saveSession({ id: `c${i}`, messages: turn('hi') });
    await history.addUse(`c${i}`, RUN);
  }
  await history.setArchived('c3', true);
  const list = createWorkspaceListService({ chatHistory: history });
  assert.deepEqual(await list.unused(A), { ok: true, counted: 20, needed: 20, unused: [HOST] });
  assert.deepEqual((await list.unused(B)).unused, [], 'no chat of that one');
  assert.deepEqual((await list.unused(path.resolve('/work/unknown'))).counted, 0);
  assert.deepEqual((await list.unused({ evil: true })).counted, 0);

  await list.settleUnused({ root: A, keys: [HOST, 7], on: true });
  assert.deepEqual((await list.unused(A)).unused, []);
  assert.deepEqual((await use('c20')).kept, [HOST], 'on the newest chat');
  await list.settleUnused({ root: A, keys: [HOST], on: false });
  assert.deepEqual((await list.unused(A)).unused, [HOST]);
  assert.equal('kept' in (await use('c20')), false);
});

test('only the newest counted chats keep what they did not use', async (t) => {
  const { history, use } = await setup(t);
  for (let i = 0; i < 42; i += 1) {
    await history.saveSession({ id: `c${i}`, messages: turn('hi') });
    await history.addUse(`c${i}`, RUN);
  }
  assert.deepEqual(await use('c1'), { counted: true, used: ['tool:read_file'], late: true });
  assert.deepEqual(await use('c2'), RUN, 'the 40th from the end');
  assert.deepEqual((await history.unusedIn(A)).unused, [HOST]);
});
