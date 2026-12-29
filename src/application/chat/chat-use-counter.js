'use strict';

const { CHAT_USE_KINDS, chatUseKey } = require('../../shared/contracts/chat-use');
const { parseQualifiedMcpToolName } = require('../../shared/contracts/mcp');
const { LOAD_SKILL_TOOL } = require('../../shared/contracts/skills');
const { TOOL_EXECUTION_KINDS } = require('../../shared/contracts/tool-presentation');
const { WORKSPACE_SCOPE_KINDS, scopeFor } = require('../../shared/contracts/workspace-scopes');

/**
 * Counts what one turn used (#1686), its delegated tasks included. Names
 * alone are kept: a command's text is looked at for the name of an allowed
 * program and let go again.
 *
 * Used is what really ran. A refused call, an unanswered card and a proposal
 * to switch something are no use of a tool — they never get here.
 *
 * At hand is what the workspace fetched for itself *and* the turn could have
 * used: a tool the model was offered, a server that answered with tools, a
 * skill it could load, a program or host only where commands run. What had
 * no chance is not called unused.
 *
 * @typedef {import('../../shared/contracts/chat-use').ChatUse} ChatUse
 * @typedef {import('../../shared/contracts/chat-use').ChatUseKind} ChatUseKind
 *
 * @typedef {Object} OwnGrants
 * @property {string[]} programs
 * @property {string[]} hosts
 * @property {string[]} folders
 */

/** @param {unknown} value @returns {string[]} */
const strings = (value) => (Array.isArray(value) ? value.filter((entry) => typeof entry === 'string' && entry) : []);

/** @param {unknown} value */
const fold = (value) => String(value || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();

/**
 * Whether `file` is `folder` or lies in it. Case does not count: taking two
 * folders for one only keeps something from being called unused.
 *
 * @param {string} folder
 * @param {unknown} file
 */
function isWithin(folder, file) {
  const outer = fold(folder);
  const inner = fold(file);
  return Boolean(outer && inner) && (inner === outer || inner.startsWith(`${outer}/`));
}

/**
 * Whether a command or a program names an allowed program: on its own, in a
 * chain, or out of the sandbox, where no allowance is looked up.
 *
 * @param {string} program  its path
 * @param {string} text
 */
function names(program, text) {
  const base = (program.split(/[\\/]/).pop() || '').replace(/\.(exe|cmd|bat|com)$/i, '');
  if (!base) return false;
  const escaped = base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^A-Za-z0-9_-])${escaped}([^A-Za-z0-9_-]|$)`, 'i').test(text);
}

function createChatUseCounter() {
  /** @type {Set<string>} */
  const used = new Set();
  /** @type {Set<string>} */
  const atHand = new Set();
  /** @type {Set<ChatUseKind>} */
  const unseen = new Set();
  /** @type {OwnGrants} */
  let grants = { programs: [], hosts: [], folders: [] };
  let answered = false;
  let offered = false;
  /** Tasks in the background that go on after the turn. */
  let openTasks = 0;

  /** @param {ChatUseKind} kind @param {string} name */
  const use = (kind, name) => { if (name) used.add(chatUseKey(kind, name)); };
  /** @param {ChatUseKind} kind @param {string} name */
  const have = (kind, name) => { if (name) atHand.add(chatUseKey(kind, name)); };

  return {
    /** The model answered: the turn took place. */
    answered() {
      answered = true;
    },

    /**
     * What the turn starts with.
     *
     * @param {{
     *   scopes?: unknown,
     *   workspaceRoot?: string|null,
     *   toolNames: string[],
     *   deferredToolNames?: string[],
     *   skillNames?: string[],
     *   executions?: string[],
     *   readsFiles?: boolean,
     *   grants?: OwnGrants,
     * }} start  `toolNames` the tools offered with their schemas, `deferredToolNames` the MCP tools only
     *   listed; `skillNames` the skills the model may load; `executions` what the offered tools may run
     *   (`TOOL_EXECUTION_KINDS`); `grants` the workspace's own
     */
    begin({ scopes, workspaceRoot = null, toolNames, deferredToolNames = [], skillNames = [], executions = [], readsFiles = false, grants: own }) {
      // A model without tools had no chance to use anything.
      offered = toolNames.length > 0;
      const tools = new Set([...toolNames, ...deferredToolNames]);
      const servers = new Set([...tools].map((name) => parseQualifiedMcpToolName(name)?.serverId).filter(Boolean));
      const skills = new Set(skillNames);
      for (const name of scopeFor(scopes, workspaceRoot, WORKSPACE_SCOPE_KINDS.TOOLS).on) if (tools.has(name)) have(CHAT_USE_KINDS.TOOL, name);
      for (const id of scopeFor(scopes, workspaceRoot, WORKSPACE_SCOPE_KINDS.MCP_SERVERS).on) if (servers.has(id)) have(CHAT_USE_KINDS.SERVER, id);
      for (const name of scopeFor(scopes, workspaceRoot, WORKSPACE_SCOPE_KINDS.SKILLS).on) if (skills.has(name)) have(CHAT_USE_KINDS.SKILL, name);
      if (own) grants = own;
      // An allowance is for a command; a host is reached by Python as well.
      if (executions.includes(TOOL_EXECUTION_KINDS.SHELL)) for (const path of grants.programs) have(CHAT_USE_KINDS.PROGRAM, path);
      if (executions.length > 0) for (const host of grants.hosts) have(CHAT_USE_KINDS.HOST, host);
      if (readsFiles) for (const path of grants.folders) have(CHAT_USE_KINDS.FOLDER, path);
    },

    /** @param {string[]} skillNames  called by the user as `/name` */
    called(skillNames) {
      for (const name of skillNames) use(CHAT_USE_KINDS.SKILL, name);
    },

    /**
     * A tool call that ran.
     *
     * @param {{ toolName: string, args?: Record<string, unknown>, plan?: any, folders?: string[],
     *   grants?: OwnGrants, hosts?: string[], program?: string }} call  `folders` every folder kept open
     *   outside the workspace, `grants` the workspace's own by now; `hosts` and `program` what a card
     *   allowed for the workspace while this call ran
     */
    ran({ toolName, args = {}, plan = null, folders = [], grants: now, hosts = [], program }) {
      use(CHAT_USE_KINDS.TOOL, toolName);
      const server = parseQualifiedMcpToolName(toolName)?.serverId;
      if (server) use(CHAT_USE_KINDS.SERVER, server);
      if (toolName === LOAD_SKILL_TOOL && typeof args.name === 'string') use(CHAT_USE_KINDS.SKILL, args.name);

      for (const target of Array.isArray(plan?.targets) ? plan.targets : []) {
        if (typeof target?.skillName === 'string') use(CHAT_USE_KINDS.SKILL, target.skillName);
        if (!target?.outsideGranted) continue;
        const within = folders.filter((folder) => isWithin(folder, target.absPath) || isWithin(folder, target.root));
        for (const folder of within) use(CHAT_USE_KINDS.FOLDER, folder);
        // Reached under another spelling, or through a card for this chat:
        // which grant it was cannot be told.
        if (within.length === 0) unseen.add(CHAT_USE_KINDS.FOLDER);
      }

      if (!plan?.sandbox) return;
      // A command or a program: which hosts and folders it reached, the
      // sandbox knows and does not say.
      unseen.add(CHAT_USE_KINDS.HOST);
      unseen.add(CHAT_USE_KINDS.FOLDER);
      for (const host of hosts) use(CHAT_USE_KINDS.HOST, host);
      if (typeof plan.sandbox.allowance?.path === 'string') use(CHAT_USE_KINDS.PROGRAM, plan.sandbox.allowance.path);
      const text = Object.values(args).filter((value) => typeof value === 'string').join('\n');
      for (const path of new Set([...grants.programs, ...(now?.programs || [])])) if (names(path, text)) use(CHAT_USE_KINDS.PROGRAM, path);
      if (program) use(CHAT_USE_KINDS.PROGRAM, program);
    },

    /** A delegated task goes on in the background after the turn (#1475). */
    leftTask() {
      openTasks += 1;
    },

    /**
     * What the turn adds to its chat, or null for nothing. While a task still
     * runs in the background, what was *not* used is not known yet: it
     * follows with that task's end.
     *
     * @returns {ChatUse|null}
     */
    result() {
      const settled = answered && offered && openTasks === 0;
      if (used.size === 0 && !settled) return null;
      return {
        used: [...used],
        unseen: [...unseen],
        ...(settled ? { counted: /** @type {const} */ (true), idle: [...atHand].filter((key) => !used.has(key)) } : {}),
      };
    },

    /** The end of a task in the background: `result()` with it counted in. */
    taskEnded() {
      openTasks = Math.max(0, openTasks - 1);
      return this.result();
    },
  };
}

/**
 * What the workspace keeps for itself, out of a policy snapshot.
 *
 * @param {{ workspaceProgramPaths?: Record<string, string[]>, workspaceHosts?: Record<string, string[]>,
 *   workspaceReadFolders?: Record<string, Array<{ path: string }>> }|null|undefined} policy
 * @param {string|null|undefined} root
 * @returns {OwnGrants}
 */
function ownGrantsIn(policy, root) {
  if (!root) return { programs: [], hosts: [], folders: [] };
  return {
    programs: strings(policy?.workspaceProgramPaths?.[root]),
    hosts: strings(policy?.workspaceHosts?.[root]),
    folders: strings((policy?.workspaceReadFolders?.[root] || []).map((entry) => entry?.path)),
  };
}

module.exports = { createChatUseCounter, ownGrantsIn };
