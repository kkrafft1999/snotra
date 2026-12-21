'use strict';

const { createSetupListFiles } = require('../services/workspace-setup-list-files');

/**
 * What a workspace's setup list (#1584) is read and held against, wired for
 * the tool permission service: the file, the workspace's tools, MCP servers
 * and skills as its page shows them, the switch that turns one on there, and
 * the names of the built-in tools. Kept out of `create-core.js`, which wires
 * and decides nothing (#1005).
 *
 * @param {object} deps
 * @param {typeof import('fs/promises')} deps.fs
 * @param {typeof import('path')} deps.path
 * @param {typeof import('crypto')} deps.crypto
 * @param {{ describe: (input: { workspaceRoot: string }) => Promise<unknown> }} deps.chatConfiguration
 * @param {{ setScope: (request: unknown) => Promise<unknown> }} deps.workspaceScopes
 * @param {{ describeOffers: (options: object) => Array<{ name: string }> }} deps.toolRegistry
 */
function createSetupListSources({ fs, path, crypto, chatConfiguration, workspaceScopes, toolRegistry }) {
  return {
    files: createSetupListFiles({ fs, path, crypto }),
    /** @param {string} root */
    describeConfiguration: (root) => chatConfiguration.describe({ workspaceRoot: root }),
    /** @param {unknown} request */
    setWorkspaceScope: (request) => workspaceScopes.setScope(request),
    knownToolNames: () => toolRegistry.describeOffers({}).map((tool) => tool.name),
    fs,
    path,
  };
}

module.exports = { createSetupListSources };
