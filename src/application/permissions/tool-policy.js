/**
 * Reine Policy für Tool-Aufrufe (Issue #66, Konzept §3).
 *
 * Deterministisch und regelbasiert, ohne LLM-Bewertung und ohne
 * Laufzeitabhängigkeiten. Eingaben sind bereits validierte Daten (Klassen,
 * Ziele, Regeln, Modus); die Ausgabe ist `allow | ask | deny` mit Quelle,
 * Grund und Regel-ID für das Audit.
 *
 * Verbindliche Reihenfolge:
 *  1. harte Grenze / unbekanntes Tool / deaktiviertes Tool → deny
 *  2. passende Deny-Regel (global oder Workspace) → deny
 *  3. Modus `ask-all` → ask (auch bei Lesetools, ignoriert Freigaben)
 *  4. Modus `auto` → allow; a knowledge file asks in every mode before that,
 *     except one of the open folder in `auto` (#1319, #1371)
 *  5. Modus `smart` → gültige Sitzungsfreigabe, passende Befehlsregel (#121)
 *     oder deckende Allow-Regel → allow, sonst Grundmatrix
 */
'use strict';

const {
  TOOL_RISK_CLASSES,
  TOOL_RISK_CLASS_ORDER,
  TOOL_PERMISSION_MODES,
  POLICY_DECISIONS,
  PERMISSION_DECISION_SOURCES,
  PERMISSION_DENIAL_REASONS,
  PERMISSION_RULE_EFFECTS,
  PERMISSION_RULE_SCOPES,
  PERSISTENT_ALLOW_CLASSES,
  COMMAND_RULE_TOOL,
  normalizeToolPermissionMode,
  normalizeRiskClasses,
  isCommandRule,
} = require('../../shared/contracts/tool-permissions');
const { matchesPathPattern } = require('../../shared/runtime/path-pattern');
const { KNOWLEDGE_FILE_KINDS } = require('../../shared/contracts/knowledge-files');

/**
 * @typedef {import('../../shared/contracts/tool-permissions').PermissionRule} PermissionRule
 * @typedef {import('../../shared/contracts/tool-permissions').ToolRiskClass} ToolRiskClass
 */

/**
 * The call as the rule matchers read it: the tool, its classes, and per
 * target the spellings of its path (`targetPathForms`).
 * @typedef {{ toolName: string, riskClasses: ToolRiskClass[], targets: string[][] }} PolicyCall
 */

/** Grundmatrix ohne gemerkte Entscheidungen (Konzept §3). */
const POLICY_MATRIX = Object.freeze({
  [TOOL_PERMISSION_MODES.SMART]: Object.freeze({
    [TOOL_RISK_CLASSES.READ]: POLICY_DECISIONS.ALLOW,
    [TOOL_RISK_CLASSES.READ_SENSITIVE]: POLICY_DECISIONS.ASK,
    [TOOL_RISK_CLASSES.WRITE]: POLICY_DECISIONS.ASK,
    [TOOL_RISK_CLASSES.DELETE]: POLICY_DECISIONS.ASK,
    [TOOL_RISK_CLASSES.EXECUTE]: POLICY_DECISIONS.ASK,
    [TOOL_RISK_CLASSES.EXTERNAL]: POLICY_DECISIONS.ASK,
  }),
  [TOOL_PERMISSION_MODES.ASK_ALL]: Object.freeze({
    [TOOL_RISK_CLASSES.READ]: POLICY_DECISIONS.ASK,
    [TOOL_RISK_CLASSES.READ_SENSITIVE]: POLICY_DECISIONS.ASK,
    [TOOL_RISK_CLASSES.WRITE]: POLICY_DECISIONS.ASK,
    [TOOL_RISK_CLASSES.DELETE]: POLICY_DECISIONS.ASK,
    [TOOL_RISK_CLASSES.EXECUTE]: POLICY_DECISIONS.ASK,
    [TOOL_RISK_CLASSES.EXTERNAL]: POLICY_DECISIONS.ASK,
  }),
  [TOOL_PERMISSION_MODES.AUTO]: Object.freeze({
    [TOOL_RISK_CLASSES.READ]: POLICY_DECISIONS.ALLOW,
    [TOOL_RISK_CLASSES.READ_SENSITIVE]: POLICY_DECISIONS.ALLOW,
    [TOOL_RISK_CLASSES.WRITE]: POLICY_DECISIONS.ALLOW,
    [TOOL_RISK_CLASSES.DELETE]: POLICY_DECISIONS.ALLOW,
    [TOOL_RISK_CLASSES.EXECUTE]: POLICY_DECISIONS.ALLOW,
    [TOOL_RISK_CLASSES.EXTERNAL]: POLICY_DECISIONS.ALLOW,
  }),
});

/**
 * Matrixzelle für genau eine Klasse.
 * @param {unknown} mode
 * @param {ToolRiskClass} riskClass
 * @returns {string}  a POLICY_DECISIONS value
 */
function matrixDecision(mode, riskClass) {
  const row = POLICY_MATRIX[normalizeToolPermissionMode(mode)];
  return row[riskClass] || POLICY_DECISIONS.ASK;
}

/**
 * Matrixentscheidung für mehrere Wirkungen: jede Teilwirkung muss erlaubt
 * sein, sonst wird gefragt (Konzept §2).
 * @param {unknown} mode
 * @param {unknown} riskClasses
 * @returns {string}  a POLICY_DECISIONS value
 */
function matrixDecisionForClasses(mode, riskClasses) {
  const classes = normalizeRiskClasses(riskClasses);
  if (!classes || classes.length === 0) return POLICY_DECISIONS.ASK;
  return classes.every((cls) => matrixDecision(mode, cls) === POLICY_DECISIONS.ALLOW)
    ? POLICY_DECISIONS.ALLOW
    : POLICY_DECISIONS.ASK;
}

/**
 * Klassen, für die im Modus gefragt würde — Grundlage der Karte.
 * @param {unknown} mode
 * @param {unknown} riskClasses
 * @returns {ToolRiskClass[]}
 */
function classesRequiringAsk(mode, riskClasses) {
  const classes = normalizeRiskClasses(riskClasses) || [];
  return classes.filter((cls) => matrixDecision(mode, cls) !== POLICY_DECISIONS.ALLOW);
}

/**
 * Globale Regeln plus Workspace-Regeln der kanonischen Wurzel. Gleichnamige
 * Ordner an anderer Stelle teilen keine Regeln (Konzept §7).
 * @param {PermissionRule[]|null|undefined} rules
 * @param {string|null|undefined} root
 * @returns {PermissionRule[]}
 */
function selectRulesForRoot(rules, root) {
  if (!Array.isArray(rules)) return [];
  return rules.filter(
    (rule) =>
      rule &&
      (rule.scope === PERMISSION_RULE_SCOPES.GLOBAL ||
        (rule.scope === PERMISSION_RULE_SCOPES.WORKSPACE && typeof root === 'string' && rule.root === root))
  );
}

/**
 * The forms of each target a rule is matched against (#511): the canonical,
 * root-relative paths the planner resolved (`rulePaths`), lexically and as
 * the real path. A target without them — a bare string, an older caller —
 * falls back to its `path`.
 * @param {Array<string | { path?: string, rulePaths?: string[] }>|null|undefined} targets
 * @returns {string[][]}
 */
function targetPathForms(targets) {
  if (!Array.isArray(targets)) return [];
  return targets
    .map((target) => {
      if (typeof target === 'string') return [target];
      const forms = Array.isArray(target?.rulePaths) ? target.rulePaths.filter((p) => typeof p === 'string') : [];
      if (forms.length > 0) return forms;
      return typeof target?.path === 'string' ? [target.path] : [];
    })
    .filter((forms) => forms.length > 0);
}

/**
 * A path that still leaves its folder, or names one from the top, is not a
 * place inside the root; it never counts as covered by an allow rule.
 * @param {string} rawPath
 * @returns {boolean}
 */
function isRootRelative(rawPath) {
  const text = String(rawPath).replace(/\\/g, '/');
  if (text.startsWith('/') || /^[A-Za-z]:/.test(text)) return false;
  return !text.split('/').some((segment) => segment === '..');
}

/**
 * Does the rule name the call — by its tool, or by one of its classes? An
 * overwrite without a recovery copy is classified `delete` instead of
 * `write` (concept §9), but it destroys a file all the same: a block on
 * writes covers it (#515).
 * @param {PermissionRule} rule
 * @param {string} toolName
 * @param {ToolRiskClass[]} riskClasses
 * @returns {boolean}
 */
function ruleNamesCall(rule, toolName, riskClasses) {
  if (rule.tool) return rule.tool === toolName;
  if (rule.riskClass === TOOL_RISK_CLASSES.WRITE && riskClasses.includes(TOOL_RISK_CLASSES.DELETE)) return true;
  return riskClasses.includes(rule.riskClass);
}

/**
 * Eine Sperre greift, wenn Tool oder Klasse passen und mindestens ein Ziel
 * dem Pfadmuster entspricht. Ohne Ziele greift nur ein
 * Muster für „alles“. Any form of any target is enough, and the comparison
 * ignores case: on macOS and Windows `Private/a` is `private/a`, and a block
 * that is too wide only tightens (#511).
 * @param {PermissionRule} rule
 * @param {PolicyCall} call
 * @returns {boolean}
 */
function denyRuleMatches(rule, { toolName, riskClasses, targets }) {
  if (!ruleNamesCall(rule, toolName, riskClasses)) return false;
  if (targets.length === 0) return rule.pathPattern === '**';
  return targets.some((forms) => forms.some((p) => matchesPathPattern(rule.pathPattern, p, { caseInsensitive: true })));
}

/**
 * Allow-Regeln decken einen Aufruf nur vollständig: jede Klasse muss durch
 * eine Regel erlaubt sein, die alle Ziele einschließt, und die Klassen müssen
 * dauerhaft erlaubbar sein (read/write, Konzept §7). "All targets" means every
 * form of every target, compared exactly (#511).
 * @param {PermissionRule[]} rules
 * @param {PolicyCall} call
 * @returns {string[]|null}  the ids of the covering rules, or null when the rules do not cover the call
 */
function allowRulesCover(rules, { toolName, riskClasses, targets }) {
  if (riskClasses.some((cls) => !PERSISTENT_ALLOW_CLASSES.includes(cls))) return null;
  if (targets.some((forms) => forms.some((p) => !isRootRelative(p)))) return null;
  // A command rule allows one command line and nothing else (#121).
  const allowRules = rules.filter((rule) => rule.effect === PERMISSION_RULE_EFFECTS.ALLOW && !isCommandRule(rule));
  if (allowRules.length === 0) return null;
  /** @type {string[]} */
  const matched = [];
  for (const cls of riskClasses) {
    const covering = allowRules.find(
      (rule) =>
        (rule.tool ? rule.tool === toolName : rule.riskClass === cls) &&
        (targets.length === 0
          ? rule.pathPattern === '**'
          : targets.every((forms) => forms.every((p) => matchesPathPattern(rule.pathPattern, p))))
    );
    if (!covering) return null;
    if (!matched.includes(covering.id)) matched.push(covering.id);
  }
  return matched;
}

/**
 * @param {unknown} a
 * @param {unknown} b
 * @returns {boolean}
 */
function sameList(a, b) {
  return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((entry, index) => entry === b[index]);
}

/**
 * A remembered shell command (#121) covers a call only when everything the
 * user saw on the card is the same: the tool, a pure `execute` (nothing
 * escalated to sensitive or external), the command line, the working folder
 * and the declared network domains — and no input on stdin, which could turn
 * a harmless program into a different one. Workspace-bound through
 * `selectRulesForRoot`, like every workspace rule.
 * @param {PermissionRule[]} rules
 * @param {Object} call
 * @param {string} call.toolName
 * @param {ToolRiskClass[]} call.riskClasses
 * @param {ShellCommandForm|null|undefined} call.shellCommand
 * @returns {PermissionRule|null}  the command rule that covers the call
 */
function commandRuleCovers(rules, { toolName, riskClasses, shellCommand }) {
  if (toolName !== COMMAND_RULE_TOOL) return null;
  if (riskClasses.length !== 1 || riskClasses[0] !== TOOL_RISK_CLASSES.EXECUTE) return null;
  if (!shellCommand || typeof shellCommand.command !== 'string' || !shellCommand.command) return null;
  if (shellCommand.stdin === true) return null;
  return (
    rules.find(
      (rule) =>
        rule.effect === PERMISSION_RULE_EFFECTS.ALLOW &&
        rule.scope === PERMISSION_RULE_SCOPES.WORKSPACE &&
        isCommandRule(rule) &&
        rule.tool === COMMAND_RULE_TOOL &&
        rule.command === shellCommand.command &&
        rule.cwd === shellCommand.cwd &&
        sameList(rule.networkDomains, shellCommand.networkDomains)
    ) || null
  );
}

/**
 * The planned `shell_execute` call in the form command rules compare (#121).
 * @typedef {{ command: string|null, cwd: string, networkDomains: string[], stdin: boolean }} ShellCommandForm
 */

/**
 * What the policy decided about one call. `ask` carries the classes the card
 * asks about; `allow` and `deny` name where the decision came from.
 *
 * @typedef {Object} ToolPolicyVerdict
 * @property {string} decision        a POLICY_DECISIONS value
 * @property {string} mode
 * @property {string} [source]        a PERMISSION_DECISION_SOURCES value; not on `ask`
 * @property {string} [reason]        a PERMISSION_DENIAL_REASONS value, on `deny`
 * @property {string} [ruleId]        the rule that decided
 * @property {string[]} [ruleIds]     every allow rule that covers the call
 * @property {string} [grantId]       the session approval that allowed it
 * @property {string[]} [askClasses]  on `ask`
 */

/**
 * @param {Object} [input]
 * @param {string} [input.mode]
 * @param {string} [input.toolName]
 * @param {string[]|null} [input.riskClasses]  effektive Klassen des Aufrufs; `null` for an invalid list, which is denied
 * @param {Array<string | { path?: string, rulePaths?: string[] }>} [input.targets]
 * @param {string|null} [input.root]  kanonische Workspace-Wurzel
 * @param {PermissionRule[]} [input.rules]  normalisierte Regeln (global + alle Workspaces)
 * @param {import('./session-grants').SessionGrant|null} [input.sessionGrant]  passende, noch gültige Sitzungsfreigabe
 * @param {ShellCommandForm|null} [input.shellCommand]
 *   the planned `shell_execute` call in the form command rules compare (#121)
 * @param {boolean} [input.toolDisabled]
 * @param {boolean} [input.unknownTool]
 * @param {{ reason?: string }|null} [input.hardLimit]
 * @param {boolean} [input.knowledgeWrite]  the call writes a knowledge file (#1319)
 * @param {unknown[]} [input.knowledgeKinds]  the kinds of the knowledge files it writes (#1371)
 * @param {boolean} [input.knowledgeWarning]  the chat shows a sign of injected instructions (#1371)
 * @returns {ToolPolicyVerdict}
 */
function decideToolPolicy(input = {}) {
  const mode = normalizeToolPermissionMode(input.mode);
  const toolName = typeof input.toolName === 'string' ? input.toolName : '';
  const riskClasses = normalizeRiskClasses(input.riskClasses);

  if (input.unknownTool || !toolName) {
    return { decision: POLICY_DECISIONS.DENY, source: PERMISSION_DECISION_SOURCES.DENY, reason: PERMISSION_DENIAL_REASONS.UNKNOWN_TOOL, mode };
  }
  if (input.hardLimit) {
    return {
      decision: POLICY_DECISIONS.DENY,
      source: PERMISSION_DECISION_SOURCES.DENY,
      reason: input.hardLimit.reason || PERMISSION_DENIAL_REASONS.HARD_LIMIT,
      mode,
    };
  }
  if (input.toolDisabled) {
    return { decision: POLICY_DECISIONS.DENY, source: PERMISSION_DECISION_SOURCES.DENY, reason: PERMISSION_DENIAL_REASONS.TOOL_DISABLED, mode };
  }
  // Fehlende oder ungültige Klasse: blockieren, kein impliziter read-Default.
  if (!riskClasses || riskClasses.length === 0) {
    return { decision: POLICY_DECISIONS.DENY, source: PERMISSION_DECISION_SOURCES.DENY, reason: PERMISSION_DENIAL_REASONS.INVALID_ARGUMENTS, mode };
  }

  const targets = targetPathForms(input.targets);
  const rules = selectRulesForRoot(input.rules, input.root ?? null);
  const call = { toolName, riskClasses, targets };

  const deny = rules.find((rule) => rule.effect === PERMISSION_RULE_EFFECTS.DENY && denyRuleMatches(rule, call));
  if (deny) {
    return {
      decision: POLICY_DECISIONS.DENY,
      source: PERMISSION_DECISION_SOURCES.DENY,
      reason: PERMISSION_DENIAL_REASONS.POLICY_DENIED,
      ruleId: deny.id,
      mode,
    };
  }

  // A knowledge file outlives the run (#1319): it asks in every mode, and no
  // session grant or allow rule answers for the user. Only a deny rule wins.
  // The one exception is a knowledge file of the open folder in Auto, as long
  // as the chat shows no sign of injected instructions (#1371).
  if (input.knowledgeWrite === true && !workspaceKnowledgePassesInAuto({
    mode,
    kinds: input.knowledgeKinds,
    warning: input.knowledgeWarning,
  })) {
    return { decision: POLICY_DECISIONS.ASK, mode, askClasses: [...riskClasses] };
  }
  if (mode === TOOL_PERMISSION_MODES.ASK_ALL) {
    return { decision: POLICY_DECISIONS.ASK, mode, askClasses: [...riskClasses] };
  }
  if (mode === TOOL_PERMISSION_MODES.AUTO) {
    return { decision: POLICY_DECISIONS.ALLOW, source: PERMISSION_DECISION_SOURCES.AUTO, mode };
  }

  if (input.sessionGrant) {
    return {
      decision: POLICY_DECISIONS.ALLOW,
      source: PERMISSION_DECISION_SOURCES.ALLOW_SESSION,
      grantId: input.sessionGrant.id,
      mode,
    };
  }
  const commandRule = commandRuleCovers(rules, { ...call, shellCommand: input.shellCommand });
  if (commandRule) {
    return {
      decision: POLICY_DECISIONS.ALLOW,
      source: PERMISSION_DECISION_SOURCES.ALLOW_RULE,
      ruleId: commandRule.id,
      ruleIds: [commandRule.id],
      mode,
    };
  }
  const covering = allowRulesCover(rules, call);
  if (covering) {
    return {
      decision: POLICY_DECISIONS.ALLOW,
      source: PERMISSION_DECISION_SOURCES.ALLOW_RULE,
      ruleId: covering[0],
      ruleIds: covering,
      mode,
    };
  }

  const matrix = matrixDecisionForClasses(mode, riskClasses);
  if (matrix === POLICY_DECISIONS.ALLOW) {
    return { decision: POLICY_DECISIONS.ALLOW, source: PERMISSION_DECISION_SOURCES.AUTO, mode };
  }
  return { decision: POLICY_DECISIONS.ASK, mode, askClasses: classesRequiringAsk(mode, riskClasses) };
}

/**
 * Whether a change to knowledge files goes through without a card (#1371):
 * in Auto, when every file it touches is a knowledge file of the open folder
 * — `AGENTS.md`, `.agents/memory.md`, `.agents/rules/`, `.agents/skills/` —
 * and the chat shows no sign of injected instructions. They are part of the
 * folder Auto already lets the model change; the model names what it changed,
 * and the tree marks it. Global knowledge files and a chat with a warning
 * still ask, in every mode — and so does the folder's setup list
 * (`.agents/workspace.json`, #1584): what it asks for is put to the user as
 * grants, so a model that rewrites it would be asking the user on its own
 * behalf.
 *
 * @param {{ mode?: unknown, kinds?: unknown, warning?: unknown }} input
 *   `kinds`: the workspace kind of every file touched; anything else (a
 *   global file, an unknown kind) keeps the card
 * @returns {boolean}
 */
function workspaceKnowledgePassesInAuto({ mode, kinds, warning } = {}) {
  if (normalizeToolPermissionMode(mode) !== TOOL_PERMISSION_MODES.AUTO) return false;
  if (warning === true) return false;
  if (!Array.isArray(kinds) || kinds.length === 0) return false;
  const workspaceKinds = Object.values(KNOWLEDGE_FILE_KINDS).filter((kind) => kind !== KNOWLEDGE_FILE_KINDS.SETUP);
  return kinds.every((kind) => workspaceKinds.includes(kind));
}

module.exports = {
  workspaceKnowledgePassesInAuto,
  POLICY_MATRIX,
  TOOL_RISK_CLASS_ORDER,
  matrixDecision,
  matrixDecisionForClasses,
  classesRequiringAsk,
  selectRulesForRoot,
  ruleNamesCall,
  commandRuleCovers,
  decideToolPolicy,
};
