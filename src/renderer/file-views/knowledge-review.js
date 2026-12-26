// What a list of knowledge says besides its entries (#1696): the review's
// hints at the entry they are about (#1279), and at the end the last changes
// Snotra made to this list's files, each with the way back (#1278).

import contracts from '../generated/contracts.js';
import { t, tPlural } from '../i18n.js';
import { createKnowledgeHints } from '../components/KnowledgeHints.js';
import { NOTE_ICON } from './knowledge-items.js';

const { KNOWLEDGE_REF_KINDS } = contracts;

/** As many of the last changes as are worth a look; main keeps the last 50 of all lists together. */
const MAX_CHANGES = 8;

/** The kinds of files a list is made of, as the journal names them. */
const JOURNAL_KINDS = {
  [KNOWLEDGE_REF_KINDS.MEMORY]: ['memory'],
  [KNOWLEDGE_REF_KINDS.RULES]: ['rules', 'agents'],
  [KNOWLEDGE_REF_KINDS.SKILLS]: ['skills'],
};

/** One per mounted list: which lines are unfolded outlives a redraw. */
const reviews = new WeakMap();

/** The hints of the list `context` belongs to. */
export function reviewOf(context, { edit }) {
  if (!reviews.has(context)) reviews.set(context, { hints: createKnowledgeHints({ api: context.api, edit }), open: new Set() });
  return reviews.get(context);
}

/**
 * What the review says of a rules file: of the file itself on one line, and of
 * its entries, which the list does not show, behind one disclosure.
 *
 * @param {ReturnType<typeof reviewOf>} review
 * @param {{ source: string, name: string }} file
 */
export function ruleHints({ hints, open }, file) {
  const own = hints.ofRuleFile(file);
  const entries = hints.ofRuleEntries(file);
  if (!own.length && !entries.length) return null;
  return ({ act }) => {
    const box = document.createElement('div');
    box.className = 'rule-entry__hints';
    const line = hints.line(own, { act });
    if (line) box.append(line);
    if (!entries.length) return box;
    const id = `rule-hints-${file.source}-${file.name}`;
    const list = document.createElement('ul');
    list.className = 'knowledge-hint-entries';
    list.id = id;
    list.hidden = !open.has(id);
    for (const entry of entries) {
      const item = document.createElement('li');
      item.className = 'knowledge-hint-entries__item';
      const text = document.createElement('p');
      text.className = 'knowledge-hint-entries__text';
      text.id = `${id}-${entry.line}`;
      text.textContent = entry.text;
      item.append(text, hints.line(entry.hints, { act, describedBy: text.id }));
      list.append(item);
    }
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'knowledge-disclosure';
    toggle.dataset.focusKey = id;
    toggle.textContent = tPlural('settings.knowledge.hint.entries', entries.length);
    toggle.setAttribute('aria-expanded', String(!list.hidden));
    toggle.setAttribute('aria-controls', id);
    toggle.addEventListener('click', () => {
      list.hidden = !list.hidden;
      if (list.hidden) open.delete(id);
      else open.add(id);
      toggle.setAttribute('aria-expanded', String(!list.hidden));
    });
    box.append(toggle, list);
    return box;
  };
}

/** The last changes to the files of this list, newest first, as its last section; empty without any. */
export function lastChanges({ api, knowledge }, state) {
  const kinds = JOURNAL_KINDS[knowledge.kind] ?? [];
  const entries = (state?.journal ?? []).filter((entry) => entry.level === knowledge.source && kinds.includes(entry.kind)).slice(0, MAX_CHANGES);
  const lang = document.documentElement.lang || undefined;
  const items = entries.map((entry) => {
    const when = new Date(entry.at).toLocaleString(lang, { dateStyle: 'medium', timeStyle: 'short' });
    const by = t(`settings.knowledge.journal.source.${entry.source === 'file-tool' ? 'fileTool' : entry.source}`);
    const what = entry.after || entry.before || entry.path;
    return {
      key: `change:${entry.id}`,
      name: what,
      plainName: true,
      // A memory is one file; of the others it is worth saying which.
      description: [when, by, ...(entry.kind === 'memory' || what === entry.path ? [] : [entry.path])].join(' · '),
      lines: entry.before && entry.after ? [t('fileView.changes.before', { text: entry.before })] : entry.before ? [t('fileView.changes.gone')] : [],
      on: null,
      icon: NOTE_ICON,
      links: entry.undoable === false ? [] : [{
        label: t('fileView.memory.undo'),
        beside: true,
        async run() {
          const answer = await api.undoKnowledgeChange(entry.id);
          return answer?.ok ? { ok: true, said: () => t('settings.knowledge.undo.done', { path: entry.path }) } : answer;
        },
      }],
    };
  });
  return items.length ? [{ key: 'changes', title: t('settings.knowledge.journal.title'), items }] : [];
}
