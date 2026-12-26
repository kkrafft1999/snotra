'use strict';

/**
 * What each workspace starts with (#1696): the rules are in
 * `contracts/workspace-kit.js`, here is when they run.
 *
 *  - `prepare` once at the start, before the window reads anything: switches
 *    that used to hold for every workspace move into each known one. Which
 *    ones are known is asked generously — whatever a folder left behind counts
 *    —, since one that is missed would start like a new one.
 *  - `open` before a folder becomes the open one, so that everything that
 *    reads it afterwards finds its switches in place.
 *
 * Neither ever stands in the way: a start or a folder goes on without it, and
 * a workspace without an entry has everything that runs commands off.
 */

const path = require('path');
const { ruleSwitchKey, RULE_LEVELS } = require('../../shared/contracts/rules');
const { WORKSPACE_KIT_VERSION, forgetWorkspaceKit, openWorkspaceKit } = require('../../shared/contracts/workspace-kit');

/** Where the permissions keep something per workspace. */
const POLICY_KEYS = [
  'workspaceModes', 'workspaceRules', 'workspaceReadFolders', 'workspaceHosts', 'workspaceProgramAllowances', 'workspaceEnvironment',
];

/**
 * @param {object} deps
 * @param {import('../ports/ui-prefs-store-port').UiPrefsStorePort} deps.uiPrefsStore
 * @param {Pick<import('../ports/workspace-folder-store-port').WorkspaceFolderStorePort, 'getFolderHistoryEntries' | 'getValidatedLastFolder'>} deps.workspaceFolderStore
 * @param {{ read: () => Promise<any> }} deps.toolPolicyStore
 * @param {Pick<import('../../application/ports/rules-port').RulesPort, 'load'>} deps.rules
 * @param {Pick<Console, 'warn'>} [deps.log]
 */
function createWorkspaceKit({ uiPrefsStore, workspaceFolderStore, toolPolicyStore, rules, log = console }) {
  /**
   * @template T
   * @param {string} what
   * @param {() => Promise<T>} read
   * @param {T} fallback
   */
  async function readOr(what, read, fallback) {
    try {
      return await read();
    } catch (error) {
      log.warn?.(`[workspace kit] ${what} could not be read: ${/** @type {any} */ (error)?.message ?? error}`);
      return fallback;
    }
  }

  /** Every folder that ever left something, resolved; the one opened last is the last of them. */
  async function knownRoots() {
    const [entries, last, policy, prefs] = await Promise.all([
      readOr('the folder history', () => workspaceFolderStore.getFolderHistoryEntries(), []),
      readOr('the last folder', () => workspaceFolderStore.getValidatedLastFolder(), null),
      readOr('the permissions', () => toolPolicyStore.read(), {}),
      uiPrefsStore.readUIPrefs(),
    ]);
    const roots = [
      ...Object.keys(prefs.workspaceScopes || {}),
      ...Object.keys(prefs.activeWorkspaceSkills || {}),
      ...(Array.isArray(policy?.unsandboxedWorkspaces) ? policy.unsandboxedWorkspaces : []),
      ...POLICY_KEYS.flatMap((key) => Object.keys(policy?.[key] || {})),
      ...entries.map((entry) => entry.path),
      ...(last ? [last] : []),
    ].filter((root) => typeof root === 'string' && path.isAbsolute(root)).map((root) => path.resolve(root));
    return { roots: [...new Set(roots)], last: last ? path.resolve(last) : null };
  }

  /** Only what changes is written. @param {(prefs: any) => any} change */
  async function update(change) {
    const prefs = await uiPrefsStore.readUIPrefs();
    if (change(prefs) === prefs) return;
    await uiPrefsStore.updateUIPrefs(change);
  }

  async function prepare() {
    try {
      const prefs = await uiPrefsStore.readUIPrefs();
      if (!(Number(prefs.workspaceKit?.version) >= WORKSPACE_KIT_VERSION)) {
        const listing = await readOr('the global rules', () => rules.load({ workspaceRoot: null }), null);
        const globalRuleKeys = (listing?.files ?? []).filter((file) => file.level === RULE_LEVELS.USER).map((file) => ruleSwitchKey(file, null));
        await uiPrefsStore.moveKitIntoWorkspaces({ ...(await knownRoots()), globalRuleKeys });
      }
      // No folder is open yet: until one is, the switches of the last one hold.
      await update((current) => openWorkspaceKit(current, null));
    } catch (error) {
      log.warn?.(`[workspace kit] The switches could not be moved into the workspaces: ${/** @type {any} */ (error)?.message ?? error}`);
    }
  }

  /** @param {string|null} root  resolved */
  async function open(root) {
    try {
      await update((prefs) => openWorkspaceKit(prefs, root));
    } catch (error) {
      log.warn?.(`[workspace kit] The switches of the last workspace could not be taken over: ${/** @type {any} */ (error)?.message ?? error}`);
    }
  }

  /** @param {string} root */
  async function forget(root) {
    await update((prefs) => forgetWorkspaceKit(prefs, path.resolve(root))).catch(() => {});
  }

  return { prepare, open, forget };
}

module.exports = { createWorkspaceKit };
