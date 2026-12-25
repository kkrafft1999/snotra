'use strict';

// The preview's lists of the web, the images, the earlier chats and the MCP
// servers (#1691), through the real host and views, with main as a stand-in.

const test = require('node:test');
const assert = require('node:assert/strict');
const { importRenderer, setupRendererDom } = require('./helpers/dom.js');

async function mount(t, kind, source, { connections = [], webSearch = null } = {}) {
  const dom = setupRendererDom();
  const { setLocale } = await importRenderer('i18n.js');
  setLocale('en', { force: true });
  const { createFileViewHost } = await importRenderer('file-views', 'host.js');
  const tool = (name, more) => ({ name, scope: 'everywhere', on: true, ...more });
  const s = {
    calls: [],
    opened: [],
    settings: [],
    webSearch: webSearch ?? { base: 'tavily', workspace: null, effective: 'tavily', keys: { tavily: true, perplexity: true } },
    tools: [
      tool('web_search', { group: 'web', on: false, reason: 'notConfigured', setup: 'webSearch' }),
      tool('fetch_url', { group: 'web' }),
      tool('search_chats', { group: 'other' }),
      tool('mcp__git__read', { group: 'mcp', mcpServer: 'git', serverId: 'git', title: 'read', reads: true }),
    ],
    servers: [
      { id: 'git', scope: 'everywhere', readOnly: false, available: true },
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
    getMcpCatalog: async () => ({ servers: [{ id: 'git', label: 'GitLab', enabled: true }, { id: 'wiki', label: 'Wiki', enabled: false }], connections }),
    setWorkspaceScope: async (request) => {
      s.calls.push(['scope', request]);
      if (request.kind === 'mcpServers' && request.scope === 'readOnly') s.servers[0] = { ...s.servers[0], readOnly: true };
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
const aboutProvider = (s) => s.$('.web-provider__about').textContent;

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

test('MCP servers stand in the list of what they may do here', async (t) => {
  const all = await mount(t, 'mcp', 'all');
  assert.equal(all.$('.memory-view__title').textContent, 'MCP servers with all tools');
  assert.deepEqual(all.names(), ['GitLab']);
  all.$('.memory-view__add').click();
  await all.settle();
  assert.deepEqual(all.settings, [{ panel: 'tools', target: 'heading-mcp-servers' }]);
});

test('a server whose reach is changed stays in place and says where it stands now', async (t) => {
  const s = await mount(t, 'mcp', 'all');
  s.$('input[data-focus-key="reach:mcp:git:read"]').click();
  await s.settle();
  assert.equal(s.calls.at(-1)[1].scope, 'readOnly');
  assert.deepEqual(s.names(), ['GitLab']);
  assert.match(s.row('GitLab').textContent, /Now listed under “Read only”/);
});

test('a server that is off everywhere offers its way in, in sight', async (t) => {
  const s = await mount(t, 'mcp', 'off');
  assert.deepEqual(s.names(), ['Wiki']);
  assert.equal(s.$('.ws-reach'), null, 'nothing to set how far');
  const way = s.row('Wiki').querySelector('.rule-entry__link.is-shown');
  assert.equal(way.textContent, 'On here only');
  way.click();
  await s.settle();
  assert.deepEqual(s.calls, [['scope', { root: '/ws', kind: 'mcpServers', names: ['wiki'], scope: 'here' }]]);
});

test('a server that failed says why, with the sign that led to it', async (t) => {
  const s = await mount(t, 'mcp', 'all', { connections: [{ serverId: 'git', state: 'failed', error: 'spawn glab ENOENT' }] });
  const alert = s.row('GitLab').querySelector('.rule-entry__alert');
  assert.ok(alert.querySelector('svg'));
  assert.ok(alert.textContent.length > 0);
});
