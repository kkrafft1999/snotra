// Looks at *Web* in the kit (#1691) in the real app: the one list the kind
// opens, with the search provider of this workspace — no key, one key, both,
// chosen here, off here; dark, narrow, and the row in the complete view. No
// test — the pictures are for eyes.
//
//   node e2e/manual-web.mjs [out dir] [en|de]
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, makeTempDir, poll, prepareUserData, waitForEncryptionKey, waitForFolderChat } from './helpers/app.mjs';
import { seedWorkspaces } from './helpers/workspaces.mjs';

const out = path.resolve(process.argv[2] || 'out/web');
const locale = process.argv[3] === 'en' ? 'en' : 'de';
await mkdir(out, { recursive: true });
const model = await startFakeModel();
const base = await makeTempDir('snotra-web-');
const home = await makeTempDir('snotra-web-home-');
const userDataDir = await makeTempDir('snotra-web-userdata-');
await prepareUserData(userDataDir, { workspace: null, modelBaseUrl: model.baseUrl });
const folders = await seedWorkspaces({ base, userDataDir, count: 3, locale });
await writeFile(path.join(userDataDir, 'last-folder.json'), JSON.stringify({ path: folders[0] }));

const snotra = await launchApp({ userDataDir, home });
const { app, page } = snotra;
const problems = [];
page.on('pageerror', (error) => problems.push(error.message));
page.on('console', (message) => { if (message.type() === 'error') problems.push(message.text()); });
const rest = (ms = 350) => new Promise((resolve) => { setTimeout(resolve, ms); });
const shoot = (name) => page.screenshot({ path: path.join(out, `${name}.png`) });
const theme = (name) => page.evaluate((value) => { document.documentElement.dataset.theme = value; }, name);
const both = async (name) => { await shoot(name); await theme('dark'); await rest(200); await shoot(`${name}-dark`); await theme('light'); };
const click = async (selector) => { await page.evaluate((s) => document.querySelector(s).click(), selector); await rest(); };
const resize = async (width, height) => {
  await app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h), [width, height]);
  await rest();
};
const call = (name, ...args) => page.evaluate(([n, a]) => window.electronAPI[n](...a), [name, args]);
const said = () => page.evaluate(() => [
  document.querySelector('.kit-kind[data-kind="web"]').textContent.trim(),
  ...[...document.querySelectorAll('.web-provider input')].map((node) => `${node.value}${node.checked ? ' ✓' : ''}${node.disabled ? ' (disabled)' : ''}`),
  document.querySelector('.web-provider .list-choice__about')?.textContent,
]);
try {
  if (process.platform === 'darwin') await app.evaluate(({ app: electron }) => electron.hide());
  await resize(1360, 900);
  await waitForFolderChat(page);
  await waitForEncryptionKey({ userDataDir, mainOutput: snotra.mainOutput });
  await poll(() => page.evaluate(() => Boolean(document.querySelector('#btn-kit-toggle'))), { what: 'the kit' });
  await click('#btn-kit-toggle');
  await poll(() => page.evaluate(() => document.querySelectorAll('.kit-kind').length === 11), { what: 'the kinds' });
  await click('.kit-kind[data-kind="web"] .kit-kind__open');
  await rest(500);
  await shoot('no-key');
  console.log('no key:', await said());
  // The open list follows what the settings change.
  const stored = await call('setWebSearchApiKey', 'tvly-example', 'tavily');
  if (!stored.ok) console.log('no key can be stored here:', stored);
  await rest(500);
  await shoot('one-key');
  console.log('one key:', await said());
  await call('setWebSearchApiKey', 'pplx-example', 'perplexity');
  await rest(500);
  await both('both-keys');
  await page.locator('.web-provider input[value="perplexity"]').focus();
  await click('.web-provider input[value="perplexity"]');
  await rest(500);
  console.log('chosen here:', await said());
  await both('chosen-here');
  await click('.rule-entry .ds-switch');
  await rest(500);
  await shoot('search-off-here');
  console.log('search off here:', await said());
  await click('.rule-entry .ds-switch');
  await click('.workspace-bar__sign:nth-of-type(3)');
  await waitForFolderChat(page);
  await rest(900);
  await click('.kit-kind[data-kind="web"] .kit-kind__open');
  await rest(500);
  console.log('another workspace:', await said());
  await click('.workspace-bar__sign:nth-of-type(2)');
  await waitForFolderChat(page);
  await rest(900);
  await resize(900, 640);
  await click('.kit-kind[data-kind="web"] .kit-kind__open');
  await rest(500);
  await shoot('narrow');
} finally {
  console.log(problems.length ? problems : 'no errors');
  await snotra.stop().catch(() => {});
  await model.close();
}
