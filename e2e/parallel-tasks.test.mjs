// Two delegated tasks of one answer in the real app (#1476): they run side by
// side, both ask at once, each approval card names its task by number, an
// answer goes to its own card only, and a task card leads to its card.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, prepareUserData, poll, makeTempDir, waitForFolderChat, sendChat, waitForEncryptionKey } from './helpers/app.mjs';

function state(page) {
  return page.evaluate(() => ({
    tasks: [...document.querySelectorAll('.chat-task')].map((card) => ({
      id: card.dataset.taskId,
      status: card.dataset.status,
      awaiting: card.dataset.awaiting === 'true',
      number: card.querySelector('.chat-task-number')?.textContent,
      pill: card.querySelector('.chat-task-pill')?.textContent,
      goVisible: !card.querySelector('.chat-task-to-approval')?.hidden,
    })),
    approvals: [...document.querySelectorAll('.chat-approval-card')].map((card) => ({
      requestId: card.dataset.requestId,
      taskId: card.dataset.taskId,
      state: card.dataset.state,
      tag: card.querySelector('.chat-approval-card__task')?.textContent,
    })),
  }));
}

test('two tasks ask at once: numbered cards, one answer each, and the way from a task to its card', { timeout: 180000 }, async (t) => {
  const model = await startFakeModel();
  const workspace = await makeTempDir('snotra-parallel-');
  const userDataDir = await makeTempDir('snotra-parallel-userdata-');
  await writeFile(path.join(workspace, 'a.md'), 'alpha old\n', 'utf8');
  await writeFile(path.join(workspace, 'b.md'), 'beta old\n', 'utf8');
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

  model.queueAnswer({
    match: 'ASK-P',
    toolCalls: [
      { name: 'delegate_task', arguments: { title: 'Change alpha', prompt: 'SUB-A Replace "alpha old" with "alpha new" in a.md.' } },
      { name: 'delegate_task', arguments: { title: 'Change beta', prompt: 'SUB-B Replace "beta old" with "beta new" in b.md.' } },
    ],
  });
  model.queueAnswer({ match: 'SUB-A', toolCalls: [{ name: 'edit_file', arguments: { relative_path: 'a.md', old_string: 'alpha old', new_string: 'alpha new' } }] });
  model.queueAnswer({ match: 'SUB-B', toolCalls: [{ name: 'edit_file', arguments: { relative_path: 'b.md', old_string: 'beta old', new_string: 'beta new' } }] });
  model.queueAnswer({ match: 'SUB-B', text: 'B-RESULT beta changed' });
  model.queueAnswer({ match: 'SUB-A', text: 'A-RESULT alpha changed' });
  model.queueAnswer({ match: 'B-RESULT', text: 'Both files are changed.' });
  await sendChat(page, 'ASK-P', { explain, t });

  // Both tasks run and both ask: two cards at once, one per task.
  await poll(async () => {
    const { tasks, approvals } = await state(page);
    return tasks.length === 2 && tasks.every((task) => task.awaiting)
      && approvals.filter((card) => card.state === 'pending').length === 2;
  }, { what: 'two tasks waiting on two cards', explain });
  const { tasks, approvals } = await state(page);
  assert.deepEqual(tasks.map((task) => [task.number, task.pill, task.goVisible]), [['1', 'Needs you', true], ['2', 'Needs you', true]]);
  const cardOf = (task) => approvals.find((card) => card.taskId === task.id);
  assert.equal(cardOf(tasks[0]).tag, '1Task 1: Task “Change alpha”');
  assert.equal(cardOf(tasks[1]).tag, '2Task 2: Task “Change beta”');

  // Answering task 2's card changes b.md and ends task 2; task 1 still waits.
  await page.evaluate((requestId) => {
    document.querySelector(`.chat-approval-card[data-request-id="${requestId}"] .chat-approval-card__actions button[data-response="allow-once"]`).click();
  }, cardOf(tasks[1]).requestId);
  await poll(async () => (await state(page)).tasks[1]?.status === 'done', { what: 'task 2 to finish', explain });
  assert.equal(await readFile(path.join(workspace, 'b.md'), 'utf8'), 'beta new\n');
  assert.equal(await readFile(path.join(workspace, 'a.md'), 'utf8'), 'alpha old\n', 'task 1\'s change waits for its own card');
  const middle = await state(page);
  assert.equal(middle.tasks[0].awaiting, true);
  assert.equal(middle.approvals.find((card) => card.taskId === tasks[0].id).state, 'pending');

  // "Go to approval" on task 1 puts the focus on task 1's card.
  await page.evaluate(() => document.querySelectorAll('.chat-task')[0].querySelector('.chat-task-to-approval').click());
  assert.equal(await page.evaluate(() => document.activeElement?.dataset.taskId), tasks[0].id);
  await page.evaluate((requestId) => {
    document.querySelector(`.chat-approval-card[data-request-id="${requestId}"] .chat-approval-card__actions button[data-response="allow-once"]`).click();
  }, cardOf(tasks[0]).requestId);

  await poll(() => page.evaluate(() => document.querySelector('.chat-msg.assistant:last-of-type')?.textContent.includes('Both files are changed.')),
    { what: 'the chat\'s answer after both tasks', explain });
  assert.equal(await readFile(path.join(workspace, 'a.md'), 'utf8'), 'alpha new\n');
  const end = await state(page);
  assert.deepEqual(end.tasks.map((task) => [task.status, task.awaiting, task.goVisible]), [['done', false, false], ['done', false, false]]);
  // The chat got both answers, in the order it asked.
  const last = model.requests.map((request) => JSON.stringify(request.body)).find((body) => body.includes('B-RESULT') && body.includes('ASK-P'));
  assert.ok(last.indexOf('A-RESULT') < last.indexOf('B-RESULT'), 'task 1\'s answer comes first');
});
