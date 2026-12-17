// A step chosen at the token counter shows at once (#1565). The counter used
// to keep the budget of the last request until the next one went out, so a
// click on a step looked as if it had not been taken. Played through in the
// real app: a step up, the counter follows; a switch to another chat and back,
// the chat's own step is still the one shown.

import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';

import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, prepareUserData, poll, makeTempDir, sendChat, waitForFolderChat } from './helpers/app.mjs';

const counterText = (page) => page.evaluate(() => document.getElementById('chat-token-usage-value')?.textContent || '');

test('a budget step shows at the counter at once and stays with its chat', { timeout: 120000 }, async (t) => {
  const model = await startFakeModel();
  t.after(() => model.close());
  const workspace = await makeTempDir('snotra-1565-step-');
  const userDataDir = await makeTempDir('snotra-1565-step-userdata-');
  await writeFile(path.join(workspace, 'notes.txt'), 'nothing\n', 'utf8');
  await prepareUserData(userDataDir, { workspace, modelBaseUrl: model.baseUrl });
  await writeFile(path.join(userDataDir, 'ui-preferences.json'), JSON.stringify({ appLocale: 'en' }), 'utf8');

  const snotra = await launchApp({ userDataDir });
  t.after(() => snotra.stop().catch(() => {}));
  const { page } = snotra;
  await waitForFolderChat(page);

  model.queueAnswer({ match: 'Hello', text: 'Hi.' });
  await sendChat(page, 'Hello');
  await poll(() => page.evaluate(() => document.getElementById('chat-messages').textContent.includes('Hi.')
    && !document.getElementById('btn-chat-send').classList.contains('chat-send--stop')), { what: 'answered', timeoutMs: 60_000 });
  const before = await counterText(page);
  assert.match(before, /\//, `the counter shows used / budget: ${before}`);

  // The panel's steps, and the one that is not pressed yet with the most room.
  await page.evaluate(() => document.getElementById('chat-token-usage').click());
  const steps = await poll(() => page.evaluate(() => {
    const buttons = [...document.querySelectorAll('#chat-token-breakdown .token-breakdown__budget-step')];
    return buttons.length ? buttons.map((b) => ({ text: b.textContent.trim(), pressed: b.getAttribute('aria-pressed') === 'true' })) : null;
  }), { what: 'budget steps in the panel' });
  const target = steps.filter((s) => !s.pressed).at(-1);
  assert.ok(target, `a step to choose: ${JSON.stringify(steps)}`);
  await page.evaluate((text) => [...document.querySelectorAll('#chat-token-breakdown .token-breakdown__budget-step')]
    .find((b) => b.textContent.trim() === text).click(), target.text);

  // At once, without another request.
  const after = await poll(async () => {
    const text = await counterText(page);
    return text.endsWith(target.text) ? text : null;
  }, { what: `counter against ${target.text}`, timeoutMs: 5000, explain: () => counterText(page) });
  assert.notEqual(after, before);
  assert.equal(model.requests.filter((r) => !r.isTitleRequest).length, 1, 'no request was needed for it');
  const legend = await page.evaluate(() => document.querySelector('#chat-token-breakdown .token-breakdown__budget-legend')?.textContent || '');
  assert.ok(legend.endsWith(target.text), `the panel's meter says the same: ${legend}`);

  // A new chat and back: the chat's own step comes with it.
  await page.keyboard.press('Escape');
  const firstChatId = await poll(() => page.evaluate(() => {
    if (document.getElementById('app').classList.contains('app--no-history')) document.getElementById('btn-toggle-chat-history').click();
    return document.querySelector('.chat-history-row--current[data-chat-id]')?.dataset.chatId || null;
  }), { what: 'the chat in the history' });
  await page.evaluate(() => document.getElementById('btn-chat-new').click());
  await poll(() => page.evaluate(() => !document.getElementById('chat-messages').textContent.includes('Hi.')), { what: 'a new chat' });
  await page.evaluate((id) => document.querySelector(`.chat-history-row[data-chat-id="${id}"]`)?.click(), firstChatId);
  await poll(async () => (await counterText(page)) === after, {
    what: `counter back at "${after}"`, timeoutMs: 10_000, explain: () => counterText(page),
  });
});
