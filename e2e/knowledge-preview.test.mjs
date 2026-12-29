// Knowledge files in the preview (#1691), in the real app: from the kit to
// the memory of the home folder, which the file system port would refuse;
// changed, saved, and followed by the kit. What needs a real keyboard and
// mouse is here, the rest in `test/memory-view-dom.test.js`.

import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, makeTempDir, poll, prepareUserData, waitForFolderChat } from './helpers/app.mjs';
import { focusKey, openKitList, waitForKitList } from './helpers/kit.mjs';

test('a memory is changed from the kit, in this folder and everywhere', { timeout: 120000 }, async (t) => {
  const model = await startFakeModel();
  t.after(() => model.close());
  const workspace = await makeTempDir('snotra-know-ws-');
  const home = await makeTempDir('snotra-know-home-');
  const userDataDir = await makeTempDir('snotra-know-userdata-');
  const here = path.join(workspace, '.agents', 'memory.md');
  const mine = path.join(home, '.snotra', 'memory.md');
  for (const file of [here, mine]) await mkdir(path.dirname(file), { recursive: true });
  await writeFile(here, '- One.\n- Two.\n- Three.\n');
  await writeFile(mine, '- Mine.\n');
  await prepareUserData(userDataDir, { workspace, modelBaseUrl: model.baseUrl });
  const { page, stop } = await launchApp({ userDataDir, home });
  t.after(stop);
  const count = (selector) => page.evaluate((s) => document.querySelectorAll(s).length, selector);
  const text = (selector) => page.evaluate((s) => document.querySelector(s)?.textContent ?? null, selector);
  const until = (what, check) => poll(check, { what });

  await waitForFolderChat(page);
  await openKitList(page, 'memory');
  await until('the entries', async () => (await count('.memory-entry')) === 3);
  const marked = () => page.evaluate(() => document.querySelector('.kit-kind[data-kind="memory"] .kit-kind__open').getAttribute('aria-current'));
  assert.equal(await marked(), 'true');

  // Typing in one, then a press on another's button: the first is saved and the press still counts.
  await page.click('.memory-entry:nth-child(1) .memory-entry__text');
  await page.keyboard.type(' More.');
  await page.click('.memory-entry:nth-child(2) .memory-item__forget');
  await until('both changes on disk', async () => (await readFile(here, 'utf8')) === '- One. More.\n- Three.\n');

  // Leaving the field for somewhere else saves as well.
  await page.click('.memory-entry:nth-child(2) .memory-entry__text');
  await page.keyboard.type(' End.');
  await page.click('#chat-input');
  await until('the field to be saved', async () => (await readFile(here, 'utf8')) === '- One. More.\n- Three. End.\n');

  // *View* at the switch leads to the home folder's, which no path from the renderer reaches.
  await page.click('.memory-view__switches .rule-entry:has([data-focus-key="switch:global:memory"]) .rule-entry__link');
  await waitForKitList(page, 'memory', 'user');
  assert.equal(await page.evaluate(() => document.querySelector('[name="kit-level"][value="user"]').checked), true, 'and the kit follows');
  await until('the other memory', async () => (await text('.memory-entry__text')) === 'Mine.');
  await page.click('.memory-view__add');
  await page.keyboard.type('Answer briefly.');
  await page.keyboard.press('Enter');
  await until('the new entry on disk', async () => / — Answer briefly\.\n$/.test(await readFile(mine, 'utf8')));
  const refused = await page.evaluate((file) => window.electronAPI.writeFile(file, 'x', { force: true }), mine);
  assert.equal(refused.reason, 'refused', 'by path the home folder stays closed');

  await page.click('.preview-history__button[data-direction="back"]');
  await until('the way back', async () => (await text('.memory-entry__text')) === 'One. More.');

  // Not used here (#1696): the switch says so, and the global memory stays as it is.
  await until('the count beside the switch', async () => /2 Einträge/.test(await text('.memory-view__switches')));
  await page.click(focusKey('switch:global:memory'));
  const settings = async () => Object.values(JSON.parse(await readFile(path.join(userDataDir, 'ui-preferences.json'), 'utf8')).workspaceScopes ?? {})[0]?.settings;
  await until('the choice of this workspace on disk', async () => (await settings())?.memoryUserEnabled === false);
});
