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
 * `variableValueProblem` — with more refused, see `LOADS_CODE_FAMILIES` and
 * `LOADS_CODE_NAMES`.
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
 * Four families are refused as a whole, with a short list of names that
 * only change output, identity or where a cache lies — see
 * `LOADS_CODE_FAMILIES`. A family rule instead of single names, because the
 * single names kept missing one: `PYTHONPYCACHEPREFIX` points Python at
 * `.pyc` files the model can write, `XDG_DATA_HOME` at the folder `gh`
 * loads its extensions from, `NPM_CONFIG_GIT` at the program npm runs as
 * git. Outside the families the names below are refused one by one: the
 * known ones for the interpreters and tools an allowance is typically given
 * to. That part is not a proof that no other program reads a variable the
 * same way. Compared in upper case, like the hard list: Windows reads every
 * name that way, npm reads `npm_config_*` in any case on every system.
 */
const LOADS_CODE_NAMES = new Set([
  // Node
  'NODE_OPTIONS', 'NODE_PATH', 'NODE_REPL_EXTERNAL_MODULE',
  // Perl, Ruby
  'PERL5OPT', 'PERL5LIB', 'PERLLIB', 'PERL5DB', 'RUBYOPT', 'RUBYLIB',
  // Java
  'JAVA_TOOL_OPTIONS', '_JAVA_OPTIONS', 'JDK_JAVA_OPTIONS', 'CLASSPATH',
  // ssh: the program git or ssh asks for a passphrase
  'SSH_ASKPASS',
  // Where gh and glab read their configuration: their aliases run shell
  // commands, and the sandbox keeps the real configuration locked for that
  // reason (#1262)
  'GH_CONFIG_DIR', 'GLAB_CONFIG_DIR',
  // Commands a program runs on its own behalf — gh's pager runs on every
  // `gh pr view`, and less runs LESSOPEN on what it shows
  'EDITOR', 'VISUAL', 'PAGER', 'BROWSER', 'MANPAGER', 'GH_EDITOR', 'GH_PAGER', 'GH_BROWSER',
  'LESSOPEN', 'LESSCLOSE', 'LESSKEY', 'LESSKEYIN', 'LESSKEY_CONTENT',
  'PROMPT_COMMAND', 'PS4', 'SHELLOPTS', 'BASHOPTS',
]);
const LOADS_CODE_PREFIXES = ['BASH_FUNC_'];

/**
 * Families refused as a whole, but for the names listed with them (#1560).
 * Each listed name is one that, by the program's own documentation, neither
 * names a program nor a place code is read from.
 *
 * @type {ReadonlyArray<{ prefix: string, allowed: ReadonlySet<string> }>}
 */
const LOADS_CODE_FAMILIES = Object.freeze([
  // Python: PYTHONPATH, PYTHONSTARTUP, PYTHONPYCACHEPREFIX (.pyc read from
  // there), PYTHONBREAKPOINT and PYTHONWARNINGS (both import a module they
  // name), PYTHONHOME, PYTHONUSERBASE, … load code. These five only change
  // buffering, text encoding (a codec is looked up inside the standard
  // `encodings` package only), bytecode writing and the hash seed.
  {
    prefix: 'PYTHON',
    allowed: new Set(['PYTHONUNBUFFERED', 'PYTHONIOENCODING', 'PYTHONUTF8', 'PYTHONDONTWRITEBYTECODE', 'PYTHONHASHSEED']),
  },
  // npm: every setting can come from the environment — git, shell,
  // script-shell, node-gyp, editor, browser, prefix, userconfig name
  // programs or folders npm runs from, registry where packages come from.
  // These only move the content-addressed cache or change what npm prints.
  {
    prefix: 'NPM_CONFIG_',
    allowed: new Set(['NPM_CONFIG_CACHE', 'NPM_CONFIG_LOGLEVEL', 'NPM_CONFIG_FUND', 'NPM_CONFIG_UPDATE_NOTIFIER']),
  },
  // XDG: configuration (aliases), data (gh's extensions, shell
  // completions), state and the runtime directory (agent sockets) all hold
  // something a program acts on. The cache is the one a program rebuilds
  // when it is gone — and the one the sandbox redirects anyway (#1554).
  {
    prefix: 'XDG_',
    allowed: new Set(['XDG_CACHE_HOME']),
  },
  // git: GIT_SSH_COMMAND, GIT_CONFIG_*, GIT_DIR, GIT_EXEC_PATH, GIT_PAGER,
  // GIT_TRACE (writes a file anywhere), … pick the program or repository git
  // runs. Who a commit is by, when, and whether git may ask in a terminal
  // or take an optional lock are only data.
  {
    prefix: 'GIT_',
    allowed: new Set([
      'GIT_AUTHOR_NAME', 'GIT_AUTHOR_EMAIL', 'GIT_AUTHOR_DATE',
      'GIT_COMMITTER_NAME', 'GIT_COMMITTER_EMAIL', 'GIT_COMMITTER_DATE',
      'GIT_TERMINAL_PROMPT', 'GIT_OPTIONAL_LOCKS',
    ]),
  },
]);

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
  if (
    LOADS_CODE_NAMES.has(upper)
    || LOADS_CODE_PREFIXES.some((prefix) => upper.startsWith(prefix))
    || LOADS_CODE_FAMILIES.some((family) => upper.startsWith(family.prefix) && !family.allowed.has(upper))
  ) {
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
