// The list of workspaces and where each one stopped (#1680), in the real app:
// the sentence a model writes after an answer, what stands in for it, and
// forty workspaces with the keyboard alone — two columns need a layout, which
// the DOM tests do not have.

import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';

import { removeDir } from '../test/helpers/temp-dir.js';
import { RECAP_PROMPT_MARKER, startFakeModel } from './helpers/fake-model.mjs';
import {
  launchApp, layOutAt, prepareUserData, poll, makeTempDir, openWorkspaceList, sendChat, waitForEncryptionKey, waitForFolderChat, WORKSPACE_LIST_BUTTON,
} from './helpers/app.mjs';
import { seedWorkspaces } from './helpers/workspaces.mjs';

async function start(t, count, { gone = null } = {}) {
  const model = await startFakeModel();
  const base = await makeTempDir('snotra-rooms-');
  const userDataDir = await makeTempDir('snotra-rooms-userdata-');
  await prepareUserData(userDataDir, { workspace: null, modelBaseUrl: model.baseUrl });
  const folders = await seedWorkspaces({ base, userDataDir, count });
  await writeFile(path.join(userDataDir, 'last-folder.json'), JSON.stringify({ path: folders[0] }), 'utf8');
  if (gone !== null) await removeDir(folders[gone]);
  const snotra = await launchApp({ userDataDir });
  t.after(async () => {
    await snotra.stop().catch(() => {});
    await model.close();
  });
  const { page } = snotra;
  await waitForFolderChat(page);
  await waitForEncryptionKey({ userDataDir, mainOutput: snotra.mainOutput });
  return { model, page, folders, recaps: () => model.requests.filter((r) => r.isRecapRequest) };
}

/** The rows on screen: name, second line, state. */
const rows = (page) => page.evaluate(() => [...document.querySelectorAll('#rooms-list [role="option"]')].map((row) => ({
  name: row.querySelector('.room__name-text').textContent,
  line: row.querySelector('.room__line').textContent,
  state: row.querySelector('.room__state').textContent,
})));
const chosen = (page) => page.evaluate(() => document.querySelector('#rooms-list [aria-selected="true"] .room__name-text')?.textContent ?? null);
const idle = (page) => poll(() => page.evaluate(() => !document.getElementById('btn-chat-send').classList.contains('chat-send--stop')), { what: 'the turn ended' });

test('after an answer the model writes one sentence; a failure, a stop and the switch leave the last question', { timeout: 180000 }, async (t) => {
  const { model, page, recaps } = await start(t, 2);
  const firstRow = async (what, check) => poll(async () => {
    const [row] = await rows(page);
    return row && check(row) ? row : null;
  }, { what, explain: async () => `${JSON.stringify(await rows(page))}\n${model.describeRequests?.() ?? ''}` });

  // Seeded: the sentence from the chat's index entry, no request for it.
  await openWorkspaceList(page);
  await firstRow('the stored sentence', (row) => row.line === 'You planned the summer sowing for bed 3.');
  await page.keyboard.press('Escape');
  assert.equal(recaps().length, 0);

  model.setRecap('**You** asked about [the beans](https://example.org/beans).');
  model.queueAnswer({ match: 'When do the beans', text: 'After mid-May.' });
  await sendChat(page, 'When do the beans go out?', { t });
  await idle(page);
  await poll(() => recaps().length === 1 && recaps()[0].finished, { what: 'the request for the sentence' });
  const [request] = recaps();
  const sent = JSON.stringify(request.body);
  assert.ok(sent.includes(RECAP_PROMPT_MARKER) && sent.includes('When do the beans go out?') && sent.includes('After mid-May.'));
  assert.equal(sent.includes('Does the chard still fit'), false, 'this turn alone, not the one before');
  assert.equal(Boolean(request.body.tools?.length), false, 'no tools');
  await openWorkspaceList(page);
  const row = await firstRow('the new sentence', ({ line }) => line === 'You asked about the beans.');
  assert.equal(row.name, 'garden-planner');
  assert.equal(await page.evaluate(() => document.querySelectorAll('#modal-workspaces a, #modal-workspaces strong').length), 0);
  await page.keyboard.press('Escape');

  // Refused: the answer stands, nothing is shown to the user, the question stands in.
  model.setRecap({ httpError: { status: 500, message: 'out of order' } });
  model.queueAnswer({ match: 'And when do the peas', text: 'From March.' });
  await sendChat(page, 'And when do the peas go?', { t });
  await idle(page);
  await poll(() => recaps().length >= 2 && recaps().at(-1).finished, { what: 'the refused request' });
  assert.equal(await page.evaluate(() => document.getElementById('chat-messages').textContent.includes('out of order')), false);
  await openWorkspaceList(page);
  await firstRow('the last question', ({ line }) => line === '“And when do the peas go?”');
  await page.keyboard.press('Escape');
  const asked = recaps().length;

  // Stopped before an answer: no request.
  model.setRecap('You should not see this.');
  let release;
  model.queueAnswer({ match: 'Never mind', text: 'x', delayMs: 0, holdUntil: new Promise((resolve) => { release = resolve; }), toolCalls: [] });
  t.after(() => release());
  await sendChat(page, 'Never mind', { t });
  await poll(() => Boolean(model.requestFor('Never mind')), { what: 'the request to stop' });
  await page.click('#btn-chat-send');
  await idle(page);

  // Switched off: no request either, and the question again.
  assert.equal((await page.evaluate(() => window.electronAPI.setUIPrefs({ chatRecapEnabled: false })))?.ok !== false, true);
  model.queueAnswer({ match: 'And when do the leeks', text: 'In April.' });
  await sendChat(page, 'And when do the leeks go?', { t });
  await idle(page);
  await openWorkspaceList(page);
  await firstRow('the last question with the switch off', ({ line }) => line === '“And when do the leeks go?”');
  await new Promise((resolve) => setTimeout(resolve, 500));
  assert.equal(recaps().length, asked, 'none for the stopped turn, none with the switch off');
});

test('forty workspaces open at once and are used with the keyboard alone', { timeout: 120000 }, async (t) => {
  const { page, folders } = await start(t, 40, { gone: 4 });
  // Wide enough for the second column.
  await layOutAt(page, 1280, 800);
  await page.focus(WORKSPACE_LIST_BUTTON);
  const took = await page.evaluate(async (button) => {
    const from = performance.now();
    document.querySelector(button).click();
    while (document.querySelectorAll('#rooms-list [role="option"]').length < 40) {
      if (performance.now() - from > 20000) return Infinity;
      await new Promise((resolve) => { setTimeout(resolve, 5); });
    }
    return performance.now() - from;
  }, WORKSPACE_LIST_BUTTON);
  // Far above what it takes (about 30 ms on a laptop); a busy runner is no failure.
  assert.ok(took < 1500, `the list took ${Math.round(took)} ms`);
  await poll(() => page.evaluate(() => Boolean(document.querySelector('.room-preview__note'))), { what: 'whether something is missing' });

  assert.equal(await chosen(page), 'garden-planner');
  // By rows and columns: the older ones stand in two.
  for (const name of ['customer-portal', 'family-photos', 'tax-return']) {
    await page.keyboard.press('ArrowDown');
    assert.equal(await chosen(page), name);
  }
  await page.keyboard.press('ArrowRight');
  assert.equal(await chosen(page), 'old-laptop-backup');
  assert.equal((await rows(page)).find((row) => row.name === 'old-laptop-backup').state, 'Folder missing');
  await page.keyboard.press('ArrowDown');
  assert.equal(await chosen(page), 'bike-workshop', 'the one below, in the same column');
  await page.keyboard.press('ArrowLeft');
  assert.equal(await chosen(page), 'framework-agreement-draft-with-all-annexes-and-comments-2027');
  await page.keyboard.press('End');
  assert.equal(await page.evaluate(() => {
    const row = document.querySelector('#rooms-list [aria-selected="true"]').getBoundingClientRect();
    const list = document.getElementById('rooms-list').getBoundingClientRect();
    return row.top >= list.top && row.bottom <= list.bottom;
  }), true, 'the chosen one is in view');

  // Every stop of the Tab key shows its focus, and none leaves the dialog.
  const stops = [];
  for (let i = 0; i < 10; i += 1) {
    stops.push(await page.evaluate(() => {
      const node = document.activeElement;
      const holder = node.id === 'rooms-search' ? node.parentElement : node;
      const style = getComputedStyle(holder);
      return { id: node.id || node.dataset.action, inside: Boolean(node.closest('#modal-workspaces')), ring: style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) >= 2 };
    }));
    await page.keyboard.press('Tab');
  }
  assert.deepEqual(stops.filter((stop) => !stop.inside || !stop.ring), []);
  for (const id of ['rooms-search', 'rooms-open-folder', 'rooms-list', 'sign', 'enter', 'remove', 'rooms-close']) {
    assert.ok(stops.some((stop) => stop.id === id), `${id} is a stop: ${JSON.stringify(stops)}`);
  }

  // Found by what only one has, and opened with Enter.
  await page.focus('#rooms-search');
  await page.keyboard.type('ticket-desk');
  assert.deepEqual((await rows(page)).map(({ name, line }) => [name, line]), [['customer-portal', 'ticket-desk · MCP server']]);
  await page.keyboard.press('Enter');
  await poll(() => page.evaluate((name) => document.getElementById('titlebar-workspace-name').textContent === name, path.basename(folders[1])),
    { what: 'the other workspace' });
  assert.equal(await page.evaluate(() => document.activeElement?.dataset.key), 'all');
  await poll(() => page.evaluate(() => document.getElementById('chat-messages').textContent.includes('Check every link in the docs')), { what: 'its chat' });

  // Taken off the list with Delete; the folder stays.
  await openWorkspaceList(page);
  await poll(async () => (await rows(page)).length === 40, { what: 'the list again' });
  await page.focus('#rooms-list');
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowDown');
  const leaving = await chosen(page);
  await page.keyboard.press('Delete');
  await poll(async () => (await rows(page)).length === 39, { what: 'one less' });
  assert.equal((await rows(page)).some(({ name }) => name === leaving), false);
  assert.notEqual(await chosen(page), null);
});
