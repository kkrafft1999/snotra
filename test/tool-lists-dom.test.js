'use strict';

// The preview's lists of the web, the images, the earlier chats and the MCP
// servers (#1691), through the real host and views, with main as a stand-in.

const test = require('node:test');
const assert = require('node:assert/strict');
const { importRenderer, setupRendererDom } = require('./helpers/dom.js');

async function mount(t, kind, source, { connections = [], webSearch = null, git = {} } = {}) {
  const dom = setupRendererDom();
  const { setLocale } = await importRenderer('i18n.js');
  setLocale('en', { force: true });
  const { createFileViewHost } = await importRenderer('file-views', 'host.js');
  const tool = (name, more) => ({ name, scope: 'everywhere', on: true, ...more });
  const s = {
    calls: [],
    opened: [],
    settings: [],
    prefs: { disabledTools: [] },
    catalog: [
      { id: 'git', label: 'GitLab', enabled: true, command: 'glab', args: ['mcp', 'serve'] },
      { id: 'wiki', label: 'Wiki', enabled: false, transport: 'http', url: 'https://wiki.example/mcp' },
    ],
    webSearch: webSearch ?? { base: 'tavily', workspace: null, effective: 'tavily', keys: { tavily: true, perplexity: true } },
    tools: [
      tool('web_search', { group: 'web', on: false, reason: 'notConfigured', setup: 'webSearch' }),
      tool('fetch_url', { group: 'web' }),
      tool('search_chats', { group: 'other' }),
      tool('mcp__git__get_issue', { group: 'mcp', mcpServer: 'git', serverId: 'git', title: 'get_issue', reads: 'name' }),
      tool('mcp__git__add_note', { group: 'mcp', mcpServer: 'git', serverId: 'git', title: 'add_note', reads: 'no' }),
    ],
    servers: [
      { id: 'git', scope: 'everywhere', readOnly: false, available: true, ...git },
      { id: 'wiki', scope: 'off', readOnly: false, available: false },
    ],
  };
  const note = (name) => async (...args) => { s.calls.push([name, ...args]); return { ok: true }; };
  const api = {
    getSandboxOverview: async () => ({ workspaces: [], global: {} }),
    getChatConfiguration: async () => ({ tools: s.tools, mcpServers: s.servers, workspaceSettings: { webSearch: s.webSearch } }),
    setWorkspaceSetting: async (request) => {
      s.calls.push(['setting', request]);
      s.webSearch = { ...s.webSearch, workspace: request.value, effective: request.value ?? s.webSearch.base };
      return { ok: true };
    },
    getChatHistory: async () => ({
      activeChatId: 'now',
      sessions: [{ id: 'now', title: 'The open one', updatedAt: 3 }, { id: 'old', title: 'Seeds', updatedAt: 1 }, { id: 'new', title: 'Beds', updatedAt: 2 }],
    }),
    getMcpCatalog: async () => ({ servers: s.catalog, connections }),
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
  assert.equal(s.$('.memory-view__title').textContent, 'Web');
  assert.deepEqual(s.names(), ['Search the web', 'Read web pages']);
  assert.ok(s.row('Search the web').contains(s.$('.web-provider')), 'the provider belongs to the search');
  assert.equal(s.$('.memory-view__add'), null, 'there is nothing to add');
  s.row('Search the web').querySelector('.ds-switch').click();
  await s.settle();
  s.row('Read web pages').querySelector('.ds-switch').click();
  await s.settle();
  assert.deepEqual(s.calls.map(([, request]) => [request.names, request.scope]), [[['web_search'], 'offHere'], [['fetch_url'], 'offHere']]);
});

test('the search provider is chosen for this workspace, and the default is no choice of its own', async (t) => {
  const s = await mount(t, 'web', 'workspace');
  assert.deepEqual(providers(s), [['tavily', true, false], ['perplexity', false, false]]);
  assert.equal(aboutProvider(s), 'The default for every workspace.');
  s.$('.web-provider input[value="perplexity"]').focus();
  s.$('.web-provider input[value="perplexity"]').click();
  await s.settle();
  assert.deepEqual(s.calls, [['setting', { root: '/ws', key: 'webSearchProvider', value: 'perplexity' }]]);
  assert.deepEqual(providers(s), [['tavily', false, false], ['perplexity', true, false]]);
  assert.equal(aboutProvider(s), 'In this workspace only. The default for every workspace is Tavily.');
  assert.equal(document.activeElement === s.$('.web-provider input[value="perplexity"]'), true, 'the keyboard stays');
  s.$('.web-provider input[value="tavily"]').click();
  await s.settle();
  assert.deepEqual(s.calls.at(-1), ['setting', { root: '/ws', key: 'webSearchProvider', value: null }]);
});

test('a provider without a key cannot be chosen, and says so', async (t) => {
  const s = await mount(t, 'web', 'workspace', { webSearch: { base: 'tavily', workspace: null, effective: 'tavily', keys: { tavily: true, perplexity: false } } });
  assert.deepEqual(providers(s), [['tavily', true, false], ['perplexity', false, true]]);
  assert.equal(aboutProvider(s), 'The default for every workspace. There is no key for Perplexity.');
  s.$('.web-provider__keys').click();
  assert.deepEqual(s.settings, [{ panel: 'tools', target: 'heading-web-search' }]);
});

test('a provider whose key went stays chosen and says that the search does not work', async (t) => {
  const s = await mount(t, 'web', 'workspace', { webSearch: { base: 'tavily', workspace: 'perplexity', effective: 'perplexity', keys: { tavily: true, perplexity: false } } });
  assert.deepEqual(providers(s), [['tavily', false, false], ['perplexity', true, false]]);
  assert.equal(aboutProvider(s), 'There is no key for Perplexity, so Snotra cannot search here.');
});

test('the chats of the workspace are listed below the switch, without the open one', async (t) => {
  const s = await mount(t, 'chats', 'workspace');
  assert.deepEqual(s.names().slice(1), ['Beds', 'Seeds'], 'newest first');
  s.row('Seeds').querySelector('button.rule-entry__name').click();
  assert.deepEqual(s.opened, ['old']);
});

const switchOf = (s, name) => s.row(name).querySelector(':scope > .ds-switch');
const accessOf = (s, name) => s.row(name).querySelector('.rule-entry__access');
const linesOf = (s, name) => [...s.row(name).querySelectorAll('.rule-entry__desc')].map((node) => node.textContent);
const MCP_PLACE = { panel: 'tools', target: 'heading-mcp-servers' };

test('the MCP servers of the workspace: every one, with the switch it has here', async (t) => {
  const s = await mount(t, 'mcp', 'workspace');
  assert.equal(s.$('.memory-view__title').textContent, 'MCP servers of this workspace');
  assert.deepEqual(s.names(), ['GitLab', 'Wiki'], 'one that is off is listed as well');
  assert.deepEqual([switchOf(s, 'GitLab').checked, switchOf(s, 'Wiki').checked], [true, false]);
  assert.deepEqual(linesOf(s, 'Wiki'), ['Off globally']);
  assert.equal(accessOf(s, 'Wiki'), null, 'one that is off goes nowhere');
  switchOf(s, 'GitLab').click();
  await s.settle();
  switchOf(s, 'Wiki').click();
  await s.settle();
  assert.deepEqual(s.calls, [
    ['scope', { root: '/ws', kind: 'mcpServers', names: ['git'], scope: 'offHere' }],
    ['scope', { root: '/ws', kind: 'mcpServers', names: ['wiki'], scope: 'here' }],
  ]);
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
  assert.deepEqual(linesOf(s, 'GitLab'), ['Off in this workspace', 'It comes back with its reading tools only.']);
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

test('a server on only here can go to every workspace', async (t) => {
  const s = await mount(t, 'mcp', 'workspace', { git: { scope: 'here' } });
  s.catalog[0].enabled = false;
  assert.ok(linesOf(s, 'GitLab').includes('On in this workspace only'));
  s.row('GitLab').querySelector('[aria-label="Allow in every workspace: GitLab"]').click();
  await s.settle();
  assert.deepEqual(s.calls.map(([name, request]) => [name, request.enabled ?? request.scope]), [['save', true], ['scope', 'follow']]);
  assert.match(s.$('.memory-view__notice').textContent, /GitLab now holds in every workspace/);
});

test('the global MCP servers: the switch, the tools and the way out hold for every workspace', async (t) => {
  const s = await mount(t, 'mcp', 'user');
  assert.equal(s.$('.memory-view__title').textContent, 'Global MCP servers');
  assert.deepEqual([switchOf(s, 'GitLab').checked, switchOf(s, 'Wiki').checked], [true, false]);
  assert.deepEqual([linesOf(s, 'GitLab'), linesOf(s, 'Wiki')], [['glab mcp serve'], ['https://wiki.example/mcp']]);
  assert.equal(s.$('.rule-entry__access'), null, 'read only is a workspace\'s own choice');
  s.row('GitLab').querySelector('.ws-reach__toggle').click();
  s.$('.ws-reach__tool input').click();
  await s.settle();
  assert.deepEqual(s.calls, [['prefs', { disabledTools: ['mcp__git__add_note'] }]]);
  assert.ok(linesOf(s, 'GitLab').includes('1 of 2 tools are on globally.'));
  s.$('.ws-reach__tool input').click();
  await s.settle();
  assert.deepEqual(s.calls.at(-1), ['prefs', { disabledTools: [] }]);
  switchOf(s, 'Wiki').click();
  await s.settle();
  assert.deepEqual([s.calls.at(-1)[1].id, s.calls.at(-1)[1].enabled, s.calls.at(-1)[1].url], ['wiki', true, 'https://wiki.example/mcp'], 'all else as stored');
  switchOf(s, 'GitLab').click();
  await s.settle();
  assert.deepEqual(s.names(), ['GitLab', 'Wiki'], 'a row stays where it is');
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
  s.$('[data-focus-key="yes:mcp:git"]').click();
  await s.settle();
  assert.deepEqual(s.calls.map(([name, request]) => [name, request.enabled ?? request.scope]), [['scope', 'here'], ['save', false]], 'on here before it is off elsewhere');
  s.row('Wiki').querySelector('[aria-label="Remove: Wiki"]').click();
  assert.match(s.$('.rule-entry__ask').textContent, /credentials are gone/);
  s.$('[data-focus-key="yes:mcp:wiki"]').click();
  await s.settle();
  assert.deepEqual(s.calls.at(-1), ['delete', 'wiki']);
  assert.deepEqual(s.names(), ['GitLab']);
});

test('a name opens the dialog of its server, and the last line the one for a new one', async (t) => {
  const s = await mount(t, 'mcp', 'workspace');
  s.row('GitLab').querySelector('button.rule-entry__name').click();
  s.$('.memory-view__add').click();
  await s.settle();
  assert.deepEqual(s.settings, [{ ...MCP_PLACE, mcpServer: 'git' }, { ...MCP_PLACE, mcpServer: '' }]);
});

test('a server that failed says why, with the sign that led to it', async (t) => {
  const s = await mount(t, 'mcp', 'workspace', { connections: [{ serverId: 'git', state: 'failed', error: 'spawn glab ENOENT' }] });
  const alert = s.row('GitLab').querySelector('.rule-entry__alert');
  assert.ok(alert.querySelector('svg'));
  assert.ok(alert.textContent.length > 0);
});
