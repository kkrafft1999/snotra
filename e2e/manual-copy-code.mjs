// Look instead of trust (#1493): starts the real app, gets an answer with two
// code blocks and photographs the copy button in their corner — at rest, on
// hover, after a copy, and with keyboard focus — light and dark.
// Not a test — a look.
//
//   node e2e/manual-copy-code.mjs [en|de]
//
// Result: out/mockup/copy-code-<locale>-<state>-{light,dark}.png

import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, prepareUserData, poll, makeTempDir, sendChat } from './helpers/app.mjs';

const locale = process.argv[2] === 'de' ? 'de' : 'en';
const SHOTS = path.resolve('out/mockup');
const QUESTION = locale === 'de' ? 'Entwirf den Post.' : 'Draft the post.';
const ANSWER = [
  locale === 'de' ? '### Titel' : '### Title', '',
  '```', 'My desktop agent now hands broad jobs to sub-agents, mainly so the main chat\'s context stays small', '```', '',
  '### Body', '',
  '```text',
  'Disclosure: I build Snotra, an open-source desktop agent.', '',
  'Snotra 1.36 can hand work to a sub-agent. I wanted my context in the main chat to stay small. Every file it read used to stay there.', '',
  'Up to three tasks run side by side.',
  '```', '',
  locale === 'de' ? 'Wie bei den älteren Posts hat er keine Abschlussfrage.' : 'Like the older posts, it has no closing question.',
].join('\n');

const model = await startFakeModel();
const workspace = await makeTempDir('snotra-copy-code-look-');
const userDataDir = await makeTempDir('snotra-copy-code-look-userdata-');
await mkdir(SHOTS, { recursive: true });
await writeFile(path.join(workspace, 'README.md'), '# Post\n', 'utf8');
await prepareUserData(userDataDir, { workspace, modelBaseUrl: model.baseUrl });
await writeFile(path.join(userDataDir, 'ui-preferences.json'), JSON.stringify({ appLocale: locale }), 'utf8');

const snotra = await launchApp({ userDataDir });
const { app, page } = snotra;
if (process.platform === 'darwin') await app.evaluate(({ app: electronApp }) => electronApp.hide());
const block = (n) => `#chat-messages > .chat-msg.assistant:last-child .chat-code-block:nth-of-type(${n})`;

async function shoot(name) {
  for (const theme of ['light', 'dark']) {
    await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
    await page.waitForTimeout(250);
    await page.locator('#chat-messages > .chat-msg.assistant:last-child').screenshot({
      path: path.join(SHOTS, `copy-code-${locale}-${name}-${theme}.png`),
    });
  }
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
}

const before = await app.evaluate(({ clipboard }) => clipboard.readText());
try {
  await page.setViewportSize({ width: 1100, height: 760 }).catch(() => {});
  model.queueAnswer({ match: QUESTION, text: ANSWER });
  await sendChat(page, QUESTION);
  await poll(() => page.evaluate((s) => Boolean(document.querySelector(s)), block(2)), { what: 'the code blocks' });

  await page.mouse.move(0, 0);
  await page.waitForTimeout(300);
  await shoot('rest');

  await page.hover(`${block(2)} > pre`);
  await page.waitForTimeout(300);
  await shoot('hover-block');

  await page.hover(`${block(2)} > .chat-code-copy`);
  await page.waitForTimeout(300);
  await shoot('hover-button');

  await page.click(`${block(2)} > .chat-code-copy`);
  await page.waitForTimeout(300);
  await shoot('copied');
  console.log('clipboard:', JSON.stringify(await app.evaluate(({ clipboard }) => clipboard.readText())));

  await page.mouse.move(0, 0);
  await page.waitForTimeout(2200);
  await page.keyboard.press('Shift');
  await page.focus(`${block(1)} > .chat-code-copy`);
  await page.waitForTimeout(300);
  await shoot('focus');
} finally {
  await app.evaluate(({ clipboard }, text) => clipboard.writeText(text), before).catch(() => {});
  await snotra.stop().catch(() => {});
  await model.close();
}
