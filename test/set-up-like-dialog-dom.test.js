// The *Set up like…* dialog (#1585) on the real markup, opened from the
// welcome. Main is faked: what may come over is tested in
// workspace-set-up-like.test.js.
//
// Nodes are compared as booleans: a failing `assert.equal` on a happy-dom node
// formats the whole DOM graph and hangs.

const test = require('node:test');
const assert = require('node:assert/strict');
const { importRenderer, setupRendererDom, flush } = require('./helpers/dom.js');

const ROOT = '/Users/u/proposal-new';
const FROM = '/Users/u/proposal-old';
const row = (id, group, kind, name, patch = {}) => ({ id, group, kind, name, preselected: group === 'item', ...patch });
const ROWS = [
  row('tool:on:shell_execute', 'item', 'tool', 'shell_execute', { on: true, execution: true }),
  row('skill:off:pdf', 'item', 'skill', 'pdf', { on: false }),
  row('setting:pythonInterpreterPath', 'item', 'setting', 'pythonInterpreterPath', { value: './.venv/bin/python', preselected: false }),
  row('setting:rulesWorkspaceEnabled', 'item', 'setting', 'rulesWorkspaceEnabled', { value: false }),
  row('blocks', 'item', 'blocks', '', { count: 2 }),
  row('host:api.example.com', 'grant', 'host', 'api.example.com'),
  row('program:/opt/glab', 'grant', 'program', 'glab', { target: '/opt/glab', hosts: ['a.example', 'b.example'] }),
  row('folder:write:/Users/u/shared', 'grant', 'folder', '/Users/u/shared', { write: true }),
  row('left:sandbox', 'left', 'sandbox', ''),
  row('left:allowRules', 'left', 'allowRules', '', { count: 1 }),
];

async function setup(t, { refused = false, rows = ROWS, accept = { ok: true, taken: 4, failed: [] }, locale = 'en' } = {}) {
  const dom = setupRendererDom();
  t.after(dom.cleanup);
  const { setLocale } = await importRenderer('i18n.js');
  setLocale(locale, { force: true });
  const { initWorkspaceWelcome } = await importRenderer('components', 'WorkspaceWelcome.js');
  const { document } = dom;
  const host = document.getElementById('workspace-welcome');
  const calls = [];
  const welcome = initWorkspaceWelcome({
    api: {
      reviewWorkspaceArrival: async () => ({
        ok: true, root: ROOT, name: 'proposal-new', due: true, there: {}, suggestions: [],
        similar: [{ root: FROM, name: 'proposal-old' }, { root: '/Users/u/a/x', name: 'x' }, { root: '/Users/u/b/x', name: 'x' }],
      }),
      noteWorkspaceWelcomed: async () => ({ ok: true }),
      describeSetUpLike: async (request) => { calls.push(['describe', request.from]); if (refused) return { ok: false, error: { key: 'workspaceLike.error.changed' } }; return { ok: true, name: 'proposal-new', like: 'proposal-old', rows }; },
      acceptSetUpLike: async (request) => { calls.push(['accept', request.ids]); return accept; },
    },
    host, getRoot: () => ROOT, getHomeDir: () => '/Users/u', present: async () => true, leave: () => {}, openPage: () => {},
  });
  await welcome.showIfDue(ROOT);
  const settle = async () => { for (let i = 0; i < 6; i += 1) await flush(); };
  // Twice, as a double click does: one dialog.
  host.querySelector('.ws-welcome__like-button').click();
  host.querySelector('.ws-welcome__like-option').click();
  host.querySelector('.ws-welcome__like-option').click();
  await settle();
  const dialog = () => document.querySelector('.set-up-like-dialog');
  return { host, dialog, calls, settle, texts: (selector) => [...document.querySelectorAll(selector)].map((node) => node.textContent) };
}

test('the welcome names the workspaces, a name used twice with its path', async (t) => {
  const { texts, calls } = await setup(t);
  assert.deepEqual(texts('.ws-welcome__like-option'), ['proposal-old', 'x ~/a/x', 'x ~/b/x']);
  assert.deepEqual(calls, [['describe', FROM]]);
});

test('three groups: what comes over ticked, grants not, the rest without a tick', async (t) => {
  const { dialog, texts } = await setup(t);
  assert.deepEqual(texts('.set-up-like-dialog h2'), ['Set up proposal-new like proposal-old?']);
  assert.deepEqual(texts('.set-up-like-dialog h3'), ['Comes over · 5', 'To grant · 3', 'Not copied · 2']);
  assert.deepEqual(texts('.set-up-like-dialog .setup-list-row__name'), [
    'Switch on “Run commands” here', 'Leave out the skill pdf here', 'Python interpreter ./.venv/bin/python', 'Rules of the folder off', '2 rules that block',
    'Connection to api.example.com', 'Program glab with 2 hosts', 'Read and write ~/shared', 'Sandbox off', '1 rule that allows',
  ]);
  const boxes = [...dialog().querySelectorAll('input')];
  assert.deepEqual(boxes.map((box) => box.checked), [true, true, false, true, true, false, false, false]);
  assert.deepEqual(texts('.set-up-like-dialog__take'), ['Take over 4']);
});

test('taking over sends the ticks and says so in the welcome', async (t) => {
  const { host, dialog, calls, texts, settle } = await setup(t, { accept: { ok: true, taken: 4, failed: ['tool:on:shell_execute'] } });
  dialog().querySelector('[data-id="host:api.example.com"]').click();
  assert.deepEqual(texts('.set-up-like-dialog__take'), ['Take over 5']);
  dialog().querySelector('.set-up-like-dialog__take').click();
  await settle();
  assert.deepEqual(calls.at(-1), ['accept', ['tool:on:shell_execute', 'skill:off:pdf', 'setting:rulesWorkspaceEnabled', 'blocks', 'host:api.example.com']]);
  assert.equal(Boolean(dialog()), false);
  assert.match(host.querySelector('.ws-welcome__status').textContent, /4 entries from proposal-old/);
  assert.match(host.querySelector('[role="alert"]').textContent, /1 entry did not come over/);
});

test('cancelling the system dialog keeps this one; Escape closes it without copying', async (t) => {
  const { host, dialog, calls, settle } = await setup(t, { accept: { ok: false, code: 'cancelled', error: { key: 'setupList.error.notConfirmed' } } });
  dialog().querySelector('.set-up-like-dialog__take').click();
  await settle();
  assert.equal(Boolean(dialog()), true);
  const before = calls.length;
  dialog().dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await settle();
  assert.equal(Boolean(dialog()), false);
  assert.equal(calls.length, before);
  assert.equal(host.querySelector('.ws-welcome__status').textContent, '');
});

test('nothing to copy says so; German speaks German', async (t) => {
  const { dialog, texts } = await setup(t, { rows: [], locale: 'de' });
  assert.deepEqual(texts('.set-up-like-dialog h2'), ['proposal-new einrichten wie proposal-old?']);
  assert.match(texts('.set-up-like-dialog .setup-list-dialog__nothing')[0], /schon alles/);
  assert.equal(Boolean(dialog().querySelector('.set-up-like-dialog__take')), false);
});

test('a workspace that is gone by now is said, not passed over', async (t) => {
  const { host, dialog } = await setup(t, { refused: true });
  assert.equal(Boolean(dialog()), false);
  assert.match(host.querySelector('[role="alert"]').textContent, /changed while you looked/);
});
