// The sign of a workspace (#1679) on the real markup: what is drawn, where it
// shows, and choosing another one in the list of workspaces. The rule and the
// store are in `workspace-signs.test.js`; main is faked here.
//
// Nodes are compared as booleans: a failing `assert.equal` on a happy-dom node
// formats the whole DOM graph and hangs.

const test = require('node:test');
const assert = require('node:assert/strict');
const { importRenderer, setupRendererDom, flush } = require('./helpers/dom.js');
const { SIGN_OBJECTS, SIGN_SHAPES, FURNISHING_KINDS } = require('../src/shared/contracts/workspace-signs');
const { MESSAGES } = require('../src/shared/i18n');

const ROOT = '/Users/u/garden-planner';
const OTHER = '/Users/u/customer-portal';
const GONE = '/Users/u/old-notes';

const settle = async () => { for (let i = 0; i < 6; i += 1) await flush(); };
/** What a drawn sign shows: `object/shape look`. */
const drawn = (host) => {
  const sign = host?.querySelector('.ws-sign');
  if (!sign) return null;
  const look = [...sign.classList].find((name) => name.startsWith('ws-sign--'))?.slice('ws-sign--'.length);
  return `${sign.dataset.object}/${sign.dataset.shape} ${look}`;
};

async function setup(t, { signs: initial = null, refuse = false } = {}) {
  const dom = setupRendererDom();
  t.after(dom.cleanup);
  const { initFileTree } = await importRenderer('components', 'FileTree.js');
  const { initWorkspaceHeader } = await importRenderer('components', 'WorkspaceHeader.js');
  const { createWorkspaceSigns } = await importRenderer('state', 'workspace-signs.js');
  const { appStore } = await importRenderer('state', 'store.js');
  appStore.rootPath = null;
  appStore.activeTreeItem = null;
  appStore.showHiddenFiles = false;

  const main = {
    signs: initial || {
      [ROOT]: { object: 'plant', shape: 'arch' },
      [OTHER]: { object: 'globe', shape: 'arch' },
      [GONE]: { object: 'plant', shape: 'tag' },
    },
    changes: [],
  };
  const api = {
    activateFolder: async () => ({ ok: true }),
    getFolderHistory: async () => ({
      paths: [ROOT, OTHER],
      entries: [{ path: ROOT, missing: false }, { path: OTHER, missing: false }, { path: GONE, missing: true }],
    }),
    listWorkspaces: async () => ({
      ok: true,
      rooms: [ROOT, OTHER, GONE].map((root, i) => ({ root, name: root.split('/').at(-1), missing: root === GONE, open: root === appStore.rootPath, at: 9 - i, state: null, chat: null })),
    }),
    getWorkspaceDetails: async () => ({ ok: false }),
    readDirectory: async () => ({ entries: [], hidden: 0 }),
    onFsTreeChanged: () => () => {},
    onFsItemDeleted: () => {},
    getWorkspaceSigns: async () => ({ ok: true, signs: main.signs }),
    setWorkspaceSign: async ({ root, object, shape }) => {
      main.changes.push(`${object}/${shape}`);
      if (refuse) return { ok: false, error: { key: 'settings.error.workspaceSign.taken' } };
      main.signs = { ...main.signs, [root]: { object, shape } };
      return { ok: true, root, signs: main.signs };
    },
  };
  const signs = createWorkspaceSigns({ api });
  const tree = initFileTree({
    api,
    appStore,
    workspaceSigns: signs,
    workspaceHeader: initWorkspaceHeader({ signs }),
    onInputChanged() {},
    onWorkspaceChanged() {},
    onProjectOpened() {},
    sendChatMessage() {},
    activeProviderConfigured: () => true,
  });
  await flush();
  const { document } = dom;
  return {
    dom, document, main, signs, tree,
    byId: (id) => document.getElementById(id),
    head: () => document.querySelector('.room-preview__head'),
    listOpen: () => !document.getElementById('modal-workspaces').classList.contains('hidden'),
    picker: () => document.querySelector('.ws-sign-picker'),
    option: (part, value) => document.querySelector(`.ws-sign-picker__grid--${part} input[value="${value}"]`),
    async openFolder(folder = ROOT) {
      await tree.openProject(folder);
      await settle();
    },
    async openPicker() {
      tree.openWorkspaceList();
      await settle();
      document.querySelector('.ws-sign-button').click();
      await settle();
    },
    async pick(input) {
      input.checked = true;
      input.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
      await settle();
    },
    key(target, key) {
      const event = new dom.window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
      target.dispatchEvent(event);
      return event;
    },
  };
}

// ── The drawings ────────────────────────────────────────────────────────────

test('the contract and the drawings name the same objects, shapes and kinds; each has its words', async (t) => {
  t.after(setupRendererDom().cleanup);
  const symbols = await importRenderer('utils', 'workspace-symbols.js');
  assert.deepEqual(Object.keys(symbols.OBJECT_DRAWINGS), [...SIGN_OBJECTS]);
  assert.deepEqual(Object.keys(symbols.SHAPE_DRAWINGS), [...SIGN_SHAPES]);
  assert.deepEqual(Object.keys(symbols.FURNISHING_DRAWINGS), [...FURNISHING_KINDS]);
  for (const locale of ['en', 'de']) {
    for (const id of SIGN_OBJECTS) assert.ok(MESSAGES[locale][`workspaceSign.object.${id}`], `${locale}: ${id}`);
    for (const id of SIGN_SHAPES) assert.ok(MESSAGES[locale][`workspaceSign.shape.${id}`], `${locale}: ${id}`);
  }
});

test('the drawings bring no colour of their own', async (t) => {
  t.after(setupRendererDom().cleanup);
  const symbols = await importRenderer('utils', 'workspace-symbols.js');
  const all = JSON.stringify([symbols.OBJECT_DRAWINGS, symbols.FURNISHING_DRAWINGS, symbols.HALO_PATCHES]);
  assert.doesNotMatch(all, /fill=|stroke=|style=|#[0-9a-f]{3}/i);
  const roles = new Set([...all.matchAll(/class=\\"([^"\\]*)\\"/g)].flatMap((match) => match[1].split(' ')));
  assert.deepEqual([...roles].sort(), ['ns', 's1', 's2', 's3', 's4', 'sk', 'sl', 'st']);
});

test('a sign is decoration; one that names nothing known is an empty outline', async (t) => {
  t.after(setupRendererDom().cleanup);
  const { workspaceSign, furnishingSymbol } = await importRenderer('components', 'WorkspaceSign.js');
  const sign = workspaceSign({ object: 'anchor', shape: 'tag' }, { size: 32, look: 'here' });
  assert.equal(sign.getAttribute('aria-hidden'), 'true');
  assert.equal(Boolean(sign.querySelector('title, text')), false);
  assert.equal(sign.classList.contains('ws-sign--here'), true);
  assert.equal(Boolean(sign.querySelector('.ws-symbol--small')), true, 'small: without its fine lines');
  assert.equal(Boolean(workspaceSign({ object: 'anchor', shape: 'tag' }, { size: 52 }).querySelector('.ws-symbol--small')), false);
  for (const nothing of [null, undefined, { object: 'constructor', shape: 'tag' }, { object: '"><img src=x>', shape: 'tag' }]) {
    const empty = workspaceSign(nothing);
    assert.equal(empty.classList.contains('ws-sign--outline'), true);
    assert.equal(Boolean(empty.querySelector('.ws-symbol, img')), false);
  }
  assert.equal(furnishingSymbol('skill').getAttribute('aria-hidden'), 'true');
  assert.equal(furnishingSymbol('constructor'), null);
});

// ── Where it shows ──────────────────────────────────────────────────────────

test('title bar and list show it; the name stays the label', async (t) => {
  const app = await setup(t);
  assert.equal(app.byId('titlebar-workspace-sign').hidden, true, 'without a folder there is none');
  await app.openFolder();
  assert.equal(drawn(app.byId('titlebar-workspace-sign')), 'plant/arch here');
  assert.equal(app.byId('titlebar-workspace-sign').getAttribute('aria-hidden'), 'true');
  assert.equal(app.byId('titlebar-workspace-name').textContent, 'garden-planner');

  app.tree.openWorkspaceList();
  await settle();
  const rows = [...app.document.querySelectorAll('#rooms-list [role="option"]')];
  assert.deepEqual(rows.map(drawn), ['plant/arch here', 'globe/arch soft', 'plant/tag outline']);
  for (const row of rows) {
    assert.equal(row.querySelector('.room-sign').getAttribute('aria-hidden'), 'true', 'the sign is no part of the name');
  }
});

test('without the signs — an older bridge — the title bar has the name alone', async (t) => {
  const dom = setupRendererDom();
  t.after(dom.cleanup);
  const { initWorkspaceHeader } = await importRenderer('components', 'WorkspaceHeader.js');
  initWorkspaceHeader().setWorkspace(ROOT);
  assert.equal(dom.document.getElementById('titlebar-workspace-sign').hidden, true);
  assert.match(dom.document.getElementById('titlebar-workspace-name').textContent, /garden-planner/);
});

// ── Choosing another one ────────────────────────────────────────────────────

test('chosen in the preview of the list, a sign changes everywhere at once', async (t) => {
  const app = await setup(t);
  await app.openFolder();
  await app.openPicker();
  assert.equal(drawn(app.head()), 'plant/arch here');
  const button = app.document.querySelector('.ws-sign-button');
  assert.equal(button.getAttribute('aria-expanded'), 'true');
  assert.equal(button.getAttribute('aria-controls'), app.picker().id);
  assert.equal(app.document.activeElement === app.option('object', 'plant'), true, 'the keyboard starts at what is chosen');
  assert.equal(app.document.querySelectorAll('.ws-sign-picker input').length, SIGN_OBJECTS.length + SIGN_SHAPES.length);

  // In a low window the choice is scrolled to: a redraw leaves it there.
  app.document.querySelector('.room-preview__body').scrollTop = 120;
  await app.pick(app.option('object', 'rocket'));
  await app.pick(app.option('shape', 'shield'));
  assert.equal(app.document.querySelector('.room-preview__body').scrollTop, 120);
  assert.deepEqual(app.main.changes, ['rocket/arch', 'rocket/shield']);
  assert.equal(drawn(app.head()), 'rocket/shield here');
  assert.equal(drawn(app.byId('titlebar-workspace-sign')), 'rocket/shield here');
  assert.equal(drawn(app.document.querySelector('#rooms-list [role="option"]')), 'rocket/shield here');
  assert.equal(app.option('object', 'rocket').checked, true);
});

test('another workspace gets its sign without being opened; one that is gone keeps its own', async (t) => {
  const app = await setup(t);
  await app.openFolder();
  app.tree.openWorkspaceList();
  await settle();
  app.key(app.byId('rooms-search'), 'ArrowDown');
  app.document.querySelector('.ws-sign-button').click();
  await settle();
  await app.pick(app.option('object', 'rocket'));
  assert.deepEqual(app.main.signs[OTHER], { object: 'rocket', shape: 'arch' });
  assert.equal(drawn(app.byId('titlebar-workspace-sign')), 'plant/arch here', 'the open one stays');
  // Another room is chosen: the choice was not about that one.
  app.key(app.byId('rooms-search'), 'ArrowDown');
  assert.equal(Boolean(app.picker()), false);
  assert.equal(app.document.querySelector('.ws-sign-button') === null, true);
});

test('a pair another workspace has cannot be chosen, and the option says who has it', async (t) => {
  const app = await setup(t);
  await app.openFolder();
  await app.openPicker();
  const globe = app.option('object', 'globe');
  assert.equal(globe.disabled, true);
  assert.match(globe.getAttribute('aria-label'), /customer-portal/);
  assert.equal(app.option('shape', 'tag').disabled, true, 'the missing folder keeps its own');
  assert.equal(app.option('object', 'plant').disabled, false);
  const note = app.document.querySelector('.ws-sign-picker__note');
  assert.equal(note.hidden, false);
  // On another shape the globe is free.
  await app.pick(app.option('shape', 'circle'));
  assert.equal(app.option('object', 'globe').disabled, false);
  await app.pick(app.option('object', 'rocket'));
  assert.equal(note.hidden, true, 'nothing faded, nothing to explain');
});

test('refused by main, the sign stays and the choice says why', async (t) => {
  const app = await setup(t, { refuse: true });
  await app.openFolder();
  await app.openPicker();
  await app.pick(app.option('object', 'rocket'));
  assert.equal(drawn(app.head()), 'plant/arch here');
  assert.equal(app.option('object', 'plant').checked, true);
  assert.notEqual(app.document.querySelector('.ws-sign-picker__problem').textContent, '');
});

test('Escape closes the choice and not the list; a click beside it closes it too', async (t) => {
  const app = await setup(t);
  await app.openFolder();
  await app.openPicker();
  app.key(app.document.activeElement, 'Escape');
  assert.equal(Boolean(app.picker()), false);
  assert.equal(app.listOpen(), true);
  const button = app.document.querySelector('.ws-sign-button');
  assert.equal(app.document.activeElement === button, true);
  button.click();
  assert.equal(Boolean(app.picker()), true);
  app.document.querySelector('.room-preview__name').click();
  assert.equal(Boolean(app.picker()), false);
});

test('the choice stays open, with the keyboard where it was, when the list is drawn again', async (t) => {
  const app = await setup(t);
  await app.openFolder();
  await app.openPicker();
  app.option('object', 'plant').focus();
  await app.signs.refresh();
  await settle();
  assert.equal(Boolean(app.picker()?.isConnected), true);
  assert.equal(app.document.activeElement === app.option('object', 'plant'), true);
  assert.equal(app.document.querySelector('.ws-sign-button').getAttribute('aria-expanded'), 'true');
});
