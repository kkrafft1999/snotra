'use strict';

// The start screen with a folder open (#1692): a sentence and a button about
// the folder's README, on the real tree.

const test = require('node:test');
const assert = require('node:assert/strict');
const { importRenderer, setupRendererDom, flush } = require('./helpers/dom.js');

const file = (dir, name) => ({ name, path: `${dir}/${name}`, isDirectory: false, size: 12, modified: 0 });
const folder = (dir, name) => ({ name, path: `${dir}/${name}`, isDirectory: true });

async function mountTree(t, entries, { listing, startChatWith } = {}) {
  const dom = setupRendererDom();
  t.after(dom.cleanup);
  const { initFileTree } = await importRenderer('components', 'FileTree.js');
  const { appStore } = await importRenderer('state', 'store.js');
  appStore.rootPath = null;
  appStore.activeTreeItem = null;
  appStore.selectedPath = null;
  appStore.selectedIsDirectory = false;
  appStore.showHiddenFiles = false;
  const prompts = [];
  let changed = () => {};
  const tree = initFileTree({
    api: {
      activateFolder: async () => ({ ok: true }),
      getFolderHistory: async () => ({ paths: [] }),
      readDirectory: listing ?? (async (dir) => ({ entries: entries[dir] ?? [], hidden: 0 })),
      readFile: async (filePath) => ({ content: `# ${filePath}`, size: 12 }),
      onFsTreeChanged: (cb) => { changed = cb; return () => {}; },
      onFsItemDeleted: () => {},
      showFileContextMenu: async () => ({}),
    },
    appStore,
    onInputChanged() {},
    onWorkspaceChanged() {},
    onProjectOpened() {},
    sendChatMessage() {},
    activeProviderConfigured: () => true,
    startChatWith: startChatWith ?? (async (prompt) => { prompts.push(prompt); }),
  });
  return { tree, appStore, prompts, fsChanged: (payload) => changed(payload) };
}

const byId = (id) => document.getElementById(id);
const hidden = (id) => byId(id).classList.contains('hidden');
const sentence = () => byId('welcome-folder-text').textContent;
const button = () => byId('welcome-readme-label').textContent;
const settle = async () => { for (let i = 0; i < 6; i += 1) await flush(); };

test('without a folder the start screen keeps the ways into one (#1692)', async (t) => {
  await mountTree(t, {});
  assert.equal(hidden('welcome-no-folder'), false);
  assert.equal(hidden('welcome-folder'), true);
});

test('files but no README: the button has Snotra look through the folder (#1692)', async (t) => {
  const { tree, prompts } = await mountTree(t, { '/ws/atmung': [folder('/ws/atmung', 'src'), file('/ws/atmung', 'AGENTS.md')] });
  await tree.openProject('/ws/atmung');
  assert.equal(hidden('welcome-no-folder'), true, 'no Open folder, no recent folders, no quick start');
  assert.equal(hidden('welcome-folder'), false);
  assert.match(sentence(), /no README in “atmung” yet/);
  assert.equal(button(), 'Create README');
  byId('welcome-readme').click();
  await settle();
  assert.equal(prompts.length, 1);
  assert.match(prompts[0], /look through the folder structure/);
});

test('an empty folder: the button has Snotra ask first (#1692)', async (t) => {
  const { tree, prompts } = await mountTree(t, { '/ws': [] });
  await tree.openProject('/ws');
  assert.match(sentence(), /“ws” is still empty/);
  byId('welcome-readme').click();
  await settle();
  assert.match(prompts[0], /First ask me what this project is going to be about/);
});

test('hidden entries on show do not make a folder a full one (#1692)', async (t) => {
  const { tree, appStore } = await mountTree(t, { '/ws': [folder('/ws', '.git')] });
  appStore.showHiddenFiles = true;
  await tree.openProject('/ws');
  assert.match(sentence(), /still empty/);
});

test('a folder that cannot be read is not called empty (#1692)', async (t) => {
  const { tree } = await mountTree(t, {}, { listing: async () => ({ entries: [], hidden: 0, unreadable: 'permission' }) });
  await tree.openProject('/ws');
  assert.equal(hidden('welcome-folder'), true);
  assert.equal(hidden('welcome-no-folder'), true);
});

test('a folder still being read is not called empty either (#1692)', async (t) => {
  let release;
  const { tree } = await mountTree(t, {}, {
    listing: () => new Promise((resolve) => { release = () => resolve({ entries: [file('/ws', 'a.txt')], hidden: 0 }); }),
  });
  const opening = tree.openProject('/ws');
  await settle();
  assert.equal(hidden('welcome-folder'), true);
  release();
  await opening;
  assert.match(sentence(), /no README/);
});

test('a second click while the chat comes up starts no second one (#1692)', async (t) => {
  let calls = 0;
  let release;
  const { tree } = await mountTree(t, { '/ws': [] }, {
    startChatWith: () => { calls += 1; return new Promise((resolve) => { release = resolve; }); },
  });
  await tree.openProject('/ws');
  byId('welcome-readme').click();
  byId('welcome-readme').click();
  assert.equal(calls, 1);
  release();
  await settle();
  byId('welcome-readme').click();
  assert.equal(calls, 2);
});

test('a README with its view closed is offered to be opened (#1692)', async (t) => {
  const { tree, prompts } = await mountTree(t, { '/ws': [file('/ws', 'README.md')] });
  await tree.openProject('/ws');
  assert.equal(button(), 'Open README');
  byId('welcome-readme').click();
  await settle();
  assert.equal(hidden('file-preview'), false);
  assert.equal(byId('preview-filename').textContent, 'README.md');
  assert.deepEqual(prompts, []);
});

test('a README that turns up takes the start screen’s place (#1692)', async (t) => {
  const entries = { '/ws': [file('/ws', 'notes.txt')] };
  const { tree, fsChanged } = await mountTree(t, entries);
  await tree.openProject('/ws');
  assert.equal(hidden('welcome'), false);
  entries['/ws'] = [file('/ws', 'notes.txt'), file('/ws', 'README.md')];
  fsChanged({ root: '/ws', directories: ['/ws'] });
  await settle();
  assert.equal(hidden('file-preview'), false);
  assert.equal(byId('preview-filename').textContent, 'README.md');
});

test('the sentence follows the language (#1692)', async (t) => {
  const { tree } = await mountTree(t, { '/ws': [] });
  const { setLocale } = await importRenderer('i18n.js');
  await tree.openProject('/ws');
  setLocale('de', { force: true });
  t.after(() => setLocale('en', { force: true }));
  assert.match(sentence(), /„ws“ ist noch leer/);
  assert.equal(button(), 'README erstellen');
});
