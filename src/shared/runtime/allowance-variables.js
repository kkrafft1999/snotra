'use strict';

/**
 * What a program allowance's plain variables mean for one run (#1554).
 *
 * The entry holds a name and a value the user typed; a run needs an absolute
 * path for the ones that point somewhere, and a folder that exists for the
 * ones a program would otherwise stumble over. Two rules, both visible in
 * the dialog:
 *
 * - **`./…` is the project folder.** The value is resolved against the open
 *   folder, so one entry works in every workspace — which is what an
 *   allowance for every workspace needs. A value that would climb out of the
 *   project folder is dropped rather than resolved somewhere else, and
 *   without an open folder there is nothing to resolve against.
 * - **A directory variable gets its folder made.** `TMPDIR` into a folder
 *   that is not there yet is worse than no `TMPDIR` at all: `mktemp` and
 *   zsh's here-documents fail outright. So a value that is a path, under a
 *   name that says it is a directory, is created before the run — but only
 *   where the run may write anyway: inside the project folder, or inside one
 *   of the allowance's own write folders. Anywhere else nothing is created;
 *   the sandbox would refuse the write and say so.
 *
 * Nothing here expands a value: `$HOME` stays those five characters, because
 * the export is quoted (`quoteArgv`) when it reaches the wrapper. A variable
 * is a value the user wrote down, never a lever on the shell.
 */

const { isPathInside } = require('./path-inside');

/** Names that mean a directory, besides those ending in `_DIR` or `_HOME`. */
const DIRECTORY_NAMES = new Set(['TMPDIR', 'TMP', 'TEMP', 'XDG_CACHE_HOME', 'PIP_CACHE_DIR', 'NPM_CONFIG_CACHE']);

/**
 * Whether a folder should exist for this variable before the run.
 *
 * @param {string} name
 * @returns {boolean}
 */
function namesDirectory(name) {
  const upper = name.toUpperCase();
  return DIRECTORY_NAMES.has(upper) || upper.endsWith('_DIR') || upper.endsWith('_HOME');
}

/**
 * The variables of a run, resolved.
 *
 * @param {typeof import('path')} pathMod  `path`, or `path.posix` in tests
 * @param {object} [request]
 * @param {Array<{name: string, value: string}>} [request.variables]  as the allowance holds them
 * @param {string} [request.workspaceRoot]  the open folder, for `./…`
 * @param {string[]} [request.writePaths]   what the allowance may write in
 * @returns {{ env: Record<string, string>, folders: string[], dropped: string[] }}
 *   `env` as the run gets it, `folders` to create first, `dropped` the names
 *   of variables that could not be resolved. A dropped name stays unset: no
 *   later entry of that name fills in for it.
 */
function resolveAllowanceVariables(pathMod, { variables = [], workspaceRoot = '', writePaths = [] } = {}) {
  /** @type {Record<string, string>} */
  const env = {};
  /** @type {string[]} */
  const folders = [];
  /** @type {string[]} */
  const dropped = [];
  for (const entry of Array.isArray(variables) ? variables : []) {
    const name = typeof entry?.name === 'string' ? entry.name.trim() : '';
    const raw = typeof entry?.value === 'string' ? entry.value.trim() : '';
    // The first entry of a name decides, even when it is dropped: a later
    // one of the same name — the workspace's under an allowance's — must
    // not stand in for it, or the run would get a value the card does not
    // show (it names the allowance's variable, not the one behind it).
    if (!name || !raw || Object.hasOwn(env, name) || dropped.includes(name)) continue;
    let value = raw;
    const relative = raw === '.' || raw.startsWith('./');
    if (relative) {
      // Only inside an open folder, and only inside it.
      if (!workspaceRoot) {
        dropped.push(name);
        continue;
      }
      value = pathMod.resolve(workspaceRoot, raw);
      if (!isPathInside(pathMod, workspaceRoot, value)) {
        dropped.push(name);
        continue;
      }
    }
    env[name] = value;
    if (!namesDirectory(name) || !pathMod.isAbsolute(value)) continue;
    const writable = (workspaceRoot && isPathInside(pathMod, workspaceRoot, value))
      || (Array.isArray(writePaths) && writePaths.some((folder) => typeof folder === 'string' && folder && isPathInside(pathMod, folder, value)));
    if (writable && !folders.includes(value)) folders.push(value);
  }
  return { env, folders, dropped };
}

/**
 * The variables of one run in the order they take precedence (#1560): an
 * allowance's own first, then the workspace's environment variables —
 * whose list already puts the workspace's own over those for every
 * workspace. A name the allowance hands over as a credential is left out
 * of the environment: the token wins, and inside the sandbox an export of
 * the same name would otherwise overwrite it. `resolveAllowanceVariables`
 * keeps the first of each name.
 *
 * @param {object} [request]
 * @param {Array<{name: string, value: string}>} [request.allowanceVariables]
 * @param {Array<{name: string}>} [request.credentials]  the allowance's, by name
 * @param {Array<{name: string, value: string}>} [request.environment]
 * @returns {Array<{name: string, value: string}>}
 */
function runVariables({ allowanceVariables = [], credentials = [], environment = [] } = {}) {
  const own = Array.isArray(allowanceVariables) ? allowanceVariables : [];
  const tokens = new Set((Array.isArray(credentials) ? credentials : []).map((entry) => entry?.name).filter(Boolean));
  const shared = (Array.isArray(environment) ? environment : []).filter((entry) => !tokens.has(entry?.name));
  return [...own, ...shared];
}

module.exports = { resolveAllowanceVariables, namesDirectory, runVariables };
