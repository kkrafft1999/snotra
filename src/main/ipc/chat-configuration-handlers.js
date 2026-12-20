'use strict';

/**
 * Which skills and tools the open chat has (#773), for the indicator at the
 * composer. Display only — the renderer names the skills its chat invoked
 * with "/name", and those count only where the catalogue has them; what the
 * chat switched on a card (#774) main knows itself.
 *
 * @param {object} deps
 * @param {import('./trusted-sender').GuardedIpcMain} deps.ipcMain
 * @param {Pick<ReturnType<typeof import('../../application/chat/chat-configuration-service').createChatConfigurationService>, 'describe'>} deps.chatConfiguration
 * @param {() => string|null} [deps.getActiveWorkspaceRoot]
 * @param {() => Promise<unknown>} [deps.getChatOverrides]  what the open chat switched on a card
 * @param {(root: string|null) => Promise<unknown>} [deps.describeWorkspaceSettings]  the workspace's four values (#1582)
 * @param {Record<string, string>} deps.REQ
 */
function registerChatConfigurationHandlers({
  ipcMain, chatConfiguration, getActiveWorkspaceRoot, getChatOverrides = async () => null, describeWorkspaceSettings = async () => null, REQ,
}) {
  ipcMain.handle(REQ.CHAT_GET_CONFIGURATION, async (_event, request) => {
    const invoked = Array.isArray(request?.invokedSkills) ? request.invokedSkills : [];
    /** @type {Awaited<ReturnType<typeof getChatOverrides>> | null} */
    let overrides = null;
    // The workspace page (#1579) describes the settings, not one chat: what
    // the chat on screen switched on a card stays out of it.
    const settingsOnly = request?.scope === 'workspace';
    try {
      overrides = settingsOnly ? null : await getChatOverrides();
    } catch {
      overrides = null;
    }
    const workspaceRoot = typeof getActiveWorkspaceRoot === 'function' ? getActiveWorkspaceRoot() : null;
    const config = await chatConfiguration.describe({
      workspaceRoot,
      chatSkillNames: invoked,
      // What this chat switched on a card (#774) comes from main, never from
      // the renderer.
      overrides,
    });
    if (!settingsOnly || !workspaceRoot) return config;
    // The workspace page also shows the four values a workspace sets for
    // itself (#1582): base kit, its own, and what applies.
    let workspaceSettings = null;
    try {
      workspaceSettings = await describeWorkspaceSettings(workspaceRoot);
    } catch {
      // The page shows the rest; the four values are drawn as unknown.
      workspaceSettings = null;
    }
    return { ...config, workspaceSettings };
  });
}

module.exports = { registerChatConfigurationHandlers };
