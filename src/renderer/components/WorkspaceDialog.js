/**
 * The workspace page in a dialog (#1640).
 *
 * Until 1.41 the page opened in the middle column, where a file would be. It
 * took the file's place there, and its look-and-adjust rhythm fitted a
 * dialog better: open it, set what this workspace should differ in, close
 * it — the file on show stays where it was.
 *
 * The dialog is a frame around the page (`WorkspacePage.js`): the head with
 * the folder's name and path sits in the dialog's header, out of the page's
 * scroll area, and the page scrolls below it. It is mounted on open and taken
 * down on close, so nothing listens while the dialog is shut.
 *
 * By ⌘J / Ctrl+J it opens small, with nothing but the field *What do you need
 * here?* (#1682), and grows into the page when something leads there.
 *
 * Its markup comes first among the modals in `index.html`. All modals share
 * one z-index, so the order is the stacking: the settings a row leads to,
 * and every dialog the page opens, come up above it.
 */

import { onLocaleChange } from '../i18n.js';

const FOCUSABLE = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

/**
 * @param {object} deps
 * @param {{ mount: Function }|null} deps.page  `createWorkspacePage(...)`
 * @param {() => string|null} deps.getRoot  the open folder
 * @param {() => void} [deps.onClosed]
 */
export function initWorkspaceDialog({ page, getRoot, onClosed = () => {} }) {
  const root = document.getElementById('modal-workspace');
  const backdrop = document.getElementById('modal-workspace-backdrop');
  const dialog = root?.querySelector('.ws-dialog');
  const head = document.getElementById('modal-workspace-head');
  const body = document.getElementById('modal-workspace-body');
  const closeBtn = document.getElementById('modal-workspace-close');
  const doneBtn = document.getElementById('modal-workspace-done');
  const note = document.getElementById('modal-workspace-note');

  if (!page || !root || !dialog || !head || !body) {
    return { open: () => false, find: () => false, close() {}, isOpen: () => false, refresh: async () => {} };
  }

  /** The mounted page while the dialog is open. */
  let instance = null;
  /** Where the keyboard goes back to on close. */
  let returnTo = null;

  function isOpen() {
    return !root.classList.contains('hidden');
  }

  function focusHeading() {
    const heading = head.querySelector('.ws-page__name');
    (heading || dialog).focus({ preventScroll: true });
  }

  /**
   * Opens the page of the folder open now. `returnTo` is where the keyboard
   * goes on close — the control that opened it, when the opener itself is
   * gone by then (a menu item). `reveal` — `{ kind, id }` — opens a
   * kind and goes to a row or an *Add …* there once the page has read
   * (#1583): the sandbox from the folder shield, say. False without a
   * folder. `field` opens it small, on the field that finds everything.
   */
  function open({ returnTo: opener = null, reveal = null, field = false } = {}) {
    if (!getRoot()) return false;
    if (isOpen()) {
      if (reveal) instance?.reveal?.(reveal);
      else if (field) instance?.find?.();
      else focusHeading();
      return true;
    }
    returnTo = opener || document.activeElement;
    root.classList.remove('hidden');
    root.setAttribute('aria-hidden', 'false');
    const small = (on) => dialog.classList.toggle('ws-dialog--field', on);
    small(field);
    instance = page.mount(body, { headHost: head, labelHost: dialog, noteHost: note, alone: field, onGrow: () => small(false) });
    if (field) instance?.find?.();
    else focusHeading();
    if (reveal) instance?.reveal?.(reveal);
    return true;
  }

  function close({ returnFocus = true } = {}) {
    if (!isOpen()) return;
    try {
      instance?.unmount?.();
    } catch (err) {
      console.warn('[workspace dialog] the page failed to unmount:', err?.message ?? err);
    }
    instance = null;
    body.replaceChildren();
    head.replaceChildren();
    dialog.removeAttribute('aria-label');
    dialog.classList.remove('ws-dialog--field');
    if (note) note.textContent = '';
    root.classList.add('hidden');
    root.setAttribute('aria-hidden', 'true');
    const back = returnTo;
    returnTo = null;
    if (returnFocus && back && back.isConnected && back !== document.body) back.focus({ preventScroll: true });
    onClosed();
  }

  /** *What do you need here?* (#1682): the field alone, or on the page that is open. False without a folder. */
  function find({ returnTo: opener = null } = {}) {
    return open({ returnTo: opener, field: true });
  }

  /** The folder or one of its settings changed: the page reads again. */
  async function refresh() {
    if (!isOpen()) return;
    if (!getRoot()) {
      close();
      return;
    }
    try {
      await instance?.refresh?.();
    } catch (err) {
      console.warn('[workspace dialog] the page failed to refresh:', err?.message ?? err);
    }
  }

  for (const node of [closeBtn, doneBtn, backdrop]) node?.addEventListener('click', () => close());

  // Focus cage: Tab runs in a circle inside the dialog, Escape closes it. A
  // row menu takes its Escape for itself first and stops it there.
  root.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      if (event.defaultPrevented) return;
      event.preventDefault();
      close();
      return;
    }
    if (event.key !== 'Tab') return;
    const items = Array.from(dialog.querySelectorAll(FOCUSABLE))
      .filter((node) => !node.closest('[hidden], .hidden') && node.getClientRects().length > 0);
    if (items.length === 0) {
      event.preventDefault();
      return;
    }
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    // The heading takes the focus on opening but no Tab: with nothing to stop
    // at before it — no sign to change (#1679) — backwards goes round.
    const heading = head.querySelector('.ws-page__name');
    const atStart = active === first || !dialog.contains(active)
      || (active === heading && !(first.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING));
    if (event.shiftKey && atStart) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  });

  // The page's rows are built at runtime; the frame's labels follow data-i18n.
  onLocaleChange(() => {
    if (isOpen()) instance?.applyLabels?.();
  });

  return { open, find, close, isOpen, refresh };
}
