// Look instead of trust (#1495): the cards for a rule changed or removed from
// the chat, and for a file-tool write under ~/.snotra, in the real app.
// Not a test — a look.
//
//   node e2e/manual-rule-change-card.mjs [de]
//
//   out/mockup/rule-change-card-<locale>-<state>-<theme>.png

import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, prepareUserData, poll, makeTempDir, sendChat } from './helpers/app.mjs';

const locale = process.argv[2] === 'de' ? 'de' : 'en';
const SHOTS = path.resolve('out/mockup');

const model = await startFakeModel();
const workspace = await makeTempDir('snotra-rule-change-');
const home = await makeTempDir('snotra-rule-change-home-');
const userDataDir = await makeTempDir('snotra-rule-change-userdata-');
await mkdir(SHOTS, { recursive: true });
await mkdir(path.join(home, '.snotra', 'rules'), { recursive: true });
await writeFile(path.join(workspace, 'AGENTS.md'), '# Notes\n\n- Tests run with npm test.\n', 'utf8');
await writeFile(path.join(home, '.snotra', 'rules', 'github-ssh.md'), [
  '---',
  'description: When git talks to github.com',
  '---',
  '',
  '- 2026-12-01 — When git talks to github.com over SSH, use ssh.github.com on port 443.',
  '- 2026-12-02 — Never change ~/.ssh/config for it; pass the endpoint per call.',
  '',
].join('\n'), 'utf8');

await prepareUserData(userDataDir, { workspace, modelBaseUrl: model.baseUrl });
await writeFile(path.join(userDataDir, 'ui-preferences.json'), JSON.stringify({ appLocale: locale }), 'utf8');
const snotra = await launchApp({ userDataDir, home });
await snotra.app.evaluate(({ app }) => app.hide());
const { page } = snotra;
const PENDING = '#chat-messages .chat-approval-card[data-state="pending"]';

async function shoot(name) {
  for (const theme of ['light', 'dark']) {
    await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
    await new Promise((r) => setTimeout(r, 300));
    await page.locator(PENDING).last().screenshot({ path: path.join(SHOTS, `rule-change-card-${locale}-${name}-${theme}.png`) });
  }
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
}

const text = () => page.evaluate((selector) => [...document.querySelectorAll(selector)].at(-1)?.innerText.replace(/\n+/g, ' | '), PENDING);

async function step(name, ask, call) {
  model.queueAnswer({ match: ask, toolCalls: [call] });
  model.queueAnswer({ match: ask, text: 'Fine, nothing changed.' });
  await sendChat(page, ask);
  await poll(() => page.evaluate((selector) => !!document.querySelector(selector), PENDING), { what: `${name} card`, timeoutMs: 30_000 });
  console.log(`${name}:`, await text());
  await shoot(name);
  await page.evaluate((selector) => document.querySelector(`${selector} button[data-response="deny"]`).click(), PENDING);
  await poll(() => page.evaluate((selector) => !document.querySelector(selector), PENDING), { what: `${name} answered` });
  await poll(() => page.evaluate(() => !document.querySelector('#chat-stop-btn:not([hidden])')), { what: `${name} run over`, timeoutMs: 30_000 });
}

try {
  await poll(() => page.evaluate(() => document.querySelectorAll('#tree-container .tree-item').length > 0), { what: 'drawn tree' });
  await step('adjust', 'Change when the github-ssh rule applies.', { name: 'remember', arguments: {
    kind: 'rule', scope: 'user', topic: 'github-ssh', origin: 'requested',
    description: 'When git talks to github.com over SSH and the user is on the VPN or port 22 is unreachable',
  } });
  await step('always', 'Make the github-ssh rule apply always.', { name: 'remember', arguments: {
    kind: 'rule', scope: 'user', topic: 'github-ssh', origin: 'requested', always: true,
  } });
  await step('remove-entry', 'Drop the rule about ~/.ssh/config.', { name: 'remember', arguments: {
    kind: 'rule', scope: 'user', origin: 'requested', replaces: 'Never change ~/.ssh/config for it; pass the endpoint per call.',
  } });
  await step('remove-file', 'Remove the github-ssh rules file.', { name: 'remember', arguments: {
    kind: 'rule', scope: 'user', topic: 'github-ssh', origin: 'requested', remove: true,
  } });
  await step('file-tool', 'Edit the rules file directly.', { name: 'write_file_text', arguments: {
    relative_path: '~/.snotra/rules/github-ssh.md',
    content: '---\ndescription: When git talks to github.com over SSH and the user is on the VPN\nalways: true\n---\n\n- Use ssh.github.com on port 443.\n',
  } });
  console.log('\nScreenshots in', SHOTS);
} finally {
  await snotra.stop();
  await model.close();
}
