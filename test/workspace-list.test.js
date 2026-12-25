const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const { createStorageService } = require('../src/main/services/storage-service');
const { createChatHistoryStorePort } = require('../src/main/adapters/persistence-store-adapters');
const { createChatHistoryService } = require('../src/main/services/chat-history-service');
const { createWorkspaceList } = require('../src/main/composition/create-workspace-list');
const { registerWorkspaceListHandlers } = require('../src/main/ipc/workspace-list-handlers');
const { REQUEST_CHANNELS: REQ } = require('../src/shared/ipc-channels');
const { createMockProviderCatalog } = require('./helpers/provider-ports');
const { createMockIpcMain } = require('./helpers/mock-ipc');
const { removeTempDir, removeDir } = require('./helpers/temp-dir');

// The list of workspaces (#1680): real stores on a disk of its own, behind
// the channels the renderer calls.

async function setup(t) {
  const dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'snotra-rooms-')));
  t.after(() => removeTempDir(dir));
  const userDataPath = path.join(dir, 'profile');
  const folder = async (name) => {
    const root = path.join(dir, name);
    await fs.mkdir(root, { recursive: true });
    return root;
  };
  const write = async (root, file, text) => {
    await fs.mkdir(path.dirname(path.join(root, file)), { recursive: true });
    await fs.writeFile(path.join(root, file), text, 'utf8');
  };
  await fs.mkdir(userDataPath);
  const state = { active: null, running: new Set(), pending: [], policy: {}, prefs: {}, config: {} };
  const storage = createStorageService({
    userDataPath,
    secretStore: { isEncryptionAvailable: () => false },
    fs,
    path,
    providerCatalog: createMockProviderCatalog(() => null),
    maxChatSessions: 50,
    maxFolderHistory: 100,
    defaultProviderId: 'openai',
  });
  let clock = Date.parse('2026-12-01T10:00:00Z');
  const chatHistoryStore = createChatHistoryStorePort(storage);
  const chatHistory = createChatHistoryService({
    chatHistoryStore,
    chatAttachments: {
      persistMessages: async (_id, messages) => messages, readAttachment: async () => ({ ok: false }), deleteChat: async () => {}, pruneChats: async () => {},
    },
    getActiveWorkspaceRoot: () => state.active,
    isKnownWorkspaceRoot: async () => true,
    now: () => (clock += 60_000),
  });
  const ipcMain = createMockIpcMain();
  registerWorkspaceListHandlers({
    ipcMain,
    REQ,
    workspaceList: createWorkspaceList({
      fs,
      path,
      chatHistoryStore,
      chatHistory,
      workspaceFolderStore: storage,
      workspaceState: { getActiveWorkspaceRoot: () => state.active },
      chatEngine: { runningChatIds: () => state.running },
      approvals: { listPending: () => state.pending },
      uiPrefsStore: { readUIPrefs: async () => state.prefs },
      toolPolicyStore: { read: async () => state.policy },
      llmConfigStore: { readLLMConfig: async () => state.config },
    }),
  });
  const chat = (id, root, question, more = {}) => chatHistory.saveSession({
    id, workspaceRoot: root, title: `About ${id}`, messages: [{ role: 'user', content: question }, { role: 'assistant', content: 'Done.' }], ...more,
  });
  return {
    dir, userDataPath, state, storage, chatHistory, chatHistoryStore, folder, write, chat,
    list: async () => (await ipcMain.invoke(REQ.WORKSPACES_LIST)).rooms,
    details: () => ipcMain.invoke(REQ.WORKSPACES_DETAILS),
    openKit: () => ipcMain.invoke(REQ.WORKSPACES_OPEN_KIT),
  };
}

const roomOf = (rooms, root) => rooms.find((room) => room.root === root);

test('a room shows the sentence and the last question of the chat its folder opens with', async (t) => {
  const { folder, storage, chat, chatHistory, state, list } = await setup(t);
  const garden = await folder('garden');
  const empty = await folder('empty');
  await storage.persistLastFolder(empty);
  await storage.persistLastFolder(garden);
  state.active = garden;
  await chat('old', garden, 'When do I sow?');
  await chat('new', garden, 'And the beds?');
  assert.equal(await chatHistory.setRecap('new', 'You asked about the **beds**.'), true);

  const rooms = await list();
  assert.deepEqual(rooms.map((room) => room.name), ['garden', 'empty']);
  const [room] = rooms;
  assert.deepEqual({ open: room.open, missing: room.missing, state: room.state, pending: room.pending }, { open: true, missing: false, state: null, pending: false });
  assert.equal(room.chat.id, 'new');
  assert.equal(room.chat.recap, 'You asked about the beds.');
  assert.equal(room.chat.lastQuestion, 'And the beds?');
  assert.equal(room.chat.title, 'About new');
  assert.equal(rooms[1].chat, null);
  assert.ok(rooms[1].at > 0, 'a folder without a chat has the time it was opened');

  // The chat the folder opens with, not simply the newest; an archived one is put away.
  await chatHistory.setActive('old');
  assert.equal((await list())[0].chat.id, 'old');
  await chatHistory.setArchived('old', true);
  assert.equal((await list())[0].chat.id, 'new');
});

test('what waits for the user comes before what is running, and both before the stored chat', async (t) => {
  const { folder, storage, chat, state, list } = await setup(t);
  const root = await folder('shop');
  await storage.persistLastFolder(root);
  for (const id of ['a', 'b', 'c']) await chat(id, root, `Question ${id}`);
  state.running = new Set(['a', 'b', null]);
  assert.deepEqual([(await list())[0].chat.id, (await list())[0].state], ['b', 'working']);
  state.pending = [{ chatId: 'a' }, {}];
  assert.deepEqual([(await list())[0].chat.id, (await list())[0].state], ['a', 'waiting']);
});

test('a new question takes the sentence away; a save that asks nothing new keeps it, and the renderer cannot write one', async (t) => {
  const { folder, storage, chat, chatHistory, list } = await setup(t);
  const root = await folder('notes');
  await storage.persistLastFolder(root);
  await chat('c1', root, 'First?', { recap: 'Written by the window.' });
  assert.equal((await list())[0].chat.recap, '');
  await chatHistory.setRecap('c1', 'You asked first.');
  await chat('c1', root, 'First?', { recap: 'Written by the window.' });
  assert.equal((await list())[0].chat.recap, 'You asked first.');
  await chatHistory.saveSession({ id: 'c1', workspaceRoot: root, messages: [{ role: 'user', content: 'First?' }, { role: 'assistant', content: 'Done.' }, { role: 'user', content: 'Second?' }] });
  const [room] = await list();
  assert.deepEqual([room.chat.recap, room.chat.lastQuestion], ['', 'Second?']);
  assert.equal(await chatHistory.setRecap('gone', 'x'), false, 'a chat deleted meanwhile is not brought back');
});

test('a chat from before this version: the list opens no file, the second answer brings its last question and keeps it', async (t) => {
  const { folder, storage, chat, chatHistoryStore, userDataPath, list, details } = await setup(t);
  const root = await folder('attic');
  await storage.persistLastFolder(root);
  await chat('c1', root, 'What is up here?');
  // As an older version wrote it: no last question in the index.
  await chatHistoryStore.patchSession('c1', { lastQuestion: undefined });
  const reads = [];
  const { readFile } = fs;
  t.mock.method(fs, 'readFile', (file, ...rest) => { reads.push(String(file)); return readFile(file, ...rest); });
  const opened = () => reads.filter((file) => file.startsWith(userDataPath) && path.basename(file).includes('c1')).length;

  const [room] = await list();
  assert.deepEqual([room.pending, room.chat.lastQuestion, room.chat.title], [true, '', 'About c1']);
  assert.equal(opened(), 0);
  const answer = await details();
  assert.deepEqual([answer.rooms[0].pending, answer.rooms[0].chat.lastQuestion], [false, 'What is up here?']);
  const after = opened();
  await details();
  assert.equal(opened(), after, 'its file is read once');
});

test('a folder that has gone stays with what is known about it, and the open folder is always listed', async (t) => {
  const { folder, storage, chat, state, list, details } = await setup(t);
  const gone = await folder('gone');
  const open = await folder('open');
  await storage.persistLastFolder(gone);
  await chat('c1', gone, 'Still here?');
  await removeDir(gone);
  state.active = open;
  state.policy = { workspaceHosts: { [gone]: ['example.org'] } };
  const rooms = await list();
  assert.deepEqual(rooms.map(({ name, missing, open: here }) => [name, missing, here]), [['open', false, true], ['gone', true, false]]);
  assert.equal(roomOf(rooms, gone).chat.lastQuestion, 'Still here?');
  assert.deepEqual((await details()).own[gone], [{ kind: 'host', name: 'example.org' }]);
});

test('the strip above the files asks for the open folder alone, and main says which one that is (#1690)', async (t) => {
  const { folder, storage, write, state, details, openKit } = await setup(t);
  assert.deepEqual(await openKit(), { ok: true, root: null, own: [], offEverywhere: [] });
  const open = await folder('open');
  const other = await folder('other');
  for (const root of [other, open]) await storage.persistLastFolder(root);
  await write(open, 'AGENTS.md', 'Be brief.');
  await write(other, '.agents/memory.md', '- Elsewhere.\n');
  state.active = open;
  const kit = await openKit();
  assert.deepEqual(kit, { ok: true, root: open, own: [{ kind: 'agents' }], offEverywhere: kit.offEverywhere });
  const all = await details();
  assert.deepEqual([kit.own, kit.offEverywhere], [all.own[open], all.offEverywhere], 'the same as in the list');
});

test('what a workspace has of its own comes from its files, the settings and the permissions, without a value', async (t) => {
  const { folder, storage, write, state, details } = await setup(t);
  const root = await folder('lab');
  const plain = await folder('plain');
  await storage.persistLastFolder(plain);
  await storage.persistLastFolder(root);
  await write(root, 'AGENTS.md', 'Be brief.');
  await write(root, '.agents/rules/naming.md', 'Use short names.');
  await write(root, '.agents/skills/lab-report/SKILL.md', '---\nname: lab-report\ndescription: Writes the report.\n---\nDo it.');
  await write(root, '.agents/skills/lab-setup/SKILL.md', '---\nname: lab-setup\ndescription: Sets the lab up.\n---\nDo it.');
  await write(root, '.agents/memory.md', '- The scale is in grams.\n- Tests run at night.\n');
  state.config = { presets: [{ id: 'p1', model: 'model-a' }] };
  state.prefs = {
    activeWorkspaceSkills: { [root]: ['lab-report'] },
    workspaceScopes: {
      [root]: {
        tools: { on: ['run_python'], off: ['web_search'] },
        mcpServers: { on: ['lab-db'], off: ['chat'] },
        mcpReadOnly: { 'lab-db': [], chat: [], desk: ['run_report'] },
        skills: { on: [], off: ['letters'] },
        settings: { defaultPresetId: 'p1', memoryWorkspaceEnabled: true, rulesWorkspaceEnabled: false, pythonInterpreterPath: './.venv/bin/python', webSearchProvider: 'perplexity' },
      },
    },
  };
  state.policy = {
    workspaceProgramAllowances: { [root]: [{ path: '/usr/bin/git' }] },
    workspaceReadFolders: { [root]: [{ path: '/data/samples', write: false }] },
    workspaceHosts: { [root]: ['lab.example'] },
    workspaceEnvironment: { [root]: [{ name: 'LAB_MODE', value: 'private-value' }] },
    workspaceModes: { [root]: 'ask-all' },
    unsandboxedWorkspaces: [root],
  };
  const { own } = await details();
  assert.deepEqual(own[plain], []);
  assert.equal(JSON.stringify(own).includes('private-value'), false);
  assert.deepEqual(own[root], [
    { kind: 'skill', name: 'lab-report' },
    { kind: 'skill', name: 'lab-setup', idle: true },
    { kind: 'rules', name: 'naming' },
    { kind: 'agents' },
    { kind: 'memory', count: 2 },
    { kind: 'skill', name: 'letters', off: true },
    { kind: 'mcp', name: 'lab-db', readOnly: true },
    { kind: 'mcp', name: 'chat', off: true },
    { kind: 'mcp', name: 'desk', readOnly: true },
    { kind: 'python', name: 'run_python' },
    { kind: 'web', name: 'web_search', off: true },
    { kind: 'rules', off: true },
    { kind: 'python', value: './.venv/bin/python' },
    { kind: 'web', value: 'perplexity' },
    { kind: 'model', name: 'model-a' },
    { kind: 'program', name: 'git' },
    { kind: 'folder', name: 'samples' },
    { kind: 'host', name: 'lab.example' },
    { kind: 'env', name: 'LAB_MODE' },
    { kind: 'mode', value: 'ask-all' },
    { kind: 'sandbox', off: true },
  ]);
});

test('a folder that does not answer costs its own files only, a source that fails its own things', async () => {
  const { createWorkspaceOwnService } = require('../src/main/services/workspace-own-service');
  const service = createWorkspaceOwnService({
    uiPrefsStore: { readUIPrefs: async () => { throw new Error('unreadable'); } },
    toolPolicyStore: { read: async () => ({ workspaceHosts: { '/away': ['a.example'], '/here': ['b.example'] } }) },
    llmConfigStore: { readLLMConfig: async () => ({}) },
    memory: { load: async () => [] },
    rules: { load: async () => { throw new Error('denied'); } },
    projectInstructions: { load: async () => [{ text: 'x' }] },
    skills: { namesInFolder: (root) => (root === '/away' ? new Promise(() => {}) : Promise.resolve(['s'])) },
    path: path.posix,
    filesTimeoutMs: 20,
    log: { warn() {} },
  });
  assert.deepEqual(await service.describe([{ root: '/away', missing: false }, { root: '/here', missing: false }]), {
    '/away': [{ kind: 'host', name: 'a.example' }],
    '/here': [{ kind: 'skill', name: 's' }, { kind: 'agents' }, { kind: 'host', name: 'b.example' }],
  });
});

test('the kinds that are off in every workspace, from the base kit', async () => {
  const { createWorkspaceOwnService } = require('../src/main/services/workspace-own-service');
  const off = (prefs) => createWorkspaceOwnService({ uiPrefsStore: { readUIPrefs: prefs }, log: { warn() {} } }).offEverywhere();
  assert.deepEqual(await off(async () => ({ shellExecutionEnabled: true, disabledTools: ['web_search'] })), []);
  assert.deepEqual(await off(async () => ({ rulesWorkspaceEnabled: false, disabledTools: ['web_search', 'fetch_url'] })), ['rules', 'shell', 'web']);
  assert.deepEqual(await off(async () => { throw new Error('unreadable'); }), []);
});

test('the folder history remembers when a folder was opened, and forgets it with the folder', async (t) => {
  const { folder, storage, userDataPath } = await setup(t);
  const a = await folder('a');
  const b = await folder('b');
  const file = path.join(userDataPath, 'folder-history.json');
  // As an older version left it.
  await fs.writeFile(file, JSON.stringify({ paths: [a] }), 'utf8');
  assert.deepEqual(await storage.getFolderHistoryEntries(), [{ path: a, missing: false }]);
  await storage.persistLastFolder(b);
  const [first, second] = await storage.getFolderHistoryEntries();
  assert.equal(first.path, b);
  assert.ok(Date.parse(first.openedAt) > 0);
  assert.equal('openedAt' in second, false);
  await storage.removeFolderFromHistory(b);
  assert.deepEqual(JSON.parse(await fs.readFile(file, 'utf8')), { paths: [a] });
});
