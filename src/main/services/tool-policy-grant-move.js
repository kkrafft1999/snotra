'use strict';

/**
 * A grant for every workspace handed to one of them (#1691): *Allow in this
 * workspace only*, the way back from *Allow in every workspace*.
 *
 * One signed write takes a host, a kept folder, a program allowance or an
 * environment variable out of the base kit and into the workspace. The
 * workspace keeps exactly what it had and every other one loses it, so this
 * only tightens: no receipt and no `safeStorage`, the same as moving a
 * program allowance through its dialog (#1119). That is why nothing here may
 * widen what applies in the workspace — where it holds the same thing
 * already, the two add up the way they did for a run, and its own variable
 * stands.
 *
 * Kept apart from `tool-policy-store.js` and handed its `update`.
 */

const { createMessage } = require('../../shared/contracts/message');
const { MAX_WORKSPACE_HOSTS, MAX_WORKSPACE_READ_FOLDERS } = require('../../application/permissions/tool-policy-rules');
const { ENVIRONMENT_LIMITS } = require('../../shared/contracts/workspace-environment');
const {
  PROGRAM_ALLOWANCE_LIMITS,
  combineProgramAllowances,
  combinationTooLarge,
} = require('../../shared/contracts/program-allowances');

/**
 * @typedef {import('../../application/permissions/tool-policy-rules').PolicyPayload} PolicyPayload
 */

/**
 * @param {PolicyPayload} draft
 * @param {string} root
 * @param {string} host
 */
function moveHost(draft, root, host) {
  if (!draft.globalHosts.includes(host)) return null;
  const kept = draft.workspaceHosts[root] || [];
  const next = kept.includes(host) ? kept : [...kept, host];
  if (next.length > MAX_WORKSPACE_HOSTS) {
    return { error: createMessage('permissions.workspaceHosts.error.tooMany', { max: MAX_WORKSPACE_HOSTS }) };
  }
  draft.workspaceHosts[root] = next;
  draft.globalHosts = draft.globalHosts.filter((other) => other !== host);
  return { moved: true };
}

/**
 * @param {PolicyPayload} draft
 * @param {string} root
 * @param {string} folderPath
 */
function moveFolder(draft, root, folderPath) {
  const entry = draft.globalReadFolders.find((folder) => folder.path === folderPath);
  if (!entry) return null;
  const kept = draft.workspaceReadFolders[root] || [];
  const own = kept.find((folder) => folder.path === folderPath);
  // Of two entries for one path the wider one applied here, and still does.
  const next = own
    ? kept.map((folder) => (folder === own && own.write !== true ? entry : folder))
    : [...kept, entry];
  if (next.length > MAX_WORKSPACE_READ_FOLDERS) {
    return { error: createMessage('permissions.readFolders.error.tooMany', { max: MAX_WORKSPACE_READ_FOLDERS }) };
  }
  draft.workspaceReadFolders[root] = next;
  draft.globalReadFolders = draft.globalReadFolders.filter((folder) => folder !== entry);
  return { moved: true };
}

/**
 * @param {PolicyPayload} draft
 * @param {string} root
 * @param {string} programPath
 */
function moveProgram(draft, root, programPath) {
  const entry = draft.programAllowances.find((allowance) => allowance.path === programPath);
  if (!entry) return null;
  const kept = draft.workspaceProgramAllowances[root] || [];
  const own = kept.find((allowance) => allowance.path === programPath);
  if (own && combinationTooLarge(entry, own)) {
    return {
      error: createMessage('permissions.allowance.error.combinedTooLarge', {
        maxDomains: PROGRAM_ALLOWANCE_LIMITS.MAX_DOMAINS,
        maxFolders: PROGRAM_ALLOWANCE_LIMITS.MAX_WRITE_PATHS,
        maxCredentials: PROGRAM_ALLOWANCE_LIMITS.MAX_CREDENTIALS,
        maxVariables: PROGRAM_ALLOWANCE_LIMITS.MAX_VARIABLES,
      }),
    };
  }
  // The credentials keep their ids, and with them their stored values (#1262).
  const [here] = own ? combineProgramAllowances([entry], [own]) : [entry];
  const next = own ? kept.map((allowance) => (allowance === own ? here : allowance)) : [...kept, here];
  if (next.length > PROGRAM_ALLOWANCE_LIMITS.MAX_ENTRIES) {
    return { error: createMessage('permissions.allowance.error.tooMany', { max: PROGRAM_ALLOWANCE_LIMITS.MAX_ENTRIES }) };
  }
  draft.workspaceProgramAllowances[root] = next;
  draft.programAllowances = draft.programAllowances.filter((allowance) => allowance !== entry);
  return { moved: true };
}

/**
 * @param {PolicyPayload} draft
 * @param {string} root
 * @param {string} name
 */
function moveVariable(draft, root, name) {
  const entry = draft.environment.find((variable) => variable.name === name);
  if (!entry) return null;
  const kept = draft.workspaceEnvironment[root] || [];
  const next = kept.some((variable) => variable.name === name) ? kept : [...kept, entry];
  if (next.length > ENVIRONMENT_LIMITS.MAX_VARIABLES) {
    return { error: createMessage('permissions.environment.error.tooMany', { max: ENVIRONMENT_LIMITS.MAX_VARIABLES }) };
  }
  draft.workspaceEnvironment[root] = next;
  draft.environment = draft.environment.filter((variable) => variable !== entry);
  return { moved: true };
}

/** By the kinds of `workspace-grant-promotion.js`. */
const MOVES = Object.freeze({ host: moveHost, folder: moveFolder, program: moveProgram, environment: moveVariable });

/**
 * @param {object} deps
 * @param {(updater: (draft: PolicyPayload) => any) => Promise<any>} deps.update
 */
function createPolicyGrantMove({ update }) {
  /**
   * @param {'host'|'folder'|'program'|'environment'} kind
   * @param {string} key  the host, the path or the variable's name
   * @param {string} root  the workspace that keeps it
   */
  async function moveGrantToWorkspace(kind, key, root) {
    return update((draft) => {
      if (typeof root !== 'string' || !root) return { error: createMessage('permissions.error.noWorkspace') };
      if (!Object.hasOwn(MOVES, kind)) return { error: createMessage('permissions.makeLocal.error.invalid') };
      const result = MOVES[kind](draft, root, key);
      if (!result) return { error: createMessage('permissions.makeLocal.error.notFound', { name: key }) };
      return 'error' in result ? result : null;
    });
  }

  return { moveGrantToWorkspace };
}

module.exports = { createPolicyGrantMove };
