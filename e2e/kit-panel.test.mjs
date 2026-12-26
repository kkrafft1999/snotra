// The kit above the file tree (#1690) in the real app: what needs a layout or
// the main process — the kit taking the tree's room and giving it back, the
// quick tooltip, a menu the sidebar does not cut off, a choice that arrives,
// ⌘J with the sidebar open and hidden, and the narrowest one.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, prepareUserData, poll, makeTempDir, waitForFolderChat } from './helpers/app.mjs';
import { axeViolations, describeViolations } from './helpers/axe.mjs';
import { seedWorkspaces } from './helpers/workspaces.mjs';

test('the kit takes the room of the tree, and gives it back', { timeout: 180000 }, async (t) => {
  const model = await startFakeModel();
  const base = await makeTempDir('snotra-kit-');
  const userDataDir = await makeTempDir('snotra-kit-userdata-');
  await prepareUserData(userDataDir, { workspace: null, modelBaseUrl: model.baseUrl });
  const [root] = await seedWorkspaces({ base, userDataDir, count: 2 });
  await mkdir(path.join(root, 'beds'), { recursive: true });
  for (let i = 0; i < 40; i += 1) await writeFile(path.join(root, `note-${i}.md`), 'x\n', 'utf8');
  await writeFile(path.join(userDataDir, 'last-folder.json'), JSON.stringify({ path: root }), 'utf8');
  // The memory was set for this workspace earlier: the one line with a menu, to take that back (#1691).
  const prefsFile = path.join(userDataDir, 'ui-preferences.json');
  const prefs = JSON.parse(await readFile(prefsFile, 'utf8'));
  await writeFile(prefsFile, JSON.stringify({ ...prefs, workspaceScopes: { ...prefs.workspaceScopes, [root]: { settings: { memoryWorkspaceEnabled: true } } } }), 'utf8');
  const snotra = await launchApp({ userDataDir });
  t.after(async () => {
    await snotra.stop().catch(() => {});
    await model.close();
  });
  const { app, page } = snotra;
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
  const height = (selector) => page.evaluate((s) => document.querySelector(s).getBoundingClientRect().height, selector);
  /** A real click at the arrow: in the middle of a narrow line stands a symbol. */
  const toggle = async () => page.click('#btn-kit-toggle', { position: { x: (await box('#btn-kit-toggle')).width - 20, y: 20 } });
  const lineOnly = (what) => poll(async () => (await height('#tree-container')) === 0, { what });
  const kept = async () => JSON.parse(await readFile(path.join(userDataDir, 'ui-preferences.json'), 'utf8'));

  await ready();
  assert.equal(await position(), 'closed');
  await page.evaluate(() => { document.getElementById('tree-container').scrollTop = 120; });

  // A quick tooltip says what a symbol stands for.
  await page.hover('#kit-strip [data-kind="memory"]');
  await poll(() => page.evaluate(() => document.querySelector('.hover-tip')?.hidden === false), { what: 'the tooltip', timeout: 900 });
  await page.mouse.move(600, 400);

  // The whole line opens it, and the kit has the height.
  await page.click('#kit-title', { force: true });
  await reaches('open');
  await lineOnly('the tree put away');
  assert.ok((await height('#kit-panel')) > 600);
  assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById('tree-container')).visibility), 'hidden', 'nothing to tab into');
  await poll(() => page.evaluate(() => document.querySelectorAll('.kit-kind').length === 11), { what: 'the kinds' });

  // A kind in place; its menu lies over the edge of the sidebar's scroll area, in the window.
  // Two lines without a menu are the rule here (#1691); this memory has one, see above.
  await page.click('.kit-kind[data-kind="memory"] .kit-kind__open');
  await page.click('.ws-row[data-row="memory:workspace"] .ws-row__menu-btn');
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

  // A choice arrives in main, and the line says so.
  // The images are two lines; their switches stand in the preview (#1691).
  await page.click('.kit-kind[data-kind="image"] .kit-kind__open');
  await page.click('.ws-row[data-row="images:view"] .ws-row__file');
  await page.click('#file-preview .rule-entry input[role="switch"]');
  await poll(async () => (await kept()).workspaceScopes?.[root]?.tools?.off?.includes('view_image'), { what: 'the choice in the preferences', explain: async () => JSON.stringify((await kept()).workspaceScopes) });
  await poll(() => page.evaluate(() => Boolean(document.querySelector('.ws-row[data-row="images:view"] .ws-scope[data-scope="offHere"]'))), { what: 'the line that says so' });

  // The line of the files brings them back, where they were.
  await page.click('#btn-show-tree');
  await reaches('closed');
  await poll(async () => (await height('#kit-panel')) === 53, { what: 'the kit as one line' });
  assert.equal(await scrolled(), 120);
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('role')), 'treeitem');
  await page.click('#btn-tree-actions');
  const actions = await box('#tree-actions-menu');
  const sidebar = await box('#sidebar');
  assert.ok(actions.y >= sidebar.y && actions.bottom <= sidebar.bottom, JSON.stringify([actions, sidebar]));
  await page.keyboard.press('Escape');
  await sound();

  // ⌘P needs the tree, ⌘J the field; with the sidebar hidden the field has its own window.
  const send = (channel) => app.evaluate(({ BrowserWindow }, name) => BrowserWindow.getAllWindows()[0].webContents.send(name), channel);
  await toggle();
  await reaches('open');
  await send('ui:filter-files');
  await reaches('closed');
  await poll(() => page.evaluate(() => document.activeElement?.id === 'tree-filter-input'), { what: 'the filter' });
  await page.keyboard.press('Escape');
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
  // It slides in; a click placed meanwhile would land on a symbol.
  await poll(() => page.evaluate(() => !document.getElementById('app').matches('.app--no-sidebar, .app--sidebar-animating')), { what: 'the sidebar back' });

  // The narrowest sidebar: nothing runs out sideways.
  await toggle();
  await page.evaluate(() => { document.getElementById('sidebar').style.width = '180px'; });
  const wide = () => page.evaluate(() => [...document.querySelectorAll('#kit-panel, #kit-panel *, #files-head')].filter((node) => {
    const at = node.getBoundingClientRect();
    return !node.closest('.sr-only, .ws-row__desc, svg') && at.width > 1 && at.right > document.getElementById('sidebar').getBoundingClientRect().right + 1;
  }).map((node) => node.className || node.id));
  assert.deepEqual(await wide(), []);
});
