// The window that never scrolls (#1639), in the running app: with the kit and
// its lists.
//
// The bug needed a document taller than the window — something reaching past
// its bottom edge — and then the page's jump chips, whose `scrollIntoView()`
// scrolled the document along with the page. With such a document, version
// 1.41.0 moved the window by exactly 96 px on the first jump — title bar and
// pane header out of sight, as on the user's screenshot (checked 2026-12-21).
// A fresh profile has nothing that tall, so this test lays it out itself and
// then walks the kinds of the kit and opens a long list. The document must not
// scroll at all — not once, not even for the guard to put it back.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, prepareUserData, poll, makeTempDir } from './helpers/app.mjs';
import { openKit, openKitList, waitForKitList } from './helpers/kit.mjs';

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('kit and lists scroll themselves, never the window', { timeout: 180000 }, async (t) => {
  const model = await startFakeModel();
  const workspace = await makeTempDir('snotra-no-scroll-');
  const userDataDir = await makeTempDir('snotra-no-scroll-userdata-');
  await writeFile(path.join(workspace, 'README.md'), '# Example\n', 'utf8');
  // Enough skills for a long list.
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
  const { app, page } = snotra;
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
    pageTop: document.querySelector('#kit-panel .ws-page')?.scrollTop ?? null,
    scrolls: window.__documentScrolls,
  }));

  const still = async (after) => {
    const now = await frame();
    assert.deepEqual({ documentTop: now.documentTop, bodyTop: now.bodyTop, titlebarTop: now.titlebarTop, scrolls: now.scrolls },
      { documentTop: 0, bodyTop: 0, titlebarTop: 0, scrolls: 0 }, after);
  };
  // The lowest window there is: the kinds do not all fit, and the page of the kit scrolls.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(900, 420));
  await openKit(page);
  // It grows to its height; what is in sight before that says nothing.
  await poll(() => page.evaluate(() => document.getElementById('kit-panel').getAnimations().length === 0), { what: 'the kit at its height' });
  await still('after opening the kit');
  // By keyboard alone (#1681): from the first kind down to the last, and its list opened.
  await page.focus('#kit-panel .kit-kind[data-kind="memory"] .kit-kind__open');
  for (let i = 0; i < 9; i += 1) await page.keyboard.press('ArrowDown');
  assert.equal(await page.evaluate(() => document.activeElement?.dataset.focusKey), 'kind:settings');
  assert.ok((await frame()).pageTop > 0, 'the page scrolled itself to the last kind');
  assert.equal(await page.evaluate(() => {
    const view = document.querySelector('#kit-panel .ws-page').getBoundingClientRect();
    const box = document.activeElement.getBoundingClientRect();
    return box.top >= view.top && box.bottom <= view.bottom;
  }), true, 'it is in sight');
  await still('after walking the kinds');
  await page.keyboard.press('Enter');
  await waitForKitList(page, 'settings');
  await still('after opening a list');
  // A long list scrolls itself, too.
  await openKitList(page, 'skill');
  await page.evaluate(() => { [...document.querySelectorAll('#file-preview .rule-entry button')].at(-1).focus(); });
  await pause(300);
  await still('at the end of a long list');

  // And whatever else scrolls the document is put back (the guard).
  await page.evaluate(() => { document.scrollingElement.scrollTop = 96; });
  await poll(() => page.evaluate(() => document.scrollingElement.scrollTop === 0), { what: 'the document back at the top' });
  assert.equal((await frame()).titlebarTop, 0);
});
