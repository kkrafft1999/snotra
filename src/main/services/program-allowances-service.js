'use strict';

/**
 * Program allowances in main (#408): which program a name means, whether a
 * command runs exactly that program, and whether a folder may be handed out.
 *
 * Identity is the file, not the name. A command earns an allowance only when
 * it is one simple command (see `simple-command.js`) whose program resolves
 * — through the PATH the shell detection read (#111) — to the same real file
 * the allowance names. The line that then runs starts with that file's
 * absolute path instead of the typed name, so neither a PATH entry of the
 * shell nor a file of the same name in the project folder can put another
 * program in its place between the check and the run.
 *
 * A helper script (#1418) is allowed the same way, with two additions: the
 * interpreter that runs it, read from its first line or its file ending and
 * resolved like a program, and the SHA-256 of its content. A changed script
 * is new code and gets nothing until the user confirms it again.
 */

const {
  programName,
  normalizeAllowancePath,
  normalizeProgramAllowance,
  parseDomainInput,
  grantsSomething,
  credentialNameProblem,
  credentialValueProblem,
  variableNameProblem,
  variableValueProblem,
  CREDENTIAL_NAME_PROBLEMS,
  CREDENTIAL_VALUE_PROBLEMS,
  VARIABLE_VALUE_PROBLEMS,
  PROGRAM_ALLOWANCE_LIMITS,
  PROGRAM_FILE_STATES,
} = require('../../shared/contracts/program-allowances');
const { createMessage } = require('../../shared/contracts/message');
const { isRecord } = require('../../shared/runtime/is-record');
const { createProgramAllowanceMatcher, INTERPRETER_NAME } = require('../../application/permissions/program-allowance-match');
const { parseSimpleCommand } = require('../../shared/runtime/simple-command');
const { PLATFORM_CAPABILITIES } = require('../../shared/contracts/platform-capabilities');
const { platformSupports } = require('../platforms');

/**
 * @typedef {import('../../shared/contracts/program-allowances').ProgramAllowance} ProgramAllowance
 * @typedef {import('../../shared/contracts/message').Message} Message
 */

/**
 * The interpreter a script without a first line `#!…` is meant for (#1418).
 *
 * @type {Readonly<Record<string, string>>}
 */
const SCRIPT_ENDINGS = Object.freeze({
  '.py': 'python3',
  '.sh': 'sh',
  '.bash': 'bash',
  '.zsh': 'zsh',
  '.js': 'node',
  '.mjs': 'node',
  '.cjs': 'node',
  '.rb': 'ruby',
  '.pl': 'perl',
});

/**
 * @param {Object} deps
 * @param {typeof import('fs/promises')} deps.fs
 * @param {typeof import('path')} deps.path
 * @param {typeof import('os')} deps.os
 * @param {string} [deps.platform]
 * @param {() => Promise<string>} [deps.readUserPath]  the PATH of the user's shell
 * @param {(workspaceRoot: string|null) => Promise<unknown[]>} [deps.readAllowances]
 *   the allowances that apply in a workspace: its own and the global ones,
 *   added up per program (#1119)
 * @param {string[]} [deps.protectedRoots]  Snotra's own storage, never writable
 * @param {string[]} [deps.sensitivePaths]  what the sandbox keeps unreadable (`~` allowed)
 * @param {() => string} [deps.randomId]  the id a new credential value is stored under (#1262)
 */
function createProgramAllowances({
  fs,
  path,
  os,
  platform = process.platform,
  readUserPath = async () => '',
  readAllowances = async () => [],
  protectedRoots = [],
  sensitivePaths = [],
  randomId = () => require('crypto').randomUUID(),
}) {
  const X_OK = fs?.constants?.X_OK ?? 1;
  const home = os.homedir();
  const crypto = require('crypto');

  /** @param {string} value */
  function expandHome(value) {
    if (value === '~') return home;
    return value.startsWith('~/') ? path.join(home, value.slice(2)) : value;
  }

  /** @param {string} target */
  async function realpathOrNull(target) {
    try {
      return await fs.realpath(target);
    } catch {
      return null;
    }
  }

  /**
   * Whether a redirection target is a file inside the open folder (#1379),
   * judged by real paths: a symlink in the folder that leads out of it leads
   * out of it, and one that leads nowhere yet would let the shell create its
   * target wherever it points — refused as well.
   *
   * @param {unknown} target
   * @param {string|null|undefined} cwd
   * @param {string|null|undefined} workspaceRoot
   */
  async function isFileInFolder(target, cwd, workspaceRoot) {
    if (typeof target !== 'string' || !target || target.includes('\0')) return false;
    if (typeof workspaceRoot !== 'string' || !workspaceRoot) return false;
    const root = await realpathOrNull(workspaceRoot);
    if (!root) return false;
    const absolute = path.resolve(cwd || root, target);
    let real = await realpathOrNull(absolute);
    if (!real) {
      const dangling = await fs.lstat(absolute).then(() => true, () => false);
      if (dangling) return false;
      const dir = await realpathOrNull(path.dirname(absolute));
      if (!dir) return false;
      real = path.join(dir, path.basename(absolute));
    }
    const rel = path.relative(root, real);
    return rel !== '' && rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
  }

  /** @param {string} target */
  async function isExecutableFile(target) {
    try {
      const stat = await fs.stat(target);
      if (!stat.isFile()) return false;
      await fs.access(target, X_OK);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * What a path is on this computer (#1579): an executable file, a file that
   * cannot be started on its own (a helper script runs through its
   * interpreter), or nothing — a folder, a dangling link and an unreadable
   * path all count as missing. Reading only.
   *
   * @param {string} target
   * @returns {Promise<'executable'|'file'|'missing'>}
   */
  async function fileState(target) {
    try {
      const stat = await fs.stat(target);
      if (!stat.isFile()) return PROGRAM_FILE_STATES.MISSING;
    } catch {
      // Not there, or not readable: either way nothing this allowance could start.
      return PROGRAM_FILE_STATES.MISSING;
    }
    return (await isExecutableFile(target)) ? PROGRAM_FILE_STATES.EXECUTABLE : PROGRAM_FILE_STATES.FILE;
  }

  /**
   * The file a command word starts, the way the shell would find it: a word
   * with a slash is a path (relative to `cwd`), a bare name is looked up in
   * the PATH — relative PATH entries included, so a `.` in it finds the
   * project's file first and the comparison fails, as it should.
   *
   * @param {unknown} word
   * @param {string|null|undefined} cwd
   * @returns {Promise<string|null>}
   */
  async function locate(word, cwd) {
    if (typeof word !== 'string' || !word || word.includes('\0')) return null;
    if (word.includes('/') || word === '~') {
      const expanded = expandHome(word);
      const absolute = path.isAbsolute(expanded) ? expanded : path.resolve(cwd || home, expanded);
      return (await isExecutableFile(absolute)) ? absolute : null;
    }
    const userPath = await readUserPath().catch(() => '');
    for (const entry of String(userPath || '').split(':')) {
      const dir = entry ? expandHome(entry) : '.';
      const candidate = path.resolve(cwd || home, dir, word);
      if (await isExecutableFile(candidate)) return candidate;
    }
    return null;
  }

  /**
   * The file an interpreter opens for its first argument (#1418): relative to
   * `cwd`, never through the PATH.
   *
   * @param {unknown} word
   * @param {string|null|undefined} cwd
   * @returns {Promise<string|null>}
   */
  async function resolveFile(word, cwd) {
    if (typeof word !== 'string' || !word || word.includes('\0') || word.startsWith('-')) return null;
    const expanded = expandHome(word);
    const absolute = path.isAbsolute(expanded) ? expanded : path.resolve(cwd || home, expanded);
    try {
      return (await fs.stat(absolute)).isFile() ? absolute : null;
    } catch {
      // No such file: the word names no script.
      return null;
    }
  }

  /**
   * The SHA-256 of a file's content, lower-case hex (#1418). Null for what is
   * not a regular file or larger than a script may be.
   *
   * @param {string} filePath
   * @returns {Promise<string|null>}
   */
  async function fingerprint(filePath) {
    try {
      const stat = await fs.stat(filePath);
      if (!stat.isFile() || stat.size > PROGRAM_ALLOWANCE_LIMITS.MAX_SCRIPT_BYTES) return null;
      const content = await fs.readFile(filePath);
      if (content.length > PROGRAM_ALLOWANCE_LIMITS.MAX_SCRIPT_BYTES) return null;
      return crypto.createHash('sha256').update(content).digest('hex');
    } catch {
      // Unreadable: no fingerprint, so no allowance applies.
      return null;
    }
  }

  /**
   * How a file would be run as a script (#1418): the interpreter its first
   * line names — through `env` as well — or, without one, the one its file
   * ending stands for. Null for a compiled program or a file no interpreter
   * is known for.
   *
   * @param {string} filePath
   * @returns {Promise<{ interpreterWord: string } | null>}
   */
  async function scriptInterpreter(filePath) {
    /** @type {Buffer} */
    let head;
    try {
      const handle = await fs.open(filePath, 'r');
      try {
        const buffer = Buffer.alloc(512);
        const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
        head = buffer.subarray(0, bytesRead);
      } finally {
        await handle.close();
      }
    } catch {
      // Unreadable: not a script Snotra could run anyway.
      return null;
    }
    if (head.length >= 2 && head[0] === 0x23 && head[1] === 0x21) {
      const line = head.toString('utf8', 2).split(/\r?\n/)[0].trim();
      const words = line.split(/\s+/).filter(Boolean);
      if (words.length === 0) return null;
      if (programName(words[0]) === 'env') {
        // `#!/usr/bin/env python3`, also with options in front (`-S`).
        const word = words.slice(1).find((entry) => !entry.startsWith('-') && !entry.includes('='));
        return word ? { interpreterWord: word } : null;
      }
      return { interpreterWord: words[0] };
    }
    if (head.includes(0)) return null;
    const ending = path.extname(filePath).toLowerCase();
    return Object.hasOwn(SCRIPT_ENDINGS, ending) ? { interpreterWord: SCRIPT_ENDINGS[ending] } : null;
  }

  /**
   * What the settings dialog typed as "program": a bare name, `~/…` or an
   * absolute path. A relative path has no folder to be relative to here.
   *
   * A file given by its path can be a helper script (#1418): one that cannot
   * be executed can only be that, one that can is a program unless the
   * dialog asks for it as a script (`asScript`) — a command-line tool written
   * in a script language keeps being allowed as the program it is.
   * `scriptCapable` tells the dialog whether to offer that choice.
   *
   * @param {unknown} text
   * @param {{ asScript?: boolean }} [options]
   * @returns {Promise<{ok: true, path: string, name: string, scriptCapable?: boolean,
   *   script?: {interpreter: string, sha256: string}}|{ok: false, error: Message}>}
   */
  async function resolveProgram(text, { asScript = false } = {}) {
    const value = typeof text === 'string' ? text.trim() : '';
    if (!value) return { ok: false, error: createMessage('permissions.allowance.error.noProgram') };
    if (value.length > PROGRAM_ALLOWANCE_LIMITS.MAX_PATH_CHARS) {
      return { ok: false, error: createMessage('permissions.allowance.error.programNotFound', { program: value.slice(0, 80) }) };
    }
    if (value.includes('/') && !value.startsWith('/') && !value.startsWith('~/')) {
      return { ok: false, error: createMessage('permissions.allowance.error.relativeProgram') };
    }
    const byPath = value.includes('/') || value === '~';
    const file = byPath ? await resolveFile(value, home) : null;
    const interpreter = file ? await scriptInterpreter(file) : null;
    const found = await locate(value, home);
    if (file && interpreter && (asScript || !found)) return resolveScript(file, interpreter.interpreterWord);
    const normalized = found ? normalizeAllowancePath(found) : null;
    if (!normalized) {
      return { ok: false, error: createMessage('permissions.allowance.error.programNotFound', { program: value }) };
    }
    return { ok: true, path: normalized, name: programName(normalized), ...(interpreter ? { scriptCapable: true } : {}) };
  }

  /**
   * A helper script with its interpreter and fingerprint (#1418).
   *
   * @param {string} file
   * @param {string} interpreterWord
   * @returns {Promise<{ok: true, path: string, name: string, scriptCapable: true,
   *   script: {interpreter: string, sha256: string}}|{ok: false, error: Message}>}
   */
  async function resolveScript(file, interpreterWord) {
    const scriptPath = normalizeAllowancePath(file);
    if (!scriptPath) return { ok: false, error: createMessage('permissions.allowance.error.programNotFound', { program: file }) };
    const located = await locate(interpreterWord, home);
    const interpreter = located ? normalizeAllowancePath(located) : null;
    if (!interpreter) {
      return { ok: false, error: createMessage('permissions.allowance.error.scriptInterpreter', { program: programName(scriptPath), interpreter: interpreterWord.slice(0, 80) }) };
    }
    const sha256 = await fingerprint(scriptPath);
    if (!sha256) {
      return { ok: false, error: createMessage('permissions.allowance.error.scriptUnreadable', { program: programName(scriptPath), maxKiB: PROGRAM_ALLOWANCE_LIMITS.MAX_SCRIPT_BYTES / 1024 }) };
    }
    return { ok: true, path: scriptPath, name: programName(scriptPath), scriptCapable: true, script: { interpreter, sha256 } };
  }

  /**
   * @param {string} root
   * @param {string} candidate
   */
  function contains(root, candidate) {
    const rel = path.relative(root, candidate);
    return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
  }

  /**
   * A folder the user wants the program to write in. Refused: anything that
   * does not exist, the file system root, the home folder and what lies above
   * it, Snotra's own storage, and every place the sandbox keeps unreadable —
   * or a folder around one of those.
   *
   * @param {unknown} raw
   * @returns {Promise<{ok: true, path: string}|{ok: false, error: Message}>}
   */
  async function validateWritePath(raw) {
    const text = typeof raw === 'string' ? raw.trim() : '';
    const absolute = normalizeAllowancePath(expandHome(text));
    if (!absolute) return { ok: false, error: createMessage('permissions.allowance.error.folderInvalid', { folder: text.slice(0, 200) }) };
    /** @type {import('fs').Stats|null} */
    let stat;
    try {
      stat = await fs.stat(absolute);
    } catch {
      stat = null;
    }
    if (!stat || !stat.isDirectory()) {
      return { ok: false, error: createMessage('permissions.allowance.error.folderMissing', { folder: absolute }) };
    }
    const real = (await realpathOrNull(absolute)) || absolute;
    const realHome = (await realpathOrNull(home)) || home;
    for (const candidate of new Set([absolute, real])) {
      if (candidate === '/' || contains(candidate, realHome) || contains(candidate, home)) {
        return { ok: false, error: createMessage('permissions.allowance.error.folderTooBroad', { folder: absolute }) };
      }
    }
    const guarded = [...protectedRoots, ...sensitivePaths]
      .filter((entry) => typeof entry === 'string' && entry)
      .map((entry) => path.resolve(expandHome(entry)));
    for (const root of guarded) {
      const realRoot = (await realpathOrNull(root)) || root;
      for (const candidate of new Set([absolute, real])) {
        for (const guard of new Set([root, realRoot])) {
          if (contains(guard, candidate) || contains(candidate, guard)) {
            return { ok: false, error: createMessage('permissions.allowance.error.folderProtected', { folder: absolute }) };
          }
        }
      }
    }
    return { ok: true, path: absolute };
  }

  /**
   * A folder or a file the user wants the program to read (#1538). The lines
   * are deliberately not those of `validateWritePath`: opening a place the
   * sandbox otherwise keeps shut is the point of a read folder — `git` and
   * the keychain, a CLI's own configuration — so `sensitivePaths` are
   * allowed here. What stays refused is what no program may be handed: a
   * path that does not exist, the file system root, the home folder and what
   * lies above it, and Snotra's own storage, where the providers' keys are.
   *
   * A single file is accepted as well as a folder: a certificate bundle or
   * one configuration file is often all a program needs, and naming it
   * exactly is narrower than naming the folder around it.
   *
   * @param {unknown} raw
   * @returns {Promise<{ok: true, path: string}|{ok: false, error: Message}>}
   */
  async function validateReadPath(raw) {
    const text = typeof raw === 'string' ? raw.trim() : '';
    const absolute = normalizeAllowancePath(expandHome(text));
    if (!absolute) return { ok: false, error: createMessage('permissions.allowance.error.readInvalid', { folder: text.slice(0, 200) }) };
    /** @type {import('fs').Stats|null} */
    let stat;
    try {
      stat = await fs.stat(absolute);
    } catch {
      // A probe: whatever keeps the path from being read here — it is gone,
      // or the app may not look — the answer is the same, and the refusal
      // below says it in the user's words.
      stat = null;
    }
    if (!stat) return { ok: false, error: createMessage('permissions.allowance.error.readMissing', { folder: absolute }) };
    const real = (await realpathOrNull(absolute)) || absolute;
    const realHome = (await realpathOrNull(home)) || home;
    for (const candidate of new Set([absolute, real])) {
      if (candidate === '/' || contains(candidate, realHome) || contains(candidate, home)) {
        return { ok: false, error: createMessage('permissions.allowance.error.readTooBroad', { folder: absolute }) };
      }
    }
    const own = protectedRoots
      .filter((entry) => typeof entry === 'string' && entry)
      .map((entry) => path.resolve(expandHome(entry)));
    for (const root of own) {
      const realRoot = (await realpathOrNull(root)) || root;
      for (const candidate of new Set([absolute, real])) {
        for (const guard of new Set([root, realRoot])) {
          if (contains(guard, candidate) || contains(candidate, guard)) {
            return { ok: false, error: createMessage('permissions.allowance.error.readProtected', { folder: absolute }) };
          }
        }
      }
    }
    return { ok: true, path: absolute };
  }

  /**
   * The credentials the dialog sends (#1262): each a variable name and
   * either a new value or the id of the value the edited entry already has —
   * the store checks that the id is really that entry's. A new value gets a
   * new id, so a plan approved for the old one no longer runs.
   *
   * @param {unknown} list
   * @returns {{ok: true, credentials: Array<{name: string, id: string}>, secrets: Record<string, string>}
   *   | {ok: false, error: Message}}
   */
  function prepareCredentials(list) {
    const rows = Array.isArray(list) ? list : [];
    if (rows.length > PROGRAM_ALLOWANCE_LIMITS.MAX_CREDENTIALS) {
      return { ok: false, error: createMessage('permissions.allowance.error.tooManyCredentials', { max: PROGRAM_ALLOWANCE_LIMITS.MAX_CREDENTIALS }) };
    }
    /** @type {Array<{name: string, id: string}>} */
    const credentials = [];
    /** @type {Record<string, string>} */
    const secrets = {};
    for (const raw of rows) {
      const row = isRecord(raw) ? raw : {};
      const name = typeof row.name === 'string' ? row.name.trim() : '';
      const nameProblem = credentialNameProblem(name);
      if (nameProblem === CREDENTIAL_NAME_PROBLEMS.EMPTY) {
        return { ok: false, error: createMessage('permissions.allowance.error.credentialNameEmpty') };
      }
      if (nameProblem === CREDENTIAL_NAME_PROBLEMS.RESERVED) {
        return { ok: false, error: createMessage('permissions.allowance.error.credentialNameReserved', { name }) };
      }
      if (nameProblem) {
        return { ok: false, error: createMessage('permissions.allowance.error.credentialNameInvalid', { name: name.slice(0, 80) }) };
      }
      if (credentials.some((other) => other.name === name)) {
        return { ok: false, error: createMessage('permissions.allowance.error.credentialNameTwice', { name }) };
      }
      const value = typeof row.value === 'string' ? row.value.trim() : '';
      if (value) {
        const valueProblem = credentialValueProblem(value);
        if (valueProblem) {
          const key = valueProblem === CREDENTIAL_VALUE_PROBLEMS.SHORT
            ? 'permissions.allowance.error.credentialValueShort'
            : valueProblem === CREDENTIAL_VALUE_PROBLEMS.LONG
              ? 'permissions.allowance.error.credentialValueLong'
              : 'permissions.allowance.error.credentialValueInvalid';
          return {
            ok: false,
            error: createMessage(key, {
              name,
              min: PROGRAM_ALLOWANCE_LIMITS.MIN_SECRET_CHARS,
              max: PROGRAM_ALLOWANCE_LIMITS.MAX_SECRET_CHARS,
            }),
          };
        }
        const id = randomId();
        secrets[id] = value;
        credentials.push({ name, id });
      } else if (typeof row.id === 'string' && row.id) {
        credentials.push({ name, id: row.id });
      } else {
        return { ok: false, error: createMessage('permissions.allowance.error.credentialValueEmpty', { name }) };
      }
    }
    return { ok: true, credentials, secrets };
  }

  /**
   * The plain variables the dialog sends (#1554): a name and a value, both
   * checked here the way the dialog checks them, so a refusal names the row
   * rather than failing the whole save with "invalid".
   *
   * @param {unknown} list
   * @returns {{ok: true, variables: Array<{name: string, value: string}>} | {ok: false, error: Message}}
   */
  function prepareVariables(list) {
    const rows = Array.isArray(list) ? list : [];
    if (rows.length > PROGRAM_ALLOWANCE_LIMITS.MAX_VARIABLES) {
      return { ok: false, error: createMessage('permissions.allowance.error.tooManyVariables', { max: PROGRAM_ALLOWANCE_LIMITS.MAX_VARIABLES }) };
    }
    /** @type {Array<{name: string, value: string}>} */
    const variables = [];
    for (const raw of rows) {
      const row = isRecord(raw) ? raw : {};
      const name = typeof row.name === 'string' ? row.name.trim() : '';
      const nameProblem = variableNameProblem(name);
      if (nameProblem === CREDENTIAL_NAME_PROBLEMS.EMPTY) {
        return { ok: false, error: createMessage('permissions.allowance.error.variableNameEmpty') };
      }
      if (nameProblem === CREDENTIAL_NAME_PROBLEMS.RESERVED) {
        return { ok: false, error: createMessage('permissions.allowance.error.variableNameReserved', { name }) };
      }
      if (nameProblem) {
        return { ok: false, error: createMessage('permissions.allowance.error.credentialNameInvalid', { name: name.slice(0, 80) }) };
      }
      if (variables.some((other) => other.name === name)) {
        return { ok: false, error: createMessage('permissions.allowance.error.credentialNameTwice', { name }) };
      }
      const value = typeof row.value === 'string' ? row.value.trim() : '';
      const valueProblem = variableValueProblem(value);
      if (valueProblem === VARIABLE_VALUE_PROBLEMS.EMPTY) {
        return { ok: false, error: createMessage('permissions.allowance.error.variableValueEmpty', { name }) };
      }
      if (valueProblem === VARIABLE_VALUE_PROBLEMS.LONG) {
        return {
          ok: false,
          error: createMessage('permissions.allowance.error.variableValueLong', { name, max: PROGRAM_ALLOWANCE_LIMITS.MAX_VARIABLE_VALUE_CHARS }),
        };
      }
      if (valueProblem) return { ok: false, error: createMessage('permissions.allowance.error.variableValueInvalid', { name }) };
      variables.push({ name, value });
    }
    return { ok: true, variables };
  }

  /**
   * The entry the settings dialog wants to store, checked the way main sees
   * the machine: program resolved, every domain a host name, every folder
   * allowed, every credential named and filled (#1262). trustd only exists
   * on macOS. `secrets` carries the new credential values for the store.
   *
   * @param {unknown} raw
   * @returns {Promise<{ok: true, entry: ProgramAllowance, secrets: Record<string, string>}|{ok: false, error: Message}>}
   */
  async function prepareEntry(raw) {
    /** @type {Record<string, unknown>} */
    const data = isRecord(raw) ? raw : {};
    const program = await resolveProgram(data.program, { asScript: data.script === true });
    if (!program.ok) return program;
    const domainText = Array.isArray(data.domains) ? data.domains.filter((d) => typeof d === 'string').join('\n') : '';
    const parsed = parseDomainInput(domainText);
    if (parsed.invalid.length > 0) {
      return { ok: false, error: createMessage('permissions.allowance.error.invalidDomains', { domains: parsed.invalid.slice(0, 5).join(', ') }) };
    }
    if (parsed.tooMany) {
      return { ok: false, error: createMessage('permissions.allowance.error.tooManyDomains', { max: PROGRAM_ALLOWANCE_LIMITS.MAX_DOMAINS }) };
    }
    const folders = Array.isArray(data.writePaths) ? data.writePaths : [];
    if (folders.length > PROGRAM_ALLOWANCE_LIMITS.MAX_WRITE_PATHS) {
      return { ok: false, error: createMessage('permissions.allowance.error.tooManyFolders', { max: PROGRAM_ALLOWANCE_LIMITS.MAX_WRITE_PATHS }) };
    }
    /** @type {string[]} */
    const writePaths = [];
    for (const folder of folders) {
      const checked = await validateWritePath(folder);
      if (!checked.ok) return checked;
      writePaths.push(checked.path);
    }
    const reads = Array.isArray(data.readPaths) ? data.readPaths : [];
    if (reads.length > PROGRAM_ALLOWANCE_LIMITS.MAX_READ_PATHS) {
      return { ok: false, error: createMessage('permissions.allowance.error.tooManyReadFolders', { max: PROGRAM_ALLOWANCE_LIMITS.MAX_READ_PATHS }) };
    }
    /** @type {string[]} */
    const readPaths = [];
    for (const folder of reads) {
      const checked = await validateReadPath(folder);
      if (!checked.ok) return checked;
      readPaths.push(checked.path);
    }
    const credentials = prepareCredentials(data.credentials);
    if (!credentials.ok) return credentials;
    const variables = prepareVariables(data.variables);
    if (!variables.ok) return variables;
    const entry = normalizeProgramAllowance({
      path: program.path,
      domains: parsed.domains,
      writePaths,
      readPaths,
      trustd: platform === 'darwin' && data.trustd === true,
      credentials: credentials.credentials,
      variables: variables.variables,
      ...(program.script ? { script: program.script } : {}),
    });
    if (!entry) return { ok: false, error: createMessage('permissions.allowance.error.programNotFound', { program: program.path }) };
    // An id the contract does not take would drop a credential quietly.
    if (entry.credentials.length !== credentials.credentials.length) {
      return { ok: false, error: createMessage('permissions.allowance.error.invalid') };
    }
    // The same for a variable the contract refuses (#1554).
    if (entry.variables.length !== variables.variables.length) {
      return { ok: false, error: createMessage('permissions.allowance.error.invalid') };
    }
    if (!grantsSomething(entry)) {
      return { ok: false, error: createMessage('permissions.allowance.error.empty') };
    }
    return { ok: true, entry, secrets: credentials.secrets };
  }

  const { match } = createProgramAllowanceMatcher({
    readAllowances,
    locate,
    realPath: realpathOrNull,
    isFileInFolder,
    resolveFile,
    fingerprint,
    // An allowance widens the sandbox; without one there is nothing to widen.
    sandboxSupported: platformSupports(platform, PLATFORM_CAPABILITIES.EXECUTION_SANDBOX),
    trustdApplies: platform === 'darwin',
  });

  /**
   * The helper scripts with an allowance in a workspace (#1418), for the
   * sandbox to keep unwritable in every run there. Unreadable allowances name
   * none: they grant nothing either.
   *
   * @param {string|null|undefined} workspaceRoot
   * @returns {Promise<string[]>}
   */
  async function scriptPaths(workspaceRoot) {
    const entries = await readAllowances(workspaceRoot || null);
    return (Array.isArray(entries) ? entries : [])
      .map(normalizeProgramAllowance)
      .filter((entry) => entry?.script)
      .map((entry) => /** @type {ProgramAllowance} */ (entry).path);
  }

  /**
   * Programs that run whatever they are handed (#1471): an allowance for one
   * of them would give every command it starts the same room, so a card
   * never offers it. An interpreter is allowed only with a script file.
   */
  const LAUNCHERS = new Set(['env', 'sudo', 'doas', 'xargs', 'nohup', 'time', 'nice', 'command', 'exec', 'builtin',
    'eval', 'timeout', 'caffeinate', 'arch', 'open', 'osascript', 'npx', 'pnpx', 'bunx', 'uvx', 'pipx', 'watch', 'parallel',
    'script', 'su', 'ssh', 'screen', 'tmux', 'find']);

  /**
   * The program a shell command line could get an allowance for (#1471),
   * from the sandbox card after a run that needed more room — or null when
   * none would apply: the line is more than one program, it writes its output
   * outside the open folder, it starts a launcher or an interpreter without a
   * script, or the program cannot be found. The same conditions the matcher
   * holds the allowance to later, so what the card stores is what the next
   * run gets.
   *
   * @param {{ command?: unknown, cwd?: string|null, workspaceRoot?: string|null }} [params]
   * @returns {Promise<{ path: string, name: string, script?: { interpreter: string, sha256: string } } | null>}
   */
  async function candidateFor({ command, cwd, workspaceRoot = null } = {}) {
    if (!platformSupports(platform, PLATFORM_CAPABILITIES.EXECUTION_SANDBOX)) return null;
    if (typeof command !== 'string' || !command.trim()) return null;
    const parsed = parseSimpleCommand(command, { redirections: true });
    if (!parsed.ok || parsed.words.length === 0) return null;
    for (const redirection of parsed.redirections || []) {
      if (!('target' in redirection) || redirection.target === '/dev/null') continue;
      if (!(await isFileInFolder(redirection.target, cwd, workspaceRoot))) return null;
    }
    const [first, second] = parsed.words;
    const name = programName(first.value);
    if (!name || LAUNCHERS.has(name)) return null;
    const located = await locate(first.value, cwd);
    if (!located) return null;
    // An interpreter with a script as its first argument: the script, by its content (#1418).
    if (INTERPRETER_NAME.test(name)) {
      const file = second ? await resolveFile(second.value, cwd) : null;
      if (!file) return null;
      return scriptCandidate(file, located);
    }
    // A script run by its own path (`./lauf.py`): the script as well, read by its first line.
    if (first.value.includes('/')) {
      const interpreter = await scriptInterpreter(located);
      if (interpreter) {
        const interpreterPath = await locate(interpreter.interpreterWord, home);
        return interpreterPath ? scriptCandidate(located, interpreterPath) : null;
      }
    }
    const programPath = normalizeAllowancePath(located);
    return programPath ? { path: programPath, name: programName(programPath) } : null;
  }

  /**
   * @param {string} file
   * @param {string} interpreterPath
   */
  async function scriptCandidate(file, interpreterPath) {
    const scriptPath = normalizeAllowancePath(file);
    const interpreter = normalizeAllowancePath(interpreterPath);
    const sha256 = scriptPath ? await fingerprint(scriptPath) : null;
    if (!scriptPath || !interpreter || !sha256) return null;
    return { path: scriptPath, name: programName(scriptPath), script: { interpreter, sha256 } };
  }

  return { resolveProgram, validateWritePath, validateReadPath, prepareEntry, match, locate, fingerprint, scriptPaths, candidateFor, fileState };
}

module.exports = { createProgramAllowances };
