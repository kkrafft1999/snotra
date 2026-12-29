// Switching a skill on or off (#1691, #1708): in its list, on the card on which
// Snotra asks for one, and below the message that called one with "/name".

import contracts from '../generated/contracts.js';

const { SKILL_SOURCES, SKILL_STATUS } = contracts;

/** The whole selection is sent, with this one name changed: main binds it to the level the skill stands in. */
export async function switchSkill(api, name, enabled) {
  const catalog = await api.getSkillCatalog();
  const on = new Set((catalog?.skills ?? []).filter((skill) => skill.status === SKILL_STATUS.ACTIVE).map((skill) => skill.name));
  if (enabled) on.add(name);
  else on.delete(name);
  const prefs = await api.setUIPrefs({ activeSkills: [...on] });
  return { ok: Boolean(prefs) && !prefs.error, error: prefs?.error };
}

/** A skill of the open folder that is off: the only kind a workspace switches one by one. */
export function isOffInFolder(skill) {
  return skill?.source === SKILL_SOURCES.WORKSPACE_AGENTS && skill.status === SKILL_STATUS.AVAILABLE;
}

/**
 * Switches a skill of the open folder on for this workspace. A global one of
 * the same name is left alone: its switch would reach every workspace.
 */
export async function switchOnInFolder(api, name) {
  const catalog = await api.getSkillCatalog();
  const skill = (catalog?.skills ?? []).find((entry) => entry.name === name && entry.source === SKILL_SOURCES.WORKSPACE_AGENTS);
  if (skill?.status === SKILL_STATUS.ACTIVE) return { ok: true };
  if (!isOffInFolder(skill)) return { ok: false };
  return switchSkill(api, name, true);
}
