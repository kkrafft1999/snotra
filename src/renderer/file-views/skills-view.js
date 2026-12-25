// The skills of one level in the preview (#1691): the folder's or the global
// ones, in the list of `list-view.js`.
//
// The switch is the one of Settings › Skills: a global skill switched off is
// off in every workspace. What this workspace does differently (#1581) stands
// under the skill, with the way to change it; the folder's list shows those
// global skills as well, so that it says all that is different here.

import contracts from '../generated/contracts.js';
import { t, tMessage } from '../i18n.js';
import { createListView } from './list-view.js';

const { KNOWLEDGE_REF_KINDS } = contracts;

const FOLDER = 'workspace-agents';
const SYSTEM = 'system';

async function read(api) {
  const [catalog, config] = await Promise.all([
    api.getSkillCatalog(),
    api.getChatConfiguration?.({ invokedSkills: [], scope: 'workspace' }),
  ]);
  const scopes = new Map((config?.skills ?? []).map((skill) => [skill.name, skill.scope]));
  return { skills: catalog?.skills ?? [], scopes };
}

/** The switch: the whole selection is sent, with this one name changed. */
async function switchSkill(api, name, enabled) {
  const catalog = await api.getSkillCatalog();
  const on = new Set((catalog?.skills ?? []).filter((skill) => skill.status === 'active').map((skill) => skill.name));
  if (enabled) on.add(name);
  else on.delete(name);
  const prefs = await api.setUIPrefs({ activeSkills: [...on] });
  return { ok: Boolean(prefs) && !prefs.error, error: prefs?.error };
}

function usable(skill) {
  return skill.status === 'active' || skill.status === 'available';
}

/** What this workspace does differently with a global skill, and the way to change it. */
function hereLinks(context, skill, scope) {
  const { api, workspaceRoot } = context;
  if (!workspaceRoot || !usable(skill)) return { line: null, links: [] };
  const set = (choice) => api.setWorkspaceScope({ root: workspaceRoot, kind: 'skills', names: [skill.name], scope: choice });
  const link = (label, choice, always = false) => ({ label: t(`fileView.skills.${label}`), run: () => set(choice), always });
  if (scope === 'here') return { line: t('fileView.skills.onHereOnly'), links: [link('asEverywhere', 'inherit', true)] };
  if (scope === 'offHere') return { line: t('fileView.skills.offHere'), links: [link('asEverywhere', 'inherit', true)] };
  return { line: null, links: [skill.status === 'active' ? link('turnOffHere', 'offHere') : link('turnOnHere', 'here')] };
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

function itemOf(context, skill, scopes, dirs) {
  const { api } = context;
  const own = skill.source !== SYSTEM;
  const here = skill.source === FOLDER ? { line: null, links: [] } : hereLinks(context, skill, scopes.get(skill.name));
  const links = [...here.links];
  if (skill.source === FOLDER && usable(skill)) {
    links.push({
      label: t('workspacePage.menu.promote'),
      // Main asks with its own dialog (#764).
      run: async () => {
        const answer = await api.makeSkillGlobal(skill.name);
        return answer?.ok ? answer : { ...answer, cancelled: !answer?.error };
      },
    });
  }
  const lines = [];
  if (!own) lines.push(t('fileView.skills.system'));
  if (skill.status === 'shadowed') lines.push(t('settings.rules.state.shadowed'));
  // Where the headline does not say it: a skill from a second folder.
  if (own && skill.source !== FOLDER && dirs > 1) lines.push(skill.path);
  if (here.line) lines.push(here.line);
  return {
    key: `${skill.source}:${skill.name}`,
    name: skill.name,
    description: skill.description,
    alert: skill.status === 'invalid' ? unreadable(skill) : '',
    lines,
    links,
    on: skill.status === 'active',
    disabled: !usable(skill),
    switchLabel: t('fileView.skills.switch', { name: skill.name }),
    // One that comes with the app is not the user's to open or to delete.
    open: own ? () => context.openKnowledge?.({ kind: KNOWLEDGE_REF_KINDS.SKILL, source: skill.source, name: skill.name }) : null,
    toggle: (enabled) => switchSkill(api, skill.name, enabled),
    confirm: own ? t('fileView.skills.delete.ask') : null,
    remove: own ? async () => {
      const answer = await api.deleteSkill({ source: skill.source, name: skill.name });
      return answer?.ok ? { ok: true, said: () => t('fileView.skills.deleted', { name: skill.name }) } : answer;
    } : null,
  };
}

export const skillsView = createListView({
  id: 'skills',
  kind: KNOWLEDGE_REF_KINDS.SKILLS,
  prefix: 'skills',
  settings: { panel: 'skills' },

  async load(context) {
    const { api, knowledge } = context;
    const { skills, scopes } = await read(api);
    const folder = knowledge.source === 'workspace';
    const level = skills.filter((skill) => (skill.source === FOLDER) === folder);
    // The user's own first, what comes with the app last.
    level.sort((a, b) => Number(a.source === SYSTEM) - Number(b.source === SYSTEM) || a.name.localeCompare(b.name));
    const dirs = new Set(level.filter((skill) => skill.source !== SYSTEM).map((skill) => skill.source)).size;
    const sections = [{ items: level.map((skill) => itemOf(context, skill, scopes, dirs)) }];
    if (folder) {
      const differing = skills.filter((skill) => skill.source !== FOLDER && ['here', 'offHere'].includes(scopes.get(skill.name)));
      sections.push({ title: t('fileView.skills.differing'), items: differing.map((skill) => differingItem(context, skill, scopes.get(skill.name))) });
    }
    return { sections };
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
