'use strict';

/**
 * *Only read in this workspace* on the card of an MCP call (#1685): the call
 * is refused, and its server is set to *Read only* in the run's workspace.
 *
 * Which server and which folder say the open request main kept, never the
 * renderer. The workspace is changed first and the answer counts after that,
 * so a card that says "only reads here" stands for a workspace that is set
 * that way. Nothing is confirmed by the system: this only takes away — a
 * server that is off here by now stays off (`tighten`).
 */

const { APPROVAL_RESPONSES } = require('../../shared/contracts/tool-permissions');
const { WORKSPACE_SCOPE_CHOICES, WORKSPACE_SCOPE_KINDS } = require('../../shared/contracts/workspace-scopes');
const { createMessage } = require('../../shared/contracts/message');
const { createSettingsError, createSettingsOk } = require('../../shared/contracts/settings');

/**
 * @param {object} deps
 * @param {Pick<ReturnType<typeof import('../adapters/tool-approval-adapter').createToolApprovalAdapter>,
 *   'respond' | 'getPendingRequest'>} deps.approvals
 * @param {(request: unknown, options?: { stillWanted?: () => boolean, tighten?: boolean }) => Promise<any>} deps.setWorkspaceScope
 */
function createReadOnlyAnswer({ approvals, setWorkspaceScope }) {
  /** Cards whose answer is on its way: a second click does nothing. */
  /** @type {Set<string>} */
  const underWay = new Set();

  /**
   * @param {string|number} sessionId  the window that was clicked in
   * @param {string} requestId
   */
  async function answer(sessionId, requestId) {
    const request = approvals.getPendingRequest(sessionId, requestId);
    if (!request || underWay.has(requestId)) return createSettingsError(createMessage('approval.error.noPending'));
    const offer = request.readOnlyOffer;
    if (!offer) return createSettingsError(createMessage('approval.error.invalidResponse'));
    const stillWanted = () => approvals.getPendingRequest(sessionId, requestId) === request;

    underWay.add(requestId);
    try {
      const changed = await setWorkspaceScope(
        { root: offer.root, kind: WORKSPACE_SCOPE_KINDS.MCP_SERVERS, names: [offer.serverId], scope: WORKSPACE_SCOPE_CHOICES.READ_ONLY },
        { stillWanted, tighten: true },
      );
      // Not stored: the card stays open, and the call waits for another answer.
      if (!changed?.ok) {
        return stillWanted()
          ? createSettingsError(changed?.error, changed?.code)
          : createSettingsError(createMessage('approval.error.noPending'));
      }
      const answered = approvals.respond(sessionId, {
        requestId, response: APPROVAL_RESPONSES.DENY, readOnlyHere: true, workspaceStored: true,
      });
      // Stopped in the moment of writing. The restriction stays: the user asked for it, and it takes away only.
      if (!answered.ok) return createSettingsError(createMessage('approval.readOnly.error.lapsed', { server: offer.server }));
      return { ...createSettingsOk(), response: answered.response, readOnlyHere: true };
    } finally {
      underWay.delete(requestId);
    }
  }

  return { answer };
}

module.exports = { createReadOnlyAnswer };
