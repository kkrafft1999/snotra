'use strict';

/**
 * Folders kept open outside the workspace that were taken away while the app
 * runs, so that *Undo* can bring them back (#1686).
 *
 * The renderer never names a folder to be opened: that comes from the native
 * picker or from a card. So main remembers what it took away itself, and
 * *Undo* can ask for nothing else. It is a loosening like any other: held to
 * the same lines, confirmed natively, one dialog for reading and one for
 * changing. Gone when the app quits.
 */

const { CONFIRMATION_ACTIONS, readFoldersSubject } = require('../../application/permissions/user-confirmation');
const { createTranslator } = require('../../shared/i18n');
const { createMessage } = require('../../shared/contracts/message');
const { createSettingsError, createSettingsOk } = require('../../shared/contracts/settings');
const { readFoldersDialog } = require('./tool-permission-dialogs');

/**
 * @typedef {{ path: string, file?: true, write?: true }} KeptFolder
 *
 * @param {object} deps
 * @param {Pick<ReturnType<typeof import('./tool-policy-store').createToolPolicyStore>, 'read'|'addReadFolders'>} deps.toolPolicyStore
 * @param {(root: unknown) => Promise<string|null>} deps.resolveRoot  the workspace, checked in main
 * @param {(folder: KeptFolder) => Promise<boolean>} deps.folderAllowed
 * @param {(action: string, subject: string, prompt: any) => Promise<object|null>} deps.confirmLoosening
 * @param {() => Promise<boolean>} deps.canStoreLoosening
 * @param {() => unknown} deps.getLocale
 */
function createRemovedReadFolders({ toolPolicyStore, resolveRoot, folderAllowed, confirmLoosening, canStoreLoosening, getLocale }) {
  /** @type {Map<string, Map<string, KeptFolder>>} */
  const removed = new Map();

  /**
   * The entry about to be taken away; `keep` notes it once it is gone.
   *
   * @param {string|null} root
   * @param {string} folderPath
   * @returns {Promise<{ keep: () => void }>}
   */
  async function beforeRemoval(root, folderPath) {
    const entry = root ? ((await toolPolicyStore.read()).workspaceReadFolders?.[root] || []).find((folder) => folder.path === folderPath) : null;
    return {
      keep() {
        if (!root || !entry) return;
        const own = removed.get(root) || new Map();
        own.set(folderPath, entry);
        removed.set(root, own);
      },
    };
  }

  /**
   * @param {() => void} notify
   * @param {any} raw  `{ root, paths }`, straight from the renderer; a path not taken away in this
   *   run of the app is refused
   */
  async function restore(notify, raw) {
    const root = await resolveRoot(raw?.root);
    if (!root) return createSettingsError(createMessage('permissions.error.noWorkspace'));
    const own = removed.get(root);
    const asked = Array.isArray(raw?.paths) ? [...new Set(raw.paths)] : [];
    const folders = /** @type {KeptFolder[]} */ (asked.map((path) => own?.get(/** @type {string} */ (path))).filter(Boolean));
    if (folders.length === 0 || folders.length !== asked.length) {
      return createSettingsError(createMessage('permissions.readFolders.error.invalid'));
    }
    if (!(await canStoreLoosening())) return createSettingsError(createMessage('permissions.readFolders.error.needsEncryption'));
    /** @type {string[]} */
    const restored = [];
    for (const access of /** @type {const} */ (['read', 'write'])) {
      const group = folders.filter((folder) => (folder.write === true ? 'write' : 'read') === access);
      if (group.length === 0) continue;
      const paths = group.map((folder) => folder.path);
      for (const folder of group) {
        if (await folderAllowed(folder)) continue;
        return createSettingsError(createMessage(
          access === 'write' ? 'permissions.writeFolders.error.notAllowed' : 'permissions.readFolders.error.notAllowed',
          { path: folder.path },
        ));
      }
      const confirmation = await confirmLoosening(
        CONFIRMATION_ACTIONS.READ_FOLDERS,
        readFoldersSubject(paths, root, access),
        readFoldersDialog(paths, root, createTranslator(getLocale()), access),
      );
      if (!confirmation) {
        return { ...createSettingsError(createMessage('permissions.readFolders.error.notAdded'), 'cancelled'), restored };
      }
      const result = await toolPolicyStore.addReadFolders(group, { root, confirmation });
      if (!result.ok) return { ...createSettingsError(result.error), restored };
      for (const path of paths) own?.delete(path);
      restored.push(...paths);
      notify();
    }
    return { ...createSettingsOk(), restored };
  }

  return { beforeRemoval, restore };
}

module.exports = { createRemovedReadFolders };
