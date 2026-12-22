// The welcome of a new workspace in the running app (#1585): a folder opened
// for the first time shows it instead of its README, with suggestions from
// what lies in it; taking one over switches it on for this folder only, and
// *Set up like…* copies what another folder has of its own.
// *Just start* goes on to the README, and it does not come back by itself —
// but from the workspace page.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, prepareUserData, poll, makeTempDir, openWorkspacePage } from './helpers/app.mjs';

const call = (page, name, ...args) => page.evaluate(([n, a]) => window.electronAPI[n](...a), [name, args]);
const texts = (page, selector) => page.evaluate((s) => [...document.querySelectorAll(s)]
  .map((node) => node.textContent.replace(/\s+/g, ' ').trim()), selector);
const visible = (page, id) => page.evaluate((of) => {
  const node = document.getElementById(of);
  return Boolean(node) && node.getClientRects().length > 0;
}, id);

/** Opens `folder` the way a user does: the switcher, *Open folder…*, the native dialog. */
async function openFolder({ app, page }, folder) {
  await app.evaluate(({ dialog }, chosen) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [chosen] });
  }, folder);
  await page.click('#btn-workspace');
  await page.click('.folder-history-item[data-action="open-folder"]');
}

test('new workspace: welcomed once with suggestions, then the README', { timeout: 180000 }, async (t) => {
  const model = await startFakeModel();
  const base = await makeTempDir('snotra-welcome-');
  const userDataDir = await makeTempDir('snotra-welcome-userdata-');
  const known = path.join(base, 'known');
  const fresh = path.join(base, 'proposal');
  for (const dir of [known, fresh]) {
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, 'README.md'), `# ${path.basename(dir)}\n`, 'utf8');
  }
  await writeFile(path.join(fresh, 'draft.docx'), 'x', 'utf8');
  await prepareUserData(userDataDir, { workspace: known, modelBaseUrl: model.baseUrl });
  await writeFile(path.join(userDataDir, 'ui-preferences.json'), JSON.stringify({ appLocale: 'en' }), 'utf8');
  const snotra = await launchApp({ userDataDir });
  t.after(async () => {
    await snotra.stop().catch(() => {});
    await model.close();
  });
  const { page } = snotra;
  await poll(() => visible(page, 'file-preview'), { what: 'the README of the known folder' });
  assert.equal(await visible(page, 'workspace-welcome'), false, 'a folder in the history is no new one');

  const skill = path.join(snotra.home, '.snotra', 'skills', 'docx');
  await mkdir(skill, { recursive: true });
  await writeFile(path.join(skill, 'SKILL.md'), '---\nname: docx\ndescription: Read and write Word files.\n---\nText\n', 'utf8');
  await call(page, 'reloadSkills');
  const own = await call(page, 'setWorkspaceScope', { root: known, kind: 'tools', names: ['web_search'], scope: 'offHere' });
  assert.equal(own.ok, true, JSON.stringify(own.error));

  await openFolder(snotra, fresh);
  await poll(() => visible(page, 'workspace-welcome'), { what: 'the welcome' });
  assert.deepEqual(await texts(page, '.ws-welcome__title'), ['proposal']);
  assert.equal(await visible(page, 'file-preview'), false, 'in place of the README');
  assert.deepEqual(await texts(page, '.ws-welcome .setup-list-row__name'), ['Switch on the skill docx here']);

  // The column hidden and shown again still has the welcome, not the README.
  await page.click('#btn-toggle-content-pane');
  await page.click('#btn-toggle-content-pane');
  await page.evaluate(() => new Promise((resolve) => { setTimeout(resolve, 300); }));
  assert.equal(await visible(page, 'workspace-welcome'), true);

  await page.click('.ws-welcome__take');
  await poll(async () => (await texts(page, '.ws-welcome__status')).join('').includes('docx'), { what: 'taken over' });
  const config = await call(page, 'getChatConfiguration', { invokedSkills: [], scope: 'workspace' });
  const docx = config.skills.find((entry) => entry.name === 'docx');
  assert.deepEqual([docx.state, docx.scope], ['on', 'here']);

  // The folder from before has an item of its own: this one can be set up like it.
  assert.equal(await page.evaluate(() => Boolean(document.querySelector('.ws-welcome__like'))), true);
  await page.click('.ws-welcome__look');
  await poll(() => page.evaluate(() => Boolean(document.querySelector('.set-up-like-dialog__take'))), { what: 'Set up like…' });
  assert.deepEqual(await texts(page, '.set-up-like-dialog h2'), ['Set up proposal like known?']);
  await page.click('.set-up-like-dialog__take');
  await poll(async () => (await texts(page, '.ws-welcome__status')).join('').includes('from known'), { what: 'copied' });
  const copied = await call(page, 'getChatConfiguration', { invokedSkills: [], scope: 'workspace' });
  assert.equal(copied.tools.find((tool) => tool.name === 'web_search').scope, 'offHere');

  await page.click('.ws-welcome__start');
  await poll(() => visible(page, 'file-preview'), { what: 'the README after Just start' });
  assert.equal(await visible(page, 'workspace-welcome'), false);

  // Away and back: once was enough — until the workspace page brings it back.
  await openFolder(snotra, known);
  await poll(async () => (await call(page, 'getSandboxOverview')).activeRoot === known, { what: 'the known folder open' });
  await openFolder(snotra, fresh);
  await poll(() => page.evaluate(() => document.getElementById('preview-body')?.textContent.includes('proposal')), { what: 'its README' });
  assert.equal(await visible(page, 'workspace-welcome'), false);
  await openWorkspacePage(page);
  await page.click('[data-focus-key="welcome"]');
  await poll(() => visible(page, 'workspace-welcome'), { what: 'the welcome from the workspace page' });
  assert.equal(await visible(page, 'modal-workspace'), false);
});
