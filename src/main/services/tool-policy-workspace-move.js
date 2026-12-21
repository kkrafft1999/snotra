'use strict';

/**
 * A workspace's grants carried to the folder it was moved to (#1585,
 * concept `docs/concepts/workspace-concept.md` sections 3 and 9).
 *
 * Everything the signed policy keeps under a workspace's path — its rules,
 * the sandbox setting, the default mode, kept hosts, its own program
 * allowances, outside folders, environment variables and the record of its
 * setup list — moves in one signed write from the folder that is gone to the
 * folder that is open. What the open folder holds already stays and is
 * added to, the way two grants for one workspace add up; where both set a
 * value (the mode, a variable), the moved workspace's stands, since that is
 * the setup the user asked to carry over.
 *
 * Kept apart from `tool-policy-store.js` and handed its `update` and receipt
 * check, so the rules are the store's (#980): a move that brings anything
 * that loosens — a host, a program, a folder, the sandbox off, an allow
 * rule, a variable, *Auto* — needs `safeStorage` and a receipt for exactly
 * this pair of folders and exactly these grants, `moveWorkspaceSubject`. A workspace id can be copied
 * with its folder, so finding one under a new path is never enough: the
 * user confirms. Blocks and *Always ask* only tighten and need none.
 *
 * The limits are the store's as well: as many hosts, folders, programs and
 * variables as a workspace may keep. A move past them is refused whole —
 * nothing is half carried over.
 */

const { createMessage } = require('../../shared/contracts/message');
const { isPathInside } = require('../../shared/runtime/path-inside');
const {
  PERMISSION_RULE_EFFECTS,
  TOOL_PERMISSION_MODES,
} = require('../../shared/contracts/tool-permissions');
const { CONFIRMATION_ACTIONS, moveWorkspaceSubject } = require('../../application/permissions/user-confirmation');
const {
  MAX_WORKSPACE_HOSTS,
  MAX_WORKSPACE_READ_FOLDERS,
} = require('../../application/permissions/tool-policy-rules');
const {
  PROGRAM_ALLOWANCE_LIMITS,
  combineProgramAllowances,
  combinationTooLarge,
} = require('../../shared/contracts/program-allowances');
const { ENVIRONMENT_LIMITS } = require('../../shared/contracts/workspace-environment');

/**
 * @typedef {import('../../application/permissions/tool-policy-rules').PolicyPayload} PolicyPayload
 * @typedef {import('../../application/permissions/tool-policy-rules').ReadFolder} ReadFolder
 */

/**
 * What the policy holds for one workspace — what a move would carry, in as
 * much detail as the confirmation has to name.
 *
 * @typedef {Object} WorkspacePolicyHoldings
 * @property {string[]} hosts
 * @property {Array<{ path: string, domains: string[], writePaths: string[], readPaths: string[], trustd: boolean,
 *   credentials: Array<{ name: string }>, variables: Array<{ name: string, value: string }>,
 *   script?: { interpreter: string, sha256: string } }>} programs  a credential by its name only
 * @property {Array<{ path: string, write: boolean, file: boolean }>} folders
 * @property {boolean} sandboxOff
 * @property {string|null} mode         a mode of its own, or null for the default
 * @property {number} allowRules
 * @property {Array<{ tool: string|null, riskClass: string|null, pathPattern: string, command?: string, cwd?: string, networkDomains?: string[] }>} allowed
 *   what those rules allow
 * @property {number} denyRules
 * @property {Array<{ name: string, value: string }>} variables
 * @property {string|null} setupListId  the id of the setup list it reviewed
 */

/**
 * @param {PolicyPayload|Record<string, any>} payload  the store's payload or snapshot
 * @param {string} root
 * @returns {WorkspacePolicyHoldings}
 */
function workspaceHoldings(payload, root) {
  const rules = payload.workspaceRules?.[root] || [];
  const record = payload.setupLists?.[root] || null;
  return {
    hosts: [...(payload.workspaceHosts?.[root] || [])],
    programs: (payload.workspaceProgramAllowances?.[root] || []).map((/** @type {any} */ entry) => ({
      path: entry.path,
      domains: [...entry.domains],
      writePaths: [...entry.writePaths],
      readPaths: [...(entry.readPaths || [])],
      trustd: entry.trustd === true,
      credentials: (entry.credentials || []).map((/** @type {any} */ credential) => ({ name: credential.name })),
      variables: (entry.variables || []).map((/** @type {any} */ variable) => ({ name: variable.name, value: variable.value })),
      ...(entry.script ? { script: { interpreter: entry.script.interpreter, sha256: entry.script.sha256 } } : {}),
    })),
    folders: (payload.workspaceReadFolders?.[root] || []).map((/** @type {ReadFolder} */ entry) => ({
      path: entry.path,
      write: entry.write === true,
      file: entry.file === true,
    })),
    sandboxOff: (payload.unsandboxedWorkspaces || []).includes(root),
    mode: payload.workspaceModes?.[root] || null,
    allowRules: rules.filter((/** @type {any} */ rule) => rule.effect === PERMISSION_RULE_EFFECTS.ALLOW).length,
    allowed: rules.filter((/** @type {any} */ rule) => rule.effect === PERMISSION_RULE_EFFECTS.ALLOW).map((/** @type {any} */ rule) => ({
      tool: rule.tool,
      riskClass: rule.riskClass,
      pathPattern: rule.pathPattern,
      ...(rule.command ? { command: rule.command, cwd: rule.cwd || '', networkDomains: [...(rule.networkDomains || [])] } : {}),
    })),
    denyRules: rules.filter((/** @type {any} */ rule) => rule.effect === PERMISSION_RULE_EFFECTS.DENY).length,
    variables: (payload.workspaceEnvironment?.[root] || []).map((/** @type {any} */ entry) => ({ name: entry.name, value: entry.value })),
    setupListId: record ? record.id : null,
  };
}

/**
 * A path inside the folder that is gone, moved along into the open one; any
 * other path as it was.
 *
 * @param {typeof import('path')} path
 * @param {string} from
 * @param {string} to
 * @param {string} candidate
 */
function rebasePath(path, from, to, candidate) {
  if (typeof candidate !== 'string' || !isPathInside(path, from, candidate)) return candidate;
  const rel = path.relative(from, candidate);
  return rel ? path.join(to, rel) : to;
}

/**
 * The holdings as they will be at `to`: what the confirmation has to name.
 *
 * @param {WorkspacePolicyHoldings} holdings
 * @param {typeof import('path')} path
 * @param {string} from
 * @param {string} to
 * @returns {WorkspacePolicyHoldings}
 */
function movedHoldings(holdings, path, from, to) {
  return {
    ...holdings,
    programs: holdings.programs.map((program) => ({
      ...program,
      path: rebasePath(path, from, to, program.path),
      writePaths: program.writePaths.map((folder) => rebasePath(path, from, to, folder)),
      readPaths: program.readPaths.map((folder) => rebasePath(path, from, to, folder)),
      ...(program.script ? { script: { ...program.script, interpreter: rebasePath(path, from, to, program.script.interpreter) } } : {}),
    })),
    folders: holdings.folders.map((folder) => ({ ...folder, path: rebasePath(path, from, to, folder.path) })),
  };
}

/**
 * @param {WorkspacePolicyHoldings} holdings
 */
function holdsAnything(holdings) {
  return holdings.hosts.length > 0 || holdings.programs.length > 0 || holdings.folders.length > 0
    || holdings.sandboxOff || holdings.mode !== null || holdings.allowRules > 0 || holdings.denyRules > 0
    || holdings.variables.length > 0 || holdings.setupListId !== null;
}

/**
 * Whether carrying these holdings to another folder gives that folder more
 * than it had: anything but blocks, *Always ask* and the record of a list.
 *
 * @param {WorkspacePolicyHoldings} holdings
 */
function loosens(holdings) {
  return holdings.hosts.length > 0 || holdings.programs.length > 0 || holdings.folders.length > 0
    || holdings.sandboxOff || holdings.allowRules > 0 || holdings.variables.length > 0
    || (holdings.mode !== null && holdings.mode !== TOOL_PERMISSION_MODES.ASK_ALL);
}

/**
 * @param {object} deps
 * @param {(updater: (draft: PolicyPayload, context: { encryptionAvailable: boolean }) => any) => Promise<any>} deps.update
 * @param {(confirmation: unknown, action: string, subject?: string) => boolean} deps.confirmedBy
 * @param {typeof import('path')} deps.path
 */
function createPolicyWorkspaceMove({ update, confirmedBy, path }) {
  /** @param {string} from @param {string} to @param {string} candidate */
  const rebase = (from, to, candidate) => rebasePath(path, from, to, candidate);

  /**
   * Carries the policy of the workspace at `from` to `to`, and forgets it
   * at `from`. `confirmation` is the receipt of the move's dialog; only a
   * move that loosens needs one.
   *
   * @param {unknown} from  resolved, the folder that is gone
   * @param {unknown} to    resolved, the folder now open
   * @param {{ confirmation?: unknown }} [options]
   */
  async function moveWorkspace(from, to, { confirmation = null } = {}) {
    return update((draft, { encryptionAvailable: enc }) => {
      if (typeof from !== 'string' || !from || typeof to !== 'string' || !to || from === to) {
        return { error: createMessage('permissions.error.noWorkspace') };
      }
      const holdings = workspaceHoldings(draft, from);
      if (!holdsAnything(holdings)) return { unchanged: true };
      if (loosens(holdings)) {
        if (!enc) return { error: createMessage('workspaceMove.error.needsEncryption') };
        if (!confirmedBy(confirmation, CONFIRMATION_ACTIONS.MOVE_WORKSPACE, moveWorkspaceSubject(from, to, holdings))) {
          return { error: createMessage('permissions.error.notConfirmed') };
        }
      }

      // Rules: bound to the folder by its path, so each takes the new one. A
      // rule the open folder has already stays once.
      const movedRules = (draft.workspaceRules[from] || [])
        .map((rule) => /** @type {import('../../shared/contracts/tool-permissions').PermissionRule} */ ({ ...rule, root: to }));
      if (movedRules.length > 0) {
        const kept = draft.workspaceRules[to] || [];
        draft.workspaceRules[to] = [...kept, ...movedRules.filter((rule) => !kept.some((other) => other.id === rule.id))];
      }
      delete draft.workspaceRules[from];

      if (draft.unsandboxedWorkspaces.includes(from)) {
        draft.unsandboxedWorkspaces = [...draft.unsandboxedWorkspaces.filter((root) => root !== from && root !== to), to];
      }
      if (draft.knownWorkspaces.includes(from)) {
        draft.knownWorkspaces = [...draft.knownWorkspaces.filter((root) => root !== from && root !== to), to];
      }

      if (holdings.mode !== null) draft.workspaceModes[to] = /** @type {any} */ (holdings.mode);
      delete draft.workspaceModes[from];

      if (holdings.hosts.length > 0) {
        const kept = draft.workspaceHosts[to] || [];
        const next = [...kept, ...holdings.hosts.filter((host) => !kept.includes(host))];
        if (next.length > MAX_WORKSPACE_HOSTS) {
          return { error: createMessage('permissions.workspaceHosts.error.tooMany', { max: MAX_WORKSPACE_HOSTS }) };
        }
        draft.workspaceHosts[to] = next;
      }
      delete draft.workspaceHosts[from];

      const movedFolders = (draft.workspaceReadFolders[from] || []).map((entry) => ({ ...entry, path: rebase(from, to, entry.path) }));
      if (movedFolders.length > 0) {
        const kept = draft.workspaceReadFolders[to] || [];
        // Write stays write: of two entries for one path, the wider one is kept.
        const next = kept.map((entry) => {
          const moved = movedFolders.find((folder) => folder.path === entry.path);
          return moved && moved.write === true && entry.write !== true ? moved : entry;
        });
        next.push(...movedFolders.filter((folder) => !kept.some((entry) => entry.path === folder.path)));
        if (next.length > MAX_WORKSPACE_READ_FOLDERS) {
          return { error: createMessage('permissions.readFolders.error.tooMany', { max: MAX_WORKSPACE_READ_FOLDERS }) };
        }
        draft.workspaceReadFolders[to] = next;
      }
      delete draft.workspaceReadFolders[from];

      const movedPrograms = (draft.workspaceProgramAllowances[from] || []).map((entry) => ({
        ...entry,
        // A program or helper script in the folder itself is at its new place.
        path: rebase(from, to, entry.path),
        ...(entry.script ? { script: { ...entry.script, interpreter: rebase(from, to, entry.script.interpreter) } } : {}),
        writePaths: entry.writePaths.map((p) => rebase(from, to, p)),
        readPaths: (entry.readPaths || []).map((p) => rebase(from, to, p)),
      }));
      if (movedPrograms.length > 0) {
        const next = combineProgramAllowances(draft.workspaceProgramAllowances[to] || [], movedPrograms);
        if (next.length > PROGRAM_ALLOWANCE_LIMITS.MAX_ENTRIES) {
          return { error: createMessage('permissions.allowance.error.tooMany', { max: PROGRAM_ALLOWANCE_LIMITS.MAX_ENTRIES }) };
        }
        for (const entry of next) {
          const partner = draft.programAllowances.find((other) => other.path === entry.path);
          if (combinationTooLarge(entry, partner)) {
            return {
              error: createMessage('permissions.allowance.error.combinedTooLarge', {
                maxDomains: PROGRAM_ALLOWANCE_LIMITS.MAX_DOMAINS,
                maxFolders: PROGRAM_ALLOWANCE_LIMITS.MAX_WRITE_PATHS,
                maxCredentials: PROGRAM_ALLOWANCE_LIMITS.MAX_CREDENTIALS,
                maxVariables: PROGRAM_ALLOWANCE_LIMITS.MAX_VARIABLES,
              }),
            };
          }
        }
        draft.workspaceProgramAllowances[to] = next;
      }
      delete draft.workspaceProgramAllowances[from];

      const movedVariables = draft.workspaceEnvironment[from] || [];
      if (movedVariables.length > 0) {
        const kept = (draft.workspaceEnvironment[to] || []).filter((entry) => !movedVariables.some((moved) => moved.name === entry.name));
        const next = [...kept, ...movedVariables];
        if (next.length > ENVIRONMENT_LIMITS.MAX_VARIABLES) {
          return { error: createMessage('workspaceMove.error.tooManyVariables', { max: ENVIRONMENT_LIMITS.MAX_VARIABLES }) };
        }
        draft.workspaceEnvironment[to] = next;
      }
      delete draft.workspaceEnvironment[from];

      // What the user has seen of the list travels with the list, unless the
      // open folder's own record is already there: that one is newer.
      if (draft.setupLists[from] && !draft.setupLists[to]) draft.setupLists[to] = draft.setupLists[from];
      delete draft.setupLists[from];
      return null;
    });
  }

  return { moveWorkspace };
}

module.exports = { createPolicyWorkspaceMove, workspaceHoldings, movedHoldings, holdsAnything, loosens };
