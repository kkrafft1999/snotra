/**
 * Knowledge files (#1319): the files Snotra embeds into every later
 * conversation — `AGENTS.md`, memory, rules files and skills — and the
 * folder's setup list (#1584), which asks the user for grants when the
 * folder is opened. A write to one
 * outlives its run, so no tool writes one without a card the user answered,
 * in every permission mode — except one of the open folder in Auto, without
 * an injection warning (#1371), and never the setup list — (decision 6 of the knowledge concept,
 * `docs/concepts/memory-and-rules-concept.md`; threat model in
 * `docs/security/security-concept.md`, revision #1280).
 *
 * CommonJS, so that main (require) and renderer (generated ESM bundle) agree on
 * what counts.
 */
'use strict';

const { parseRuleFile } = require('./rules');

/** @typedef {typeof KNOWLEDGE_FILE_KINDS[keyof typeof KNOWLEDGE_FILE_KINDS]} KnowledgeFileKind */

const KNOWLEDGE_FILE_KINDS = Object.freeze({
  AGENTS: 'agents',
  MEMORY: 'memory',
  RULES: 'rules',
  SKILLS: 'skills',
  // `.agents/workspace.json` (#1584): not read into a conversation, but what
  // it asks for is put to the user as grants. It keeps its card even in Auto.
  SETUP: 'setup',
});

/**
 * The kind of a path inside the open folder, given relative to it with `/`,
 * or null when it is no knowledge file. A folder itself counts too: writing
 * `.agents/rules` creates the place rules files live in.
 *
 * @param {unknown} relPath
 * @returns {KnowledgeFileKind|null}
 */
function workspaceKnowledgeKind(relPath) {
  if (typeof relPath !== 'string') return null;
  const rel = relPath.replace(/\\/g, '/').replace(/^(?:\.\/)+/, '').replace(/\/+$/, '');
  if (rel === 'AGENTS.md') return KNOWLEDGE_FILE_KINDS.AGENTS;
  if (rel === '.agents/memory.md') return KNOWLEDGE_FILE_KINDS.MEMORY;
  if (rel === '.agents/workspace.json') return KNOWLEDGE_FILE_KINDS.SETUP;
  if (rel === '.agents/rules' || rel.startsWith('.agents/rules/')) return KNOWLEDGE_FILE_KINDS.RULES;
  if (rel === '.agents/skills' || rel.startsWith('.agents/skills/')) return KNOWLEDGE_FILE_KINDS.SKILLS;
  // The folder that holds them all: replacing or removing it replaces them.
  if (rel === '.agents') return KNOWLEDGE_FILE_KINDS.RULES;
  return null;
}

/**
 * The kind of a global knowledge path, given relative to the home folder
 * (`.snotra/memory.md`, `.agents/rules/x.md`), or null.
 *
 * @param {unknown} relPath
 * @returns {KnowledgeFileKind|null}
 */
function globalKnowledgeKind(relPath) {
  if (typeof relPath !== 'string') return null;
  const rel = relPath.replace(/\\/g, '/').replace(/^(?:\.\/)+/, '').replace(/\/+$/, '');
  if (rel === '.snotra/memory.md') return KNOWLEDGE_FILE_KINDS.MEMORY;
  if (rel === '.snotra/AGENTS.md' || rel === '.agents/AGENTS.md') return KNOWLEDGE_FILE_KINDS.AGENTS;
  for (const base of ['.snotra', '.agents']) {
    // The folder itself too: creating or removing it creates or removes its files (#1495).
    if (rel === `${base}/rules` || rel.startsWith(`${base}/rules/`)) return KNOWLEDGE_FILE_KINDS.RULES;
    if (rel === `${base}/skills` || rel.startsWith(`${base}/skills/`)) return KNOWLEDGE_FILE_KINDS.SKILLS;
  }
  return null;
}

/**
 * The knowledge paths under `~/.snotra` (#1495): the file tools write them
 * only behind a knowledge card, one call at a time — never in Auto, never
 * through a stored allowance. Commands still cannot write there.
 *
 * @param {{ join: (...parts: string[]) => string }} path
 * @param {string} home
 * @returns {string[]}
 */
function snotraKnowledgePaths(path, home) {
  if (typeof home !== 'string' || !home) return [];
  return [
    path.join(home, '.snotra', 'memory.md'),
    path.join(home, '.snotra', 'AGENTS.md'),
    path.join(home, '.snotra', 'rules'),
    path.join(home, '.snotra', 'skills'),
  ];
}

/**
 * The knowledge paths of the global level, under the home folder: closed to
 * shell and Python commands, and to every grant a card may offer outside the
 * open folder. The ones under `~/.agents` are read-only for every tool; the
 * ones under `~/.snotra` the file tools write behind a knowledge card (#1495).
 *
 * @param {{ join: (...parts: string[]) => string }} path
 * @param {string} home
 * @returns {string[]}
 */
function globalKnowledgePaths(path, home) {
  if (typeof home !== 'string' || !home) return [];
  return [
    ...snotraKnowledgePaths(path, home),
    path.join(home, '.agents', 'AGENTS.md'),
    path.join(home, '.agents', 'rules'),
    path.join(home, '.agents', 'skills'),
  ];
}

/**
 * Whether a rules file a write would leave behind says `always: true` — the
 * card shows it, since such a rule goes along with every message.
 *
 * @param {unknown} content
 */
function writtenRuleIsAlways(content) {
  return parseRuleFile(content)?.always === true;
}

module.exports = {
  KNOWLEDGE_FILE_KINDS,
  workspaceKnowledgeKind,
  globalKnowledgeKind,
  globalKnowledgePaths,
  snotraKnowledgePaths,
  writtenRuleIsAlways,
};
