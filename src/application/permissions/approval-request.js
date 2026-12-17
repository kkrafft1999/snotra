/**
 * Baut aus einem validierten Plan die Freigabe-Anfrage für den Approval-Port
 * (Issue #66, Konzept §6). Texte sind Daten für die Karte; Pfade und
 * Vorschauen stammen aus demselben Plan, der später ausgeführt wird — nie
 * aus einer freien Beschreibung des Modells.
 */
'use strict';

const {
  TOOL_RISK_CLASSES,
  TOOL_PERMISSION_MODES,
  SESSION_GRANTABLE_CLASSES,
  TOOL_PERMISSION_MODE_LABEL_KEYS,
  TOOL_RISK_CLASS_LABEL_KEYS,
  PERMISSION_RULE_EFFECTS,
  PERMISSION_RULE_SCOPES,
  COMMAND_RULE_TOOL,
  COMMAND_RULE_UNAVAILABLE_REASONS,
  normalizeRiskClasses,
  normalizeToolPermissionMode,
} = require('../../shared/contracts/tool-permissions');
const { createMessage } = require('../../shared/contracts/message');
const { TOOL_APPROVAL_WARNINGS } = require('../../shared/contracts/tool-presentation');

// Die Schluessel kommen aus den Contracts, damit Karte, Chat-Pille und
// Einstellungen (#67) denselben Wortlaut zeigen — gesprochen wird er dort, wo
// er auf dem Schirm steht (#290).
/** @typedef {import('../../shared/contracts/tool-permissions').ToolRiskClass} ToolRiskClass */
/** @typedef {import('../ports/tool-approval-port').ToolApprovalRequest} ToolApprovalRequest */

const MODE_KEYS = TOOL_PERMISSION_MODE_LABEL_KEYS;
const CLASS_KEYS = TOOL_RISK_CLASS_LABEL_KEYS;

/**
 * @param {unknown} mode
 * @returns {string}  the catalogue key of the mode's name; an unknown mode reads as `smart`
 */
function modeLabelKey(mode) {
  return MODE_KEYS[normalizeToolPermissionMode(mode)];
}

/**
 * Begründung für die Karte, als Liste von Katalogschluesseln (#290).
 * `checkpoint` ist 'access' (vor dem Handler) oder 'output' (Inhalt wurde
 * lokal als sensibel erkannt und zurueckgehalten).
 *
 * Die Begruendung entsteht im Hauptprozess und wird im Renderer gelesen, wo
 * die aktive Sprache lebt — also reist der Schluessel, nicht der Satz (#293).
 * Der Modusname ist selbst ein Schluessel und wird beim Anzeigen eingesetzt.
 *
 * A call of `read_chats` (#1569) is sensitive for what it crosses, not for
 * credentials: its card says that instead, at the access checkpoint.
 *
 * @param {{ mode?: string, askClasses?: string[], providerLabel?: string, recovery?: string, checkpoint?: string, otherFolders?: boolean }} [input]
 */
function describeApprovalReason({ mode, askClasses, providerLabel, recovery, checkpoint = 'access', otherFolders = false } = {}) {
  const classes = normalizeRiskClasses(askClasses) || [];
  /** @type {import('../../shared/contracts/message').Message[]} */
  const parts = [];
  if (mode === TOOL_PERMISSION_MODES.ASK_ALL) {
    parts.push(createMessage('approval.reason.askAll'));
  }
  if (classes.includes(TOOL_RISK_CLASSES.READ_SENSITIVE) && otherFolders && checkpoint === 'access') {
    parts.push(providerLabel
      ? createMessage('approval.reason.otherFolders', { provider: providerLabel })
      : createMessage('approval.reason.otherFolders.plain'));
  } else if (classes.includes(TOOL_RISK_CLASSES.READ_SENSITIVE)) {
    parts.push(providerLabel
      ? createMessage(checkpoint === 'output'
        ? 'approval.reason.sensitiveOutput'
        : 'approval.reason.sensitiveAccess', { provider: providerLabel })
      : createMessage(checkpoint === 'output'
        ? 'approval.reason.sensitiveOutput.plain'
        : 'approval.reason.sensitiveAccess.plain'));
  }
  if (classes.includes(TOOL_RISK_CLASSES.DELETE)) {
    parts.push(createMessage('approval.reason.delete'));
  } else if (classes.includes(TOOL_RISK_CLASSES.WRITE) && mode !== TOOL_PERMISSION_MODES.ASK_ALL) {
    parts.push(createMessage('approval.reason.write', { modeKey: modeLabelKey(mode) }));
  }
  if (recovery === 'trash') {
    parts.push(createMessage('approval.reason.trash'));
  }
  if (classes.includes(TOOL_RISK_CLASSES.EXECUTE)) {
    parts.push(createMessage('approval.reason.execute'));
  }
  if (classes.includes(TOOL_RISK_CLASSES.EXTERNAL)) {
    parts.push(createMessage('approval.reason.external'));
  }
  if (parts.length === 0) {
    parts.push(createMessage('approval.reason.generic', { modeKey: modeLabelKey(mode) }));
  }
  return parts;
}

/**
 * Umfang einer Sitzungsfreigabe in Worten (Konzept §6) — als Schluessel mit
 * seinen Werten (#290). Die Klassen reisen als Schluesselliste mit, damit auch
 * „Ändern" in der Sprache steht, in der die Karte gerade gelesen wird.
 *
 * @param {{ tool?: string, targets?: Array<{ path: string, skillName?: string|null, skillPath?: string }>, riskClasses?: string[] }} [input]
 */
function describeSessionScope({ tool, targets, riskClasses } = {}) {
  const classKeys = (normalizeRiskClasses(riskClasses) || []).map((cls) => CLASS_KEYS[cls]).filter(Boolean);
  const paths = (Array.isArray(targets) ? targets : [])
    .map((target) => (typeof target === 'string' ? target : target?.skillPath || target?.path))
    .filter((p) => typeof p === 'string' && p);
  const effectKeys = classKeys.length > 0 ? classKeys : [CLASS_KEYS[TOOL_RISK_CLASSES.READ]];
  // Ohne Pfade ergäbe „auf genau ohne Dateiziel“ keinen Satz. Den Fall gibt es
  // bei `shell_execute` (#102) und beim Merken (#166): Dort hängt die Freigabe
  // am Tool, nicht an einem Ziel — und genau das soll dastehen.
  return paths.length === 0
    ? createMessage('approval.sessionScope.anyCall', { tool, effectKeys })
    : createMessage('approval.sessionScope.targets', { tool, paths: paths.join(', '), effectKeys });
}

/**
 * Whether the card may offer "always allow this command in this workspace"
 * (#121), and the rule it would create. Only for `shell_execute` before it
 * runs, only for a pure `execute`, and only for a command simple enough to be
 * compared exactly. The rule is built here from the plan — the same plan that
 * runs — and stays in main; the renderer only learns whether it is offered.
 *
 * Returns `{ rule }` or `{ reason }`, or null for a call it does not concern.
 *
 * @param {Object} input
 * @param {string} input.tool
 * @param {import('../ports/tool-port').ToolPlan} [input.plan]
 * @param {ToolRiskClass[]} input.classes
 * @param {string} input.mode
 * @param {string} [input.checkpoint]
 * @param {string|null} [input.workspaceRoot]
 * @param {boolean} [input.encryptionAvailable]
 */
function describeCommandRuleOffer({ tool, plan, classes, mode, checkpoint, workspaceRoot, encryptionAvailable }) {
  if (tool !== COMMAND_RULE_TOOL || checkpoint !== 'access') return null;
  const reasons = COMMAND_RULE_UNAVAILABLE_REASONS;
  if (classes.length !== 1 || classes[0] !== TOOL_RISK_CLASSES.EXECUTE) return { reason: reasons.CLASSES };
  // "Ask every time" ignores rules; a rule offered here would not apply here.
  if (mode === TOOL_PERMISSION_MODES.ASK_ALL) return { reason: reasons.ASK_ALL };
  if (typeof workspaceRoot !== 'string' || !workspaceRoot) return { reason: reasons.NO_WORKSPACE };
  const call = plan?.shellCommand;
  if (!call || typeof call.command !== 'string' || !call.command) return { reason: reasons.NOT_SIMPLE };
  if (call.stdin === true) return { reason: reasons.STDIN };
  // An allow rule needs the signed store; without `safeStorage` it would be
  // refused after the dialog, so it is not offered in the first place.
  if (encryptionAvailable === false) return { reason: reasons.NO_ENCRYPTION };
  return {
    rule: {
      effect: PERMISSION_RULE_EFFECTS.ALLOW,
      scope: PERMISSION_RULE_SCOPES.WORKSPACE,
      root: workspaceRoot,
      tool: COMMAND_RULE_TOOL,
      command: call.command,
      cwd: typeof call.cwd === 'string' ? call.cwd : '',
      networkDomains: Array.isArray(call.networkDomains) ? [...call.networkDomains] : [],
    },
  };
}

/**
 * Freigabe-Anfrage aus Plan und Policy-Ergebnis. `sessionAllowed` ist nur
 * wahr, wenn alle abgefragten Klassen sitzungsweise freigebbar sind und der
 * Modus Freigaben überhaupt berücksichtigt (nicht `ask-all`).
 *
 * @param {Object} input
 * @param {string} input.tool
 * @param {import('../ports/tool-port').ToolPlan} [input.plan]
 * @param {string[]} [input.askClasses]
 * @param {string} input.mode
 * @param {string|null} [input.providerKey]
 * @param {string} [input.providerLabel]
 * @param {string|number} [input.policyVersion]
 * @param {string|null} [input.chatId]
 * @param {'access'|'output'|'sandbox'|'config'} [input.checkpoint]
 * @param {string|null} [input.workspaceRoot]
 * @param {boolean} [input.encryptionAvailable]
 * @returns {ToolApprovalRequest}
 */
function buildApprovalRequest({
  tool,
  plan,
  askClasses,
  mode,
  providerKey,
  providerLabel,
  policyVersion,
  chatId,
  checkpoint = 'access',
  workspaceRoot = null,
  encryptionAvailable,
}) {
  const classes = normalizeRiskClasses(askClasses) || normalizeRiskClasses(plan?.riskClasses) || [];
  // A knowledge file is approved one call at a time (#1319).
  const knowledge = plan?.knowledge === true;
  const sessionAllowed =
    !knowledge &&
    mode !== TOOL_PERMISSION_MODES.ASK_ALL &&
    classes.length > 0 &&
    classes.every((cls) => SESSION_GRANTABLE_CLASSES.includes(cls));
  const targets = Array.isArray(plan?.targets) ? plan.targets : [];
  /** @type {ToolApprovalRequest} */
  const request = {
    tool,
    riskClasses: classes,
    targets: targets.map((target) => ({
      path: target.path,
      kind: target.kind,
      exists: target.exists === true,
      sensitive: target.sensitive === true,
      sensitiveReason: target.sensitiveReason,
      version: target.version ?? null,
      recovery: target.recovery,
      // A target in a skill folder (#427/#429): the card names the skill.
      ...(target.skillName ? { skillName: target.skillName, skillPath: target.skillPath } : {}),
      // A knowledge file (#1319): the card says what it is, and an `always` rule.
      ...(target.knowledge ? {
        knowledge: target.knowledge,
        ...(target.knowledgeAlways ? { knowledgeAlways: true } : {}),
        // …and one under ~/.snotra is read in every folder (#1495).
        ...(target.knowledgeGlobal ? { knowledgeGlobal: true } : {}),
      } : {}),
    })),
    reasonParts: describeApprovalReason({
      mode,
      askClasses: classes,
      providerLabel,
      recovery: plan?.recovery,
      checkpoint,
      otherFolders: plan?.presentation?.warning === TOOL_APPROVAL_WARNINGS.OTHER_FOLDERS,
    }),
    mode,
    sessionAllowed,
    planKey: typeof plan?.planKey === 'string' ? plan.planKey : '',
    policyVersion: typeof policyVersion === 'string' ? policyVersion : '',
    checkpoint,
  };
  if (sessionAllowed) {
    request.sessionScope = describeSessionScope({ tool, targets, riskClasses: classes });
  }
  if (classes.includes(TOOL_RISK_CLASSES.READ_SENSITIVE)) {
    request.providerLabel = providerLabel || providerKey || '';
    request.providerKey = providerKey || '';
  }
  if (plan?.preview && typeof plan.preview.text === 'string') {
    request.preview = plan.preview;
  }
  // Headline verb and warning, from the tool's descriptor (#1008).
  if (plan?.presentation && typeof plan.presentation === 'object') request.presentation = plan.presentation;
  if (typeof chatId === 'string' && chatId) request.chatId = chatId;
  if (knowledge) {
    // The reason is the file, not the mode: it asks in every mode (#1319).
    // …in every folder for a file under ~/.snotra (#1495).
    const global = targets.some((target) => target.knowledgeGlobal === true)
      || (typeof plan?.knowledgeCard?.target?.path === 'string' && plan.knowledgeCard.target.path.startsWith('~/'));
    request.reasonParts = [createMessage(global ? 'approval.reason.knowledgeGlobal' : 'approval.reason.knowledge')];
    request.knowledge = true;
    // A `remember` card (#1276): the proposal and what the writer found.
    if (plan?.knowledgeCard) request.knowledgeCard = { ...plan.knowledgeCard };
    // A file under ~/.snotra (#1495): what the open folder brings along.
    if (plan?.knowledgeFolder) request.knowledgeFolder = { ...plan.knowledgeFolder };
    request.alwaysAllowed = false;
    return request;
  }
  const offer = describeCommandRuleOffer({ tool, plan, classes, mode, checkpoint, workspaceRoot, encryptionAvailable });
  if (offer?.rule) {
    request.alwaysAllowed = true;
    request.commandRule = offer.rule;
  } else if (offer?.reason) {
    request.alwaysAllowed = false;
    request.alwaysUnavailableReason = offer.reason;
  }
  return request;
}

module.exports = {
  MODE_KEYS,
  CLASS_KEYS,
  modeLabelKey,
  describeApprovalReason,
  describeSessionScope,
  describeCommandRuleOffer,
  buildApprovalRequest,
};
