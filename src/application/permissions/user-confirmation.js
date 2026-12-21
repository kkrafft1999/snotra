'use strict';

/**
 * The core side of the user-confirmation port (#980): which actions need a
 * person at the machine, the receipts a confirmation hands out, and the
 * implementation every front end without that person gets.
 *
 * A receipt is an object, not a value: the registry knows it by identity, so
 * it cannot be written down, sent over a wire or rebuilt from its fields. A
 * copy — JSON, IPC, a remote message — is a different object and redeems
 * nothing. The registry is made once in the composition root; its `issue`
 * goes only to the desktop adapter, its `redeem` only to the policy store.
 */

/** What a confirmation is for. The subject named next to each binds the receipt. */
const CONFIRMATION_ACTIONS = Object.freeze({
  /** "Auto" for the chat on screen — subject: the chat id, or '' without one. */
  MODE_AUTO: 'mode-auto',
  /** "Auto" as a workspace's default mode (#413) — subject: the root. */
  WORKSPACE_AUTO: 'workspace-auto',
  /** A stored allow rule, from the settings or a card (#121) — subject: `permissionRuleSubject`. */
  ALLOW_RULE: 'allow-rule',
  /** A block taken away — subject: the rule id. */
  REMOVE_BLOCK: 'remove-block',
  /** Sensitive path patterns taken away (#514) — subject: the removed patterns, sorted, one per line. */
  REMOVE_SENSITIVE_PATTERNS: 'remove-sensitive-patterns',
  /** The sandbox off for a workspace (#357) — subject: the root. */
  SANDBOX_OFF: 'sandbox-off',
  /** A program allowance that widens the sandbox (#408) — subject: `programAllowanceSubject`. */
  PROGRAM_ALLOWANCE: 'program-allowance',
  /** An environment variable set or changed for a workspace or every one (#1560) — subject: `environmentVariableSubject`. */
  ENVIRONMENT_VARIABLE: 'environment-variable',
  /** Hosts kept open for a workspace (#946) — subject: the root. */
  WORKSPACE_HOSTS: 'workspace-hosts',
  /** Hosts open in every workspace (#1119) — subject: the hosts, sorted, one per line. */
  GLOBAL_HOSTS: 'global-hosts',
  /**
   * Files or folders outside the open folder kept readable (#1461), or
   * writable (#1519) — subject: `readFoldersSubject`, which carries the access.
   */
  READ_FOLDERS: 'read-folders',
  /** New workspaces start with the sandbox off (#1119) — subject: ''. */
  NEW_WORKSPACE_SANDBOX_OFF: 'new-workspace-sandbox-off',
  /** The sandbox reset in every workspace (#1119) — subject: ''. Only takes rights away; asked because it is broad. */
  RESET_SANDBOX: 'reset-sandbox',
  /** A workspace's rules reset while blocks or "Always ask" go with them (#514) — subject: the root. */
  RESET_WORKSPACE: 'reset-workspace',
  /** Every rule reset — subject: ''. */
  RESET_ALL: 'reset-all',
  /** Files taken over from outside the workspace (#101) — subject: the target folder. */
  IMPORT_ITEMS: 'import-items',
  /** A workspace skill moved into the global skill folder (#764) — subject: the skill name. */
  SKILL_MAKE_GLOBAL: 'skill-make-global',
  /** A phone let in as the mobile remote, after comparing the six words (#1114) — subject: the channel id. */
  REMOTE_PAIRING: 'remote-pairing',
  /** A workspace opened to the paired phone, its chats readable there (#1194) — subject: the root. */
  REMOTE_WORKSPACE: 'remote-workspace',
  /** `shell_execute` switched on (#1104) — subject: ''. */
  SHELL_EXECUTION: 'shell-execution',
  /** `run_python` switched on (#1104) — subject: ''. */
  PYTHON_EXECUTION: 'python-execution',
  /** A local MCP server stored with a command that is new or changed (#1104) — subject: `mcpLaunchSubject`. */
  MCP_LAUNCH: 'mcp-launch',
  /**
   * What a workspace's setup list asks for, granted in one go (#1584): hosts,
   * programs' hosts and outside folders for that workspace — subject:
   * `setupListSubject`.
   */
  SETUP_LIST: 'setup-list',
  /**
   * A workspace's setup carried from a folder that is gone to the folder now
   * open (#1585): its hosts, programs, outside folders, rules and sandbox
   * setting move with it — subject: `moveWorkspaceSubject`.
   */
  MOVE_WORKSPACE: 'move-workspace',
  /**
   * Grants of another workspace given to the open one, *Set up like…*
   * (#1585) — subject: `setupListSubject`, exactly these for this workspace.
   */
  SET_UP_LIKE: 'set-up-like',
});

const CONFIRMATION_REFUSALS = Object.freeze({
  DECLINED: 'declined',
  NO_PRESENCE: 'no-presence',
});

/** How long a receipt waits to be redeemed. The store writes right after the click. */
const RECEIPT_TTL_MS = 60_000;

/**
 * The subject of an allow rule: everything that makes it the rule it is,
 * without its id and creation time — those are minted by the store.
 *
 * @param {Record<string, unknown>} rule  a normalized permission rule
 * @returns {string}
 */
function permissionRuleSubject(rule) {
  if (!rule || typeof rule !== 'object') return '';
  const fields = Object.keys(rule)
    .filter((key) => key !== 'id' && key !== 'createdAt')
    .sort()
    .map((key) => [key, rule[key]]);
  return JSON.stringify(fields);
}

/** @param {string[]} patterns */
function removedPatternsSubject(patterns) {
  return [...patterns].sort().join('\n');
}

/**
 * The subject of a program allowance (#408): its path — and, for one that
 * applies in a single workspace only (#1119), that root on a second line, so
 * a confirmation for one folder cannot be spent on every folder.
 *
 * @param {string} programPath
 * @param {string|null} [root]  null: every workspace
 */
function programAllowanceSubject(programPath, root = null) {
  return root ? `${programPath}\n${root}` : String(programPath);
}

/**
 * What a confirmation of an environment variable is good for (#1560): this
 * name with this value, in this scope — so a confirmation for one workspace
 * cannot be spent on every workspace, nor on another value.
 *
 * @param {string} name
 * @param {string} value
 * @param {string|null} [root]  null: every workspace
 */
function environmentVariableSubject(name, value, root = null) {
  return `${root || '*'}\n${name}\n${value}`;
}

/** @param {string[]} hosts */
function globalHostsSubject(hosts) {
  return [...hosts].sort().join('\n');
}

/**
 * What a confirmation of kept folders is good for (#1461): exactly these
 * paths, sorted, and — for one workspace — its root on the first line, so
 * a confirmation for one folder cannot be spent on another or on every
 * workspace. Since #1519 the access is part of it too, so that a
 * confirmation for reading cannot be spent on writing.
 *
 * @param {string[]} paths
 * @param {string|null} [root]  null: every workspace
 * @param {'read'|'write'} [access]
 */
function readFoldersSubject(paths, root = null, access = 'read') {
  const list = [...paths].sort().join('\n');
  const scope = root ? `${root}` : '*';
  return `${access === 'write' ? 'write' : 'read'}\n${scope}\n${list}`;
}

/**
 * What a confirmation of a setup list's grants is good for (#1584): exactly
 * these hosts, these programs with these hosts, these folders with their
 * access, and this mode — for this workspace. A confirmation for one list
 * cannot be spent on another, on more, or on another folder.
 *
 * @param {string} root
 * @param {{ hosts: string[], folders: Array<{ path: string, file?: boolean, write?: boolean }>,
 *   programs: Array<{ path: string, domains: string[] }>, mode: string|null }} grants  normalized
 */
function setupListSubject(root, grants) {
  return JSON.stringify([
    root,
    [...grants.hosts].sort(),
    [...grants.folders].map((f) => [f.path, f.write === true ? 'write' : 'read', f.file === true ? 'file' : 'folder']).sort(),
    [...grants.programs].map((p) => [p.path, [...p.domains].sort()]).sort(),
    grants.mode || '',
  ]);
}

/**
 * What a confirmation of a moved workspace is good for (#1585): carrying the
 * setup of exactly this folder that is gone to exactly this folder, as the
 * dialog named it. It cannot be spent on another pair, nor the other way
 * round, nor on a grant that was added while the dialog was open.
 *
 * @param {string} from  resolved, the folder that is gone
 * @param {string} to    resolved, the folder now open
 * @param {object} holdings  what the policy holds for `from` (`workspaceHoldings`)
 */
function moveWorkspaceSubject(from, to, holdings) {
  return JSON.stringify([from, to, holdings]);
}

/**
 * @param {{ now?: () => number, ttlMs?: number }} [options]
 * @returns {{
 *   issue: (binding: { action: string, subject?: string }) => object,
 *   redeem: (receipt: unknown, action: string, subject?: string) => boolean,
 * }}
 */
function createConfirmationReceipts({ now = () => Date.now(), ttlMs = RECEIPT_TTL_MS } = {}) {
  /** @type {WeakMap<object, { action: string, subject: string, expiresAt: number }>} receipt → what it is good for */
  const open = new WeakMap();

  /** @param {{ action: string, subject?: string }} binding */
  function issue({ action, subject = '' }) {
    const receipt = Object.freeze({});
    open.set(receipt, { action, subject: String(subject), expiresAt: now() + ttlMs });
    return receipt;
  }

  /**
   * Good once: a receipt is spent by the first attempt, matching or not.
   * @param {unknown} receipt
   * @param {string} action
   * @param {string} [subject]
   */
  function redeem(receipt, action, subject = '') {
    if (!receipt || typeof receipt !== 'object') return false;
    const entry = open.get(receipt);
    if (!entry) return false;
    open.delete(receipt);
    return entry.action === action && entry.subject === String(subject) && now() <= entry.expiresAt;
  }

  return { issue, redeem };
}

/** What the policy store holds when nothing was wired: every loosening refused. */
const NO_RECEIPTS = Object.freeze({ redeem: () => false });

/**
 * The implementation for every front end without a person at the machine —
 * a local program, the phone, a headless process (remote interface §7.6,
 * O4): it asks nobody and confirms nothing.
 *
 * @returns {import('../ports/user-confirmation-port').UserConfirmationPort}
 */
function createRefusingConfirmation() {
  return {
    presence: 'none',
    canConfirm: () => false,
    confirm: async () => ({ confirmed: false, reason: CONFIRMATION_REFUSALS.NO_PRESENCE }),
  };
}

module.exports = {
  CONFIRMATION_ACTIONS,
  CONFIRMATION_REFUSALS,
  RECEIPT_TTL_MS,
  NO_RECEIPTS,
  permissionRuleSubject,
  removedPatternsSubject,
  programAllowanceSubject,
  environmentVariableSubject,
  globalHostsSubject,
  readFoldersSubject,
  setupListSubject,
  moveWorkspaceSubject,
  createConfirmationReceipts,
  createRefusingConfirmation,
};
