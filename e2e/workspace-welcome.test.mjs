// The welcome of a new workspace in the running app (#1585, #1683): a folder
// opened for the first time shows it instead of its README, with suggestions
// from what lies in it, and says whose switches it started with (#1696).
// Entering makes the ticks true for this folder only, a
// no to the system leaves one thing out and is said, and the way back undoes
// what lost its tick. *Set up like…* copies what another folder has of its
// own. It does not come back by itself — but from the workspace page.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { startFakeModel } from './helpers/fake-model.mjs';
import { axeViolations, describeViolations } from './helpers/axe.mjs';
import { launchApp, prepareUserData, poll, makeTempDir, openWorkspaceList, openWorkspacePage, sendChat } from './helpers/app.mjs';

const call = (page, name, ...args) => page.evaluate(([n, a]) => window.electronAPI[n](...a), [name, args]);
const texts = (page, selector) => page.evaluate((s) => [...document.querySelectorAll(s)]
  .map((node) => node.textContent.replace(/\s+/g, ' ').trim()), selector);
const visible = (page, id) => page.evaluate((of) => {
  const node = document.getElementById(of);
  return Boolean(node) && node.getClientRects().length > 0;
}, id);

/** Opens `folder` the way a user does: the switcher, *New workspace…*, the native dialog. */
async function openFolder({ app, page }, folder) {
  await app.evaluate(({ dialog }, chosen) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [chosen] });
  }, folder);
  await openWorkspaceList(page);
  await page.click('#rooms-open-folder');
}

const ticks = (page) => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('.ws-welcome .setup-list-row')]
  .map((row) => [row.querySelector('.setup-list-row__name').textContent, row.querySelector('input').checked])));
const focused = (page) => page.evaluate(() => document.activeElement?.id || document.activeElement?.className || '');
/** The workspace as main has it: its mode, the folders it may read, and what an item of the list is set to here. */
const has = async (page, root) => {
  const [config, overview, permissions] = [
    await call(page, 'getChatConfiguration', { invokedSkills: [], scope: 'workspace' }), await call(page, 'getSandboxOverview'), await call(page, 'getToolPermissionState'),
  ];
  return {
    skill: (name) => config.skills.find((entry) => entry.name === name)?.scope,
    tool: (name) => config.tools.find((entry) => entry.name === name)?.scope,
    folders: (overview.workspaces.find((ws) => ws.root === root)?.readFolders || []).map((entry) => path.basename(entry.path)),
    mode: permissions.workspaceMode,
  };
};

/** The app with one folder in its history, and a new one in a shared library, whose `AGENTS.md` names a folder next to it. */
async function start(t) {
  const model = await startFakeModel();
  const base = await makeTempDir('snotra-welcome-');
  const userDataDir = await makeTempDir('snotra-welcome-userdata-');
  const home = await makeTempDir('snotra-welcome-home-');
  const known = path.join(base, 'known');
  const library = path.join(base, 'OneDrive-SharedLibraries-Example');
  const fresh = path.join(library, 'proposal');
  for (const dir of [known, fresh]) {
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, 'README.md'), `# ${path.basename(dir)}\n`, 'utf8');
  }
  await mkdir(path.join(library, 'templates'));
  await writeFile(path.join(fresh, 'draft.docx'), 'x', 'utf8');
  await writeFile(path.join(fresh, 'AGENTS.md'), 'Templates are in ../templates.\n', 'utf8');
  const skill = path.join(home, '.snotra', 'skills', 'docx');
  await mkdir(skill, { recursive: true });
  await writeFile(path.join(skill, 'SKILL.md'), '---\nname: docx\ndescription: Read and write Word files.\n---\nText\n', 'utf8');
  await prepareUserData(userDataDir, { workspace: known, modelBaseUrl: model.baseUrl });
  await writeFile(path.join(userDataDir, 'ui-preferences.json'), JSON.stringify({ appLocale: 'en' }), 'utf8');
  const snotra = await launchApp({ userDataDir, home });
  t.after(async () => {
    await snotra.stop().catch(() => {});
    await model.close();
  });
  const { app, page } = snotra;
  await poll(() => visible(page, 'file-preview'), { what: 'the README of the known folder' });
  assert.equal(await visible(page, 'workspace-welcome'), false, 'a folder in the history is no new one');
  /** What the user answers the system from now on; how often it asked. */
  const answer = (yes) => app.evaluate(({ dialog }, allowed) => {
    globalThis.__asked = 0;
    dialog.showMessageBox = async (...args) => {
      globalThis.__asked += 1;
      const options = args.at(-1);
      return { response: allowed ? options.buttons.findIndex((_, at) => at !== options.cancelId) : options.cancelId };
    };
  }, yes);
  // What is left out there is left out in the new one as well; what is granted there is not (#1696).
  await answer(true);
  for (const [name, scope] of [['fetch_url', 'offHere'], ['read_chats', 'here']]) {
    const own = await call(page, 'setWorkspaceScope', { root: known, kind: 'tools', names: [name], scope });
    assert.equal(own.ok, true, JSON.stringify(own.error));
  }
  await openFolder(snotra, fresh);
  await poll(() => visible(page, 'workspace-welcome'), { what: 'the welcome' });
  return {
    snotra, page, known, fresh, answer, asked: () => app.evaluate(() => globalThis.__asked),
    async enter() {
      await page.click('.ws-welcome__enter');
      await poll(async () => !(await visible(page, 'workspace-welcome')), { what: 'entered' });
    },
    async goBack() {
      await page.click('.way-back__link');
      await poll(() => visible(page, 'workspace-welcome'), { what: 'back on the selection' });
    },
  };
}

test('new workspace: entered with what is ticked, a no is said, and the way back undoes', { timeout: 180000 }, async (t) => {
  const { snotra: { app }, page, fresh, answer, asked, enter, goBack } = await start(t);
  assert.deepEqual(await texts(page, '.ws-welcome__title'), ['How Snotra would set up proposal']);
  assert.match((await texts(page, '.ws-welcome__lead'))[0], / The switches are the ones of known\.$/);
  assert.equal(await visible(page, 'file-preview'), false, 'in place of the README');
  assert.deepEqual(await ticks(page), { 'Ask before every step': true, 'Work with Word files': true, 'Read templates': false });
  assert.deepEqual(await texts(page, '.ws-welcome__enter'), ['Enter with 2 things']);

  // The column hidden and shown again still has the welcome, not the README.
  await page.click('#btn-toggle-content-pane');
  await page.click('#btn-toggle-content-pane');
  await page.evaluate(() => new Promise((resolve) => { setTimeout(resolve, 300); }));
  assert.equal(await visible(page, 'workspace-welcome'), true);

  // By keyboard: ⌘J into the field, a hit along, and a tick with the space bar.
  // A key press through the debugger never reaches the native menu: its item stands for it.
  await app.evaluate(({ Menu }) => {
    Menu.getApplicationMenu().items.flatMap((top) => top.submenu?.items || []).find((item) => item.accelerator === 'CmdOrCtrl+J').click();
  });
  await poll(() => page.evaluate(() => Boolean(document.activeElement?.matches('.ws-welcome .ws-find__input'))), { what: 'the keyboard in the field of the welcome' });
  assert.equal(await visible(page, 'modal-workspace'), false);
  await page.keyboard.type('web pages');
  await poll(async () => (await texts(page, '.ws-welcome .ws-hit__name'))[0] === 'Read web pages', { what: 'the hit' });
  await page.keyboard.press('Enter');
  assert.deepEqual(await ticks(page), { 'Ask before every step': true, 'Work with Word files': true, 'Read templates': false, 'Read web pages': true });
  await page.focus('.ws-welcome [data-id^="folder:"]');
  await page.keyboard.press('Space');
  assert.deepEqual(await texts(page, '.ws-welcome__enter'), ['Enter with 4 things']);
  const before = await has(page, fresh);
  assert.deepEqual([before.skill('docx'), before.tool('fetch_url'), before.tool('read_chats'), before.folders, before.mode], ['off', 'offHere', 'offHere', [], 'smart'], 'nothing before entering');

  await answer(false);
  await page.focus('.ws-welcome__enter');
  await page.keyboard.press('Enter');
  await poll(() => visible(page, 'file-preview'), { what: 'the README' });
  assert.deepEqual(await texts(page, '.way-back__text'), ['Without templates, because you did not allow it.']);
  assert.equal(await asked(), 1);
  assert.equal(await focused(page), 'chat-input', 'ready to write');
  const entered = await has(page, fresh);
  assert.deepEqual([entered.skill('docx'), entered.tool('fetch_url'), entered.folders, entered.mode], ['here', 'everywhere', [], 'ask-all'], 'the rest came along');

  // Back: the same ticks, but not the one the user said no to. This time yes.
  await goBack();
  assert.deepEqual(await ticks(page), { 'Ask before every step': true, 'Work with Word files': true, 'Read templates': false, 'Read web pages': true });
  await answer(true);
  await page.click('.ws-welcome [data-id^="folder:"]');
  await enter();
  assert.deepEqual((await has(page, fresh)).folders, ['templates']);
  assert.equal(await asked(), 1, 'asked for the folder alone');

  // And everything off again.
  await goBack();
  for (const at of [0, 1, 2, 3]) await page.evaluate((index) => document.querySelectorAll('.ws-welcome .setup-list-row__check')[index].click(), at);
  assert.deepEqual(await texts(page, '.ws-welcome__enter'), ['Enter without them']);
  await enter();
  const left = await has(page, fresh);
  assert.deepEqual([left.skill('docx'), left.tool('fetch_url'), left.folders, left.mode], ['off', 'offHere', [], 'smart']);

  // It leads back until the first message.
  assert.equal(await visible(page, 'way-back-sidebar'), true);
  await sendChat(page, 'Hello', { t });
  await poll(() => page.evaluate(() => document.querySelector('.way-back__link').getClientRects().length === 0), { what: 'the way back gone with the first message' });
});

test('new workspace: set up like another, passed by with a file, and brought back by the page', { timeout: 180000 }, async (t) => {
  const { snotra, page, known, fresh } = await start(t);
  // The folder from before has an item of its own: this one can be set up like it.
  await page.click('.ws-welcome__like-button');
  await page.click('.ws-welcome__like-option');
  await poll(() => page.evaluate(() => Boolean(document.querySelector('.set-up-like-dialog__take'))), { what: 'Set up like…' });
  assert.deepEqual(await texts(page, '.set-up-like-dialog h2'), ['Set up proposal like known?']);
  await page.click('.set-up-like-dialog__take');
  await poll(async () => (await texts(page, '.ws-welcome__status')).join('').includes('from known'), { what: 'copied' });
  assert.equal((await has(page, fresh)).tool('read_chats'), 'here', 'the grant comes along with the copy alone');
  assert.deepEqual(await ticks(page), { 'Ask before every step': true, 'Work with Word files': true, 'Read templates': false }, 'the ticks stay');

  // axe on the screen and on the line that leads back, light and dark.
  const findings = [];
  const check = async (screen) => {
    for (const theme of ['light', 'dark']) {
      await page.evaluate((value) => {
        document.documentElement.dataset.theme = value;
        void document.body.offsetHeight;
        for (const animation of document.getAnimations()) if (animation.effect?.getComputedTiming().endTime !== Infinity) animation.finish();
      }, theme);
      const found = await axeViolations(page);
      findings.push(...found.map((violation) => ({ screen: `${screen} (${theme})`, ...violation })));
    }
  };
  await check('welcome');
  await page.click('.ws-welcome__like-button');
  await check('set up like, open');
  await page.keyboard.press('Escape');

  await page.click('.tree-item[data-path$="AGENTS.md"]');
  await poll(() => visible(page, 'file-preview'), { what: 'a file instead of the welcome' });
  assert.deepEqual(await texts(page, '.way-back__text'), ['Nothing you ticked has been taken over yet.']);
  await check('way back');
  assert.deepEqual(findings, [], describeViolations(findings));

  await page.click('.way-back__link');
  await poll(() => visible(page, 'workspace-welcome'), { what: 'back on the selection' });
  await page.click('.ws-welcome__start');
  await poll(() => visible(page, 'file-preview'), { what: 'the README after Just start' });
  assert.equal((await has(page, fresh)).skill('docx'), 'off');

  // Away and back: once was enough — until the workspace page brings it back.
  await openFolder(snotra, known);
  await poll(async () => (await call(page, 'getSandboxOverview')).activeRoot === known, { what: 'the known folder open' });
  // Main is there a moment before the window is.
  await poll(() => page.evaluate(() => document.querySelector('.way-back__link').getClientRects().length === 0), { what: 'the way back gone with the folder' });
  await openFolder(snotra, fresh);
  await poll(() => page.evaluate(() => document.getElementById('preview-body')?.textContent.includes('proposal')), { what: 'its README' });
  assert.equal(await visible(page, 'workspace-welcome'), false);
  await openWorkspacePage(page);
  await page.click('[data-focus-key="welcome"]');
  await poll(() => visible(page, 'workspace-welcome'), { what: 'the welcome from the workspace page' });
  assert.equal(await visible(page, 'modal-workspace'), false);
});
