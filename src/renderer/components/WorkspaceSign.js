/**
 * The sign of a workspace (#1679): its object on the shape behind it, drawn
 * for wherever a workspace is shown — the switcher, the header, the
 * workspace dialog, and the room list to come (#1680).
 *
 * It is decoration for a screen reader: the workspace's name stands next to
 * it and stays the label. So it never carries a state alone either; filled
 * and dashed repeat what the words beside it say.
 *
 * Colours are the roles in `styles.css` (*Workspace signs*). The markup is
 * put together from the drawings alone; a sign that names none of them is
 * drawn as an empty outline.
 */

import {
  DEFAULT_FIT,
  FURNISHING_DRAWINGS,
  HALO_PATCHES,
  OBJECT_DRAWINGS,
  OBJECT_FIT,
  SHAPE_DRAWINGS,
} from '../utils/workspace-symbols.js';

/** How a sign is drawn: the open workspace, another one, a folder that has gone. */
export const SIGN_LOOKS = Object.freeze({ HERE: 'here', SOFT: 'soft', MISSING: 'missing' });

/** Below this many px an object loses its fine lines and gets a stronger outline. */
const SMALL_OBJECT_PX = 28;
/** Below this many px the object leaves the shape a little more edge. */
const SMALL_SIGN_PX = 50;

const own = (map, key) => (typeof key === 'string' && Object.hasOwn(map, key) ? map[key] : null);

/** The object, scaled and shifted to sit on its shape. */
function objectMarkup(object, shapeName, size) {
  const shape = SHAPE_DRAWINGS[shapeName];
  const [fit, dx, dy] = OBJECT_FIT[object]?.[shapeName] || DEFAULT_FIT;
  const width = size < SMALL_SIGN_PX ? fit * 0.93 : fit;
  const x = (50 - width / 2 + dx).toFixed(1);
  const y = (50 - width / 2 + dy + shape.y).toFixed(1);
  const at = `translate(${x} ${y}) scale(${(width / 48).toFixed(3)})`;
  const drawing = OBJECT_DRAWINGS[object];
  const small = (size * width) / 100 < SMALL_OBJECT_PX ? ' ws-symbol--small' : '';
  // The halo parts the object from a filled shape: the same drawing, light and wide.
  return `<g class="ws-sign__halo" transform="${at}">${HALO_PATCHES[object] || ''}${drawing}</g>`
    + `<g class="ws-symbol${small}" transform="${at}">${drawing}</g>`;
}

function svgIn(className, size, viewBox, body) {
  const span = document.createElement('span');
  span.className = className;
  span.setAttribute('aria-hidden', 'true');
  span.innerHTML = `<svg width="${size}" height="${size}" viewBox="0 0 ${viewBox} ${viewBox}" focusable="false">${body}</svg>`;
  return span;
}

/**
 * @param {{ object: string, shape: string }|null|undefined} sign
 * @param {object} [options]
 * @param {number} [options.size]  px
 * @param {string} [options.look]  a SIGN_LOOKS value
 * @returns {HTMLSpanElement}
 */
export function workspaceSign(sign, { size = 32, look = SIGN_LOOKS.SOFT } = {}) {
  const object = own(OBJECT_DRAWINGS, sign?.object) ? sign.object : null;
  const shapeName = object && own(SHAPE_DRAWINGS, sign?.shape) ? sign.shape : 'circle';
  const shape = SHAPE_DRAWINGS[shapeName];
  const outline = !object || look === SIGN_LOOKS.MISSING;
  const px = 100 / size;
  // A dashed line of 1.5 px whatever the size.
  const dash = outline ? ` stroke-width="${(1.5 * px).toFixed(2)}" stroke-dasharray="${Math.max(4, 3.4 * px).toFixed(1)}"` : '';
  const hole = !outline && shape.hole
    ? `<circle class="ws-sign__hole" cx="${shape.hole.cx}" cy="${shape.hole.cy}" r="${shape.hole.r}"/>`
    : '';
  const node = svgIn(
    `ws-sign ws-sign--${outline ? 'outline' : look}`,
    size,
    100,
    `<path class="ws-sign__shape" d="${shape.d}"${dash}/>${hole}${object ? objectMarkup(object, shapeName, size) : ''}`,
  );
  if (object) {
    node.dataset.object = object;
    node.dataset.shape = shapeName;
  }
  return node;
}

/**
 * The symbol of a kind of furnishing — a skill, a rule, a host —, or null
 * for a kind that has none.
 *
 * @param {string} kind  one of the contract's FURNISHING_KINDS
 * @param {{ size?: number }} [options]
 */
export function furnishingSymbol(kind, { size = 24 } = {}) {
  const drawing = own(FURNISHING_DRAWINGS, kind);
  if (!drawing) return null;
  const node = svgIn(`ws-symbol${size < SMALL_OBJECT_PX ? ' ws-symbol--small' : ''}`, size, 48, drawing);
  node.dataset.kind = kind;
  return node;
}
