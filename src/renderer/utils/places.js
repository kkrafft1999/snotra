// How the interface names a place (#1696): a page of the settings or a list
// of the kit, with the words of the navigation itself. What opens there is
// in `contracts/places.js`.

import contracts from '../generated/contracts.js';
import { t } from '../i18n.js';

const { MENU_PATHS } = contracts;

/** "Kit › Global › Commands"; empty for a name nobody knows any more. */
export function menuName(menu) {
  return (MENU_PATHS[menu] ?? []).map((key) => t(key)).join(' › ');
}

/** @param {import('../../shared/contracts/places').Place} place */
export const placeName = (place) => menuName(place.menu);

/** "Models and keys": a page of the settings, by itself. */
export const settingsPageName = (panel) => t(`settings.nav.${panel}`);
