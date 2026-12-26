// A small dialog with one field (#1583, #1696): a host that is kept open, a
// pattern of files to protect. Main checks what is typed and has the last
// word. What it refuses is said under the field, and the dialog stays open; a
// cancelled system dialog leaves it open too.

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
 * @param {string} options.title
 * @param {string} options.intro
 * @param {string} options.label  of the field
 * @param {string} [options.placeholder]
 * @param {string} [options.hint]  markup of the app's own, under the field
 * @param {string} [options.note]  below it all: a better way for some cases
 * @param {string} options.submitLabel
 * @param {string} options.invalid  said when nothing was typed
 * @param {string} [options.initial]  what to start with, as it was typed elsewhere
 * @param {(typed: string) => Promise<{ ok: boolean, error?: unknown, reason?: string, code?: string, value?: string }>} options.save
 *   `value`: what was kept, where main wrote it differently
 * @param {(result: { saved: boolean, value?: string }) => void} [options.onClose]  after it is gone
 * @returns {{ close: () => void, element: HTMLElement }}
 */
export function openFieldDialog({ title: heading, intro: about, label: name, placeholder = '', hint: markup = '', note = '', submitLabel, invalid, initial = '', save, onClose = () => {} }) {
  const id = `field-dialog-${++opened}`;
  const root = el('div', 'modal host-modal');
  const backdrop = el('div', 'modal-backdrop');
  const dialog = el('form', 'modal-dialog host-dialog');
  dialog.noValidate = true;
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('aria-labelledby', `${id}-title`);
  dialog.setAttribute('aria-describedby', `${id}-intro${note ? ` ${id}-note` : ''}`);

  const header = el('header', 'modal-dialog__header');
  const title = el('h2', 'modal-dialog__title host-dialog__title', heading);
  title.id = `${id}-title`;
  const closeBtn = el('button', 'modal-dialog__close');
  closeBtn.type = 'button';
  closeBtn.innerHTML = CLOSE_ICON;
  closeBtn.setAttribute('aria-label', t('hostDialog.close'));
  header.append(title, closeBtn);

  const body = el('div', 'modal-dialog__body host-dialog__body');
  const intro = el('p', 'host-dialog__intro', about);
  intro.id = `${id}-intro`;
  const group = el('div', 'modal-field-group');
  const label = el('label', 'modal-field-label eyebrow-row', name);
  label.htmlFor = `${id}-field`;
  const input = el('input', 'modal-input modal-input--mono');
  input.type = 'text';
  input.id = `${id}-field`;
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.placeholder = placeholder;
  input.value = initial;
  input.setAttribute('autocapitalize', 'off');
  const hint = el('p', 'modal-hint');
  hint.id = `${id}-hint`;
  hint.innerHTML = markup;
  hint.hidden = !markup;
  const error = el('p', 'modal-hint error host-dialog__error');
  error.id = `${id}-error`;
  error.setAttribute('role', 'alert');
  input.setAttribute('aria-describedby', `${hint.id} ${error.id}`);
  group.append(label, input, hint, error);
  body.append(intro, group);
  if (note) {
    const noteEl = el('p', 'modal-hint host-dialog__program-hint', note);
    noteEl.id = `${id}-note`;
    body.append(noteEl);
  }

  const footer = el('footer', 'modal-dialog__footer');
  const actions = el('div', 'modal-actions');
  const cancel = el('button', 'btn-secondary', t('toolSecurity.hosts.cancel'));
  cancel.type = 'button';
  const submit = el('button', 'btn-primary', submitLabel);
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

  function close(saved = false, value = undefined) {
    if (closed) return;
    closed = true;
    root.remove();
    onClose(saved ? { saved, value } : { saved });
  }

  input.addEventListener('input', () => {
    if (error.textContent) showError('');
  });

  dialog.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy) return;
    const typed = input.value.trim();
    if (!typed) {
      showError(invalid);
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
      console.warn('[field dialog] could not be saved:', err?.message ?? err);
      answer = null;
    }
    busy = false;
    submit.removeAttribute('aria-disabled');
    dialog.removeAttribute('aria-busy');
    if (closed) return;
    if (answer?.ok) {
      close(true, typeof answer.value === 'string' ? answer.value : typed);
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
