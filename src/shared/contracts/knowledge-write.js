/**
 * Writing knowledge with `remember` (#1276): what it is — a fact, a rule or a
 * procedure — and who reads it — the user, Snotra in this folder, or every
 * tool in this folder through `AGENTS.md`. The concept:
 * `docs/concepts/memory-and-rules-concept.md`, sections *Where knowledge goes*
 * and *Writing: remember*.
 *
 * Pure text functions over the files, shared by main (the writer) and the
 * tests. CommonJS, like every contract.
 */
'use strict';

const { APP_LOCALES } = require('./enums');
const { formatMemoryEntryLine, parseMemoryEntries } = require('./memory');
const { RULE_LIMITS } = require('./rules');

/** @typedef {typeof KNOWLEDGE_KINDS[keyof typeof KNOWLEDGE_KINDS]} KnowledgeKind */
/**
 * What a `remember` card shows (#1276): the proposal, what the writer found,
 * and what only the run knows.
 *
 * @typedef {Object} KnowledgeCard
 * @property {string} kind
 * @property {string} scope
 * @property {string} entry
 * @property {string} origin
 * @property {string} [topic]
 * @property {string} [description]  a new description, for a rule
 * @property {boolean} [always]  for an existing rules file `false` too: it turns `always` off (#1495)
 * @property {'add'|'adjust'|'remove-entry'|'remove-file'} [operation]  what the call does to a rules file (#1495)
 * @property {{ path: string, exists: boolean, file: string }|null} target
 * @property {{ description: string, always: boolean, entries?: string[], moreEntries?: number, text?: string }} [ruleFile]
 *   the existing rules file; for one that is removed, what goes with it (#1495)
 * @property {{ text: string, where: string, count: number }} [replaced]
 * @property {{ description: string, kind: string, text: string, truncated: boolean }} [skill]  a procedure (#1314)
 * @property {string[]} [hints]  KNOWLEDGE_HINTS values (#1277)
 * @property {Record<string, Record<string, { path: string, exists: boolean, file: string }|null>>} alternatives
 * @property {{ agentsMd: boolean, rulesFiles: number }} folderInstructions
 * @property {boolean} [switchedOff]
 * @property {boolean} [alwaysOverBudget]
 */
/** @typedef {typeof KNOWLEDGE_READERS[keyof typeof KNOWLEDGE_READERS]} KnowledgeReader */

const KNOWLEDGE_KINDS = Object.freeze({
  FACT: 'fact',
  RULE: 'rule',
  INSTRUCTION: 'instruction',
});

const KNOWLEDGE_READERS = Object.freeze({
  USER: 'user',
  WORKSPACE: 'workspace',
  TEAM: 'team',
});

/** @type {readonly KnowledgeKind[]} */
/**
 * What a `remember` call does to a rules file (#1495): add an entry — the
 * only operation for facts and procedures — or, for a rules file of the user
 * or the folder, change its front matter alone, remove one entry, or remove
 * the whole file.
 */
const KNOWLEDGE_OPERATIONS = Object.freeze({
  ADD: 'add',
  ADJUST: 'adjust',
  REMOVE_ENTRY: 'remove-entry',
  REMOVE_FILE: 'remove-file',
});

const KNOWLEDGE_KIND_ORDER = Object.freeze([KNOWLEDGE_KINDS.FACT, KNOWLEDGE_KINDS.RULE, KNOWLEDGE_KINDS.INSTRUCTION]);
/** @type {readonly KnowledgeReader[]} */
const KNOWLEDGE_READER_ORDER = Object.freeze([KNOWLEDGE_READERS.USER, KNOWLEDGE_READERS.WORKSPACE, KNOWLEDGE_READERS.TEAM]);

/** @param {unknown} value @returns {value is KnowledgeKind} */
function isKnowledgeKind(value) {
  return KNOWLEDGE_KIND_ORDER.some((kind) => kind === value);
}

/** @param {unknown} value @returns {value is KnowledgeReader} */
function isKnowledgeReader(value) {
  return KNOWLEDGE_READER_ORDER.some((reader) => reader === value);
}

/**
 * The heading of Snotra's own section at the end of `AGENTS.md`, in the
 * interface language. What the team wrote above it is never touched.
 */
const SNOTRA_SECTION_HEADINGS = /** @type {Readonly<Record<string, string>>} */ (Object.freeze({
  [APP_LOCALES.EN]: '## Added by Snotra',
  [APP_LOCALES.DE]: '## Von Snotra ergänzt',
}));

/** @param {string} line */
function isSnotraHeading(line) {
  const trimmed = line.trim();
  return Object.values(SNOTRA_SECTION_HEADINGS).some((heading) => heading === trimmed);
}

/**
 * `AGENTS.md` with one more line in Snotra's section — the section created at
 * the end when missing, the file created when empty.
 *
 * @param {unknown} currentText
 * @param {string} line  a formatted entry line
 * @param {unknown} locale
 */
function appendToSnotraSection(currentText, line, locale) {
  const text = typeof currentText === 'string' ? currentText.replace(/\s+$/, '') : '';
  const heading = SNOTRA_SECTION_HEADINGS[locale === APP_LOCALES.DE ? APP_LOCALES.DE : APP_LOCALES.EN];
  const lines = text ? text.split(/\r?\n/) : [];
  const at = lines.findIndex(isSnotraHeading);
  if (at === -1) return `${text ? `${text}\n\n` : ''}${heading}\n\n${line}\n`;
  // The section runs to the next heading of the same or a higher level, or the end.
  let end = lines.length;
  for (let i = at + 1; i < lines.length; i += 1) {
    if (/^#{1,2}\s/.test(lines[i])) {
      end = i;
      break;
    }
  }
  let insert = end;
  while (insert > at + 1 && !lines[insert - 1].trim()) insert -= 1;
  lines.splice(insert, 0, line);
  return `${lines.join('\n')}\n`;
}

/**
 * The text of a new rules file: front matter with the description and, when
 * set, `always`, then the first entry.
 *
 * @param {{ description: string, always?: boolean, line: string }} file
 */
function newRuleFileText({ description, always = false, line }) {
  const head = ['---', `description: ${description.replace(/\s+/g, ' ').trim()}`];
  if (always) head.push('always: true');
  head.push('---');
  return `${head.join('\n')}\n\n${line}\n`;
}

/**
 * A rules file with a changed front matter (#1495): a new `description`
 * and/or `always` set or taken out. The body after the front matter stays as
 * it is, byte for byte; a file without front matter gets one.
 *
 * @param {string} currentText
 * @param {{ description?: string, always?: boolean }} change
 */
function adjustRuleFrontmatter(currentText, { description, always } = {}) {
  const value = typeof description === 'string' ? description.replace(/\s+/g, ' ').trim() : '';
  if (!value && typeof always !== 'boolean') return currentText;
  const fence = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---/.exec(currentText);
  let head = fence ? fence[1].split(/\r?\n/) : [];
  const rest = fence ? currentText.slice(fence[0].length) : `\n\n${currentText.replace(/^\uFEFF/, '')}`;
  if (value) {
    const at = head.findIndex((entry) => /^description\s*:/.test(entry));
    if (at === -1) head.unshift(`description: ${value}`);
    else head[at] = `description: ${value}`;
  }
  if (typeof always === 'boolean') {
    head = head.filter((entry) => !/^always\s*:/.test(entry));
    if (always) head.splice(head.findIndex((entry) => /^description\s*:/.test(entry)) + 1, 0, 'always: true');
  }
  return `---\n${head.join('\n')}\n---${rest}`;
}

/**
 * A rules file with one more entry, and — when given — a new description in
 * its front matter, or `always` changed (#1495).
 *
 * @param {string} currentText
 * @param {{ line: string, description?: string, always?: boolean }} change
 */
function appendRuleEntry(currentText, { line, description, always }) {
  const text = adjustRuleFrontmatter(currentText, { description, always }).replace(/\s+$/, '');
  return `${text}\n${line}\n`;
}

/**
 * Removes the list items whose entry text is exactly `entry` — dated or not,
 * with or without origin marker. Front matter and headings are never matched.
 *
 * @param {unknown} currentText
 * @param {string} entry
 * @returns {{ text: string, removed: number }}
 */
function removeEntriesByText(currentText, entry) {
  const text = typeof currentText === 'string' ? currentText : '';
  const wanted = entry.replace(/\s+/g, ' ').trim();
  if (!text || !wanted) return { text, removed: 0 };
  const lines = text.split(/\r?\n/);
  const drop = new Set(parseMemoryEntries(text).filter((item) => item.text.replace(/\s+/g, ' ').trim() === wanted).map((item) => item.line));
  if (drop.size === 0) return { text, removed: 0 };
  return { text: lines.filter((_, index) => !drop.has(index)).join('\n'), removed: drop.size };
}

/**
 * How many list items carry exactly this entry text.
 *
 * @param {unknown} currentText
 * @param {string} entry
 */
function countEntries(currentText, entry) {
  const wanted = entry.replace(/\s+/g, ' ').trim();
  return typeof currentText === 'string' && wanted
    ? parseMemoryEntries(currentText).filter((item) => item.text.replace(/\s+/g, ' ').trim() === wanted).length
    : 0;
}

/** Names a procedure may not take: the system skills built into Snotra (#1314). */
const SYSTEM_SKILL_PREFIX = 'snotra-';

/**
 * A value in double quotes, as the front-matter reader takes it: it unescapes
 * nothing, so a double quote inside becomes a single one.
 *
 * @param {string} value
 */
function yamlString(value) {
  return `"${value.replace(/"/g, "'").replace(/\s+/g, ' ').trim()}"`;
}

/**
 * A skill as a whole version (#1314): front matter with name, description and,
 * under `metadata`, when and how it was written; then the procedure.
 *
 * @param {{ name: string, description: string, date: string, origin: string, body: string }} skill
 */
function skillDocumentText({ name, description, date, origin, body }) {
  return [
    '---',
    `name: ${name}`,
    `description: ${yamlString(description)}`,
    'metadata:',
    `  remembered: '${date}'`,
    `  origin: ${origin}`,
    '---',
    '',
    body.replace(/^\n+/, '').replace(/\s+$/, ''),
    '',
  ].join('\n');
}

/** The line an entry is written as — the memory format, shared by rules and `AGENTS.md`. */
const formatKnowledgeLine = formatMemoryEntryLine;

module.exports = {
  KNOWLEDGE_KINDS,
  KNOWLEDGE_OPERATIONS,
  KNOWLEDGE_READERS,
  KNOWLEDGE_KIND_ORDER,
  KNOWLEDGE_READER_ORDER,
  SNOTRA_SECTION_HEADINGS,
  RULE_FILE_LIMIT: RULE_LIMITS.BODY_CHARS,
  isKnowledgeKind,
  isKnowledgeReader,
  appendToSnotraSection,
  newRuleFileText,
  appendRuleEntry,
  adjustRuleFrontmatter,
  removeEntriesByText,
  countEntries,
  formatKnowledgeLine,
  SYSTEM_SKILL_PREFIX,
  skillDocumentText,
};
