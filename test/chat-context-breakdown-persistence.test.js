// The breakdown of a chat's last request is kept with the chat (#1565): the
// token counter's `used / budget` figures and the panel's rows come back when
// the chat is opened again — after a switch of chat or folder, after a run
// ended, after a restart. Before, they lived in the window's memory only.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');

const {
  normalizeSessionForStore,
  normalizeSessionForLoad,
  sessionMetaFromSession,
  sessionFromMeta,
} = require('../src/main/services/chat-history-normalization');
const { createContextBreakdown } = require('../src/shared/contracts/context-breakdown');
const { createStorageService } = require('../src/main/services/storage-service');
const { createChatHistoryStorePort } = require('../src/main/adapters/persistence-store-adapters');
const { createChatHistoryService } = require('../src/main/services/chat-history-service');
const { createConversationService } = require('../src/application/chat/conversation-service');
const { createMockProviderCatalog } = require('./helpers/provider-ports');
const { removeTempDir } = require('./helpers/temp-dir');

const turn = (text) => [{ role: 'user', content: text }, { role: 'assistant', content: `re: ${text}` }];

function breakdown({ usedChars = 100_000, chars = 125_000 } = {}) {
  return createContextBreakdown({
    parts: [
      { id: 'system', group: 'system', label: 'System prompt', chars: 4000 },
      { id: 'history', group: 'history', label: 'History', chars: usedChars },
    ],
    promptTokens: 26_000,
    budget: { chars, usedChars },
  });
}

test('a chat in store and load form keeps its last breakdown, budget included', () => {
  const stored = normalizeSessionForStore({ id: 'c1', messages: turn('hi'), contextBreakdown: breakdown() });
  assert.equal(stored.contextBreakdown.parts.length, 2);
  assert.deepEqual(
    { chars: stored.contextBreakdown.budget.chars, usedChars: stored.contextBreakdown.budget.usedChars, level: stored.contextBreakdown.budget.level },
    { chars: 125_000, usedChars: 100_000, level: 'warn' },
  );
  const loaded = normalizeSessionForLoad(stored);
  assert.deepEqual(loaded.contextBreakdown, stored.contextBreakdown, 'normalising twice changes nothing');
});

test('a chat without a breakdown, or with one that is no breakdown, loads without the field', () => {
  for (const contextBreakdown of [undefined, null, 'x', { parts: [] }, { parts: [{ id: 'a', tokens: 0 }] }]) {
    const stored = normalizeSessionForStore({ id: 'c1', messages: turn('hi'), contextBreakdown });
    assert.equal('contextBreakdown' in stored, false, JSON.stringify(contextBreakdown));
    assert.equal('contextBreakdown' in normalizeSessionForLoad({ id: 'c1', messages: [], contextBreakdown }), false);
  }
});

test('the index entry leaves the breakdown out; the chat file brings it back', () => {
  const stored = normalizeSessionForStore({ id: 'c1', messages: turn('hi'), contextBreakdown: breakdown() });
  const meta = sessionMetaFromSession(stored);
  assert.equal('contextBreakdown' in meta, false, 'the list never shows it, and it can run to many rows');
  const whole = sessionFromMeta(meta, stored);
  assert.deepEqual(whole.contextBreakdown, stored.contextBreakdown);
  assert.equal('contextBreakdown' in sessionFromMeta(meta, { messages: stored.messages }), false);
});

async function openHistory(dir) {
  const storage = createStorageService({
    userDataPath: dir,
    secretStore: { isEncryptionAvailable: () => false },
    fs,
    path,
    providerCatalog: createMockProviderCatalog(() => null),
    maxChatSessions: 20,
    maxFolderHistory: 5,
    defaultProviderId: 'openai',
  });
  return createChatHistoryService({
    chatHistoryStore: createChatHistoryStorePort(storage),
    chatAttachments: {
      persistMessages: async (_chatId, messages) => messages,
      readAttachment: async () => ({ ok: false }),
      deleteChat: async () => {},
      pruneChats: async () => {},
    },
    getActiveWorkspaceRoot: () => '/work/a',
    isKnownWorkspaceRoot: async () => false,
  });
}

test('the breakdown survives saves without one, goes with a turn that brought none, and outlasts a restart', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'snotra-1565-'));
  t.after(() => removeTempDir(dir));
  const history = await openHistory(dir);

  await history.save({ id: 'c1', messages: turn('hi'), tokenUsage: { prompt: 26_000, completion: 10, total: 26_010 }, contextBreakdown: breakdown() });
  assert.equal((await history.getSession('c1')).contextBreakdown.budget.usedChars, 100_000);
  assert.equal((await history.load('c1')).contextBreakdown.budget.chars, 125_000);

  // A checkpoint, a task patch, a renderer save: none carries the field.
  await history.save({ id: 'c1', messages: [...turn('hi'), ...turn('again')] });
  await history.saveSession({ id: 'c1', title: 'Renamed', messages: [...turn('hi'), ...turn('again')] });
  assert.equal((await history.getSession('c1')).contextBreakdown.budget.usedChars, 100_000, 'kept by a save without one');

  // The list stays as lean as before, and so does the index on the disk.
  const listed = await history.listForActiveFolder();
  assert.equal(listed.sessions.length, 1);
  for (const row of listed.sessions) assert.equal('contextBreakdown' in row, false);
  const files = (await fs.readdir(dir, { recursive: true })).filter((name) => name.endsWith('.json'));
  const holding = [];
  for (const name of files) {
    if ((await fs.readFile(path.join(dir, name), 'utf8')).includes('contextBreakdown')) holding.push(name);
  }
  assert.equal(holding.length, 1, `only the chat's own file holds it: ${holding.join(', ')}`);

  // A restart: a new service on the same folder reads it from the chat's file.
  const reopened = await openHistory(dir);
  const back = await reopened.getSession('c1');
  assert.equal(back.contextBreakdown.budget.usedChars, 100_000);
  assert.equal(back.contextBreakdown.budget.level, 'warn');

  // A turn whose usage came without a breakdown takes the old one away.
  await reopened.save({ id: 'c1', messages: [...turn('hi'), ...turn('again'), ...turn('more')], contextBreakdown: null });
  assert.equal('contextBreakdown' in (await reopened.getSession('c1')), false);
});

function memoryHistory(chats = {}) {
  const store = new Map(Object.entries(chats));
  return {
    store,
    load: async (id) => (store.has(id) ? structuredClone(store.get(id)) : null),
    addCost: async () => null,
    setTitle: async () => true,
    setTaskKind: async () => null,
    save: async (chat) => {
      store.set(chat.id, { ...(store.get(chat.id) || {}), ...structuredClone(chat) });
      return { ok: true };
    },
    readAttachment: async () => ({ ok: false }),
  };
}

const quietEngine = (result) => ({
  send: async () => result,
  abort: () => {},
  generateTitle: async () => ({ error: 'no title' }),
  classifyTaskKind: async () => ({ error: 'no kind' }),
});

test('a turn saves the breakdown that belongs to its usage', async () => {
  const history = memoryHistory({ c1: { id: 'c1', title: 'Named', messages: turn('hi') } });
  const usage = { prompt: 26_000, completion: 10, total: 26_010 };
  const conversation = createConversationService({ engine: quietEngine({ content: 'ok', contextUsage: usage, contextBreakdown: breakdown() }), history });
  await conversation.runTurn({ sessionId: 1, chatId: 'c1', message: { content: 'More?' } });
  assert.deepEqual(history.store.get('c1').tokenUsage, usage);
  assert.equal(history.store.get('c1').contextBreakdown.budget.usedChars, 100_000);
});

test('a usage without a breakdown clears the stored one; a turn without usage keeps the pair', async () => {
  const history = memoryHistory({ c1: { id: 'c1', title: 'Named', messages: turn('hi'), contextBreakdown: breakdown() } });
  const noUsage = createConversationService({ engine: quietEngine({ error: 'boom' }), history });
  await noUsage.runTurn({ sessionId: 1, chatId: 'c1', message: { content: 'More?' } });
  assert.equal(history.store.get('c1').contextBreakdown.budget.usedChars, 100_000, 'no usage, no new pair');

  const bare = createConversationService({ engine: quietEngine({ content: 'ok', usage: { prompt: 5, completion: 1, total: 6 } }), history });
  await bare.runTurn({ sessionId: 1, chatId: 'c1', message: { content: 'Again?' } });
  assert.equal(history.store.get('c1').contextBreakdown, null, 'a breakdown that describes another request does not stay');
});
