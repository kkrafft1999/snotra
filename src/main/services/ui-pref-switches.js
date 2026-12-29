'use strict';

const { WORKSPACE_KNOWLEDGE_KEYS, effectiveKnowledgeSwitch } = require('../../shared/contracts/workspace-settings');

/**
 * A preference that is on until the user switches it off — self-memory
 * (#166), the notification for a waiting card (#792) and the update check at
 * start-up (#987). Each is read when it is needed rather than remembered, so
 * the switch takes effect without a restart.
 *
 * @param {{ readUIPrefs: () => Promise<Record<string, unknown>> }} uiPrefsStore
 * @param {string} key
 * @returns {() => Promise<boolean>}
 */
function defaultOnSwitch(uiPrefsStore, key) {
  return async () => (await uiPrefsStore.readUIPrefs())?.[key] !== false;
}

/**
 * A knowledge switch as it applies in a workspace: its own value, else the
 * base kit's, which is on until switched off.
 *
 * @param {{ uiPrefsStore: { readUIPrefs: () => Promise<Record<string, unknown>> }, path: Pick<typeof import('path'), 'resolve'> }} deps
 * @param {string} key  a WORKSPACE_KNOWLEDGE_KEYS value
 * @returns {(workspaceRoot?: string|null) => Promise<boolean>}
 */
function workspaceKnowledgeSwitch({ uiPrefsStore, path }, key) {
  return async (workspaceRoot) => effectiveKnowledgeSwitch(
    await uiPrefsStore.readUIPrefs(), workspaceRoot ? path.resolve(workspaceRoot) : null, key,
  );
}

/**
 * What a workspace says about remembering (#1696): unasked at all, and into
 * the global memory.
 *
 * @param {Parameters<typeof workspaceKnowledgeSwitch>[0]} deps
 */
const createMemorySwitches = (deps) => ({
  isSelfMemoryAllowed: workspaceKnowledgeSwitch(deps, WORKSPACE_KNOWLEDGE_KEYS.SELF_MEMORY),
  isGlobalMemoryUsed: workspaceKnowledgeSwitch(deps, WORKSPACE_KNOWLEDGE_KEYS.GLOBAL_MEMORY),
});

module.exports = { defaultOnSwitch, createMemorySwitches };
