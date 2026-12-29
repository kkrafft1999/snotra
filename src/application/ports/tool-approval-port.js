/**
 * ToolApproval-Port (Issue #66, Konzept §6): Nutzerfreigabe für einen
 * Tool-Aufruf, ohne dass der Core weiß, wie die Karte angezeigt wird.
 *
 * Der Adapter im Main-Prozess bindet jede Anfrage an eine zufällige
 * `requestId`, Fenster, Sitzung, Lauf, Tool-Call, Plan und Policy-Version.
 * Antworten dürfen nur eine Entscheidung liefern, keine neuen Argumente.
 * Ohne erreichbare Oberfläche wird eine Anfrage sicher abgelehnt
 * (`invalidated`, Grund `no_approval_ui`).
 */

/**
 * A `config` card (#774) has no plan behind it: it carries no `reasonParts`,
 * `sessionAllowed`, `planKey` or `policyVersion`.
 *
 * @typedef {Object} ToolApprovalRequest
 * @property {string} tool
 * @property {string[]} riskClasses
 * @property {Array<{ path: string, kind: string, exists: boolean, sensitive: boolean, version?: string|null,
 *   sensitiveReason?: string, recovery?: string, skillName?: string, skillPath?: string,
 *   knowledge?: string, knowledgeAlways?: boolean }>} targets
 * @property {Array<object>} [reasonParts]  the card's explanation as catalogue keys, worded in the renderer (#306)
 * @property {string} mode
 * @property {'access'|'output'|'sandbox'|'config'|'knowledge'} checkpoint  before the call runs, or before its sensitive
 *   output goes out (§4); after a run the sandbox refused something in (#792); a proposal to switch a skill
 *   or tool for the chat (#774)
 * @property {boolean} [sessionAllowed]  ob „Für diese Sitzung erlauben“ angeboten wird
 * @property {object} [sessionScope]  what a session approval covers, as the card says it (#447)
 * @property {string} [providerLabel]  bei read-sensitive: Provider, an den der Inhalt geht
 * @property {string} [providerKey]  bei read-sensitive: the endpoint the content is bound to (§4)
 * @property {{ kind: string, text: string, truncated: boolean, masked: boolean }} [preview]
 * @property {{ category: string, verb?: string, warning?: string }} [presentation]  the headline verb and warning, from the tool's descriptor (#1008)
 * @property {string} [planKey]  stabiler Schlüssel des validierten Plans
 * @property {string} [policyVersion]
 * @property {string} [chatId]
 * @property {boolean} [alwaysAllowed]  whether "always allow this command" is offered (#121)
 * @property {string} [alwaysUnavailableReason]  COMMAND_RULE_UNAVAILABLE_REASONS value when it is not
 * @property {object} [commandRule]  the rule main stores on "always"; never sent to the renderer
 * @property {object} [sandbox]  `sandbox` checkpoint: what the card shows and may open (#792)
 * @property {boolean} [workspaceAllowed]  `sandbox` checkpoint: whether "for this workspace" is offered (#946)
 * @property {string} [workspaceRoot]  `sandbox` checkpoint with `workspaceAllowed`: the folder the hosts are kept open for
 *   (#946); with `windowOnly` the run's folder, whose block the card may lift
 * @property {true} [windowOnly]  the card lifts a block of the workspace (#1684): only a window answers it with yes, and
 *   only with `allow-workspace` after main has changed the workspace
 * @property {{ serverId: string, server: string, root: string, off: number, reads: number }} [readOnlyOffer]  `access`
 *   checkpoint of an MCP call that may change something: *Only read in this workspace* is offered (#1685), for this server and
 *   folder; how many of its tools go off here and how many stay
 * @property {{ path: string, name: string, script?: { interpreter: string, sha256: string } }} [workspaceProgram]
 *   `sandbox` checkpoint with `workspaceAllowed`: the program the card keeps an allowance for (#1471); without it hosts are kept
 * @property {object} [config]  `config` checkpoint: the proposal the card shows (#774)
 * @property {boolean} [knowledge]  a write to a knowledge file: asked in every mode, once at a time (#1319)
 * @property {string} [task]  the title of the delegated task the step belongs to (#264)
 * @property {boolean} [knowledgeWarning]  the chat met a likely injection, or the folder's text a covert signal (#1280)
 * @property {import('../../shared/contracts/knowledge-write').KnowledgeCard} [knowledgeCard]  a `remember` card: what it
 *   proposes and what the writer found (#1276)
 * @property {{ agentsMd: boolean, rulesFiles: number }} [knowledgeFolder]  a write to a knowledge file under `~/.snotra`:
 *   what the open folder brings along (#1495)
 * @property {{ files: Array<{ path: string, status: string }> }} [knowledgeChange]  `knowledge` checkpoint: what a
 *   command changed in the folder's knowledge files — keep or reset (#1319)
 */

/**
 * @typedef {Object} ToolApprovalOutcome
 * @property {'allow-once'|'allow-session'|'allow-always'|'allow-workspace'|'deny'} [response]
 *   absent when the request was `invalidated`; `allow-workspace` only on a sandbox card that offered it (#946, #1461, #1471)
 *   and on a `windowOnly` card, once main has lifted the block (#1684)
 * @property {boolean} [invalidated]  Anfrage verfallen (Abbruch, Fenster zu, Kontextwechsel, keine UI)
 * @property {string} [reason]  PERMISSION_DENIAL_REASONS-Wert bei invalidated
 * @property {string} [requestId]
 * @property {string} [ruleId]  the command rule stored for `allow-always` (#121)
 * @property {true} [readOnlyHere]  with `deny`: main has set the call's server to *Read only* in the workspace (#1685)
 * @property {string[]} [sandboxPaths]  on a sandbox card: the path chosen for each entry (#792)
 * @property {{ kind: string, scope: string }} [knowledgeChoice]  on a `remember` card: the kind and reader
 *   the user chose, when they re-sorted it (#1276)
 * @property {{ kind: string, client?: string }} [by]  who answered, when it was not the window (#1197)
 * @property {'added'|'failed'} [setupList]  with `allow-workspace`: whether *Also add to the setup list* went through (#1584)
 */

/**
 * @typedef {Object} ToolApprovalPort
 * @property {(sessionId: string|number, chatId?: string|null, options?: { windowOnly?: boolean }) => boolean} isAvailable
 *   a window can show the card — or, for a phone's turn, a phone that takes cards follows the chat (#1251);
 *   with `windowOnly` the window alone counts (#1684)
 * @property {(params: { sessionId: string|number, request: ToolApprovalRequest, abortSignal?: AbortSignal })
 *   => Promise<ToolApprovalOutcome>} requestApproval
 * @property {(sessionId: string|number, reason?: string) => void} [invalidateSession]
 * @property {(chatId: string|null, reason?: string) => void} [invalidateChat]  one chat's open requests (#320)
 * @property {(chatIds: Iterable<string|null>, reason?: string) => void} [invalidateExceptChats]
 *   every open request outside the given chats — the visible one and the running ones (#320)
 */

module.exports = {};
