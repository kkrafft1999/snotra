// Which workspaces the bar at the left edge shows (#1689), without DOM: "the
// list, folded up". The order is the list's, taken once; from then on every
// workspace keeps its place, so that a sign is where it was the last time.

import { groupRooms } from './workspace-list-view.js';

/** As many workspaces stand in the bar at most, each with a digit of its own. */
export const BAR_PLACES = 9;

/** In the order of the list; a folder that has gone takes no place from one that is there. */
function inListOrder(rooms) {
  const ordered = groupRooms(rooms).flatMap((group) => group.rooms);
  return [...ordered.filter((room) => !room.missing), ...ordered.filter((room) => room.missing)];
}

/**
 * The places after something changed: who has one keeps it, free ones are
 * filled at the end. A workspace that was open without a place gets that of
 * the one not used for the longest time, once it is left; nothing else moves.
 *
 * @param {string[]} before  the places so far, by root
 * @param {object[]} rooms   as main sent them
 * @param {{ openRoot?: string|null, leftRoot?: string|null }} [change]
 * @returns {string[]}
 */
export function barPlaces(before, rooms, { openRoot = null, leftRoot = null } = {}) {
  const known = new Map(rooms.map((room) => [room.root, room]));
  const places = before.filter((root) => known.has(root));
  if (leftRoot && leftRoot !== openRoot && known.has(leftRoot) && !places.includes(leftRoot) && places.length >= BAR_PLACES) {
    const idle = places.filter((root) => root !== openRoot && !known.get(root).state);
    const oldest = idle.sort((a, b) => (known.get(a).at || 0) - (known.get(b).at || 0))[0];
    if (oldest) places[places.indexOf(oldest)] = leftRoot;
  }
  for (const room of inListOrder(rooms)) {
    if (places.length >= BAR_PLACES) break;
    if (!places.includes(room.root)) places.push(room.root);
  }
  return places;
}

/**
 * What stands where, for a bar with room for `fit` signs: the places from the
 * top, and the open workspace on its own below them when it is not there.
 *
 * @param {string[]} places
 * @param {object[]} rooms
 * @param {{ openRoot?: string|null, fit?: number }} [options]
 * @returns {{ shown: object[], apart: object|null, rest: object[] }}
 */
export function barView(places, rooms, { openRoot = null, fit = BAR_PLACES } = {}) {
  const known = new Map(rooms.map((room) => [room.root, room]));
  const all = places.flatMap((root) => known.get(root) ?? []);
  const isOpen = (room) => room.root === openRoot;
  let shown = all.slice(0, fit);
  const apart = shown.some(isOpen) ? null : rooms.find(isOpen) || null;
  // It needs a place as well: too low a window gives it one of the others'.
  if (apart && all.length > fit) shown = all.slice(0, Math.max(0, fit - 1));
  const there = new Set([...shown, apart]);
  return { shown, apart, rest: rooms.filter((room) => !there.has(room)) };
}
