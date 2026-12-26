// What a workspace does with the global things (#1696): the switches on top of
// its lists. The memory, the rules and the skills are used as a whole or not
// at all; what always holds — grants, blocks — is one line with a lock. Either
// way the global list itself is one click away, and never shown a second time.

import contracts from '../generated/contracts.js';
import { t, tPlural } from '../i18n.js';
import { LOCK_ICON } from './reach-items.js';

const { KNOWLEDGE_REF_KINDS, WORKSPACE_SETTING_KEYS } = contracts;

/** *View*: the global list, in the preview. */
const viewLink = (context, kind) => ({
  label: t('fileView.global.view'),
  beside: true,
  async run() {
    await context.openKnowledge?.({ kind, source: 'user', name: '' });
    return { ok: true };
  },
});

/** Sets a switch of this workspace; as everywhere, it keeps no value of its own. */
export function setSwitch({ api, workspaceRoot }, key, value, base) {
  return api.setWorkspaceSetting({ root: workspaceRoot, key, value: value === base ? null : value });
}

/** The switch for one kind of global knowledge. */
function useGlobal(context, { kind, key, on, base, count, off = '' }) {
  const name = t(`fileView.global.use.${kind}`);
  return {
    key: `global:${kind}`,
    name,
    plainName: true,
    description: on ? count : off || t(`fileView.global.use.${kind}.off`),
    on,
    switchLabel: name,
    toggle: (value) => setSwitch(context, key, value, base),
    links: [viewLink(context, kind)],
  };
}

/** @param {{ enabled: boolean, enabledHere?: boolean, entries: any[] }} scope  the global memory, as main reports it */
export function useGlobalMemory(context, scope) {
  return useGlobal(context, {
    kind: KNOWLEDGE_REF_KINDS.MEMORY,
    key: WORKSPACE_SETTING_KEYS.GLOBAL_MEMORY,
    on: (scope.enabledHere ?? scope.enabled) !== false,
    base: scope.enabled !== false,
    count: scope.entries?.length ? tPlural('fileView.global.memory.count', scope.entries.length) : t('fileView.global.memory.none'),
  });
}

/** Whether Snotra may remember things unasked here, in either memory. */
export function selfMemory(context, state) {
  const on = (state.selfEnabledHere ?? state.selfEnabled) !== false;
  const name = t('fileView.global.self');
  return {
    key: 'self',
    name,
    description: t(on ? 'fileView.global.self.on' : 'fileView.global.self.off'),
    on,
    switchLabel: name,
    toggle: (value) => setSwitch(context, WORKSPACE_SETTING_KEYS.SELF_MEMORY, value, state.selfEnabled !== false),
  };
}

/**
 * The global rules and the global `AGENTS.md`. The settings' own switch over
 * the rules never reached that file, so the line says when it still goes along.
 *
 * @param {{ level: object, agents: object[], sent: boolean }} rules  the global level, the global files, and whether they go along
 */
export function useGlobalRules(context, { level, agents, sent }) {
  const files = level.files.filter((rule) => rule.on !== false && !rule.shadowed).length;
  const parts = [
    ...(agents.length ? ['AGENTS.md'] : []),
    ...(files || !agents.length ? [tPlural('fileView.global.rules.count', files)] : []),
  ];
  const on = (level.enabledHere ?? level.enabled) !== false;
  return useGlobal(context, {
    kind: KNOWLEDGE_REF_KINDS.RULES,
    key: WORKSPACE_SETTING_KEYS.GLOBAL_RULES,
    on,
    base: level.enabled !== false,
    count: parts.join(' · '),
    off: !on && agents.length && sent && level.workspace !== false ? t('fileView.global.rules.onlyAgents') : '',
  });
}

/** @param {number} count  the user's own skills that are in use */
export function useGlobalSkills(context, { on, count }) {
  return useGlobal(context, {
    kind: KNOWLEDGE_REF_KINDS.SKILLS,
    key: WORKSPACE_SETTING_KEYS.GLOBAL_SKILLS,
    on,
    base: true,
    count: tPlural('fileView.global.skills.count', count),
  });
}

/**
 * That the global grants hold here as well, with how many there are: nothing
 * to switch, so a lock instead. Null where there are none.
 *
 * @param {string} kind  the list they stand in
 * @param {string[]} counts  what there is, in words
 */
export function alsoHere(context, kind, counts) {
  if (counts.length === 0) return null;
  return {
    key: `also:${kind}`,
    name: t(`fileView.global.also.${kind}`),
    plainName: true,
    description: counts.join(' · '),
    on: null,
    icon: LOCK_ICON,
    links: [viewLink(context, kind)],
  };
}

/**
 * A level of this workspace that was switched off as a whole before #1696: it
 * is said, with the way back, and never offered anew.
 */
export function switchedOffBefore(context, { key, name, base }) {
  return {
    key: `before:${key}`,
    name,
    plainName: true,
    description: t('fileView.global.before'),
    on: false,
    switchLabel: name,
    toggle: () => setSwitch(context, key, true, base),
  };
}
