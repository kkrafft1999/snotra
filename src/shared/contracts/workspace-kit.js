'use strict';

/**
 * Where a workspace's switches start (#1696). Nothing global is switched on
 * or off any more: what is there holds in every workspace, and each one leaves
 * out what it does not want. So
 *
 *  - what used to be off for every workspace moves, once, into each one that
 *    is known (`kitIntoWorkspaces`): the same things are on as before,
 *  - a workspace opened for the first time starts with the switches of the
 *    one before it (`openWorkspaceKit`), and
 *  - without a folder the switches of the last one hold (`NO_WORKSPACE`).
 *
 * Python, the shell and reading other workspaces' chats go the other way: they
 * are off until a workspace switches them on, and are never passed on. Whatever
 * goes wrong here, a workspace without an entry has them off.
 *
 * Pure: the store runs these inside its lock.
 */

const { isRecord } = require('../runtime/is-record');
const { parseQualifiedMcpToolName } = require('./mcp');
const { NO_WORKSPACE, WORKSPACE_KNOWLEDGE_KEYS } = require('./workspace-settings');
const {
  CONNECTION_TOOLS, EXECUTION_TOOL_PREFS, WORKSPACE_SCOPE_KINDS, isToolOnInBaseKit, isWorkspaceGrantedTool, normalizeWorkspaceScopes, scopeFor,
} = require('./workspace-scopes');

/** What `kitIntoWorkspaces` brings a preferences file to. */
const WORKSPACE_KIT_VERSION = 1;
/** As many workspaces as can have an entry of their own. */
const MAX_KNOWN = 500;

const { MEMORY, RULES, PROJECT_INSTRUCTIONS, GLOBAL_MEMORY, SELF_MEMORY } = WORKSPACE_KNOWLEDGE_KEYS;
/** The switches over a whole level that used to hold for every workspace. */
const LEVEL_SWITCHES = Object.freeze([MEMORY, RULES, PROJECT_INSTRUCTIONS, GLOBAL_MEMORY, SELF_MEMORY]);

/**
 * `known`: the workspaces that have started already, `last` the one opened
 * last, `fresh` the newest one and whose switches it took over.
 *
 * @typedef {{ version: number, known: string[], last: string|null, fresh?: { root: string, like: string } }} WorkspaceKit
 * @typedef {Record<string, any>} Prefs
 */

/** @param {unknown} value */
const isRoot = (value) => typeof value === 'string' && value.trim() !== '' && value !== '__proto__' && value !== NO_WORKSPACE;

/**
 * @param {unknown} raw
 * @returns {WorkspaceKit|null}
 */
function normalizeWorkspaceKit(raw) {
  if (!isRecord(raw) || !Number.isInteger(raw.version) || Number(raw.version) < 1) return null;
  const known = [...new Set((Array.isArray(raw.known) ? raw.known : []).filter(isRoot))].slice(-MAX_KNOWN);
  const fresh = isRecord(raw.fresh) && isRoot(raw.fresh.root) && isRoot(raw.fresh.like)
    ? { root: String(raw.fresh.root), like: String(raw.fresh.like) } : null;
  return { version: Number(raw.version), known, last: isRoot(raw.last) ? String(raw.last) : null, ...(fresh ? { fresh } : {}) };
}

/**
 * What a new workspace takes over from another: what is left out there, and
 * the switches over the knowledge. Never what is on only there — a grant is
 * not passed on —, nor a file inside that folder, the model or the mode.
 *
 * @param {unknown} scopes
 * @param {string|null|undefined} from
 * @returns {Record<string, any>|null}
 */
function inheritedScope(scopes, from) {
  if (!from || !isRecord(scopes) || !isRecord(scopes[from])) return null;
  const scope = /** @type {Record<string, any>} */ (scopes[from]);
  /** @type {Record<string, any>} */
  const out = {};
  for (const kind of Object.values(WORKSPACE_SCOPE_KINDS)) {
    const off = scopeFor(scopes, from, kind).off.filter((name) => !isWorkspaceGrantedTool(name));
    if (off.length > 0) out[kind] = { on: [], off };
  }
  if (isRecord(scope.mcpReadOnly)) out.mcpReadOnly = scope.mcpReadOnly;
  /** @type {Record<string, unknown>} */
  const settings = {};
  for (const key of [...Object.values(WORKSPACE_KNOWLEDGE_KEYS), 'webSearchProvider']) {
    if (scope.settings?.[key] !== undefined) settings[key] = scope.settings[key];
  }
  if (Object.keys(settings).length > 0) out.settings = settings;
  return Object.keys(out).length > 0 ? out : null;
}

/** @param {Prefs} prefs @param {Record<string, any>|null} scopes */
function withScopes(prefs, scopes) {
  const next = { ...prefs };
  const cleaned = scopes ? normalizeWorkspaceScopes(scopes) : null;
  if (cleaned) next.workspaceScopes = cleaned;
  else delete next.workspaceScopes;
  return next;
}

/** Without a folder the switches of the last workspace hold. @param {Prefs} prefs */
function withoutFolder(prefs) {
  const scopes = { ...(prefs.workspaceScopes || {}) };
  const inherited = inheritedScope(scopes, prefs.workspaceKit?.last);
  if (JSON.stringify(inherited ?? undefined) === JSON.stringify(scopes[NO_WORKSPACE])) return prefs;
  if (inherited) scopes[NO_WORKSPACE] = inherited;
  else delete scopes[NO_WORKSPACE];
  return withScopes(prefs, scopes);
}

/**
 * The preferences with every switch that held for all workspaces moved into
 * the known ones: what is on in each of them stays exactly the same. Done
 * once; `workspaceKit.version` says so.
 *
 * The tools of an MCP server the user ticked off stay as they are: they say
 * what the server offers at all. So does `enabled` of a server — one that is
 * not enabled is set up and not used.
 *
 * @param {Prefs} prefs
 * @param {{ roots: string[], last?: string|null, globalRuleKeys?: string[] }} known  resolved roots; the switch keys of
 *   the global rules there are, for someone who had them off as a whole
 * @returns {Prefs}
 */
function kitIntoWorkspaces(prefs, { roots, last = null, globalRuleKeys = [] }) {
  if (prefs.workspaceKit?.version >= WORKSPACE_KIT_VERSION) return prefs;
  const known = [...new Set(roots.filter(isRoot))].slice(-MAX_KNOWN);
  const disabled = Array.isArray(prefs.disabledTools) ? prefs.disabledTools : [];
  // Off for everyone: from now on left out of each workspace.
  const leftOut = disabled.filter((name) => !parseQualifiedMcpToolName(name) && !isWorkspaceGrantedTool(name));
  const granted = [...Object.keys(EXECUTION_TOOL_PREFS), ...CONNECTION_TOOLS];
  /** @type {Record<string, any>} */
  const scopes = { ...(prefs.workspaceScopes || {}) };
  for (const root of known) {
    const own = scopes[root] || {};
    const lists = scopeFor(scopes, root, WORKSPACE_SCOPE_KINDS.TOOLS);
    const off = new Set(lists.off);
    const on = new Set(lists.on);
    for (const name of leftOut) {
      // Switched on here alone: with the tick gone it is on by itself.
      if (on.has(name)) on.delete(name);
      else off.add(name);
    }
    for (const name of granted) {
      if (isToolOnInBaseKit(prefs, name) && !off.has(name)) on.add(name);
      off.delete(name);
    }
    /** @type {Record<string, unknown>} */
    const settings = { ...(own.settings || {}) };
    for (const key of LEVEL_SWITCHES) {
      if (prefs[key] === false && typeof settings[key] !== 'boolean') settings[key] = false;
    }
    scopes[root] = { ...own, tools: { on: [...on], off: [...off] }, settings };
  }
  /** @type {Prefs} */
  const next = {
    ...prefs,
    disabledTools: [...disabled.filter((name) => parseQualifiedMcpToolName(name)), ...CONNECTION_TOOLS],
    // The switch over all global rules never reached AGENTS.md: the files themselves go out of use.
    disabledRules: prefs.rulesUserEnabled === false
      ? [...new Set([...(Array.isArray(prefs.disabledRules) ? prefs.disabledRules : []), ...globalRuleKeys])]
      : prefs.disabledRules,
    rulesUserEnabled: true,
    workspaceKit: { version: WORKSPACE_KIT_VERSION, known, last: isRoot(last) ? last : null },
  };
  for (const pref of Object.values(EXECUTION_TOOL_PREFS)) next[pref] = false;
  for (const key of LEVEL_SWITCHES) next[key] = true;
  return withoutFolder(withScopes(next, scopes));
}

/**
 * The preferences after `root` was opened: a workspace that is new starts
 * with the switches of the one before it; without one open, the last one's
 * hold on.
 *
 * @param {Prefs} prefs
 * @param {string|null} root  resolved
 * @returns {Prefs}
 */
function openWorkspaceKit(prefs, root) {
  if (!root) return withoutFolder(prefs);
  const kit = normalizeWorkspaceKit(prefs.workspaceKit) || { version: WORKSPACE_KIT_VERSION, known: [], last: null };
  if (kit.known.includes(root)) return kit.last === root ? prefs : { ...prefs, workspaceKit: { ...kit, last: root } };
  const scopes = { ...(prefs.workspaceScopes || {}) };
  const inherited = kit.last ? inheritedScope(scopes, kit.last) : null;
  const started = !scopes[root];
  if (inherited && started) scopes[root] = inherited;
  const { fresh: _before, ...rest } = kit;
  return withScopes({
    ...prefs,
    workspaceKit: {
      ...rest, known: [...kit.known, root].slice(-MAX_KNOWN), last: root,
      ...(kit.last && started ? { fresh: { root, like: kit.last } } : {}),
    },
  }, scopes);
}

/**
 * Whether `root` still has just what it started with: then nothing in it is
 * the user's own choice yet, and *Set up like …* starts from nothing.
 *
 * @param {Prefs} prefs
 * @param {string} root
 */
function isUntouched(prefs, root) {
  const { fresh } = normalizeWorkspaceKit(prefs.workspaceKit) || {};
  if (fresh?.root !== root) return false;
  const text = (/** @type {unknown} */ scope) => JSON.stringify(normalizeWorkspaceScopes({ [root]: scope || {} })?.[root] ?? {});
  return text(prefs.workspaceScopes?.[root]) === text(inheritedScope(prefs.workspaceScopes, fresh.like));
}

/**
 * A workspace that is gone from the list starts anew when it comes back.
 *
 * @param {Prefs} prefs
 * @param {string} root
 * @returns {Prefs}
 */
function forgetWorkspaceKit(prefs, root) {
  const kit = normalizeWorkspaceKit(prefs.workspaceKit);
  if (!kit?.known.includes(root)) return prefs;
  return { ...prefs, workspaceKit: { ...kit, known: kit.known.filter((entry) => entry !== root), last: kit.last === root ? null : kit.last } };
}

module.exports = {
  WORKSPACE_KIT_VERSION, normalizeWorkspaceKit, inheritedScope, kitIntoWorkspaces, openWorkspaceKit, isUntouched, forgetWorkspaceKit,
};
