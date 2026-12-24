// The workspace page (#1681) in the running app: a new, empty workspace, one
// with a little of its own, and one with very much — skills, rules, MCP
// servers with many tools, long names — light and dark, in a narrow window,
// with something missing, every kind opened once. Then the field that finds
// everything (#1682): on the page, alone by its shortcut, with a hit switched
// on, with nothing found. A look, not a test; the assertions are in
// `workspace-dialog.test.mjs` and `workspace-search.test.mjs`.
//
//   node e2e/manual-workspace-page.mjs [outdir] [en|de] [empty|little|much]

import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, prepareUserData, poll, makeTempDir, openWorkspacePage, waitForFolderChat } from './helpers/app.mjs';

const out = path.resolve(process.argv[2] || 'out/workspace-page');
const locale = process.argv[3] === 'en' ? 'en' : 'de';
const only = process.argv[4] || null;
await mkdir(out, { recursive: true });
const model = await startFakeModel();

async function put(root, file, text) {
  await mkdir(path.dirname(path.join(root, file)), { recursive: true });
  await writeFile(path.join(root, file), text, 'utf8');
}
const skill = (name, description) => `---\nname: ${name}\ndescription: ${description}\n---\nDo it.\n`;
const server = (id, label, count) => ({
  id, label, command: process.execPath, args: ['--version'], enabled: true,
  knownTools: Array.from({ length: count }, (_, i) => `${id}_tool_${i + 1}`),
});

/** What each of the three has: files in the folder, files at home, servers, and what is set in the app. */
const ROOMS = {
  empty: { name: 'new-room', skills: [], ownSkills: [], folder: [], home: [], servers: [], async set() {} },
  little: {
    name: 'garden-planner',
    skills: ['weekly-review', 'translate'],
    ownSkills: ['planting-plan'],
    folder: [
      ['AGENTS.md', 'Metric units.\n'],
      ['.agents/memory.md', '- Bed 3 is in the shade.\n- The soil is heavy.\n'],
      ['.agents/skills/planting-plan/SKILL.md', skill('planting-plan', 'Draws a planting plan for a bed.')],
    ],
    home: [
      ['.agents/skills/weekly-review/SKILL.md', skill('weekly-review', 'Looks back on the week.')],
      ['.agents/skills/translate/SKILL.md', skill('translate', 'Translates a text.')],
      ['.agents/rules/plain-words.md', 'Write plainly.\n'],
    ],
    servers: [server('calendar', 'Calendar', 4)],
    async set({ call, root, homeDir }) {
      await call('setProgramAllowance', { program: 'git', domains: ['github.com'], writePaths: [], trustd: false, scope: 'workspace' });
      await call('setWorkspaceScope', { root, kind: 'tools', names: ['generate_image', 'view_image'], scope: 'offHere' });
      await call('setWorkspaceScope', { root, kind: 'skills', names: ['translate'], scope: 'offHere' });
      const glab = path.join(homeDir, '.local', 'bin', 'glab');
      await mkdir(path.dirname(glab), { recursive: true });
      await writeFile(glab, '#!/bin/sh\n', { mode: 0o755 });
      await call('setProgramAllowance', { program: glab, domains: ['gitlab.example.com'], writePaths: [], trustd: false, scope: 'workspace' });
      await rm(glab, { force: true });
    },
  },
  much: {
    name: 'framework-agreement-draft-with-all-annexes-and-comments-2027',
    ownSkills: ['annex-1', 'annex-2', 'annex-3', 'compare-the-notice-periods-of-every-annex'],
    skills: Array.from({ length: 24 }, (_, i) => `general-${i + 1}`),
    folder: [
      ['AGENTS.md', 'Metric units.\n'],
      ['.agents/memory.md', Array.from({ length: 24 }, (_, i) => `- Fact ${i + 1}.`).join('\n')],
      ...Array.from({ length: 9 }, (_, i) => [`.agents/skills/annex-${i + 1}/SKILL.md`, skill(`annex-${i + 1}`, `Checks annex ${i + 1} against section 9.`)]),
      ['.agents/skills/compare-the-notice-periods-of-every-annex/SKILL.md', skill('compare-the-notice-periods-of-every-annex', 'Compares the notice periods of every annex with section 9 and says which one applies when they contradict each other, with the reason in one sentence.')],
      ...Array.from({ length: 12 }, (_, i) => [`.agents/rules/clause-${i + 1}.md`, `Rule for clause ${i + 1}.\n`]),
    ],
    home: [
      ['.snotra/memory.md', Array.from({ length: 31 }, (_, i) => `- Global fact ${i + 1}.`).join('\n')],
      ...Array.from({ length: 38 }, (_, i) => [`.agents/skills/general-${i + 1}/SKILL.md`, skill(`general-${i + 1}`, `Does general thing ${i + 1}.`)]),
      ...Array.from({ length: 14 }, (_, i) => [`.agents/rules/house-${i + 1}.md`, `House rule ${i + 1}.\n`]),
    ],
    servers: [server('tickets', 'Tickets', 64), server('wiki', 'Wiki', 31), server('calendar', 'Calendar', 12), server('time', 'Time sheet', 4), server('drawings', 'Drawings with a very long name for a server', 18), { ...server('old', 'Old one', 3), enabled: false }],
    async set({ call, root }) {
      for (const program of ['git', 'curl', 'tar', 'sed']) await call('setProgramAllowance', { program, domains: ['example.com'], writePaths: [], trustd: false, scope: program === 'curl' ? 'global' : 'workspace' });
      await call('addSandboxHosts', { hosts: ['gitlab.example.com:443', 'a-very-long-host-name-for-the-registry.internal.example.com:443'], scope: 'workspace' });
      await call('setWorkspaceScope', { root, kind: 'mcpServers', names: ['wiki', 'time'], scope: 'offHere' });
      await call('setWorkspaceScope', { root, kind: 'mcpServers', names: ['old'], scope: 'here' });
      await call('setWorkspaceScope', { root, kind: 'skills', names: ['general-3', 'general-4', 'general-5', 'general-6'], scope: 'offHere' });
      await call('setWorkspaceScope', { root, kind: 'tools', names: ['web_search', 'fetch_url'], scope: 'offHere' });
      await call('setWorkspaceScope', { root, kind: 'tools', names: ['read_chats'], scope: 'here' });
      await call('setToolPermissionMode', 'ask-all');
      for (const [scope, name, value] of [['global', 'LANG', 'en_US.UTF-8'], ['workspace', 'LANG', 'de_DE.UTF-8'], ['workspace', 'CACHE_DIR', './.cache/build']]) await call('setEnvironmentVariable', { scope, root: scope === 'workspace' ? root : null, name, value });
    },
  },
};

/** What is typed into the field: a thing of its own, a wish, a kind, a slip, nothing there. */
const WORDS = locale === 'de'
  ? { kind: 'skill', wish: 'internet', name: 'kalender', slip: 'bildre', on: 'chats', command: 'befehle', none: 'rechnungsprogramm', host: 'docs.example.com' }
  : { kind: 'skill', wish: 'internet', name: 'calendar', slip: 'pictrue', on: 'chats', command: 'commands', none: 'invoicing', host: 'docs.example.com' };

async function lookFor({ page, app, shoot, theme, size }) {
  const type = async (text) => {
    await page.evaluate((value) => {
      const input = document.querySelector('.ws-find__input');
      input.value = value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }, text);
    await new Promise((resolve) => { setTimeout(resolve, 200); });
  };
  for (const name of ['wish', 'none']) { await type(WORDS[name]); await shoot(`find-page-${name}`); }
  await type('');
  await page.evaluate(() => document.getElementById('modal-workspace-close').click());
  // Alone only where the sidebar is hidden (#1690).
  await page.evaluate(() => document.getElementById('btn-toggle-sidebar').click());
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('ui:find-for-workspace'));
  await poll(() => page.evaluate(() => document.activeElement?.classList.contains('ws-find__input')), { what: 'the field' });
  await shoot('find-alone');
  for (const [name, text] of Object.entries(WORDS)) {
    await type(text);
    await shoot(`find-${name}`);
    if (name === 'wish' || name === 'none') { await theme('dark'); await shoot(`find-${name}-dark`); await theme('light'); }
  }
  await type(WORDS.on);
  await page.keyboard.press('Enter');
  await new Promise((resolve) => { setTimeout(resolve, 200); });
  await shoot('find-already');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await new Promise((resolve) => { setTimeout(resolve, 600); });
  await shoot('find-done');
  await type('');
  await shoot('find-changed');
  await theme('dark'); await shoot('find-changed-dark'); await theme('light');
  await size(480, 620);
  await type(WORDS.wish);
  await shoot('find-narrow');
  await size(1360, 860);
  await type('');
}

async function look(key) {
  const room = ROOMS[key];
  const base = await makeTempDir('snotra-page-');
  const home = await makeTempDir('snotra-page-home-');
  const userDataDir = await makeTempDir('snotra-page-userdata-');
  const root = path.join(base, room.name);
  await put(root, 'README.md', `# ${room.name}\n`);
  for (const [file, text] of room.folder) await put(root, file, text);
  for (const [file, text] of room.home) await put(home, file, text);
  await prepareUserData(userDataDir, { workspace: root, modelBaseUrl: model.baseUrl });
  await writeFile(path.join(userDataDir, 'ui-preferences.json'), JSON.stringify({ appLocale: locale, shellExecutionEnabled: true, pythonExecutionEnabled: true, activeSkills: ['snotra-capabilities', 'snotra-memory', ...room.skills], activeWorkspaceSkills: { [root]: room.ownSkills } }), 'utf8');
  await writeFile(path.join(userDataDir, 'mcp-servers.json'), JSON.stringify({ servers: room.servers }), 'utf8');
  const snotra = await launchApp({ userDataDir, home });
  const { app, page } = snotra;
  const problems = [];
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') problems.push(message.text()); });
  try {
    if (process.platform === 'darwin') await app.evaluate(({ app: electron }) => electron.hide());
    await app.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 0 }); });
    const shoot = (name) => page.screenshot({ path: path.join(out, `${key}-${name}.png`) });
    const theme = (name) => page.evaluate((value) => { document.documentElement.dataset.theme = value; }, name);
    const size = (width, height) => app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h), [width, height]);
    const call = async (name, ...args) => {
      const answer = await page.evaluate(([n, a]) => window.electronAPI[n](...a), [name, args]);
      if (answer?.ok === false) console.warn(key, name, JSON.stringify(answer).slice(0, 300));
      return answer;
    };
    await size(1360, 860);
    await waitForFolderChat(page);
    const overview = await poll(async () => { const o = await call('getSandboxOverview'); return o?.activeRoot ? o : null; }, { what: 'the folder open' });
    await room.set({ call, root: overview.activeRoot, homeDir: overview.homeDir });
    await openWorkspacePage(page);
    await poll(() => page.evaluate(() => document.querySelectorAll('#modal-workspace .ws-cell').length === 11), { what: 'the kinds' });
    await new Promise((resolve) => { setTimeout(resolve, 1200); });
    await shoot('all-light');
    await theme('dark');
    await shoot('all-dark');
    await theme('light');
    const kinds = await page.evaluate(() => [...document.querySelectorAll('.ws-cell[data-kind]')].map((cell) => cell.dataset.kind));
    console.log(key, kinds.join(' '));
    for (const kind of kinds) {
      await page.evaluate((id) => document.querySelector(`.ws-cell__open[data-kind="${id}"]`).click(), kind);
      await poll(() => page.evaluate((id) => Boolean(document.querySelector(`.ws-kind[data-kind="${id}"]`)), kind), { what: kind });
      await shoot(`kind-${kind}`);
      if (kind === 'skill') { await theme('dark'); await shoot(`kind-${kind}-dark`); await theme('light'); }
    }
    await size(620, 700);
    await shoot('narrow-kind');
    await page.evaluate(() => document.querySelector('.ws-kind__back')?.click());
    await shoot('narrow-all');
    await size(1360, 860);
    await lookFor({ page, app, shoot, theme, size });
    await page.keyboard.press('Escape');
    if (problems.length) console.warn(key, 'problems:', problems);
  } finally {
    await snotra.stop().catch(() => {});
  }
}

try {
  for (const key of Object.keys(ROOMS)) if (!only || only === key) await look(key);
  console.log(out);
} finally {
  await model.close();
}
