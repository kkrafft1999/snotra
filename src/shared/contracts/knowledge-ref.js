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
  [KNOWLEDGE_REF_KINDS.FOLDERS]: ['workspace', 'user'],
  [KNOWLEDGE_REF_KINDS.COMMANDS]: ['workspace', 'user'],
  // Searching and reading pages are set up in one place (the user, 2026-12-25).
  [KNOWLEDGE_REF_KINDS.WEB]: ['workspace'],
  [KNOWLEDGE_REF_KINDS.MCP]: ['workspace', 'user'],
  [KNOWLEDGE_REF_KINDS.IMAGES]: ['workspace'],
  [KNOWLEDGE_REF_KINDS.CHATS]: ['workspace'],
  [KNOWLEDGE_REF_KINDS.SETTINGS]: ['workspace', 'user'],
});

/**
 * The tools in the lists of the web, the images and the chats, in their order.
 * The renderer names no tool itself (#1008).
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

/** The list each kind of the kit (`WORKSPACE_KINDS`) opens in the preview (#1696). */
const LIST_OF_KIND = Object.freeze({
  memory: KNOWLEDGE_REF_KINDS.MEMORY,
  rules: KNOWLEDGE_REF_KINDS.RULES,
  skill: KNOWLEDGE_REF_KINDS.SKILLS,
  files: KNOWLEDGE_REF_KINDS.FOLDERS,
  shell: KNOWLEDGE_REF_KINDS.COMMANDS,
  web: KNOWLEDGE_REF_KINDS.WEB,
  mcp: KNOWLEDGE_REF_KINDS.MCP,
  image: KNOWLEDGE_REF_KINDS.IMAGES,
  chats: KNOWLEDGE_REF_KINDS.CHATS,
  settings: KNOWLEDGE_REF_KINDS.SETTINGS,
});

/**
 * The list a kind opens for this workspace (`workspace`) or for every one
 * (`user`); null where a kind has nothing to look after there.
 *
 * @param {string} kindId
 * @param {string} level
 * @returns {KnowledgeRef|null}
 */
function listOfKind(kindId, level) {
  const kind = /** @type {Record<string, string>} */ (LIST_OF_KIND)[kindId];
  if (!kind) return null;
  const levels = kind === KNOWLEDGE_REF_KINDS.MEMORY ? ['workspace', 'user'] : KNOWLEDGE_LISTS[kind];
  return levels.includes(level) ? { kind, source: level, name: '' } : null;
}

/**
 * The list a reference belongs to: a rules file, an `AGENTS.md` or a skill
 * stands in the list of its level, everything else is itself.
 *
 * @param {Partial<KnowledgeRef>|null|undefined} ref
 * @returns {Partial<KnowledgeRef>|null}
 */
function listOfRef(ref) {
  const { RULE, RULES, AGENTS, SKILL, SKILLS } = KNOWLEDGE_REF_KINDS;
  /** @type {Record<string, string>} */
  const lists = { [RULE]: RULES, [AGENTS]: RULES, [SKILL]: SKILLS };
  const kind = lists[String(ref?.kind)];
  if (!kind) return ref ?? null;
  const own = ref?.source === 'workspace' || ref?.source === 'workspace-agents';
  return { kind, source: own ? 'workspace' : 'user', name: '' };
}

/**
 * The same kind's list at the other level, or null: what the switch *This
 * workspace | Global* shows instead of the list on show.
 *
 * @param {Partial<KnowledgeRef>|null|undefined} ref
 * @param {string} level
 * @returns {KnowledgeRef|null}
 */
function listAtLevel(ref, level) {
  const list = listOfRef(ref);
  const kindId = Object.entries(LIST_OF_KIND).find(([, kind]) => kind === list?.kind)?.[0];
  return kindId ? listOfKind(kindId, level) : null;
}

module.exports = {
  KNOWLEDGE_REF_KINDS, KNOWLEDGE_LISTS, KNOWLEDGE_LIST_TOOLS, isKnowledgeList, knowledgeRefKey, listOfKind, listOfRef, listAtLevel,
};
