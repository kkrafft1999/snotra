'use strict';

/**
 * Writes what the user granted for a workspace into its setup list (#1584,
 * concept section 6): the tick *Also add to the setup list* on the approval
 * card. Granting and sharing stay two decisions — this only runs when the
 * user ticked it, after the grant itself was confirmed and stored.
 *
 * The list is the folder's own file, often under Git, so it is changed with
 * care: an existing list keeps every key and entry it has, the additions are
 * merged in (a program gets more hosts, a folder to read becomes one to
 * write), and nothing is written when the result would not read back as a
 * valid list. A list that cannot be read is left alone rather than replaced.
 * A list without an id gets one: #1585 finds a moved workspace by it.
 *
 * What a list may hold limits what can go in: hosts as a card keeps them, a
 * program by its name with the hosts it may reach, a folder relative to the
 * workspace or under the home folder. A grant beyond that — a program's
 * folders or helper script — stays on this computer and is said so.
 */

const { readRegularFile } = require('./read-regular-file');
const { writeFileAtomic } = require('./atomic-write');
const { isPathInside } = require('../../shared/runtime/path-inside');
const { createMessage } = require('../../shared/contracts/message');
const {
  SETUP_LIST_PATH,
  SETUP_LIST_LIMITS,
  SETUP_LIST_VERSION,
  parseSetupList,
  setupListEntries,
  refusalKey,
  isSetupListId,
  normalizeListPath,
} = require('../../shared/contracts/workspace-setup-list');

/**
 * @typedef {Object} SetupListAdditions
 * @property {string[]} [hosts]
 * @property {Array<{ program: string, hosts: string[] }>} [programs]
 * @property {Array<{ path: string, access: 'read'|'write' }>} [folders]  absolute paths on this computer
 *
 * @typedef {{ ok: true, id: string, hash: string, added: string[] }
 *   | { ok: false, error: import('../../shared/contracts/message').Message }} SetupListWrite
 *   `added`: the keys of the asks the write added — what the author has seen
 */

/**
 * Every key a list asks under, entries and refusals.
 *
 * @param {any} parsed  `parseSetupList(...)`'s answer
 * @returns {string[]}
 */
function keysOf(parsed) {
  if (!parsed?.ok) return [];
  return [
    ...setupListEntries(parsed.list).flatMap((entry) => entry.asks),
    ...parsed.refused.map(refusalKey),
  ];
}

/**
 * @param {object} deps
 * @param {typeof import('fs/promises')} deps.fs
 * @param {typeof import('path')} deps.path
 * @param {{ createHash: Function, randomBytes: (size: number) => Buffer }} deps.crypto
 * @param {string} [deps.homeDir]
 * @param {(write: { workspaceRoot: string, path: string, from: string|null, to: string }) => void} [deps.onWritten]
 *   told of every write, so the check after a command (#1319) does not take
 *   the user's own addition for the command's
 */
function createSetupListWriter({ fs, path, crypto, homeDir = '', onWritten = () => {} }) {
  const home = typeof homeDir === 'string' && homeDir ? path.resolve(homeDir) : '';
  /** @param {string} key @param {Record<string, unknown>} [params] */
  const fail = (key, params) => ({ ok: /** @type {const} */ (false), error: createMessage(key, params) });

  /**
   * How the list names a folder on this computer — never as an absolute
   * path: next to the workspace (in the folder that holds it) relative to it,
   * as a clone next to its siblings finds it again; elsewhere in the home
   * folder from there; anything else relative after all. Null when nothing
   * works (another drive).
   *
   * @param {string} root
   * @param {string} abs
   */
  function listPathOf(root, abs) {
    const resolved = path.resolve(abs);
    const posix = (/** @type {string} */ value) => value.split(path.sep).join('/');
    const near = isPathInside(path, path.dirname(root), resolved);
    if (!near && home && isPathInside(path, home, resolved)) {
      const rel = path.relative(home, resolved);
      const named = normalizeListPath(`~/${posix(rel)}`);
      if (named) return named;
    }
    const rel = path.relative(root, resolved);
    if (!rel || path.isAbsolute(rel)) return null;
    return normalizeListPath(posix(rel));
  }

  /**
   * The list as it is, or a fresh one; null with a reason when it is there
   * but cannot be added to.
   *
   * @param {string} root
   */
  async function current(root) {
    const file = path.join(root, ...SETUP_LIST_PATH.split('/'));
    let real = null;
    try {
      real = await fs.realpath(file);
    } catch (error) {
      const code = /** @type {{ code?: string }} */ (error)?.code;
      if (code !== 'ENOENT' && code !== 'ENOTDIR') return { error: fail('setupList.error.unwritable') };
    }
    if (!real) {
      return {
        file,
        text: null,
        before: null,
        data: { version: SETUP_LIST_VERSION, name: path.basename(root), needs: {} },
      };
    }
    const realRoot = await fs.realpath(root);
    if (!isPathInside(path, realRoot, real)) return { error: fail('setupList.error.unwritable') };
    let read;
    try {
      read = await readRegularFile(fs, real, { maxBytes: SETUP_LIST_LIMITS.MAX_BYTES });
    } catch (error) {
      // The file went between the two looks: there is no list to keep.
      if (/** @type {{ code?: string }} */ (error)?.code === 'ENOENT') return current(root);
      return { error: fail('setupList.error.unwritable') };
    }
    if (!('buffer' in read)) return { error: fail('setupList.error.unwritable') };
    const text = /** @type {Buffer} */ (read.buffer).toString('utf8');
    const before = parseSetupList(text);
    if (!before.ok) return { error: fail('setupList.error.broken') };
    // The list is valid, so it is a JSON object; it is kept key for key.
    return { file: real, text, before, data: JSON.parse(text) };
  }

  /**
   * Adds `additions` to the setup list of the workspace at `root`.
   *
   * @param {string} root  resolved
   * @param {SetupListAdditions} additions
   * @returns {Promise<SetupListWrite>}
   */
  async function add(root, additions) {
    const state = await current(root);
    if ('error' in state) return /** @type {SetupListWrite} */ (state.error);
    const { data, before } = state;
    if (!isSetupListId(data.id)) {
      const { version, ...rest } = data;
      // The id right after the version, where a reader looks for it.
      Object.keys(data).forEach((key) => delete data[key]);
      Object.assign(data, { version, id: `ws_${crypto.randomBytes(8).toString('hex')}` }, rest);
    }
    if (!data.needs || typeof data.needs !== 'object' || Array.isArray(data.needs)) data.needs = {};
    const needs = data.needs;

    for (const host of additions.hosts || []) {
      needs.hosts = Array.isArray(needs.hosts) ? needs.hosts : [];
      if (!needs.hosts.some((/** @type {any} */ entry) => entry?.host === host)) needs.hosts.push({ host });
    }
    for (const { program, hosts } of additions.programs || []) {
      needs.programs = Array.isArray(needs.programs) ? needs.programs : [];
      const same = needs.programs.find((/** @type {any} */ entry) => entry?.program === program);
      if (same) same.hosts = [...new Set([...(Array.isArray(same.hosts) ? same.hosts : []), ...hosts])];
      else needs.programs.push({ program, hosts: [...hosts] });
    }
    for (const folder of additions.folders || []) {
      const listPath = listPathOf(root, folder.path);
      if (!listPath) return fail('setupList.error.folderNotSayable', { path: folder.path });
      needs.folders = Array.isArray(needs.folders) ? needs.folders : [];
      const same = needs.folders.find((/** @type {any} */ entry) => normalizeListPath(entry?.path) === listPath);
      if (same) {
        if (folder.access === 'write') same.access = 'write';
      } else {
        needs.folders.push({ path: listPath, access: folder.access === 'write' ? 'write' : 'read' });
      }
    }

    const text = `${JSON.stringify(data, null, 2)}\n`;
    const after = parseSetupList(text);
    // Past a limit (too many hosts, too big): the list stays as it is.
    if (!after.ok || Buffer.byteLength(text, 'utf8') > SETUP_LIST_LIMITS.MAX_BYTES) return fail('setupList.error.full');

    try {
      const folder = path.dirname(state.file);
      await fs.mkdir(folder, { recursive: true });
      // `.agents` itself must not lead out of the workspace.
      const realFolder = await fs.realpath(folder);
      if (!isPathInside(path, await fs.realpath(root), realFolder)) return fail('setupList.error.unwritable');
      await writeFileAtomic(fs, state.file, text);
    } catch (error) {
      console.warn('[setup list] could not be written:', /** @type {Error} */ (error)?.message ?? error);
      return fail('setupList.error.unwritable');
    }
    onWritten({ workspaceRoot: root, path: SETUP_LIST_PATH, from: state.text, to: text });
    const seen = new Set(keysOf(before));
    return {
      ok: true,
      id: data.id,
      hash: crypto.createHash('sha256').update(Buffer.from(text, 'utf8')).digest('hex'),
      added: keysOf(after).filter((key) => !seen.has(key)),
    };
  }

  return { add, listPathOf };
}

module.exports = { createSetupListWriter };
