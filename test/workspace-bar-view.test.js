// Which workspaces stand in the bar at the left edge, and where (#1689),
// without DOM.

const test = require('node:test');
const assert = require('node:assert/strict');
const { importRenderer } = require('./helpers/dom.js');

const load = () => importRenderer('utils', 'workspace-bar-view.js');
const HOUR = 60 * 60 * 1000;
const NOW = Date.now();
/** `r1` was used last, `r2` before it, and so on. */
const rooms = (count, patches = {}) => Array.from({ length: count }, (_, i) => {
  const root = `r${i + 1}`;
  return { root, name: root, at: NOW - i * HOUR, state: null, missing: false, chat: null, ...patches[root] };
});
const names = (list) => list.map((room) => room.root);

test('the first nine of the list take the places; a missing folder only one that is left', async () => {
  const { barPlaces, BAR_PLACES } = await load();
  assert.equal(BAR_PLACES, 9);
  assert.deepEqual(barPlaces([], rooms(12, { r2: { missing: true }, r5: { state: 'waiting' } })), ['r5', 'r1', 'r3', 'r4', 'r6', 'r7', 'r8', 'r9', 'r10']);
  assert.deepEqual(barPlaces([], rooms(3, { r1: { missing: true } })), ['r2', 'r3', 'r1']);
  assert.deepEqual(barPlaces([], []), []);
});

test('nothing moves when a workspace is opened, works, waits or goes missing', async () => {
  const { barPlaces } = await load();
  const before = barPlaces([], rooms(12));
  const later = rooms(12, { r7: { at: NOW + HOUR, state: 'working' }, r3: { missing: true }, r12: { state: 'waiting' } });
  assert.deepEqual(barPlaces(before, later, { openRoot: 'r7', leftRoot: 'r1' }), before);
});

test('one that left the list makes room at the end; a new one takes the next free place', async () => {
  const { barPlaces } = await load();
  assert.deepEqual(barPlaces(['r1', 'r2', 'r3'], rooms(3).slice(1)), ['r2', 'r3']);
  const more = [...rooms(3), { root: 'new', name: 'new', at: NOW + HOUR, state: null, missing: false }];
  assert.deepEqual(barPlaces(['r1', 'r2', 'r3'], more, { openRoot: 'new', leftRoot: 'r1' }), ['r1', 'r2', 'r3', 'new']);
});

test('one from outside the nine takes the place of the least used once it is left, and only that', async () => {
  const { barPlaces } = await load();
  const nine = barPlaces([], rooms(12));
  assert.deepEqual(barPlaces(nine, rooms(12), { openRoot: 'r11', leftRoot: 'r1' }), nine, 'not while it is open');
  assert.deepEqual(barPlaces(nine, rooms(12), { openRoot: 'r2', leftRoot: 'r11' }), ['r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7', 'r8', 'r11']);
  // Neither the one just opened nor one where something goes on.
  assert.deepEqual(
    barPlaces(nine, rooms(12, { r8: { state: 'working' } }), { openRoot: 'r9', leftRoot: 'r11' }),
    ['r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r11', 'r8', 'r9'],
  );
  const allBusy = Object.fromEntries(nine.map((root) => [root, { state: 'waiting' }]));
  assert.deepEqual(barPlaces(nine, rooms(12, allBusy), { openRoot: 'r2', leftRoot: 'r11' }), nine);
});

test('the open one stands below the line when it is not among them, and the rest is counted', async () => {
  const { barPlaces, barView } = await load();
  const all = rooms(12);
  const nine = barPlaces([], all);
  const inside = barView(nine, all, { openRoot: 'r2' });
  assert.deepEqual([names(inside.shown), inside.apart, names(inside.rest)], [nine, null, ['r10', 'r11', 'r12']]);
  const outside = barView(nine, all, { openRoot: 'r11' });
  assert.deepEqual([names(outside.shown), outside.apart.root, names(outside.rest)], [nine, 'r11', ['r10', 'r12']]);
  assert.equal(barView(nine, all).apart, null, 'no folder open');
});

test('a low window shows fewer, and the open one all the same', async () => {
  const { barPlaces, barView } = await load();
  const all = rooms(12);
  const nine = barPlaces([], all);
  const first = barView(nine, all, { openRoot: 'r2', fit: 4 });
  assert.deepEqual([names(first.shown), first.apart, first.rest.length], [['r1', 'r2', 'r3', 'r4'], null, 8]);
  const last = barView(nine, all, { openRoot: 'r8', fit: 4 });
  assert.deepEqual([names(last.shown), last.apart.root, last.rest.length], [['r1', 'r2', 'r3'], 'r8', 8]);
});
