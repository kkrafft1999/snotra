// A moved workspace in the running app (#1585): a folder set up from its
// list is renamed, opened under its new name and recognised by the list's
// id. Nothing goes over until the user confirms — a cancelled system dialog
// leaves the new folder without a grant — and then everything does.
//
// A grant needs encrypted storage; without it there is nothing to carry over.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, prepareUserData, poll, makeTempDir, waitForEncryptionKey } from './helpers/app.mjs';

const HOST = 'api.example.com';
const LIST = { version: 1, id: 'ws_e2e0c0ffee158500', name: 'e2e-portal', needs: { hosts: [{ host: HOST }] } };

const call = (page, name, ...args) => page.evaluate(([n, a]) => window.electronAPI[n](...a), [name, args]);
const shown = (page, selector) => page.evaluate((s) => Boolean(document.querySelector(s)), selector);

/** Answers every system dialog with `response` and keeps what it said. */
const answerDialogs = (app, response) => app.evaluate(({ dialog }, answer) => {
  globalThis.__asked = [];
  dialog.showMessageBox = async (win, options) => {
    const box = options || win || {};
    globalThis.__asked.push(`${box.message || ''}\n${box.detail || ''}`);
    return { response: answer };
  };
}, response);

test('moved workspace: recognised by its id, carried over only after the system dialog', { timeout: 180000 }, async (t) => {
  const model = await startFakeModel();
  const base = await makeTempDir('snotra-move-');
  const userDataDir = await makeTempDir('snotra-move-userdata-');
  const before = path.join(base, 'old-portal');
  const after = path.join(base, 'customer-portal');
  await mkdir(path.join(before, '.agents'), { recursive: true });
  await writeFile(path.join(before, '.agents', 'workspace.json'), JSON.stringify(LIST), 'utf8');
  await writeFile(path.join(before, 'README.md'), '# Example\n', 'utf8');
  await prepareUserData(userDataDir, { workspace: before, modelBaseUrl: model.baseUrl });
  await writeFile(path.join(userDataDir, 'ui-preferences.json'), JSON.stringify({ appLocale: 'en' }), 'utf8');

  let snotra = await launchApp({ userDataDir });
  t.after(async () => {
    await snotra.stop().catch(() => {});
    await model.close();
  });
  await answerDialogs(snotra.app, 0);
  await waitForEncryptionKey({ userDataDir, mainOutput: snotra.mainOutput });
  if ((await call(snotra.page, 'getToolPermissionState'))?.platformCapabilities?.secureStorage !== true) {
    t.diagnostic('no encrypted storage here: no grant to carry over');
    return;
  }
  await poll(() => shown(snotra.page, '.setup-list-dialog__grant'), { what: 'the setup list put to the user' });
  await snotra.page.click('.setup-list-dialog__grant');
  await poll(async () => !(await shown(snotra.page, '.setup-list-dialog')), { what: 'the list answered' });
  await snotra.stop();

  // Renamed while Snotra was not running, and opened under the new name.
  await rename(before, after);
  await writeFile(path.join(userDataDir, 'last-folder.json'), JSON.stringify({ path: after }), 'utf8');
  await writeFile(path.join(userDataDir, 'folder-history.json'), JSON.stringify({ paths: [after, before] }), 'utf8');
  snotra = await launchApp({ userDataDir });
  const { page } = snotra;
  await answerDialogs(snotra.app, 1);
  await waitForEncryptionKey({ userDataDir, mainOutput: snotra.mainOutput });

  await poll(() => shown(page, '.workspace-move-dialog__carry'), { what: 'the moved workspace offered' });
  const grants = async () => {
    const overview = await call(page, 'getSandboxOverview');
    return ((overview?.workspaces || []).find((ws) => ws.open)?.hosts || []).some((entry) => entry === HOST);
  };
  assert.equal(await grants(), false, 'recognised, and nothing granted');

  await page.click('.workspace-move-dialog__carry');
  await poll(() => snotra.app.evaluate(() => globalThis.__asked.length === 1), { what: 'the system dialog' });
  await poll(() => page.evaluate(() => !document.querySelector('.workspace-move-dialog')?.hasAttribute('aria-busy')), { what: 'the answer' });
  assert.equal(await grants(), false, 'cancelled: a copied id carries nothing');
  assert.equal(await shown(page, '.workspace-move-dialog'), true);

  await answerDialogs(snotra.app, 0);
  await page.click('.workspace-move-dialog__carry');
  await poll(async () => !(await shown(page, '.workspace-move-dialog')), { what: 'the dialog closed' });
  assert.match((await snotra.app.evaluate(() => globalThis.__asked)).join('\n'), /api\.example\.com/);
  assert.equal(await grants(), true, 'the grant is the new folder’s');
  const history = await call(page, 'getFolderHistory');
  assert.deepEqual(history.entries.map((entry) => path.basename(entry.path)), ['customer-portal'], 'the old entry is gone');
  // What was answered there is not asked again here.
  assert.equal((await call(page, 'reviewSetupList', null)).pending, 0);
  assert.equal(await shown(page, '.setup-list-dialog'), false);
});
