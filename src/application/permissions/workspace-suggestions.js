'use strict';

/**
 * What the welcome of a new workspace suggests (#1585, concept section 5):
 * simple rules over what lies in the folder and what this computer has —
 * not the model, so it costs nothing and nothing leaves the computer.
 *
 *  - Files of an office format, and a skill of the user's for it that is off
 *    here → switch it on here.
 *  - `.gitlab-ci.yml`, and an MCP server for GitLab that is not available
 *    here → switch it on here.
 *  - `AGENTS.md` names a folder outside the workspace → keep it readable.
 *    Never ticked: the file came with the folder, and the folder from anyone.
 *  - The folder lies in a shared library → *Always ask* as the default mode.
 *
 * The welcome shows three of them (#1683), and only those come with a tick.
 * Which three is the order here:
 *
 *  1. *Always ask* — it is there for the others who work in the folder.
 *  2. The GitLab server — `.gitlab-ci.yml` was put there on purpose and says
 *     how the whole folder is worked on.
 *  3. The skills, the format with the most files first; the same number keeps
 *     the order of `FILE_KINDS`.
 *  4. Folders outside, in the order `AGENTS.md` names them. They are never
 *     ticked, so they lose the least by standing one click away.
 *
 * What comes after the third is marked `more`: the welcome offers it behind a
 * button, without a tick.
 *
 * Pure: what is there comes in as plain data. A suggestion is only made when
 * one click can give it, and says what it saw. Nothing is granted here.
 */

/** @typedef {'skill'|'mcp'|'folder'|'mode'} SuggestionKind */

/**
 * @typedef {Object} WorkspaceSuggestion
 * @property {string} id
 * @property {SuggestionKind} kind
 * @property {string} name       the skill, the server's label, the folder, the mode
 * @property {string} [target]   the server's id, where it is not its label
 * @property {boolean} preselected
 * @property {string} reason     which rule spoke: a key, not a sentence
 * @property {number} [count]    how many files the rule saw
 * @property {boolean} [more]    not among the best three: offered on request
 *
 * @typedef {Object} SuggestionInput
 * @property {string[]} files    relative paths, `/` between the parts
 * @property {boolean} gitlabCi  `.gitlab-ci.yml` at the top
 * @property {string[]} outsideFolders  folders `AGENTS.md` names that can be kept and are not yet
 * @property {boolean} sharedLibrary
 * @property {string} mode       the workspace's default mode now
 * @property {Array<{ name: string, off: boolean }>} skills  the user's own and Snotra's, not the folder's
 * @property {Array<{ id: string, label: string, available: boolean }>} mcpServers
 */

/** File formats a skill may be made for: the endings, and the words its name goes by. */
const FILE_KINDS = Object.freeze([
  { reason: 'word', endings: ['docx', 'doc'], words: ['docx', 'word'] },
  { reason: 'excel', endings: ['xlsx', 'xls', 'xlsm'], words: ['xlsx', 'excel'] },
  { reason: 'powerpoint', endings: ['pptx', 'ppt'], words: ['pptx', 'powerpoint'] },
  { reason: 'pdf', endings: ['pdf'], words: ['pdf'] },
]);

/** The welcome shows this many at once, and ticks no others. */
const MAX_SHOWN_SUGGESTIONS = 3;
/** At most this many folders from one `AGENTS.md`: a welcome, not a form. */
const MAX_SUGGESTED_FOLDERS = 3;
/** At most this many paths of an `AGENTS.md` are looked at. */
const MAX_NAMED_PATHS = 40;

/**
 * Whether a skill is made for reading or writing a format: its name is the
 * format or carries it as a word — but not behind a *to*, as in
 * `md-to-docx`, which only writes one from something else.
 *
 * @param {string} name
 * @param {readonly string[]} words
 */
function isSkillFor(name, words) {
  const parts = name.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  return parts.some((part, i) => words.includes(part) && !['to', '2'].includes(parts[i - 1]));
}

/**
 * The paths a text names that may lead out of its folder: `../x`, `~/x` and
 * absolute ones. In backticks, quotes or a link's brackets a path may hold
 * spaces; bare it ends at the first. A network path (`\\host`, `//host`) is
 * never one: looking whether it exists would already call that host.
 *
 * @param {string} text
 * @returns {string[]}
 */
function namedPaths(text) {
  /** @type {string[]} */
  const out = [];
  const start = String.raw`(?:\.\.[\\/]|~[\\/]|\/(?![\\/])|[A-Za-z]:[\\/](?![\\/]))`;
  const pattern = new RegExp(
    String.raw`\`(${start}[^\`\n]{0,400})\`|"(${start}[^"\n]{0,400})"|\]\((${start}[^)\n]{0,400})\)|(?:^|[\s(])(${start}[^\s\`"'()<>,;]{0,400})`,
    'gm',
  );
  for (const match of text.matchAll(pattern)) {
    const raw = (match[1] || match[2] || match[3] || match[4]).trim();
    const path = match[4] ? raw.replace(/[.:!?]+$/, '') : raw;
    if (/[*?{}$\0]/.test(path) || out.includes(path)) continue;
    out.push(path);
    if (out.length >= MAX_NAMED_PATHS) break;
  }
  return out;
}

/**
 * @param {SuggestionInput} input
 * @returns {WorkspaceSuggestion[]}
 */
function suggestForWorkspace(input) {
  /** @type {WorkspaceSuggestion[]} */
  const out = [];
  if (input.sharedLibrary && input.mode !== 'ask-all') {
    out.push({ id: 'mode:ask-all', kind: 'mode', name: 'ask-all', preselected: true, reason: 'shared' });
  }
  if (input.gitlabCi) {
    const servers = input.mcpServers.filter((server) => /gitlab/i.test(server.label) || /gitlab/i.test(server.id));
    if (servers.length > 0 && !servers.some((server) => server.available)) {
      const server = servers[0];
      out.push({ id: `mcp:${server.id}`, kind: 'mcp', name: server.label, target: server.id, preselected: true, reason: 'gitlab' });
    }
  }
  out.push(...suggestSkills(input));
  for (const folder of input.outsideFolders.slice(0, MAX_SUGGESTED_FOLDERS)) {
    out.push({ id: `folder:${folder}`, kind: 'folder', name: folder, preselected: false, reason: 'agents' });
  }
  return out.map((entry, at) => (at < MAX_SHOWN_SUGGESTIONS ? entry : { ...entry, preselected: false, more: true }));
}

/**
 * A skill for each format that lies in the folder, the one with the most
 * files first.
 *
 * @param {SuggestionInput} input
 * @returns {WorkspaceSuggestion[]}
 */
function suggestSkills(input) {
  /** @type {Array<WorkspaceSuggestion & { count: number }>} */
  const out = [];
  /** @type {Map<string, number>} */
  const counts = new Map();
  for (const file of input.files) {
    const ending = /\.([A-Za-z0-9]+)$/.exec(file)?.[1].toLowerCase();
    // `~$draft.docx` is Word's lock on an open file, not a document.
    if (!ending || /(^|\/)~\$/.test(file)) continue;
    counts.set(ending, (counts.get(ending) || 0) + 1);
  }
  for (const kind of FILE_KINDS) {
    const count = kind.endings.reduce((sum, ending) => sum + (counts.get(ending) || 0), 0);
    if (count === 0) continue;
    const made = input.skills.filter((skill) => isSkillFor(skill.name, kind.words));
    // One that is on already does the job.
    if (made.length === 0 || made.some((skill) => !skill.off)) continue;
    const skill = made.find((entry) => kind.words.includes(entry.name.toLowerCase())) || made[0];
    if (out.some((entry) => entry.id === `skill:${skill.name}`)) continue;
    out.push({ id: `skill:${skill.name}`, kind: 'skill', name: skill.name, preselected: true, reason: kind.reason, count });
  }
  return out.sort((a, b) => b.count - a.count);
}

module.exports = { suggestForWorkspace, namedPaths, isSkillFor, MAX_SUGGESTED_FOLDERS, MAX_SHOWN_SUGGESTIONS };
