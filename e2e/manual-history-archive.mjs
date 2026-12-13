// Look instead of trust: starts the real app with a folder's chats, archives
// one from the history column, opens the archive from the header and brings a
// chat back, taking screenshots in both themes (#1508). Not a test — a look.
//
//   node e2e/manual-history-archive.mjs [en|de]
//
// Result: out/mockup/history-archive-<locale>-*.png

import { mkdir, writeFile, realpath } from 'node:fs/promises';
import path from 'node:path';

import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, prepareUserData, poll, makeTempDir } from './helpers/app.mjs';

const locale = process.argv.includes('de') ? 'de' : 'en';
const SHOTS = path.resolve('out/mockup');
const shot = (name) => path.join(SHOTS, `history-archive-${locale}-${name}.png`);

const TEXT = {
  en: {
    live: [
      'Plan the release notes for 1.36.3',
      'Compare the three hosting offers and write down what each one costs per month with backups included',
      'Why does the sandbox block git push?',
      'Fix the flaky test on Windows',
    ],
    archived: [
      'Watering schedule for the raised beds',
      'Order list for spring',
      'Restructure chapter 3 of the thesis draft',
    ],
  },
  de: {
    live: [
      'Release Notes für 1.36.3 planen',
      'Die drei Hosting-Angebote vergleichen und aufschreiben, was jedes pro Monat mit Backups kostet',
      'Warum blockiert die Sandbox git push?',
      'Den wackligen Test unter Windows reparieren',
    ],
    archived: [
      'Gießplan für die Hochbeete',
      'Bestellliste fürs Frühjahr',
      'Kapitel 3 der Masterarbeit umbauen',
    ],
  },
}[locale];

const turn = (question) => [{ role: 'user', content: question }, { role: 'assistant', content: 'Done.' }];

const model = await startFakeModel();
const workspace = await realpath(await makeTempDir('snotra-archive-'));
const userDataDir = await makeTempDir('snotra-archive-userdata-');
await mkdir(SHOTS, { recursive: true });
await writeFile(path.join(workspace, 'README.md'), '# Example\n', 'utf8');

await prepareUserData(userDataDir, { workspace, modelBaseUrl: model.baseUrl });
await writeFile(path.join(userDataDir, 'ui-preferences.json'), JSON.stringify({ appLocale: locale }), 'utf8');

const now = Date.now();
const sessions = [];
TEXT.live.forEach((title, i) => {
  sessions.push({ id: `live-${i}`, workspaceRoot: workspace, title, updatedAt: now - (i + 1) * 3_600_000, messages: turn(title) });
});
TEXT.archived.forEach((title, i) => {
  sessions.push({ id: `arch-${i}`, workspaceRoot: workspace, title, updatedAt: now - (i + 20) * 86_400_000, messages: turn(title), archived: true });
});
await writeFile(path.join(userDataDir, 'chat-history.json'),
  JSON.stringify({ version: 2, activeByWorkspace: { [workspace]: 'live-0' }, sessions }), 'utf8');

const snotra = await launchApp({ userDataDir });
const { app, page } = snotra;
// Not in the user's face: the window does its work behind everything else.
if (process.platform === 'darwin') await app.evaluate(({ app: electronApp }) => electronApp.hide()).catch(() => {
  // Hiding is a courtesy, not a precondition — a failure here changes nothing
  // about what the screenshots show.
});

const history = page.locator('#chat-history');
const modal = page.locator('#modal-chat-archive .chat-archive-dialog');
const status = () => page.evaluate(() => document.getElementById('chat-history-status')?.textContent);
const dialogStatus = () => page.evaluate(() => document.getElementById('modal-chat-archive-status')?.textContent);
const rowTitles = () => page.evaluate(() => [...document.querySelectorAll('.chat-history-row-title')].map((el) => el.textContent));

async function theme(value) {
  await page.evaluate((v) => { document.documentElement.dataset.theme = v; }, value);
  await page.waitForTimeout(300);
}

try {
  await poll(async () =>
    (await page.evaluate(() => document.querySelectorAll('#tree-container .tree-item').length)) > 0,
  { what: 'tree' });
  await page.evaluate(() => {
    if (document.getElementById('app').classList.contains('app--no-history')) {
      document.getElementById('btn-toggle-chat-history').click();
    }
  });
  await poll(() => page.evaluate(() => document.querySelectorAll('.chat-history-row').length >= 4),
    { what: 'four rows', timeoutMs: 60_000 });
  console.log('rows at rest:', await rowTitles());

  await page.mouse.move(0, 0);
  await history.screenshot({ path: shot('rows-light') });
  await theme('dark');
  await history.screenshot({ path: shot('rows-dark') });
  await theme('light');

  // Hover shows bookmark, box and bin side by side.
  await page.locator('.chat-history-row').nth(1).hover();
  await history.screenshot({ path: shot('hover-light') });
  await theme('dark');
  await history.screenshot({ path: shot('hover-dark') });
  await theme('light');

  // By keyboard: from the second row's open button, Tab twice to the box, Enter.
  await page.mouse.move(0, 0);
  await page.evaluate(() => document.querySelectorAll('.chat-history-row-main')[1].focus());
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  console.log('focus after two Tabs:', await page.evaluate(() => document.activeElement?.className));
  await page.keyboard.press('Enter');
  await poll(() => page.evaluate(() => document.querySelectorAll('.chat-history-row').length === 3), { what: 'the row is gone' });
  console.log('status after Archive:', await status());
  console.log('rows after Archive:', await rowTitles());
  await history.screenshot({ path: shot('after-archive-light') });

  // The archive from the header, by keyboard.
  await page.evaluate(() => document.getElementById('btn-chat-archive').focus());
  await page.keyboard.press('Enter');
  await poll(() => page.evaluate(() => document.querySelectorAll('.chat-archive-row').length === 4), { what: 'four archived chats' });
  await page.waitForTimeout(200);
  await modal.screenshot({ path: shot('dialog-light') });
  await theme('dark');
  await modal.screenshot({ path: shot('dialog-dark') });
  await theme('light');

  // Restore the one that was just archived.
  await page.evaluate(() => document.querySelector('.chat-archive-row-restore').click());
  await poll(() => page.evaluate(() => document.querySelectorAll('.chat-archive-row').length === 3), { what: 'three left' });
  console.log('status after Restore:', await dialogStatus());
  await modal.screenshot({ path: shot('after-restore-light') });

  await page.keyboard.press('Escape');
  await poll(() => page.evaluate(() => document.getElementById('modal-chat-archive').classList.contains('hidden')), { what: 'dialog closed' });
  console.log('focus after Escape:', await page.evaluate(() => document.activeElement?.id));
  console.log('rows after Restore:', await rowTitles());
  await page.mouse.move(0, 0);
  await history.screenshot({ path: shot('back-in-list-light') });

  console.log('Screenshots in', SHOTS);
} finally {
  await snotra.stop().catch(() => {});
  await model.close();
}
