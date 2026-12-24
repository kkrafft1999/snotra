// Tidying up a workspace (#1686) in the running app: too few chats, nothing
// to put away, one thing, many with long names, more than eight differences,
// after *Put away*, after *Undo*, after a refused confirmation; light and
// dark, on the page and under the field alone, and in a narrow window. A
// look, not a test; the assertions are in `workspace-tidy.test.mjs`.
//
//   node e2e/manual-workspace-tidy.mjs [outdir] [en|de] [few|used|one|many]

import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, prepareUserData, poll, makeTempDir, openWorkspacePage, waitForFolderChat } from './helpers/app.mjs';
import { seedCountedChats } from './helpers/workspaces.mjs';

const out = path.resolve(process.argv[2] || 'out/workspace-tidy');
const locale = process.argv[3] === 'en' ? 'en' : 'de';
const only = process.argv[4] || null;
await mkdir(out, { recursive: true });
const model = await startFakeModel();
const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

async function put(root, file, text) {
  await mkdir(path.dirname(path.join(root, file)), { recursive: true });
  await writeFile(path.join(root, file), text, 'utf8');
}
const skill = (name) => `---\nname: ${name}\ndescription: Does ${name}.\n---\nDo it.\n`;
const HOSTS = ['fonts.example.com:443', 'a-very-long-host-name-for-the-package-registry.internal.example.com:443'];
const SKILLS = ['release-notes', 'compare-the-notice-periods-of-every-annex-with-section-nine'];
const TOOLS = ['generate_image', 'read_chats'];

/** How many counted chats, and what they had no use for. */
const STATES = {
  few: { count: 12, idle: (all) => all },
  used: { count: 24, idle: () => [] },
  one: { count: 24, idle: (all) => all.filter((key) => key.startsWith('host:fonts')) },
  many: { count: 24, idle: (all) => all, much: true },
};

async function look(name) {
  const state = STATES[name];
  const base = await makeTempDir('snotra-tidy-');
  const home = await makeTempDir('snotra-tidy-home-');
  const userDataDir = await makeTempDir('snotra-tidy-userdata-');
  const root = path.join(base, 'customer-portal');
  await put(root, 'README.md', '# Customer portal\n');
  const folders = ['templates', 'an-export-folder-with-a-name-that-does-not-want-to-end-anywhere-soon'].map((folder) => path.join(home, folder));
  for (const folder of folders) await put(folder, 'a.txt', 'a\n');
  for (const id of SKILLS) await put(home, `.agents/skills/${id}/SKILL.md`, skill(id));
  if (state.much) {
    await put(root, 'AGENTS.md', 'Metric units.\n');
    await put(root, '.agents/memory.md', Array.from({ length: 12 }, (_, i) => `- Fact ${i + 1}.`).join('\n'));
    for (let i = 1; i <= 6; i += 1) await put(root, `.agents/rules/rule-${i}.md`, `Rule ${i}.\n`);
    for (let i = 1; i <= 9; i += 1) await put(root, `.agents/skills/portal-${i}/SKILL.md`, skill(`portal-${i}`));
  }
  await prepareUserData(userDataDir, { workspace: root, modelBaseUrl: model.baseUrl });
  await writeFile(path.join(userDataDir, 'ui-preferences.json'), JSON.stringify({
    appLocale: locale, shellExecutionEnabled: true, pythonExecutionEnabled: true, activeSkills: ['snotra-capabilities'],
    disabledTools: TOOLS, activeWorkspaceSkills: { [root]: Array.from({ length: 9 }, (_, i) => `portal-${i + 1}`) },
  }), 'utf8');
  await writeFile(path.join(userDataDir, 'mcp-servers.json'), JSON.stringify({
    servers: ['tickets', 'wiki'].map((id) => ({ id, label: id === 'wiki' ? 'Wiki' : 'Ticket desk', command: process.execPath, args: ['--version'], enabled: id === 'wiki', knownTools: [`${id}_read`, `${id}_write`] })),
  }), 'utf8');
  const all = [
    'program:/usr/bin/git', 'program:/usr/bin/tar', ...HOSTS.map((host) => `host:${host}`), ...folders.map((folder) => `folder:${folder}`),
    'server:tickets', ...SKILLS.map((id) => `skill:${id}`), ...TOOLS.map((id) => `tool:${id}`),
  ];
  await seedCountedChats({ userDataDir, root, count: state.count, idle: state.idle(all), locale });
  const snotra = await launchApp({ userDataDir, home });
  const { app, page } = snotra;
  const problems = [];
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') problems.push(message.text()); });
  try {
    if (process.platform === 'darwin') await app.evaluate(({ app: electron }) => electron.hide());
    const answer = (response) => app.evaluate(({ dialog }, value) => {
      dialog.showMessageBox = async () => ({ response: value });
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [globalThis.__folder] });
    }, response);
    await answer(0);
    const shoot = (what) => page.screenshot({ path: path.join(out, `${name}-${what}.png`) });
    const theme = (value) => page.evaluate((v) => { document.documentElement.dataset.theme = v; }, value);
    const size = (width, height) => app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h), [width, height]);
    const call = async (method, ...args) => {
      const reply = await page.evaluate(([n, a]) => window.electronAPI[n](...a), [method, args]);
      if (reply?.ok === false) console.warn(name, method, JSON.stringify(reply).slice(0, 300));
      return reply;
    };
    await size(1360, 860);
    await waitForFolderChat(page);
    const overview = await poll(async () => { const o = await call('getSandboxOverview'); return o?.activeRoot ? o : null; }, { what: 'the folder open' });
    const at = overview.activeRoot;
    for (const program of ['/usr/bin/git', '/usr/bin/tar']) await call('setProgramAllowance', { program, domains: ['example.com'], writePaths: [], trustd: false, scope: 'workspace' });
    await call('addSandboxHosts', { hosts: HOSTS, scope: 'workspace' });
    for (const folder of folders) {
      await app.evaluate((_electron, value) => { globalThis.__folder = value; }, folder);
      await call('addReadFolder', { scope: 'workspace', root: at });
    }
    await call('setWorkspaceScope', { root: at, kind: 'mcpServers', names: ['tickets'], scope: 'here' });
    await call('setWorkspaceScope', { root: at, kind: 'skills', names: SKILLS, scope: 'here' });
    await call('setWorkspaceScope', { root: at, kind: 'tools', names: TOOLS, scope: 'here' });
    if (state.much) {
      await call('setWorkspaceScope', { root: at, kind: 'mcpServers', names: ['wiki'], scope: 'offHere' });
      await call('setWorkspaceScope', { root: at, kind: 'tools', names: ['web_search', 'view_image'], scope: 'offHere' });
      await call('setToolPermissionMode', 'ask-all');
      await call('setEnvironmentVariable', { scope: 'workspace', root: at, name: 'LANG', value: 'de_DE.UTF-8' });
    }
    console.log(name, JSON.stringify(await call('getUnusedInWorkspace', at)).slice(0, 200));

    const click = (key) => page.evaluate((k) => document.querySelector(`#modal-workspace [data-focus-key="${k}"]`)?.click(), key);
    const focused = () => page.evaluate(() => document.activeElement?.dataset.focusKey || document.activeElement?.className);
    const said = () => page.evaluate(() => document.querySelector('#modal-workspace .ws-find > [role="status"]').textContent);
    // Under the field alone.
    // Alone only where the sidebar is hidden (#1690).
    await page.evaluate(() => document.getElementById('btn-toggle-sidebar').click());
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('ui:find-for-workspace'));
    await poll(() => page.evaluate(() => Boolean(document.querySelector('#modal-workspace .ws-find__start'))), { what: 'the field alone' });
    await pause(400);
    await shoot('alone');
    await click('tidy:start');
    await shoot('alone-open');
    await theme('dark'); await shoot('alone-open-dark'); await theme('light');
    await size(480, 620); await shoot('alone-narrow'); await size(1360, 860);
    await page.keyboard.press('Escape');
    await page.evaluate(() => document.getElementById('btn-toggle-sidebar').click());
    await openWorkspacePage(page);
    await poll(() => page.evaluate(() => document.querySelectorAll('#modal-workspace .ws-cell').length === 11), { what: 'the kinds' });
    await pause(1000);
    await shoot('page');
    if (name !== 'many') return;
    await theme('dark'); await shoot('page-dark'); await theme('light');
    await click('tidy:start'); await shoot('page-open');
    await size(620, 760); await shoot('page-narrow'); await size(1360, 860);
    await click('tidy:start');
    await click('tidy:thing:host:fonts.example.com:443');
    await shoot('page-one-off');
    await click('tidy:put-away');
    await poll(async () => (await focused()) === 'tidy:undo', { what: 'Undo has the keyboard' });
    console.log('said:', await said());
    await shoot('put-away');
    await answer(1);
    await click('tidy:undo');
    await pause(2500);
    console.log('refused, focus:', await focused(), '| said:', await said());
    await shoot('undo-refused');
    await theme('dark'); await shoot('undo-refused-dark'); await theme('light');
    await answer(0);
    await click('tidy:undo');
    await poll(async () => (await focused()) === 'tidy:put-away', { what: 'the offer is back' });
    console.log('said:', await said());
    await shoot('undone');
    await click('tidy:keep');
    await poll(async () => (await focused()) === 'tidy:undo', { what: 'kept' });
    console.log('said:', await said());
    await shoot('kept');
  } finally {
    if (problems.length) console.warn(name, 'problems:', problems);
    await snotra.stop().catch(() => {});
  }
}

try {
  for (const name of Object.keys(STATES)) if (!only || only === name) await look(name);
  console.log(out);
} finally {
  await model.close();
}
