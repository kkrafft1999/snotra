// The small dialog behind *Add variable…* and *Edit…* (#1560): one
// environment variable, name and value, for a workspace (from its page) or
// for every workspace (from Settings › Tools › Security). The renderer checks
// what main checks — the same contract functions — so most mistakes are said
// at once; main checks again, asks natively, and has the last word. What it
// refuses is said under the field it is about, and the dialog stays open.

import contracts from '../generated/contracts.js';
import { t, tMessage } from '../i18n.js';

const {
  ENVIRONMENT_NAME_PROBLEMS,
  VARIABLE_VALUE_PROBLEMS,
  environmentNameProblem,
  variableValueProblem,
  isRedirectVariable,
} = contracts;

const CLOSE_ICON = '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path fill="currentColor" d="M3.47 3.47a.75.75 0 0 1 1.06 0L8 6.94l3.47-3.47a.75.75 0 1 1 1.06 1.06L9.06 8l3.47 3.47a.75.75 0 1 1-1.06 1.06L8 9.06l-3.47 3.47a.75.75 0 0 1-1.06-1.06L6.94 8 3.47 4.53a.75.75 0 0 1 0-1.06z"/></svg>';

const FOCUSABLE = 'button, input, [tabindex]:not([tabindex="-1"])';

const NAME_KEYS = Object.freeze({
  [ENVIRONMENT_NAME_PROBLEMS?.EMPTY ?? 'empty']: 'permissions.environment.error.nameEmpty',
  [ENVIRONMENT_NAME_PROBLEMS?.INVALID ?? 'invalid']: 'permissions.environment.error.nameInvalid',
  [ENVIRONMENT_NAME_PROBLEMS?.RESERVED ?? 'reserved']: 'permissions.environment.error.nameReserved',
  [ENVIRONMENT_NAME_PROBLEMS?.LOADS_CODE ?? 'loads-code']: 'permissions.environment.error.nameLoadsCode',
});

const VALUE_KEYS = Object.freeze({
  [VARIABLE_VALUE_PROBLEMS?.EMPTY ?? 'empty']: 'permissions.environment.error.valueEmpty',
  [VARIABLE_VALUE_PROBLEMS?.LONG ?? 'long']: 'permissions.environment.error.valueLong',
  [VARIABLE_VALUE_PROBLEMS?.INVALID ?? 'invalid']: 'permissions.environment.error.valueInvalid',
});

/** Which field a sentence from main is about, by its message key. */
const NAME_ERROR_KEYS = new Set(Object.values(NAME_KEYS));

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
 * @param {string|null} options.workspaceName  the workspace it is for; null: every workspace
 * @param {{ name: string, value: string } | null} [options.current]  the variable being edited
 * @param {string[]} [options.taken]  names set already in this scope, besides the edited one
 * @param {(name: string) => string} [options.inherited]  the value for all workspaces under this name, '' for none
 * @param {(entry: { name: string, value: string, previousName: string|null }) => Promise<{ ok: boolean, error?: unknown, reason?: string }>} options.save
 * @param {(result: { saved: boolean, name?: string }) => void} [options.onClose]  after it is gone
 * @returns {{ close: () => void, element: HTMLElement }}
 */
export function openEnvironmentVariableDialog({ workspaceName, current = null, taken = [], inherited = () => '', save, onClose = () => {} }) {
  const id = `env-variable-${++opened}`;
  const root = el('div', 'modal env-variable-modal');
  const backdrop = el('div', 'modal-backdrop');
  const dialog = el('form', 'modal-dialog env-variable-dialog');
  dialog.noValidate = true;
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('aria-labelledby', `${id}-title`);
  dialog.setAttribute('aria-describedby', `${id}-intro`);

  const header = el('header', 'modal-dialog__header');
  const titleText = current ? t('environmentDialog.title.edit', { name: current.name }) : t('environmentDialog.title.add');
  const title = el('h2', 'modal-dialog__title env-variable-dialog__title', titleText);
  title.id = `${id}-title`;
  title.title = titleText;
  const closeBtn = el('button', 'modal-dialog__close');
  closeBtn.type = 'button';
  closeBtn.innerHTML = CLOSE_ICON;
  closeBtn.setAttribute('aria-label', t('environmentDialog.close'));
  header.append(title, closeBtn);

  const body = el('div', 'modal-dialog__body env-variable-dialog__body');
  const intro = el('p', 'env-variable-dialog__intro', workspaceName
    ? t('environmentDialog.scope.workspace', { name: workspaceName })
    : t('environmentDialog.scope.global'));
  intro.id = `${id}-intro`;

  /** A label, an input, its notes and an error line. */
  function field(key, { value, placeholder, notes = [] }) {
    const group = el('div', 'modal-field-group');
    const label = el('label', 'modal-field-label eyebrow-row', t(`environmentDialog.${key}`));
    label.htmlFor = `${id}-${key}`;
    const input = el('input', 'modal-input modal-input--mono');
    input.type = 'text';
    input.id = `${id}-${key}`;
    input.value = value;
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.placeholder = placeholder;
    input.setAttribute('autocapitalize', 'off');
    const error = el('p', 'modal-hint error env-variable-dialog__error');
    error.id = `${id}-${key}-error`;
    error.setAttribute('role', 'alert');
    input.setAttribute('aria-describedby', [...notes.map((note) => note.id), error.id].join(' '));
    group.append(label, input, ...notes, error);
    return { group, input, error };
  }

  const redirect = el('p', 'modal-hint env-variable-dialog__note');
  redirect.id = `${id}-redirect`;
  const overrides = el('p', 'modal-hint env-variable-dialog__note');
  overrides.id = `${id}-overrides`;
  const name = field('name', { value: current?.name || '', placeholder: 'LANG', notes: [redirect, overrides] });
  const valueHint = el('p', 'modal-hint', t('environmentDialog.valueHint'));
  valueHint.id = `${id}-value-hint`;
  const value = field('value', { value: current?.value || '', placeholder: './cache', notes: [valueHint] });
  body.append(intro, name.group, value.group);

  const footer = el('footer', 'modal-dialog__footer');
  const actions = el('div', 'modal-actions');
  const cancel = el('button', 'btn-secondary', t('environmentDialog.cancel'));
  cancel.type = 'button';
  const submit = el('button', 'btn-primary', t('environmentDialog.save'));
  submit.type = 'submit';
  actions.append(cancel, submit);
  footer.append(actions);

  dialog.append(header, body, footer);
  root.append(backdrop, dialog);
  document.body.append(root);

  let busy = false;
  let closed = false;

  /** What the typed name means beside its value: a redirect, or a replaced value for all workspaces. */
  function describeName() {
    const typed = name.input.value.trim();
    const redirects = typed && typeof isRedirectVariable === 'function' && isRedirectVariable(typed);
    redirect.textContent = redirects ? t('environmentDialog.redirect', { name: typed }) : '';
    redirect.hidden = !redirects;
    const base = typed && workspaceName ? inherited(typed) : '';
    overrides.textContent = base ? t('environmentDialog.overrides', { value: base }) : '';
    overrides.hidden = !base;
  }

  function showError(target, text) {
    target.error.textContent = text || '';
    if (text) target.input.setAttribute('aria-invalid', 'true');
    else target.input.removeAttribute('aria-invalid');
  }

  function close(saved = false, savedName = undefined) {
    if (closed) return;
    closed = true;
    root.remove();
    onClose(saved ? { saved, name: savedName } : { saved });
  }

  /** The first mistake the renderer can see, with the field it is about. */
  function problem(typedName, typedValue) {
    const nameProblem = typeof environmentNameProblem === 'function' ? environmentNameProblem(typedName) : null;
    if (nameProblem) return { target: name, text: t(NAME_KEYS[nameProblem] || NAME_KEYS.invalid, { name: typedName }) };
    if (typedName !== current?.name && taken.includes(typedName)) {
      return { target: name, text: t('environmentDialog.twice', { name: typedName }) };
    }
    const valueProblem = typeof variableValueProblem === 'function' ? variableValueProblem(typedValue) : null;
    if (valueProblem) return { target: value, text: t(VALUE_KEYS[valueProblem] || VALUE_KEYS.invalid, { name: typedName }) };
    return null;
  }

  name.input.addEventListener('input', () => {
    if (name.error.textContent) showError(name, '');
    describeName();
  });
  value.input.addEventListener('input', () => {
    if (value.error.textContent) showError(value, '');
  });

  dialog.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy) return;
    const typedName = name.input.value.trim();
    const typedValue = value.input.value.trim();
    const found = problem(typedName, typedValue);
    if (found) {
      showError(found.target, found.text);
      found.target.input.focus();
      return;
    }
    busy = true;
    submit.setAttribute('aria-disabled', 'true');
    dialog.setAttribute('aria-busy', 'true');
    let answer = null;
    try {
      answer = await save({ name: typedName, value: typedValue, previousName: current?.name || null });
    } catch (err) {
      console.warn('[environment] the variable could not be saved:', err?.message ?? err);
      answer = null;
    }
    busy = false;
    submit.removeAttribute('aria-disabled');
    dialog.removeAttribute('aria-busy');
    if (closed) return;
    if (answer?.ok) {
      close(true, typedName);
      return;
    }
    const said = typeof answer?.error === 'string' ? answer.error : tMessage(answer?.error);
    // A refused name is said under the name; anything else under the value.
    const target = answer?.error && NAME_ERROR_KEYS.has(answer.error.key) ? name : value;
    showError(target, said || t('workspacePage.menu.failed'));
    target.input.focus();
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

  describeName();
  // Editing: the value is what usually changes.
  const start = current ? value.input : name.input;
  start.focus();
  start.select?.();
  return { close: () => close(false), element: root };
}
