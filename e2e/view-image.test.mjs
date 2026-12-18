// view_image in the running app (#1478): the fake model asks to look at a
// wide PNG in the folder, the real nativeImage scales it to the attachment
// limit, the image goes to the model as a user message after the tool result
// (the Chat Completions path), a chip with the thumbnail stands under the tool
// log — and both the chip and its thumbnail are back after a restart.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';

import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, prepareUserData, poll, makeTempDir, sendChat, waitForEncryptionKey } from './helpers/app.mjs';

/** A PNG of `width` × `height` in two colour bands, without any image library. */
function bandedPng(width, height) {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf) => {
    let c = 0xffffffff;
    for (const byte of buf) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc(body));
    return Buffer.concat([length, body, sum]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 2; // RGB
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const row = y * (width * 3 + 1);
    const [r, g, b] = y < height / 2 ? [0, 117, 158] : [249, 244, 237];
    for (let x = 0; x < width; x += 1) raw.set([r, g, b], row + 1 + x * 3);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** Width and height from a PNG's header. */
function pngSize(base64) {
  const buf = Buffer.from(base64, 'base64');
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

test('the model looks at an image in the folder, and the chip with it survives a restart', { timeout: 180000 }, async (t) => {
  const model = await startFakeModel();
  const workspace = await makeTempDir('snotra-view-image-');
  const userDataDir = await makeTempDir('snotra-view-image-userdata-');
  await mkdir(path.join(workspace, 'shots'), { recursive: true });
  await writeFile(path.join(workspace, 'shots', 'wide.png'), bandedPng(3136, 1000));
  await prepareUserData(userDataDir, { workspace, modelBaseUrl: model.baseUrl });
  await writeFile(path.join(userDataDir, 'ui-preferences.json'), JSON.stringify({ appLocale: 'en' }), 'utf8');
  // The fake model takes images: view_image is offered only then.
  const configPath = path.join(userDataDir, 'llm-config.json');
  const config = JSON.parse(await readFile(configPath, 'utf8'));
  config.presets[0].connection.supportsImages = true;
  await writeFile(configPath, JSON.stringify(config), 'utf8');

  let snotra = await launchApp({ userDataDir });
  t.after(async () => {
    await snotra.stop().catch(() => {});
    await model.close();
  });
  let { page } = snotra;

  const evidence = async (target) => {
    const shown = await target.page.evaluate(() => ({
      lines: [...document.querySelectorAll('.chat-tool-line')].map((row) => row.textContent.trim()),
      viewed: document.querySelector('.chat-viewed')?.outerHTML.slice(0, 600) ?? null,
      sendButton: document.getElementById('btn-chat-send')?.className ?? null,
    })).catch((e) => ({ error: String(e) }));
    return [
      `app: ${JSON.stringify(shown, null, 1)}`,
      `model requests: ${JSON.stringify(model.describeRequests(), null, 1)}`,
      `answers not taken: ${JSON.stringify(model.pendingAnswers())}`,
      `main:\n${target.mainOutput()}`,
    ].join('\n');
  };

  await poll(() => page.evaluate(() => document.querySelectorAll('#tree-container .tree-item').length > 0),
    { what: 'drawn tree' });
  model.queueAnswer({
    match: 'Look at the wide screenshot',
    toolCalls: [{ name: 'view_image', arguments: { relative_path: 'shots/wide.png' } }],
  });
  model.queueAnswer({ match: 'returned by the tool call', text: 'The top half is blue.' });
  // On a fresh Windows profile the first request is held until the encryption
  // key has reached Local State (#1060); without this wait the send produces no
  // request in time and the test fails as a flake (#1561).
  await waitForEncryptionKey({ userDataDir, mainOutput: snotra.mainOutput });
  await sendChat(page, 'Look at the wide screenshot.', { t, explain: () => evidence(snotra) });
  await poll(async () => {
    await page.evaluate(() => {
      document.querySelector('.chat-approval-card button[data-response="allow-once"]:not([disabled])')?.click();
    });
    return page.evaluate(() =>
      !document.getElementById('btn-chat-send').classList.contains('chat-send--stop')
      && Boolean(document.querySelector('.chat-viewed img.chat-viewed-thumb')));
  }, { what: 'run through with a viewed-image chip', timeoutMs: 60000, explain: () => evidence(snotra) });

  // The first request offered the tool; the second carried the image.
  const first = model.requestFor('Look at the wide screenshot');
  assert.ok(first.body.tools.some((tool) => tool.function?.name === 'view_image'), 'view_image offered');
  const second = model.requestFor('returned by the tool call');
  assert.ok(second, 'a request carried the image');
  const messages = second.body.messages;
  const toolIndex = messages.findIndex((m) => m.role === 'tool');
  const toolResult = JSON.parse(messages[toolIndex].content);
  assert.equal(toolResult.relative_path, 'shots/wide.png');
  assert.equal(toolResult.width, 3136);
  assert.deepEqual(toolResult.sent, { format: 'PNG', width: 1568, height: 500 });
  const lifted = messages[toolIndex + 1];
  assert.equal(lifted.role, 'user');
  const imagePart = lifted.content.find((part) => part.type === 'image_url');
  const match = /^data:image\/png;base64,(.+)$/.exec(imagePart.image_url.url);
  assert.ok(match, 'a PNG data URL');
  assert.deepEqual(pngSize(match[1]), { width: 1568, height: 500 }, 'nativeImage scaled it to the limit');

  const chip = await page.evaluate(() => {
    const button = document.querySelector('.chat-viewed button.chat-viewed-image');
    const img = button.querySelector('img.chat-viewed-thumb');
    return {
      label: button.getAttribute('aria-label'),
      name: button.querySelector('.chat-viewed-name').textContent,
      thumb: { width: img.naturalWidth, height: img.naturalHeight },
      afterLog: button.closest('.chat-viewed').previousElementSibling?.classList.contains('chat-tool-log') ?? false,
    };
  });
  assert.equal(chip.label, 'Open shots/wide.png in the preview (1568 × 500)');
  assert.equal(chip.name, 'wide.png');
  assert.deepEqual(chip.thumb, { width: 1568, height: 500 }, 'the thumbnail is what the model saw');
  assert.ok(chip.afterLog, 'right under the tool log');

  await page.click('.chat-viewed button.chat-viewed-image');
  await poll(() => page.evaluate(() =>
    document.querySelector('#tree-container .tree-item.active')?.dataset.path?.endsWith('wide.png') ?? false),
  { what: 'the image opened in the preview', explain: () => evidence(snotra) });

  // A restart: the chat comes back from disk with its chip and thumbnail.
  await snotra.stop();
  snotra = await launchApp({ userDataDir });
  page = snotra.page;
  await poll(() => page.evaluate(() => Boolean(document.querySelector('.chat-viewed img.chat-viewed-thumb'))), {
    what: 'restored chat with its viewed image',
    timeoutMs: 30000,
    explain: () => evidence(snotra),
  });
});
