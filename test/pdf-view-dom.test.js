// PDFs in the content pane (#346), mounted by the real host against the real
// markup. pdf.js itself is replaced: happy-dom has neither a canvas that draws
// nor a worker, and what pdf.js does with a real file is the smoke test's
// question (e2e/smoke.test.mjs). What is tested here is everything around
// it: the channel, the header tools, every state, the password flow, zoom and
// paging, and letting go of the document.
//
// Without IntersectionObserver the view draws the first two pages, as a
// viewport would show them; the tests rely on that.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { RENDERER_DIR, importRenderer, setupRendererDom, flush } = require('./helpers/dom.js');

const item = (name, extra = {}) => ({ path: `/ws/${name}`, name, size: 4096, modified: 1, ...extra });
const pdfBytes = (extra = {}) => ({ ok: true, bytes: new Uint8Array([37, 80, 68, 70, 45]), size: 13312, mtimeMs: 1, ...extra });

/** A pdf.js document stand-in: A4 pages that "render" at once. */
function fakeDocument({ pages = 3, failPage = null, unreadablePage = null, sizes = {}, annotations = {} } = {}) {
  const renders = [];
  const cleanups = [];
  return {
    numPages: pages,
    renders,
    cleanups,
    async getPage(n) {
      if (n === unreadablePage) throw new Error('Invalid page request.');
      const size = sizes[n] ?? { width: 595, height: 842 };
      return {
        cleanup: () => {
          cleanups.push(n);
          return true;
        },
        getViewport: ({ scale }) => ({
          width: size.width * scale,
          height: size.height * scale,
          convertToViewportPoint: (x, y) => [x * scale, (size.height - y) * scale],
        }),
        getAnnotations: async () => {
          const found = annotations[n];
          if (found instanceof Error) throw found;
          return found ?? [];
        },
        render: ({ canvas, viewport }) => {
          renders.push({ page: n, width: canvas.width, scale: viewport.width / size.width });
          return {
            promise: n === failPage ? Promise.reject(new Error('bad page')) : Promise.resolve(),
            cancel() {},
          };
        },
      };
    },
  };
}

async function mountPane(t, { pdfs = {}, open, view = {}, api: extraApi = {} } = {}) {
  const dom = setupRendererDom();
  const { createFileViewHost } = await importRenderer('file-views', 'host.js');
  const { createFileViewRegistry } = await importRenderer('file-views', 'registry.js');
  const { createPdfView } = await importRenderer('file-views', 'pdf-view.js');
  const calls = { pdfs: [], files: [], opened: 0, destroyed: 0 };
  const openDocument = async (api, bytes, options) => {
    calls.opened += 1;
    const promise = open ? open(bytes, options, calls) : Promise.resolve(fakeDocument());
    return { promise, destroy: () => { calls.destroyed += 1; } };
  };
  const api = {
    readFile: async (p) => {
      calls.files.push(p);
      return { error: 'not text' };
    },
    readWorkspacePdf: async (p) => {
      calls.pdfs.push(p);
      const entry = pdfs[p];
      if (typeof entry === 'function') return entry();
      return entry ?? { ok: false, reason: 'not-found' };
    },
    ...extraApi,
  };
  const host = createFileViewHost({
    api,
    registry: createFileViewRegistry([createPdfView({ openDocument, ...view })]),
    getWorkspaceRoot: () => '/ws',
  });
  t.after(() => {
    host.dispose();
    dom.cleanup();
  });
  return { host, calls, pdfs };
}

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];

async function settle() {
  for (let i = 0; i < 8; i += 1) await flush();
}

function message() {
  const box = $('.pdf-view__message');
  if (!box || box.hidden) return null;
  return {
    title: box.querySelector('.pdf-view__message-title')?.textContent ?? '',
    detail: box.querySelector('.pdf-view__message-detail')?.textContent ?? '',
  };
}

function press(el, key) {
  el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
}

/**
 * A protected PDF whose password nobody enters: pdf.js asks and then waits,
 * as it does — its promise only settles in destroy(), and the stand-in's
 * destroy does not do that, so nothing but the view can end the wait.
 */
const askAndWait = (bytes, { onPassword }) => new Promise(() => {
  queueMicrotask(() => onPassword(() => {}, 'need'));
});

/** Whether a promise settles within a few turns of the event loop. */
async function settlesSoon(promise) {
  let settled = false;
  promise.then(() => { settled = true; }, () => { settled = true; });
  await settle();
  return settled;
}

/** An IntersectionObserver the test drives: happy-dom has none. */
function fakeIntersectionObserver(t) {
  const observers = [];
  globalThis.IntersectionObserver = class {
    constructor(callback) {
      this.callback = callback;
      observers.push(this);
    }

    observe() {}

    disconnect() {
      this.callback = null;
    }
  };
  t.after(() => { delete globalThis.IntersectionObserver; });
  return {
    report(entries) {
      observers.findLast((o) => o.callback)?.callback(entries.map(([n, isIntersecting]) => ({
        target: $(`.pdf-page[data-page="${n}"]`),
        isIntersecting,
      })));
    },
  };
}

/** A ResizeObserver the test drives, for the fit-width re-layout. */
function fakeResizeObserver() {
  const observers = [];
  globalThis.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
      observers.push(this);
    }

    observe() {}

    disconnect() {}
  };
  return { resize: () => observers.forEach((o) => o.callback([])) };
}

test('a PDF comes through fs:readWorkspacePdf, never as text, and shows its pages', async (t) => {
  const { host, calls } = await mountPane(t, { pdfs: { '/ws/spec.pdf': pdfBytes() } });
  assert.equal(await host.open(item('spec.pdf')), true);
  await settle();

  assert.equal($('#preview-body > .file-view').dataset.view, 'pdf');
  assert.deepEqual(calls.pdfs, ['/ws/spec.pdf']);
  assert.deepEqual(calls.files, [], 'the host does not read a PDF as text');
  assert.equal($('.pdf-view').hidden, false);
  assert.equal($('.pdf-view').getAttribute('aria-label'), 'spec.pdf');
  assert.equal($$('.pdf-page').length, 3, 'a placeholder per page from the start');
  assert.deepEqual($$('.pdf-page').map((p) => p.getAttribute('aria-label')), ['Page 1 of 3', 'Page 2 of 3', 'Page 3 of 3']);
  assert.deepEqual($$('.pdf-page canvas').map((c) => c.closest('.pdf-page').dataset.page), ['1', '2']);
  assert.equal($('#preview-meta').textContent, '13.0 KB · 3 pages');
});

test('the header carries page and zoom, labelled for a screen reader', async (t) => {
  const { host } = await mountPane(t, { pdfs: { '/ws/spec.pdf': pdfBytes() } });
  await host.open(item('spec.pdf'));
  await settle();

  const tools = $('#preview-tools');
  assert.equal(tools.hidden, false);
  const [pager, zoom] = [...tools.children];
  assert.equal(pager.getAttribute('aria-label'), 'Page');
  assert.equal(zoom.getAttribute('aria-label'), 'Zoom');
  assert.equal($('.pdf-tools__page').value, '1');
  assert.equal($('.pdf-tools__page').getAttribute('aria-label'), 'Go to page, 1 to 3');
  assert.equal($('.pdf-tools__total').textContent, '/ 3');
  assert.equal($('.pdf-tools__prev').disabled, true);
  assert.equal($('.pdf-tools__next').disabled, false);
  assert.equal($('.pdf-tools__prev').getAttribute('aria-label'), 'Previous page');
  assert.equal($('.pdf-tools__zoom-in').getAttribute('aria-label'), 'Zoom in');
  assert.equal($('.pdf-tools__fit').textContent, 'Width');
  assert.equal($('.pdf-tools__fit').getAttribute('aria-pressed'), 'true', 'fit width is the start');
  assert.ok($$('#preview-tools button').every((b) => b.type === 'button'));
});

test('paging by button and by the page field, clamped to the document', async (t) => {
  const { host } = await mountPane(t, { pdfs: { '/ws/spec.pdf': pdfBytes() } });
  await host.open(item('spec.pdf'));
  await settle();

  $('.pdf-tools__next').click();
  assert.equal($('.pdf-tools__page').value, '2');
  assert.equal($('.pdf-tools__prev').disabled, false);

  const field = $('.pdf-tools__page');
  field.value = '99';
  press(field, 'Enter');
  assert.equal(field.value, '3', 'past the end means the last page');
  assert.equal($('.pdf-tools__next').disabled, true);

  field.value = 'abc';
  press(field, 'Enter');
  assert.equal(field.value, '3', 'nonsense changes nothing');

  press($('.pdf-view'), 'Home');
  assert.equal(field.value, '1');
  press($('.pdf-view'), 'End');
  assert.equal(field.value, '3');
});

test('zoom steps from the fitted width, and Width returns to it', async (t) => {
  const { host } = await mountPane(t, { pdfs: { '/ws/spec.pdf': pdfBytes() } });
  await host.open(item('spec.pdf'));
  await settle();
  const view = $('.pdf-view');
  Object.defineProperty(view, 'clientWidth', { configurable: true, value: 840 });
  $('.pdf-tools__fit').click();
  await settle();
  // 840 − 2 × 20 padding = 800 px for 595 pt at 96/72 px per pt.
  assert.equal($('.pdf-tools__zoom').textContent, '101 %');
  assert.equal($('.pdf-page').style.width, '800px');

  $('.pdf-tools__zoom-in').click();
  await settle();
  assert.equal($('.pdf-tools__zoom').textContent, '110 %');
  assert.equal($('.pdf-tools__fit').getAttribute('aria-pressed'), 'false');
  assert.equal($('.pdf-page').style.width, '873px');

  $('.pdf-tools__zoom-out').click();
  $('.pdf-tools__zoom-out').click();
  await settle();
  assert.equal($('.pdf-tools__zoom').textContent, '90 %');

  press(view, '=');
  assert.equal($('.pdf-tools__zoom').textContent, '90 %', 'without Cmd/Ctrl a key is just a key');
  view.dispatchEvent(new KeyboardEvent('keydown', { key: '=', ctrlKey: true, bubbles: true }));
  assert.equal($('.pdf-tools__zoom').textContent, '100 %');
  view.dispatchEvent(new KeyboardEvent('keydown', { key: '0', metaKey: true, bubbles: true }));
  assert.equal($('.pdf-tools__zoom').textContent, '101 %');
  assert.equal($('.pdf-tools__fit').getAttribute('aria-pressed'), 'true');
});

test('every reason from the main process becomes a sentence, and the tools go away', async (t) => {
  const cases = [
    [{ ok: false, reason: 'too-large', size: 73 * 1024 * 1024 }, 'Too large to preview', /up to 50\.0\u00a0MB are shown; this file has 73\.0\u00a0MB/],
    [{ ok: false, reason: 'not-pdf' }, 'Not a PDF', /does not start like a PDF/],
    [{ ok: false, reason: 'not-found' }, 'The file cannot be read', /gone/],
    [{ ok: false, reason: 'outside-workspace' }, 'Outside the open folder', /points out of the open folder/],
  ];
  for (const [answer, title, detail] of cases) {
    const { host, calls } = await mountPane(t, { pdfs: { '/ws/x.pdf': answer } });
    await host.open(item('x.pdf'));
    await settle();
    assert.equal(message()?.title, title, answer.reason);
    assert.match(message().detail, detail, answer.reason);
    assert.equal($('.pdf-view__message').getAttribute('role'), 'status');
    assert.equal($('.pdf-view').hidden, true);
    assert.equal($('#preview-tools').hidden, true);
    assert.equal(calls.opened, 0, 'pdf.js is never asked');
    host.dispose();
  }
});

test('a file pdf.js cannot read says so', async (t) => {
  const { host } = await mountPane(t, {
    pdfs: { '/ws/cut.pdf': pdfBytes() },
    open: () => Promise.reject(Object.assign(new Error('Invalid PDF structure.'), { name: 'InvalidPDFException' })),
  });
  await host.open(item('cut.pdf'));
  await settle();
  assert.equal(message()?.title, 'Not a readable PDF');
  assert.equal($('#preview-tools').hidden, true);
});

test('a protected PDF asks for its password, says when it is wrong, and opens with the right one', async (t) => {
  const tried = [];
  const { host } = await mountPane(t, {
    pdfs: { '/ws/nda.pdf': pdfBytes() },
    open: (bytes, { onPassword }) => new Promise((resolve) => {
      const ask = (reason) => onPassword((password) => {
        tried.push(password);
        if (password === 'secret') resolve(fakeDocument({ pages: 1 }));
        else queueMicrotask(() => ask('incorrect'));
      }, reason);
      queueMicrotask(() => ask('need'));
    }),
  });
  await host.open(item('nda.pdf'));
  await settle();

  const form = $('.pdf-view__password');
  assert.ok(form, 'the form stands in the column');
  assert.equal($('.pdf-view__message').getAttribute('role'), 'group');
  assert.equal(form.getAttribute('aria-label'), 'Password protected');
  const input = $('.pdf-view__password-input');
  assert.equal(input.type, 'password');
  assert.equal(input.getAttribute('aria-label'), 'Password');
  assert.equal(document.activeElement, input, 'the field has the focus');
  assert.equal($('.pdf-view__password-feedback').textContent, '');

  form.dispatchEvent(new Event('submit', { cancelable: true }));
  assert.deepEqual(tried, [], 'an empty field sends nothing');

  input.value = 'wrong';
  form.dispatchEvent(new Event('submit', { cancelable: true }));
  await settle();
  assert.deepEqual(tried, ['wrong']);
  assert.equal($('.pdf-view__password-feedback').textContent, 'That password is not right.');
  assert.equal($('.pdf-view__password-input').getAttribute('aria-invalid'), 'true');
  assert.equal(document.activeElement, $('.pdf-view__password-input'), 'after the own wrong try the field has the focus again');

  $('.pdf-view__password-input').value = 'secret';
  $('.pdf-view__password').dispatchEvent(new Event('submit', { cancelable: true }));
  await settle();
  assert.deepEqual(tried, ['wrong', 'secret']);
  assert.equal(message(), null);
  assert.equal($('.pdf-view').hidden, false);
  assert.equal($$('.pdf-page').length, 1);
});

test('a refresh with unchanged bytes keeps the document; a change reopens it and lets go of the old one', async (t) => {
  const { host, calls, pdfs } = await mountPane(t, { pdfs: { '/ws/spec.pdf': pdfBytes() } });
  await host.open(item('spec.pdf'));
  await settle();
  $('.pdf-tools__next').click();

  await host.refresh('/ws/spec.pdf');
  await settle();
  assert.equal(calls.pdfs.length, 2, 'read again');
  assert.equal(calls.opened, 1, 'but not reopened');

  pdfs['/ws/spec.pdf'] = pdfBytes({ mtimeMs: 2 });
  await host.refresh('/ws/spec.pdf');
  await settle();
  assert.equal(calls.opened, 2);
  assert.equal(calls.destroyed, 1, 'the old document is destroyed');
  assert.equal($('.pdf-tools__page').value, '2', 'the page is kept');
});

test('leaving the file destroys the document and its worker', async (t) => {
  const { host, calls } = await mountPane(t, { pdfs: { '/ws/spec.pdf': pdfBytes() } });
  await host.open(item('spec.pdf'));
  await settle();
  await host.close();
  assert.equal(calls.destroyed, 1);
});

test('leaving a protected PDF at the password prompt destroys the load that waits for it, once', async (t) => {
  const { host, calls } = await mountPane(t, { pdfs: { '/ws/nda.pdf': pdfBytes() }, open: askAndWait });
  await host.open(item('nda.pdf'));
  await settle();
  assert.ok($('.pdf-view__password'));
  assert.equal(calls.destroyed, 0);

  await host.close();
  assert.equal(calls.destroyed, 1, 'the pending load and its worker are let go of');
  host.dispose();
  assert.equal(calls.destroyed, 1, 'and only once');
});

test('a refresh at the password prompt with unchanged bytes opens nothing; what is typed and the focus stay', async (t) => {
  const { host, calls } = await mountPane(t, { pdfs: { '/ws/nda.pdf': pdfBytes() }, open: askAndWait });
  await host.open(item('nda.pdf'));
  await settle();
  const input = $('.pdf-view__password-input');
  input.value = 'half-typ';
  // The user has moved on to the chat composer meanwhile.
  const composer = document.getElementById('chat-input');
  composer.focus();

  assert.equal(await settlesSoon(host.refresh('/ws/nda.pdf')), true, 'the refresh does not wait for the password');
  assert.equal(calls.pdfs.length, 2, 'read again');
  assert.equal(calls.opened, 1, 'but not reopened');
  assert.equal($('.pdf-view__password-input'), input, 'the form is not rebuilt');
  assert.equal(input.value, 'half-typ');
  assert.equal(document.activeElement, composer, 'the focus stays where the user is');
});

test('new bytes at the password prompt reopen without waiting for the user, and without taking the focus', async (t) => {
  const { host, calls, pdfs } = await mountPane(t, { pdfs: { '/ws/nda.pdf': pdfBytes() }, open: askAndWait });
  await host.open(item('nda.pdf'));
  await settle();
  $('.pdf-view__password-input').value = 'half';
  const composer = document.getElementById('chat-input');
  composer.focus();

  pdfs['/ws/nda.pdf'] = pdfBytes({ mtimeMs: 2 });
  assert.equal(await settlesSoon(host.refresh('/ws/nda.pdf')), true, 'the tree does not wait at the prompt');
  assert.equal(calls.opened, 2);
  assert.equal(calls.destroyed, 1, 'the load it supersedes is destroyed');
  assert.equal($('.pdf-view__password-input').value, 'half', 'what is typed is kept');
  assert.equal(document.activeElement, composer);
});

test('a language switch at the password prompt keeps what is typed, and the focus where it is', async (t) => {
  const { host } = await mountPane(t, { pdfs: { '/ws/nda.pdf': pdfBytes() }, open: askAndWait });
  const { setLocale } = await importRenderer('i18n.js');
  t.after(() => setLocale('en', { force: true }));
  await host.open(item('nda.pdf'));
  await settle();
  $('.pdf-view__password-input').value = 'half';
  const composer = document.getElementById('chat-input');
  composer.focus();

  setLocale('de', { force: true });
  assert.equal($('.pdf-view__password-submit').textContent, 'Öffnen');
  assert.equal($('.pdf-view__password-input').value, 'half');
  assert.equal(document.activeElement, composer);

  $('.pdf-view__password-input').focus();
  setLocale('en', { force: true });
  assert.equal(document.activeElement, $('.pdf-view__password-input'), 'a focus in the form stays in it');
});

test('host.refresh() settles once the view is left, whatever pdf.js does', async (t) => {
  let opens = 0;
  const { host, calls, pdfs } = await mountPane(t, {
    pdfs: { '/ws/nda.pdf': pdfBytes() },
    // First the prompt; then, for the changed file, a pdf.js that neither
    // asks nor answers.
    open: (bytes, options) => {
      opens += 1;
      return opens === 1 ? askAndWait(bytes, options) : new Promise(() => {});
    },
  });
  await host.open(item('nda.pdf'));
  await settle();

  pdfs['/ws/nda.pdf'] = pdfBytes({ mtimeMs: 2 });
  const refreshing = host.refresh('/ws/nda.pdf');
  assert.equal(await settlesSoon(refreshing), false, 'still opening');
  await host.close();
  assert.equal(await settlesSoon(refreshing), true, 'the tree chain goes on');
  assert.equal(calls.destroyed, 2, 'both loads are let go of');
});

test('a page lets go of what pdf.js decoded when it leaves the render window, and on a zoom', async (t) => {
  const pdf = fakeDocument({ pages: 5 });
  const { host } = await mountPane(t, { pdfs: { '/ws/spec.pdf': pdfBytes() }, open: () => Promise.resolve(pdf) });
  const viewport = fakeIntersectionObserver(t);
  await host.open(item('spec.pdf'));
  await settle();
  viewport.report([[1, true], [2, true], [3, true]]);
  await settle();
  assert.deepEqual($$('.pdf-page canvas').map((c) => c.closest('.pdf-page').dataset.page), ['1', '2', '3']);

  viewport.report([[1, false]]);
  assert.deepEqual(pdf.cleanups, [1], 'released with its canvas');
  assert.equal($('.pdf-page[data-page="1"] canvas'), null);

  $('.pdf-tools__zoom-in').click();
  assert.deepEqual(pdf.cleanups.sort(), [1, 2, 3], 'a re-layout releases every drawn page');
});

test('a document whose first page cannot be read is let go of, and the header stays with the reason', async (t) => {
  const { host, calls } = await mountPane(t, {
    pdfs: { '/ws/cut.pdf': pdfBytes() },
    open: () => Promise.resolve(fakeDocument({ unreadablePage: 1 })),
  });
  const { setLocale } = await importRenderer('i18n.js');
  t.after(() => setLocale('en', { force: true }));
  await host.open(item('cut.pdf'));
  await settle();
  assert.equal(message()?.title, 'Not a readable PDF');
  assert.equal(calls.destroyed, 1, 'document and worker are destroyed');
  assert.equal($('#preview-meta').textContent, '13.0 KB');

  setLocale('de', { force: true });
  assert.equal(message()?.title, 'Keine lesbare PDF');
  assert.equal($('#preview-meta').textContent, '13,0 KB', 'no page count next to the reason');
});

test('a broken PDF is not opened again while its bytes stay the same', async (t) => {
  const cases = {
    'pdf.js rejects the file': () => Promise.reject(Object.assign(new Error('Invalid PDF structure.'), { name: 'InvalidPDFException' })),
    'page 1 cannot be read': () => Promise.resolve(fakeDocument({ unreadablePage: 1 })),
  };
  for (const [what, open] of Object.entries(cases)) {
    const { host, calls, pdfs } = await mountPane(t, { pdfs: { '/ws/cut.pdf': pdfBytes() }, open });
    await host.open(item('cut.pdf'));
    await settle();
    assert.equal(message()?.title, 'Not a readable PDF', what);

    await host.refresh('/ws/cut.pdf');
    await settle();
    assert.equal(calls.pdfs.length, 2, `${what}: read again`);
    assert.equal(calls.opened, 1, `${what}: but no new worker for the same bytes`);
    assert.equal(message()?.title, 'Not a readable PDF', what);

    pdfs['/ws/cut.pdf'] = pdfBytes({ mtimeMs: 2 });
    await host.refresh('/ws/cut.pdf');
    await settle();
    assert.equal(calls.opened, 2, `${what}: changed bytes are tried`);
    host.dispose();
  }
});

test('the zoom is said when the user zooms, not when the column width moves it', async (t) => {
  const { host } = await mountPane(t, { pdfs: { '/ws/spec.pdf': pdfBytes() } });
  const column = fakeResizeObserver();
  await host.open(item('spec.pdf'));
  await settle();
  const announcer = $('.pdf-view__announcer');
  assert.equal(announcer.getAttribute('role'), 'status');
  assert.equal($('.pdf-tools__zoom').getAttribute('aria-live'), 'off', 'the visible value is not a live region');

  const view = $('.pdf-view');
  Object.defineProperty(view, 'clientWidth', { configurable: true, value: 840 });
  column.resize();
  await new Promise((resolve) => setTimeout(resolve, 160));
  assert.equal($('.pdf-tools__zoom').textContent, '101 %', 'Width follows the column');
  assert.equal(announcer.textContent, '', 'and says nothing');

  $('.pdf-tools__zoom-in').click();
  assert.equal(announcer.textContent, '110 %');
  view.dispatchEvent(new KeyboardEvent('keydown', { key: '0', metaKey: true, bubbles: true }));
  assert.equal(announcer.textContent, '101 %');
});

test('a page that fails to draw says so in its own place', async (t) => {
  const { host } = await mountPane(t, {
    pdfs: { '/ws/spec.pdf': pdfBytes() },
    open: () => Promise.resolve(fakeDocument({ failPage: 2 })),
  });
  await host.open(item('spec.pdf'));
  await settle();
  const pages = $$('.pdf-page');
  assert.ok(pages[0].querySelector('canvas'));
  assert.equal(pages[1].querySelector('.pdf-page__error')?.textContent, 'This page could not be drawn.');
});

test('the view follows the interface language', async (t) => {
  const { host } = await mountPane(t, { pdfs: { '/ws/spec.pdf': pdfBytes() } });
  const { setLocale } = await importRenderer('i18n.js');
  t.after(() => setLocale('en', { force: true }));
  await host.open(item('spec.pdf'));
  await settle();
  setLocale('de', { force: true });
  assert.equal($('.pdf-tools__fit').textContent, 'Breite');
  assert.equal($('.pdf-tools__next').getAttribute('aria-label'), 'Nächste Seite');
  assert.equal($('.pdf-page').getAttribute('aria-label'), 'Seite 1 von 3');
  assert.equal($('#preview-meta').textContent, '13,0 KB · 3 Seiten');
});

test('the PDF view keeps to the tokens: ink for the paper, no amber, 32 px touch targets (#641)', () => {
  const read = (file) => fs.readFileSync(path.join(RENDERER_DIR, file), 'utf8')
    .replace(/\r\n/g, '\n')
    .replace(/\/\*[\s\S]*?\*\//g, '');
  const styles = read('styles.css');
  const tokens = read(path.join('styles', 'tokens.css'));
  const rule = (selector) => {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const found = styles.match(new RegExp(`(?:^|\\n|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`));
    assert.ok(found, `${selector} is in styles.css`);
    return found[1];
  };
  const dark = tokens.match(/\[data-theme='dark'\]\s*\{([^}]*)\}/)[1];

  // The page is white in both themes, and so must its ink be.
  assert.match(rule('.pdf-page__error'), /color:\s*var\(--ds-paper-ink\)/);
  assert.match(tokens, /--ds-paper-ink:\s*#[0-9A-Fa-f]{6};/);
  assert.doesNotMatch(dark, /--ds-paper(?:-ink)?:/, 'paper and ink do not follow the theme');

  for (const selector of ['.pdf-view__password-feedback', ".pdf-view__password-input[aria-invalid='true']"]) {
    assert.doesNotMatch(rule(selector), /--ds-warning/, `${selector}: amber means "not isolated" only`);
    assert.match(rule(selector), /var\(--ds-error\)/, selector);
  }

  assert.match(rule('.pdf-tools__button'), /min-width:\s*var\(--ds-touch-min\);/);
  assert.match(rule('.pdf-tools__button'), /\bheight:\s*var\(--ds-touch-min\);/);
  assert.match(rule('.pdf-tools__page'), /\bheight:\s*var\(--ds-touch-min\);/);
  assert.match(rule('.ds-segmented__option'), /min-height:\s*var\(--ds-touch-min\);/);
  assert.doesNotMatch(rule('.ds-segmented--compact .ds-segmented__option'), /height/,
    'the header\'s "Preview | Source" keeps the 32 px');
});

test('nextZoom walks the steps from anywhere; fitWidthZoom has no answer without a column', async () => {
  const { nextZoom, fitWidthZoom, ZOOM_STEPS } = await importRenderer('file-views', 'pdf-view.js');
  assert.equal(nextZoom(1, 1), 1.1);
  assert.equal(nextZoom(1.0084, 1), 1.1);
  assert.equal(nextZoom(1.0084, -1), 1);
  assert.equal(nextZoom(ZOOM_STEPS.at(-1), 1), ZOOM_STEPS.at(-1));
  assert.equal(nextZoom(ZOOM_STEPS[0], -1), ZOOM_STEPS[0]);
  assert.equal(Math.round(fitWidthZoom(595, 800) * 1000) / 1000, 1.008);
  assert.equal(fitWidthZoom(595, 0), null);
  assert.equal(fitWidthZoom(0, 800), null);
});

// ── Comments behind highlights and notes (#1299) ──────────────────────────

const highlight = (extra = {}) => ({
  id: '12R',
  subtype: 'Highlight',
  annotationFlags: 4,
  rect: [100, 700, 300, 720],
  titleObj: { str: 'Ada', dir: 'ltr' },
  contentsObj: { str: 'Is this still right?', dir: 'ltr' },
  modificationDate: "D:20261029143000+01'00'",
  ...extra,
});

const commentAnnotations = () => ({
  1: [
    highlight(),
    { id: '13R', subtype: 'Text', annotationFlags: 4, inReplyTo: '12R', rect: [100, 700, 120, 720], titleObj: { str: 'Grace' }, contentsObj: { str: 'Yes, checked on <b>Monday</b>.' }, modificationDate: 'D:20261030090000Z' },
    { id: '14R', subtype: 'Popup', rect: [300, 600, 500, 700], contentsObj: { str: 'Is this still right?' } },
    { id: '15R', subtype: 'Link', rect: [56, 640, 400, 670], url: 'https://example.invalid' },
    { id: '16R', subtype: 'Text', annotationFlags: 4, rect: [500, 800, 510, 810], titleObj: { str: '' }, contentsObj: { str: 'A note' } },
    { id: '17R', subtype: 'Square', annotationFlags: 2, rect: [10, 10, 50, 50], contentsObj: { str: 'hidden' } },
    { id: '18R', subtype: 'Underline', annotationFlags: 4, rect: [10, 100, 50, 110], contentsObj: { str: '   ' } },
  ],
});

test('a marking with a comment gets a button; links, popups, hidden and empty ones do not (#1299)', async (t) => {
  const { host } = await mountPane(t, {
    pdfs: { '/ws/spec.pdf': pdfBytes() },
    open: () => Promise.resolve(fakeDocument({ annotations: commentAnnotations() })),
  });
  await host.open(item('spec.pdf'));
  await settle();
  const page = $('.pdf-page[data-page="1"]');
  assert.equal(page.getAttribute('role'), 'group', 'a page with buttons inside is not an image');
  const targets = [...page.querySelectorAll('.pdf-comment-target')];
  assert.deepEqual(targets.map((b) => b.getAttribute('aria-label')), [
    'Comment by Ada, 1 reply',
    'Comment by Unknown author',
  ]);
  assert.equal(targets[0].tagName, 'BUTTON');
  assert.equal(targets[0].getAttribute('aria-expanded'), 'false');
  // No `<a>`, no element for the link at all.
  assert.equal(page.querySelector('a'), null);
  // The button lies exactly on the marking and lets the pointer through to
  // the text (#1389); the keyboard still reaches it.
  assert.ok(Number.parseFloat(targets[1].style.width) < 24, 'no enlarged area over the text');
  assert.equal(targets[1].tabIndex, 0);
});

/**
 * The comment layers at the top left of the view, so a pointer position in
 * page pixels is also one in the window, and the pointer events that a
 * press, a release and a click on the page would send.
 */
function pointerOnPages(t) {
  const proto = document.defaultView.HTMLElement.prototype;
  const original = proto.getBoundingClientRect;
  proto.getBoundingClientRect = function rectOf() {
    if (this.classList?.contains('pdf-comments')) return { left: 0, top: 0, width: 800, height: 1120, right: 800, bottom: 1120, x: 0, y: 0 };
    return original.call(this);
  };
  t.after(() => {
    proto.getBoundingClientRect = original;
  });
  const { PointerEvent, MouseEvent } = document.defaultView;
  const on = () => $('.pdf-page[data-page="1"] .pdf-page__canvas') ?? $('.pdf-page[data-page="1"]');
  const centre = (button) => ({
    x: Number.parseFloat(button.style.left) + Number.parseFloat(button.style.width) / 2,
    y: Number.parseFloat(button.style.top) + Number.parseFloat(button.style.height) / 2,
  });
  return {
    centre,
    /** Press at `from`, let go at `to`: a click when both are the same spot. */
    press(from, to = from, { detail = 1 } = {}) {
      on().dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: from.x, clientY: from.y }));
      on().dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0, detail, clientX: to.x, clientY: to.y }));
    },
    move(at, buttons = 0) {
      on().dispatchEvent(new PointerEvent('pointermove', { bubbles: true, buttons, clientX: at.x, clientY: at.y }));
    },
  };
}

test('a click on a marking opens its comment, a drag from it selects instead (#1389)', async (t) => {
  const { host } = await mountPane(t, {
    pdfs: { '/ws/spec.pdf': pdfBytes() },
    open: () => Promise.resolve(fakeDocument({ annotations: commentAnnotations() })),
  });
  await host.open(item('spec.pdf'));
  await settle();
  const pointer = pointerOnPages(t);
  const [highlight, note] = $$('.pdf-comment-target');
  const at = pointer.centre(highlight);

  // A drag that starts on the marking selects; the comment stays shut.
  pointer.press(at, { x: at.x + 30, y: at.y });
  assert.equal($('.pdf-comment'), null);
  // So does a double click, which selects a word.
  pointer.press(at, at, { detail: 2 });
  assert.equal($('.pdf-comment'), null);

  // A click without moving opens it, and a second one closes it again.
  pointer.press(at);
  assert.equal($('.pdf-comment')?.getAttribute('aria-label'), 'Comment by Ada');
  assert.equal(highlight.getAttribute('aria-expanded'), 'true');
  pointer.press(at);
  assert.equal($('.pdf-comment'), null);
  assert.equal(highlight.getAttribute('aria-expanded'), 'false');

  // A small sticky note is hit a few pixels beside it, too.
  const noteAt = pointer.centre(note);
  pointer.press({ x: noteAt.x + 10, y: noteAt.y });
  assert.equal($('.pdf-comment')?.getAttribute('aria-label'), 'Comment by Unknown author');
  // A click far from any marking closes it and opens nothing.
  pointer.press({ x: 5, y: 5 });
  assert.equal($('.pdf-comment'), null);
});

test('the marking under the pointer shows itself, but not while a selection is dragged (#1389)', async (t) => {
  const { host } = await mountPane(t, {
    pdfs: { '/ws/spec.pdf': pdfBytes() },
    open: () => Promise.resolve(fakeDocument({ annotations: commentAnnotations() })),
  });
  await host.open(item('spec.pdf'));
  await settle();
  const pointer = pointerOnPages(t);
  const [highlight] = $$('.pdf-comment-target');
  const page = $('.pdf-page[data-page="1"]');
  pointer.move(pointer.centre(highlight));
  assert.ok(highlight.classList.contains('pdf-comment-target--hover'));
  assert.ok(page.classList.contains('pdf-page--on-comment'), 'the pointer says a click opens something');
  pointer.move({ x: 5, y: 5 });
  assert.ok(!highlight.classList.contains('pdf-comment-target--hover'));
  assert.ok(!page.classList.contains('pdf-page--on-comment'));
  pointer.move(pointer.centre(highlight), 1);
  assert.ok(!highlight.classList.contains('pdf-comment-target--hover'), 'no hover during a drag');
});

test('clicking a marking opens its comment with author, date and replies, as text only (#1299)', async (t) => {
  const { host } = await mountPane(t, {
    pdfs: { '/ws/spec.pdf': pdfBytes() },
    open: () => Promise.resolve(fakeDocument({ annotations: commentAnnotations() })),
  });
  await host.open(item('spec.pdf'));
  await settle();
  const target = $('.pdf-comment-target');
  target.click();
  const popover = $('.pdf-comment');
  assert.ok(popover);
  assert.equal(popover.getAttribute('role'), 'dialog');
  assert.equal(popover.getAttribute('aria-label'), 'Comment by Ada');
  assert.equal(target.getAttribute('aria-expanded'), 'true');
  assert.equal(document.activeElement, popover);
  const entries = [...popover.querySelectorAll('.pdf-comment__entry')];
  assert.equal(entries.length, 2);
  assert.equal(entries[0].querySelector('.pdf-comment__author').textContent, 'Ada');
  assert.equal(entries[0].querySelector('.pdf-comment__text').textContent, 'Is this still right?');
  assert.equal(entries[0].querySelector('time').getAttribute('datetime'), '2026-10-29T13:30:00.000Z');
  assert.equal(entries[1].querySelector('.pdf-comment__author').textContent, 'Grace');
  // Markup in a comment is shown, never parsed.
  assert.equal(entries[1].querySelector('.pdf-comment__text').textContent, 'Yes, checked on <b>Monday</b>.');
  assert.equal(popover.querySelector('b'), null);

  // A second click on the same marking closes it.
  target.click();
  assert.equal($('.pdf-comment'), null);
  assert.equal(target.getAttribute('aria-expanded'), 'false');
});

test('Esc and the close button close the comment and give the focus back to the marking (#1299)', async (t) => {
  const { host } = await mountPane(t, {
    pdfs: { '/ws/spec.pdf': pdfBytes() },
    open: () => Promise.resolve(fakeDocument({ annotations: commentAnnotations() })),
  });
  await host.open(item('spec.pdf'));
  await settle();
  const [first, second] = $$('.pdf-comment-target');
  first.click();
  press($('.pdf-comment'), 'Escape');
  assert.equal($('.pdf-comment'), null);
  assert.equal(document.activeElement, first);

  first.click();
  $('.pdf-comment__close').click();
  assert.equal($('.pdf-comment'), null);
  assert.equal(document.activeElement, first);

  // Only one is open at a time.
  first.click();
  second.click();
  assert.equal($$('.pdf-comment').length, 1);
  assert.equal($('.pdf-comment').getAttribute('aria-label'), 'Comment by Unknown author');
  assert.equal(first.getAttribute('aria-expanded'), 'false');
});

test('a zoom draws the buttons again at the new size and closes an open comment (#1299)', async (t) => {
  const { host } = await mountPane(t, {
    pdfs: { '/ws/spec.pdf': pdfBytes() },
    open: () => Promise.resolve(fakeDocument({ annotations: commentAnnotations() })),
  });
  await host.open(item('spec.pdf'));
  await settle();
  const before = Number.parseFloat($('.pdf-comment-target').style.width);
  $('.pdf-comment-target').click();
  $('.pdf-tools__zoom-in').click();
  await settle();
  assert.equal($('.pdf-comment'), null);
  assert.equal($$('.pdf-page[data-page="1"] .pdf-comment-target').length, 2, 'drawn once, not twice');
  assert.ok(Number.parseFloat($('.pdf-comment-target').style.width) > before);
});

test('a page whose comments cannot be read is still drawn (#1299)', async (t) => {
  const { host } = await mountPane(t, {
    pdfs: { '/ws/spec.pdf': pdfBytes() },
    open: () => Promise.resolve(fakeDocument({ annotations: { 1: new Error('bad annots') } })),
  });
  await host.open(item('spec.pdf'));
  await settle();
  assert.ok($('.pdf-page[data-page="1"] canvas'));
  assert.equal($('.pdf-comment-target'), null);
});

test('the comment buttons and an open comment follow the interface language (#1299)', async (t) => {
  const { host } = await mountPane(t, {
    pdfs: { '/ws/spec.pdf': pdfBytes() },
    open: () => Promise.resolve(fakeDocument({ annotations: commentAnnotations() })),
  });
  const { setLocale } = await importRenderer('i18n.js');
  t.after(() => setLocale('en', { force: true }));
  await host.open(item('spec.pdf'));
  await settle();
  $('.pdf-comment-target').click();
  setLocale('de', { force: true });
  assert.equal($('.pdf-comment-target').getAttribute('aria-label'), 'Kommentar von Ada, 1 Antwort');
  assert.equal($('.pdf-comment').getAttribute('aria-label'), 'Kommentar von Ada');
  assert.equal($('.pdf-comment__close').getAttribute('aria-label'), 'Kommentar schließen');
  assert.equal(document.activeElement, $('.pdf-comment'), 'redrawn with the focus where it was');
});

test('commentsFromAnnotations threads replies and parsePdfDate reads PDF dates (#1299)', async () => {
  const { commentsFromAnnotations, parsePdfDate } = await importRenderer('file-views', 'pdf-comments.js');
  assert.equal(parsePdfDate('D:2026').toISOString(), '2026-01-01T00:00:00.000Z');
  assert.equal(parsePdfDate("D:20261029143000-02'30'").toISOString(), '2026-10-29T17:00:00.000Z');
  assert.equal(parsePdfDate('yesterday'), null);
  assert.equal(parsePdfDate(undefined), null);

  const found = commentsFromAnnotations([
    highlight(),
    { id: '20R', subtype: 'Text', inReplyTo: '12R', contentsObj: { str: 'second' }, modificationDate: 'D:20261031' },
    { id: '21R', subtype: 'Text', inReplyTo: '12R', contentsObj: { str: 'first' }, modificationDate: 'D:20261030' },
    { id: '22R', subtype: 'Highlight', inReplyTo: '12R', replyType: 'Group', contentsObj: { str: 'group member' } },
    { id: '23R', subtype: 'Text', inReplyTo: '99R', contentsObj: { str: 'orphan' } },
    { id: '24R', subtype: 'FreeText', rect: [0, 0, 10, 10], contentsObj: { str: 'on the page already' } },
    { id: '25R', subtype: 'Highlight', rect: [0, 0, 10, 10], contentsObj: { str: '' } },
  ]);
  assert.equal(found.length, 1);
  assert.deepEqual(found[0].replies.map((r) => r.text), ['first', 'second']);
  assert.deepEqual(commentsFromAnnotations(null), []);
});

// ── New comments (#1386) ───────────────────────────────────────────────────
//
// happy-dom lays nothing out, so the page's place and the selection's
// rectangles are given: the page at the view's top left, the selection one
// line on page 1. What pdf.js does with a real selection is the smoke
// test's; here it is the flow around it.

/** A document whose pages convert points like pdf.js, at any scale. */
function annotatableDocument() {
  const doc = fakeDocument({ pages: 2 });
  const getPage = doc.getPage.bind(doc);
  doc.getPage = async (n) => {
    const page = await getPage(n);
    const viewportAt = (scale) => ({
      width: 595 * scale,
      height: 842 * scale,
      scale,
      convertToViewportPoint: (x, y) => [x * scale, (842 - y) * scale],
      convertToPdfPoint: (x, y) => [x / scale, 842 - y / scale],
      clone: ({ scale: next }) => viewportAt(next),
    });
    page.getViewport = ({ scale }) => viewportAt(scale);
    return page;
  };
  return doc;
}

async function mountAnnotatable(t, { blocked = null, write, saveHighlight, commentAuthor = '' } = {}) {
  const saved = [];
  const writes = [];
  let version = 1;
  const pane = await mountPane(t, {
    pdfs: { '/ws/spec.pdf': () => pdfBytes({ mtimeMs: version }) },
    open: () => Promise.resolve(annotatableDocument()),
    view: {
      renderText: (page, container) => {
        const span = document.createElement('span');
        span.textContent = 'The quick brown fox';
        container.append(span);
        return { promise: Promise.resolve(), cancel() {} };
      },
      saveHighlight: saveHighlight ?? (async (doc, highlight) => {
        saved.push(highlight);
        return new Uint8Array([37, 80, 68, 70, 45, 1]);
      }),
      blockReason: async () => blocked,
    },
    api: {
      commentAccountName: async () => 'Kim Example',
      // *Settings › General › Name for comments* (#1391); empty falls back to the account.
      getUIPrefs: async () => ({ commentAuthor }),
      writeWorkspacePdf: async (p, bytes) => {
        writes.push({ path: p, bytes });
        const result = write ? write() : { ok: true, size: bytes.length, mtimeMs: 2 };
        if (result.ok) version += 1;
        return result;
      },
    },
  });
  // The page at the top left of the view; the selection's rectangle lies on
  // it, in page pixels.
  const proto = document.defaultView.HTMLElement.prototype;
  const original = proto.getBoundingClientRect;
  proto.getBoundingClientRect = function rectOf() {
    if (this.classList?.contains('pdf-page')) return { left: 0, top: 0, width: 600, height: 840, right: 600, bottom: 840, x: 0, y: 0 };
    return original.call(this);
  };
  const rangeProto = Object.getPrototypeOf(document.createRange());
  const originalRects = rangeProto.getClientRects;
  rangeProto.getClientRects = () => [{ left: 100, top: 200, width: 150, height: 14, right: 250, bottom: 214 }];
  t.after(() => {
    proto.getBoundingClientRect = original;
    rangeProto.getClientRects = originalRects;
  });
  await pane.host.open(item('spec.pdf'));
  await settle();
  return { ...pane, saved, writes };
}

function selectOnPage(n) {
  const span = $(`.pdf-page[data-page="${n}"] .pdf-text-layer span`);
  const range = document.createRange();
  range.selectNodeContents(span);
  const selection = document.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
}

function shortcut() {
  $('.pdf-view').dispatchEvent(new KeyboardEvent('keydown', { key: 'µ', code: 'KeyM', metaKey: true, altKey: true, bubbles: true }));
}

function typeComment(text) {
  const field = $('.pdf-compose textarea');
  field.value = text;
  field.dispatchEvent(new Event('input', { bubbles: true }));
  return field;
}

test('every drawn page carries a selectable text layer above its canvas', async (t) => {
  await mountAnnotatable(t);
  const layers = $$('.pdf-page .pdf-text-layer');
  assert.equal(layers.length, 2, 'one per drawn page');
  const page = $('.pdf-page[data-page="1"]');
  assert.deepEqual([...page.children].map((c) => c.className), ['pdf-page__canvas', 'pdf-text-layer']);
  assert.ok(layers[0].querySelector('.pdf-text-layer__end'), 'with the block that steadies a drag');
  assert.notEqual(layers[0].style.getPropertyValue('--total-scale-factor'), '');
});

test('a selection gets a Comment chip, and the shortcut opens the composer', async (t) => {
  await mountAnnotatable(t);
  selectOnPage(1);
  document.dispatchEvent(new Event('selectionchange'));
  await new Promise((resolve) => setTimeout(resolve, 160));
  const chip = $('.pdf-compose-chip');
  assert.equal(chip.hidden, false);
  assert.equal(chip.textContent, 'Comment');
  assert.match(chip.title, /^Comment on the selected text \(/);

  chip.click();
  await settle();
  const composer = $('.pdf-compose');
  assert.ok(composer, 'the chip opens it');
  assert.equal(composer.getAttribute('role'), 'dialog');
  assert.equal(composer.querySelector('.pdf-compose__title').textContent, 'New comment');
  assert.equal(composer.querySelector('.pdf-compose__author').textContent, 'as Kim Example');
  assert.equal(document.activeElement, composer.querySelector('textarea'));
  assert.equal(chip.hidden, true);
  assert.equal($$('.pdf-compose-mark').length, 1, 'the passage stays marked');
  assert.equal(composer.querySelector('.pdf-compose__save').disabled, true, 'nothing to save yet');

  press(composer.querySelector('textarea'), 'Escape');
  assert.equal($('.pdf-compose'), null);
  assert.equal($$('.pdf-compose-mark').length, 0);
  assert.equal(document.activeElement, $('.pdf-view'), 'the focus goes back to the document');

  selectOnPage(1);
  shortcut();
  assert.ok($('.pdf-compose'), 'the shortcut opens it as well');
});

test('saving writes the appended file, reloads it and says so', async (t) => {
  const { saved, writes, calls } = await mountAnnotatable(t);
  selectOnPage(1);
  shortcut();
  const field = typeComment('  Please rephrase.  ');
  assert.equal($('.pdf-compose__save').disabled, false);
  const readsBefore = calls.pdfs.length;
  field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', metaKey: true, bubbles: true }));
  await settle();

  assert.equal(saved.length, 1);
  const [highlight] = saved;
  assert.equal(highlight.pageIndex, 0);
  assert.equal(highlight.popup.contents, 'Please rephrase.', 'trimmed');
  assert.equal(highlight.user, 'Kim Example');
  assert.equal(highlight.quadPoints.length, 8, 'one line, one quad');
  assert.equal(writes.length, 1);
  assert.equal(writes[0].path, '/ws/spec.pdf');
  assert.ok(calls.pdfs.length > readsBefore, 'the file is read again');
  assert.equal($('.pdf-compose'), null);
  assert.equal($('.pdf-view__announcer').textContent, 'Comment saved in the PDF.');
});

test('a file changed elsewhere keeps the comment and says what to do', async (t) => {
  const { writes } = await mountAnnotatable(t, { write: () => ({ ok: false, reason: 'changed' }) });
  selectOnPage(1);
  shortcut();
  typeComment('Typo');
  $('.pdf-compose__save').click();
  await settle();
  assert.equal(writes.length, 1);
  const message = $('.pdf-compose__message');
  assert.equal(message.hidden, false);
  assert.equal(message.getAttribute('role'), 'alert');
  assert.match(message.textContent, /changed elsewhere/);
  assert.equal($('.pdf-compose textarea').value, 'Typo', 'what was typed stays');
  assert.equal($('.pdf-compose__save').disabled, false, 'and can be saved again');
});

test('a failing save leaves the file alone and says so', async (t) => {
  const { writes } = await mountAnnotatable(t, { saveHighlight: async () => { throw new Error('pdf.js said no'); } });
  const warn = t.mock.method(console, 'warn', () => {});
  selectOnPage(1);
  shortcut();
  typeComment('Typo');
  $('.pdf-compose__save').click();
  await settle();
  assert.equal(writes.length, 0, 'nothing was written');
  assert.match($('.pdf-compose__message').textContent, /could not be saved/);
  assert.equal(warn.mock.callCount(), 1);
});

test('a signed PDF can be selected, but the composer explains instead of asking', async (t) => {
  const { writes } = await mountAnnotatable(t, { blocked: 'signed' });
  selectOnPage(1);
  shortcut();
  const composer = $('.pdf-compose');
  assert.equal(composer.querySelector('textarea'), null);
  assert.match(composer.querySelector('.pdf-compose__note').textContent, /This PDF is signed/);
  assert.equal(composer.querySelector('.pdf-compose__cancel').textContent, 'Close');
  await settle();
  assert.equal(composer.querySelector('.pdf-compose__author').hidden, true);
  composer.querySelector('.pdf-compose__cancel').click();
  assert.equal($('.pdf-compose'), null);
  assert.equal(writes.length, 0);
});

test('without a selection in the text the shortcut does nothing', async (t) => {
  await mountAnnotatable(t);
  document.getSelection().removeAllRanges();
  shortcut();
  assert.equal($('.pdf-compose'), null);
});

test('the name from the settings signs a PDF comment before the account name (#1391)', async (t) => {
  const { saved } = await mountAnnotatable(t, { commentAuthor: 'Ada Lovelace' });
  selectOnPage(1);
  shortcut();
  await settle();
  assert.equal($('.pdf-compose__author').textContent, 'as Ada Lovelace');
  const field = typeComment('Same name as in Markdown.');
  field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', metaKey: true, bubbles: true }));
  await settle();
  assert.equal(saved[0].user, 'Ada Lovelace');
});

// ── Deleting a comment (#1397) ─────────────────────────────────────────────

test('commentsFromAnnotations names what deleting a comment removes: the thread at any depth, with popups (#1397)', async () => {
  const { commentsFromAnnotations } = await importRenderer('file-views', 'pdf-comments.js');
  const [comment, unlinked] = commentsFromAnnotations([
    highlight({ popupRef: '30R' }),
    { id: '20R', subtype: 'Text', inReplyTo: '12R', contentsObj: { str: 'reply' }, popupRef: '31R' },
    { id: '21R', subtype: 'Text', inReplyTo: '20R', contentsObj: { str: 'reply to the reply' } },
    { id: '22R', subtype: 'Highlight', inReplyTo: '12R', replyType: 'Group', contentsObj: { str: '' } },
    { id: '23R', subtype: 'Text', inReplyTo: '99R', contentsObj: { str: 'orphan' } },
    { subtype: 'Text', annotationFlags: 4, rect: [0, 0, 10, 10], contentsObj: { str: 'no object of its own' } },
  ]);
  assert.deepEqual(comment.refs, [
    { id: '12R', popupRef: '30R' },
    { id: '20R', popupRef: '31R' },
    { id: '21R', popupRef: '' },
    { id: '22R', popupRef: '' },
  ]);
  assert.deepEqual(unlinked.refs, [], 'nothing to name, so nothing to delete');
});

async function mountDeletable(t, { blocked = null, write, saveDeletion, saveReply, resizable = false } = {}) {
  const deletions = [];
  const replies = [];
  const writes = [];
  let version = 1;
  const annotations = commentAnnotations();
  annotations[1][0] = highlight({ popupRef: '14R' });
  const pane = await mountPane(t, {
    pdfs: { '/ws/spec.pdf': () => pdfBytes({ mtimeMs: version }) },
    open: () => Promise.resolve(fakeDocument({ annotations })),
    view: {
      blockReason: async () => blocked,
      saveDeletion: saveDeletion ?? (async (doc, pageIndex, refs) => {
        deletions.push({ pageIndex, refs });
        return new Uint8Array([37, 80, 68, 70, 45, 2]);
      }),
      saveReply: saveReply ?? (async (doc, reply) => {
        replies.push(reply);
        return new Uint8Array([37, 80, 68, 70, 45, 3]);
      }),
    },
    api: {
      commentAccountName: async () => 'Kim Example',
      getUIPrefs: async () => ({ commentAuthor: '' }),
      writeWorkspacePdf: async (p, bytes) => {
        writes.push({ path: p, bytes });
        const result = write ? write() : { ok: true, size: bytes.length, mtimeMs: 2 };
        if (result.ok) version += 1;
        return result;
      },
    },
  });
  const column = resizable ? fakeResizeObserver() : null;
  await pane.host.open(item('spec.pdf'));
  await settle();
  return Object.assign(pane, { deletions, replies, writes, column, bump: () => { version += 1; } });
}

test('a comment offers Delete in its footer; the question takes its place and Cancel the focus (#1397)', async (t) => {
  await mountDeletable(t);
  $('.pdf-comment-target').click();
  const trigger = $('.pdf-comment__foot .pdf-comment__delete');
  assert.ok(trigger, 'a footer with the delete button');
  assert.equal(trigger.tagName, 'BUTTON');
  assert.equal(trigger.textContent, 'Delete comment');

  trigger.click();
  const confirm = $('.pdf-comment__foot .pdf-comment__confirm');
  assert.ok(confirm, 'the question in the footer');
  assert.equal($('.pdf-comment__delete'), null, 'instead of the button');
  assert.equal(confirm.getAttribute('role'), 'group');
  const question = document.getElementById(confirm.getAttribute('aria-labelledby'));
  assert.equal(question.textContent, 'Delete this comment and 1 reply?');
  assert.equal(document.getElementById(confirm.getAttribute('aria-describedby')).textContent, 'Snotra removes them from the PDF file.');
  const [cancel, del] = confirm.querySelectorAll('.pdf-comment__actions button');
  assert.equal(cancel.textContent, 'Cancel', 'Cancel comes first');
  assert.ok(cancel.classList.contains('btn-secondary'));
  assert.equal(del.textContent, 'Delete');
  assert.ok(del.classList.contains('btn-destructive'));
  assert.equal(document.activeElement, cancel, 'Enter does not delete by accident');

  // Escape steps back to the comment instead of closing it.
  press(confirm, 'Escape');
  assert.ok($('.pdf-comment'), 'the comment stays open');
  assert.equal(document.activeElement, $('.pdf-comment__delete'));

  $('.pdf-comment__delete').click();
  $('.pdf-comment__cancel').click();
  assert.equal($('.pdf-comment__confirm'), null);
  assert.equal(document.activeElement, $('.pdf-comment__delete'));
});

test('a comment without replies asks only about itself (#1397)', async (t) => {
  await mountDeletable(t);
  $$('.pdf-comment-target')[1].click();
  $('.pdf-comment__delete').click();
  assert.equal($('.pdf-comment__question').textContent, 'Delete this comment?');
  assert.equal($('.pdf-comment__detail').textContent, 'Snotra removes it from the PDF file.');
});

test('deleting writes the file without the thread, reloads it and says so (#1397)', async (t) => {
  const { deletions, writes, calls } = await mountDeletable(t);
  $('.pdf-comment-target').click();
  $('.pdf-comment__delete').click();
  const readsBefore = calls.pdfs.length;
  $('.pdf-comment__confirm-delete').click();
  await settle();
  assert.deepEqual(deletions, [{ pageIndex: 0, refs: [{ id: '12R', popupRef: '14R' }, { id: '13R', popupRef: '' }] }]);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].path, '/ws/spec.pdf');
  assert.ok(calls.pdfs.length > readsBefore, 'the file is read again');
  assert.equal($('.pdf-comment'), null, 'the popover went with the reload');
  assert.equal($('.pdf-view__announcer').textContent, 'Comment deleted from the PDF.');
  assert.equal(document.activeElement, $('.pdf-view'), 'the focus lands on the view, not on nothing');
});

test('a failing delete leaves the file alone, says so and can be tried again (#1397)', async (t) => {
  const { writes } = await mountDeletable(t, { saveDeletion: async () => { throw new Error('pdf.js said no'); } });
  const warn = t.mock.method(console, 'warn', () => {});
  $('.pdf-comment-target').click();
  $('.pdf-comment__delete').click();
  $('.pdf-comment__confirm-delete').click();
  await settle();
  assert.equal(writes.length, 0, 'nothing was written');
  const message = $('.pdf-comment__confirm .pdf-comment__message');
  assert.equal(message.hidden, false);
  assert.equal(message.getAttribute('role'), 'alert');
  assert.match(message.textContent, /could not be deleted/);
  assert.equal($('.pdf-comment__confirm-delete').getAttribute('aria-disabled'), 'false', 'and can be tried again');
  assert.equal($('.pdf-comment__confirm-delete').textContent, 'Delete');
  assert.equal(warn.mock.callCount(), 1);
});

test('a file changed elsewhere is reloaded, and the comment opens again with the reason (#1397)', async (t) => {
  // "changed" means other bytes on disk: the reload reads a new version.
  const pane = await mountDeletable(t, {
    write: () => {
      pane.bump();
      return { ok: false, reason: 'changed' };
    },
  });
  const { writes } = pane;
  $('.pdf-comment-target').click();
  $('.pdf-comment__delete').click();
  $('.pdf-comment__confirm-delete').click();
  await settle();
  assert.equal(writes.length, 1);
  const notice = $('.pdf-comment .pdf-comment__notice');
  assert.ok(notice, 'the comment is open again after the reload');
  assert.match(notice.textContent, /changed elsewhere.*Nothing was deleted/);
  assert.equal(notice.getAttribute('role'), 'alert');
  assert.ok($('.pdf-comment__delete'), 'and offers Delete again');
  assert.match($('.pdf-view__announcer').textContent, /Nothing was deleted/);
});

test('a signed or protected PDF offers no delete (#1397)', async (t) => {
  await mountDeletable(t, { blocked: 'signed' });
  $('.pdf-comment-target').click();
  assert.ok($('.pdf-comment'));
  assert.equal($('.pdf-comment__foot'), null);
});

// ── Replying to a comment (#1399) ──────────────────────────────────────────

function typeReply(text) {
  const field = $('.pdf-comment__field');
  field.value = text;
  field.dispatchEvent(new Event('input', { bubbles: true }));
  return field;
}

test('the footer carries Reply on the left and Delete on the right; Reply opens the form in its place (#1399)', async (t) => {
  await mountDeletable(t);
  $('.pdf-comment-target').click();
  const bar = $('.pdf-comment__foot .pdf-comment__bar');
  assert.deepEqual([...bar.children].map((b) => b.textContent), ['Reply', 'Delete comment']);

  $('.pdf-comment__reply').click();
  await settle();
  const form = $('.pdf-comment__foot .pdf-comment__form');
  assert.ok(form, 'the form in the footer');
  assert.equal($('.pdf-comment__bar'), null, 'instead of the buttons');
  assert.equal(form.getAttribute('role'), 'group');
  assert.equal(document.getElementById(form.getAttribute('aria-labelledby')).textContent, 'Your reply');
  const field = $('.pdf-comment__field');
  assert.equal(document.activeElement, field);
  assert.equal($('.pdf-comment__label').htmlFor, field.id, 'the label names the field');
  assert.equal(field.placeholder, 'Write a reply…');
  assert.equal($('.pdf-comment__as').textContent, 'as Kim Example');
  assert.equal($('.pdf-comment__send').disabled, true, 'nothing to send yet');
  typeReply('   ');
  assert.equal($('.pdf-comment__send').disabled, true, 'blanks are nothing');
  typeReply('Confirmed.');
  assert.equal($('.pdf-comment__send').disabled, false);

  // Escape steps back to the comment; the popover stays.
  press(field, 'Escape');
  assert.ok($('.pdf-comment'));
  assert.equal($('.pdf-comment__form'), null);
  assert.equal(document.activeElement, $('.pdf-comment__reply'));
});

test('sending a reply writes it, reloads, and opens the comment again (#1399)', async (t) => {
  const { replies, writes, calls } = await mountDeletable(t);
  $('.pdf-comment-target').click();
  $('.pdf-comment__reply').click();
  const field = typeReply('  Two years, confirmed.  ');
  const readsBefore = calls.pdfs.length;
  field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', metaKey: true, bubbles: true }));
  await settle();
  assert.equal(replies.length, 1);
  const [reply] = replies;
  assert.equal(reply.pageIndex, 0);
  assert.equal(reply.parentId, '12R');
  assert.deepEqual(reply.parentRect, [100, 700, 300, 720]);
  assert.equal(reply.text, 'Two years, confirmed.', 'trimmed');
  assert.equal(reply.author, 'Kim Example');
  assert.ok(reply.date instanceof Date);
  assert.equal(writes.length, 1);
  assert.ok(calls.pdfs.length > readsBefore, 'the file is read again');
  const popover = $('.pdf-comment');
  assert.ok(popover, 'the comment is open again after the reload');
  assert.equal(popover.getAttribute('aria-label'), 'Comment by Ada');
  assert.equal($('.pdf-comment__form'), null, 'with the buttons, not the form');
  assert.equal(document.activeElement, popover);
  assert.equal($('.pdf-view__announcer').textContent, 'Reply saved in the PDF.');
});

test('a file changed elsewhere gives the reply back with the reason (#1399)', async (t) => {
  const pane = await mountDeletable(t, {
    write: () => {
      pane.bump();
      return { ok: false, reason: 'changed' };
    },
  });
  $('.pdf-comment-target').click();
  $('.pdf-comment__reply').click();
  typeReply('Keep this text');
  $('.pdf-comment__send').click();
  await settle();
  assert.equal(pane.writes.length, 1);
  const field = $('.pdf-comment .pdf-comment__field');
  assert.ok(field, 'the comment is open again, with the form');
  assert.equal(field.value, 'Keep this text', 'what was typed is back');
  assert.equal(document.activeElement, field);
  const message = $('.pdf-comment__form .pdf-comment__message');
  assert.equal(message.hidden, false);
  assert.match(message.textContent, /changed elsewhere.*still here/);
  assert.equal($('.pdf-comment__notice'), null, 'the reason sits in the form, once');
  assert.equal($('.pdf-comment__send').disabled, false, 'and it can be sent again');
});

test('a failing reply leaves the file alone, keeps the text and says so (#1399)', async (t) => {
  const { writes } = await mountDeletable(t, { saveReply: async () => { throw new Error('pdf.js said no'); } });
  const warn = t.mock.method(console, 'warn', () => {});
  $('.pdf-comment-target').click();
  $('.pdf-comment__reply').click();
  typeReply('Typo');
  $('.pdf-comment__send').click();
  await settle();
  assert.equal(writes.length, 0, 'nothing was written');
  assert.match($('.pdf-comment__form .pdf-comment__message').textContent, /could not be saved/);
  assert.equal($('.pdf-comment__field').value, 'Typo');
  assert.equal($('.pdf-comment__field').readOnly, false);
  assert.equal($('.pdf-comment__send').getAttribute('aria-disabled'), 'false');
  assert.equal($('.pdf-comment__send').textContent, 'Reply');
  assert.equal(warn.mock.callCount(), 1);
  // Closing it drops what waits for a reload.
  $('.pdf-comment__close').click();
  assert.equal($('.pdf-comment'), null);
});

test('a redraw for the column width keeps the open comment, its reply and the question; a zoom still closes it (#1399)', async (t) => {
  const { column } = await mountDeletable(t, { resizable: true });
  const view = $('.pdf-view');
  const redraw = async (width) => {
    Object.defineProperty(view, 'clientWidth', { configurable: true, value: width });
    column.resize();
    await new Promise((resolve) => setTimeout(resolve, 160));
    await settle();
  };

  $('.pdf-comment-target').click();
  $('.pdf-comment__reply').click();
  typeReply('Half written');
  await redraw(840);
  assert.ok($('.pdf-comment'), 'the comment is still open');
  assert.equal($('.pdf-comment__field')?.value, 'Half written', 'with what was typed');
  assert.equal(document.activeElement, $('.pdf-comment__field'), 'and the focus in it');

  press($('.pdf-comment__field'), 'Escape');
  $('.pdf-comment__delete').click();
  await redraw(760);
  assert.ok($('.pdf-comment__confirm'), 'the question stays open too');
  assert.equal(document.activeElement, $('.pdf-comment__cancel'));

  // A zoom is the user's doing: the comment closes, as before (#1299).
  $('.pdf-tools__zoom-in').click();
  await settle();
  assert.equal($('.pdf-comment'), null);
});
