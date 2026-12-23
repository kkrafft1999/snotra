// What comes along into a new workspace (#1683), before anything is changed:
// Snotra's suggestions and what the user found in the field, each a row with a
// tick. Entering makes the ticks true — it takes over what is ticked and not
// here yet, and takes back what an earlier entering brought and has no tick
// any more. Pure: it reads what main reviewed and what `describeWorkspacePage()`
// made, and knows neither main nor the DOM.
//
// **One tick per thing.** A suggestion and a hit of the field that mean the
// same share a key, so the skill `docx` never stands there twice. What can
// only be one of several — the mode, the model — shares a slot: ticking one
// takes the tick off the other.

import { ENTRY_ACTIONS, ENTRY_TYPES, buildSearchIndex } from './workspace-search.js';
import { itemThatUndoes } from './workspace-changes.js';

/** Suggestions that stand there at once; main marks the others `more`. */
const MAX_SHOWN = 3;

/** The key an entry of the field shares with the suggestion of the same thing: `mode=ask-all` is `mode:ask-all`. */
export function keyOfEntry(entry) {
  return entry.type === ENTRY_TYPES.CHOICE ? entry.id.replace('=', ':') : entry.id;
}

const slotOfEntry = (entry) => (entry.type === ENTRY_TYPES.CHOICE ? entry.row.id : keyOfEntry(entry));

/**
 * @typedef {Object} SelectionRow
 * @property {string} key
 * @property {string} slot
 * @property {object|null} suggestion  what main suggested, or null for one from the field
 * @property {object|null} entry  the entry of the field, as it is now
 * @property {boolean} without  it stays out here, instead of coming along
 * @property {boolean} on  the tick
 * @property {boolean} more  behind *N more suggestions*
 * @property {object|null} done  brought by entering: what takes it back
 */

export function createSelection() {
  /** @type {SelectionRow[]} */
  let rows = [];
  let index = [];
  let moreShown = false;

  const find = (key) => rows.find((row) => row.key === key) || null;
  const visible = (row) => !row.more || moreShown || row.on;

  /** Ticks a row; what shares its slot loses its tick. */
  function set(row, on) {
    row.on = on;
    if (on) for (const other of rows) if (other !== row && other.slot === row.slot) other.on = false;
  }

  /** Is the change of a row from the field still to be made? */
  const pending = (row) => (row.without ? Boolean(row.entry?.off) : row.entry?.action === ENTRY_ACTIONS.SWITCH);

  function pick(entry, without) {
    const key = keyOfEntry(entry);
    let row = find(key);
    if (!row || (!row.suggestion && row.without !== without)) {
      // The other way round for the same thing takes its place.
      if (row) rows = rows.filter((candidate) => candidate !== row);
      row = { key, slot: slotOfEntry(entry), suggestion: null, entry, without, on: false, more: false, done: null };
      rows.push(row);
    }
    set(row, true);
    return row;
  }

  return {
    /** The rows on screen, suggestions first. */
    rows: () => [...rows.filter((row) => row.suggestion), ...rows.filter((row) => !row.suggestion)].filter(visible),
    /** How many suggestions wait behind the button. */
    hidden: () => rows.filter((row) => !visible(row)).length,
    showMore() { moreShown = true; },
    isEmpty: () => rows.length === 0,

    /**
     * What main suggests now. A row keeps its tick and its place; one that
     * is no longer suggested goes, unless entering brought it.
     *
     * @param {object[]} suggestions
     */
    applySuggestions(suggestions) {
      const fresh = new Map((Array.isArray(suggestions) ? suggestions : []).map((entry) => [entry.id, entry]));
      rows = rows.filter((row) => !row.suggestion || row.done || fresh.has(row.key));
      for (const [id, suggestion] of fresh) {
        const row = find(id);
        if (row) {
          // Suggested again although it was brought: it was switched off elsewhere since.
          if (row.done) Object.assign(row, { done: null, on: false });
          row.suggestion = suggestion;
          continue;
        }
        const more = suggestion.more === true || rows.filter((other) => other.suggestion && !other.more).length >= MAX_SHOWN;
        const slot = suggestion.kind === 'mode' ? 'mode' : id;
        const on = suggestion.preselected === true && !more && !rows.some((other) => other.slot === slot && other.on);
        rows.push({ key: id, slot, suggestion, entry: null, without: false, on, more, done: null });
      }
    },

    /**
     * What the workspace has now. A row from the field that came true or was
     * taken back somewhere else has nothing left to say.
     *
     * @param {object|null} model  `describeWorkspacePage()`
     */
    applyModel(model) {
      index = model ? buildSearchIndex(model) : [];
      const now = new Map(index.map((entry) => [keyOfEntry(entry), entry]));
      rows = rows.filter((row) => {
        row.entry = now.get(row.key) || null;
        if (row.suggestion) return true;
        return Boolean(row.entry) && (row.done ? !pending(row) : pending(row));
      });
    },

    /** An entry of the field comes along. */
    take: (entry) => pick(entry, false),
    /** One that is on everywhere stays out here. */
    leaveOut: (entry) => pick(entry, true),

    toggle(key, on) {
      const row = find(key);
      if (row) set(row, on);
    },

    /** Where the field's entry stands here: `take`, `without`, or null. */
    stateOf(entry) {
      const row = find(keyOfEntry(entry));
      if (!row?.on) return null;
      return row.without ? 'without' : 'take';
    },

    /** What comes along when the workspace is entered now. */
    things: () => rows.filter((row) => row.on && !row.without).length,
    /** Is anything ticked at all, or is there something to take back? */
    changes: () => rows.some((row) => row.on !== Boolean(row.done)),
    ticked: () => rows.some((row) => row.on),
    /** Did entering bring something that is still here? */
    entered: () => rows.some((row) => row.done),
    /** What the system asks about before it comes along. */
    asking: () => rows.filter((row) => row.on && !row.done && !row.without && (row.suggestion ? row.suggestion.kind === 'folder' : row.entry?.asks)),

    /** What entering has to do. */
    plan: () => ({
      undo: rows.filter((row) => row.done && !row.on),
      suggestions: rows.filter((row) => row.suggestion && row.on && !row.done),
      picks: rows.filter((row) => !row.suggestion && row.on && !row.done),
    }),

    /** The item of the row's menu a row from the field stands for, and the one that takes it back. */
    itemsOf(row) {
      const item = row.without ? row.entry.off : row.entry.item;
      return { item, back: itemThatUndoes(row.entry.row, item) };
    },
  };
}
