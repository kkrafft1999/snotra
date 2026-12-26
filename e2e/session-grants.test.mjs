// Session approvals one by one in the running app (#447): "Allow for this
// session" on a card puts the approval into the kit's Autonomy & safety list,
// a second identical call runs without a card, revoking it there makes the
// next identical call ask again.

import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFile, readFile } from 'node:fs/promises';
import path from 'node:path';

import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, prepareUserData, poll, makeTempDir, sendChat, waitForEncryptionKey } from './helpers/app.mjs';
import { clickOn, focusKey, openKitList } from './helpers/kit.mjs';

const PENDING = '#chat-messages .chat-approval-card[data-state="pending"]';
const state = (page) => page.evaluate(() => window.electronAPI.getToolPermissionState());

async function idle(page) {
  await poll(() => page.evaluate(() =>
    !document.getElementById('btn-chat-send').classList.contains('chat-send--stop')),
  { what: 'run finished', timeoutMs: 60_000 });
}

async function answerCard(page, response) {
  await poll(() => page.evaluate(({ selector, response }) => {
    const button = [...document.querySelectorAll(selector)].at(-1)?.querySelector(`button[data-response="${response}"]`);
    if (!button || button.disabled) return false;
    button.click();
    return true;
  }, { selector: PENDING, response }), { what: `card with "${response}"`, timeoutMs: 30_000 });
}

function edit(from, to) {
  return [{ name: 'edit_file', arguments: { relative_path: 'README.md', old_string: from, new_string: to } }];
}

test('a session approval is listed, used, and revoked one by one', { timeout: 180000 }, async (t) => {
  const model = await startFakeModel();
  const workspace = await makeTempDir('snotra-grants-');
  const userDataDir = await makeTempDir('snotra-grants-userdata-');
  await writeFile(path.join(workspace, 'README.md'), 'one\n', 'utf8');
  await prepareUserData(userDataDir, { workspace, modelBaseUrl: model.baseUrl });
  await writeFile(path.join(userDataDir, 'ui-preferences.json'), JSON.stringify({ appLocale: 'en' }), 'utf8');

  const snotra = await launchApp({ userDataDir });
  t.after(async () => {
    await snotra.stop().catch(() => {});
    await model.close();
  });
  const { page } = snotra;
  await poll(async () => (await page.evaluate(() => document.querySelectorAll('#tree-container .tree-item').length)) > 0,
    { what: 'drawn tree' });
  await poll(async () => (await state(page))?.workspaceRoot, { what: 'permission state with a workspace' });

  // 1. The card is answered with "Allow for this session".
  model.queueAnswer({ match: 'First change', toolCalls: edit('one', 'two') });
  // On a fresh Windows profile the first request is held until the encryption
  // key has reached Local State (#1060); without this wait the send produces no
  // request in time and the test fails as a flake (#1561).
  await waitForEncryptionKey({ userDataDir, mainOutput: snotra.mainOutput });
  await sendChat(page, 'First change please.');
  await answerCard(page, 'allow-session');
  await idle(page);
  const granted = (await state(page)).sessionGrants;
  assert.equal(granted.length, 1);
  assert.equal(granted[0].tool, 'edit_file');
  assert.equal(granted[0].current, true);
  assert.equal(granted[0].scope?.key, 'approval.sessionScope.targets');

  // 2. The same file again: the approval covers it. Nobody answers a card
  // here, so the run can only finish — and the file only change — without one.
  model.queueAnswer({ match: 'Second change', toolCalls: edit('two', 'three') });
  await sendChat(page, 'Second change please.');
  await idle(page);
  assert.equal(await readFile(path.join(workspace, 'README.md'), 'utf8'), 'three\n', 'ran without a card');

  // 3. The kit lists it under *Session allowances*; "Revoke" drops it, and the section goes with the last one.
  await openKitList(page, 'settings');
  const listed = () => page.evaluate(() => {
    const row = document.querySelector('#file-preview [data-focus-key^="delete:grant:"]')?.closest('.rule-entry');
    return row ? { text: row.textContent.replace(/\s+/g, ' '), section: row.closest('ul').parentElement.textContent.includes('Session allowances') } : null;
  });
  const row = await poll(listed, { what: 'session approval in the list' });
  assert.match(row.text, /edit_file/);
  assert.match(row.text, /README\.md/);
  assert.equal(row.section, true);
  await clickOn(page, focusKey(`delete:grant:${granted[0].id}`));
  await poll(async () => (await state(page)).sessionGrants.length === 0, { what: 'approval revoked in main' });
  await poll(async () => (await listed()) === null, { what: 'no session allowance left in the list' });
  assert.equal(await page.evaluate(() => document.getElementById('file-preview').textContent.includes('Session allowances')), false);

  // 4. The next identical call asks again: a pending card, answered "deny".
  model.queueAnswer({ match: 'Third change', toolCalls: edit('three', 'four') });
  await sendChat(page, 'Third change please.');
  await answerCard(page, 'deny');
  await idle(page);
  assert.equal(await readFile(path.join(workspace, 'README.md'), 'utf8'), 'three\n', 'denied, unchanged');
});
