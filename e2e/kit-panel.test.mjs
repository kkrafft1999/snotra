// The kit above the file tree (#1690) in the real app: what needs a layout or
// the main process — the kit taking the tree's room and giving it back, the
// quick tooltip, a choice that arrives, the switch *This workspace | Global*
// (#1696), ⌘J with the sidebar open and hidden, and the narrowest one.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, prepareUserData, poll, makeTempDir, waitForFolderChat } from './helpers/app.mjs';
import { axeViolations, describeViolations } from './helpers/axe.mjs';
import { KIT_KINDS, clickOn, focusKey, openKitList, waitForKitList } from './helpers/kit.mjs';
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
  const kinds = () => page.evaluate(() => [...document.querySelectorAll('#kit-panel .kit-kind')].map((node) => node.dataset.kind));
  const shows = (level) => poll(async () => JSON.stringify((await kinds()).sort()) === JSON.stringify([...KIT_KINDS[level]].sort()), { what: `the kinds (${level})`, explain: kinds });
  await shows('workspace');
  const sound = async () => {
    for (const context of ['#kit-panel', '#files-head']) {
      const violations = await axeViolations(page, { context });
      assert.equal(violations.length, 0, describeViolations(violations));
    }
  };
  await sound();

  // A choice arrives in main, and the kind says so once all of it is off.
  const stateOf = (kind) => page.evaluate((id) => document.querySelector(`.kit-kind[data-kind="${id}"] .kit-kind__state`)?.textContent ?? null, kind);
  await openKitList(page, 'web');
  assert.equal(await stateOf('web'), null);
  for (const tool of ['web_search', 'fetch_url']) {
    await page.click(focusKey(`switch:tools:${tool}`));
    await poll(async () => (await kept()).workspaceScopes?.[root]?.tools?.off?.includes(tool), { what: `${tool} off in the preferences`, explain: async () => JSON.stringify((await kept()).workspaceScopes) });
  }
  await poll(async () => (await stateOf('web')) === 'Off here', { what: 'the kind that says so', explain: () => stateOf('web') });

  // Under *Global* are the kinds with something to look after there; the preview follows, and back.
  await openKitList(page, 'rules');
  await clickOn(page, '[name="kit-level"][value="user"]');
  await shows('user');
  await waitForKitList(page, 'rules', 'user');
  assert.equal(await page.evaluate(() => document.getElementById('kit-title').textContent), 'Global kit');
  assert.equal(await page.evaluate(() => document.querySelector('.kit-kind[data-kind="rules"] .kit-kind__open').getAttribute('aria-current')), 'true');
  await sound();
  await clickOn(page, '[name="kit-level"][value="workspace"]');
  await shows('workspace');
  await waitForKitList(page, 'rules');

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
