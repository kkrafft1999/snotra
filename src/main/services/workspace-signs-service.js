'use strict';

/**
 * The signs of the workspaces (#1679): read by whatever shows a workspace,
 * and changed by hand on the workspace page. The rule is in
 * `shared/contracts/workspace-signs.js`; here is who gets one, and when.
 *
 *  1. **Seen is what the switcher lists**, the open folder included. Such a
 *     workspace has a sign after the next read, a folder that is missing at
 *     the moment too: that is how one from before this version gets its own.
 *  2. **Reading writes only when somebody is new**, and a write that fails
 *     takes nothing from the view: the rule gives the same signs again.
 *  3. **Changing by hand** takes a known folder and a free pair. The renderer
 *     does not offer a pair somebody has; checked is it here.
 */

const { createMessage } = require('../../shared/contracts/message');
const { createSettingsError, createSettingsOk } = require('../../shared/contracts/settings');
const {
  assignWorkspaceSigns,
  normalizeWorkspaceSignRequest,
  normalizeWorkspaceSigns,
  workspaceWithSign,
} = require('../../shared/contracts/workspace-signs');

/**
 * @typedef {import('../../shared/contracts/workspace-signs').WorkspaceSigns} WorkspaceSigns
 */

/**
 * @param {object} deps
 * @param {import('../ports/ui-prefs-store-port').UiPrefsStorePort} deps.uiPrefsStore
 * @param {Pick<typeof import('path'), 'resolve'|'basename'>} deps.path
 * @param {() => string|null} deps.getActiveWorkspaceRoot
 * @param {() => Promise<Array<{ path: string }>>} deps.listFolders  the switcher's entries, missing ones included
 * @param {(root: string) => Promise<boolean>} deps.isKnownWorkspaceRoot  a folder opened before
 * @param {Pick<Console, 'warn'>} [deps.log]
 */
function createWorkspaceSignsService({ uiPrefsStore, path, getActiveWorkspaceRoot, listFolders, isKnownWorkspaceRoot, log = console }) {
  /** @returns {string|null} */
  function activeRoot() {
    const active = getActiveWorkspaceRoot();
    return typeof active === 'string' && active ? path.resolve(active) : null;
  }

  /** The workspaces shown together, the open one first. */
  async function seenRoots() {
    const active = activeRoot();
    /** @type {Array<{ path: string }>} */
    let folders = [];
    try {
      folders = await listFolders();
    } catch {
      // Without the list the open folder still gets its sign.
      folders = [];
    }
    return [...new Set([
      ...(active ? [active] : []),
      ...folders.filter((entry) => typeof entry?.path === 'string' && entry.path).map((entry) => path.resolve(entry.path)),
    ])];
  }

  /** @param {string} root */
  const nameOf = (root) => path.basename(root) || root;

  /**
   * Every sign given, by workspace root.
   *
   * @returns {Promise<{ ok: true, signs: WorkspaceSigns }>}
   */
  async function list() {
    const roots = await seenRoots();
    const { signs, changed } = assignWorkspaceSigns((await uiPrefsStore.readUIPrefs()).workspaceSigns, roots, nameOf);
    if (!changed) return { ...createSettingsOk(), signs };
    try {
      const stored = await uiPrefsStore.updateUIPrefs((prefs) => ({
        ...prefs,
        workspaceSigns: assignWorkspaceSigns(prefs.workspaceSigns, roots, nameOf).signs,
      }));
      return { ...createSettingsOk(), signs: normalizeWorkspaceSigns(stored.workspaceSigns) || {} };
    } catch (error) {
      log.warn?.(`[workspace signs] could not be stored: ${/** @type {any} */ (error)?.message ?? error}`);
      return { ...createSettingsOk(), signs };
    }
  }

  /**
   * @param {unknown} raw  straight from the renderer: `{ root, object, shape }`
   */
  async function setSign(raw) {
    const request = normalizeWorkspaceSignRequest(raw);
    if (!request) return createSettingsError(createMessage('settings.error.workspaceSign.invalid'));
    const root = path.resolve(request.root);
    const known = activeRoot() === root || await isKnownWorkspaceRoot(root).catch(() => {
      // The folder list cannot be read: nothing is stored under an unchecked root.
      return false;
    });
    if (!known) return createSettingsError(createMessage('settings.error.workspaceScope.unknownRoot'));
    let taken = false;
    let stored;
    try {
      stored = await uiPrefsStore.updateUIPrefs((prefs) => {
        const holder = workspaceWithSign(prefs.workspaceSigns, request.sign);
        if (holder !== null && holder !== root) {
          taken = true;
          return prefs;
        }
        return { ...prefs, workspaceSigns: { ...(prefs.workspaceSigns || {}), [root]: request.sign } };
      });
    } catch {
      // The store kept the file as it was; nothing half-written stays.
      return createSettingsError(createMessage('settings.error.workspaceScope.saveFailed'));
    }
    if (taken) return createSettingsError(createMessage('settings.error.workspaceSign.taken'));
    return { ...createSettingsOk(), root, signs: normalizeWorkspaceSigns(stored.workspaceSigns) || {} };
  }

  return { list, setSign };
}

module.exports = { createWorkspaceSignsService };
