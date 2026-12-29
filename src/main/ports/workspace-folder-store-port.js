/**
 * Zuletzt geöffnete Projektordner.
 *
 * @typedef {Object} WorkspaceFolderStorePort
 * @property {() => Promise<string|null>} getValidatedLastFolder
 * @property {(folderPath: string) => Promise<void>} persistLastFolder
 * @property {() => Promise<string[]>} getValidatedFolderHistory  the folders that are there
 * @property {() => Promise<Array<{ path: string, missing: boolean, openedAt?: string }>>} getFolderHistoryEntries
 *   every entry, a folder that has gone marked as missing (#1579)
 * @property {(folderPath: string) => Promise<boolean>} removeFolderFromHistory
 */

module.exports = {};
