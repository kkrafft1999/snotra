// Access from your phone in the real app (#1195), on the workspace page since
// #1583: the row is there only with developer mode or a paired phone, as
// Settings › Remote access is (#1216); every workspace starts closed to the
// phone; with encrypted storage, opening it is confirmed in the system dialog
// — Cancel keeps it closed — and closing it from the row's menu asks nothing;
// without encrypted storage (the Linux runner has no keyring) the page shows
// no row and opening is refused. Without a paired phone the row offers no way to open — pairing is in
// the settings — so the opening goes through the same call the menu makes.
// The page passes axe in both themes. The row's logic is tested on the markup
// in test/workspace-page-dom.test.js, main's in
// test/remote-release-settings.test.js.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, prepareUserData, poll, makeTempDir, waitForEncryptionKey } from './helpers/app.mjs';
import { axeViolations, describeViolations } from './helpers/axe.mjs';

/** Sets the theme as ThemeManager.js does and ends its colour transitions (#1118). */
function useTheme(page, theme) {
  return page.evaluate((value) => {
    if (value === 'dark') document.documentElement.setAttribute('data-theme', 'dark');
    else document.documentElement.removeAttribute('data-theme');
    void document.body.offsetHeight;
    for (const animation of document.getAnimations()) animation.finish();
  }, theme);
}

test('the workspace page: a workspace is opened to the phone through the system dialog and closed from its row', { timeout: 240000 }, async (t) => {
  const model = await startFakeModel();
  t.after(() => model.close?.());
  const workspace = path.join(await makeTempDir('snotra-e2e-phone-'), 'garden-planner');
  await mkdir(workspace, { recursive: true });
  await writeFile(path.join(workspace, 'README.md'), '# Example\n', 'utf8');
  const userDataDir = await makeTempDir('snotra-e2e-phone-userdata-');
  await prepareUserData(userDataDir, { workspace, modelBaseUrl: model.baseUrl });
  await writeFile(path.join(userDataDir, 'ui-preferences.json'), JSON.stringify({ appLocale: 'en' }), 'utf8');
  const snotra = await launchApp({ userDataDir });
  const { app, page } = snotra;
  t.after(() => app.close().catch(() => {}));

  const answer = (response) => app.evaluate(({ dialog }, value) => {
    globalThis.__dialogs ??= [];
    dialog.showMessageBox = async (win, options) => {
      globalThis.__dialogs.push(options || win);
      return { response: value };
    };
  }, response);
  const dialogs = () => app.evaluate(() => globalThis.__dialogs?.length || 0);
  const releases = () => page.evaluate(() => window.electronAPI.remote.getReleases());
  const phoneRow = () => page.evaluate(() => {
    const node = document.querySelector('#modal-workspace .ws-row[data-row="phone"]');
    return node ? { state: node.querySelector('.ws-state')?.textContent.trim(), menu: Boolean(node.querySelector('.ws-row__menu-btn')) } : null;
  });
  await answer(1);
  await poll(async () => (await page.evaluate(() => document.querySelectorAll('#tree-container .tree-item').length)) > 0, { what: 'the open folder', timeoutMs: 30000 });

  // The workspace page, its working mode unfolded.
  const openPage = async () => {
    await page.evaluate(() => document.getElementById('btn-chat-workspace')?.click());
    await poll(() => page.evaluate(() => !document.getElementById('modal-workspace').classList.contains('hidden')
      && Boolean(document.querySelector('#modal-workspace .ws-area[data-area="mode"]'))), { what: 'the workspace page', timeoutMs: 30000 });
    await page.evaluate(() => {
      const toggle = document.querySelector('#modal-workspace .ws-area[data-area="mode"] h3 > button.ws-area__toggle');
      if (toggle.getAttribute('aria-expanded') !== 'true') toggle.click();
    });
  };
  await openPage();
  assert.equal(await phoneRow(), null, 'no phone row without developer mode or a paired phone');
  await page.evaluate(() => window.electronAPI.developerMode.toggle());

  const state = await releases();
  assert.deepEqual(state.released, [], 'closed to the phone by default');
  assert.equal(state.paired, false);
  const findings = [];
  const root = (await page.evaluate(() => window.electronAPI.getSandboxOverview())).activeRoot;
  if (!state.available) {
    // Without encrypted storage nothing can be kept for the phone, so the
    // page offers no row for it — and opening is refused without a question.
    await new Promise((resolve) => setTimeout(resolve, 1000));
    assert.equal(await phoneRow(), null, 'no phone row without encrypted storage');
    const refused = await page.evaluate((r) => window.electronAPI.remote.setReleased(r, true), root);
    assert.equal(refused.ok, false);
    assert.equal(await dialogs(), 0);
    for (const theme of ['light', 'dark']) {
      await useTheme(page, theme);
      for (const violation of await axeViolations(page, { context: '#modal-workspace' })) findings.push({ screen: `no encrypted storage (${theme})`, ...violation });
    }
    t.diagnostic('no encrypted storage here: no row, and opening is refused');
    assert.equal(findings.length, 0, describeViolations(findings));
    return;
  }

  await poll(async () => Boolean(await phoneRow()), { what: 'the phone row', timeoutMs: 30000 });
  assert.deepEqual(await phoneRow(), { state: 'off', menu: false }, 'no phone paired: nothing to open it with here');
  for (const theme of ['light', 'dark']) {
    await useTheme(page, theme);
    for (const violation of await axeViolations(page, { context: '#modal-workspace' })) findings.push({ screen: `phone row closed (${theme})`, ...violation });
  }
  await useTheme(page, 'light');

  // Cancel in the system dialog: closed.
  const cancelled = await page.evaluate((r) => window.electronAPI.remote.setReleased(r, true), root);
  assert.equal(cancelled.ok, false);
  assert.equal(await dialogs(), 1);
  assert.deepEqual((await releases()).released, []);

  // Allow: open, named in the dialog, and said on the row.
  // The release list is stored encrypted, and on a fresh Windows profile its
  // write waits for the os_crypt key in Local State — up to 20 s from the
  // start (#1060, #1469).
  await waitForEncryptionKey({ userDataDir, mainOutput: snotra.mainOutput });
  await answer(0);
  await page.evaluate((r) => window.electronAPI.remote.setReleased(r, true), root);
  await poll(async () => (await releases()).released.length === 1, { what: 'opened to the phone' });
  const dialog = await app.evaluate(() => globalThis.__dialogs.at(-1));
  assert.equal(dialog.message, 'Open this workspace to your phone?');
  assert.match(dialog.detail, /garden-planner/);
  assert.equal(dialog.defaultId, 1, 'Cancel is the default');
  assert.equal(path.basename((await releases()).released[0]), 'garden-planner');
  await poll(async () => (await phoneRow())?.state === 'on', { what: 'the row says on' });
  for (const theme of ['light', 'dark']) {
    await useTheme(page, theme);
    for (const violation of await axeViolations(page, { context: '#modal-workspace' })) findings.push({ screen: `phone row open (${theme})`, ...violation });
  }
  await useTheme(page, 'light');

  // Closing from the row's menu asks nothing.
  const before = await dialogs();
  await page.evaluate(() => document.querySelector('#modal-workspace .ws-row[data-row="phone"] .ws-row__menu-btn').click());
  await page.evaluate(() => document.querySelector('#modal-workspace .ws-row[data-row="phone"] [data-choice="phone-close"]').click());
  await poll(async () => (await releases()).released.length === 0, { what: 'closed to the phone' });
  assert.equal(await dialogs(), before);
  assert.equal(findings.length, 0, describeViolations(findings));
});
