// The dialog behind *Add rule…* on the workspace page (#1583): one allowance
// or block for this workspace. Since #1583 Settings › Autonomy only creates
// rules for every workspace; a workspace's own rules are made here, and both
// from the preview's lists of the settings (#1691). The form
// is the settings' one — effect, a risk class or a single tool, a path
// pattern — checked by `validateRuleDraft` before main sees it. Main checks
// again and confirms an allowance natively; what it refuses is said under the
// form, and a cancelled system dialog leaves the dialog open.

import { t, tMessage } from '../i18n.js';
import { isCancelledResult } from '../state/tool-permissions.js';
import { ruleClassOptions, ruleEffectOptions, validateRuleDraft } from '../utils/tool-approval-view.js';

const CLOSE_ICON = '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path fill="currentColor" d="M3.47 3.47a.75.75 0 0 1 1.06 0L8 6.94l3.47-3.47a.75.75 0 1 1 1.06 1.06L9.06 8l3.47 3.47a.75.75 0 1 1-1.06 1.06L8 9.06l-3.47 3.47a.75.75 0 0 1-1.06-1.06L6.94 8 3.47 4.53a.75.75 0 0 1 0-1.06z"/></svg>';

const FOCUSABLE = 'button, input, select, summary, [tabindex]:not([tabindex="-1"])';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function fill(select, options) {
  const previous = select.value;
  select.replaceChildren(...options.map((option) => {
    const node = el('option', null, option.label);
    node.value = option.value;
    return node;
  }));
  if (options.some((option) => option.value === previous)) select.value = previous;
}

let opened = 0;

/**
 * Opens the dialog over the window.
 *
 * @param {object} options
 * @param {string|null} options.workspaceName  the workspace the rule is for; null: every one (#1691)
 * @param {string[]} options.tools  the tools a rule can name, as the page lists them
 * @param {(rule: object) => Promise<{ ok: boolean, error?: unknown, reason?: string, code?: string }>} options.save
 * @param {(result: { saved: boolean }) => void} [options.onClose]  after it is gone
 * @returns {{ close: () => void, element: HTMLElement }}
 */
export function openWorkspaceRuleDialog({ workspaceName, tools = [], save, onClose = () => {} }) {
  const id = `ws-rule-dialog-${++opened}`;
  const root = el('div', 'modal ws-rule-modal');
  const backdrop = el('div', 'modal-backdrop');
  const dialog = el('form', 'modal-dialog ws-rule-dialog');
  dialog.noValidate = true;
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('aria-labelledby', `${id}-title`);
  dialog.setAttribute('aria-describedby', `${id}-intro`);

  const header = el('header', 'modal-dialog__header');
  const title = el('h2', 'modal-dialog__title', t('workspaceRuleDialog.title'));
  title.id = `${id}-title`;
  const closeBtn = el('button', 'modal-dialog__close');
  closeBtn.type = 'button';
  closeBtn.innerHTML = CLOSE_ICON;
  closeBtn.setAttribute('aria-label', t('workspaceRuleDialog.close'));
  header.append(title, closeBtn);

  const body = el('div', 'modal-dialog__body ws-rule-dialog__body');
  const intro = el('p', 'ws-rule-dialog__intro', workspaceName === null ? t('workspaceRuleDialog.introAll') : t('workspaceRuleDialog.intro', { name: workspaceName }));
  intro.id = `${id}-intro`;

  /** One labelled field; `hint` is the app's own text and may hold markup. */
  function field(key, control, { hint = null } = {}) {
    const group = el('div', 'modal-field-group');
    const label = el('label', 'modal-field-label eyebrow-row', t(key));
    control.id = `${id}-${key.split('.').pop()}`;
    label.htmlFor = control.id;
    group.append(label, control);
    if (hint) {
      const note = el('p', 'modal-hint');
      note.id = `${control.id}-hint`;
      note.textContent = hint;
      control.setAttribute('aria-describedby', note.id);
      group.append(note);
    }
    return group;
  }

  const effect = el('select', 'modal-input');
  fill(effect, ruleEffectOptions());
  const effectHint = el('p', 'modal-hint');
  const subject = el('select', 'modal-input');
  fill(subject, [
    { value: 'class', label: t('settings.rules.form.subject.class') },
    { value: 'tool', label: t('settings.rules.form.subject.tool') },
  ]);
  const riskClass = el('select', 'modal-input');
  const tool = el('select', 'modal-input modal-input--mono');
  fill(tool, tools.map((name) => ({ value: name, label: name })));
  const pattern = el('input', 'modal-input modal-input--mono');
  pattern.type = 'text';
  pattern.autocomplete = 'off';
  pattern.spellcheck = false;
  pattern.placeholder = t('settings.rules.form.pattern.placeholder');
  pattern.setAttribute('autocapitalize', 'off');

  const effectGroup = field('settings.rules.form.effect', effect);
  effectHint.id = `${effect.id}-hint`;
  effect.setAttribute('aria-describedby', effectHint.id);
  effectGroup.append(effectHint);
  const subjectGroup = field('settings.rules.form.subject', subject);
  const classGroup = field('settings.rules.form.class', riskClass);
  const toolGroup = field('settings.rules.form.tool', tool);
  const patternGroup = field('settings.rules.form.pattern', pattern, { hint: t('workspaceRuleDialog.patternHint') });

  const error = el('p', 'modal-hint error ws-rule-dialog__error');
  error.id = `${id}-error`;
  error.setAttribute('role', 'alert');
  body.append(intro, effectGroup, subjectGroup, classGroup, toolGroup, patternGroup, error);

  const footer = el('footer', 'modal-dialog__footer');
  const actions = el('div', 'modal-actions');
  const cancel = el('button', 'btn-secondary', t('settings.rules.form.cancel'));
  cancel.type = 'button';
  const submit = el('button', 'btn-primary', t('settings.rules.form.submit'));
  submit.type = 'submit';
  actions.append(cancel, submit);
  footer.append(actions);

  dialog.append(header, body, footer);
  root.append(backdrop, dialog);
  document.body.append(root);

  /** The class list follows the effect: an allowance only for what may be allowed for good. */
  function sync() {
    fill(riskClass, ruleClassOptions(effect.value));
    effectHint.textContent = ruleEffectOptions().find((option) => option.value === effect.value)?.description || '';
    const byTool = subject.value === 'tool';
    classGroup.hidden = byTool;
    toolGroup.hidden = !byTool;
  }
  sync();
  effect.addEventListener('change', () => { sync(); showError(''); });
  subject.addEventListener('change', () => { sync(); showError(''); });
  pattern.addEventListener('input', () => showError(''));

  let busy = false;
  let closed = false;

  function showError(text) {
    error.textContent = text || '';
  }

  function close(saved = false) {
    if (closed) return;
    closed = true;
    root.remove();
    onClose({ saved });
  }

  dialog.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy) return;
    const draft = validateRuleDraft({
      effect: effect.value,
      scope: workspaceName === null ? 'global' : 'workspace',
      subjectType: subject.value,
      tool: tool.value,
      riskClass: riskClass.value,
      pathPattern: pattern.value,
      hasWorkspace: true,
    });
    if (!draft.ok) {
      showError(draft.error);
      return;
    }
    busy = true;
    submit.setAttribute('aria-disabled', 'true');
    dialog.setAttribute('aria-busy', 'true');
    let answer = null;
    try {
      answer = await save(draft.rule);
    } catch (err) {
      console.warn('[workspace page] the rule could not be created:', err?.message ?? err);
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
    if (isCancelledResult(answer)) {
      submit.focus();
      return;
    }
    showError(tMessage(answer?.error) || t('workspacePage.menu.failed'));
    submit.focus();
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
    const items = [...dialog.querySelectorAll(FOCUSABLE)]
      .filter((node) => !node.disabled && !node.closest('[hidden]'));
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

  effect.focus();
  return { close: () => close(false), element: root };
}
