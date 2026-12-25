// The signs of the workspaces (#1679) in the running app: title bar, header,
// switcher and workspace page with the choice of another sign, light and
// dark, with ten workspaces — one with a long name, one gone — and with a
// narrow sidebar. Pictures only; the assertions are in
// `workspace-signs.test.mjs`.
//
//   node e2e/manual-workspace-signs.mjs [outdir]

import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { removeDir } from '../test/helpers/temp-dir.js';
import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, prepareUserData, poll, makeTempDir, openWorkspacePage, WORKSPACE_LIST_BUTTON } from './helpers/app.mjs';

const out = path.resolve(process.argv[2] || 'out/workspace-signs');
const NAMES = [
  'garden-planner', 'customer-portal', 'trade-fair-booth', 'tax-return', 'framework-agreement-draft-with-all-annexes-2027',
  'bike-workshop', 'family-photos', 'recipes', 'podcast', 'old-laptop-backup',
];

await mkdir(out, { recursive: true });
const model = await startFakeModel();
const base = await makeTempDir('snotra-signs-');
const userDataDir = await makeTempDir('snotra-signs-userdata-');
const folders = NAMES.map((name) => path.join(base, name));
for (const folder of folders) {
  await mkdir(folder, { recursive: true });
  await writeFile(path.join(folder, 'README.md'), `# ${path.basename(folder)}\n`, 'utf8');
}
await prepareUserData(userDataDir, { workspace: folders[0], modelBaseUrl: model.baseUrl });
await writeFile(path.join(userDataDir, 'folder-history.json'), JSON.stringify({ paths: folders }), 'utf8');
await removeDir(folders.at(-1));

const snotra = await launchApp({ userDataDir });
const { app, page } = snotra;
try {
  // Out of the way of whoever sits at the machine; it draws all the same.
  if (process.platform === 'darwin') await app.evaluate(({ app: electron }) => electron.hide());
  const shoot = (name) => page.screenshot({ path: path.join(out, `${name}.png`) });
  const theme = (name) => page.evaluate((value) => { document.documentElement.dataset.theme = value; }, name);
  await poll(() => page.evaluate(() => Boolean(document.querySelector('#titlebar-workspace-sign .ws-sign'))), { what: 'the sign in the header' });

  for (const name of ['light', 'dark']) {
    await theme(name);
    await page.click(WORKSPACE_LIST_BUTTON);
    await poll(() => page.evaluate(() => document.querySelectorAll('#rooms-list .ws-sign').length === 10), { what: 'ten signs' });
    await shoot(`switcher-${name}`);
    await page.keyboard.press('Escape');

    await openWorkspacePage(page);
    await poll(() => page.evaluate(() => document.querySelectorAll('.ws-cell').length === 11), { what: 'the page' });
    await shoot(`page-${name}`);
    await page.click('.ws-sign-button');
    await shoot(`picker-${name}`);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
  }
  await theme('light');
  await page.evaluate(() => { document.getElementById('sidebar').style.width = '200px'; });
  await page.click(WORKSPACE_LIST_BUTTON);
  await shoot('narrow');
  await page.keyboard.press('Escape');
  await page.evaluate(() => { document.getElementById('sidebar').style.width = ''; });
  const answer = await page.evaluate((root) => window.electronAPI.activateFolder(root), folders[4]);
  if (!answer?.ok) throw new Error('the workspace with the long name did not open');
  await page.reload();
  await poll(() => page.evaluate(() => Boolean(document.querySelector('#titlebar-workspace-sign .ws-sign'))), { what: 'the sign after a reload' });
  await shoot('long-name');
  console.log(out);
} finally {
  await snotra.stop().catch(() => {});
  await model.close();
}
