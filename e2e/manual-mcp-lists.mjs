// Looks at the MCP servers in the kit (#1691) in the real app: the list of
// this workspace and the global one — on, read only, off here, on here only,
// off globally, never connected, failed, long names, the tools unfolded, the
// questions; light, dark and narrow. No test — the pictures are for eyes.
//
//   node e2e/manual-mcp-lists.mjs [out dir] [en|de]
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, makeTempDir, poll, prepareUserData, waitForEncryptionKey, waitForFolderChat } from './helpers/app.mjs';

const out = path.resolve(process.argv[2] || 'out/mcp-lists');
const locale = process.argv[3] === 'en' ? 'en' : 'de';
await mkdir(out, { recursive: true });
const DESK = ['desk_get_issue', 'desk_search', 'desk_list_projects', 'desk_create_issue', 'desk_delete_issue', 'desk_run_report', 'desk_batch_get_and_update_everything_in_a_sprint'];
const base = await makeTempDir('snotra-mcp-lists-');
const root = path.join(base, 'garden-planner');
await mkdir(root, { recursive: true });
await writeFile(path.join(root, 'README.md'), '# Garden\n', 'utf8');
const userDataDir = await makeTempDir('snotra-mcp-lists-userdata-');
const model = await startFakeModel();
await prepareUserData(userDataDir, { workspace: root, modelBaseUrl: model.baseUrl });
const qualified = (names) => names.map((name) => `mcp__desk__${name}`);
await writeFile(path.join(userDataDir, 'ui-preferences.json'), JSON.stringify({
  appLocale: locale, activeSkills: [], disabledTools: qualified(['desk_delete_issue', 'desk_list_projects']),
}), 'utf8');
const server = (id, label, knownTools, extra = {}) => ({ id, label, command: process.execPath, args: ['--version'], enabled: true, knownTools, ...extra });
await writeFile(path.join(userDataDir, 'mcp-servers.json'), JSON.stringify({
  servers: [
    server('desk', 'Desk', DESK, { command: 'docker', args: ['run', '-i', '--rm', '--env-file', '/home/gardener/env/desk/.env', 'registry.example/tools/desk-mcp:latest'] }),
    server('wiki', 'Wiki', ['wiki_get_page', 'wiki_create_page']),
    server('weather', 'Weather', ['get_forecast', 'list_stations']),
    server('drawings', 'Drawings with a very long name for a server that nobody shortens', ['drawings_export']),
    server('fresh', 'Never connected', []),
    server('old', 'Old one', ['old_get_entry'], { enabled: false }),
    server('seeds', 'Seeds', ['seeds_get', 'seeds_order'], { enabled: false }),
  ],
}), 'utf8');

const snotra = await launchApp({ userDataDir, home: await makeTempDir('snotra-mcp-lists-home-') });
const { app, page } = snotra;
const problems = [];
page.on('pageerror', (error) => problems.push(error.message));
page.on('console', (message) => { if (message.type() === 'error') problems.push(message.text()); });
const rest = (ms = 350) => new Promise((resolve) => { setTimeout(resolve, ms); });
const shoot = (name) => page.screenshot({ path: path.join(out, `${name}.png`) });
const theme = (name) => page.evaluate((value) => { document.documentElement.dataset.theme = value; }, name);
const both = async (name) => { await shoot(name); await theme('dark'); await rest(200); await shoot(`${name}-dark`); await theme('light'); await rest(150); };
const click = async (selector) => { await page.evaluate((s) => document.querySelector(s).click(), selector); await rest(); };
const call = (name, ...args) => page.evaluate(([n, a]) => window.electronAPI[n](...a), [name, args]);
const resize = async (width, height) => {
  await app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h), [width, height]);
  await rest();
};
const line = (source) => `[data-focus-key="file:mcp:${source}"]`;
const said = () => page.evaluate(() => [...document.querySelectorAll('.memory-view__title, .rule-entry')].map((node) => node.innerText.replace(/\s*\n\s*/g, ' | ')));
try {
  if (process.platform === 'darwin') await app.evaluate(({ app: electron }) => electron.hide());
  await resize(1360, 1000);
  await waitForFolderChat(page);
  await waitForEncryptionKey({ userDataDir, mainOutput: snotra.mainOutput });
  const { activeRoot } = await poll(async () => { const o = await call('getSandboxOverview'); return o?.activeRoot ? o : null; }, { what: 'the folder open' });
  const scope = (kind, name, choice) => call('setWorkspaceScope', { root: activeRoot, kind, names: [name], scope: choice });
  await scope('mcpServers', 'wiki', 'readOnly');
  await scope('mcpServers', 'weather', 'offHere');
  await scope('mcpServers', 'seeds', 'here');
  await call('testMcpServer', 'drawings');
  await click('#btn-kit-toggle');
  await poll(() => page.evaluate(() => Boolean(document.querySelector('.kit-kind[data-kind="mcp"]'))), { what: 'the kinds' });
  await click('.kit-kind[data-kind="mcp"] .kit-kind__open');
  await click(line('workspace'));
  await rest(500);
  await both('here');
  console.log(await said());
  await click('[data-focus-key="reach-tools:mcp:desk"]');
  await click('[data-focus-key="reach-tools:mcp:wiki"]');
  await both('here-tools');
  await click('[data-focus-key="access:mcp:desk"]');
  await click('[data-focus-key="reach-tool:mcp__desk__desk_run_report"]');
  await shoot('here-desk-read-only');
  await click(line('user'));
  await rest(500);
  await both('global');
  console.log(await said());
  await click('[data-focus-key="reach-tools:mcp:desk"]');
  await click('[data-focus-key="tool:mcp:wiki:0"]');
  await shoot('global-tools-ask');
  await click('[data-focus-key="yes:mcp:wiki"]');
  await click('[data-focus-key="delete:mcp:old"]');
  await shoot('global-remove-ask');
  await click('[data-focus-key="name:mcp:desk"]');
  await poll(() => page.evaluate(() => document.getElementById('mcp-field-id')?.value === 'desk'), { what: 'the dialog of the server' });
  await rest(500);
  await shoot('dialog');
  console.log('dialog of:', await page.evaluate(() => [document.getElementById('mcp-field-id')?.value, document.activeElement?.id]));
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await rest();
  await resize(900, 760);
  await click(line('workspace'));
  await rest(500);
  await shoot('narrow-here');
  await click(line('user'));
  await rest(500);
  await shoot('narrow-global');
} finally {
  console.log(problems.length ? problems : 'no errors');
  await snotra.stop().catch(() => {});
  await model.close();
}
