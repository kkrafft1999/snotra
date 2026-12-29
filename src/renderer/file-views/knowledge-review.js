// What a list of knowledge says besides its entries (#1696): the review's
// hints at the entry they are about (#1279).

import { tPlural } from '../i18n.js';
import { createKnowledgeHints } from '../components/KnowledgeHints.js';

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
