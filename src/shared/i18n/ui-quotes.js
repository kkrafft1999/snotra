'use strict';

/**
 * Menu paths quoted in model-facing text (issue #294, part of #277).
 *
 * The model names a settings page so the user can find it — "the user can
 * enable it under …". The sentence around that goes to the model and stays
 * English (#276); only the quotation follows the interface language, because
 * an English interface has no list called "Ausstattung › Befehle".
 *
 * A path is assembled from the **same catalogue entries as the navigation
 * itself**, never from a second list of its own. Rename a settings page and
 * the quotation moves with it; a list kept alongside would quietly drift. The
 * paths are in `contracts/places.js`, next to what opens there (#1696).
 */

const { translate } = require('./index');
const { MENU_PATHS } = require('../contracts/places');

/** The separator of the settings navigation. The same glyph in both languages. */
const MENU_SEPARATOR = ' › ';

/**
 * One path in one language, e.g. `Kit › Global › Commands` / `Ausstattung › Global › Befehle`.
 *
 * @param {string} locale
 * @param {string} name
 */
function menuPath(locale, name) {
  const keys = MENU_PATHS[name];
  if (!keys) return name;
  return keys.map((key) => translate(locale, key)).join(MENU_SEPARATOR);
}

/**
 * Replaces every `{menu:…}` and `{label:…}` in a text. Used on the app's own
 * strings and on the system skills — never on a folder skill, which is someone
 * else's text, and never on a tool result, which is data.
 *
 * An unknown name is left standing rather than swallowed: a visible
 * `{menu:settings.tulls}` is found, an empty gap in a sentence is not.
 *
 * @param {string} locale
 * @param {string} text
 * @returns {string}
 */
function fillUiQuotes(locale, text) {
  if (typeof text !== 'string') return text;
  if (!text.includes('{menu:') && !text.includes('{label:')) return text;
  return text
    .replace(/\{menu:([\w.]+)\}/g, (whole, name) => (MENU_PATHS[name] ? menuPath(locale, name) : whole))
    .replace(/\{label:([\w.]+)\}/g, (whole, key) => {
      const value = translate(locale, key);
      return value === key ? whole : value;
    });
}

module.exports = {
  MENU_PATHS,
  MENU_SEPARATOR,
  fillUiQuotes,
  menuPath,
};
