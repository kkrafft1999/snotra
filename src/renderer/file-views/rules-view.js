// The rules of one level in the preview (#1691): the folder's or the global
// ones. Each with its sentence, its switch and a way to delete it, and a form
// for a new one. A rule's name opens its file in the editor; ‹ leads back.
//
// The list is main's (`knowledge:getState`), read anew after every change.
// The switch is the one of Settings › Knowledge › Rules: a global rule
// switched off is off in every workspace, and the view says so.

import contracts from '../generated/contracts.js';
import { onLocaleChange, t, tMessage } from '../i18n.js';

const { KNOWLEDGE_REF_KINDS } = contracts;

const TRASH_ICON = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>';
const PLUS_ICON = '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true" focusable="false"><path d="M8 3v10M3 8h10"/></svg>';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(className, run) {
  const node = el('button', className);
  node.type = 'button';
  node.addEventListener('click', () => run(node));
  return node;
}

export const rulesView = {
  id: 'rules',
  kind: 'viewer',

  canHandle({ knowledge }) {
    return knowledge === KNOWLEDGE_REF_KINDS.RULES;
  },

  mount(hostEl, context) {
    const { api, knowledge, viewState = null } = context;
    const here = knowledge.source === 'workspace';
    let level = null;
    let failed = false;
    let disposed = false;
    /** What the last change has to say: `{ text, error, undo }`, or null. */
    let notice = null;
    /** The new rule being typed, or null. */
    let draft = null;

    const listEl = el('div', 'memory-view');
    const body = el('div', 'memory-view__page');
    const noticeEl = el('p', 'memory-view__notice');
    noticeEl.setAttribute('role', 'status');
    listEl.append(body);
    hostEl.append(listEl);

    function drawNotice() {
      noticeEl.replaceChildren();
      noticeEl.classList.toggle('is-error', notice?.error === true);
      if (!notice) return;
      noticeEl.append(el('span', '', notice.text()));
      if (!notice.undo) return;
      const undo = button('memory-view__link', () => act(notice.undo));
      undo.textContent = t('fileView.memory.undo');
      noticeEl.append(' ', undo);
    }

    function renderRule(rule) {
      const item = el('li', 'rule-entry');
      const input = el('input', 'ds-switch');
      input.type = 'checkbox';
      input.setAttribute('role', 'switch');
      input.checked = rule.on !== false;
      input.disabled = rule.shadowed === true;
      input.dataset.focusKey = `switch:${rule.key}`;
      input.setAttribute('aria-label', t('settings.knowledge.rule.switch', { name: rule.name }));
      input.addEventListener('change', () => act(() => api.setRuleSwitch({ key: rule.key, enabled: input.checked })));
      const words = el('div', 'rule-entry__words');
      const name = button('rule-entry__name', () => context.openKnowledge?.({ kind: KNOWLEDGE_REF_KINDS.RULE, source: rule.source, name: rule.name }));
      name.textContent = rule.name;
      name.title = t('fileView.rules.open', { name: rule.name });
      name.dataset.focusKey = `name:${rule.key}`;
      words.append(name);
      if (rule.description) words.append(el('p', 'rule-entry__desc', rule.description));
      // The global list draws on a second folder; the headline names only the first.
      if (rule.source === 'user-agents') words.append(el('p', 'rule-entry__desc', rule.path));
      if (rule.shadowed) words.append(el('p', 'rule-entry__desc', t('settings.knowledge.badge.shadowed')));
      const remove = button('memory-item__forget', () => act(() => deleteRule(rule)));
      remove.innerHTML = TRASH_ICON;
      remove.dataset.focusKey = `delete:${rule.key}`;
      remove.setAttribute('aria-label', t('fileView.rules.delete.label', { name: rule.name }));
      remove.title = t('fileView.rules.delete');
      item.append(input, words, remove);
      return item;
    }

    async function deleteRule(rule) {
      const file = { source: rule.source, name: rule.name };
      const answer = await api.deleteRuleFile(file);
      if (answer?.ok) {
        notice = {
          text: () => t('fileView.rules.deleted', { name: rule.name }),
          undo: async () => {
            const back = await api.restoreRuleFile({ ...file, text: answer.text });
            if (back?.ok) notice = null;
            return back;
          },
        };
      }
      return answer;
    }

    function renderAdd() {
      if (!draft) {
        const add = button('memory-view__add', () => {
          draft = { name: '', description: '' };
          render();
          body.querySelector('.rule-new input')?.focus();
        });
        add.innerHTML = PLUS_ICON;
        add.dataset.focusKey = 'add';
        add.append(el('span', '', t('fileView.rules.add')));
        return add;
      }
      const form = el('form', 'rule-new');
      const field = (key, labelKey, attributes) => {
        const label = el('label', 'rule-new__field');
        const input = el('input', 'modal-input');
        Object.assign(input, attributes, { required: true, value: draft[key] });
        input.dataset.focusKey = `new:${key}`;
        input.addEventListener('input', () => { draft[key] = input.value; });
        label.append(el('span', 'modal-field-label', t(labelKey)), input);
        return label;
      };
      const close = () => {
        draft = null;
        render();
        body.querySelector('.memory-view__add')?.focus();
      };
      const actions = el('div', 'rule-new__actions');
      const create = el('button', 'btn-primary btn-compact', t('settings.knowledge.new.create'));
      create.type = 'submit';
      const cancel = button('btn-secondary btn-compact', close);
      cancel.textContent = t('settings.knowledge.new.cancel');
      actions.append(create, cancel);
      form.append(
        field('name', 'settings.knowledge.new.name', { pattern: '[a-z0-9\\-]{1,64}', placeholder: 'commit-messages' }),
        field('description', 'settings.knowledge.new.description', { maxLength: 200, placeholder: t('settings.knowledge.new.description.placeholder') }),
        actions,
      );
      form.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        close();
      });
      form.addEventListener('submit', (event) => {
        event.preventDefault();
        const rule = { name: draft.name.trim(), description: draft.description.trim() };
        act(async () => {
          const answer = await api.newRuleFile({ level: knowledge.source, always: false, open: false, ...rule });
          if (answer?.ok) {
            draft = null;
            // The new file opens here, to be written.
            const source = here ? 'workspace' : 'user-snotra';
            await context.openKnowledge?.({ kind: KNOWLEDGE_REF_KINDS.RULE, source, name: rule.name });
          }
          return answer;
        });
      });
      return form;
    }

    function render() {
      if (disposed) return;
      const focused = body.contains(document.activeElement) ? document.activeElement.dataset.focusKey : null;
      const top = listEl.scrollTop;
      const about = el('p', 'memory-view__about');
      const settings = button('memory-view__link', () => context.openSettings?.({ panel: 'memory', target: 'knowledge-section-rules' }));
      settings.textContent = t('fileView.memory.settings');
      about.append(el('span', '', t(`fileView.rules.about.${knowledge.source}`)), ' ', settings);
      const parts = [el('h2', 'memory-view__title', t(`fileView.rules.title.${knowledge.source}`)), about];
      const off = level && (level.enabledHere ?? level.enabled) === false;
      if (off) parts.push(el('p', 'memory-view__blocked', t(`fileView.rules.levelOff.${knowledge.source}`)));
      if (failed) parts.push(el('p', 'memory-view__blocked', t('workspacePage.kind.failed')));
      if (level?.files.length) {
        const list = el('ul', 'memory-view__list');
        for (const rule of level.files) list.append(renderRule(rule));
        parts.push(list);
      } else if (level) {
        parts.push(el('p', 'memory-view__empty', t('settings.knowledge.rules.empty')));
      }
      drawNotice();
      parts.push(renderAdd(), noticeEl);
      body.replaceChildren(...parts);
      listEl.scrollTop = top;
      if (focused) {
        const target = [...body.querySelectorAll('[data-focus-key]')].find((node) => node.dataset.focusKey === focused);
        (target || body.querySelector('.memory-view__add'))?.focus({ preventScroll: true });
      }
    }

    async function load() {
      try {
        const state = await api.getKnowledgeState();
        level = state?.rules?.find((candidate) => candidate.level === knowledge.source) || null;
        failed = !level;
      } catch (err) {
        console.warn('The rules could not be read:', err?.message ?? err);
        failed = true;
      }
      render();
    }

    /** One change: made, said if it failed, and the list read anew. */
    async function act(change) {
      let answer = null;
      try {
        answer = await change();
      } catch (err) {
        console.warn('The rules could not be changed:', err?.message ?? err);
      }
      if (!answer?.ok) {
        const error = answer?.error;
        notice = { error: true, text: () => (error && tMessage(error)) || t('workspacePage.menu.failed') };
      } else {
        context.changed?.();
      }
      await load();
    }

    context.setTools([]);
    context.setMeta({ hidden: true });
    load().then(() => { if (viewState) listEl.scrollTop = Number(viewState.top) || 0; });
    const stopFollowingLocale = onLocaleChange(render);

    return {
      update() { load(); },
      revalidate: load,
      viewState: () => ({ top: listEl.scrollTop }),
      unmount() {
        disposed = true;
        stopFollowingLocale();
      },
    };
  },
};
