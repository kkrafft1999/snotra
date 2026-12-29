// The bar of workspace signs (#1689) in the real app: what needs a layout or
// the main process — as many signs as the window is high enough for, room for
// every column in the smallest window, switching by click and by digit with
// the chat, a workspace at work, and the switch in the View menu.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { startFakeModel } from './helpers/fake-model.mjs';
import {
  launchApp, layOutAt, prepareUserData, poll, makeTempDir, sendChat, waitForEncryptionKey, waitForFolderChat,
} from './helpers/app.mjs';
import { axeViolations, describeViolations } from './helpers/axe.mjs';
import { seedWorkspaces } from './helpers/workspaces.mjs';

const DIGIT = process.platform === 'darwin' ? 'Meta' : 'Control';

test('forty workspaces: signs that fit, switching with the chat, a run elsewhere, and the switch in the menu', { timeout: 180000 }, async (t) => {
  const model = await startFakeModel();
  const base = await makeTempDir('snotra-bar-');
  const userDataDir = await makeTempDir('snotra-bar-userdata-');
  await prepareUserData(userDataDir, { workspace: null, modelBaseUrl: model.baseUrl });
  const folders = await seedWorkspaces({ base, userDataDir, count: 40 });
  await writeFile(path.join(userDataDir, 'last-folder.json'), JSON.stringify({ path: folders[0] }), 'utf8');
  const snotra = await launchApp({ userDataDir });
  let release = () => {};
  t.after(async () => {
    release();
    await snotra.stop().catch(() => {});
    await model.close();
  });
  const { app, page } = snotra;
  await waitForFolderChat(page);
  await waitForEncryptionKey({ userDataDir, mainOutput: snotra.mainOutput });
  const size = (width, height) => layOutAt(page, width, height);
  const names = () => page.evaluate(() => [...document.querySelectorAll('.workspace-bar__sign')].map((node) => node.getAttribute('aria-label')));
  const current = () => page.evaluate(() => document.querySelector('.workspace-bar__sign[aria-current]')?.getAttribute('aria-label') ?? null);
  const more = () => page.evaluate(() => Number(document.querySelector('.workspace-bar__more b')?.textContent));
  const question = () => page.evaluate(() => document.getElementById('chat-messages').textContent);

  await size(1200, 860);
  await poll(async () => (await names()).length === 9, { what: 'nine signs', explain: async () => JSON.stringify(await names()) });
  const order = await names();
  assert.equal(order[0], 'garden-planner');
  assert.equal(await more(), 31);

  // The work area slides, the one left and the next one as one.
  await page.evaluate(() => {
    window.__slides = [];
    const start = document.startViewTransition.bind(document);
    document.startViewTransition = (change) => {
      const transition = start(change);
      transition.ready.then(
        () => window.__slides.push(document.getAnimations().map((motion) => motion.animationName).filter((name) => name?.startsWith('room-')).sort().join(' ')),
        (err) => window.__slides.push(`skipped: ${err.message}`),
      );
      return transition;
    };
  });
  const slides = () => page.evaluate(() => window.__slides);

  // A click, and a digit with the focus in the chat input: the folder and its chat.
  await page.click('.workspace-bar__sign[aria-label="family-photos"]');
  await poll(async () => (await question()).includes('Which photos have no place yet?'), { what: 'the chat of the third' });
  assert.equal(await current(), 'family-photos');
  // The chat is there before the move has begun; a switch now would skip it.
  const moved = (count) => poll(async () => (await slides()).length === count, { what: `move ${count}`, explain: slides });
  await moved(1);
  await page.focus('#chat-input');
  await page.keyboard.press(`${DIGIT}+Digit2`);
  await poll(async () => (await question()).includes('Check every link in the docs'), { what: 'the chat of the second' });
  assert.equal(await current(), 'customer-portal');
  assert.deepEqual(await names(), order, 'no sign moved');
  await moved(2);
  assert.deepEqual(await slides(), ['room-in-up room-out-up', 'room-in-down room-out-down']);
  await poll(() => page.evaluate(() => document.documentElement.dataset.roomSlide === undefined), { what: 'the move over' });

  // At work there, seen from here.
  model.queueAnswer({ match: 'Take your time', text: 'One two three', holdUntil: new Promise((resolve) => { release = resolve; }) });
  await sendChat(page, 'Take your time', { t });
  await page.keyboard.press(`${DIGIT}+Digit1`);
  await poll(async () => (await question()).includes('Does the chard still fit'), { what: 'the first again' });
  await poll(async () => (await names())[1] === 'customer-portal, Snotra is working', { what: 'the second at work', explain: async () => JSON.stringify(await names()) });
  release();
  await poll(async () => (await names())[1] === 'customer-portal', { what: 'the second at rest', explain: async () => JSON.stringify(await names()) });

  // The drawer and a bubble, light and dark; the rest of the window has its axe
  // pass in `accessibility.test.mjs`, with a single workspace.
  await page.click('.workspace-bar__more');
  await page.hover('.workspace-bar__sign[aria-label="lab-data"]');
  for (const theme of ['light', 'dark']) {
    await page.evaluate((value) => {
      document.documentElement.dataset.theme = value;
      void document.body.offsetHeight;
      for (const motion of document.getAnimations()) if (motion.effect?.getComputedTiming().endTime !== Infinity) motion.finish();
    }, theme);
    const found = await axeViolations(page, { context: '#workspace-bar' });
    assert.equal(found.length, 0, `${theme}: ${describeViolations(found)}`);
  }
  await page.keyboard.press('Escape');
  await page.click('.workspace-bar__more');
  await page.click('.workspace-bar__more');
  assert.equal(await page.evaluate(() => document.getElementById('workspace-bar-drawer').classList.contains('hidden')), true, 'the number opens and closes it');

  // The smallest window: fewer signs, nothing outside it, every column has its minimum.
  await size(900, 420);
  await poll(async () => (await names()).length < 9, { what: 'fewer signs' });
  const box = await page.evaluate(() => {
    const last = document.querySelector('#workspace-bar-buttons > :last-child').getBoundingClientRect();
    const width = (id) => Math.round(document.getElementById(id).getBoundingClientRect().width);
    return { bottom: last.bottom, height: window.innerHeight, overflow: document.documentElement.scrollWidth - window.innerWidth, chat: width('chat-panel'), sidebar: width('sidebar') };
  });
  assert.ok(box.bottom <= box.height, `the last button ends at ${box.bottom} of ${box.height}`);
  assert.equal(box.overflow, 0);
  assert.ok(box.chat >= 260 && box.sidebar >= 180, JSON.stringify(box));
  assert.equal(await more(), 40 - (await names()).length);
  // One of the nine that does not fit stands below the line while it is open.
  await page.keyboard.press(`${DIGIT}+Digit9`);
  await poll(async () => (await current()) === order[8], { what: 'the ninth by its digit' });
  assert.equal(await page.evaluate(() => document.querySelector('.workspace-bar__line').nextElementSibling.hasAttribute('aria-current')), true);
  await size(1200, 860);
  await poll(async () => (await names()).length === 9, { what: 'nine signs again' });
  assert.deepEqual(await names(), order);

  // It stays without the sidebar, and goes with its own entry.
  const menu = (label) => app.evaluate(({ Menu }, text) => {
    for (const top of Menu.getApplicationMenu().items) top.submenu?.items.find((entry) => entry.label === text)?.click();
  }, label);
  const shown = () => page.evaluate(() => document.getElementById('workspace-bar').getClientRects().length > 0);
  await menu('Toggle Sidebar');
  await poll(() => page.evaluate(() => document.getElementById('app').classList.contains('app--no-sidebar')), { what: 'no sidebar' });
  assert.equal(await shown(), true);
  await menu('Toggle Workspace Bar');
  await poll(async () => !(await shown()), { what: 'no bar' });
  await poll(async () => JSON.parse(await readFile(path.join(userDataDir, 'ui-preferences.json'), 'utf8')).workspaceBarVisible === false, { what: 'the choice kept' });
  assert.equal(await page.evaluate(() => document.getElementById('app').getBoundingClientRect().left), 0);
});
