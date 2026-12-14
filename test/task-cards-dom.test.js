// The card of a delegated task (#264): what it shows in each state, that it
// is updated in place while the task runs, its stop, and that the history
// keeps the task.

const test = require('node:test');
const assert = require('node:assert/strict');
const { importRenderer, setupRendererDom } = require('./helpers/dom.js');
const { toolTraceEntryForStore } = require('../src/main/services/chat-history-normalization');

const BASE = {
  id: 'task-1',
  title: 'Find fetch_url calls without a timeout',
  steps: [],
  stepCount: 0,
  // Read when a row is built, not when this file is loaded. As a plain
  // value it aged between the import and the test: on a slow runner the
  // card said 15 sec and the running task's assertion failed (#1545).
  get startedAt() { return Date.now() - 14000; },
};
const row = (task) => ({ line: 'Task running …', tool: 'delegate_task', task });

async function withDom(fn) {
  const dom = setupRendererDom();
  try {
    const view = await importRenderer('chat', 'taskCards.js');
    const toolLog = await importRenderer('chat', 'toolLogView.js');
    const i18n = await importRenderer('', 'i18n.js');
    await fn({ view, toolLog, i18n }, dom);
  } finally {
    dom.cleanup();
  }
}

/** A message with a tool log, the way ChatStream draws one. */
function message() {
  const li = document.createElement('li');
  li.className = 'chat-msg assistant';
  const log = document.createElement('details');
  log.className = 'chat-tool-log';
  li.append(log);
  document.body.append(li);
  return li;
}

test('a running task: pill, title, current step, count, time and a stop button', async () => {
  await withDom(({ view }) => {
    const li = message();
    view.syncTaskCards(li, [
      { line: 'File a.md read', tool: 'read_file_text' },
      row({ ...BASE, status: 'running', current: 'File src/net/fetch.js read', stepCount: 7 }),
    ]);
    const wrap = li.querySelector(':scope > .chat-tasks');
    assert.equal(wrap.previousElementSibling, li.querySelector('.chat-tool-log'), 'right under the log');
    const cards = wrap.querySelectorAll('.chat-task');
    assert.equal(cards.length, 1);
    const card = cards[0];
    assert.equal(card.getAttribute('role'), 'group');
    assert.equal(card.getAttribute('aria-labelledby'), card.querySelector('.chat-task-title').id);
    assert.equal(card.dataset.status, 'running');
    assert.equal(card.querySelector('.chat-task-pill').textContent, 'Running');
    assert.equal(card.querySelector('.chat-task-title').textContent, BASE.title);
    assert.equal(card.querySelector('.chat-task-current').textContent, 'File src/net/fetch.js read');
    assert.equal(card.querySelector('.chat-task-steps-count').textContent, '7 steps');
    assert.match(card.querySelector('.chat-task-elapsed').textContent, /1[34]/);
    const stop = card.querySelector('button.chat-task-stop');
    assert.equal(stop.hidden, false);
    assert.equal(stop.type, 'button');
    assert.equal(stop.textContent, 'Stop task');
    assert.equal(stop.getAttribute('aria-label'), `Stop the task “${BASE.title}”`);
    assert.equal(card.querySelector('.chat-task-details').hidden, true, 'nothing to unfold yet');
  });
});

test('the stop asks once and names the task', async () => {
  await withDom(({ view }) => {
    const li = message();
    view.syncTaskCards(li, [row({ ...BASE, status: 'running' })]);
    const asked = [];
    document.addEventListener(view.TASK_STOP_EVENT, (event) => asked.push(event.detail.taskId));
    const stop = li.querySelector('.chat-task-stop');
    stop.click();
    assert.deepEqual(asked, ['task-1']);
    assert.equal(stop.disabled, true);
    assert.equal(stop.textContent, 'Stopping …');
    // A second update while it stops keeps the button as it is.
    view.syncTaskCards(li, [row({ ...BASE, status: 'running', stepCount: 2 })]);
    assert.equal(stop.textContent, 'Stopping …');
  });
});

test('updates go into the same card: the unfolded steps and the focus stay', async () => {
  await withDom(({ view }) => {
    const li = message();
    const step = (line) => ({ line, tool: 'read_file_text' });
    view.syncTaskCards(li, [row({ ...BASE, status: 'running', steps: [step('File a.js read')], stepCount: 2, current: 'File b.js read' })]);
    const card = li.querySelector('.chat-task');
    const details = card.querySelector('.chat-task-details');
    details.open = true;
    const stop = card.querySelector('.chat-task-stop');
    stop.focus();
    view.syncTaskCards(li, [row({ ...BASE, status: 'running', steps: [step('File a.js read'), step('File b.js read')], stepCount: 2 })]);
    assert.equal(li.querySelector('.chat-task'), card, 'not redrawn');
    assert.equal(details.open, true);
    assert.equal(document.activeElement, stop);
    assert.deepEqual([...card.querySelectorAll('.chat-task-step')].map((item) => item.textContent), ['File a.js read', 'File b.js read']);
    assert.equal(card.querySelector('.chat-task-current').hidden, false, 'thinking between steps');
    assert.equal(card.querySelector('.chat-task-current').textContent, 'Sub-agent is thinking …');

    // Done: the stop goes, and the focus moves to the details rather than into nothing.
    view.syncTaskCards(li, [row({
      ...BASE, status: 'done', steps: [step('File a.js read'), step('File b.js read')], stepCount: 2, durationMs: 21000,
      result: 'src/web.js:88\nsrc/feed.js:41',
    })]);
    assert.equal(stop.hidden, true);
    assert.equal(document.activeElement, card.querySelector('.chat-task-summary'));
    assert.equal(card.querySelector('.chat-task-pill').textContent, 'Done');
    assert.equal(card.querySelector('.chat-task-current').hidden, true);
    assert.equal(card.querySelector('.chat-task-summary-text').textContent, 'Steps and result');
    assert.equal(card.querySelector('.chat-task-result-text').textContent, 'src/web.js:88\nsrc/feed.js:41');
    assert.match(card.querySelector('.chat-task-elapsed').textContent, /21/);
  });
});

test('stopped and failed tasks, steps not kept, cost, and German', async () => {
  await withDom(({ view, i18n }) => {
    const li = message();
    const { createCostEntry } = require('../src/shared/contracts/cost');
    view.syncTaskCards(li, [
      row({ ...BASE, id: 'a', status: 'stopped', durationMs: 3000, stepCount: 70, steps: [{ line: 'File z.js read' }] }),
      row({ ...BASE, id: 'b', status: 'failed', durationMs: 1000, error: 'The model service is not reachable.' }),
    ]);
    const [stopped, failed] = li.querySelectorAll('.chat-task');
    assert.equal(stopped.querySelector('.chat-task-pill').textContent, 'Stopped');
    assert.equal(stopped.querySelector('.chat-task-earlier').textContent, '69 earlier steps are not kept');
    assert.equal(stopped.querySelector('.chat-task-summary-text').textContent, 'Steps');
    assert.equal(failed.querySelector('.chat-task-pill').textContent, 'Failed');
    assert.equal(failed.querySelector('.chat-task-error').textContent, 'The model service is not reachable.');
    assert.equal(failed.querySelector('.chat-task-error').hidden, false);
    assert.equal(stopped.querySelector('.chat-task-error').hidden, true);

    const cost = { models: [createCostEntry({ providerId: 'ollama', model: 'llama', usage: { prompt: 10, completion: 2 } })] };
    i18n.setLocale('de');
    try {
      view.syncTaskCards(li, [row({ ...BASE, id: 'a', status: 'done', durationMs: 3000, cost, result: 'ok' })]);
      const card = li.querySelector('.chat-task');
      assert.equal(li.querySelectorAll('.chat-task').length, 1, 'the failed one is gone with its row');
      assert.equal(card.querySelector('.chat-task-pill').textContent, 'Fertig');
      assert.equal(card.querySelector('.chat-task-pill').lang, 'de');
      assert.ok(card.querySelector('.chat-task-cost').textContent.length > 0);
      assert.equal(card.querySelector('.chat-task-result-label').textContent, 'Ergebnis');
    } finally {
      i18n.setLocale('en');
    }
  });
});

test('no task, no card; a message without a log gets none', async () => {
  await withDom(({ view }) => {
    const li = message();
    view.syncTaskCards(li, [row({ ...BASE, status: 'running' })]);
    view.syncTaskCards(li, [{ line: 'File a.md read', tool: 'read_file_text' }]);
    assert.equal(li.querySelector('.chat-tasks'), null);
    const bare = document.createElement('li');
    view.syncTaskCards(bare, [row({ ...BASE, status: 'done' })]);
    assert.equal(bare.querySelector('.chat-tasks'), null);
    assert.equal(view.tasksOf([{ line: 'x', task: { id: '', title: 't', status: 'done' } }]).length, 0, 'an invalid task is dropped');
  });
});

test('the history keeps a task; one saved while running comes back as stopped', async () => {
  await withDom(({ toolLog }) => {
    const task = { ...BASE, status: 'done', steps: [{ line: 'File a.js read', tool: 'read_file_text' }], stepCount: 1, durationMs: 900, result: 'ok' };
    assert.deepEqual(toolLog.toolTraceEntryForStore(row(task)).task, task);
  });
  const stored = toolTraceEntryForStore(row({ ...BASE, status: 'running', current: 'File a.js read' }));
  assert.equal(stored.task.status, 'stopped');
  assert.equal(stored.task.current, undefined);
  assert.equal(stored.tool, 'delegate_task');
});

test('the card names the model the task ran on, first in its line (#1477)', async () => {
  await withDom(({ view }) => {
    const li = message();
    view.syncTaskCards(li, [row({ ...BASE, status: 'done', stepCount: 3, durationMs: 3100, model: 'gpt-5-mini', result: 'ok' })]);
    const facts = li.querySelector('.chat-task-facts');
    const model = facts.querySelector('.chat-task-model');
    assert.equal(model, facts.firstElementChild);
    assert.equal(model.querySelector('.visually-hidden').textContent, 'Model: ');
    assert.equal(model.textContent, 'Model: gpt-5-mini');
    assert.match(facts.textContent, /^Model: gpt-5-mini · 3 steps · /);
  });
});

test('a task without a model keeps its line as before (#1477)', async () => {
  await withDom(({ view }) => {
    const li = message();
    view.syncTaskCards(li, [row({ ...BASE, status: 'done', stepCount: 3, durationMs: 3100 })]);
    assert.equal(li.querySelector('.chat-task-model'), null);
  });
});

test('tasks of one round carry their number; a waiting one says so and can be stopped (#1476)', async () => {
  await withDom(({ view, i18n }) => {
    const li = message();
    const { startedAt: _startedAt, ...waitingBase } = BASE;
    view.syncTaskCards(li, [
      row({ ...BASE, id: 'a', number: 1, status: 'running' }),
      row({ ...waitingBase, id: 'd', number: 4, status: 'queued' }),
    ]);
    const [first, waiting] = li.querySelectorAll('.chat-task');
    assert.equal(first.querySelector('.chat-task-number').textContent, '1');
    assert.equal(first.querySelector('.chat-task-number').hidden, false);
    assert.equal(first.querySelector('.chat-task-number').getAttribute('aria-hidden'), 'true');
    // A screen reader hears the number with the title that names the card.
    assert.equal(first.querySelector('.chat-task-title').textContent, `Task 1: ${BASE.title}`);
    assert.equal(waiting.dataset.status, 'queued');
    assert.equal(waiting.querySelector('.chat-task-pill').textContent, 'Waiting');
    assert.equal(waiting.querySelector('.chat-task-current').textContent, 'Starts when another task is done');
    assert.equal(waiting.querySelector('.chat-task-elapsed'), null, 'no time before it started');
    assert.equal(waiting.querySelector('.chat-task-stop').hidden, false);
    assert.equal(waiting.querySelector('.chat-task-to-approval').hidden, true);

    i18n.setLocale('de');
    try {
      view.syncTaskCards(li, [row({ ...waitingBase, id: 'd', number: 4, status: 'queued' })]);
      const card = li.querySelector('.chat-task');
      assert.equal(card.querySelector('.chat-task-pill').textContent, 'Wartet');
      assert.equal(card.querySelector('.chat-task-title').textContent, `Aufgabe 4: ${BASE.title}`);
    } finally {
      i18n.setLocale('en');
    }
  });
});

test('a task whose card waits below says so and leads to that card (#1476)', async () => {
  await withDom(({ view }) => {
    const li = message();
    const approval = document.createElement('section');
    approval.className = 'chat-approval-card';
    approval.dataset.state = 'pending';
    approval.dataset.taskId = 'b';
    approval.tabIndex = -1;
    const other = approval.cloneNode();
    other.dataset.taskId = 'a';
    li.append(other, approval);
    view.syncTaskCards(li, [
      row({ ...BASE, id: 'a', number: 1, status: 'running' }),
      row({ ...BASE, id: 'b', number: 2, status: 'running', awaiting: true }),
    ]);
    const [, card] = li.querySelectorAll('.chat-task');
    assert.equal(card.dataset.awaiting, 'true');
    assert.equal(card.querySelector('.chat-task-pill').textContent, 'Needs you');
    const go = card.querySelector('.chat-task-to-approval');
    assert.equal(go.hidden, false);
    assert.equal(go.tagName, 'BUTTON');
    assert.equal(go.getAttribute('aria-label'), `Go to the approval for the task “${BASE.title}”`);
    go.click();
    assert.equal(document.activeElement, approval, 'the focus lands on this task\'s card, not the other one');

    // Answered: the pill and the way to the card go.
    view.syncTaskCards(li, [
      row({ ...BASE, id: 'a', number: 1, status: 'running' }),
      row({ ...BASE, id: 'b', number: 2, status: 'running' }),
    ]);
    assert.equal(card.dataset.awaiting, undefined);
    assert.equal(card.querySelector('.chat-task-pill').textContent, 'Running');
    assert.equal(go.hidden, true);
  });
});

test('a task saved while it waited comes back as stopped (#1476)', () => {
  const { startedAt: _startedAt, ...waitingBase } = BASE;
  const stored = toolTraceEntryForStore(row({ ...waitingBase, status: 'queued', number: 3 }));
  assert.equal(stored.task.status, 'stopped');
  assert.equal(stored.task.number, 3);
  const asking = toolTraceEntryForStore(row({ ...BASE, status: 'running', awaiting: true }));
  assert.equal(asking.task.awaiting, undefined);
});

test('the files a task changed stand on its card, with the ones not kept counted (#1525)', async () => {
  await withDom(({ view }) => {
    const li = message();
    view.syncTaskCards(li, [row({
      ...BASE,
      status: 'running',
      stepCount: 2,
      files: ['notes.md', 'src/web.js'],
      fileCount: 2,
    })]);
    const card = li.querySelector('.chat-task');
    assert.equal(card.querySelector('.chat-task-details').hidden, false, 'the files alone open the details');
    const files = card.querySelector('.chat-task-files');
    assert.equal(files.hidden, false);
    assert.equal(card.querySelector('.chat-task-files-label').textContent, 'Changed files (2)');
    assert.deepEqual(
      [...card.querySelectorAll('.chat-task-file')].map((item) => item.textContent),
      ['notes.md', 'src/web.js']
    );
    assert.equal(card.querySelector('.chat-task-files-more').hidden, true);

    // More paths than the card keeps: the rest is counted, in the same card.
    view.syncTaskCards(li, [row({
      ...BASE,
      status: 'done',
      stepCount: 9,
      files: ['notes.md', 'src/web.js'],
      fileCount: 7,
      result: 'Tidied up.',
    })]);
    assert.equal(card.querySelector('.chat-task-files-label').textContent, 'Changed files (7)');
    const more = card.querySelector('.chat-task-files-more');
    assert.equal(more.hidden, false);
    assert.equal(more.textContent, 'and 5 more files');
  });
});

test('a task that changed nothing shows no file block (#1525)', async () => {
  await withDom(({ view }) => {
    const li = message();
    view.syncTaskCards(li, [row({ ...BASE, status: 'done', stepCount: 1, result: 'Nothing to do.' })]);
    const card = li.querySelector('.chat-task');
    assert.equal(card.querySelector('.chat-task-files').hidden, true);
    assert.equal(card.querySelector('.chat-task-files-list').children.length, 0);
  });
});

test('one changed file is named in the singular (#1525)', async () => {
  await withDom(({ view }) => {
    const li = message();
    view.syncTaskCards(li, [row({ ...BASE, status: 'done', files: ['notes.md'], fileCount: 1, result: 'Done.' })]);
    const card = li.querySelector('.chat-task');
    assert.equal(card.querySelector('.chat-task-files-label').textContent, 'Changed file');
  });
});
