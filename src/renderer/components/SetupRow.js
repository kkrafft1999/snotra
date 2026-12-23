/**
 * The one row for everything that is put to the user when a workspace is set
 * up (#1683): a suggestion of a new workspace, a request of the setup list
 * (#1584), what comes over by *Set up like …* and what moves along with a
 * folder (#1585). A tick where the user decides, the symbol of what it is,
 * what it does, and the reason below it.
 *
 * What it says comes as text or as segments and is only ever set as text: a
 * reason may be out of a file that came with the folder.
 */

import { t } from '../i18n.js';
import { el, segmented } from '../utils/dialog-parts.js';
import { furnishingSymbol } from './WorkspaceSign.js';
import { workspaceIcon } from './WorkspacePage.js';

/** The symbol of a row, in px. */
const ROW_SYMBOL_PX = 30;

/**
 * How a thing stands here: it comes along, it is offered and left open, it
 * was there before, or it stays out.
 */
export const ROW_LOOKS = Object.freeze({ OWN: 'own', OPEN: 'off', BASE: 'base', OUT: 'offHere' });

/**
 * @param {object} row
 * @param {string} row.id
 * @param {Array<{ text: string, code?: boolean }>} row.label  what it does
 * @param {string} [row.symbol]  a furnishing kind
 * @param {string} [row.icon]  the sign of a row that is no single thing
 * @param {string} [row.look]  a ROW_LOOKS value; with a tick it follows the tick
 * @param {string} [row.quote]  a reason in somebody else's words
 * @param {string} [row.detail]
 * @param {string} [row.title]  the whole path, as a tooltip
 * @param {string} [row.badge]
 * @param {string} [row.group]
 * @param {{ checked: boolean, look?: (on: boolean) => string, onChange: (on: boolean) => void }} [row.check]
 * @param {HTMLElement} [row.action]  a button at the end
 * @returns {{ node: HTMLLIElement, input: HTMLInputElement|null, setChecked: (on: boolean) => void }}
 */
export function setupRow({ id, label, symbol, icon, look, quote, detail, title, badge, group, check, action }) {
  const node = el('li', `setup-list-row${group ? ` setup-list-row--${group}` : ''}`);
  // The tick carries the id where there is one: one element, one id.
  if (!check) node.dataset.id = id;
  const lookOf = (on) => (check?.look ? check.look(on) : on ? ROW_LOOKS.OWN : ROW_LOOKS.OPEN);

  const picture = el('span', 'setup-list-row__symbol ws-thing');
  picture.setAttribute('aria-hidden', 'true');
  picture.dataset.look = check ? lookOf(check.checked) : look || ROW_LOOKS.BASE;
  picture.append((symbol && furnishingSymbol(symbol, { size: ROW_SYMBOL_PX })) || workspaceIcon(icon || 'dot', 18));

  const text = el('span', 'setup-list-row__text');
  const name = segmented('setup-list-row__name', label);
  if (badge) name.append(' ', el('span', 'setup-list-row__badge', badge));
  text.append(name);
  if (quote || detail) {
    const why = el('span', 'setup-list-row__why');
    if (quote) why.append(el('q', '', quote));
    if (quote && detail) why.append(' ');
    if (detail) why.append(detail);
    text.append(why);
  }
  if (title) text.title = title;

  const main = el(check ? 'label' : 'div', 'setup-list-row__main');
  let input = null;
  if (check) {
    input = el('input', 'setup-list-row__check');
    input.type = 'checkbox';
    input.checked = check.checked;
    input.dataset.id = id;
    input.addEventListener('change', () => {
      picture.dataset.look = lookOf(input.checked);
      check.onChange(input.checked);
    });
    main.append(input);
  }
  main.append(picture, text);
  node.append(main);
  if (action) node.append(action);
  return {
    node,
    input,
    /** The tick, where it changed because of another row. */
    setChecked(on) {
      if (!input || input.checked === on) return;
      input.checked = on;
      picture.dataset.look = lookOf(on);
    },
  };
}

/** The badge of a request that is new, or that wants more than before (#1584). */
export function requestBadge(row) {
  if (row.widened) return t('setupList.dialog.badge.widened');
  return row.isNew ? t('setupList.dialog.badge.new') : '';
}
