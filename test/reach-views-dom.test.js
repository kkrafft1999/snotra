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
    setReadFolderAccess: async (request) => { s.calls.push(['access', request]); return s.accessAnswer ?? { ok: true }; },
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

const access = (row) => row.querySelector('.rule-entry__access');

test('this workspace: its own folder first and fixed, then its folders and files with their access', async (t) => {
  const s = await mount(t, 'folders', 'workspace');
  assert.equal(s.$('.memory-view__title').textContent, 'File access of this workspace');
  assert.deepEqual(s.names(), ['/ws', '~/beds', '~/seeds']);
  assert.deepEqual(s.$$('.rule-entry').map((row) => access(row).textContent), ['Read & write', 'Read & write', 'Read only']);
  assert.deepEqual(s.$$('.rule-entry__access input').map((input) => [input.checked, input.disabled]), [[true, true], [true, false], [false, false]]);
  assert.equal(s.row('/ws').querySelector('.memory-item__forget'), null, 'the folder of the workspace stays');
  assert.equal(access(s.row('~/seeds')).querySelector('input').getAttribute('aria-label'), 'Allow writing: ~/seeds');
});

test('every workspace has a list of its own; an empty one says so', async (t) => {
  const s = await mount(t, 'folders', 'user');
  assert.deepEqual(s.names(), ['~/log']);
  access(s.row('~/log')).querySelector('input').click();
  await s.settle();
  assert.deepEqual(s.calls, [['access', { scope: 'global', root: null, path: '/home/me/log', write: false }]]);
  s.overview.global.readFolders = [];
  s.changed();
  await s.settle();
  assert.equal(s.$('.memory-view__empty').textContent, 'Nothing is allowed for every workspace yet.');
});

test('the switch sets reading or writing; a question answered with no leaves it, without an error', async (t) => {
  const s = await mount(t, 'folders', 'workspace');
  s.accessAnswer = { ok: false, code: 'cancelled' };
  access(s.row('~/seeds')).querySelector('input').click();
  await s.settle();
  assert.deepEqual(s.calls, [['access', { scope: 'workspace', root: '/ws', path: '/home/me/seeds', write: true }]]);
  assert.equal(access(s.row('~/seeds')).querySelector('input').checked, false);
  assert.equal(s.$('.memory-view__notice').textContent, '');
});

test('a protected place is locked, and a wider folder that may be written to is named', async (t) => {
  const s = await mount(t, 'folders', 'workspace');
  s.overview.workspaces[0].readFolders = [
    { path: '/home/me/.agents/skills', writeLocked: true }, { path: '/home/me/log/today.md', file: true }, { path: '/home/me/logbook' },
  ];
  s.changed();
  await s.settle();
  assert.equal(access(s.row('~/.agents/skills')).querySelector('input').disabled, true);
  assert.match(s.row('~/.agents/skills').textContent, /Protected place/);
  assert.match(s.row('~/log/today.md').textContent, /may still write here, because ~\/log is set/);
  assert.equal(s.row('~/log/today.md').querySelector('.rule-entry__icon').getAttribute('aria-label'), 'A single file');
  assert.doesNotMatch(s.row('~/logbook').textContent, /may still write/);
});

test('a folder or a file is added to the list in view, to read; a closed picker is no failure', async (t) => {
  for (const [source, scope] of [['workspace', { scope: 'workspace', root: '/ws' }], ['user', { scope: 'global', root: null }]]) {
    await t.test(source, async (sub) => {
      const s = await mount(sub, 'folders', source);
      for (const label of ['Add folder', 'Add file']) {
        s.$$('.memory-view__add').find((node) => node.textContent === label).click();
        await s.settle();
      }
      assert.deepEqual(s.calls, [['add', { ...scope, write: false, file: false }], ['add', { ...scope, write: false, file: true }]]);
      assert.equal(s.$('.memory-view__notice').textContent, '');
    });
  }
});

test('a folder of this workspace goes with a way back, or to every workspace; one for all is asked about', async (t) => {
  const s = await mount(t, 'folders', 'workspace');
  s.row('~/beds').querySelector('[aria-label="Allow in every workspace: ~/beds"]').click();
  await s.settle();
  assert.deepEqual(s.calls.at(-1), ['promote', { kind: 'folder', key: '/home/me/beds', root: '/ws' }]);
  s.row('~/beds').querySelector('[aria-label="Remove: ~/beds"]').click();
  await s.settle();
  assert.deepEqual(s.calls.at(-1), ['remove', '/home/me/beds', { scope: 'workspace', root: '/ws' }]);
  s.$('.memory-view__notice button').click();
  await s.settle();
  assert.deepEqual(s.calls.at(-1), ['restore', { root: '/ws', paths: ['/home/me/beds'] }]);
  const all = await mount(t, 'folders', 'user');
  all.row('~/log').querySelector('.memory-item__forget').click();
  assert.equal(all.calls.length, 0, 'asked first');
  all.$('.rule-entry__ask button').click();
  await all.settle();
  assert.deepEqual(all.calls, [['remove', '/home/me/log', { scope: 'global', root: null }]]);
});

test('the tools are told in words; switching a group sets this workspace only', async (t) => {
  const s = await mount(t, 'folders', 'workspace');
  assert.deepEqual(s.$$('.list-notes__item > strong:first-child').map((node) => node.textContent), ['Read & search:', 'Write:']);
  s.$('[aria-label="Switch off Write in this workspace"]').click();
  await s.settle();
  assert.deepEqual(s.calls, [
    ['scope', { root: '/ws', kind: 'tools', names: ['write_file_text'], scope: 'offHere' }],
    ['scope', { root: '/ws', kind: 'tools', names: ['edit_file'], scope: 'inherit' }],
  ]);
  const all = await mount(t, 'folders', 'user');
  assert.equal(all.$('.list-notes button'), null, 'nothing about one workspace in the list of all');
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
