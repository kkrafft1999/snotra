// Look instead of trust (#676): starts the real app on a folder called
// `snotra-workbench` and photographs where the workspace is named — the title
// bar — and the top of the sidebar below it: the kit's line, the `⋯` menu, the
// eraser next to it, a narrow sidebar and a hidden one — light and dark. Prints
// what was measured. Not a test — a look.
//
//   node e2e/manual-workspace-header.mjs [en|de]
//
// Result: out/mockup/workspace-header-<locale>-<state>-{light,dark}.png

import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, prepareUserData, poll, makeTempDir } from './helpers/app.mjs';

const locale = process.argv[2] === 'de' ? 'de' : 'en';
const SHOTS = path.resolve('out/mockup');
const pause = (ms = 250) => new Promise((r) => setTimeout(r, ms));

const model = await startFakeModel();
const parent = await makeTempDir('snotra-workspace-header-');
const workspace = path.join(parent, 'snotra-workbench');
const userDataDir = await makeTempDir('snotra-workspace-header-userdata-');
await mkdir(SHOTS, { recursive: true });
for (const dir of ['src', 'scripts', '.github']) await mkdir(path.join(workspace, dir), { recursive: true });
for (const file of ['package.json', 'README.md', '.gitignore']) {
  await writeFile(path.join(workspace, file), '\n', 'utf8');
}

await prepareUserData(userDataDir, { workspace, modelBaseUrl: model.baseUrl });
await writeFile(path.join(userDataDir, 'ui-preferences.json'), JSON.stringify({ appLocale: locale }), 'utf8');
const snotra = await launchApp({ userDataDir });
const { app, page } = snotra;

async function shoot(state, { width = 720, height = 260 } = {}) {
  for (const theme of ['light', 'dark']) {
    await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
    await pause();
    await page.screenshot({
      path: path.join(SHOTS, `workspace-header-${locale}-${state}-${theme}.png`),
      clip: { x: 0, y: 0, width, height },
    });
  }
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
}

const measure = () => page.evaluate(() => {
  const box = (id) => document.getElementById(id)?.getBoundingClientRect();
  const text = (id) => document.getElementById(id)?.textContent;
  return {
    title: document.title,
    titlebar: text('titlebar-workspace-name'),
    // The three first lines of the columns end level.
    kitBottom: Math.round(box('kit-head').bottom),
    chatBottom: Math.round(box('chat-header')?.bottom ?? 0),
    actions: `${Math.round(box('btn-tree-actions').width)}x${Math.round(box('btn-tree-actions').height)}`,
  };
});
const log = async (label) => console.log(label.padEnd(14), JSON.stringify(await measure()));

try {
  await poll(() => page.evaluate(() => document.querySelectorAll('#tree-container .tree-item').length > 0),
    { what: 'drawn tree' });
  await pause(500);
  console.log('window title'.padEnd(14), await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getTitle()));
  await log('default');
  await shoot('default');

  await page.click('#btn-tree-actions');
  await pause();
  await shoot('actions-open', { height: 320 });
  await page.keyboard.press('Escape');

  // The eraser stands only with marks of a run; shown by hand for the look.
  await page.evaluate(() => { document.getElementById('btn-tree-clear-marks').hidden = false; });
  await pause();
  await log('with eraser');
  await shoot('eraser');

  await page.evaluate(() => { document.getElementById('sidebar').style.width = '180px'; });
  await pause(400);
  await log('narrow+eraser');
  await shoot('narrow-eraser');
  await page.evaluate(() => { document.getElementById('btn-tree-clear-marks').hidden = true; });
  await pause(400);
  await log('narrow');
  await shoot('narrow');

  await page.evaluate(() => { document.getElementById('sidebar').style.width = ''; });

  await page.click('#btn-toggle-sidebar');
  await page.mouse.move(400, 300);
  await pause(500);
  await shoot('sidebar-hidden', { height: 120 });
} finally {
  await snotra.stop().catch(() => {});
  await model.close();
}
