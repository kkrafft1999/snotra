// The kit above the file tree (#1690) in the real app: what needs a layout or
// the main process — pushing the tree down with the pointer, a height that is
// there again after a restart, a menu the sidebar does not cut off, a choice
// that arrives, ⌘J with the sidebar open and hidden, and the narrowest one.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, prepareUserData, poll, makeTempDir, waitForFolderChat } from './helpers/app.mjs';
import { axeViolations, describeViolations } from './helpers/axe.mjs';
import { seedWorkspaces } from './helpers/workspaces.mjs';

test('the tree is pushed down for the kit, and comes back', { timeout: 180000 }, async (t) => {
  const model = await startFakeModel();
  const base = await makeTempDir('snotra-kit-');
  const userDataDir = await makeTempDir('snotra-kit-userdata-');
  await prepareUserData(userDataDir, { workspace: null, modelBaseUrl: model.baseUrl });
  const [root] = await seedWorkspaces({ base, userDataDir, count: 2 });
  await mkdir(path.join(root, 'beds'), { recursive: true });
  for (let i = 0; i < 40; i += 1) await writeFile(path.join(root, `note-${i}.md`), 'x\n', 'utf8');
  await writeFile(path.join(userDataDir, 'last-folder.json'), JSON.stringify({ path: root }), 'utf8');
  let snotra = await launchApp({ userDataDir });
  t.after(async () => {
    await snotra.stop().catch(() => {});
    await model.close();
  });
  let { app, page } = snotra;
  const size = (width, height) => app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h), [width, height]);
  const position = () => page.evaluate(() => document.getElementById('sidebar').dataset.kit);
  const reaches = (what) => poll(async () => (await position()) === what, { what: `the kit ${what}`, explain: position });
  const box = (selector) => page.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height, bottom: r.bottom, right: r.right }; }, selector);
  const ready = async () => {
    await waitForFolderChat(page);
    await size(1200, 860);
    await poll(() => page.evaluate(() => document.querySelectorAll('.kit-strip__thing').length === 3), { what: 'the strip' });
  };
  const scrolled = () => page.evaluate(() => document.getElementById('tree-container').scrollTop);
  /** The pointer takes the grip and leaves it `by` px further down, or at `to`. */
  const drag = async ({ by = 0, to = null }) => {
    const grip = await box('#kit-divider');
    const x = grip.x + grip.width / 2;
    const y = grip.y + grip.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, to ?? y + by, { steps: 6 });
    await page.mouse.up();
  };
  const kept = async () => JSON.parse(await readFile(path.join(userDataDir, 'ui-preferences.json'), 'utf8'));

  await ready();
  assert.equal(await position(), 'closed');
  await page.evaluate(() => { document.getElementById('tree-container').scrollTop = 120; });

  // By pointer: half, higher, all the way, and back to nothing.
  await drag({ by: 260 });
  assert.equal(await position(), 'half');
  const half = (await box('#kit-panel')).height;
  assert.ok(half > 200 && half < 340, `${half}`);
  await poll(() => page.evaluate(() => document.querySelectorAll('.kit-kind').length === 11), { what: 'the kinds' });
  await poll(async () => (await kept()).kitPanelHeight === Math.round(half), { what: 'the height in the preferences', explain: async () => JSON.stringify([half, (await kept()).kitPanelHeight]) });
  await drag({ to: 855 });
  assert.equal(await position(), 'full');
  assert.equal((await box('#tree-container')).height, 0);
  assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById('tree-container')).visibility), 'hidden', 'nothing to tab into');

  // A kind in place; its menu lies over the edge of the sidebar's scroll area, in the window.
  await page.click('.kit-kind[data-kind="skill"] .kit-kind__open');
  await page.click('.ws-row[data-row="skill:planting-plan"] .ws-row__menu-btn');
  const menu = await box('.ws-menu--floating');
  assert.ok(menu.x >= 0 && menu.y >= 0 && menu.right <= 1200 && menu.bottom <= 860, JSON.stringify(menu));
  assert.equal(await page.evaluate(({ x, y }) => Boolean(document.elementFromPoint(x + 20, y + 14)?.closest('.ws-menu')), menu), true, 'on top of everything');
  const sound = async () => {
    for (const context of ['#kit-panel', '#files-head']) {
      const violations = await axeViolations(page, { context });
      assert.equal(violations.length, 0, describeViolations(violations));
    }
  };
  await sound();
  await page.keyboard.press('Escape');

  // A choice arrives in main, and the words beside the kind follow.
  await page.click('.kit-kind[data-kind="image"] .kit-kind__open');
  await page.click('.ws-row[data-row="tool:view_image"] .ws-row__menu-btn');
  await page.click('.ws-menu--floating [data-choice="offHere"]');
  await poll(async () => (await kept()).workspaceScopes?.[root]?.tools?.off?.includes('view_image'), { what: 'the choice in the preferences', explain: async () => JSON.stringify((await kept()).workspaceScopes) });
  await poll(() => page.evaluate(() => Boolean(document.querySelector('.kit-kind[data-kind="image"][data-own]'))), { what: 'the kind in blue' });

  // The line of the files brings them back, where they were.
  await page.click('#btn-show-tree');
  await reaches('half');
  assert.equal(await scrolled(), 120);
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('role')), 'treeitem');
  // What is done with the files fits above the line where the tree is low.
  await drag({ to: 660 });
  await page.click('#btn-tree-actions');
  const actions = await box('#tree-actions-menu');
  const sidebar = await box('#sidebar');
  assert.ok(actions.y >= sidebar.y && actions.bottom <= sidebar.bottom, JSON.stringify([actions, sidebar]));
  await page.keyboard.press('Escape');
  await drag({ to: 150 });
  assert.equal(await position(), 'closed');
  await sound();

  // ⌘P needs the tree, ⌘J the field; with the sidebar hidden the field has its own window.
  const send = (channel) => app.evaluate(({ BrowserWindow }, name) => BrowserWindow.getAllWindows()[0].webContents.send(name), channel);
  await page.focus('#kit-divider');
  await page.keyboard.press('End');
  await reaches('full');
  await send('ui:filter-files');
  await reaches('half');
  await poll(() => page.evaluate(() => document.activeElement?.id === 'tree-filter-input'), { what: 'the filter' });
  await page.keyboard.press('Escape');
  await page.click('#btn-kit-toggle');
  await reaches('closed');
  await page.focus('#chat-input');
  await send('ui:find-for-workspace');
  await poll(() => page.evaluate(() => Boolean(document.activeElement?.closest('#kit-panel .ws-find'))), { what: 'the field in the sidebar' });
  await page.keyboard.press('Escape');
  await reaches('closed');
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'chat-input');
  await page.click('#btn-toggle-sidebar');
  await send('ui:find-for-workspace');
  await poll(() => page.evaluate(() => Boolean(document.activeElement?.closest('#modal-workspace .ws-find'))), { what: 'the field alone' });
  await page.keyboard.press('Escape');
  await page.click('#btn-toggle-sidebar');

  // The narrowest sidebar and the lowest window: nothing runs out sideways, and one of the two has the room.
  await page.click('#btn-kit-toggle');
  await page.evaluate(() => { document.getElementById('sidebar').style.width = '180px'; });
  const wide = () => page.evaluate(() => [...document.querySelectorAll('#kit-panel, #kit-panel *, #files-head')].filter((node) => {
    const at = node.getBoundingClientRect();
    return !node.closest('.sr-only, .ws-row__desc, svg') && at.width > 1 && at.right > document.getElementById('sidebar').getBoundingClientRect().right + 1;
  }).map((node) => node.className || node.id));
  assert.deepEqual(await wide(), []);
  await size(900, 420);
  await reaches('full');
  await page.click('#btn-show-tree');
  await reaches('closed');

  // The next start: closed, and as high as it was left.
  await size(1200, 860);
  await page.focus('#kit-divider');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Shift+ArrowDown');
  await poll(async () => { const prefs = await kept(); return prefs.kitPanelHeight === 204 && prefs.kitPanelFull === false; }, { what: 'the height by keyboard', explain: async () => JSON.stringify(await kept()) });
  await snotra.stop();
  snotra = await launchApp({ userDataDir });
  ({ app, page } = snotra);
  await waitForFolderChat(page);
  await size(1200, 860);
  assert.equal(await position(), 'closed');
  await page.click('#btn-kit-toggle');
  assert.equal((await box('#kit-panel')).height, 204);
});
