'use strict';

const { createWorkspaceScopeService } = require('../services/workspace-scope-service');
const { createMcpWorkspaceLifecycle } = require('../services/mcp-workspace-lifecycle');

/**
 * Tools, MCP servers and skills per workspace (#1581), wired: the service
 * behind `settings:setWorkspaceScope`, and what a workspace switch does to
 * the MCP connections. Kept out of `create-core.js`, which wires and decides
 * nothing (#1005).
 *
 * @param {object} deps
 * @param {import('../ports/ui-prefs-store-port').UiPrefsStorePort} deps.uiPrefsStore
 * @param {import('../../application/ports/user-confirmation-port').UserConfirmationPort} deps.confirmations
 * @param {{ resolve: (p: string) => string }} deps.path
 * @param {{ getActiveWorkspaceRoot: () => string|null }} deps.workspaceState
 * @param {{ isKnownFolder: (root: unknown) => Promise<boolean> }} deps.workspaceActivation
 * @param {{ refresh: () => Promise<unknown> }} deps.shellSettings
 * @param {{ refresh: () => Promise<unknown> }} deps.pythonSettings
 * @param {{ pruneConnections: (roots: Iterable<string|null>) => Promise<unknown> }} deps.mcpService
 * @param {{ runningWorkspaceRoots: () => Set<string|null> }} deps.chatEngine
 * @param {() => void} deps.onChanged
 * @param {{ getDefinition: (name: string) => { essential?: boolean } | null }} deps.toolRegistry
 */
function createWorkspaceScopes({
  uiPrefsStore, confirmations, path, workspaceState, workspaceActivation,
  shellSettings, pythonSettings, mcpService, chatEngine, onChanged, toolRegistry,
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
  return {
    setScope: service.setScope,
    /** @param {string|null} root  the folder just opened */
    workspaceChanged: (root) => { void mcpLifecycle.prune(root); },
  };
}

module.exports = { createWorkspaceScopes };
