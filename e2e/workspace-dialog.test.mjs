// The workspace page in its dialog, in the running app (#1640), and the
// window that never scrolls (#1639).
//
// The bug needed a document taller than the window — something reaching past
// its bottom edge — and then the page's jump chips, whose `scrollIntoView()`
// scrolled the document along with the page. With such a document, version
// 1.41.0 moved the window by exactly 96 px on the first jump — title bar and
// pane header out of sight, as on the user's screenshot (checked 2026-12-21).
// A fresh profile has nothing that tall, so this test lays it out itself and
// then opens the kinds (#1681) and jumps through a long one. The document must not scroll at
// all — not once, not even for the guard to put it back.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, prepareUserData, poll, makeTempDir, openWorkspaceKind, openWorkspacePage } from './helpers/app.mjs';

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('workspace page: opens in a dialog, scrolls itself, never the window', { timeout: 180000 }, async (t) => {
  const model = await startFakeModel();
  const workspace = await makeTempDir('snotra-ws-dialog-');
  const userDataDir = await makeTempDir('snotra-ws-dialog-userdata-');
  await writeFile(path.join(workspace, 'README.md'), '# Example\n', 'utf8');
  // Enough skills for a list that is divided into parts.
  for (let i = 1; i <= 20; i += 1) {
    const folder = path.join(workspace, '.agents', 'skills', `example-${i}`);
    await mkdir(folder, { recursive: true });
    await writeFile(path.join(folder, 'SKILL.md'), `---\nname: example-${i}\ndescription: Example ${i}.\n---\nDo it.\n`, 'utf8');
  }
  await prepareUserData(userDataDir, { workspace, modelBaseUrl: model.baseUrl });
  await writeFile(path.join(userDataDir, 'ui-preferences.json'), JSON.stringify({ appLocale: 'en' }), 'utf8');

  const snotra = await launchApp({ userDataDir });
  t.after(async () => {
    await snotra.stop().catch(() => {});
    await model.close();
  });
  const { page } = snotra;
  await poll(async () => (await page.evaluate(() => document.querySelectorAll('#tree-container .tree-item').length)) > 0,
    { what: 'drawn tree' });

  // What the user's profile had and this one has not: something reaching
  // 400 px past the bottom of the window, so the document can scroll.
  const overflow = await page.evaluate(() => {
    const tall = document.createElement('div');
    tall.id = 'test-overflow';
    tall.style.cssText = 'position:absolute;left:0;width:1px;height:1px;';
    tall.style.top = `${window.innerHeight + 400}px`;
    document.body.append(tall);
    const root = document.scrollingElement;
    window.__documentScrolls = 0;
    document.addEventListener('scroll', (event) => {
      if (event.target === document || event.target === document.body || event.target === root) window.__documentScrolls += 1;
    }, { capture: true });
    return root.scrollHeight - root.clientHeight;
  });
  assert.ok(overflow > 0, 'the document can scroll now');

  const frame = () => page.evaluate(() => ({
    documentTop: document.scrollingElement.scrollTop,
    bodyTop: document.body.scrollTop,
    titlebarTop: document.getElementById('titlebar').getBoundingClientRect().top,
    pageTop: document.querySelector('#modal-workspace .ws-page')?.scrollTop ?? null,
    scrolls: window.__documentScrolls,
  }));

  await openWorkspacePage(page);
  await poll(() => page.evaluate(() => document.querySelectorAll('#modal-workspace .ws-cell').length === 11),
    { what: 'the workspace page in its dialog' });
  assert.equal(await page.evaluate(() => document.activeElement?.classList.contains('ws-page__name')), true,
    'the keyboard starts at the heading in the dialog header');
  assert.equal(await page.evaluate(() => Boolean(document.querySelector('#preview-body .ws-page'))), false,
    'nothing in the content pane');

  const still = async (after) => {
    const now = await frame();
    assert.deepEqual({ documentTop: now.documentTop, bodyTop: now.bodyTop, titlebarTop: now.titlebarTop, scrolls: now.scrolls },
      { documentTop: 0, bodyTop: 0, titlebarTop: 0, scrolls: 0 }, after);
  };
  // By keyboard alone (#1681): down the first column to the skills, in, along
  // the parts of the long list, and back to the compartment.
  await page.focus('#modal-workspace .ws-cell__open[data-kind="memory"]');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'ws-kind-heading', 'reading goes on at the opened kind');
  const beside = await page.evaluate(() => {
    const [rack, kind] = ['.ws-kinds', '.ws-kind'].map((selector) => document.querySelector(`#modal-workspace ${selector}`).getBoundingClientRect());
    return kind.left >= rack.right && Math.abs(kind.top - rack.top) < 20;
  });
  assert.equal(beside, true, 'the kind stands beside the view');
  await still('after opening a kind');
  const chips = await page.evaluate(() => [...document.querySelectorAll('#modal-workspace .ws-jump')].map((chip) => chip.dataset.part));
  assert.deepEqual(chips, ['ws-part-skills-on', 'ws-part-skills-off']);
  await page.focus('#modal-workspace .ws-jump[data-part="ws-part-skills-off"]');
  await page.keyboard.press('Enter');
  // Long enough for a smooth scroll to arrive.
  await pause(700);
  await still('after jumping to a part');
  assert.ok((await frame()).pageTop > 0, 'the page scrolled itself to the part');
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'ws-part-skills-off');
  // From far down a long kind, another one starts at its beginning.
  await openWorkspaceKind(page, 'shell');
  const heading = () => page.evaluate(() => {
    const view = document.querySelector('#modal-workspace .ws-page').getBoundingClientRect();
    const box = document.getElementById('ws-kind-heading').getBoundingClientRect();
    return box.top >= view.top && box.bottom <= view.bottom;
  });
  assert.equal(await heading(), true, 'its heading is in sight');
  await still('after opening the next kind');
  await page.click('#modal-workspace .ws-kind__back');
  assert.equal(await page.evaluate(() => document.activeElement?.dataset.kind), 'shell', 'back on its compartment');

  // Too narrow for both: the kind takes the place of the view.
  await page.evaluate(() => { document.querySelector('#modal-workspace .ws-dialog').style.width = '560px'; });
  await openWorkspaceKind(page, 'web');
  assert.equal(await page.evaluate(() => document.querySelector('#modal-workspace .ws-kinds').getClientRects().length), 0);
  assert.equal(await heading(), true);
  await page.evaluate(() => { document.querySelector('#modal-workspace .ws-dialog').style.width = ''; });

  // The row menu takes Escape for itself; the next one closes the dialog.
  const menu = '#modal-workspace .ws-row[data-row="tool:web_search"] .ws-row__menu-btn';
  if (await page.evaluate((selector) => Boolean(document.querySelector(selector)), menu)) {
    await page.focus(menu);
    await page.keyboard.press('Enter');
    await poll(() => page.evaluate(() => Boolean(document.querySelector('#modal-workspace .ws-menu'))), { what: 'the row menu' });
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => !document.getElementById('modal-workspace').classList.contains('hidden')), true,
      'the dialog stays when Escape closed the menu');
  }
  await page.keyboard.press('Escape');
  await poll(() => page.evaluate(() => document.getElementById('modal-workspace').classList.contains('hidden')),
    { what: 'the dialog closed' });
  assert.equal(await page.evaluate(() => document.activeElement?.dataset.key), 'all', 'the keyboard is back on the button of the list');

  // And whatever else scrolls the document is put back (the guard).
  await page.evaluate(() => { document.scrollingElement.scrollTop = 96; });
  await poll(() => page.evaluate(() => document.scrollingElement.scrollTop === 0), { what: 'the document back at the top' });
  assert.equal((await frame()).titlebarTop, 0);
});
