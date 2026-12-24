// What of the kit's closed line can be worked out without the DOM (#1690).

/** The width of a symbol in the line, in px. */
export const STRIP_THING_PX = 30;

/** How many of `count` symbols stand in `width`; the last place names the rest. */
export function stripFit(count, width) {
  const places = width > 0 ? Math.max(1, Math.floor(width / STRIP_THING_PX)) : count;
  if (count <= places) return { shown: count, more: 0 };
  return { shown: places - 1, more: count - places + 1 };
}
