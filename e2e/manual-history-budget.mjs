// Look instead of trust (#1555): starts the real app, sets the history budget
// at the token counter to its smallest step and adds two long messages — no
// fabricated breakdown. Since the steps start at 50 K (#1575) two messages no
// longer fill it; the warning states are covered by the DOM tests. Photographs the counter and the open panel, light and
// dark, and reports what the last request had to leave behind.
// Not a test — a look.
//
//   node e2e/manual-history-budget.mjs [en|de]
//
// Result: out/mockup/history-budget-<locale>-{light,dark}.png and
//         out/mockup/history-budget-panel-<locale>-{light,dark}.png

import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, prepareUserData, poll, makeTempDir, sendChat, waitForFolderChat } from './helpers/app.mjs';

const locale = process.argv[2] === 'de' ? 'de' : 'en';
const SHOTS = path.resolve('out/mockup');

const model = await startFakeModel();
const workspace = await makeTempDir('snotra-history-budget-');
const userDataDir = await makeTempDir('snotra-history-budget-userdata-');
await mkdir(SHOTS, { recursive: true });
await writeFile(path.join(workspace, 'README.md'), '# Example\n', 'utf8');

await prepareUserData(userDataDir, { workspace, modelBaseUrl: model.baseUrl });
await writeFile(
  path.join(userDataDir, 'ui-preferences.json'),
  JSON.stringify({ appLocale: locale }),
  'utf8',
);

const snotra = await launchApp({ userDataDir });
const { app, page } = snotra;
// The window stays out of the way while this runs (#1555 look, as the other
// manual scripts do it).
await app.evaluate(({ app: electronApp }) => electronApp.hide?.());

const counter = () => page.evaluate(() => {
  const el = document.getElementById('chat-token-usage');
  return {
    text: document.getElementById('chat-token-usage-value')?.textContent || '',
    warn: !!el?.classList.contains('chat-token-usage--warn'),
    critical: !!el?.classList.contains('chat-token-usage--critical'),
    title: el?.title || '',
  };
});

async function idle() {
  await poll(() => page.evaluate(() =>
    !document.getElementById('btn-chat-send').classList.contains('chat-send--stop')),
  { what: 'run finished', timeoutMs: 60_000 });
}

async function openPanel() {
  await page.evaluate(() => document.getElementById('chat-token-usage')?.click());
  await poll(() => page.evaluate(() =>
    !document.getElementById('chat-token-breakdown')?.classList.contains('hidden')),
  { what: 'panel open', timeoutMs: 10_000 });
}

async function shoot(name) {
  for (const theme of ['light', 'dark']) {
    await page.evaluate((value) => document.documentElement.setAttribute('data-theme', value), theme);
    await page.screenshot({ path: path.join(SHOTS, `${name}-${locale}-${theme}.png`) });
  }
}

// A budget small enough to fill by hand: the first step of the panel. A step
// needs an open chat, so wait for the folder's chat before the first message.
await waitForFolderChat(page);
await sendChat(page, 'Hello.');
await idle();
await openPanel();
const steps = await page.evaluate(() =>
  [...document.querySelectorAll('.token-breakdown__budget-step')].map((b) => b.textContent));
await page.evaluate(() => document.querySelector('.token-breakdown__budget-step')?.click());
await poll(() => page.evaluate(() =>
  document.querySelector('.token-breakdown__budget-step')?.getAttribute('aria-pressed') === 'true'),
{ what: 'smallest step chosen', timeoutMs: 10_000 });
await page.evaluate(() => document.getElementById('chat-token-usage')?.click());

const filler = 'Dies ist ein langer Absatz, der das Budget fuellen soll. '.repeat(170);
await sendChat(page, `Please answer briefly. ${filler}`);
await idle();
const afterFirst = await counter();
await shoot('history-budget');

await sendChat(page, `And once more, briefly. ${filler}`);
await idle();
const afterSecond = await counter();
await openPanel();
await shoot('history-budget-panel');
const left = await page.evaluate(() =>
  [...document.querySelectorAll('.token-breakdown__budget-left')].map((n) => n.textContent));

console.log('steps:          ', steps.join(' | '));
console.log('after message 1:', JSON.stringify(afterFirst));
console.log('after message 2:', JSON.stringify(afterSecond));
console.log('what stayed behind:', left.length ? left.join(' / ') : '(nothing yet)');
console.log('shots in', SHOTS);

await snotra.stop().catch(() => {
  // A look, not a test: a window that will not close changes nothing here.
});
await model.close();
