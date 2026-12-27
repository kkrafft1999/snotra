/**
 * Knowledge-writer port (#1276): where `remember` puts a fact or a rule for a
 * reader, what the card shows about it beforehand, and the write itself. The
 * core does not know where the files lie; this port does.
 */

/**
 * @typedef {Object} KnowledgeWriteRequest
 * @property {string} kind  `fact` | `rule` | `instruction`
 * @property {string} scope  `user` | `workspace` | `team`
 * @property {string|null} [workspaceRoot]
 * @property {string} text  the entry, one thought (fact, rule)
 * @property {string} [body]  procedure: the whole skill, as it should read (#1314)
 * @property {string} [topic]  rule: the rules file's name
 * @property {string} [description]  rule: required for a new file, optional new one for an existing file
 * @property {boolean} [always]  rule: `always` of a new file; for an existing one, changed only when given (#1495)
 * @property {boolean} [remove]  rule: move the whole rules file named by `topic` to the trash (#1495, #1696)
 * @property {string} origin  `requested` | `self`
 * @property {string} [replaces]  the exact text of an entry at the same level, removed after the write —
 *   for a rule without `text`, the one entry of a rules file that is removed (#1495)
 * @property {string} [replacesIn]  `memory` or a rules file's topic
 * @property {'settings'} [source]  the write is a hint's action in *Settings › Knowledge* (#1279), and the journal says so
 */

/**
 * @typedef {Object} KnowledgeTarget
 * @property {string} path  as the card shows it: `<folder>/…` relative, `~/…` at home
 * @property {boolean} exists
 * @property {'memory'|'rules'|'agents'|'skills'} file
 */

/**
 * @typedef {Object} KnowledgeDescription
 * @property {KnowledgeTarget|null} target  null when the request cannot be written (see `refusal`)
 * @property {'add'|'adjust'|'remove-entry'|'remove-file'} [operation]  what the call does (#1495)
 * @property {string} [refusal]  why nothing would be written
 * @property {{ description: string, always: boolean, entries?: string[], text?: string }} [ruleFile]  the existing
 *   rules file; when it is removed, its entries — or its text, when it has no list items (#1495)
 * @property {{ text: string, where: string, count: number }} [replaced]  the entry `replaces` would remove
 * @property {{ description: string, kind: string, text: string, truncated: boolean }} [skill]  a procedure: the
 *   current description, and the new body (`text`) or the diff against the current version (`diff`)
 * @property {Record<string, Record<string, KnowledgeTarget|null>>} alternatives  the target per kind and reader
 * @property {{ agentsMd: boolean, rulesFiles: number }} folderInstructions  what the open folder brings
 */

/**
 * @typedef {Object} KnowledgeWriterPort
 * @property {(request: KnowledgeWriteRequest) => Promise<KnowledgeDescription>} describe
 * @property {(request: KnowledgeWriteRequest) => Promise<{ kind: string, scope: string, file: string, text: string,
 *   operation?: string, removed?: number, trashed?: boolean, replaced?: { removed: number, error?: string } }>} write
 */

module.exports = {};
