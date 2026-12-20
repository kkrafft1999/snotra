// Look instead of trust (#1621): starts the real app on a small history
// budget, fills it with long messages until the oldest are condensed, and
// photographs the marker folded and unfolded and the budget panel, light and
// dark. Not a test — a look.
//
//   node e2e/manual-history-compaction.mjs [en|de]
//
// A model on this computer keeps the trim, and the fake model listens on
// 127.0.0.1 — so it is reached here through this machine's network address,
// which Snotra counts as a server on the network. Needs a network interface
// with an IPv4 address (Wi-Fi or Ethernet).
//
// Result: out/mockup/history-compaction-<locale>-{light,dark}.png,
//         out/mockup/history-compaction-open-<locale>-{light,dark}.png and
//         out/mockup/history-compaction-panel-<locale>-{light,dark}.png

import { mkdir, writeFile } from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, prepareUserData, poll, makeTempDir, sendChat, waitForFolderChat } from './helpers/app.mjs';

const locale = process.argv[2] === 'de' ? 'de' : 'en';
const SHOTS = path.resolve('out/mockup');
const SUMMARY_MARKER = 'You keep the memory of a long conversation';

const lanAddress = Object.values(os.networkInterfaces()).flat()
  .find((entry) => entry && entry.family === 'IPv4' && !entry.internal)?.address;
if (!lanAddress) throw new Error('No IPv4 network address to reach the fake model through.');

const model = await startFakeModel();
const modelPort = Number(new URL(model.baseUrl).port);
const proxy = net.createServer((socket) => {
  const upstream = net.connect(modelPort, '127.0.0.1');
  socket.pipe(upstream).pipe(socket);
  socket.on('error', () => upstream.destroy());
  upstream.on('error', () => socket.destroy());
});
await new Promise((resolve) => proxy.listen(0, lanAddress, resolve));
const baseUrl = `http://${lanAddress}:${proxy.address().port}/v1`;

const summary = locale === 'de'
  ? '## Ziel\n- Ein **Vogelhaus** aus Lärchenholz bauen, 20 × 20 cm Grundfläche.\n\n## Entschieden\n- Einflugloch 32 mm, weil Meisen einziehen sollen.\n- Dach mit Dachpappe statt Blech — leiser bei Regen.\n\n## Offen\n- Wo das Haus hängt: Ostseite des Schuppens oder am Apfelbaum.'
  : '## Goal\n- Build a **bird house** from larch, 20 × 20 cm floor.\n\n## Decided\n- Entrance hole 32 mm, because tits are meant to move in.\n- Roof felt rather than sheet metal — quieter in the rain.\n\n## Open\n- Where it hangs: east side of the shed or the apple tree.';
for (let i = 0; i < 6; i += 1) model.queueAnswer({ match: SUMMARY_MARKER, text: summary });

const workspace = await makeTempDir('snotra-compaction-');
const userDataDir = await makeTempDir('snotra-compaction-userdata-');
await mkdir(SHOTS, { recursive: true });
await writeFile(path.join(workspace, 'README.md'), '# Bird house\n', 'utf8');
await prepareUserData(userDataDir, { workspace, modelBaseUrl: baseUrl });
await writeFile(
  path.join(userDataDir, 'ui-preferences.json'),
  JSON.stringify({ appLocale: locale, historyCharLimit: 160_000 }),
  'utf8',
);

const snotra = await launchApp({ userDataDir });
const { app, page } = snotra;
await app.evaluate(({ app: electronApp }) => electronApp.hide?.());

async function idle() {
  await poll(() => page.evaluate(() =>
    !document.getElementById('btn-chat-send').classList.contains('chat-send--stop')),
  { what: 'run finished', timeoutMs: 60_000 });
}

async function shoot(name) {
  for (const theme of ['light', 'dark']) {
    await page.evaluate((value) => document.documentElement.setAttribute('data-theme', value), theme);
    await page.screenshot({ path: path.join(SHOTS, `${name}-${locale}-${theme}.png`) });
  }
}

await waitForFolderChat(page);
const filler = (locale === 'de'
  ? 'Ein langer Absatz über das Vogelhaus, der das Budget füllen soll. '
  : 'A long paragraph about the bird house, meant to fill the budget. ').repeat(400);
let turns = 0;
while (turns < 12 && !(await page.evaluate(() => !!document.querySelector('.chat-compaction')))) {
  turns += 1;
  await sendChat(page, `${locale === 'de' ? 'Frage' : 'Question'} ${turns}. ${filler}`);
  await idle();
}
const condensed = model.requests.filter((r) => JSON.stringify(r.body).includes(SUMMARY_MARKER)).length;

// The newest message in view, the marker above it.
await page.evaluate(() => document.querySelector('.chat-compaction')?.scrollIntoView({ block: 'start' }));
await shoot('history-compaction');
await page.evaluate(() => {
  const details = document.querySelector('.chat-compaction details');
  if (details) details.open = true;
  document.querySelector('.chat-compaction')?.scrollIntoView({ block: 'start' });
});
await shoot('history-compaction-open');
await page.evaluate(() => document.getElementById('chat-token-usage')?.click());
await poll(() => page.evaluate(() =>
  !document.getElementById('chat-token-breakdown')?.classList.contains('hidden')),
{ what: 'panel open', timeoutMs: 10_000 });
await shoot('history-compaction-panel');

const report = await page.evaluate(() => ({
  marker: document.querySelector('.chat-compaction summary')?.textContent?.trim() || '(none)',
  panel: [...document.querySelectorAll('.token-breakdown__budget-left')].map((n) => n.textContent),
  rows: [...document.querySelectorAll('.token-breakdown__row, [data-part-id]')].map((n) => n.textContent.trim()).filter(Boolean).slice(0, 12),
}));
console.log('turns sent:      ', turns);
console.log('summary requests:', condensed);
console.log('marker:          ', report.marker);
console.log('panel:           ', report.panel.join(' / ') || '(nothing)');
console.log('shots in', SHOTS);

await snotra.stop().catch(() => {});
await model.close();
proxy.close();
