// The bar of workspace signs (#1689) in the running app: one, five and forty
// workspaces, light and dark, the bubble beside a sign, the drawer with the
// others, a folder that has gone, one opened from outside the nine, the
// smallest window, a hidden sidebar, and a workspace at work and one that
// waits. Pictures only; the assertions are in `workspace-bar.test.mjs`.
//
//   node e2e/manual-workspace-bar.mjs [outdir] [en|de]

import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { removeDir } from '../test/helpers/temp-dir.js';
import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, prepareUserData, poll, makeTempDir, waitForFolderChat, sendChat } from './helpers/app.mjs';
import { seedWorkspaces } from './helpers/workspaces.mjs';

const out = path.resolve(process.argv[2] || 'out/workspace-bar');
const locale = process.argv[3] === 'en' ? 'en' : 'de';
await mkdir(out, { recursive: true });

async function session(count, work) {
  const model = await startFakeModel();
  const base = await makeTempDir('snotra-bar-');
  const userDataDir = await makeTempDir('snotra-bar-userdata-');
  await prepareUserData(userDataDir, { workspace: null, modelBaseUrl: model.baseUrl });
  const folders = await seedWorkspaces({ base, userDataDir, count, locale });
  await writeFile(path.join(userDataDir, 'last-folder.json'), JSON.stringify({ path: folders[0] }), 'utf8');
  if (count > 1) await removeDir(folders[4]);
  const snotra = await launchApp({ userDataDir });
  const { app, page } = snotra;
  try {
    // Out of the way of whoever sits at the machine; it draws all the same.
    if (process.platform === 'darwin') await app.evaluate(({ app: electron }) => electron.hide());
    const size = (width, height) => app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h), [width, height]);
    await size(1360, 860);
    await waitForFolderChat(page);
    await poll(() => page.evaluate(() => Boolean(document.querySelector('.workspace-bar__sign[aria-current]'))), { what: 'the bar' });
    // Motion ends at once: a hidden window does not always advance it.
    const shoot = async (name) => {
      await page.evaluate(() => { for (const motion of document.getAnimations()) if (motion.effect?.getComputedTiming().endTime !== Infinity) motion.finish(); });
      await page.screenshot({ path: path.join(out, `${name}.png`) });
    };
    const theme = (name) => page.evaluate((value) => { document.documentElement.dataset.theme = value; }, name);
    const open = async (root) => {
      await poll(() => page.evaluate((name) => document.getElementById('btn-workspace').getAttribute('aria-label').includes(name), path.basename(root)), { what: 'the other workspace' });
      await waitForFolderChat(page);
    };
    await work({ page, app, folders, shoot, theme, size, model, open });
  } finally {
    await snotra.stop().catch(() => {});
    await model.close();
  }
}

const sign = (root) => `#workspace-bar-buttons [data-key=${JSON.stringify(`room ${root}`)}]`;

await Promise.all([
  session(1, async ({ shoot }) => { await shoot('one'); }),
  session(5, async ({ page, folders, shoot, theme }) => {
    await page.hover(sign(folders[4]));
    await shoot('five-missing');
    await theme('dark');
    await shoot('five-dark');
  }),
  session(40, async ({ page, app, folders, shoot, theme, size, model, open }) => {
    await page.hover(sign(folders[5]));
    await shoot('forty-long-name');
    await page.click('.workspace-bar__more');
    await shoot('drawer');
    await theme('dark');
    await shoot('drawer-dark');
    await theme('light');
    // One from the drawer: it stands below the line.
    await page.click(`#workspace-bar-drawer [data-root="${folders[20]}"]`);
    await open(folders[20]);
    await page.mouse.move(700, 400);
    await shoot('apart');
    await size(900, 420);
    await shoot('smallest');
    await page.click('.workspace-bar__more');
    await shoot('smallest-drawer');
    await page.keyboard.press('Escape');
    await size(1360, 860);

    // One waits for the user, one is at work.
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+Digit1' : 'Control+Digit1');
    await open(folders[0]);
    model.queueAnswer({ match: 'Run it', toolCalls: [{ name: 'write_file_text', arguments: { relative_path: 'README.md', content: 'x' } }] });
    await sendChat(page, 'Run it');
    await poll(() => page.evaluate(() => Boolean(document.querySelector('.chat-approval-card'))), { what: 'the card', timeoutMs: 20000 }).catch((error) => console.warn(error.message));
    await page.click(sign(folders[1]));
    await open(folders[1]);
    let release;
    model.queueAnswer({ match: 'Take your time', text: 'One two three', holdUntil: new Promise((resolve) => { release = resolve; }) });
    await sendChat(page, 'Take your time');
    await page.click(sign(folders[2]));
    await open(folders[2]);
    await poll(() => page.evaluate(() => Boolean(document.querySelector('#workspace-bar .room-ring') && document.querySelector('#workspace-bar .room-bubble'))), { what: 'one at work, one waiting' });
    await page.hover(sign(folders[0]));
    await shoot('now');
    await theme('dark');
    await shoot('now-dark');
    await theme('light');
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('ui:toggle-sidebar', {}));
    await page.mouse.move(700, 400);
    await page.focus(sign(folders[2]));
    await shoot('no-sidebar');
    release();
  }),
]);
console.log(out);
