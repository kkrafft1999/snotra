'use strict';

/**
 * Accepting a workspace's setup list into the signed policy (#1584, concept
 * `docs/concepts/workspace-concept.md` sections 3 and 9).
 *
 * The list in the folder asks; this is where the answer is kept. One call
 * stores, in one signed write, the grants the user ticked — hosts, programs'
 * hosts and outside folders for that workspace, and a suggested mode — and
 * the record of what the user has seen: the list's id, the hash of the file
 * and the key of every ask. Either both are written or neither.
 *
 * Kept apart from `tool-policy-store.js` and handed its `update` and receipt
 * check, so the rules are the store's (#980): every host, program and folder
 * is a loosening, so it needs `safeStorage` (the signature) and a receipt of
 * the user-confirmation port for exactly these grants in this workspace —
 * `setupListSubject`. A mode a list may suggest only tightens or goes back
 * to *Smart*, as the mode pill does without a receipt; *Auto* never comes
 * from a list. A record alone grants nothing and needs no receipt.
 *
 * The same lines hold as for a grant from a card: as many hosts, folders and
 * programs as a workspace may keep, a program's hosts added to its own
 * allowance there, and no folder made narrower than it was.
 */

const { createMessage } = require('../../shared/contracts/message');
const { isRecord } = require('../../shared/runtime/is-record');
const { CONFIRMATION_ACTIONS, setupListSubject } = require('../../application/permissions/user-confirmation');
const {
  MAX_WORKSPACE_HOSTS,
  MAX_WORKSPACE_READ_FOLDERS,
  MAX_SETUP_LIST_KEYS,
  normalizeSetupGrants,
  normalizeSetupListRecords,
} = require('../../application/permissions/tool-policy-rules');
const {
  PROGRAM_ALLOWANCE_LIMITS,
  normalizeProgramAllowance,
  combinationTooLarge,
} = require('../../shared/contracts/program-allowances');

/**
 * @typedef {import('../../application/permissions/tool-policy-rules').PolicyPayload} PolicyPayload
 * @typedef {import('../../application/permissions/tool-policy-rules').SetupListRecord} SetupListRecord
 */

/**
 * @param {unknown} raw
 * @returns {number}
 */
function lengthOf(raw) {
  return Array.isArray(raw) ? raw.length : 0;
}

/**
 * @param {object} deps
 * @param {(updater: (draft: PolicyPayload, context: { encryptionAvailable: boolean }) => any) => Promise<any>} deps.update
 * @param {(confirmation: unknown, action: string, subject?: string) => boolean} deps.confirmedBy
 * @param {() => number} [deps.now]
 */
function createPolicySetupLists({ update, confirmedBy, now = () => Date.now() }) {
  const invalid = () => ({ error: createMessage('setupList.error.invalid') });

  /**
   * Grants what the user ticked of a workspace's setup list, and records the
   * review. `record` is `{ id, hash, seen }`; the time is the store's.
   *
   * @param {unknown} root
   * @param {unknown} rawGrants  `{ hosts, folders, programs, mode }`, see `normalizeSetupGrants`
   * @param {unknown} rawRecord
   * @param {{ confirmation?: unknown }} [options]
   */
  async function acceptSetupList(root, rawGrants, rawRecord, { confirmation = null } = {}) {
    return grant(root, rawGrants, { confirmation, action: CONFIRMATION_ACTIONS.SETUP_LIST, rawRecord });
  }

  /**
   * Grants a workspace what the user picked from another one, *Set up like…*
   * (#1585), under the same lines as a list's: a receipt for exactly these
   * grants in this workspace, all or nothing. There is no list, so no record.
   *
   * @param {unknown} root
   * @param {unknown} rawGrants  `{ hosts, folders, programs, mode }`
   * @param {{ confirmation?: unknown }} [options]
   */
  async function grantLike(root, rawGrants, { confirmation = null } = {}) {
    return grant(root, rawGrants, { confirmation, action: CONFIRMATION_ACTIONS.SET_UP_LIKE, rawRecord: null });
  }

  /**
   * @param {unknown} root
   * @param {unknown} rawGrants
   * @param {{ confirmation: unknown, action: string, rawRecord: unknown }} options  `rawRecord` null: nothing reviewed
   */
  async function grant(root, rawGrants, { confirmation, action, rawRecord }) {
    return update((draft, { encryptionAvailable: enc }) => {
      if (typeof root !== 'string' || !root) return { error: createMessage('permissions.error.noWorkspace') };
      const grants = normalizeSetupGrants(rawGrants);
      const data = isRecord(rawGrants) ? /** @type {Record<string, unknown>} */ (rawGrants) : {};
      // Nothing is dropped on the way to the dialog's words: what was asked is what is stored, or nothing.
      if (grants.hosts.length !== lengthOf(data.hosts) || grants.folders.length !== lengthOf(data.folders)
        || grants.programs.length !== lengthOf(data.programs)
        || (data.mode !== undefined && data.mode !== null && grants.mode === null)) {
        return invalid();
      }
      /** @type {SetupListRecord|null} */
      let record = null;
      if (action === CONFIRMATION_ACTIONS.SETUP_LIST) {
        const recordData = isRecord(rawRecord) ? /** @type {Record<string, unknown>} */ (rawRecord) : {};
        if (lengthOf(recordData.seen) > MAX_SETUP_LIST_KEYS) return invalid();
        record = normalizeSetupListRecords({ [root]: { ...recordData, reviewedAt: now() } })[root] || null;
        if (!record) return invalid();
      }

      const loosens = grants.hosts.length > 0 || grants.folders.length > 0 || grants.programs.length > 0;
      if (loosens) {
        if (!enc) return { error: createMessage('setupList.error.needsEncryption') };
        if (!confirmedBy(confirmation, action, setupListSubject(root, grants))) {
          return { error: createMessage('permissions.error.notConfirmed') };
        }
      }

      if (grants.hosts.length > 0) {
        const kept = draft.workspaceHosts[root] || [];
        const next = [...kept, ...grants.hosts.filter((host) => !kept.includes(host))];
        if (next.length > MAX_WORKSPACE_HOSTS) {
          return { error: createMessage('permissions.workspaceHosts.error.tooMany', { max: MAX_WORKSPACE_HOSTS }) };
        }
        draft.workspaceHosts[root] = next;
      }

      if (grants.folders.length > 0) {
        const kept = draft.workspaceReadFolders[root] || [];
        // A folder kept writable stays writable: a list never narrows a grant.
        const next = kept.map((entry) => {
          const asked = grants.folders.find((folder) => folder.path === entry.path);
          return !asked || entry.write === true ? entry : asked;
        });
        next.push(...grants.folders.filter((folder) => !kept.some((entry) => entry.path === folder.path)));
        if (next.length > MAX_WORKSPACE_READ_FOLDERS) {
          return { error: createMessage('permissions.readFolders.error.tooMany', { max: MAX_WORKSPACE_READ_FOLDERS }) };
        }
        draft.workspaceReadFolders[root] = next;
      }

      if (grants.programs.length > 0) {
        let list = [...(draft.workspaceProgramAllowances[root] || [])];
        for (const program of grants.programs) {
          const previous = list.find((entry) => entry.path === program.path) || null;
          // The workspace's own allowance for the program gets the hosts; all else it had stays.
          const entry = normalizeProgramAllowance({
            ...(previous || { writePaths: [], readPaths: [], trustd: false, credentials: [], variables: [] }),
            path: program.path,
            domains: [...new Set([...(previous?.domains || []), ...program.domains])],
          });
          if (!entry) return invalid();
          if (entry.domains.length > PROGRAM_ALLOWANCE_LIMITS.MAX_DOMAINS) {
            return { error: createMessage('permissions.allowance.error.tooManyDomains', { max: PROGRAM_ALLOWANCE_LIMITS.MAX_DOMAINS }) };
          }
          if (!previous && list.length >= PROGRAM_ALLOWANCE_LIMITS.MAX_ENTRIES) {
            return { error: createMessage('permissions.allowance.error.tooMany', { max: PROGRAM_ALLOWANCE_LIMITS.MAX_ENTRIES }) };
          }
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
          list = previous ? list.map((other) => (other === previous ? entry : other)) : [...list, entry];
        }
        draft.workspaceProgramAllowances[root] = list;
      }

      if (grants.mode === 'ask-all') draft.workspaceModes[root] = 'ask-all';
      else if (grants.mode === 'smart') delete draft.workspaceModes[root];

      if (record) draft.setupLists[root] = record;
      return null;
    });
  }

  /**
   * The review of one workspace's setup list, or null.
   *
   * @param {{ setupLists?: Record<string, SetupListRecord> }} state  the store's snapshot
   * @param {unknown} root
   * @returns {SetupListRecord|null}
   */
  function recordOf(state, root) {
    if (typeof root !== 'string' || !root) return null;
    const records = state?.setupLists;
    return records && Object.hasOwn(records, root) ? records[root] : null;
  }

  return { acceptSetupList, grantLike, recordOf };
}

module.exports = { createPolicySetupLists };
