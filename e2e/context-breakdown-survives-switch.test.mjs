// The breakdown of a chat's last request belongs to the chat (#1565). Before,
// it lived in the window's memory only: a switch to another folder and back
// opened the chat from its file, the panel under the token counter said no
// breakdown was available, and the counter fell back from `used / budget` to
// the bare prompt figure until the next request. Played through a folder
// switch, a switch to another chat and back, and a restart of the app.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, prepareUserData, poll, makeTempDir, sendChat, waitForFolderChat } from './helpers/app.mjs';

/** What the counter and its panel show right now. The panel is opened and closed again. */
async function readCounter(page) {
  const counter = await page.evaluate(() => {
    const el = document.getElementById('chat-token-usage');
    return {
      text: document.getElementById('chat-token-usage-value')?.textContent || '',
      title: el?.title || '',
    };
  });
  await page.evaluate(() => document.getElementById('chat-token-usage')?.click());
  await poll(() => page.evaluate(() =>
    !document.getElementById('chat-token-breakdown')?.classList.contains('hidden')),
  { what: 'breakdown panel open', timeoutMs: 10_000 });
  const panel = await page.evaluate(() => {
    const root = document.getElementById('chat-token-breakdown');
    return {
      empty: root.querySelector('.token-breakdown__empty')?.textContent ?? null,
      groups: root.querySelectorAll('.token-breakdown__group').length,
    };
  });
  await page.keyboard.press('Escape');
  await poll(() => page.evaluate(() =>
    document.getElementById('chat-token-breakdown')?.classList.contains('hidden')),
  { what: 'breakdown panel closed', timeoutMs: 10_000 });
  return { ...counter, ...panel };
}

// The greeting is an assistant bubble as well: the answer's text says the run is through.
const answered = (page, text, model) => poll(() => page.evaluate((expected) =>
  !document.getElementById('btn-chat-send').classList.contains('chat-send--stop')
  && document.getElementById('chat-messages').textContent.includes(expected), text),
{
  what: `"${text}" answered`,
  timeoutMs: 60_000,
  explain: async () => JSON.stringify({
    messages: await page.evaluate(() => document.getElementById('chat-messages').textContent.slice(0, 400)),
    requests: model.requests.length,
  }),
});

test('the breakdown and the budget figures survive a folder switch, a chat switch and a restart', { timeout: 180000 }, async (t) => {
  const model = await startFakeModel();
  t.after(() => model.close());
  const base = await makeTempDir('snotra-1565-');
  const userDataDir = await makeTempDir('snotra-1565-userdata-');
  const dirs = { first: path.join(base, 'first'), second: path.join(base, 'second') };
  for (const dir of Object.values(dirs)) {
    await mkdir(dir);
    await writeFile(path.join(dir, 'notes.txt'), 'nothing\n', 'utf8');
  }
  await prepareUserData(userDataDir, { workspace: dirs.first, modelBaseUrl: model.baseUrl });
  await writeFile(path.join(userDataDir, 'folder-history.json'), JSON.stringify({ paths: Object.values(dirs) }));
  await writeFile(path.join(userDataDir, 'ui-preferences.json'), JSON.stringify({ appLocale: 'en' }), 'utf8');

  let snotra = await launchApp({ userDataDir });
  t.after(() => snotra.stop().catch(() => {}));
  let { page } = snotra;
  const switchTo = (name) => page.evaluate((folderPath) => {
    document.querySelector(`#folder-history-menu [role="menuitem"][data-path="${CSS.escape(folderPath)}"]`).click();
  }, dirs[name]);

  await waitForFolderChat(page);
  model.queueAnswer({ match: 'Hello', text: 'Hi.' });
  await sendChat(page, 'Hello');
  await answered(page, 'Hi.', model);
  const before = await readCounter(page);
  assert.match(before.text, /\//, `the counter shows used / budget after the run: ${JSON.stringify(before)}`);
  assert.equal(before.empty, null, `the panel has its rows after the run: ${JSON.stringify(before)}`);
  assert.ok(before.groups > 0);

  // Another folder, then back: the chat comes from its file now.
  await switchTo('second');
  await poll(() => page.evaluate(() => document.querySelectorAll('#chat-messages .chat-msg.assistant').length === 0
    || !document.getElementById('chat-messages').textContent.includes('Hi.')), { what: 'the second folder on screen' });
  await switchTo('first');
  await poll(() => page.evaluate(() => document.getElementById('chat-messages').textContent.includes('Hi.')),
    { what: 'the first folder\'s chat back on screen' });
  const afterFolder = await poll(async () => {
    const state = await readCounter(page);
    return state.text === before.text ? state : null;
  }, { what: `counter back at "${before.text}" after the folder switch`, timeoutMs: 15_000 }).catch(async (error) => {
    throw new Error(`${error.message}: ${JSON.stringify(await readCounter(page))}`);
  });
  assert.equal(afterFolder.empty, null, 'the panel still has its rows after the folder switch');
  assert.equal(afterFolder.groups, before.groups);

  // A second chat with a turn of its own, then the first one again from the list.
  const firstChatId = await poll(() => page.evaluate(() => {
    if (document.getElementById('app').classList.contains('app--no-history')) document.getElementById('btn-toggle-chat-history').click();
    return document.querySelector('.chat-history-row--current[data-chat-id]')?.dataset.chatId || null;
  }), { what: 'the first chat in the history' });
  await page.evaluate(() => document.getElementById('btn-chat-new').click());
  await poll(() => page.evaluate(() => !document.getElementById('chat-messages').textContent.includes('Hi.')),
    { what: 'the new chat on screen' });
  model.queueAnswer({ match: 'Second', text: 'Second answer.' });
  await sendChat(page, 'Second');
  await poll(() => page.evaluate(() => document.getElementById('chat-messages').textContent.includes('Second answer.')
    && !document.getElementById('btn-chat-send').classList.contains('chat-send--stop')), { what: 'the second chat answered' });
  await page.evaluate((id) => document.querySelector(`.chat-history-row[data-chat-id="${id}"]`)?.click(), firstChatId);
  await poll(() => page.evaluate(() => document.getElementById('chat-messages').textContent.includes('Hi.')),
    { what: 'the first chat back from the list' });
  const afterChat = await readCounter(page);
  assert.equal(afterChat.text, before.text, 'the counter keeps its budget figures after a chat switch');
  assert.equal(afterChat.empty, null);

  // A restart reads it back from the chat's file.
  await snotra.stop();
  snotra = await launchApp({ userDataDir });
  ({ page } = snotra);
  await poll(() => page.evaluate(() => document.getElementById('chat-messages').textContent.includes('Hi.')),
    { what: 'the chat back after the restart' });
  const afterRestart = await poll(async () => {
    const state = await readCounter(page);
    return state.text === before.text ? state : null;
  }, { what: `counter back at "${before.text}" after the restart`, timeoutMs: 15_000 });
  assert.equal(afterRestart.empty, null, 'the panel has its rows after the restart');
});
