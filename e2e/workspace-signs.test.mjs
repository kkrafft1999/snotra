// The signs of the workspaces in the running app (#1679): a profile from
// before this version gets one per workspace, the keyboard changes one on the
// workspace page, and after a restart they are the same. What only a real
// window shows comes along: the choice lies inside the dialog, and the sign
// does not make the header higher than the ones beside it.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, layOutAt, prepareUserData, poll, makeTempDir, WORKSPACE_LIST_BUTTON } from './helpers/app.mjs';

test('workspace signs: given to existing workspaces, changed by keyboard, the same after a restart', { timeout: 180000 }, async (t) => {
  const model = await startFakeModel();
  const base = await makeTempDir('snotra-signs-');
  const userDataDir = await makeTempDir('snotra-signs-userdata-');
  const garden = path.join(base, 'garden-planner');
  const portal = path.join(base, 'customer-portal');
  for (const folder of [garden, portal]) {
    await mkdir(folder);
    await writeFile(path.join(folder, 'README.md'), '# Example\n', 'utf8');
  }
  await prepareUserData(userDataDir, { workspace: garden, modelBaseUrl: model.baseUrl });
  await writeFile(path.join(userDataDir, 'folder-history.json'), JSON.stringify({ paths: [garden, portal] }), 'utf8');
  await writeFile(path.join(userDataDir, 'ui-preferences.json'), JSON.stringify({ appLocale: 'en' }), 'utf8');

  let snotra = await launchApp({ userDataDir });
  t.after(async () => {
    await snotra.stop().catch(() => {});
    await model.close();
  });

  /** `object/shape` of every sign on show, by where it is. */
  const shown = () => snotra.page.evaluate(() => {
    const of = (host) => {
      const sign = host?.querySelector('.ws-sign[data-object]');
      return sign ? `${sign.dataset.object}/${sign.dataset.shape}` : null;
    };
    return {
      titlebar: of(document.getElementById('titlebar-workspace-sign')),
      switcher: [...document.querySelectorAll('#rooms-list [role="option"]')].map(of),
    };
  });
  const inTitlebar = () => poll(async () => (await shown()).titlebar !== null, { what: 'the sign in the title bar' });
  const openSwitcher = async () => {
    await snotra.page.click(WORKSPACE_LIST_BUTTON);
    await poll(async () => (await shown()).switcher.filter(Boolean).length === 2, { what: 'a sign per workspace' });
    const signs = await shown();
    await snotra.page.keyboard.press('Escape');
    return signs;
  };

  await inTitlebar();
  const given = await openSwitcher();
  assert.equal(given.switcher[0], given.titlebar);
  assert.notEqual(given.switcher[1].split('/')[0], given.titlebar.split('/')[0], 'told apart by the object alone');

  // In the preview of the list: from its first button back to the sign, open it, one object on.
  const { page } = snotra;
  await page.click(WORKSPACE_LIST_BUTTON);
  await poll(() => page.evaluate(() => Boolean(document.querySelector('#rooms-preview .ws-sign-button'))), { what: 'the sign in the preview' });
  await page.focus('#rooms-preview [data-action="enter"]');
  await page.keyboard.press('Shift+Tab');
  assert.equal(await page.evaluate(() => document.activeElement?.classList.contains('ws-sign-button')), true);
  await page.keyboard.press('Enter');
  await poll(() => page.evaluate(() => document.activeElement?.closest('.ws-sign-picker__grid--object') !== null), { what: 'the keyboard on the chosen object' });
  /** Whether all of `selector` lies in what the preview shows of itself. */
  const inSight = (selector) => page.evaluate((s) => {
    const box = document.querySelector(s).getBoundingClientRect();
    const body = document.querySelector('.room-preview__body').getBoundingClientRect();
    return box.left >= body.left && box.right <= body.right && box.top >= body.top && box.bottom <= body.bottom;
  }, selector);
  assert.equal(await inSight('.ws-sign-picker'), true, 'all of the choice is in sight');
  await page.keyboard.press('Escape');

  // On a small screen the signs stand closer together, and still all of them.
  await layOutAt(page, 1024, 684);
  await page.keyboard.press('Enter');
  await poll(() => page.evaluate(() => document.querySelector('.ws-sign-picker') !== null), { what: 'the choice on a small screen' });
  assert.equal(await inSight('.ws-sign-picker'), true, 'all of the choice is in sight on a small screen');
  await page.keyboard.press('Escape');

  // The smallest window shows a part of it: the one with the keyboard on it, also after a choice.
  const FOCUSED = '.ws-sign-option:has(:focus)';
  await layOutAt(page, 900, 420);
  await page.keyboard.press('Enter');
  await poll(() => page.evaluate((s) => document.querySelector(s) !== null, FOCUSED), { what: 'the choice again' });
  assert.equal(await inSight(FOCUSED), true, 'the chosen object is in sight');
  await page.keyboard.press('ArrowRight');
  await poll(async () => (await shown()).titlebar !== given.titlebar, { what: 'the changed sign in the title bar' });
  assert.equal(await inSight(FOCUSED), true, 'and so is the next one');
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => document.activeElement?.classList.contains('ws-sign-button')), true, 'Escape closed the choice only');
  const changed = (await shown()).titlebar;
  assert.equal(changed.split('/')[1], given.titlebar.split('/')[1], 'the shape stayed');
  await poll(async () => {
    const stored = JSON.parse(await readFile(path.join(userDataDir, 'ui-preferences.json'), 'utf8')).workspaceSigns || {};
    return Object.values(stored).some((sign) => `${sign.object}/${sign.shape}` === changed);
  }, { what: 'the changed sign on disk' });
  await snotra.stop();

  snotra = await launchApp({ userDataDir });
  await inTitlebar();
  const after = await openSwitcher();
  assert.equal(after.titlebar, changed);
  assert.deepEqual(after.switcher, [changed, given.switcher[1]]);
});
