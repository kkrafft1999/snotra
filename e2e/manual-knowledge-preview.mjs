// Looks at the grouped kit and at knowledge files in the preview (#1691) in
// the real app: both memories, typing, deleting, Markdown, an empty and a full
// one, a rule, a skill; dark, narrow, while a chat runs. No test — the
// pictures are for eyes.
//
//   node e2e/manual-knowledge-preview.mjs [out dir] [en|de]
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, makeTempDir, poll, prepareUserData, waitForFolderChat } from './helpers/app.mjs';
import { seedWorkspaces } from './helpers/workspaces.mjs';

const out = path.resolve(process.argv[2] || 'out/knowledge-preview');
const locale = process.argv[3] === 'en' ? 'en' : 'de';
await mkdir(out, { recursive: true });
const model = await startFakeModel();
const base = await makeTempDir('snotra-know-');
const home = await makeTempDir('snotra-know-home-');
const userDataDir = await makeTempDir('snotra-know-userdata-');
await prepareUserData(userDataDir, { workspace: null, modelBaseUrl: model.baseUrl });
const folders = await seedWorkspaces({ base, userDataDir, count: 4, locale });
const put = async (root, file, text) => {
  await mkdir(path.dirname(path.join(root, file)), { recursive: true });
  await writeFile(path.join(root, file), text, 'utf8');
};
await put(folders[0], '.agents/memory.md', '# Memory\n\n- 2026-11-28 — Bed 3 is in the shade from noon on.\n- 2026-12-03 — The soil is heavy, work in sand before sowing and give it a week to settle, or the seedlings come up in patches.\n- 2026-12-15 (remembered on its own) — No chard next to spinach.\n- Water in the evening.\n');
await put(folders[0], '.agents/rules/seed-lists.md', '---\ndescription: When you write a seed list\n---\n\n- Latin names in brackets.\n');
await put(home, '.snotra/memory.md', `# Memory\n\nWritten by hand.\n\n${Array.from({ length: 90 }, (_, i) => `- 2026-10-${String((i % 28) + 1).padStart(2, '0')} — Fact number ${i + 1}, long enough to fill the file, about something that matters everywhere.\n`).join('')}`);
await put(home, '.snotra/skills/minutes/SKILL.md', '---\nname: minutes\ndescription: Writes minutes.\n---\n\n# Minutes\n\nWrite them.\n');
await writeFile(path.join(userDataDir, 'last-folder.json'), JSON.stringify({ path: folders[0] }));

const snotra = await launchApp({ userDataDir, home });
const { app, page } = snotra;
const problems = [];
page.on('pageerror', (error) => problems.push(error.message));
page.on('console', (message) => { if (message.type() === 'error') problems.push(message.text()); });
const rest = (ms = 400) => new Promise((resolve) => { setTimeout(resolve, ms); });
const shoot = (name) => page.screenshot({ path: path.join(out, `${name}.png`) });
const theme = (name) => page.evaluate((value) => { document.documentElement.dataset.theme = value; }, name);
const both = async (name) => { await shoot(name); await theme('dark'); await shoot(`${name}-dark`); await theme('light'); };
const click = async (selector) => { await page.evaluate((s) => document.querySelector(s).click(), selector); await rest(); };
const kind = (id) => click(`.kit-kind[data-kind="${id}"] .kit-kind__open`);
const resize = async (width, height) => {
  await app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h), [width, height]);
  await rest();
};
try {
  if (process.platform === 'darwin') await app.evaluate(({ app: electron }) => electron.hide());
  await resize(1360, 860);
  await waitForFolderChat(page);
  await poll(() => page.evaluate(() => document.querySelectorAll('.kit-strip__thing').length > 0), { what: 'the strip' });
  await click('#btn-kit-toggle');
  await poll(() => page.evaluate(() => document.querySelectorAll('.kit-kind').length === 11), { what: 'the kinds' });
  await page.evaluate(() => document.querySelector('#kit-divider').focus());
  await page.keyboard.press('End');
  await kind('memory');
  await click('[data-row="memory:workspace"] .ws-row__file');
  await both('memory');
  await click('.memory-entry:nth-child(2) .memory-entry__text');
  await both('memory-typing');
  await page.keyboard.press('Escape');
  await click('.memory-entry:nth-child(1) .memory-item__forget');
  await shoot('memory-deleted');
  await click('.memory-view__add');
  await page.keyboard.type('Compost is behind the shed.');
  await shoot('memory-new');
  await page.keyboard.press('Enter');
  await rest();
  await shoot('memory-added');
  await click('.file-view-mode-switch label:nth-child(2) input');
  await both('memory-markdown');
  await click('[data-row="memory:user"] .ws-row__file');
  await shoot('memory-user');
  await page.evaluate(() => { document.querySelector('.memory-view').scrollTop = 1e6; });
  await shoot('memory-user-foot');
  await kind('rules');
  await click('[data-row="rule:workspace:seed-lists"] .ws-row__file');
  await both('rule');
  await kind('skill');
  await click('[data-row="skill:minutes"] .ws-row__file');
  await shoot('skill');
  await resize(900, 640);
  await kind('memory');
  await click('[data-row="memory:workspace"] .ws-row__file');
  await shoot('narrow');
  await click('.workspace-bar__sign:nth-of-type(3)');
  await rest(900);
  await click('[data-row="memory:workspace"] .ws-row__file');
  await shoot('memory-empty');
  if (problems.length) console.warn('problems:', problems);
  console.log(out);
} finally {
  await snotra.stop().catch(() => {});
  await model.close();
}
