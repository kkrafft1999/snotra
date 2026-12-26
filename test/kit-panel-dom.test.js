'use strict';

// The kit above the file tree (#1690) on the real markup: the strip, opening
// and closing, the switch *This workspace | Global* (#1696), and that each kind
// opens its list in the preview. What fits into the line is in
// `kit-panel-view.test.js`, what needs a layout in `e2e/kit-panel.test.mjs`.
//
// Nodes are compared as booleans, as in workspace-page-dom.test.js.

const test = require('node:test');
const assert = require('node:assert/strict');
const { importRenderer } = require('./helpers/dom.js');
const { ROOT, OTHER, sources, setup, text } = require('./helpers/workspace-page.js');

const OWN = [{ kind: 'memory', count: 2 }, { kind: 'agents' }, { kind: 'image', name: 'generate_image', off: true }, { kind: 'image', name: 'view_image', off: true }];

/** The sources as main sends them: every skill with where it applies. */
function data(patch) {
  const out = sources({ own: OWN, offEverywhere: ['web'], ...patch });
  out.config.skills = out.config.skills.map((skill) => ({ ...skill, scope: skill.state === 'on' ? 'everywhere' : 'off' }));
  out.config.tools = out.config.tools.map((tool) => (tool.name === 'read_chats' ? { ...tool, scope: 'off' } : tool));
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
    opener: (id) => $(`#kit-panel .kit-kind[data-kind="${id}"] .kit-kind__open`),
    level: (id) => $(`#kit-panel input[name="kit-level"][value="${id}"]`),
    async chooseLevel(id) {
      $(`#kit-panel input[name="kit-level"][value="${id}"]`).click();
      await s.settle();
    },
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
  assert.deepEqual(s.things(), ['Memory: 2 facts of its own', 'Rules: 1 of its own', 'Images: Off here'], 'AGENTS.md counts among the rules');
  assert.equal(s.$('#kit-strip [data-kind="image"] .ws-thing').dataset.look, 'offHere', 'told apart without the words');
  assert.equal(s.byId('kit-panel-body').hidden, true);
  assert.equal(s.$('#kit-panel .ws-page') === null, true, 'nothing is mounted, nothing listens');
  assert.equal(s.byId('files-head').hidden, false);
  assert.equal(text(s.byId('files-title')), 'File tree');
  assert.equal(s.byId('files-head').contains(s.byId('btn-tree-actions')), true);
});

test('without a folder the kit is there with what is global; with nothing of its own the strip says so', async (t) => {
  const opened = [];
  const s = await mount(t, { open: false, patch: { own: [] }, openFile: (file) => opened.push(file) });
  assert.deepEqual([s.byId('kit-panel').hidden, s.byId('files-head').hidden], [false, true]);
  assert.equal(s.kitPanel.find(), false, 'nothing to search yet');
  await s.click(s.byId('btn-kit-toggle'));
  assert.equal(text(s.byId('kit-title')), 'Global kit');
  assert.deepEqual([s.level('workspace').disabled, s.level('user').checked], [true, true]);
  assert.deepEqual(s.kinds().map((node) => node.dataset.kind), ['memory', 'rules', 'skill', 'files', 'shell', 'mcp', 'settings']);
  assert.equal(s.byId('btn-show-tree').hidden, true, 'there is no tree to come back to');
  await s.click(s.opener('skill'));
  assert.deepEqual(opened, [{ kind: 'skills', source: 'user', name: '' }]);
  await s.click(s.byId('btn-kit-toggle'));

  await s.openFolder();
  assert.equal(text(s.byId('kit-title')), 'Kit');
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
  assert.equal(s.kinds().length, 10);
  assert.equal(s.byId('kit-strip').hidden, true);
  const said = (id) => [text(s.kind(id)), s.kind(id).querySelector('.ws-thing').dataset.look];
  assert.deepEqual(said('memory'), ['Memory', 'own'], 'what it has of its own is counted in its list');
  assert.deepEqual(said('rules'), ['Rules', 'own'], 'as everywhere is not pale: it is on');
  assert.deepEqual(said('web'), ['Web Off', 'off']);
  assert.deepEqual(said('image'), ['Images Off here', 'offHere']);
  assert.equal(s.byId('kit-panel-body').getAttribute('aria-label'), 'Kit of customer-portal');
  await s.click(toggle);
  assert.equal(s.position(), 'closed');
  assert.equal(s.$('#kit-panel .ws-page') === null, true);
});

test('a kind opens its list in the preview, from its line and from the strip, and nothing unfolds (#1696)', async (t) => {
  const opened = [];
  let shown = '';
  const s = await mount(t, { openFile: (file) => opened.push(file), shownFile: () => shown });
  await s.click(s.$('#kit-strip [data-kind="memory"]'));
  assert.deepEqual(opened.splice(0), [{ kind: 'memory', source: 'workspace', name: '' }]);
  assert.equal(s.active(s.opener('memory')), true, 'the keyboard is at the kind');
  assert.equal(s.opener('memory').hasAttribute('aria-expanded'), false);
  const lists = ['memory', 'rules', 'skills', 'folders', 'commands', 'web', 'mcp', 'images', 'chats', 'settings'];
  for (const kind of s.kinds()) kind.querySelector('.kit-kind__open').click();
  assert.deepEqual(opened.map((ref) => `${ref.kind}:${ref.source}`), lists.map((kind) => `${kind}:workspace`));
  assert.equal(s.document.querySelectorAll('#kit-panel .ws-row').length, 0, 'what is in a list stands in the preview');

  const marked = () => s.kinds().filter((kind) => kind.querySelector('[aria-current="true"]')).map((kind) => kind.dataset.kind);
  shown = 'rules:workspace:';
  s.kitPanel.markShown();
  assert.deepEqual(marked(), ['rules']);
  await s.kitPanel.refresh();
  assert.deepEqual(marked(), ['rules'], 'drawn anew, it keeps the mark');
});

test('Global has the lists of what holds in every workspace; another folder starts with itself (#1696)', async (t) => {
  const opened = [];
  const s = await mount(t, { openFile: (file) => opened.push(file) });
  await s.click(s.byId('btn-kit-toggle'));
  assert.equal(s.level('workspace').checked, true);
  assert.equal(s.$('#kit-panel .kit-level [role="radiogroup"]').getAttribute('aria-label'), 'Whose kit is shown');
  s.level('user').focus();
  await s.chooseLevel('user');
  assert.equal(text(s.byId('kit-title')), 'Global kit');
  assert.equal(s.active(s.level('user')), true, 'the keyboard stays in the switch');
  assert.deepEqual(s.kinds().map((node) => node.dataset.kind), ['memory', 'rules', 'skill', 'files', 'shell', 'mcp', 'settings'], 'nothing global in the web, the images and the chats');
  assert.equal(s.$('#kit-panel .kit-kind__state') === null, true, 'nothing is off there');
  assert.equal(s.$('#kit-panel .ws-find__input').placeholder, 'Search what is global');
  await s.click(s.opener('shell'));
  assert.deepEqual(opened, [{ kind: 'commands', source: 'user', name: '' }]);
  await s.openFolder(OTHER);
  assert.equal(s.level('workspace').checked, true);
  assert.equal(s.kinds().length, 10);
});

test('the switch and the list on show follow each other (#1696)', async (t) => {
  const s = await mount(t);
  s.kitPanel.close();
  const { createWorkspacePage } = await importRenderer('components', 'WorkspacePage.js');
  const { initKitPanel } = await importRenderer('components', 'KitPanel.js');
  let shown = null;
  const lists = [];
  const getRoot = () => s.appStore.rootPath;
  const kit = initKitPanel({
    api: s.api, getRoot, getShown: () => shown, openList: (ref) => lists.push(ref),
    page: createWorkspacePage({ api: s.api, getRoot, openSettings() {} }),
  });
  shown = { kind: 'rule', source: 'user-snotra', name: 'tone' };
  kit.open();
  await s.settle();
  assert.equal(s.level('user').checked, true, 'a global rule is on show');
  assert.deepEqual(lists, [], 'following opens nothing');
  await s.chooseLevel('workspace');
  assert.deepEqual(lists.pop(), { kind: 'rules', source: 'workspace', name: '' });
  shown = { kind: 'web', source: 'workspace', name: '' };
  await s.chooseLevel('user');
  assert.deepEqual(lists.pop(), { kind: 'memory', source: 'user', name: '' }, 'the web has no global list');
  shown = null;
  await s.chooseLevel('workspace');
  assert.deepEqual(lists, [], 'a file on show stays');
  kit.close();
});

test('panel and dialog stand in one document without sharing an id or a name', async (t) => {
  const s = await mount(t);
  await s.click(s.byId('btn-kit-toggle'));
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
  await s.press(s.opener('rules'), 'Escape');
  assert.equal(s.position(), 'open');
});

test('the line of the files brings the tree back', async (t) => {
  const s = await mount(t);
  await s.click(s.byId('btn-kit-toggle'));
  await s.click(s.byId('btn-show-tree'));
  assert.equal(s.position(), 'closed');
  assert.equal(s.byId('btn-show-tree').hidden, true);
  assert.equal(s.$('#kit-panel .ws-page') === null, true);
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
  s.setData(sources({ own: [{ kind: 'rules', name: 'frontend' }, { kind: 'agents' }] }));
  for (const listener of s.listeners.permissions) listener({});
  await s.settle();
  assert.deepEqual(s.things(), ['Rules: 2 of its own']);
  await s.click(s.byId('btn-kit-toggle'));
  s.setData(sources({ own: [{ kind: 'memory', count: 1 }], offEverywhere: ['web'] }));
  await s.openFolder(OTHER);
  assert.equal(s.appStore.rootPath, OTHER);
  assert.equal(s.byId('kit-panel-body').getAttribute('aria-label'), `Kit of ${OTHER.split('/').at(-1)}`);
  assert.equal(text(s.kind('image')), 'Images', 'off in the other folder only');
  const { setLocale } = await importRenderer('i18n.js');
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
    ['Knowledge', ['memory', 'rules', 'skill']],
    ['Tools & data', ['files', 'shell', 'web', 'mcp', 'image', 'chats']],
    [null, ['settings']],
  ]);
  s.opener('skill').focus();
  await s.press(s.opener('skill'), 'ArrowDown');
  assert.equal(s.active(s.opener('files')), true);
});

test('a warning stands at the kind whose list holds the reason; what is global is said at Global (#1696)', async (t) => {
  const patch = data();
  const s = await mount(t, { patch: { config: { ...patch.config, skills: [
    { name: 'minutes', source: 'user-agents', state: 'on', scope: 'everywhere' },
    { name: 'zebra', source: 'user-agents', state: 'invalid' },
  ] } } });
  const sign = (node) => node.querySelector('.kit-kind__alert')?.title ?? null;
  const warned = () => s.kinds().filter(sign).map((kind) => kind.dataset.kind);
  await s.click(s.byId('btn-kit-toggle'));
  assert.deepEqual(warned(), ['shell', 'mcp'], 'a program of this workspace that is missing, and a server used here');
  assert.match(sign(s.kind('mcp')), /Atlassian/);
  const globalOption = () => s.level('user').closest('label');
  assert.match(sign(globalOption()), /zebra/, 'the skill is global: it is said at the way there');
  await s.chooseLevel('user');
  assert.match(sign(s.kind('skill')), /zebra/);
  assert.equal(sign(s.kind('shell')), null, 'the program belongs to the workspace');
  assert.equal(sign(globalOption()), null, 'said once');
});

test('one of the web tools that is off here is named at its kind', async (t) => {
  const base = sources();
  const tool = (name, scope) => ({ name, group: 'web', on: scope === 'everywhere', reason: scope === 'everywhere' ? null : 'switchedOff', setup: null, scope });
  const s = await mount(t, { patch: { offEverywhere: [], config: { ...base.config, tools: [tool('web_search', 'offHere'), tool('fetch_url', 'everywhere')] } } });
  await s.click(s.byId('btn-kit-toggle'));
  assert.equal(text(s.kind('web').querySelector('.kit-kind__state')), 'Search off here');
});
