// The setup list in the running app (#1584): a folder that brings
// `.agents/workspace.json` puts it to the user when it is opened; what the
// user ticks is granted behind the system's confirmation, in the signed
// policy, and the next start asks nothing — while what no list may ask for
// stays as it was.
//
// A grant needs encrypted storage. Without it (a Linux runner without a
// keyring, say) the dialog says so and grants nothing.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, prepareUserData, poll, makeTempDir, waitForEncryptionKey } from './helpers/app.mjs';
import { openKit } from './helpers/kit.mjs';

const LIST = {
  version: 1,
  id: 'ws_e2e0c0ffee15ba5e',
  name: 'e2e-portal',
  purpose: 'A list for the end-to-end test',
  needs: {
    hosts: [{ host: 'api.example.com', reason: 'The test API' }],
    sandbox: false,
  },
};

const call = (page, name, ...args) => page.evaluate(([n, a]) => window.electronAPI[n](...a), [name, args]);
const texts = (page, selector) => page.evaluate((s) => [...document.querySelectorAll(s)]
  .map((node) => node.textContent.replace(/\s+/g, ' ').trim()), selector);

test('setup list: put to the user on opening, granted behind the system dialog, quiet on the next start', { timeout: 180000 }, async (t) => {
  const model = await startFakeModel();
  const workspace = await makeTempDir('snotra-setup-list-');
  const userDataDir = await makeTempDir('snotra-setup-list-userdata-');
  await mkdir(path.join(workspace, '.agents'), { recursive: true });
  await writeFile(path.join(workspace, '.agents', 'workspace.json'), JSON.stringify(LIST), 'utf8');
  await writeFile(path.join(workspace, 'README.md'), '# Example\n', 'utf8');
  await prepareUserData(userDataDir, { workspace, modelBaseUrl: model.baseUrl });
  await writeFile(path.join(userDataDir, 'ui-preferences.json'), JSON.stringify({ appLocale: 'en' }), 'utf8');

  let snotra = await launchApp({ userDataDir });
  t.after(async () => {
    await snotra.stop().catch(() => {});
    await model.close();
  });
  let { page } = snotra;
  const asked = [];
  await snotra.app.evaluate(({ dialog }) => {
    globalThis.__setupListAsked = [];
    dialog.showMessageBox = async (win, options) => {
      const box = options || win || {};
      globalThis.__setupListAsked.push(`${box.message || ''}\n${box.detail || ''}`);
      return { response: 0 };
    };
  });
  await waitForEncryptionKey({ userDataDir, mainOutput: snotra.mainOutput });

  // Opening the folder puts the list to the user.
  await poll(() => page.evaluate(() => Boolean(document.querySelector('.setup-list-dialog .setup-list-row'))),
    { what: 'the setup list put to the user' });
  assert.deepEqual(await texts(page, '.setup-list-dialog__title'), ['Set up e2e-portal?']);
  assert.deepEqual(await texts(page, '.setup-list-dialog__section'), ['To grant · 1', 'Not taken over · 1']);
  assert.deepEqual(await texts(page, '.setup-list-row__name'), ['Connection to api.example.com', 'Sandbox off']);
  const before = await call(page, 'getSandboxOverview');
  // Compared as a whole entry: the host is a list item, not a part of a URL.
  const grants = (overview, host) => ((overview?.workspaces || []).find((ws) => ws.open)?.hosts || []).some((entry) => entry === host);
  assert.equal(grants(before, 'api.example.com'), false, 'nothing granted by opening the folder');

  await page.click('.setup-list-dialog__grant');
  const secure = (await call(page, 'getToolPermissionState'))?.platformCapabilities?.secureStorage === true;
  if (!secure) {
    t.diagnostic('no encrypted storage here: the dialog says so and grants nothing');
    await poll(async () => (await texts(page, '.setup-list-dialog__error'))[0]?.length > 0, { what: 'the error in the dialog' });
    assert.match((await texts(page, '.setup-list-dialog__error'))[0], /encrypted storage/);
    return;
  }
  await poll(() => page.evaluate(() => !document.querySelector('.setup-list-dialog')), { what: 'the dialog closed' });
  asked.push(...await snotra.app.evaluate(() => globalThis.__setupListAsked));
  assert.equal(asked.length, 1, 'one system confirmation');
  assert.match(asked[0], /e2e-portal/);
  const after = await call(page, 'getSandboxOverview');
  assert.equal(grants(after, 'api.example.com'), true, 'the host is granted for this workspace');
  assert.equal((after?.workspaces || []).find((ws) => ws.open)?.sandboxOff === true, false, 'the sandbox stays on');

  // The next start asks nothing: the list is answered, and the kit says so.
  await snotra.stop();
  snotra = await launchApp({ userDataDir });
  page = snotra.page;
  await poll(async () => (await call(page, 'getSandboxOverview'))?.activeRoot, { what: 'the folder open again' });
  const review = await call(page, 'reviewSetupList', null);
  assert.equal(review.state, 'present');
  assert.equal(review.pending, 0);
  assert.equal(Boolean(review.reviewed?.at), true);
  assert.equal(await page.evaluate(() => Boolean(document.querySelector('.setup-list-dialog'))), false);
  await openKit(page);
  await poll(async () => (await texts(page, '.kit-foot__line')).length === 1, { what: 'the setup list at the foot of the kit' });
  assert.match((await texts(page, '.kit-foot__line'))[0], /^Set up from the setup list on /);
});
