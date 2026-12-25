// The open workspace in title bar and window title, and the `⋯` menu of the
// files (#676), on the real DOM. The sidebar does not name it (#1691).
//
// Nodes are compared as booleans: a failing `assert.equal` on a happy-dom node
// formats the whole DOM graph and hangs.

const test = require('node:test');
const assert = require('node:assert/strict');
const { importRenderer, setupRendererDom, flush } = require('./helpers/dom.js');

const ROOT = '/Users/k/Projects/snotra-workbench';

async function setup(t) {
  const dom = setupRendererDom();
  t.after(dom.cleanup);
  const { initFileTree } = await importRenderer('components', 'FileTree.js');
  const { initWorkspaceHeader } = await importRenderer('components', 'WorkspaceHeader.js');
  const { appStore } = await importRenderer('state', 'store.js');
  appStore.rootPath = null;
  appStore.activeTreeItem = null;
  appStore.showHiddenFiles = false;

  const tree = initFileTree({
    api: {
      activateFolder: async () => ({ ok: true }),
      getFolderHistory: async () => ({ paths: [ROOT] }),
      readDirectory: async () => ({ entries: [], hidden: 0 }),
      onFsTreeChanged: () => () => {},
      onFsItemDeleted: () => {},
      setUIPrefs: async () => {},
    },
    appStore,
    onInputChanged() {},
    onWorkspaceChanged() {},
    onProjectOpened() {},
    sendChatMessage() {},
    activeProviderConfigured: () => true,
    workspaceHeader: initWorkspaceHeader(),
  });
  await flush();

  const { document } = dom;
  const byId = (id) => document.getElementById(id);
  return {
    dom,
    document,
    tree,
    byId,
    async openFolder(folder = ROOT) {
      await tree.openProject(folder);
      for (let i = 0; i < 4; i += 1) await flush();
    },
    key(target, key) {
      const event = new dom.window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
      target.dispatchEvent(event);
      return event;
    },
  };
}

// ── Title bar and window title ───────────────────────────────────────────────

test('without a folder the title bar shows the brand alone', async (t) => {
  const { document, byId } = await setup(t);
  assert.equal(byId('titlebar-workspace').hidden, true);
  assert.equal(byId('titlebar').classList.contains('titlebar--workspace'), false);
  assert.equal(document.title, 'Snotra Agent');
  assert.equal(byId('sidebar-empty').hidden, false, 'the sidebar says why it is empty');
  assert.equal(byId('btn-tree-actions').hidden, true, 'nothing to filter or create in yet');
});

test('an open folder is named first in the title bar, with the brand after it, and in the window title', async (t) => {
  const { document, byId, openFolder } = await setup(t);
  await openFolder();
  assert.equal(byId('titlebar-workspace').hidden, false);
  assert.equal(byId('titlebar-workspace-name').textContent, 'snotra-workbench');
  assert.equal(byId('titlebar-workspace').title, ROOT);
  assert.equal(byId('titlebar').classList.contains('titlebar--workspace'), true, 'the brand steps back');
  assert.equal(document.title, 'snotra-workbench — Snotra Agent');
});

test('the sidebar does not say the name again: it begins with the kit', async (t) => {
  const { byId, openFolder } = await setup(t);
  await openFolder();
  const sidebar = byId('sidebar');
  assert.equal(sidebar.textContent.includes('snotra-workbench'), false);
  assert.equal(byId('sidebar-empty').hidden, true);
  assert.deepEqual([...sidebar.children].slice(0, 3).map((node) => node.id), ['way-back-sidebar', 'sidebar-empty', 'kit-panel']);
});

// ── The `⋯` menu ─────────────────────────────────────────────────────────────

test('the `⋯` menu opens on its first entry, and the arrows move and wrap', async (t) => {
  const { document, byId, openFolder, key } = await setup(t);
  await openFolder();
  const button = byId('btn-tree-actions');
  const menu = byId('tree-actions-menu');
  assert.equal(button.hidden, false);
  assert.equal(button.getAttribute('aria-label'), 'More actions');
  assert.equal(menu.getAttribute('aria-labelledby'), 'btn-tree-actions');

  button.click();
  const items = [...menu.querySelectorAll('[role^="menuitem"]')];
  const index = () => items.indexOf(document.activeElement);
  assert.deepEqual(items.map((el) => el.dataset.action), ['filter', 'new-file', 'new-folder', 'hidden-files']);
  assert.equal(button.getAttribute('aria-expanded'), 'true');
  assert.equal(index(), 0);
  assert.deepEqual(items.map((el) => el.tabIndex), [0, -1, -1, -1], 'one Tab stop');

  key(document.activeElement, 'ArrowUp');
  assert.equal(index(), 3, 'up from the first wraps to the last');
  key(document.activeElement, 'ArrowDown');
  assert.equal(index(), 0);
  key(document.activeElement, 'End');
  assert.equal(index(), 3);
  key(document.activeElement, 'Home');
  assert.equal(index(), 0);
});

test('Escape closes the `⋯` menu and gives the focus back; tabbing out closes it too', async (t) => {
  const { document, byId, openFolder, key } = await setup(t);
  await openFolder();
  const button = byId('btn-tree-actions');
  const menu = byId('tree-actions-menu');

  button.click();
  const event = key(document.activeElement, 'Escape');
  assert.equal(event.defaultPrevented, true);
  assert.equal(menu.classList.contains('hidden'), true);
  assert.equal(button.getAttribute('aria-expanded'), 'false');
  assert.equal(document.activeElement === button, true);

  button.click();
  byId('chat-input').focus();
  await flush();
  assert.equal(menu.classList.contains('hidden'), true);
});

test('the eraser stays outside the menu, next to it, while there are marks', async (t) => {
  const { byId, openFolder } = await setup(t);
  await openFolder();
  const eraser = byId('btn-tree-clear-marks');
  assert.equal(eraser.closest('#tree-actions-menu') === null, true);
  assert.equal(eraser.parentElement === byId('tree-actions-wrapper').parentElement, true, 'in the same row');
});
