// Looks at the skills of a workspace with one switch each (#1708) in the real
// app: the list, the line below a "/name" message and the card, in light, dark
// and with a narrow chat. No test — for eyes.
//
//   node e2e/manual-skill-switch.mjs [out dir] [en|de]
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, makeTempDir, poll, prepareUserData, sendChat, waitForEncryptionKey } from './helpers/app.mjs';
import { openKitList } from './helpers/kit.mjs';

const out = path.resolve(process.argv[2] || 'out/skill-switch');
const locale = process.argv[3] === 'en' ? 'en' : 'de';
await mkdir(out, { recursive: true });
const model = await startFakeModel();
const workspace = await makeTempDir('snotra-skill-switch-');
const userDataDir = await makeTempDir('snotra-skill-switch-userdata-');
const home = await makeTempDir('snotra-skill-switch-home-');
const skill = async (dir, name, description) => {
  await mkdir(path.join(dir, name), { recursive: true });
  await writeFile(path.join(dir, name, 'SKILL.md'), `---\nname: ${name}\ndescription: ${description}\n---\n\nSteps.\n`);
};
const folder = path.join(workspace, '.agents', 'skills');
await skill(folder, 'linkedin-publish', 'Veröffentlicht Beiträge auf LinkedIn.');
await skill(folder, 'traffic', 'Erstellt Traffic-Berichte für snotra-ai.dev.');
await skill(folder, 'localllama-community-contributor', 'Erstellt Beiträge für Reddit.');
await prepareUserData(userDataDir, { workspace, modelBaseUrl: model.baseUrl });
const prefsFile = path.join(userDataDir, 'ui-preferences.json');
await writeFile(prefsFile, JSON.stringify({ ...JSON.parse(await readFile(prefsFile, 'utf8').catch(() => '{}')), appLocale: locale }));

const snotra = await launchApp({ userDataDir, home });
const { app, page } = snotra;
const problems = [];
page.on('pageerror', (error) => problems.push(error.message));
page.on('console', (message) => { if (['error', 'warning'].includes(message.type())) problems.push(message.text().slice(0, 300)); });
const rest = (ms = 400) => new Promise((resolve) => { setTimeout(resolve, ms); });
const shoot = async (name) => { await rest(); await page.screenshot({ path: path.join(out, `${name}.png`) }); };
const click = (selector) => page.evaluate((s) => { const node = document.querySelector(s); if (!node) throw new Error(`not there: ${s}`); node.click(); }, selector);
const theme = (value) => page.evaluate((v) => document.documentElement.setAttribute('data-theme', v), value);
const resize = async (width, height) => { await app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h), [width, height]); await rest(); };
const switches = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('#file-preview .rule-entry')]
  .map((row) => [row.querySelector('.rule-entry__name').textContent, row.querySelector('.ds-switch')?.checked])));
const offers = () => page.evaluate(() => [...document.querySelectorAll('.chat-skill-offer:not([hidden])')].map((node) => node.textContent));
const layout = () => page.evaluate(() => {
  const box = (node) => { const r = node.getBoundingClientRect(); return { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom) }; };
  const offer = [...document.querySelectorAll('.chat-skill-offer:not([hidden])')].at(-1);
  const next = offer?.closest('li').nextElementSibling;
  return { chat: box(document.getElementById('chat-messages')), offer: offer && box(offer), next: next && box(next) };
});
try {
  if (process.platform === 'darwin') await app.evaluate(({ app: electron }) => electron.hide());
  await resize(1500, 900);
  await poll(() => page.evaluate(() => /skill/i.test(document.getElementById('chat-config-label')?.textContent ?? '')), { what: 'the pill' });
  await waitForEncryptionKey({ userDataDir, mainOutput: snotra.mainOutput });
  await openKitList(page, 'skill');
  await poll(async () => 'traffic' in await switches(), { what: 'the list' });
  await click('#file-preview [data-focus-key="switch:workspace-agents:linkedin-publish"]');
  await poll(async () => (await switches())['linkedin-publish'], { what: 'linkedin-publish on' });
  console.log('list', await switches());
  await shoot('1-list-light');
  await theme('dark'); await shoot('1-list-dark'); await theme('light');

  model.queueAnswer({ match: '/traffic', text: 'Der Bericht: 1.204 Besuche in der letzten Woche.' });
  await sendChat(page, '/traffic');
  await poll(async () => (await offers()).length === 1, { what: 'the offer' });
  await poll(() => page.evaluate(() => document.getElementById('chat-messages').textContent.includes('1.204')), { what: 'the answer' });
  console.log('skill in the request:', JSON.stringify(model.requestFor('/traffic').body).includes('Invoked via'), '| offer:', await offers(), JSON.stringify(await layout()));
  await shoot('2-offer-light');
  await theme('dark'); await shoot('2-offer-dark'); await theme('light');
  await resize(1000, 800);
  console.log('narrow', JSON.stringify(await layout()));
  await shoot('2-offer-narrow');
  await resize(1500, 900);
  await click('.chat-skill-offer:not([hidden]) button');
  await poll(async () => (await switches()).traffic === true, { what: 'the open list following' });
  console.log('after the click', await switches(), await offers());
  await shoot('3-offer-taken');

  model.queueAnswer({ match: 'MARK-R', toolCalls: [{ name: 'propose_config_change', arguments: { kind: 'skill', name: 'localllama-community-contributor', enable: true, reason: 'Er kennt den Ton des Forums.' } }] });
  model.queueAnswer({ match: 'is on for this chat now', text: 'Hier ist der Entwurf.' });
  await sendChat(page, 'Schreib einen Beitrag für Reddit. MARK-R');
  await poll(() => page.evaluate(() => Boolean(document.querySelector('.chat-approval-card--config[data-state="pending"]'))), { what: 'the card' });
  await shoot('4-card-light');
  await theme('dark'); await shoot('4-card-dark'); await theme('light');
  await resize(1000, 800); await shoot('4-card-narrow'); await resize(1500, 900);
  await click('[data-switch-on-here]');
  await poll(() => page.evaluate(() => document.getElementById('chat-messages').textContent.includes('Hier ist der Entwurf')), { what: 'the run going on' });
  await poll(async () => (await switches())['localllama-community-contributor'] === true, { what: 'the list following the card' });
  console.log('after the card', await switches());
  await shoot('5-card-answered');
  console.log('problems', problems);
} finally {
  await snotra.stop().catch(() => {});
  await model.close();
}
