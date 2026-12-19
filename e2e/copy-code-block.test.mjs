// Copy on a code block of an answer (#1493), in the real app: the button sits
// in the block's top right corner, shows on hover and on keyboard focus, stays
// put while the block scrolls sideways, and puts exactly the block's text on
// the system clipboard — no fences, no language tag, no trailing line break.
//
// The test writes the real clipboard; it puts back what was on it before. What
// a click copied is read from main's record of its clipboard writes, not from
// the system clipboard, which the e2e files running side by side share (#1556).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';

import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, prepareUserData, poll, recordClipboardWrites, makeTempDir, waitForFolderChat, sendChat, waitForEncryptionKey } from './helpers/app.mjs';

const LONG_LINE = `A broad job, say searching a whole folder for the one file that matters, ${'now goes to a sub-agent. '.repeat(6)}`.trim();
const BODY = `Disclosure: I build it.\n\n${LONG_LINE}\n\nCode: https://example.org/repo`;
const ANSWER = `## Title\n\n\`\`\`\nMy post title\n\`\`\`\n\n## Body\n\n\`\`\`text\n${BODY}\n\`\`\`\n\nNo closing question.`;

test('a code block\'s copy button shows on hover and focus and copies the block alone (#1493)', { timeout: 120000 }, async (t) => {
  const model = await startFakeModel();
  const workspace = await makeTempDir('snotra-copy-code-');
  const userDataDir = await makeTempDir('snotra-copy-code-userdata-');
  await writeFile(path.join(workspace, 'README.md'), '# Example\n', 'utf8');
  await prepareUserData(userDataDir, { workspace, modelBaseUrl: model.baseUrl });
  await writeFile(path.join(userDataDir, 'ui-preferences.json'), JSON.stringify({ appLocale: 'en' }), 'utf8');

  const snotra = await launchApp({ userDataDir });
  const { app, page } = snotra;
  const before = await app.evaluate(({ clipboard }) => clipboard.readText());
  const clipboardWrites = await recordClipboardWrites(app);
  t.after(async () => {
    await app.evaluate(({ clipboard }, text) => clipboard.writeText(text), before).catch(() => {});
    await snotra.stop().catch(() => {});
    await model.close();
  });
  const explain = () => `main:\n${snotra.mainOutput()}`;
  await waitForFolderChat(page, { explain });

  model.queueAnswer({ match: 'Draft the post', text: ANSWER });
  // On a fresh Windows profile the first request is held until the encryption
  // key has reached Local State (#1060); without this wait the send produces no
  // request in time and the test fails as a flake (#1561).
  await waitForEncryptionKey({ userDataDir, mainOutput: snotra.mainOutput });
  await sendChat(page, 'Draft the post.', { explain, t });
  const blocks = '#chat-messages > .chat-msg.assistant:last-child .chat-code-block';
  await poll(() => page.evaluate((s) => document.querySelectorAll(s).length === 2, blocks),
    { what: 'two framed code blocks in the settled answer', explain });
  const titleCopy = `${blocks}:nth-of-type(1) > .chat-code-copy`;
  const bodyBlock = `#chat-messages > .chat-msg.assistant:last-child .chat-code-block:nth-of-type(2)`;
  const bodyCopy = `${bodyBlock} > .chat-code-copy`;

  const opacity = (selector) => page.evaluate((s) => getComputedStyle(document.querySelector(s)).opacity, selector);
  await page.mouse.move(0, 0);
  await poll(async () => (await opacity(bodyCopy)) === '0', { what: 'the button hidden at rest' });

  // The body block is wider than the column: it scrolls, the button does not.
  const geometry = () => page.evaluate((s) => {
    const frame = document.querySelector(s);
    const pre = frame.querySelector(':scope > pre');
    const f = frame.getBoundingClientRect();
    const b = frame.querySelector(':scope > .chat-code-copy').getBoundingClientRect();
    return { scrolls: pre.scrollWidth > pre.clientWidth, right: Math.round(f.right - b.right), top: Math.round(b.top - f.top) };
  }, bodyBlock);
  const atStart = await geometry();
  assert.ok(atStart.scrolls, 'the long line makes the block scroll');
  await page.evaluate((s) => { document.querySelector(`${s} > pre`).scrollLeft = 400; }, bodyBlock);
  assert.deepEqual(await geometry(), atStart, 'the button keeps its corner while the block scrolls');

  // One click, one write, and that write is the block alone.
  const copied = async (selector, what) => {
    const seen = (await clipboardWrites()).length;
    await (selector ? page.click(selector) : page.keyboard.press('Enter'));
    await poll(async () => (await clipboardWrites()).length > seen, {
      what,
      explain: () => page.evaluate(() => [...document.querySelectorAll('.chat-code-copy')]
        .map((b) => `${b.getAttribute('aria-label')} ${b.className}`)),
    });
    return (await clipboardWrites()).slice(seen);
  };
  await poll(async () => {
    await page.hover(`${bodyBlock} > pre`);
    return (await opacity(bodyCopy)) === '1';
  }, { what: 'the button shown on hover' });
  assert.deepEqual(await copied(bodyCopy, 'the body block on the clipboard'), [BODY]);
  // The button speaks once main's reply is back, a moment after the write.
  await poll(async () => (await page.evaluate((s) => document.querySelector(s).getAttribute('aria-label'), bodyCopy)) === 'Code copied',
    { what: 'the button saying the code was copied' });

  // The keyboard reaches the title block's button: it shows with the focus, Enter copies.
  await page.mouse.move(0, 0);
  await page.focus(titleCopy);
  await poll(async () => (await opacity(titleCopy)) === '1', { what: 'the button shown on focus' });
  assert.deepEqual(await copied(null, 'the title block on the clipboard'), ['My post title']);
});
