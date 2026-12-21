/**
 * *Set up like…* (#1585): what another workspace has of its own, to pick
 * from for the open one. It opens from the welcome and looks like the setup
 * list's dialog, because it asks the same kind of question: what comes over
 * is ticked, what has to be granted is not, and what is not copied is said.
 *
 * Nothing here grants. The ticks go to main, which compares the two
 * workspaces again and asks the system's confirmation for every grant.
 */

import { t, tMessage } from '../i18n.js';
import { isCancelledResult } from '../state/tool-permissions.js';
import { cageFocus, closeButton, dialogButton, el, segmented } from '../utils/dialog-parts.js';
import { describeSetUpLike } from '../utils/set-up-like-view.js';
import { takeOverLabel } from '../utils/workspace-welcome-view.js';
import { workspaceIcon } from './WorkspacePage.js';

let opened = 0;

/**
 * Opens the dialog; resolves to main's answer once something was taken over,
 * to main's refusal when there is nothing to show, or to null when it was
 * closed without.
 *
 * @param {object} deps
 * @param {any} deps.api
 * @param {string} deps.root  the open folder
 * @param {string} deps.from  the workspace to copy from
 * @param {string} [deps.homeDir]
 */
export async function openSetUpLike({ api, root, from, homeDir = '' }) {
  const read = async () => {
    const answer = await api.describeSetUpLike({ root, from }).catch((err) => {
      console.warn('[set up like] could not be read:', err?.message ?? err);
      return null;
    });
    return answer;
  };
  const first = await read();
  if (!first?.ok) return { ok: false, error: first?.error || null };

  return new Promise((resolve) => {
    const id = `set-up-like-${++opened}`;
    const back = document.activeElement;
    const modal = el('div', 'modal setup-list-modal');
    const backdrop = el('div', 'modal-backdrop');
    const dialog = el('div', 'modal-dialog setup-list-dialog set-up-like-dialog');
    dialog.tabIndex = -1;
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-labelledby', `${id}-title`);
    modal.append(backdrop, dialog);
    let current = first;
    let closed = false;
    let busy = false;
    let error = '';
    const ticks = new Map();

    function close(answer = null) {
      // While main is at work the outcome is waited for, and then said.
      if (closed || busy) return;
      closed = true;
      modal.remove();
      if (back && back.isConnected && back !== document.body) back.focus({ preventScroll: true });
      resolve(answer);
    }

    function render() {
      const view = describeSetUpLike(current, { homeDir });
      const header = el('header', 'setup-list-dialog__header');
      const heading = el('div', 'setup-list-dialog__heading');
      const kicker = el('p', 'setup-list-dialog__kicker');
      kicker.append(workspaceIcon('room', 14), el('span', '', view.kicker));
      const title = el('h2', 'setup-list-dialog__title', view.title);
      title.id = `${id}-title`;
      heading.append(kicker, title);
      header.append(heading, closeButton(t('workspaceLike.dialog.close'), () => close()));

      const body = el('div', 'modal-dialog__body setup-list-dialog__body');
      const boxes = [];
      for (const section of view.sections) {
        const label = el('h3', 'setup-list-dialog__section', section.label);
        label.id = `${id}-${section.group}`;
        const rows = el('ul', 'setup-list-rows');
        rows.setAttribute('aria-labelledby', label.id);
        for (const row of section.rows) {
          const item = el('li', 'setup-list-row');
          const text = el('span', 'setup-list-row__text');
          text.append(segmented('setup-list-row__name', row.label));
          if (row.detail) text.append(el('span', 'setup-list-row__why', row.detail));
          if (row.title) text.title = row.title;
          const main = el(row.checkable ? 'label' : 'div', 'setup-list-row__main');
          if (row.checkable) {
            const box = el('input', 'setup-list-row__check');
            box.type = 'checkbox';
            box.dataset.id = row.id;
            box.checked = ticks.has(row.id) ? ticks.get(row.id) : row.checked;
            box.addEventListener('change', () => {
              ticks.set(row.id, box.checked);
              updatePrimary();
            });
            boxes.push(box);
            main.append(box, text);
          } else {
            main.append(workspaceIcon(row.icon, 16), text);
          }
          item.append(main);
          rows.append(item);
        }
        body.append(label, rows);
      }
      if (boxes.length === 0) body.prepend(el('p', 'setup-list-dialog__nothing', t('workspaceLike.dialog.nothing')));

      const footer = el('footer', 'modal-dialog__footer setup-list-dialog__footer');
      const note = el('p', 'setup-list-dialog__note', boxes.length > 0 ? view.note : '');
      note.id = `${id}-note`;
      dialog.setAttribute('aria-describedby', note.id);
      const alert = el('p', 'setup-list-dialog__error', error);
      alert.setAttribute('role', 'alert');
      const actions = el('div', 'modal-actions');
      actions.append(dialogButton('btn-secondary', t(boxes.length > 0 ? 'workspaceLike.dialog.cancel' : 'setupList.dialog.done'), () => close()));
      const primary = boxes.length > 0
        ? dialogButton('btn-primary set-up-like-dialog__take', '', () => {
          take(boxes, primary).catch((err) => console.warn('[set up like] could not be finished:', err?.message ?? err));
        })
        : null;
      if (primary) actions.append(primary);
      footer.append(note, alert, actions);
      dialog.replaceChildren(header, body, footer);

      function updatePrimary() {
        if (!primary) return;
        const count = boxes.filter((box) => box.checked).length;
        primary.textContent = takeOverLabel(count);
        primary.disabled = count === 0;
      }
      updatePrimary();
    }

    async function take(boxes, primary) {
      if (busy) return;
      busy = true;
      dialog.setAttribute('aria-busy', 'true');
      const answer = await api.acceptSetUpLike({ root, from, ids: boxes.filter((box) => box.checked).map((box) => box.dataset.id) })
        .catch((err) => {
          console.warn('[set up like] failed:', err?.message ?? err);
          return null;
        });
      busy = false;
      dialog.removeAttribute('aria-busy');
      if (answer?.ok) {
        close({ ...answer, like: current.like });
        return;
      }
      if (closed) return;
      // A cancelled system dialog leaves everything as it was.
      if (isCancelledResult(answer)) {
        primary.focus();
        return;
      }
      error = tMessage(answer?.error) || t('setupList.dialog.failed');
      if (answer?.error?.key === 'workspaceLike.error.changed') {
        const fresh = await read();
        if (fresh?.ok) current = fresh;
      }
      if (closed) return;
      render();
      dialog.querySelector('.set-up-like-dialog__take')?.focus();
    }

    cageFocus(modal, dialog, () => close());
    backdrop.addEventListener('click', () => close());
    render();
    document.body.append(modal);
    dialog.focus({ preventScroll: true });
  });
}
