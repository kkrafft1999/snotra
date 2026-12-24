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
import { launchApp, prepareUserData, poll, makeTempDir, openWorkspacePage } from './helpers/app.mjs';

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
      header: of(document.getElementById('project-sign')),
      switcher: [...document.querySelectorAll('#rooms-list [role="option"]')].map(of),
    };
  });
  const inHeader = () => poll(async () => (await shown()).header !== null, { what: 'the sign in the header' });
  const openSwitcher = async () => {
    await snotra.page.click('#btn-workspace');
    await poll(async () => (await shown()).switcher.filter(Boolean).length === 2, { what: 'a sign per workspace' });
    const signs = await shown();
    await snotra.page.keyboard.press('Escape');
    return signs;
  };

  await inHeader();
  const given = await openSwitcher();
  assert.equal(given.titlebar, given.header);
  assert.equal(given.switcher[0], given.header);
  assert.notEqual(given.switcher[1].split('/')[0], given.header.split('/')[0], 'told apart by the object alone');

  // Beside the bar, which shows it too, the header leaves its sign out (#1689).
  const levels = () => snotra.page.evaluate(() => ({
    sign: document.getElementById('project-sign').getBoundingClientRect().height,
    button: document.getElementById('btn-workspace').getBoundingClientRect().height,
  }));
  const toggleBar = () => snotra.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('ui:toggle-workspace-bar'));
  assert.deepEqual(await levels(), { sign: 0, button: 32 });
  await toggleBar();
  await poll(async () => (await levels()).sign === 32, { what: 'the sign in the header without the bar' });
  assert.deepEqual(await levels(), { sign: 32, button: 32 });
  await toggleBar();
  await poll(async () => (await levels()).sign === 0, { what: 'the bar again' });

  // On the page: from the heading back to the sign, open it, one object on.
  const { page } = snotra;
  await openWorkspacePage(page);
  await page.keyboard.press('Shift+Tab');
  assert.equal(await page.evaluate(() => document.activeElement?.classList.contains('ws-sign-button')), true);
  await page.keyboard.press('Enter');
  await poll(() => page.evaluate(() => document.activeElement?.closest('.ws-sign-picker__grid--object') !== null), { what: 'the keyboard on the chosen object' });
  const box = await page.evaluate(() => {
    const picker = document.querySelector('.ws-sign-picker').getBoundingClientRect();
    const dialog = document.querySelector('.ws-dialog').getBoundingClientRect();
    return picker.left >= dialog.left && picker.right <= dialog.right && picker.bottom <= dialog.bottom;
  });
  assert.equal(box, true, 'all of the choice is inside the dialog');
  await page.keyboard.press('ArrowRight');
  await poll(async () => (await shown()).header !== given.header, { what: 'the changed sign in the header' });
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => document.activeElement?.classList.contains('ws-sign-button')), true, 'Escape closed the choice only');
  const changed = (await shown()).header;
  assert.equal(changed.split('/')[1], given.header.split('/')[1], 'the shape stayed');
  await poll(async () => {
    const stored = JSON.parse(await readFile(path.join(userDataDir, 'ui-preferences.json'), 'utf8')).workspaceSigns || {};
    return Object.values(stored).some((sign) => `${sign.object}/${sign.shape}` === changed);
  }, { what: 'the changed sign on disk' });
  await snotra.stop();

  snotra = await launchApp({ userDataDir });
  await inHeader();
  const after = await openSwitcher();
  assert.equal(after.header, changed);
  assert.deepEqual(after.switcher, [changed, given.switcher[1]]);
});
