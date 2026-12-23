// The workspace page (#1579) on the real markup: opened from the list of workspaces,
// shown in its dialog (#1640), built from today's settings only. Main is faked — every source
// the page reads answers from memory; what main decides is tested where each
// source lives.
//
// Nodes are compared as booleans: a failing `assert.equal` on a happy-dom node
// formats the whole DOM graph and hangs.

const test = require('node:test');
const assert = require('node:assert/strict');
const { importRenderer, setupRendererDom, flush } = require('./helpers/dom.js');

const ROOT = '/Users/u/customer-portal';
const OTHER = '/Users/u/proposal-utilities';
const GLAB = '/opt/homebrew/bin/glab';
const GIT = '/usr/bin/git';

function sources(patch = {}) {
  return {
    config: {
      workspaceOpen: true,
      skills: [
        { name: 'mr-review', state: 'on', source: 'workspace-agents', description: 'Reviews merge requests', chatOnly: false },
        { name: 'meeting-protocol', state: 'off', source: 'user-snotra', description: 'Writes minutes', chatOnly: false },
      ],
      tools: [
        { name: 'read_file', group: 'read', on: true, reason: null, setup: null },
        { name: 'read_chats', group: 'read', on: false, reason: 'switchedOff', setup: null, otherWorkspaces: true },
        { name: 'write_file', group: 'write', on: true, reason: null, setup: null },
        { name: 'shell_execute', group: 'exec', on: true, reason: null, setup: null },
        { name: 'web_search', group: 'web', on: false, reason: 'notConfigured', setup: 'webSearch' },
        { name: 'generate_image', group: 'image', on: false, reason: 'switchedOff', setup: null },
        { name: 'gitlab_issue', group: 'mcp', mcpServer: 'GitLab', on: true, reason: null, setup: null },
      ],
    },
    catalog: {
      servers: [
        { id: 'gitlab', label: 'GitLab', enabled: true },
        { id: 'atlassian', label: 'Atlassian', enabled: true },
      ],
      connections: [
        { serverId: 'gitlab', state: 'ready', toolCount: 14 },
        { serverId: 'atlassian', state: 'failed', error: 'refused' },
      ],
    },
    python: { available: true, found: true, enabled: true, command: 'python3', version: 'Python 3.12.4' },
    overview: {
      homeDir: '/Users/u',
      sandbox: { isolated: true, status: 'isolated' },
      platformCapabilities: { executionSandbox: true },
      activeRoot: ROOT,
      global: {
        programs: [{ path: GIT, domains: ['github.com'], writePaths: [], trustd: false }],
        hosts: ['registry.npmjs.org'],
        readFolders: [],
      },
      workspaces: [
        {
          root: ROOT,
          open: true,
          sandboxOff: false,
          programs: [{ path: GLAB, domains: ['gitlab.example.com'], writePaths: [], trustd: true, credentials: [{ name: 'GITLAB_TOKEN', id: 'abcdefgh' }] }],
          hosts: ['gitlab.example.com'],
          readFolders: [{ path: '/Users/u/Templates/Styleguide' }, { path: '/Users/u/Exports/customer-portal', write: true }],
        },
      ],
    },
    permissions: { workspaceMode: 'smart' },
    knowledge: {
      rules: [
        { level: 'workspace', enabled: true, available: true, files: [{ name: 'frontend', description: 'Frontend conventions', on: true }] },
        { level: 'user', enabled: true, available: true, files: [{ name: 'writing', description: 'How I write', on: false }] },
      ],
      agents: { enabled: true, files: [{ source: 'workspace-agents', path: 'AGENTS.md', inFolder: true }] },
    },
    memory: {
      available: true,
      scopes: [
        { scope: 'workspace', path: '/x/.agents/memory.md', enabled: true, entries: [{}, {}] },
        { scope: 'user', path: '~/.snotra/memory.md', enabled: true, entries: [] },
      ],
    },
    releases: { available: true, paired: false, released: [] },
    files: { [GLAB]: 'missing', [GIT]: 'executable' },
    ...patch,
  };
}

async function setup(t, {
  data = sources(), locale = 'en', withPage = true, setScope = null, setSetting = null, setEnvironment = null,
  extra = {}, allowanceDialog = null, openSetupList = null,
} = {}) {
  const dom = setupRendererDom();
  t.after(dom.cleanup);
  // Released, not only closed (#1654): `window.close()` keeps every window of
  // this file in memory, and fifty of them ran the macOS runner out of heap.
  t.after(() => dom.window.happyDOM.close());
  const { setLocale } = await importRenderer('i18n.js');
  setLocale(locale, { force: true });
  const { initFileTree } = await importRenderer('components', 'FileTree.js');
  const { createWorkspacePage } = await importRenderer('components', 'WorkspacePage.js');
  const { initWorkspaceDialog } = await importRenderer('components', 'WorkspaceDialog.js');
  const { appStore } = await importRenderer('state', 'store.js');
  appStore.rootPath = null;
  appStore.activeTreeItem = null;
  appStore.showHiddenFiles = false;

  const calls = [];
  const settings = [];
  const listeners = { permissions: new Set(), skills: new Set(), releases: new Set() };
  const subscribe = (set) => (fn) => { set.add(fn); return () => set.delete(fn); };
  let current = data;
  const api = {
    activateFolder: async () => ({ ok: true }),
    openFolder: async () => null,
    getFolderHistory: async () => ({ paths: [ROOT, OTHER] }),
    listWorkspaces: async () => ({
      ok: true,
      rooms: [ROOT, OTHER].map((root) => ({ root, name: root.split('/').at(-1), missing: false, open: root === appStore.rootPath, at: 1, state: null, chat: null })),
    }),
    getWorkspaceDetails: async () => ({ ok: false }),
    removeFolderFromHistory: async () => ({ paths: [] }),
    readDirectory: async () => ({ entries: [{ name: 'README.md', path: `${appStore.rootPath}/README.md`, isDirectory: false, size: 5 }], hidden: 0 }),
    readFile: async () => ({ content: '# Hi', size: 4, modified: 0 }),
    onFsTreeChanged: () => () => {},
    onFsItemDeleted: () => {},
    getChatConfiguration: async (request) => { calls.push(['config', request]); return current.config; },
    getMcpCatalog: async () => current.catalog,
    getPythonState: async () => current.python,
    getSandboxOverview: async () => ({ ...current.overview, activeRoot: appStore.rootPath, workspaces: current.overview.workspaces.map((ws) => ({ ...ws, root: appStore.rootPath })) }),
    getToolPermissionState: async () => current.permissions,
    getKnowledgeState: async () => current.knowledge,
    getMemory: async () => current.memory,
    checkProgramFiles: async (paths) => { calls.push(['files', paths]); return { ok: true, files: current.files }; },
    onToolPermissionsChanged: subscribe(listeners.permissions),
    onSkillsChanged: subscribe(listeners.skills),
    remote: { getReleases: async () => current.releases, onReleasesChanged: subscribe(listeners.releases) },
    setWorkspaceScope: async (request) => {
      calls.push(['setScope', request]);
      return setScope ? setScope(request, { setData: (next) => { current = next; } }) : { ok: true, root: request.root };
    },
    // The workspace's own values (#1582).
    setWorkspaceSetting: async (request) => {
      calls.push(['setSetting', request]);
      return setSetting ? setSetting(request, { setData: (next) => { current = next; } }) : { ok: true, root: request.root, settings: null };
    },
    getLLMState: async () => current.llm || null,
    // The workspace's environment variables (#1560).
    setEnvironmentVariable: async (request) => {
      calls.push(['setEnv', request]);
      return setEnvironment ? setEnvironment(request, { setData: (next) => { current = next; } }) : { ok: true, root: request.root };
    },
    removeEnvironmentVariable: async (request) => {
      calls.push(['removeEnv', request]);
      return { ok: true };
    },
  };
  // The calls of the editing (#1583), each recorded under its own name.
  const record = (name, fn) => async (...args) => { calls.push([name, ...args]); return fn(...args); };
  for (const [name, fn] of Object.entries(extra)) {
    if (name === 'remote') {
      api.remote = { ...api.remote };
      for (const [inner, innerFn] of Object.entries(fn)) api.remote[inner] = record(inner, innerFn);
    } else {
      api[name] = record(name, fn);
    }
  }
  const page = withPage
    ? createWorkspacePage({
      api,
      getRoot: () => appStore.rootPath,
      getHomeDir: () => '/Users/u',
      openSettings: (request) => settings.push(request),
      allowanceDialog,
      openSetupList,
    })
    : null;
  const dialog = page ? initWorkspaceDialog({ page, getRoot: () => appStore.rootPath }) : null;
  let revealed = 0;
  const tree = initFileTree({
    api,
    appStore,
    workspaceDialog: dialog,
    onInputChanged() {},
    onWorkspaceChanged() {},
    onProjectOpened() {},
    sendChatMessage() {},
    activeProviderConfigured: () => true,
    revealContentPane: () => { revealed += 1; },
  });
  await flush();
  const { document } = dom;
  const settle = async () => {
    for (let i = 0; i < 6; i += 1) await flush();
  };
  return {
    dom,
    document,
    tree,
    dialog,
    appStore,
    calls,
    settings,
    listeners,
    setData(next) { current = next; },
    revealed: () => revealed,
    settle,
    pageEl: () => document.querySelector('#modal-workspace .ws-page'),
    shown: () => !document.getElementById('modal-workspace').classList.contains('hidden'),
    async openPage() {
      dialog.open();
      await settle();
    },
    /** Row `id`, as a user gets to it: only the open kind has its rows on the page (#1681). */
    row(id) {
      const find = () => document.querySelector(`.ws-row[data-row="${id}"]`);
      if (!find()) this.openKind(kindOfRow(id));
      return find();
    },
    cell: (id) => document.querySelector(`.ws-cell[data-kind="${id}"]`),
    /** Opens a kind by its compartment and returns it; one that is open stays as it is. */
    openKind(id) {
      const find = () => document.querySelector(`.ws-kind[data-kind="${id}"]`);
      if (!find()) document.querySelector(`.ws-cell__open[data-kind="${id}"]`)?.click();
      return find();
    },
    async openFolder(root = ROOT) {
      await tree.openProject(root);
      await settle();
    },
    /** Opens the list of workspaces; the button for the page, or null. */
    async openList() {
      document.getElementById('btn-workspace').click();
      await settle();
      return document.querySelector('#rooms-preview [data-action="workspace-page"]');
    },
  };
}

/** The kind a row belongs to, by its id. */
function kindOfRow(id) {
  if (/^(folder$|tools:|read-|folder-)/.test(id) && id !== 'read-chats') return 'files';
  if (/^(python$|program-|host-|env-|tool:(shell_execute|run_python)$)/.test(id)) return 'shell';
  if (/^tool:(web_search|fetch_url)$/.test(id)) return 'web';
  if (/^tool:(generate_image|view_image)$/.test(id)) return 'image';
  if (id === 'read-chats' || id === 'tool:search_chats') return 'chats';
  if (/^(rules:|rule:(workspace|user):)/.test(id)) return 'rules';
  if (/^(mcp|skill|memory|agents)/.test(id)) return /^(mcp|skill|memory|agents)/.exec(id)[1];
  return 'settings';
}

const text = (node) => (node?.textContent || '').replace(/\s+/g, ' ').trim();

test('the list of workspaces offers the page of the open one (#1680)', async (t) => {
  const s = await setup(t);
  assert.equal(Boolean(await s.openList()), false, 'no folder, no page');
  s.document.getElementById('rooms-close').click();
  await s.openFolder();
  const entry = await s.openList();
  assert.equal(entry.textContent, 'Workspace page');
  entry.click();
  await s.settle();
  assert.equal(s.shown(), true, 'the dialog is open');
  assert.equal(Boolean(s.pageEl()), true, 'the page is in the dialog (#1640)');
  assert.equal(Boolean(s.document.querySelector('#preview-body .ws-page')), false, 'not in the content pane');
  assert.equal(s.revealed(), 0, 'the content pane is left as it was');
  assert.equal(s.document.getElementById('modal-workspaces').classList.contains('hidden'), true, 'the list closed');
  const heading = s.document.querySelector('#modal-workspace-head .ws-page__name');
  assert.equal(Boolean(heading), true, 'the head stands in the dialog header, out of the scroll area');
  assert.equal(s.document.activeElement === heading, true, 'reading starts at the heading');
  const box = s.document.querySelector('#modal-workspace .ws-dialog');
  assert.equal(box.getAttribute('role'), 'dialog');
  assert.equal(box.getAttribute('aria-modal'), 'true');
  assert.equal(box.getAttribute('aria-label'), 'Workspace page of customer-portal');
  assert.equal(s.pageEl().hasAttribute('role'), false, 'the dialog carries the name, the page is no region of its own');

  s.document.getElementById('modal-workspace-close').click();
  await s.settle();
  assert.equal(s.shown(), false);
  assert.equal(Boolean(s.pageEl()), false, 'closed, the page is taken down');
  assert.equal(s.document.activeElement === s.document.getElementById('btn-workspace'), true, 'the keyboard is back on the folder button, the list is gone');
});

test('without a page the list has no button for it, as in a build that has none', async (t) => {
  const s = await setup(t, { withPage: false });
  await s.openFolder();
  assert.equal(Boolean(await s.openList()), false);
  assert.equal(s.dialog, null);
});

test('the head names the folder and its path, and Escape hands the keyboard back to the folder button', async (t) => {
  const s = await setup(t);
  await s.openFolder();
  (await s.openList()).click();
  await s.settle();
  assert.equal(text(s.document.querySelector('.ws-page__name')), 'customer-portal');
  assert.equal(text(s.document.querySelector('.ws-page__path')), '~/customer-portal');
  s.document.activeElement.dispatchEvent(new s.dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  await s.settle();
  assert.equal(s.shown(), false);
  assert.equal(s.document.activeElement === s.document.getElementById('btn-workspace'), true);
});

test('the composer does not carry the workspace (#1670)', async (t) => {
  const s = await setup(t);
  await s.openFolder();
  assert.equal(text(s.document.getElementById('chat-input-row')).includes('customer-portal'), false);
});

test('what is missing comes first: a program that is not installed and a server that cannot be reached', async (t) => {
  const s = await setup(t);
  await s.openFolder();
  await s.openPage();
  const gaps = [...s.document.querySelectorAll('.ws-gap')].map((gap) => text(gap.querySelector('strong')));
  assert.deepEqual(gaps, ['glab is not installed on this computer.', 'The MCP server Atlassian could not be reached.'], 'in the order of the kinds');
  assert.deepEqual(s.calls.find((call) => call[0] === 'files')[1], [GLAB, GIT], 'main is asked about the allowances\' programs');
  assert.deepEqual(s.calls.find((call) => call[0] === 'config')[1], { invokedSkills: [], scope: 'workspace' }, 'the settings, not the chat');
  const actions = [...s.document.querySelectorAll('.ws-gap .ws-gap__action')];
  actions[1].click();
  assert.deepEqual(s.settings.at(-1), { panel: 'tools', target: 'heading-mcp-servers' });

  assert.equal(actions.length, 2);
  assert.equal(actions[0].textContent, 'Show', 'a program of this workspace is changed on its row (#1583)');
  assert.equal(actions[0].getAttribute('aria-label'), 'Show glab on this page');

  s.setData(sources({ files: { [GLAB]: 'executable', [GIT]: 'executable' }, catalog: { servers: [], connections: [] } }));
  for (const fn of s.listeners.permissions) fn({});
  await s.settle();
  assert.equal(s.document.querySelectorAll('.ws-gap').length, 0);
  assert.equal(text(s.document.querySelector('.ws-gaps__none')), 'Nothing is missing here.');
  assert.equal(text(s.row('program-here:/opt/homebrew/bin/glab').querySelector('.ws-state')), 'ready');
});

test('the page is one view of kinds in two columns and a row of settings, and says what is different here (#1681)', async (t) => {
  const s = await setup(t);
  await s.openFolder();
  await s.openPage();
  const nav = s.document.querySelector('nav.ws-kinds');
  assert.equal(nav.getAttribute('aria-label'), 'What Snotra can use here');
  const column = (id) => nav.querySelector(`.ws-column[data-column="${id}"]`);
  assert.equal(text(column('always').querySelector('h3')), 'Always there Snotra reads it with every message');
  assert.equal(text(column('demand').querySelector('h3')), 'On demand Snotra fetches it when it fits');
  const names = (node) => [...node.querySelectorAll('.ws-cell__name')].map(text);
  assert.deepEqual(names(column('always')), ['Facts', 'Rules', 'Procedures', 'AGENTS.md']);
  assert.deepEqual(names(column('demand')), ['Files', 'Commands', 'Web', 'MCP servers', 'Images', 'Earlier chats']);
  assert.equal(text(nav.querySelector('.ws-cell--settings .ws-cell__name')), 'Settings');
  assert.equal(s.document.querySelectorAll('.ws-row').length, 0, 'no row before a kind is open');

  const says = (id) => text(s.cell(id).querySelector('.ws-cell__says'));
  assert.equal(says('memory'), 'Only here: 2 facts');
  assert.equal(says('rules'), 'Only here: frontend');
  assert.equal(says('skill'), 'Only here: mr-review');
  assert.equal(says('agents'), 'Only here: from this folder');
  assert.equal(says('files'), 'Only here: 2 folders outside');
  assert.equal(says('shell'), 'Only here: 1 program, 1 host glab: not installed');
  assert.equal(says('web'), 'Off, as everywhere Search the web: key missing');
  assert.equal(says('mcp'), '1 as everywhere Atlassian: error');
  assert.equal(says('image'), 'Off, as everywhere');
  assert.deepEqual([...s.document.querySelectorAll('.ws-cell[data-differs]')].map((cell) => cell.dataset.kind),
    ['memory', 'rules', 'skill', 'agents', 'files', 'shell'], 'marked is what differs, nothing else');
  assert.deepEqual([...s.cell('settings').querySelectorAll('.ws-setting')].map(text), ['Mode Smart', 'Sandbox on']);
  const marks = (id) => [...s.cell(id).querySelectorAll('.ws-mark')].map(text);
  assert.deepEqual([marks('files'), marks('shell'), marks('web')], [[], ['asks first'], ['asks first', 'goes online']]);

  // What is off is named, and each name leads to its row.
  const off = [...s.cell('skill').querySelectorAll('.ws-off__name')];
  assert.deepEqual(off.map(text), ['meeting-protocol']);
  off[0].click();
  await s.settle();
  assert.equal(Boolean(s.document.querySelector('.ws-kind[data-kind="skill"]')), true);
  assert.equal(s.row('skill:meeting-protocol').contains(s.document.activeElement), true, 'the keyboard is on the row');
});

test('a kind opens beside the view: its rows carry state, scope and the way to the setting; the way back returns the keyboard (#1681)', async (t) => {
  const s = await setup(t);
  await s.openFolder();
  await s.openPage();
  const shell = s.openKind('shell');
  assert.equal(shell.getAttribute('aria-labelledby'), 'ws-kind-heading');
  const heading = s.document.getElementById('ws-kind-heading');
  assert.equal(text(heading), 'Commands');
  assert.equal(s.document.activeElement === heading, true, 'reading goes on at the kind');
  assert.equal(s.cell('shell').querySelector('.ws-cell__open').getAttribute('aria-current'), 'true');
  assert.equal(s.document.querySelectorAll('.ws-cell__open[aria-current]').length, 1);
  assert.deepEqual([...shell.querySelectorAll('h4')].map(text), ['Built in', 'Programs with more room', 'Hosts commands may reach', 'Environment variables']);
  const glab = s.row(`program-here:${GLAB}`);
  assert.equal(text(glab.querySelector('.ws-scope')), 'Only here');
  assert.equal(text(glab.querySelector('.ws-state')), 'not installed');
  assert.equal(text(glab.querySelector('.ws-row__desc')), 'Network: gitlab.example.com · 1 secret');
  assert.equal(text(s.row(`program-everywhere:${GIT}`).querySelector('.ws-scope')), 'As everywhere');
  assert.equal(text(s.row('python').querySelector('.ws-state')), 'ready');
  assert.equal(text(s.row('host-here:gitlab.example.com').querySelector('.ws-scope')), 'Only here');
  assert.equal(text(s.row('host-everywhere:registry.npmjs.org').querySelector('.ws-scope')), 'As everywhere');

  // Another compartment opens its kind in place of this one.
  const web = s.row('tool:web_search');
  assert.equal(s.document.querySelectorAll('.ws-kind').length, 1);
  assert.equal(text(web.querySelector('.ws-state')), 'key missing');
  assert.equal(text(web.querySelector('.ws-row__name')), 'Search the web');
  assert.equal(text(web.querySelector('.ws-row__desc')), 'web_search');
  web.querySelector('.ws-row__open').click();
  assert.deepEqual(s.settings.at(-1), { panel: 'tools', target: 'heading-web-search' });
  assert.equal(web.querySelector('.ws-row__open').getAttribute('aria-label'), 'Search the web: change in Settings › Setup');
  assert.equal(text(s.row('tool:generate_image').querySelector('.ws-state')), 'off');
  assert.equal(text(s.row('mcp:gitlab').querySelector('.ws-row__desc')), '14 tools');
  assert.equal(text(s.row('read-chats').querySelector('.ws-state')), 'off');
  assert.equal(text(s.row('skill:mr-review').querySelector('.ws-scope')), 'Only here', 'a folder skill belongs here');
  assert.equal(text(s.row('skill:meeting-protocol').querySelector('.ws-state')), 'off');
  assert.equal(text(s.row('rule:workspace:frontend').querySelector('.ws-scope')), 'Only here');
  assert.equal(text(s.row('rule:user:writing').querySelector('.ws-scope')), 'As everywhere');
  assert.equal(text(s.row('memory:workspace').querySelector('.ws-row__desc')), '2 entries');
  s.row('memory:workspace').querySelector('.ws-row__open').click();
  assert.deepEqual(s.settings.at(-1), { panel: 'memory', target: 'knowledge-section-facts' });
  assert.equal(text(s.row('folder').querySelector('.ws-row__name')), '~/customer-portal');
  assert.equal(text(s.row('read-here:/Users/u/Exports/customer-portal').querySelector('.ws-state')), 'read and write');
  assert.equal(text(s.row('mode').querySelector('.ws-state')), 'Smart');
  assert.equal(text(s.row('sandbox').querySelector('.ws-state')), 'on');
  assert.equal(Boolean(s.row('phone')), false, 'phone access stays hidden while no phone is paired (#1216)');

  // What is open survives a redraw, and the way back lands on its compartment.
  for (const fn of s.listeners.skills) fn({});
  await s.settle();
  assert.equal(Boolean(s.document.querySelector('.ws-kind[data-kind="settings"]')), true);
  const back = s.document.querySelector('.ws-kind__back');
  assert.equal(text(back), 'All kinds');
  back.click();
  assert.equal(Boolean(s.document.querySelector('.ws-kind')), false);
  assert.equal(s.document.activeElement === s.cell('settings').querySelector('.ws-cell__open'), true);
});

test('the arrow keys walk the compartments as they lie there (#1681)', async (t) => {
  const s = await setup(t);
  await s.openFolder();
  await s.openPage();
  const at = () => s.document.activeElement?.dataset.kind;
  s.cell('memory').querySelector('.ws-cell__open').focus();
  const press = (name) => { key(s, s.document.activeElement, name); return at(); };
  assert.equal(press('ArrowDown'), 'rules');
  assert.equal(press('ArrowUp'), 'memory');
  assert.equal(press('ArrowUp'), 'memory', 'the first one stays');
  assert.equal(press('ArrowRight'), 'files');
  assert.equal(press('ArrowRight'), 'files', 'there is no third column');
  for (const kind of ['shell', 'web', 'mcp', 'image', 'chats', 'settings']) assert.equal(press('ArrowDown'), kind);
  assert.equal(press('ArrowUp'), 'agents');
  assert.equal(press('ArrowRight'), 'chats', 'last to last');
  assert.equal(Boolean(s.document.querySelector('.ws-kind')), false, 'walking opens nothing');
});

test('a long list is divided by where its rows stand, and a row keeps its place while the kind is open (#1681)', async (t) => {
  const skills = (patch = {}) => {
    const base = sources();
    return sources({
      config: {
        ...base.config,
        skills: Array.from({ length: 12 }, (_, i) => ({
          name: `skill-${i + 1}`, source: 'user-snotra', description: '', chatOnly: false,
          ...(i < 6 ? { state: 'on', scope: 'everywhere' } : { state: 'off', scope: 'off' }),
          ...(i === 3 ? { state: 'off', scope: 'offHere' } : {}),
          ...(patch[`skill-${i + 1}`] || {}),
        })),
      },
    });
  };
  const s = await setup(t, { data: skills() });
  await s.openFolder();
  await s.openPage();
  const kind = s.openKind('skill');
  const parts = () => [...s.document.querySelectorAll('.ws-kind .ws-group__part')].map(text);
  const rows = () => [...s.document.querySelectorAll('.ws-kind .ws-row')].map((row) => row.dataset.row.slice('skill:skill-'.length));
  assert.deepEqual(parts(), ['Different here', 'On, as everywhere', 'Off']);
  assert.deepEqual(rows(), ['4', '1', '2', '3', '5', '6', '7', '8', '9', '10', '11', '12']);
  const jumps = [...kind.querySelectorAll('.ws-jump')];
  assert.deepEqual(jumps.map(text), ['Different here1', 'On, as everywhere5', 'Off6']);
  jumps[2].click();
  assert.equal(text(s.document.activeElement), 'Off', 'the chip takes the keyboard to its part');

  s.setData(skills({ 'skill-9': { state: 'on', scope: 'here' } }));
  for (const fn of s.listeners.skills) fn({});
  await s.settle();
  assert.equal(text(s.row('skill:skill-9').querySelector('.ws-scope')), 'Only here');
  assert.deepEqual(rows().slice(0, 1), ['4'], 'it says so where it is');
  s.document.querySelector('.ws-kind__back').click();
  s.openKind('skill');
  assert.deepEqual(rows().slice(0, 2), ['9', '4'], 'opened anew, it stands with what is different');
});

test('a sandbox switched off reads "not isolated"; a paired phone shows its access; an empty list says so', async (t) => {
  const base = sources();
  const data = sources({
    overview: { ...base.overview, global: { programs: [], hosts: [], readFolders: [] }, workspaces: [{ ...base.overview.workspaces[0], sandboxOff: true, hosts: [], programs: [] }] },
    config: { ...base.config, tools: base.config.tools.filter((tool) => tool.name !== 'read_chats') },
    releases: { available: true, paired: true, released: [ROOT] },
  });
  const s = await setup(t, { data });
  await s.openFolder();
  await s.openPage();
  const sandbox = s.row('sandbox').querySelector('.ws-state');
  assert.equal(text(sandbox), 'off, not isolated');
  assert.equal(sandbox.classList.contains('ws-state--warning'), true);
  assert.equal(text(s.row('phone').querySelector('.ws-state')), 'on');
  const values = [...s.cell('settings').querySelectorAll('.ws-setting')];
  assert.deepEqual(values.map((node) => text(node.querySelector('.ws-setting__value'))), ['Smart', 'off, not isolated', 'on']);
  assert.deepEqual(values.map((node) => 'differs' in node.dataset), [false, true, true], 'both are set for this workspace');
  // Empty, the hosts still show where one is added (#1583).
  const hosts = s.openKind('shell').querySelector('.ws-group[data-group="hosts"]');
  assert.equal(text(hosts.querySelector('.ws-group__empty')), 'None. Commands here ask before they reach a host.');
  assert.equal(text(hosts.querySelector('.ws-group__add')), 'Add host…');
});

test('a source that fails is said in its kinds instead of looking empty', async (t) => {
  const s = await setup(t, { data: sources({ knowledge: null }) });
  await s.openFolder();
  await s.openPage();
  assert.equal(text(s.cell('rules').querySelector('.ws-cell__failed')), 'Part of this could not be read.');
  assert.equal(Boolean(s.cell('shell').querySelector('.ws-cell__failed')), false);
  assert.equal(text(s.openKind('agents').querySelector('.ws-kind__failed')), 'Part of this could not be read.');
});

test('the dialog leaves the file on show where it was (#1640)', async (t) => {
  const s = await setup(t);
  await s.openFolder();
  const row = s.document.querySelector('#tree-container .tree-item');
  row.click();
  await s.settle();
  assert.equal(s.document.getElementById('preview-filename').textContent, 'README.md');
  await s.openPage();
  assert.equal(s.shown(), true);
  assert.equal(s.document.getElementById('preview-filename').textContent, 'README.md', 'the file stays under the dialog');
  assert.equal(row.classList.contains('active'), true, 'and so does its row');
  s.document.getElementById('modal-workspace-done').click();
  await s.settle();
  assert.equal(s.shown(), false);
  assert.equal(s.document.getElementById('preview-filename').textContent, 'README.md');
});

test('switching folders while it is open shows the new folder; the language follows', async (t) => {
  const s = await setup(t);
  await s.openFolder();
  await s.openPage();
  await s.openFolder(OTHER);
  await s.settle();
  assert.equal(s.shown(), true, 'the dialog stays open');
  assert.equal(text(s.document.querySelector('.ws-page__name')), 'proposal-utilities');
  assert.equal(s.document.querySelector('#modal-workspace .ws-dialog').getAttribute('aria-label'), 'Workspace page of proposal-utilities');

  const { setLocale } = await importRenderer('i18n.js');
  setLocale('de', { force: true });
  await s.settle();
  assert.equal(s.document.querySelector('#modal-workspace .ws-dialog').getAttribute('aria-label'), 'Raumseite von proposal-utilities');
  assert.equal(s.document.getElementById('modal-workspace-close').getAttribute('aria-label'), 'Raumseite schließen');
  assert.equal(s.document.getElementById('modal-workspace-done').textContent, 'Schließen');
  assert.deepEqual([...s.document.querySelectorAll('.ws-cell__name')].map(text),
    ['Fakten', 'Regeln', 'Abläufe', 'AGENTS.md', 'Dateien', 'Befehle', 'Web', 'MCP-Server', 'Bilder', 'Frühere Chats', 'Einstellungen']);
  assert.equal(text(s.row('tools:read').querySelector('.ws-scope')), 'Wie überall');
  assert.equal(text(s.row('program-here:/opt/homebrew/bin/glab').querySelector('.ws-scope')), 'Nur hier');
});

test('the page stops listening once the dialog is closed, and reads afresh when it opens again', async (t) => {
  const s = await setup(t);
  await s.openFolder();
  await s.openPage();
  assert.equal(s.listeners.permissions.size, 1);
  s.document.getElementById('modal-workspace-backdrop').click();
  await s.settle();
  assert.equal(s.shown(), false, 'a click beside the dialog closes it');
  assert.equal(s.listeners.permissions.size, 0);
  assert.equal(s.listeners.skills.size, 0);
  assert.equal(s.listeners.releases.size, 0);
  // Refreshing a closed dialog does nothing — the settings call it on close.
  const before = s.calls.length;
  await s.dialog.refresh();
  await s.settle();
  assert.equal(s.calls.length, before);
  await s.openPage();
  assert.equal(s.listeners.permissions.size, 1);
  assert.equal(s.calls.length > before, true, 'opened again, it reads again');
});

test('Tab runs in a circle inside the dialog; Escape in a row menu closes the menu, not the dialog', async (t) => {
  const s = await openScopedPage(t);
  const box = s.document.querySelector('#modal-workspace .ws-dialog');
  const close = s.document.getElementById('modal-workspace-close');
  const done = s.document.getElementById('modal-workspace-done');
  done.focus();
  key(s, done, 'Tab');
  assert.equal(s.document.activeElement === close, true, 'from the last control back to the first');
  key(s, close, 'Tab', { shiftKey: true });
  assert.equal(s.document.activeElement === done, true, 'and the other way round');
  const heading = s.document.querySelector('.ws-page__name');
  heading.focus();
  key(s, heading, 'Tab', { shiftKey: true });
  assert.equal(box.contains(s.document.activeElement), true, 'Shift+Tab from the heading stays inside');

  const button = menuButtonOf(s, 'tool:web_search');
  button.click();
  await s.settle();
  const item = menuItemsOf(s, 'tool:web_search')[0];
  key(s, item, 'Escape');
  await s.settle();
  assert.equal(menuItemsOf(s, 'tool:web_search').length, 0, 'the menu closed');
  assert.equal(s.shown(), true, 'the dialog stays');
  assert.equal(s.document.activeElement === menuButtonOf(s, 'tool:web_search'), true);
});

test('the page scrolls itself and nothing around it (#1639)', async (t) => {
  const s = await openScopedPage(t);
  const page = s.pageEl();
  const intoView = [];
  const proto = s.dom.window.Element.prototype;
  const original = proto.scrollIntoView;
  proto.scrollIntoView = function scrollIntoView(...args) { intoView.push(this); return original?.apply(this, args); };
  t.after(() => { proto.scrollIntoView = original; });
  const focused = [];
  const focus = s.dom.window.HTMLElement.prototype.focus;
  s.dom.window.HTMLElement.prototype.focus = function spy(options) { focused.push([this, options]); return focus.call(this, options); };
  t.after(() => { s.dom.window.HTMLElement.prototype.focus = focus; });
  const scrolled = [];
  page.scrollTo = (options) => { scrolled.push(options); };

  // Everything below the page's top edge counts as out of sight here.
  page.getBoundingClientRect = () => ({ top: 0, bottom: 100, height: 100 });
  const box = s.dom.window.HTMLElement.prototype.getBoundingClientRect;
  s.dom.window.HTMLElement.prototype.getBoundingClientRect = () => ({ top: 400, bottom: 420, height: 20 });
  t.after(() => { s.dom.window.HTMLElement.prototype.getBoundingClientRect = box; });
  s.openKind('shell');
  s.document.querySelector('.ws-kind__back').click();
  menuButtonOf(s, 'tool:web_search').click();
  await s.settle();
  key(s, menuItemsOf(s, 'tool:web_search')[0], 'ArrowDown');
  key(s, menuItemsOf(s, 'tool:web_search')[0], 'Escape');
  await s.settle();

  assert.deepEqual(intoView, [], 'no scrollIntoView: it scrolls the window as well');
  assert.equal(focused.length > 0, true);
  assert.deepEqual(focused.filter(([, options]) => options?.preventScroll !== true).map(([node]) => node.className), [], 'every focus on the page leaves the scrolling to the page');
  assert.equal(scrolled.length >= 1, true, 'the page brings the opened kind into sight');
  assert.equal(['smooth', 'auto'].includes(scrolled[0].behavior), true);
});

test('rows follow the scopes main reports: Only here, Off here, and an MCP server left out of this workspace (#1581)', async (t) => {
  const base = sources();
  const data = sources({
    config: {
      ...base.config,
      skills: [
        { name: 'mr-review', state: 'on', source: 'workspace-agents', description: '', chatOnly: false, scope: 'here' },
        { name: 'meeting-protocol', state: 'on', source: 'user-snotra', description: '', chatOnly: false, scope: 'here' },
        { name: 'snotra-capabilities', state: 'off', source: 'system', description: '', chatOnly: false, scope: 'offHere' },
      ],
      tools: [
        { name: 'read_file', group: 'read', on: true, reason: null, setup: null, scope: 'everywhere' },
        { name: 'read_chats', group: 'read', on: true, reason: null, setup: null, otherWorkspaces: true, scope: 'here' },
        { name: 'write_file', group: 'write', on: true, reason: null, setup: null, scope: 'everywhere' },
        { name: 'web_search', group: 'web', on: false, reason: 'switchedOff', setup: null, scope: 'offHere' },
        { name: 'run_python', group: 'exec', on: true, reason: null, setup: null, scope: 'here', execution: 'python' },
      ],
      mcpServers: [
        { id: 'gitlab', label: 'GitLab', enabled: true, available: false, scope: 'offHere' },
        { id: 'atlassian', label: 'Atlassian', enabled: false, available: true, scope: 'here' },
      ],
    },
    // Python's global switch is off; this workspace switched it on for itself.
    python: { available: true, found: true, enabled: false, command: 'python3', version: 'Python 3.12.4' },
  });
  const s = await setup(t, { data });
  await s.openFolder();
  await s.openPage();

  const chip = (id) => s.row(id).querySelector('.ws-scope');
  assert.equal(text(chip('tool:web_search')), 'Off here');
  assert.equal(chip('tool:web_search').dataset.scope, 'offHere');
  assert.equal(chip('tool:web_search').title, 'On in every other workspace, switched off in this one');
  assert.equal(text(s.row('tool:web_search').querySelector('.ws-state')), 'off');
  assert.equal(text(chip('tools:read')), 'As everywhere');
  assert.equal(text(chip('tools:write')), 'As everywhere');
  assert.equal(text(chip('tool:run_python')), 'Only here');
  assert.equal(text(chip('python')), 'As everywhere', 'the interpreter is the one of every workspace');
  assert.equal(text(s.row('python').querySelector('.ws-state')), 'ready');

  assert.equal(text(chip('mcp:gitlab')), 'Off here');
  assert.equal(text(s.row('mcp:gitlab').querySelector('.ws-state')), 'off');
  assert.equal(text(s.row('mcp:gitlab').querySelector('.ws-row__desc')), 'Switched off in this workspace');
  assert.equal(text(chip('mcp:atlassian')), 'Only here');
  assert.equal(text(s.row('mcp:atlassian').querySelector('.ws-state')), 'error', 'available here, so its failed connection counts');

  assert.equal(text(chip('skill:meeting-protocol')), 'Only here');
  assert.equal(text(chip('skill:snotra-capabilities')), 'Off here');
  assert.equal(text(chip('skill:mr-review')), 'Only here');
  assert.equal(text(chip('read-chats')), 'Only here');
});

test('the German page says "Hier aus" for what this Arbeitsraum leaves out (#1581)', async (t) => {
  const base = sources();
  const data = sources({
    config: {
      ...base.config,
      tools: [{ name: 'web_search', group: 'web', on: false, reason: 'switchedOff', setup: null, scope: 'offHere' }],
    },
  });
  const s = await setup(t, { data, locale: 'de' });
  await s.openFolder();
  await s.openPage();
  assert.equal(text(s.row('tool:web_search').querySelector('.ws-scope')), 'Hier aus');
});

// ── The row menu (#1581): where a tool group, an MCP server or a skill applies ──

function scopedSources() {
  const base = sources();
  return sources({
    config: {
      ...base.config,
      skills: [
        { name: 'mr-review', state: 'on', source: 'workspace-agents', description: '', chatOnly: false, scope: 'here' },
        { name: 'meeting-protocol', state: 'on', source: 'user-snotra', description: '', chatOnly: false, scope: 'everywhere' },
        { name: 'snotra-capabilities', state: 'off', source: 'system', description: '', chatOnly: false, scope: 'offHere' },
        { name: 'broken', state: 'invalid', source: 'user-snotra', description: '', chatOnly: false, scope: 'off' },
      ],
      tools: [
        { name: 'read_file', group: 'read', on: true, reason: null, setup: null, scope: 'everywhere' },
        { name: 'read_chats', group: 'read', on: false, reason: 'switchedOff', setup: null, otherWorkspaces: true, scope: 'off' },
        { name: 'write_file', group: 'write', on: true, reason: null, setup: null, scope: 'here' },
        { name: 'shell_execute', group: 'exec', on: false, reason: 'switchedOff', setup: null, scope: 'off', execution: 'shell' },
        { name: 'run_python', group: 'exec', on: false, reason: 'switchedOff', setup: null, scope: 'off', execution: 'python' },
        { name: 'web_search', group: 'web', on: false, reason: 'switchedOff', setup: null, scope: 'offHere' },
        { name: 'generate_image', group: 'image', on: true, reason: null, setup: null, scope: 'everywhere' },
      ],
      mcpServers: [
        { id: 'gitlab', label: 'GitLab', enabled: true, available: true, scope: 'everywhere' },
        { id: 'atlassian', label: 'Atlassian', enabled: true, available: false, scope: 'offHere' },
      ],
    },
  });
}

async function openScopedPage(t, options = {}) {
  const s = await setup(t, { data: scopedSources(), ...options });
  await s.openFolder();
  await s.openPage();
  return s;
}

const menuButtonOf = (s, id) => s.row(id).querySelector('.ws-row__menu-btn');
const wordsOf = (item) => [...item.querySelectorAll('.ws-menu__label, .ws-menu__desc')].map((node) => node.textContent);
const menuItemsOf = (s, id) => [...s.row(id).querySelectorAll('.ws-menu [role^="menuitem"]')];
const key = (s, target, name, { shiftKey = false } = {}) => {
  target.dispatchEvent(new s.dom.window.KeyboardEvent('keydown', { key: name, shiftKey, bubbles: true, cancelable: true }));
};

/** The reading tools partly on: a group that offers both ways. */
function partlyOn() {
  const data = scopedSources();
  data.config.tools.push({ name: 'search_in_files', group: 'read', on: false, reason: 'switchedOff', setup: null, scope: 'off' });
  return data;
}

test('the row menu offers what changes each scope: Off here, On here only, As everywhere (#1581)', async (t) => {
  const s = await openScopedPage(t);
  const choices = (id) => {
    menuButtonOf(s, id).click();
    const out = menuItemsOf(s, id).map((item) => item.dataset.choice);
    menuButtonOf(s, id).click();
    return out;
  };
  assert.deepEqual(choices('tool:generate_image'), ['offHere'], 'on everywhere');
  assert.deepEqual(choices('tool:web_search'), ['inherit'], 'left out here');
  assert.deepEqual(choices('tool:shell_execute'), ['here'], 'off in the base kit');
  assert.deepEqual(choices('tools:write'), ['inherit', 'promote'], 'added here, and so it can go into the base kit (#1583)');
  assert.deepEqual(choices('tools:read'), ['offHere']);
  assert.deepEqual(choices('mcp:gitlab'), ['offHere']);
  assert.deepEqual(choices('mcp:atlassian'), ['inherit']);

  const button = menuButtonOf(s, 'tool:web_search');
  assert.equal(button.getAttribute('aria-haspopup'), 'menu');
  assert.equal(button.getAttribute('aria-label'), 'Where Search the web applies: Off here');
  button.click();
  const menu = s.row('tool:web_search').querySelector('.ws-menu');
  assert.equal(menu.getAttribute('role'), 'menu');
  assert.equal(menu.getAttribute('aria-label'), 'Where Search the web applies');
  assert.equal(button.getAttribute('aria-expanded'), 'true');
  assert.equal(button.getAttribute('aria-controls'), menu.id);
  const item = menuItemsOf(s, 'tool:web_search')[0];
  assert.deepEqual(wordsOf(item), ['As everywhere', 'Switch it back on, as in every other workspace.']);
  assert.equal(item.hasAttribute('aria-labelledby') || item.hasAttribute('aria-describedby'), false, 'named by all it shows (label in name)');
  button.click();
  assert.equal(button.getAttribute('aria-expanded'), 'false');
  assert.equal(Boolean(s.row('tool:web_search').querySelector('.ws-menu')), false);

  // What this workspace holds itself is changed here too (#1583).
  assert.equal(Boolean(menuButtonOf(s, 'python')), false);
  assert.deepEqual(choices(`program-here:${GLAB}`), ['edit', 'remove', 'promote']);
  assert.equal(Boolean(s.row(`program-everywhere:${GIT}`).querySelector('.ws-row__menu-btn')), false, 'the base kit stays in the settings');
  assert.deepEqual(choices('skill:mr-review'), ['promote'], 'a folder skill can only move to every workspace');
  assert.equal(Boolean(menuButtonOf(s, 'skill:broken')), false, 'a broken skill has nothing to switch');
  assert.deepEqual(choices('skill:meeting-protocol'), ['offHere']);
  assert.deepEqual(choices('skill:snotra-capabilities'), ['inherit']);
  assert.equal(Boolean(s.row('folder').querySelector('.ws-row__menu-btn')), false);
});

test('a choice calls setWorkspaceScope with the kind, the names and the scope; a group passes its tools (#1581)', async (t) => {
  const s = await openScopedPage(t, { data: partlyOn() });
  const pick = async (id, choice) => {
    menuButtonOf(s, id).click();
    menuItemsOf(s, id).find((item) => item.dataset.choice === choice).click();
    await s.settle();
    return s.calls.filter(([kind]) => kind === 'setScope').at(-1)[1];
  };
  assert.deepEqual(await pick('tools:read', 'offHere'), { root: ROOT, kind: 'tools', names: ['read_file', 'search_in_files'], scope: 'offHere' });
  assert.deepEqual(await pick('tools:read', 'here'), { root: ROOT, kind: 'tools', names: ['search_in_files'], scope: 'here' }, 'only what is off');
  assert.deepEqual(await pick('tool:shell_execute', 'here'), { root: ROOT, kind: 'tools', names: ['shell_execute'], scope: 'here' });
  assert.deepEqual(await pick('tool:web_search', 'inherit'), { root: ROOT, kind: 'tools', names: ['web_search'], scope: 'inherit' });
  assert.deepEqual(await pick('mcp:gitlab', 'offHere'), { root: ROOT, kind: 'mcpServers', names: ['gitlab'], scope: 'offHere' });
  assert.deepEqual(await pick('skill:snotra-capabilities', 'inherit'), { root: ROOT, kind: 'skills', names: ['snotra-capabilities'], scope: 'inherit' });
});

test('after a change the page reads again and the keyboard is back on the row\'s menu button (#1581)', async (t) => {
  const s = await openScopedPage(t, {
    setScope: (request, { setData }) => {
      const next = scopedSources();
      next.config.tools = next.config.tools.map((tool) => (tool.group === 'image' ? { ...tool, on: false, reason: 'switchedOff', scope: 'offHere' } : tool));
      setData(next);
      return { ok: true, root: request.root };
    },
  });
  const configReads = () => s.calls.filter(([kind]) => kind === 'config').length;
  const before = configReads();
  menuButtonOf(s, 'tool:generate_image').focus();
  menuButtonOf(s, 'tool:generate_image').click();
  menuItemsOf(s, 'tool:generate_image')[0].click();
  await s.settle();
  assert.equal(configReads() > before, true, 'read again');
  assert.equal(text(s.row('tool:generate_image').querySelector('.ws-scope')), 'Off here');
  assert.equal(s.document.activeElement === menuButtonOf(s, 'tool:generate_image'), true, 'focus on the new button');
  assert.equal(menuButtonOf(s, 'tool:generate_image').getAttribute('aria-label'), 'Where Create images applies: Off here');
  assert.equal(text(s.row('tool:generate_image').querySelector('.ws-row__note')), '', 'nothing to say when it worked');
});

test('the menu follows the keyboard model of the folder switcher: arrows, Home, End, Escape, Tab (#1581)', async (t) => {
  const s = await openScopedPage(t, { data: partlyOn() });
  const button = menuButtonOf(s, 'tools:read');
  button.focus();
  button.click();
  const items = menuItemsOf(s, 'tools:read');
  const active = () => s.document.activeElement;
  assert.equal(active() === items[0], true, 'the focus goes into the menu');
  assert.equal(items.every((item) => item.tabIndex === -1), true);
  key(s, items[0], 'ArrowDown');
  assert.equal(active() === items[1], true);
  key(s, items[1], 'ArrowDown');
  assert.equal(active() === items[0], true, 'wraps around');
  key(s, items[0], 'ArrowUp');
  assert.equal(active() === items[1], true);
  key(s, items[1], 'Home');
  assert.equal(active() === items[0], true);
  key(s, items[0], 'End');
  assert.equal(active() === items[1], true);
  key(s, items[1], 'Escape');
  assert.equal(Boolean(s.row('tools:read').querySelector('.ws-menu')), false, 'Escape closes');
  assert.equal(active() === button, true, 'and hands the focus back');
  assert.equal(button.getAttribute('aria-expanded'), 'false');

  key(s, button, 'ArrowDown');
  assert.equal(active() === menuItemsOf(s, 'tools:read')[0], true, 'ArrowDown on the button opens it');
  key(s, active(), 'Tab');
  assert.equal(Boolean(s.row('tools:read').querySelector('.ws-menu')), false, 'Tab closes it');

  button.click();
  s.document.querySelector('.ws-page__name').click();
  assert.equal(Boolean(s.row('tools:read').querySelector('.ws-menu')), false, 'a click elsewhere closes it');

  // A redraw while it is open keeps it open, on the same entry.
  button.click();
  key(s, active(), 'End');
  for (const fn of s.listeners.permissions) fn();
  await s.settle();
  assert.equal(Boolean(s.row('tools:read').querySelector('.ws-menu')), true);
  assert.equal(s.document.activeElement?.dataset.choice, 'offHere');
});

test('a declined confirmation changes nothing and says so politely; an error is said under the row (#1581)', async (t) => {
  let answer = { ok: true, root: ROOT, notConfirmed: ['shell_execute'] };
  const s = await openScopedPage(t, { setScope: () => answer });
  menuButtonOf(s, 'tool:shell_execute').click();
  menuItemsOf(s, 'tool:shell_execute')[0].click();
  await s.settle();
  const note = s.row('tool:shell_execute').querySelector('.ws-row__note');
  assert.equal(note.getAttribute('role'), 'status');
  assert.equal(note.getAttribute('aria-live'), null, 'polite, not assertive');
  assert.equal(text(note), 'Nothing changed for shell_execute: switching it on was not confirmed.');
  assert.equal(text(s.row('tool:shell_execute').querySelector('.ws-scope')), 'As everywhere', 'nothing changed');
  for (const fn of s.listeners.permissions) fn();
  await s.settle();
  assert.equal(text(s.row('tool:shell_execute').querySelector('.ws-row__note')), 'Nothing changed for shell_execute: switching it on was not confirmed.', 'kept across a redraw');

  answer = { ok: false, error: { key: 'settings.error.workspaceScope.essential' } };
  menuButtonOf(s, 'tool:generate_image').click();
  menuItemsOf(s, 'tool:generate_image')[0].click();
  await s.settle();
  assert.equal(text(s.row('tool:generate_image').querySelector('.ws-row__note')), 'The basic tools stay on in every workspace and cannot be switched off here.');

  answer = Promise.reject(new Error('gone'));
  answer.catch(() => {});
  menuButtonOf(s, 'mcp:gitlab').click();
  menuItemsOf(s, 'mcp:gitlab')[0].click();
  await s.settle();
  assert.equal(text(s.row('mcp:gitlab').querySelector('.ws-row__note')), 'The change could not be made.');

  // Opening the menu again clears what the row said.
  menuButtonOf(s, 'mcp:gitlab').click();
  assert.equal(text(s.row('mcp:gitlab').querySelector('.ws-row__note')), '');
});

test('the German menu says "Hier aus", "Nur hier an" and "Wie überall" (#1581)', async (t) => {
  const s = await openScopedPage(t, { data: partlyOn(), locale: 'de' });
  menuButtonOf(s, 'tools:read').click();
  assert.deepEqual(menuItemsOf(s, 'tools:read').map((item) => item.querySelector('.ws-menu__label').textContent), ['Nur hier an', 'Hier aus']);
  menuButtonOf(s, 'tool:web_search').click();
  assert.equal(menuItemsOf(s, 'tool:web_search')[0].querySelector('.ws-menu__label').textContent, 'Wie überall');
  assert.equal(menuButtonOf(s, 'tool:web_search').getAttribute('aria-label'), 'Wo Im Web suchen gilt: Hier aus');
});

// ── The workspace's own values (#1582): knowledge, interpreter, model, read_chats ──

function settingSources({ knowledge = {}, python = {}, model = {}, readChats = 'off' } = {}) {
  const base = sources();
  const readChatsTool = {
    off: { on: false, reason: 'switchedOff', scope: 'off' },
    here: { on: true, reason: null, scope: 'here' },
  }[readChats];
  return sources({
    config: {
      ...base.config,
      tools: [
        { name: 'read_file', group: 'read', on: true, reason: null, setup: null, scope: 'everywhere' },
        { name: 'read_chats', group: 'read', setup: null, otherWorkspaces: true, ...readChatsTool },
        { name: 'run_python', group: 'exec', on: true, reason: null, setup: null, scope: 'everywhere', execution: 'python' },
      ],
      workspaceSettings: {
        root: ROOT,
        knowledge: {},
        pythonInterpreter: { base: '', workspace: null, effective: '', source: 'base', ...python },
        defaultModel: { base: 'p-gpt', workspace: null, workspaceUsable: null, effective: 'p-gpt', ...model },
        readChats: { base: false, workspace: readChats === 'here' ? 'here' : null, effective: readChats === 'here' },
      },
    },
    knowledge: {
      rules: [
        { level: 'workspace', enabled: true, enabledHere: true, workspace: null, available: true, dir: '.agents/rules/', files: [{ name: 'frontend', description: 'Frontend conventions', on: true }], ...knowledge.rules },
        { level: 'user', enabled: true, enabledHere: true, available: true, files: [{ name: 'writing', description: 'How I write', on: true }] },
      ],
      agents: { enabled: true, enabledHere: true, workspace: null, files: [{ source: 'workspace-agents', path: 'AGENTS.md', inFolder: true }], ...knowledge.agents },
    },
    memory: {
      available: true,
      scopes: [
        { scope: 'workspace', path: '/x/.agents/memory.md', enabled: true, enabledHere: true, workspace: null, entries: [{}], ...knowledge.memory },
        { scope: 'user', path: '~/.snotra/memory.md', enabled: true, entries: [] },
      ],
    },
    python: { available: true, found: true, enabled: true, command: 'python3', version: 'Python 3.12.4', source: 'auto', ...(python.state || {}) },
    llm: {
      providers: [{ id: 'openai', name: 'OpenAI' }, { id: 'ollama', name: 'Ollama' }],
      presets: [
        { id: 'p-gpt', providerId: 'openai', model: 'gpt-5.2', entryName: 'OpenAI', configured: true, menuVisible: true },
        { id: 'p-qwen', providerId: 'ollama', model: 'qwen3:32b', entryName: 'Ollama', configured: true, menuVisible: true },
        { id: 'p-hidden', providerId: 'ollama', model: 'llama4', entryName: 'Ollama', configured: true, menuVisible: false },
        { id: 'p-unset', providerId: 'openai', model: 'o5', entryName: 'OpenAI', configured: false, menuVisible: true },
      ],
    },
  });
}

async function openSettingsPage(t, { data = settingSources(), ...options } = {}) {
  const s = await setup(t, { data, ...options });
  await s.openFolder();
  await s.openPage();
  return s;
}

const choicesOf = (s, id) => {
  menuButtonOf(s, id).click();
  const out = menuItemsOf(s, id).map((item) => item.dataset.choice);
  menuButtonOf(s, id).click();
  return out;
};
const UNKNOWN_ROOT = 'Snotra does not know this workspace. Open it once, then try again.';
const lastSetting = (s) => s.calls.filter(([kind]) => kind === 'setSetting').at(-1)?.[1];

test('the folder\'s rules, AGENTS.md and memory get the row menu: Off here, On here only, As everywhere (#1582)', async (t) => {
  const data = settingSources({
    knowledge: {
      agents: { enabledHere: false, workspace: false, files: [] },
      memory: { enabled: false, enabledHere: false, workspace: null },
    },
  });
  const s = await openSettingsPage(t, { data });
  const chip = (id) => text(s.row(id).querySelector('.ws-scope'));

  assert.equal(text(s.row('rules:workspace').querySelector('.ws-row__name')), 'Rules of this folder');
  assert.equal(text(s.row('rules:workspace').querySelector('.ws-row__desc')), '1 rule in .agents/rules/');
  assert.equal(chip('rules:workspace'), '', 'as in every workspace: the rules are what is only here');
  assert.deepEqual(choicesOf(s, 'rules:workspace'), ['offHere'], 'on in the base kit');
  assert.equal(Boolean(menuButtonOf(s, 'rule:workspace:frontend')), false, 'a single rule keeps its switch in the settings');

  assert.equal(chip('agents'), 'Off here');
  assert.equal(text(s.row('agents').querySelector('.ws-row__desc')), 'Switched off in this workspace');
  assert.equal(text(s.row('agents').querySelector('.ws-state')), 'off');
  assert.deepEqual(choicesOf(s, 'agents'), ['inherit']);
  menuButtonOf(s, 'agents').click();
  const back = menuItemsOf(s, 'agents')[0];
  assert.equal(wordsOf(back)[1], 'Switch it back on, as in every other workspace.');
  menuButtonOf(s, 'agents').click();

  assert.equal(text(s.row('memory:workspace').querySelector('.ws-state')), 'off');
  assert.deepEqual(choicesOf(s, 'memory:workspace'), ['here'], 'off in the base kit');
  assert.equal(Boolean(menuButtonOf(s, 'memory:user')), false, 'your memory is the same everywhere');
  // The view counts rules, not the folder's switch.
  assert.equal(text(s.cell('rules').querySelector('.ws-cell__says')), 'Only here: frontend 1 as everywhere');
});

test('a knowledge choice calls setWorkspaceSetting with the key and the value; the page reads again (#1582)', async (t) => {
  let data = settingSources();
  const s = await openSettingsPage(t, {
    data,
    setSetting: (request, { setData }) => {
      if (request.key === 'rulesWorkspaceEnabled') {
        data = settingSources({ knowledge: { rules: { enabledHere: false, workspace: false } } });
        setData(data);
      }
      return { ok: true, root: request.root };
    },
  });
  const pick = async (id, choice) => {
    menuButtonOf(s, id).focus();
    menuButtonOf(s, id).click();
    menuItemsOf(s, id).find((item) => item.dataset.choice === choice).click();
    await s.settle();
    return lastSetting(s);
  };
  assert.deepEqual(await pick('rules:workspace', 'offHere'), { root: ROOT, key: 'rulesWorkspaceEnabled', value: false });
  assert.equal(text(s.row('rules:workspace').querySelector('.ws-scope')), 'Off here');
  assert.equal(text(s.row('rule:workspace:frontend').querySelector('.ws-state')), 'off', 'its files are off here too');
  assert.equal(s.document.activeElement === menuButtonOf(s, 'rules:workspace'), true, 'the keyboard is back on the button');
  assert.deepEqual(await pick('rules:workspace', 'inherit'), { root: ROOT, key: 'rulesWorkspaceEnabled', value: null });
  assert.deepEqual(await pick('agents:workspace-agents', 'offHere'), { root: ROOT, key: 'projectInstructionsEnabled', value: false });
  assert.deepEqual(await pick('memory:workspace', 'offHere'), { root: ROOT, key: 'memoryWorkspaceEnabled', value: false });
});

test('an error from main is said under the row (#1582)', async (t) => {
  const s = await openSettingsPage(t, { setSetting: () => ({ ok: false, error: { key: 'settings.error.workspaceScope.unknownRoot' } }) });
  menuButtonOf(s, 'memory:workspace').click();
  menuItemsOf(s, 'memory:workspace')[0].click();
  await s.settle();
  assert.notEqual(text(s.row('memory:workspace').querySelector('.ws-row__note')), '');
});

test('the Python row shows the interpreter set here and offers another one through a dialog (#1582)', async (t) => {
  const data = settingSources({
    python: { base: '/usr/bin/python3', workspace: './.venv/bin/python', effective: `${ROOT}/.venv/bin/python`, source: 'workspace', state: { command: `${ROOT}/.venv/bin/python`, source: 'workspace' } },
  });
  const s = await openSettingsPage(t, { data });
  const py = s.row('python');
  assert.equal(text(py.querySelector('.ws-row__desc')), './.venv/bin/python · Python 3.12.4');
  assert.equal(py.querySelector('.ws-row__desc').title, `${ROOT}/.venv/bin/python`, 'the whole path in the tooltip');
  assert.equal(text(py.querySelector('.ws-scope')), 'Only here');
  assert.deepEqual(choicesOf(s, 'python'), ['interpreter', 'inherit']);
  menuButtonOf(s, 'python').click();
  const labels = menuItemsOf(s, 'python').map((item) => item.querySelector('.ws-menu__label').textContent);
  assert.deepEqual(labels, ['Change the interpreter here…', 'As everywhere']);
  assert.equal(menuItemsOf(s, 'python')[1].querySelector('.ws-menu__desc').textContent, 'Use /usr/bin/python3 again, as in every other workspace.');
  menuItemsOf(s, 'python')[1].click();
  await s.settle();
  assert.deepEqual(lastSetting(s), { root: ROOT, key: 'pythonInterpreterPath', value: null });
});

test('the interpreter dialog: inline errors, Escape returns the focus, Save stores the path (#1582)', async (t) => {
  let answer = { ok: false, error: { key: 'settings.error.workspaceScope.unknownRoot' } };
  const s = await openSettingsPage(t, { setSetting: () => answer });
  assert.equal(text(s.row('python').querySelector('.ws-scope')), 'As everywhere');
  assert.deepEqual(choicesOf(s, 'python'), ['interpreter'], 'nothing set here: no way back to offer');
  const open = () => {
    menuButtonOf(s, 'python').focus();
    menuButtonOf(s, 'python').click();
    menuItemsOf(s, 'python')[0].click();
    return s.document.querySelector('.ws-interpreter-modal [role="dialog"]');
  };
  let dialog = open();
  assert.equal(Boolean(dialog), true);
  assert.equal(dialog.getAttribute('aria-modal'), 'true');
  assert.equal(s.document.getElementById(dialog.getAttribute('aria-labelledby')).textContent, 'Python interpreter for customer-portal');
  const input = dialog.querySelector('input');
  assert.equal(s.document.activeElement === input, true, 'the field takes the focus');
  assert.match(text(dialog), /Start with \.\/ for one inside this folder, such as \.\/\.venv\/bin\/python/);
  key(s, input, 'Escape');
  assert.equal(Boolean(s.document.querySelector('.ws-interpreter-modal')), false, 'Escape closes it');
  assert.equal(s.document.activeElement === menuButtonOf(s, 'python'), true, 'and hands the focus back');

  dialog = open();
  const field = dialog.querySelector('input');
  const submit = () => dialog.querySelector('button[type="submit"]').click();
  const error = () => text(dialog.querySelector('.ws-interpreter-dialog__error'));
  submit();
  await s.settle();
  assert.match(error(), /^Enter a path/);
  field.value = './../outside/python';
  submit();
  await s.settle();
  assert.equal(error(), 'A path starting with ./ has to point to a file inside this workspace\'s folder.');
  assert.equal(field.getAttribute('aria-invalid'), 'true');
  assert.equal(lastSetting(s), undefined, 'caught before asking main');

  field.value = 'venv/bin/python';
  submit();
  await s.settle();
  assert.match(error(), /^Enter the interpreter as a full path/, 'relative without ./');
  field.value = '/opt/py/bin/python';
  field.dispatchEvent(new s.dom.window.Event('input', { bubbles: true }));
  assert.equal(error(), '', 'typing clears it');
  submit();
  await s.settle();
  assert.deepEqual(lastSetting(s), { root: ROOT, key: 'pythonInterpreterPath', value: '/opt/py/bin/python' });
  assert.equal(error(), UNKNOWN_ROOT, 'main\'s refusal, in the dialog');
  assert.equal(Boolean(s.document.querySelector('.ws-interpreter-modal')), true, 'still open');

  answer = { ok: true, root: ROOT };
  field.value = './.venv/bin/python';
  submit();
  await s.settle();
  assert.deepEqual(lastSetting(s), { root: ROOT, key: 'pythonInterpreterPath', value: './.venv/bin/python' });
  assert.equal(Boolean(s.document.querySelector('.ws-interpreter-modal')), false, 'closed after it went through');
  assert.equal(s.document.activeElement === menuButtonOf(s, 'python'), true, 'focus back on the row');
});

test('an interpreter set here that cannot be started says so in the row (#1582)', async (t) => {
  const data = settingSources({
    python: { workspace: './.venv/bin/python', source: 'workspace', state: { found: false, command: `${ROOT}/.venv/bin/python`, source: 'workspace', version: '' } },
  });
  const s = await openSettingsPage(t, { data });
  assert.equal(text(s.row('python').querySelector('.ws-state')), 'not found');
  assert.equal(text(s.row('python').querySelector('.ws-row__desc')), './.venv/bin/python cannot be started');
});

test('the default model: last choice as everywhere, the models to pick from, and a default that is gone (#1582)', async (t) => {
  const s = await openSettingsPage(t);
  const model = () => s.row('model');
  assert.equal(text(model().querySelector('.ws-row__name')), 'Default model');
  assert.equal(text(model().querySelector('.ws-state')), 'gpt-5.2');
  assert.equal(text(model().querySelector('.ws-scope')), 'As everywhere');
  assert.equal(text(model().querySelector('.ws-row__desc')), 'The model you chose last, as everywhere');
  const order = [...s.openKind('settings').querySelectorAll('.ws-row')].map((node) => node.dataset.row);
  assert.deepEqual(order.slice(0, 2), ['mode', 'model'], 'next to the mode a new chat starts in');

  menuButtonOf(s, 'model').click();
  const items = menuItemsOf(s, 'model');
  assert.deepEqual(items.map((item) => item.dataset.choice), ['model:p-gpt', 'model:p-qwen'], 'set up and in the menu only');
  assert.equal(items.every((item) => item.getAttribute('role') === 'menuitemradio'), true);
  assert.equal(items.every((item) => item.getAttribute('aria-checked') === 'false'), true, 'none set here');
  assert.equal(items[1].querySelector('.ws-menu__desc').textContent, 'Ollama');
  items[1].click();
  await s.settle();
  assert.deepEqual(lastSetting(s), { root: ROOT, key: 'defaultPresetId', value: 'p-qwen' });
});

test('a default model set here is checked, offers As everywhere, and one no longer set up shows its state in words (#1582)', async (t) => {
  let s = await openSettingsPage(t, { data: settingSources({ model: { workspace: 'p-hidden', workspaceUsable: true, effective: 'p-hidden' } }) });
  assert.equal(text(s.row('model').querySelector('.ws-state')), 'llama4');
  assert.equal(text(s.row('model').querySelector('.ws-scope')), 'Only here');
  menuButtonOf(s, 'model').click();
  const items = menuItemsOf(s, 'model');
  assert.deepEqual(items.map((item) => item.dataset.choice), ['model:p-gpt', 'model:p-qwen', 'model:p-hidden', 'inherit'], 'the one in use is offered even when hidden');
  assert.equal(items[2].getAttribute('aria-checked'), 'true');
  assert.equal(s.document.activeElement === items[2], true, 'the keyboard starts on the one picked');
  items[3].click();
  await s.settle();
  assert.deepEqual(lastSetting(s), { root: ROOT, key: 'defaultPresetId', value: null });
  t.diagnostic('gone');
  s.dom.cleanup();

  s = await openSettingsPage(t, { data: settingSources({ model: { workspace: 'p-unset', workspaceUsable: false, effective: 'p-gpt' } }) });
  const row = s.row('model');
  assert.equal(row.dataset.state, 'attention');
  assert.equal(text(row.querySelector('.ws-state')), 'not available');
  assert.equal(text(row.querySelector('.ws-row__desc')), 'o5 is no longer set up — new chats take the model you chose last');
});

test('reading other workspaces\' chats is off until set here, and its menu switches it on for this workspace (#1582)', async (t) => {
  const s = await openSettingsPage(t);
  const row = s.row('read-chats');
  assert.equal(text(row.querySelector('.ws-state')), 'off');
  assert.equal(text(row.querySelector('.ws-row__desc')), 'Off: no chat of another workspace is read from here');
  assert.deepEqual(choicesOf(s, 'read-chats'), ['here']);
  menuButtonOf(s, 'read-chats').click();
  menuItemsOf(s, 'read-chats')[0].click();
  await s.settle();
  assert.deepEqual(s.calls.filter(([kind]) => kind === 'setScope').at(-1)[1], { root: ROOT, kind: 'tools', names: ['read_chats'], scope: 'here' });

  s.setData(settingSources({ readChats: 'here' }));
  for (const fn of s.listeners.permissions) fn();
  await s.settle();
  assert.equal(text(s.row('read-chats').querySelector('.ws-scope')), 'Only here');
  assert.deepEqual(choicesOf(s, 'read-chats'), ['inherit', 'promote']);
});

test('the German page: Standardmodell, Regeln dieses Ordners, a different interpreter (#1582)', async (t) => {
  const s = await openSettingsPage(t, { locale: 'de' });
  assert.equal(text(s.row('model').querySelector('.ws-row__name')), 'Standardmodell');
  assert.equal(text(s.row('rules:workspace').querySelector('.ws-row__name')), 'Regeln dieses Ordners');
  menuButtonOf(s, 'python').click();
  assert.equal(menuItemsOf(s, 'python')[0].querySelector('.ws-menu__label').textContent, 'Hier einen anderen Interpreter nutzen …');
  menuButtonOf(s, 'rules:workspace').click();
  assert.equal(menuItemsOf(s, 'rules:workspace')[0].querySelector('.ws-menu__label').textContent, 'Hier aus');
});

// ── Environment variables (#1560) ─────────────────────────────────────────

function envSources({ own = [], base = [] } = {}) {
  const data = sources();
  return {
    ...data,
    overview: {
      ...data.overview,
      global: { ...data.overview.global, environment: base },
      workspaces: data.overview.workspaces.map((ws) => ({ ...ws, environment: own })),
    },
  };
}

const lastEnv = (s, kind = 'setEnv') => s.calls.filter(([name]) => name === kind).at(-1)?.[1];

test('Commands lists the environment variables: this workspace\'s with its menu, those for all workspaces with the way to the settings (#1560)', async (t) => {
  const data = envSources({
    own: [{ name: 'CACHE_DIR', value: './cache' }, { name: 'LANG', value: 'de_DE.UTF-8' }],
    base: [{ name: 'LANG', value: 'en_US.UTF-8' }, { name: 'NO_COLOR', value: '1' }],
  });
  const s = await setup(t, { data });
  await s.openFolder();
  await s.openPage();
  assert.match(text(s.cell('shell').querySelector('.ws-cell__says')), /, 2 variables/, 'its own, not those of every workspace');
  const cache = s.row('env-here:CACHE_DIR');
  assert.equal(text(cache.querySelector('.ws-row__name')), 'CACHE_DIR');
  assert.equal(cache.querySelector('code.ws-row__desc').textContent, './cache', 'the value as typed, as code');
  assert.equal(cache.querySelector('.ws-row__desc').title, './cache');
  assert.equal(text(cache.querySelector('.ws-scope')), 'Only here');
  assert.equal(text(cache.querySelector('.ws-state')), 'set');
  assert.equal(Boolean(cache.querySelector('.ws-row__open')), false, 'changed here, not in the settings');
  const lang = s.row('env-here:LANG');
  assert.equal(text(lang.querySelector('.ws-state')), 'replaces the usual value');
  assert.equal(lang.querySelector('.ws-row__desc').title, 'de_DE.UTF-8\nInstead of en_US.UTF-8, the value for all workspaces');
  const baseLang = s.row('env-everywhere:LANG');
  assert.equal(text(baseLang.querySelector('.ws-scope')), 'As everywhere');
  assert.equal(text(baseLang.querySelector('.ws-state')), 'replaced here');
  assert.equal(Boolean(baseLang.querySelector('.ws-row__menu-btn')), false, 'no edit menu for the base kit');
  baseLang.querySelector('.ws-row__open').click();
  assert.deepEqual(s.settings.at(-1), { panel: 'sandbox', focus: 'environment' });
  assert.equal(text(s.row('env-everywhere:NO_COLOR').querySelector('.ws-state')), 'set');

  assert.deepEqual(choicesOf(s, 'env-here:CACHE_DIR'), ['edit', 'remove', 'promote']);
  menuButtonOf(s, 'env-here:LANG').click();
  const descs = menuItemsOf(s, 'env-here:LANG').map((item) => item.querySelector('.ws-menu__desc').textContent);
  assert.deepEqual(descs, [
    'Change its name or value for this workspace',
    'The value for all workspaces applies here again',
    'Move it into the base kit, in place of the value every workspace has now.',
  ]);
  menuItemsOf(s, 'env-here:LANG')[1].click();
  await s.settle();
  assert.deepEqual(lastEnv(s, 'removeEnv'), { scope: 'workspace', root: ROOT, name: 'LANG' });
});

test('an empty group says so and still offers Add variable…; the dialog checks, sends, and lands on the new row (#1560)', async (t) => {
  let data = envSources();
  let answer = { ok: false, error: { key: 'permissions.environment.error.notSaved' }, reason: 'cancelled' };
  const s = await setup(t, { data, setEnvironment: () => answer });
  await s.openFolder();
  await s.openPage();
  s.openKind('shell');
  const group = s.document.getElementById('ws-group-environment');
  assert.equal(text(group), 'Environment variables');
  assert.equal(text(s.document.querySelector('.ws-group[data-group="environment"] .ws-group__empty')), 'None set. Commands and Python here start with the usual environment.');
  const add = () => s.document.querySelector('.ws-group__add[data-add="environment"]');
  assert.equal(text(add()), 'Add variable…');
  add().focus();
  add().click();
  let dialog = s.document.querySelector('.env-variable-modal [role="dialog"]');
  assert.equal(Boolean(dialog), true);
  assert.equal(s.document.getElementById(dialog.getAttribute('aria-labelledby')).textContent, 'Add an environment variable');
  assert.equal(text(s.document.getElementById(dialog.getAttribute('aria-describedby'))),
    'For every command and Python run in customer-portal. Other workspaces keep theirs.');
  const [name, value] = dialog.querySelectorAll('input');
  assert.equal(s.document.activeElement === name, true, 'the name takes the focus');
  key(s, name, 'Escape');
  assert.equal(Boolean(s.document.querySelector('.env-variable-modal')), false);
  assert.equal(s.document.activeElement === add(), true, 'Escape hands the focus back to Add');

  add().click();
  dialog = s.document.querySelector('.env-variable-modal [role="dialog"]');
  const [nameField, valueField] = dialog.querySelectorAll('input');
  const submit = () => dialog.querySelector('button[type="submit"]').click();
  const errors = () => [...dialog.querySelectorAll('.env-variable-dialog__error')].map(text);
  nameField.value = 'PATH';
  valueField.value = '/x';
  submit();
  await s.settle();
  assert.deepEqual(errors(), ['PATH decides how a program starts and cannot be set here.', '']);
  nameField.value = 'PYTHONPATH';
  submit();
  await s.settle();
  assert.match(errors()[0], /^PYTHONPATH can make programs load code or start another program/);
  nameField.value = 'TMPDIR';
  nameField.dispatchEvent(new s.dom.window.Event('input', { bubbles: true }));
  assert.deepEqual(errors(), ['', ''], 'typing clears it');
  assert.match(text(dialog.querySelector('.env-variable-dialog__note:not([hidden])')), /^The sandbox sets TMPDIR for every run/);
  valueField.value = '';
  submit();
  await s.settle();
  assert.deepEqual(errors(), ['', 'Give TMPDIR a value. To take it away, remove it.']);
  assert.equal(lastEnv(s), undefined, 'caught before asking main');

  valueField.value = './tmp';
  submit();
  await s.settle();
  assert.deepEqual(lastEnv(s), { scope: 'workspace', root: ROOT, name: 'TMPDIR', value: './tmp', previousName: null });
  assert.equal(errors()[1], 'Not saved — the confirmation was cancelled.', 'a declined confirmation is said in the dialog');
  assert.equal(Boolean(s.document.querySelector('.env-variable-modal')), true, 'still open');

  answer = { ok: true, root: ROOT };
  data = envSources({ own: [{ name: 'TMPDIR', value: './tmp' }] });
  s.setData(data);
  submit();
  await s.settle();
  assert.equal(Boolean(s.document.querySelector('.env-variable-modal')), false, 'closed after it went through');
  assert.equal(Boolean(s.row('env-here:TMPDIR')), true);
  assert.equal(s.document.activeElement === menuButtonOf(s, 'env-here:TMPDIR'), true, 'focus on the new row');
});

test('Edit… opens the dialog with the variable, refuses a name set already, and sends the previous name (#1560)', async (t) => {
  const data = envSources({ own: [{ name: 'CACHE_DIR', value: './cache' }, { name: 'LANG', value: 'de_DE.UTF-8' }], base: [{ name: 'GOFLAGS', value: '-mod=mod' }] });
  const s = await setup(t, { data });
  await s.openFolder();
  await s.openPage();
  menuButtonOf(s, 'env-here:CACHE_DIR').focus();
  menuButtonOf(s, 'env-here:CACHE_DIR').click();
  menuItemsOf(s, 'env-here:CACHE_DIR')[0].click();
  const dialog = s.document.querySelector('.env-variable-modal [role="dialog"]');
  assert.equal(s.document.getElementById(dialog.getAttribute('aria-labelledby')).textContent, 'Edit CACHE_DIR');
  const [name, value] = dialog.querySelectorAll('input');
  assert.equal(name.value, 'CACHE_DIR');
  assert.equal(value.value, './cache');
  assert.equal(s.document.activeElement === value, true, 'the value takes the focus');
  const submit = () => dialog.querySelector('button[type="submit"]').click();
  name.value = 'LANG';
  submit();
  await s.settle();
  assert.equal(text(dialog.querySelector('.env-variable-dialog__error')), 'LANG is set already. Edit that row instead.');
  name.value = 'GOFLAGS';
  name.dispatchEvent(new s.dom.window.Event('input', { bubbles: true }));
  assert.equal(text(dialog.querySelector('.env-variable-dialog__note:not([hidden])')), 'Replaces -mod=mod, the value for all workspaces, here.');
  name.value = 'BUILD_CACHE';
  value.value = './.cache/build';
  submit();
  await s.settle();
  assert.deepEqual(lastEnv(s), { scope: 'workspace', root: ROOT, name: 'BUILD_CACHE', value: './.cache/build', previousName: 'CACHE_DIR' });
});

test('the German page: Umgebungsvariablen, Nur hier, ersetzt den üblichen Wert (#1560)', async (t) => {
  const data = envSources({ own: [{ name: 'LANG', value: 'de_DE.UTF-8' }], base: [{ name: 'LANG', value: 'en_US.UTF-8' }] });
  const s = await setup(t, { data, locale: 'de' });
  await s.openFolder();
  await s.openPage();
  s.openKind('shell');
  assert.equal(text(s.document.getElementById('ws-group-environment')), 'Umgebungsvariablen');
  assert.equal(text(s.row('env-here:LANG').querySelector('.ws-scope')), 'Nur hier');
  assert.equal(text(s.row('env-here:LANG').querySelector('.ws-state')), 'ersetzt den üblichen Wert');
  assert.equal(text(s.row('env-everywhere:LANG').querySelector('.ws-state')), 'hier ersetzt');
  assert.equal(text(s.document.querySelector('.ws-group__add[data-add="environment"]')), 'Variable hinzufügen …');
});

// ── Editing a workspace in its dialog (#1583): add, remove, everywhere ────

const choicesOf2 = (s, id) => {
  menuButtonOf(s, id).click();
  const out = menuItemsOf(s, id).map((item) => item.dataset.choice);
  menuButtonOf(s, id).click();
  return out;
};
const lastCall = (s, name) => s.calls.filter(([kind]) => kind === name).at(-1)?.slice(1);
const pick = async (s, id, choice) => {
  menuButtonOf(s, id).click();
  const item = menuItemsOf(s, id).find((node) => node.dataset.choice === choice);
  assert.equal(Boolean(item), true, `${id} offers ${choice}`);
  item.click();
  await s.settle();
};
/** The kind each *Add …* belongs to. */
const ADD_KINDS = { folder: 'files', program: 'shell', host: 'shell', environment: 'shell', mcp: 'mcp', skill: 'skill', rule: 'settings' };
const addButton = (s, action) => {
  s.openKind(ADD_KINDS[action]);
  return s.document.querySelector(`.ws-group__add[data-add="${action}"]`);
};
const addItems = (s, action) => [...addButton(s, action).parentElement.querySelectorAll('.ws-menu [role^="menuitem"]')];

test('a tool on only here goes into the base kit: switched on there first, then as everywhere (#1583)', async (t) => {
  const s = await openScopedPage(t, {
    extra: {
      getUIPrefs: () => ({ disabledTools: ['write_file', 'web_search'] }),
      setUIPrefs: (patch) => ({ ...patch }),
    },
  });
  menuButtonOf(s, 'tools:write').click();
  const promote = menuItemsOf(s, 'tools:write').at(-1);
  assert.deepEqual(wordsOf(promote), ['Make available everywhere', 'Switch it on for every workspace.']);
  promote.click();
  await s.settle();
  assert.deepEqual(lastCall(s, 'setUIPrefs'), [{ disabledTools: ['web_search'] }], 'only this tool leaves the off-list');
  assert.deepEqual(lastCall(s, 'setScope'),
    [{ root: ROOT, kind: 'tools', names: ['write_file'], scope: 'inherit' }]);
  assert.equal(s.document.activeElement === menuButtonOf(s, 'tools:write'), true, 'the keyboard stays on the row');
});

test('an execution tool whose switch is not confirmed stays only here and says so (#1583)', async (t) => {
  const base = scopedSources();
  const data = { ...base, config: { ...base.config, tools: base.config.tools.map((tool) => (tool.group === 'exec' ? { ...tool, on: true, reason: null, scope: 'here' } : tool)) } };
  const s = await setup(t, {
    data,
    extra: {
      getUIPrefs: () => ({ disabledTools: [] }),
      setUIPrefs: (patch) => ({ ...patch, notConfirmed: ['shellExecutionEnabled'] }),
    },
  });
  await s.openFolder();
  await s.openPage();
  await pick(s, 'tool:shell_execute', 'promote');
  assert.deepEqual(lastCall(s, 'setUIPrefs'), [{ disabledTools: [], shellExecutionEnabled: true }]);
  assert.equal(s.calls.some(([kind]) => kind === 'setScope'), false, 'only what went into the base kit follows it');
  assert.equal(text(s.row('tool:shell_execute').querySelector('.ws-row__note')),
    'Nothing changed for shell_execute: switching it on was not confirmed.');
});

test('an MCP server on only here is switched on for every workspace with all else as stored (#1583)', async (t) => {
  const base = scopedSources();
  const data = {
    ...base,
    catalog: { ...base.catalog, servers: [{ id: 'gitlab', label: 'GitLab', enabled: false, command: 'glab-mcp', env: [{ key: 'GITLAB_TOKEN', secret: true }] }, base.catalog.servers[1]] },
    config: { ...base.config, mcpServers: [{ id: 'gitlab', label: 'GitLab', enabled: true, available: true, scope: 'here' }, base.config.mcpServers[1]] },
  };
  const s = await setup(t, { data, extra: { saveMcpServer: () => ({ ok: true }) } });
  await s.openFolder();
  await s.openPage();
  assert.deepEqual(choicesOf2(s, 'mcp:gitlab'), ['inherit', 'promote']);
  await pick(s, 'mcp:gitlab', 'promote');
  const [saved] = lastCall(s, 'saveMcpServer');
  assert.equal(saved.id, 'gitlab');
  assert.equal(saved.enabled, true);
  assert.equal(saved.command, 'glab-mcp', 'the command travels unchanged');
  assert.deepEqual(saved.env, { GITLAB_TOKEN: { secret: true, keep: true } }, 'a secret is kept, never sent');
  assert.deepEqual(s.calls.filter(([kind]) => kind === 'setScope').at(-1)[1], { root: ROOT, kind: 'mcpServers', names: ['gitlab'], scope: 'inherit' });
});

test('a skill in the folder moves to ~/.snotra/skills; a cancelled move says nothing (#1583)', async (t) => {
  let answer = { ok: true };
  const s = await openScopedPage(t, { extra: { makeSkillGlobal: () => answer } });
  menuButtonOf(s, 'skill:mr-review').click();
  assert.deepEqual(wordsOf(menuItemsOf(s, 'skill:mr-review')[0]),
    ['Make available everywhere', 'Move the skill to ~/.snotra/skills, so that every workspace can use it.']);
  menuItemsOf(s, 'skill:mr-review')[0].click();
  await s.settle();
  assert.deepEqual(lastCall(s, 'makeSkillGlobal'), ['mr-review']);
  assert.equal(text(s.row('skill:mr-review').querySelector('.ws-row__note')), '');

  answer = { ok: false, cancelled: true };
  await pick(s, 'skill:mr-review', 'promote');
  assert.equal(text(s.row('skill:mr-review').querySelector('.ws-row__note')), '', 'a cancel changes nothing and says nothing');
});

test('this workspace\'s hosts, folders and programs: Remove and Make available everywhere (#1583)', async (t) => {
  const s = await setup(t, {
    extra: {
      removeWorkspaceToolHost: () => ({ ok: true }),
      removeReadFolder: () => ({ ok: true }),
      removeProgramAllowance: () => ({ ok: true }),
      makeGrantGlobal: () => ({ ok: true }),
    },
  });
  await s.openFolder();
  await s.openPage();
  const host = 'host-here:gitlab.example.com';
  const folder = 'read-here:/Users/u/Templates/Styleguide';
  const program = `program-here:${GLAB}`;
  assert.deepEqual(choicesOf2(s, host), ['remove', 'promote']);
  assert.deepEqual(choicesOf2(s, folder), ['remove', 'promote']);
  assert.equal(Boolean(s.row(host).querySelector('.ws-row__open')), false, 'changed here, not in the settings');
  assert.equal(menuButtonOf(s, host).getAttribute('aria-label'), 'What to do with gitlab.example.com');
  menuButtonOf(s, host).click();
  assert.deepEqual(wordsOf(menuItemsOf(s, host)[0]), ['Remove', 'Commands here ask again before they reach this host.']);
  menuButtonOf(s, host).click();

  await pick(s, host, 'remove');
  assert.deepEqual(lastCall(s, 'removeWorkspaceToolHost'), ['gitlab.example.com', ROOT]);
  await pick(s, folder, 'remove');
  assert.deepEqual(lastCall(s, 'removeReadFolder'), ['/Users/u/Templates/Styleguide', { scope: 'workspace', root: ROOT }]);
  await pick(s, program, 'remove');
  assert.deepEqual(lastCall(s, 'removeProgramAllowance'), [GLAB, { scope: 'workspace', root: ROOT }]);

  await pick(s, host, 'promote');
  assert.deepEqual(lastCall(s, 'makeGrantGlobal'), [{ kind: 'host', key: 'gitlab.example.com', root: ROOT }]);
  await pick(s, folder, 'promote');
  assert.deepEqual(lastCall(s, 'makeGrantGlobal'), [{ kind: 'folder', key: '/Users/u/Templates/Styleguide', root: ROOT }]);
  await pick(s, program, 'promote');
  assert.deepEqual(lastCall(s, 'makeGrantGlobal'), [{ kind: 'program', key: GLAB, root: ROOT }]);
});

test('a variable goes into the base kit; a refusal from main is said under the row (#1583)', async (t) => {
  let answer = { ok: true };
  const data = envSources({ own: [{ name: 'CACHE_DIR', value: './cache' }] });
  const s = await setup(t, { data, extra: { makeGrantGlobal: () => answer } });
  await s.openFolder();
  await s.openPage();
  await pick(s, 'env-here:CACHE_DIR', 'promote');
  assert.deepEqual(lastCall(s, 'makeGrantGlobal'), [{ kind: 'environment', key: 'CACHE_DIR', root: ROOT }]);

  answer = { ok: false, error: { key: 'permissions.makeGlobal.error.needsEncryption' } };
  await pick(s, 'env-here:CACHE_DIR', 'promote');
  assert.match(text(s.row('env-here:CACHE_DIR').querySelector('.ws-row__note')), /encrypt/i);
  answer = { ok: false, error: { key: 'permissions.makeGlobal.error.notConfirmed' }, code: 'cancelled' };
  await pick(s, 'env-here:CACHE_DIR', 'promote');
  assert.equal(text(s.row('env-here:CACHE_DIR').querySelector('.ws-row__note')), '', 'a cancel says nothing');
});

test('Web, Images and Commands lead to where their tools are set up; what is off is switched on in its row (#1681)', async (t) => {
  const s = await openScopedPage(t);
  const targets = {};
  for (const kind of ['web', 'image', 'shell']) {
    const button = s.openKind(kind).querySelector('.ws-group__add[data-add="set-up"]');
    assert.equal(text(button), 'Set up…');
    assert.equal(button.hasAttribute('aria-haspopup'), false, 'it leaves for the settings');
    button.click();
    targets[kind] = s.settings.at(-1);
  }
  assert.equal(new Set(Object.values(targets).map((target) => target.target)).size, 3, 'each to its own place');
  assert.equal(Object.values(targets).every((target) => target.panel === 'tools'), true);

  await pick(s, 'tool:run_python', 'here');
  assert.deepEqual(s.calls.filter(([kind]) => kind === 'setScope').at(-1)[1],
    { root: ROOT, kind: 'tools', names: ['run_python'], scope: 'here' });
  assert.equal(s.document.activeElement === menuButtonOf(s, 'tool:run_python'), true, 'the keyboard stays on the row');
});

test('Add MCP server… and Add skill… offer what is left out here; a group with nothing to add only leads to the settings (#1583)', async (t) => {
  const s = await openScopedPage(t);
  addButton(s, 'mcp').click();
  assert.deepEqual(addItems(s, 'mcp').map((item) => item.dataset.choice), ['add:mcp:atlassian', 'settings']);
  addItems(s, 'mcp')[0].click();
  await s.settle();
  assert.deepEqual(s.calls.filter(([kind]) => kind === 'setScope').at(-1)[1],
    { root: ROOT, kind: 'mcpServers', names: ['atlassian'], scope: 'inherit' });
  addButton(s, 'skill').click();
  assert.deepEqual(addItems(s, 'skill').map((item) => item.dataset.choice), ['add:skill:snotra-capabilities', 'settings']);
  assert.equal(addItems(s, 'skill')[0].querySelector('.ws-menu__label').tagName, 'CODE', 'a skill is named as code');
  addButton(s, 'skill').click();

  const base = scopedSources();
  s.setData({ ...base, config: { ...base.config, mcpServers: [{ id: 'gitlab', label: 'GitLab', enabled: true, available: true, scope: 'everywhere' }] } });
  for (const fn of s.listeners.permissions) fn();
  await s.settle();
  addButton(s, 'mcp').click();
  const only = addItems(s, 'mcp');
  assert.deepEqual(only.map((item) => item.dataset.choice), ['settings']);
  assert.equal(only[0].classList.contains('ws-menu__item--separated'), false);
  only[0].click();
  assert.deepEqual(s.settings.at(-1), { panel: 'tools', target: 'heading-mcp-servers' });
});

test('Add folder… asks main for a folder to read or to write in this workspace (#1583)', async (t) => {
  const s = await setup(t, { extra: { addReadFolder: () => ({ ok: true }) } });
  await s.openFolder();
  await s.openPage();
  const add = addButton(s, 'folder');
  assert.equal(text(add), 'Add folder…');
  add.click();
  assert.deepEqual(addItems(s, 'folder').map(wordsOf), [
    ['Folder to read…', 'Snotra reads in it without asking.'],
    ['Folder to write…', 'Snotra reads and changes files in it without asking.'],
  ]);
  addItems(s, 'folder')[1].click();
  await s.settle();
  assert.deepEqual(lastCall(s, 'addReadFolder'), [{ scope: 'workspace', root: ROOT, write: true }]);
  add.click();
  addItems(s, 'folder')[0].click();
  await s.settle();
  assert.deepEqual(lastCall(s, 'addReadFolder'), [{ scope: 'workspace', root: ROOT, write: false }]);
});

test('Add host…: the small dialog checks, sends for this workspace, and Escape returns to the button (#1583)', async (t) => {
  let answer = { ok: false, error: { key: 'permissions.hosts.error.invalid' } };
  const s = await setup(t, { extra: { addSandboxHosts: () => answer } });
  await s.openFolder();
  await s.openPage();
  const add = addButton(s, 'host');
  assert.equal(text(add), 'Add host…');
  assert.equal(add.getAttribute('aria-haspopup'), 'dialog');
  add.focus();
  add.click();
  let dialog = s.document.querySelector('.host-modal [role="dialog"]');
  assert.equal(Boolean(dialog), true);
  assert.equal(s.document.getElementById(dialog.getAttribute('aria-labelledby')).textContent, 'Add host');
  assert.equal(text(s.document.getElementById(dialog.getAttribute('aria-describedby'))),
    'Commands and Python in customer-portal reach this host without asking. Every other workspace keeps asking.');
  const input = dialog.querySelector('input');
  assert.equal(s.document.activeElement === input, true);
  dialog.querySelector('button[type="submit"]').click();
  await s.settle();
  assert.equal(s.calls.some(([kind]) => kind === 'addSandboxHosts'), false, 'an empty field is not sent');
  assert.equal(input.getAttribute('aria-invalid'), 'true');

  input.value = 'api.example.com';
  dialog.querySelector('button[type="submit"]').click();
  await s.settle();
  assert.deepEqual(lastCall(s, 'addSandboxHosts'), [{ hosts: ['api.example.com'], scope: 'workspace', root: ROOT }]);
  assert.equal(Boolean(s.document.querySelector('.host-modal')), true, 'a refusal keeps the dialog open');

  key(s, input, 'Escape');
  await s.settle();
  assert.equal(Boolean(s.document.querySelector('.host-modal')), false);
  assert.equal(s.document.activeElement === add, true);

  answer = { ok: true, hosts: ['api.example.com'] };
  add.click();
  dialog = s.document.querySelector('.host-modal [role="dialog"]');
  dialog.querySelector('input').value = 'api.example.com';
  dialog.querySelector('button[type="submit"]').click();
  await s.settle();
  assert.equal(Boolean(s.document.querySelector('.host-modal')), false, 'saved, it closes');
});

test('Add program… and Edit… open the program dialog for this workspace (#1583)', async (t) => {
  const opened = [];
  const allowanceDialog = { open: (options) => opened.push(options), close() {} };
  const s = await setup(t, { allowanceDialog });
  await s.openFolder();
  await s.openPage();
  const add = addButton(s, 'program');
  assert.equal(text(add), 'Add program…');
  add.click();
  assert.equal(opened.length, 1);
  assert.equal(opened[0].entry, null);
  assert.equal(opened[0].scope, 'workspace');
  assert.deepEqual(opened[0].workspace, { root: ROOT, label: '~/customer-portal' });

  await pick(s, `program-here:${GLAB}`, 'edit');
  assert.equal(opened.length, 2);
  assert.equal(opened[1].entry.path, GLAB, 'the allowance as stored');
  assert.equal(opened[1].entryRoot, ROOT);
});

test('the working mode is set here: the default mode, the sandbox and phone access each have a menu (#1583)', async (t) => {
  const data = sources({
    permissions: { workspaceMode: 'smart', encryptionAvailable: true },
    releases: { available: true, paired: true, released: [] },
  });
  const s = await setup(t, {
    data,
    extra: {
      setWorkspaceMode: () => ({ ok: true }),
      setWorkspaceSandbox: () => ({ ok: true }),
      remote: { setReleased: () => ({ ok: true, released: true }) },
    },
  });
  await s.openFolder();
  await s.openPage();
  menuButtonOf(s, 'mode').click();
  const modes = menuItemsOf(s, 'mode');
  assert.equal(modes.every((item) => item.getAttribute('role') === 'menuitemradio'), true);
  assert.deepEqual(modes.filter((item) => item.getAttribute('aria-checked') === 'true').map((item) => item.dataset.choice), ['mode:smart']);
  modes.find((item) => item.dataset.choice === 'mode:ask-all').click();
  await s.settle();
  assert.deepEqual(lastCall(s, 'setWorkspaceMode'), ['ask-all']);

  assert.deepEqual(choicesOf2(s, 'sandbox'), ['sandbox-off']);
  await pick(s, 'sandbox', 'sandbox-off');
  assert.deepEqual(lastCall(s, 'setWorkspaceSandbox'), [false, ROOT]);

  assert.equal(Boolean(s.row('phone').querySelector('.ws-row__open')), false, 'opened here, paired in the settings');
  await pick(s, 'phone', 'phone-open');
  assert.deepEqual(lastCall(s, 'setReleased'), [ROOT, true]);
});

test('a program of this workspace that is missing leads to its row; Show opens its kind and lands on its menu (#1583)', async (t) => {
  const s = await setup(t);
  await s.openFolder();
  await s.openPage();
  const show = [...s.document.querySelectorAll('.ws-gap button')].find((button) => button.textContent === 'Show');
  assert.equal(Boolean(show), true);
  show.click();
  await s.settle();
  assert.equal(Boolean(s.document.querySelector('.ws-kind[data-kind="shell"]')), true);
  assert.equal(s.document.activeElement === menuButtonOf(s, `program-here:${GLAB}`), true);
});

test('without a sandbox there are no programs or hosts to add (#1583)', async (t) => {
  const base = sources();
  const data = { ...base, overview: { ...base.overview, platformCapabilities: { executionSandbox: false }, sandbox: { isolated: false, status: 'unavailable' } } };
  const s = await setup(t, { data });
  await s.openFolder();
  await s.openPage();
  assert.equal(Boolean(addButton(s, 'program')), false);
  assert.equal(Boolean(addButton(s, 'host')), false);
  assert.equal(Boolean(addButton(s, 'folder')), true, 'folders are read by Snotra itself');
});

test('the German dialog: Überall verfügbar machen, Entfernen, Einrichten … (#1583)', async (t) => {
  const s = await setup(t, { data: scopedSources(), locale: 'de' });
  await s.openFolder();
  await s.openPage();
  menuButtonOf(s, 'host-here:gitlab.example.com').click();
  assert.deepEqual(menuItemsOf(s, 'host-here:gitlab.example.com').map((item) => item.querySelector('.ws-menu__label').textContent),
    ['Entfernen', 'Überall verfügbar machen']);
  menuButtonOf(s, 'host-here:gitlab.example.com').click();
  assert.equal(text(s.openKind('web').querySelector('.ws-group__add')), 'Einrichten …');
  assert.equal(text(addButton(s, 'folder')), 'Ordner hinzufügen …');
  assert.equal(text(addButton(s, 'host')), 'Host hinzufügen …');
});

test('allowances and blocks of this workspace: listed in the settings row, removed from the menu, added in a dialog (#1583)', async (t) => {
  const data = sources({
    permissions: {
      workspaceMode: 'smart',
      workspaceRules: [
        { id: 'r1', effect: 'deny', scope: 'workspace', root: ROOT, tool: null, riskClass: 'write', pathPattern: 'secrets/**' },
        // A remembered command is a rule of this workspace as well: it is removed here too.
        { id: 'c1', effect: 'allow', scope: 'workspace', root: ROOT, tool: 'shell_execute', command: 'npm test' },
      ],
    },
  });
  const s = await setup(t, {
    data,
    extra: {
      removeToolPermissionRule: () => ({ ok: true }),
      addToolPermissionRule: () => ({ ok: false, code: 'cancelled' }),
    },
  });
  await s.openFolder();
  await s.openPage();
  assert.match(text(s.cell('settings')), /Only here: 2 (rules|allowances)/);
  const rule = s.row('rule:r1');
  assert.equal(text(rule.querySelector('.ws-row__name')), 'Class Change');
  assert.equal(text(rule.querySelector('.ws-state')), 'Block');
  assert.equal(rule.querySelector('code.ws-row__desc').textContent, 'secrets/**', 'the pattern reads as code');
  const command = s.row('rule:c1');
  assert.equal(command.querySelector('code.ws-row__desc').textContent, 'npm test');
  assert.equal(text(command.querySelector('.ws-state')), 'Allowance');
  assert.deepEqual(choicesOf2(s, 'rule:c1'), ['remove']);
  assert.deepEqual(choicesOf2(s, 'rule:r1'), ['remove']);
  await pick(s, 'rule:r1', 'remove');
  assert.deepEqual(lastCall(s, 'removeToolPermissionRule'), ['r1']);

  addButton(s, 'rule').click();
  await s.settle();
  const dialog = s.document.querySelector('.ws-rule-dialog');
  assert.equal(dialog.getAttribute('role'), 'dialog');
  assert.equal(dialog.getAttribute('aria-modal'), 'true');
  const pattern = dialog.querySelector('input[type="text"]');
  pattern.value = 'docs/**';
  dialog.dispatchEvent(new s.dom.window.Event('submit', { bubbles: true, cancelable: true }));
  await s.settle();
  const [sent] = lastCall(s, 'addToolPermissionRule');
  assert.equal(sent.scope, 'workspace');
  assert.equal(sent.pathPattern, 'docs/**');
  assert.ok(s.document.querySelector('.ws-rule-dialog'), 'cancelled natively: the dialog stays');
  dialog.dispatchEvent(new s.dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await s.settle();
  assert.equal(s.document.querySelector('.ws-rule-dialog'), null);
  assert.equal(s.document.activeElement === addButton(s, 'rule'), true, 'the keyboard goes back to Add rule…');
});

// ── The setup list (#1584) ──────────────────────────────────────────────────

test('the page says where the workspace was set up from, and what its list asks for that is new', async (t) => {
  const opened = [];
  let answer = {
    ok: true, root: ROOT, file: '.agents/workspace.json', state: 'present', hash: 'a'.repeat(64),
    reviewed: { at: Date.UTC(2026, 11, 21, 12), current: true },
    rows: [{ id: 'folder:../x', kind: 'folder', group: 'grant', isNew: false }, { id: 'tool:read_file', kind: 'tool', group: 'there', isNew: false }],
    pending: 0,
  };
  const s = await setup(t, {
    extra: { reviewSetupList: async (root) => ({ ...answer, root }) },
    openSetupList: (options) => opened.push(options),
  });
  await s.openFolder();
  await s.openPage();
  const strip = () => s.document.querySelector('.ws-setup-list');
  assert.equal(Boolean(strip()), true);
  assert.equal(strip().classList.contains('ws-setup-list--accepted'), true);
  assert.match(text(strip()), /^Set up from the setup list on .*2026\. \.agents\/workspace\.json\s*1 request not granted\.\s*Show list…$/);
  const button = strip().querySelector('button');
  button.click();
  assert.equal(opened.length, 1);
  assert.equal(opened[0].returnTo === button, true, 'the keyboard comes back to the button');
  // A pull brought something new: it waits for the user like a gap.
  answer = { ...answer, pending: 2 };
  s.listeners.permissions.forEach((fn) => fn());
  await s.settle();
  assert.equal(strip().classList.contains('ws-setup-list--pending'), true);
  assert.match(text(strip()), /^2 new requests in the setup list\. \.agents\/workspace\.json\s*Review…$/);
  // A folder without a list has no line.
  answer = { ok: true, root: ROOT, state: 'none' };
  s.listeners.permissions.forEach((fn) => fn());
  await s.settle();
  assert.equal(Boolean(strip()), false);
});
