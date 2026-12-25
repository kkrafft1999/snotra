'use strict';

// The preview's lists of *Tools & data* (#1691): folders and commands, through
// the real host and views, with main as a stand-in.

const test = require('node:test');
const assert = require('node:assert/strict');
const { importRenderer, setupRendererDom } = require('./helpers/dom.js');

async function mount(t, kind, source, { prepare = null } = {}) {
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
    prefs: { shellExecutionEnabled: true, pythonExecutionEnabled: true },
    python: { available: true, enabled: true, found: true, command: '/usr/bin/python3', version: '3.13' },
    interpreter: { base: '', workspace: null },
    tools: [tool('write_file_text', 'write', 'everywhere'), tool('edit_file', 'write', 'here'), tool('read_file_text', 'read', 'everywhere')],
  };
  prepare?.(s);
  const note = (name) => async (...args) => { s.calls.push([name, ...args]); return { ok: true }; };
  const api = {
    getSandboxOverview: async () => s.overview,
    getChatConfiguration: async () => ({ tools: s.tools, workspaceSettings: { pythonInterpreter: s.interpreter } }),
    getPythonState: async () => s.python,
    getShellState: async () => ({ available: true, found: true, label: 'zsh' }),
    getUIPrefs: async () => s.prefs,
    setUIPrefs: async (patch) => {
      if (s.refuse) return { ...s.prefs, notConfirmed: Object.keys(patch) };
      s.calls.push(['prefs', patch]);
      s.prefs = { ...s.prefs, ...patch };
      return s.prefs;
    },
    setWorkspaceSetting: note('setting'),
    addSandboxHosts: note('hosts'),
    setEnvironmentVariable: note('variable'),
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

const SHELL = 'shell_execute';
const PYTHON = 'run_python';

/** The tools that run commands, as main reports them. */
function commandTools(s, { shell = 'everywhere', python = 'everywhere' } = {}) {
  const tool = (name, execution, scope) => ({ name, execution, scope, group: 'execute', on: scope === 'everywhere' || scope === 'here' });
  s.tools = [tool(SHELL, 'shell', shell), tool(PYTHON, 'python', python)];
}

const titles = (s) => s.$$('.rule-section__title').map((node) => node.textContent);
const adds = (s) => s.$$('.memory-view__add span').map((node) => node.textContent);
const press = async (s, name, label) => {
  [...s.row(name).querySelectorAll('.rule-entry__link')].find((node) => node.textContent === label).click();
  await s.settle();
};

test('the shell of this workspace: its switch, its variables, programs and hosts, each part with its own Add', async (t) => {
  const s = await mount(t, 'commands', 'shell', { prepare: commandTools });
  assert.equal(s.$('.memory-view__title').textContent, 'Shell in this workspace');
  assert.deepEqual(titles(s), ['Environment variables', 'Programs with an allowance of their own', 'Network hosts']);
  assert.deepEqual(s.names(), ['Run commands', 'ZONE', 'seeds.example.org'], 'nothing global in it');
  assert.match(s.row('Run commands').textContent, /zsh/);
  assert.match(s.row('ZONE').textContent, /7b/);
  assert.match(s.$('.rule-section__empty').textContent, /^None yet\. Programs/);
  assert.deepEqual(adds(s), ['Add variable', 'Add host'], 'no dialog for programs in this stand-in');
  s.row('Run commands').querySelector('input').click();
  await s.settle();
  assert.deepEqual(s.calls.at(-1), ['scope', { root: '/ws', kind: 'tools', names: [SHELL], scope: 'offHere' }]);
  s.row('seeds.example.org').querySelector('.rule-entry__link').click();
  await s.settle();
  assert.deepEqual(s.calls.at(-1), ['promote', { kind: 'host', key: 'seeds.example.org', root: '/ws' }]);
  s.row('seeds.example.org').querySelector('.memory-item__forget').click();
  await s.settle();
  assert.deepEqual(s.calls.at(-1), ['removeHost', 'seeds.example.org', '/ws']);
});

test('the global shell: the switch of the settings, and what is added holds everywhere', async (t) => {
  const s = await mount(t, 'commands', 'shell-user', { prepare: (state) => commandTools(state, { shell: 'offHere' }) });
  assert.equal(s.$('.memory-view__title').textContent, 'Global shell');
  assert.deepEqual(s.names(), ['Run commands', 'ZONE', 'example.org']);
  const run = s.row('Run commands');
  assert.equal(run.querySelector('input').checked, true, 'on for every workspace, though off here');
  assert.match(run.textContent, /Off in this workspace/);
  run.querySelector('input').click();
  await s.settle();
  assert.deepEqual(s.calls.at(-1), ['prefs', { shellExecutionEnabled: false }]);
  assert.match(s.row('ZONE').textContent, /6a.*replaced here/);

  s.$$('.memory-view__add').at(-1).click();
  await s.settle();
  assert.equal(document.querySelector('.host-dialog__intro').textContent, 'Commands and Python reach this host in every workspace without asking.');
  document.querySelector('.host-dialog input').value = 'api.example.com';
  document.querySelector('.host-dialog .btn-primary').click();
  await s.settle();
  assert.deepEqual(s.calls.at(-1), ['hosts', { hosts: ['api.example.com'], scope: 'global' }]);

  s.$$('.memory-view__add')[0].click();
  await s.settle();
  assert.equal(document.querySelector('.env-variable-dialog__intro').textContent.startsWith('For every command and Python run in every workspace.'), true);
});

test('switching a tool on everywhere: an old tick-off goes too, and a question refused is no failure', async (t) => {
  const s = await mount(t, 'commands', 'shell-user', { prepare: (state) => { commandTools(state, { shell: 'off' }); state.prefs = { disabledTools: [SHELL, 'fetch_url'] }; } });
  const flip = async () => { s.row('Run commands').querySelector('input').click(); await s.settle(); };
  s.refuse = true;
  await flip();
  assert.equal(s.row('Run commands').querySelector('input').checked, false);
  assert.equal(s.$('.memory-view__notice').textContent, '');
  s.refuse = false;
  await flip();
  assert.deepEqual(s.calls.at(-1), ['prefs', { shellExecutionEnabled: true, disabledTools: ['fetch_url'] }]);
  assert.equal(s.row('Run commands').querySelector('input').checked, true);
});

test('Python in this workspace: the switch and the interpreter, with a way to another one and back', async (t) => {
  const s = await mount(t, 'commands', 'python', { prepare: commandTools });
  assert.deepEqual(s.names(), ['Run Python', 'Python interpreter']);
  assert.equal(s.$('.memory-view__add'), null);
  assert.match(s.row('Python interpreter').textContent, /\/usr\/bin\/python3 · 3\.13.*The same as globally/);
  await press(s, 'Python interpreter', 'Choose another interpreter…');
  const input = document.querySelector('.ws-interpreter-dialog input');
  input.value = './.venv/bin/python';
  document.querySelector('.ws-interpreter-dialog .btn-primary').click();
  await s.settle();
  assert.deepEqual(s.calls.at(-1), ['setting', { root: '/ws', key: 'pythonInterpreterPath', value: './.venv/bin/python' }]);
  s.interpreter.workspace = './.venv/bin/python';
  s.changed();
  await s.settle();
  assert.match(s.row('Python interpreter').textContent, /An interpreter of its own/);
  await press(s, 'Python interpreter', 'Use the global one again');
  assert.deepEqual(s.calls.at(-1), ['setting', { root: '/ws', key: 'pythonInterpreterPath', value: null }]);
});

test('global Python: its interpreter is no path inside one folder', async (t) => {
  const s = await mount(t, 'commands', 'python-user', { prepare: commandTools });
  await press(s, 'Python interpreter', 'Choose another interpreter…');
  const input = document.querySelector('.ws-interpreter-dialog input');
  const save = async (value) => { input.value = value; document.querySelector('.ws-interpreter-dialog .btn-primary').click(); await s.settle(); };
  assert.equal(document.querySelector('.ws-interpreter-dialog__title').textContent, 'Global Python interpreter');
  await save('./.venv/bin/python');
  assert.match(document.querySelector('.ws-interpreter-dialog__error').textContent, /for a single workspace only/);
  assert.equal(s.calls.length, 0);
  await save('python3.12');
  assert.deepEqual(s.calls.at(-1), ['prefs', { pythonInterpreterPath: 'python3.12' }]);
  s.interpreter.base = 'python3.12';
  s.changed();
  await s.settle();
  await press(s, 'Python interpreter', 'Let Snotra look for it again');
  assert.deepEqual(s.calls.at(-1), ['prefs', { pythonInterpreterPath: '' }]);
});

test('a missing Python is said once, in the list where it is set', async (t) => {
  const alerts = async (source, more) => {
    const s = await mount(t, 'commands', source, { prepare: (state) => { commandTools(state, more); Object.assign(state, { python: { available: true, enabled: true, found: false } }, more.own ? { interpreter: { base: '', workspace: more.own } } : {}); } });
    return s.$$('.rule-entry__alert').map((node) => node.textContent);
  };
  assert.deepEqual(await alerts('python', {}), []);
  assert.deepEqual(await alerts('python-user', {}), ['No Python found on this computer']);
  assert.deepEqual(await alerts('python', { own: './x' }), ['./x cannot be started']);
  assert.deepEqual(await alerts('python-user', { own: './x' }), []);
  assert.deepEqual(await alerts('python', { python: 'off' }), [], 'off, there is nothing to look after');
});

test('a change made elsewhere is followed; without a sandbox only variables can be added', async (t) => {
  const s = await mount(t, 'commands', 'shell', { prepare: (state) => { commandTools(state); state.overview.platformCapabilities.executionSandbox = false; state.overview.workspaces[0].hosts = []; } });
  assert.deepEqual(titles(s), ['Environment variables']);
  assert.deepEqual(adds(s), ['Add variable']);
  s.overview.workspaces[0].environment = [];
  s.changed();
  await s.settle();
  assert.deepEqual(s.names(), ['Run commands']);
});
