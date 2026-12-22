// The workspace page in its dialog, in the running app (#1640), and the
// window that never scrolls (#1639).
//
// The bug needed a document taller than the window — something reaching past
// its bottom edge — and then the page's jump chips, whose `scrollIntoView()`
// scrolled the document along with the page. With such a document, version
// 1.41.0 moved the window by exactly 96 px on the first jump — title bar and
// pane header out of sight, as on the user's screenshot (checked 2026-12-21).
// A fresh profile has nothing that tall, so this test lays it out itself and
// then unfolds and jumps through the page. The document must not scroll at
// all — not once, not even for the guard to put it back.

import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';

import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, prepareUserData, poll, makeTempDir, openWorkspacePage } from './helpers/app.mjs';

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('workspace page: opens in a dialog, scrolls itself, never the window', { timeout: 180000 }, async (t) => {
  const model = await startFakeModel();
  const workspace = await makeTempDir('snotra-ws-dialog-');
  const userDataDir = await makeTempDir('snotra-ws-dialog-userdata-');
  await writeFile(path.join(workspace, 'README.md'), '# Example\n', 'utf8');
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
  await poll(() => page.evaluate(() => document.querySelectorAll('#modal-workspace .ws-area__toggle').length === 5),
    { what: 'the workspace page in its dialog' });
  assert.equal(await page.evaluate(() => document.activeElement?.classList.contains('ws-page__name')), true,
    'the keyboard starts at the heading in the dialog header');
  assert.equal(await page.evaluate(() => Boolean(document.querySelector('#preview-body .ws-page'))), false,
    'nothing in the content pane');

  for (const area of ['data', 'knowledge', 'connections', 'mode']) {
    await page.click(`#modal-workspace .ws-area[data-area="${area}"] .ws-area__toggle`);
    await pause(150);
  }
  for (const area of ['mode', 'connections', 'tools', 'data', 'mode']) {
    await page.click(`#modal-workspace .ws-jump[data-area="${area}"]`);
    // Long enough for a smooth scroll to arrive.
    await pause(700);
    const now = await frame();
    assert.deepEqual({ documentTop: now.documentTop, bodyTop: now.bodyTop, titlebarTop: now.titlebarTop, scrolls: now.scrolls },
      { documentTop: 0, bodyTop: 0, titlebarTop: 0, scrolls: 0 }, `after jumping to ${area}`);
  }
  assert.ok((await frame()).pageTop > 0, 'the page scrolled itself to the last area');

  // The row menu takes Escape for itself; the next one closes the dialog.
  const menu = '#modal-workspace .ws-row[data-row="tools:web"] .ws-row__menu-btn';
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
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'btn-workspace', 'the keyboard is back on the folder button');

  // And whatever else scrolls the document is put back (the guard).
  await page.evaluate(() => { document.scrollingElement.scrollTop = 96; });
  await poll(() => page.evaluate(() => document.scrollingElement.scrollTop === 0), { what: 'the document back at the top' });
  assert.equal((await frame()).titlebarTop, 0);
});
