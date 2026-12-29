// The skills of one level in the preview (#1691, #1696): the workspace's or
// the global ones, in the list of `list-view.js`.
//
// What is in the list is used. One that only lies there — it came with the
// folder, or was never switched on — stands below with *Add*: a skill is
// somebody else's text until the user takes it. A workspace uses the global
// ones as a whole or not at all; the switch stands on top of its own list. A
// single one that was set apart for a workspace before (#1581) is still said
// there, with the way back.

import contracts from '../generated/contracts.js';
import { t, tMessage } from '../i18n.js';
import { inUse, notUsed } from './knowledge-items.js';
import { switchSkill } from '../utils/skill-switch.js';
import { createListView } from './list-view.js';
import { GLOBE_ICON } from './reach-items.js';
import { useGlobalSkills } from './room-switches.js';

const { KNOWLEDGE_REF_KINDS, WORKSPACE_SETTING_KEYS } = contracts;

const FOLDER = 'workspace-agents';
const SYSTEM = 'system';

async function read(api) {
  const [catalog, config] = await Promise.all([
    api.getSkillCatalog(),
    api.getChatConfiguration?.({ invokedSkills: [], scope: 'workspace' }),
  ]);
  const scopes = new Map((config?.skills ?? []).map((skill) => [skill.name, skill.scope]));
  // Whether this workspace uses the global ones (#1696).
  const usesGlobal = config?.workspaceSettings?.knowledge?.[WORKSPACE_SETTING_KEYS.GLOBAL_SKILLS]?.effective !== false;
  return { skills: catalog?.skills ?? [], scopes, usesGlobal };
}

function usable(skill) {
  return skill.status === 'active' || skill.status === 'available';
}

/**
 * A global skill that differs here, in the folder's list: the switch is what it
 * is in this workspace. Flipping it makes it as everywhere again, so it leaves
 * the list — with a line that says so, and the way back.
 */
function differingItem(context, skill, scope) {
  const { api, workspaceRoot } = context;
  const set = (choice) => api.setWorkspaceScope({ root: workspaceRoot, kind: 'skills', names: [skill.name], scope: choice });
  return {
    key: `here:${skill.name}`,
    name: skill.name,
    description: skill.description,
    lines: [t(scope === 'here' ? 'fileView.skills.onHereOnly' : 'fileView.skills.offHere')],
    on: scope === 'here',
    switchLabel: t('fileView.skills.switchHere', { name: skill.name }),
    open: skill.source === SYSTEM ? null : () => context.openKnowledge?.({ kind: KNOWLEDGE_REF_KINDS.SKILL, source: skill.source, name: skill.name }),
    async toggle() {
      const answer = await set('inherit');
      return answer?.ok
        ? { ok: true, said: () => t('fileView.skills.backToEverywhere', { name: skill.name }), undo: () => set(scope) }
        : answer;
    },
  };
}

/** That Snotra can't read a skill, and why. */
function unreadable(skill) {
  const reason = typeof skill.detail === 'string' ? skill.detail : skill.detail && tMessage(skill.detail);
  return reason ? t('fileView.skills.unreadable', { reason }) : t('workspacePage.state.invalid');
}

/**
 * A skill of the workspace is on or off, and nothing else (#1708): its switch
 * says whether Snotra may use it on its own. The trash is a matter of its own.
 */
function switched({ name, used, readable, use, trash }) {
  return {
    on: used,
    disabled: !readable,
    switchLabel: t('fileView.skills.switchHere', { name }),
    toggle: use,
    remove: trash,
    removeLabel: t('fileView.knowledge.trash'),
    confirm: t('fileView.knowledge.trash.ask'),
    confirmLabel: t('fileView.knowledge.trash'),
  };
}

function itemOf(context, skill, dirs) {
  const { api } = context;
  const own = skill.source !== SYSTEM;
  const used = skill.status === 'active';
  const use = (enabled) => switchSkill(api, skill.name, enabled);
  const trash = own ? async () => {
    const answer = await api.deleteSkill({ source: skill.source, name: skill.name });
    return answer?.ok ? { ok: true, said: () => t('fileView.skills.deleted', { name: skill.name }) } : answer;
  } : null;
  const life = skill.source === FOLDER
    ? switched({ name: skill.name, used, readable: usable(skill), use, trash })
    // What cannot be read has nothing to add, and stands where the sign leads.
    : inUse({ name: skill.name, used: used || !usable(skill), use, trash });
  const lines = [];
  if (!own) lines.push(t('fileView.skills.system'));
  if (skill.status === 'shadowed') lines.push(t('settings.rules.state.shadowed'));
  // Where the headline does not say it: a skill from a second folder.
  if (own && skill.source !== FOLDER && dirs > 1) lines.push(skill.path);
  return {
    key: `${skill.source}:${skill.name}`,
    name: skill.name,
    description: skill.description,
    alert: skill.status === 'invalid' ? unreadable(skill) : '',
    lines,
    // One that comes with the app is not the user's to open or to delete.
    open: own ? () => context.openKnowledge?.({ kind: KNOWLEDGE_REF_KINDS.SKILL, source: skill.source, name: skill.name }) : null,
    ...life,
    // A sign beside the bin, as with every other thing of a workspace.
    tools: skill.source === FOLDER && used ? [{
      icon: GLOBE_ICON,
      label: t('workspacePage.menu.promote'),
      // Main asks with its own dialog (#764).
      run: async () => {
        const answer = await api.makeSkillGlobal(skill.name);
        return answer?.ok ? answer : { ...answer, cancelled: !answer?.error };
      },
    }] : [],
  };
}

const inList = (skill) => skill.status === 'active' || !usable(skill);

export const skillsView = createListView({
  id: 'skills',
  kind: KNOWLEDGE_REF_KINDS.SKILLS,
  prefix: 'skills',

  async load(context) {
    const { api, knowledge } = context;
    const { skills, scopes, usesGlobal } = await read(api);
    const room = knowledge.source === 'workspace';
    const level = skills.filter((skill) => (skill.source === FOLDER) === room);
    // The user's own first, what comes with the app last.
    level.sort((a, b) => Number(a.source === SYSTEM) - Number(b.source === SYSTEM) || a.name.localeCompare(b.name));
    const dirs = new Set(level.filter((skill) => skill.source !== SYSTEM).map((skill) => skill.source)).size;
    const items = (skills) => skills.map((skill) => itemOf(context, skill, dirs));
    // A workspace has one list, each skill with its switch; the global one tells what is used from what only lies there.
    const own = room ? level : level.filter(inList);
    const unused = room ? [] : level.filter((skill) => !inList(skill));
    const differing = room ? skills.filter((skill) => skill.source !== FOLDER && ['here', 'offHere'].includes(scopes.get(skill.name))) : [];
    const global = skills.filter((skill) => skill.source !== FOLDER && skill.source !== SYSTEM && skill.status === 'active').length;
    return {
      sections: [
        ...(room ? [{ key: 'switches', title: t('fileView.global.switches'), items: [useGlobalSkills(context, { on: usesGlobal, count: global })] }] : []),
        { key: 'own', own: true, title: room ? t('fileView.skills.own') : '', about: room && own.length ? t('fileView.skills.own.about') : '', items: items(own), empty: t('fileView.skills.empty') },
        ...notUsed(items(unused), t('fileView.skills.unused.user')),
        { key: 'differing', title: t('fileView.skills.differing'), items: differing.map((skill) => differingItem(context, skill, scopes.get(skill.name))) },
      ],
      // A folder is watched; one that is not, or sits on a network drive, is read again by hand.
      actions: [{
        label: t('settings.skills.reload'),
        async run() {
          const answer = await api.reloadSkills();
          return Array.isArray(answer?.skills) ? { ok: true, said: () => t('fileView.skills.reloaded') } : { ok: false };
        },
      }],
    };
  },

  create: {
    placeholder: 'meeting-protocol',
    descriptionLabel: 'fileView.skills.new.description',
    descriptionPlaceholder: 'fileView.skills.new.description.placeholder',
    async run(context, { name, description }) {
      const level = context.knowledge.source;
      const answer = await context.api.newSkill({ level, name, description });
      if (!answer?.ok) return answer;
      // Written by hand a moment ago: it is meant to be used.
      await switchSkill(context.api, name, true);
      await context.openKnowledge?.({ kind: KNOWLEDGE_REF_KINDS.SKILL, source: level === 'workspace' ? FOLDER : 'user-snotra', name });
      return answer;
    },
  },
});
