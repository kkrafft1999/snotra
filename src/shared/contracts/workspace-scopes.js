'use strict';

/**
 * Tools, MCP servers and skills per workspace (#1581, concept decision 2):
 * the base kit plus what a workspace adds or leaves out.
 *
 * The base kit is what the settings say for every folder — `disabledTools`,
 * the execution switches, the `enabled` flag of an MCP server, the global
 * skill selection. A workspace can add an item that is off there (*Only
 * here*) or leave out one that is on (*Off here*). There is no third layer.
 *
 * An MCP server has one state in between (#1685): *Read only*. The choice is
 * stored for the server, not as a list of the tools it takes away, so a tool
 * the server brings later is judged by the same rule. It is kept next to the
 * two lists and says nothing about whether the server is on: it only ever
 * takes tools away, from a server that is on here.
 *
 * Stored in the UI preferences as `workspaceScopes`, keyed by the resolved
 * workspace root like `activeWorkspaceSkills`. The caller resolves the root:
 * this module runs in the renderer too and knows no platform paths.
 *
 * Absence means "inherit", so nothing needs migrating: today's global values
 * are the base kit, and nothing a user switched off comes back on.
 */

const { isRecord } = require('../runtime/is-record');
const { isValidMcpServerId, parseQualifiedMcpToolName } = require('./mcp');
const { isReadingMcpTool } = require('./mcp-tool-reading');
const { NO_WORKSPACE, normalizeWorkspaceSettings } = require('./workspace-settings');

/** The three kinds of item a workspace can scope. */
const WORKSPACE_SCOPE_KINDS = Object.freeze({
  TOOLS: 'tools',
  MCP_SERVERS: 'mcpServers',
  SKILLS: 'skills',
});

/** What the user picks for an item in a workspace. */
const WORKSPACE_SCOPE_CHOICES = Object.freeze({
  INHERIT: 'inherit',
  HERE: 'here',
  OFF_HERE: 'offHere',
  /** An MCP server: only its reading tools (#1685). Never switches one on that is off. */
  READ_ONLY: 'readOnly',
  /** An MCP server: all its tools again, wherever it is on — *Only here* stays that. */
  ALL_TOOLS: 'allTools',
  /** An MCP server: on or off as the base kit has it, and what the user chose about reading stays. */
  FOLLOW: 'follow',
  /** A tool of a server that only reads here: the user says it reads, and takes that back. */
  READS: 'reads',
  READS_NOT: 'readsNot',
});

/** What each kind of item can be set to. */
const PLAIN_CHOICES = Object.freeze([WORKSPACE_SCOPE_CHOICES.INHERIT, WORKSPACE_SCOPE_CHOICES.HERE, WORKSPACE_SCOPE_CHOICES.OFF_HERE]);
const CHOICES_OF_KIND = Object.freeze({
  tools: Object.freeze([...PLAIN_CHOICES, WORKSPACE_SCOPE_CHOICES.READS, WORKSPACE_SCOPE_CHOICES.READS_NOT]),
  mcpServers: Object.freeze([...PLAIN_CHOICES, WORKSPACE_SCOPE_CHOICES.READ_ONLY, WORKSPACE_SCOPE_CHOICES.ALL_TOOLS,
    WORKSPACE_SCOPE_CHOICES.FOLLOW]),
  skills: PLAIN_CHOICES,
});

/**
 * Where an item applies, as a row on the workspace page reports it:
 * on in every workspace, on only here, on everywhere but left out here, or off.
 */
const ITEM_SCOPES = Object.freeze({
  EVERYWHERE: 'everywhere',
  HERE: 'here',
  OFF_HERE: 'offHere',
  OFF: 'off',
  /** A tool that is on, but may change something, of a server that only reads here (#1685). */
  READ_ONLY: 'readOnly',
});

/**
 * The execution tools and the preference that switches each on globally
 * (#86, #102). Switching one on — globally or for a workspace — needs the
 * user's confirmation (#1104).
 */
const EXECUTION_TOOL_PREFS = Object.freeze({
  shell_execute: 'shellExecutionEnabled',
  run_python: 'pythonExecutionEnabled',
});

/**
 * Tools that reach past the open folder and count as a *Connection* (#1582,
 * concept §8): off in a workspace unless it has the tool *Only here* or the
 * base kit has it on. A chat's card cannot bring one back — like *Off here*,
 * it is a block, not a hiding place. `read_chats` reads every folder's chats
 * (#1569).
 */
const CONNECTION_TOOLS = Object.freeze(['read_chats']);

/**
 * The tools a workspace has only once the user switched them on in it
 * (#1696): what runs commands, and what reads other workspaces' chats. Off
 * everywhere else, without an entry that says so — an entry that is missing
 * must never let one of them run.
 *
 * @param {unknown} name
 */
const isWorkspaceGrantedTool = (name) => typeof name === 'string'
  && (Object.prototype.hasOwnProperty.call(EXECUTION_TOOL_PREFS, name) || CONNECTION_TOOLS.includes(name));

/** More workspaces than this with a scope of their own are not kept. */
const MAX_WORKSPACE_SCOPE_ROOTS = 500;
/** More names than this per list are not kept. */
const MAX_WORKSPACE_SCOPE_NAMES = 500;
/** A name longer than this is no tool, server or skill name. */
const MAX_WORKSPACE_SCOPE_NAME_CHARS = 200;

const KIND_LIST = Object.values(WORKSPACE_SCOPE_KINDS);

/**
 * @typedef {{ on: string[], off: string[] }} ScopeLists
 * @typedef {{ tools?: ScopeLists, mcpServers?: ScopeLists, skills?: ScopeLists,
 *   mcpReadOnly?: Record<string, string[]>,
 *   settings?: import('./workspace-settings').WorkspaceSettings }} WorkspaceScope
 * @typedef {Record<string, WorkspaceScope>} WorkspaceScopes
 */

/** @param {unknown} value */
function isWorkspaceScopeKind(value) {
  return KIND_LIST.some((kind) => kind === value);
}

/** @param {unknown} value */
function isWorkspaceScopeChoice(value) {
  return Object.values(WORKSPACE_SCOPE_CHOICES).some((choice) => choice === value);
}

/**
 * @param {unknown} kind
 * @param {unknown} choice
 */
function isChoiceOfKind(kind, choice) {
  return isWorkspaceScopeKind(kind)
    && CHOICES_OF_KIND[/** @type {keyof typeof CHOICES_OF_KIND} */ (kind)].some((/** @type {string} */ entry) => entry === choice);
}

/**
 * @param {unknown} raw
 * @returns {string[]}
 */
function cleanNames(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  for (const entry of raw) {
    if (seen.size >= MAX_WORKSPACE_SCOPE_NAMES) break;
    if (typeof entry !== 'string') continue;
    const name = entry.trim();
    if (!name || name.length > MAX_WORKSPACE_SCOPE_NAME_CHARS || name === '__proto__') continue;
    seen.add(name);
  }
  return [...seen];
}

/**
 * One kind's lists, an item in at most one of them (`on` wins a clash).
 *
 * @param {unknown} raw
 * @returns {ScopeLists|null}
 */
function normalizeScopeLists(raw) {
  if (!isRecord(raw)) return null;
  const on = cleanNames(raw.on);
  const onSet = new Set(on);
  const off = cleanNames(raw.off).filter((name) => !onSet.has(name));
  return on.length || off.length ? { on, off } : null;
}

/**
 * The servers that only read in a workspace (#1685), each with the tools the
 * user said read as well. Whatever stands where that list belongs, the server
 * stays read-only: a damaged entry loses the corrections, not the restriction.
 *
 * @param {unknown} raw
 * @returns {Record<string, string[]>|null}
 */
function normalizeReadOnlyServers(raw) {
  if (!isRecord(raw)) return null;
  /** @type {Record<string, string[]>} */
  const out = {};
  for (const id of Object.keys(raw).filter(isValidMcpServerId).slice(0, MAX_WORKSPACE_SCOPE_NAMES)) out[id] = cleanNames(raw[id]);
  return Object.keys(out).length > 0 ? out : null;
}

/**
 * The stored scopes, cleaned: unknown kinds, empty lists and empty roots
 * dropped. A workspace's own values (#1582) are kept under `settings`.
 * `null` when nothing is left.
 *
 * @param {unknown} raw
 * @returns {WorkspaceScopes|null}
 */
function normalizeWorkspaceScopes(raw) {
  if (!isRecord(raw) || Array.isArray(raw)) return null;
  /** @type {WorkspaceScopes} */
  const out = {};
  let count = 0;
  for (const [root, value] of Object.entries(raw)) {
    if (count >= MAX_WORKSPACE_SCOPE_ROOTS) break;
    // `__proto__` would set the prototype instead of a key; no root is named so.
    if (typeof root !== 'string' || !root.trim() || root === '__proto__' || !isRecord(value)) continue;
    /** @type {WorkspaceScope} */
    const scope = {};
    for (const kind of KIND_LIST) {
      const lists = normalizeScopeLists(value[kind]);
      if (lists) scope[kind] = lists;
    }
    const mcpReadOnly = normalizeReadOnlyServers(value.mcpReadOnly);
    if (mcpReadOnly) scope.mcpReadOnly = mcpReadOnly;
    const settings = normalizeWorkspaceSettings(value.settings);
    if (settings) scope.settings = settings;
    if (Object.keys(scope).length === 0) continue;
    out[root] = scope;
    count += 1;
  }
  return count > 0 ? out : null;
}

/**
 * One workspace's lists of one kind; empty lists when it has none.
 *
 * @param {unknown} scopes
 * @param {string|null|undefined} root  resolved by the caller
 * @param {string} kind
 * @returns {ScopeLists}
 */
function scopeFor(scopes, root, kind) {
  const key = root || NO_WORKSPACE;
  if (!isRecord(scopes) || !Object.prototype.hasOwnProperty.call(scopes, key)) return { on: [], off: [] };
  const scope = scopes[key];
  const lists = isRecord(scope) ? scope[kind] : null;
  if (!isRecord(lists)) return { on: [], off: [] };
  return {
    on: Array.isArray(lists.on) ? lists.on.filter((name) => typeof name === 'string') : [],
    off: Array.isArray(lists.off) ? lists.off.filter((name) => typeof name === 'string') : [],
  };
}

/**
 * The servers that only read in `root`, each with the tools the user said
 * read as well (#1685).
 *
 * @param {unknown} scopes
 * @param {string|null|undefined} root
 * @returns {Record<string, string[]>}
 */
function readOnlyServersIn(scopes, root) {
  const key = root || NO_WORKSPACE;
  if (!isRecord(scopes) || !Object.prototype.hasOwnProperty.call(scopes, key)) return {};
  const scope = scopes[key];
  return (isRecord(scope) && normalizeReadOnlyServers(scope.mcpReadOnly)) || {};
}

/**
 * The tools the user said read, of a server that only reads in `root`; `null`
 * for a server without that restriction.
 *
 * @param {unknown} scopes
 * @param {string|null|undefined} root
 * @param {string} serverId
 * @returns {string[]|null}
 */
function readOnlyServerIn(scopes, root, serverId) {
  const servers = readOnlyServersIn(scopes, root);
  return Object.prototype.hasOwnProperty.call(servers, serverId) ? servers[serverId] : null;
}

/**
 * Does the tool belong to a server that only reads in `root`, and is it not
 * one of those that read — by Snotra's rule on its name, or because the user
 * said so (#1685)? The one question behind everything *Read only* takes away.
 *
 * @param {unknown} scopes
 * @param {string|null|undefined} root
 * @param {unknown} toolName  as the model calls it
 */
function isTakenAwayByReadOnly(scopes, root, toolName) {
  const parsed = parseQualifiedMcpToolName(toolName);
  if (!parsed) return false;
  const reads = readOnlyServerIn(scopes, root, parsed.serverId);
  return reads !== null && !reads.includes(parsed.name) && !isReadingMcpTool(parsed.name, parsed.serverId);
}

/**
 * `mcpReadOnly` of a workspace after a choice about servers. *Off here*,
 * *Only here* and `follow` leave it: whatever brings a server back brings it back the way
 * the user had it, and nothing but the user's own choice loosens it.
 *
 * @param {Record<string, string[]>} servers
 * @param {Set<string>} picked
 * @param {string} choice
 * @param {string[]|null} reads  with the choice: only read, and these read as well
 */
function readOnlyAfter(servers, picked, choice, reads) {
  const next = { ...servers };
  for (const id of picked) {
    if (choice === WORKSPACE_SCOPE_CHOICES.INHERIT || choice === WORKSPACE_SCOPE_CHOICES.ALL_TOOLS) delete next[id];
    else if (reads) next[id] = [...reads];
    else if (choice === WORKSPACE_SCOPE_CHOICES.READ_ONLY && !Object.prototype.hasOwnProperty.call(next, id)) next[id] = [];
  }
  return next;
}

/**
 * `mcpReadOnly` of a workspace after the user said of single tools that they
 * read, or took that back. A tool whose server is not read-only here has
 * nothing to be corrected.
 *
 * @param {Record<string, string[]>} servers
 * @param {Set<string>} picked  names as the model calls them
 * @param {boolean} reading
 */
function readOnlyCorrected(servers, picked, reading) {
  const next = { ...servers };
  for (const tool of picked) {
    const parsed = parseQualifiedMcpToolName(tool);
    if (!parsed || !Object.prototype.hasOwnProperty.call(next, parsed.serverId)) continue;
    const others = next[parsed.serverId].filter((name) => name !== parsed.name);
    next[parsed.serverId] = reading ? [...others, parsed.name] : others;
  }
  return next;
}

/**
 * The scopes after the user picked `choice` for `names` of `kind` in `root`.
 * `inherit` takes the names out of both lists; for an MCP server it takes the
 * restriction to reading away as well (#1685).
 *
 * @param {unknown} scopes
 * @param {string} root
 * @param {string} kind
 * @param {string[]} names
 * @param {string} choice
 * @param {{ reads?: string[], tighten?: boolean }} [options]  `reads`: a server that only reads from now on, and what
 *   reads besides; `tighten`: a server that is off here stays off — *Read only* out of an approval takes away and nothing else
 * @returns {WorkspaceScopes|null}
 */
function applyWorkspaceScope(scopes, root, kind, names, choice, { reads, tighten = false } = {}) {
  const current = normalizeWorkspaceScopes(scopes) || {};
  if (!root || !isChoiceOfKind(kind, choice)) return normalizeWorkspaceScopes(current);
  const picked = new Set(cleanNames(names));
  const own = current[root] || {};
  const readOnly = readOnlyServersIn(current, root);
  if (choice === WORKSPACE_SCOPE_CHOICES.READS || choice === WORKSPACE_SCOPE_CHOICES.READS_NOT) {
    const mcpReadOnly = readOnlyCorrected(readOnly, picked, choice === WORKSPACE_SCOPE_CHOICES.READS);
    return normalizeWorkspaceScopes({ ...current, [root]: { ...own, mcpReadOnly } });
  }
  const lists = scopeFor(current, root, kind);
  const keepsOn = choice === WORKSPACE_SCOPE_CHOICES.READ_ONLY || choice === WORKSPACE_SCOPE_CHOICES.ALL_TOOLS;
  const on = keepsOn ? [...lists.on] : lists.on.filter((name) => !picked.has(name));
  const off = tighten && choice === WORKSPACE_SCOPE_CHOICES.READ_ONLY ? [...lists.off] : lists.off.filter((name) => !picked.has(name));
  if (choice === WORKSPACE_SCOPE_CHOICES.HERE) on.push(...picked);
  // One that has to be switched on is off without an entry (#1696).
  if (choice === WORKSPACE_SCOPE_CHOICES.OFF_HERE) off.push(...[...picked].filter((name) => kind !== WORKSPACE_SCOPE_KINDS.TOOLS || !isWorkspaceGrantedTool(name)));
  const mcpReadOnly = kind === WORKSPACE_SCOPE_KINDS.MCP_SERVERS
    ? readOnlyAfter(readOnly, picked, choice, Array.isArray(reads) ? cleanNames(reads) : null)
    : readOnly;
  return normalizeWorkspaceScopes({ ...current, [root]: { ...own, [kind]: { on, off }, mcpReadOnly } });
}

/**
 * The scopes after a server was deleted or now runs something else (#1685):
 * what the user granted was granted to the old one. A workspace that alone
 * used it has it off now (#1696), as the switch for every workspace is, and
 * what the user said about its tools is gone. That it only reads stays, in
 * every workspace that has it so.
 *
 * @param {unknown} scopes
 * @param {string} serverId
 * @returns {WorkspaceScopes|null}
 */
function withoutServerGrants(scopes, serverId) {
  const current = normalizeWorkspaceScopes(scopes) || {};
  for (const [root, scope] of Object.entries(current)) {
    const kept = { ...scope };
    if ((readOnlyServerIn(current, root, serverId) || []).length > 0) kept.mcpReadOnly = { ...scope.mcpReadOnly, [serverId]: [] };
    const servers = scope.mcpServers;
    if (servers?.on.includes(serverId)) kept.mcpServers = { ...servers, on: servers.on.filter((id) => id !== serverId) };
    current[root] = kept;
  }
  return normalizeWorkspaceScopes(current);
}

/**
 * The scopes after one of a workspace's own values was set (#1582);
 * `value: null` clears it — *As everywhere* — and a workspace left with
 * nothing of its own is pruned.
 *
 * @param {unknown} scopes
 * @param {string} root
 * @param {string} key  a WORKSPACE_SETTING_KEYS value, or WORKSPACE_PREVIEW_HOSTS_KEY
 * @param {boolean|string|string[]|null} value
 * @returns {WorkspaceScopes|null}
 */
function applyWorkspaceSetting(scopes, root, key, value) {
  const current = normalizeWorkspaceScopes(scopes) || {};
  if (!root) return normalizeWorkspaceScopes(current);
  const own = /** @type {Record<string, unknown>} */ ({ ...(current[root]?.settings || {}) });
  if (value === null) delete own[key];
  else own[key] = value;
  return normalizeWorkspaceScopes({ ...current, [root]: { ...(current[root] || {}), settings: own } });
}

/**
 * Is `name` on in some workspace's `on` list of `kind`?
 *
 * @param {unknown} scopes
 * @param {string} kind
 * @param {string} name
 */
function isOnInAnyWorkspace(scopes, kind, name) {
  if (!isRecord(scopes)) return false;
  return Object.keys(scopes).some((root) => scopeFor(scopes, root, kind).on.includes(name));
}

/**
 * The base kit's switched-off tools: the settings' list, and an execution
 * tool, which is off unless a workspace has it on.
 *
 * @param {{ disabledTools?: unknown, workspaceScopes?: unknown, [pref: string]: unknown }} prefs
 * @returns {string[]}
 */
function baseDisabledTools(prefs) {
  const list = Array.isArray(prefs?.disabledTools)
    ? prefs.disabledTools.filter((name) => typeof name === 'string' && name)
    : [];
  const out = new Set(list);
  for (const [tool, pref] of Object.entries(EXECUTION_TOOL_PREFS)) {
    if (prefs?.[pref] !== true) out.add(tool);
  }
  return [...out];
}

/**
 * Is the item on in the base kit? An execution tool needs its switch on as
 * well as no tick-off (#449).
 *
 * @param {{ disabledTools?: unknown, [pref: string]: unknown }} prefs
 * @param {string} name
 */
function isToolOnInBaseKit(prefs, name) {
  const disabled = Array.isArray(prefs?.disabledTools) ? prefs.disabledTools : [];
  if (disabled.includes(name)) return false;
  const pref = Object.prototype.hasOwnProperty.call(EXECUTION_TOOL_PREFS, name)
    ? EXECUTION_TOOL_PREFS[/** @type {keyof typeof EXECUTION_TOOL_PREFS} */ (name)]
    : null;
  return pref ? prefs?.[pref] === true : true;
}

/**
 * Is the MCP server available in `root`: on in the base kit and not left out
 * here, or added here?
 *
 * @param {{ id?: unknown, enabled?: unknown }|null|undefined} server
 * @param {unknown} scopes
 * @param {string|null|undefined} root
 */
function isMcpServerAvailable(server, scopes, root) {
  if (!server || typeof server.id !== 'string') return false;
  const lists = scopeFor(scopes, root, WORKSPACE_SCOPE_KINDS.MCP_SERVERS);
  if (lists.on.includes(server.id)) return true;
  return server.enabled === true && !lists.off.includes(server.id);
}

/**
 * The servers of `servers` that are not available in `root`.
 *
 * @param {unknown} servers
 * @param {unknown} scopes
 * @param {string|null|undefined} root
 * @returns {string[]}
 */
function unavailableMcpServerIds(servers, scopes, root) {
  return (Array.isArray(servers) ? servers : [])
    .filter((server) => server && typeof server.id === 'string' && !isMcpServerAvailable(server, scopes, root))
    .map((server) => server.id);
}

/**
 * The connection tools not connected in `root` (#1582): off in the base kit
 * and not *Only here*.
 *
 * @param {{ disabledTools?: unknown, workspaceScopes?: unknown }|null|undefined} prefs
 * @param {string|null|undefined} root
 * @returns {string[]}
 */
function connectionBlockedTools(prefs, root) {
  const on = scopeFor(prefs?.workspaceScopes, root, WORKSPACE_SCOPE_KINDS.TOOLS).on;
  return CONNECTION_TOOLS.filter((tool) => !isToolOnInBaseKit(prefs || {}, tool) && !on.includes(tool));
}

/**
 * The tools a workspace blocks, whatever a chat's card says (#774): what it
 * leaves out, an execution tool it has not switched on, and —
 * with `mcpServers` and `toolNames` — every tool of an MCP server that is
 * not available here. The MCP tools come from servers, and a server left out
 * leaves out all of its tools. A connection tool not connected here (#1582)
 * is blocked as well, and so is every tool among `toolNames` that may change
 * something, of a server that only reads here (#1685) — also one the
 * workspace has *Only here*.
 *
 * @param {{ workspaceScopes?: unknown, [pref: string]: unknown }} prefs
 * @param {string|null|undefined} root
 * @param {{ mcpServers?: unknown, toolNames?: unknown }} [options]
 * @returns {string[]}
 */
function workspaceBlockedToolNames(prefs, root, { mcpServers, toolNames } = {}) {
  const lists = scopeFor(prefs?.workspaceScopes, root, WORKSPACE_SCOPE_KINDS.TOOLS);
  const out = new Set(lists.off);
  for (const [tool, pref] of Object.entries(EXECUTION_TOOL_PREFS)) {
    if (prefs?.[pref] !== true && !lists.on.includes(tool)) out.add(tool);
  }
  for (const tool of connectionBlockedTools(prefs, root)) out.add(tool);
  for (const name of [...lists.on, ...(Array.isArray(toolNames) ? toolNames : [])]) {
    if (isTakenAwayByReadOnly(prefs?.workspaceScopes, root, name)) out.add(name);
  }
  if (Array.isArray(mcpServers) && Array.isArray(toolNames)) {
    const unavailable = new Set(unavailableMcpServerIds(mcpServers, prefs?.workspaceScopes, root));
    if (unavailable.size > 0) {
      for (const name of toolNames) {
        const parsed = parseQualifiedMcpToolName(name);
        if (parsed && unavailable.has(parsed.serverId)) out.add(name);
      }
    }
  }
  return [...out];
}

/**
 * The tools switched off in `root`: the base kit without what the workspace
 * adds, and with what it blocks (`workspaceBlockedToolNames`).
 *
 * The essential tools stay on whatever this list says; the registry's
 * `isSwitchedOff` knows them (#195).
 *
 * @param {{ disabledTools?: unknown, workspaceScopes?: unknown, [pref: string]: unknown }} prefs
 * @param {string|null|undefined} root
 * @param {{ mcpServers?: unknown, toolNames?: unknown }} [options]
 * @returns {string[]}
 */
function effectiveDisabledToolNames(prefs, root, options = {}) {
  const on = new Set(scopeFor(prefs?.workspaceScopes, root, WORKSPACE_SCOPE_KINDS.TOOLS).on);
  const out = new Set(baseDisabledTools(prefs).filter((name) => !on.has(name)));
  for (const name of workspaceBlockedToolNames(prefs, root, options)) out.add(name);
  return [...out];
}

/**
 * The tools off in one chat of `root`: the workspace's effective set, the
 * chat's card overrides on top (#774), and what the workspace blocks once
 * more — a card cannot bring back a tool that is off here.
 *
 * @param {{ disabledTools?: unknown, workspaceScopes?: unknown, [pref: string]: unknown }} prefs
 * @param {string|null|undefined} root
 * @param {{ tools?: { on?: string[], off?: string[] } }|null|undefined} overrides
 * @param {{ mcpServers?: unknown, toolNames?: unknown }} [options]
 * @returns {string[]}
 */
function chatDisabledToolNames(prefs, root, overrides, options = {}) {
  const cardOn = new Set(Array.isArray(overrides?.tools?.on) ? overrides.tools.on : []);
  const cardOff = Array.isArray(overrides?.tools?.off) ? overrides.tools.off : [];
  const out = new Set(effectiveDisabledToolNames(prefs, root, options).filter((name) => !cardOn.has(name)));
  for (const name of cardOff) out.add(name);
  for (const name of workspaceBlockedToolNames(prefs, root, options)) out.add(name);
  return [...out];
}

/**
 * Is a tool off because the workspace left it out — itself, or its MCP
 * server? Decides how a refusal is worded, not whether there is one.
 *
 * @param {{ workspaceScopes?: unknown }} prefs
 * @param {string|null|undefined} root
 * @param {string} name
 * @param {unknown} [mcpServers]
 */
function isToolOffHere(prefs, root, name, mcpServers) {
  const lists = scopeFor(prefs?.workspaceScopes, root, WORKSPACE_SCOPE_KINDS.TOOLS);
  if (lists.off.includes(name) || (isWorkspaceGrantedTool(name) && !lists.on.includes(name) && !isToolOnInBaseKit(prefs, name))) return true;
  // A connection is switched on per workspace (#1582): its page is where.
  if (connectionBlockedTools(/** @type {any} */ (prefs), root).includes(name)) return true;
  if (isTakenAwayByReadOnly(prefs?.workspaceScopes, root, name)) return true;
  const parsed = parseQualifiedMcpToolName(name);
  if (!parsed) return false;
  if (scopeFor(prefs?.workspaceScopes, root, WORKSPACE_SCOPE_KINDS.MCP_SERVERS).off.includes(parsed.serverId)) return true;
  const server = (Array.isArray(mcpServers) ? mcpServers : []).find((entry) => entry?.id === parsed.serverId);
  return Boolean(server) && !isMcpServerAvailable(server, prefs?.workspaceScopes, root);
}

/**
 * The names on in `root`: `baseNames` with what the workspace adds and
 * without what it leaves out. For the user's own and the system skills; a
 * folder skill has its own list (#576).
 *
 * @param {string[]} baseNames
 * @param {unknown} scopes
 * @param {string|null|undefined} root
 * @param {string} [kind]
 * @returns {string[]}
 */
function applyScopeToNames(baseNames, scopes, root, kind = WORKSPACE_SCOPE_KINDS.SKILLS) {
  const lists = scopeFor(scopes, root, kind);
  const off = new Set(lists.off);
  const out = new Set((Array.isArray(baseNames) ? baseNames : []).filter((name) => !off.has(name)));
  for (const name of lists.on) out.add(name);
  return [...out];
}

/**
 * Where one item applies.
 *
 * @param {boolean} inBaseKit  on in the base kit
 * @param {ScopeLists} lists  the workspace's lists of the item's kind
 * @param {string} name
 * @returns {string} an ITEM_SCOPES value
 */
function classifyItemScope(inBaseKit, lists, name) {
  if (lists.off.includes(name)) return inBaseKit ? ITEM_SCOPES.OFF_HERE : ITEM_SCOPES.OFF;
  if (lists.on.includes(name)) return inBaseKit ? ITEM_SCOPES.EVERYWHERE : ITEM_SCOPES.HERE;
  return inBaseKit ? ITEM_SCOPES.EVERYWHERE : ITEM_SCOPES.OFF;
}

/**
 * @param {{ disabledTools?: unknown, workspaceScopes?: unknown, [pref: string]: unknown }} prefs
 * @param {string|null|undefined} root
 * @param {string} name
 * @param {{ essential?: boolean }} [options]
 */
function toolScope(prefs, root, name, { essential = false } = {}) {
  if (essential) return ITEM_SCOPES.EVERYWHERE;
  const own = classifyItemScope(isToolOnInBaseKit(prefs, name), scopeFor(prefs?.workspaceScopes, root, WORKSPACE_SCOPE_KINDS.TOOLS), name);
  // One a workspace has to switch on is off *here*, and the user can be asked for it (#1696).
  const scope = own === ITEM_SCOPES.OFF && isWorkspaceGrantedTool(name) ? ITEM_SCOPES.OFF_HERE : own;
  // Before *Off here*: lifting that alone would not bring the tool back.
  return scope !== ITEM_SCOPES.OFF && isTakenAwayByReadOnly(prefs?.workspaceScopes, root, name) ? ITEM_SCOPES.READ_ONLY : scope;
}

/**
 * @param {{ id?: unknown, enabled?: unknown }} server
 * @param {unknown} scopes
 * @param {string|null|undefined} root
 */
function mcpServerScope(server, scopes, root) {
  const id = typeof server?.id === 'string' ? server.id : '';
  return classifyItemScope(server?.enabled === true, scopeFor(scopes, root, WORKSPACE_SCOPE_KINDS.MCP_SERVERS), id);
}

/**
 * @param {boolean} onInBaseKit  on in the global selection
 * @param {unknown} scopes
 * @param {string|null|undefined} root
 * @param {string} name
 */
function skillScope(onInBaseKit, scopes, root, name) {
  return classifyItemScope(onInBaseKit, scopeFor(scopes, root, WORKSPACE_SCOPE_KINDS.SKILLS), name);
}

/**
 * The renderer's request to set a scope (`settings:setWorkspaceScope`),
 * checked field by field. `null` for anything malformed.
 *
 * @param {unknown} raw
 * @returns {{ root: string, kind: string, names: string[], scope: string, reads?: string[] }|null}
 */
function normalizeWorkspaceScopeRequest(raw) {
  if (!isRecord(raw)) return null;
  const root = typeof raw.root === 'string' ? raw.root.trim() : '';
  if (!root || root.length > 4096) return null;
  if (!isChoiceOfKind(raw.kind, raw.scope)) return null;
  const names = cleanNames(raw.names);
  if (names.length === 0) return null;
  const request = { root, kind: /** @type {string} */ (raw.kind), names, scope: /** @type {string} */ (raw.scope) };
  if (raw.reads === undefined || raw.reads === null) return request;
  // Which tools read besides goes with one server, and with a choice that can leave it read-only.
  if (!Array.isArray(raw.reads) || raw.kind !== WORKSPACE_SCOPE_KINDS.MCP_SERVERS || names.length !== 1
    || ![WORKSPACE_SCOPE_CHOICES.READ_ONLY, WORKSPACE_SCOPE_CHOICES.HERE, WORKSPACE_SCOPE_CHOICES.OFF_HERE].some((choice) => choice === raw.scope)) return null;
  return { ...request, reads: cleanNames(raw.reads) };
}

module.exports = {
  WORKSPACE_SCOPE_KINDS,
  WORKSPACE_SCOPE_CHOICES,
  ITEM_SCOPES,
  EXECUTION_TOOL_PREFS,
  CONNECTION_TOOLS,
  MAX_WORKSPACE_SCOPE_ROOTS,
  MAX_WORKSPACE_SCOPE_NAMES,
  isWorkspaceScopeKind,
  isWorkspaceScopeChoice,
  normalizeWorkspaceScopes,
  normalizeWorkspaceScopeRequest,
  scopeFor,
  readOnlyServersIn,
  readOnlyServerIn,
  isTakenAwayByReadOnly,
  withoutServerGrants,
  applyWorkspaceScope,
  applyWorkspaceSetting,
  isOnInAnyWorkspace,
  isWorkspaceGrantedTool,
  connectionBlockedTools,
  baseDisabledTools,
  isToolOnInBaseKit,
  isMcpServerAvailable,
  unavailableMcpServerIds,
  workspaceBlockedToolNames,
  effectiveDisabledToolNames,
  chatDisabledToolNames,
  isToolOffHere,
  applyScopeToNames,
  classifyItemScope,
  toolScope,
  mcpServerScope,
  skillScope,
};
