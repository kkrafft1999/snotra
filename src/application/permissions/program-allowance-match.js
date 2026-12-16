'use strict';

/**
 * Whether a program allowance covers a command (#408, #1172): the rule a
 * second front end needs as it is. A command earns an allowance only when it
 * is one simple command whose program resolves to the same real file the
 * allowance names; the line that then runs starts with that file's absolute
 * path. Finding a program on the user's PATH and reading real paths is the
 * host's (`src/main/services/program-allowances-service.js`), handed in.
 *
 * The line may end in redirections of the program's output (#1379), so a
 * large output can go straight into a file instead of through the
 * conversation. Every file target must lie inside the open folder, where any
 * sandboxed command may write anyway, or be `/dev/null`; a target outside it
 * — an allowance's own write folders among them — keeps the allowance off.
 * So does a file target when the allowance hands over credentials: the
 * output is masked on its way to the model, a file would keep the secret.
 *
 * An allowance can also name a helper script (#1418), such as a skill's
 * `lauf.py` that starts several allowed programs. It applies to a line that
 * runs the script itself or the script's confirmed interpreter with the script
 * as its first argument (`python3 lauf.py --day today`), and only while the
 * file still has the fingerprint the user confirmed. The line that runs
 * starts with the interpreter's and the script's absolute paths, so neither
 * the shebang nor the PATH picks the program that reads it.
 */

const {
  PROGRAM_ALLOWANCE_SKIP_REASONS,
  programName,
  normalizeProgramAllowance,
} = require('../../shared/contracts/program-allowances');
const { parseSimpleCommand } = require('../../shared/runtime/simple-command');
const { quoteArgv } = require('../../shared/runtime/quote-argv');

/** @typedef {import('../../shared/contracts/program-allowances').ProgramAllowance} ProgramAllowance */
/** @typedef {import('../../shared/runtime/simple-command').Redirection} Redirection */

/** Discards what is written to it; no file of the open folder needed. */
const DEV_NULL = '/dev/null';

/**
 * Programs that read a script named as their first argument. A line that
 * starts one of them on an allowed script through another interpreter than
 * the confirmed one hears why the allowance stays off; any other program
 * that merely names the script (`cat lauf.py`) concerns no allowance.
 */
const INTERPRETER_NAME = /^(python|pypy|node|deno|bun|ruby|perl|php|bash|sh|zsh|dash|ksh|fish|osascript|pwsh|lua|Rscript)/;

/**
 * @param {Object} deps
 * @param {(workspaceRoot: string|null) => Promise<unknown[]>} deps.readAllowances
 *   the allowances that apply in a workspace: its own and the global ones (#1119)
 * @param {(word: string, cwd: string|null|undefined) => Promise<string|null>} deps.locate
 *   the executable a command's first word names, through the user's PATH
 * @param {(target: string) => Promise<string|null>} deps.realPath  null when it does not resolve
 * @param {(target: string, cwd: string|null|undefined, workspaceRoot: string|null|undefined) => Promise<boolean>} [deps.isFileInFolder]
 *   whether a redirection target is a file inside the open folder, by its real
 *   path (#1379); without it no file target is accepted
 * @param {(word: string, cwd: string|null|undefined) => Promise<string|null>} [deps.resolveFile]
 *   the file a script argument names, relative to `cwd` and without the PATH,
 *   as the interpreter would open it (#1418); null when there is none
 * @param {(filePath: string) => Promise<string|null>} [deps.fingerprint]
 *   the SHA-256 of a file's content, null when it cannot be read (#1418)
 * @param {boolean} deps.sandboxSupported  whether this platform isolates commands at all
 * @param {boolean} deps.trustdApplies  whether an allowance can open trustd (macOS)
 */
function createProgramAllowanceMatcher({
  readAllowances, locate, realPath, isFileInFolder = async () => false,
  resolveFile = async () => null, fingerprint = async () => null, sandboxSupported, trustdApplies,
}) {
  /**
   * Program names an unreadable line mentions, for saying why nothing applies.
   *
   * @param {string} command
   * @param {ProgramAllowance[]} allowances
   */
  function mentionedPrograms(command, allowances) {
    /** @type {Set<string>} */
    const names = new Set();
    for (const token of String(command).split(/[\s;&|<>()`$"'=\\]+/)) {
      const name = programName(token);
      if (name) names.add(name);
    }
    return allowances.map((entry) => programName(entry.path)).filter((name) => names.has(name));
  }

  /**
   * Why the line's redirections keep an allowance off, or null (#1379).
   *
   * @param {Redirection[]} redirections
   * @param {ProgramAllowance} entry
   * @param {string|null|undefined} cwd
   * @param {string|null} workspaceRoot
   */
  async function refusedRedirection(redirections, entry, cwd, workspaceRoot) {
    /** @type {string[]} */
    const files = [];
    for (const redirection of redirections) {
      if ('target' in redirection && redirection.target !== DEV_NULL) files.push(redirection.target);
    }
    if (files.length === 0) return null;
    if (entry.credentials.length > 0) return PROGRAM_ALLOWANCE_SKIP_REASONS.REDIRECT_SECRETS;
    for (const target of files) {
      if (!workspaceRoot || !(await isFileInFolder(target, cwd, workspaceRoot))) {
        return PROGRAM_ALLOWANCE_SKIP_REASONS.REDIRECT_OUTSIDE;
      }
    }
    return null;
  }

  /**
   * What a matching entry hands to the run: names and ids of its credentials
   * only (#1262) — the values stay in main's store and are read for the run,
   * if the plan still names these ids then.
   *
   * @param {ProgramAllowance} entry
   * @param {string} name
   */
  function grantOf(entry, name) {
    return {
      path: entry.path,
      program: name,
      domains: entry.domains,
      writePaths: entry.writePaths,
      // What the program may read outside the open folder (#1538).
      readPaths: entry.readPaths || [],
      trustd: trustdApplies && entry.trustd,
      credentials: entry.credentials.map(({ name: variable, id }) => ({ name: variable, id })),
      // Plain variables (#1554): name and value, both in plain sight.
      variables: (entry.variables || []).map(({ name: variable, value }) => ({ name: variable, value })),
      ...(entry.script ? { script: { interpreter: entry.script.interpreter, sha256: entry.script.sha256 } } : {}),
    };
  }

  /**
   * The allowance of a helper script the line runs (#1418), why it stays
   * off, or null when the line runs no allowed script.
   *
   * @param {{ words: Array<{ value: string, start: number, end: number }>, redirections?: Redirection[] }} parsed
   * @param {ProgramAllowance[]} scripts
   * @param {string} command
   * @param {string|null|undefined} cwd
   * @param {string|null} workspaceRoot
   */
  async function matchScript(parsed, scripts, command, cwd, workspaceRoot) {
    const [first, second] = parsed.words;
    /** @type {{ entry: ProgramAllowance, word: { value: string, start: number, end: number }, viaInterpreter: boolean } | null} */
    let found = null;
    // The script itself as the program: `./lauf.py`.
    const firstName = programName(first.value);
    const direct = scripts.filter((entry) => programName(entry.path) === firstName);
    if (direct.length > 0) {
      const located = await locate(first.value, cwd);
      const real = located ? await realPath(located) : null;
      for (const entry of direct) {
        if (real && real === (await realPath(entry.path))) {
          found = { entry, word: first, viaInterpreter: false };
          break;
        }
      }
    }
    // An interpreter with the script as its first argument: `python3 lauf.py`.
    if (!found && second) {
      const scriptName = programName(second.value);
      const named = scripts.filter((entry) => programName(entry.path) === scriptName);
      if (named.length > 0) {
        const file = await resolveFile(second.value, cwd);
        const real = file ? await realPath(file) : null;
        for (const entry of named) {
          if (real && real === (await realPath(entry.path))) {
            found = { entry, word: second, viaInterpreter: true };
            break;
          }
        }
      }
    }
    if (!found) return null;
    const { entry, word, viaInterpreter } = found;
    const script = /** @type {NonNullable<ProgramAllowance['script']>} */ (entry.script);
    const name = programName(entry.path);
    if (viaInterpreter) {
      const located = await locate(first.value, cwd);
      const real = located ? await realPath(located) : null;
      if (!real || real !== (await realPath(script.interpreter))) {
        // Only a program that would read the script hears about it.
        if (!INTERPRETER_NAME.test(firstName)) return null;
        return { skipped: { program: name, reason: PROGRAM_ALLOWANCE_SKIP_REASONS.OTHER_INTERPRETER } };
      }
    }
    const current = await fingerprint(entry.path).catch(() => /* an unreadable script matches no fingerprint */ null);
    if (!current || current !== script.sha256) {
      return { skipped: { program: name, reason: PROGRAM_ALLOWANCE_SKIP_REASONS.SCRIPT_CHANGED } };
    }
    const refused = await refusedRedirection(parsed.redirections || [], entry, cwd, workspaceRoot);
    if (refused) return { skipped: { program: name, reason: refused } };
    return {
      allowance: grantOf(entry, name),
      command: `${quoteArgv([script.interpreter, entry.path])}${command.slice(word.end)}`,
      entry,
    };
  }

  /**
   * The allowance a shell_execute call gets, or why the one naming its
   * program does not apply, or null when no allowance is concerned.
   *
   * @param {{ command?: unknown, cwd?: string|null, workspaceRoot?: string|null }} [params]
   * @returns {Promise<null
   *   | {allowance: {path: string, program: string, domains: string[], writePaths: string[], readPaths: string[], trustd: boolean,
   *      credentials: Array<{name: string, id: string}>, variables: Array<{name: string, value: string}>,
   *      script?: {interpreter: string, sha256: string}},
   *      command: string, entry: ProgramAllowance}
   *   | {skipped: {program: string, reason: string}}>}
   */
  async function match({ command, cwd, workspaceRoot = null } = {}) {
    if (!sandboxSupported) return null;
    const allowances = (await readAllowances(workspaceRoot || null).catch(() => /* unreadable allowances grant nothing */ []))
      .map(normalizeProgramAllowance)
      .filter((entry) => entry !== null);
    if (allowances.length === 0 || typeof command !== 'string') return null;

    const parsed = parseSimpleCommand(command, { redirections: true });
    if (!parsed.ok) {
      if (parsed.reason === 'empty') return null;
      const [program] = mentionedPrograms(command, allowances);
      if (!program) return null;
      const reason = parsed.reason === 'expansion'
        ? PROGRAM_ALLOWANCE_SKIP_REASONS.EXPANSION
        : PROGRAM_ALLOWANCE_SKIP_REASONS.COMPOUND;
      return { skipped: { program, reason } };
    }

    const scripts = allowances.filter((entry) => entry.script);
    if (scripts.length > 0) {
      const script = await matchScript(parsed, scripts, command, cwd, workspaceRoot);
      if (script) return script;
    }

    const [first] = parsed.words;
    const name = programName(first.value);
    const candidates = allowances.filter((entry) => !entry.script && programName(entry.path) === name);
    if (candidates.length === 0) return null;
    const located = await locate(first.value, cwd);
    const real = located ? await realPath(located) : null;
    for (const entry of candidates) {
      if (!real || real !== (await realPath(entry.path))) continue;
      const refused = await refusedRedirection(parsed.redirections || [], entry, cwd, workspaceRoot);
      if (refused) return { skipped: { program: name, reason: refused } };
      return {
        allowance: grantOf(entry, name),
        command: `${quoteArgv([entry.path])}${command.slice(first.end)}`,
        // The stored entry as it was matched, so a later change is noticed.
        entry,
      };
    }
    return { skipped: { program: name, reason: PROGRAM_ALLOWANCE_SKIP_REASONS.OTHER_FILE } };
  }

  return { match };
}

module.exports = { createProgramAllowanceMatcher, INTERPRETER_NAME };
