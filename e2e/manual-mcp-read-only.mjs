// *Off*, *Read only*, *As everywhere* for an MCP server (#1685) in the running
// app: a server with many tools connected and not, one that has never been
// connected, one with nothing that reads and one with nothing else, a
// corrected tool, long names, a narrow window, the field, the overview of all
// workspaces, and the card with its third answer — light and dark. A look, not
// a test; the assertions are in `mcp-read-only.test.mjs`.
//
//   node e2e/manual-mcp-read-only.mjs [outdir] [en|de]

import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, prepareUserData, poll, makeTempDir, openWorkspacePage, sendChat, waitForEncryptionKey, waitForFolderChat } from './helpers/app.mjs';

const out = path.resolve(process.argv[2] || 'out/mcp-read-only');
const locale = process.argv[3] === 'en' ? 'en' : 'de';
await mkdir(out, { recursive: true });
const FAKE = fileURLToPath(new URL('./helpers/many-tools-mcp-server.cjs', import.meta.url));

const THINGS = ['issue', 'comment', 'sprint', 'board', 'worklog', 'attachment', 'version', 'link'];
const DESK = [
  ...THINGS.map((thing) => `desk_get_${thing}s`), 'desk_search', 'desk_search_fields', 'desk_list_projects', 'desk_describe_board',
  ...THINGS.flatMap((thing) => [`desk_create_${thing}`, `desk_delete_${thing}`]), 'desk_transition_issue', 'desk_run_report', 'desk_batch_get_and_update_everything_in_a_sprint',
];
const base = await makeTempDir('snotra-read-only-');
const root = path.join(base, 'garden-planner');
await mkdir(root, { recursive: true });
await writeFile(path.join(root, 'README.md'), '# Garden\n', 'utf8');
const userDataDir = await makeTempDir('snotra-read-only-userdata-');
const model = await startFakeModel();
await prepareUserData(userDataDir, { workspace: root, modelBaseUrl: model.baseUrl });
await writeFile(path.join(userDataDir, 'ui-preferences.json'), JSON.stringify({ appLocale: locale, activeSkills: [] }), 'utf8');
const list = async (id, names) => {
  const file = path.join(base, `${id}.json`);
  await writeFile(file, JSON.stringify(names), 'utf8');
  return file;
};
const known = (id, label, tools, extra = {}) => ({ id, label, command: process.execPath, args: ['--version'], enabled: true, knownTools: tools, ...extra });
await writeFile(path.join(userDataDir, 'mcp-servers.json'), JSON.stringify({
  servers: [
    { id: 'desk', label: 'Desk', command: process.execPath, args: [FAKE, await list('desk', DESK)], enabled: true },
    known('wiki', 'Wiki', ['wiki_get_page', 'wiki_search', 'wiki_create_page', 'wiki_delete_page']),
    known('drawings', 'Drawings with a very long name for a server that nobody shortens', ['drawings_export', 'drawings_render']),
    known('weather', 'Weather', ['get_forecast', 'list_stations']),
    known('fresh', 'Never connected', []),
    known('old', 'Old one', ['old_get_entry', 'old_add_entry'], { enabled: false }),
  ],
}), 'utf8');

const snotra = await launchApp({ userDataDir, home: await makeTempDir('snotra-read-only-home-') });
const { app, page } = snotra;
const problems = [];
page.on('pageerror', (error) => problems.push(error.message));
page.on('console', (message) => { if (message.type() === 'error') problems.push(message.text()); });
try {
  if (process.platform === 'darwin') await app.evaluate(({ app: electron }) => electron.hide());
  const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
  const shoot = (name) => page.screenshot({ path: path.join(out, `${name}.png`) });
  const theme = (name) => page.evaluate((value) => { document.documentElement.dataset.theme = value; }, name);
  const both = async (name) => { await theme('light'); await shoot(name); await theme('dark'); await shoot(`${name}-dark`); await theme('light'); };
  const size = (width, height) => app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h), [width, height]);
  const call = (name, ...args) => page.evaluate(([n, a]) => window.electronAPI[n](...a), [name, args]);
  await size(1360, 860);
  await waitForFolderChat(page);
  await waitForEncryptionKey({ userDataDir, mainOutput: snotra.mainOutput });
  const { activeRoot } = await poll(async () => { const o = await call('getSandboxOverview'); return o?.activeRoot ? o : null; }, { what: 'the folder open' });

  // The card: a writing tool of a server that is on as everywhere.
  const text = locale === 'de' ? 'Schreib den Kommentar ins Ticket.' : 'Add the comment to the ticket.';
  model.queueAnswer({ match: text, toolCalls: [{ name: 'load_tools', arguments: { names: ['mcp__desk__desk_create_comment'] } }] });
  model.queueAnswer({ match: text, toolCalls: [{ name: 'mcp__desk__desk_create_comment', arguments: { text: 'Bed 3 is in the shade.' } }] });
  await sendChat(page, text, {});
  await poll(() => page.evaluate(() => Boolean(document.querySelector('.chat-approval-card__lasting'))), {
    what: 'the third answer', timeoutMs: 15000,
    explain: async () => `${await page.evaluate(() => document.getElementById('chat-messages').innerText.slice(-600))}\n${JSON.stringify(model.requests.map((r) => r.body.messages.filter((m) => m.role === 'tool')))} ${JSON.stringify(await call('getToolPermissionState')).slice(0, 400)}\n${snotra.mainOutput().slice(-1500)}`,
  });
  await wait(400);
  await both('card');
  model.queueAnswer({ match: text, text: 'OK.' });
  await page.evaluate(() => document.querySelector('.chat-approval-card__lasting button').click());
  await poll(() => page.evaluate(() => document.querySelector('.chat-approval-card')?.dataset.state === 'denied'), { what: 'the answer' });
  await page.evaluate(() => document.querySelector('.chat-approval-card__toggle').click());
  await wait(400);
  await both('card-done');

  for (const id of ['drawings', 'weather', 'fresh', 'wiki']) await call('setWorkspaceScope', { root: activeRoot, kind: 'mcpServers', names: [id], scope: 'readOnly' });
  await call('setWorkspaceScope', { root: activeRoot, kind: 'tools', names: ['mcp__desk__desk_run_report'], scope: 'reads' });
  await openWorkspacePage(page);
  await wait(800);
  await both('page');
  await page.evaluate(() => document.querySelector('.ws-cell__open[data-kind="mcp"]').click());
  await wait(300);
  await both('servers');
  await page.evaluate(() => document.querySelector('[data-focus-key="reach-tools:mcp:desk"]').click());
  await wait(200);
  await both('tools');
  await page.evaluate(() => document.querySelector('[data-focus-key="reach-tool:mcp__desk__desk_run_report"]').scrollIntoView({ block: 'center' }));
  await both('tools-corrected');
  await page.evaluate(() => document.querySelector('.ws-reach__name[title^="desk_batch"]').scrollIntoView({ block: 'center' }));
  await both('tools-long');
  await size(520, 700);
  await wait(200);
  await shoot('narrow-tools');
  await page.evaluate(() => document.querySelector('[data-focus-key="reach-tools:mcp:desk"]').click());
  await page.evaluate(() => document.querySelector('[data-row="mcp:desk"]').scrollIntoView({ block: 'start' }));
  await shoot('narrow');
  await size(1360, 860);
  // By keyboard: into the control, along it, and to the tools.
  await page.evaluate(() => document.querySelector('[data-focus-key="reach:mcp:wiki:read"]').focus());
  await page.keyboard.press('ArrowRight');
  await wait(700);
  console.log('focus after →', await page.evaluate(() => document.activeElement?.dataset.focusKey), await page.evaluate(() => document.activeElement?.checked));
  await shoot('focus');
  await page.keyboard.press('Tab');
  console.log('then Tab', await page.evaluate(() => document.activeElement?.dataset.focusKey));
  await shoot('focus-tools');
  await page.evaluate(() => document.getElementById('modal-workspace-close').click());
  // Alone only where the sidebar is hidden (#1690).
  await page.evaluate(() => document.getElementById('btn-toggle-sidebar').click());
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('ui:find-for-workspace'));
  await poll(() => page.evaluate(() => document.activeElement?.classList.contains('ws-find__input')), { what: 'the field' });
  await page.keyboard.type(locale === 'de' ? 'desk nur lesen' : 'desk read only');
  await wait(300);
  await both('find');
  if (problems.length) console.warn('problems:', problems);
  console.log(out);
} finally {
  await snotra.stop().catch(() => {});
  await model.close();
}
