'use strict';

/**
 * Sets *Only here* and *Off here* for a workspace's tools, MCP servers and
 * skills (#1581, concept decision 2). Reached through
 * `settings:setWorkspaceScope`; the workspace page's row menu is its first
 * caller (#1583).
 *
 * Three rules hold here and nowhere else:
 *
 *  1. **A known folder only.** The open one, or one the user opened before —
 *     the same list the folder switch accepts. A path the renderer made up
 *     gets nothing stored under it.
 *  2. **An execution tool switched on for a workspace is confirmed** like the
 *     global switch (#1104): the same prompt, a receipt bound to that root,
 *     redeemed by the store. Leaving one out needs nothing. Taking that back
 *     needs nothing on the workspace page, where the user went to do it; where
 *     the model asked for it on a card (#1684), it is confirmed as well.
 *  3. **What changes outside the file follows at once:** the execution
 *     runners re-read their switch, MCP servers available nowhere that
 *     matters any more are closed, and open views hear that the settings
 *     changed.
 */

const { createTranslator } = require('../../shared/i18n');
const { createMessage } = require('../../shared/contracts/message');
const { createSettingsError, createSettingsOk } = require('../../shared/contracts/settings');
const {
  EXECUTION_TOOL_PREFS,
  MAX_WORKSPACE_SCOPE_ROOTS,
  WORKSPACE_SCOPE_CHOICES,
  WORKSPACE_SCOPE_KINDS,
  applyWorkspaceScope,
  normalizeWorkspaceScopeRequest,
  scopeFor,
} = require('../../shared/contracts/workspace-scopes');
const { CONFIRMATION_ACTIONS } = require('../../application/permissions/user-confirmation');
const { executionSwitchDialog } = require('./settings-confirmation-dialogs');

/** What switching each execution tool on is confirmed as (#1104). */
const EXECUTION_ACTIONS = Object.freeze({
  shellExecutionEnabled: CONFIRMATION_ACTIONS.SHELL_EXECUTION,
  pythonExecutionEnabled: CONFIRMATION_ACTIONS.PYTHON_EXECUTION,
});

/** The choices that store something for the workspace, so it needs room among those kept. */
const ADDING_CHOICES = new Set([WORKSPACE_SCOPE_CHOICES.HERE, WORKSPACE_SCOPE_CHOICES.OFF_HERE, WORKSPACE_SCOPE_CHOICES.READ_ONLY]
  .map((choice) => /** @type {string} */ (choice)));

/**
 * @param {string} tool
 * @returns {'shellExecutionEnabled'|'pythonExecutionEnabled'|null}
 */
function executionPrefOf(tool) {
  return Object.prototype.hasOwnProperty.call(EXECUTION_TOOL_PREFS, tool)
    ? EXECUTION_TOOL_PREFS[/** @type {keyof typeof EXECUTION_TOOL_PREFS} */ (tool)]
    : null;
}

/**
 * @param {object} deps
 * @param {import('../ports/ui-prefs-store-port').UiPrefsStorePort} deps.uiPrefsStore
 * @param {import('../../application/ports/user-confirmation-port').UserConfirmationPort} deps.confirmations
 * @param {{ resolve: (p: string) => string }} deps.path
 * @param {() => string|null} deps.getActiveWorkspaceRoot
 * @param {(root: string) => Promise<boolean>} deps.isKnownWorkspaceRoot  a folder opened before
 * @param {Partial<Record<string, { refresh: () => Promise<unknown> }>>} [deps.executionSettings]
 *   the runners' settings by tool name, re-read after an execution tool's scope changed
 * @param {() => Promise<unknown>} [deps.pruneMcpConnections]  closes servers needed nowhere any more
 * @param {() => void} [deps.onChanged]  open views refresh
 * @param {(name: string) => boolean} [deps.isEssentialTool]  the basic equipment, never off (#195)
 * @param {string} [deps.platform]
 */
function createWorkspaceScopeService({
  uiPrefsStore,
  confirmations,
  path,
  getActiveWorkspaceRoot,
  isKnownWorkspaceRoot,
  executionSettings = {},
  pruneMcpConnections = async () => {},
  onChanged = () => {},
  isEssentialTool = () => false,
  platform = process.platform,
}) {
  /**
   * @param {string} root  resolved
   */
  async function isAcceptedRoot(root) {
    const active = getActiveWorkspaceRoot();
    if (typeof active === 'string' && active && path.resolve(active) === root) return true;
    try {
      return (await isKnownWorkspaceRoot(root)) === true;
    } catch {
      // The folder list cannot be read: nothing is stored under an unchecked root.
      return false;
    }
  }

  /**
   * Asks for every execution tool among `names` that would be switched on
   * here for the first time.
   *
   * @param {string} root
   * @param {string[]} names
   */
  async function confirmExecutionTools(root, names) {
    const current = await uiPrefsStore.readUIPrefs();
    const t = createTranslator(current.appLocale);
    const onHere = scopeFor(current.workspaceScopes, root, WORKSPACE_SCOPE_KINDS.TOOLS).on;
    /** @type {Array<{ root: string, tool: string, receipt: unknown }>} */
    const receipts = [];
    /** @type {string[]} */
    const notConfirmed = [];
    for (const tool of names) {
      const pref = executionPrefOf(tool);
      // Asked even while the global switch is on: *Only here* outlives that
      // switch, so it is its own confirmed choice, bound to this root.
      if (!pref || onHere.includes(tool)) continue;
      const outcome = await confirmations.confirm({
        action: EXECUTION_ACTIONS[pref],
        subject: root,
        prompt: executionSwitchDialog(pref, t, platform),
      });
      if (outcome?.confirmed === true && outcome.receipt) receipts.push({ root, tool, receipt: outcome.receipt });
      else notConfirmed.push(tool);
    }
    return { receipts, notConfirmed };
  }

  /**
   * Asks for every execution tool among `names` that is left out here and
   * would come back (#1684). The base kit has it on, so nothing is stored that
   * needs a receipt: the answer alone decides.
   *
   * @param {string} root
   * @param {string[]} names
   */
  async function confirmBackOn(root, names) {
    const current = await uiPrefsStore.readUIPrefs();
    const t = createTranslator(current.appLocale);
    const offHere = scopeFor(current.workspaceScopes, root, WORKSPACE_SCOPE_KINDS.TOOLS).off;
    for (const tool of names) {
      const pref = executionPrefOf(tool);
      if (!pref || !offHere.includes(tool)) continue;
      const outcome = await confirmations.confirm({
        action: EXECUTION_ACTIONS[pref],
        subject: root,
        prompt: executionSwitchDialog(pref, t, platform),
      });
      if (outcome?.confirmed !== true) return false;
    }
    return true;
  }

  /**
   * @param {unknown} raw  straight from the renderer
   * @param {{ confirmBackOn?: boolean, stillWanted?: () => boolean, tighten?: boolean }} [options]  main's own, never
   *   the renderer's (#1684): ask before an execution tool comes back, and look once more right before the
   *   write whether the answer still counts; `tighten` (#1685): a server that is off here stays off
   */
  async function setScope(raw, options = {}) {
    const request = normalizeWorkspaceScopeRequest(raw);
    if (!request) return createSettingsError(createMessage('settings.error.workspaceScope.invalid'));
    const root = path.resolve(request.root);
    if (!(await isAcceptedRoot(root))) {
      return createSettingsError(createMessage('settings.error.workspaceScope.unknownRoot'));
    }
    // The basic equipment stays on in every workspace (#195): nothing to leave out.
    if (request.kind === WORKSPACE_SCOPE_KINDS.TOOLS && request.scope === WORKSPACE_SCOPE_CHOICES.OFF_HERE
      && request.names.some((name) => isEssentialTool(name))) {
      return createSettingsError(createMessage('settings.error.workspaceScope.essential'));
    }
    let names = request.names;
    /** @type {Array<{ root: string, tool: string, receipt: unknown }>} */
    let receipts = [];
    /** @type {string[]} */
    let notConfirmed = [];
    if (request.kind === WORKSPACE_SCOPE_KINDS.TOOLS && request.scope === WORKSPACE_SCOPE_CHOICES.HERE) {
      ({ receipts, notConfirmed } = await confirmExecutionTools(root, names));
      names = names.filter((name) => !notConfirmed.includes(name));
    }
    if (options.confirmBackOn === true && request.kind === WORKSPACE_SCOPE_KINDS.TOOLS
      && request.scope === WORKSPACE_SCOPE_CHOICES.INHERIT && !(await confirmBackOn(root, names))) {
      return createSettingsError(createMessage('approval.here.error.notConfirmed'), 'cancelled');
    }
    let stored;
    let dropped = false;
    // Set when the new workspace found no room among those kept already.
    let full = false;
    try {
      stored = names.length === 0
        ? await uiPrefsStore.readUIPrefs()
        : await uiPrefsStore.updateUIPrefs((prefs) => {
          if (options.stillWanted && !options.stillWanted()) {
            dropped = true;
            return prefs;
          }
          const workspaceScopes = applyWorkspaceScope(prefs.workspaceScopes, root, request.kind, names, request.scope, {
            reads: request.reads, tighten: options.tighten === true,
          });
          if (ADDING_CHOICES.has(request.scope) && !workspaceScopes?.[root]
            && Object.keys(workspaceScopes || {}).length >= MAX_WORKSPACE_SCOPE_ROOTS) {
            full = true;
            return prefs;
          }
          const next = { ...prefs };
          if (workspaceScopes) next.workspaceScopes = workspaceScopes;
          else delete next.workspaceScopes;
          return next;
        }, { scopeConfirmations: receipts });
    } catch {
      // The store kept the file as it was; the caller is told, nothing half-written stays.
      return createSettingsError(createMessage('settings.error.workspaceScope.saveFailed'));
    }
    if (dropped) return createSettingsError(createMessage('approval.here.error.gone'));
    if (full) {
      return createSettingsError(createMessage('settings.error.workspaceScope.full', { count: MAX_WORKSPACE_SCOPE_ROOTS }));
    }
    if (names.length > 0) await applyOutside(request.kind, names);
    return {
      ...createSettingsOk(),
      root,
      scope: {
        tools: scopeFor(stored.workspaceScopes, root, WORKSPACE_SCOPE_KINDS.TOOLS),
        mcpServers: scopeFor(stored.workspaceScopes, root, WORKSPACE_SCOPE_KINDS.MCP_SERVERS),
        skills: scopeFor(stored.workspaceScopes, root, WORKSPACE_SCOPE_KINDS.SKILLS),
      },
      ...(notConfirmed.length > 0 ? { notConfirmed } : {}),
    };
  }

  /**
   * @param {string} kind
   * @param {string[]} names
   */
  async function applyOutside(kind, names) {
    if (kind === WORKSPACE_SCOPE_KINDS.TOOLS) {
      for (const name of names) {
        const settings = executionPrefOf(name) ? executionSettings[name] : null;
        if (!settings) continue;
        try {
          await settings.refresh();
        } catch {
          // The stored scope stands; the runner reads it again on the next refresh.
        }
      }
    }
    if (kind === WORKSPACE_SCOPE_KINDS.MCP_SERVERS) {
      try {
        await pruneMcpConnections();
      } catch {
        // A server left connected is closed on the next workspace switch.
      }
    }
    try {
      onChanged();
    } catch {
      // Whoever listens never holds the change up.
    }
  }

  return { setScope };
}

module.exports = { createWorkspaceScopeService };
