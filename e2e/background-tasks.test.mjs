// A delegated task in the background in the real app (#1475): the chat
// answers at once and takes the next message while the task runs; the bar
// above the input shows it; once it ends, its answer comes back as a turn of
// its own, the card shows the result, and the bar goes.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';

import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, prepareUserData, poll, makeTempDir, waitForFolderChat, sendChat, waitForEncryptionKey } from './helpers/app.mjs';

function state(page) {
  return page.evaluate(() => ({
    bar: {
      hidden: document.getElementById('chat-tasks-bar')?.hidden,
      summary: document.querySelector('#chat-tasks-bar .chat-tasks-bar-summary')?.textContent ?? '',
    },
    cards: [...document.querySelectorAll('.chat-task')].map((card) => ({
      status: card.dataset.status,
      background: card.querySelector('.chat-task-background')?.textContent ?? '',
      result: card.querySelector('.chat-task-result-text')?.textContent ?? '',
    })),
    answers: [...document.querySelectorAll('#chat-messages .chat-msg.assistant')].map((li) => li.querySelector('.chat-md')?.textContent.trim() ?? ''),
    handovers: [...document.querySelectorAll('.chat-msg--task-handover')].map((li) => ({
      summary: li.querySelector('.chat-task-handover-summary')?.textContent ?? '',
      text: li.querySelector('.chat-msg-text')?.textContent ?? '',
    })),
  }));
}

test('a task in the background: the chat goes on, and its answer comes back as a turn of its own', { timeout: 180000 }, async (t) => {
  const model = await startFakeModel();
  const workspace = await makeTempDir('snotra-bg-');
  const userDataDir = await makeTempDir('snotra-bg-userdata-');
  await writeFile(path.join(workspace, 'README.md'), '# Example\n', 'utf8');
  await prepareUserData(userDataDir, { workspace, modelBaseUrl: model.baseUrl });
  await writeFile(path.join(userDataDir, 'ui-preferences.json'), JSON.stringify({ appLocale: 'en' }), 'utf8');
  t.after(() => model.close());

  const snotra = await launchApp({ userDataDir });
  t.after(() => snotra.stop().catch(() => {}));
  const { page } = snotra;
  const explain = async () => [
    `state: ${JSON.stringify(await state(page).catch(() => '?'))}`,
    `model requests: ${JSON.stringify(model.describeRequests(), null, 1)}`,
    `main:\n${snotra.mainOutput()}`,
  ].join('\n');
  await waitForFolderChat(page, { explain });
  // A task's start and its end are written into the chat, and on a fresh
  // Windows profile those writes are held until the encryption key has
  // reached Local State (#1060). The key took 11.6 s there once, which is
  // longer than the wait for the first card, and the test then saw no task
  // at all (#1452 again, in the task tests this time).
  await waitForEncryptionKey({ userDataDir, mainOutput: snotra.mainOutput });

  let release = () => {};
  const held = new Promise((resolve) => { release = resolve; });
  model.queueAnswer({
    match: 'ASK-BG',
    toolCalls: [{ name: 'delegate_task', arguments: { title: 'Survey the folder', prompt: 'SUB-BG Look through the folder and sum it up.', background: true } }],
  });
  model.queueAnswer({ match: 'runs in the background', text: 'STARTED-ANSWER I started it in the background.' });
  model.queueAnswer({ match: 'SUB-BG', holdUntil: held, text: 'BG-RESULT The folder holds a readme.' });
  model.queueAnswer({ match: 'ASK-SECOND', text: 'SECOND-ANSWER Meanwhile, here is the second answer.' });
  model.queueAnswer({ match: 'not from the user', text: 'HANDED-ANSWER The task found a readme.' });

  // 1. The turn ends while the task runs; the bar says so.
  await sendChat(page, 'ASK-BG', { explain, t });
  await poll(async () => (await state(page)).answers.some((text) => text.startsWith('STARTED-ANSWER')), { what: 'the answer that started the task', explain });
  await poll(async () => (await state(page)).bar.hidden === false, { what: 'the bar above the input', explain });
  const running = await state(page);
  assert.equal(running.bar.summary, '1 task in the background');
  assert.deepEqual(running.cards.map((card) => [card.status, card.background]), [['running', 'In the background']]);

  // 2. The chat takes another message while the task runs.
  await sendChat(page, 'ASK-SECOND', { explain, t });
  await poll(async () => (await state(page)).answers.some((text) => text.startsWith('SECOND-ANSWER')), { what: 'the second answer', explain });
  assert.equal((await state(page)).cards[0].status, 'running', 'the task is still at it');

  // 3. The task ends: its card shows the result, a turn hands it on, the bar goes.
  release();
  await poll(async () => (await state(page)).answers.some((text) => text.startsWith('HANDED-ANSWER')), { what: 'the turn after the task', explain });
  await poll(async () => (await state(page)).bar.hidden === true, { what: 'the bar to go', explain });
  const end = await state(page);
  assert.deepEqual(end.cards.map((card) => [card.status, card.result]), [['done', 'BG-RESULT The folder holds a readme.']]);
  assert.equal(end.handovers.length, 1);
  assert.equal(end.handovers[0].summary, 'Answer of the task “Survey the folder”, handed to the model');
  assert.equal(end.handovers[0].text, 'BG-RESULT The folder holds a readme.');
  // The model got the task's answer, marked as not the user's.
  const handed = model.requests.map((request) => JSON.stringify(request.body)).find((body) => body.includes('not from the user'));
  assert.ok(handed.includes('BG-RESULT The folder holds a readme.'));
  assert.ok(handed.includes('SECOND-ANSWER'), 'it goes on from the whole chat, the second turn included');
});
