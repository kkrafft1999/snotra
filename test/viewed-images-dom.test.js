// The chips of images the model looked at, under the tool log (#1478), on a
// real DOM. How they look is left to the look script
// (e2e/manual-view-image.mjs); here the structure counts.

const test = require('node:test');
const assert = require('node:assert/strict');
const { importRenderer, setupRendererDom } = require('./helpers/dom.js');

const PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

async function withDom(fn) {
  const dom = setupRendererDom();
  try {
    const view = await importRenderer('chat', 'viewedImages.js');
    await fn(view, dom);
  } finally {
    dom.cleanup();
  }
}

function message({ changes = false } = {}) {
  const li = document.createElement('li');
  const log = document.createElement('details');
  log.className = 'chat-tool-log';
  const answer = document.createElement('div');
  answer.className = 'chat-md';
  li.append(log);
  if (changes) {
    const strip = document.createElement('div');
    strip.className = 'chat-changes';
    li.append(strip);
  }
  li.append(answer);
  document.body.append(li);
  return li;
}

function makeApi(missing = new Set()) {
  const reads = [];
  return {
    reads,
    async readChatAttachment(chatId, file) {
      reads.push(`${chatId}/${file}`);
      if (missing.has(file)) return { ok: false, reason: 'not-found' };
      return { ok: true, mediaType: 'image/png', dataBase64: PNG_B64 };
    },
  };
}

const SHOT = { kind: 'image', mediaType: 'image/png', path: 'shots/page.png', file: 'a1b2c3d4e5f6a7b8a1b2c3d4e5f6a7b8.png', width: 1440, height: 900 };
const CROP = {
  kind: 'image', mediaType: 'image/png', path: 'shots/long.png', file: 'b1b2c3d4e5f6a7b8a1b2c3d4e5f6a7b8.png',
  width: 1440, height: 1200, region: { x: 0, y: 2000, width: 1440, height: 1200 },
};

test('every image of every step is collected, the same file looked at twice stays twice', async () => {
  await withDom(({ viewedImagesOf }) => {
    const images = viewedImagesOf([
      { line: 'read a.md' },
      { line: 'Image shots/page.png viewed', images: [SHOT] },
      'old string entry',
      { line: 'Image shots/page.png viewed', images: [{ ...SHOT, file: 'c1b2c3d4e5f6a7b8a1b2c3d4e5f6a7b8.png' }] },
      { line: 'broken', images: [{ path: 'x.png' }] },
    ]);
    assert.equal(images.length, 2);
    assert.deepEqual(images.map((image) => image.file), ['a1b2c3d4e5f6a7b8a1b2c3d4e5f6a7b8.png', 'c1b2c3d4e5f6a7b8a1b2c3d4e5f6a7b8.png']);
  });
});

test('the chips stand under the changed files, name the file and load what the model saw', async () => {
  await withDom(async ({ syncViewedImages }) => {
    const li = message({ changes: true });
    const api = makeApi();
    const opened = [];
    await syncViewedImages(li, [SHOT, CROP], { api, chatId: 'chat-1', onOpen: (p) => opened.push(p) });
    const strip = li.querySelector(':scope > .chat-viewed');
    assert.ok(strip, 'strip drawn');
    assert.equal(strip.previousElementSibling.className, 'chat-changes');
    assert.equal(strip.getAttribute('role'), 'group');
    assert.equal(strip.getAttribute('aria-label'), 'Images the model looked at');
    assert.equal(strip.querySelector('.chat-viewed-lead').textContent, 'Viewed:');
    const chips = [...strip.querySelectorAll('button.chat-viewed-image')];
    assert.equal(chips.length, 2);
    assert.equal(chips[0].querySelector('.chat-viewed-name').textContent, 'page.png');
    assert.equal(chips[0].querySelector('.chat-viewed-meta').textContent, '1440 × 900');
    assert.equal(chips[0].getAttribute('aria-label'), 'Open shots/page.png in the preview (1440 × 900)');
    assert.equal(chips[1].querySelector('.chat-viewed-meta').textContent, 'region 1440 × 1200');
    assert.equal(chips[1].title, 'shots/long.png, region x=0 y=2000 1440×1200');
    const thumb = chips[0].querySelector('img.chat-viewed-thumb');
    assert.ok(thumb, 'thumbnail loaded');
    assert.equal(thumb.getAttribute('alt'), '');
    assert.ok(thumb.getAttribute('src').startsWith('data:image/png;base64,'));
    assert.deepEqual(api.reads, ['chat-1/a1b2c3d4e5f6a7b8a1b2c3d4e5f6a7b8.png', 'chat-1/b1b2c3d4e5f6a7b8a1b2c3d4e5f6a7b8.png']);
    chips[1].click();
    assert.deepEqual(opened, ['shots/long.png']);
  });
});

test('without a stored copy the chip keeps its place with an icon', async () => {
  await withDom(async ({ syncViewedImages }) => {
    const li = message();
    const api = makeApi(new Set([SHOT.file]));
    const { file, ...withoutFile } = CROP;
    void file;
    await syncViewedImages(li, [SHOT, withoutFile], { api, chatId: 'chat-2' });
    const strip = li.querySelector(':scope > .chat-viewed');
    assert.equal(strip.previousElementSibling.className, 'chat-tool-log');
    const chips = [...strip.querySelectorAll('.chat-viewed-image')];
    assert.equal(chips.length, 2);
    for (const chip of chips) {
      assert.equal(!!chip.querySelector('img'), false);
      assert.equal(!!chip.querySelector('.chat-viewed-thumb--none svg[aria-hidden="true"]'), true);
    }
    assert.deepEqual(api.reads, ['chat-2/a1b2c3d4e5f6a7b8a1b2c3d4e5f6a7b8.png'], 'no read for an image without a file');
  });
});

test('a redraw with the same images keeps the strip, a message without them loses it', async () => {
  await withDom(async ({ syncViewedImages }) => {
    const li = message();
    const api = makeApi();
    await syncViewedImages(li, [SHOT], { api, chatId: 'chat-3' });
    const first = li.querySelector('.chat-viewed');
    // The changed files arrive later: the chips move under them.
    const changes = document.createElement('div');
    changes.className = 'chat-changes';
    li.querySelector('.chat-tool-log').after(changes);
    await syncViewedImages(li, [SHOT], { api, chatId: 'chat-3' });
    assert.equal(li.querySelector('.chat-viewed'), first, 'same element');
    assert.equal(first.previousElementSibling, changes);
    assert.equal(api.reads.length, 1, 'loaded once');
    await syncViewedImages(li, [], { api, chatId: 'chat-3' });
    assert.equal(li.querySelector('.chat-viewed'), null);
  });
});

test('a new image redraws the strip from the thumbnails already loaded', async () => {
  await withDom(async ({ syncViewedImages }) => {
    const li = message();
    const api = makeApi();
    await syncViewedImages(li, [SHOT], { api, chatId: 'chat-4' });
    await syncViewedImages(li, [SHOT, CROP], { api, chatId: 'chat-4' });
    assert.equal(li.querySelectorAll('.chat-viewed').length, 1);
    assert.equal(li.querySelectorAll('.chat-viewed img.chat-viewed-thumb').length, 2);
    assert.deepEqual(api.reads, ['chat-4/a1b2c3d4e5f6a7b8a1b2c3d4e5f6a7b8.png', 'chat-4/b1b2c3d4e5f6a7b8a1b2c3d4e5f6a7b8.png']);
  });
});
