'use strict';

/**
 * What the tool policy says, apart from where it is kept (#66, #1172): its
 * shape, how a file's content is normalised, and the fail-safe — what
 * survives a policy whose signature failed: only what tightens. Blocks,
 * patterns and "Always ask" stay; every allow rule, a switched-off sandbox,
 * a program allowance, a host kept open, the sandbox off for new workspaces
 * and a chat's confirmed "Auto" go (#357, #408, #413, #419, #946, #980, #1119),
 * and with them what the user has seen of a workspace's setup list (#1584).
 *
 * Signing, the key behind the secret store and the file itself are
 * `src/main/services/tool-policy-store.js`'s; so are the changes, each of
 * which needs a receipt of the user-confirmation port when it loosens.
 */

const {
  TOOL_PERMISSION_MODES,
  DEFAULT_TOOL_PERMISSION_MODE,
  PERMISSION_RULE_EFFECTS,
  PERMISSION_RULE_SCOPES,
  normalizeToolPermissionMode,
  normalizePermissionRules,
  normalizeSensitivePathPatterns,
  isCommandRule,
} = require('../../shared/contracts/tool-permissions');
const { isRecord } = require('../../shared/runtime/is-record');
const {
  normalizeProgramAllowances,
  normalizeAllowancePath,
  normalizeAllowanceDomains,
  PROGRAM_ALLOWANCE_LIMITS,
} = require('../../shared/contracts/program-allowances');
const { normalizeEnvironment, normalizeWorkspaceEnvironment } = require('../../shared/contracts/workspace-environment');
const { grantedHosts } = require('../../shared/runtime/granted-hosts');

/** Hosts one workspace may keep open for its runs (#946). */
const MAX_WORKSPACE_HOSTS = 10;
/** Hosts kept open in every workspace (#1119). */
const MAX_GLOBAL_HOSTS = 10;
/** Folders outside the open folder one workspace may keep open (#1461, #1519). */
const MAX_WORKSPACE_READ_FOLDERS = 20;
/** Folders kept open for every workspace (#1461, #1519). */
const MAX_GLOBAL_READ_FOLDERS = 20;
/**
 * Folders remembered as already there while new workspaces start without the
 * sandbox (#1119), the most recent last.
 */
const MAX_KNOWN_WORKSPACES = 1000;
/** Chats remembered as confirmed into "Auto" (#980) — as many as chat settings keep. */
const MAX_AUTO_CHATS = 500;
/** Workspaces whose setup list has been reviewed (#1584), the most recent kept. */
const MAX_SETUP_LIST_RECORDS = 1000;
/** Keys one review records as seen: every ask of the longest list there can be. */
const MAX_SETUP_LIST_KEYS = 1000;
/** A key is a kind, a name and a path at most. */
const MAX_SETUP_LIST_KEY_CHARS = 1200;

/**
 * What the policy file holds, after normalising.
 *
 * @typedef {import('../../shared/contracts/tool-permissions').PermissionRule} PermissionRule
 * @typedef {import('../../shared/contracts/tool-permissions').ToolPermissionMode} ToolPermissionMode
 * @typedef {import('../../shared/contracts/program-allowances').ProgramAllowance} ProgramAllowance
 * @typedef {import('../../shared/contracts/workspace-environment').EnvironmentVariable} EnvironmentVariable
 * @typedef {(typeof import('../../shared/contracts/tool-permissions').TOOL_POLICY_INTEGRITY)[keyof typeof import('../../shared/contracts/tool-permissions').TOOL_POLICY_INTEGRITY]} PolicyIntegrity
 * A file or folder outside the open folder the file tools and the sandbox
 * may use without a card (#1461): a folder with everything below it, or
 * exactly one file. Since #1519 it may be writable as well — `write` opens
 * it for reading and writing, and the lines such an entry has to pass are
 * the narrower write ones (`outside-access`).
 * @typedef {{ path: string, file?: true, write?: true }} ReadFolder
 * What the user has seen of a workspace's setup list (#1584): the list's id,
 * the hash of the file as reviewed, when, and the key of every ask it held.
 * After a change to the list only asks with a key not in `seen` are asked.
 * @typedef {{ id: string|null, hash: string, reviewedAt: number, seen: string[] }} SetupListRecord
 * @typedef {object} PolicyPayload
 * @property {number} revision
 * @property {ToolPermissionMode} mode
 * @property {PermissionRule[]} globalRules
 * @property {Record<string, PermissionRule[]>} workspaceRules
 * @property {string[]} sensitivePathPatterns
 * @property {string[]} unsandboxedWorkspaces
 * @property {ProgramAllowance[]} programAllowances
 * @property {Record<string, ProgramAllowance[]>} workspaceProgramAllowances
 * @property {Record<string, string>} allowanceSecrets  credential id → `safeStorage`
 * @property {EnvironmentVariable[]} environment  for every run in every workspace (#1560)
 * @property {Record<string, EnvironmentVariable[]>} workspaceEnvironment  root → for every run there
 *   ciphertext in base64 (#1262); only ids an allowance references
 * @property {Record<string, ToolPermissionMode>} workspaceModes
 * @property {Record<string, string[]>} workspaceHosts
 * @property {string[]} globalHosts
 * @property {Record<string, ReadFolder[]>} workspaceReadFolders
 * @property {ReadFolder[]} globalReadFolders
 * @property {boolean} newWorkspaceSandboxOff
 * @property {string[]} knownWorkspaces
 * @property {string[]} autoChats
 * @property {Record<string, SetupListRecord>} setupLists  root → the review of its setup list (#1584)
 * @property {boolean} legacyWriteMigrated
 * @property {number} updatedAt
 */

/** @returns {PolicyPayload} */
function defaultPayload() {
  return {
    revision: 0,
    mode: DEFAULT_TOOL_PERMISSION_MODE,
    globalRules: [],
    workspaceRules: {},
    sensitivePathPatterns: [],
    unsandboxedWorkspaces: [],
    // Program allowances for every workspace (#408) — and, since #1119, per
    // workspace: root → entries.
    programAllowances: [],
    workspaceProgramAllowances: {},
    // The values of the allowances' credentials (#1262), encrypted, by id.
    allowanceSecrets: {},
    // Environment variables for every shell and Python run (#1560): in
    // every workspace, and per workspace (root → entries).
    environment: [],
    workspaceEnvironment: {},
    workspaceModes: {},
    workspaceHosts: {},
    globalHosts: [],
    // What may be read — and, since #1519, written — outside the open folder
    // without a card (#1461): per workspace (root → entries) and in every one.
    workspaceReadFolders: {},
    globalReadFolders: [],
    // New workspaces start with the sandbox off (#1119); `knownWorkspaces` are
    // the folders that were there before, which keep their setting.
    newWorkspaceSandboxOff: false,
    knownWorkspaces: [],
    autoChats: [],
    // What the user has seen of each workspace's setup list (#1584).
    setupLists: {},
    legacyWriteMigrated: false,
    updatedAt: 0,
  };
}

/**
 * @param {unknown} chatId
 * @returns {string | null}
 */
function chatKey(chatId) {
  return typeof chatId === 'string' && chatId && chatId.length <= 200 ? chatId : null;
}

/**
 * Chat ids, each once, the most recent last (#980).
 *
 * @param {unknown} value
 * @returns {string[]}
 */
function normalizeAutoChats(value) {
  if (!Array.isArray(value)) return [];
  /** @type {string[]} */
  const out = [];
  for (const entry of value) {
    const id = chatKey(entry);
    if (id && !out.includes(id)) out.push(id);
  }
  return out.slice(-MAX_AUTO_CHATS);
}

/**
 * @param {string[]} list
 * @param {string} chatId
 * @returns {string[]}
 */
function withAutoChat(list, chatId) {
  return [...list.filter((id) => id !== chatId), chatId].slice(-MAX_AUTO_CHATS);
}

/**
 * Root → the hosts a connection card opened for that workspace (#946), in
 * the form the card offered them: `host:port` or `*.domain`. Anything a card
 * could not have offered is dropped, and so is a root without hosts.
 *
 * @param {unknown} value
 * @returns {Record<string, string[]>}
 */
function normalizeWorkspaceHosts(value) {
  /** @type {Record<string, string[]>} */
  const out = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out;
  for (const [root, raw] of Object.entries(value)) {
    if (typeof root !== 'string' || !root) continue;
    const hosts = grantedHosts(raw).slice(0, MAX_WORKSPACE_HOSTS);
    if (hosts.length > 0) out[root] = hosts;
  }
  return out;
}

/**
 * Kept folders (#1461): absolute paths, each once, a file marked as one and,
 * since #1519, a writable one marked as that. Whether a path may be opened at
 * all — and for writing in particular — is checked where it is used, against
 * the same lines the cards keep, so a list edited by hand opens nothing a card
 * could not.
 *
 * @param {unknown} value
 * @param {number} [max]
 * @returns {ReadFolder[]}
 */
function normalizeReadFolders(value, max = MAX_GLOBAL_READ_FOLDERS) {
  if (!Array.isArray(value)) return [];
  /** @type {ReadFolder[]} */
  const out = [];
  for (const raw of value) {
    const entry = isRecord(raw) ? raw : null;
    const p = typeof entry?.path === 'string' ? entry.path : '';
    if (!p || p.length > 4096 || !isAbsolutePath(p)) continue;
    if (out.some((other) => other.path === p)) continue;
    /** @type {ReadFolder} */
    const kept = { path: p };
    if (entry?.file === true) kept.file = true;
    if (entry?.write === true) kept.write = true;
    out.push(kept);
  }
  return out.slice(0, max);
}

/**
 * An absolute path on any of the platforms: `/…`, `C:\…` or `\\server\…`.
 * @param {string} p
 */
function isAbsolutePath(p) {
  return p.startsWith('/') || /^[A-Za-z]:[\\/]/.test(p) || p.startsWith('\\\\');
}

/**
 * Root → the read folders of that workspace (#1461); a root without any is dropped.
 *
 * @param {unknown} value
 * @returns {Record<string, ReadFolder[]>}
 */
function normalizeWorkspaceReadFolders(value) {
  /** @type {Record<string, ReadFolder[]>} */
  const out = {};
  if (!isRecord(value)) return out;
  for (const [root, raw] of Object.entries(value)) {
    if (typeof root !== 'string' || !root) continue;
    const folders = normalizeReadFolders(raw, MAX_WORKSPACE_READ_FOLDERS);
    if (folders.length > 0) out[root] = folders;
  }
  return out;
}

/**
 * Root → the program allowances of that workspace (#1119); a root without any is dropped.
 *
 * @param {unknown} value
 * @returns {Record<string, ProgramAllowance[]>}
 */
function normalizeWorkspaceProgramAllowances(value) {
  /** @type {Record<string, ProgramAllowance[]>} */
  const out = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out;
  for (const [root, raw] of Object.entries(value)) {
    if (typeof root !== 'string' || !root) continue;
    const entries = normalizeProgramAllowances(raw);
    if (entries.length > 0) out[root] = entries;
  }
  return out;
}

/** A ciphertext is never near this long; a value that is was not written here. */
const MAX_ALLOWANCE_SECRET_CHARS = 16384;

/**
 * The encrypted credential values (#1262), kept only where an allowance
 * still references them — so whatever takes an allowance away, its secrets
 * go with it on the next write — and a credential whose value is missing is
 * taken off its allowance, so that no run is promised a variable it will not
 * get. Changes the allowances in `payload` in place.
 *
 * @param {PolicyPayload} payload  allowances already normalized
 * @param {unknown} value
 * @returns {Record<string, string>}
 */
function normalizeAllowanceSecrets(payload, value) {
  /** @type {Record<string, string>} */
  const out = {};
  const stored = isRecord(value) ? value : {};
  /** @param {ProgramAllowance} entry */
  const keep = (entry) => {
    const credentials = entry.credentials.filter((credential) => {
      const cipher = Object.hasOwn(stored, credential.id) ? stored[credential.id] : null;
      if (typeof cipher !== 'string' || !cipher || cipher.length > MAX_ALLOWANCE_SECRET_CHARS) return false;
      if (!/^[A-Za-z0-9+/]+={0,2}$/.test(cipher)) return false;
      out[credential.id] = cipher;
      return true;
    });
    return credentials.length === entry.credentials.length ? entry : { ...entry, credentials };
  };
  payload.programAllowances = payload.programAllowances.map(keep);
  for (const root of Object.keys(payload.workspaceProgramAllowances)) {
    payload.workspaceProgramAllowances[root] = payload.workspaceProgramAllowances[root].map(keep);
  }
  return out;
}

/**
 * Root → `ask-all` | `auto`; `smart` and unknown values are no entry (#413).
 *
 * @param {unknown} value
 * @returns {Record<string, ToolPermissionMode>}
 */
function normalizeWorkspaceModes(value) {
  /** @type {Record<string, ToolPermissionMode>} */
  const out = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out;
  for (const [root, raw] of Object.entries(value)) {
    if (typeof root !== 'string' || !root || typeof raw !== 'string') continue;
    const mode = normalizeToolPermissionMode(raw);
    if (mode !== raw || mode === DEFAULT_TOOL_PERMISSION_MODE) continue;
    out[root] = mode;
  }
  return out;
}

/**
 * Root → the review of its setup list (#1584). A record without a hash is
 * no review; keys are kept as stored, each once, within their limits. Past
 * the limit of workspaces the oldest reviews go.
 *
 * @param {unknown} value
 * @returns {Record<string, SetupListRecord>}
 */
function normalizeSetupListRecords(value) {
  /** @type {Array<[string, SetupListRecord]>} */
  const entries = [];
  if (!isRecord(value) || Array.isArray(value)) return {};
  for (const [root, raw] of Object.entries(value)) {
    if (typeof root !== 'string' || !root || root === '__proto__' || !isRecord(raw)) continue;
    const hash = typeof raw.hash === 'string' && /^[0-9a-f]{64}$/.test(raw.hash) ? raw.hash : '';
    if (!hash) continue;
    const id = typeof raw.id === 'string' && /^ws_[0-9a-f]{8,64}$/.test(raw.id) ? raw.id : null;
    const reviewedAt = typeof raw.reviewedAt === 'number' && Number.isFinite(raw.reviewedAt) ? raw.reviewedAt : 0;
    const seen = [...new Set((Array.isArray(raw.seen) ? raw.seen : [])
      .filter((key) => typeof key === 'string' && key && key.length <= MAX_SETUP_LIST_KEY_CHARS))]
      .slice(0, MAX_SETUP_LIST_KEYS);
    entries.push([root, { id, hash, reviewedAt, seen }]);
  }
  entries.sort((a, b) => b[1].reviewedAt - a[1].reviewedAt);
  return Object.fromEntries(entries.slice(0, MAX_SETUP_LIST_RECORDS));
}

/**
 * What accepting a setup list grants a workspace (#1584), in the one form
 * the confirmation's subject and the store both read: hosts a card could
 * keep, absolute folders with their access, programs by their absolute path
 * with the hosts the list adds, and a mode a list may suggest. Whatever is
 * not one of these is left out — the store refuses a request that lost
 * something on the way, so the user is never confirmed into less than asked.
 *
 * @param {unknown} raw
 * @returns {{ hosts: string[], folders: ReadFolder[], programs: Array<{ path: string, domains: string[] }>,
 *   mode: 'ask-all'|'smart'|null }}
 */
function normalizeSetupGrants(raw) {
  const data = isRecord(raw) && !Array.isArray(raw) ? raw : {};
  /** @type {Array<{ path: string, domains: string[] }>} */
  const programs = [];
  for (const entry of Array.isArray(data.programs) ? data.programs : []) {
    const programPath = normalizeAllowancePath(isRecord(entry) ? entry.path : null);
    const domains = normalizeAllowanceDomains(isRecord(entry) ? entry.domains : null);
    if (!programPath || programPath === '/' || domains.length === 0) continue;
    if (programs.some((other) => other.path === programPath)) continue;
    programs.push({ path: programPath, domains });
  }
  return {
    hosts: grantedHosts(data.hosts).slice(0, MAX_WORKSPACE_HOSTS),
    folders: normalizeReadFolders(data.folders, MAX_WORKSPACE_READ_FOLDERS),
    programs: programs.slice(0, PROGRAM_ALLOWANCE_LIMITS.MAX_ENTRIES),
    mode: data.mode === TOOL_PERMISSION_MODES.ASK_ALL || data.mode === TOOL_PERMISSION_MODES.SMART ? data.mode : null,
  };
}

/**
 * Canonical roots only, each once; anything else is not a workspace (#357).
 *
 * @param {unknown} value
 * @returns {string[]}
 */
function normalizeWorkspaceRoots(value) {
  if (!Array.isArray(value)) return [];
  /** @type {string[]} */
  const out = [];
  for (const entry of value) {
    if (typeof entry !== 'string' || !entry || out.includes(entry)) continue;
    out.push(entry);
  }
  return out;
}

/**
 * @param {unknown} a
 * @param {unknown} b
 * @returns {boolean}
 */
function sameCommandRule(a, b) {
  return (
    isCommandRule(a) &&
    isCommandRule(b) &&
    a.root === b.root &&
    a.command === b.command &&
    a.cwd === b.cwd &&
    a.networkDomains.join('\n') === b.networkDomains.join('\n')
  );
}

/**
 * @param {unknown} raw
 * @returns {PolicyPayload}
 */
function normalizePolicyPayload(raw) {
  /** @type {Record<string, unknown>} */
  const data = isRecord(raw) ? raw : {};
  const out = defaultPayload();
  out.revision = typeof data.revision === 'number' && Number.isInteger(data.revision) && data.revision >= 0 ? data.revision : 0;
  out.mode = normalizeToolPermissionMode(data.mode);
  out.globalRules = normalizePermissionRules(data.globalRules).filter(
    (rule) => rule.scope === PERMISSION_RULE_SCOPES.GLOBAL
  );
  out.workspaceRules = {};
  if (isRecord(data.workspaceRules)) {
    for (const [root, rules] of Object.entries(data.workspaceRules)) {
      if (typeof root !== 'string' || !root) continue;
      const normalized = normalizePermissionRules(rules).filter(
        (rule) => rule.scope === PERMISSION_RULE_SCOPES.WORKSPACE && rule.root === root
      );
      if (normalized.length > 0) out.workspaceRules[root] = normalized;
    }
  }
  out.sensitivePathPatterns = normalizeSensitivePathPatterns(data.sensitivePathPatterns);
  out.unsandboxedWorkspaces = normalizeWorkspaceRoots(data.unsandboxedWorkspaces);
  out.programAllowances = normalizeProgramAllowances(data.programAllowances);
  out.workspaceProgramAllowances = normalizeWorkspaceProgramAllowances(data.workspaceProgramAllowances);
  out.allowanceSecrets = normalizeAllowanceSecrets(out, data.allowanceSecrets);
  out.environment = normalizeEnvironment(data.environment);
  out.workspaceEnvironment = normalizeWorkspaceEnvironment(data.workspaceEnvironment);
  out.workspaceModes = normalizeWorkspaceModes(data.workspaceModes);
  out.workspaceHosts = normalizeWorkspaceHosts(data.workspaceHosts);
  out.globalHosts = grantedHosts(data.globalHosts).slice(0, MAX_GLOBAL_HOSTS);
  out.workspaceReadFolders = normalizeWorkspaceReadFolders(data.workspaceReadFolders);
  out.globalReadFolders = normalizeReadFolders(data.globalReadFolders, MAX_GLOBAL_READ_FOLDERS);
  out.newWorkspaceSandboxOff = data.newWorkspaceSandboxOff === true;
  out.knownWorkspaces = normalizeWorkspaceRoots(data.knownWorkspaces).slice(-MAX_KNOWN_WORKSPACES);
  out.autoChats = normalizeAutoChats(data.autoChats);
  out.setupLists = normalizeSetupListRecords(data.setupLists);
  out.legacyWriteMigrated = data.legacyWriteMigrated === true;
  out.updatedAt = typeof data.updatedAt === 'number' && Number.isFinite(data.updatedAt) ? data.updatedAt : 0;
  return out;
}

/**
 * Fail-safe: only what tightens survives a failed check — blocks, patterns,
 * and "Always ask" as the mode (#419) or as a workspace default (#413).
 *
 * @param {unknown} payload
 * @returns {PolicyPayload}
 */
function failSafePayload(payload) {
  const out = normalizePolicyPayload(payload);
  if (out.mode !== TOOL_PERMISSION_MODES.ASK_ALL) out.mode = DEFAULT_TOOL_PERMISSION_MODE;
  out.globalRules = out.globalRules.filter((rule) => rule.effect === PERMISSION_RULE_EFFECTS.DENY);
  for (const root of Object.keys(out.workspaceRules)) {
    out.workspaceRules[root] = out.workspaceRules[root].filter(
      (rule) => rule.effect === PERMISSION_RULE_EFFECTS.DENY
    );
    if (out.workspaceRules[root].length === 0) delete out.workspaceRules[root];
  }
  // A switched-off sandbox is a loosening like an allow rule (#357), and so
  // is a program allowance (#408).
  out.unsandboxedWorkspaces = [];
  out.programAllowances = [];
  out.workspaceProgramAllowances = {};
  // Their credentials go with them (#1262).
  out.allowanceSecrets = {};
  // Environment variables go as well (#1560): they were confirmed like an
  // allowance's, and a file whose signature failed may hold any of them.
  out.environment = [];
  out.workspaceEnvironment = {};
  // So is a host kept open for a workspace (#946) or for every one, the
  // sandbox off for new workspaces (#1119), and a chat's confirmed "Auto"
  // (#980).
  out.workspaceHosts = {};
  out.globalHosts = [];
  // A read folder outside the open folder loosens like a host does (#1461).
  out.workspaceReadFolders = {};
  out.globalReadFolders = [];
  out.newWorkspaceSandboxOff = false;
  out.knownWorkspaces = [];
  out.autoChats = [];
  // What was seen of a setup list goes with the grants it led to (#1584):
  // the list asks again, rather than stay quiet about what is gone.
  out.setupLists = {};
  // "Auto" as a workspace default goes with them; "Always ask" only tightens
  // and stays, like a deny rule (#413).
  for (const [root, mode] of Object.entries(out.workspaceModes)) {
    if (mode !== TOOL_PERMISSION_MODES.ASK_ALL) delete out.workspaceModes[root];
  }
  return out;
}

/**
 * @param {PolicyPayload} payload
 * @param {PolicyIntegrity} integrity
 */
function policyVersionOf(payload, integrity) {
  return `${payload.revision}:${integrity}`;
}

/** @param {PolicyPayload} payload */
function allRules(payload) {
  const out = [...payload.globalRules];
  for (const rules of Object.values(payload.workspaceRules)) out.push(...rules);
  return out;
}

module.exports = {
  MAX_WORKSPACE_HOSTS,
  MAX_GLOBAL_HOSTS,
  MAX_WORKSPACE_READ_FOLDERS,
  MAX_GLOBAL_READ_FOLDERS,
  normalizeReadFolders,
  normalizeWorkspaceReadFolders,
  MAX_KNOWN_WORKSPACES,
  MAX_AUTO_CHATS,
  MAX_SETUP_LIST_KEYS,
  normalizeSetupListRecords,
  normalizeSetupGrants,
  defaultPayload,
  chatKey,
  normalizeAutoChats,
  withAutoChat,
  normalizeWorkspaceHosts,
  normalizeWorkspaceProgramAllowances,
  normalizeWorkspaceModes,
  normalizeWorkspaceRoots,
  sameCommandRule,
  normalizePolicyPayload,
  failSafePayload,
  policyVersionOf,
  allRules,
};
