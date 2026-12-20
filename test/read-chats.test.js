'use strict';

// read_chats (#1569): the agent reads the chats of every folder, narrowed by
// time. It crosses the folder boundary search_chats keeps, so it asks with a
// card (read-sensitive); the other two boundaries hold — never the asking
// chat, local chats only for a local turn.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const { createStorageService } = require('../src/main/services/storage-service');
const { createChatHistoryStorePort } = require('../src/main/adapters/persistence-store-adapters');
const { createChatHistoryService } = require('../src/main/services/chat-history-service');
const { createChatSearchService, timeRange, localTime } = require('../src/main/services/chat-search-service');
const { createWorkspaceToolRegistry } = require('../src/application/tools/workspace-tool-registry');
const { createToolCallPlanner } = require('../src/application/tools/tool-call-planner');
const { buildApprovalRequest } = require('../src/application/permissions/approval-request');
const { createMockProviderCatalog } = require('./helpers/provider-ports');
const { removeTempDir } = require('./helpers/temp-dir');

const MODELS = { ollama: { runsLocally: true }, openai: { runsLocally: false } };

/** Local time, as the user names it. */
const at = (y, m, d, h = 12, min = 0) => new Date(y, m - 1, d, h, min).getTime();

async function setup(t) {
  let clock = at(2026, 12, 1);
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'snotra-read-chats-'));
  t.after(() => removeTempDir(tmpDir));
  const userData = path.join(tmpDir, 'user-data');
  const folderA = path.join(tmpDir, 'alpha');
  const folderB = path.join(tmpDir, 'beta');
  for (const dir of [userData, folderA, folderB]) await fs.mkdir(dir);
  const storage = createStorageService({
    userDataPath: userData,
    secretStore: { isEncryptionAvailable: () => false },
    fs,
    path,
    providerCatalog: createMockProviderCatalog(() => null),
    maxChatSessions: 100,
    maxChatSessionsPerFolder: 50,
    maxFolderHistory: 5,
    defaultProviderId: 'openai',
  });
  const store = createChatHistoryStorePort(storage);
  let activeRoot = folderA;
  const chatHistory = createChatHistoryService({
    chatHistoryStore: store,
    getActiveWorkspaceRoot: () => activeRoot,
    isKnownWorkspaceRoot: async () => true,
    now: () => clock,
  });
  const chats = createChatSearchService({
    chatHistoryStore: store,
    describeModel: async (presetId) => MODELS[presetId] || null,
    log: null,
  });
  const registry = createWorkspaceToolRegistry({ fsService: {}, chats });
  const call = async (args, { root = folderA, chatId = 'asker', runsLocally = true } = {}) => JSON.parse(
    await registry.getDefinition('read_chats').handler(args, { workspaceRoot: root, chatId, runsLocally }),
  );
  /** Saves a chat with one turn, last active at `when`. */
  const save = async (id, root, text, when, { asked, answered } = {}) => {
    activeRoot = root;
    clock = when;
    const result = await chatHistory.saveSession({
      id, workspaceRoot: root, title: `Chat ${id}`,
      messages: [
        { role: 'user', content: text, ...(asked ? { at: asked } : {}) },
        { role: 'assistant', content: `Noted: ${text}`, ...(answered ? { at: answered } : {}) },
      ],
    });
    assert.equal(result.ok, true);
  };
  return { chatHistory, registry, call, save, folderA, folderB };
}

const ids = (result) => (result.chats || []).map((entry) => entry.chat);

test('registers as a sensitive read with a card of its own', () => {
  const registry = createWorkspaceToolRegistry({ fsService: {}, chats: { search: async () => ({}), read: async () => ({}) } });
  assert.ok(registry.getTools({}).some((tool) => tool.function.name === 'read_chats'), 'offered with a chat store, also without a folder');
  assert.equal(registry.listRiskCatalog().find((entry) => entry.name === 'read_chats').riskClasses[0], 'read-sensitive');
  const definition = registry.getDefinition('read_chats');
  assert.equal(definition.category, 'search', 'the injection detector looks at it');
  assert.equal(definition.contentScan, 'output');
  assert.deepEqual(definition.approval, { verb: 'chats', warning: 'other-folders' });
  assert.equal(definition.preview, 'chats');
  // The workspace page lists it under Connections, told by its offer (#1579).
  const offers = registry.describeOffers({});
  assert.equal(offers.find((offer) => offer.name === 'read_chats').otherWorkspaces, true);
  assert.deepEqual(offers.filter((offer) => offer.otherWorkspaces).map((offer) => offer.name), ['read_chats'], 'no other tool claims it');
  const without = createWorkspaceToolRegistry({ fsService: {} });
  assert.equal(without.getTools({}).some((tool) => tool.function.name === 'read_chats'), false);
});

test('folders: every folder with its last chat and count, most recent first, within the range', async (t) => {
  const { call, save, folderA, folderB } = await setup(t);
  await save('a1', folderA, 'first', at(2026, 12, 1, 9));
  await save('a2', folderA, 'second', at(2026, 12, 3, 17));
  await save('b1', folderB, 'customer', at(2026, 12, 2, 10));
  await save('loose', null, 'no folder', at(2026, 11, 20));

  const all = await call({ action: 'folders' });
  assert.deepEqual(all.folders.map((entry) => entry.name), ['alpha', 'beta', '(no folder)']);
  assert.equal(all.folders[0].folder, folderA);
  assert.equal(all.folders[0].chats, 2);
  assert.equal(all.folders[0].lastChat, localTime(at(2026, 12, 3, 17)));
  assert.match(all.folders[0].lastChat, /^2026-12-03T17:00:00[+-]\d{2}:\d{2}$/, 'local time, with its offset (#1576)');
  assert.equal(all.folders[2].folder, null);

  const december = await call({ action: 'folders', since: '2026-12-01', until: '2026-12-02' });
  assert.deepEqual(december.folders.map((entry) => [entry.name, entry.chats]), [['beta', 1], ['alpha', 1]]);
  assert.ok(december.since && december.until);
});

test('list: chats of every folder by time, a date-time narrows to the minute, folders by name or path', async (t) => {
  const { call, save, folderA, folderB } = await setup(t);
  await save('a1', folderA, 'morning', at(2026, 12, 4, 9, 0));
  await save('a2', folderA, 'afternoon', at(2026, 12, 4, 15, 30));
  await save('b1', folderB, 'customer', at(2026, 12, 4, 11, 0));
  await save('loose', null, 'no folder', at(2026, 12, 5));

  assert.deepEqual(ids(await call({ action: 'list' })), ['loose', 'a2', 'b1', 'a1']);
  assert.deepEqual(ids(await call({ action: 'list', since: '2026-12-04T10:00', until: '2026-12-04T15:30' })), ['a2', 'b1']);
  assert.deepEqual(ids(await call({ action: 'list', until: '2026-12-04' })), ['a2', 'b1', 'a1'], 'a date counts to its end');
  assert.deepEqual(ids(await call({ action: 'list', folders: ['Beta'] })), ['b1'], 'by name, any case');
  assert.deepEqual(ids(await call({ action: 'list', folders: [folderA, ''] })), ['loose', 'a2', 'a1'], 'by path, and "" for no folder');

  const page = await call({ action: 'list', limit: 2 });
  assert.deepEqual(ids(page), ['loose', 'a2']);
  assert.equal(page.total, 4);
  assert.equal(page.next, 2);
  const rest = await call({ action: 'list', limit: 2, offset: page.next });
  assert.deepEqual(ids(rest), ['b1', 'a1']);
  assert.equal(rest.next, null);
  const [first] = page.chats;
  assert.equal(first.title, 'Chat loose');
  assert.equal(first.messages, 2);
});

test('read: a chat of another folder, with its folder; the asking chat and unknown ones read as missing', async (t) => {
  const { call, save, folderA, folderB } = await setup(t);
  await save('b1', folderB, 'The release marker of the customer project.', at(2026, 12, 4));
  await save('a1', folderA, 'asking', at(2026, 12, 4));
  const read = await call({ action: 'read', chat: 'b1' }, { root: folderA, chatId: 'a1' });
  assert.equal(read.folder, folderB);
  assert.equal(read.name, 'beta');
  assert.equal(read.total, 2);
  assert.match(read.messages[0].text, /customer project/);
  const missing = await call({ action: 'read', chat: 'nope' }, { chatId: 'a1' });
  assert.ok(missing.error);
  assert.deepEqual(await call({ action: 'read', chat: 'a1' }, { chatId: 'a1' }), missing);
  assert.ok((await call({ action: 'read' })).error, 'a chat is needed');
});

test('read: every message with the time it was written, the chat with when it began (#1576)', async (t) => {
  const { call, save, folderA, folderB } = await setup(t);
  await save('b1', folderB, 'Plan the release.', at(2026, 12, 4, 14, 7), { asked: at(2026, 12, 4, 14, 2), answered: at(2026, 12, 4, 14, 7) });
  await save('old', folderB, 'From before the times.', at(2026, 12, 3));
  const read = await call({ action: 'read', chat: 'b1' }, { root: folderA, chatId: 'a1' });
  assert.deepEqual(read.messages.map((message) => message.at), [localTime(at(2026, 12, 4, 14, 2)), localTime(at(2026, 12, 4, 14, 7))]);
  assert.match(read.messages[0].at, /^2026-12-04T14:02:00[+-]\d{2}:\d{2}$/);
  assert.equal(read.started, localTime(at(2026, 12, 4, 14, 2)));
  assert.equal(read.date, localTime(at(2026, 12, 4, 14, 7)));
  const old = await call({ action: 'read', chat: 'old' }, { root: folderA, chatId: 'a1' });
  assert.equal('at' in old.messages[0], false, 'a chat from before has no time per message');
  assert.equal('started' in old, false);
  assert.equal(old.date, localTime(at(2026, 12, 3)));
});

test('local chats stay local: a cloud turn does not see them, and nothing counts them', async (t) => {
  const { call, save, chatHistory, folderA, folderB } = await setup(t);
  await save('local1', folderB, 'private notes', at(2026, 12, 4));
  await save('cloud1', folderA, 'shared notes', at(2026, 12, 5));
  await chatHistory.markCloudTurn('cloud1');
  const fromCloud = await call({ action: 'list' }, { chatId: 'cloud1', runsLocally: false });
  assert.deepEqual(ids(fromCloud), []);
  assert.equal(fromCloud.total, 0);
  assert.deepEqual((await call({ action: 'folders' }, { chatId: 'cloud1', runsLocally: false })).folders, []);
  assert.ok((await call({ action: 'read', chat: 'local1' }, { chatId: 'cloud1', runsLocally: false })).error);
  assert.deepEqual(ids(await call({ action: 'list' }, { chatId: 'x', runsLocally: true })), ['cloud1', 'local1']);
});

test('bad input says what is wrong', async (t) => {
  const { call } = await setup(t);
  assert.match((await call({ action: 'list', since: 'last week' })).error, /since/);
  assert.match((await call({ action: 'list', until: '2026-02-30' })).error, /until/);
  assert.match((await call({ action: 'list', since: '2026-12-05', until: '2026-12-04' })).error, /after/);
  assert.match((await call({ action: 'list', folders: 'alpha' })).error, /folders/);
  assert.match((await call({ action: 'nothing' })).error, /action/);
});

test('localTime: the local clock with its offset, null for no time', () => {
  const ms = at(2026, 7, 1, 9, 5);
  const text = localTime(ms);
  assert.match(text, /^2026-07-01T09:05:00[+-]\d{2}:\d{2}$/);
  assert.equal(Date.parse(text), ms, 'the same moment');
  assert.equal(localTime(0), null);
  assert.equal(localTime(undefined), null);
  assert.equal(localTime(Number.NaN), null);
});

test('timeRange: dates are local days, a date-time keeps its offset', () => {
  const day = timeRange('2026-12-04', '2026-12-04');
  assert.equal(day.since, at(2026, 12, 4, 0));
  assert.equal(day.until, at(2026, 12, 5, 0) - 1);
  assert.equal(timeRange('2026-12-04T10:00Z', null).since, Date.UTC(2026, 11, 4, 10));
  assert.deepEqual(timeRange(undefined, ''), { since: null, until: null });
});

test('the card names what crosses: the folders, the range, and why it asks', async () => {
  const registry = createWorkspaceToolRegistry({ fsService: {}, chats: { search: async () => ({}), read: async () => ({}) } });
  const planner = createToolCallPlanner({ fsService: {}, fs, path });
  const plan = await planner.plan(registry.getDefinition('read_chats'), { action: 'list', since: '2026-12-01', folders: ['alpha'] }, { workspaceRoot: null, locale: 'en' });
  assert.deepEqual(plan.riskClasses, ['read-sensitive']);
  assert.equal(plan.preview.kind, 'chats');
  assert.match(plan.preview.text, /Folders: alpha/);
  assert.match(plan.preview.text, /Since: 2026-12-01/);
  assert.match(plan.preview.text, /Until: any time/);
  const request = buildApprovalRequest({ tool: 'read_chats', plan, mode: 'smart', providerLabel: 'OpenAI' });
  assert.deepEqual(request.reasonParts.map((part) => part.key), ['approval.reason.otherFolders']);
  assert.equal(request.sessionAllowed, true, 'can be allowed for the rest of the chat');
});
