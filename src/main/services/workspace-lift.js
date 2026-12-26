'use strict';

/**
 * *Switch on here* on the chat's card (#1684): lifts one block of a workspace.
 *
 * The model asks, the user lifts. This is the only place where the two meet,
 * and it takes nothing from either but the click: which card was answered says
 * the request id, what is switched and in which folder says the open request
 * main kept — never the renderer, and never the model a second time.
 *
 * The workspace is changed **before** the card counts as answered. So a card
 * that says yes always stands for a workspace that was changed, and a no to
 * the system's question, a stop or another folder leave both as they were.
 */

const { APPROVAL_RESPONSES } = require('../../shared/contracts/tool-permissions');
const { CONFIG_PROPOSAL_KINDS } = require('../../shared/contracts/chat-configuration');
const { ITEM_SCOPES, WORKSPACE_SCOPE_CHOICES, WORKSPACE_SCOPE_KINDS, isWorkspaceGrantedTool } = require('../../shared/contracts/workspace-scopes');
const { parseQualifiedMcpToolName } = require('../../shared/contracts/mcp');
const { createMessage } = require('../../shared/contracts/message');
const { createSettingsError, createSettingsOk } = require('../../shared/contracts/settings');

/** The list of a workspace each kind of proposal stands in. */
const SCOPE_KIND_OF = Object.freeze({
  [CONFIG_PROPOSAL_KINDS.TOOL]: WORKSPACE_SCOPE_KINDS.TOOLS,
  [CONFIG_PROPOSAL_KINDS.SKILL]: WORKSPACE_SCOPE_KINDS.SKILLS,
  [CONFIG_PROPOSAL_KINDS.MCP_SERVER]: WORKSPACE_SCOPE_KINDS.MCP_SERVERS,
});

/**
 * Where the thing on the card applies right now; null for one that is gone, and
 * for a server's tool while the server itself is off: the card did not say so.
 *
 * @param {any} config  what the configuration service describes for the folder
 * @param {{ kind: string, name: string }} change
 * @returns {string|null}
 */
function scopeNow(config, { kind, name }) {
  /** @type {Array<{ scope?: string, name?: string, id?: string }>} */
  const items = (kind === CONFIG_PROPOSAL_KINDS.TOOL && config?.tools)
    || (kind === CONFIG_PROPOSAL_KINDS.SKILL && config?.skills)
    || (kind === CONFIG_PROPOSAL_KINDS.MCP_SERVER && config?.mcpServers) || [];
  const server = kind === CONFIG_PROPOSAL_KINDS.TOOL ? parseQualifiedMcpToolName(name)?.serverId : null;
  if (server && !(config?.mcpServers || []).some((/** @type {any} */ entry) => entry.id === server && entry.available === true)) return null;
  return items.find((item) => (kind === CONFIG_PROPOSAL_KINDS.MCP_SERVER ? item.id : item.name) === name)?.scope ?? null;
}

/**
 * Does the server come back with its reading tools only (#1685)?
 *
 * @param {any} config
 * @param {{ kind: string, name: string }} change
 */
function readsOnlyNow(config, { kind, name }) {
  return kind === CONFIG_PROPOSAL_KINDS.MCP_SERVER
    && (config?.mcpServers || []).some((/** @type {any} */ entry) => entry.id === name && entry.readOnly === true);
}

/**
 * @param {object} deps
 * @param {Pick<ReturnType<typeof import('../adapters/tool-approval-adapter').createToolApprovalAdapter>,
 *   'respond' | 'getPendingRequest'>} deps.approvals
 * @param {(root: string) => Promise<unknown>} deps.describeConfiguration
 * @param {(request: unknown, options?: { confirmBackOn?: boolean, stillWanted?: () => boolean }) => Promise<any>} deps.setWorkspaceScope
 * @param {() => string|null} deps.getActiveWorkspaceRoot
 * @param {{ resolve: (p: string) => string }} deps.path
 */
function createWorkspaceLift({ approvals, describeConfiguration, setWorkspaceScope, getActiveWorkspaceRoot, path }) {
  /** Cards whose *Switch on here* is on its way: a second click is not a second question. */
  /** @type {Set<string>} */
  const underWay = new Set();

  /** @param {any} request */
  const isLift = (request) => request?.windowOnly === true && request?.config?.here === true;

  /**
   * Whether the request is a card this service answers. Every yes to it goes through `answer`.
   *
   * @param {string|number} sessionId
   * @param {string} requestId
   */
  function handles(sessionId, requestId) {
    return isLift(approvals.getPendingRequest(sessionId, requestId));
  }

  /**
   * @param {string|number} sessionId  the window that was clicked in
   * @param {string} requestId
   */
  async function answer(sessionId, requestId) {
    const request = /** @type {any} */ (approvals.getPendingRequest(sessionId, requestId));
    if (!isLift(request)) return createSettingsError(createMessage('approval.error.noPending'));
    if (underWay.has(requestId)) return createSettingsError(createMessage('approval.error.noPending'));
    const kind = Object.hasOwn(SCOPE_KIND_OF, request.config.kind) ? SCOPE_KIND_OF[/** @type {keyof typeof SCOPE_KIND_OF} */ (request.config.kind)] : null;
    const name = request.config.name;
    const root = typeof request.workspaceRoot === 'string' && request.workspaceRoot ? path.resolve(request.workspaceRoot) : null;
    if (!kind || !root) return createSettingsError(createMessage('approval.error.invalidResponse'));

    // The run still waits for this very card, and its folder is the one open:
    // asked at the click, and again after everything that takes time.
    const stillWanted = () => {
      const active = getActiveWorkspaceRoot();
      return approvals.getPendingRequest(sessionId, requestId) === request
        && typeof active === 'string' && active !== '' && path.resolve(active) === root;
    };
    if (!stillWanted()) return createSettingsError(createMessage('approval.here.error.gone'));

    underWay.add(requestId);
    try {
      const config = await describeConfiguration(root);
      const scope = scopeNow(config, { kind: request.config.kind, name });
      if (!stillWanted()) return createSettingsError(createMessage('approval.here.error.gone'));
      // Switched on by hand while the card waited: there is nothing left to lift.
      const isOn = scope === ITEM_SCOPES.EVERYWHERE || scope === ITEM_SCOPES.HERE;
      if (!isOn) {
        // The card says "on everywhere else". Where that no longer holds, it is not this card's to switch.
        // Nor where the server would come back with other tools than it says (#1685).
        if (scope !== ITEM_SCOPES.OFF_HERE || readsOnlyNow(config, { kind: request.config.kind, name }) !== (request.config.readOnly === true)) {
          return createSettingsError(createMessage('approval.here.error.changed'));
        }
        // A server comes back the way the user had it: *Read only* is never lifted from a card.
        // What a workspace has to switch on itself — Python, the shell, other workspaces' chats — is on here from now on (#1696).
        const granted = kind === WORKSPACE_SCOPE_KINDS.TOOLS && isWorkspaceGrantedTool(name);
        const back = kind === WORKSPACE_SCOPE_KINDS.MCP_SERVERS ? WORKSPACE_SCOPE_CHOICES.FOLLOW
          : granted ? WORKSPACE_SCOPE_CHOICES.HERE : WORKSPACE_SCOPE_CHOICES.INHERIT;
        const changed = await setWorkspaceScope(
          { root, kind, names: [name], scope: back },
          { confirmBackOn: true, stillWanted },
        );
        if (!changed?.ok) return createSettingsError(changed?.error, changed?.code);
        if (changed.notConfirmed?.length) return createSettingsError(createMessage('approval.here.error.notConfirmed'), 'cancelled');
      }
      const answered = approvals.respond(sessionId, {
        requestId, response: APPROVAL_RESPONSES.ALLOW_WORKSPACE, workspaceStored: true,
      });
      if (!answered.ok) {
        // Stopped in the moment of writing: the card lapsed, so the block stands again.
        if (!isOn) await setWorkspaceScope({ root, kind, names: [name], scope: WORKSPACE_SCOPE_CHOICES.OFF_HERE });
        return createSettingsError(answered.error);
      }
      return { ...createSettingsOk(), response: answered.response };
    } finally {
      underWay.delete(requestId);
    }
  }

  return { handles, answer };
}

module.exports = { createWorkspaceLift, SCOPE_KIND_OF };
