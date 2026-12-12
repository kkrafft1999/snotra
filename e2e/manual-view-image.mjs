// Look instead of trust (#1478): starts the real app with a fake model that
// takes images, lets it look at a page screenshot twice — whole, then a
// region — and photographs the answer with its chips of viewed images: at
// rest, hovered, focused from the keyboard, and after a restart without the
// stored copies (the chip with its icon). Light and dark. Not a test — a look.
//
//   node e2e/manual-view-image.mjs [en|de]
//
// Result: out/mockup/view-image-<locale>-<state>-{light,dark}.png

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, prepareUserData, poll, makeTempDir, sendChat } from './helpers/app.mjs';
import { removeDir } from '../test/helpers/temp-dir.js';

const locale = process.argv[2] === 'de' ? 'de' : 'en';
const de = locale === 'de';
const SHOTS = path.resolve('out/mockup');

const model = await startFakeModel();
const workspace = await makeTempDir('snotra-view-image-look-');
const userDataDir = await makeTempDir('snotra-view-image-look-userdata-');
await mkdir(SHOTS, { recursive: true });
await mkdir(path.join(workspace, 'shots'), { recursive: true });
await writeFile(path.join(workspace, 'index.html'), '<h1>Autumn campaign</h1>\n');
await prepareUserData(userDataDir, { workspace, modelBaseUrl: model.baseUrl });
await writeFile(path.join(userDataDir, 'ui-preferences.json'), JSON.stringify({ appLocale: locale }), 'utf8');
const configPath = path.join(userDataDir, 'llm-config.json');
const config = JSON.parse(await readFile(configPath, 'utf8'));
config.presets[0].connection.supportsImages = true;
await writeFile(configPath, JSON.stringify(config), 'utf8');

let snotra = await launchApp({ userDataDir });
let { page } = snotra;
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForTree() {
  await poll(() => page.evaluate(() => document.querySelectorAll('#tree-container .tree-item').length > 0),
    { what: 'drawn tree' });
}

/** The question and the answer under it, as one picture. */
function messageClip() {
  const li = [...document.querySelectorAll('#chat-messages > li')].reverse()
    .find((el) => el.querySelector('.chat-tool-log'));
  const user = li.previousElementSibling;
  (user || li).scrollIntoView({ block: 'start' });
  const first = (user || li).getBoundingClientRect();
  const box = li.getBoundingClientRect();
  return { x: box.x - 12, y: first.y - 12, width: box.width + 24, height: box.bottom - first.y + 24 };
}

async function shoot(state, prepare = async () => {}) {
  for (const theme of ['light', 'dark']) {
    await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
    await prepare();
    await pause(350);
    const clip = await page.evaluate(messageClip);
    await page.screenshot({ path: path.join(SHOTS, `view-image-${locale}-${state}-${theme}.png`), clip });
  }
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
}

try {
  await waitForTree();
  // A real screenshot of the app as the image the model looks at.
  await page.screenshot({ path: path.join(workspace, 'shots', 'page.png') });
  model.queueAnswer({
    match: de ? 'Schau dir den Screenshot' : 'Look at the screenshot',
    toolCalls: [{ name: 'view_image', arguments: { relative_path: 'shots/page.png' } }],
  });
  model.queueAnswer({
    match: 'page.png (call',
    toolCalls: [{ name: 'view_image', arguments: { relative_path: 'shots/page.png', region: { x: 0, y: 0, width: 640, height: 360 } } }],
  });
  model.queueAnswer({
    match: 'region x=0 y=0',
    text: de
      ? 'Die Seitenleiste ist vollständig zu sehen, der Kopf schneidet nichts ab. Im Ausschnitt oben links stimmt auch der Abstand zum Ordnernamen.'
      : 'The side bar shows in full and the header cuts nothing off. In the region at the top left the gap to the folder name is right as well.',
  });
  await sendChat(page, de ? 'Schau dir den Screenshot an: passt das Layout?' : 'Look at the screenshot: does the layout hold?');
  await poll(() => page.evaluate(() =>
    !document.getElementById('btn-chat-send').classList.contains('chat-send--stop')
    && document.querySelectorAll('.chat-viewed img.chat-viewed-thumb').length === 2),
  { what: 'run done with two chips', timeoutMs: 60000, explain: () => JSON.stringify(model.describeRequests(), null, 1) });
  await page.mouse.move(0, 0);

  await shoot('closed');
  await shoot('hover', async () => {
    await page.hover('.chat-viewed-image');
  });
  await page.mouse.move(0, 0);
  await shoot('focus', async () => {
    await page.evaluate(() => document.querySelector('#chat-input')?.focus());
    await page.keyboard.press('Shift+Tab');
    await page.evaluate(() => document.querySelectorAll('.chat-viewed-image')[1].focus());
  });
  await shoot('open', async () => {
    await page.evaluate(() => { const log = document.querySelector('.chat-tool-log'); if (log) log.open = true; });
  });

  // Without the stored copies: the chips keep their places with an icon.
  await snotra.stop();
  await removeDir(path.join(userDataDir, 'chat-attachments'));
  snotra = await launchApp({ userDataDir });
  page = snotra.page;
  await waitForTree();
  await poll(() => page.evaluate(() => document.querySelectorAll('.chat-viewed-thumb--none').length === 2),
    { what: 'chips with icons', timeoutMs: 30000 });
  await page.mouse.move(0, 0);
  await shoot('missing');
} finally {
  await snotra.stop().catch(() => {});
  await model.close();
}
