// The workspace page (#1579) and its field (#1682) on the real markup, with
// main faked: every source answers from memory. Shared by the DOM tests of
// both.

const { importRenderer, setupRendererDom, flush } = require('./dom.js');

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
        { level: 'workspace', enabled: true, available: true, files: [{ source: 'workspace', name: 'frontend', description: 'Frontend conventions', on: true }] },
        { level: 'user', enabled: true, available: true, files: [{ source: 'user-snotra', name: 'writing', description: 'How I write', on: false }] },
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
  extra = {}, allowanceDialog = null, openSetupList = null, withPanel = false, persist = undefined, openFile = null, shownFile = undefined,
} = {}) {
  const dom = setupRendererDom();
  let dialog = null;
  let kitPanel = null;
  t.after(() => {
    // A page left open would still listen when a later test changes the language.
    dialog?.close({ returnFocus: false });
    kitPanel?.close();
    dom.cleanup();
  });
  // Released, not only closed (#1654): `window.close()` keeps every window of
  // this file in memory, and fifty of them ran the macOS runner out of heap.
  t.after(() => dom.window.happyDOM.close());
  const { setLocale } = await importRenderer('i18n.js');
  setLocale(locale, { force: true });
  const { initFileTree } = await importRenderer('components', 'FileTree.js');
  const { createWorkspacePage } = await importRenderer('components', 'WorkspacePage.js');
  const { initWorkspaceDialog } = await importRenderer('components', 'WorkspaceDialog.js');
  const { initKitPanel } = await importRenderer('components', 'KitPanel.js');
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
    getOpenWorkspaceKit: async () => ({ ok: true, root: appStore.rootPath, own: current.own || [], offEverywhere: current.offEverywhere || [] }),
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
      openFile,
      shownFile,
    })
    : null;
  dialog = page ? initWorkspaceDialog({ page, getRoot: () => appStore.rootPath }) : null;
  // The same page above the file tree (#1690).
  kitPanel = withPanel ? initKitPanel({ api, page, getRoot: () => appStore.rootPath, persist }) : null;
  let revealed = 0;
  const tree = initFileTree({
    api,
    appStore,
    workspaceDialog: dialog,
    kitPanel,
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
    api,
    document,
    tree,
    dialog,
    kitPanel,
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
      document.getElementById('btn-toggle-sidebar').focus();
      tree.openWorkspaceList();
      await settle();
      return document.querySelector('#rooms-preview [data-action="change"]');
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
  // `AGENTS.md` stands among the rules (#1696).
  if (/^(agents|rules:|rule:(workspace|user):)/.test(id)) return 'rules';
  if (/^(mcp|skill|memory)/.test(id)) return /^(mcp|skill|memory)/.exec(id)[1];
  return 'settings';
}

const text = (node) => (node?.textContent || '').replace(/\s+/g, ' ').trim();

module.exports = { ROOT, OTHER, GLAB, GIT, sources, setup, text };
