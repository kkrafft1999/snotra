'use strict';

/**
 * Environment variables for every shell and Python run of a workspace, or of
 * every workspace (#1560).
 *
 * A program allowance's variables (#1554) belong to one program; these apply
 * to every `shell_execute` and `run_python` run in the scope they are set
 * for, allowance or not — so a line that needs `LANG` or a build cache stays
 * a simple command and keeps its program allowance.
 *
 * Two scopes, as for allowances (#1119): a workspace's own list and the list
 * for every workspace (the base kit). Where both set a name, the workspace's
 * value wins; an allowance's own variable wins over both (concept §2,
 * rule 4). The values are no secrets: they are shown in plain sight on the
 * workspace page, in the settings and on the approval card.
 *
 * The rules for a name and a value are #1554's — `variableNameProblem` and
 * `variableValueProblem` — with one list more, see `LOADS_CODE_NAMES`.
 */

const { isRecord } = require('../runtime/is-record');
const {
  CREDENTIAL_NAME_PROBLEMS,
  variableNameProblem,
  variableValueProblem,
} = require('./program-allowances');

const ENVIRONMENT_LIMITS = Object.freeze({
  /** Per scope: enough for a build's handful, not a dumped environment. */
  MAX_VARIABLES: 20,
});

/** Why a name is refused here: #1554's reasons, and one of its own. */
const ENVIRONMENT_NAME_PROBLEMS = Object.freeze({
  ...CREDENTIAL_NAME_PROBLEMS,
  /** Makes a program load code it would not load otherwise. */
  LOADS_CODE: 'loads-code',
});

/**
 * Names that make an interpreter or a tool load and run code from where the
 * variable points — refused for a workspace or every workspace, allowed (as
 * before) on a single program's allowance.
 *
 * Why the difference: an allowance's variable reaches the one program the
 * user trusted with it, and is confirmed for that program. A variable of
 * the workspace reaches every run there, including every run a program
 * allowance widens — with its domains, its folders and its token — and the
 * runs of helper scripts whose content was confirmed by fingerprint (#1418).
 * The model can write files into the project folder. `PYTHONPATH=./lib`
 * would let it put a `sitecustomize.py` into an allowed Python script that
 * holds `GH_TOKEN`; `NODE_OPTIONS=--require ./x.js` the same for a Node
 * tool; `GIT_SSH_COMMAND` or `GIT_CONFIG_*` would swap the program `git`
 * starts. None of that could an allowance variable do to *other* programs,
 * so none of it may come from a variable that applies to all of them. The
 * hard list of #1554 (PATH, HOME, LD_*, DYLD_*, BASH_ENV, ENV, ZDOTDIR, …)
 * is refused here as well, through `variableNameProblem`.
 *
 * The list holds the names known to do that for the interpreters and tools
 * an allowance is typically given to; it is not a proof that no other
 * program reads a variable the same way. Compared in upper case, like the
 * hard list.
 */
const LOADS_CODE_NAMES = new Set([
  // Python
  'PYTHONPATH', 'PYTHONHOME', 'PYTHONSTARTUP', 'PYTHONUSERBASE', 'PYTHONEXECUTABLE', 'PYTHONINSPECT',
  // Node
  'NODE_OPTIONS', 'NODE_PATH', 'NODE_REPL_EXTERNAL_MODULE',
  // Perl, Ruby
  'PERL5OPT', 'PERL5LIB', 'PERLLIB', 'PERL5DB', 'RUBYOPT', 'RUBYLIB',
  // Java
  'JAVA_TOOL_OPTIONS', '_JAVA_OPTIONS', 'JDK_JAVA_OPTIONS', 'CLASSPATH',
  // git and ssh: the program git starts, and where it reads its config
  'GIT_SSH', 'GIT_SSH_COMMAND', 'GIT_EXEC_PATH', 'GIT_ASKPASS', 'SSH_ASKPASS', 'GIT_PROXY_COMMAND',
  'GIT_EXTERNAL_DIFF', 'GIT_TEMPLATE_DIR', 'GIT_EDITOR', 'GIT_PAGER', 'GIT_SEQUENCE_EDITOR',
  // Which repository git opens: a crafted one runs its hooks and core.fsmonitor
  'GIT_DIR', 'GIT_COMMON_DIR', 'GIT_WORK_TREE',
  // Where gh, glab, git and npm read their configuration: gh and glab
  // aliases run shell commands, and the sandbox keeps their real
  // configuration locked for that reason (#1262)
  'GH_CONFIG_DIR', 'GLAB_CONFIG_DIR', 'XDG_CONFIG_HOME', 'NPM_CONFIG_USERCONFIG', 'NPM_CONFIG_GLOBALCONFIG',
  'NPM_CONFIG_SCRIPT_SHELL', 'NPM_CONFIG_NODE_OPTIONS',
  // Commands a program runs on its own behalf
  'EDITOR', 'VISUAL', 'PAGER', 'BROWSER', 'PROMPT_COMMAND', 'PS4', 'SHELLOPTS', 'BASHOPTS',
]);
const LOADS_CODE_PREFIXES = ['GIT_CONFIG', 'BASH_FUNC_'];

/**
 * Whether a name can be set for a workspace or every workspace, and why not.
 *
 * @param {unknown} value
 * @returns {string|null}  one of ENVIRONMENT_NAME_PROBLEMS, or null
 */
function environmentNameProblem(value) {
  const problem = variableNameProblem(value);
  if (problem !== null) return problem;
  const upper = String(value).trim().toUpperCase();
  if (LOADS_CODE_NAMES.has(upper) || LOADS_CODE_PREFIXES.some((prefix) => upper.startsWith(prefix))) {
    return ENVIRONMENT_NAME_PROBLEMS.LOADS_CODE;
  }
  return null;
}

/**
 * @typedef {{ name: string, value: string }} EnvironmentVariable
 * @typedef {'workspace'|'global'} EnvironmentScope
 * @typedef {{ name: string, value: string, scope: EnvironmentScope }} RunEnvironmentVariable
 */

/**
 * One variable, trimmed, or null when its name or value is refused.
 *
 * @param {unknown} raw
 * @returns {EnvironmentVariable|null}
 */
function normalizeEnvironmentVariable(raw) {
  if (!isRecord(raw) || typeof raw.name !== 'string' || typeof raw.value !== 'string') return null;
  const name = raw.name.trim();
  const value = raw.value.trim();
  if (environmentNameProblem(name) !== null || variableValueProblem(value) !== null) return null;
  return { name, value };
}

/**
 * A scope's list: valid entries, each name once (the first), at most
 * MAX_VARIABLES, sorted by name.
 *
 * @param {unknown} value
 * @returns {EnvironmentVariable[]}
 */
function normalizeEnvironment(value) {
  /** @type {EnvironmentVariable[]} */
  const out = [];
  for (const raw of Array.isArray(value) ? value : []) {
    const entry = normalizeEnvironmentVariable(raw);
    if (!entry || out.some((other) => other.name === entry.name)) continue;
    out.push(entry);
    if (out.length >= ENVIRONMENT_LIMITS.MAX_VARIABLES) break;
  }
  return out.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

/**
 * Root → that workspace's list; a root without any is dropped.
 *
 * @param {unknown} value
 * @returns {Record<string, EnvironmentVariable[]>}
 */
function normalizeWorkspaceEnvironment(value) {
  /** @type {Record<string, EnvironmentVariable[]>} */
  const out = {};
  if (!isRecord(value)) return out;
  for (const [root, raw] of Object.entries(value)) {
    if (typeof root !== 'string' || !root) continue;
    const list = normalizeEnvironment(raw);
    if (list.length > 0) out[root] = list;
  }
  return out;
}

/**
 * What a run in a workspace gets: the workspace's own variables, and those
 * for every workspace it does not set itself. Sorted by name, each with the
 * scope it comes from.
 *
 * @param {unknown} globalList
 * @param {unknown} ownList
 * @returns {RunEnvironmentVariable[]}
 */
function combineEnvironment(globalList, ownList) {
  const own = normalizeEnvironment(ownList);
  /** @type {RunEnvironmentVariable[]} */
  const out = [
    ...own.map((entry) => ({ ...entry, scope: /** @type {EnvironmentScope} */ ('workspace') })),
    ...normalizeEnvironment(globalList)
      .filter((entry) => !own.some((other) => other.name === entry.name))
      .map((entry) => ({ ...entry, scope: /** @type {EnvironmentScope} */ ('global') })),
  ];
  return out.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

/**
 * A run's environment as an approved plan carries it: only well-formed
 * entries, each name once — what the card showed is what the run gets.
 *
 * @param {unknown} value
 * @returns {RunEnvironmentVariable[]}
 */
function normalizeRunEnvironment(value) {
  /** @type {RunEnvironmentVariable[]} */
  const out = [];
  for (const raw of Array.isArray(value) ? value : []) {
    const entry = normalizeEnvironmentVariable(raw);
    if (!entry || out.some((other) => other.name === entry.name)) continue;
    out.push({ ...entry, scope: isRecord(raw) && raw.scope === 'workspace' ? 'workspace' : 'global' });
    if (out.length >= ENVIRONMENT_LIMITS.MAX_VARIABLES * 2) break;
  }
  return out;
}

module.exports = {
  ENVIRONMENT_LIMITS,
  ENVIRONMENT_NAME_PROBLEMS,
  environmentNameProblem,
  normalizeEnvironmentVariable,
  normalizeEnvironment,
  normalizeWorkspaceEnvironment,
  combineEnvironment,
  normalizeRunEnvironment,
};
