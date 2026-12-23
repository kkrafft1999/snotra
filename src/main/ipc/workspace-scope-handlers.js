'use strict';

/**
 * *Only here* and *Off here* for a workspace's tools, MCP servers and skills
 * (#1581), the workspace's own values on top of the base kit (#1582), and the
 * sign it is recognised by (#1679). The request is checked and the root
 * validated in the service; this only wires the channel.
 *
 * @param {object} deps
 * @param {import('./trusted-sender').GuardedIpcMain} deps.ipcMain
 * @param {{ setScope: (request: unknown) => Promise<unknown>, setSetting: (request: unknown) => Promise<unknown>,
 *   listSigns: () => Promise<unknown>, setSign: (request: unknown) => Promise<unknown> }} deps.workspaceScopes
 * @param {Record<string, string>} deps.REQ
 */
function registerWorkspaceScopeHandlers({ ipcMain, workspaceScopes, REQ }) {
  ipcMain.handle(REQ.SETTINGS_SET_WORKSPACE_SCOPE, async (_event, request) => workspaceScopes.setScope(request));
  // A workspace's own knowledge switches, interpreter and default model (#1582).
  ipcMain.handle(REQ.SETTINGS_SET_WORKSPACE_SETTING, async (_event, request) => workspaceScopes.setSetting(request));
  // The sign each workspace is recognised by (#1679).
  ipcMain.handle(REQ.SETTINGS_GET_WORKSPACE_SIGNS, async () => workspaceScopes.listSigns());
  ipcMain.handle(REQ.SETTINGS_SET_WORKSPACE_SIGN, async (_event, request) => workspaceScopes.setSign(request));
}

module.exports = { registerWorkspaceScopeHandlers };
