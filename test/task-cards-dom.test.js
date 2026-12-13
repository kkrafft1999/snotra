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
  startedAt: Date.now() - 14000,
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
