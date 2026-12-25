'use strict';

/**
 * How far a folder or file kept outside the workspace reaches (#1691): read
 * only, or read and write. The list in the preview has a switch for it, so an
 * entry changes its access without being taken away and picked again.
 *
 * The renderer names a path, but never opens one: only an entry already kept in
 * that very scope is changed. To writing it is a loosening — held to the lines
 * of a writable folder and confirmed natively; back to reading takes something
 * away and asks nothing.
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
 * @param {Pick<ReturnType<typeof import('./tool-policy-store').createToolPolicyStore>, 'read'|'addReadFolders'|'lowerReadFolder'>} deps.toolPolicyStore
 * @param {(scope: unknown, root: unknown) => Promise<{ root: string|null }|null>} deps.scopeFor  checked in main
 * @param {(folder: KeptFolder) => Promise<boolean>} deps.folderAllowed
 * @param {(action: string, subject: string, prompt: any) => Promise<object|null>} deps.confirmLoosening
 * @param {() => Promise<boolean>} deps.canStoreLoosening
 * @param {(notify: () => void) => void} deps.afterPolicyChange
 * @param {() => unknown} deps.getLocale
 * @param {(path: string) => Promise<boolean>} [deps.isFile]
 */
function createKeptFolderAccess({
  toolPolicyStore, scopeFor, folderAllowed, confirmLoosening, canStoreLoosening, afterPolicyChange, getLocale,
  isFile = async () => false,
}) {
  /**
   * The entries as a list shows them: a single file is called one even where it
   * was kept without the mark, and `writeLocked` says that writing would be refused.
   *
   * @param {KeptFolder[]|undefined} folders
   * @returns {Promise<Array<KeptFolder & { writeLocked?: true }>>}
   */
  async function describe(folders) {
    return Promise.all((folders || []).map(async (folder) => {
      /** @type {KeptFolder & { writeLocked?: true }} */
      const shown = { ...folder };
      if (folder.file !== true && await isFile(folder.path)) shown.file = true;
      if (!(await folderAllowed({ path: folder.path, write: true }))) shown.writeLocked = true;
      return shown;
    }));
  }

  /**
   * @param {() => void} notify
   * @param {any} raw  `{ scope, root, path, write }`, straight from the renderer
   */
  async function setAccess(notify, raw) {
    const target = await scopeFor(raw?.scope, raw?.root);
    if (!target) return createSettingsError(createMessage('permissions.error.noWorkspace'));
    const { root } = target;
    const state = await toolPolicyStore.read();
    const kept = root ? state.workspaceReadFolders?.[root] || [] : state.globalReadFolders || [];
    const entry = kept.find((/** @type {KeptFolder} */ folder) => folder.path === raw?.path);
    if (!entry || typeof raw?.write !== 'boolean') return createSettingsError(createMessage('permissions.readFolders.error.invalid'));
    if ((entry.write === true) === raw.write) return createSettingsOk();
    if (!raw.write) {
      const lowered = await toolPolicyStore.lowerReadFolder(entry.path, { root });
      if (!lowered.ok) return createSettingsError(lowered.error);
      // Cards and session grants built on it are void now.
      afterPolicyChange(notify);
      return createSettingsOk();
    }
    /** @type {KeptFolder} */
    const raised = { ...entry, write: true };
    if (!(await folderAllowed(raised))) {
      return createSettingsError(createMessage('permissions.writeFolders.error.notAllowed', { path: entry.path }));
    }
    if (!(await canStoreLoosening())) return createSettingsError(createMessage('permissions.readFolders.error.needsEncryption'));
    const confirmation = await confirmLoosening(
      CONFIRMATION_ACTIONS.READ_FOLDERS,
      readFoldersSubject([entry.path], root, 'write'),
      readFoldersDialog([entry.path], root, createTranslator(getLocale()), 'write'),
    );
    if (!confirmation) return createSettingsError(createMessage('permissions.readFolders.error.notChanged'), 'cancelled');
    const result = await toolPolicyStore.addReadFolders([raised], { root, confirmation });
    if (!result.ok) return createSettingsError(result.error);
    notify();
    return createSettingsOk();
  }

  return { describe, setAccess };
}

module.exports = { createKeptFolderAccess };
