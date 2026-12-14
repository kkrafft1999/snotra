// The checked forms of a delegated task and of a task's approval card (#1476).
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  normalizeDelegatedTask, DELEGATED_TASK_STATUS, DELEGATED_TASK_LIMITS, describeTaskFiles,
} = require('../src/shared/contracts/delegated-task');
const { createToolApprovalRequestDto } = require('../src/shared/contracts/tool-permissions');

const base = { id: 'task-1', title: 'A task', steps: [], stepCount: 0 };

test('a task keeps its number in the round, and `awaiting` only while it runs', () => {
  assert.equal(normalizeDelegatedTask({ ...base, status: 'running', number: 2, awaiting: true }).number, 2);
  assert.equal(normalizeDelegatedTask({ ...base, status: 'running', awaiting: true }).awaiting, true);
  assert.equal(normalizeDelegatedTask({ ...base, status: 'done', awaiting: true }).awaiting, undefined);
  assert.equal(normalizeDelegatedTask({ ...base, status: 'running', awaiting: 'yes' }).awaiting, undefined);
  for (const bad of [0, -1, 1.5, 100, '2', null]) {
    assert.equal(normalizeDelegatedTask({ ...base, status: 'running', number: bad }).number, undefined, String(bad));
  }
});

test('a waiting task has no run time and no current step', () => {
  const task = normalizeDelegatedTask({ ...base, status: DELEGATED_TASK_STATUS.QUEUED, durationMs: 50, current: 'x' });
  assert.equal(task.status, 'queued');
  assert.equal(task.durationMs, undefined);
  assert.equal(task.current, undefined);
});

test('an approval card of a task carries its id and number, and only with its title', () => {
  const asked = (patch) => createToolApprovalRequestDto({ requestId: 'r1', tool: 'shell_execute', mode: 'smart', ...patch });
  const dto = asked({ task: 'A task', taskId: 'task-1', taskNumber: 3 });
  assert.equal(dto.task, 'A task');
  assert.equal(dto.taskId, 'task-1');
  assert.equal(dto.taskNumber, 3);
  const loose = asked({ taskId: 'task-1', taskNumber: 3 });
  assert.equal(loose.taskId, undefined);
  assert.equal(loose.taskNumber, undefined);
  const bad = asked({ task: 'A task', taskId: 'x'.repeat(65), taskNumber: 0 });
  assert.equal(bad.taskId, undefined);
  assert.equal(bad.taskNumber, undefined);
});

test('a task in the background keeps its mark; the hand-over message has an origin of its own (#1475)', () => {
  const { normalizeMessageOrigin, MESSAGE_ORIGIN_KINDS } = require('../src/shared/contracts/remote/message-origin');
  assert.equal(normalizeDelegatedTask({ ...base, status: 'running', background: true }).background, true);
  assert.equal(normalizeDelegatedTask({ ...base, status: 'running', background: 'yes' }).background, undefined);
  assert.deepEqual(normalizeMessageOrigin({ kind: MESSAGE_ORIGIN_KINDS.TASK, client: 'Survey the beds' }), { kind: 'task', client: 'Survey the beds' });
  assert.equal(normalizeMessageOrigin({ kind: 'other', client: 'x' }), null);
});

test('the files a task changed are kept once each, capped and counted (#1525)', () => {
  const many = Array.from({ length: DELEGATED_TASK_LIMITS.FILES + 5 }, (_, index) => `file-${index}.md`);
  const task = normalizeDelegatedTask({
    id: 't', title: 'T', status: DELEGATED_TASK_STATUS.DONE, steps: [], files: many, fileCount: many.length,
  });
  assert.equal(task.files.length, DELEGATED_TASK_LIMITS.FILES);
  assert.equal(task.fileCount, many.length);
  assert.equal(task.files[0], 'file-0.md');

  const twice = normalizeDelegatedTask({
    id: 't', title: 'T', status: DELEGATED_TASK_STATUS.DONE, steps: [], files: ['a.md', ' a.md ', 'b.md', 7, ''],
  });
  assert.deepEqual(twice.files, ['a.md', 'b.md']);
  assert.equal(twice.fileCount, 2, 'without a count of its own, what is kept is the count');

  const none = normalizeDelegatedTask({ id: 't', title: 'T', status: DELEGATED_TASK_STATUS.DONE, steps: [] });
  assert.equal('files' in none, false);
  assert.equal('fileCount' in none, false);
});

test('describeTaskFiles says what a task changed, or nothing (#1525)', () => {
  assert.equal(describeTaskFiles({}), '');
  assert.equal(describeTaskFiles({ files: [] }), '');
  assert.match(describeTaskFiles({ files: ['a.md'] }), /^\[This task changed 1 file: a\.md\./);
  const many = describeTaskFiles({ files: ['a.md', 'b.md'], fileCount: 6 });
  assert.match(many, /changed 6 files: a\.md, b\.md, and 4 more\./);
  assert.match(many, /not the user's, and not another agent's\.\]$/);
});
