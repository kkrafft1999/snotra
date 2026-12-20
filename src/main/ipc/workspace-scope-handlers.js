'use strict';

/**
 * *Only here* and *Off here* for a workspace's tools, MCP servers and skills
 * (#1581). The request is checked and the root validated in the service;
 * this only wires the channel.
 *
 * @param {object} deps
 * @param {import('./trusted-sender').GuardedIpcMain} deps.ipcMain
 * @param {{ setScope: (request: unknown) => Promise<unknown> }} deps.workspaceScopes
 * @param {Record<string, string>} deps.REQ
 */
function registerWorkspaceScopeHandlers({ ipcMain, workspaceScopes, REQ }) {
  ipcMain.handle(REQ.SETTINGS_SET_WORKSPACE_SCOPE, async (_event, request) => workspaceScopes.setScope(request));
}

module.exports = { registerWorkspaceScopeHandlers };
