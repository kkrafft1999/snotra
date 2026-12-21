/**
 * The setup list's dialog (#1584): what `.agents/workspace.json` of the open
 * folder asks for, put to the user — variant B of the mockup the user picked,
 * a compact list with the decisions first.
 *
 * It comes up by itself when a folder is opened whose list asks for
 * something the user has not answered yet: a list from a fresh clone, or the
 * new part of one after a `git pull`. *Later* leaves it for this run of the
 * app; the next start asks again. The workspace page opens it as well, and
 * then shows every request that is still open, not only the new ones.
 *
 * Nothing here grants. The ticks go to main, which reads the file again,
 * refuses a list that changed meanwhile and asks the system's confirmation
 * before anything is stored. What a row says comes in segments from
 * `setup-list-view.js`, so a list's own words are only ever set as text.
 *
 * The dialog is built when it opens and appended to the document, so it
 * stacks above the workspace page when the page opened it.
 */

import { t, tMessage } from '../i18n.js';
import { isCancelledResult } from '../state/tool-permissions.js';
import { basenameOf } from '../utils/nativePath.js';
import {
  describeSetupListDialog,
  describeAcceptance,
  grantButtonLabel,
} from '../utils/setup-list-view.js';
import { workspaceIcon } from './WorkspacePage.js';

const CLOSE_ICON = '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path fill="currentColor" d="M3.47 3.47a.75.75 0 0 1 1.06 0L8 6.94l3.47-3.47a.75.75 0 1 1 1.06 1.06L9.06 8l3.47 3.47a.75.75 0 1 1-1.06 1.06L8 9.06l-3.47 3.47a.75.75 0 0 1-1.06-1.06L6.94 8 3.47 4.53a.75.75 0 0 1 0-1.06z"/></svg>';

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** Segments of text and code, set as text only. */
function segmented(className, segments) {
  const node = el('span', className);
  for (const segment of segments) {
    node.append(segment.code ? el('code', '', segment.text) : document.createTextNode(segment.text));
  }
  return node;
}

let opened = 0;

/**
 * @param {object} deps
 * @param {any} deps.api  the preload bridge
 * @param {() => string|null} deps.getRoot  the open folder
 * @param {(request: { panel: string, target?: string }) => void} deps.openSettings
 * @param {() => void} [deps.onChanged]  after a list was answered: what shows grants reads again
 */
export function initSetupListPrompt({ api, getRoot, openSettings, onChanged = () => {} }) {
  /** Lists answered with *Later* in this run, by folder and content. */
  const later = new Set();
  /** The dialog while it is open. */
  let current = null;

  const keyOf = (review) => (review.state === 'invalid'
    ? `${review.root}\n${JSON.stringify(review.problem || null)}`
    : `${review.root}\n${review.hash}`);

  async function read(root) {
    if (typeof api?.reviewSetupList !== 'function') return null;
    try {
      const review = await api.reviewSetupList(root);
      return review?.ok ? review : null;
    } catch (err) {
      console.warn('[setup list] could not be read:', err?.message ?? err);
      return null;
    }
  }

  /**
   * The folder `root` was opened: its list is put to the user when it asks
   * for something not answered yet. Quiet for a folder without a list.
   */
  async function check(root = getRoot()) {
    if (!root || current) return false;
    const review = await read(root);
    if (!review || review.root !== getRoot() || current) return false;
    if (review.state === 'none') return false;
    if (review.state === 'present' && !(review.pending > 0)) return false;
    if (later.has(keyOf(review))) return false;
    show(review, { all: false });
    return true;
  }

  /** From the workspace page: every open request of the list. */
  async function open({ returnTo = null } = {}) {
    const root = getRoot();
    if (!root) return false;
    const review = await read(root);
    if (!review || review.state === 'none' || review.root !== getRoot()) return false;
    current?.close();
    show(review, { all: true, returnTo });
    return true;
  }

  function show(review, { all, returnTo = null }) {
    const id = `setup-list-${++opened}`;
    const back = returnTo || document.activeElement;
    const modal = el('div', 'modal setup-list-modal');
    const backdrop = el('div', 'modal-backdrop');
    const dialog = el('div', 'modal-dialog setup-list-dialog');
    dialog.tabIndex = -1;
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-labelledby', `${id}-title`);
    modal.append(backdrop, dialog);

    let state = { review, all };
    let busy = false;
    let closed = false;
    /** After an acceptance that switched on less than was ticked: its words. */
    let outcome = null;
    let error = '';
    /** Ticks the user changed, kept across a redraw. */
    const ticks = new Map();

    function close({ answered = false } = {}) {
      if (closed) return;
      closed = true;
      if (!answered) later.add(keyOf(state.review));
      modal.remove();
      if (current === handle) current = null;
      if (back && back.isConnected && back !== document.body) back.focus({ preventScroll: true });
    }

    function render() {
      const view = describeSetupListDialog(state.review, { all: state.all, folderName: basenameOf(state.review.root) });
      dialog.replaceChildren();
      dialog.dataset.state = outcome ? 'outcome' : view.state;

      const header = el('header', 'setup-list-dialog__header');
      const heading = el('div', 'setup-list-dialog__heading');
      const kicker = el('p', 'setup-list-dialog__kicker');
      kicker.append(workspaceIcon('list', 14), el('span', '', `${view.header.kicker} · `), el('code', '', view.header.file));
      const title = el('h2', 'setup-list-dialog__title', view.header.title);
      title.id = `${id}-title`;
      heading.append(kicker, title);
      if (view.header.purpose) {
        const purpose = el('p', 'setup-list-dialog__purpose');
        purpose.append(el('q', '', view.header.purpose));
        heading.append(purpose);
      }
      const closeBtn = el('button', 'modal-dialog__close');
      closeBtn.type = 'button';
      closeBtn.innerHTML = CLOSE_ICON;
      closeBtn.setAttribute('aria-label', t('setupList.dialog.close'));
      closeBtn.addEventListener('click', () => close());
      header.append(heading, closeBtn);

      const body = el('div', 'modal-dialog__body setup-list-dialog__body');
      const footer = el('footer', 'modal-dialog__footer setup-list-dialog__footer');
      const actions = el('div', 'modal-actions');

      if (outcome) {
        const said = el('p', 'setup-list-dialog__outcome', outcome);
        said.setAttribute('role', 'status');
        body.append(said);
        const done = el('button', 'btn-primary', t('setupList.dialog.done'));
        done.type = 'button';
        done.addEventListener('click', () => close({ answered: true }));
        actions.append(done);
        footer.append(actions);
        dialog.append(header, body, footer);
        return done;
      }

      if (view.state === 'invalid') {
        const problem = el('p', 'setup-list-dialog__problem', view.problem);
        problem.id = `${id}-problem`;
        dialog.setAttribute('aria-describedby', problem.id);
        body.append(problem, el('p', 'setup-list-dialog__hint', view.hint));
        const ok = el('button', 'btn-primary', t('setupList.dialog.done'));
        ok.type = 'button';
        ok.addEventListener('click', () => close());
        actions.append(ok);
        footer.append(actions);
        dialog.append(header, body, footer);
        return null;
      }

      const checks = [];
      for (const section of view.sections) {
        const sectionId = `${id}-${section.group}`;
        const label = el('h3', 'setup-list-dialog__section', section.label);
        label.id = sectionId;
        const list = el('ul', 'setup-list-rows');
        list.setAttribute('aria-labelledby', sectionId);
        for (const row of section.rows) {
          const item = el('li', `setup-list-row setup-list-row--${section.group}`);
          item.dataset.id = row.id;
          const text = el('span', 'setup-list-row__text');
          const name = segmented('setup-list-row__name', row.label);
          if (state.all && row.widened) name.append(' ', el('span', 'setup-list-row__badge', t('setupList.dialog.badge.widened')));
          else if (state.all && row.isNew) name.append(' ', el('span', 'setup-list-row__badge', t('setupList.dialog.badge.new')));
          const why = el('span', 'setup-list-row__why');
          if (row.reason) why.append(el('q', '', row.reason));
          if (row.reason && row.detail) why.append(' ');
          if (row.detail) why.append(row.detail);
          text.append(name);
          if (why.childNodes.length > 0) text.append(why);
          if (row.title) text.title = row.title;
          if (row.checkable) {
            const box = el('label', 'setup-list-row__main');
            const input = el('input', 'setup-list-row__check');
            input.type = 'checkbox';
            input.checked = ticks.has(row.id) ? ticks.get(row.id) : row.checked;
            input.dataset.id = row.id;
            input.addEventListener('change', () => {
              ticks.set(row.id, input.checked);
              updatePrimary();
            });
            checks.push(input);
            box.append(input, text);
            item.append(box);
          } else {
            const main = el('div', 'setup-list-row__main');
            main.append(workspaceIcon(row.icon, 16), text);
            item.append(main);
            if (row.action) {
              const go = el('button', 'btn-secondary btn-small setup-list-row__action', row.action.label);
              go.type = 'button';
              go.setAttribute('aria-label', row.action.ariaLabel);
              go.addEventListener('click', () => {
                close();
                openSettings({ ...row.action.place });
              });
              item.append(go);
            }
          }
          list.append(item);
        }
        body.append(label, list);
      }
      if (view.sections.length === 0) body.append(el('p', 'setup-list-dialog__nothing', t('setupList.dialog.nothing')));
      if (view.there.length > 0) {
        const fold = el('details', 'setup-list-dialog__there');
        const summary = el('summary');
        summary.append(workspaceIcon('chevron', 12), el('span', '', view.thereLabel));
        const chips = el('ul', 'setup-list-chips');
        for (const chip of view.there) {
          const li = el('li', 'setup-list-chip');
          li.append(chip.code ? el('code', '', chip.text) : document.createTextNode(chip.text));
          chips.append(li);
        }
        fold.append(summary, chips);
        body.append(fold);
      }

      const note = el('p', 'setup-list-dialog__note', view.note);
      note.id = `${id}-note`;
      dialog.setAttribute('aria-describedby', note.id);
      const alert = el('p', 'setup-list-dialog__error', error);
      alert.setAttribute('role', 'alert');
      const laterBtn = el('button', 'btn-secondary', t('setupList.dialog.later'));
      laterBtn.type = 'button';
      laterBtn.addEventListener('click', () => close());
      const primary = el('button', 'btn-primary setup-list-dialog__grant');
      primary.type = 'button';
      primary.addEventListener('click', () => accept(checks, primary));
      actions.append(laterBtn, primary);
      footer.append(note, alert, actions);
      dialog.append(header, body, footer);

      function updatePrimary() {
        primary.textContent = grantButtonLabel(checks.filter((input) => input.checked).length);
      }
      updatePrimary();
      return null;
    }

    async function accept(checks, primary) {
      if (busy) return;
      busy = true;
      primary.setAttribute('aria-disabled', 'true');
      dialog.setAttribute('aria-busy', 'true');
      const grant = checks.filter((input) => input.checked).map((input) => input.dataset.id);
      let answer = null;
      try {
        answer = await api.acceptSetupList({ root: state.review.root, hash: state.review.hash, grant });
      } catch (err) {
        console.warn('[setup list] could not be accepted:', err?.message ?? err);
        answer = null;
      }
      busy = false;
      dialog.removeAttribute('aria-busy');
      primary.removeAttribute('aria-disabled');
      if (closed) return;
      if (answer?.ok) {
        onChanged();
        outcome = describeAcceptance(answer);
        if (!outcome) {
          close({ answered: true });
          return;
        }
        error = '';
        render()?.focus();
        return;
      }
      // A cancelled system dialog leaves everything as it was.
      if (isCancelledResult(answer)) {
        primary.focus();
        return;
      }
      error = tMessage(answer?.error) || t('setupList.dialog.failed');
      // The file changed while the dialog was open: show what it asks now.
      if (answer?.error?.key === 'setupList.error.changed') {
        const fresh = await read(state.review.root);
        if (closed) return;
        if (fresh && fresh.state !== 'none') state = { ...state, review: fresh };
      }
      render();
      dialog.querySelector('.setup-list-dialog__grant')?.focus();
    }

    // Focus cage: Tab runs in a circle inside the dialog; Escape is *Later*.
    modal.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        close();
        return;
      }
      if (event.key !== 'Tab') return;
      const items = [...dialog.querySelectorAll(FOCUSABLE)];
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    });
    backdrop.addEventListener('click', () => close());

    const handle = { close: () => close(), element: modal };
    current = handle;
    render();
    document.body.append(modal);
    dialog.focus({ preventScroll: true });
    return handle;
  }

  return {
    check,
    open,
    isOpen: () => current !== null,
    close: () => current?.close(),
  };
}
