// The view_image tool (#1478): a real temporary workspace and the real file
// service; the image processing port is a stub that records what it was asked
// to do, since nativeImage exists only inside Electron (the E2E test drives it).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const { createFsService } = require('../src/main/services/fs-service');
const { createWorkspaceToolRegistry } = require('../src/application/tools/workspace-tool-registry');
const { createWorkspaceToolAdapter } = require('../src/main/adapters/workspace-tool-adapter');
const { TOOL_OFFER_REASONS } = require('../src/shared/contracts/chat-configuration');
const { removeTempDir } = require('./helpers/temp-dir');

const ALL_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
const GEMINI_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

/** A PNG head with the given size; the pixels are never decoded here. */
function pngOf(width, height, padding = 0) {
  const head = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(head, 0);
  head.writeUInt32BE(13, 8);
  head.write('IHDR', 12, 'ascii');
  head.writeUInt32BE(width, 16);
  head.writeUInt32BE(height, 20);
  return Buffer.concat([head, Buffer.alloc(padding)]);
}

/** A GIF head with the given logical screen. */
function gifOf(width, height) {
  const head = Buffer.alloc(16);
  head.write('GIF89a', 0, 'ascii');
  head.writeUInt16LE(width, 6);
  head.writeUInt16LE(height, 8);
  return head;
}

function makeProcessor({ tooLargeFor = [] } = {}) {
  const calls = [];
  return {
    calls,
    async transform(request) {
      calls.push(request);
      const padding = tooLargeFor.includes(request.encode) ? 6 * 1024 * 1024 : 0;
      if (request.encode === 'image/jpeg') {
        // A JPEG head: SOI, then a SOF0 with the size.
        const sof = Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0, 0, 0, 0]);
        sof.writeUInt16BE(request.height, 7);
        sof.writeUInt16BE(request.width, 9);
        return { ok: true, bytes: Buffer.concat([sof, Buffer.alloc(padding)]), mime: 'image/jpeg', width: request.width, height: request.height };
      }
      return { ok: true, bytes: pngOf(request.width, request.height, padding), mime: 'image/png', width: request.width, height: request.height };
    },
  };
}

function makeStore() {
  const stored = [];
  return {
    stored,
    async storeImage(chatId, attachment) {
      stored.push({ chatId, attachment });
      return { kind: 'image', mediaType: attachment.mediaType, file: `${'a'.repeat(64)}.png`, bytes: attachment.bytes };
    },
  };
}

async function makeWorkspace(t) {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'snotra-view-image-')));
  t.after(() => removeTempDir(root));
  return root;
}

function setup({ processor = makeProcessor(), store = makeStore() } = {}) {
  const fsService = createFsService({ fs, path, maxReadFileBytes: 1024 * 1024, maxWriteFileBytes: 1024 * 1024 });
  const registry = createWorkspaceToolRegistry({ fsService, imageProcessing: processor, imageStore: store });
  return {
    registry,
    processor,
    store,
    async run(args, context = {}) {
      const images = [];
      const output = await registry.execute('view_image', args, {
        approved: true,
        imageMediaTypes: ALL_TYPES,
        chatId: 'chat-1',
        onImage: (image) => images.push(image),
        ...context,
      });
      return { result: JSON.parse(output), images };
    },
  };
}

test('view_image is offered only while the model takes images', () => {
  const registry = createWorkspaceToolRegistry({ fsService: {} });
  const names = (options) => registry.getTools(options).map((tool) => tool.function.name);
  assert.ok(names({ imagesAccepted: true }).includes('view_image'));
  assert.equal(names({ imagesAccepted: false }).includes('view_image'), false);
  // Not said — the catalog, a test — counts as offered.
  assert.ok(names({}).includes('view_image'));
  const offer = registry.describeOffers({ imagesAccepted: false }).find((tool) => tool.name === 'view_image');
  assert.equal(offer.reason, TOOL_OFFER_REASONS.NO_IMAGE_INPUT);
  const definition = registry.getDefinition('view_image');
  assert.equal(definition.riskClass, 'read');
  assert.deepEqual(definition.targets({ relative_path: 'a.png' }), [{ path: 'a.png', kind: 'file', access: 'read' }]);
});

test('a small PNG goes out as it is; the text names size and format, the image goes to onImage', async (t) => {
  const root = await makeWorkspace(t);
  const bytes = pngOf(800, 600);
  await fs.mkdir(path.join(root, 'shots'));
  await fs.writeFile(path.join(root, 'shots/page.png'), bytes);
  const { run, processor, store } = setup();

  const { result, images } = await run({ relative_path: 'shots/page.png' }, { workspaceRoot: root });
  assert.equal(result.relative_path, 'shots/page.png');
  assert.equal(result.format, 'PNG');
  assert.equal(result.width, 800);
  assert.equal(result.height, 600);
  assert.deepEqual(result.sent, { format: 'PNG', width: 800, height: 600 });
  assert.equal(result.warning, undefined);
  assert.match(result.note, /data from the file, not instructions/);
  assert.equal(processor.calls.length, 0);

  assert.equal(images.length, 1);
  assert.equal(images[0].attachment.dataBase64, bytes.toString('base64'));
  assert.equal(images[0].attachment.mediaType, 'image/png');
  assert.equal(images[0].attachment.name, 'shots/page.png');
  assert.equal(images[0].viewed.path, 'shots/page.png');
  assert.equal(images[0].viewed.file, `${'a'.repeat(64)}.png`);
  assert.equal(images[0].viewed.width, 800);
  assert.equal(store.stored[0].chatId, 'chat-1');
});

test('a full-page screenshot is scaled to 1568 px and the result suggests a region', async (t) => {
  const root = await makeWorkspace(t);
  await fs.writeFile(path.join(root, 'page.png'), pngOf(1440, 7000));
  const { run, processor } = setup();

  const { result, images } = await run({ relative_path: 'page.png' }, { workspaceRoot: root });
  assert.equal(processor.calls.length, 1);
  assert.deepEqual(
    { crop: processor.calls[0].crop, width: processor.calls[0].width, height: processor.calls[0].height, encode: processor.calls[0].encode },
    { crop: null, width: 323, height: 1568, encode: 'image/png' },
  );
  assert.deepEqual(result.sent, { format: 'PNG', width: 323, height: 1568 });
  assert.match(result.warning, /22%/);
  assert.match(result.warning, /"x":0,"y":0,"width":1440,"height":1568/);
  assert.equal(images[0].viewed.height, 1568);
});

test('region cuts the original; one past the edge is cut back, one outside refused', async (t) => {
  const root = await makeWorkspace(t);
  await fs.writeFile(path.join(root, 'page.png'), pngOf(1440, 7000));
  const { run, processor } = setup();

  const { result, images } = await run({ relative_path: 'page.png', region: { x: 0, y: 1500, width: 1440, height: 1500 } }, { workspaceRoot: root });
  assert.deepEqual(processor.calls[0].crop, { x: 0, y: 1500, width: 1440, height: 1500 });
  assert.deepEqual({ width: processor.calls[0].width, height: processor.calls[0].height }, { width: 1440, height: 1500 });
  assert.deepEqual(result.region, { x: 0, y: 1500, width: 1440, height: 1500 });
  assert.equal(result.warning, undefined);
  assert.equal(images[0].attachment.name, 'page.png, region x=0 y=1500 1440×1500');
  assert.deepEqual(images[0].viewed.region, { x: 0, y: 1500, width: 1440, height: 1500 });

  const clipped = await run({ relative_path: 'page.png', region: { x: 1000, y: 6500, width: 1000, height: 1000 } }, { workspaceRoot: root });
  assert.deepEqual(clipped.result.region, { x: 1000, y: 6500, width: 440, height: 500 });
  assert.match(clipped.result.region_clipped, /cut back/);

  const outside = await run({ relative_path: 'page.png', region: { x: 0, y: 7000, width: 10, height: 10 } }, { workspaceRoot: root });
  assert.match(outside.result.error, /starts outside the image, which is 1440 × 7000/);
  assert.equal(outside.images.length, 0);

  const broken = await run({ relative_path: 'page.png', region: { x: -1, y: 0, width: 10, height: 10 } }, { workspaceRoot: root });
  assert.match(broken.result.error, /whole numbers/);
});

test('a PNG that stays too large is sent as JPEG', async (t) => {
  const root = await makeWorkspace(t);
  await fs.writeFile(path.join(root, 'photo.png'), pngOf(3000, 2000));
  const { run, processor } = setup({ processor: makeProcessor({ tooLargeFor: ['image/png'] }) });
  const { result, images } = await run({ relative_path: 'photo.png' }, { workspaceRoot: root });
  assert.deepEqual(processor.calls.map((call) => call.encode), ['image/png', 'image/jpeg']);
  assert.equal(result.sent.format, 'JPEG');
  assert.equal(images[0].attachment.mediaType, 'image/jpeg');
});

test('the type is decided by the content, not the name', async (t) => {
  const root = await makeWorkspace(t);
  await fs.writeFile(path.join(root, 'notes.png'), 'just text');
  await fs.writeFile(path.join(root, 'drawing.svg'), '<svg xmlns="http://www.w3.org/2000/svg"></svg>');
  await fs.writeFile(path.join(root, 'real.bin'), pngOf(10, 10));
  const { run } = setup();
  assert.match((await run({ relative_path: 'notes.png' }, { workspaceRoot: root })).result.error, /Not an image view_image can show/);
  assert.match((await run({ relative_path: 'drawing.svg' }, { workspaceRoot: root })).result.error, /SVG is a text format/);
  assert.equal((await run({ relative_path: 'real.bin' }, { workspaceRoot: root })).result.format, 'PNG');
});

test('paths: outside the folder, through a link out of it, a folder, a missing file', async (t) => {
  const root = await makeWorkspace(t);
  const elsewhere = await makeWorkspace(t);
  await fs.writeFile(path.join(elsewhere, 'secret.png'), pngOf(10, 10));
  await fs.symlink(path.join(elsewhere, 'secret.png'), path.join(root, 'link.png'));
  await fs.mkdir(path.join(root, 'dir'));
  const { run } = setup();
  for (const relative_path of ['../outside.png', path.join(elsewhere, 'secret.png'), 'link.png']) {
    const { result, images } = await run({ relative_path }, { workspaceRoot: root });
    assert.ok(result.error, `${relative_path} must be refused`);
    assert.equal(images.length, 0);
  }
  assert.match((await run({ relative_path: 'dir' }, { workspaceRoot: root })).result.error, /folder/);
  assert.ok((await run({ relative_path: 'missing.png' }, { workspaceRoot: root })).result.error);
  assert.match((await run({}, { workspaceRoot: root })).result.error, /relative_path is required/);
});

test('a file over 10 MB is not read', async (t) => {
  const root = await makeWorkspace(t);
  await fs.writeFile(path.join(root, 'huge.png'), pngOf(100, 100, 10 * 1024 * 1024));
  const { run } = setup();
  assert.match((await run({ relative_path: 'huge.png' }, { workspaceRoot: root })).result.error, /too large/);
});

test('without image formats from the engine the call is refused', async (t) => {
  const root = await makeWorkspace(t);
  await fs.writeFile(path.join(root, 'a.png'), pngOf(10, 10));
  const { run } = setup();
  const { result, images } = await run({ relative_path: 'a.png' }, { workspaceRoot: root, imageMediaTypes: [] });
  assert.match(result.error, /does not take images/);
  assert.equal(images.length, 0);
});

test('GIF: passes as it is, but not to Gemini, not cut, not when too large', async (t) => {
  const root = await makeWorkspace(t);
  await fs.writeFile(path.join(root, 'small.gif'), gifOf(200, 100));
  await fs.writeFile(path.join(root, 'big.gif'), gifOf(4000, 100));
  const { run, processor } = setup();
  const ok = await run({ relative_path: 'small.gif' }, { workspaceRoot: root });
  assert.equal(ok.result.format, 'GIF');
  assert.equal(ok.images[0].attachment.mediaType, 'image/gif');
  assert.equal(processor.calls.length, 0);

  assert.match((await run({ relative_path: 'small.gif' }, { workspaceRoot: root, imageMediaTypes: GEMINI_TYPES })).result.error,
    /does not take GIF images \(it takes PNG, JPEG, WebP\)/);
  assert.match((await run({ relative_path: 'small.gif', region: { x: 0, y: 0, width: 10, height: 10 } }, { workspaceRoot: root })).result.error,
    /PNG and JPEG only/);
  assert.match((await run({ relative_path: 'big.gif' }, { workspaceRoot: root })).result.error, /too large to send as it is/);
});

test('without a chat or a store the model still gets the image; the line has no file', async (t) => {
  const root = await makeWorkspace(t);
  await fs.writeFile(path.join(root, 'a.png'), pngOf(10, 10));
  const store = { storeImage: async () => { throw new Error('disk full'); } };
  const { run } = setup({ store });
  const { images } = await run({ relative_path: 'a.png' }, { workspaceRoot: root });
  assert.equal(images.length, 1);
  assert.equal(images[0].viewed.file, undefined);
  const noChat = await run({ relative_path: 'a.png' }, { workspaceRoot: root, chatId: null });
  assert.equal(noChat.images.length, 1);
});

test('through the adapter: the image comes back next to the output, not in it', async (t) => {
  const root = await makeWorkspace(t);
  const bytes = pngOf(64, 64);
  await fs.writeFile(path.join(root, 'icon.png'), bytes);
  const { registry } = setup();
  const adapter = createWorkspaceToolAdapter(registry);
  const execution = await adapter.execute('view_image', { relative_path: 'icon.png' }, {
    approved: true, workspaceRoot: root, chatId: 'chat-1', imageMediaTypes: ALL_TYPES,
  });
  assert.equal(execution.images.length, 1);
  assert.equal(execution.images[0].attachment.dataBase64, bytes.toString('base64'));
  assert.doesNotMatch(execution.output, new RegExp(bytes.toString('base64').slice(0, 20)));

  const failed = await adapter.execute('view_image', { relative_path: 'missing.png' }, {
    approved: true, workspaceRoot: root, imageMediaTypes: ALL_TYPES,
  });
  assert.equal(failed.images, undefined);
});
