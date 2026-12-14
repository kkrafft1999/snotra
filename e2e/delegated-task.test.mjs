// A delegated task in the real app (#264): the model hands a job to a
// sub-agent, its card shows the steps and the answer, the chat goes on with
// the answer only — and the card's stop ends the task, not the chat.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';

import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, prepareUserData, poll, makeTempDir, waitForFolderChat, sendChat, waitForEncryptionKey } from './helpers/app.mjs';

function cards(page) {
  return page.evaluate(() => [...document.querySelectorAll('.chat-task')].map((card) => ({
    status: card.dataset.status,
    pill: card.querySelector('.chat-task-pill')?.textContent,
    title: card.querySelector('.chat-task-title')?.textContent,
    steps: [...card.querySelectorAll('.chat-task-step')].map((step) => step.textContent),
    result: card.querySelector('.chat-task-result-text')?.textContent ?? '',
    stopVisible: !card.querySelector('.chat-task-stop')?.hidden,
    underLog: card.parentElement?.previousElementSibling?.classList.contains('chat-tool-log') === true,
  })));
}

test('a delegated task shows on its card, and its stop ends only the task', { timeout: 180000 }, async (t) => {
  const model = await startFakeModel();
  const workspace = await makeTempDir('snotra-task-');
  const userDataDir = await makeTempDir('snotra-task-userdata-');
  await writeFile(path.join(workspace, 'README.md'), '# Example\n\nTASK-README-LINE\n', 'utf8');
  await prepareUserData(userDataDir, { workspace, modelBaseUrl: model.baseUrl });
  await writeFile(path.join(userDataDir, 'ui-preferences.json'), JSON.stringify({ appLocale: 'en' }), 'utf8');
  t.after(() => model.close());

  const snotra = await launchApp({ userDataDir });
  t.after(() => snotra.stop().catch(() => {}));
  const { page } = snotra;
  const explain = async () => [
    `cards: ${JSON.stringify(await cards(page).catch(() => '?'))}`,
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

  // 1. A task that runs through: one read, then its answer.
  model.queueAnswer({ match: 'ASK-1', toolCalls: [{ name: 'delegate_task', arguments: { title: 'Read the readme', prompt: 'SUB-1 Read README.md and quote its last line.' } }] });
  model.queueAnswer({ match: 'SUB-1', toolCalls: [{ name: 'read_file_text', arguments: { relative_path: 'README.md' } }] });
  model.queueAnswer({ match: 'SUB-1', text: 'SUB-RESULT The last line is TASK-README-LINE.' });
  model.queueAnswer({ match: 'SUB-RESULT', text: 'The readme ends with TASK-README-LINE.' });
  await sendChat(page, 'ASK-1', { explain, t });
  await poll(async () => (await cards(page))[0]?.status === 'done', { what: 'the finished task card', explain });

  const [done] = await cards(page);
  assert.equal(done.pill, 'Done');
  assert.equal(done.title, 'Read the readme');
  assert.equal(done.underLog, true);
  assert.equal(done.stopVisible, false);
  assert.equal(done.steps.length, 1);
  assert.match(done.steps[0], /README\.md/);
  assert.equal(done.result, 'SUB-RESULT The last line is TASK-README-LINE.');
  await poll(() => page.evaluate(() => document.querySelector('.chat-msg.assistant:last-of-type')?.textContent.includes('The readme ends with')), { what: 'the chat\'s answer', explain });

  // The sub-agent never saw the chat, and the chat never saw the file.
  const bodies = model.requests.map((request) => JSON.stringify(request.body));
  const subRequests = bodies.filter((body) => body.includes('SUB-1') && !body.includes('ASK-1'));
  assert.ok(subRequests.length >= 2, 'the sub-agent made its own requests');
  assert.ok(subRequests[1].includes('# Example'), 'the sub-agent read the file');
  const finalChat = bodies.find((body) => body.includes('SUB-RESULT The last line') && body.includes('ASK-1'));
  assert.ok(finalChat, 'the chat got the task\'s answer');
  assert.ok(!finalChat.includes('# Example'), 'the file\'s content stayed with the sub-agent');

  // 2. A task that the user stops: the sub-agent hangs in its first request.
  model.queueAnswer({ match: 'ASK-2', toolCalls: [{ name: 'delegate_task', arguments: { title: 'A slow task', prompt: 'SUB-2 Take your time.' } }] });
  model.queueAnswer({ match: 'SUB-2', text: 'still working', chunkDelayMs: 200, untilAbortedMs: 60000 });
  model.queueAnswer({ match: 'stopped this task', text: 'You stopped the task; nothing else to do.' });
  await sendChat(page, 'ASK-2', { explain, t });
  await poll(async () => (await cards(page))[1]?.status === 'running', { what: 'the running task card', explain });
  const running = (await cards(page))[1];
  assert.equal(running.pill, 'Running');
  assert.equal(running.stopVisible, true);
  // Stopped once the sub-agent asks: a stop before its first request would
  // hand the chat a body that still names SUB-2, and the answers would cross.
  await poll(() => model.requests.some((request) => {
    const body = JSON.stringify(request.body);
    return body.includes('SUB-2') && !body.includes('ASK-2');
  }), { what: 'the sub-agent\'s request', explain });
  await page.evaluate(() => document.querySelectorAll('.chat-task')[1].querySelector('.chat-task-stop').click());
  await poll(async () => (await cards(page))[1]?.status === 'stopped', { what: 'the stopped task card', explain });
  await poll(() => page.evaluate(() => document.querySelector('.chat-msg.assistant:last-of-type')?.textContent.includes('You stopped the task')), { what: 'the chat going on after the stop', explain });
  assert.equal((await cards(page))[1].pill, 'Stopped');
});
