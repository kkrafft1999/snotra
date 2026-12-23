'use strict';

/**
 * The list of workspaces (#1680). Neither channel takes anything from the
 * renderer: which folders are listed is main's word.
 *
 * @param {object} deps
 * @param {import('./trusted-sender').GuardedIpcMain} deps.ipcMain
 * @param {{ list: () => Promise<unknown>, details: () => Promise<unknown> }} deps.workspaceList
 * @param {Record<string, string>} deps.REQ
 */
function registerWorkspaceListHandlers({ ipcMain, workspaceList, REQ }) {
  ipcMain.handle(REQ.WORKSPACES_LIST, async () => workspaceList.list());
  ipcMain.handle(REQ.WORKSPACES_DETAILS, async () => workspaceList.details());
}

module.exports = { registerWorkspaceListHandlers };
