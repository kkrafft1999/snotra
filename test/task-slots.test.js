// The slots the delegated tasks of one round share (#1476).
const test = require('node:test');
const assert = require('node:assert/strict');
const { createTaskSlots } = require('../src/application/chat/task-slots');

test('at most `size` slots are taken; the waiting get them in order', async () => {
  const slots = createTaskSlots(2);
  assert.equal(slots.tryTake(), true);
  assert.equal(slots.tryTake(), true);
  assert.equal(slots.tryTake(), false);
  const order = [];
  const third = slots.take([]).then((took) => order.push(['third', took]));
  const fourth = slots.take([]).then((took) => order.push(['fourth', took]));
  await Promise.resolve();
  assert.deepEqual(order, []);
  slots.give();
  await third;
  assert.deepEqual(order, [['third', true]]);
  slots.give();
  await fourth;
  assert.deepEqual(order, [['third', true], ['fourth', true]]);
  // All given back: two free again.
  slots.give();
  slots.give();
  assert.equal(slots.tryTake(), true);
  assert.equal(slots.tryTake(), true);
  assert.equal(slots.tryTake(), false);
});

test('a stopped wait leaves the line without a slot', async () => {
  const slots = createTaskSlots(1);
  assert.equal(slots.tryTake(), true);
  const stop = new AbortController();
  const stopped = slots.take([null, stop.signal]);
  const next = slots.take([]);
  stop.abort();
  assert.equal(await stopped, false);
  slots.give();
  assert.equal(await next, true, 'the slot goes to the one behind it');
  assert.equal(await slots.take([AbortSignal.abort()]), false, 'an ended signal does not queue');
});
