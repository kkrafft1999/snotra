/**
 * A workspace that was moved (#1585): Snotra recognises it by the id of its
 * setup list, or the user points at it with *Find …* in the switcher, and
 * this dialog offers to carry its setup over — variant A of the mockup the
 * user picked. It comes before the setup list's own dialog: what is carried
 * over does not have to be granted again.
 *
 * Nothing here moves anything by itself. An id is copied with its folder, so
 * the dialog names what would come along and asks; main then checks again
 * that the old folder is gone and asks the system's confirmation before a
 * grant changes hands. *Not now* leaves everything for this run of the app.
 */

import { t, tMessage } from '../i18n.js';
import { isCancelledResult } from '../state/tool-permissions.js';
import { cageFocus, closeButton, dialogButton, el, segmented } from '../utils/dialog-parts.js';
import { describeMove } from '../utils/workspace-move-view.js';
import { workspaceIcon } from './WorkspacePage.js';

let opened = 0;

/**
 * @param {object} deps
 * @param {any} deps.api  the preload bridge
 * @param {() => string|null} deps.getRoot  the open folder
 * @param {() => string} [deps.getHomeDir]
 * @param {() => void} [deps.onMoved]  what shows grants, items and chats reads again
 */
export function initWorkspaceMovePrompt({ api, getRoot, getHomeDir = () => '', onMoved = () => {} }) {
  /** Offers answered with *Not now* in this run. */
  const later = new Set();
  let current = null;

  const keyOf = (offer) => `${offer.root}\n${offer.from}`;

  async function ask(call) {
    try {
      const offer = await call();
      return offer?.ok && offer.state === 'moved' && offer.root === getRoot() ? offer : null;
    } catch (err) {
      console.warn('[workspace move] could not be read:', err?.message ?? err);
      return null;
    }
  }

  /**
   * The folder `root` was opened. Resolves once the offer is answered, or at
   * once when there is none, so that what comes next can wait for it.
   */
  async function check(root = getRoot()) {
    current?.close();
    if (!root || typeof api?.offerWorkspaceMove !== 'function') return false;
    const offer = await ask(() => api.offerWorkspaceMove(root));
    if (!offer || current || later.has(keyOf(offer))) return false;
    return show(offer);
  }

  /** The user pointed at the open folder as the place `from` went to. */
  async function found(from) {
    current?.close();
    const offer = await ask(() => api.describeWorkspaceMove(from));
    if (!offer || current) return false;
    if (offer.carries) return show(offer);
    // Nothing is kept for it: only the switcher's entry is replaced.
    const moved = await api.moveWorkspace({ root: offer.root, from: offer.from }).catch((err) => {
      console.warn('[workspace move] the old entry stays:', err?.message ?? err);
      return null;
    });
    if (moved?.ok) onMoved();
    return moved?.ok === true;
  }

  /** Resolves to true when the setup was carried over. */
  function show(offer) {
    return new Promise((resolve) => {
      const id = `workspace-move-${++opened}`;
      const back = document.activeElement;
      const modal = el('div', 'modal setup-list-modal');
      const backdrop = el('div', 'modal-backdrop');
      const dialog = el('div', 'modal-dialog setup-list-dialog workspace-move-dialog');
      dialog.tabIndex = -1;
      dialog.setAttribute('role', 'dialog');
      dialog.setAttribute('aria-modal', 'true');
      dialog.setAttribute('aria-labelledby', `${id}-title`);
      dialog.setAttribute('aria-describedby', `${id}-intro ${id}-note`);
      modal.append(backdrop, dialog);
      let closed = false;
      let busy = false;
      let moved = false;

      function close() {
        // While main is at work the outcome is waited for, and then said.
        if (closed || busy) return;
        closed = true;
        if (!moved) later.add(keyOf(offer));
        modal.remove();
        if (current === handle) current = null;
        if (back && back.isConnected && back !== document.body) back.focus({ preventScroll: true });
        resolve(moved);
      }

      const view = describeMove(offer, { homeDir: getHomeDir() });
      const header = el('header', 'setup-list-dialog__header');
      const heading = el('div', 'setup-list-dialog__heading');
      const kicker = el('p', 'setup-list-dialog__kicker');
      kicker.append(workspaceIcon('room', 14), el('span', '', view.kicker));
      const title = el('h2', 'setup-list-dialog__title', view.title);
      title.id = `${id}-title`;
      const intro = el('p', 'setup-list-dialog__purpose');
      intro.id = `${id}-intro`;
      intro.append(segmented('', view.intro));
      heading.append(kicker, title, intro);
      header.append(heading, closeButton(t('workspaceMove.dialog.close'), () => close()));

      const body = el('div', 'modal-dialog__body setup-list-dialog__body');
      if (view.warning) body.append(el('p', 'setup-list-dialog__problem', view.warning));
      for (const section of view.sections) {
        const label = el('h3', 'setup-list-dialog__section', section.label);
        label.id = `${id}-${section.id}`;
        const rows = el('ul', 'setup-list-rows');
        rows.setAttribute('aria-labelledby', label.id);
        for (const row of section.rows) {
          const item = el('li', 'setup-list-row');
          const main = el('div', 'setup-list-row__main');
          const text = el('span', 'setup-list-row__text');
          text.append(segmented('setup-list-row__name', row.label));
          if (row.detail) text.append(el('span', 'setup-list-row__why', row.detail));
          if (row.title) text.title = row.title;
          main.append(workspaceIcon(row.icon, 16), text);
          item.append(main);
          rows.append(item);
        }
        body.append(label, rows);
      }

      const footer = el('footer', 'modal-dialog__footer setup-list-dialog__footer');
      const note = el('p', 'setup-list-dialog__note', view.note);
      note.id = `${id}-note`;
      const alert = el('p', 'setup-list-dialog__error', '');
      alert.setAttribute('role', 'alert');
      const actions = el('div', 'modal-actions');
      const primary = dialogButton('btn-primary workspace-move-dialog__carry', t('workspaceMove.dialog.carry'), () => {
        carry().catch((err) => console.warn('[workspace move] could not be finished:', err?.message ?? err));
      });
      actions.append(dialogButton('btn-secondary', t('workspaceMove.dialog.later'), () => close()), primary);
      footer.append(note, alert, actions);
      dialog.append(header, body, footer);

      async function carry() {
        if (busy) return;
        busy = true;
        alert.textContent = '';
        primary.setAttribute('aria-disabled', 'true');
        dialog.setAttribute('aria-busy', 'true');
        let answer = null;
        try {
          answer = await api.moveWorkspace({ root: offer.root, from: offer.from });
        } catch (err) {
          console.warn('[workspace move] failed:', err?.message ?? err);
        }
        busy = false;
        dialog.removeAttribute('aria-busy');
        primary.removeAttribute('aria-disabled');
        if (answer?.ok) {
          moved = true;
          onMoved();
        }
        if (closed) return;
        if (answer?.ok) {
          if (!(answer.notConfirmed?.length > 0)) {
            close();
            return;
          }
          // An execution tool is switched on by its own confirmation (#1104); say what stayed off.
          const said = el('p', 'setup-list-dialog__outcome', t('workspaceMove.dialog.partly', { names: answer.notConfirmed.join(', ') }));
          said.setAttribute('role', 'status');
          body.replaceChildren(said);
          const done = dialogButton('btn-primary', t('setupList.dialog.done'), () => close());
          actions.replaceChildren(done);
          note.textContent = '';
          done.focus();
          return;
        }
        // A cancelled system dialog leaves everything as it was.
        if (!isCancelledResult(answer)) alert.textContent = tMessage(answer?.error) || t('setupList.dialog.failed');
        primary.focus();
      }

      cageFocus(modal, dialog, () => close());
      backdrop.addEventListener('click', () => close());
      const handle = { close };
      current = handle;
      document.body.append(modal);
      dialog.focus({ preventScroll: true });
    });
  }

  return { check, found, isOpen: () => current !== null, close: () => current?.close() };
}
