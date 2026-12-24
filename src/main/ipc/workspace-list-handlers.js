'use strict';

/**
 * The list of workspaces (#1680): which folders are listed is main's word,
 * the renderer sends nothing. What a workspace's last chats had no use for
 * (#1686) is asked for by root, and main checks that it knows it.
 *
 * @param {object} deps
 * @param {import('./trusted-sender').GuardedIpcMain} deps.ipcMain
 * @param {{ list: () => Promise<unknown>, details: () => Promise<unknown>, openKit: () => Promise<unknown>, unused: (root: unknown) => Promise<unknown>,
 *   settleUnused: (request: any) => Promise<unknown> }} deps.workspaceList
 * @param {Record<string, string>} deps.REQ
 */
function registerWorkspaceListHandlers({ ipcMain, workspaceList, REQ }) {
  ipcMain.handle(REQ.WORKSPACES_LIST, async () => workspaceList.list());
  ipcMain.handle(REQ.WORKSPACES_DETAILS, async () => workspaceList.details());
  ipcMain.handle(REQ.WORKSPACES_OPEN_KIT, async () => workspaceList.openKit());
  ipcMain.handle(REQ.WORKSPACES_UNUSED, async (_event, root) => workspaceList.unused(root));
  ipcMain.handle(REQ.WORKSPACES_SETTLE_UNUSED, async (_event, request) => workspaceList.settleUnused(request));
}

module.exports = { registerWorkspaceListHandlers };
