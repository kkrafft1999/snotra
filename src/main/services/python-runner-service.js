'use strict';

/**
 * Python-Ausfuehrung im Kindprozess (Issue #86).
 *
 * Nie im Main-Prozess: ein Skript mit Endlosschleife wuerde sonst die ganze
 * App anhalten — dieselbe Lehre wie aus #69. Deshalb eigener Prozess, hartes
 * Zeitlimit, Kill des Prozessbaums und Anbindung an den AbortSignal-Pfad,
 * damit „Stop" im Chat auch das Skript beendet.
 *
 * Isolation (#329): on macOS and Linux the interpreter runs under the sandbox
 * service — writes only in the workspace and the script's temp directory,
 * network only for the declared domains. Elsewhere the approval before every
 * run is the protection, and the result says the run was not isolated.
 *
 * Den PATH bringt der Dienst nicht selbst auf (Issue #111): eine aus dem
 * Finder gestartete App erbt nur den kargen PATH des Fensterservers und faende
 * hoechstens `/usr/bin/python3` statt des Homebrew- oder pyenv-Python aus dem
 * Terminal. Den echten PATH liest der Shell-Runner einmal beim Start aus dem
 * Profil; hierher kommt er als `readShellPath` herein — als Wert, nicht als
 * Abhaengigkeit auf den Shell-Dienst.
 */

const { PYTHON_EXECUTION_LIMITS } = require('../../shared/contracts/code-execution');

/** @typedef {import('../../application/ports/code-execution-port').CodeDescription} CodeDescription */
/** @typedef {import('../../application/ports/code-execution-port').CodeExecutionRequest} CodeExecutionRequest */
/** @typedef {import('../../application/ports/code-execution-port').CodeExecutionResult} CodeExecutionResult */
const { createChildRunner } = require('./child-run');
const { pythonJobArgs } = require('./windows-job');
const { planSpawn } = require('./sandboxed-spawn');
const { resolveAllowanceVariables, runVariables } = require('../../shared/runtime/allowance-variables');
const { makeVariableFolders } = require('./variable-folders');
const { createMessage } = require('../../shared/contracts/message');

/** Interpreters of other folders kept between two detections (#1582). */
const MAX_REMEMBERED_INTERPRETERS = 20;

/** @typedef {import('./sandboxed-spawn').SandboxForSpawn} SandboxForSpawn */

/**
 * Kandidaten in der Reihenfolge, in der wir sie ausprobieren.
 *
 * @param {string} platform
 * @returns {Array<{ command: string, args: string[] }>}
 */
function interpreterCandidates(platform) {
  if (platform === 'win32') {
    return [
      { command: 'py', args: ['-3'] },
      { command: 'python', args: [] },
      { command: 'python3', args: [] },
    ];
  }
  return [
    { command: 'python3', args: [] },
    { command: 'python', args: [] },
  ];
}

/**
 * @param {unknown} raw
 * @returns {number}
 */
function clampTimeout(raw) {
  const value = Number(raw);
  if (!Number.isFinite(value)) return PYTHON_EXECUTION_LIMITS.DEFAULT_TIMEOUT_MS;
  return Math.min(
    PYTHON_EXECUTION_LIMITS.MAX_TIMEOUT_MS,
    Math.max(PYTHON_EXECUTION_LIMITS.MIN_TIMEOUT_MS, Math.round(value)),
  );
}

/**
 * @param {unknown} raw
 * @returns {string[]}
 */
function normalizeArgv(raw) {
  if (!Array.isArray(raw)) return [];
  /** @type {string[]} */
  const out = [];
  for (const value of raw) {
    if (out.length >= PYTHON_EXECUTION_LIMITS.MAX_ARGV) break;
    if (typeof value !== 'string') continue;
    out.push(value.slice(0, PYTHON_EXECUTION_LIMITS.MAX_ARGV_CHARS));
  }
  return out;
}

/**
 * @param {Object} deps
 * @param {typeof import('child_process').spawn} deps.spawn
 * @param {typeof import('fs').promises} deps.fs
 * @param {typeof import('path')} deps.path
 * @param {typeof import('os')} deps.os
 * @param {(workspaceRoot?: string|null) => Promise<string|{ path: string, source?: string }>} [deps.readInterpreterOverride]
 *   the path from the settings: for a folder, its own if it has one (#1582); without an argument for the open folder
 * @param {() => Promise<string>} [deps.readShellPath] PATH aus dem Shell-Profil (Issue #111)
 * @param {string} [deps.platform]
 * @param {NodeJS.ProcessEnv} [deps.env]
 * @param {() => string} [deps.randomId]  names the run's temp folder
 * @param {SandboxForSpawn | null} [deps.sandbox]  sandbox service; without it runs are not isolated (#329)
 * @returns {import('../../application/ports/code-execution-port').CodeExecutionPort & {
 *   detect: () => Promise<CodeDescription>, needsDetectionFor: (wanted: unknown) => boolean, disposeSync: () => void }}
 */
function createPythonRunnerService({
  spawn,
  fs,
  path,
  os,
  readInterpreterOverride = async () => '',
  readShellPath = async () => '',
  platform = process.platform,
  env = process.env,
  randomId = () => Math.random().toString(36).slice(2),
  // Sandbox service (#329); without it runs are not isolated.
  sandbox = null,
}) {
  // Ergebnis der letzten Erkennung. Synchron abrufbar, weil die Tool-Liste
  // ohne Warten gebaut wird; fortgeschrieben beim Start und beim Speichern
  // der Einstellungen.
  // `error` is the detail Settings shows next to "No Python 3 found": a
  // catalogue message, or the quoted output of the probe (#338). The model
  // never reads it — `run()` has its own English sentence.
  /** @type {CodeDescription} */
  let detected = { found: false, error: createMessage('runner.error.notChecked') };
  // The override `detected` was found for, and what other folders' paths
  // gave (#1582) — asked again on the next detection.
  let detectedFor = /** @type {string|null} */ (null);
  // The override the latest detection asked about (#1582); null before the first.
  let askedFor = /** @type {string|null} */ (null);
  /** @type {Map<string, CodeDescription>} */
  const byOverride = new Map();
  // PATH aus dem Shell-Profil, bei der Erkennung ermittelt. Leer heisst:
  // nichts zu reparieren (Windows) oder keine Shell gefunden.
  let shellPath = '';

  /**
   * Umgebung fuer Suche und Lauf. Der Profil-PATH gilt fuer beides: sonst
   * faende die Suche zwar den richtigen Interpreter, ein `subprocess.run`
   * im Skript aber weiterhin nicht die Werkzeuge aus dem Terminal.
   */
  function childEnv(extra = {}) {
    return { ...env, ...(shellPath ? { PATH: shellPath } : {}), ...extra };
  }

  /**
   * Asks a candidate for its version — outside the sandbox (#1582). Safe
   * because `--version` is answered while the command line is parsed, before
   * the interpreter reads its `pyvenv.cfg` or loads anything from its
   * site-packages, and because the sandbox keeps every interpreter set in the
   * settings unwritable for its runs (`readInterpreterPaths`, like a helper
   * script in #1418): a run cannot swap a workspace's `./.venv/bin/python`
   * for a script of its own. The pip check, which does load site-packages,
   * runs inside the sandbox. What stays: in a folder whose sandbox the user
   * switched off (#357), or where there is none (Windows), a run can replace
   * the interpreter, and the next detection starts it with the user's rights.
   * Such a folder is shown as not isolated, and each run there was approved
   * with the same rights already.
   *
   * @param {string} command
   * @param {string[]} args
   * @returns {Promise<{ ok: true, version: string } | { ok: false, error: string | import('../../shared/contracts/message').Message }>}
   */
  function probe(command, args) {
    return new Promise((resolve) => {
      let child;
      try {
        child = spawn(command, [...args, '--version'], {
          stdio: ['ignore', 'pipe', 'pipe'],
          env: childEnv(),
          windowsHide: true,
        });
      } catch (e) {
        resolve({ ok: false, error: e?.message || createMessage('runner.error.startFailed') });
        return;
      }
      let out = '';
      const timer = setTimeout(() => {
        try { child.kill('SIGKILL'); } catch { /* schon weg */ }
        resolve({ ok: false, error: createMessage('runner.error.probeTimeout') });
      }, 5_000);
      child.stdout?.on('data', (c) => { out += String(c); });
      child.stderr?.on('data', (c) => { out += String(c); });
      child.on('error', (e) => {
        clearTimeout(timer);
        resolve({ ok: false, error: e?.message || createMessage('runner.error.notFound') });
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        const version = out.trim().split('\n')[0] || '';
        if (code === 0 && /python\s*3/i.test(version)) {
          resolve({ ok: true, version });
        } else {
          resolve({ ok: false, error: version || createMessage('runner.error.exitCode', { code }) });
        }
      });
    });
  }

  /**
   * Sucht einen Interpreter: erst der in den Einstellungen hinterlegte Pfad,
   * sonst die Kandidaten der Plattform. Ein hinterlegter Pfad, der nicht
   * funktioniert, faellt bewusst NICHT still auf python3 zurueck — sonst liefe
   * das Skript im falschen venv.
   */
  async function runDetection() {
    // Vor der Suche, nicht waehrenddessen: die Kandidaten sind blosse
    // Programmnamen, ueber den PATH entscheidet sich also, welcher Python
    // ueberhaupt gefunden wird (Issue #111).
    shellPath = String((await readShellPath()) || '').trim();
    const override = overrideOf(await readInterpreterOverride());
    askedFor = override.path;
    byOverride.clear();
    const found = await describeFor(override);
    detected = found;
    detectedFor = override.path;
    return found;
  }

  // Detections run one after another (#1582): quick folder switches A → B → C
  // must not let B's slow probe finish last and describe B while C is open.
  // A detection asked for while another waits shares the waiting one — it
  // has not read the settings yet, so it reads what the later caller wanted.
  let detectionChain = /** @type {Promise<unknown>} */ (Promise.resolve());
  /** @type {Promise<CodeDescription> | null} */
  let queuedDetection = null;
  function detect() {
    if (queuedDetection) return queuedDetection;
    const mine = detectionChain.then(() => {
      queuedDetection = null;
      return runDetection();
    });
    queuedDetection = mine;
    detectionChain = mine.catch(() => { /* the caller hears of it; the next one runs anyway */ });
    return mine;
  }

  /**
   * Whether the open folder's interpreter `wanted` calls for a new detection
   * (#1582): it is not the one the latest detection asked about, or it is
   * and nothing was found there — the venv may have been made since. Before
   * the first detection nothing is needed: that one reads the open folder.
   *
   * @param {unknown} wanted  the override path, '' for "find one"
   */
  function needsDetectionFor(wanted) {
    if (askedFor === null) return false;
    const target = String(wanted || '').trim();
    if (target !== askedFor) return true;
    return detectedFor === target && detected.found !== true;
  }

  /**
   * @param {unknown} raw  what `readInterpreterOverride` gave
   * @returns {{ path: string, source: 'override'|'workspace' }}
   */
  function overrideOf(raw) {
    if (raw && typeof raw === 'object') {
      const entry = /** @type {{ path?: unknown, source?: unknown }} */ (raw);
      return {
        path: String(entry.path || '').trim(),
        source: entry.source === 'workspace' ? 'workspace' : 'override',
      };
    }
    return { path: String(raw || '').trim(), source: 'override' };
  }

  /**
   * Sucht einen Interpreter: erst der in den Einstellungen hinterlegte Pfad,
   * sonst die Kandidaten der Plattform. Ein hinterlegter Pfad, der nicht
   * funktioniert, faellt bewusst NICHT still auf python3 zurueck — sonst liefe
   * das Skript im falschen venv. A workspace's own path (#1582) reports
   * `source: 'workspace'`.
   *
   * @param {{ path: string, source: 'override'|'workspace' }} override
   * @returns {Promise<CodeDescription>}
   */
  async function describeFor(override) {
    if (override.path) {
      const command = override.path;
      const result = await probe(command, []);
      return result.ok
        ? { found: true, command, args: [], version: result.version, source: override.source, pathSource: pathSource() }
        : { found: false, command, error: result.error, source: override.source, pathSource: pathSource() };
    }
    for (const candidate of interpreterCandidates(platform)) {
      const result = await probe(candidate.command, candidate.args);
      if (result.ok) {
        return {
          found: true,
          command: candidate.command,
          args: candidate.args,
          version: result.version,
          source: 'auto',
          pathSource: pathSource(),
        };
      }
    }
    return {
      found: false,
      error: createMessage('runner.error.tried', {
        candidates: platform === 'win32' ? 'py -3, python' : 'python3, python',
      }),
      source: 'auto',
      pathSource: pathSource(),
    };
  }

  /**
   * The interpreter a run in `workspaceRoot` uses (#1582): the one detected
   * for the open folder, unless the run's folder has a path of its own — a
   * run that outlived a folder switch keeps its folder's interpreter.
   *
   * @param {unknown} workspaceRoot
   * @returns {Promise<CodeDescription>}
   */
  async function interpreterFor(workspaceRoot) {
    let override;
    try {
      override = overrideOf(await readInterpreterOverride(typeof workspaceRoot === 'string' && workspaceRoot ? workspaceRoot : null));
    } catch {
      // Settings unreadable now: the interpreter detected for the open folder stands.
      return detected;
    }
    if (override.path === detectedFor && detected.found) return detected;
    const known = byOverride.get(override.path);
    if (known) return known;
    const found = await describeFor(override);
    // Nothing found is not kept (#1582): a path set before its venv was made
    // works once the venv is there, without waiting for the next detection.
    if (!found.found) return found;
    if (override.path === detectedFor) {
      if (!detected.found) detected = found;
      return found;
    }
    if (byOverride.size >= MAX_REMEMBERED_INTERPRETERS) byOverride.clear();
    byOverride.set(override.path, found);
    return found;
  }

  /** Woher der PATH der Suche stammt — fuer den Status in den Einstellungen. */
  function pathSource() {
    return shellPath ? 'login-shell' : 'inherited';
  }

  // Time limit, "Stop", output cap and the process tree (CR-B03-01).
  const children = createChildRunner({ spawn, platform });

  /** @param {Partial<CodeExecutionRequest>} [request]  a missing program is refused, not thrown */
  async function run({
    code, stdin, argv, timeoutMs, cwd, workspaceRoot, networkDomains,
    // Allowed on a sandbox card (#792): `{ writePaths, readPaths, hosts }`.
    sandboxGrants = null,
    // Asks the user about a connection while the script waits (#792).
    onSandboxNetworkAsk = null,
    sandboxDisabled = false,
    // The workspace's environment variables (#1560), from the approved plan.
    environment = [],
    abortSignal,
  } = {}) {
    // Read once: `detected` is replaced as a whole by a later detection.
    const chosen = await interpreterFor(workspaceRoot);
    const { command: interpreter, args: interpreterArgs = [] } = chosen;
    if (!chosen.found || !interpreter) {
      return { error: 'No Python 3 interpreter is available.' };
    }
    const source = typeof code === 'string' ? code : '';
    if (!source.trim()) return { error: 'No Python code was given.' };
    if (source.length > PYTHON_EXECUTION_LIMITS.MAX_CODE_CHARS) {
      return { error: `The code is longer than ${PYTHON_EXECUTION_LIMITS.MAX_CODE_CHARS} characters.` };
    }

    // Das Skript liegt im Temp-Verzeichnis, nicht im Projekt — der Ordner des
    // Nutzers soll durch einen Tool-Aufruf keine Dateien bekommen.
    let dir = '';
    let scriptPath;
    try {
      dir = await fs.mkdtemp(path.join(os.tmpdir(), 'snotra-py-'));
      scriptPath = path.join(dir, `script-${randomId()}.py`);
      await fs.writeFile(scriptPath, source, 'utf8');
    } catch (e) {
      if (dir) await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
      return { error: `The script could not be written to a temp file: ${e?.message || e}` };
    }

    const limit = clampTimeout(timeoutMs);
    const startedAt = Date.now();

    // The workspace's environment variables (#1560), as a shell run gets
    // them: `./…` against the open folder, a directory inside it made first.
    const variables = resolveAllowanceVariables(path, {
      variables: runVariables({ environment }),
      workspaceRoot: typeof workspaceRoot === 'string' ? workspaceRoot : '',
    });
    // Made in main, so only where the real path stays inside the project
    // folder — not through a symlink the model laid.
    await makeVariableFolders({ fs, path }, variables.folders, [typeof workspaceRoot === 'string' ? workspaceRoot : '']);

    // Isolation (#329): the script's temp directory doubles as the run's own
    // writable place next to the workspace.
    // What the script printed so far, for the card about a waiting connection.
    /** @type {(() => { stdout: string, stderr: string }) | null} */
    let readOutput = null;
    let target;
    // -B: keine .pyc-Dateien neben dem Skript. -u: ungepuffert, sonst geht
    // die Ausgabe eines abgebrochenen Laufs verloren.
    const pythonArgs = ['-B', '-u', scriptPath, ...normalizeArgv(argv)];
    try {
      target = await planSpawn({
        sandbox,
        // Switched off for this workspace by the user (#357).
        disabled: sandboxDisabled === true,
        grants: sandboxGrants,
        // On Windows a first interpreter puts itself into a Job Object and
        // runs this one inside it, so that what the script leaves in the
        // background ends with it (#991).
        argv: [
          interpreter,
          ...interpreterArgs,
          ...(platform === 'win32' ? pythonJobArgs(pythonArgs) : pythonArgs),
        ],
        workspaceRoot,
        runTmp: dir,
        domains: networkDomains,
        // Exported inside the wrapper, after the sandbox's own (#1560).
        variables: variables.env,
        commandId: `python-${randomId()}`,
        commandText: `python ${path.basename(scriptPath)}`,
        onNetworkAsk: onSandboxNetworkAsk,
        readOutput: () => readOutput?.() || null,
        abortSignal,
      });
    } catch (e) {
      await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
      if (e?.name === 'AbortError') {
        return {
          stdout: '', stderr: '', exitCode: null, timedOut: false, aborted: true,
          truncated: false, durationMs: Date.now() - startedAt,
        };
      }
      return { error: e?.message || 'The sandbox could not be prepared.' };
    }

    try {
      const outcome = await children.run({
        command: target.command,
        args: target.args,
        cwd: cwd || os.homedir(),
        // The workspace's variables (#1560) for a run without isolation; an
        // isolated one gets them inside the wrapper as well.
        env: { ...childEnv({ PYTHONIOENCODING: 'utf-8' }), ...variables.env, ...target.env },
        stdin,
        maxStdinChars: PYTHON_EXECUTION_LIMITS.MAX_STDIN_CHARS,
        maxOutputBytes: PYTHON_EXECUTION_LIMITS.MAX_OUTPUT_BYTES,
        timeoutMs: limit,
        abortSignal,
        exposeOutput: (read) => { readOutput = read; },
        startError: 'Python could not be started.',
      });
      // Narrows the union for the type check (#1098); the error is never empty.
      if ('error' in outcome) return outcome;
      // What the sandbox refused (#792): as a list for the chat's tool row,
      // and in stderr for the model (#329). Looked up before annotating.
      const blocked = await target.blocked?.({
        failed: outcome.exitCode !== 0 && !outcome.aborted,
        output: outcome.stderr,
      });
      /** @type {CodeExecutionResult} */
      const result = {
        ...outcome,
        stderr: target.annotate(outcome.stderr),
        durationMs: Date.now() - startedAt,
      };
      if (target.isolation) result.isolation = target.isolation;
      if (blocked) result.sandboxBlocked = blocked;
      return result;
    } finally {
      target.release();
      await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
    }
  }

  /** For the app quitting (#506): ends every script still running. */
  function disposeSync() {
    children.disposeSync();
  }

  return {
    detect,
    needsDetectionFor,
    describe: () => ({ ...detected }),
    isAvailable: () => detected.found === true,
    run,
    disposeSync,
  };
}

module.exports = { createPythonRunnerService, interpreterCandidates, clampTimeout };
