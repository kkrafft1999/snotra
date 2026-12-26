// The field that finds everything a workspace can have (#1682), in the
// running app: from the menu item that carries Cmd/Ctrl+J, with the real main
// process behind it — what Return switches on is on in the kit, for this
// workspace only, a command is switched on only after the system's question
// was answered with yes, and a skill that is not used anywhere leads to the
// global list, where it is added (#1696).

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, prepareUserData, poll, makeTempDir, openWorkspacePage, waitForFolderChat, WORKSPACE_LIST_BUTTON } from './helpers/app.mjs';
import { waitForKitList } from './helpers/kit.mjs';

const FIELD = '#modal-workspace .ws-find__input';
const label = /^Add to This Workspace…$/;

/** The menu item behind the shortcut. A key press through the debugger never reaches the native menu. */
const pressShortcut = (app) => app.evaluate(({ Menu }, source) => {
  for (const top of Menu.getApplicationMenu().items) {
    const item = top.submenu?.items.find((entry) => new RegExp(source).test(entry.label ?? ''));
    if (item) { item.click(); return item.accelerator; }
  }
  return null;
}, label.source);

const inField = (page) => page.evaluate((selector) => document.activeElement?.matches(selector) === true, FIELD);
const modalOpen = (page, id) => page.evaluate((key) => !document.getElementById(key).classList.contains('hidden'), id);
const chosen = (page) => page.evaluate(() => {
  const hit = document.querySelector('#modal-workspace .ws-hit[aria-current="true"]');
  return hit && { name: hit.querySelector('.ws-hit__name').textContent, said: hit.querySelector('.ws-hit__said')?.textContent ?? null, buttons: [...hit.querySelectorAll('button')].map((button) => button.textContent) };
});

test('Cmd/Ctrl+J finds and switches on, here only, from wherever the keyboard is', { timeout: 180000 }, async (t) => {
  const model = await startFakeModel();
  const workspace = await makeTempDir('snotra-ws-search-');
  const home = await makeTempDir('snotra-ws-search-home-');
  const userDataDir = await makeTempDir('snotra-ws-search-userdata-');
  await writeFile(path.join(workspace, 'README.md'), '# Example\n', 'utf8');
  const skill = path.join(home, '.agents', 'skills', 'planting-plan');
  await mkdir(skill, { recursive: true });
  await writeFile(path.join(skill, 'SKILL.md'), '---\nname: planting-plan\ndescription: Draws a planting plan for a bed.\n---\nDo it.\n', 'utf8');
  await prepareUserData(userDataDir, { workspace, modelBaseUrl: model.baseUrl });
  await writeFile(path.join(userDataDir, 'ui-preferences.json'), JSON.stringify({
    appLocale: 'en', workspaceScopes: { [path.resolve(workspace)]: { tools: { on: [], off: ['fetch_url'] } } },
  }), 'utf8');
  const snotra = await launchApp({ userDataDir, home });
  t.after(async () => {
    await snotra.stop().catch(() => {});
    await model.close();
  });
  const { app, page } = snotra;
  await waitForFolderChat(page);
  // The system's questions: counted, and answered as the test says.
  await app.evaluate(({ dialog }) => {
    globalThis.__asked = [];
    globalThis.__answer = 'no';
    dialog.showMessageBox = async (...args) => {
      const options = args.at(-1);
      globalThis.__asked.push(options.message);
      const no = options.cancelId ?? 0;
      return { response: globalThis.__answer === 'yes' ? options.buttons.findIndex((_, i) => i !== no) : no };
    };
  });
  const asked = () => app.evaluate(() => globalThis.__asked.length);
  const scopes = () => page.evaluate(async () => {
    const config = await window.electronAPI.getChatConfiguration({ invokedSkills: [], scope: 'workspace' });
    return Object.fromEntries([...config.skills, ...config.tools].map((entry) => [entry.name, entry.scope]));
  });

  // With the sidebar in sight the keys lead to the field above the file tree (kit-panel.test.mjs).
  await page.click('#btn-toggle-sidebar');

  await t.test('the keys themselves do nothing in the fields of the window', async () => {
    await page.focus('#chat-input');
    await page.keyboard.type('half a sen');
    for (const keys of ['Meta+j', 'Control+j']) await page.keyboard.press(keys);
    await page.keyboard.type('tence');
    assert.equal(await page.evaluate(() => document.getElementById('chat-input').value), 'half a sentence', 'no line break, no letter');
  });

  await t.test('from the chat field and back', async () => {
    assert.equal(await pressShortcut(app), 'CmdOrCtrl+J');
    await poll(() => inField(page), { what: 'the keyboard in the field' });
    const box = await page.evaluate(() => {
      const { width, height } = document.querySelector('#modal-workspace .ws-dialog').getBoundingClientRect();
      return { width, height, page: document.querySelector('#modal-workspace .ws-page').getClientRects().length, head: document.querySelector('#modal-workspace .ws-dialog__header').getClientRects().length };
    });
    assert.ok(box.width <= 680 && box.height < 320, `small: ${JSON.stringify(box)}`);
    assert.deepEqual([box.page, box.head], [0, 0], 'nothing of the page is on screen');
    await page.keyboard.press('Escape');
    assert.equal(await modalOpen(page, 'modal-workspace'), false);
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'chat-input');
    assert.equal(await page.evaluate(() => document.getElementById('chat-input').value), 'half a sentence');
  });

  await t.test('a tool that is off here: on again, and taken back', async () => {
    assert.equal((await scopes()).fetch_url, 'offHere');
    await pressShortcut(app);
    await poll(() => inField(page), { what: 'the keyboard in the field' });
    await page.keyboard.type('web pages');
    await poll(async () => (await chosen(page))?.name === 'Read web pages', { what: 'the tool as the first hit', explain: () => chosen(page) });
    await page.keyboard.press('Enter');
    await poll(async () => (await chosen(page))?.said === 'Read web pages is on here now.', { what: 'the tool is on', explain: () => chosen(page) });
    assert.equal((await scopes()).fetch_url, 'everywhere');
    assert.equal(await asked(), 0, 'reading pages needs no question');
    // By keyboard alone: from the field to the button of the chosen hit.
    for (let i = 0; i < 8 && !(await page.evaluate(() => document.activeElement?.textContent === 'Undo')); i += 1) await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await poll(async () => (await scopes()).fetch_url === 'offHere', { what: 'the tool is off again' });
  });

  await t.test('a skill nobody uses: to the global list, where it is added for every workspace', async () => {
    await pressShortcut(app);
    await poll(() => inField(page), { what: 'the keyboard in the field' });
    await page.fill(FIELD, 'planting');
    await poll(async () => (await chosen(page))?.name === 'planting-plan', { what: 'the skill as the first hit' });
    await page.keyboard.press('Enter');
    await waitForKitList(page, 'skill', 'user');
    assert.equal(await modalOpen(page, 'modal-workspace'), false, 'not behind the dialog');
    assert.equal((await scopes())['planting-plan'], 'off');
  });

  await t.test('commands: only after the system\'s question', async () => {
    await pressShortcut(app);
    await poll(() => inField(page), { what: 'the keyboard in the field again' });
    await page.keyboard.type('terminal');
    await poll(async () => (await chosen(page))?.name === 'Run commands', { what: 'the commands as the first hit' });
    await page.keyboard.press('Enter');
    await poll(async () => (await chosen(page))?.said === 'Not confirmed. Nothing changed.', { what: 'the no' });
    assert.equal(await asked(), 1);
    assert.equal((await scopes()).shell_execute, 'offHere');
    await app.evaluate(() => { globalThis.__answer = 'yes'; });
    await page.keyboard.press('Enter');
    await poll(async () => (await chosen(page))?.said === 'Run commands is on here now.', { what: 'the commands are on' });
    assert.equal(await asked(), 2);
    assert.equal((await scopes()).shell_execute, 'here');
    // On is on: another Return asks nothing and changes nothing.
    await page.keyboard.press('Enter');
    await poll(async () => (await chosen(page))?.said === 'Already on. Nothing changed.', { what: 'the word that it is on' });
    assert.equal(await asked(), 2);
  });

  await t.test('nothing found leads to the complete view, and the window never scrolls', async () => {
    await page.fill(FIELD, 'zeppelin');
    await page.click('#modal-workspace .ws-find__none button');
    await poll(() => page.evaluate(() => document.activeElement?.classList.contains('ws-page__name')), { what: 'the page' });
    assert.ok(await page.evaluate(() => document.querySelector('#modal-workspace .ws-dialog').getBoundingClientRect().width) > 680);
    // With the page open, the shortcut goes to its field.
    await pressShortcut(app);
    await poll(() => inField(page), { what: 'the field of the page' });
    assert.equal(await page.evaluate(() => document.scrollingElement.scrollTop + document.body.scrollTop), 0);
    await page.keyboard.press('Escape');
  });

  await t.test('with another dialog open nothing happens', async () => {
    await page.click('#btn-toggle-sidebar');
    await page.click(WORKSPACE_LIST_BUTTON);
    await poll(() => modalOpen(page, 'modal-workspaces'), { what: 'the list of workspaces' });
    await pressShortcut(app);
    await new Promise((resolve) => { setTimeout(resolve, 300); });
    assert.equal(await modalOpen(page, 'modal-workspace'), false);
    assert.equal(await modalOpen(page, 'modal-workspaces'), true);
    await page.keyboard.press('Escape');
    await poll(async () => !(await modalOpen(page, 'modal-workspaces')), { what: 'the list closed' });
  });

  await t.test('the page has the same field', async () => {
    await openWorkspacePage(page);
    await poll(() => page.evaluate(() => document.querySelectorAll('#modal-workspace .ws-cell').length === 10), { what: 'the page' });
    await page.fill(FIELD, 'planting');
    assert.equal((await chosen(page)).name, 'planting-plan');
    assert.equal(await page.evaluate(() => document.querySelector('#modal-workspace .ws-page').getClientRects().length), 0);
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => document.querySelector('#modal-workspace .ws-page').getClientRects().length), 1);
    await page.keyboard.press('Escape');
    assert.equal(await modalOpen(page, 'modal-workspace'), false);
  });
});

test('without a folder the shortcut opens the list of workspaces', { timeout: 120000 }, async (t) => {
  const userDataDir = await makeTempDir('snotra-ws-search-none-');
  await writeFile(path.join(userDataDir, 'ui-preferences.json'), JSON.stringify({ appLocale: 'en' }), 'utf8');
  const { app, page, stop } = await launchApp({ userDataDir });
  t.after(() => stop().catch(() => {}));
  await poll(async () => {
    await pressShortcut(app);
    return modalOpen(page, 'modal-workspaces');
  }, { what: 'the list of workspaces', intervalMs: 300 });
  assert.equal(await modalOpen(page, 'modal-workspace'), false);
});
