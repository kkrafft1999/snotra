// Looks at *Commands* in the kit (#1691) in the real app: Python and the shell,
// each for this workspace and for every one, empty and set up; the dialogs
// opened for every workspace; dark, narrow, one switch off here. No test — the
// pictures are for eyes.
//
//   node e2e/manual-commands.mjs [out dir] [en|de]
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, makeTempDir, poll, prepareUserData, waitForFolderChat } from './helpers/app.mjs';
import { seedWorkspaces } from './helpers/workspaces.mjs';

const out = path.resolve(process.argv[2] || 'out/commands');
const locale = process.argv[3] === 'en' ? 'en' : 'de';
await mkdir(out, { recursive: true });
const model = await startFakeModel();
const base = await makeTempDir('snotra-commands-');
const home = await makeTempDir('snotra-commands-home-');
const userDataDir = await makeTempDir('snotra-commands-userdata-');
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
const click = async (selector, nth = 0) => { await page.evaluate(([s, n]) => [...document.querySelectorAll(s)].at(n).click(), [selector, nth]); await rest(); };
const resize = async (width, height) => {
  await app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h), [width, height]);
  await rest();
};
const call = (name, ...args) => page.evaluate(([n, a]) => window.electronAPI[n](...a), [name, args]);
const open = async (source) => { await click(`[data-row="commands:${source}"] .ws-row__file`); await rest(500); };
const lines = () => page.evaluate(() => [...document.querySelectorAll('[data-row^="commands:"]')].map((row) => row.textContent.replace(/\s+/g, ' ')));
const said = () => page.evaluate(() => [...document.querySelectorAll('.rule-entry')].map((row) => row.textContent));
try {
  if (process.platform === 'darwin') await app.evaluate(({ app: electron }) => electron.hide());
  await app.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 0 }); });
  await resize(1360, 900);
  await waitForFolderChat(page);
  await poll(() => page.evaluate(() => Boolean(document.querySelector('#btn-kit-toggle'))), { what: 'the kit' });
  await click('#btn-kit-toggle');
  await poll(() => page.evaluate(() => document.querySelectorAll('.kit-kind').length === 11), { what: 'the kinds' });
  await click('.kit-kind[data-kind="shell"] .kit-kind__open');
  console.log('off everywhere:', await lines());
  await open('python');
  await shoot('python-off');
  await open('shell-user');
  await both('shell-global-empty');
  await click('.rule-entry input');
  console.log('shell on everywhere:', await said());
  await open('python-user');
  await click('.rule-entry input');
  await both('python-global');
  await click('.rule-entry__link');
  await shoot('python-global-dialog');
  await click('.ws-interpreter-dialog .btn-secondary');

  const root = folders[0];
  for (const [name, value, scope] of [['CACHE_DIR', './.cache', 'workspace'], ['LANG', 'de_DE.UTF-8', 'global'], ['CACHE_DIR', '/tmp/cache', 'global']]) {
    await call('setEnvironmentVariable', { scope, root: scope === 'global' ? undefined : root, name, value });
  }
  await call('addSandboxHosts', { hosts: ['seeds.example.org'], scope: 'workspace', root });
  await call('addSandboxHosts', { hosts: ['api.example.com', 'registry.example.com'], scope: 'global' });
  await call('setProgramAllowance', { program: 'git', domains: ['github.com'], writePaths: [], trustd: false, scope: 'workspace', root });
  await call('setProgramAllowance', { program: 'curl', domains: ['example.com'], writePaths: [], trustd: false, scope: 'global' });
  await call('setWorkspaceSetting', { root, key: 'pythonInterpreterPath', value: './.venv/bin/python' });
  await open('shell');
  await both('shell-here');
  await click('.rule-section__add', -1);
  await both('host-dialog-here');
  await click('.host-dialog .btn-secondary');
  await click('.rule-section__add', 0);
  await shoot('variable-dialog');
  await click('.env-variable-dialog .btn-secondary');
  await open('shell-user');
  await both('shell-global');
  // The way back stands beside the name of the entry pointed at, and asks below it.
  await page.hover('.rule-entry:has([data-focus-key="link:global:api.example.com:0"])');
  await rest(200);
  await shoot('shell-global-hover');
  await click('[data-focus-key="link:global:api.example.com:0"]');
  await shoot('shell-global-keep-here');
  await click('.rule-entry__ask button:last-child');
  await click('.rule-section__add', -1);
  await shoot('host-dialog-global');
  await click('.host-dialog .btn-secondary');
  await open('python');
  await both('python-own-missing');
  console.log('own, missing:', await said());
  await open('shell');
  await click('.rule-entry input');
  await rest();
  await shoot('shell-off-here');
  console.log('off here:', await lines());
  await resize(900, 640);
  await shoot('narrow');
} finally {
  console.log(problems.length ? problems : 'no errors');
  await snotra.stop().catch(() => {});
  await model.close();
}
