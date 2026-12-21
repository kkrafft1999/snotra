/**
 * The welcome of a new workspace (#1585), in the centre pane: what the base
 * kit brings, what Snotra suggests for this folder, and *Just start* —
 * variant A of the mockup the user picked, drawn first in the concept
 * (#1250). It takes the place the README would have (#351), once, and never
 * blocks: a file from the tree, the chat, or *Just start* go on past it. The
 * workspace page brings it back.
 *
 * The suggestions come from rules in main, not from the model. A tick grants
 * nothing here: main looks again, takes over only what it would suggest
 * itself, and asks the system's confirmation for a folder outside. *Set up
 * like…* below them opens a dialog of its own.
 */

import { onLocaleChange, t, tMessage, tPlural } from '../i18n.js';
import { isCancelledResult } from '../state/tool-permissions.js';
import { dialogButton, el, segmented } from '../utils/dialog-parts.js';
import { tildePath } from '../utils/program-allowance-view.js';
import { describeSuggestion, describeThere, takeOverLabel } from '../utils/workspace-welcome-view.js';
import { openSetUpLike } from './SetUpLikeDialog.js';
import { workspaceIcon } from './WorkspacePage.js';

/**
 * @param {object} deps
 * @param {any} deps.api  the preload bridge
 * @param {HTMLElement} deps.host  the element in the centre pane
 * @param {() => string|null} deps.getRoot
 * @param {() => string} [deps.getHomeDir]
 * @param {() => unknown} [deps.ticket]  the state of the pane before the folder was looked at
 * @param {(since: unknown) => Promise<boolean>} deps.present  brings the pane up with `host` in it; false when an
 *   editor kept it, or the pane showed something else since `since` (null: whatever it shows)
 * @param {() => void} deps.leave  *Just start*: the pane as it would have been without the welcome
 * @param {() => void} deps.openPage  the workspace page
 * @param {() => void} [deps.onTaken]  what shows items and grants reads again
 */
export function initWorkspaceWelcome({ api, host, getRoot, getHomeDir = () => '', ticket = () => null, present, leave, openPage, onTaken = () => {} }) {
  /** What is on show: main's review, and what was taken over since. */
  let shown = null;
  /** Ticks the user changed, kept across a redraw. */
  let ticks = new Map();
  let taken = [];
  /** The workspace picked in *Set up like…*, kept across a redraw. */
  let likeRoot = '';
  let error = '';
  let busy = false;

  async function review(request) {
    try {
      const answer = await api.reviewWorkspaceArrival(request);
      return answer?.ok && answer.root === getRoot() ? answer : null;
    } catch (err) {
      console.warn('[welcome] the folder could not be looked at:', err?.message ?? err);
      return null;
    }
  }

  async function show(answer, since = null) {
    shown = answer;
    ticks = new Map();
    taken = [];
    error = '';
    render();
    if (!(await present(since))) {
      shown = null;
      return false;
    }
    api.noteWorkspaceWelcomed(answer.root).catch((err) => console.warn('[welcome] could not be remembered as shown:', err?.message ?? err));
    return true;
  }

  /** A folder was opened: shows the welcome when it is new. */
  async function showIfDue(root) {
    if (!root || typeof api?.reviewWorkspaceArrival !== 'function') return false;
    const since = ticket();
    const answer = await review({ root, onlyDue: true });
    return answer?.due === true ? show(answer, since) : false;
  }

  /** From the workspace page: again, whatever the folder has by now. */
  async function open() {
    const root = getRoot();
    const answer = root ? await review({ root }) : null;
    if (!answer || !(await show(answer))) return false;
    host.querySelector('.ws-welcome__title')?.focus({ preventScroll: true });
    return true;
  }

  function render() {
    host.replaceChildren();
    if (!shown) return;
    const column = el('div', 'ws-welcome');
    const kicker = el('p', 'ws-welcome__kicker');
    kicker.append(workspaceIcon('room', 14), el('span', '', t(shown.due ? 'workspaceWelcome.kicker.new' : 'workspaceWelcome.kicker')));
    const title = el('h1', 'ws-welcome__title', shown.name);
    title.id = 'workspace-welcome-title';
    title.tabIndex = -1;
    column.append(kicker, title, el('p', 'ws-welcome__lead', t('workspaceWelcome.lead')));

    const chips = el('ul', 'setup-list-chips');
    for (const text of describeThere(shown.there)) chips.append(el('li', 'setup-list-chip', text));
    column.append(section('there', t('workspaceWelcome.there'), chips));

    const suggestions = (shown.suggestions || []).map((entry) => describeSuggestion(entry, { homeDir: getHomeDir() }));
    const boxes = [];
    if (suggestions.length > 0) {
      const rows = el('ul', 'setup-list-rows');
      for (const entry of suggestions) {
        const item = el('li', 'setup-list-row');
        const label = el('label', 'setup-list-row__main');
        const box = el('input', 'setup-list-row__check');
        box.type = 'checkbox';
        box.checked = ticks.has(entry.id) ? ticks.get(entry.id) : entry.checked;
        box.dataset.id = entry.id;
        box.addEventListener('change', () => {
          ticks.set(entry.id, box.checked);
          updatePrimary();
        });
        boxes.push(box);
        const text = el('span', 'setup-list-row__text');
        text.append(segmented('setup-list-row__name', entry.label), el('span', 'setup-list-row__why', entry.detail));
        if (entry.title) text.title = entry.title;
        label.append(box, text);
        item.append(label);
        rows.append(item);
      }
      column.append(section('suggested', t('workspaceWelcome.suggested', { count: suggestions.length }), rows));
    } else if (taken.length === 0) {
      column.append(el('p', 'ws-welcome__quiet', t('workspaceWelcome.none')));
    }

    const status = el('p', 'ws-welcome__status');
    status.setAttribute('role', 'status');
    if (taken.length > 0) status.append(workspaceIcon('check', 14), el('span', '', t('workspaceWelcome.taken', { names: taken.join(' · ') })));
    const alert = el('p', 'setup-list-dialog__error', error);
    alert.setAttribute('role', 'alert');

    const actions = el('div', 'ws-welcome__actions');
    const primary = boxes.length > 0
      ? dialogButton('btn-primary ws-welcome__take', '', () => {
        take(boxes).catch((err) => console.warn('[welcome] could not be finished:', err?.message ?? err));
      })
      : null;
    const start = dialogButton(primary ? 'btn-secondary ws-welcome__start' : 'btn-primary ws-welcome__start', t('workspaceWelcome.start'), () => {
      close();
      leave();
    });
    if (primary) actions.append(primary);
    actions.append(start, dialogButton('btn-secondary', t('workspaceWelcome.page'), openPage));
    column.append(status, alert, actions);
    if (shown.similar?.length > 0) column.append(likeLine(shown.similar));
    host.append(column);

    function updatePrimary() {
      if (!primary) return;
      const count = boxes.filter((box) => box.checked).length;
      primary.textContent = takeOverLabel(count);
      primary.disabled = count === 0;
    }
    updatePrimary();
  }

  function section(id, label, content) {
    const node = el('section', 'ws-welcome__section');
    const heading = el('h2', 'setup-list-dialog__section', label);
    heading.id = `workspace-welcome-${id}`;
    node.setAttribute('aria-labelledby', heading.id);
    node.append(heading, content);
    return node;
  }

  /** *Set up like…*: another workspace to copy from, picked by name. */
  function likeLine(similar) {
    const line = el('div', 'ws-welcome__like');
    const label = el('label', 'ws-welcome__like-label', t('workspaceLike.label'));
    label.htmlFor = 'workspace-welcome-like';
    const select = el('select', 'changes-select ws-welcome__select');
    select.id = label.htmlFor;
    for (const entry of similar) {
      const twice = similar.some((other) => other !== entry && other.name === entry.name);
      const option = el('option', '', twice ? `${entry.name} — ${tildePath(entry.root, getHomeDir())}` : entry.name);
      option.value = entry.root;
      select.append(option);
    }
    if (similar.some((entry) => entry.root === likeRoot)) select.value = likeRoot;
    select.addEventListener('change', () => { likeRoot = select.value; });
    const look = dialogButton('btn-secondary btn-small ws-welcome__look', t('workspaceLike.look'), () => {
      setUpLike(select.value).catch((err) => console.warn('[welcome] could not be set up like another:', err?.message ?? err));
    });
    line.append(label, select, look, el('p', 'ws-welcome__like-note', t('workspaceLike.explain')));
    return line;
  }

  async function setUpLike(from) {
    const of = shown;
    if (busy || !of) return;
    busy = true;
    let answer = null;
    try {
      answer = await openSetUpLike({ api, root: of.root, from, homeDir: getHomeDir() });
    } finally {
      busy = false;
    }
    if (!answer) return;
    if (answer.ok) onTaken();
    const fresh = await review({ root: of.root });
    if (shown !== of) return;
    if (!answer.ok) error = tMessage(answer.error) || t('setupList.dialog.failed');
    else if (answer.taken > 0) taken = [...taken, tPlural('workspaceLike.taken', answer.taken, { like: answer.like })];
    if (answer.ok) error = answer.failed?.length > 0 ? tPlural('workspaceLike.partly', answer.failed.length) : '';
    if (fresh) shown = { ...fresh, due: of.due };
    render();
    host.querySelector(answer.ok ? '.ws-welcome__start' : '.ws-welcome__look')?.focus();
  }

  async function take(boxes) {
    if (busy || !shown) return;
    const of = shown;
    const ids = boxes.filter((box) => box.checked).map((box) => box.dataset.id);
    const words = new Map(shown.suggestions.map((entry) => [entry.id,
      describeSuggestion(entry, { homeDir: getHomeDir() }).label.map((segment) => segment.text).join('')]));
    busy = true;
    host.setAttribute('aria-busy', 'true');
    let answer = null;
    try {
      answer = await api.acceptWorkspaceSuggestions({ root: of.root, ids });
    } catch (err) {
      console.warn('[welcome] could not take over:', err?.message ?? err);
    }
    if (answer?.ok) onTaken();
    // A cancelled system dialog leaves everything as it was.
    const fresh = answer?.ok || (!isCancelledResult(answer) && answer?.error?.key === 'workspaceWelcome.error.changed')
      ? await review({ root: of.root })
      : null;
    busy = false;
    host.removeAttribute('aria-busy');
    if (shown !== of) return;
    if (answer?.ok) {
      taken = [...taken, ...(answer.taken || []).map((id) => words.get(id) || id)];
      error = answer.failed?.length > 0 ? t('workspaceWelcome.partly', { names: answer.failed.map((id) => words.get(id) || id).join(' · ') }) : '';
    } else if (!isCancelledResult(answer)) {
      error = tMessage(answer?.error) || t('setupList.dialog.failed');
    }
    if (fresh) shown = { ...fresh, due: of.due };
    render();
    host.querySelector(answer?.ok ? '.ws-welcome__start' : '.ws-welcome__take')?.focus();
  }

  /** The pane shows something else, or another folder: nothing is kept. */
  function close() {
    shown = null;
    host.replaceChildren();
  }

  onLocaleChange(() => { if (shown) render(); });

  return { showIfDue, open, close };
}
