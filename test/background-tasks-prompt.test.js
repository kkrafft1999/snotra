// What a run is told about the background tasks of its chat (#1525).
const test = require('node:test');
const assert = require('node:assert/strict');
const { buildBackgroundTasksSystemPrompt, NAMED_TASKS } = require('../src/application/chat/background-tasks-prompt');

test('no running task, no block', () => {
  assert.equal(buildBackgroundTasksSystemPrompt([]), '');
  assert.equal(buildBackgroundTasksSystemPrompt(null), '');
  assert.equal(buildBackgroundTasksSystemPrompt([{ title: '   ' }, { title: 42 }]), '');
});

test('one task: its number, its title, and what the run is to make of changes it finds', () => {
  const block = buildBackgroundTasksSystemPrompt([{ title: 'Rewrite the footer', number: 1 }]);
  assert.match(block, /^Background tasks running right now\n/);
  assert.match(block, /One task you started earlier is still running/);
  assert.match(block, /- Task 1: “Rewrite the footer”/);
  assert.match(block, /not another chat, not another agent, not the user/);
  assert.match(block, /Do not undo them/);
});

test('several tasks are counted and listed in order', () => {
  const block = buildBackgroundTasksSystemPrompt([
    { title: 'One', number: 1 },
    { title: 'Two', number: 2 },
  ]);
  assert.match(block, /2 tasks you started earlier are still running/);
  assert.ok(block.indexOf('“One”') < block.indexOf('“Two”'));
});

test('a task without a number is still named', () => {
  const block = buildBackgroundTasksSystemPrompt([{ title: 'Nameless' }]);
  assert.match(block, /- “Nameless”/);
  assert.doesNotMatch(block, /Task 0/);
});

test('beyond the first few the block counts the rest instead of listing it', () => {
  const tasks = Array.from({ length: NAMED_TASKS + 3 }, (_, index) => ({ title: `T${index + 1}`, number: index + 1 }));
  const block = buildBackgroundTasksSystemPrompt(tasks);
  assert.match(block, new RegExp(`${NAMED_TASKS + 3} tasks you started earlier`));
  assert.match(block, /- …and 3 more/);
  assert.doesNotMatch(block, new RegExp(`“T${NAMED_TASKS + 1}”`));
});

test('a title from the model is collapsed and cut', () => {
  const long = `${'a'.repeat(200)}`;
  const block = buildBackgroundTasksSystemPrompt([{ title: `  two\n\nlines  `, number: 1 }, { title: long, number: 2 }]);
  assert.match(block, /- Task 1: “two lines”/);
  assert.match(block, /…”/);
  assert.ok(!block.includes('a'.repeat(130)));
});
