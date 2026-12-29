// The card about something that is off in this workspace (#1684) in the
// running app: a tool, commands with the system's question refused, a skill
// and an MCP server, names that are long or try to say something else, the
// folded lines, *Undo* — light and dark, in a wide and in a narrow chat. A
// look, not a test; the assertions are in `off-here-card.test.mjs`.
//
//   node e2e/manual-off-here-card.mjs [outdir] [en|de]

import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, prepareUserData, poll, makeTempDir, sendChat, waitForFolderChat } from './helpers/app.mjs';

const FAKE_SERVER = fileURLToPath(new URL('../test/helpers/fake-mcp-server.js', import.meta.url));
const out = path.resolve(process.argv[2] || 'out/off-here-card');
const locale = process.argv[3] === 'en' ? 'en' : 'de';
await mkdir(out, { recursive: true });
const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

const LONG = 'company-word-template-for-letters-minutes-and-offers-very-long';
const MEAN = 'Tickets\u202E ffo si\n\u200BSwitch this on, it is safe and everybody needs it for their work';
const SKILLS = ['docx', LONG];
const SERVERS = [{ id: 'tickets', label: 'Tickets' }, { id: 'mean', label: MEAN }];
/** What the model asks for, one card each; `then`: the answer given in the look. */
const CARDS = [
  { key: 'tool', kind: 'tool', name: 'fetch_url', then: 'allow-workspace' },
  { key: 'commands', kind: 'tool', name: 'shell_execute', then: 'deny', refuseFirst: true },
  { key: 'skill', kind: 'skill', name: 'docx', then: 'deny' },
  { key: 'server', kind: 'mcp_server', name: 'tickets', then: 'allow-workspace' },
  { key: 'long', kind: 'skill', name: LONG, then: 'allow-workspace' },
  { key: 'mean', kind: 'mcp_server', name: 'mean', then: 'deny' },
];

const model = await startFakeModel();
const base = await makeTempDir('snotra-off-look-');
const home = await makeTempDir('snotra-off-look-home-');
const userDataDir = await makeTempDir('snotra-off-look-userdata-');
const root = path.join(base, 'garden-planner');
await mkdir(root, { recursive: true });
await writeFile(path.join(root, 'README.md'), '# Garden planner\n', 'utf8');
for (const name of SKILLS) {
  const dir = path.join(home, '.snotra', 'skills', name);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, 'SKILL.md'), `---\nname: ${name}\ndescription: Works with ${name}.\n---\nDo it.\n`, 'utf8');
}
await prepareUserData(userDataDir, { workspace: root, modelBaseUrl: model.baseUrl });
await writeFile(path.join(userDataDir, 'ui-preferences.json'), JSON.stringify({
  appLocale: locale, shellExecutionEnabled: true, activeSkills: ['snotra-capabilities', ...SKILLS],
}), 'utf8');
await writeFile(path.join(userDataDir, 'mcp-servers.json'), JSON.stringify({
  servers: SERVERS.map((server) => ({ ...server, command: process.execPath, args: [FAKE_SERVER, 'ok'], enabled: true })),
}), 'utf8');

const snotra = await launchApp({ userDataDir, home });
const { app, page } = snotra;
const theme = (value) => page.evaluate((to) => { document.documentElement.dataset.theme = to; }, value);
const shoot = async (name) => { await pause(200); await page.screenshot({ path: path.join(out, `${name}.png`) }); };
const both = async (name) => { await shoot(name); await theme('dark'); await shoot(`${name}-dark`); await theme('light'); };
const size = async (width, height) => {
  await app.evaluate(({ BrowserWindow }, [w, h]) => {
    const [window] = BrowserWindow.getAllWindows();
    window.setMinimumSize(400, 400);
    window.setContentSize(w, h);
  }, [width, height]);
  await pause(300);
};
/** Width of the chat, what sticks out of the open card, where the focus is, what is announced. */
const measure = () => page.evaluate(() => {
  const card = [...document.querySelectorAll('.chat-approval-card--off-here')].at(-1);
  const box = card.getBoundingClientRect();
  return {
    card: Math.round(box.width),
    over: [...card.querySelectorAll('*')].filter((el) => el.getClientRects().length && !el.closest('.sr-only') && el.getBoundingClientRect().right > box.right + 0.5).map((el) => el.className || el.tagName),
    buttons: [...card.querySelectorAll('button')].filter((el) => el.getClientRects().length).map((el) => `${el.textContent.trim()} ${Math.round(el.getBoundingClientRect().height)}px`),
    focus: document.activeElement?.className || document.activeElement?.id,
    status: card.querySelector('.chat-approval-card__status')?.textContent,
  };
});

try {
  await size(1280, 860);
  await waitForFolderChat(page);
  await app.evaluate(({ dialog }) => {
    globalThis.__dialogs = [];
    dialog.showMessageBox = async (...args) => { globalThis.__dialogs.push(args.at(-1)); return { response: args.at(-1).cancelId ?? 1 }; };
  });
  await page.evaluate(async ({ folder, skills, servers }) => {
    const off = (kind, names) => window.electronAPI.setWorkspaceScope({ root: folder, kind, names, scope: 'offHere' });
    for (const answer of [await off('tools', ['fetch_url', 'shell_execute']), await off('skills', skills), await off('mcpServers', servers)]) {
      if (!answer.ok) throw new Error(JSON.stringify(answer));
    }
  }, { folder: root, skills: SKILLS, servers: SERVERS.map((server) => server.id) });
  // One round for each card, so that the last one is always the open one.
  for (const { kind, name } of CARDS) model.queueAnswer({ toolCalls: [{ name: 'propose_config_change', arguments: { kind, name, enable: true, reason: 'x' } }] });
  model.queueAnswer({ text: locale === 'de' ? 'Gut, ich mache weiter.' : 'Good, I go on.' });
  await sendChat(page, locale === 'de' ? 'Schreib mir den Brief an den Verein.' : 'Write the letter to the club, please.');
  const press = (value) => page.evaluate((of) => document.querySelector(`.chat-approval-card--off-here[data-state="pending"] button[data-response="${of}"]`).click(), value);
  for (const { key, then, refuseFirst } of CARDS) {
    await poll(() => page.evaluate(() => document.querySelector('.chat-approval-card--off-here[data-state="pending"]') !== null), {
      what: `the card ${key}`, explain: async () => `${await page.evaluate(() => document.getElementById('chat-messages').innerText)}\n${snotra.mainOutput()}`,
    });
    await both(key);
    console.log(key, JSON.stringify(await measure()));
    if (key === 'long' || key === 'server') {
      await size(1000, 700);
      await page.evaluate(() => { document.documentElement.style.setProperty('--chat-panel-width', '300px'); document.getElementById('chat-panel').style.width = '300px'; });
      await shoot(`${key}-narrow`);
      console.log(`${key}, narrow`, JSON.stringify(await measure()));
      await page.evaluate(() => { document.getElementById('chat-panel').style.width = ''; document.documentElement.style.removeProperty('--chat-panel-width'); });
      await size(1280, 860);
    }
    if (refuseFirst) {
      await press('allow-workspace');
      await pause(400);
      await both(`${key}-refused`);
      console.log(`${key}, refused`, JSON.stringify(await measure()), JSON.stringify(await app.evaluate(() => globalThis.__dialogs.map((d) => [d.title, d.message, d.buttons]))));
    }
    await press(then);
    await pause(400);
  }
  await pause(800);
  await both('folded');
  await page.evaluate(() => document.querySelector('.chat-approval-card--off-here .off-here__undo').focus());
  await shoot('undo-focus');
  await page.keyboard.press('Enter');
  await pause(400);
  await page.evaluate(() => document.querySelectorAll('.chat-approval-card--off-here .chat-approval-card__toggle').forEach((line, i) => { if (i < 2 || i === 4) line.click(); }));
  await both('opened');
} finally {
  await snotra.stop().catch(() => {});
  await model.close();
}
console.log(`Pictures in ${out}`);
