// The rules of one level in the preview (#1691, #1696): the workspace's or the
// global ones, `AGENTS.md` first, in the list of `list-view.js`.
//
// What is in the list holds. A workspace uses the global ones as a whole or
// not at all; that switch stands on top of its own list.

import contracts from '../generated/contracts.js';
import { t, tPlural } from '../i18n.js';
import { NOTE_ICON, inUse, notUsed } from './knowledge-items.js';
import { lastChanges, reviewOf, ruleHints } from './knowledge-review.js';
import { createListView } from './list-view.js';
import { switchedOffBefore, useGlobalRules } from './room-switches.js';

const { KNOWLEDGE_REF_KINDS, WORKSPACE_SETTING_KEYS } = contracts;

const FOLDER_AGENTS = 'workspace-agents';
const USER_AGENTS = 'user-snotra';

/** What someone who edits `AGENTS.md` or a rule could have hidden in it (#1319). */
const covertLines = ({ covert }) => (covert?.length
  ? [`${t('context.covert.title')} ${covert.map((kind) => t(`context.covert.kind.${kind}`)).join(' · ')}`] : []);

/** What does not go along the way the file asks for. */
const SHORTFALLS = ['truncated', 'overBudget', 'givenWay'];
const shortfalls = (file) => SHORTFALLS.filter((key) => file[key]).map((key) => t(`settings.knowledge.badge.${key}`));

function ruleItem(context, rule, review) {
  const { api } = context;
  const file = { source: rule.source, name: rule.name };
  return {
    key: rule.key,
    name: rule.name,
    description: rule.description,
    lines: [
      // The global list draws on a second folder; the headline names only the first.
      ...(rule.source === 'user-agents' ? [rule.path] : []),
      ...(rule.shadowed ? [t('settings.knowledge.badge.shadowed')] : []),
      ...shortfalls(rule),
      ...covertLines(rule),
    ],
    extra: ruleHints(review, file),
    open: () => context.openKnowledge?.({ kind: KNOWLEDGE_REF_KINDS.RULE, ...file }),
    ...inUse({
      name: rule.name,
      used: rule.on !== false,
      use: (enabled) => api.setRuleSwitch({ key: rule.key, enabled }),
      async trash() {
        const answer = await api.deleteRuleFile(file);
        if (!answer?.ok) return answer;
        return {
          ok: true,
          said: () => t('fileView.rules.deleted', { name: rule.name }),
          undo: () => api.restoreRuleFile({ ...file, text: answer.text }),
        };
      },
    }),
  };
}

/** `AGENTS.md`, the one of the folder or one of the user's. */
function agentsItem(context, file, { several, sent = {} }) {
  const { api } = context;
  const name = 'AGENTS.md';
  return {
    key: `agents:${file.source}`,
    name,
    description: file.description || t('fileView.rules.agents.blank'),
    lines: [
      ...(several ? [file.path] : []),
      ...shortfalls(sent),
      ...covertLines(file),
    ],
    open: () => context.openKnowledge?.({ kind: KNOWLEDGE_REF_KINDS.AGENTS, source: file.source, name: '' }),
    ...inUse({
      name,
      used: file.on !== false,
      use: (enabled) => api.setInstructionsSwitch({ key: file.key, enabled }),
      async trash() {
        const answer = await api.deleteInstructions({ source: file.source });
        return answer?.ok ? { ok: true, said: () => t('fileView.rules.agents.deleted') } : answer;
      },
    }),
  };
}

/** The settings' old system prompt, where it was not moved into the global `AGENTS.md` or came back from it (#1696). */
function systemPromptItem({ api }, firstLine) {
  return {
    key: 'system-prompt',
    name: t('fileView.rules.systemPrompt'),
    plainName: true,
    description: firstLine,
    on: null,
    icon: NOTE_ICON,
    links: [{
      label: t('fileView.rules.systemPrompt.move'),
      always: true,
      async run() {
        const answer = await api.moveSystemPrompt();
        return answer?.ok ? { ok: true, said: () => t('fileView.rules.systemPrompt.moved'), undo: () => api.moveSystemPrompt({ back: true }) } : answer;
      },
    }],
  };
}

/** The files of a level that are not read, and why. */
function unread({ inSubfolders, overLimit, invalid }) {
  return [
    ...(inSubfolders ? [tPlural('fileView.rules.unread.subfolders', inSubfolders)] : []),
    ...(overLimit ? [tPlural('fileView.rules.unread.overLimit', overLimit)] : []),
    ...(invalid?.length ? [t('settings.knowledge.rules.invalid', { files: invalid.join(', ') })] : []),
  ];
}

/** What this workspace does with the global ones, and what was switched off here before. */
function roomSwitches(context, state, level) {
  const { agents } = state;
  const global = state.rules.find((candidate) => candidate.level === 'user');
  const globalAgents = agents.found.filter((file) => file.source !== FOLDER_AGENTS && file.on !== false);
  const items = [];
  if (global) items.push(useGlobalRules(context, { level: global, agents: globalAgents }));
  if ((level.enabledHere ?? level.enabled) === false) {
    items.push(switchedOffBefore(context, { key: WORKSPACE_SETTING_KEYS.RULES, name: t('fileView.rules.before'), base: level.enabled !== false }));
  }
  if (agents.enabledHere === false) {
    items.push(switchedOffBefore(context, { key: WORKSPACE_SETTING_KEYS.PROJECT_INSTRUCTIONS, name: t('fileView.rules.agents.before'), base: agents.enabled !== false }));
  }
  return { key: 'switches', title: t('fileView.global.switches'), items };
}

export const rulesView = createListView({
  id: 'rules',
  kind: KNOWLEDGE_REF_KINDS.RULES,
  prefix: 'rules',

  async load(context) {
    const { api, knowledge } = context;
    const state = await api.getKnowledgeState();
    const level = state?.rules?.find((candidate) => candidate.level === knowledge.source);
    if (!level || !state.agents) return null;
    const room = knowledge.source === 'workspace';
    const review = reviewOf(context, {
      edit: ({ at }) => context.openKnowledge?.({ kind: KNOWLEDGE_REF_KINDS.RULE, source: at.source, name: at.name }),
    });
    review.hints.set(state);
    const ofLevel = review.hints.ofRulesLevel(level.level);
    const files = (state.agents.found ?? []).filter((file) => (file.source === FOLDER_AGENTS) === room);
    const entries = [
      ...files.map((file) => ({ used: file.on !== false, item: agentsItem(context, file, {
        several: files.length > 1, sent: state.agents.files?.find((candidate) => candidate.source === file.source),
      }) })),
      ...level.files.map((rule) => ({ used: rule.on !== false, item: ruleItem(context, rule, review) })),
    ];
    const itemsOf = (used) => entries.filter((entry) => entry.used === used).map((entry) => entry.item);
    const oldPrompt = !room && state.systemPrompt ? [systemPromptItem(context, state.systemPrompt)] : [];
    const source = room ? FOLDER_AGENTS : USER_AGENTS;
    return {
      sections: [
        ...(room ? [roomSwitches(context, { ...state, agents: { ...state.agents, found: state.agents.found ?? [] } }, level)] : []),
        {
          key: 'own', own: true, title: room ? t('fileView.rules.own') : '', items: [...oldPrompt, ...itemsOf(true)], empty: t('fileView.rules.empty'),
          head: ofLevel.length ? ({ act }) => review.hints.line(ofLevel, { act }) : null,
        },
        ...notUsed(itemsOf(false)),
        ...lastChanges(context, state),
      ],
      note: unread(level),
      // One file per place: a new one only where there is none.
      moreAdds: files.some((file) => file.source === source) ? [] : [{
        label: t('fileView.rules.agents.add'),
        async run() {
          const answer = await api.newInstructions({ level: knowledge.source });
          // The new file opens here, to be written.
          if (answer?.ok) await context.openKnowledge?.({ kind: KNOWLEDGE_REF_KINDS.AGENTS, source, name: '' });
          return answer;
        },
      }],
    };
  },

  create: {
    placeholder: 'commit-messages',
    descriptionLabel: 'settings.knowledge.new.description',
    descriptionPlaceholder: 'settings.knowledge.new.description.placeholder',
    async run(context, { name, description }) {
      const level = context.knowledge.source;
      const answer = await context.api.newRuleFile({ level, name, description, always: false, open: false });
      // The new file opens here, to be written.
      if (answer?.ok) await context.openKnowledge?.({ kind: KNOWLEDGE_REF_KINDS.RULE, source: level === 'workspace' ? 'workspace' : 'user-snotra', name });
      return answer;
    },
  },
});
