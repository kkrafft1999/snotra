'use strict';

// The kit above the file tree (#1690) on the real markup: the strip, opening
// and closing, the kinds, and that a choice made here is the dialog's own
// call. What fits into the line is in `kit-panel-view.test.js`, what needs a layout in
// `e2e/kit-panel.test.mjs`.
//
// Nodes are compared as booleans, as in workspace-page-dom.test.js.

const test = require('node:test');
const assert = require('node:assert/strict');
const { ROOT, OTHER, sources, setup, text } = require('./helpers/workspace-page.js');

const OWN = [{ kind: 'memory', count: 2 }, { kind: 'agents' }, { kind: 'image', name: 'generate_image', off: true }, { kind: 'image', name: 'view_image', off: true }];

/** The sources as main sends them: every skill with where it applies. */
function data(patch) {
  const out = sources({ own: OWN, offEverywhere: ['web'], ...patch });
  out.config.skills = out.config.skills.map((skill) => ({ ...skill, scope: skill.state === 'on' ? 'everywhere' : 'off' }));
  out.config.tools = out.config.tools.map((tool) => (tool.name === 'read_chats' ? { ...tool, scope: 'off' } : tool));
  // The folder's memory was set for this workspace earlier (#1582): its row has the menu that takes it back.
  out.memory.scopes = out.memory.scopes.map((entry) => (entry.scope === 'workspace' ? { ...entry, workspace: true } : entry));
  return out;
}

async function mount(t, { patch = {}, open = true, ...options } = {}) {
  const s = await setup(t, { data: data(patch), withPanel: true, ...options });
  if (open) await s.openFolder();
  const $ = (selector) => s.document.querySelector(selector);
  const byId = (id) => s.document.getElementById(id);
  return Object.assign(s, {
    $, byId,
    things: () => [...s.document.querySelectorAll('#kit-strip button')].map((node) => node.getAttribute('aria-label')),
    kinds: () => [...s.document.querySelectorAll('#kit-panel .kit-kind')],
    kind: (id) => $(`#kit-panel .kit-kind[data-kind="${id}"]`),
    position: () => byId('sidebar').dataset.kit,
    active: (node) => s.document.activeElement === node,
    async click(node) {
      node.click();
      await s.settle();
    },
    async press(node, key, init = {}) {
      const event = new s.dom.window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
      node.dispatchEvent(event);
      await s.settle();
      return event;
    },
  });
}

test('closed, the strip names what only this workspace has, and the files have a line of their own', async (t) => {
  const s = await mount(t);
  assert.equal(s.position(), 'closed');
  assert.deepEqual(s.things(), ['Memory: 2 facts of its own', 'Instructions: Of its own', 'Images: Off here']);
  assert.equal(s.$('#kit-strip [data-kind="image"] .ws-thing').dataset.look, 'offHere', 'told apart without the words');
  assert.equal(s.byId('kit-panel-body').hidden, true);
  assert.equal(s.$('#kit-panel .ws-page'), null, 'nothing is mounted, nothing listens');
  assert.equal(s.byId('files-head').hidden, false);
  assert.equal(text(s.byId('files-title')), 'File tree');
  assert.equal(s.byId('files-head').contains(s.byId('btn-tree-actions')), true);
});

test('without a folder there is neither; with nothing of its own the strip says so', async (t) => {
  const s = await mount(t, { open: false, patch: { own: [] } });
  for (const id of ['kit-panel', 'files-head']) assert.equal(s.byId(id).hidden, true, id);
  assert.equal(s.kitPanel.find(), false);
  assert.equal(s.kitPanel.open(), false);
  await s.openFolder();
  for (const id of ['kit-panel', 'files-head']) assert.equal(s.byId(id).hidden, false, id);
  assert.equal(s.byId('kit-strip').hidden, true);
  assert.equal(s.byId('kit-same').hidden, false);
  assert.equal(text(s.byId('kit-same')), 'as everywhere');
});

test('one click opens and one closes; the kinds say only that they are off', async (t) => {
  const s = await mount(t);
  const toggle = s.byId('btn-kit-toggle');
  assert.deepEqual([toggle.getAttribute('aria-expanded'), toggle.getAttribute('aria-label')], ['false', 'Open the kit']);
  assert.equal(s.byId('btn-show-tree').hidden, true);
  await s.click(toggle);
  assert.equal(s.position(), 'open');
  assert.equal(s.byId('btn-show-tree').hidden, false);
  assert.equal(toggle.hasAttribute('title'), false, 'no system tooltip over the whole line');
  assert.deepEqual([toggle.getAttribute('aria-expanded'), toggle.getAttribute('aria-label')], ['true', 'Close the kit']);
  assert.equal(s.kinds().length, 11);
  assert.equal(s.byId('kit-strip').hidden, true);
  const said = (id) => [text(s.kind(id)), s.kind(id).querySelector('.ws-thing').dataset.look];
  assert.deepEqual(said('memory'), ['Memory', 'own'], 'what it has of its own is counted in its lines');
  assert.deepEqual(said('rules'), ['Rules', 'own'], 'as everywhere is not pale: it is on');
  assert.deepEqual(said('web'), ['Web Off', 'off']);
  assert.deepEqual(said('image'), ['Images Off here', 'offHere']);
  assert.equal(s.byId('kit-panel-body').getAttribute('aria-label'), 'Kit of customer-portal');
  await s.click(toggle);
  assert.equal(s.position(), 'closed');
  assert.equal(s.$('#kit-panel .ws-page'), null);
});

test('a symbol opens at its kind; a kind opens in place and closes again', async (t) => {
  const s = await mount(t);
  await s.click(s.$('#kit-strip [data-kind="memory"]'));
  const memory = () => s.kind('memory').querySelector('.kit-kind__open');
  assert.equal(memory().getAttribute('aria-expanded'), 'true');
  assert.equal(s.active(memory()), true);
  assert.ok(s.kind('memory').querySelectorAll('.ws-row').length > 0);
  await s.click(s.kind('skill').querySelector('.kit-kind__open'));
  assert.equal(memory().getAttribute('aria-expanded'), 'false', 'one at a time');
  assert.equal(s.kinds().length, 11, 'the others keep their places');
  await s.click(s.kind('skill').querySelector('.kit-kind__open'));
  assert.equal(s.$('#kit-panel .ws-row'), null);
  assert.equal(s.active(s.kind('skill').querySelector('.kit-kind__open')), true);
  await s.press(s.document.activeElement, 'ArrowDown');
  assert.equal(s.active(s.kind('agents').querySelector('.kit-kind__open')), true);
});

test('a choice here is the call of the dialog, and the words follow', async (t) => {
  let next = null;
  const s = await mount(t, { setSetting: (request, { setData }) => { if (next) setData(next); return { ok: true, root: request.root, settings: null }; } });
  // Most kinds are lines that open a list in the preview (#1691); a memory set here earlier has the way back in a menu.
  const choose = async (scope) => {
    s.$(`${scope} .ws-row[data-row="memory:workspace"] .ws-row__menu-btn`).click();
    await s.click(s.$(`${scope} .ws-row[data-row="memory:workspace"] .ws-menu [data-choice="inherit"]`));
    return s.calls.filter(([name]) => name === 'setSetting').at(-1)[1];
  };
  await s.click(s.byId('btn-kit-toggle'));
  await s.click(s.kind('memory').querySelector('.kit-kind__open'));
  next = data({ own: [...OWN, { kind: 'chats', name: 'read_chats' }] });
  const fromPanel = await choose('#kit-panel');
  assert.equal(s.kind('chats').querySelector('.kit-kind__state'), null, 'on: nothing to say');
  assert.equal(s.kind('memory').contains(s.document.activeElement), true, 'the keyboard stays with the row');
  s.kitPanel.close();
  await s.openPage();
  s.openKind('memory');
  assert.deepEqual(await choose('#modal-workspace'), fromPanel);
});

test('panel and dialog stand in one document without sharing an id or a name', async (t) => {
  const s = await mount(t);
  await s.click(s.byId('btn-kit-toggle'));
  await s.click(s.kind('mcp').querySelector('.kit-kind__open'));
  await s.openPage();
  s.document.querySelector('#modal-workspace .ws-cell__open[data-kind="mcp"]').click();
  await s.settle();
  const ids = [...s.document.querySelectorAll('[id]')].map((node) => node.id);
  assert.deepEqual(ids.filter((id, at) => ids.indexOf(id) !== at), []);
  const names = (scope) => new Set([...s.document.querySelectorAll(`${scope} input[type="radio"]`)].map((node) => node.name));
  assert.deepEqual([...names('#kit-panel')].filter((name) => names('#modal-workspace').has(name)), []);
});

test('the field: ⌘J opens the panel on it, Escape leads back and closes what it opened', async (t) => {
  const s = await mount(t);
  const chat = s.byId('chat-input');
  chat.focus();
  assert.equal(s.kitPanel.find(), true);
  await s.settle();
  const input = s.$('#kit-panel .ws-find__input');
  assert.equal(s.active(input), true);
  assert.equal(input.placeholder, 'What do you need here?');
  input.value = 'memory';
  input.dispatchEvent(new s.dom.window.Event('input', { bubbles: true }));
  assert.ok(s.document.querySelectorAll('#kit-panel .ws-hit').length > 0);
  assert.equal(s.$('#kit-panel .ws-page').hidden, true, 'the hits take the place of the kinds');
  await s.press(input, 'Escape');
  assert.equal(s.position(), 'open', 'the first Escape empties the field');
  assert.equal(input.value, '');
  await s.press(input, 'Escape');
  assert.equal(s.position(), 'closed');
  assert.equal(s.active(chat), true);

  // Open already, it stays open; a click inside is no visit.
  await s.click(s.byId('btn-kit-toggle'));
  chat.focus();
  s.kitPanel.find();
  await s.press(s.document.activeElement, 'Escape');
  assert.equal(s.position(), 'open');
  assert.equal(s.active(chat), true);
  await s.press(s.kind('rules').querySelector('.kit-kind__open'), 'Escape');
  assert.equal(s.position(), 'open');
});

test('the line of the files brings the tree back', async (t) => {
  const s = await mount(t);
  await s.click(s.byId('btn-kit-toggle'));
  await s.click(s.byId('btn-show-tree'));
  assert.equal(s.position(), 'closed');
  assert.equal(s.byId('btn-show-tree').hidden, true);
  assert.equal(s.$('#kit-panel .ws-page'), null);
});

test('a symbol has a quick tooltip of its own instead of the system one', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 10_000 });
  const s = await mount(t);
  const symbol = s.$('#kit-strip [data-kind="memory"]');
  const tip = () => s.$('.hover-tip');
  assert.equal(symbol.hasAttribute('title'), false);
  assert.equal(tip().hidden, true);
  const over = (node) => node.dispatchEvent(new s.dom.window.Event('pointerover', { bubbles: true }));
  over(symbol);
  t.mock.timers.tick(50);
  assert.equal(tip().hidden, true);
  t.mock.timers.tick(60);
  assert.equal(tip().hidden, false);
  assert.equal(text(tip().querySelector('strong')), 'Memory');
  assert.ok(text(tip()).includes('2 facts of its own'));
  over(s.$('#kit-strip [data-kind="image"]'));
  assert.equal(text(tip().querySelector('strong')), 'Images', 'from one to the next at once');
  await s.press(s.byId('btn-kit-toggle'), 'Escape');
  assert.equal(tip().hidden, true);
});

test('another folder, a changed permission and another language are followed', async (t) => {
  const s = await mount(t);
  s.setData(sources({ own: [{ kind: 'agents' }] }));
  for (const listener of s.listeners.permissions) listener({});
  await s.settle();
  assert.deepEqual(s.things(), ['Instructions: Of its own']);
  await s.click(s.byId('btn-kit-toggle'));
  s.setData(sources({ own: [{ kind: 'memory', count: 1 }], offEverywhere: ['web'] }));
  await s.openFolder(OTHER);
  assert.equal(s.appStore.rootPath, OTHER);
  assert.equal(s.byId('kit-panel-body').getAttribute('aria-label'), `Kit of ${OTHER.split('/').at(-1)}`);
  assert.equal(text(s.kind('image')), 'Images', 'off in the other folder only');
  const { setLocale } = await require('./helpers/dom.js').importRenderer('i18n.js');
  setLocale('de', { force: true });
  await s.settle();
  assert.equal(text(s.byId('files-title')), 'Dateibaum');
  assert.equal(s.byId('btn-kit-toggle').getAttribute('aria-label'), 'Ausstattung schließen');
  assert.equal(text(s.kind('web').querySelector('.kit-kind__state')), 'Aus');
  setLocale('en', { force: true });
  assert.notEqual(ROOT, OTHER);
});

test('the kinds stand in the columns of the dialog, the settings apart; the arrows cross them (#1691)', async (t) => {
  const s = await mount(t);
  await s.click(s.byId('btn-kit-toggle'));
  const columns = [...s.document.querySelectorAll('#kit-panel .kit-column')];
  assert.deepEqual(columns.map((node) => [node.querySelector('h3')?.textContent ?? null, [...node.querySelectorAll('.kit-kind')].map((kind) => kind.dataset.kind)]), [
    ['Knowledge', ['memory', 'rules', 'skill', 'agents']],
    ['Tools & data', ['files', 'shell', 'web', 'mcp', 'image', 'chats']],
    [null, ['settings']],
  ]);
  const opener = (id) => s.kind(id).querySelector('.kit-kind__open');
  opener('agents').focus();
  await s.press(opener('agents'), 'ArrowDown');
  assert.equal(s.active(opener('files')), true);
});

test('a source opens its file in the preview, and the one on show is marked (#1691)', async (t) => {
  const opened = [];
  let shown = '';
  const s = await mount(t, { openFile: (file) => opened.push(file), shownFile: () => shown });
  await s.click(s.byId('btn-kit-toggle'));
  await s.click(s.kind('memory').querySelector('.kit-kind__open'));
  const files = () => [...s.document.querySelectorAll('#kit-panel .ws-row__file')];
  assert.deepEqual(files().map(text), ['Memory of this workspace 2', 'Global memory 0']);
  files()[1].click();
  assert.deepEqual(opened.pop(), { kind: 'memory', source: 'user', name: '' });
  shown = 'memory:user:';
  s.kitPanel.markShown();
  assert.deepEqual(files().map((node) => node.getAttribute('aria-current')), [null, 'true']);
  await s.kitPanel.refresh();
  assert.deepEqual(files().map((node) => node.getAttribute('aria-current')), [null, 'true'], 'drawn anew, it keeps the mark');

  await s.click(s.kind('rules').querySelector('.kit-kind__open'));
  assert.deepEqual(files().map((node) => node.dataset.file), ['rules:workspace:', 'rules:user:'], 'two lists, their files are in the preview (#1691)');
  await s.click(s.kind('agents').querySelector('.kit-kind__open'));
  assert.deepEqual(files().map((node) => node.dataset.file), ['instructions:workspace:', 'instructions:user:']);
  files()[0].click();
  assert.deepEqual(opened.pop(), { kind: 'instructions', source: 'workspace', name: '' });
  await s.click(s.kind('skill').querySelector('.kit-kind__open'));
  assert.deepEqual(files().map((node) => node.dataset.file), ['skills:workspace:', 'skills:user:']);
  assert.deepEqual(files().map(text), ['Skills of this workspace 1', 'Global skills 1']);
  assert.equal(s.kind('skill').querySelector('.ws-group__add'), null, 'adding is done in the list');
});

test('a warning stands only at the line whose list holds the reason, not at its kind (#1691)', async (t) => {
  const patch = data();
  const s = await mount(t, { patch: { config: { ...patch.config, skills: [
    { name: 'minutes', source: 'user-agents', state: 'on', scope: 'everywhere' },
    { name: 'zebra', source: 'user-agents', state: 'invalid' },
  ] } } });
  await s.click(s.byId('btn-kit-toggle'));
  const sign = (node) => node.querySelector('.kit-kind__alert')?.title ?? null;
  assert.equal(s.$('#kit-panel .kit-kind__alert'), null, 'folded, nothing is said');
  await s.click(s.kind('skill').querySelector('.kit-kind__open'));
  assert.match(sign(s.$('#kit-panel [data-row="skills:user"]')), /zebra/);
  assert.equal(s.document.querySelectorAll('#kit-panel .kit-kind__alert').length, 1, 'neither at the kind nor at the line that is fine');
});

test('the web is one line that opens its one list, with nothing to unfold', async (t) => {
  const opened = [];
  const base = sources();
  const tool = (name, scope) => ({ name, group: 'web', on: scope === 'everywhere', reason: scope === 'everywhere' ? null : 'switchedOff', setup: null, scope });
  const s = await mount(t, {
    patch: { offEverywhere: [], config: { ...base.config, tools: [tool('web_search', 'offHere'), tool('fetch_url', 'everywhere')] } },
    openFile: (file) => opened.push(file),
    shownFile: () => (opened.length ? 'web:workspace:' : ''),
  });
  await s.click(s.byId('btn-kit-toggle'));
  const web = () => s.kind('web').querySelector('.kit-kind__open');
  await s.click(s.kind('chats').querySelector('.kit-kind__open'));
  assert.equal(web().hasAttribute('aria-expanded'), false);
  assert.equal(text(s.kind('web').querySelector('.kit-kind__state')), 'Search off here', 'one of the two is named');
  await s.click(web());
  assert.deepEqual(opened, [{ kind: 'web', source: 'workspace', name: '' }]);
  assert.equal(s.kind('web').querySelector('.kit-kind__rows'), null);
  assert.equal(s.kind('chats').querySelector('.kit-kind__rows'), null, 'one at a time');
  assert.equal(s.active(web()), true);
  s.kitPanel.markShown();
  assert.equal(web().getAttribute('aria-current'), 'true');
  // From the field and from the strip it is the same list.
  s.kitPanel.open({ kind: 'web' });
  await s.settle();
  assert.equal(opened.length, 2);
});

test('the settings are two lines as well, and what they hold is in the preview (#1691)', async (t) => {
  const opened = [];
  const s = await mount(t, { openFile: (file) => opened.push(file) });
  await s.click(s.$('#btn-kit-toggle'));
  await s.click(s.kind('settings').querySelector('.kit-kind__open'));
  const files = [...s.kind('settings').querySelectorAll('.ws-row__file')];
  assert.deepEqual(files.map(text), ['Settings of this workspace', 'Global settings']);
  assert.equal(s.kind('settings').querySelector('.ws-row__menu-btn, .ws-group__add'), null, 'changing and adding is done in the list');
  files[0].click();
  assert.deepEqual(opened, [{ kind: 'settings', source: 'workspace', name: '' }]);
});

test('the MCP servers are two lines like the commands: this workspace and global, with those that are on (#1691)', async (t) => {
  const base = data();
  const config = {
    ...base.config,
    mcpServers: [
      { id: 'gitlab', label: 'GitLab', enabled: true, available: false, scope: 'offHere' },
      { id: 'atlassian', label: 'Atlassian', enabled: true, available: true, scope: 'everywhere' },
    ],
  };
  const s = await mount(t, { patch: { config }, openFile: () => {} });
  await s.click(s.$('#btn-kit-toggle'));
  await s.click(s.kind('mcp').querySelector('.kit-kind__open'));
  const lines = [...s.kind('mcp').querySelectorAll('.ws-row')];
  assert.deepEqual(lines.map((row) => row.dataset.row), ['mcp:workspace', 'mcp:user']);
  assert.deepEqual(lines.map((row) => text(row.querySelector('.ws-row__count'))), ['1', '2']);
  assert.match(text(lines[0]), /Off here: GitLab/);
  assert.ok(lines[0].querySelector('.kit-kind__alert'), 'the one that could not be reached is said where it is used');
  assert.equal(lines[1].querySelector('.kit-kind__alert'), null, 'and only once');
});
