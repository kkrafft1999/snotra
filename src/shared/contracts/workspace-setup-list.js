'use strict';

/**
 * The setup list (#1584, concept `docs/concepts/workspace-concept.md`
 * section 3, decisions 1 and 7): `.agents/workspace.json`, the file in which
 * a folder states what it needs. It travels with the folder — Git, OneDrive,
 * any copy — and so it may come from anyone. That is why it **grants
 * nothing**: it names tools, MCP servers and skills, hosts, programs and
 * outside folders, each with a reason, and the user decides what this
 * computer gives the workspace. What is granted lives in the signed policy,
 * never here.
 *
 * What a list may never ask for — the sandbox off, *Auto*, phone access,
 * environment variables, an MCP server's command or keys, a program's
 * credentials and folders — is not an error. It is read, named and shown as
 * *Not taken over*, so that nothing is dropped without the user seeing it;
 * an unknown key is treated the same way. A list that cannot be read as a
 * whole — not JSON, a field of the wrong type, too many entries — is
 * reported and applies nothing: a list is never half taken over.
 *
 * Every entry splits into *asks* (`setupEntryAsks`) with a stable key. The
 * policy keeps the keys the user has seen; after a `git pull` only an ask
 * with a new key is asked again — an added entry, or one that wants more
 * (another host for a program, writing where it read).
 *
 * CommonJS, so that main and the renderer bundle agree on what a list says.
 */

const { isRecord } = require('../runtime/is-record');
const { grantedHosts } = require('../runtime/granted-hosts');
const { normalizeAllowanceDomains } = require('./program-allowances');
const { isValidSkillName } = require('./skills');
const { createMessage } = require('./message');

/** Where the list lives, relative to the folder, with `/`. */
const SETUP_LIST_PATH = '.agents/workspace.json';

/** The format this version of Snotra reads and writes. */
const SETUP_LIST_VERSION = 1;

const SETUP_LIST_LIMITS = Object.freeze({
  /** A list is a page of JSON; past this it is no list a person wrote. */
  MAX_BYTES: 64 * 1024,
  MAX_NAME_CHARS: 80,
  MAX_PURPOSE_CHARS: 300,
  MAX_REASON_CHARS: 200,
  MAX_TOOLS: 100,
  MAX_SKILLS: 100,
  MAX_MCP_SERVERS: 50,
  MAX_MCP_NAME_CHARS: 100,
  /** As many as a workspace can keep (`MAX_WORKSPACE_HOSTS`). */
  MAX_HOSTS: 10,
  /** As many as a workspace can allow (`PROGRAM_ALLOWANCE_LIMITS.MAX_ENTRIES`). */
  MAX_PROGRAMS: 20,
  MAX_PROGRAM_HOSTS: 20,
  MAX_PROGRAM_NAME_CHARS: 100,
  /** As many as a workspace can keep (`MAX_WORKSPACE_READ_FOLDERS`). */
  MAX_FOLDERS: 20,
  MAX_PATH_CHARS: 1024,
  /** Entries named under *Not taken over*; more are cut, the list stays readable. */
  MAX_REFUSED: 50,
  /** Where a refused key stands, as shown: a key of any length is cut. */
  MAX_FIELD_CHARS: 200,
});

/** What an entry of the list asks for. */
const SETUP_ENTRY_KINDS = Object.freeze({
  TOOL: 'tool',
  MCP_SERVER: 'mcp',
  SKILL: 'skill',
  HOST: 'host',
  PROGRAM: 'program',
  FOLDER: 'folder',
  MODE: 'mode',
});

/** Why something in a list is *Not taken over*. */
const SETUP_REFUSALS = Object.freeze({
  /** `needs.sandbox`, in any form: only the user switches the sandbox off. */
  SANDBOX_OFF: 'sandbox-off',
  /** `defaultMode: "auto"`: Auto is confirmed by the user, per chat or workspace. */
  AUTO_MODE: 'auto-mode',
  /** `needs.phoneAccess`: opening a workspace to the phone is the user's (#1195). */
  PHONE_ACCESS: 'phone-access',
  /** Environment variables, a program's credentials: values that may be keys. */
  ENVIRONMENT: 'environment',
  /** An MCP server's command, arguments, environment, URL or headers. */
  MCP_LAUNCH: 'mcp-launch',
  /** A program's folders, certificate check or path: set up on the workspace page. */
  PROGRAM_EXTRA: 'program-extra',
  /** A key this version of Snotra does not know. */
  UNKNOWN: 'unknown',
});

/** The modes a list may suggest; `auto` is refused (#1584). */
const SETUP_LIST_MODES = Object.freeze(['ask-all', 'smart']);

/** `ws_` and hex: made by Snotra when it first writes a list. */
const SETUP_LIST_ID = /^ws_[0-9a-f]{8,64}$/;
/** A built-in tool's name; MCP tools come with their server. */
const TOOL_NAME = /^[a-z][a-z0-9_]{0,63}$/;
/** A program by its name, found on this computer's PATH — never a path. */
const PROGRAM_NAME = /^[A-Za-z0-9][A-Za-z0-9._+-]*$/;

const TOP_KEYS = new Set(['version', 'id', 'name', 'purpose', 'needs', '$schema']);
const NEEDS_KEYS = new Set(['tools', 'mcpServers', 'skills', 'hosts', 'programs', 'folders', 'defaultMode']);
const MCP_KEYS = new Set(['name', 'reason']);
const MCP_LAUNCH_KEYS = new Set(['command', 'args', 'env', 'url', 'headers', 'cwd', 'transport', 'type']);
const HOST_KEYS = new Set(['host', 'reason']);
const PROGRAM_KEYS = new Set(['program', 'hosts', 'reason']);
const PROGRAM_SECRET_KEYS = new Set(['credentials', 'variables', 'env', 'environment']);
const PROGRAM_EXTRA_KEYS = new Set(['path', 'writePaths', 'readPaths', 'trustd', 'script', 'domains']);
const FOLDER_KEYS = new Set(['path', 'access', 'reason']);
/** Keys under `needs` that ask for what no list may have, by what they ask. */
const REFUSED_NEEDS = Object.freeze({
  sandbox: SETUP_REFUSALS.SANDBOX_OFF,
  sandboxOff: SETUP_REFUSALS.SANDBOX_OFF,
  phoneAccess: SETUP_REFUSALS.PHONE_ACCESS,
  phone: SETUP_REFUSALS.PHONE_ACCESS,
  remoteAccess: SETUP_REFUSALS.PHONE_ACCESS,
  environment: SETUP_REFUSALS.ENVIRONMENT,
  variables: SETUP_REFUSALS.ENVIRONMENT,
  env: SETUP_REFUSALS.ENVIRONMENT,
});

/**
 * @typedef {{ name: string }} SetupTool
 * @typedef {{ name: string, reason: string }} SetupMcpServer
 * @typedef {{ name: string }} SetupSkill
 * @typedef {{ host: string, reason: string }} SetupHost
 * @typedef {{ program: string, hosts: string[], reason: string }} SetupProgram
 * @typedef {{ path: string, access: 'read'|'write', reason: string }} SetupFolder
 *
 * @typedef {Object} SetupNeeds
 * @property {SetupTool[]} tools
 * @property {SetupMcpServer[]} mcpServers
 * @property {SetupSkill[]} skills
 * @property {SetupHost[]} hosts
 * @property {SetupProgram[]} programs
 * @property {SetupFolder[]} folders
 * @property {'ask-all'|'smart'|null} defaultMode
 *
 * @typedef {Object} SetupList
 * @property {number} version
 * @property {string|null} id
 * @property {string} name
 * @property {string} purpose
 * @property {SetupNeeds} needs
 *
 * @typedef {Object} SetupRefusal
 * @property {string} kind   a SETUP_REFUSALS value
 * @property {string} field  where it stands, e.g. `needs.sandbox`
 * @property {string} [name] the entry it belongs to: an MCP server, a program
 *
 * @typedef {{ ok: true, list: SetupList, refused: SetupRefusal[] }
 *   | { ok: false, problem: import('./message').Message }} SetupListParse
 *
 * @typedef {Object} SetupEntry
 * @property {string} id      the entry's own key: `host:…`, `program:…`
 * @property {string} kind    a SETUP_ENTRY_KINDS value
 * @property {string} name    what it names: the tool, the host, the program, the path, the mode
 * @property {string} reason  the list's words, '' without
 * @property {string[]} hosts a program's hosts, [] for every other kind
 * @property {'read'|'write'} [access]  a folder's
 * @property {string[]} asks  every key it asks under
 */

class SetupListProblem extends Error {
  /**
   * @param {string} key
   * @param {Record<string, unknown>} [params]
   */
  constructor(key, params) {
    super(key);
    this.problem = createMessage(key, params);
  }
}

/**
 * @param {string} key
 * @param {Record<string, unknown>} [params]
 * @returns {never}
 */
function fail(key, params) {
  throw new SetupListProblem(key, params);
}

/** @param {unknown} value @returns {value is Record<string, unknown>} */
function isPlainObject(value) {
  return isRecord(value) && !Array.isArray(value);
}

/**
 * An optional string of at most `max` characters; trimmed.
 *
 * @param {unknown} value
 * @param {string} field
 * @param {number} max
 */
function optionalText(value, field, max) {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') fail('setupList.problem.field', { field });
  const text = value.trim();
  if (text.length > max) fail('setupList.problem.tooLong', { field, max });
  return text;
}

/**
 * An array of at most `max` entries, or [] when the key is missing.
 *
 * @param {unknown} value
 * @param {string} field
 * @param {number} max
 * @returns {unknown[]}
 */
function optionalArray(value, field, max) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) fail('setupList.problem.field', { field });
  if (value.length > max) fail('setupList.problem.tooMany', { field, max });
  return value;
}

/**
 * A folder as a list may name it: relative to the folder the list lies in
 * (`../shared`, `./docs`, `docs`) or under the home folder (`~/…`) — never
 * absolute, which names one computer's disk. `/` between the steps, no
 * trailing `/`, `.` steps dropped; `..` stays, it is what reaches outside.
 * Null when it is none of these.
 *
 * @param {unknown} value
 * @returns {string|null}
 */
function normalizeListPath(value) {
  if (typeof value !== 'string') return null;
  const raw = value.trim().replace(/\\/g, '/');
  if (!raw || raw.length > SETUP_LIST_LIMITS.MAX_PATH_CHARS || raw.includes('\0')) return null;
  if (raw.startsWith('/') || /^[A-Za-z]:/.test(raw)) return null;
  const home = raw === '~' || raw.startsWith('~/');
  if (!home && raw.startsWith('~')) return null;
  const steps = (home ? raw.slice(1) : raw).split('/').filter((step) => step !== '' && step !== '.');
  if (!home && steps.length === 0) return null;
  return home ? (steps.length ? `~/${steps.join('/')}` : '~') : steps.join('/');
}

/**
 * Notes a key of an entry no list may carry.
 *
 * @param {SetupRefusal[]} refused
 * @param {string} kind
 * @param {string} field
 * @param {string} [name]
 */
function refuse(refused, kind, field, name) {
  if (refused.length >= SETUP_LIST_LIMITS.MAX_REFUSED) return;
  const shown = field.length > SETUP_LIST_LIMITS.MAX_FIELD_CHARS ? `${field.slice(0, SETUP_LIST_LIMITS.MAX_FIELD_CHARS)}…` : field;
  if (refused.some((entry) => entry.field === shown)) return;
  refused.push(name ? { kind, field: shown, name } : { kind, field: shown });
}

/**
 * The keys of an object that are not `allowed`: each refused as `kindOf(key)`.
 *
 * @param {Record<string, unknown>} entry
 * @param {Set<string>} allowed
 * @param {string} field
 * @param {SetupRefusal[]} refused
 * @param {(key: string) => string} kindOf
 * @param {string} [name]
 */
function refuseExtraKeys(entry, allowed, field, refused, kindOf, name) {
  for (const key of Object.keys(entry)) {
    if (!allowed.has(key)) refuse(refused, kindOf(key), `${field}.${key}`, name);
  }
}

/**
 * Names given as plain strings, each once.
 *
 * @param {unknown} value
 * @param {string} field
 * @param {number} max
 * @param {(name: string) => boolean} valid
 * @returns {Array<{ name: string }>}
 */
function nameList(value, field, max, valid) {
  /** @type {Array<{ name: string }>} */
  const out = [];
  for (const [i, raw] of optionalArray(value, field, max).entries()) {
    const name = typeof raw === 'string' ? raw.trim() : '';
    if (!name || !valid(name)) fail('setupList.problem.field', { field: `${field}[${i}]` });
    if (!out.some((entry) => entry.name === name)) out.push({ name });
  }
  return out;
}

/**
 * @param {unknown} value
 * @param {SetupRefusal[]} refused
 * @returns {SetupMcpServer[]}
 */
function mcpServerList(value, refused) {
  /** @type {SetupMcpServer[]} */
  const out = [];
  for (const [i, raw] of optionalArray(value, 'needs.mcpServers', SETUP_LIST_LIMITS.MAX_MCP_SERVERS).entries()) {
    const field = `needs.mcpServers[${i}]`;
    if (!isPlainObject(raw)) fail('setupList.problem.field', { field });
    const name = typeof raw.name === 'string' ? raw.name.trim() : '';
    if (!name || name.length > SETUP_LIST_LIMITS.MAX_MCP_NAME_CHARS || name === '__proto__') {
      fail('setupList.problem.field', { field: `${field}.name` });
    }
    const reason = optionalText(raw.reason, `${field}.reason`, SETUP_LIST_LIMITS.MAX_REASON_CHARS);
    refuseExtraKeys(raw, MCP_KEYS, field, refused,
      (key) => (MCP_LAUNCH_KEYS.has(key) ? SETUP_REFUSALS.MCP_LAUNCH : SETUP_REFUSALS.UNKNOWN), name);
    if (!out.some((entry) => entry.name.toLowerCase() === name.toLowerCase())) out.push({ name, reason });
  }
  return out;
}

/**
 * @param {unknown} value
 * @param {SetupRefusal[]} refused
 * @returns {SetupHost[]}
 */
function hostList(value, refused) {
  /** @type {SetupHost[]} */
  const out = [];
  for (const [i, raw] of optionalArray(value, 'needs.hosts', SETUP_LIST_LIMITS.MAX_HOSTS).entries()) {
    const field = `needs.hosts[${i}]`;
    if (!isPlainObject(raw)) fail('setupList.problem.field', { field });
    // The forms a card could keep: a name, `*.` one level above a host, an
    // address, each with or without a port — never a shared domain.
    const [host] = typeof raw.host === 'string' ? grantedHosts([raw.host]) : [];
    if (!host) fail('setupList.problem.host', { field: `${field}.host` });
    const reason = optionalText(raw.reason, `${field}.reason`, SETUP_LIST_LIMITS.MAX_REASON_CHARS);
    refuseExtraKeys(raw, HOST_KEYS, field, refused, () => SETUP_REFUSALS.UNKNOWN);
    if (!out.some((entry) => entry.host === host)) out.push({ host, reason });
  }
  return out;
}

/**
 * @param {unknown} value
 * @param {SetupRefusal[]} refused
 * @returns {SetupProgram[]}
 */
function programList(value, refused) {
  /** @type {SetupProgram[]} */
  const out = [];
  for (const [i, raw] of optionalArray(value, 'needs.programs', SETUP_LIST_LIMITS.MAX_PROGRAMS).entries()) {
    const field = `needs.programs[${i}]`;
    if (!isPlainObject(raw)) fail('setupList.problem.field', { field });
    const program = typeof raw.program === 'string' ? raw.program.trim() : '';
    if (!program || program.length > SETUP_LIST_LIMITS.MAX_PROGRAM_NAME_CHARS || !PROGRAM_NAME.test(program)) {
      fail('setupList.problem.program', { field: `${field}.program` });
    }
    const rawHosts = optionalArray(raw.hosts, `${field}.hosts`, SETUP_LIST_LIMITS.MAX_PROGRAM_HOSTS);
    // An allowance names hosts the way its dialog takes them: no port, no address.
    const hosts = normalizeAllowanceDomains(rawHosts);
    if (hosts.length !== new Set(rawHosts.map((h) => (typeof h === 'string' ? h.trim().toLowerCase() : h))).size) {
      fail('setupList.problem.host', { field: `${field}.hosts` });
    }
    const reason = optionalText(raw.reason, `${field}.reason`, SETUP_LIST_LIMITS.MAX_REASON_CHARS);
    refuseExtraKeys(raw, PROGRAM_KEYS, field, refused, (key) => {
      if (PROGRAM_SECRET_KEYS.has(key)) return SETUP_REFUSALS.ENVIRONMENT;
      return PROGRAM_EXTRA_KEYS.has(key) ? SETUP_REFUSALS.PROGRAM_EXTRA : SETUP_REFUSALS.UNKNOWN;
    }, program);
    const same = out.find((entry) => entry.program === program);
    if (same) same.hosts = [...new Set([...same.hosts, ...hosts])];
    else out.push({ program, hosts, reason });
  }
  return out;
}

/**
 * @param {unknown} value
 * @param {SetupRefusal[]} refused
 * @returns {SetupFolder[]}
 */
function folderList(value, refused) {
  /** @type {SetupFolder[]} */
  const out = [];
  for (const [i, raw] of optionalArray(value, 'needs.folders', SETUP_LIST_LIMITS.MAX_FOLDERS).entries()) {
    const field = `needs.folders[${i}]`;
    if (!isPlainObject(raw)) fail('setupList.problem.field', { field });
    const folderPath = normalizeListPath(raw.path);
    if (!folderPath) fail('setupList.problem.path', { field: `${field}.path` });
    const access = raw.access === undefined || raw.access === null ? 'read' : raw.access;
    if (access !== 'read' && access !== 'write') fail('setupList.problem.field', { field: `${field}.access` });
    const reason = optionalText(raw.reason, `${field}.reason`, SETUP_LIST_LIMITS.MAX_REASON_CHARS);
    refuseExtraKeys(raw, FOLDER_KEYS, field, refused, () => SETUP_REFUSALS.UNKNOWN);
    const same = out.find((entry) => entry.path === folderPath);
    if (same) {
      if (access === 'write') same.access = 'write';
    } else {
      out.push({ path: folderPath, access, reason });
    }
  }
  return out;
}

/**
 * @param {unknown} value
 * @param {SetupRefusal[]} refused
 * @returns {'ask-all'|'smart'|null}
 */
function modeOf(value, refused) {
  if (value === undefined || value === null) return null;
  if (value === 'auto') {
    refuse(refused, SETUP_REFUSALS.AUTO_MODE, 'needs.defaultMode');
    return null;
  }
  if (value === 'ask-all' || value === 'smart') return value;
  return fail('setupList.problem.mode', { field: 'needs.defaultMode' });
}

/**
 * Reads a setup list. The text is the file's, as read; nothing in it is
 * trusted beyond what this returns.
 *
 * @param {unknown} text
 * @returns {SetupListParse}
 */
function parseSetupList(text) {
  if (typeof text !== 'string') return { ok: false, problem: createMessage('setupList.problem.json') };
  let data;
  try {
    data = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    // Said as such; the parser's own words would only name a position.
    return { ok: false, problem: createMessage('setupList.problem.json') };
  }
  try {
    if (!isPlainObject(data)) fail('setupList.problem.notObject');
    const version = data.version;
    if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) fail('setupList.problem.version');
    if (version > SETUP_LIST_VERSION) fail('setupList.problem.newer', { version });
    const id = data.id === undefined || data.id === null ? null : data.id;
    if (id !== null && (typeof id !== 'string' || !SETUP_LIST_ID.test(id))) fail('setupList.problem.field', { field: 'id' });
    /** @type {SetupRefusal[]} */
    const refused = [];
    for (const key of Object.keys(data)) {
      if (!TOP_KEYS.has(key)) refuse(refused, SETUP_REFUSALS.UNKNOWN, key);
    }
    const needs = data.needs === undefined || data.needs === null ? {} : data.needs;
    if (!isPlainObject(needs)) fail('setupList.problem.field', { field: 'needs' });
    for (const key of Object.keys(needs)) {
      if (NEEDS_KEYS.has(key)) continue;
      const kind = Object.hasOwn(REFUSED_NEEDS, key) ? REFUSED_NEEDS[/** @type {keyof typeof REFUSED_NEEDS} */ (key)] : SETUP_REFUSALS.UNKNOWN;
      refuse(refused, kind, `needs.${key}`);
    }
    /** @type {SetupList} */
    const list = {
      version,
      id: /** @type {string|null} */ (id),
      name: optionalText(data.name, 'name', SETUP_LIST_LIMITS.MAX_NAME_CHARS),
      purpose: optionalText(data.purpose, 'purpose', SETUP_LIST_LIMITS.MAX_PURPOSE_CHARS),
      needs: {
        tools: nameList(needs.tools, 'needs.tools', SETUP_LIST_LIMITS.MAX_TOOLS, (name) => TOOL_NAME.test(name)),
        mcpServers: mcpServerList(needs.mcpServers, refused),
        skills: nameList(needs.skills, 'needs.skills', SETUP_LIST_LIMITS.MAX_SKILLS, isValidSkillName),
        hosts: hostList(needs.hosts, refused),
        programs: programList(needs.programs, refused),
        folders: folderList(needs.folders, refused),
        defaultMode: modeOf(needs.defaultMode, refused),
      },
    };
    return { ok: true, list, refused };
  } catch (error) {
    if (error instanceof SetupListProblem) return { ok: false, problem: error.problem };
    throw error;
  }
}

/**
 * The entries of a list, each with the keys it asks under. A program asks
 * for itself and once per host; a folder to write asks for reading too, so
 * that a list that later only reads asks nothing new.
 *
 * @param {SetupList} list
 * @returns {SetupEntry[]}
 */
function setupListEntries(list) {
  const needs = list.needs;
  /** @type {SetupEntry[]} */
  const out = [];
  for (const { name } of needs.tools) {
    out.push({ id: `tool:${name}`, kind: SETUP_ENTRY_KINDS.TOOL, name, reason: '', hosts: [], asks: [`tool:${name}`] });
  }
  for (const { name, reason } of needs.mcpServers) {
    const key = `mcp:${name.toLowerCase()}`;
    out.push({ id: key, kind: SETUP_ENTRY_KINDS.MCP_SERVER, name, reason, hosts: [], asks: [key] });
  }
  for (const { name } of needs.skills) {
    out.push({ id: `skill:${name}`, kind: SETUP_ENTRY_KINDS.SKILL, name, reason: '', hosts: [], asks: [`skill:${name}`] });
  }
  for (const { host, reason } of needs.hosts) {
    out.push({ id: `host:${host}`, kind: SETUP_ENTRY_KINDS.HOST, name: host, reason, hosts: [], asks: [`host:${host}`] });
  }
  for (const { program, hosts, reason } of needs.programs) {
    out.push({
      id: `program:${program}`,
      kind: SETUP_ENTRY_KINDS.PROGRAM,
      name: program,
      reason,
      hosts: [...hosts],
      asks: [`program:${program}`, ...hosts.map((host) => `program-host:${program}:${host}`)],
    });
  }
  for (const { path, access, reason } of needs.folders) {
    out.push({
      id: `folder:${path}`,
      kind: SETUP_ENTRY_KINDS.FOLDER,
      name: path,
      reason,
      hosts: [],
      access,
      asks: access === 'write' ? [`folder:read:${path}`, `folder:write:${path}`] : [`folder:read:${path}`],
    });
  }
  if (needs.defaultMode) {
    const key = `mode:${needs.defaultMode}`;
    out.push({ id: key, kind: SETUP_ENTRY_KINDS.MODE, name: needs.defaultMode, reason: '', hosts: [], asks: [key] });
  }
  return out;
}

/**
 * The key under which a refusal is remembered as seen.
 *
 * @param {SetupRefusal} refusal
 */
function refusalKey(refusal) {
  return `refused:${refusal.kind}:${refusal.field}`;
}

/** @param {unknown} value */
function isSetupListId(value) {
  return typeof value === 'string' && SETUP_LIST_ID.test(value);
}

module.exports = {
  SETUP_LIST_PATH,
  SETUP_LIST_VERSION,
  SETUP_LIST_LIMITS,
  SETUP_ENTRY_KINDS,
  SETUP_REFUSALS,
  SETUP_LIST_MODES,
  normalizeListPath,
  parseSetupList,
  setupListEntries,
  refusalKey,
  isSetupListId,
};
