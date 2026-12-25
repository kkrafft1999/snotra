// The rules of one level in the preview (#1691): the folder's or the global
// ones, in the list of `list-view.js`.
//
// The list is main's (`knowledge:getState`). The switch is the one of
// Settings › Knowledge › Rules: a global rule switched off is off in every
// workspace, and the view says so.

import contracts from '../generated/contracts.js';
import { t } from '../i18n.js';
import { createListView } from './list-view.js';

const { KNOWLEDGE_REF_KINDS } = contracts;

export const rulesView = createListView({
  id: 'rules',
  kind: KNOWLEDGE_REF_KINDS.RULES,
  prefix: 'rules',
  settings: { panel: 'memory', target: 'knowledge-section-rules' },

  async load(context) {
    const { api, knowledge } = context;
    const state = await api.getKnowledgeState();
    const level = state?.rules?.find((candidate) => candidate.level === knowledge.source);
    if (!level) return null;
    const off = (level.enabledHere ?? level.enabled) === false;
    const items = level.files.map((rule) => ({
      key: rule.key,
      name: rule.name,
      description: rule.description,
      lines: [
        // The global list draws on a second folder; the headline names only the first.
        ...(rule.source === 'user-agents' ? [rule.path] : []),
        ...(rule.shadowed ? [t('settings.knowledge.badge.shadowed')] : []),
      ],
      on: rule.on !== false,
      switchLabel: t('settings.knowledge.rule.switch', { name: rule.name }),
      disabled: rule.shadowed === true,
      open: () => context.openKnowledge?.({ kind: KNOWLEDGE_REF_KINDS.RULE, source: rule.source, name: rule.name }),
      toggle: (enabled) => api.setRuleSwitch({ key: rule.key, enabled }),
      async remove() {
        const file = { source: rule.source, name: rule.name };
        const answer = await api.deleteRuleFile(file);
        if (!answer?.ok) return answer;
        return {
          ok: true,
          said: () => t('fileView.rules.deleted', { name: rule.name }),
          undo: () => api.restoreRuleFile({ ...file, text: answer.text }),
        };
      },
    }));
    return { sections: [{ items }], note: off ? t(`fileView.rules.levelOff.${knowledge.source}`) : null };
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
