'use strict';

// The preview's lists of the web, the images, the earlier chats and the MCP
// servers (#1691), through the real host and views, with main as a stand-in.

const test = require('node:test');
const assert = require('node:assert/strict');
const { importRenderer, setupRendererDom } = require('./helpers/dom.js');

async function mount(t, kind, source, { connections = [], webSearch = null, git = {}, prepare = null } = {}) {
  const dom = setupRendererDom();
  const { setLocale } = await importRenderer('i18n.js');
  setLocale('en', { force: true });
  const { createFileViewHost } = await importRenderer('file-views', 'host.js');
  const tool = (name, more) => ({ name, scope: 'everywhere', on: true, ...more });
  const s = {
    calls: [],
    opened: [],
    settings: [],
    dialogs: [],
    prefs: { disabledTools: [] },
    previewHosts: [],
    catalog: [
      { id: 'git', label: 'GitLab', enabled: true, command: 'glab', args: ['mcp', 'serve'] },
      { id: 'wiki', label: 'Wiki', enabled: false, transport: 'http', url: 'https://wiki.example/mcp' },
    ],
    webSearch: webSearch ?? { base: 'tavily', workspace: null, effective: 'tavily', keys: { tavily: true, perplexity: true } },
    tools: [
      tool('web_search', { group: 'web', on: false, reason: 'notConfigured', setup: 'webSearch' }),
      tool('fetch_url', { group: 'web' }),
      tool('search_chats', { group: 'other' }),
      tool('read_chats', { group: 'read', otherWorkspaces: true, scope: 'offHere', on: false }),
      tool('generate_image', { group: 'image', on: false, reason: 'notConfigured', setup: 'imageGeneration' }),
      tool('view_image', { group: 'image' }),
      tool('mcp__git__get_issue', { group: 'mcp', mcpServer: 'git', serverId: 'git', title: 'get_issue', reads: 'name' }),
      tool('mcp__git__add_note', { group: 'mcp', mcpServer: 'git', serverId: 'git', title: 'add_note', reads: 'no' }),
    ],
    servers: [
      { id: 'git', scope: 'everywhere', readOnly: false, available: true, ...git },
      { id: 'wiki', scope: 'off', readOnly: false, available: false },
    ],
  };
  prepare?.(s);
  const note = (name) => async (...args) => { s.calls.push([name, ...args]); return { ok: true }; };
  const api = {
    getSandboxOverview: async () => ({ workspaces: [], global: {} }),
    getChatConfiguration: async () => ({ tools: s.tools, mcpServers: s.servers, workspaceSettings: { webSearch: s.webSearch, previewHosts: s.previewHosts } }),
    htmlPreview: {
      setHosts: async (hosts, allowed) => {
        s.calls.push(['previewHosts', hosts, allowed]);
        s.previewHosts = allowed ? [...s.previewHosts, ...hosts] : s.previewHosts.filter((host) => !hosts.includes(host));
        return { ok: true };
      },
    },
    setWorkspaceSetting: async (request) => {
      s.calls.push(['setting', request]);
      s.webSearch = { ...s.webSearch, workspace: request.value, effective: request.value ?? s.webSearch.base };
      return { ok: true };
    },
    getChatHistory: async () => ({
      activeChatId: 'now',
      sessions: [{ id: 'now', title: 'The open one', updatedAt: 3 }, { id: 'old', title: 'Seeds', updatedAt: 1 }, { id: 'new', title: 'Beds', updatedAt: 2 }],
    }),
    getMcpCatalog: async () => (s.noCatalog ? null : { servers: s.catalog, connections, ...s.catalogMore }),
    saveMcpServer: async (server) => {
      s.calls.push(['save', server]);
      // As the store does it: a saved server goes to the end.
      s.catalog = [...s.catalog.filter((entry) => entry.id !== server.id), { ...s.catalog.find((entry) => entry.id === server.id), enabled: server.enabled }];
      return { ok: true };
    },
    deleteMcpServer: async (id) => {
      s.calls.push(['delete', id]);
      s.catalog = s.catalog.filter((entry) => entry.id !== id);
      return { ok: true };
    },
    getImageGenerationState: async () => ({ available: true, hasApiKey: false, model: 'gpt-image-2' }),
    reloadMcpServers: async () => { s.calls.push(['reload']); return s.reloadAnswer ?? { ok: true }; },
    getUIPrefs: async () => ({ ...s.prefs }),
    setUIPrefs: async (patch) => {
      s.calls.push(['prefs', patch]);
      s.prefs = { ...s.prefs, ...patch };
      return { ...s.prefs };
    },
    setWorkspaceScope: async (request) => {
      s.calls.push(['scope', request]);
      if (request.kind === 'mcpServers' && request.scope === 'readOnly') {
        s.servers[0] = { ...s.servers[0], readOnly: true };
        s.tools = s.tools.map((entry) => (entry.reads === 'no' ? { ...entry, scope: 'readOnly', on: false } : entry));
      }
      return { ok: true };
    },
    onToolPermissionsChanged: () => () => {},
    addSandboxHosts: note('hosts'),
    readFile: async () => ({ content: '' }),
    writeFile: async () => ({ ok: true }),
    readKnowledgeFile: async (ref) => ({ content: '', size: 0, path: `/x/${ref.kind}-${ref.source}`, location: '' }),
    writeKnowledgeFile: async () => ({ ok: true }),
  };
  const host = createFileViewHost({
    api,
    getWorkspaceRoot: () => '/ws',
    openFile: async () => ({ ok: true }),
    openSettings: (request) => s.settings.push(request),
    openChat: (id) => s.opened.push(id),
    dialogs: { mcpServers: () => ({
      open: async ({ onClosed, ...request }) => { s.dialogs.push(request); s.closeDialog = onClosed; return !s.unreadable; },
      openImport: async ({ onClosed }) => { s.dialogs.push('import'); s.closeDialog = onClosed; return !s.unreadable; },
    }) },
  });
  t.after(async () => {
    host.dispose();
    dom.cleanup();
    await dom.window.happyDOM.close();
  });
  s.$ = (selector) => document.querySelector(selector);
  s.$$ = (selector) => [...document.querySelectorAll(selector)];
  s.names = () => s.$$('.rule-entry__name').map((node) => node.textContent);
  s.row = (name) => s.$$('.rule-entry').find((node) => node.querySelector('.rule-entry__name').textContent === name);
  s.titles = () => s.$$('.rule-section__title').map((node) => node.textContent);
  s.press = async (scope, label) => {
    [...scope.querySelectorAll('button')].find((node) => node.textContent === label || node.getAttribute('aria-label') === label).click();
    await s.settle();
  };
  s.settle = async () => {
    for (let i = 0; i < 10; i += 1) await new Promise((resolve) => { setTimeout(resolve, 2); });
  };
  await host.openKnowledge({ kind, source, name: '' });
  await s.settle();
  return s;
}

const providers = (s) => s.$$('.web-provider input').map((node) => [node.value, node.checked, node.disabled]);
const aboutProvider = (s) => s.$('.web-provider .list-choice__about').textContent;

test('the web is one list: searching with its provider, and reading pages', async (t) => {
  const s = await mount(t, 'web', 'workspace');
  assert.equal(s.$('.memory-view__title').textContent, 'Web in this workspace');
  assert.deepEqual(s.titles(), ['Switches for this workspace', 'HTML pages in the preview']);
  assert.deepEqual(s.names(), ['Search the web', 'Read web pages']);
  assert.ok(s.row('Search the web').contains(s.$('.web-provider')), 'the provider belongs to the search');
  assert.equal(s.$('.memory-view__add') === null, true, 'there is nothing to add');
  s.row('Search the web').querySelector('.ds-switch').click();
  await s.settle();
  s.row('Read web pages').querySelector('.ds-switch').click();
  await s.settle();
  assert.deepEqual(s.calls.map(([, request]) => [request.names, request.scope]), [[['web_search'], 'offHere'], [['fetch_url'], 'offHere']]);
});

test('the search provider is chosen for this workspace (#1696)', async (t) => {
  const s = await mount(t, 'web', 'workspace');
  assert.deepEqual(providers(s), [['tavily', true, false], ['perplexity', false, false]]);
  assert.equal(aboutProvider(s), '', 'both have a key: nothing to say');
  s.$('.web-provider input[value="perplexity"]').focus();
  s.$('.web-provider input[value="perplexity"]').click();
  await s.settle();
  assert.deepEqual(s.calls, [['setting', { root: '/ws', key: 'webSearchProvider', value: 'perplexity' }]]);
  assert.deepEqual(providers(s), [['tavily', false, false], ['perplexity', true, false]]);
  assert.equal(document.activeElement === s.$('.web-provider input[value="perplexity"]'), true, 'the keyboard stays');
  s.$('.web-provider input[value="tavily"]').click();
  await s.settle();
  assert.deepEqual(s.calls.at(-1), ['setting', { root: '/ws', key: 'webSearchProvider', value: 'tavily' }], 'said outright, whatever a default may be');
});

test('a provider without a key cannot be chosen, and says so', async (t) => {
  const s = await mount(t, 'web', 'workspace', { webSearch: { base: 'tavily', workspace: null, effective: 'tavily', keys: { tavily: true, perplexity: false } } });
  assert.deepEqual(providers(s), [['tavily', true, false], ['perplexity', false, true]]);
  assert.equal(aboutProvider(s), 'There is no key for Perplexity.');
  s.$('.web-provider__keys').click();
  assert.deepEqual(s.settings, [{ menu: 'settings.keys', panel: 'keys', target: 'heading-web-search' }]);
});

test('a provider whose key went stays chosen and says that the search does not work', async (t) => {
  const s = await mount(t, 'web', 'workspace', { webSearch: { base: 'tavily', workspace: 'perplexity', effective: 'perplexity', keys: { tavily: true, perplexity: false } } });
  assert.deepEqual(providers(s), [['tavily', false, false], ['perplexity', true, false]]);
  assert.equal(aboutProvider(s), 'There is no key for Perplexity, so Snotra cannot search here.');
});

test('the images: creating and looking at them, a switch each, and what they are created with', async (t) => {
  const s = await mount(t, 'images', 'workspace');
  assert.deepEqual(s.names(), ['Create images', 'View images', 'Image model']);
  assert.deepEqual(s.$$('.rule-entry input').map((node) => node.checked), [true, true]);
  assert.match(s.row('Create images').textContent, /Not set up yet/);
  assert.match(s.row('Image model').textContent, /gpt-image-2 · Key missing/);
  await s.press(s.row('Image model'), 'Set up…');
  assert.deepEqual(s.settings, [{ menu: 'settings.models', panel: 'models', target: 'heading-image-generation' }]);
});

test('the chats of the workspace are listed below the switches, without the open one', async (t) => {
  const s = await mount(t, 'chats', 'workspace');
  assert.deepEqual(s.titles(), ['Switches for this workspace', 'Earlier chats']);
  assert.deepEqual(s.names(), ['Search chats of this workspace', 'Read chats of other workspaces', 'Beds', 'Seeds'], 'newest first');
  const others = s.row('Read chats of other workspaces').querySelector('input');
  assert.equal(others.checked, false);
  others.click();
  await s.settle();
  assert.deepEqual(s.calls, [['scope', { root: '/ws', kind: 'tools', names: ['read_chats'], scope: 'here' }]], 'granted, not only no longer left out');
  s.row('Seeds').querySelector('button.rule-entry__name').click();
  assert.deepEqual(s.opened, ['old']);
});

const switchOf = (s, name) => s.row(name).querySelector(':scope > .ds-switch');
const accessOf = (s, name) => s.row(name).querySelector('.rule-entry__access');
const linesOf = (s, name) => [...s.row(name).querySelectorAll('.rule-entry__desc')].map((node) => node.textContent);

test('the MCP servers of the workspace: a switch for each global one, its own, and what is set up besides', async (t) => {
  const s = await mount(t, 'mcp', 'workspace');
  s.catalog.push({ id: 'desk', label: 'Desk', enabled: false, command: 'desk-mcp', args: [] });
  s.servers.push({ id: 'desk', scope: 'here', readOnly: false, available: true });
  await s.press(s.row('Wiki'), 'Add');
  assert.deepEqual(s.calls.pop(), ['scope', { root: '/ws', kind: 'mcpServers', names: ['wiki'], scope: 'here' }], 'for this workspace alone');
  assert.equal(s.$('.memory-view__title').textContent, 'MCP servers in this workspace');
  assert.deepEqual(s.titles(), ['Switches for this workspace', 'MCP servers of this workspace', 'Set up, not used here']);
  assert.deepEqual(s.names(), ['GitLab', 'Desk', 'Wiki']);
  assert.equal(switchOf(s, 'GitLab').checked, true);
  assert.deepEqual([switchOf(s, 'Desk') === null, switchOf(s, 'Wiki') === null], [true, true], 'what is its own has no switch');
  assert.deepEqual(linesOf(s, 'Wiki'), ['https://wiki.example/mcp']);
  assert.equal(accessOf(s, 'Wiki') === null, true, 'one that is not used goes nowhere');
  switchOf(s, 'GitLab').click();
  await s.settle();
  assert.deepEqual(s.calls, [['scope', { root: '/ws', kind: 'mcpServers', names: ['git'], scope: 'offHere' }]]);
});

test('how far a server goes is the same switch the folders have', async (t) => {
  const s = await mount(t, 'mcp', 'workspace');
  assert.equal(accessOf(s, 'GitLab').textContent, 'Read & write');
  accessOf(s, 'GitLab').querySelector('input').focus();
  accessOf(s, 'GitLab').querySelector('input').click();
  await s.settle();
  assert.equal(s.calls.at(-1)[1].scope, 'readOnly');
  assert.equal(accessOf(s, 'GitLab').textContent, 'Read only');
  assert.deepEqual(linesOf(s, 'GitLab'), ['Starts when a chat needs it', '1 of 2 tools on']);
  assert.equal(document.activeElement === accessOf(s, 'GitLab').querySelector('input'), true, 'the keyboard stays');
  accessOf(s, 'GitLab').querySelector('input').click();
  await s.settle();
  assert.equal(s.calls.at(-1)[1].scope, 'inherit');
});

test('a server that is off here says what it comes back with', async (t) => {
  const s = await mount(t, 'mcp', 'workspace', { git: { scope: 'offHere', available: false, readOnly: true, reads: [] } });
  assert.deepEqual(linesOf(s, 'GitLab'), ['Off. When Snotra needs it here, it asks you.', 'It comes back with its reading tools only.']);
  switchOf(s, 'GitLab').click();
  await s.settle();
  assert.equal(s.calls.at(-1)[1].scope, 'follow', 'what was chosen about reading stays');
});

test('the tools of a server are switched one by one, below its row', async (t) => {
  const s = await mount(t, 'mcp', 'workspace');
  assert.equal(s.$('.ws-reach__tool'), null, 'folded to begin with');
  s.row('GitLab').querySelector('.ws-reach__toggle').click();
  assert.equal(s.$('.ws-reach__title').textContent, 'Tools: 2 of 2 on');
  s.$('.ws-reach__tool input').click();
  await s.settle();
  assert.deepEqual(s.calls, [['scope', { root: '/ws', kind: 'tools', names: ['mcp__git__add_note'], scope: 'offHere' }]]);
  assert.ok(s.$('.ws-reach__tool'), 'they stay open');
});

test('a server of this workspace alone goes to every one, out of use, or away for good', async (t) => {
  const own = async () => {
    const s = await mount(t, 'mcp', 'workspace', { git: { scope: 'here' }, prepare: (state) => { state.catalog[0].enabled = false; } });
    assert.deepEqual(s.titles(), ['MCP servers of this workspace', 'Set up, not used here']);
    assert.equal(switchOf(s, 'GitLab') === null, true);
    return s;
  };
  const promoted = await own();
  await promoted.press(promoted.row('GitLab'), 'Allow in every workspace: GitLab');
  assert.deepEqual(promoted.calls.map(([name, request]) => [name, request.enabled ?? request.scope]), [['save', true], ['scope', 'follow']]);
  assert.match(promoted.$('.memory-view__notice').textContent, /GitLab now holds in every workspace/);

  const s = await own();
  s.row('GitLab').querySelector('[aria-label="Remove: GitLab"]').click();
  assert.deepEqual([...s.row('GitLab').querySelectorAll('.rule-entry__ask button')].map((node) => node.textContent), ['Stop using it', 'Remove', 'Cancel']);
  await s.press(s.row('GitLab'), 'Stop using it');
  assert.deepEqual(s.calls, [['scope', { root: '/ws', kind: 'mcpServers', names: ['git'], scope: 'follow' }]]);
  s.row('GitLab').querySelector('[aria-label="Remove: GitLab"]').click();
  await s.press(s.row('GitLab').querySelector('.rule-entry__ask'), 'Remove');
  assert.deepEqual(s.calls.at(-1), ['delete', 'git']);
});

test('the global MCP servers: what is set up, which tools each offers, and no switch for whether it is used', async (t) => {
  const s = await mount(t, 'mcp', 'user');
  assert.equal(s.$('.memory-view__title').textContent, 'Global MCP servers');
  assert.deepEqual(s.titles(), ['Set up, not in every workspace']);
  assert.deepEqual(s.names(), ['GitLab', 'Wiki']);
  assert.deepEqual([switchOf(s, 'GitLab') === null, switchOf(s, 'Wiki') === null], [true, true]);
  assert.deepEqual([linesOf(s, 'GitLab'), linesOf(s, 'Wiki')], [['glab mcp serve'], ['https://wiki.example/mcp']]);
  assert.equal(s.$('.rule-entry__access') === null, true, 'read only is a workspace\'s own choice');
  s.row('GitLab').querySelector('.ws-reach__toggle').click();
  assert.equal(s.$('.ws-reach__title').textContent, 'Offered: 2 of 2');
  const tool = () => s.$('.ws-reach__tool input');
  assert.equal(tool().getAttribute('aria-label'), 'Offer the tool add_note');
  tool().click();
  await s.settle();
  assert.deepEqual(s.calls, [['prefs', { disabledTools: ['mcp__git__add_note'] }]]);
  assert.ok(linesOf(s, 'GitLab').includes('1 of 2 tools offered'));
  tool().click();
  await s.settle();
  assert.deepEqual(s.calls.at(-1), ['prefs', { disabledTools: [] }]);
});

test('a server that is not in every workspace says where it is, and comes into all of them', async (t) => {
  const s = await mount(t, 'mcp', 'user', { prepare: (state) => { state.prefs.workspaceScopes = { '/home/me/garden': { mcpServers: { on: ['wiki'], off: [] } } }; } });
  assert.deepEqual(linesOf(s, 'Wiki'), ['https://wiki.example/mcp', 'Only in garden']);
  await s.press(s.row('Wiki'), 'Allow in every workspace');
  const [name, saved] = s.calls.at(-1);
  assert.deepEqual([name, saved.id, saved.enabled, saved.url], ['save', 'wiki', true, 'https://wiki.example/mcp'], 'all else as stored');
  assert.deepEqual(s.titles(), [], 'both are in every workspace now');
  s.row('GitLab').querySelector('[aria-label="Remove: GitLab"]').click();
  await s.press(s.row('GitLab'), 'Stop using it');
  assert.deepEqual([s.calls.at(-1)[1].id, s.calls.at(-1)[1].enabled], ['git', false]);
  assert.deepEqual(s.names(), ['Wiki', 'GitLab'], 'set up still, and in no workspace by itself');
});

test('preferences that cannot be read switch no tool off', async (t) => {
  const s = await mount(t, 'mcp', 'user');
  s.row('GitLab').querySelector('.ws-reach__toggle').click();
  s.prefs = {};
  s.$('.ws-reach__tool input').click();
  await s.settle();
  assert.deepEqual(s.calls, [], 'nothing written over what is not known');
  assert.equal(s.$('.memory-view__notice').textContent, 'The change could not be made.');
});

test('a global server is kept for this workspace only, or removed, after a question', async (t) => {
  const s = await mount(t, 'mcp', 'user');
  s.row('GitLab').querySelector('[aria-label="Allow in this workspace only: GitLab"]').click();
  assert.deepEqual(s.calls, [], 'asked first');
  s.$('[data-focus-key="yes:mcp:git:0"]').click();
  await s.settle();
  assert.deepEqual(s.calls.map(([name, request]) => [name, request.enabled ?? request.scope]), [['scope', 'here'], ['save', false]], 'on here before it is off elsewhere');
  s.row('Wiki').querySelector('[aria-label="Remove: Wiki"]').click();
  assert.match(s.$('.rule-entry__ask').textContent, /credentials are gone/);
  s.$('[data-focus-key="yes:mcp:wiki:0"]').click();
  await s.settle();
  assert.deepEqual(s.calls.at(-1), ['delete', 'wiki']);
  assert.deepEqual(s.names(), ['GitLab']);
});

test('a name opens the dialog of its server, Add the one for a new one: from a workspace only for that one', async (t) => {
  const s = await mount(t, 'mcp', 'workspace');
  await s.press(s.row('GitLab'), 'GitLab');
  assert.deepEqual(s.dialogs, [{ id: 'git', addHost: '', only: null }], 'one that is there is the same everywhere');
  await s.press(s.$('.memory-view__page'), 'Set up a server');
  assert.deepEqual(s.dialogs.at(-1), { id: '', addHost: '', only: { root: '/ws' } });
  s.catalog.push({ id: 'desk', label: 'Desk', enabled: false, command: 'desk-mcp', args: [] });
  await s.closeDialog();
  assert.equal(s.names().includes('Desk'), true, 'closed, the list shows what it did');
  assert.equal(document.activeElement?.dataset.focusKey, 'add', 'and the keyboard is back');

  const all = await mount(t, 'mcp', 'user');
  await all.press(all.$('.memory-view__page'), 'Set up a server');
  assert.deepEqual(all.dialogs, [{ id: '', addHost: '', only: null }], 'global: for every workspace');
});

test('a dialog that cannot open says so, from the name and from the last line', async (t) => {
  const s = await mount(t, 'mcp', 'user');
  s.unreadable = true;
  const said = {};
  for (const [what, scope, label] of [['add', '.memory-view__page', 'Set up a server'], ['import', '.memory-view__page', 'Import servers'], ['name', '.memory-view__page', 'GitLab']]) {
    s.$('.memory-view__notice').replaceChildren();
    await s.press(s.$(scope), label);
    said[what] = s.$('.memory-view__notice').textContent;
  }
  assert.deepEqual(Object.entries(said).filter(([, words]) => !words).map(([what]) => what), []);
});

test('Import and Reload stand in the global list alone (#1696)', async (t) => {
  const s = await mount(t, 'mcp', 'user');
  await s.press(s.$('.memory-view__page'), 'Import servers');
  assert.deepEqual(s.dialogs, ['import']);
  await s.press(s.$('.memory-view__page'), 'Reload the servers');
  assert.deepEqual(s.calls, [['reload']]);
  assert.match(s.$('.memory-view__notice').textContent, /^Reloaded\./);
  s.reloadAnswer = { ok: false, error: { key: 'settings.mcp.reloadFailed' } };
  await s.press(s.$('.memory-view__page'), 'Reload the servers');
  assert.equal(s.$('.memory-view__notice').classList.contains('is-error'), true);
  const here = await mount(t, 'mcp', 'workspace');
  assert.deepEqual(here.$$('.memory-view__add').map((node) => node.textContent), ['Set up a server']);
  assert.equal(here.$('.rule-action') === null, true);
});

test('no server yet, one that was not handed over, tools left out, a list that cannot be read: each is said', async (t) => {
  const mounted = (source, prepare) => mount(t, 'mcp', source, { prepare });
  const none = await mounted('user', (state) => { state.catalog = []; state.servers = []; });
  assert.equal(none.$('.rule-section__empty').textContent, 'None set up yet.');
  assert.equal(none.$('.rule-action') === null, true, 'nothing to reload');
  const own = await mounted('workspace', (state) => { state.catalog = []; state.servers = []; });
  assert.match(own.$('.rule-section__empty').textContent, /^None yet\. A server that stands here/);
  const notes = (s) => s.$$('.memory-view__blocked').map((node) => node.textContent).join(' ');
  const partly = await mounted('user', (state) => { state.catalogMore = { loadFailed: true, skippedTools: [{ serverId: 'git', name: 'a_very_long_name' }] }; });
  assert.match(notes(partly), /could not be handed to the running app/);
  assert.match(notes(partly), /git\/a_very_long_name/);
  assert.equal(partly.names().length, 2, 'the list itself is shown');
  const broken = await mounted('user', (state) => { state.noCatalog = true; });
  assert.equal(notes(broken), 'Part of this could not be read.');
});

test('a server that failed says why in both lists, on top and with the sign that led to it', async (t) => {
  const connections = [{ serverId: 'wiki', state: 'failed', error: 'connect ECONNREFUSED' }];
  for (const source of ['workspace', 'user']) {
    const s = await mount(t, 'mcp', source, { connections, prepare: (state) => {
      state.catalog[1].enabled = true;
      state.servers[1] = { id: 'wiki', scope: 'everywhere', readOnly: false, available: true };
    } });
    assert.deepEqual(s.names(), ['Wiki', 'GitLab'], source);
    const alert = s.row('Wiki').querySelector('.rule-entry__alert');
    assert.ok(alert.querySelector('svg'));
    assert.match(alert.textContent, /ECONNREFUSED/);
  }
});

test('a local server that runs with full rights, or was refused a host, says so in both lists (#1272)', async (t) => {
  const isolated = { isolated: true, refusedHosts: ['api.gitlab.com:443'], refusedFiles: [] };
  for (const source of ['workspace', 'user']) {
    const s = await mount(t, 'mcp', source, { connections: [{ serverId: 'git', state: 'ready', toolCount: 2, isolation: isolated }] });
    assert.match(s.row('GitLab').textContent, /api\.gitlab\.com/, source);
    await s.press(s.row('GitLab'), 'Allow host…');
    assert.deepEqual([s.dialogs.at(-1).id, s.dialogs.at(-1).addHost], ['git', 'api.gitlab.com']);
    const open = await mount(t, 'mcp', source, { connections: [{ serverId: 'git', state: 'ready', toolCount: 2, isolation: { isolated: false, reason: 'off' } }] });
    assert.match(open.row('GitLab').querySelector('.mcp-isolation--off').textContent, /[Nn]ot isolated/);
  }
});

test('the web list has the servers HTML pages may load from, and takes one back with an undo (#1709)', async (t) => {
  const s = await mount(t, 'web', 'workspace', { prepare: (state) => { state.previewHosts = ['tiles.example.org']; } });
  assert.ok(s.titles().includes('HTML pages in the preview'), s.titles().join());
  await s.press(s.row('tiles.example.org'), 'Remove: tiles.example.org');
  assert.deepEqual(s.calls.at(-1), ['previewHosts', ['tiles.example.org'], false]);
  assert.match(document.body.textContent, /None yet\. When a page needs another server/);
  await s.press(document, 'Undo');
  assert.deepEqual(s.calls.at(-1), ['previewHosts', ['tiles.example.org'], true]);
});
