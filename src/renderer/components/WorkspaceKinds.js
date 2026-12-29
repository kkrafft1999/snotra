// The marks and symbols of the kinds a workspace is sorted by (#1681): shared
// by the kit, the field that finds everything and the card in the chat.

import { t } from '../i18n.js';
import { furnishingSymbol } from './WorkspaceSign.js';

const MARK_DRAWINGS = Object.freeze({
  asks: '<circle cx="8" cy="8" r="5.8"/><path d="M6.4 6.6a1.6 1.6 0 1 1 2.4 1.4c-.5.3-.8.6-.8 1.1M8 11.2v.01"/>',
  network: '<circle cx="8" cy="8" r="5.8"/><path d="M2.2 8h11.6M8 2.2c1.6 1.7 2.4 3.7 2.4 5.8s-.8 4.1-2.4 5.8C6.4 12.1 5.6 10.1 5.6 8S6.4 3.9 8 2.2z"/>',
});

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** *asks first* and *goes online*, as the graphic marks them. */
export function kindMarkNodes(marks) {
  return marks.map((mark) => {
    const node = el('span', 'ws-mark');
    node.dataset.mark = mark;
    node.title = t(`workspaceKind.mark.${mark}.title`);
    node.innerHTML = `<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${MARK_DRAWINGS[mark]}</svg>`;
    node.append(el('span', '', t(`workspaceKind.mark.${mark}`)));
    return node;
  });
}

/** One symbol, drawn as it stands here: in the accent, quiet, crossed out, or pale. */
export function symbolAs(symbol, look, size) {
  const holder = el('span', 'ws-thing');
  holder.dataset.look = look;
  const drawing = furnishingSymbol(symbol, { size });
  if (drawing) holder.append(drawing);
  return holder;
}
