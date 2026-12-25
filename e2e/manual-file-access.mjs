// Looks at *Files* in the kit (#1691) in the real app: what this workspace may
// use, what every one may, the switch between *Read only* and *Read & write*,
// a protected place, a folder a wider one covers, the tools in words; dark,
// narrow, one tool group off here. No test — the pictures are for eyes.
//
//   node e2e/manual-file-access.mjs [out dir] [en|de]
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, makeTempDir, poll, prepareUserData, waitForFolderChat } from './helpers/app.mjs';
import { seedWorkspaces } from './helpers/workspaces.mjs';

const out = path.resolve(process.argv[2] || 'out/file-access');
const locale = process.argv[3] === 'en' ? 'en' : 'de';
await mkdir(out, { recursive: true });
const model = await startFakeModel();
const base = await makeTempDir('snotra-access-');
const home = await makeTempDir('snotra-access-home-');
const userDataDir = await makeTempDir('snotra-access-userdata-');
await prepareUserData(userDataDir, { workspace: null, modelBaseUrl: model.baseUrl });
const folders = await seedWorkspaces({ base, userDataDir, count: 3, locale });
const inHome = (...parts) => path.join(home, ...parts);
for (const dir of ['Projects/orchard/beds', '.agents/skills', 'Projects/shared-notes', 'Projects/a-folder-with-a-rather-long-name/and-another-one-below-it']) await mkdir(inHome(dir), { recursive: true });
await writeFile(inHome('Projects/orchard/plan.md'), 'x\n');
await writeFile(path.join(userDataDir, 'last-folder.json'), JSON.stringify({ path: folders[0] }));

const snotra = await launchApp({ userDataDir, home });
const { app, page } = snotra;
const problems = [];
page.on('pageerror', (error) => problems.push(error.message));
page.on('console', (message) => { if (message.type() === 'error') problems.push(message.text()); });
const rest = (ms = 400) => new Promise((resolve) => { setTimeout(resolve, ms); });
const shoot = (name) => page.screenshot({ path: path.join(out, `${name}.png`) });
const theme = (name) => page.evaluate((value) => { document.documentElement.dataset.theme = value; }, name);
const both = async (name) => { await shoot(name); await theme('dark'); await rest(200); await shoot(`${name}-dark`); await theme('light'); };
const click = async (selector) => { await page.evaluate((s) => document.querySelector(s).click(), selector); await rest(); };
const resize = async (width, height) => {
  await app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h), [width, height]);
  await rest();
};
/** The system's dialogs answered: this path picked, or the confirmation given. */
const answer = (picked, response = 0) => app.evaluate(({ dialog }, [p, r]) => {
  dialog.showOpenDialog = async () => ({ canceled: !p, filePaths: p ? [p] : [] });
  dialog.showMessageBox = async () => ({ response: r });
}, [picked, response]);
const add = async (picked, nth) => { await answer(picked); await click(`.memory-view__adds .memory-view__add:nth-child(${nth})`); };
const flip = async (name) => {
  const said = await page.evaluate((n) => {
    const row = [...document.querySelectorAll('.rule-entry')].find((node) => node.querySelector('.rule-entry__name').textContent.endsWith(n));
    row.querySelector('.rule-entry__access input').click();
    return row.textContent;
  }, name);
  await rest();
  return said;
};
const states = () => page.evaluate(() => [...document.querySelectorAll('.rule-entry')].map((row) => `${row.querySelector('.rule-entry__name').textContent}: ${row.querySelector('.rule-entry__access').textContent}`));
try {
  if (process.platform === 'darwin') await app.evaluate(({ app: electron }) => electron.hide());
  await resize(1360, 860);
  await waitForFolderChat(page);
  await poll(() => page.evaluate(() => document.querySelectorAll('.kit-strip__thing').length > 0), { what: 'the strip' });
  await click('#btn-kit-toggle');
  await poll(() => page.evaluate(() => document.querySelectorAll('.kit-kind').length === 11), { what: 'the kinds' });
  await click('.kit-kind[data-kind="files"] .kit-kind__open');
  await shoot('sidebar');
  await click('[data-row="folders:user"] .ws-row__file');
  await both('global-empty');
  await add(inHome('Projects/shared-notes'), 1);
  await flip('shared-notes');
  await shoot('global');
  // The way back: asked in the row, kept here, gone from the global list.
  await click('.rule-entry [data-focus-key^="tool:"]');
  await both('global-keep-here');
  await resize(900, 640);
  await shoot('global-keep-here-narrow');
  await resize(1360, 860);
  await click('.rule-entry__ask button');
  await shoot('global-kept-here');
  await click('[data-row="folders:workspace"] .ws-row__file');
  console.log('kept here:', await states());
  await click('.rule-entry [data-focus-key^="tool:"]');
  await click('[data-row="folders:user"] .ws-row__file');
  console.log('global again:', await states());
  await click('[data-row="folders:workspace"] .ws-row__file');
  await shoot('workspace-own-only');
  await add(inHome('Projects/orchard'), 1);
  await add(inHome('Projects/orchard/plan.md'), 2);
  await add(inHome('.agents/skills'), 1);
  await add(inHome('Projects/a-folder-with-a-rather-long-name/and-another-one-below-it'), 1);
  await both('workspace');
  await flip('orchard');
  console.log(await states());
  await both('workspace-write');
  await answer(null, 1);
  await flip('plan.md');
  console.log('refused:', (await states())[2], await page.evaluate(() => document.querySelector('.memory-view__notice').textContent));
  await flip('orchard');
  console.log('back to reading:', (await states())[1]);
  await click('.list-notes__item:nth-of-type(2) .memory-view__link');
  await both('workspace-write-off');
  await resize(900, 640);
  await shoot('narrow');
  await resize(1700, 900);
  await both('wide');
} finally {
  console.log(problems.length ? problems : 'no errors');
  await snotra.stop().catch(() => {});
  await model.close();
}
