/**
 * UI-Präferenzen-Persistenz.
 *
 * @typedef {import('../../shared/contracts/settings').UiPrefs} UiPrefs
 *
 * @typedef {Object} UiPrefsStorePort
 * @property {() => Promise<UiPrefs>} readUIPrefs
 * @property {(updater: (prefs: UiPrefs) => UiPrefs|Promise<UiPrefs>, options?: {
 *   confirmations?: Record<string, unknown>,
 *   scopeConfirmations?: Array<{ root: string, tool: string, receipt: unknown }>,
 * }) => Promise<UiPrefs>} updateUIPrefs
 *   `confirmations`: the receipts for execution tools switched on, keyed by preference (#1104);
 *   `scopeConfirmations`: the same for one switched on for a single workspace, bound to its root (#1581)
 * @property {(known: { roots: string[], last?: string|null, globalRuleKeys?: string[] }) => Promise<UiPrefs>} moveKitIntoWorkspaces
 *   once, at the start: the switches for every workspace go into the known ones (#1696)
 */

module.exports = {};
