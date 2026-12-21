'use strict';

// The window itself never scrolls (#1639): whatever scrolls the document —
// a focus() or scrollIntoView() deep in a pane — is put back at once. The
// real overflow only exists in Chromium; `e2e/workspace-dialog.test.mjs`
// shows it there. Here: the guard resets the document and leaves the panes
// alone.

const test = require('node:test');
const assert = require('node:assert/strict');
const { importRenderer, setupRendererDom } = require('./helpers/dom.js');

test('a scroll of the document is put back; a pane keeps its own', async (t) => {
  const dom = setupRendererDom();
  t.after(dom.cleanup);
  const { document, window } = dom;
  const { pinDocumentScroll } = await importRenderer('utils', 'pin-document-scroll.js');
  const stop = pinDocumentScroll(document);

  document.documentElement.scrollTop = 96;
  document.dispatchEvent(new window.Event('scroll'));
  assert.equal(document.documentElement.scrollTop, 0, 'the viewport');

  document.body.scrollTop = 40;
  document.body.dispatchEvent(new window.Event('scroll'));
  assert.equal(document.body.scrollTop, 0, 'the body as a scroll container of its own');

  const pane = document.getElementById('preview-body');
  pane.scrollTop = 120;
  pane.dispatchEvent(new window.Event('scroll'));
  assert.equal(pane.scrollTop, 120, 'a pane scrolls as it likes');

  stop();
  document.documentElement.scrollTop = 30;
  document.dispatchEvent(new window.Event('scroll'));
  assert.equal(document.documentElement.scrollTop, 30, 'stopped, it lets go');
});
