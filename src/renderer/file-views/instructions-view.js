// The `AGENTS.md` of one level in the preview (#1691): the folder's one, or the
// global ones, in the list of `list-view.js`.
//
// Each file has a switch of its own; a global one switched off is off in every
// workspace, and the view says so. Over all of them stands the one switch of
// Settings › Knowledge, which this workspace can set for itself (#1582).

import contracts from '../generated/contracts.js';
import { t } from '../i18n.js';
import { createListView } from './list-view.js';

const { KNOWLEDGE_REF_KINDS } = contracts;

const FOLDER = 'workspace-agents';
const OWN_USER = 'user-snotra';

/** The switch over all of them: why none is sent, and the way to another choice here. */
function overAll({ api, workspaceRoot }, agents) {
  const base = agents.enabled !== false;
  const own = agents.workspace ?? null;
  const on = agents.enabledHere !== false;
  let note = null;
  if (!on) note = t(own === false ? 'fileView.instructions.offHere' : 'fileView.instructions.offEverywhere');
  if (!workspaceRoot) return { note, actions: [] };
  const action = (label, value) => ({
    label: t(`fileView.instructions.${label}`),
    run: () => api.setWorkspaceSetting({ root: workspaceRoot, key: 'projectInstructionsEnabled', value }),
  });
  if (on) return { note, actions: [own === true && !base ? action('asEverywhere', null) : action('turnOffHere', false)] };
  return { note, actions: [own === false && base ? action('asEverywhere', null) : action('turnOnHere', true)] };
}

function itemOf(context, file) {
  const { api } = context;
  const name = file.source === FOLDER ? 'AGENTS.md' : file.path;
  return {
    key: file.source,
    name,
    description: file.description || t('fileView.instructions.blank'),
    lines: file.covert?.length
      ? [`${t('context.covert.title')} ${file.covert.map((kind) => t(`context.covert.kind.${kind}`)).join(' · ')}`]
      : [],
    on: file.on !== false,
    switchLabel: t('fileView.instructions.switch', { name }),
    open: () => context.openKnowledge?.({ kind: KNOWLEDGE_REF_KINDS.AGENTS, source: file.source, name: '' }),
    toggle: (enabled) => api.setInstructionsSwitch({ key: file.key, enabled }),
    confirm: t('fileView.instructions.delete.ask'),
    async remove() {
      const answer = await api.deleteInstructions({ source: file.source });
      return answer?.ok ? { ok: true, said: () => t('fileView.instructions.deleted', { name }) } : answer;
    },
  };
}

export const instructionsView = createListView({
  id: 'instructions',
  kind: KNOWLEDGE_REF_KINDS.INSTRUCTIONS,
  prefix: 'instructions',
  settings: { panel: 'memory', target: 'knowledge-section-agents' },

  async load(context) {
    const state = await context.api.getKnowledgeState();
    const agents = state?.agents;
    if (!agents) return null;
    const folder = context.knowledge.source === 'workspace';
    const files = (agents.found ?? []).filter((file) => (file.source === FOLDER) === folder);
    return {
      sections: [{ items: files.map((file) => itemOf(context, file)) }],
      // One file per place: a new one only where there is none.
      canCreate: !files.some((file) => file.source === (folder ? FOLDER : OWN_USER)),
      ...overAll(context, agents),
    };
  },

  create: {
    direct: true,
    async run(context) {
      const level = context.knowledge.source;
      const answer = await context.api.newInstructions({ level });
      // The new file opens here, to be written.
      if (answer?.ok) {
        await context.openKnowledge?.({ kind: KNOWLEDGE_REF_KINDS.AGENTS, source: level === 'workspace' ? FOLDER : OWN_USER, name: '' });
      }
      return answer;
    },
  },
});
