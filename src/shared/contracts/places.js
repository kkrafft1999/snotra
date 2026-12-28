'use strict';

/**
 * Where the user finds something (#1696): a page of the settings, which are
 * about the app itself, or a list of the kit — this workspace's or the global
 * one. A place is named by its menu path (`MENU_PATHS`), so that a sentence, a
 * link and the thing that opens can never mean three different places.
 */

const { listOfKind } = require('./knowledge-ref');
const { SKILL_SOURCES } = require('./skills');
const { WORKSPACE_KINDS, furnishingKindOfTool, workspaceKindOf } = require('./workspace-kinds');

/**
 * @typedef {Object} Place
 * @property {string} menu  a name in `MENU_PATHS`
 * @property {string} [panel]  the page of the settings that shows it
 * @property {string} [target]  the heading that page opens on
 * @property {import('./knowledge-ref').KnowledgeRef} [list]  the list of the kit that shows it
 */

/** The kinds the kit calls by the word for what they hold. @type {Readonly<Record<string, string>>} */
const KIND_NAME_KEYS = Object.freeze({ memory: 'workspaceList.own.memory', rules: 'workspaceList.own.rules', skill: 'workspaceList.kit.skills' });

/** The catalogue entry that names a kind of the kit. @param {string} id */
const kindNameKey = (id) => KIND_NAME_KEYS[id] || `workspaceKind.${id}.name`;

const KIT = 'workspacePage.title';
const SETTINGS = 'settings.title';

/**
 * Every path that is quoted anywhere, as the chain of catalogue keys that
 * spells it out — the same entries as the navigation itself.
 *
 * @type {Readonly<Record<string, readonly string[]>>}
 */
const MENU_PATHS = Object.freeze({
  settings: [SETTINGS],
  'settings.general': [SETTINGS, 'settings.nav.general'],
  'settings.general.skillSuggestions': [SETTINGS, 'settings.nav.general', 'settings.skills.suggestion.label'],
  'settings.models': [SETTINGS, 'settings.nav.models'],
  'settings.keys': [SETTINGS, 'settings.nav.keys'],
  'settings.remote': [SETTINGS, 'settings.nav.remote'],
  kit: [KIT],
  ...Object.fromEntries(WORKSPACE_KINDS.map(({ id }) => [`kit.${id}`, [KIT, kindNameKey(id)]])),
  ...Object.fromEntries(WORKSPACE_KINDS.filter(({ id }) => listOfKind(id, 'user'))
    .map(({ id }) => [`kit.global.${id}`, [KIT, 'kitPanel.level.global', kindNameKey(id)]])),
});

/** @param {string} panel @param {string} [target] @returns {Place} */
const page = (panel, target) => Object.freeze({ menu: `settings.${panel}`, panel, ...(target ? { target } : {}) });

/**
 * A kind's list in this workspace, or the global one where the kind has one.
 *
 * @param {string} kindId
 * @param {'workspace'|'user'} [level]
 * @returns {Place}
 */
function kitPlace(kindId, level = 'workspace') {
  const list = listOfKind(kindId, level) || listOfKind(kindId, 'workspace');
  if (!list) throw new Error(`There is no list for ${kindId}`);
  return { menu: `kit.${list.source === 'user' ? 'global.' : ''}${kindId}`, list };
}

/** The pages of the settings that something leads to. */
const PLACES = Object.freeze({
  MODELS: page('models'),
  WEB_SEARCH_KEYS: page('keys', 'heading-web-search'),
  IMAGE_MODEL: page('models', 'heading-image-generation'),
  REMOTE: page('remote'),
});

/** The list of this workspace a tool is switched in. @param {{ name?: unknown, mcp?: boolean }} tool */
function placeOfTool({ name, mcp = false }) {
  return kitPlace(mcp ? 'mcp' : workspaceKindOf(furnishingKindOfTool(name)) || 'files');
}

/** The list a skill stands in: its folder's, or the global one. @param {unknown} source */
const placeOfSkill = (source) => kitPlace('skill', source === SKILL_SOURCES.WORKSPACE_AGENTS ? 'workspace' : 'user');

module.exports = { MENU_PATHS, PLACES, kindNameKey, kitPlace, placeOfSkill, placeOfTool };
