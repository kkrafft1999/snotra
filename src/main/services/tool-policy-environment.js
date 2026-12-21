'use strict';

/**
 * The environment variables of the tool policy (#1560): a list for every
 * workspace (`environment`) and one per workspace (`workspaceEnvironment`),
 * in the signed policy file next to the program allowances.
 *
 * Kept apart from `tool-policy-store.js` and handed its `update`, `read` and
 * receipt check, so the rules are the store's: a variable that is new, or
 * has another value, is not narrowing — it needs `safeStorage` (the
 * signature) and a receipt from the user-confirmation port for exactly that
 * name, value and scope (#980), as a new variable on an allowance does
 * (#1554). Taking one away needs none.
 */

const { createMessage } = require('../../shared/contracts/message');
const {
  CONFIRMATION_ACTIONS,
  environmentVariableSubject,
} = require('../../application/permissions/user-confirmation');
const {
  ENVIRONMENT_LIMITS,
  normalizeEnvironmentVariable,
  combineEnvironment,
} = require('../../shared/contracts/workspace-environment');

/**
 * @typedef {import('../../application/permissions/tool-policy-rules').PolicyPayload} PolicyPayload
 * @typedef {import('../../shared/contracts/workspace-environment').EnvironmentVariable} EnvironmentVariable
 */

/**
 * @param {object} deps
 * @param {(updater: (draft: PolicyPayload, context: { encryptionAvailable: boolean }) => any) => Promise<any>} deps.update
 * @param {() => Promise<{ environment?: EnvironmentVariable[], workspaceEnvironment?: Record<string, EnvironmentVariable[]> }>} deps.read
 * @param {(confirmation: unknown, action: string, subject?: string) => boolean} deps.confirmedBy
 */
function createPolicyEnvironment({ update, read, confirmedBy }) {
  /**
   * @param {PolicyPayload} draft
   * @param {string|null} root
   * @returns {EnvironmentVariable[]}
   */
  function listOf(draft, root) {
    return root ? draft.workspaceEnvironment[root] || [] : draft.environment;
  }

  /**
   * @param {PolicyPayload} draft
   * @param {string|null} root
   * @param {EnvironmentVariable[]} list
   */
  function setList(draft, root, list) {
    if (!root) draft.environment = list;
    else if (list.length > 0) draft.workspaceEnvironment[root] = list;
    else delete draft.workspaceEnvironment[root];
  }

  /**
   * Sets a variable for one workspace (`root`) or every workspace (null).
   * `previousName` is the name the dialog was opened for: a renamed variable
   * replaces it.
   *
   * @param {unknown} raw  `{ name, value }`
   * @param {{ root?: string|null, previousName?: string|null, confirmation?: unknown }} [options]
   */
  async function setEnvironmentVariable(raw, { root = null, previousName = null, confirmation = null } = {}) {
    return update((draft, { encryptionAvailable }) => {
      const entry = normalizeEnvironmentVariable(raw);
      if (!entry) return { error: createMessage('permissions.environment.error.invalid') };
      if (root !== null && (typeof root !== 'string' || !root)) return { error: createMessage('permissions.error.noWorkspace') };
      const list = listOf(draft, root);
      const before = typeof previousName === 'string' && previousName ? previousName : entry.name;
      const same = list.find((other) => other.name === entry.name);
      if (same && same.value === entry.value && before === entry.name) return { unchanged: true };
      if (!encryptionAvailable) return { error: createMessage('permissions.environment.error.needsEncryption') };
      if (!confirmedBy(confirmation, CONFIRMATION_ACTIONS.ENVIRONMENT_VARIABLE, environmentVariableSubject(entry.name, entry.value, root))) {
        return { error: createMessage('permissions.error.notConfirmed') };
      }
      const kept = list.filter((other) => other.name !== entry.name && other.name !== before);
      if (kept.length >= ENVIRONMENT_LIMITS.MAX_VARIABLES) {
        return { error: createMessage('permissions.environment.error.tooMany', { max: ENVIRONMENT_LIMITS.MAX_VARIABLES }) };
      }
      setList(draft, root, [...kept, entry]);
      return null;
    });
  }

  /**
   * Takes a variable away — a tightening, never refused. `root` null: every workspace.
   *
   * @param {unknown} name
   * @param {{ root?: string|null }} [options]
   */
  async function removeEnvironmentVariable(name, { root = null } = {}) {
    return update((draft) => {
      if (typeof name !== 'string' || !name) return { error: createMessage('permissions.environment.error.invalid') };
      const scope = typeof root === 'string' && root ? root : null;
      const list = listOf(draft, scope);
      if (!list.some((entry) => entry.name === name)) return { unchanged: true };
      setList(draft, scope, list.filter((entry) => entry.name !== name));
      return null;
    });
  }

  /**
   * What a run in `root` gets: the workspace's own variables over those for
   * every workspace, each with its scope. A store that cannot be read gives
   * the fail-safe payload's, which has none.
   *
   * @param {string|null} [root]
   */
  async function readEnvironment(root = null) {
    const state = await read();
    const own = typeof root === 'string' && root ? state.workspaceEnvironment?.[root] || [] : [];
    return combineEnvironment(state.environment || [], own);
  }

  return { setEnvironmentVariable, removeEnvironmentVariable, readEnvironment };
}

module.exports = { createPolicyEnvironment };
