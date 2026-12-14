// Delegated tasks (#264): one card per task under a message's tool log.
//
// The model hands a self-contained job to a sub-agent with its task tool;
// the sub-agent's steps stay out of the chat's context, and this card is
// where the user follows them instead. Decided on 2026-12-12 from a mockup
// with three variants: a card of its own (B) rather than one more row in the
// log — a task is a run of its own, with a status, a time, a cost and a stop.
//
// The card is drawn from the tool trace, so it is still there after the next
// turn and after a restart. While the task runs it is updated in place, never
// redrawn: the stop button and the unfolded steps keep the focus and the
// state the user gave them.
import contracts from '../generated/contracts.js';
import { formatCostAmount } from '../components/CostPanel.js';
import { formatStepCountLabel } from '../utils/tool-log-summary.js';
import { formatTurnDuration } from './turnDuration.js';
import { getLocale, t } from '../i18n.js';

const { DELEGATED_TASK_STATUS, normalizeDelegatedTask, summarizeSessionCost } = contracts;

/** Asked for by a card's stop button and answered by ChatStream: `detail.taskId`. */
export const TASK_STOP_EVENT = 'snotra:stop-task';

const STATUS_KEYS = Object.freeze({
  [DELEGATED_TASK_STATUS.QUEUED]: 'chat.task.status.queued',
  [DELEGATED_TASK_STATUS.RUNNING]: 'chat.task.status.running',
  [DELEGATED_TASK_STATUS.DONE]: 'chat.task.status.done',
  [DELEGATED_TASK_STATUS.STOPPED]: 'chat.task.status.stopped',
  [DELEGATED_TASK_STATUS.FAILED]: 'chat.task.status.failed',
});

let cardIds = 0;
/** @type {ReturnType<typeof setInterval> | null} */
let ticker = null;

/**
 * Tasks in the background (#1475), by id: their latest state as main
 * reports it. Their turn may be over, and what it saved shows them as they
 * were when it ended — so a card draws from here whenever a state is known.
 * @type {Map<string, { chatId: string, task: object }>}
 */
const liveTasks = new Map();

/** Main reported a task in the background; `task` is checked here. */
export function setLiveTask(chatId, raw) {
  const task = normalizeDelegatedTask(raw);
  if (!task || typeof chatId !== 'string' || !chatId) return null;
  liveTasks.set(task.id, { chatId, task });
  return task;
}

/** The background tasks of a chat this window knows of, in the order they started. */
export function liveTasksOf(chatId) {
  return [...liveTasks.values()].filter((entry) => entry.chatId === chatId).map((entry) => entry.task);
}

/** Whether a task still runs or waits for its turn. */
export function isActiveTask(task) {
  return task?.status === DELEGATED_TASK_STATUS.RUNNING || task?.status === DELEGATED_TASK_STATUS.QUEUED;
}

/** The tasks of a trace, in order, each in its checked form — and in its live state, where one is known. */
export function tasksOf(trace) {
  if (!Array.isArray(trace)) return [];
  const out = [];
  for (const entry of trace) {
    if (!entry || typeof entry !== 'object') continue;
    const task = normalizeDelegatedTask(entry.task);
    if (task) out.push(liveTasks.get(task.id)?.task || task);
  }
  return out;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

/** Run time of a task: ticking while it runs, fixed once it ended. */
function elapsedOf(task, now = Date.now()) {
  if (task.status !== DELEGATED_TASK_STATUS.RUNNING && Number.isFinite(task.durationMs)) return task.durationMs;
  if (Number.isFinite(task.startedAt)) return Math.max(0, now - task.startedAt);
  return null;
}

function costLabel(task) {
  if (!task.cost) return '';
  return formatCostAmount(summarizeSessionCost(task.cost));
}

/** Builds the card's frame once; `updateCard` fills it. */
function buildCard(task) {
  cardIds += 1;
  const card = el('section', 'chat-task');
  card.dataset.taskId = task.id;
  card.setAttribute('role', 'group');
  const titleId = `chat-task-title-${cardIds}`;
  card.setAttribute('aria-labelledby', titleId);

  const head = el('div', 'chat-task-head');
  const pill = el('span', 'chat-task-pill');
  // Its number in a round of several (#1476), the same as on its approval cards.
  const number = el('span', 'chat-task-number');
  number.setAttribute('aria-hidden', 'true');
  const title = el('span', 'chat-task-title');
  title.id = titleId;
  const stop = el('button', 'chat-task-stop');
  stop.type = 'button';
  stop.addEventListener('click', () => {
    stop.disabled = true;
    stop.textContent = t('chat.task.stopping');
    stop.dispatchEvent(new CustomEvent(TASK_STOP_EVENT, { bubbles: true, detail: { taskId: card.dataset.taskId } }));
  });
  head.append(pill, number, title, stop);

  const meta = el('p', 'chat-task-meta');
  const current = el('span', 'chat-task-current');
  const facts = el('span', 'chat-task-facts');
  // While a card of the task waits below, a way to it (#1476).
  const toApproval = el('button', 'chat-task-to-approval');
  toApproval.type = 'button';
  toApproval.addEventListener('click', () => {
    const id = card.dataset.taskId;
    const waiting = [...document.querySelectorAll('.chat-approval-card[data-state="pending"]')]
      .find((node) => node instanceof HTMLElement && node.dataset.taskId === id);
    if (!waiting) return;
    waiting.scrollIntoView?.({ block: 'nearest' });
    waiting.focus({ preventScroll: true });
  });
  meta.append(current, facts, toApproval);

  const error = el('p', 'chat-task-error');
  error.setAttribute('role', 'note');

  const details = el('details', 'chat-task-details');
  const summary = el('summary', 'chat-task-summary');
  summary.insertAdjacentHTML(
    'afterbegin',
    '<svg class="chat-task-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>'
  );
  summary.append(el('span', 'chat-task-summary-text'));
  const steps = el('ol', 'chat-task-steps');
  const earlier = el('p', 'chat-task-earlier');
  // What the task changed (#1525), between its steps and its answer: the
  // files are the part of a task that outlives it in the folder.
  const files = el('div', 'chat-task-files');
  const filesLabel = el('p', 'chat-task-files-label');
  const filesList = el('ul', 'chat-task-files-list');
  const filesMore = el('p', 'chat-task-files-more');
  files.append(filesLabel, filesList, filesMore);
  const result = el('div', 'chat-task-result');
  const resultLabel = el('p', 'chat-task-result-label');
  const resultText = el('p', 'chat-task-result-text');
  result.append(resultLabel, resultText);
  details.append(summary, earlier, steps, files, result);

  card.append(head, meta, error, details);
  return card;
}

/** Puts the state of `task` into `card`, in place. */
export function updateCard(card, task, now = Date.now()) {
  const running = task.status === DELEGATED_TASK_STATUS.RUNNING;
  const queued = task.status === DELEGATED_TASK_STATUS.QUEUED;
  const awaiting = running && task.awaiting === true;
  card.dataset.status = task.status;
  if (awaiting) card.dataset.awaiting = 'true';
  else delete card.dataset.awaiting;
  if (Number.isFinite(task.startedAt)) card.dataset.startedAt = String(task.startedAt);

  const pill = card.querySelector('.chat-task-pill');
  pill.textContent = t(awaiting ? 'chat.task.status.awaiting' : STATUS_KEYS[task.status]);
  // The status word is in the interface's language; screen readers say so.
  pill.lang = getLocale();

  const number = card.querySelector('.chat-task-number');
  number.textContent = task.number ? String(task.number) : '';
  number.hidden = !task.number;
  const title = card.querySelector('.chat-task-title');
  title.replaceChildren();
  if (task.number) title.append(el('span', 'visually-hidden', t('chat.task.numberLabel', { number: task.number })));
  title.append(task.title);

  const toApproval = card.querySelector('.chat-task-to-approval');
  toApproval.hidden = !awaiting;
  if (awaiting) {
    toApproval.textContent = `${t('chat.task.toApproval')} ↓`;
    toApproval.setAttribute('aria-label', t('chat.task.toApproval.label', { title: task.title }));
  }

  const stop = card.querySelector('.chat-task-stop');
  if (running || queued) {
    if (stop.hidden) stop.hidden = false;
    if (!stop.disabled) stop.textContent = t('chat.task.stop');
    stop.setAttribute('aria-label', t('chat.task.stop.label', { title: task.title }));
  } else {
    // The focus leaves with the button: it goes to the card's details.
    const hadFocus = stop === document.activeElement;
    stop.hidden = true;
    stop.disabled = false;
    if (hadFocus) card.querySelector('.chat-task-summary')?.focus({ preventScroll: true });
  }

  const current = card.querySelector('.chat-task-current');
  const currentText = queued ? t('chat.task.queued') : running ? (task.current || t('chat.task.thinking')) : '';
  current.textContent = currentText;
  current.hidden = !currentText;

  const facts = card.querySelector('.chat-task-facts');
  facts.replaceChildren();
  const parts = [];
  // A task the turn did not wait for says so (#1475).
  if (task.background) parts.push(el('span', 'chat-task-background', t('chat.task.background')));
  // The model the task ran on (#1477), first: it is what sets the cost after it.
  if (task.model) {
    const model = el('span', 'chat-task-model');
    model.append(el('span', 'visually-hidden', t('chat.task.modelLabel')), task.model);
    parts.push(model);
  }
  const stepLabel = formatStepCountLabel(task.stepCount);
  if (stepLabel) parts.push(el('span', 'chat-task-steps-count', stepLabel));
  const elapsed = elapsedOf(task, now);
  if (elapsed !== null) parts.push(el('span', 'chat-task-elapsed', formatTurnDuration(elapsed)));
  const cost = costLabel(task);
  if (cost) parts.push(el('span', 'chat-task-cost', cost));
  parts.forEach((part, index) => {
    // A leading space would be dropped at the edge of a flex item.
    if (index > 0 || currentText) facts.append(el('span', 'chat-task-sep', index === 0 ? '\u00a0· ' : ' · '));
    facts.append(part);
  });
  facts.querySelectorAll('.chat-task-sep').forEach((sep) => sep.setAttribute('aria-hidden', 'true'));

  const error = card.querySelector('.chat-task-error');
  const errorText = task.status === DELEGATED_TASK_STATUS.FAILED ? (task.error || t('chat.task.failed.generic')) : '';
  error.textContent = errorText;
  error.hidden = !errorText;

  const details = card.querySelector('.chat-task-details');
  const hasSteps = task.steps.length > 0;
  const hasResult = typeof task.result === 'string' && task.result.length > 0;
  const shownFiles = Array.isArray(task.files) ? task.files : [];
  const hasFiles = shownFiles.length > 0;
  details.hidden = !hasSteps && !hasResult && !hasFiles;
  card.querySelector('.chat-task-summary-text').textContent = hasResult
    ? t('chat.task.details.withResult')
    : t('chat.task.details.steps');

  const earlier = card.querySelector('.chat-task-earlier');
  const notKept = Math.max(0, task.stepCount - task.steps.length - (running && task.current ? 1 : 0));
  earlier.textContent = notKept > 0
    ? (notKept === 1 ? t('chat.task.earlier.one', { count: notKept }) : t('chat.task.earlier.other', { count: notKept }))
    : '';
  earlier.hidden = notKept === 0;

  const list = card.querySelector('.chat-task-steps');
  // Steps only ever come in at the end: what is drawn stays drawn.
  const drawn = list.children.length;
  if (drawn > task.steps.length || [...list.children].some((item, index) => item.textContent !== task.steps[index]?.line)) {
    list.replaceChildren(...task.steps.map((step) => el('li', 'chat-task-step', step.line)));
  } else {
    for (let index = drawn; index < task.steps.length; index += 1) {
      list.append(el('li', 'chat-task-step', task.steps[index].line));
    }
  }
  list.hidden = !hasSteps;

  // The files the task changed (#1525). They only ever come in, like steps,
  // but a path can be written twice, so the list is compared as a whole.
  const files = card.querySelector('.chat-task-files');
  files.hidden = !hasFiles;
  const fileCount = Math.max(typeof task.fileCount === 'number' ? Math.round(task.fileCount) : 0, shownFiles.length);
  card.querySelector('.chat-task-files-label').textContent = hasFiles
    ? (fileCount === 1 ? t('chat.task.files.one') : t('chat.task.files.other', { count: fileCount }))
    : '';
  const fileList = card.querySelector('.chat-task-files-list');
  if ([...fileList.children].length !== shownFiles.length
    || [...fileList.children].some((item, index) => item.textContent !== shownFiles[index])) {
    fileList.replaceChildren(...shownFiles.map((path) => el('li', 'chat-task-file', path)));
  }
  const notShown = Math.max(0, fileCount - shownFiles.length);
  const filesMore = card.querySelector('.chat-task-files-more');
  filesMore.textContent = notShown > 0
    ? (notShown === 1 ? t('chat.task.files.more.one', { count: notShown }) : t('chat.task.files.more.other', { count: notShown }))
    : '';
  filesMore.hidden = notShown === 0;

  const result = card.querySelector('.chat-task-result');
  result.hidden = !hasResult;
  card.querySelector('.chat-task-result-label').textContent = t('chat.task.result');
  card.querySelector('.chat-task-result-text').textContent = hasResult ? task.result : '';
}

/** Makes sure the running cards' times move on (#1475: a card updated outside a draw). */
export function ensureTaskTicker() {
  if (ticker) return;
  ticker = setInterval(tick, 1000);
  ticker?.unref?.();
}

/** One tick for every running card on the page: their run time moves on. */
function tick() {
  const running = typeof document === 'undefined' ? [] : document.querySelectorAll('.chat-task[data-status="running"]');
  if (running.length === 0) {
    clearInterval(ticker);
    ticker = null;
    return;
  }
  const now = Date.now();
  for (const card of running) {
    const startedAt = Number(card.dataset.startedAt);
    const elapsed = card.querySelector('.chat-task-elapsed');
    if (elapsed && Number.isFinite(startedAt)) elapsed.textContent = formatTurnDuration(Math.max(0, now - startedAt));
  }
}

/**
 * Puts the cards of the trace's tasks right under the tool log of
 * `messageEl`, or takes them away. Cards that are there already are updated
 * in place.
 */
export function syncTaskCards(messageEl, trace) {
  if (!messageEl) return;
  const log = messageEl.querySelector(':scope > .chat-tool-log');
  let wrap = messageEl.querySelector(':scope > .chat-tasks');
  const tasks = log ? tasksOf(trace) : [];
  if (tasks.length === 0) {
    wrap?.remove();
    return;
  }
  if (!wrap) {
    wrap = el('div', 'chat-tasks');
    log.after(wrap);
  } else if (wrap.previousElementSibling !== log) {
    log.after(wrap);
  }
  const byId = new Map([...wrap.querySelectorAll(':scope > .chat-task')].map((card) => [card.dataset.taskId, card]));
  const order = [];
  for (const task of tasks) {
    const card = byId.get(task.id) || buildCard(task);
    byId.delete(task.id);
    updateCard(card, task);
    order.push(card);
  }
  for (const stale of byId.values()) stale.remove();
  order.forEach((card, index) => {
    if (wrap.children[index] !== card) wrap.insertBefore(card, wrap.children[index] || null);
  });
  if (!ticker && tasks.some((task) => task.status === DELEGATED_TASK_STATUS.RUNNING)) {
    ticker = setInterval(tick, 1000);
    // Never what keeps a process alive (the DOM tests run under Node).
    ticker?.unref?.();
  }
}
