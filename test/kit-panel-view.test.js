'use strict';

// What of the kit's closed line is worked out without the DOM (#1690).

const test = require('node:test');
const assert = require('node:assert/strict');
const { importRenderer } = require('./helpers/dom.js');

test('the line shows as many symbols as fit, and the last place names the rest', async () => {
  const { stripFit, STRIP_THING_PX } = await importRenderer('utils', 'kit-panel-view.js');
  assert.deepEqual(stripFit(3, 4 * STRIP_THING_PX), { shown: 3, more: 0 });
  assert.deepEqual(stripFit(7, 4 * STRIP_THING_PX), { shown: 3, more: 4 });
  assert.deepEqual(stripFit(2, 5), { shown: 0, more: 2 });
  assert.deepEqual(stripFit(7, 0), { shown: 7, more: 0 }, 'no layout yet: all of them');
});
