// Autonomy & safety in the kit, in the running app (#448, #449, #1696): the
// list says what runs and what asks here in one sentence and, on request, a
// line for each kind of call; it follows a session approval granted on a card,
// a new default mode and a tool switched off. Its blocks are made in a dialog,
// by keyboard, hold at once, and go again only after the system's question.

import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';

import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, prepareUserData, poll, makeTempDir, sendChat, waitForEncryptionKey } from './helpers/app.mjs';
import { clickOn, focusKey, openKitList, waitForRow } from './helpers/kit.mjs';

const PENDING = '#chat-messages .chat-approval-card[data-state="pending"]';
const CLASSES = ['read', 'read-sensitive', 'write', 'delete', 'execute', 'external'];

/** The sentence, and the unfolded lines as `[state, everything else it says]`. */
const autonomy = (page) => page.evaluate(() => ({
  sentence: document.querySelector('#file-preview .autonomy__sentence')?.firstChild.textContent.trim() ?? null,
  rows: [...document.querySelectorAll('#file-preview .autonomy__row')].map((row) => [
    row.querySelector('.autonomy__state').textContent, row.querySelector('.autonomy__reason').textContent,
  ]),
}));

/** The line for one kind of call. */
const lineOf = async (page, riskClass) => (await autonomy(page)).rows[CLASSES.indexOf(riskClass)] ?? ['', ''];

const focused = (page) => page.evaluate(() => document.activeElement?.dataset?.focusKey ?? document.activeElement?.id ?? null);

/**
 * Focus a control of the list, make sure it has the focus, then press a key on
 * it. The list redraws itself after a change, so every attempt focuses the
 * control that is there now — one replaced in between would never get it (#469).
 */
async function pressOn(page, key, press) {
  await poll(() => page.evaluate((selector) => {
    const target = document.querySelector(selector);
    if (document.activeElement !== target) target?.focus();
    return Boolean(target) && document.activeElement === target;
  }, focusKey(key)), { what: `focus on ${key}`, explain: () => focused(page) });
  await page.keyboard.press(press);
}

test('Autonomy & safety says what runs and what asks here, and follows it', { timeout: 180000 }, async (t) => {
  const model = await startFakeModel();
  const workspace = await makeTempDir('snotra-autonomy-');
  const userDataDir = await makeTempDir('snotra-autonomy-userdata-');
  await writeFile(path.join(workspace, 'README.md'), 'one\n', 'utf8');
  await prepareUserData(userDataDir, { workspace, modelBaseUrl: model.baseUrl });
  await writeFile(path.join(userDataDir, 'ui-preferences.json'), JSON.stringify({ appLocale: 'en' }), 'utf8');

  const snotra = await launchApp({ userDataDir });
  t.after(async () => {
    await snotra.stop().catch(() => {});
    await model.close();
  });
  const { app, page } = snotra;
  await poll(async () =>
    (await page.evaluate(() => document.querySelectorAll('#tree-container .tree-item').length)) > 0,
  { what: 'drawn tree' });
  // The system's questions: counted, and answered as the test says.
  await app.evaluate(({ dialog }) => {
    globalThis.__asked = 0;
    globalThis.__answer = 'yes';
    dialog.showMessageBox = async (...args) => {
      const options = args.at(-1);
      globalThis.__asked += 1;
      return { response: globalThis.__answer === 'yes' ? options.buttons.findIndex((_, i) => i !== options.cancelId) : options.cancelId };
    };
  });
  const asked = () => app.evaluate(() => globalThis.__asked);
  const answerWith = (value) => app.evaluate((_electron, next) => { globalThis.__answer = next; globalThis.__asked = 0; }, value);

  // A change allowed for the session shows up as an exception of its line.
  model.queueAnswer({ match: 'README', toolCalls: [{ name: 'edit_file', arguments: { relative_path: 'README.md', old_string: 'one', new_string: 'two' } }] });
  // On a fresh Windows profile the first request is held until the encryption
  // key has reached Local State (#1060); without this wait the send produces no
  // request in time and the test fails as a flake (#1561).
  await waitForEncryptionKey({ userDataDir, mainOutput: snotra.mainOutput });
  await sendChat(page, 'Change the README please.', {
    t,
    explain: async () => `model requests: ${JSON.stringify(model.describeRequests(), null, 1)}\nmain:\n${snotra.mainOutput()}`,
  });
  await poll(() => page.evaluate((selector) => {
    const button = [...document.querySelectorAll(selector)].at(-1)?.querySelector('button[data-response="allow-session"]');
    if (!button || button.disabled) return false;
    button.click();
    return true;
  }, PENDING), { what: 'card with "allow for this session"', timeoutMs: 30_000 });
  await poll(() => page.evaluate(() =>
    !document.getElementById('btn-chat-send').classList.contains('chat-send--stop')),
  { what: 'run finished', timeoutMs: 60_000 });

  await openKitList(page, 'settings');
  const explain = () => autonomy(page);
  assert.equal((await autonomy(page)).sentence,
    'In this workspace, Snotra reads without asking, asks before changing a file, runs no commands, and asks before it uses the web or MCP.');
  assert.deepEqual((await autonomy(page)).rows, [], 'folded to begin with');
  await pressOn(page, 'autonomy', 'Enter');
  await poll(async () => (await autonomy(page)).rows.length === CLASSES.length, { what: 'a line for each kind of call', explain });
  assert.equal(await focused(page), 'autonomy', 'the keyboard stays');
  assert.equal((await lineOf(page, 'read'))[0], 'Runs');
  // The grant reaches the list through main's change event, which under the
  // load of the parallel e2e files can land after the first draw (#460).
  await poll(async () => /1 session allowance/.test((await lineOf(page, 'write'))[1]), {
    what: 'the write line with the session allowance',
    explain: async () => JSON.stringify([await autonomy(page), (await page.evaluate(() => window.electronAPI.getToolPermissionState()))?.sessionGrants]),
  });
  assert.equal((await lineOf(page, 'write'))[0], 'Asks');
  assert.equal((await lineOf(page, 'execute'))[0], 'Off', 'a workspace starts without commands (#1696)');

  // What main hands over: nothing that matches an approval reaches the renderer.
  const overview = await page.evaluate(() => window.electronAPI.getSecurityOverview());
  assert.equal(overview.workspace.root.endsWith(path.basename(workspace)), true);
  assert.equal(overview.defaultMode, 'smart');
  assert.deepEqual(overview.classes.map((c) => c.riskClass), CLASSES);
  const grant = overview.classes.find((c) => c.riskClass === 'write').sessionGrants[0];
  assert.equal('scopeKey' in grant, false);

  // A new default for the folder, with the arrow keys: main holds it, the words follow.
  await pressOn(page, 'default-mode:smart', 'ArrowRight');
  await poll(async () => (await page.evaluate(() => window.electronAPI.getToolPermissionState())).workspaceMode === 'ask-all',
    { what: 'main holding the new default', explain: () => focused(page) });
  await poll(async () => /asks before reading/.test((await autonomy(page)).sentence) && (await lineOf(page, 'read'))[0] === 'Asks',
    { what: 'the words after "Always ask"', explain });

  // A block, by keyboard: Escape gives the keyboard back to the button that opened the dialog (#449).
  await pressOn(page, 'add:rules', 'Enter');
  const dialog = () => page.evaluate(() => {
    const form = document.querySelector('.ws-rule-dialog');
    return form && { inside: form.contains(document.activeElement), fields: [...form.querySelectorAll('select, input')].map((node) => node.id.split('-').pop()) };
  });
  await poll(async () => (await dialog())?.inside === true, { what: 'the rule dialog with the keyboard in it', explain: dialog });
  await page.keyboard.press('Escape');
  await poll(async () => (await dialog()) === null && (await focused(page)) === 'add:rules', { what: 'dialog closed, focus back', explain: () => focused(page) });

  await pressOn(page, 'add:rules', 'Enter');
  await poll(async () => (await dialog())?.inside === true, { what: 'the rule dialog again' });
  await page.selectOption('.ws-rule-dialog [id$="-effect"]', 'deny');
  await page.selectOption('.ws-rule-dialog [id$="-class"]', 'write');
  await page.fill('.ws-rule-dialog [id$="-pattern"]', 'drafts/**');
  await page.keyboard.press('Enter');
  await poll(async () => (await dialog()) === null, { what: 'the block saved', explain: () => page.evaluate(() => document.querySelector('.ws-rule-dialog__error')?.textContent) });
  assert.equal(await asked(), 0, 'a block needs no question');
  const [rule] = await poll(async () => {
    const rules = (await page.evaluate(() => window.electronAPI.getToolPermissionState())).workspaceRules;
    return rules.length ? rules : null;
  }, { what: 'the block in main' });
  assert.deepEqual([rule.effect, rule.riskClass, rule.pathPattern], ['deny', 'write', 'drafts/**']);
  await poll(async () => /blocked on drafts\/\*\*/.test((await lineOf(page, 'write'))[1]), { what: 'the block in the write line', explain });

  // It goes only after the system's question, and *Undo* brings it back.
  const listed = () => page.evaluate((key) => Boolean(document.querySelector(key)), focusKey(`delete:rule:${rule.id}`));
  await answerWith('no');
  await clickOn(page, focusKey(`delete:rule:${rule.id}`));
  await poll(async () => (await asked()) === 1, { what: 'the question before a block goes' });
  assert.equal((await page.evaluate(() => window.electronAPI.getToolPermissionState())).workspaceRules.length, 1);
  assert.equal(await listed(), true, 'a no leaves it');
  await answerWith('yes');
  await clickOn(page, focusKey(`delete:rule:${rule.id}`));
  await poll(async () => !(await listed()), { what: 'the block gone' });
  await clickOn(page, '#file-preview .memory-view__notice button');
  await poll(async () => (await page.evaluate(() => window.electronAPI.getToolPermissionState())).workspaceRules[0]?.pathPattern === 'drafts/**', { what: 'the block back' });

  // The tools that write, switched off here: at once, and the words follow.
  await openKitList(page, 'files');
  await clickOn(page, focusKey('note:write'));
  await poll(async () => Object.values((await page.evaluate(() => window.electronAPI.getUIPrefs())).workspaceScopes ?? {})
    .some((scope) => scope.tools?.off.includes('edit_file')), { what: 'edit_file off in this workspace' });
  await openKitList(page, 'settings');
  await poll(async () => /changes no files/.test((await autonomy(page)).sentence), { what: 'the sentence without writing', explain });
  await openKitList(page, 'files');
  await clickOn(page, focusKey('note:write'));
  await poll(async () => !Object.values((await page.evaluate(() => window.electronAPI.getUIPrefs())).workspaceScopes ?? {})
    .some((scope) => scope.tools?.off.includes('edit_file')), { what: 'edit_file back on' });
  await openKitList(page, 'settings');
  await waitForRow(page, 'Default mode', (row) => /asks before changing a file/.test(row.text));
});
