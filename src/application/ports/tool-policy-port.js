/**
 * ToolPolicy-Port (Issue #66, Konzept §7): liefert dem Core den aktuellen
 * Berechtigungsstand — Modus, Regeln, sensible Pfadmuster und eine
 * Versionskennung, an die Freigaben gebunden werden.
 *
 * Woher der Stand kommt (signierte Policy-Datei, Fail-safe bei
 * Manipulation) ist Sache des Adapters im Main-Prozess.
 */

/**
 * @typedef {Object} ToolPolicySnapshot
 * @property {import('../../shared/contracts/tool-permissions').ToolPermissionMode} mode
 * @property {Array<import('../../shared/contracts/tool-permissions').PermissionRule>} rules  normalisierte Regeln aller Geltungsbereiche
 * @property {string[]} sensitivePathPatterns
 * @property {string} policyVersion  ändert sich bei jeder Regel-/Modusänderung
 * @property {string} [rulesVersion]  changes with the rules, the sensitive
 *   paths and the integrity state — but not with the mode. Session approvals
 *   are bound to it, next to the mode, so that another chat taking the screen
 *   does not void the approvals of a run in the background (#320).
 * @property {'ok'|'unsigned'|'invalid'|'missing'} [integrity]
 * @property {boolean} [encryptionAvailable]
 * @property {Object<string, string[]>} [workspaceHosts]  root → hosts a connection card kept open for
 *   that workspace (#946)
 * @property {string[]} [globalHosts]  hosts kept open in every workspace (#1119)
 * @property {Object<string, Array<{ path: string, file?: true, write?: true }>>} [workspaceReadFolders]  root → files
 *   and folders outside it the file tools and the sandbox may read without a card (#1461), `write` also change (#1519)
 * @property {Array<{ path: string, file?: true, write?: true }>} [globalReadFolders]  the same, for every workspace (#1461)
 * @property {Object<string, string[]>} [workspaceProgramPaths]  root → the programs it allows for itself, by path
 *   alone, to count their use (#1686)
 */

/**
 * @typedef {Object} ToolPolicyPort
 * @property {(options?: { chatId?: string|null }) => Promise<ToolPolicySnapshot>} read
 *   `chatId` names the chat the run belongs to; `mode` is then that chat's mode,
 *   not necessarily the one of the chat on screen (#320).
 */

module.exports = {};
