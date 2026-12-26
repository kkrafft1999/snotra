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
  // Not files either: what the workspace may reach, listed the same way.
  FOLDERS: 'folders',
  COMMANDS: 'commands',
  WEB: 'web',
  MCP: 'mcp',
  IMAGES: 'images',
  CHATS: 'chats',
  // What new chats start with, what limits every run, and the allowances and blocks.
  SETTINGS: 'settings',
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

/**
 * The references that name a list in the preview, not a file, and the lists
 * each of them has (#1691).
 *
 * @type {Readonly<Record<string, readonly string[]>>}
 */
const KNOWLEDGE_LISTS = Object.freeze({
  [KNOWLEDGE_REF_KINDS.RULES]: ['workspace', 'user'],
  [KNOWLEDGE_REF_KINDS.SKILLS]: ['workspace', 'user'],
  [KNOWLEDGE_REF_KINDS.INSTRUCTIONS]: ['workspace', 'user'],
  [KNOWLEDGE_REF_KINDS.FOLDERS]: ['workspace', 'user'],
  [KNOWLEDGE_REF_KINDS.COMMANDS]: ['workspace', 'user'],
  // Searching and reading pages are set up in one place (the user, 2026-12-25).
  [KNOWLEDGE_REF_KINDS.WEB]: ['workspace'],
  [KNOWLEDGE_REF_KINDS.MCP]: ['workspace', 'user'],
  [KNOWLEDGE_REF_KINDS.IMAGES]: ['generate', 'view'],
  [KNOWLEDGE_REF_KINDS.CHATS]: ['workspace', 'others'],
  [KNOWLEDGE_REF_KINDS.SETTINGS]: ['workspace', 'user'],
});

/**
 * The one tool behind each list of the images and the chats, and the two the
 * web's only list holds. The renderer names no tool itself (#1008).
 *
 * @type {Readonly<Record<string, Readonly<Record<string, string>>>>}
 */
const KNOWLEDGE_LIST_TOOLS = Object.freeze({
  [KNOWLEDGE_REF_KINDS.WEB]: Object.freeze({ search: 'web_search', fetch: 'fetch_url' }),
  [KNOWLEDGE_REF_KINDS.IMAGES]: Object.freeze({ generate: 'generate_image', view: 'view_image' }),
  [KNOWLEDGE_REF_KINDS.CHATS]: Object.freeze({ workspace: 'search_chats', others: 'read_chats' }),
});

/** @param {unknown} kind */
const isKnowledgeList = (kind) => typeof kind === 'string' && Object.prototype.hasOwnProperty.call(KNOWLEDGE_LISTS, kind);

module.exports = { KNOWLEDGE_REF_KINDS, KNOWLEDGE_LISTS, KNOWLEDGE_LIST_TOOLS, isKnowledgeList, knowledgeRefKey };
