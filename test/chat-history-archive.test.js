// The archive (#1508): a chat put away leaves the history list and the
// folder's limit, keeps its messages, and comes back with one call.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const { createStorageService } = require('../src/main/services/storage-service');
const { createChatHistoryStorePort } = require('../src/main/adapters/persistence-store-adapters');
const { createChatHistoryService } = require('../src/main/services/chat-history-service');
const { createMockProviderCatalog } = require('./helpers/provider-ports');
const { removeTempDir } = require('./helpers/temp-dir');

async function setup(t, { perFolder = 10 } = {}) {
  let clock = 1_000_000;
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'snotra-chathist-archive-'));
  t.after(() => removeTempDir(tmpDir));
  const userData = path.join(tmpDir, 'user-data');
  const folderA = path.join(tmpDir, 'a');
  const folderB = path.join(tmpDir, 'b');
  for (const dir of [userData, folderA, folderB]) await fs.mkdir(dir);
  const storage = createStorageService({
    userDataPath: userData,
    secretStore: { isEncryptionAvailable: () => false },
    fs,
    path,
    providerCatalog: createMockProviderCatalog(() => null),
    maxChatSessions: 100,
    maxChatSessionsPerFolder: perFolder,
    maxFolderHistory: 5,
    defaultProviderId: 'openai',
  });
  let activeRoot = folderA;
  const deletedAttachments = [];
  const chatHistory = createChatHistoryService({
    chatHistoryStore: createChatHistoryStorePort(storage),
    chatAttachments: {
      persistMessages: async (_chatId, messages) => messages,
      readAttachment: async () => ({ ok: false }),
      deleteChat: async (id) => { deletedAttachments.push(id); },
      pruneChats: async () => {},
    },
    getActiveWorkspaceRoot: () => activeRoot,
    isKnownWorkspaceRoot: async () => true,
    now: () => (clock += 1000),
  });
  return {
    chatHistory,
    deletedAttachments,
    folderA,
    folderB,
    open: (root) => { activeRoot = root; },
  };
}

const turn = (text) => [{ role: 'user', content: text }, { role: 'assistant', content: `re: ${text}` }];
const save = (chatHistory, id, workspaceRoot) => chatHistory.saveSession({ id, messages: turn(id), workspaceRoot });
const ids = (rows) => rows.map((row) => row.id).sort();

test('an archived chat leaves the list and is found in the archive instead', async (t) => {
  const { chatHistory, folderA } = await setup(t);
  await save(chatHistory, 'a1', folderA);
  await save(chatHistory, 'a2', folderA);

  assert.deepEqual(await chatHistory.setArchived('a1', true), { ok: true, archived: true });
  const listed = await chatHistory.listForActiveFolder();
  assert.deepEqual(ids(listed.sessions), ['a2'], 'the column shows what is current');
  assert.equal(listed.archivedCount, 1);
  assert.deepEqual(ids((await chatHistory.listArchived()).sessions), ['a1']);
});

test('restoring brings the chat back, with its messages', async (t) => {
  const { chatHistory, folderA } = await setup(t);
  await save(chatHistory, 'a1', folderA);
  await chatHistory.setArchived('a1', true);

  assert.deepEqual(await chatHistory.setArchived('a1', false), { ok: true, archived: false });
  assert.deepEqual(ids((await chatHistory.listForActiveFolder()).sessions), ['a1']);
  assert.deepEqual((await chatHistory.listArchived()).sessions, []);
  const session = await chatHistory.getSession('a1');
  assert.equal(session.messages.length, 2, 'archiving never touched the messages');
});

test('an archived chat is out of the folder limit and is never dropped by it', async (t) => {
  const { chatHistory, deletedAttachments, folderA } = await setup(t, { perFolder: 2 });
  await save(chatHistory, 'a1', folderA);
  await chatHistory.setArchived('a1', true);
  await save(chatHistory, 'a2', folderA);
  await save(chatHistory, 'a3', folderA);
  await save(chatHistory, 'a4', folderA);

  const listed = await chatHistory.listForActiveFolder();
  assert.deepEqual(ids(listed.sessions), ['a3', 'a4'], 'only the live chats count against the limit');
  assert.deepEqual(listed.limits.folder, { count: 2, max: 2 });
  assert.deepEqual(deletedAttachments, ['a2'], 'the archived chat was not the one dropped');
  assert.deepEqual(ids((await chatHistory.listArchived()).sessions), ['a1']);
});

test('a save of an archived chat leaves it archived', async (t) => {
  const { chatHistory, folderA } = await setup(t);
  await save(chatHistory, 'a1', folderA);
  await chatHistory.setArchived('a1', true);
  await chatHistory.saveSession({ id: 'a1', messages: turn('more'), workspaceRoot: folderA });
  assert.deepEqual(ids((await chatHistory.listArchived()).sessions), ['a1']);
  assert.deepEqual((await chatHistory.listForActiveFolder()).sessions, []);
});

test('the archive holds only the open folder, and a chat elsewhere cannot be archived', async (t) => {
  const { chatHistory, folderA, folderB, open } = await setup(t);
  await save(chatHistory, 'a1', folderA);
  open(folderB);
  await save(chatHistory, 'b1', folderB);
  await chatHistory.setArchived('b1', true);

  assert.deepEqual(ids((await chatHistory.listArchived()).sessions), ['b1']);
  assert.deepEqual(await chatHistory.setArchived('a1', true), { ok: false }, 'only the open folder (#68)');
  open(folderA);
  assert.deepEqual((await chatHistory.listArchived()).sessions, [], 'the other folder\'s archive stays there');
});

test('archiving twice is no error, and a chat that is not there cannot be archived', async (t) => {
  const { chatHistory, folderA } = await setup(t);
  await save(chatHistory, 'a1', folderA);
  await chatHistory.setArchived('a1', true);
  assert.deepEqual(await chatHistory.setArchived('a1', true), { ok: true, archived: true });
  assert.deepEqual(await chatHistory.setArchived('nope', true), { ok: false });
  assert.deepEqual(await chatHistory.setArchived('a1', 'yes'), { ok: false }, 'a boolean or nothing');
});

test('an archived chat is no longer the folder\'s open chat', async (t) => {
  const { chatHistory, folderA } = await setup(t);
  await save(chatHistory, 'a1', folderA);
  await chatHistory.setActive('a1');
  assert.equal((await chatHistory.listForActiveFolder()).activeChatId, 'a1');

  await chatHistory.setArchived('a1', true);
  assert.equal((await chatHistory.listForActiveFolder()).activeChatId, null);
});

test('the remote list leaves archived chats out as well', async (t) => {
  const { chatHistory, folderA } = await setup(t);
  await save(chatHistory, 'a1', folderA);
  await save(chatHistory, 'a2', folderA);
  await chatHistory.setArchived('a1', true);
  assert.deepEqual(ids(await chatHistory.listForRoots([folderA])), ['a2']);
});
