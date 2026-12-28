// The workspace page (#1579) on the real markup, in the kit above the file
// tree (#1690): how it reads and follows, what stands below its kinds, and what
// the field adds with a dialog. The panel around it is tested in
// kit-panel-dom.test.js, the field in workspace-search-dom.test.js, the lists
// it opens in reach-views-dom.test.js and settings-lists-dom.test.js. Main is
// faked — every source the page reads answers from memory.
//
// Nodes are compared as booleans: a failing `assert.equal` on a happy-dom node
// formats the whole DOM graph and hangs.

const test = require('node:test');
const assert = require('node:assert/strict');
const { ROOT, OTHER, GLAB, GIT, sources, setup, text } = require('./helpers/workspace-page.js');

const key = (s, node, name, init = {}) => {
  const event = new s.dom.window.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...init });
  node.dispatchEvent(event);
  return event;
};
const lastCall = (s, name) => s.calls.filter(([kind]) => kind === name).at(-1)?.slice(1);

/** The kit, open, with a way to an *Add …* of the field. */
async function open(t, options = {}) {
  const s = await setup(t, options);
  await s.openFolder();
  await s.openPage();
  const $ = (selector) => s.document.querySelector(`#kit-panel ${selector}`);
  const input = () => $('.ws-find__input');
  return Object.assign(s, {
    $,
    input,
    /** Types `words` and takes the hit called `name`. */
    async add(words, name) {
      input().focus();
      input().value = words;
      input().dispatchEvent(new s.dom.window.Event('input', { bubbles: true }));
      const hit = [...s.document.querySelectorAll('#kit-panel .ws-hit')].find((node) => text(node.querySelector('.ws-hit__name')) === name);
      assert.equal(Boolean(hit), true, `${words} finds ${name}`);
      hit.querySelector('.ws-hit__actions button').click();
      await s.settle();
    },
  });
}

test('the composer does not carry the workspace (#1670)', async (t) => {
  const s = await setup(t);
  await s.openFolder();
  assert.equal(text(s.document.getElementById('chat-input-row')).includes('customer-portal'), false);
});

test('it reads the settings, not the chat, and asks about the programs that were allowed', async (t) => {
  const s = await open(t);
  assert.deepEqual(s.calls.find((call) => call[0] === 'files')[1], [GLAB, GIT]);
  assert.deepEqual(s.calls.find((call) => call[0] === 'config')[1], { invokedSkills: [], scope: 'workspace' });
  assert.equal(s.pageEl().hasAttribute('aria-busy'), false);
  assert.equal(s.document.getElementById('kit-panel-body').getAttribute('aria-label'), 'Kit of customer-portal');
});

test('there is no dialog for it, and nothing in the list of workspaces leads to one (#1677)', async (t) => {
  const s = await open(t);
  assert.equal(s.document.getElementById('modal-workspace') === null, true);
  s.tree.openWorkspaceList();
  await s.settle();
  const actions = [...s.document.querySelectorAll('#rooms-preview .room-preview__actions button')].map((node) => node.dataset.action);
  assert.deepEqual(actions, ['enter', 'remove']);
});

test('it stops listening once the kit is closed, and reads afresh when it opens again', async (t) => {
  const s = await open(t);
  const before = s.listeners.releases.size;
  s.kitPanel.close();
  await s.settle();
  assert.equal(s.listeners.releases.size, before - 1);
  const reads = () => s.calls.filter(([kind]) => kind === 'files').length;
  const read = reads();
  s.listeners.permissions.forEach((fn) => fn());
  await s.settle();
  assert.equal(reads(), read, 'closed, it does not read');
  await s.openPage();
  assert.equal(reads(), read + 1);
});

test('the page scrolls itself and nothing around it (#1639)', async (t) => {
  const s = await open(t);
  const scrolled = [];
  s.dom.window.Element.prototype.scrollIntoView = function scrollIntoView() { scrolled.push(this); };
  const page = s.pageEl();
  const last = s.$('.kit-kind[data-kind="settings"] .kit-kind__open');
  page.getBoundingClientRect = () => ({ top: 100, bottom: 300, height: 200, left: 0, right: 200, width: 200 });
  last.getBoundingClientRect = () => ({ top: 500, bottom: 532, height: 32, left: 0, right: 200, width: 200 });
  s.$('.kit-kind[data-kind="chats"] .kit-kind__open').focus();
  key(s, s.document.activeElement, 'ArrowDown');
  assert.equal(s.document.activeElement === last, true);
  assert.ok(page.scrollTop > 0, 'the page brings the line into sight');
  assert.deepEqual([s.document.documentElement.scrollTop, scrolled.length], [0, 0]);
});

// ── Below the kinds ─────────────────────────────────────────────────────────

test('at its foot: where the workspace was set up from, what its list asks for that is new, and the way to the welcome', async (t) => {
  const opened = [];
  let welcomes = 0;
  let answer = {
    ok: true, root: ROOT, file: '.agents/workspace.json', state: 'present', hash: 'a'.repeat(64),
    reviewed: { at: Date.UTC(2026, 11, 21, 12), current: true },
    rows: [{ id: 'folder:../x', kind: 'folder', group: 'grant', isNew: false }, { id: 'tool:read_file', kind: 'tool', group: 'there', isNew: false }],
    pending: 0,
  };
  const s = await open(t, {
    extra: { reviewSetupList: async (root) => ({ ...answer, root }) },
    openSetupList: (options) => opened.push(options),
    openWelcome: () => { welcomes += 1; },
  });
  const line = () => s.$('.kit-foot__line');
  assert.match(text(line()), /^Set up from the setup list on .*2026\. 1 request not granted\.\s*Show list…$/);
  assert.equal(line().querySelector('.ws-icon') === null, true, 'answered, it needs no sign');
  const button = line().querySelector('button');
  button.click();
  assert.equal(opened[0].returnTo === button, true, 'the keyboard comes back to the button');
  s.$('[data-focus-key="welcome"]').click();
  assert.equal(welcomes, 1);
  assert.equal(text(s.$('[data-focus-key="welcome"]')), 'Show welcome');

  // A pull brought something new: it waits for the user.
  answer = { ...answer, pending: 2 };
  s.listeners.permissions.forEach((fn) => fn());
  await s.settle();
  assert.match(text(line()), /^2 new requests in the setup list\.\s*Review…$/);
  assert.equal(line().querySelector('.ws-icon') === null, false);

  // About this workspace alone: under Global there is no foot.
  s.$('input[name="kit-level"][value="user"]').click();
  await s.settle();
  assert.equal(s.$('.kit-foot') === null, true);
  s.$('input[name="kit-level"][value="workspace"]').click();

  // A folder without a list has no line.
  answer = { ok: true, root: ROOT, state: 'none' };
  s.listeners.permissions.forEach((fn) => fn());
  await s.settle();
  assert.equal(line() === null, true);
  assert.equal(s.$('.kit-foot') === null, false, 'the way to the welcome stays');
});

// ── What the field adds with a dialog ───────────────────────────────────────

test('a folder to read or to write in comes from the picker of the system (#1583)', async (t) => {
  let answer = { ok: false, reason: 'cancelled' };
  const s = await open(t, { extra: { addReadFolder: () => answer } });
  await s.add('folder', 'Folder to write…');
  assert.deepEqual(lastCall(s, 'addReadFolder'), [{ scope: 'workspace', root: ROOT, write: true }]);
  assert.equal(s.document.activeElement === s.input(), true);
  assert.equal(s.$('.ws-hit__said') === null, true, 'a closed picker is no failure');
  answer = { ok: false, error: { key: 'workspacePage.menu.failed' } };
  await s.add('folder', 'Folder to read…');
  assert.deepEqual(lastCall(s, 'addReadFolder'), [{ scope: 'workspace', root: ROOT, write: false }]);
  assert.equal(text(s.$('.ws-hit__said')), 'The change could not be made.');
});

test('a program opens its dialog for this workspace (#1583)', async (t) => {
  const opened = [];
  const s = await open(t, { allowanceDialog: { open: (options) => opened.push(options), close() {} } });
  await s.add('program', 'Add program…');
  assert.deepEqual([opened[0].entry, opened[0].scope, opened[0].workspace], [null, 'workspace', { root: ROOT, label: '~/customer-portal' }]);
});

test('without a sandbox there are no programs to add (#1583)', async (t) => {
  const data = sources();
  const s = await open(t, { data: { ...data, overview: { ...data.overview, sandbox: { isolated: false, status: 'unavailable' } } } });
  s.input().value = 'program';
  s.input().dispatchEvent(new s.dom.window.Event('input', { bubbles: true }));
  const names = [...s.document.querySelectorAll('#kit-panel .ws-hit__name')].map(text);
  assert.equal(names.includes('Add program…'), false, names.join(', '));
});

test('a host: the small dialog checks, sends for this workspace, and gives the keyboard back to the field (#1583)', async (t) => {
  const s = await open(t, { extra: { addSandboxHosts: () => ({ ok: false, error: { key: 'permissions.hosts.error.invalid' } }) } });
  await s.add('host', 'Add host…');
  const dialog = s.document.querySelector('.host-modal [role="dialog"]');
  assert.equal(s.document.getElementById(dialog.getAttribute('aria-labelledby')).textContent, 'Add host');
  assert.deepEqual(dialog.getAttribute('aria-describedby').split(' ').map((id) => text(s.document.getElementById(id))), [
    'Commands and Python in customer-portal reach this host without asking. Every other workspace keeps asking.',
    'Does only one program need this host? Then allow it in that program’s own allowance instead.',
  ]);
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
  assert.equal(s.document.activeElement === s.input(), true);
});

test('a variable: the dialog checks names and values before main does, and says a declined confirmation (#1560)', async (t) => {
  const withVariables = (own) => {
    const data = sources();
    data.overview = {
      ...data.overview,
      global: { ...data.overview.global, environment: [{ name: 'GOFLAGS', value: '-mod=mod' }] },
      workspaces: data.overview.workspaces.map((ws) => ({ ...ws, environment: own })),
    };
    return data;
  };
  let answer = { ok: false, error: { key: 'permissions.environment.error.notSaved' }, reason: 'cancelled' };
  const s = await open(t, { data: withVariables([{ name: 'LANG', value: 'de_DE.UTF-8' }]), setEnvironment: () => answer });
  await s.add('variable', 'Add variable…');
  const dialog = s.document.querySelector('.env-variable-modal [role="dialog"]');
  assert.equal(s.document.getElementById(dialog.getAttribute('aria-labelledby')).textContent, 'Add an environment variable');
  assert.equal(text(s.document.getElementById(dialog.getAttribute('aria-describedby'))),
    'For every command and Python run in customer-portal. Other workspaces keep theirs.');
  const [name, value] = dialog.querySelectorAll('input');
  assert.equal(s.document.activeElement === name, true, 'the name takes the focus');
  const submit = async () => { dialog.querySelector('button[type="submit"]').click(); await s.settle(); };
  const errors = () => [...dialog.querySelectorAll('.env-variable-dialog__error')].map(text);
  const note = () => text(dialog.querySelector('.env-variable-dialog__note:not([hidden])'));
  const type = (field, words) => { field.value = words; field.dispatchEvent(new s.dom.window.Event('input', { bubbles: true })); };
  type(name, 'PATH');
  type(value, '/x');
  await submit();
  assert.deepEqual(errors(), ['PATH decides how a program starts and cannot be set here.', '']);
  type(name, 'LANG');
  await submit();
  assert.equal(errors()[0], 'LANG is set already. Edit that row instead.');
  type(name, 'GOFLAGS');
  assert.equal(note(), 'Replaces -mod=mod, the value for all workspaces, here.');
  type(name, 'TMPDIR');
  assert.deepEqual(errors(), ['', ''], 'typing clears it');
  assert.match(note(), /^The sandbox sets TMPDIR for every run/);
  type(value, '');
  await submit();
  assert.deepEqual(errors(), ['', 'Give TMPDIR a value. To take it away, remove it.']);
  assert.equal(lastCall(s, 'setEnv'), undefined, 'caught before asking main');
  type(value, './tmp');
  await submit();
  assert.deepEqual(lastCall(s, 'setEnv'), [{ scope: 'workspace', root: ROOT, name: 'TMPDIR', value: './tmp', previousName: null }]);
  assert.equal(errors()[1], 'Not saved — the confirmation was cancelled.');

  answer = { ok: true, root: ROOT };
  s.setData(withVariables([{ name: 'LANG', value: 'de_DE.UTF-8' }, { name: 'TMPDIR', value: './tmp' }]));
  await submit();
  assert.equal(Boolean(s.document.querySelector('.env-variable-modal')), false, 'closed after it went through');
  assert.equal(text(s.$('.ws-hit__name')), 'TMPDIR', 'what was added stands on top');
  assert.equal(s.document.activeElement === s.input(), true);
});

test('a rule: an allowance or a block for this workspace, confirmed by main where it loosens (#1583)', async (t) => {
  const s = await open(t, { extra: { addToolPermissionRule: () => ({ ok: false, code: 'cancelled' }) } });
  await s.add('rule', 'Add rule…');
  const dialog = s.document.querySelector('.ws-rule-dialog');
  assert.deepEqual([dialog.getAttribute('role'), dialog.getAttribute('aria-modal')], ['dialog', 'true']);
  const options = [...dialog.querySelectorAll('option')].map((option) => option.value);
  assert.equal(options.some((value) => value.includes('shell_execute')), true, 'every tool can be named');
  dialog.querySelector('input[type="text"]').value = 'docs/**';
  dialog.dispatchEvent(new s.dom.window.Event('submit', { bubbles: true, cancelable: true }));
  await s.settle();
  const [sent] = lastCall(s, 'addToolPermissionRule');
  assert.deepEqual([sent.scope, sent.pathPattern], ['workspace', 'docs/**']);
  assert.equal(Boolean(s.document.querySelector('.ws-rule-dialog')), true, 'cancelled natively: the dialog stays');
  key(s, dialog, 'Escape');
  await s.settle();
  assert.equal(Boolean(s.document.querySelector('.ws-rule-dialog')), false);
  assert.equal(s.document.activeElement === s.input(), true);
});

test('another folder takes the field and what is open along (#1682)', async (t) => {
  const s = await open(t);
  s.input().value = 'draw';
  s.input().dispatchEvent(new s.dom.window.Event('input', { bubbles: true }));
  assert.equal(s.pageEl().hidden, true);
  await s.openFolder(OTHER);
  assert.equal(s.input().value, '');
  assert.equal(s.pageEl().hidden, false);
  assert.equal(s.document.getElementById('kit-panel-body').getAttribute('aria-label'), 'Kit of proposal-utilities');
});
