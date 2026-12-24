// How kit and file tree share the sidebar (#1690), without DOM: the three
// positions, and what a push by pointer or keyboard arrives at. `room` is the
// height the two have together, in px.

/** Closed: the strip alone. Half: both. Full: the kit has the height. */
export const KIT_STATES = Object.freeze({ CLOSED: 'closed', HALF: 'half', FULL: 'full' });

/** The least of each that is of use; `KIT_PANEL_HEIGHT_MIN` of the settings contract is the first. */
export const KIT_MIN_PX = 140;
export const TREE_MIN_PX = 96;
/** Every kind on its line, with head and field: more height would stay empty. */
export const KIT_DEFAULT_PX = 448;
/** Without a wish the tree keeps this much of the room. */
const TREE_SHARE = 0.3;

/** The height of the strip when the panel is closed; a push up to here closes it. */
const CLOSES_BELOW_PX = 90;
/** With less than this left the tree gives way entirely. */
const FULL_BELOW_PX = 56;

const KEY_STEP = 16;
const KEY_STEP_LARGE = 64;

/** Whether both fit at all; in a very low window it is one or the other. */
const bothFit = (room) => room >= KIT_MIN_PX + TREE_MIN_PX;
const clamp = (height, room) => Math.max(KIT_MIN_PX, Math.min(height, room - TREE_MIN_PX));

/**
 * The position on screen: the state and, for the half one, the height that
 * fits. Without a layout (`room` 0) the wish stands.
 *
 * @param {{ state: string, wanted: number|null, room: number }} given
 */
export function openLayout({ state, wanted, room }) {
  if (state !== KIT_STATES.HALF) return { state, height: 0 };
  if (!room) return { state, height: wanted ?? KIT_DEFAULT_PX };
  if (!bothFit(room)) return { state: KIT_STATES.FULL, height: 0 };
  return { state, height: clamp(wanted ?? Math.min(KIT_DEFAULT_PX, room * (1 - TREE_SHARE)), room) };
}

/** Where the pointer leaves the panel: near either end it goes all the way. */
export function heightByPointer({ height, room }) {
  if (height < CLOSES_BELOW_PX) return { state: KIT_STATES.CLOSED };
  if (!bothFit(room) || room - height < FULL_BELOW_PX) return { state: KIT_STATES.FULL };
  return { state: KIT_STATES.HALF, height: clamp(height, room) };
}

/**
 * The arrows push by a step, past either end into the end position; Home
 * closes, End gives the kit the height. Null for any other key, and where
 * there is nowhere left to go.
 */
export function heightByKey({ key, large = false, state, height, room }) {
  if (key === 'Home') return { state: KIT_STATES.CLOSED };
  if (key === 'End') return { state: KIT_STATES.FULL };
  const way = { ArrowDown: 1, ArrowUp: -1 }[key];
  if (!way) return null;
  if (state === KIT_STATES.CLOSED) {
    if (way < 0) return { state };
    return bothFit(room) ? { state: KIT_STATES.HALF, height: KIT_MIN_PX } : { state: KIT_STATES.FULL };
  }
  if (state === KIT_STATES.FULL) {
    if (way > 0) return { state };
    return bothFit(room) ? { state: KIT_STATES.HALF, height: room - TREE_MIN_PX } : { state: KIT_STATES.CLOSED };
  }
  const next = height + way * (large ? KEY_STEP_LARGE : KEY_STEP);
  if (way < 0 && height <= KIT_MIN_PX) return { state: KIT_STATES.CLOSED };
  if (way > 0 && height >= room - TREE_MIN_PX) return { state: KIT_STATES.FULL };
  return { state: KIT_STATES.HALF, height: clamp(next, room) };
}

/** The width of a symbol in the strip, in px. */
export const STRIP_THING_PX = 30;

/** How many of `count` symbols stand in `width`; the last place names the rest. */
export function stripFit(count, width) {
  const places = width > 0 ? Math.max(1, Math.floor(width / STRIP_THING_PX)) : count;
  if (count <= places) return { shown: count, more: 0 };
  return { shown: places - 1, more: count - places + 1 };
}
