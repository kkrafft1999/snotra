'use strict';

/**
 * Making the folders a run's variables name (#1554, #1560) — in main,
 * outside the sandbox, for the shell and the Python runner alike.
 *
 * `resolveAllowanceVariables` picks the folders by their path: inside the
 * project folder, or inside one of the allowance's write folders. A path is
 * not where a folder ends up, though. The model can write into the project
 * folder, a symlink too — `.cache -> /anywhere` — and a `mkdir -p` in main
 * would follow it and make folders wherever it points, with the user's full
 * rights. So before anything is made, the part of the path that exists is
 * resolved on disk, and the folder is made only if that real path still
 * lies inside the real path of one of the roots. Otherwise nothing is made:
 * the variable still points there, and the program or the sandbox says
 * what it could not do.
 */

const { isPathInside } = require('../../shared/runtime/path-inside');

/**
 * The real path of `target`: its nearest existing ancestor resolved on
 * disk, the parts that do not exist yet appended. Null when that cannot be
 * told — a dangling symlink on the way, a file where a folder would be, an
 * error other than "not there".
 *
 * @param {{ realpath: Function, lstat: Function }} fs  `fs/promises`
 * @param {typeof import('path')} pathMod
 * @param {string} target  absolute
 * @returns {Promise<string|null>}
 */
async function realPathOf(fs, pathMod, target) {
  let current = target;
  /** @type {string[]} */
  const missing = [];
  for (;;) {
    try {
      const real = await fs.realpath(current);
      return missing.length > 0 ? pathMod.join(real, ...missing.reverse()) : real;
    } catch (e) {
      if (/** @type {NodeJS.ErrnoException} */ (e)?.code !== 'ENOENT') return null;
    }
    // Not there — unless it is a symlink whose target is missing: making
    // the folder would then make that target.
    const dangling = await fs.lstat(current).then(() => true, () => false);
    if (dangling) return null;
    const parent = pathMod.dirname(current);
    if (parent === current) return null;
    missing.push(pathMod.basename(current));
    current = parent;
  }
}

/**
 * Make each folder whose real path lies inside the real path of a root.
 * A folder that cannot be made is left alone.
 *
 * @param {object} deps
 * @param {{ realpath: Function, lstat: Function, mkdir: Function } | null | undefined} deps.fs  `fs/promises`
 * @param {typeof import('path') | null | undefined} deps.path
 * @param {string[]} folders  as `resolveAllowanceVariables` gives them
 * @param {Array<string|undefined|null>} roots  where the run may write: the project folder, an allowance's write folders
 * @returns {Promise<string[]>}  the folders made (or already there), as real paths
 */
async function makeVariableFolders({ fs, path: pathMod }, folders, roots) {
  if (!fs || !pathMod || !Array.isArray(folders) || folders.length === 0) return [];
  if (typeof fs.realpath !== 'function' || typeof fs.lstat !== 'function') return [];
  /** @type {string[]} */
  const absoluteRoots = [];
  for (const root of Array.isArray(roots) ? roots : []) {
    if (typeof root === 'string' && root !== '' && pathMod.isAbsolute(root)) absoluteRoots.push(root);
  }
  const realRoots = (await Promise.all(absoluteRoots.map((root) => realPathOf(fs, pathMod, root))))
    .filter((root) => typeof root === 'string');
  /** @type {string[]} */
  const made = [];
  for (const folder of folders) {
    if (typeof folder !== 'string' || !pathMod.isAbsolute(folder)) continue;
    const real = await realPathOf(fs, pathMod, folder);
    if (!real || !realRoots.some((root) => isPathInside(pathMod, root, real))) continue;
    try {
      // The real path, so the part that exists is not walked through a
      // symlink a second time.
      await fs.mkdir(real, { recursive: true });
      made.push(real);
    } catch {
      // Unmade, the variable still points there: the program says what it
      // could not do, and the sandbox says whether it was refused.
    }
  }
  return made;
}

module.exports = { makeVariableFolders, realPathOf };
