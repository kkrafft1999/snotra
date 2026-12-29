'use strict';

// The preview's lists of *Tools & data* (#1691): folders and commands, through
// the real host and views, with main as a stand-in.

const test = require('node:test');
const assert = require('node:assert/strict');
const { importRenderer, setupRendererDom } = require('./helpers/dom.js');

async function mount(t, kind, source, { prepare = null, programs = null } = {}) {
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
    patterns: ['personal/**'],
    prefs: {},
    python: { available: true, enabled: true, found: true, command: '/usr/bin/python3', version: '3.13' },
    interpreter: { base: '', workspace: null },
    tools: [tool('write_file_text', 'write', 'everywhere'), tool('edit_file', 'write', 'everywhere'), tool('read_file_text', 'read', 'everywhere')],
  };
  prepare?.(s);
  const note = (name) => async (...args) => { s.calls.push([name, ...args]); return { ok: true }; };
  const api = {
    getSandboxOverview: async () => s.overview,
    getChatConfiguration: async () => ({ tools: s.tools, workspaceSettings: { pythonInterpreter: s.interpreter } }),
    getPythonState: async () => s.python,
    getShellState: async () => ({ available: true, found: true, label: 'zsh' }),
    getToolPermissionState: async () => ({ sensitivePathPatterns: s.patterns }),
    getSecurityOverview: async () => ({ sensitive: { builtInNames: ['.env'], builtInDirectories: ['.ssh'] } }),
    setSensitivePathPatterns: async (patterns) => {
      s.calls.push(['patterns', patterns]);
      if (s.refuse) return { ok: false, error: 'no', code: 'cancelled' };
      s.patterns = patterns;
      return { ok: true };
    },
    setUIPrefs: async (patch) => {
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
    setReadFolderAccess: async (request) => { s.calls.push(['access', request]); return s.accessAnswer ?? { ok: true }; },
    restoreReadFolders: note('restore'),
    makeGrantGlobal: note('promote'),
    makeGrantLocal: async (request) => { s.calls.push(['keepHere', request]); return s.localAnswer ?? { ok: true }; },
    setWorkspaceScope: note('scope'),
    removeWorkspaceToolHost: note('removeHost'),
    removeGlobalToolHost: note('removeGlobalHost'),
    readFile: async () => ({ content: '' }),
    writeFile: async () => ({ ok: true }),
    readKnowledgeFile: async (ref) => ({ content: '', size: 0, path: `/x/${ref.kind}-${ref.source}`, location: '' }),
    writeKnowledgeFile: async () => ({ ok: true }),
  };
  const host = createFileViewHost({ api, getWorkspaceRoot: () => '/ws', openFile: async () => ({ ok: true }), openSettings: () => {}, dialogs: { programAllowance: () => programs } });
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
/** The line with the lock: what is global holds in the workspace as well. */
const ALSO = 'What is global holds here as well';

test('this workspace: its own folder first and fixed, then its folders and files with their access', async (t) => {
  const s = await mount(t, 'folders', 'workspace');
  assert.equal(s.$('.memory-view__title').textContent, 'Files in this workspace');
  assert.deepEqual(s.names(), [ALSO, '/ws', '~/beds', '~/seeds']);
  assert.deepEqual(s.$$('.rule-entry__access').map((node) => node.textContent), ['Read & write', 'Read & write', 'Read only']);
  assert.deepEqual(s.$$('.rule-entry__access input').map((input) => [input.checked, input.disabled]), [[true, true], [true, false], [false, false]]);
  assert.equal(s.row('/ws').querySelector('.memory-item__forget') === null, true, 'the folder of the workspace stays');
  assert.equal(access(s.row('~/seeds')).querySelector('input').getAttribute('aria-label'), 'Allow writing: ~/seeds');
});

test('what is global holds here too: one line with a lock, its number and the way there (#1696)', async (t) => {
  const s = await mount(t, 'folders', 'workspace');
  const row = s.row(ALSO);
  assert.equal(row.querySelector('.rule-entry__desc').textContent, '1 folder or file · protected files, 1 pattern of your own among them');
  assert.equal(row.querySelector('input, .memory-item__forget') === null, true, 'nothing to switch or to remove');
  assert.equal(row.querySelector('.rule-entry__icon svg') !== null, true);
  row.querySelector('.rule-entry__link').click();
  await s.settle();
  assert.equal(s.$('.memory-view__title').textContent, 'Files in every workspace');

  const commands = await mount(t, 'commands', 'workspace', { prepare: (state) => { commandTools(state); state.overview.global.programs = [{ path: '/bin/x' }, { path: '/bin/y' }]; } });
  const said = (name) => {
    const line = commands.row(name);
    assert.equal(line.querySelector('.rule-entry__sign svg') !== null, true, 'the lock');
    let title = line.closest('ul').previousElementSibling;
    while (!title.matches('.rule-section__title')) title = title.previousElementSibling;
    return [title.textContent, line.querySelector('.rule-entry__detail').textContent];
  };
  assert.deepEqual(said('Global variables hold here as well'), ['Environment variables', '1 variable']);
  assert.deepEqual(said('Global grants hold here as well'), ['Programs with an allowance of their own', '2 programs'], 'each stands in the part it is about');
  assert.deepEqual(said('Global hosts hold here as well'), ['Network for all commands', '1 host']);
  commands.row('Global grants hold here as well').querySelector('.rule-entry__link').click();
  await commands.settle();
  assert.equal(commands.$('.memory-view__title').textContent, 'Global commands');
  const none = await mount(t, 'commands', 'workspace', { prepare: (state) => { commandTools(state); state.overview.global = {}; } });
  assert.deepEqual(none.names().filter((name) => /^Global /.test(name)), [], 'nothing global, nothing to say');
});

const patternDialog = () => document.querySelector('.host-dialog');

test('Global › Files: protected files are added in a dialog and removed with a way back (#1696)', async (t) => {
  const s = await mount(t, 'folders', 'user');
  assert.deepEqual(titles(s), ['Protected files']);
  assert.deepEqual(s.names(), ['~/log', 'personal/**', 'Always protected']);
  assert.match(s.row('Always protected').textContent, /\.env, \.ssh\//);
  assert.equal(s.row('Always protected').querySelector('.memory-item__forget') === null, true);
  s.row('personal/**').querySelector('.memory-item__forget').click();
  await s.settle();
  assert.deepEqual(s.calls.at(-1), ['patterns', []]);
  assert.match(s.$('.memory-view__notice').textContent, /personal\/\*\* is removed/);
  s.$('.memory-view__notice button').click();
  await s.settle();
  assert.deepEqual(s.calls.at(-1), ['patterns', ['personal/**']]);

  const add = () => s.$('[data-focus-key="add:protected"]');
  add().focus();
  add().click();
  await s.settle();
  const type = async (value) => {
    const dialog = patternDialog();
    dialog.querySelector('input').value = value;
    dialog.querySelector('input').dispatchEvent(new window.Event('input', { bubbles: true }));
    dialog.querySelector('.btn-primary').click();
    await s.settle();
  };
  const before = s.calls.length;
  await type('personal/**');
  assert.equal(s.calls.length, before, 'one that is there already is said in the dialog');
  assert.equal(patternDialog().querySelector('[role="alert"]').textContent, 'This pattern already exists.');
  await type('taxes/**');
  assert.deepEqual(s.calls.at(-1), ['patterns', ['personal/**', 'taxes/**']]);
  assert.deepEqual(s.names().includes('taxes/**'), true);
  assert.equal(document.activeElement === add(), true, 'the keyboard is back');
});

test('patterns that cannot be read are not overwritten', async (t) => {
  const s = await mount(t, 'folders', 'user');
  s.patterns = undefined;
  s.row('personal/**').querySelector('.memory-item__forget').click();
  await s.settle();
  assert.deepEqual(s.calls, []);
  assert.equal(s.$('.memory-view__notice').classList.contains('is-error'), true);
});

test('every workspace has a list of its own; an empty one says so', async (t) => {
  const s = await mount(t, 'folders', 'user');
  assert.equal(s.names()[0], '~/log');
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
  all.row('~/log').querySelector('[aria-label="Remove: ~/log"]').click();
  assert.equal(all.calls.length, 0, 'asked first');
  all.$('.rule-entry__ask button').click();
  await all.settle();
  assert.deepEqual(all.calls, [['remove', '/home/me/log', { scope: 'global', root: null }]]);
});

test('the tools are told in words; switching a group sets this workspace only', async (t) => {
  const s = await mount(t, 'folders', 'workspace');
  assert.deepEqual(s.$$('.list-notes__item > strong:first-child').map((node) => node.textContent), ['Read & search:', 'Write:']);
  s.$('[aria-label="Switch off here: Write"]').click();
  await s.settle();
  assert.deepEqual(s.calls, [['scope', { root: '/ws', kind: 'tools', names: ['write_file_text', 'edit_file'], scope: 'offHere' }]]);
  const all = await mount(t, 'folders', 'user');
  assert.equal(all.$('.list-notes button'), null, 'nothing about one workspace in the list of all');
});

const SHELL = 'shell_execute';
const PYTHON = 'run_python';

/** The tools that run commands, as main reports them. */
function commandTools(s, { shell = 'here', python = 'here' } = {}) {
  const tool = (name, execution, scope) => ({ name, execution, scope, group: 'execute', on: scope === 'everywhere' || scope === 'here' });
  s.tools = [tool(SHELL, 'shell', shell), tool(PYTHON, 'python', python)];
}

const titles = (s) => s.$$('.rule-section__title').map((node) => node.textContent);
const adds = (s) => s.$$('.memory-view__add span').map((node) => node.textContent);
const press = async (s, name, label) => {
  [...s.row(name).querySelectorAll('.rule-entry__link')].find((node) => node.textContent === label).click();
  await s.settle();
};

test('the commands of this workspace: Python and the shell on top, then variables, programs and hosts, each part with its own Add', async (t) => {
  const s = await mount(t, 'commands', 'workspace', { prepare: commandTools });
  assert.equal(s.$('.memory-view__title').textContent, 'Commands in this workspace');
  assert.deepEqual(titles(s), ['Switches for this workspace', 'Environment variables', 'Programs with an allowance of their own', 'Network for all commands']);
  assert.deepEqual(s.$$('.rule-section__about').map((node) => [node.previousElementSibling.textContent, node.textContent]), [
    ['Network for all commands', 'Every command and every Python script in this workspace reaches these hosts without asking.'],
  ], 'how far the hosts reach stands where they are listed');
  assert.deepEqual(s.names(), ['Python', 'Shell', 'Global variables hold here as well', 'ZONE', 'Global hosts hold here as well', 'seeds.example.org'], 'what is global is one line, above what is its own');
  assert.match(s.row('Shell').textContent, /zsh/);
  assert.match(s.row('ZONE').textContent, /7b/);
  assert.match(s.$('.rule-section__empty').textContent, /^None yet\. Programs/);
  assert.deepEqual(adds(s), ['Add variable', 'Add host'], 'no dialog for programs in this stand-in');
  s.row('Shell').querySelector('input').click();
  await s.settle();
  assert.deepEqual(s.calls.at(-1), ['scope', { root: '/ws', kind: 'tools', names: [SHELL], scope: 'offHere' }]);
  s.row('seeds.example.org').querySelector('[aria-label="Allow in every workspace: seeds.example.org"]').click();
  await s.settle();
  assert.deepEqual(s.calls.at(-1), ['promote', { kind: 'host', key: 'seeds.example.org', root: '/ws' }]);
  s.row('seeds.example.org').querySelector('[aria-label="Remove: seeds.example.org"]').click();
  await s.settle();
  assert.deepEqual(s.calls.at(-1), ['removeHost', 'seeds.example.org', '/ws']);
});

test('a program: its path beside the name, what it may do on a line of its own', async (t) => {
  const s = await mount(t, 'commands', 'user', { prepare: (state) => {
    commandTools(state);
    state.overview.global.programs = [{ path: '/home/me/bin/mail-cli', domains: ['graph.example.com', 'login.example.com'], writePaths: ['/home/me/.mail'], credentials: [] }];
  } });
  const row = s.row('mail-cli');
  assert.equal(row.querySelector('.rule-entry__head .rule-entry__detail').textContent, '~/bin/mail-cli');
  const line = row.querySelector('.rule-entry__desc');
  assert.match(line.textContent, /graph\.example\.com, login\.example\.com · /);
  assert.equal(line.title, line.textContent, 'the whole of it is in the tooltip');
});

test('the global commands: what they run with, not whether they run; what is added holds everywhere', async (t) => {
  const s = await mount(t, 'commands', 'user', { prepare: (state) => commandTools(state, { shell: 'offHere' }) });
  assert.equal(s.$('.memory-view__title').textContent, 'Global commands');
  assert.deepEqual(s.names(), ['Python version', 'ZONE', 'example.org']);
  assert.equal(s.$('.memory-view__page input') === null, true, 'commands are switched on in a workspace (#1696)');
  assert.equal(s.$('.rule-section__about').textContent, 'Every command and every Python script in every workspace reaches these hosts without asking.');
  assert.match(s.row('ZONE').textContent, /6a.*replaced here/);

  s.$$('.memory-view__add').at(-1).click();
  await s.settle();
  assert.equal(document.querySelector('.host-dialog__intro').textContent, 'Commands and Python reach this host in every workspace without asking.');
  const programHint = document.querySelector('.host-dialog__program-hint');
  assert.match(programHint.textContent, /only one program/);
  assert.ok(document.querySelector('.host-dialog').getAttribute('aria-describedby').split(' ').includes(programHint.id), 'read out with the dialog');
  document.querySelector('.host-dialog input').value = 'api.example.com';
  document.querySelector('.host-dialog .btn-primary').click();
  await s.settle();
  assert.deepEqual(s.calls.at(-1), ['hosts', { hosts: ['api.example.com'], scope: 'global' }]);

  s.$$('.memory-view__add')[0].click();
  await s.settle();
  assert.equal(document.querySelector('.env-variable-dialog__intro').textContent.startsWith('For every command and Python run in every workspace.'), true);
});

test('Python and the shell are granted to the workspace; a question refused is no failure', async (t) => {
  const s = await mount(t, 'commands', 'workspace', { prepare: (state) => commandTools(state, { shell: 'offHere', python: 'offHere' }) });
  assert.equal(s.row('Shell').querySelector('.rule-entry__desc').textContent, 'Off. When Snotra needs it here, it asks you.');
  assert.equal(s.row('Python').querySelectorAll('.rule-entry__link').length, 0, 'off, there is no interpreter to choose');
  s.row('Shell').querySelector('input').click();
  await s.settle();
  assert.deepEqual(s.calls, [['scope', { root: '/ws', kind: 'tools', names: [SHELL], scope: 'here' }]]);
  assert.equal(s.row('Shell').querySelector('input').checked, false, 'as main answers, whatever was clicked');
  assert.equal(s.$('.memory-view__notice').textContent, '');
});

test('Python in this workspace: one row with the switch and the interpreter, a way to another one and back', async (t) => {
  const s = await mount(t, 'commands', 'workspace', { prepare: commandTools });
  assert.equal(s.row('Python').querySelector('.rule-entry__desc').textContent, '/usr/bin/python3 · 3.13 · the same as globally');
  assert.equal(s.row('Python').querySelectorAll('.rule-entry__desc').length, 1, 'no more room than one line');
  s.row('Python').querySelector('input').click();
  await s.settle();
  assert.deepEqual(s.calls.at(-1), ['scope', { root: '/ws', kind: 'tools', names: [PYTHON], scope: 'offHere' }]);
  await press(s, 'Python', 'Choose another interpreter…');
  const input = document.querySelector('.ws-interpreter-dialog input');
  input.value = './.venv/bin/python';
  document.querySelector('.ws-interpreter-dialog .btn-primary').click();
  await s.settle();
  assert.deepEqual(s.calls.at(-1), ['setting', { root: '/ws', key: 'pythonInterpreterPath', value: './.venv/bin/python' }]);
  s.interpreter.workspace = './.venv/bin/python';
  s.changed();
  await s.settle();
  assert.match(s.row('Python').textContent, /an interpreter of its own/);
  await press(s, 'Python', 'Use the global one again');
  assert.deepEqual(s.calls.at(-1), ['setting', { root: '/ws', key: 'pythonInterpreterPath', value: null }]);
});

test('global Python: its interpreter is no path inside one folder', async (t) => {
  const s = await mount(t, 'commands', 'user', { prepare: commandTools });
  await press(s, 'Python version', 'Choose another interpreter…');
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
  await press(s, 'Python version', 'Let Snotra look for it again');
  assert.deepEqual(s.calls.at(-1), ['prefs', { pythonInterpreterPath: '' }]);
});

test('a dialog of the commands hands the keyboard back to the list it was opened from', async (t) => {
  const s = await mount(t, 'commands', 'user', { prepare: commandTools });
  const kept = {};
  for (const [what, opener, dialog] of [
    ['host', '[data-focus-key="add:hosts"]', '.host-dialog'],
    ['variable', '[data-focus-key="add:environment"]', '.env-variable-modal'],
    ['interpreter', '[data-focus-key="link:interpreter:0"]', '.ws-interpreter-dialog'],
  ]) {
    s.$(opener).focus();
    s.$(opener).click();
    await s.settle();
    s.$(`${dialog} input`).dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await s.settle();
    assert.equal(s.$(dialog) === null, true, what);
    kept[what] = s.$('.memory-view').contains(document.activeElement);
  }
  assert.deepEqual(kept, { host: true, variable: true, interpreter: true });
});

test('a missing Python is said once, in the workspace that uses it', async (t) => {
  const alerts = async (source, more) => {
    const s = await mount(t, 'commands', source, { prepare: (state) => { commandTools(state, more); Object.assign(state, { python: { available: true, enabled: true, found: false } }, more.own ? { interpreter: { base: '', workspace: more.own } } : {}); } });
    return s.$$('.rule-entry__alert').map((node) => node.textContent);
  };
  assert.deepEqual(await alerts('workspace', {}), ['No Python found on this computer']);
  assert.deepEqual(await alerts('user', {}), []);
  assert.deepEqual(await alerts('workspace', { own: './x' }), ['./x cannot be started']);
  assert.deepEqual(await alerts('user', { own: './x' }), []);
  assert.deepEqual(await alerts('workspace', { python: 'offHere' }), [], 'off, there is nothing to look after');
});

test('a change made elsewhere is followed; without a sandbox only variables can be added', async (t) => {
  const s = await mount(t, 'commands', 'workspace', { prepare: (state) => { commandTools(state); state.overview.platformCapabilities.executionSandbox = false; state.overview.workspaces[0].hosts = []; } });
  assert.deepEqual(titles(s), ['Switches for this workspace', 'Environment variables', 'Network for all commands'], 'the hosts for the global one that is kept');
  assert.deepEqual(adds(s), ['Add variable']);
  s.overview.workspaces[0].environment = [];
  s.changed();
  await s.settle();
  assert.deepEqual(s.names(), ['Python', 'Shell', 'Global variables hold here as well', 'Global hosts hold here as well']);
  s.overview.global = {};
  s.changed();
  await s.settle();
  assert.deepEqual(titles(s), ['Switches for this workspace', 'Environment variables']);
});

test('the sidebar\'s sign stands at the kind whose list holds the reason (#1696)', async (t) => {
  const dom = setupRendererDom();
  t.after(async () => { dom.cleanup(); await dom.window.happyDOM.close(); });
  const { setLocale } = await importRenderer('i18n.js');
  setLocale('en', { force: true });
  const { describeWorkspacePage, globalAlert, panelKinds } = await importRenderer('utils', 'workspace-page-view.js');
  const looks = ({ scopes = {}, found = true, interpreter = null, files = null }) => {
    const s = {};
    commandTools(s, scopes);
    const overview = {
      homeDir: '/home/me', sandbox: { status: 'ok' },
      workspaces: [{ root: '/ws', programs: [{ path: '/bin/mine' }] }],
      global: { programs: [{ path: '/bin/x' }] },
    };
    const python = { available: true, enabled: true, found, command: found ? 'python3' : '' };
    const model = describeWorkspacePage({ config: { tools: s.tools, workspaceSettings: { pythonInterpreter: { base: '', workspace: interpreter } } }, python, overview, files }, { root: '/ws', homeDir: '/home/me' });
    const alert = (level) => Boolean(panelKinds(model, level).find((kind) => kind.id === 'shell').alert);
    return [alert('workspace'), alert('user'), Boolean(globalAlert(model))];
  };
  assert.deepEqual(looks({}), [false, false, false]);
  assert.deepEqual(looks({ found: false }), [true, false, false], 'missed where Python is switched on');
  assert.deepEqual(looks({ found: false, scopes: { python: 'offHere' } }), [false, false, false], 'off, nothing is missing');
  assert.deepEqual(looks({ found: false, interpreter: './x' }), [true, false, false]);
  assert.deepEqual(looks({ files: { '/bin/x': 'missing', '/bin/mine': 'executable' } }), [false, true, true], 'a global program, said at Global');
  assert.deepEqual(looks({ files: { '/bin/x': 'executable', '/bin/mine': 'missing' } }), [true, false, false]);
});

test('what holds everywhere is kept in this workspace only, after a question that Escape takes back', async (t) => {
  const s = await mount(t, 'folders', 'user');
  const house = () => s.row('~/log').querySelector('[aria-label="Allow in this workspace only: ~/log"]');
  house().click();
  assert.match(s.$('.rule-entry__ask').textContent, /no longer hold in any other/);
  assert.equal(document.activeElement.textContent, 'Only in this workspace');
  assert.deepEqual(s.calls, [], 'only asked so far');
  document.activeElement.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(s.$('.rule-entry__ask'), null);
  assert.equal(document.activeElement, house(), 'back on the house, not on the bin');

  house().click();
  document.activeElement.click();
  await s.settle();
  assert.deepEqual(s.calls, [['keepHere', { kind: 'folder', key: '/home/me/log', root: '/ws' }]]);
  assert.equal(s.$('.memory-view__notice').textContent, '~/log now holds in this workspace only.');

  // The bin still asks its own question and does its own thing.
  s.row('~/log').querySelector('[aria-label="Remove: ~/log"]').click();
  assert.match(s.$('.rule-entry__ask').textContent, /Remove for every workspace/);
  document.activeElement.click();
  await s.settle();
  assert.equal(s.calls.at(-1)[0], 'remove');

  s.localAnswer = { ok: false, error: { key: 'permissions.makeLocal.error.notFound', params: { name: '~/log' } } };
  house().click();
  document.activeElement.click();
  await s.settle();
  assert.ok(s.$('.memory-view__notice').classList.contains('is-error'));
});

test('the list of the global commands hands hosts, programs and variables to this workspace; a variable it sets itself has nothing to keep', async (t) => {
  const s = await mount(t, 'commands', 'user', { prepare: (state) => {
    state.overview.global.environment.push({ name: 'LANG', value: 'C' });
    state.overview.global.programs = [{ path: '/opt/bin/glab', domains: ['example.org'], writePaths: [], credentials: [] }];
  } });
  const link = (name) => [...s.row(name).querySelectorAll('button')].find((node) => /this workspace only/.test(node.getAttribute('aria-label'))) ?? undefined;
  assert.equal(s.row('glab').querySelector('.rule-entry__detail').textContent, '/opt/bin/glab', 'the path beside the name');
  assert.equal(s.row('ZONE').querySelector('.rule-entry__detail').textContent, '6a · replaced here');
  assert.equal(s.row('ZONE').querySelector('.rule-entry__icon'), null);
  for (const [name, kind, key] of [['example.org', 'host', 'example.org'], ['LANG', 'environment', 'LANG'], ['glab', 'program', '/opt/bin/glab']]) {
    link(name).click();
    document.activeElement.click();
    await s.settle();
    assert.deepEqual(s.calls.at(-1), ['keepHere', { kind, key, root: '/ws' }]);
  }
  assert.equal(link('ZONE'), undefined);
});
