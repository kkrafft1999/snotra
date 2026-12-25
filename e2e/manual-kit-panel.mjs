// Looks at the kit above the file tree (#1690) in the real app: closed, open,
// its tooltip, with a kind open, a menu, the field; dark, narrow, low, nothing of its
// own and very much. No test — the pictures are for eyes.
//
//   node e2e/manual-kit-panel.mjs [out dir] [en|de]
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, makeTempDir, poll, prepareUserData, waitForFolderChat } from './helpers/app.mjs';
import { seedWorkspaces } from './helpers/workspaces.mjs';

const out = path.resolve(process.argv[2] || 'out/kit-panel');
const locale = process.argv[3] === 'en' ? 'en' : 'de';
await mkdir(out, { recursive: true });
const model = await startFakeModel();
const base = await makeTempDir('snotra-kit-');
const userDataDir = await makeTempDir('snotra-kit-userdata-');
await prepareUserData(userDataDir, { workspace: null, modelBaseUrl: model.baseUrl });
const folders = await seedWorkspaces({ base, userDataDir, count: 5, locale });
const put = async (root, file, text) => {
  await mkdir(path.dirname(path.join(root, file)), { recursive: true });
  await writeFile(path.join(root, file), text, 'utf8');
};
for (const file of ['beds/bed-1.md', 'photos/may.txt', 'plans/summer.md', 'compost.md', 'crop-rotation.md', 'notes.md', 'seeds.csv', 'sowing.csv', 'tools.md', 'watering.md']) await put(folders[0], file, 'x\n');
// Very much of its own: more kinds than the strip has room for, and a long list.
for (let i = 1; i <= 24; i += 1) await put(folders[1], `.agents/skills/portal-check-number-${i}/SKILL.md`, `---\nname: portal-check-number-${i}\ndescription: Checks part ${i} of the portal.\n---\nCheck it.\n`);
// One that can't be read: its sign stands at the line and at the entry, not at the kind.
await put(folders[0], '.agents/skills/zebra-check/notes.md', 'No SKILL.md here.\n');
await put(folders[1], '.agents/rules/links.md', 'Check links.\n');
await put(folders[1], '.agents/memory.md', '- The portal is blue.\n');
await put(folders[1], 'AGENTS.md', 'Metric units.\n');
await writeFile(path.join(userDataDir, 'last-folder.json'), JSON.stringify({ path: folders[0] }));

const snotra = await launchApp({ userDataDir });
const { app, page } = snotra;
const problems = [];
page.on('pageerror', (error) => problems.push(error.message));
page.on('console', (message) => { if (message.type() === 'error') problems.push(message.text()); });
const rest = (ms = 350) => new Promise((resolve) => { setTimeout(resolve, ms); });
const shoot = (name, width = 700) => page.screenshot({ path: path.join(out, `${name}.png`), clip: { x: 0, y: 0, width, height: size.height } });
let size = { width: 1360, height: 860 };
const resize = async (width, height) => {
  size = { width, height };
  await app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h), [width, height]);
  await rest();
};
const theme = (name) => page.evaluate((value) => { document.documentElement.dataset.theme = value; }, name);
const click = async (selector) => { await page.evaluate((s) => document.querySelector(s).click(), selector); await rest(); };
const type = async (text) => {
  await page.evaluate((value) => {
    const input = document.querySelector('#kit-panel .ws-find__input');
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, text);
  await rest();
};
const both = async (name, width) => { await shoot(name, width); await theme('dark'); await shoot(`${name}-dark`, width); await theme('light'); };
try {
  if (process.platform === 'darwin') await app.evaluate(({ app: electron }) => electron.hide());
  await resize(1360, 860);
  await waitForFolderChat(page);
  await poll(() => page.evaluate(() => document.querySelectorAll('.kit-strip__thing').length > 0), { what: 'the strip' });
  await rest(600);
  await both('closed');
  await click('#btn-tree-actions');
  await shoot('files-menu');
  await click('#btn-tree-actions');
  await page.hover('#kit-strip [data-kind="memory"]');
  await rest();
  await both('tooltip');
  await page.mouse.move(900, 400);
  await click('#btn-kit-toggle');
  await poll(() => page.evaluate(() => document.querySelectorAll('.kit-kind').length === 11), { what: 'the kinds' });
  await both('open');
  await click('.kit-kind[data-kind="skill"] .kit-kind__open');
  await both('open-kind');
  await click('#kit-panel [data-row="skills:workspace"] .ws-row__file');
  await rest(600);
  await both('warning-followed', 1360);
  // Skills are two lines without a menu (#1691); a memory has one.
  await click('.kit-kind[data-kind="memory"] .kit-kind__open');
  await click('.kit-kind[data-kind="memory"] .ws-row__menu-btn');
  await both('open-menu');
  await page.keyboard.press('Escape');
  for (const kind of ['rules', 'agents', 'files', 'shell', 'web', 'mcp', 'image', 'chats', 'settings']) {
    await click(`.kit-kind[data-kind="${kind}"] .kit-kind__open`);
    await shoot(`kind-${kind}`, 360);
  }
  await click('#btn-kit-toggle');
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('ui:find-for-workspace'));
  await rest();
  await type(locale === 'de' ? 'internet' : 'internet');
  await both('find');
  await type('xyzzy');
  await shoot('find-none');
  await type('');
  await page.keyboard.press('Escape');
  await rest();
  await resize(900, 420);
  await shoot('low-closed');
  await click('#btn-kit-toggle');
  await shoot('low-open');
  await click('#btn-kit-toggle');
  await resize(1360, 860);
  for (const [name, at] of [['much', 2], ['none', 3]]) {
    await click(`.workspace-bar__sign:nth-of-type(${at + 1})`);
    await waitForFolderChat(page);
    await rest(900);
    await shoot(`${name}-closed`);
  }
  await click('.workspace-bar__sign:nth-of-type(3)');
  await rest(900);
  await page.evaluate(() => { document.getElementById('sidebar').style.width = '180px'; });
  await rest();
  await shoot('narrow-closed', 360);
  await click('#btn-kit-toggle');
  await click('.kit-kind[data-kind="skill"] .kit-kind__open');
  await shoot('narrow-open', 360);
  if (problems.length) console.warn('problems:', problems);
  console.log(out);
} finally {
  await snotra.stop().catch(() => {});
  await model.close();
}
