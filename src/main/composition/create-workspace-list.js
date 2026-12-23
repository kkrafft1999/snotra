'use strict';

const { createWorkspaceListService } = require('../services/workspace-list-service');
const { createWorkspaceOwnService } = require('../services/workspace-own-service');
const { createSkillsService } = require('../services/skills-service');
const { createMemoryAdapter } = require('../adapters/memory-adapter');
const { createProjectInstructionsAdapter } = require('../adapters/project-instructions-adapter');
const { createRulesAdapter } = require('../adapters/rules-adapter');

/**
 * The list of workspaces (#1680), wired. Kept out of `create-core.js`, which
 * wires and decides nothing (#1005).
 *
 * The readers for skills, rules, `AGENTS.md` and memory are instances of
 * their own **without a home folder**: they find what lies in a workspace
 * and nothing of what applies everywhere.
 *
 * @param {object} deps
 * @param {typeof import('fs/promises')} deps.fs
 * @param {typeof import('path')} deps.path
 * @param {Parameters<typeof createWorkspaceListService>[0]['chatHistoryStore']} deps.chatHistoryStore
 * @param {Parameters<typeof createWorkspaceListService>[0]['chatHistory']} deps.chatHistory
 * @param {Parameters<typeof createWorkspaceListService>[0]['workspaceFolderStore']} deps.workspaceFolderStore
 * @param {{ getActiveWorkspaceRoot: () => string|null }} deps.workspaceState
 * @param {{ runningChatIds: () => Set<string|null> }} deps.chatEngine
 * @param {{ listPending: () => Array<{ chatId?: unknown }> }} deps.approvals
 * @param {Parameters<typeof createWorkspaceOwnService>[0]['uiPrefsStore']} deps.uiPrefsStore
 * @param {Parameters<typeof createWorkspaceOwnService>[0]['toolPolicyStore']} deps.toolPolicyStore
 * @param {Parameters<typeof createWorkspaceOwnService>[0]['llmConfigStore']} deps.llmConfigStore
 */
function createWorkspaceList({
  fs, path, chatHistoryStore, chatHistory, workspaceFolderStore, workspaceState, chatEngine, approvals,
  uiPrefsStore, toolPolicyStore, llmConfigStore,
}) {
  return createWorkspaceListService({
    chatHistoryStore,
    chatHistory,
    workspaceFolderStore,
    getActiveWorkspaceRoot: workspaceState.getActiveWorkspaceRoot,
    runningChatIds: () => chatEngine.runningChatIds(),
    listPendingApprovals: () => approvals.listPending(),
    path,
    own: createWorkspaceOwnService({
      uiPrefsStore,
      toolPolicyStore,
      llmConfigStore,
      memory: createMemoryAdapter({ fs, path }),
      rules: createRulesAdapter({ fs, path }),
      projectInstructions: createProjectInstructionsAdapter({ fs, path }),
      skills: createSkillsService({ fs, path }),
      path,
    }),
  });
}

module.exports = { createWorkspaceList };
