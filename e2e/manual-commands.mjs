// Looks at *Commands* in the kit (#1691) in the real app: the list of this
// workspace and the global one, empty and set up; the dialogs opened for every
// workspace; dark, narrow, one switch off here. No test — the pictures are for
// eyes.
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
  await open('workspace');
  await shoot('here-off');
  await open('user');
  await both('global-empty');
  await click('.rule-entry input', 1);
  await click('.rule-entry input', 0);
  console.log('on everywhere:', await said());
  await shoot('global-on');
  await click('.rule-entry__link');
  await shoot('interpreter-dialog-global');
  await click('.ws-interpreter-dialog .btn-secondary');
  await open('workspace');
  await both('here-empty');

  const root = folders[0];
  for (const [name, value, scope] of [['CACHE_DIR', './.cache', 'workspace'], ['LANG', 'de_DE.UTF-8', 'global'], ['CACHE_DIR', '/tmp/cache', 'global']]) {
    await call('setEnvironmentVariable', { scope, root: scope === 'global' ? undefined : root, name, value });
  }
  await call('setEnvironmentVariable', { scope: 'global', name: 'BUILD_FLAGS', value: '--max-old-space-size=8192 --experimental-strip-types --enable-source-maps --trace-warnings --unhandled-rejections=strict' });
  await call('addSandboxHosts', { hosts: ['seeds.example.org'], scope: 'workspace', root });
  await call('addSandboxHosts', { hosts: ['api.example.com', 'registry.example.com'], scope: 'global' });
  await call('setProgramAllowance', { program: 'git', domains: ['github.com'], writePaths: [], trustd: false, scope: 'workspace', root });
  await call('setProgramAllowance', { program: 'curl', domains: ['example.com'], writePaths: [], trustd: false, scope: 'global' });
  await call('setProgramAllowance', { program: 'python3', domains: ['graph.example.com', 'login.example.com', 'login.example.org'], writePaths: [base], trustd: false, scope: 'global' });
  await call('setWorkspaceSetting', { root, key: 'pythonInterpreterPath', value: './.venv/bin/python' });
  await open('workspace');
  await both('here-own-missing');
  console.log('own, missing:', await said());
  await click('.rule-section__add', -1);
  await both('host-dialog-here');
  await click('.host-dialog .btn-secondary');
  await click('.rule-section__add', 0);
  await shoot('variable-dialog');
  await click('.env-variable-dialog .btn-secondary');
  await open('user');
  await both('global');
  // The way back is the house beside the bin, and asks below the row.
  await page.hover('.rule-entry:has([data-focus-key="tool:global:api.example.com:0"])');
  await rest(200);
  await shoot('global-hover');
  await click('[data-focus-key="tool:global:api.example.com:0"]');
  await shoot('global-keep-here');
  await click('.rule-entry__ask button:last-child');
  await click('.rule-section__add', -1);
  await shoot('host-dialog-global');
  await click('.host-dialog .btn-secondary');
  await open('workspace');
  await click('.rule-entry input', 1);
  await rest();
  await shoot('shell-off-here');
  console.log('off here:', await lines());
  await resize(900, 640);
  await shoot('narrow');
  await open('user');
  await page.evaluate(() => document.querySelector('[data-focus-key^="name:global:/"]').scrollIntoView({ block: 'start' }));
  await rest(200);
  await shoot('narrow-programs');
} finally {
  console.log(problems.length ? problems : 'no errors');
  await snotra.stop().catch(() => {});
  await model.close();
}
