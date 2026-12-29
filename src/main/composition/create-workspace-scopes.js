'use strict';

const { createWorkspaceScopeService } = require('../services/workspace-scope-service');
const { createMcpWorkspaceLifecycle } = require('../services/mcp-workspace-lifecycle');
const { createWorkspaceSettingsService } = require('../services/workspace-settings-service');
const { createWorkspaceSignsService } = require('../services/workspace-signs-service');
const { resolveWorkspaceInterpreter, workspaceSettingsFor } = require('../../shared/contracts/workspace-settings');

/**
 * Tools, MCP servers and skills per workspace (#1581), wired: the service
 * behind `settings:setWorkspaceScope`, and what a workspace switch does to
 * the MCP connections. Next to it the workspace's own values (#1582) behind
 * `settings:setWorkspaceSetting`: knowledge switches, interpreter, default
 * model, search provider; and the sign it is recognised by (#1679). Kept out of
 * `create-core.js`, which wires and decides nothing (#1005).
 *
 * @param {object} deps
 * @param {import('../ports/ui-prefs-store-port').UiPrefsStorePort} deps.uiPrefsStore
 * @param {import('../../application/ports/user-confirmation-port').UserConfirmationPort} deps.confirmations
 * @param {Pick<typeof import('path'), 'resolve'|'basename'>} deps.path
 * @param {{ getActiveWorkspaceRoot: () => string|null }} deps.workspaceState
 * @param {{ isKnownFolder: (root: unknown) => Promise<boolean> }} deps.workspaceActivation
 * @param {Pick<import('../ports/workspace-folder-store-port').WorkspaceFolderStorePort, 'getFolderHistoryEntries'>} deps.workspaceFolderStore
 * @param {{ refresh: () => Promise<unknown> }} deps.shellSettings
 * @param {{ refresh: () => Promise<unknown> }} deps.pythonSettings
 * @param {{ needsDetectionFor: (wanted: string) => boolean }} deps.pythonInterpreter  the runner, which knows what it detected for
 * @param {{ pruneConnections: (roots: Iterable<string|null>) => Promise<unknown> }} deps.mcpService
 * @param {{ runningWorkspaceRoots: () => Set<string|null> }} deps.chatEngine
 * @param {() => void} deps.onChanged
 * @param {{ getDefinition: (name: string) => { essential?: boolean } | null }} deps.toolRegistry
 * @param {{ isPresetUsable: (presetId: string) => Promise<boolean> }} deps.llmPresets
 * @param {{ getState: () => Promise<{ provider: string, keys: Record<string, boolean> }> }|null} [deps.webSearchSettings]
 * @param {{ readLLMConfig: () => Promise<{ defaultPresetId?: string|null, activePresetId?: string|null }> }} deps.llmConfigStore
 */
function createWorkspaceScopes({
  uiPrefsStore, confirmations, path, workspaceState, workspaceActivation, workspaceFolderStore,
  shellSettings, pythonSettings, pythonInterpreter, mcpService, chatEngine, onChanged, toolRegistry, llmPresets, llmConfigStore,
  webSearchSettings = null,
}) {
  const mcpLifecycle = createMcpWorkspaceLifecycle({
    mcpService,
    runningWorkspaceRoots: () => chatEngine.runningWorkspaceRoots(),
  });
  const service = createWorkspaceScopeService({
    uiPrefsStore,
    confirmations,
    path,
    getActiveWorkspaceRoot: workspaceState.getActiveWorkspaceRoot,
    isKnownWorkspaceRoot: (root) => workspaceActivation.isKnownFolder(root),
    executionSettings: { shell_execute: shellSettings, run_python: pythonSettings },
    pruneMcpConnections: () => mcpLifecycle.prune(workspaceState.getActiveWorkspaceRoot()),
    onChanged,
    isEssentialTool: (name) => toolRegistry.getDefinition(name)?.essential === true,
  });
  const settings = createWorkspaceSettingsService({
    uiPrefsStore,
    path,
    getActiveWorkspaceRoot: workspaceState.getActiveWorkspaceRoot,
    isKnownWorkspaceRoot: (root) => workspaceActivation.isKnownFolder(root),
    isPresetUsable: (presetId) => llmPresets.isPresetUsable(presetId),
    // The model a new chat gets today (#211): the last explicit choice.
    readDefaultPresetId: async () => {
      const config = await llmConfigStore.readLLMConfig();
      return config.defaultPresetId || config.activePresetId || null;
    },
    pythonSettings,
    readWebSearchState: async () => (webSearchSettings ? webSearchSettings.getState() : null),
    onChanged,
  });
  const signs = createWorkspaceSignsService({
    uiPrefsStore,
    path,
    getActiveWorkspaceRoot: workspaceState.getActiveWorkspaceRoot,
    listFolders: () => workspaceFolderStore.getFolderHistoryEntries(),
    isKnownWorkspaceRoot: (root) => workspaceActivation.isKnownFolder(root),
  });
  /**
   * `run_python` offers the interpreter of the folder just opened (#1582):
   * detected again when it differs from the one the runner last looked for —
   * whoever asked, a switch or a settings save — not on every switch.
   *
   * @param {string|null} root
   */
  async function refreshInterpreterFor(root) {
    try {
      const resolved = typeof root === 'string' && root ? path.resolve(root) : null;
      const wanted = resolveWorkspaceInterpreter(path, await uiPrefsStore.readUIPrefs(), resolved).path;
      if (!pythonInterpreter.needsDetectionFor(wanted)) return;
      await pythonSettings.refresh();
    } catch {
      // The next detection — a settings save, the next switch — reads it again.
    }
  }

  return {
    setScope: service.setScope,
    setSetting: settings.setSetting,
    listSigns: signs.list,
    setSign: signs.setSign,
    /** @param {string|null} root */
    describeSettings: (root) => settings.describe(root),
    /** The open folder's own default model for a new chat (#1582); usability is checked by the caller. */
    workspaceDefaultPresetId: async () => {
      const root = workspaceState.getActiveWorkspaceRoot();
      const resolved = typeof root === 'string' && root ? path.resolve(root) : null;
      return workspaceSettingsFor((await uiPrefsStore.readUIPrefs()).workspaceScopes, resolved).defaultPresetId || null;
    },
    /** @param {string|null} root  the folder just opened */
    workspaceChanged: (root) => {
      void mcpLifecycle.prune(root);
      void refreshInterpreterFor(root);
    },
  };
}

module.exports = { createWorkspaceScopes };
