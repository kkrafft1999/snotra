// The bar above the input for delegated tasks in the background (#1475).
//
// Decided on 2026-12-13 from a mockup with three variants: a bar right above
// the input (A) rather than a section in the history column or a tab of its
// own — where the user looks anyway, and only while the chat on screen has a
// task going. It says how many tasks there are and how many need the user;
// opened, it lists them with their state, their time and what can be done:
// stop a running one, go to the card one waits on, or show the task's card
// in the message that started it.
//
// The bar is drawn from what main reports (`liveTasksOf`), not from a turn:
// the turn that started a task is usually over while it runs.
import contracts from '../generated/contracts.js';
import { liveTasksOf, isActiveTask } from '../chat/taskCards.js';
import { formatTurnDuration } from '../chat/turnDuration.js';
import { getLocale, t } from '../i18n.js';

const { DELEGATED_TASK_STATUS } = contracts;

const STATUS_KEYS = Object.freeze({
  [DELEGATED_TASK_STATUS.QUEUED]: 'chat.task.status.queued',
  [DELEGATED_TASK_STATUS.RUNNING]: 'chat.task.status.running',
  [DELEGATED_TASK_STATUS.DONE]: 'chat.task.status.done',
  [DELEGATED_TASK_STATUS.STOPPED]: 'chat.task.status.stopped',
  [DELEGATED_TASK_STATUS.FAILED]: 'chat.task.status.failed',
});

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

/** The pending approval card of a task, if one is on screen. */
function approvalCardOf(taskId) {
  return [...document.querySelectorAll('.chat-approval-card[data-state="pending"]')]
    .find((node) => node instanceof HTMLElement && node.dataset.taskId === taskId) || null;
}

/** The task's card in the message that started it, if it is on screen. */
function taskCardOf(taskId) {
  return [...document.querySelectorAll('.chat-task')]
    .find((node) => node instanceof HTMLElement && node.dataset.taskId === taskId) || null;
}

/** Brings a node into view and puts the focus on it (`tabIndex` -1 where it has none). */
function goTo(node) {
  if (!node) return;
  if (!node.hasAttribute('tabindex')) node.tabIndex = -1;
  node.scrollIntoView?.({ block: 'nearest' });
  node.focus({ preventScroll: true });
}

/**
 * @param {{
 *   root: HTMLElement | null,
 *   currentChatId: () => string | null,
 *   onStop: (taskId: string) => void,
 * }} deps
 */
export function initBackgroundTasksBar({ root, currentChatId, onStop }) {
  if (!root) return { sync: () => {} };
  const toggle = el('button', 'chat-tasks-bar-toggle');
  toggle.type = 'button';
  toggle.setAttribute('aria-expanded', 'false');
  const listId = 'chat-tasks-bar-list';
  toggle.setAttribute('aria-controls', listId);
  const dot = el('span', 'chat-tasks-bar-dot');
  dot.setAttribute('aria-hidden', 'true');
  const summary = el('span', 'chat-tasks-bar-summary');
  const action = el('span', 'chat-tasks-bar-action');
  toggle.append(dot, summary, action);
  const list = el('ul', 'chat-tasks-bar-list');
  list.id = listId;
  list.hidden = true;
  root.replaceChildren(toggle, list);
  root.hidden = true;

  let open = false;
  /** @type {ReturnType<typeof setInterval> | null} */
  let ticker = null;

  const setOpen = (value) => {
    open = value;
    toggle.setAttribute('aria-expanded', String(open));
    list.hidden = !open;
    sync();
  };
  toggle.addEventListener('click', () => setOpen(!open));
  root.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !open) return;
    event.stopPropagation();
    setOpen(false);
    toggle.focus();
  });

  function row(task) {
    const item = el('li', 'chat-tasks-bar-row');
    item.dataset.taskId = task.id;
    const awaiting = task.status === DELEGATED_TASK_STATUS.RUNNING && task.awaiting === true;
    item.dataset.status = task.status;
    if (awaiting) item.dataset.awaiting = 'true';
    const pill = el('span', 'chat-task-pill', t(awaiting ? 'chat.task.status.awaiting' : STATUS_KEYS[task.status]));
    pill.lang = getLocale();
    item.append(pill);
    if (task.number) {
      const number = el('span', 'chat-task-number', String(task.number));
      number.setAttribute('aria-hidden', 'true');
      item.append(number);
    }
    // The title leads to the task's card: its steps and, once done, its result.
    const title = el('button', 'chat-tasks-bar-title');
    title.type = 'button';
    if (task.number) title.append(el('span', 'visually-hidden', t('chat.task.numberLabel', { number: task.number })));
    title.append(task.title);
    title.addEventListener('click', () => goTo(taskCardOf(task.id)));
    item.append(title);
    const ended = !isActiveTask(task);
    const elapsed = ended
      ? (Number.isFinite(task.durationMs) ? task.durationMs : null)
      : (Number.isFinite(task.startedAt) ? Math.max(0, Date.now() - task.startedAt) : null);
    const time = el('span', 'chat-tasks-bar-time', elapsed === null ? '' : formatTurnDuration(elapsed));
    item.append(time);
    if (awaiting) {
      const go = el('button', 'chat-tasks-bar-do chat-tasks-bar-do--link', `${t('chat.task.toApproval')} ↓`);
      go.type = 'button';
      go.setAttribute('aria-label', t('chat.task.toApproval.label', { title: task.title }));
      go.addEventListener('click', () => goTo(approvalCardOf(task.id)));
      item.append(go);
    } else if (!ended) {
      const stop = el('button', 'chat-tasks-bar-do', t('chat.tasksBar.stop'));
      stop.type = 'button';
      stop.setAttribute('aria-label', t('chat.task.stop.label', { title: task.title }));
      stop.addEventListener('click', () => {
        stop.disabled = true;
        stop.textContent = t('chat.task.stopping');
        onStop(task.id);
      });
      item.append(stop);
    }
    return item;
  }

  function summaryText(tasks) {
    const active = tasks.filter(isActiveTask);
    const waiting = active.filter((task) => task.awaiting === true).length;
    const parts = [t(active.length === 1 ? 'chat.tasksBar.count.one' : 'chat.tasksBar.count.other', { count: active.length })];
    if (waiting > 0) parts.push(t(waiting === 1 ? 'chat.tasksBar.waiting.one' : 'chat.tasksBar.waiting.other', { count: waiting }));
    return parts.join(' · ');
  }

  function sync() {
    const chatId = currentChatId();
    // In the order of their numbers, which is the order they were asked for.
    const tasks = (chatId ? liveTasksOf(chatId) : []).sort((a, b) => (a.number || 0) - (b.number || 0));
    const active = tasks.some(isActiveTask);
    // Only while a task goes on: the cards keep what ended.
    if (!active) {
      if (root.contains(document.activeElement)) document.getElementById('chat-input')?.focus({ preventScroll: true });
      root.hidden = true;
      open = false;
      toggle.setAttribute('aria-expanded', 'false');
      list.hidden = true;
      list.replaceChildren();
      if (ticker) clearInterval(ticker);
      ticker = null;
      return;
    }
    root.hidden = false;
    root.dataset.awaiting = tasks.some((task) => isActiveTask(task) && task.awaiting === true) ? 'true' : 'false';
    summary.textContent = summaryText(tasks);
    action.textContent = t(open ? 'chat.tasksBar.hide' : 'chat.tasksBar.show');
    if (open) {
      // Rows keep the focus they had: the one focused is found again by task and role.
      const focused = document.activeElement;
      const focusRow = focused && list.contains(focused) ? focused.closest('.chat-tasks-bar-row')?.dataset.taskId : null;
      const focusClass = focused && list.contains(focused) ? focused.className : null;
      list.replaceChildren(...tasks.map(row));
      if (focusRow && focusClass) {
        const again = list.querySelector(`.chat-tasks-bar-row[data-task-id="${CSS.escape(focusRow)}"] [class="${focusClass}"]`);
        if (again instanceof HTMLElement) again.focus({ preventScroll: true });
        else toggle.focus({ preventScroll: true });
      }
    }
    if (!ticker) {
      ticker = setInterval(tickTimes, 1000);
      ticker?.unref?.();
    }
  }

  /** The times of running tasks move on, without drawing the rows again. */
  function tickTimes() {
    if (!open) return;
    const chatId = currentChatId();
    const byId = new Map((chatId ? liveTasksOf(chatId) : []).map((task) => [task.id, task]));
    for (const item of list.querySelectorAll('.chat-tasks-bar-row')) {
      const task = byId.get(item.dataset.taskId);
      if (!task || !isActiveTask(task) || !Number.isFinite(task.startedAt)) continue;
      const time = item.querySelector('.chat-tasks-bar-time');
      if (time) time.textContent = formatTurnDuration(Math.max(0, Date.now() - task.startedAt));
    }
  }

  return { sync };
}
