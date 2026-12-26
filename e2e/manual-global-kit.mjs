// Looks at the kit with its switch *This workspace | Global* (#1696) in the
// real app: every list of both levels, the switches over what is global, taking
// something out, no open folder, dark and narrow. No test — for eyes.
//
//   node e2e/manual-global-kit.mjs [out dir] [en|de]
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, makeTempDir, poll, prepareUserData, waitForEncryptionKey, waitForFolderChat } from './helpers/app.mjs';
import { seedWorkspaces } from './helpers/workspaces.mjs';

const out = path.resolve(process.argv[2] || 'out/global-kit');
const locale = process.argv[3] === 'en' ? 'en' : 'de';
await mkdir(out, { recursive: true });
const model = await startFakeModel();
const base = await makeTempDir('snotra-kit-');
const home = await makeTempDir('snotra-kit-home-');
const userDataDir = await makeTempDir('snotra-kit-userdata-');
await prepareUserData(userDataDir, { workspace: null, modelBaseUrl: model.baseUrl });
const folders = await seedWorkspaces({ base, userDataDir, count: 3, locale });
await writeFile(path.join(userDataDir, 'last-folder.json'), JSON.stringify({ path: folders[0] }));
const put = async (file, text) => { await mkdir(path.dirname(file), { recursive: true }); await writeFile(file, text); };
await put(path.join(home, '.snotra/memory.md'), '# Memory\n\n- 2026-12-01 · Antworte mir auf Deutsch.\n- 2026-12-02 · Ich mag kurze Antworten.\n');
await put(path.join(home, '.snotra/AGENTS.md'), '# AGENTS.md\n\nWer ich bin und wie ich arbeite.\n');
for (const [name, text] of [['schreibweisen', 'Wie Namen geschrieben werden'], ['keine-mails-senden', 'Mails nur als Entwurf ablegen']]) {
  await put(path.join(home, `.snotra/rules/${name}.md`), `---\ndescription: ${text}\nalways: true\n---\n\n- ${text}.\n`);
}
for (const name of ['word-dokument', 'pdf-lesen']) await put(path.join(home, `.snotra/skills/${name}/SKILL.md`), `---\nname: ${name}\ndescription: Hilft mit ${name}.\n---\n\n- Schritt eins.\n`);
await put(path.join(folders[0], 'AGENTS.md'), '# Garten\n\nBeete, Sorten und Termine.\n');
await put(path.join(folders[0], '.agents/rules/preise.md'), '---\ndescription: Preise immer in Euro\nalways: true\n---\n\n- Preise in Euro.\n');
await put(path.join(folders[0], '.agents/memory.md'), '# Memory\n\n- 2026-12-03 · Die Beete liegen im Süden.\n');

const snotra = await launchApp({ userDataDir, home });
const { app, page } = snotra;
const problems = [];
page.on('pageerror', (error) => problems.push(error.message));
page.on('console', (message) => { if (['error', 'warning'].includes(message.type())) problems.push(message.text().slice(0, 300)); });
const rest = (ms = 300) => new Promise((resolve) => { setTimeout(resolve, ms); });
const shoot = (name) => page.screenshot({ path: path.join(out, `${name}.png`) });
const click = async (selector) => { await page.evaluate((s) => { const node = document.querySelector(s); if (!node) throw new Error(`not there: ${s}`); node.click(); }, selector); await rest(); };
const level = (value) => click(`[name="kit-level"][value="${value}"]`);
const kinds = () => page.evaluate(() => [...document.querySelectorAll('.kit-kind')].map((node) => node.dataset.kind));
const said = () => page.evaluate(() => {
  const view = document.querySelector('.memory-view__page');
  const words = (node) => node.textContent.replace(/\s+/g, ' ').trim();
  return [...view.querySelectorAll('.memory-view__title, .rule-section__title, .rule-entry, .memory-entry, .memory-view__add, .memory-view__empty')]
    .map((node) => (node.matches('h2') ? `\n## ${words(node)}` : node.matches('h3') ? `  # ${words(node)}` : `    ${node.querySelector(':scope > .ds-switch') ? (node.querySelector(':scope > .ds-switch').checked ? '[x]' : '[ ]') : node.matches('button') ? '+' : '-'} ${words(node)}`)).join('\n');
});
const resize = async (width, height) => { await app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h), [width, height]); await rest(); };
try {
  if (process.platform === 'darwin') await app.evaluate(({ app: electron }) => electron.hide());
  await app.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 0 }); });
  await resize(1360, 900);
  await waitForFolderChat(page);
  await waitForEncryptionKey({ userDataDir, mainOutput: snotra.mainOutput });
  await click('#btn-kit-toggle');
  await poll(() => page.evaluate(() => document.querySelectorAll('.kit-kind').length > 5), { what: 'the kinds' });
  await rest(600);
  for (const at of ['workspace', 'user']) {
    await level(at);
    for (const kind of await kinds()) {
      await click(`.kit-kind[data-kind="${kind}"] .kit-kind__open`);
      await rest(250);
      await shoot(`${at}-${kind}`);
      console.log(await said());
    }
  }
  await level('workspace');
  await click('.kit-kind[data-kind="rules"] .kit-kind__open');
  await click('[data-focus-key="switch:global:rules"]');
  await click('.rule-entry .memory-item__forget');
  await shoot('take-out');
  console.log(await said());
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  await shoot('dark');
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
  await resize(900, 640);
  await shoot('narrow');
} finally {
  console.log(problems.length ? problems : 'no errors');
  await snotra.stop().catch(() => {});
  await model.close();
}
