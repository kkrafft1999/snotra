/**
 * The sign of a workspace (#1679): its object on the shape behind it, drawn
 * for wherever a workspace is shown — the title bar, the bar at
 * the left edge, the list of workspaces (#1680) and the welcome.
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
import contracts from '../generated/contracts.js';

const { WORKSPACE_ROOM_STATES } = contracts;

/** How a sign is drawn: the open workspace, another one, a folder that has gone. */
export const SIGN_LOOKS = Object.freeze({ HERE: 'here', SOFT: 'soft', MISSING: 'missing' });

/** Below this many px an object loses its fine lines and gets a stronger outline. */
const SMALL_OBJECT_PX = 28;
/** Below this many px the object leaves the shape a little more edge. */
const SMALL_SIGN_PX = 50;

// Snotra is at work there: a line runs around the sign. It waits: a bubble.
const WORKING_RING = '<svg class="room-ring" viewBox="0 0 100 100" aria-hidden="true"><circle class="room-ring__track" cx="50" cy="50" r="48"/><circle class="room-ring__run" cx="50" cy="50" r="48" pathLength="100"/></svg>';
export const WAITING_BUBBLE = '<svg class="room-bubble" viewBox="0 0 24 24" aria-hidden="true"><path class="room-bubble__shape" d="M12 2a9.5 9.5 0 1 1-4.6 17.8L3 21.5l1.6-4.6A9.5 9.5 0 0 1 12 2z"/><path class="room-bubble__mark" d="M9.6 9.2a2.5 2.5 0 1 1 3.5 2.3c-.8.4-1.1.9-1.1 1.7M12 16.2v.1"/></svg>';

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
 * A room of the list with its sign and what goes on there, for the list
 * (#1680) and the bar (#1689).
 *
 * @param {{ root: string, missing: boolean, state: string|null }} room
 * @param {{ signs: { signOf: (root: string) => object|null }|null, size: number, look: string }} options
 */
export function roomSign(room, { signs, size, look }) {
  const holder = document.createElement('span');
  holder.className = 'room-sign';
  holder.setAttribute('aria-hidden', 'true');
  holder.append(workspaceSign(signs?.signOf(room.root), { size, look: room.missing ? SIGN_LOOKS.MISSING : look }));
  if (room.state === WORKSPACE_ROOM_STATES.WORKING) {
    holder.classList.add('room-sign--working');
    holder.insertAdjacentHTML('beforeend', WORKING_RING);
  } else if (room.state === WORKSPACE_ROOM_STATES.WAITING) {
    holder.insertAdjacentHTML('beforeend', WAITING_BUBBLE);
  }
  return holder;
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
