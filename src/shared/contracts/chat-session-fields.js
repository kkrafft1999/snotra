'use strict';

/**
 * The fields a chat keeps of its own settings (#211, #725), as the history
 * stores them: normalized here once for the store and for the session
 * settings that read them back (#982).
 */

const { TOOL_PERMISSION_MODES } = require('./tool-permissions');
const { normalizeReasoningLevel } = require('./reasoning');
const { clampHistoryCharLimit } = require('./settings');

/** @type {readonly string[]} */
const TOOL_PERMISSION_MODE_VALUES = Object.freeze(Object.values(TOOL_PERMISSION_MODES));

/**
 * Modell und Freigabemodus eines Chats (Issue #211). Beides ist optional: Ein
 * Verlauf aus einer aelteren Version kennt die Felder nicht, und ein Chat ohne
 * eigene Wahl soll auch keine bekommen — er faellt auf den Standard zurueck.
 *
 * @param {unknown} raw
 */
function chatModelPresetIdForStore(raw) {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  return trimmed ? trimmed.slice(0, 128) : undefined;
}

/**
 * Nur die drei bekannten Modi. Ein unbekannter Wert wird verworfen statt auf
 * `smart` normalisiert: „nichts gespeichert“ und „ausdruecklich intelligent“
 * sind derselbe Lauf, aber nicht dieselbe Aussage — und ein zugespielter Wert
 * darf hier auf keinen Fall zu einer Freigabe werden.
 *
 * @param {unknown} raw
 */
function chatToolPermissionModeForStore(raw) {
  if (typeof raw !== 'string') return undefined;
  return TOOL_PERMISSION_MODE_VALUES.includes(raw) ? raw : undefined;
}

/**
 * The chat's reasoning level (#725), optional like the two above. Whether the
 * model takes it is decided when a round starts, not here.
 *
 * @param {unknown} raw
 */
function chatReasoningEffortForStore(raw) {
  return normalizeReasoningLevel(raw);
}

/**
 * The chat's own history budget in characters (#1555), optional like the
 * three above: a chat that never set one follows `historyCharLimit` from the
 * preferences, and that in turn the provider's default. The value is clamped
 * to the same bounds the preference has, so a chat cannot carry a budget the
 * settings would refuse.
 *
 * @param {unknown} raw
 */
function chatHistoryBudgetForStore(raw) {
  return clampHistoryCharLimit(raw);
}

module.exports = {
  chatHistoryBudgetForStore,
  chatModelPresetIdForStore,
  chatToolPermissionModeForStore,
  chatReasoningEffortForStore,
};
