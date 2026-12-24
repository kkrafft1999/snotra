'use strict';

// How kit and file tree share the sidebar (#1690): the positions, and where a
// push by pointer or keyboard arrives.

const test = require('node:test');
const assert = require('node:assert/strict');
const { importRenderer } = require('./helpers/dom.js');

const load = () => importRenderer('utils', 'kit-panel-view.js');

test('the least height is the one the settings keep', async () => {
  const { KIT_MIN_PX } = await load();
  assert.equal(KIT_MIN_PX, require('../src/shared/contracts/settings').KIT_PANEL_HEIGHT_MIN);
});

test('half open the wish is fitted into the room, and the tree keeps its least', async () => {
  const { openLayout, KIT_DEFAULT_PX } = await load();
  const at = (wanted, room, state = 'half') => openLayout({ state, wanted, room });
  assert.deepEqual(at(300, 640), { state: 'half', height: 300 });
  assert.deepEqual(at(900, 640), { state: 'half', height: 544 });
  assert.deepEqual(at(20, 640), { state: 'half', height: 140 });
  assert.deepEqual(at(null, 1000), { state: 'half', height: KIT_DEFAULT_PX }, 'every kind in sight');
  assert.deepEqual(at(null, 400), { state: 'half', height: 280 }, 'a share where that does not fit');
  assert.deepEqual(at(300, 200), { state: 'full', height: 0 }, 'too low for both: one of the two');
  assert.deepEqual(at(300, 0), { state: 'half', height: 300 }, 'no layout yet: the wish stands');
  assert.deepEqual(at(300, 640, 'closed'), { state: 'closed', height: 0 });
});

test('the pointer: near either end it goes all the way', async () => {
  const { heightByPointer } = await load();
  assert.deepEqual(heightByPointer({ height: 60, room: 640 }), { state: 'closed' });
  assert.deepEqual(heightByPointer({ height: 100, room: 640 }), { state: 'half', height: 140 });
  assert.deepEqual(heightByPointer({ height: 333, room: 640 }), { state: 'half', height: 333 });
  assert.deepEqual(heightByPointer({ height: 560, room: 640 }), { state: 'half', height: 544 });
  assert.deepEqual(heightByPointer({ height: 600, room: 640 }), { state: 'full' });
  assert.deepEqual(heightByPointer({ height: 150, room: 200 }), { state: 'full' });
});

test('the keyboard walks from closed to full and back, and leaves other keys alone', async () => {
  const { heightByKey } = await load();
  const press = (key, state, height = 0, more = {}) => heightByKey({ key, state, height, room: 640, ...more });
  assert.deepEqual(press('ArrowDown', 'closed'), { state: 'half', height: 140 });
  assert.deepEqual(press('ArrowDown', 'half', 140), { state: 'half', height: 156 });
  assert.deepEqual(press('ArrowDown', 'half', 140, { large: true }), { state: 'half', height: 204 });
  assert.deepEqual(press('ArrowDown', 'half', 540), { state: 'half', height: 544 });
  assert.deepEqual(press('ArrowDown', 'half', 544), { state: 'full' });
  assert.deepEqual(press('ArrowDown', 'full'), { state: 'full' });
  assert.deepEqual(press('ArrowUp', 'full'), { state: 'half', height: 544 });
  assert.deepEqual(press('ArrowUp', 'half', 150), { state: 'half', height: 140 });
  assert.deepEqual(press('ArrowUp', 'half', 140), { state: 'closed' });
  assert.deepEqual(press('ArrowUp', 'closed'), { state: 'closed' });
  assert.deepEqual([press('Home', 'full'), press('End', 'closed')], [{ state: 'closed' }, { state: 'full' }]);
  assert.equal(press('Tab', 'half', 200), null);
  assert.deepEqual(press('ArrowDown', 'closed', 0, { room: 200 }), { state: 'full' }, 'no half where both do not fit');
  assert.deepEqual(press('ArrowUp', 'full', 0, { room: 200 }), { state: 'closed' });
});

test('the strip shows what fits; the last place stands for the rest', async () => {
  const { stripFit } = await load();
  assert.deepEqual(stripFit(3, 150), { shown: 3, more: 0 });
  assert.deepEqual(stripFit(5, 150), { shown: 5, more: 0 });
  assert.deepEqual(stripFit(8, 150), { shown: 4, more: 4 });
  assert.deepEqual(stripFit(8, 10), { shown: 0, more: 8 });
  assert.deepEqual(stripFit(8, 0), { shown: 8, more: 0 }, 'without a layout all of them');
});
