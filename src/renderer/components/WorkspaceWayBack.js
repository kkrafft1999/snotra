/**
 * The way back to the selection of a new workspace (#1683): a line under the
 * folder's name that stays for a while after the workspace was entered, says
 * what did not come along and why, and leads back. Nothing takes it away
 * after a time: it goes with the first message, with another folder, by its
 * cross, or once it was used.
 *
 * It stands in the sidebar. While that is hidden it stands above the columns,
 * so that it is there in every layout.
 */

import { t } from '../i18n.js';
import { closeButton, dialogButton, el } from '../utils/dialog-parts.js';

/**
 * @param {object} deps
 * @param {HTMLElement|null} deps.sidebarSlot
 * @param {HTMLElement|null} deps.wideSlot  where it stands without the sidebar
 * @param {HTMLElement|null} deps.app  carries `app--no-sidebar`
 * @param {() => void} deps.onBack
 */
export function createWayBack({ sidebarSlot, wideSlot, app, onBack }) {
  const node = el('div', 'way-back');
  const text = el('p', 'way-back__text');
  const back = dialogButton('way-back__link', '', () => onBack());
  const cross = closeButton('', () => hide());
  cross.classList.add('way-back__close');
  // The region is there from the start and only its words change, so that a screen reader says them.
  const status = el('div', 'way-back__status');
  status.setAttribute('role', 'status');
  status.append(text);
  node.append(status, back, cross);
  let words = null;

  function place() {
    node.classList.toggle('way-back--empty', !words);
    back.hidden = !words;
    cross.hidden = !words;
    const slot = app?.classList.contains('app--no-sidebar') ? wideSlot : sidebarSlot;
    if (!slot || node.parentElement === slot) return;
    const focused = node.contains(document.activeElement) ? document.activeElement : null;
    slot.append(node);
    focused?.focus({ preventScroll: true });
  }

  function applyLabels() {
    back.textContent = t('workspaceWelcome.back.link');
    cross.setAttribute('aria-label', t('workspaceWelcome.back.close'));
    text.textContent = words ? words() : '';
  }

  /** @param {() => string} say  the words, asked for again in another language */
  function show(say) {
    words = say;
    place();
    applyLabels();
  }

  function hide() {
    words = null;
    text.textContent = '';
    place();
  }

  if (app && typeof MutationObserver === 'function') {
    new MutationObserver(place).observe(app, { attributes: true, attributeFilter: ['class'] });
  }
  place();

  return { show, hide, applyLabels, isShown: () => words !== null };
}
