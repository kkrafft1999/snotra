'use strict';

/**
 * What a workspace has of its own (#1680), for the list of workspaces: the
 * preview shows it, the search finds it. What applies in every workspace is
 * left out, so an empty answer means *as everywhere*.
 *
 *  - **Names and counts, never contents.** A variable comes without its
 *    value, the memory as a number, a rule or a skill by its name.
 *  - **Only what is kept for this folder or lies in it.** The three readers
 *    are the prompt's own ones, wired without a home folder: they find the
 *    folder's files and nothing else, with the same limits and the same
 *    check that a file does not lead out of it.
 *  - **A folder that does not answer costs its own files only.** What is
 *    stored about it is there at once; its files get `FILES_TIMEOUT_MS`.
 *
 * Whether a paired phone may work in a folder is not among it: that has a
 * page of its own.
 */

const { MEMORY_SCOPES, parseMemoryEntries } = require('../../shared/contracts/memory');
const { WORKSPACE_KINDS, furnishingKindOfTool, namedToolsOf } = require('../../shared/contracts/workspace-kinds');
const { isToolOnInBaseKit } = require('../../shared/contracts/workspace-scopes');
const { WORKSPACE_KNOWLEDGE_KEYS } = require('../../shared/contracts/workspace-settings');

/** A folder on a drive that is away must not keep the others waiting. */
const FILES_TIMEOUT_MS = 2000;
/** Folders read at the same time. */
const PARALLEL_FOLDERS = 8;
/** More entries of one kind than this are not listed one by one. */
const MAX_PER_KIND = 100;

/**
 * One thing a workspace has of its own. `kind` is one of the contract's
 * FURNISHING_KINDS; `off` says that it is on elsewhere and left out here, and
 * `readOnly` that an MCP server only reads here (#1685). `idle` is a skill that
 * lies in the folder and is not switched on. `part` narrows what is off to one
 * part of its kind (#1696): what is global in it, or remembering unasked.
 * @typedef {{ kind: string, part?: 'global'|'self', name?: string, count?: number, value?: string, off?: true, readOnly?: true, idle?: true }} OwnItem
 */

/** The kinds that are switched on and off as a whole, with their setting. */
const KNOWLEDGE_SWITCHES = Object.freeze([
  [WORKSPACE_KNOWLEDGE_KEYS.MEMORY, 'memory'],
  [WORKSPACE_KNOWLEDGE_KEYS.RULES, 'rules'],
  [WORKSPACE_KNOWLEDGE_KEYS.PROJECT_INSTRUCTIONS, 'agents'],
]);

/** The switches of the kit over one part of a kind (#1696). */
const PART_SWITCHES = Object.freeze([
  [WORKSPACE_KNOWLEDGE_KEYS.GLOBAL_MEMORY, 'memory', 'global'],
  [WORKSPACE_KNOWLEDGE_KEYS.SELF_MEMORY, 'memory', 'self'],
  [WORKSPACE_KNOWLEDGE_KEYS.GLOBAL_RULES, 'rules', 'global'],
  [WORKSPACE_KNOWLEDGE_KEYS.GLOBAL_SKILLS, 'skill', 'global'],
]);

/** @param {unknown} value @returns {any[]} */
const listOf = (value) => (Array.isArray(value) ? value.slice(0, MAX_PER_KIND) : []);

/**
 * @template T
 * @param {Promise<T>} work
 * @param {T} fallback
 * @param {number} ms
 * @returns {Promise<T>}
 */
async function within(work, fallback, ms) {
  /** @type {NodeJS.Timeout|undefined} */
  let timer;
  const late = new Promise((/** @type {(value: T) => void} */ resolve) => {
    timer = setTimeout(() => resolve(fallback), ms);
  });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * @param {object} deps
 * @param {{ readUIPrefs: () => Promise<any> }} deps.uiPrefsStore
 * @param {{ read: () => Promise<any> }} deps.toolPolicyStore
 * @param {{ readLLMConfig: () => Promise<any> }} deps.llmConfigStore
 * @param {Pick<import('../../application/ports/memory-port').MemoryPort, 'load'>} deps.memory
 * @param {Pick<import('../../application/ports/rules-port').RulesPort, 'load'>} deps.rules
 * @param {import('../../application/ports/project-instructions-port').ProjectInstructionsPort} deps.projectInstructions
 * @param {{ namesInFolder: (root: string) => Promise<string[]> }} deps.skills
 * @param {Pick<typeof import('path'), 'basename'>} deps.path
 * @param {number} [deps.filesTimeoutMs]
 * @param {Pick<Console, 'warn'>} [deps.log]
 */
function createWorkspaceOwnService({
  uiPrefsStore, toolPolicyStore, llmConfigStore, memory, rules, projectInstructions, skills, path,
  filesTimeoutMs = FILES_TIMEOUT_MS, log = console,
}) {
  /**
   * A source that cannot be read leaves its things out; the others still show.
   *
   * @param {string} what
   * @param {() => Promise<any>} read
   */
  async function readOr(what, read) {
    try {
      return await read();
    } catch (error) {
      log.warn?.(`[workspace list] ${what} could not be read: ${/** @type {any} */ (error)?.message ?? error}`);
      return null;
    }
  }

  /**
   * @param {string} root
   * @param {any} prefs
   * @param {any} config
   * @returns {OwnItem[]}
   */
  function fromSettings(root, prefs, config) {
    const scope = prefs?.workspaceScopes?.[root] || {};
    /** @type {OwnItem[]} */
    const out = [];
    /** @param {any} lists @param {(name: string) => string} kindOf */
    const scoped = (lists, kindOf) => {
      for (const name of listOf(lists?.on)) out.push({ kind: kindOf(name), name });
      for (const name of listOf(lists?.off)) out.push({ kind: kindOf(name), name, off: true });
    };
    scoped(scope.skills, () => 'skill');
    scoped(scope.mcpServers, () => 'mcp');
    // One that is off here says that and no more; one switched on here says both in one entry.
    for (const name of listOf(Object.keys(scope.mcpReadOnly || {}))) {
      const entry = out.find((item) => item.kind === 'mcp' && item.name === name);
      if (!entry) out.push({ kind: 'mcp', name, readOnly: true });
      else if (!entry.off) entry.readOnly = true;
    }
    scoped(scope.tools, furnishingKindOfTool);
    const settings = scope.settings || {};
    for (const [key, kind] of KNOWLEDGE_SWITCHES) {
      // Switched on here what is on anyway says nothing.
      if (settings[key] === false && prefs?.[key] !== false) out.push({ kind, off: true });
    }
    for (const [key, kind, part] of PART_SWITCHES) {
      if (settings[key] === false && prefs?.[key] !== false) out.push({ kind, part: /** @type {'global'|'self'} */ (part), off: true });
    }
    if (settings.pythonInterpreterPath) out.push({ kind: 'python', value: settings.pythonInterpreterPath });
    if (settings.webSearchProvider) out.push({ kind: 'web', value: settings.webSearchProvider });
    if (settings.defaultPresetId) {
      const preset = listOf(config?.presets).find((entry) => entry?.id === settings.defaultPresetId);
      const name = preset?.model || preset?.label;
      // A model that is no longer set up has no name to show.
      if (typeof name === 'string' && name) out.push({ kind: 'model', name });
    }
    return out;
  }

  /**
   * @param {string} root
   * @param {any} policy
   * @returns {OwnItem[]}
   */
  function fromPolicy(root, policy) {
    /** @type {OwnItem[]} */
    const out = [];
    const nameOf = (/** @type {string} */ file) => path.basename(file) || file;
    for (const entry of listOf(policy?.workspaceProgramAllowances?.[root])) {
      out.push({ kind: 'program', name: nameOf(entry?.script?.path || entry?.path || '') });
    }
    for (const entry of listOf(policy?.workspaceReadFolders?.[root])) out.push({ kind: 'folder', name: nameOf(entry?.path || '') });
    for (const host of listOf(policy?.workspaceHosts?.[root])) out.push({ kind: 'host', name: host });
    for (const entry of listOf(policy?.workspaceEnvironment?.[root])) out.push({ kind: 'env', name: entry?.name });
    const mode = policy?.workspaceModes?.[root];
    if (typeof mode === 'string') out.push({ kind: 'mode', value: mode });
    if (listOf(policy?.unsandboxedWorkspaces).includes(root)) out.push({ kind: 'sandbox', off: true });
    return out.filter((item) => item.kind === 'mode' || item.kind === 'sandbox' || (typeof item.name === 'string' && item.name));
  }

  /** @param {string} root @param {any} prefs @returns {Promise<OwnItem[]>} */
  async function fromFiles(root, prefs) {
    const [skillNames, listing, instructions, remembered] = await Promise.all([
      readOr('the skills of a folder', () => skills.namesInFolder(root)),
      readOr('the rules of a folder', () => rules.load({ workspaceRoot: root })),
      readOr('the AGENTS.md of a folder', () => projectInstructions.load({ workspaceRoot: root })),
      readOr('the memory of a folder', () => memory.load({ workspaceRoot: root })),
    ]);
    const entries = listOf(remembered)
      .filter((file) => file.scope === MEMORY_SCOPES.WORKSPACE)
      .reduce((sum, file) => sum + parseMemoryEntries(file.text).length, 0);
    // A folder's skill keeps its own list of what is on (#576); unreadable settings say nothing about it.
    const switchedOn = new Set(listOf(prefs?.activeWorkspaceSkills?.[root]));
    /** @type {OwnItem[]} */
    const ownSkills = listOf(skillNames).map((name) => ({ kind: 'skill', name, ...(prefs && !switchedOn.has(name) ? { idle: true } : {}) }));
    return [
      ...ownSkills,
      ...listOf(listing?.files).map((file) => ({ kind: 'rules', name: file.name })),
      ...(listOf(instructions).length > 0 ? [{ kind: 'agents' }] : []),
      ...(entries > 0 ? [{ kind: 'memory', count: entries }] : []),
    ];
  }

  /**
   * What each of these folders has of its own, by root. A folder that is
   * missing keeps what is stored about it.
   *
   * @param {Array<{ root: string, missing: boolean }>} folders
   * @returns {Promise<Record<string, OwnItem[]>>}
   */
  async function describe(folders) {
    const [prefs, policy, config] = await Promise.all([
      readOr('the settings', () => uiPrefsStore.readUIPrefs()),
      readOr('the permissions', () => toolPolicyStore.read()),
      readOr('the models', () => llmConfigStore.readLLMConfig()),
    ]);
    /** @type {Map<string, OwnItem[]>} */
    const own = new Map();
    const queue = [...folders];
    const work = async () => {
      for (let next = queue.shift(); next; next = queue.shift()) {
        const { root, missing } = next;
        const files = missing ? [] : await within(fromFiles(root, prefs), [], filesTimeoutMs);
        own.set(root, [...files, ...fromSettings(root, prefs, config), ...fromPolicy(root, policy)]);
      }
    };
    await Promise.all(Array.from({ length: Math.min(PARALLEL_FOLDERS, folders.length) }, work));
    return Object.fromEntries(own);
  }

  /**
   * The kinds nobody has unless a workspace switches them on: off in the base
   * kit with everything they consist of. Unreadable settings name none.
   *
   * @returns {Promise<string[]>}
   */
  async function offEverywhere() {
    const prefs = await readOr('the settings', () => uiPrefsStore.readUIPrefs());
    if (!prefs) return [];
    const switchedOff = KNOWLEDGE_SWITCHES.filter(([key]) => prefs[key] === false).map(([, kind]) => kind);
    const withoutTools = WORKSPACE_KINDS.map((kind) => kind.id).filter((id) => {
      const tools = namedToolsOf(id);
      return tools.length > 0 && tools.every((name) => !isToolOnInBaseKit(prefs, name));
    });
    return [...switchedOff, ...withoutTools];
  }

  return { describe, offEverywhere };
}

module.exports = { createWorkspaceOwnService };
