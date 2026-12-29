'use strict';

/**
 * Reading and writing a knowledge file for the preview (#1691).
 *
 * The preview reads and writes through the file system port otherwise, and
 * that stops at the open folder. A memory, a rule or a skill may lie in the
 * home folder, so these go through here instead — with the target main worked
 * out from a source and a name, never a path. A file of the open folder has to
 * stay inside it, links included; one of the home folder is the user's own and
 * may be linked elsewhere (`embedded-text-file.js`).
 *
 * The answers have the shape of `fs:readFile` and `fs:writeFile`, so that the
 * views and their autosave need not know the difference.
 */

const { createHash } = require('crypto');
const { createEmbeddedTextFiles, MAX_UPDATE_BYTES } = require('./embedded-text-file');

/** @param {string} text */
const sha256 = (text) => createHash('sha256').update(text, 'utf8').digest('hex');

/**
 * The reason codes the preview has words for (#641, #863).
 *
 * @param {any} error
 */
function reasonOf(error) {
  if (error instanceof RangeError) return 'too-large';
  switch (error?.code) {
    case 'EOUTSIDEROOT': return 'refused';
    case 'ENOTREGULAR': return 'not-file';
    case 'EACCES': case 'EPERM': return 'permission';
    case 'ENOENT': case 'ENOTDIR': return 'missing';
    default: return 'failed';
  }
}

/**
 * @typedef {Object} KnowledgeFileTarget
 * @property {string} file  absolute path
 * @property {string|null} root  the folder it must not leave, or null for the user's own
 * @property {boolean} [creatable]  a file that is not there yet counts as empty and is made by the first write
 */

/**
 * @param {{ fs: typeof import('fs/promises'), path: typeof import('path'), platform?: string }} deps
 */
function createKnowledgeFileAccess({ fs, path, platform }) {
  const textFiles = createEmbeddedTextFiles({ fs, path, ...(platform ? { platform } : {}) });
  /** Writes to one file run one after the other: the comparison and the write belong together. @type {Map<string, Promise<unknown>>} */
  const queues = new Map();

  /** @param {string} file */
  async function statOf(file) {
    const stats = await fs.stat(file);
    return { size: stats.size, modified: stats.mtimeMs };
  }

  /** @param {KnowledgeFileTarget} target */
  async function read({ file, root, creatable = false }) {
    try {
      const text = await textFiles.readForUpdate({ file, root });
      if (text === null) {
        return creatable
          ? { content: '', size: 0, modified: null, missing: true }
          : { error: `"${file}" is not there.`, reason: 'missing' };
      }
      return { content: text, ...(await statOf(file)) };
    } catch (error) {
      return { error: error?.message || 'The file could not be read.', reason: reasonOf(error) };
    }
  }

  /**
   * @param {KnowledgeFileTarget} target
   * @param {unknown} content
   * @param {{ baseHash?: unknown, force?: unknown }} [options]  as `writeFileFromUser` takes them
   */
  async function writeNow({ file, root, creatable = false }, content, { baseHash = '', force = false } = {}) {
    if (typeof content !== 'string') return { error: 'No text to write.', reason: 'invalid' };
    if (Buffer.byteLength(content, 'utf8') > MAX_UPDATE_BYTES) {
      return { error: `Content too large (>${MAX_UPDATE_BYTES} bytes).`, reason: 'too-large' };
    }
    try {
      const current = await textFiles.readForUpdate({ file, root });
      // Decoded with replacement characters it is not UTF-8, and writing
      // would destroy the bytes nobody could see.
      if (current?.includes('\uFFFD')) return { error: 'The file is not valid UTF-8.', reason: 'encoding' };
      if (force !== true) {
        if (current === null && !(creatable && baseHash === sha256(''))) return { conflict: 'deleted' };
        if (current !== null && sha256(current) !== baseHash) return { conflict: 'changed' };
      }
      await textFiles.write({ file, root, text: content });
      return { ok: true, ...(await statOf(file)) };
    } catch (error) {
      return { error: error?.message || 'The file could not be written.', reason: reasonOf(error) };
    }
  }

  /** @type {typeof writeNow} */
  function write(target, content, options) {
    const next = (queues.get(target.file) || Promise.resolve()).then(() => writeNow(target, content, options));
    queues.set(target.file, next);
    return next;
  }

  return { read, write };
}

module.exports = { createKnowledgeFileAccess };
