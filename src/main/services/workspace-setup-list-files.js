'use strict';

/**
 * The setup list on disk (#1584): `.agents/workspace.json` of a workspace,
 * read as bytes, with the hash the policy records a review under.
 *
 * The file comes from the folder, and the folder from anywhere, so it is
 * read as carefully as any file of the folder: only a regular file, opened
 * so that a pipe cannot stall main (`read-regular-file.js`), no larger than
 * a list can be, and only when its real path lies inside the folder — a
 * link that leads out of it is not the folder's list. What it says is
 * parsed elsewhere (`shared/contracts/workspace-setup-list.js`).
 */

const { readRegularFile } = require('./read-regular-file');
const { isPathInside } = require('../../shared/runtime/path-inside');
const { createMessage } = require('../../shared/contracts/message');
const { SETUP_LIST_PATH, SETUP_LIST_LIMITS } = require('../../shared/contracts/workspace-setup-list');

/**
 * @typedef {{ state: 'none' }
 *   | { state: 'unreadable', problem: import('../../shared/contracts/message').Message }
 *   | { state: 'present', text: string, hash: string, modifiedAt: number }} SetupListFile
 */

/**
 * @param {object} deps
 * @param {typeof import('fs/promises')} deps.fs
 * @param {typeof import('path')} deps.path
 * @param {{ createHash: (algorithm: string) => { update: (data: Buffer) => { digest: (encoding: 'hex') => string } } }} deps.crypto
 */
function createSetupListFiles({ fs, path, crypto }) {
  /** @param {string} root */
  function fileOf(root) {
    return path.join(root, ...SETUP_LIST_PATH.split('/'));
  }

  /**
   * @param {string} key
   * @param {Record<string, unknown>} [params]
   * @returns {SetupListFile}
   */
  const unreadable = (key, params) => ({ state: 'unreadable', problem: createMessage(key, params) });

  /**
   * The list of the workspace at `root`, or that it has none.
   *
   * @param {string} root  resolved
   * @returns {Promise<SetupListFile>}
   */
  async function read(root) {
    const file = fileOf(root);
    let real;
    try {
      real = await fs.realpath(file);
    } catch (error) {
      const code = /** @type {{ code?: string }} */ (error)?.code;
      // No list, the usual case — or no `.agents` folder at all.
      if (code === 'ENOENT' || code === 'ENOTDIR') return { state: 'none' };
      return unreadable('setupList.problem.unreadable');
    }
    let realRoot;
    try {
      realRoot = await fs.realpath(root);
    } catch {
      // The folder itself is gone while it is being read.
      return { state: 'none' };
    }
    if (!isPathInside(path, realRoot, real)) return unreadable('setupList.problem.outside');
    let read;
    try {
      read = await readRegularFile(fs, real, { maxBytes: SETUP_LIST_LIMITS.MAX_BYTES });
    } catch (error) {
      if (/** @type {{ code?: string }} */ (error)?.code === 'ENOENT') return { state: 'none' };
      return unreadable('setupList.problem.unreadable');
    }
    if ('notFile' in read) return unreadable('setupList.problem.notFile');
    if ('tooLarge' in read) return unreadable('setupList.problem.tooBig', { maxKiB: SETUP_LIST_LIMITS.MAX_BYTES / 1024 });
    const buffer = /** @type {Buffer} */ (read.buffer);
    return {
      state: 'present',
      text: buffer.toString('utf8'),
      hash: crypto.createHash('sha256').update(buffer).digest('hex'),
      modifiedAt: read.stats.mtimeMs,
    };
  }

  return { read, fileOf };
}

module.exports = { createSetupListFiles };
