// Arriving in a workspace (#1585): when the welcome comes by itself, what it
// sees in a real folder, and that nothing is taken over but what the user
// ticked — a folder outside only behind the system's confirmation.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const { createWorkspaceArrival } = require('../src/main/services/workspace-arrival');
const { openWorkspaceKit } = require('../src/shared/contracts/workspace-kit');
const { normalizeUiPrefs } = require('../src/shared/contracts/settings');
const { removeTempDir } = require('./helpers/temp-dir');

async function setup(t, { decline = false, place = 'proposal', newly = true, skills = [], servers = [] } = {}) {
  const home = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'snotra-arrival-')));
  t.after(() => removeTempDir(home));
  const root = path.join(home, ...place.split('/'));
  await fs.mkdir(root, { recursive: true });
  let prefs = {};
  let policy = { workspaceReadFolders: {}, globalReadFolders: [], workspaceModes: {}, unsandboxedWorkspaces: [] };
  let list = 'none';
  let chats = 0;
  const asked = [];
  const scopes = [];
  const service = createWorkspaceArrival({
    files: { read: async () => ({ state: list }) },
    toolPolicyStore: {
      read: async () => policy,
      addReadFolders: async (folders, { root: of, confirmation }) => {
        assert.ok(confirmation, 'a grant needs its receipt');
        policy = { ...policy, workspaceReadFolders: { [of]: folders } };
        return { ok: true };
      },
    },
    uiPrefsStore: { readUIPrefs: async () => prefs, updateUIPrefs: async (updater) => { prefs = await updater(prefs); return prefs; } },
    countChats: async () => chats,
    isNewlyOpened: () => newly,
    listPaths: async (dir) => ({
      entries: (await fs.readdir(dir, { withFileTypes: true })).map((entry) => ({ path: entry.name, kind: entry.isDirectory() ? 'directory' : 'file' })),
    }),
    describeConfiguration: async () => ({
      tools: [{ name: 'shell_execute', on: true }, { name: 'web_search', on: false }],
      skills: skills.map((name) => ({ name, source: 'user-agents', state: scopes.some((s) => s.names.includes(name)) ? 'on' : 'off' })),
      mcpServers: servers,
    }),
    setWorkspaceScope: async (request) => { scopes.push(request); return { ok: true }; },
    folderAllowed: async ({ path: target }) => !target.includes('secret'),
    confirmLoosening: async (action, subject, prompt) => { asked.push({ action, prompt }); return decline ? null : {}; },
    canStoreLoosening: async () => true,
    afterPolicyChange: (notify) => notify(),
    askAlways: async () => { policy = { ...policy, workspaceModes: { [root]: 'ask-all' } }; return { ok: true }; },
    getActiveWorkspaceRoot: () => root,
    fs,
    path,
    homeDir: home,
    getLocale: () => 'en',
  });
  return {
    home, root, service, asked, scopes,
    prefs: () => prefs, policy: () => policy,
    set: (patch) => {
      if (patch.prefs) prefs = patch.prefs;
      if (patch.policy) policy = { ...policy, ...patch.policy };
      if (patch.list) list = patch.list;
      if (patch.chats !== undefined) chats = patch.chats;
    },
  };
}

const due = async (service) => (await service.review({ onlyDue: true })).due;

test('the welcome comes once, for a folder that is new', async (t) => {
  const { service, prefs, root } = await setup(t);
  assert.equal(await due(service), true);
  await service.noteShown(root);
  assert.equal(await due(service), false);
  assert.deepEqual(normalizeUiPrefs(prefs()).welcomedWorkspaces, [root], 'survives the preferences');
  assert.equal((await service.review({})).ok, true, 'the workspace page still gets it');
});

test('a folder with a list, a chat, a grant or an earlier visit is not welcomed', async (t) => {
  assert.equal(await due((await setup(t, { newly: false })).service), false);
  const listed = await setup(t);
  listed.set({ list: 'present' });
  assert.equal(await due(listed.service), false);
  const chatted = await setup(t);
  chatted.set({ chats: 1 });
  assert.equal(await due(chatted.service), false);
  const granted = await setup(t);
  granted.set({ policy: { workspaceHosts: { [granted.root]: ['example.com'] } } });
  assert.equal(await due(granted.service), false);
  const scoped = await setup(t);
  scoped.set({ prefs: { workspaceScopes: { [scoped.root]: {} } } });
  assert.equal(await due(scoped.service), false);
});

test('the switches taken over from the last workspace are no visit: the folder is still welcomed (#1696)', async (t) => {
  const s = await setup(t);
  const before = { workspaceScopes: { '/last': { tools: { on: [], off: ['web_search'] } } }, workspaceKit: { version: 1, known: ['/last'], last: '/last' } };
  s.set({ prefs: openWorkspaceKit(before, s.root) });
  assert.deepEqual(s.prefs().workspaceScopes[s.root].tools.off, ['web_search']);
  assert.equal(await due(s.service), true);
  const own = s.prefs();
  s.set({ prefs: { ...own, workspaceScopes: { ...own.workspaceScopes, [s.root]: { tools: { on: ['shell_execute'], off: ['web_search'] } } } } });
  assert.equal(await due(s.service), false, 'switched something here since');
});

test('AGENTS.md suggests only folders that are there, outside, and may be kept', async (t) => {
  const { home, root, service } = await setup(t, { place: 'work/proposal' });
  for (const dir of ['Templates', 'work/shared', 'secret', 'work/proposal/inside']) await fs.mkdir(path.join(home, dir), { recursive: true });
  await fs.writeFile(path.join(root, 'AGENTS.md'), [
    'Use `~/Templates` and ../shared, but not `../missing`, `~/secret`, `./inside`, `../proposal/inside`.',
    'The parent `../` and home `~/` are too wide, `/etc` is none of its business.',
  ].join('\n'));
  const { suggestions, there } = await service.review({});
  assert.deepEqual(suggestions.map((entry) => entry.name), [path.join(home, 'Templates'), path.join(home, 'work/shared')]);
  assert.equal(there.agents, true);
  assert.equal(there.commands, true);
  assert.equal(there.web, false);
});

test('a synced SharePoint library is shared; a personal OneDrive is not', async (t) => {
  const mac = await setup(t, { place: 'Library/CloudStorage/OneDrive-SharedLibraries-Contoso/Bids/2027' });
  assert.deepEqual((await mac.service.review({})).suggestions.map((entry) => entry.id), ['mode:ask-all']);
  const own = await setup(t, { place: 'Library/CloudStorage/OneDrive-Contoso/Bids' });
  assert.deepEqual((await own.service.review({})).suggestions, []);
  const windows = await setup(t, { place: 'Contoso/Bids - Documents/2027' });
  assert.deepEqual((await windows.service.review({})).suggestions, []);
  await fs.mkdir(path.join(windows.home, 'OneDrive - Contoso'));
  assert.deepEqual((await windows.service.review({})).suggestions.map((entry) => entry.id), ['mode:ask-all']);
});

test('only what was ticked is taken over; a folder behind the system dialog', async (t) => {
  const { home, root, service, asked, scopes, policy } = await setup(t, {
    skills: ['docx'], servers: [{ id: 'g1', label: 'GitLab', available: false }],
  });
  await fs.writeFile(path.join(root, 'a.docx'), '');
  await fs.writeFile(path.join(root, '.gitlab-ci.yml'), '');
  await fs.mkdir(path.join(home, 'Templates'));
  await fs.writeFile(path.join(root, 'AGENTS.md'), 'See ~/Templates');
  const folder = `folder:${path.join(home, 'Templates')}`;
  assert.deepEqual((await service.review({})).suggestions.map((entry) => entry.id), ['mcp:g1', 'skill:docx', folder]);
  assert.equal(scopes.length + asked.length, 0, 'looking takes nothing over');

  const first = await service.accept(() => {}, { root, ids: ['skill:docx'] });
  assert.deepEqual(first.taken, ['skill:docx']);
  assert.deepEqual(scopes, [{ root, kind: 'skills', names: ['docx'], scope: 'here' }]);
  assert.equal(asked.length, 0);

  const second = await service.accept(() => {}, { root, ids: [folder, 'mcp:g1'] });
  assert.equal(second.ok, true);
  assert.equal(asked.length, 1);
  assert.match(asked[0].prompt.detail, /Templates/);
  assert.deepEqual(policy().workspaceReadFolders[root], [{ path: path.join(home, 'Templates') }]);
  assert.deepEqual(scopes[1].names, ['g1']);
});

test('a cancelled system dialog takes over nothing, a made-up id is refused', async (t) => {
  const { home, root, service, scopes, policy } = await setup(t, { decline: true, skills: ['docx'] });
  await fs.writeFile(path.join(root, 'a.docx'), '');
  await fs.mkdir(path.join(home, 'Templates'));
  await fs.writeFile(path.join(root, 'AGENTS.md'), 'See ~/Templates');
  const cancelled = await service.accept(() => {}, { root, ids: ['skill:docx', `folder:${path.join(home, 'Templates')}`] });
  assert.equal(cancelled.ok, false);
  assert.equal(scopes.length, 0);
  assert.deepEqual(policy().workspaceReadFolders, {});
  for (const ids of [['folder:/etc'], ['skill:other'], [], 'skill:docx']) {
    assert.equal((await service.accept(() => {}, { root, ids })).ok, false);
  }
  assert.equal((await service.accept(() => {}, { root: home, ids: ['skill:docx'] })).ok, false, 'only the open folder');
});
