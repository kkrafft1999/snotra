// The small dialog behind *Add host…* on the workspace page (#1583): one
// host that commands and Python in this workspace may reach without asking.
// What may be typed is what a card could have offered; main checks it, asks
// natively and has the last word. What it refuses is said under the field,
// and the dialog stays open. A cancelled system dialog leaves it open too.

import { t, tMessage } from '../i18n.js';
import { isCancelledResult } from '../state/tool-permissions.js';

const CLOSE_ICON = '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path fill="currentColor" d="M3.47 3.47a.75.75 0 0 1 1.06 0L8 6.94l3.47-3.47a.75.75 0 1 1 1.06 1.06L9.06 8l3.47 3.47a.75.75 0 1 1-1.06 1.06L8 9.06l-3.47 3.47a.75.75 0 0 1-1.06-1.06L6.94 8 3.47 4.53a.75.75 0 0 1 0-1.06z"/></svg>';

const FOCUSABLE = 'button, input, [tabindex]:not([tabindex="-1"])';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

let opened = 0;

/**
 * Opens the dialog over the window.
 *
 * @param {object} options
 * @param {string|null} options.workspaceName  the workspace the host is kept open for; null: every workspace
 * @param {string} [options.initial]  a host to start with, as it was typed elsewhere
 * @param {(host: string) => Promise<{ ok: boolean, error?: unknown, reason?: string, code?: string }>} options.save
 * @param {(result: { saved: boolean, host?: string }) => void} [options.onClose]  after it is gone
 * @returns {{ close: () => void, element: HTMLElement }}
 */
export function openHostDialog({ workspaceName, initial = '', save, onClose = () => {} }) {
  const id = `host-dialog-${++opened}`;
  const root = el('div', 'modal host-modal');
  const backdrop = el('div', 'modal-backdrop');
  const dialog = el('form', 'modal-dialog host-dialog');
  dialog.noValidate = true;
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('aria-labelledby', `${id}-title`);
  dialog.setAttribute('aria-describedby', `${id}-intro ${id}-program-hint`);

  const header = el('header', 'modal-dialog__header');
  const title = el('h2', 'modal-dialog__title host-dialog__title', t('hostDialog.title'));
  title.id = `${id}-title`;
  const closeBtn = el('button', 'modal-dialog__close');
  closeBtn.type = 'button';
  closeBtn.innerHTML = CLOSE_ICON;
  closeBtn.setAttribute('aria-label', t('hostDialog.close'));
  header.append(title, closeBtn);

  const body = el('div', 'modal-dialog__body host-dialog__body');
  const intro = el('p', 'host-dialog__intro', workspaceName ? t('hostDialog.intro', { name: workspaceName }) : t('hostDialog.intro.global'));
  intro.id = `${id}-intro`;
  // The narrower way, for a host that only one program needs.
  const programHint = el('p', 'modal-hint host-dialog__program-hint', t('hostDialog.programHint'));
  programHint.id = `${id}-program-hint`;
  const group = el('div', 'modal-field-group');
  const label = el('label', 'modal-field-label eyebrow-row', t('toolSecurity.hosts.field'));
  label.htmlFor = `${id}-host`;
  const input = el('input', 'modal-input modal-input--mono');
  input.type = 'text';
  input.id = `${id}-host`;
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.placeholder = 'api.example.com:443';
  input.value = initial;
  input.setAttribute('autocapitalize', 'off');
  const hint = el('p', 'modal-hint');
  hint.id = `${id}-hint`;
  // The hint names the forms as code; it is the app's own text.
  hint.innerHTML = t('toolSecurity.hosts.fieldHint');
  const error = el('p', 'modal-hint error host-dialog__error');
  error.id = `${id}-error`;
  error.setAttribute('role', 'alert');
  input.setAttribute('aria-describedby', `${hint.id} ${error.id}`);
  group.append(label, input, hint, error);
  body.append(intro, group, programHint);

  const footer = el('footer', 'modal-dialog__footer');
  const actions = el('div', 'modal-actions');
  const cancel = el('button', 'btn-secondary', t('toolSecurity.hosts.cancel'));
  cancel.type = 'button';
  const submit = el('button', 'btn-primary', t('toolSecurity.hosts.save'));
  submit.type = 'submit';
  actions.append(cancel, submit);
  footer.append(actions);

  dialog.append(header, body, footer);
  root.append(backdrop, dialog);
  document.body.append(root);

  let busy = false;
  let closed = false;

  function showError(text) {
    error.textContent = text || '';
    if (text) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
  }

  function close(saved = false, host = undefined) {
    if (closed) return;
    closed = true;
    root.remove();
    onClose(saved ? { saved, host } : { saved });
  }

  input.addEventListener('input', () => {
    if (error.textContent) showError('');
  });

  dialog.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy) return;
    const typed = input.value.trim();
    if (!typed) {
      showError(t('permissions.hosts.error.invalid'));
      input.focus();
      return;
    }
    busy = true;
    submit.setAttribute('aria-disabled', 'true');
    dialog.setAttribute('aria-busy', 'true');
    let answer = null;
    try {
      answer = await save(typed);
    } catch (err) {
      console.warn('[workspace page] the host could not be kept open:', err?.message ?? err);
      answer = null;
    }
    busy = false;
    submit.removeAttribute('aria-disabled');
    dialog.removeAttribute('aria-busy');
    if (closed) return;
    if (answer?.ok) {
      const kept = Array.isArray(answer.hosts) && typeof answer.hosts[0] === 'string' ? answer.hosts[0] : typed;
      close(true, kept);
      return;
    }
    // A cancelled system dialog leaves everything as it was: the button gets the keyboard back.
    if (isCancelledResult(answer)) {
      submit.focus();
      return;
    }
    showError(tMessage(answer?.error) || t('workspacePage.menu.failed'));
    input.focus();
  });

  cancel.addEventListener('click', () => close(false));
  closeBtn.addEventListener('click', () => close(false));
  backdrop.addEventListener('click', () => close(false));

  // Focus cage: Tab runs in a circle inside the dialog, Escape closes it.
  root.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close(false);
      return;
    }
    if (e.key !== 'Tab') return;
    const items = [...dialog.querySelectorAll(FOCUSABLE)].filter((node) => !node.disabled);
    if (items.length === 0) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  });

  input.focus();
  return { close: () => close(false), element: root };
}
