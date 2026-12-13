// The bar above the input for tasks in the background (#1475): hidden
// without one going, its summary, its list with stop, the way to a waiting
// card and to the task's card, Escape — and the note that hands a task's
// answer on.
const test = require('node:test');
const assert = require('node:assert/strict');
const { importRenderer, setupRendererDom } = require('./helpers/dom.js');

const base = { title: 'Water plan for all beds', steps: [], stepCount: 2, background: true };

async function withBar(fn) {
  const dom = setupRendererDom();
  try {
    const cards = await importRenderer('chat', 'taskCards.js');
    const { initBackgroundTasksBar } = await importRenderer('components', 'BackgroundTasksBar.js');
    const i18n = await importRenderer('', 'i18n.js');
    const stopped = [];
    let chatId = 'chat-a';
    const bar = initBackgroundTasksBar({
      root: document.getElementById('chat-tasks-bar'),
      currentChatId: () => chatId,
      onStop: (taskId) => stopped.push(taskId),
    });
    await fn({ bar, cards, i18n, stopped, root: document.getElementById('chat-tasks-bar'), setChat: (id) => { chatId = id; } });
  } finally {
    dom.cleanup();
  }
}

test('no task going, no bar; one going shows how many and how many need you (#1475)', async () => {
  await withBar(({ bar, cards, root, setChat }) => {
    bar.sync();
    assert.equal(root.hidden, true);
    cards.setLiveTask('chat-a', { ...base, id: 'bg-1', number: 1, status: 'running', startedAt: Date.now() - 5000 });
    cards.setLiveTask('chat-a', { ...base, id: 'bg-2', number: 2, title: 'Order seeds', status: 'running', awaiting: true, startedAt: Date.now() });
    cards.setLiveTask('chat-b', { ...base, id: 'bg-3', number: 1, status: 'running' });
    bar.sync();
    assert.equal(root.hidden, false);
    const toggle = root.querySelector('.chat-tasks-bar-toggle');
    assert.equal(toggle.tagName, 'BUTTON');
    assert.equal(toggle.getAttribute('aria-expanded'), 'false');
    assert.equal(root.querySelector('.chat-tasks-bar-summary').textContent, '2 tasks in the background · 1 needs you');
    assert.equal(root.dataset.awaiting, 'true');
    assert.equal(root.querySelector('.chat-tasks-bar-list').hidden, true);
    // Another chat: its own tasks only.
    setChat('chat-b');
    bar.sync();
    assert.equal(root.querySelector('.chat-tasks-bar-summary').textContent, '1 task in the background');
    assert.equal(root.dataset.awaiting, 'false');
    setChat('chat-c');
    bar.sync();
    assert.equal(root.hidden, true);
  });
});

test('opened, the list offers stop, the way to the card, and closes on Escape (#1475)', async () => {
  await withBar(({ bar, cards, root, stopped }) => {
    cards.setLiveTask('chat-a', { ...base, id: 'bg-1', number: 1, status: 'running', startedAt: Date.now() - 65000 });
    cards.setLiveTask('chat-a', { ...base, id: 'bg-2', number: 2, title: 'Order seeds', status: 'running', awaiting: true, startedAt: Date.now() });
    cards.setLiveTask('chat-a', { ...base, id: 'bg-3', number: 3, title: 'Check rotation', status: 'done', durationMs: 125000, result: 'ok' });
    // The cards the bar leads to.
    const approval = document.createElement('section');
    approval.className = 'chat-approval-card';
    approval.dataset.state = 'pending';
    approval.dataset.taskId = 'bg-2';
    approval.tabIndex = -1;
    const card = document.createElement('section');
    card.className = 'chat-task';
    card.dataset.taskId = 'bg-3';
    document.getElementById('chat-messages').append(card, approval);

    bar.sync();
    const toggle = root.querySelector('.chat-tasks-bar-toggle');
    toggle.click();
    assert.equal(toggle.getAttribute('aria-expanded'), 'true');
    assert.equal(root.querySelector('.chat-tasks-bar-action').textContent, 'Hide');
    const rows = [...root.querySelectorAll('.chat-tasks-bar-row')];
    assert.deepEqual(rows.map((row) => row.querySelector('.chat-task-pill').textContent), ['Running', 'Needs you', 'Done']);
    assert.deepEqual(rows.map((row) => row.querySelector('.chat-tasks-bar-title').textContent), [
      `Task 1: ${base.title}`, 'Task 2: Order seeds', 'Task 3: Check rotation',
    ]);
    assert.equal(rows[0].querySelector('.chat-tasks-bar-time').textContent, '1:05 min');
    assert.equal(rows[2].querySelector('.chat-tasks-bar-time').textContent, '2:05 min');
    assert.equal(rows[2].querySelector('.chat-tasks-bar-do'), null, 'a finished task has nothing to stop');

    const stop = rows[0].querySelector('.chat-tasks-bar-do');
    assert.equal(stop.getAttribute('aria-label'), `Stop the task “${base.title}”`);
    stop.click();
    assert.deepEqual(stopped, ['bg-1']);
    assert.equal(stop.disabled, true);

    rows[1].querySelector('.chat-tasks-bar-do--link').click();
    assert.equal(document.activeElement, approval, 'to the card task 2 waits on');
    rows[2].querySelector('.chat-tasks-bar-title').click();
    assert.equal(document.activeElement, card, 'to the task\'s card with its result');

    toggle.focus();
    root.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    assert.equal(toggle.getAttribute('aria-expanded'), 'false');
    assert.equal(root.querySelector('.chat-tasks-bar-list').hidden, true);
    assert.equal(document.activeElement, toggle);
  });
});

test('the bar goes once the last task ended, and speaks German (#1475)', async () => {
  await withBar(({ bar, cards, root, i18n, setChat }) => {
    i18n.setLocale('de');
    // A chat of its own: the tasks of the tests before are known in this module still.
    setChat('chat-de');
    try {
      cards.setLiveTask('chat-de', { ...base, id: 'bg-de', number: 1, status: 'running', awaiting: true });
      bar.sync();
      assert.equal(root.querySelector('.chat-tasks-bar-summary').textContent, '1 Aufgabe im Hintergrund · 1 wartet auf dich');
      assert.equal(root.querySelector('.chat-tasks-bar-action').textContent, 'Anzeigen');
      cards.setLiveTask('chat-de', { ...base, id: 'bg-de', number: 1, status: 'done', result: 'ok' });
      bar.sync();
      assert.equal(root.hidden, true);
    } finally {
      i18n.setLocale('en');
    }
  });
});

test('a card draws a task in the background from its live state, and says it runs there (#1475)', async () => {
  const dom = setupRendererDom();
  try {
    const cards = await importRenderer('chat', 'taskCards.js');
    const li = document.createElement('li');
    const log = document.createElement('details');
    log.className = 'chat-tool-log';
    li.append(log);
    document.body.append(li);
    // What the turn saved shows the task running; main says it is done.
    const saved = { id: 'bg-9', title: 'Look around', status: 'running', steps: [], stepCount: 0, background: true, startedAt: Date.now() };
    cards.setLiveTask('chat-a', { ...saved, status: 'done', durationMs: 4000, result: 'found' });
    cards.syncTaskCards(li, [{ line: 'Task', tool: 'delegate_task', task: saved }]);
    const card = li.querySelector('.chat-task');
    assert.equal(card.dataset.status, 'done');
    assert.equal(card.querySelector('.chat-task-background').textContent, 'In the background');
  } finally {
    dom.cleanup();
  }
});
