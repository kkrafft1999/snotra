'use strict';

/**
 * Finding and starting the user's own `claude` binary (#428). Snotra never
 * reads the CLI's credentials: `claude auth status` says whether it is signed
 * in, and the login stays the CLI's business.
 */

const nodeFs = require('node:fs');
const nodePath = require('node:path');
const nodeOs = require('node:os');
const childProcess = require('node:child_process');
const { resolveHomeDir } = require('../services/home-dir');
const { windowsLaunch, findWindowsCommand } = require('../services/windows-command');

/** For tests and unusual installs: the binary to use instead of searching. */
const CLI_PATH_ENV = 'SNOTRA_CLAUDE_CLI';
const PROBE_TIMEOUT_MS = 15_000;

/**
 * @typedef {Object} CliProbe
 * @property {boolean} found
 * @property {string} path
 * @property {string} version
 * @property {boolean} loggedIn
 * @property {string} [detail]  what went wrong, in the CLI's words
 *
 * @typedef {Object} CliHost
 * @property {typeof childProcess.spawn} [spawn]
 * @property {NodeJS.Platform} [platform]
 * @property {NodeJS.ProcessEnv} [env]
 * @property {() => Promise<string>} [readShellPath]  the PATH of the user's login shell
 */

/** @param {string} file */
function isExecutable(file) {
  try {
    const stat = nodeFs.statSync(file);
    if (!stat.isFile()) return false;
    if (process.platform !== 'win32') nodeFs.accessSync(file, nodeFs.constants.X_OK);
    return true;
  } catch {
    // No such file, or not executable: not the binary we look for.
    return false;
  }
}

/** @param {CliHost} [host] */
function createClaudeCodeCli(host = {}) {
  const spawn = host.spawn || childProcess.spawn;
  const platform = host.platform || process.platform;
  const env = host.env || process.env;

  /** @returns {Promise<string>} */
  async function searchPath() {
    let shellPath = '';
    try {
      shellPath = host.readShellPath ? await host.readShellPath() : '';
    } catch {
      // Without the login shell the app's own PATH is the best there is.
      shellPath = '';
    }
    return shellPath || env.PATH || env.Path || '';
  }

  /**
   * The binary, or '' when there is none. Searched again on every call: an
   * install that happens while Snotra runs is found on the next try.
   *
   * @returns {Promise<string>}
   */
  async function locate() {
    const override = env[CLI_PATH_ENV];
    if (override) return isExecutable(override) ? override : '';
    const home = resolveHomeDir({ env });
    const pathValue = await searchPath();
    if (platform === 'win32') {
      const found = findWindowsCommand('claude', { env: { ...env, PATH: pathValue }, isFile: isExecutable });
      if (found) return found;
      const native = nodePath.join(home, '.local', 'bin', 'claude.exe');
      return isExecutable(native) ? native : '';
    }
    const dirs = [
      ...pathValue.split(':').filter(Boolean),
      // Where the installers put it, for an app started without a login shell.
      nodePath.join(home, '.local', 'bin'),
      nodePath.join(home, '.claude', 'local'),
      '/opt/homebrew/bin',
      '/usr/local/bin',
    ];
    for (const dir of dirs) {
      const candidate = nodePath.join(dir.startsWith('~') ? nodePath.join(home, dir.slice(1)) : dir, 'claude');
      if (isExecutable(candidate)) return candidate;
    }
    return '';
  }

  /**
   * The child's environment: the login shell's PATH (the CLI may start other
   * programs of the user's), and a tool-call timeout long enough for an
   * approval that waits for the user.
   *
   * @param {Record<string, string>} [extra]
   * @returns {Promise<NodeJS.ProcessEnv>}
   */
  async function childEnv(extra = {}) {
    const pathValue = await searchPath();
    return { ...env, ...(pathValue ? { PATH: pathValue } : {}), ...extra };
  }

  /**
   * Starts the binary. On Windows a `.cmd` shim goes through `cmd.exe`.
   *
   * @param {{ path: string, args: string[], cwd: string, env: NodeJS.ProcessEnv }} input
   */
  function launch({ path, args, cwd, env: childEnvironment }) {
    if (platform === 'win32') {
      const plan = windowsLaunch({
        command: path,
        args,
        env: /** @type {Record<string, string|undefined>} */ (childEnvironment),
        cwd,
        isFile: isExecutable,
      });
      return spawn(plan.command, plan.args, {
        ...plan.options,
        cwd,
        env: childEnvironment,
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      });
    }
    // Its own process group, so a stop ends everything it started.
    return spawn(path, args, { cwd, env: childEnvironment, stdio: ['pipe', 'pipe', 'pipe'], detached: true });
  }

  /**
   * Ends the process and everything it started.
   *
   * @param {import('node:child_process').ChildProcess} child
   */
  function killTree(child) {
    if (child.exitCode !== null || child.signalCode !== null) return;
    try {
      if (platform === 'win32') {
        spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
      } else {
        if (child.pid === undefined) throw new Error('The process has no pid.');
        process.kill(-child.pid, 'SIGTERM');
      }
    } catch {
      try { child.kill('SIGTERM'); } catch { /* already gone */ }
    }
  }

  /**
   * Runs the binary once and collects its output.
   *
   * @param {string} path
   * @param {string[]} args
   * @returns {Promise<{ code: number|null, stdout: string, stderr: string }>}
   */
  async function run(path, args) {
    const childEnvironment = await childEnv();
    return new Promise((resolve) => {
      let stdout = '';
      let stderr = '';
      let settled = false;
      /** @type {import('node:child_process').ChildProcess} */
      let child;
      try {
        child = launch({ path, args, cwd: nodeOs.tmpdir(), env: childEnvironment });
      } catch (err) {
        resolve({ code: null, stdout: '', stderr: err instanceof Error ? err.message : String(err) });
        return;
      }
      const timer = setTimeout(() => {
        killTree(child);
        finish(null);
      }, PROBE_TIMEOUT_MS);
      /** @param {number|null} code */
      function finish(code) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve({ code, stdout, stderr });
      }
      child.stdin?.end();
      child.stdout?.on('data', (d) => { stdout += d; });
      child.stderr?.on('data', (d) => { stderr += d; });
      child.on('error', (err) => { stderr += err.message; finish(null); });
      child.on('close', (code) => finish(code));
    });
  }

  /**
   * Whether the CLI is there and signed in. Nothing is read but what the CLI
   * itself prints.
   *
   * @returns {Promise<CliProbe>}
   */
  async function probe() {
    const path = await locate();
    if (!path) return { found: false, path: '', version: '', loggedIn: false };
    const versionRun = await run(path, ['--version']);
    const version = (versionRun.stdout.match(/\d+\.\d+\.\d+/) || [''])[0];
    if (versionRun.code !== 0) {
      return { found: true, path, version, loggedIn: false, detail: firstLine(versionRun.stderr || versionRun.stdout) };
    }
    const status = await run(path, ['auth', 'status']);
    try {
      const parsed = JSON.parse(status.stdout);
      return { found: true, path, version, loggedIn: parsed?.loggedIn === true };
    } catch {
      // An older CLI without JSON status: let the first chat find out.
      return { found: true, path, version, loggedIn: true, detail: firstLine(status.stderr) };
    }
  }

  return { locate, probe, launch, killTree, childEnv };
}

/** @param {string} text */
function firstLine(text) {
  return String(text || '').split(/\r?\n/).map((l) => l.trim()).find(Boolean) || '';
}

module.exports = { createClaudeCodeCli, CLI_PATH_ENV, firstLine };
