'use strict';

/**
 * Approval-Port-Adapter (Issue #66, Konzept §6): Freigabe-Karten über IPC.
 *
 * Der Renderer meldet sich pro Fenster als freigabefähig an — mit einem
 * Push-Ziel (`EventPushTarget`, #983; unter Electron das `target`).
 * Ohne Anmeldung gibt es keine Karte und jede Anfrage verfällt sofort
 * (fail-safe). Jede Anfrage erhält eine zufällige `requestId` und ist an
 * Sitzung (Sender-ID), Plan und Policy-Version gebunden. Eine Antwort wird
 * nur akzeptiert, wenn sie vom selben Sender kommt, die Anfrage offen ist und
 * nichts außer der Entscheidung enthält. Doppelte, fremde und verspätete
 * Antworten geben nichts frei.
 *
 * Kein Zeitlimit: Eine Karte wartet, bis der Nutzer entscheidet. Verfall nur
 * durch Abbruch, Fenster-Schließen, Kontext-/Regelwechsel (invalidate*).
 *
 * The one exception to "no window, no card" (#1251): a phone's turn in a chat
 * that a phone which takes cards follows. Its card is kept without a window,
 * answered on the phone, and taken over by a window that opens later.
 *
 * A card that lifts a block of the workspace (`windowOnly`, #1684) is out of
 * that exception: it needs a window from start to end. A phone may refuse it,
 * and *yes* is one answer only — the window's, once main has changed the
 * workspace.
 */

const {
  APPROVAL_RESPONSES,
  PERMISSION_DENIAL_REASONS,
  createToolApprovalRequestDto,
  isApprovalResponse,
  isPermissionDenialReason,
} = require('../../shared/contracts/tool-permissions');
const { createMessage } = require('../../shared/contracts/message');
const { isRecord } = require('../../shared/runtime/is-record');

/**
 * @typedef {import('../../application/ports/tool-approval-port').ToolApprovalRequest} ToolApprovalRequest
 * @typedef {import('../../application/ports/tool-approval-port').ToolApprovalOutcome} ToolApprovalOutcome
 * A window that registered for cards; checked again before every push.
 * @typedef {Partial<import('../../application/ports/event-push-port').EventPushTarget>} ApprovalWindow
 *
 * An open request: who answers it, who asked, for which chat, and how to
 * answer the waiting call.
 * @typedef {Object} PendingApproval
 * @property {string|number} sessionId  the window that answers it — or, while none is open, the asking session (#1251)
 * @property {string|number} origin  the session whose run asked
 * @property {string|null} chatId
 * @property {ToolApprovalRequest} request
 * @property {(outcome: ToolApprovalOutcome) => void} resolve
 * @property {() => void} cleanup
 */

/**
 * Who answered a card (`docs/remote/remote-interface.md` §7.4): the window, or a
 * remote front end by its kind and the name it gave.
 * @typedef {{ kind: string, client?: string }} ApprovalAnswerer
 *
 * What a remote front end hears of the cards (#1194, step 3): a card that
 * went out, as its DTO, and a card that was settled — by whom, when it was
 * answered rather than voided.
 * @typedef {{ type: 'request', chatId: string|null, dto: object }
 *   | { type: 'resolved', requestId: string, chatId: string|null, response: string|null, invalidated: boolean,
 *       reason: string|null, by: ApprovalAnswerer|null }} ApprovalEvent
 */

/** The answers a remote front end may give (§7.4): nothing that stores or widens. */
/** @type {Set<string>} */
const REMOTE_RESPONSES = new Set([APPROVAL_RESPONSES.ALLOW_ONCE, APPROVAL_RESPONSES.DENY]);

/**
 * @param {unknown} chatId
 * @returns {string|null}
 */
function chatKey(chatId) {
  return typeof chatId === 'string' && chatId ? chatId : null;
}

/**
 * Why an aborted request expired: the abort's own reason when it names one
 * (#792 — the command behind a sandbox card gave up waiting), otherwise the
 * general one.
 *
 * @param {AbortSignal|undefined} signal
 */
function abortReason(signal) {
  return isPermissionDenialReason(signal?.reason) ? signal.reason : PERMISSION_DENIAL_REASONS.REQUEST_INVALIDATED;
}

/**
 * The kind and reader a `remember` card was re-sorted to (#1276), when the
 * card offered them: a fact or a rule needs a place for that reader, a
 * procedure goes back to the model and needs none. Anything else is no choice.
 *
 * @param {any} request
 * @param {unknown} choice
 * @returns {{ kind: string, scope: string }|null}
 */
function offeredKnowledgeChoice(request, choice) {
  const card = request?.knowledgeCard;
  if (!card || !choice || typeof choice !== 'object') return null;
  // A change or removal of a rules file (#1495) offers nothing to re-sort.
  if (card.operation && card.operation !== 'add') return null;
  const { kind, scope } = /** @type {{ kind?: unknown, scope?: unknown }} */ (choice);
  if (typeof kind !== 'string' || typeof scope !== 'string') return null;
  if (kind === 'instruction') return scope === 'team' ? null : { kind, scope };
  return card.alternatives?.[kind]?.[scope] ? { kind, scope } : null;
}

/**
 * The port, plus the side the IPC layer talks to: windows subscribe, the
 * renderer answers, and main lists what is still open.
 *
 * @param {Object} deps
 * @param {() => string} deps.randomUUID
 * @param {{ TOOL_APPROVAL_REQUEST: string, TOOL_APPROVAL_RESOLVED: string }} deps.PUSH
 * @param {{ warn?: Function }} [deps.log]
 * @param {(sessionId: string|number) => boolean} [deps.answeredByWindow]  a front end without cards of its
 *   own whose requests the app window answers — a phone's turn before it can answer them (#1194)
 * @param {(chatId: string|null) => boolean} [deps.answeredRemotely]  a remote front end that takes cards
 *   follows the chat: its card is kept and offered there even without a window (#1251)
 * @returns {import('../../application/ports/tool-approval-port').ToolApprovalPort & {
 *   subscribe: (sessionId: string|number, target: ApprovalWindow) => boolean,
 *   unsubscribe: (sessionId: string|number) => void,
 *   respond: (sessionId: string|number, answer?: object) => { ok: boolean, error?: object, response?: string },
 *   getPendingRequest: (sessionId: string|number, requestId: string) => ToolApprovalRequest|null,
 *   invalidateChat: (chatId: string|null, reason?: string) => void,
 *   invalidateExceptChats: (chatIds: Iterable<string|null>, reason?: string) => void,
 *   invalidateAll: (reason?: string) => void,
 *   listPending: (sessionId?: string|number) => Array<object>,
 *   pendingCount: () => number,
 *   observe: (listener: (event: ApprovalEvent) => void) => () => void,
 *   respondFromRemote: (requestId: unknown, answer: { response?: unknown, sandboxPaths?: unknown }, by: ApprovalAnswerer) =>
 *     { ok: true, response: string } | { ok: false, reason: 'not-found' | 'refused' },
 * }}
 */
function createToolApprovalAdapter({ randomUUID, PUSH, log = console, answeredByWindow = () => false, answeredRemotely = () => false }) {
  /** @type {Map<string|number, ApprovalWindow>} sessionId → push target (nur angemeldete Fenster). */
  const subscribers = new Map();
  /** @type {Map<string, PendingApproval>} requestId → the open request */
  const pending = new Map();
  /** @type {Set<(event: ApprovalEvent) => void>} */
  const observers = new Set();

  /** @param {ApprovalEvent} event */
  function tell(event) {
    for (const observer of observers) {
      try {
        observer(event);
      } catch (error) {
        // A remote that cannot follow never holds up a card.
        log?.warn?.(`[tool-approval] an observer failed: ${error?.message || error}`);
      }
    }
  }

  /**
   * The session whose window answers a request of `sessionId`: its own, or —
   * for a front end without cards (#1194) — the window that subscribed
   * last. In the desktop app the window counts as subscribed to every chat
   * of its workspace (`docs/remote/remote-interface.md` §7.4). The request is then
   * kept under the window's session, so that only it can answer.
   *
   * @param {string|number} sessionId
   */
  function answeringSession(sessionId) {
    if (subscribers.has(sessionId) || !answeredByWindow(sessionId)) return sessionId;
    let last = sessionId;
    for (const [id, target] of subscribers) {
      if (typeof target.isDestroyed === 'function' && target.isDestroyed()) continue;
      last = id;
    }
    return last;
  }

  /**
   * The window subscribed under `sessionId`, if it is still there.
   * @param {string|number} sessionId
   */
  function liveWindow(sessionId) {
    const target = subscribers.get(sessionId);
    if (!target) return null;
    if (typeof target.isDestroyed === 'function' && target.isDestroyed()) {
      subscribers.delete(sessionId);
      return null;
    }
    return target;
  }

  /**
   * Whether a request of `origin` can be answered without a window: a
   * phone's turn, in a chat that a phone which takes cards follows (#1251).
   *
   * @param {string|number} origin
   * @param {unknown} chatId
   */
  function remoteAnswers(origin, chatId) {
    return answeredByWindow(origin) && answeredRemotely(chatKey(chatId)) === true;
  }

  /**
   * The same for one request: a card only a window may answer has no other place.
   * @param {ToolApprovalRequest} request
   * @param {string|number} origin
   */
  function answeredWithoutWindow(request, origin) {
    return request?.windowOnly !== true && remoteAnswers(origin, request?.chatId);
  }

  /**
   * @param {ApprovalWindow|undefined} target
   * @param {string} channel
   * @param {object} payload
   */
  function send(target, channel, payload) {
    if (!target || typeof target.send !== 'function') return false;
    if (typeof target.isDestroyed === 'function' && target.isDestroyed()) return false;
    try {
      target.send(channel, payload);
      return true;
    } catch (error) {
      log?.warn?.(`[tool-approval] Senden fehlgeschlagen: ${error?.message || error}`);
      return false;
    }
  }

  /**
   * @param {string} requestId
   * @param {ToolApprovalOutcome} outcome
   * @param {ApprovalAnswerer} [by]  who answered; the window unless a remote did
   */
  function settle(requestId, outcome, by = { kind: 'desktop' }) {
    const entry = pending.get(requestId);
    if (!entry) return false;
    pending.delete(requestId);
    entry.cleanup?.();
    // Who answered, kept and shown when it was not the window (#1197).
    const remote = !outcome.invalidated && by.kind !== 'desktop';
    tell({
      type: 'resolved',
      requestId,
      chatId: entry.chatId,
      response: outcome.invalidated ? null : outcome.response ?? null,
      invalidated: outcome.invalidated === true,
      reason: outcome.reason || null,
      by: outcome.invalidated ? null : by,
    });
    const target = subscribers.get(entry.sessionId);
    if (target) {
      send(target, PUSH.TOOL_APPROVAL_RESOLVED, {
        requestId,
        response: outcome.invalidated ? null : outcome.response,
        invalidated: outcome.invalidated === true,
        reason: outcome.reason || null,
        // The card in the window says the phone answered it (#1197).
        ...(remote ? { by } : {}),
        ...(outcome.setupList ? { setupList: outcome.setupList } : {}),
        ...(outcome.readOnlyHere ? { readOnlyHere: true } : {}),
      });
    }
    entry.resolve({ ...outcome, requestId, ...(remote ? { by } : {}) });
    return true;
  }

  /**
   * @param {string|number} sessionId
   * @param {string} [reason]
   */
  function invalidateSession(sessionId, reason = PERMISSION_DENIAL_REASONS.REQUEST_INVALIDATED) {
    for (const [requestId, entry] of [...pending.entries()]) {
      if (entry.sessionId === sessionId) settle(requestId, { invalidated: true, reason });
    }
  }

  /**
   * A window went away (#1251). A request of a phone's turn moves to a window
   * that is still open, or stays open for the phone that takes its cards;
   * every other request of the window expires.
   *
   * @param {string|number} sessionId
   * @param {string} reason
   */
  function releaseWindow(sessionId, reason) {
    for (const [requestId, entry] of [...pending.entries()]) {
      if (entry.sessionId !== sessionId) continue;
      if (answeredByWindow(entry.origin)) {
        const next = answeringSession(entry.origin);
        const target = next === sessionId ? null : liveWindow(next);
        if (target && send(target, PUSH.TOOL_APPROVAL_REQUEST, createToolApprovalRequestDto({ ...entry.request, requestId }))) {
          entry.sessionId = next;
          continue;
        }
        if (answeredWithoutWindow(entry.request, entry.origin)) {
          entry.sessionId = entry.origin;
          continue;
        }
      }
      settle(requestId, { invalidated: true, reason });
    }
  }

  /** @param {string} [reason] */
  function invalidateAll(reason = PERMISSION_DENIAL_REASONS.REQUEST_INVALIDATED) {
    for (const requestId of [...pending.keys()]) settle(requestId, { invalidated: true, reason });
  }

  /**
   * Open requests of one chat only — its mode changed, or it was deleted (#320).
   * @param {string|null} chatId
   * @param {string} [reason]
   */
  function invalidateChat(chatId, reason = PERMISSION_DENIAL_REASONS.REQUEST_INVALIDATED) {
    const key = chatKey(chatId);
    for (const [requestId, entry] of [...pending.entries()]) {
      if (entry.chatId === key) settle(requestId, { invalidated: true, reason });
    }
  }

  /**
   * Open requests of every chat except the given ones (#320). Those are the
   * visible chat and the chats still running in the background — a run that
   * waits for a card keeps waiting while the user looks at something else.
   * @param {Iterable<string|null>} chatIds
   * @param {string} [reason]
   */
  function invalidateExceptChats(chatIds, reason = PERMISSION_DENIAL_REASONS.REQUEST_INVALIDATED) {
    const keep = new Set([...chatIds].map(chatKey));
    for (const [requestId, entry] of [...pending.entries()]) {
      if (!keep.has(entry.chatId)) settle(requestId, { invalidated: true, reason });
    }
  }

  return {
    /** Renderer meldet sich als freigabefähig an; bei Zerstörung wieder ab. */
    subscribe(sessionId, target) {
      if (!target) return false;
      subscribers.set(sessionId, target);
      // What a phone's turn asked while no window was open is this window's
      // now (#1251); the renderer lists it right after subscribing.
      for (const entry of pending.values()) {
        if (entry.sessionId === entry.origin && answeredByWindow(entry.origin)) entry.sessionId = sessionId;
      }
      if (typeof target.once === 'function') {
        target.once('destroyed', () => {
          if (subscribers.get(sessionId) === target) subscribers.delete(sessionId);
          releaseWindow(sessionId, PERMISSION_DENIAL_REASONS.REQUEST_INVALIDATED);
        });
      }
      return true;
    },
    unsubscribe(sessionId) {
      subscribers.delete(sessionId);
      releaseWindow(sessionId, PERMISSION_DENIAL_REASONS.NO_APPROVAL_UI);
    },
    isAvailable(requestedBy, chatId, { windowOnly = false } = {}) {
      return liveWindow(answeringSession(requestedBy)) !== null || (!windowOnly && remoteAnswers(requestedBy, chatId));
    },
    requestApproval({ sessionId: requestedBy, request, abortSignal }) {
      const sessionId = answeringSession(requestedBy);
      const target = liveWindow(sessionId);
      // Without a window, a phone that takes cards answers it alone (#1251).
      const remote = answeredWithoutWindow(request, requestedBy);
      if (!target && !remote) {
        return Promise.resolve({ invalidated: true, reason: PERMISSION_DENIAL_REASONS.NO_APPROVAL_UI, requestId: '' });
      }
      if (abortSignal?.aborted) {
        return Promise.resolve({ invalidated: true, reason: abortReason(abortSignal), requestId: '' });
      }
      const requestId = randomUUID();
      return new Promise((resolve) => {
        const onAbort = () => settle(requestId, { invalidated: true, reason: abortReason(abortSignal) });
        abortSignal?.addEventListener?.('abort', onAbort, { once: true });
        /** @type {PendingApproval} */
        const entry = {
          sessionId: target ? sessionId : requestedBy,
          origin: requestedBy,
          chatId: chatKey(request?.chatId),
          request,
          resolve,
          cleanup: () => abortSignal?.removeEventListener?.('abort', onAbort),
        };
        pending.set(requestId, entry);
        const dto = createToolApprovalRequestDto({ ...request, requestId });
        if (target && !send(target, PUSH.TOOL_APPROVAL_REQUEST, dto)) {
          if (!remote) {
            settle(requestId, { invalidated: true, reason: PERMISSION_DENIAL_REASONS.NO_APPROVAL_UI });
            return;
          }
          entry.sessionId = requestedBy;
        }
        tell({ type: 'request', chatId: chatKey(request?.chatId), dto });
      });
    },
    /**
     * Antwort aus dem Renderer. Akzeptiert nur eine Entscheidung auf eine
     * eigene, offene Anfrage; alles andere ist ein Fehler ohne Wirkung.
     *
     * @param {string|number} sessionId
     * @param {{ requestId?: string, response?: string, ruleId?: string, sandboxPaths?: string[], workspaceStored?: boolean,
     *   knowledgeChoice?: { kind: string, scope: string }, setupListOutcome?: 'added'|'failed', readOnlyHere?: boolean }} [answer]
     */
    respond(sessionId, { requestId, response, ruleId, sandboxPaths, workspaceStored, knowledgeChoice, setupListOutcome, readOnlyHere } = {}) {
      const entry = typeof requestId === 'string' ? pending.get(requestId) : undefined;
      if (!entry || requestId === undefined) return { ok: false, error: createMessage('approval.error.noPending') };
      if (entry.sessionId !== sessionId) return { ok: false, error: createMessage('approval.error.otherWindow') };
      if (!isApprovalResponse(response)) {
        return { ok: false, error: createMessage('approval.error.invalidResponse') };
      }
      // A block of the workspace (#1684): no, or yes once main has lifted it.
      // Every other yes — once, for the chat, always, or one that never went
      // through main's change — is no answer, and nothing is made of it.
      if (entry.request?.windowOnly === true && response !== APPROVAL_RESPONSES.DENY
        && !(response === APPROVAL_RESPONSES.ALLOW_WORKSPACE && workspaceStored === true)) {
        return { ok: false, error: createMessage('approval.error.invalidResponse') };
      }
      // A sandbox card (#792) opens paths: only those it offered, one per
      // resource; anything else is the first offer of that resource.
      const sandbox = entry.request?.sandbox;
      const offered = isRecord(sandbox) ? sandbox.entries : undefined;
      const paths = Array.isArray(offered) && response !== APPROVAL_RESPONSES.DENY
        ? {
            sandboxPaths: offered.map((e, i) => {
              const chosen = sandboxPaths?.[i];
              return chosen !== undefined && e.allow.includes(chosen) ? chosen : e.allow[0];
            }),
          }
        : {};
      if (
        (response === APPROVAL_RESPONSES.ALLOW_SESSION && entry.request?.sessionAllowed !== true) ||
        (response === APPROVAL_RESPONSES.ALLOW_ALWAYS && (entry.request?.alwaysAllowed !== true || !ruleId)) ||
        // "For this workspace" only where the card offered it and main stored it (#946).
        (response === APPROVAL_RESPONSES.ALLOW_WORKSPACE && (entry.request?.workspaceAllowed !== true || workspaceStored !== true))
      ) {
        // Die Karte bot die Option nicht an; als Einzelfreigabe behandeln.
        // "Always" without a stored rule is not "always" either (#121).
        settle(requestId, { response: APPROVAL_RESPONSES.ALLOW_ONCE, ...paths });
        return { ok: true, response: APPROVAL_RESPONSES.ALLOW_ONCE };
      }
      // A `remember` card re-sorted (#1276): only to a kind and reader it offered.
      const choice = response === APPROVAL_RESPONSES.ALLOW_ONCE ? offeredKnowledgeChoice(entry.request, knowledgeChoice) : null;
      // Whether *Also add to the setup list* went through (#1584): said on the answered card.
      const shared = response === APPROVAL_RESPONSES.ALLOW_WORKSPACE && (setupListOutcome === 'added' || setupListOutcome === 'failed')
        ? { setupList: setupListOutcome }
        : {};
      // *Only read in this workspace* (#1685) counts only where the card offered it and main has stored it. Otherwise it is a plain no.
      if (response === APPROVAL_RESPONSES.DENY && readOnlyHere === true && workspaceStored === true && entry.request?.readOnlyOffer) {
        settle(requestId, { response, readOnlyHere: true });
        return { ok: true, response };
      }
      settle(requestId, response === APPROVAL_RESPONSES.ALLOW_ALWAYS
        ? { response, ruleId }
        : { response, ...paths, ...(choice ? { knowledgeChoice: choice } : {}), ...shared });
      return { ok: true, response };
    },
    /**
     * The open request behind a card, for main's own use (#121): the IPC
     * handler reads the command rule from it before it asks natively. Null
     * for a request that is not open or belongs to another window.
     */
    getPendingRequest(sessionId, requestId) {
      const entry = pending.get(requestId);
      if (!entry || entry.sessionId !== sessionId) return null;
      return entry.request || null;
    },
    invalidateSession,
    invalidateAll,
    invalidateChat,
    invalidateExceptChats,
    listPending(sessionId) {
      return [...pending.entries()]
        .filter(([, entry]) => sessionId === undefined || entry.sessionId === sessionId)
        .map(([requestId, entry]) => createToolApprovalRequestDto({ ...entry.request, requestId }));
    },
    pendingCount() {
      return pending.size;
    },
    /** @param {(event: ApprovalEvent) => void} listener */
    observe(listener) {
      observers.add(listener);
      return () => { observers.delete(listener); };
    },
    /**
     * An answer from a remote front end (#1194, step 3; §7.4): only *allow
     * once* or *deny* — anything beyond is refused, not quietly made smaller —
     * and on a sandbox card only paths the card offered. Whether the front
     * end may answer for this chat at all, its dispatcher decided.
     *
     * @param {unknown} requestId
     * @param {{ response?: unknown, sandboxPaths?: unknown }} answer
     * @param {ApprovalAnswerer} by
     */
    respondFromRemote(requestId, { response, sandboxPaths } = {}, by) {
      const entry = typeof requestId === 'string' ? pending.get(requestId) : undefined;
      if (!entry || typeof requestId !== 'string') return { ok: false, reason: 'not-found' };
      if (typeof response !== 'string' || !REMOTE_RESPONSES.has(response)) return { ok: false, reason: 'refused' };
      if (entry.request?.windowOnly === true && response !== APPROVAL_RESPONSES.DENY) return { ok: false, reason: 'refused' };
      const sandbox = entry.request?.sandbox;
      const offered = isRecord(sandbox) && Array.isArray(sandbox.entries) ? sandbox.entries : null;
      if (sandboxPaths !== undefined) {
        if (!offered || !Array.isArray(sandboxPaths) || sandboxPaths.length > offered.length) return { ok: false, reason: 'refused' };
        if (sandboxPaths.some((chosen, i) => chosen != null && (typeof chosen !== 'string' || !offered[i].allow.includes(chosen)))) {
          return { ok: false, reason: 'refused' };
        }
      }
      const paths = offered && response !== APPROVAL_RESPONSES.DENY
        ? { sandboxPaths: offered.map((e, i) => {
          // Checked above: a chosen path is one the card offered.
          const chosen = Array.isArray(sandboxPaths) ? /** @type {string|null|undefined} */ (sandboxPaths[i]) : null;
          return chosen ?? e.allow[0];
        }) }
        : {};
      settle(requestId, { response: /** @type {import('../../shared/contracts/tool-permissions').ApprovalResponse} */ (response), ...paths }, by);
      return { ok: true, response };
    },
  };
}

module.exports = {
  createToolApprovalAdapter,
};
