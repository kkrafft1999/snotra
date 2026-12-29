'use strict';

/**
 * The sign a workspace is recognised by (#1679, design record
 * `docs/ui-design/workspace-experience/README.md`): an object and the shape
 * behind it, unique as a pair.
 *
 * It is given by rule when the workspace is first seen, stored, and changed
 * only by hand. Stored in the UI preferences as `workspaceSigns`, keyed by
 * the resolved workspace root like `workspaceScopes` — next to them and not
 * inside: an entry there means that something in the workspace differs from
 * the base kit, and every workspace has a sign.
 *
 * The rule (`assignWorkspaceSigns`): the folder's name picks where to start,
 * and from there the object goes first that is least used, among the
 * workspaces shown together and then among all. So the first 36 workspaces
 * differ in the object alone, and later ones share an object but never its
 * shape too.
 *
 * There are 216 pairs. Once all are given, the workspace that got its sign
 * first and is not in the list shown gives it up. Were all 216 in that list,
 * the next one would stay without a sign; the interface then draws an empty
 * outline.
 *
 * This module runs in the renderer too and knows no platform paths: the
 * caller resolves the root and says what the folder is called.
 */

const { isRecord } = require('../runtime/is-record');

/** The objects, in the order the rule goes through them. */
const SIGN_OBJECTS = Object.freeze([
  'plant', 'globe', 'flag', 'safe', 'bike', 'crate', 'camera', 'typewriter',
  'guitar', 'teapot', 'anchor', 'rocket', 'microscope', 'umbrella', 'lantern', 'tent',
  'bottleship', 'clock', 'compass', 'palette', 'suitcase', 'mic', 'chess', 'kite',
  // For the office: mostly chosen by hand, see START_OBJECTS.
  'desk', 'officechair', 'laptop', 'binders', 'mug', 'desklamp',
  'flipchart', 'calendar', 'dartboard', 'signpost', 'doorsign', 'warnsign',
]);

/**
 * A name starts among this many objects, the ones there were at first. So
 * objects added at the end leave the sign alone that a name starts with; the
 * rule reaches them once the ones before them are in use.
 */
const START_OBJECTS = 24;

/** The shapes behind them. */
const SIGN_SHAPES = Object.freeze(['circle', 'arch', 'square', 'hexagon', 'tag', 'shield']);

/** The kinds of furnishing that have a symbol, named as in the settings and tools. */
const FURNISHING_KINDS = Object.freeze([
  'skill', 'rules', 'memory', 'agents', 'files', 'shell', 'python', 'web', 'image', 'mcp',
  'program', 'env', 'folder', 'host', 'chats', 'phone', 'mode', 'model', 'sandbox',
]);

/** A path longer than this is no workspace root. */
const MAX_ROOT_CHARS = 4096;

/**
 * @typedef {{ object: string, shape: string }} WorkspaceSign
 * @typedef {Record<string, WorkspaceSign>} WorkspaceSigns
 */

/**
 * @param {unknown} raw
 * @returns {WorkspaceSign|null}
 */
function normalizeWorkspaceSign(raw) {
  if (!isRecord(raw)) return null;
  const object = SIGN_OBJECTS.find((id) => id === raw.object);
  const shape = SIGN_SHAPES.find((id) => id === raw.shape);
  return object && shape ? { object, shape } : null;
}

/** @param {WorkspaceSign} sign */
function pairKey(sign) {
  return `${sign.object}/${sign.shape}`;
}

/** @param {unknown} root */
function isUsableRoot(root) {
  // `__proto__` would set the prototype instead of a key; no root is named so.
  return typeof root === 'string' && root.trim() !== '' && root.length <= MAX_ROOT_CHARS && root !== '__proto__';
}

/**
 * The stored signs, cleaned: unknown objects and shapes dropped, and a pair
 * kept only by the first workspace that has it. The order is the order in
 * which they were given. `null` when nothing is left.
 *
 * @param {unknown} raw
 * @returns {WorkspaceSigns|null}
 */
function normalizeWorkspaceSigns(raw) {
  if (!isRecord(raw) || Array.isArray(raw)) return null;
  /** @type {WorkspaceSigns} */
  const out = {};
  const taken = new Set();
  for (const [root, value] of Object.entries(raw)) {
    const sign = isUsableRoot(root) ? normalizeWorkspaceSign(value) : null;
    if (!sign || taken.has(pairKey(sign))) continue;
    taken.add(pairKey(sign));
    out[root] = sign;
  }
  return taken.size > 0 ? out : null;
}

/**
 * One workspace's sign, or null.
 *
 * @param {unknown} signs
 * @param {string|null|undefined} root  resolved by the caller
 * @returns {WorkspaceSign|null}
 */
function workspaceSignOf(signs, root) {
  if (!root || !isRecord(signs) || !Object.prototype.hasOwnProperty.call(signs, root)) return null;
  return normalizeWorkspaceSign(signs[root]);
}

/**
 * The workspace that has this pair, or null.
 *
 * @param {unknown} signs
 * @param {WorkspaceSign} sign
 * @returns {string|null}
 */
function workspaceWithSign(signs, sign) {
  const key = pairKey(sign);
  return Object.entries(normalizeWorkspaceSigns(signs) || {}).find(([, held]) => pairKey(held) === key)?.[0] ?? null;
}

/**
 * Where a name starts in a list: the same name, the same place (FNV-1a).
 * Composed and decomposed umlauts count as the same name.
 *
 * @param {string} name
 */
function hashOf(name) {
  let hash = 0x811c9dc5;
  for (const char of name.normalize('NFC').toLowerCase()) {
    hash ^= /** @type {number} */ (char.codePointAt(0));
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash;
}

/**
 * `ids` from the least used to the most, among the workspaces shown and then
 * among all; equal ones in turn from `start` on.
 *
 * @param {readonly string[]} ids
 * @param {number} start
 * @param {Array<string>} shown
 * @param {Array<string>} all
 */
function leastUsedFirst(ids, start, shown, all) {
  /** @param {string[]} list @param {string} id */
  const count = (list, id) => list.filter((entry) => entry === id).length;
  return ids
    .map((id, index) => ({ id, rank: [count(shown, id), count(all, id), (index - start + ids.length) % ids.length] }))
    .sort((a, b) => a.rank[0] - b.rank[0] || a.rank[1] - b.rank[1] || a.rank[2] - b.rank[2])
    .map((entry) => entry.id);
}

/**
 * A free pair for a workspace called `name`, or null when all are given.
 *
 * @param {WorkspaceSigns} signs
 * @param {Set<string>} shownRoots
 * @param {string} name
 * @returns {WorkspaceSign|null}
 */
function freeSign(signs, shownRoots, name) {
  const all = Object.values(signs);
  const shown = Object.entries(signs).filter(([root]) => shownRoots.has(root)).map(([, sign]) => sign);
  const taken = new Set(all.map(pairKey));
  const hash = hashOf(name);
  const objects = leastUsedFirst(SIGN_OBJECTS, hash % START_OBJECTS, shown.map((s) => s.object), all.map((s) => s.object));
  const shapes = leastUsedFirst(
    SIGN_SHAPES,
    Math.floor(hash / START_OBJECTS) % SIGN_SHAPES.length,
    shown.map((s) => s.shape),
    all.map((s) => s.shape),
  );
  for (const object of objects) {
    const shape = shapes.find((id) => !taken.has(pairKey({ object, shape: id })));
    if (shape) return { object, shape };
  }
  return null;
}

/**
 * The signs with one for every workspace in `roots`, the ones shown
 * together. Who has a sign keeps it. `changed` says whether there is
 * something new to store.
 *
 * @param {unknown} signs
 * @param {readonly string[]} roots  resolved by the caller
 * @param {(root: string) => string} nameOf  the folder's name
 * @returns {{ signs: WorkspaceSigns, changed: boolean }}
 */
function assignWorkspaceSigns(signs, roots, nameOf) {
  const out = { ...(normalizeWorkspaceSigns(signs) || {}) };
  const shown = new Set(roots.filter(isUsableRoot));
  let changed = false;
  for (const root of shown) {
    if (Object.prototype.hasOwnProperty.call(out, root)) continue;
    let sign = freeSign(out, shown, nameOf(root));
    if (!sign) {
      const oldest = Object.keys(out).find((other) => !shown.has(other));
      if (oldest === undefined) break;
      sign = out[oldest];
      delete out[oldest];
    }
    out[root] = sign;
    changed = true;
  }
  return { signs: out, changed };
}

/**
 * The signs of a workspace that is now found at `to`: it brings its sign
 * along, and the one the new path was given meanwhile is free again.
 *
 * @param {unknown} signs
 * @param {string} from
 * @param {string} to
 * @returns {WorkspaceSigns|null}
 */
function moveWorkspaceSign(signs, from, to) {
  const current = normalizeWorkspaceSigns(signs) || {};
  const sign = workspaceSignOf(current, from);
  if (!sign || from === to || !isUsableRoot(to)) return normalizeWorkspaceSigns(current);
  /** @type {WorkspaceSigns} */
  const out = {};
  for (const [root, held] of Object.entries(current)) {
    if (root === from) out[to] = sign;
    else if (root !== to) out[root] = held;
  }
  return out;
}

/**
 * The renderer's request to change a workspace's sign
 * (`settings:setWorkspaceSign`), checked field by field; `null` for anything
 * malformed.
 *
 * @param {unknown} raw
 * @returns {{ root: string, sign: WorkspaceSign }|null}
 */
function normalizeWorkspaceSignRequest(raw) {
  if (!isRecord(raw) || !isUsableRoot(raw.root)) return null;
  const sign = normalizeWorkspaceSign(raw);
  return sign ? { root: /** @type {string} */ (raw.root).trim(), sign } : null;
}

module.exports = {
  SIGN_OBJECTS,
  SIGN_SHAPES,
  FURNISHING_KINDS,
  normalizeWorkspaceSign,
  normalizeWorkspaceSigns,
  normalizeWorkspaceSignRequest,
  workspaceSignOf,
  workspaceWithSign,
  assignWorkspaceSigns,
  moveWorkspaceSign,
};
