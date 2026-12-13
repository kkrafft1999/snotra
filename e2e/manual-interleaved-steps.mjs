// Look instead of trust (#1488): starts the real app and lets the model talk
// between its steps — a sentence, a step, a sentence, a step, the answer — and
// photographs the answer while its last text streams and once it has settled.
// Not a test — a look.
//
//   node e2e/manual-interleaved-steps.mjs [en|de]
//
// Result: out/mockup/interleaved-steps-<locale>-<state>-{light,dark}.png

import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, prepareUserData, poll, makeTempDir, sendChat } from './helpers/app.mjs';

const locale = process.argv[2] === 'de' ? 'de' : 'en';
const SHOTS = path.resolve('out/mockup');
const words = locale === 'de'
  ? {
    question: 'Welche Beete bekommen die Bohnen?',
    first: 'Ich sehe mir zuerst den Ordner an.',
    second: 'Es gibt einen Beetplan. Den lese ich jetzt.',
    answer: '## Beete\n\n- **Nordbeet:** Buschbohnen\n- **Südbeet:** Stangenbohnen\n\nDas Ostbeet bleibt für den Salat.',
  }
  : {
    question: 'Which beds get the beans?',
    first: 'I look at the folder first.',
    second: 'There is a bed plan. I read it next.',
    answer: '## Beds\n\n- **North bed:** bush beans\n- **South bed:** runner beans\n\nThe east bed stays free for the lettuce.',
  };

const model = await startFakeModel();
const workspace = await makeTempDir('snotra-interleaved-look-');
const userDataDir = await makeTempDir('snotra-interleaved-look-userdata-');
await mkdir(SHOTS, { recursive: true });
await writeFile(path.join(workspace, 'beds.md'), '# Beds\n\nNorth, south, east.\n', 'utf8');
await prepareUserData(userDataDir, { workspace, modelBaseUrl: model.baseUrl });
await writeFile(path.join(userDataDir, 'ui-preferences.json'), JSON.stringify({ appLocale: locale }), 'utf8');

const snotra = await launchApp({ userDataDir });
const { app, page } = snotra;
// Not in the way of whoever works at this Mac: the window stays visible —
// a hidden one runs no animation frames, and the stream draws on those — but
// it takes no keystrokes.
await app.evaluate(({ BrowserWindow }) => {
  const win = BrowserWindow.getAllWindows()[0];
  win.setFocusable(false);
  win.blur();
}).catch(() => {});

async function shoot(name) {
  for (const theme of ['light', 'dark']) {
    await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
    await page.waitForTimeout(250);
    await page.locator('#chat-messages').screenshot({ path: path.join(SHOTS, `interleaved-steps-${locale}-${name}-${theme}.png`) });
  }
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
}

/** The answer top to bottom: texts and groups, as the reader meets them. */
const order = () => page.evaluate(() => {
  const answer = document.querySelector('#chat-messages > .chat-msg.assistant:last-child');
  const out = [];
  const visit = (el) => {
    for (const child of el.children) {
      if (child.matches('.chat-turn-history, .chat-turn-segment')) visit(child);
      else if (child.matches('.chat-md, .chat-md-streaming') && child.textContent.trim()) out.push(`text: ${child.textContent.trim().slice(0, 40)}`);
      else if (child.matches('.chat-tool-log') && child.querySelector('.chat-tool-line')) {
        out.push(`steps: ${child.querySelector('.chat-tool-summary')?.textContent.trim().replace(/\s+/g, ' ')}`);
      }
    }
  };
  visit(answer);
  return out;
});

let release;
const held = new Promise((resolve) => { release = resolve; });
try {
  await page.setViewportSize({ width: 1100, height: 760 }).catch(() => {});
  model.queueAnswer({ match: words.question, text: words.first, chunkDelayMs: 40, toolCalls: [{ name: 'list_directory', arguments: { relative_path: '.' } }] });
  model.queueAnswer({ match: words.question, text: words.second, chunkDelayMs: 40, toolCalls: [{ name: 'read_file_text', arguments: { relative_path: 'beds.md' } }] });
  model.queueAnswer({ match: words.question, text: words.answer, holdUntil: held });
  await sendChat(page, words.question);

  await poll(() => page.evaluate(() => Boolean(document.querySelector('#chat-messages > .chat-msg.assistant:last-child .chat-turn-segment'))), {
    what: 'the first group above the second',
    explain: async () => `${JSON.stringify(await order())} | model: ${JSON.stringify(model.requests.map((r) => r.answer?.toolCalls ? 'tools' : (r.answer?.text || '').slice(0, 20)))}`,
  });
  await page.waitForTimeout(600);
  console.log('streaming:', JSON.stringify(await order(), null, 1));
  await shoot('streaming');

  release();
  await poll(() => page.evaluate(() => Boolean(document.querySelector('#chat-messages > .chat-msg.assistant:last-child .chat-msg-copy'))), { what: 'the settled answer' });
  await page.mouse.move(0, 0);
  await page.waitForTimeout(300);
  console.log('settled:', JSON.stringify(await order(), null, 1));
  await shoot('settled');

  // Every group unfolded: its steps under its text.
  await page.evaluate(() => {
    document.querySelectorAll('#chat-messages > .chat-msg.assistant:last-child .chat-tool-log').forEach((log) => { log.open = true; });
  });
  await page.waitForTimeout(300);
  await shoot('unfolded');
} finally {
  release?.();
  await snotra.stop().catch(() => {});
  await model.close();
}
console.log('Screenshots in', SHOTS);
