// Looks at *Settings* in the kit (#1691) in the real app: the list of this
// workspace and the global one — as they start, with rules, without the
// sandbox, the question before a command goes, the dialog, dark and narrow. No
// test — the pictures are for eyes.
//
//   node e2e/manual-settings-lists.mjs [out dir] [en|de]
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, makeTempDir, poll, prepareUserData, waitForEncryptionKey, waitForFolderChat } from './helpers/app.mjs';
import { seedWorkspaces } from './helpers/workspaces.mjs';

const out = path.resolve(process.argv[2] || 'out/settings-lists');
const locale = process.argv[3] === 'en' ? 'en' : 'de';
await mkdir(out, { recursive: true });
const model = await startFakeModel();
const base = await makeTempDir('snotra-settings-');
const home = await makeTempDir('snotra-settings-home-');
const userDataDir = await makeTempDir('snotra-settings-userdata-');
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
const open = async (source) => {
  await click(`[name="kit-level"][value="${source}"]`);
  await click('.kit-kind[data-kind="settings"] .kit-kind__open');
  await rest(500);
};
const said = () => page.evaluate(() => [...document.querySelectorAll('.rule-entry')].map((row) => row.textContent.replace(/\s+/g, ' ')));
const wide = () => page.evaluate(() => {
  const view = document.querySelector('.memory-view');
  return [view.scrollWidth - view.clientWidth, ...[...view.querySelectorAll('.list-choice > *')].map((node) => Math.round(node.getBoundingClientRect().right - view.getBoundingClientRect().right))];
});
try {
  if (process.platform === 'darwin') await app.evaluate(({ app: electron }) => electron.hide());
  await app.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 0 }); });
  await resize(1360, 900);
  await waitForFolderChat(page);
  await waitForEncryptionKey({ userDataDir, mainOutput: snotra.mainOutput });
  await poll(() => page.evaluate(() => Boolean(document.querySelector('#btn-kit-toggle'))), { what: 'the kit' });
  await click('#btn-kit-toggle');
  await poll(() => page.evaluate(() => document.querySelectorAll('.kit-kind').length > 5), { what: 'the kinds' });
  await open('workspace');
  await both('here-start');
  console.log('here:', await said());
  for (const rule of [
    { effect: 'deny', scope: 'workspace', riskClass: 'write', pathPattern: 'docs/**' },
    { effect: 'allow', scope: 'workspace', tool: 'read_file_text', pathPattern: '' },
    { effect: 'deny', scope: 'global', riskClass: 'delete', pathPattern: '' },
  ]) {
    const answer = await call('addToolPermissionRule', rule);
    if (!answer.ok) console.log('not added:', rule, answer);
  }
  await click('[data-focus-key="switch:sandbox"]');
  await click('.default-mode input[value="auto"]');
  await rest(500);
  await both('here-set');
  console.log('set:', await said());
  await click('[data-focus-key="add:rules"]');
  await shoot('dialog');
  await page.keyboard.press('Escape');
  await rest(500);
  console.log('focus after the dialog:', await page.evaluate(() => document.activeElement?.dataset.focusKey));
  // Remembered commands come from a card only (#121): here main's answer gets some.
  await app.evaluate(({ ipcMain }, channel) => {
    const state = ipcMain._invokeHandlers.get(channel);
    ipcMain.removeHandler(channel);
    ipcMain.handle(channel, async (...args) => {
      const answer = await state(...args);
      const rule = { effect: 'allow', scope: 'workspace', root: answer.workspaceRoot, tool: 'shell_execute', riskClass: null, pathPattern: '**' };
      return { ...answer, workspaceRules: [
        { ...rule, id: 'c1', command: 'npm test', cwd: '', networkDomains: [] },
        { ...rule, id: 'c2', command: `node scripts/weather.js ${'--station=north-field-greenhouse '.repeat(9)}`, cwd: 'tools', networkDomains: ['api.example.org', 'login.example.org'] },
        ...answer.workspaceRules,
      ] };
    });
  }, 'toolPermissions:getState');
  await open('user');
  await open('workspace');
  await page.evaluate(() => document.querySelector('[data-focus-key="delete:rule:c1"]').click());
  await rest();
  await shoot('commands');
  await open('user');
  await both('global');
  console.log('global:', await said());
  await click('.rule-entry .memory-item__forget');
  await shoot('global-ask');
  // The one just removed again, so the workspace has a line about it.
  await call('addToolPermissionRule', { effect: 'deny', scope: 'global', riskClass: 'delete', pathPattern: '' });
  await resize(900, 640);
  await open('workspace');
  await shoot('narrow');
  await page.evaluate(() => document.querySelector('[data-focus-key="add:rules"]').scrollIntoView({ block: 'end' }));
  await shoot('narrow-rules');
  console.log('narrow, beyond the edge:', await wide());
} finally {
  console.log(problems.length ? problems : 'no errors');
  await snotra.stop().catch(() => {});
  await model.close();
}
