// The list of workspaces (#1680) in the running app: none, five and forty of
// them, light and dark, a search with and without a hit, a long name, a folder
// that has gone, a small window, a narrow sidebar, and a room at work and one
// that waits. Pictures, and the time the list takes to open; the assertions
// are in `workspace-list.test.mjs`.
//
//   node e2e/manual-workspace-list.mjs [outdir] [en|de]

import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { removeDir } from '../test/helpers/temp-dir.js';
import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, prepareUserData, poll, makeTempDir, openWorkspaceList, waitForFolderChat, sendChat, WORKSPACE_LIST_BUTTON } from './helpers/app.mjs';
import { seedWorkspaces } from './helpers/workspaces.mjs';

const out = path.resolve(process.argv[2] || 'out/workspace-list');
const locale = process.argv[3] === 'en' ? 'en' : 'de';
await mkdir(out, { recursive: true });
const model = await startFakeModel();

async function session(count, work) {
  const base = await makeTempDir('snotra-rooms-');
  const userDataDir = await makeTempDir('snotra-rooms-userdata-');
  await prepareUserData(userDataDir, { workspace: null, modelBaseUrl: model.baseUrl });
  const folders = await seedWorkspaces({ base, userDataDir, count, locale });
  if (count > 0) await writeFile(path.join(userDataDir, 'last-folder.json'), JSON.stringify({ path: folders[0] }), 'utf8');
  if (count > 5) await removeDir(folders[4]);
  const snotra = await launchApp({ userDataDir });
  const { app, page } = snotra;
  try {
    // Out of the way of whoever sits at the machine; it draws all the same.
    if (process.platform === 'darwin') await app.evaluate(({ app: electron }) => electron.hide());
    const shoot = (name) => page.screenshot({ path: path.join(out, `${name}.png`) });
    const theme = (name) => page.evaluate((value) => { document.documentElement.dataset.theme = value; }, name);
    const size = (width, height) => app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h), [width, height]);
    await size(1360, 860);
    await work({ page, app, folders, shoot, theme, size });
  } finally {
    await snotra.stop().catch(() => {});
  }
}

const settle = (page) => poll(() => page.evaluate(() => Boolean(document.querySelector('.room-preview__note'))), { what: 'whether something is missing' });

try {
  await session(0, async ({ page, app, shoot }) => {
    // Without a workspace there is no bar to open it from; Cmd/Ctrl+J does.
    await poll(async () => {
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('ui:find-for-workspace'));
      return page.evaluate(() => !document.getElementById('rooms-empty').hidden && Boolean(document.querySelector('.rooms-empty__title')));
    }, { what: 'the empty list', intervalMs: 300 });
    await shoot('none');
  });
  await session(5, async ({ page, shoot, theme }) => {
    await waitForFolderChat(page);
    await openWorkspaceList(page);
    await settle(page);
    await shoot('five-light');
    // Another sign is chosen in the preview (#1679).
    await page.click('#rooms-preview .ws-sign-button');
    await shoot('sign-light');
    await theme('dark');
    await shoot('sign-dark');
    await page.keyboard.press('Escape');
    await shoot('five-dark');
  });
  await session(40, async ({ page, folders, shoot, theme, size }) => {
    await waitForFolderChat(page);
    const took = await page.evaluate(async (button) => {
      const from = performance.now();
      document.querySelector(button).click();
      while (document.querySelectorAll('#rooms-list [role="option"]').length < 40) await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
      return performance.now() - from;
    }, WORKSPACE_LIST_BUTTON);
    console.log(`40 workspaces on screen after ${took.toFixed(0)} ms`);
    const from = Date.now();
    await settle(page);
    console.log(`what they have of their own after another ${Date.now() - from} ms`);
    await shoot('forty-light');
    await theme('dark');
    await shoot('forty-dark');
    await theme('light');
    await page.fill('#rooms-search', 'lab');
    await shoot('search');
    await page.fill('#rooms-search', 'ticket');
    await shoot('search-own');
    await page.fill('#rooms-search', 'zzz');
    await shoot('search-none');
    await page.fill('#rooms-search', '');
    await page.focus('#rooms-list');
    for (let i = 0; i < 3; i += 1) await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowRight');
    await shoot('missing');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowDown');
    await shoot('long-name');
    await page.keyboard.press('End');
    await shoot('end');
    await size(900, 420);
    await page.keyboard.press('Home');
    await shoot('smallest-window');
    await size(1360, 860);
    await page.keyboard.press('Escape');

    // One waits for the user, one is at work.
    await sendChat(page, 'Settled?');
    model.queueAnswer({ match: 'Run it', toolCalls: [{ name: 'write_file_text', arguments: { relative_path: 'README.md', content: 'x' } }] });
    await sendChat(page, 'Run it');
    await poll(() => page.evaluate(() => Boolean(document.querySelector('.chat-approval-card'))), { what: 'the card', timeoutMs: 20000 }).catch((error) => console.warn(error.message));
    await openWorkspaceList(page);
    await shoot('waiting');
    await page.click(`#rooms-list [data-root="${folders[1]}"]`);
    await poll(() => page.evaluate((name) => document.getElementById('titlebar-workspace-name').textContent === name, path.basename(folders[1])), { what: 'the other workspace' });
    await waitForFolderChat(page);
    let release;
    model.queueAnswer({ match: 'Take your time', text: 'One two three', holdUntil: new Promise((resolve) => { release = resolve; }) });
    await sendChat(page, 'Take your time');
    await openWorkspaceList(page);
    await settle(page);
    await poll(() => page.evaluate(() => Boolean(document.querySelector('.room-sign--working'))), { what: 'a room at work' });
    await shoot('now-light');
    await theme('dark');
    await page.keyboard.press('ArrowUp');
    await shoot('now-dark');
    release();
    await page.keyboard.press('Escape');
    await theme('light');
    await page.evaluate(() => { document.getElementById('sidebar').style.width = '200px'; });
    await openWorkspaceList(page);
    await shoot('narrow-sidebar');
  });
  console.log(out);
} finally {
  await model.close();
}
