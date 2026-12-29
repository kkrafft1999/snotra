// The middle column of a folder without a README (#1692), in the real app: no
// start screen for a window without a folder, but one button. It opens a chat
// that looks through the folder, or asks first when there is nothing in it, and
// the README takes the column as soon as it is there.
//
// The app speaks the language of the machine, so both are accepted here.
//
// With SNOTRA_SHOTS=<prefix> it leaves pictures in out/mockup/.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, prepareUserData, poll, makeTempDir, switchWorkspace, waitForEncryptionKey, waitForFolderChat } from './helpers/app.mjs';

const start = (page) => page.evaluate(() => {
  const shown = (id) => Boolean(document.getElementById(id)?.getClientRects().length);
  return {
    root: document.getElementById('titlebar-workspace-name')?.textContent ?? null,
    open: !document.getElementById('app').classList.contains('app--no-preview'),
    noFolder: shown('welcome-no-folder'),
    folder: shown('welcome-folder'),
    text: document.getElementById('welcome-folder-text').textContent,
    button: document.getElementById('welcome-readme-label').textContent,
    file: shown('file-preview') ? document.getElementById('preview-filename').textContent : null,
    questions: [...document.querySelectorAll('#chat-messages .chat-msg.user')].map((m) => m.textContent),
    running: document.getElementById('btn-chat-send').classList.contains('chat-send--stop'),
  };
});

async function shoot(page, name) {
  const prefix = process.env.SNOTRA_SHOTS;
  if (!prefix) return;
  await mkdir('out/mockup', { recursive: true });
  for (const theme of ['light', 'dark']) {
    await page.evaluate((th) => {
      if (th === 'dark') document.documentElement.dataset.theme = 'dark';
      else delete document.documentElement.dataset.theme;
    }, theme);
    await new Promise((r) => setTimeout(r, 250));
    await page.screenshot({ path: `out/mockup/${prefix}-${name}-${theme}.png` });
  }
  await page.evaluate(() => { delete document.documentElement.dataset.theme; });
}

test('a folder without a README offers to create one', { timeout: 180000 }, async (t) => {
  const model = await startFakeModel();
  const base = await makeTempDir('snotra-start-');
  const userDataDir = await makeTempDir('snotra-start-userdata-');
  const dirs = { full: path.join(base, 'full'), bare: path.join(base, 'bare') };
  await mkdir(path.join(dirs.full, 'src'), { recursive: true });
  await writeFile(path.join(dirs.full, 'src', 'main.js'), '\n');
  await mkdir(dirs.bare);
  await prepareUserData(userDataDir, { workspace: dirs.full, modelBaseUrl: model.baseUrl });
  await writeFile(path.join(userDataDir, 'folder-history.json'), JSON.stringify({ paths: Object.values(dirs) }));

  const snotra = await launchApp({ userDataDir });
  t.after(async () => {
    await snotra.stop().catch(() => {});
    await model.close();
  });
  const { page } = snotra;
  const waitFor = (what, check) => poll(async () => {
    const state = await start(page);
    return check(state) ? state : null;
  }, { what, explain: () => start(page).then(JSON.stringify) });

  await waitForFolderChat(page);
  await waitForEncryptionKey({ userDataDir, mainOutput: snotra.mainOutput });
  // The switch is what brings the column up in a folder without a README.
  if (!(await start(page)).open) await page.click('#btn-toggle-content-pane');
  let state = await waitFor('the start screen of a folder with files', (s) => s.open && s.folder);
  assert.equal(state.noFolder, false, 'nothing for a window without a folder');
  assert.match(state.text, /full/);
  await shoot(page, 'files');

  model.queueAnswer({ match: 'README.md', text: 'I had a look around.' });
  await page.click('#welcome-readme');
  state = await waitFor('the chat that looks through the folder', (s) => s.questions.length === 1 && !s.running);
  assert.match(state.questions[0], /look through the folder structure|Sieh dir zuerst die Ordnerstruktur/);

  // The README the chat writes takes the column.
  await writeFile(path.join(dirs.full, 'README.md'), '# Full\n\nWhat it is about.\n');
  await waitFor('the new README in the column', (s) => s.file === 'README.md');

  await switchWorkspace(page, dirs.bare);
  state = await waitFor('the start screen of an empty folder', (s) => s.root === 'bare' && s.folder);
  assert.match(state.text, /still empty|noch leer/);
  await shoot(page, 'empty');

  model.queueAnswer({ match: 'README.md', text: 'What is this project going to be about?' });
  await page.click('#welcome-readme');
  state = await waitFor('the chat that asks first', (s) => s.questions.length === 1 && !s.running);
  assert.match(state.questions[0], /First ask me|Frag mich zuerst/);
  await shoot(page, 'asks');

  // Asked for once more, it is a chat of its own: this one has begun.
  model.queueAnswer({ match: 'README.md', text: 'What is it going to be about?' });
  const before = await page.evaluate(() => document.querySelector('#chat-messages .chat-msg.assistant:last-child')?.textContent);
  await page.click('#welcome-readme');
  await poll(async () => {
    const last = await page.evaluate(() => document.querySelector('#chat-messages .chat-msg.assistant:last-child')?.textContent);
    return last && last !== before && last.includes('What is it going') ? last : null;
  }, { what: 'the answer in the second chat' });
  assert.equal((await start(page)).questions.length, 1, 'a new chat, not a second question in the old one');
});
