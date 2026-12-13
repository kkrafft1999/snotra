/**
 * The archive (#1508): the chats taken out of the history column.
 *
 * The bin asks before it deletes (#582), because deleting is final.
 * Archiving is not: one click puts a chat away, and this dialog is the way
 * back. That is the whole reason it exists — a control that acts without a
 * question needs somewhere the action can be undone, and the row the chat
 * left is gone by then.
 *
 * It lists the archived chats of the open folder, newest first, each with
 * *Restore*. A restored row leaves the list at once; the history column is
 * redrawn by the caller. Nothing is deleted from here — the archive keeps
 * what it has until the chat is back in the column.
 */

import { formatHistoryTime } from '../chat/messageUtils.js';
import { t, tMessage, onLocaleChange } from '../i18n.js';
import contracts from '../generated/contracts.js';
import { formatCostAmount } from './CostPanel.js';

const { normalizeSessionCost, summarizeSessionCost } = contracts;

const FOCUSABLE = 'button:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * @param {object} deps
 * @param {any} deps.api
 * @param {() => Promise<void>|void} [deps.onRestored]  one chat came back
 */
export function initChatArchiveDialog({ api, onRestored = () => {} }) {
  const root = document.getElementById('modal-chat-archive');
  const backdrop = document.getElementById('modal-chat-archive-backdrop');
  const dialog = root?.querySelector('.chat-archive-dialog');
  const listEl = document.getElementById('modal-chat-archive-list');
  const emptyEl = document.getElementById('modal-chat-archive-empty');
  const statusEl = document.getElementById('modal-chat-archive-status');
  const doneBtn = document.getElementById('modal-chat-archive-done');
  const closeBtn = document.getElementById('modal-chat-archive-close');

  if (!root || !dialog || !listEl) {
    return { open: async () => {}, isOpen: () => false };
  }

  let lastFocused = null;
  /** The rows on screen, so a language change can redraw them. */
  let shown = [];

  function isOpen() {
    return !root.classList.contains('hidden');
  }

  function announce(text) {
    if (!statusEl) return;
    statusEl.textContent = '';
    statusEl.textContent = text;
  }

  function buildRow(s) {
    const item = document.createElement('li');
    item.className = 'chat-archive-row';
    item.dataset.chatId = s.id;
    const body = document.createElement('div');
    body.className = 'chat-archive-row-body';
    const title = tMessage(s.title) || t('chat.title.new');
    const titleEl = document.createElement('span');
    titleEl.className = 'chat-archive-row-title';
    titleEl.textContent = title;
    // Cut off with an ellipsis, a long title is readable on hover.
    titleEl.title = title;
    const meta = document.createElement('span');
    meta.className = 'chat-archive-row-meta';
    meta.textContent = formatHistoryTime(s.updatedAt);
    const cost = normalizeSessionCost(s.cost);
    if (cost) {
      const summary = summarizeSessionCost(cost);
      const costEl = document.createElement('span');
      costEl.className = 'chat-archive-row-cost';
      costEl.textContent = formatCostAmount(summary);
      meta.append(' · ', costEl);
    }
    body.append(titleEl, meta);
    const restore = document.createElement('button');
    restore.type = 'button';
    restore.className = 'btn-secondary chat-archive-row-restore';
    restore.textContent = t('history.archive.restore');
    restore.setAttribute('aria-label', t('history.archive.restore.label', { title }));
    restore.addEventListener('click', async () => { await restoreOne(s.id, title, restore); });
    item.append(body, restore);
    return item;
  }

  function draw() {
    listEl.replaceChildren();
    for (const s of shown) listEl.appendChild(buildRow(s));
    emptyEl?.classList.toggle('hidden', shown.length > 0);
  }

  /**
   * Busy rather than disabled while main answers: a disabled button would
   * drop the focus, and the focus is what moves on to the next row.
   */
  async function whileBusy(button, run) {
    if (button.getAttribute('aria-busy') === 'true') return undefined;
    button.setAttribute('aria-busy', 'true');
    try {
      return await run();
    } catch {
      // The channel itself failed. `null` is the answer: the caller says in
      // the dialog's status line that it did not work, which is all the user
      // can do anything with here.
      return null;
    } finally {
      button.removeAttribute('aria-busy');
    }
  }

  /** After a restore the focus stays in the dialog: the next row, else *Close*. */
  function focusAfterRestore(index) {
    const buttons = listEl.querySelectorAll('.chat-archive-row-restore');
    const target = buttons[Math.min(index, buttons.length - 1)];
    if (target) target.focus();
    else doneBtn?.focus();
  }

  async function restoreOne(id, title, button) {
    const index = shown.findIndex((s) => s.id === id);
    const result = await whileBusy(button, () => api.setChatArchived(id, false));
    if (result === undefined) return;
    if (!result?.ok) {
      announce(t('history.archive.restore.failed'));
      return;
    }
    shown = shown.filter((s) => s.id !== id);
    draw();
    announce(t('history.archive.restored', { title }));
    focusAfterRestore(Math.max(0, index));
    await onRestored();
  }

  async function load() {
    let archive;
    try {
      archive = await api.getArchivedChats();
    } catch {
      // Unreadable or the channel failed — one and the same for the dialog:
      // it shows no list and says so below, instead of an empty archive.
      archive = null;
    }
    if (!archive) {
      shown = [];
      draw();
      announce(t('history.archive.loadFailed'));
      return false;
    }
    shown = (Array.isArray(archive.sessions) ? [...archive.sessions] : [])
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    draw();
    return true;
  }

  async function open() {
    if (!isOpen()) {
      lastFocused = document.activeElement;
      root.classList.remove('hidden');
      root.setAttribute('aria-hidden', 'false');
    }
    announce('');
    await load();
    doneBtn?.focus();
  }

  function close() {
    if (!isOpen()) return;
    root.classList.add('hidden');
    root.setAttribute('aria-hidden', 'true');
    shown = [];
    listEl.replaceChildren();
    announce('');
    const back = lastFocused;
    lastFocused = null;
    if (back && back.isConnected) back.focus();
  }

  doneBtn?.addEventListener('click', close);
  closeBtn?.addEventListener('click', close);
  backdrop?.addEventListener('click', close);

  // Focus cage: Tab runs in a circle inside the dialog, Escape closes it.
  root.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
      return;
    }
    if (event.key !== 'Tab') return;
    const items = Array.from(dialog.querySelectorAll(FOCUSABLE))
      .filter((el) => !el.disabled && !el.closest('.hidden'));
    if (items.length === 0) {
      event.preventDefault();
      return;
    }
    const first = items[0];
    const last = items[items.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });

  // The static labels follow through data-i18n; the rows are built here.
  onLocaleChange(() => {
    if (isOpen()) draw();
  });

  return { open, isOpen };
}
