// The model a delegated task runs on, in the real app (#1477): the entry set
// in the preferences serves the sub-agent's requests, the chat's model the
// chat's, and the task's card names the model.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, prepareUserData, poll, makeTempDir, waitForFolderChat, sendChat, waitForEncryptionKey } from './helpers/app.mjs';

test('a delegated task runs on the entry set for tasks, and its card names it', { timeout: 180000 }, async (t) => {
  const model = await startFakeModel();
  const workspace = await makeTempDir('snotra-task-model-');
  const userDataDir = await makeTempDir('snotra-task-model-userdata-');
  await writeFile(path.join(workspace, 'README.md'), '# Example\n\nTASK-MODEL-LINE\n', 'utf8');
  await prepareUserData(userDataDir, { workspace, modelBaseUrl: model.baseUrl });
  // A second entry on the same server, for tasks.
  const configPath = path.join(userDataDir, 'llm-config.json');
  const config = JSON.parse(await readFile(configPath, 'utf8'));
  const chatModel = config.presets[0].model;
  config.presets.push({ ...structuredClone(config.presets[0]), id: 'tiny', model: 'tiny-task-model' });
  await writeFile(configPath, JSON.stringify(config), 'utf8');
  await writeFile(path.join(userDataDir, 'ui-preferences.json'),
    JSON.stringify({ appLocale: 'en', delegatePresetId: 'tiny' }), 'utf8');
  t.after(() => model.close());

  const snotra = await launchApp({ userDataDir });
  t.after(() => snotra.stop().catch(() => {}));
  const { page } = snotra;
  const explain = async () => [
    `model requests: ${JSON.stringify(model.describeRequests(), null, 1)}`,
    `main:\n${snotra.mainOutput()}`,
  ].join('\n');
  await waitForFolderChat(page, { explain });

  model.queueAnswer({ match: 'ASK-M', toolCalls: [{ name: 'delegate_task', arguments: { title: 'Read the readme', prompt: 'SUB-M Read README.md and quote its last line.' } }] });
  model.queueAnswer({ match: 'SUB-M', toolCalls: [{ name: 'read_file_text', arguments: { relative_path: 'README.md' } }] });
  model.queueAnswer({ match: 'SUB-M', text: 'SUB-M-RESULT The last line is TASK-MODEL-LINE.' });
  model.queueAnswer({ match: 'SUB-M-RESULT', text: 'The readme ends with TASK-MODEL-LINE.' });
  // On a fresh Windows profile the first request is held until the encryption
  // key has reached Local State (#1060); without this wait the send produces no
  // request in time and the test fails as a flake (#1561).
  await waitForEncryptionKey({ userDataDir, mainOutput: snotra.mainOutput });
  await sendChat(page, 'ASK-M', { explain, t });
  await poll(() => page.evaluate(() => document.querySelector('.chat-task')?.dataset.status === 'done'), { what: 'the finished task card', explain });

  // A request of the sub-agent has the task's prompt as its only user message.
  const userTexts = (body) => (body.messages || []).filter((message) => message.role === 'user')
    .map((message) => (typeof message.content === 'string' ? message.content : JSON.stringify(message.content)));
  const bodies = model.requests.filter((request) => !request.isTitleRequest).map((request) => request.body);
  const sub = bodies.filter((body) => userTexts(body).some((text) => text.startsWith('SUB-M Read')));
  const chat = bodies.filter((body) => userTexts(body).some((text) => text.includes('ASK-M')));
  assert.ok(sub.length >= 2, `the sub-agent made its own requests: ${JSON.stringify(bodies.map((body) => [body.model, userTexts(body)]))}`);
  assert.deepEqual([...new Set(sub.map((body) => body.model))], ['tiny-task-model']);
  assert.deepEqual([...new Set(chat.map((body) => body.model))], [chatModel]);

  const facts = await page.evaluate(() => document.querySelector('.chat-task .chat-task-facts')?.textContent ?? '');
  assert.match(facts, /^Model: tiny-task-model · /);
});
