'use strict';

// The preview's lists of *Tools & data* (#1691): folders and commands, through
// the real host and views, with main as a stand-in.

const test = require('node:test');
const assert = require('node:assert/strict');
const { importRenderer, setupRendererDom } = require('./helpers/dom.js');

async function mount(t, kind, source) {
  const dom = setupRendererDom();
  const { setLocale } = await importRenderer('i18n.js');
  setLocale('en', { force: true });
  const { createFileViewHost } = await importRenderer('file-views', 'host.js');
  const tool = (name, group, scope) => ({ name, group, scope, on: scope !== 'off' && scope !== 'offHere' });
  const s = {
    calls: [],
    overview: {
      homeDir: '/home/me',
      platformCapabilities: { executionSandbox: true },
      sandbox: { status: 'ok' },
      workspaces: [{ root: '/ws', readFolders: [{ path: '/home/me/beds', write: true }, { path: '/home/me/seeds' }], hosts: ['seeds.example.org'], environment: [{ name: 'ZONE', value: '7b' }] }],
      global: { readFolders: [{ path: '/home/me/log', write: true }], hosts: ['example.org'], environment: [{ name: 'ZONE', value: '6a' }] },
    },
    tools: [tool('write_file_text', 'write', 'everywhere'), tool('edit_file', 'write', 'here'), tool('read_file_text', 'read', 'everywhere')],
  };
  const note = (name) => async (...args) => { s.calls.push([name, ...args]); return { ok: true }; };
  const api = {
    getSandboxOverview: async () => s.overview,
    getChatConfiguration: async () => ({ tools: s.tools }),
    onToolPermissionsChanged: (callback) => { s.changed = callback; return () => { s.changed = null; }; },
    addReadFolder: async (request) => { s.calls.push(['add', request]); return { ok: false, code: 'cancelled' }; },
    removeReadFolder: note('remove'),
    restoreReadFolders: note('restore'),
    makeGrantGlobal: note('promote'),
    setWorkspaceScope: note('scope'),
    removeWorkspaceToolHost: note('removeHost'),
    removeGlobalToolHost: note('removeGlobalHost'),
    readFile: async () => ({ content: '' }),
    writeFile: async () => ({ ok: true }),
    readKnowledgeFile: async (ref) => ({ content: '', size: 0, path: `/x/${ref.kind}-${ref.source}`, location: '' }),
    writeKnowledgeFile: async () => ({ ok: true }),
  };
  const host = createFileViewHost({ api, getWorkspaceRoot: () => '/ws', openFile: async () => ({ ok: true }), openSettings: () => {} });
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

test('the folders to write: the workspace\'s own first and fixed, then the others', async (t) => {
  const s = await mount(t, 'folders', 'write');
  assert.equal(s.$('.memory-view__title').textContent, 'Read and write');
  assert.deepEqual(s.names(), ['/ws', '~/beds', '~/log', 'Write']);
  assert.equal(s.row('/ws').querySelector('.memory-item__forget'), null, 'the folder of the workspace stays');
  assert.equal(s.row('/ws').querySelector('input'), null);
});

test('a folder is added here or for every workspace; a closed picker is no failure', async (t) => {
  const s = await mount(t, 'folders', 'read');
  s.$('.memory-view__add').click();
  await s.settle();
  s.$('.rule-action').click();
  await s.settle();
  assert.deepEqual(s.calls, [['add', { scope: 'workspace', root: '/ws', write: false }], ['add', { scope: 'global', root: null, write: false }]]);
  assert.equal(s.$('.memory-view__notice').textContent, '');
});

test('a folder of this workspace goes with a way back; one for every workspace is asked about', async (t) => {
  const s = await mount(t, 'folders', 'write');
  s.row('~/beds').querySelector('.memory-item__forget').click();
  await s.settle();
  assert.deepEqual(s.calls.at(-1), ['remove', '/home/me/beds', { scope: 'workspace', root: '/ws' }]);
  s.$('.memory-view__notice button').click();
  await s.settle();
  assert.deepEqual(s.calls.at(-1), ['restore', { root: '/ws', paths: ['/home/me/beds'] }]);
  s.row('~/log').querySelector('.memory-item__forget').click();
  assert.equal(s.calls.length, 2, 'asked first');
  s.$('.rule-entry__ask button').click();
  await s.settle();
  assert.deepEqual(s.calls.at(-1), ['remove', '/home/me/log', { scope: 'global', root: null }]);
});

test('the switch of the tools sets this workspace only', async (t) => {
  const s = await mount(t, 'folders', 'write');
  s.row('Write').querySelector('input').click();
  await s.settle();
  assert.deepEqual(s.calls, [
    ['scope', { root: '/ws', kind: 'tools', names: ['write_file_text'], scope: 'offHere' }],
    ['scope', { root: '/ws', kind: 'tools', names: ['edit_file'], scope: 'inherit' }],
  ]);
});

test('hosts and variables say what holds here and what everywhere', async (t) => {
  const s = await mount(t, 'commands', 'hosts');
  assert.deepEqual(s.$$('.rule-section__title').map((node) => node.textContent), ['In this workspace', 'In every workspace']);
  assert.deepEqual(s.names(), ['seeds.example.org', 'example.org']);
  s.row('seeds.example.org').querySelector('.rule-entry__link').click();
  await s.settle();
  assert.deepEqual(s.calls.at(-1), ['promote', { kind: 'host', key: 'seeds.example.org', root: '/ws' }]);
  s.row('seeds.example.org').querySelector('.memory-item__forget').click();
  await s.settle();
  assert.deepEqual(s.calls.at(-1), ['removeHost', 'seeds.example.org', '/ws']);
});

test('a change made elsewhere is followed; without a sandbox there is nothing to add', async (t) => {
  const s = await mount(t, 'commands', 'environment');
  assert.deepEqual(s.names(), ['ZONE', 'ZONE']);
  assert.match(s.$$('.rule-entry')[1].textContent, /6a/);
  s.overview.workspaces[0].environment = [];
  s.changed();
  await s.settle();
  assert.deepEqual(s.names(), ['ZONE']);
  assert.equal(s.$('.memory-view__add span').textContent, 'Add variable');
});
