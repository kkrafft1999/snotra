/**
 * The card about something that is off in this workspace (#1684): what is
 * off, that it is on everywhere else, what it may do, *Switch on here* and
 * *Continue without*. ToolApprovalCard.js keeps the request, its answer and
 * the fold; here is what the open card looks like, and the way back in the
 * folded one.
 */

import { t } from '../i18n.js';
import { el } from '../utils/dialog-parts.js';
import { kindMarkNodes, symbolAs } from './WorkspaceKinds.js';

const SYMBOL_PX = 40;

/**
 * The sentence with its names in place. Each stands apart from the text
 * around it, so that a name written from right to left turns only itself.
 *
 * @param {string} template  with `{name}`, and `{server}` for a server's tool
 */
function sentence(template, view) {
  return template.split(/(\{name\}|\{server\})/).filter(Boolean).map((part) => {
    if (part !== '{name}' && part !== '{server}') return document.createTextNode(part);
    const name = el('bdi', 'off-here__name', part === '{name}' ? view.name : view.server);
    if (part === '{name}' && view.nameIsCode) name.classList.add('chat-approval-card__code');
    return name;
  });
}

/**
 * @param {object} view  from `buildOffHereCardView`
 * @param {(suffix: string) => string} idOf
 * @param {HTMLElement} actions  the card's buttons
 */
export function buildOffHereCard(view, idOf, actions) {
  const card = el('section', 'chat-approval-card chat-approval-card--off-here');
  card.setAttribute('role', 'group');
  card.setAttribute('aria-labelledby', idOf('title'));
  card.setAttribute('aria-describedby', `${idOf('everywhere')} ${idOf('effect')}`);

  const head = el('div', 'off-here__head');
  const picture = symbolAs(view.symbol, 'offHere', SYMBOL_PX);
  picture.classList.add('off-here__symbol');
  const words = el('div', 'off-here__words');
  const title = el('h3', 'off-here__title');
  title.id = idOf('title');
  title.append(...sentence(view.title, view));
  const everywhere = el('p', 'off-here__sub', view.everywhere);
  everywhere.id = idOf('everywhere');
  words.append(title, everywhere);
  head.append(picture, words);
  card.append(head);

  if (view.description) card.append(el('p', 'off-here__text', view.description));
  if (view.marks.length > 0) {
    const marks = el('p', 'off-here__marks');
    marks.append(...kindMarkNodes(view.marks));
    card.append(marks);
  }
  const effect = el('p', 'off-here__text off-here__effect', view.effect);
  effect.id = idOf('effect');
  if (view.system) effect.append(` ${view.system}`);
  card.append(effect, actions);

  const status = el('p', 'chat-approval-card__status', view.status);
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  card.append(status);
  return card;
}

/** The name alone, for the folded line. */
export function offHereName(view) {
  const name = el('bdi', 'off-here__name', view.name);
  if (view.nameIsCode) name.classList.add('chat-approval-card__code');
  return name;
}

/**
 * *Undo* in the folded line, next to the button that opens the card again.
 *
 * @param {object} view
 * @param {() => void} onUndo
 */
export function buildOffHereUndo(view, onUndo) {
  const button = el('button', 'off-here__undo', t('approval.here.undo'));
  button.type = 'button';
  button.setAttribute('aria-label', t('approval.here.undo.label', { name: view.name }));
  button.addEventListener('click', () => onUndo());
  return button;
}
