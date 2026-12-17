// Look instead of trust (#1569): the card read_chats asks with before it
// reads the chats of other folders — title, headline, warning and the
// folders and time range under "What is read". Not a test — a look.
//
//   node e2e/manual-read-chats-card.mjs [de]
//
//   out/mockup/read-chats-card-<locale>-<theme>.png

import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, prepareUserData, poll, makeTempDir, sendChat } from './helpers/app.mjs';

const locale = process.argv[2] === 'de' ? 'de' : 'en';
const SHOTS = path.resolve('out/mockup');
const ASK = 'Summarise what I worked on this week.';

const model = await startFakeModel();
const workspace = await makeTempDir('snotra-read-chats-card-');
const userDataDir = await makeTempDir('snotra-read-chats-card-userdata-');
await mkdir(SHOTS, { recursive: true });

await prepareUserData(userDataDir, { workspace, modelBaseUrl: model.baseUrl });
await writeFile(path.join(userDataDir, 'ui-preferences.json'), JSON.stringify({ appLocale: locale }), 'utf8');
const snotra = await launchApp({ userDataDir });
const { page } = snotra;
const PENDING = '#chat-messages .chat-approval-card[data-state="pending"]';

try {
  await poll(() => page.evaluate(() => document.querySelectorAll('#tree-container .tree-item').length >= 0), { what: 'window' });
  model.queueAnswer({
    match: ASK,
    toolCalls: [{ name: 'read_chats', arguments: { action: 'list', since: '2026-12-14', until: '2026-12-17T18:00', folders: ['snotra', 'customer-portal'] } }],
  });
  model.queueAnswer({ text: 'Done.' });
  await sendChat(page, ASK);
  await poll(() => page.evaluate((selector) => !!document.querySelector(selector), PENDING), { what: 'read_chats card', timeoutMs: 30_000 });
  // Open the preview, so the shot shows what is read.
  await page.evaluate((selector) => { for (const d of document.querySelectorAll(`${selector} details`)) d.open = true; }, PENDING);
  console.log(await page.evaluate((selector) => [...document.querySelectorAll(selector)].at(-1)?.innerText.replace(/\n+/g, ' | '), PENDING));
  for (const theme of ['light', 'dark']) {
    await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
    await new Promise((r) => setTimeout(r, 300));
    await page.locator(PENDING).last().screenshot({ path: path.join(SHOTS, `read-chats-card-${locale}-${theme}.png`) });
  }
  console.log('\nScreenshots in', SHOTS);
} finally {
  await snotra.stop();
  await model.close();
}
