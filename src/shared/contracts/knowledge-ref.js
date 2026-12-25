'use strict';

/**
 * How the renderer names a knowledge file (#1691) — which paths count as one
 * is in `knowledge-files.js`. The preview opens both memories, the rules files, the
 * `AGENTS.md` files and the user's own skills. Some lie in the open folder,
 * some in the home folder, so none of them is named by a path: the renderer
 * says what it means, and main finds the file in its own listings.
 */

/**
 * @typedef {Object} KnowledgeRef
 * @property {string} kind  one of KNOWLEDGE_REF_KINDS
 * @property {string} source  the memory's scope, or the source of the rule, the instructions or the skill
 * @property {string} name  the rule's or the skill's name; empty where the source has one file
 */

const KNOWLEDGE_REF_KINDS = Object.freeze({
  MEMORY: 'memory',
  RULE: 'rule',
  /** All rules of one level, as a list; `source` is the level. */
  RULES: 'rules',
  /** All skills of one level, as a list; `source` is the level. */
  SKILLS: 'skills',
  INSTRUCTIONS: 'instructions',
  AGENTS: 'agents',
  SKILL: 'skill',
});

/**
 * One text for one file, to compare references by.
 *
 * @param {Partial<KnowledgeRef>|null|undefined} ref
 */
function knowledgeRefKey(ref) {
  return ref?.kind ? `${ref.kind}:${ref.source || ''}:${ref.name || ''}` : '';
}

module.exports = { KNOWLEDGE_REF_KINDS, knowledgeRefKey };
