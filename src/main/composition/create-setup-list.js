'use strict';

const os = require('os');
const { createSetupListFiles } = require('../services/workspace-setup-list-files');
const { createSetupListWriter } = require('../services/workspace-setup-list-writer');

/**
 * What a workspace's setup list (#1584) is read and held against, wired for
 * the tool permission service: the file, the workspace's tools, MCP servers
 * and skills as its page shows them, the switch that turns one on there, and
 * the names of the built-in tools, and the writer behind *Also add to the
 * setup list*. Kept out of `create-core.js`, which wires
 * and decides nothing (#1005).
 *
 * @param {object} deps
 * @param {typeof import('fs/promises')} deps.fs
 * @param {typeof import('path')} deps.path
 * @param {typeof import('crypto')} deps.crypto
 * @param {{ describe: (input: { workspaceRoot: string }) => Promise<unknown> }} deps.chatConfiguration
 * @param {{ setScope: (request: unknown, options?: { confirmBackOn?: boolean, stillWanted?: () => boolean }) => Promise<unknown>, setSetting: (request: unknown) => Promise<unknown>,
 *   workspaceChanged: (root: string|null) => void }} deps.workspaceScopes
 * @param {{ describeOffers: (options: object) => Array<{ name: string }> }} deps.toolRegistry
 * @param {{ noteOwnWrite?: (write: { workspaceRoot: string, path: string, from: string|null, to: string }) => void }|null} [deps.knowledgeFiles]
 *   told of a write to the list, so the check after a command does not take it for the command's
 */
function createSetupListSources({ fs, path, crypto, chatConfiguration, workspaceScopes, toolRegistry, knowledgeFiles = null }) {
  return {
    files: createSetupListFiles({ fs, path, crypto }),
    /** @param {string} root */
    describeConfiguration: (root) => chatConfiguration.describe({ workspaceRoot: root }),
    /**
     * @param {unknown} request
     * @param {{ confirmBackOn?: boolean, stillWanted?: () => boolean }} [options]  *Switch on here* in the chat (#1684)
     */
    setWorkspaceScope: (request, options) => workspaceScopes.setScope(request, options),
    /** @param {unknown} request */
    setWorkspaceSetting: (request) => workspaceScopes.setSetting(request),
    /** @param {string} root  whose items and settings were written past the two above (#1585) */
    followWorkspaceItems: (root) => workspaceScopes.workspaceChanged(root),
    knownToolNames: () => toolRegistry.describeOffers({}).map((tool) => tool.name),
    writer: createSetupListWriter({
      fs,
      path,
      crypto,
      homeDir: os.homedir(),
      onWritten: (write) => knowledgeFiles?.noteOwnWrite?.(write),
    }),
    fs,
    path,
  };
}

/** Where drives are mounted: the parts of a path that name one. */
const MOUNT_POINTS = [/^(\/Volumes\/[^/]+)/, /^((?:\/run)?\/media\/[^/]+\/[^/]+)/, /^(\/mnt\/[^/]+)/];

/**
 * Whether the drive a folder was on is connected (#1585). A folder on an
 * unplugged drive or an unreachable share answers like one that is gone.
 *
 * @param {{ fs: Pick<typeof import('fs/promises'), 'stat'>, path: typeof import('path') }} deps
 * @returns {(root: string) => Promise<boolean>}
 */
function createVolumePresent({ fs, path }) {
  return async (root) => {
    const mount = MOUNT_POINTS.map((pattern) => pattern.exec(root)?.[1]).find(Boolean) || path.parse(root).root;
    // The folder itself on top of a drive's place: nothing tells the two apart.
    if (!mount) return true;
    try {
      await fs.stat(mount);
      return true;
    } catch {
      // Not there, or not to be reached.
      return false;
    }
  };
}

/**
 * What arriving in a workspace needs (#1585): what one found again under a
 * new path carries besides its grants — its preferences, its chats and its
 * entry in the switcher — and what the welcome of a new one looks at.
 *
 * @param {object} deps
 * @param {import('../ports/ui-prefs-store-port').UiPrefsStorePort} deps.uiPrefsStore
 * @param {Pick<import('../ports/chat-history-store-port').ChatHistoryStorePort, 'listSessions'|'sessionMatchesWorkspace'|'workspaceRootExists'>} deps.chatHistoryStore
 * @param {{ assignFolderToFolder: (from: unknown, to: unknown) => Promise<unknown> }} deps.chatHistory
 * @param {Pick<import('../ports/workspace-folder-store-port').WorkspaceFolderStorePort, 'getFolderHistoryEntries'|'removeFolderFromHistory'>} deps.workspaceFolderStore
 * @param {Pick<typeof import('fs/promises'), 'stat'>} deps.fs
 * @param {typeof import('path')} deps.path
 * @param {{ isNewlyOpened: (root: string) => boolean }} deps.workspaceActivation
 * @param {{ listWorkspacePaths: (root: string, options: { maxEntries: number }) => Promise<any> }} deps.fsService
 */
function createWorkspaceMoveSources({ uiPrefsStore, chatHistoryStore, chatHistory, workspaceFolderStore, workspaceActivation, fsService, fs, path }) {
  return {
    uiPrefsStore,
    chats: {
      /** @param {string} root */
      count: async (root) => (await chatHistoryStore.listSessions())
        .filter((session) => chatHistoryStore.sessionMatchesWorkspace(session, root)).length,
      /** @param {string} from @param {string} to */
      moveAll: async (from, to) => /** @type {{ count?: number }} */ (await chatHistory.assignFolderToFolder(from, to)),
    },
    folderHistory: {
      entries: () => workspaceFolderStore.getFolderHistoryEntries(),
      /** @param {string} folder */
      remove: (folder) => workspaceFolderStore.removeFolderFromHistory(folder),
    },
    /** @param {string} root */
    volumePresent: createVolumePresent({ fs, path }),
    /** @param {string} root */
    folderGone: async (root) => !(await chatHistoryStore.workspaceRootExists(root)),
    isNewlyOpened: workspaceActivation.isNewlyOpened,
    /**
     * @param {string} root
     * @param {{ maxEntries: number }} options
     */
    listPaths: (root, options) => fsService.listWorkspacePaths(root, options),
  };
}

module.exports = { createSetupListSources, createWorkspaceMoveSources, createVolumePresent };
