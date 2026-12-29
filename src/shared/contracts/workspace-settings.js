'use strict';

/**
 * The settings per workspace (#1582, concept decision 6): the knowledge
 * switches, the Python interpreter, the default model and the search provider
 * (#1691), each a value of its own on top of the base kit. Reading other
 * workspaces' chats is a tool and goes through the tool scopes of #1581.
 *
 * Stored inside the workspace's entry of `workspaceScopes` as `settings`,
 * next to its tool, MCP server and skill lists — one entry per root, one cap,
 * one place a reset clears. Absence means "as everywhere": nothing needs
 * migrating, and a value cleared again leaves no trace.
 *
 * This module runs in the renderer too and knows no platform paths: whether
 * an interpreter path stays inside the folder is decided lexically here, and
 * resolved against the root by the caller (`resolveWorkspaceInterpreter`
 * takes the `path` module).
 */

const { isRecord } = require('../runtime/is-record');
const { normalizePreviewHosts } = require('./html-preview');
const { isWebSearchProvider } = require('./web-search');

/**
 * The knowledge switches a workspace can set for itself. The kit shows the
 * last four (#1696): whether the workspace uses the global memory, rules and
 * skills — each as a whole —, and whether Snotra may remember things on its
 * own there. The first three are the folder's own level; nothing sets them any
 * more, and a choice stored before keeps its effect and its way back.
 */
const WORKSPACE_KNOWLEDGE_KEYS = Object.freeze({
  MEMORY: 'memoryWorkspaceEnabled',
  RULES: 'rulesWorkspaceEnabled',
  PROJECT_INSTRUCTIONS: 'projectInstructionsEnabled',
  GLOBAL_MEMORY: 'memoryUserEnabled',
  /** The global rules, and the global `AGENTS.md` with them. */
  GLOBAL_RULES: 'rulesUserEnabled',
  /** The user's own skills; the ones that come with the app stay. */
  GLOBAL_SKILLS: 'skillsUserEnabled',
  SELF_MEMORY: 'memorySelfEnabled',
});

/** Every value a workspace can set; each is also the name it is stored under. */
const WORKSPACE_SETTING_KEYS = Object.freeze({
  ...WORKSPACE_KNOWLEDGE_KEYS,
  PYTHON_INTERPRETER: 'pythonInterpreterPath',
  DEFAULT_MODEL: 'defaultPresetId',
  WEB_SEARCH_PROVIDER: 'webSearchProvider',
});

/**
 * The servers this workspace's HTML pages may load from (#1709). Not one of
 * WORKSPACE_SETTING_KEYS on purpose: `settings:setWorkspaceSetting` cannot
 * set it, only the preview itself (`html-preview-hosts.js`).
 */
const WORKSPACE_PREVIEW_HOSTS_KEY = 'previewHosts';

/**
 * The entry that holds while no folder is open: a copy of what the last
 * workspace left out (#1696). No folder is named like that.
 */
const NO_WORKSPACE = ':no-workspace';

const KNOWLEDGE_KEY_LIST = Object.values(WORKSPACE_KNOWLEDGE_KEYS);
const SETTING_KEY_LIST = Object.values(WORKSPACE_SETTING_KEYS);

/** The same bound as the global interpreter path (`settings.js`). */
const MAX_WORKSPACE_INTERPRETER_CHARS = 1024;
/** A model entry id longer than this is none. */
const MAX_WORKSPACE_PRESET_ID_CHARS = 200;

/** Why an interpreter path is refused for a workspace. */
const INTERPRETER_PATH_PROBLEMS = Object.freeze({
  /** `./…` that climbs out of the folder, or names the folder itself. */
  ESCAPES: 'escapes',
  /** Relative without `./`: it is not clear what it is relative to. */
  RELATIVE: 'relative',
});

/**
 * @typedef {{
 *   memoryWorkspaceEnabled?: boolean,
 *   rulesWorkspaceEnabled?: boolean,
 *   projectInstructionsEnabled?: boolean,
 *   memoryUserEnabled?: boolean,
 *   rulesUserEnabled?: boolean,
 *   skillsUserEnabled?: boolean,
 *   memorySelfEnabled?: boolean,
 *   pythonInterpreterPath?: string,
 *   defaultPresetId?: string,
 *   webSearchProvider?: string,
 *   previewHosts?: string[],
 * }} WorkspaceSettings
 */

/** @param {unknown} value */
function isWorkspaceSettingKey(value) {
  return SETTING_KEY_LIST.some((key) => key === value);
}

/** @param {unknown} value */
function isWorkspaceKnowledgeKey(value) {
  return KNOWLEDGE_KEY_LIST.some((key) => key === value);
}

/**
 * Trimmed, without control characters — they have no business in a program
 * path and would be a way in at the start.
 *
 * @param {unknown} raw
 * @returns {string}
 */
function cleanInterpreterText(raw) {
  if (typeof raw !== 'string') return '';
  return raw.trim().replace(/[\u0000-\u001f\u007f]/g, '').slice(0, MAX_WORKSPACE_INTERPRETER_CHARS);
}

/** @param {string} value */
function isFolderRelative(value) {
  return value.startsWith('./') || value.startsWith('.\\');
}

/** @param {string} value */
function isAbsoluteAnywhere(value) {
  return value.startsWith('/') || value.startsWith('\\\\') || /^[a-zA-Z]:[\\/]/.test(value);
}

/**
 * What is wrong with an interpreter path for a workspace, or `null` when
 * nothing is. Allowed are what the global setting allows — an absolute path
 * or a bare program name — and `./…` for one inside the folder, as for the
 * variables of a program allowance (#1554). A `./…` that climbs out of the
 * folder (`./../x`, `./a/../../x`) is refused, not resolved somewhere else.
 *
 * @param {string} value  cleaned
 * @returns {string|null} an INTERPRETER_PATH_PROBLEMS value
 */
function interpreterPathProblem(value) {
  if (!value) return null;
  if (isFolderRelative(value)) {
    let depth = 0;
    for (const part of value.slice(2).split(/[\\/]+/)) {
      if (!part || part === '.') continue;
      depth += part === '..' ? -1 : 1;
      if (depth < 0) return INTERPRETER_PATH_PROBLEMS.ESCAPES;
    }
    // The folder itself is no program.
    return depth === 0 ? INTERPRETER_PATH_PROBLEMS.ESCAPES : null;
  }
  if (isAbsoluteAnywhere(value)) return null;
  // A bare name (`python3.12`) is looked up on the PATH, as globally.
  if (!/[\\/]/.test(value) && !value.startsWith('~') && value !== '.' && value !== '..') return null;
  return INTERPRETER_PATH_PROBLEMS.RELATIVE;
}

/**
 * @param {unknown} raw
 * @returns {string}  '' for none
 */
function cleanPresetId(raw) {
  if (typeof raw !== 'string') return '';
  const id = raw.trim();
  return id && id.length <= MAX_WORKSPACE_PRESET_ID_CHARS && id !== '__proto__' ? id : '';
}

/**
 * One workspace's settings, cleaned: unknown keys and invalid values dropped.
 * `null` when nothing is left.
 *
 * @param {unknown} raw
 * @returns {WorkspaceSettings|null}
 */
function normalizeWorkspaceSettings(raw) {
  if (!isRecord(raw) || Array.isArray(raw)) return null;
  /** @type {WorkspaceSettings} */
  const out = {};
  for (const key of KNOWLEDGE_KEY_LIST) {
    if (typeof raw[key] === 'boolean') out[/** @type {'memoryWorkspaceEnabled'} */ (key)] = raw[key];
  }
  const interpreter = cleanInterpreterText(raw.pythonInterpreterPath);
  if (interpreter && interpreterPathProblem(interpreter) === null) out.pythonInterpreterPath = interpreter;
  const presetId = cleanPresetId(raw.defaultPresetId);
  if (presetId) out.defaultPresetId = presetId;
  if (isWebSearchProvider(raw.webSearchProvider)) out.webSearchProvider = raw.webSearchProvider;
  const previewHosts = normalizePreviewHosts(raw[WORKSPACE_PREVIEW_HOSTS_KEY]);
  if (previewHosts.length) out.previewHosts = previewHosts;
  return Object.keys(out).length > 0 ? out : null;
}

/**
 * One workspace's settings; an empty object when it has none.
 *
 * @param {unknown} scopes  `workspaceScopes` of the preferences
 * @param {string|null|undefined} root  resolved by the caller
 * @returns {WorkspaceSettings}
 */
function workspaceSettingsFor(scopes, root) {
  const key = root || NO_WORKSPACE;
  if (!isRecord(scopes) || !Object.prototype.hasOwnProperty.call(scopes, key)) return {};
  const scope = scopes[key];
  return (isRecord(scope) && normalizeWorkspaceSettings(scope.settings)) || {};
}

/**
 * A knowledge switch as it applies in `root`: the workspace's own value if it
 * has one, the base kit's otherwise. The base kit is on unless switched off.
 *
 * @param {{ workspaceScopes?: unknown, [key: string]: unknown }|null|undefined} prefs
 * @param {string|null|undefined} root
 * @param {string} key  a WORKSPACE_KNOWLEDGE_KEYS value
 */
function effectiveKnowledgeSwitch(prefs, root, key) {
  const own = /** @type {Record<string, unknown>} */ (workspaceSettingsFor(prefs?.workspaceScopes, root))[key];
  if (typeof own === 'boolean') return own;
  return prefs?.[key] !== false;
}

/**
 * The preferences with the knowledge switches as they apply in `root`, for
 * code that reads the switches straight off the preferences (the chat run,
 * the knowledge page). The global values stay the base kit in the store.
 *
 * @template {Record<string, any>} T
 * @param {T} prefs
 * @param {string|null|undefined} root
 * @returns {T}
 */
function withWorkspaceKnowledge(prefs, root) {
  if (!prefs || typeof prefs !== 'object') return prefs;
  const own = workspaceSettingsFor(prefs.workspaceScopes, root);
  if (!KNOWLEDGE_KEY_LIST.some((key) => typeof /** @type {Record<string, unknown>} */ (own)[key] === 'boolean')) return prefs;
  /** @type {Record<string, any>} */
  const out = { ...prefs };
  for (const key of KNOWLEDGE_KEY_LIST) out[key] = effectiveKnowledgeSwitch(prefs, root, key);
  // The base kit's own switch over the global rules never reached the global
  // `AGENTS.md`; the workspace's does, so it is reported apart.
  out.userInstructionsEnabled = usesGlobalInstructions(prefs, root);
  return /** @type {T} */ (out);
}

/**
 * Whether the global `AGENTS.md` goes along in `root`: unless the workspace
 * does without the global rules (#1696).
 *
 * @param {{ workspaceScopes?: unknown }|null|undefined} prefs
 * @param {string|null|undefined} root
 */
function usesGlobalInstructions(prefs, root) {
  return workspaceSettingsFor(prefs?.workspaceScopes, root).rulesUserEnabled !== false;
}

/**
 * The interpreter path that applies in `root`, `./…` resolved against it.
 * '' means "find one" (the platform's candidates).
 *
 * @param {Pick<typeof import('path'), 'resolve'>} pathMod
 * @param {{ workspaceScopes?: unknown, pythonInterpreterPath?: unknown }|null|undefined} prefs
 * @param {string|null|undefined} root
 * @returns {{ path: string, source: 'workspace'|'base' }}
 */
function resolveWorkspaceInterpreter(pathMod, prefs, root) {
  const own = workspaceSettingsFor(prefs?.workspaceScopes, root).pythonInterpreterPath;
  if (own && root) {
    return { path: isFolderRelative(own) ? pathMod.resolve(root, own) : own, source: 'workspace' };
  }
  return { path: cleanInterpreterText(prefs?.pythonInterpreterPath), source: 'base' };
}

/**
 * The renderer's request to set one value for a workspace
 * (`settings:setWorkspaceSetting`), checked field by field. `value: null` —
 * or '' for a path or a model — clears it: *As everywhere*. `null` for
 * anything malformed; `problem` for an interpreter path that is refused.
 *
 * @param {unknown} raw
 * @returns {{ root: string, key: string, value: boolean|string|null, problem?: string }|null}
 */
function normalizeWorkspaceSettingRequest(raw) {
  if (!isRecord(raw)) return null;
  const root = typeof raw.root === 'string' ? raw.root.trim() : '';
  if (!root || root.length > 4096 || !isWorkspaceSettingKey(raw.key)) return null;
  const key = /** @type {string} */ (raw.key);
  if (raw.value === null) return { root, key, value: null };
  if (isWorkspaceKnowledgeKey(key)) {
    return typeof raw.value === 'boolean' ? { root, key, value: raw.value } : null;
  }
  if (typeof raw.value !== 'string') return null;
  if (key === WORKSPACE_SETTING_KEYS.PYTHON_INTERPRETER) {
    const value = cleanInterpreterText(raw.value);
    if (!value) return { root, key, value: null };
    const problem = interpreterPathProblem(value);
    return problem ? { root, key, value, problem } : { root, key, value };
  }
  if (!raw.value.trim()) return { root, key, value: null };
  if (key === WORKSPACE_SETTING_KEYS.WEB_SEARCH_PROVIDER) {
    return isWebSearchProvider(raw.value) ? { root, key, value: raw.value } : null;
  }
  const presetId = cleanPresetId(raw.value);
  return presetId ? { root, key, value: presetId } : null;
}

module.exports = {
  NO_WORKSPACE,
  WORKSPACE_KNOWLEDGE_KEYS,
  WORKSPACE_SETTING_KEYS,
  WORKSPACE_PREVIEW_HOSTS_KEY,
  INTERPRETER_PATH_PROBLEMS,
  isWorkspaceSettingKey,
  isWorkspaceKnowledgeKey,
  interpreterPathProblem,
  normalizeWorkspaceSettings,
  normalizeWorkspaceSettingRequest,
  workspaceSettingsFor,
  effectiveKnowledgeSwitch,
  withWorkspaceKnowledge,
  usesGlobalInstructions,
  resolveWorkspaceInterpreter,
};
