// The small dialog behind *Use another interpreter here…* on the workspace
// page (#1582): one path for this workspace's Python, `./…` for one inside
// the folder. The preview opens it for every workspace too (#1691); there `./…`
// would mean another file in each. Main checks the path again and has the last word; what it
// refuses is said under the field, and the dialog stays open.

import contracts from '../generated/contracts.js';
import { t, tMessage } from '../i18n.js';

const { INTERPRETER_PATH_PROBLEMS, interpreterPathProblem } = contracts;

const CLOSE_ICON = '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path fill="currentColor" d="M3.47 3.47a.75.75 0 0 1 1.06 0L8 6.94l3.47-3.47a.75.75 0 1 1 1.06 1.06L9.06 8l3.47 3.47a.75.75 0 1 1-1.06 1.06L8 9.06l-3.47 3.47a.75.75 0 0 1-1.06-1.06L6.94 8 3.47 4.53a.75.75 0 0 1 0-1.06z"/></svg>';

const FOCUSABLE = 'button, input, [tabindex]:not([tabindex="-1"])';

/** What the renderer can tell before asking main: the same rule main applies. */
const PROBLEM_KEYS = Object.freeze({
  [INTERPRETER_PATH_PROBLEMS?.ESCAPES ?? 'escapes']: 'settings.error.workspaceSetting.interpreterEscapes',
  [INTERPRETER_PATH_PROBLEMS?.RELATIVE ?? 'relative']: 'settings.error.workspaceSetting.interpreterRelative',
});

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
 * @param {string|null} options.workspaceName  for the title; null: every workspace
 * @param {string} [options.current]  this workspace's path, '' for none
 * @param {(value: string) => Promise<{ ok: boolean, error?: unknown }>} options.save
 *   stores the path; an `error` is a message object or a sentence
 * @param {(result: { saved: boolean }) => void} [options.onClose]  after it is gone
 * @returns {{ close: () => void, element: HTMLElement }}
 */
export function openInterpreterDialog({ workspaceName, current = '', save, onClose = () => {} }) {
  const id = `ws-interpreter-${++opened}`;
  const scope = workspaceName ? '' : '.global';
  const root = el('div', 'modal ws-interpreter-modal');
  const backdrop = el('div', 'modal-backdrop');
  const dialog = el('form', 'modal-dialog ws-interpreter-dialog');
  dialog.noValidate = true;
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('aria-labelledby', `${id}-title`);
  dialog.setAttribute('aria-describedby', `${id}-intro`);

  const header = el('header', 'modal-dialog__header');
  const title = el('h2', 'modal-dialog__title ws-interpreter-dialog__title', workspaceName
    ? t('workspacePage.python.dialog.title', { name: workspaceName })
    : t('workspacePage.python.dialog.title.global'));
  title.id = `${id}-title`;
  title.title = title.textContent;
  const closeBtn = el('button', 'modal-dialog__close');
  closeBtn.type = 'button';
  closeBtn.innerHTML = CLOSE_ICON;
  closeBtn.setAttribute('aria-label', t('workspacePage.python.dialog.close'));
  header.append(title, closeBtn);

  const body = el('div', 'modal-dialog__body ws-interpreter-dialog__body');
  const intro = el('p', 'ws-interpreter-dialog__intro', t(`workspacePage.python.dialog.intro${scope}`));
  intro.id = `${id}-intro`;
  const group = el('div', 'modal-field-group');
  const label = el('label', 'modal-field-label eyebrow-row', t('workspacePage.python.dialog.label'));
  label.htmlFor = `${id}-path`;
  const input = el('input', 'modal-input modal-input--mono');
  input.type = 'text';
  input.id = `${id}-path`;
  input.value = current || '';
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.placeholder = workspaceName ? './.venv/bin/python' : 'python3.12';
  const hint = el('p', 'modal-hint', t(`workspacePage.python.dialog.hint${scope}`));
  hint.id = `${id}-hint`;
  const error = el('p', 'modal-hint error ws-interpreter-dialog__error');
  error.id = `${id}-error`;
  error.setAttribute('role', 'alert');
  input.setAttribute('aria-describedby', `${hint.id} ${error.id}`);
  group.append(label, input, hint, error);
  body.append(intro, group);

  const footer = el('footer', 'modal-dialog__footer');
  const actions = el('div', 'modal-actions');
  const cancel = el('button', 'btn-secondary', t('workspacePage.python.dialog.cancel'));
  cancel.type = 'button';
  const submit = el('button', 'btn-primary', t('workspacePage.python.dialog.save'));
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

  function close(saved = false) {
    if (closed) return;
    closed = true;
    root.remove();
    onClose({ saved });
  }

  input.addEventListener('input', () => {
    if (error.textContent) showError('');
  });

  dialog.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy) return;
    const value = input.value.trim();
    if (!value) {
      showError(t(`workspacePage.python.dialog.empty${scope}`));
      input.focus();
      return;
    }
    const problem = typeof interpreterPathProblem === 'function' ? interpreterPathProblem(value) : null;
    if (!workspaceName && (problem || value.startsWith('.'))) {
      showError(t('workspacePage.python.dialog.problem.global'));
      input.focus();
      return;
    }
    if (problem) {
      showError(t(PROBLEM_KEYS[problem] || 'settings.error.workspaceSetting.interpreterRelative'));
      input.focus();
      return;
    }
    busy = true;
    submit.setAttribute('aria-disabled', 'true');
    dialog.setAttribute('aria-busy', 'true');
    let answer = null;
    try {
      answer = await save(value);
    } catch (err) {
      console.warn('[workspace page] the interpreter could not be set:', err?.message ?? err);
      answer = null;
    }
    busy = false;
    submit.removeAttribute('aria-disabled');
    dialog.removeAttribute('aria-busy');
    if (closed) return;
    if (answer?.ok) {
      close(true);
      return;
    }
    const said = typeof answer?.error === 'string' ? answer.error : tMessage(answer?.error);
    showError(said || t('workspacePage.menu.failed'));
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
  input.select?.();
  return { close: () => close(false), element: root };
}
