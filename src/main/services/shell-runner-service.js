'use strict';

/**
 * Shell-Ausfuehrung im Kindprozess (Issue #102).
 *
 * Baugleich zum Python-Runner (#86) — Kindprozess, hartes Zeitlimit, Kill des
 * Prozessbaums, Ausgabe-Kappung, AbortSignal fuer „Stop" im Chat —, nur dass
 * aus der Interpreter-Erkennung eine Shell-Erkennung wird.
 *
 * Isolation (#329): on macOS and Linux the same shell, started the same way,
 * runs under the sandbox service — writes only in the workspace and the run's
 * temp directory, network only for the approved domains. On Windows, or where
 * the sandbox is unavailable, a command can do everything the logged-in user
 * can, and the approval before every run is the protection.
 *
 * A program allowance can carry credentials (#1262): variables such as
 * `GH_TOKEN` whose values main keeps encrypted. They are read here, for an
 * isolated run whose plan names them, put into that run's environment and
 * nowhere else, and masked in everything the run prints — verbatim and in
 * the encodings Snotra's own secrets are matched in.
 *
 * Ein Befehl pro Aufruf, kein Zustand: kein dauerhafter Shell-Prozess, kein
 * `cd`, das den naechsten Aufruf beeinflusst. Nicht interaktiv (kein TTY,
 * stdin nur als mitgegebener String) — was auf Eingabe wartet, laeuft ins
 * Zeitlimit statt zu haengen.
 *
 * Dieser Dienst ist zugleich die einzige Stelle, die eine Login-Shell startet
 * (Issue #111): die Erkennung liest dabei den PATH des Nutzers mit und haelt
 * ihn fest, damit auch der Python-Runner ihn bekommt, ohne eine zweite Shell
 * zu starten. Die Erkennung laeuft genau einmal je App-Start — eine Shell
 * kommt und geht nicht zur Laufzeit, und ein Profil-Lauf kostet Zeit.
 */

const { SHELL_EXECUTION_LIMITS } = require('../../shared/contracts/shell-execution');

/** @typedef {import('../../application/ports/shell-execution-port').ShellExecutionPort} ShellExecutionPort */
/** @typedef {import('../../application/ports/shell-execution-port').ShellDescription} ShellDescription */
/** @typedef {import('../../application/ports/shell-execution-port').ShellExecutionRequest} ShellExecutionRequest */
/** @typedef {import('../../application/ports/shell-execution-port').ShellExecutionResult} ShellExecutionResult */
const { createChildRunner } = require('./child-run');
const { withPowerShellJob, noteUncontained } = require('./windows-job');
const { checkShellCommand } = require('../../shared/runtime/shell-command-guard');
const { planSpawn } = require('./sandboxed-spawn');
const { createMessage } = require('../../shared/contracts/message');
const { expandSecrets } = require('./own-secrets');
const { lockedConfigDirs } = require('../../shared/contracts/program-allowances');
const { resolveAllowanceVariables, runVariables } = require('../../shared/runtime/allowance-variables');
const { makeVariableFolders } = require('./variable-folders');
const { redactOwnSecrets } = require('../../shared/runtime/sensitive-content');

/** @typedef {import('./sandboxed-spawn').SandboxForSpawn} SandboxForSpawn */

/** Marker der Erkennung: die Shell muss ihn tatsaechlich ausgeben. */
const PROBE_MARKER = 'snotra-shell-ok';
/** Praefix der Zeile, in der die POSIX-Erkennung den PATH mitliefert (#111). */
const PATH_MARKER = 'snotra-path=';
const PROBE_COMMAND = `echo ${PROBE_MARKER}`;
/**
 * POSIX-Erkennung: derselbe Marker, danach der PATH. Windows bleibt bewusst
 * beim knappen Befehl — dort kommt der PATH aus Registry und Benutzerumgebung,
 * es gibt nichts zu reparieren (Issue #111).
 */
const PROBE_COMMAND_POSIX = `echo ${PROBE_MARKER}; echo "${PATH_MARKER}$PATH"`;

/**
 * Liest Marker und PATH aus der Ausgabe der Erkennung. Ein Profil darf
 * schwatzen (MOTD, Versionshinweise, Prompt-Vorlauf), deshalb zeilenweise und
 * die letzte PATH-Zeile — vorangehende Ausgabe ist Rauschen.
 *
 * @param {unknown} text
 * @returns {{ marker: boolean, path: string }}
 */
function parseProbeOutput(text) {
  const out = { marker: false, path: '' };
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (line.includes(PROBE_MARKER)) out.marker = true;
    const at = line.indexOf(PATH_MARKER);
    if (at >= 0) {
      const value = line.slice(at + PATH_MARKER.length).trim();
      if (value) out.path = value;
    }
  }
  return out;
}

/**
 * Aufrufformen. `login` startet eine POSIX-Shell als Login-Shell, damit
 * `.zprofile`/`.bash_profile` den PATH setzen: eine aus dem Finder/Explorer
 * gestartete Electron-App erbt ihn sonst nicht und saehe weder Homebrew noch
 * nvm-Node — obwohl beides im Terminal des Nutzers funktioniert. Kostet
 * Startzeit, ohne sie waere das Tool auf dem Mac aber halb blind.
 *
 * `login-interactive` (`-ilc`) kommt nur bei der Erkennung zum Einsatz
 * (Issue #111): zsh liest `.zshrc` ausschliesslich fuer interaktive Shells,
 * und genau dort stehen PATH-Zeilen bei den meisten Nutzern. Eine reine
 * Login-Shell sieht sie nicht — deshalb war der PATH auch bei `shell_execute`
 * unvollstaendig. Ausgefuehrt werden Befehle weiterhin nicht-interaktiv: ein
 * `.zshrc` mit Prompt-Firlefanz wuerde sonst in jede Befehlsausgabe schreiben.
 */
const INVOCATIONS = Object.freeze({
  LOGIN_INTERACTIVE: 'login-interactive',
  LOGIN: 'login',
  POSIX: 'posix',
  POWERSHELL: 'powershell',
  CMD: 'cmd',
});

/**
 * Argumente fuer eine Aufrufform. Unter Windows geht der Befehl als
 * `-EncodedCommand` (Base64/UTF-16LE) an PowerShell: die Anfuehrungszeichen
 * eines `-Command`-Aufrufs ueberleben die Kommandozeilen-Zerlegung von Node
 * und PowerShell nicht zuverlaessig, `git commit -m "…"` waere sonst kaputt.
 *
 * @param {string|undefined} invocation  one of INVOCATIONS
 * @param {unknown} command
 * @returns {string[]}
 */
function buildShellArgs(invocation, command) {
  if (invocation === INVOCATIONS.POWERSHELL) {
    const encoded = Buffer.from(String(command), 'utf16le').toString('base64');
    return ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded];
  }
  if (invocation === INVOCATIONS.CMD) return ['/d', '/s', '/c', String(command)];
  if (invocation === INVOCATIONS.LOGIN_INTERACTIVE) return ['-ilc', String(command)];
  if (invocation === INVOCATIONS.LOGIN) return ['-lc', String(command)];
  return ['-c', String(command)];
}

/**
 * Anzeigename einer Shell: Programmname ohne Pfad und ohne Endung.
 *
 * @param {unknown} command
 * @returns {string}
 */
function shellLabel(command) {
  const base = String(command).split(/[\\/]/).pop() || String(command);
  return base.replace(/\.exe$/i, '');
}

/**
 * Kandidaten in der Reihenfolge, in der wir sie ausprobieren (Issue #102).
 * macOS/Linux: die Login-Shell des Nutzers aus `$SHELL`, danach die ueblichen
 * Verdaechtigen. Windows: PowerShell 7, Windows PowerShell, zuletzt cmd.exe.
 *
 * Je Kandidat eine Liste von Versuchen aus `probe` (womit erkannt wird) und
 * `run` (womit spaeter Befehle laufen). Auf POSIX faellt beides auseinander
 * (Issue #111): erkannt wird moeglichst interaktiv, damit `.zshrc` den PATH
 * beisteuert, ausgefuehrt wird nicht-interaktiv, damit die Ausgabe sauber
 * bleibt. Klappt `-ilc` nicht (exotisches Profil, `sh` ohne `-i`), folgt die
 * reine Login-Shell und zuletzt die gewoehnliche — lieber ein knapper PATH
 * als gar keine Shell.
 *
 * @typedef {{ command: string, label: string, attempts: Array<{ probe: string, run: string }> }} ShellCandidate
 *
 * @param {string} platform
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {ShellCandidate[]}
 */
function shellCandidates(platform, env = {}) {
  if (platform === 'win32') {
    /** @param {string} invocation */
    const win = (invocation) => [{ probe: invocation, run: invocation }];
    return [
      { command: 'pwsh.exe', label: 'PowerShell 7', attempts: win(INVOCATIONS.POWERSHELL) },
      { command: 'powershell.exe', label: 'Windows PowerShell', attempts: win(INVOCATIONS.POWERSHELL) },
      { command: 'cmd.exe', label: 'cmd.exe', attempts: win(INVOCATIONS.CMD) },
    ];
  }
  const fallbacks = platform === 'darwin'
    ? ['/bin/zsh', '/bin/bash', '/bin/sh']
    : ['/bin/bash', '/bin/sh'];
  const fromEnv = typeof env.SHELL === 'string' ? env.SHELL.trim() : '';
  /** @type {Set<string>} */
  const seen = new Set();
  /** @type {ShellCandidate[]} */
  const out = [];
  for (const command of [fromEnv, ...fallbacks]) {
    if (!command || seen.has(command)) continue;
    seen.add(command);
    out.push({
      command,
      label: shellLabel(command),
      attempts: [
        { probe: INVOCATIONS.LOGIN_INTERACTIVE, run: INVOCATIONS.LOGIN },
        { probe: INVOCATIONS.LOGIN, run: INVOCATIONS.LOGIN },
        { probe: INVOCATIONS.POSIX, run: INVOCATIONS.POSIX },
      ],
    });
  }
  return out;
}

/**
 * Erkennungsbefehl einer Aufrufform: nur POSIX liefert den PATH mit (#111).
 *
 * @param {string} invocation
 * @returns {string}
 */
function probeCommandFor(invocation) {
  return invocation === INVOCATIONS.POWERSHELL || invocation === INVOCATIONS.CMD
    ? PROBE_COMMAND
    : PROBE_COMMAND_POSIX;
}

/**
 * @param {unknown} raw
 * @returns {number}
 */
function clampTimeout(raw) {
  const value = Number(raw);
  if (!Number.isFinite(value)) return SHELL_EXECUTION_LIMITS.DEFAULT_TIMEOUT_MS;
  return Math.min(
    SHELL_EXECUTION_LIMITS.MAX_TIMEOUT_MS,
    Math.max(SHELL_EXECUTION_LIMITS.MIN_TIMEOUT_MS, Math.round(value)),
  );
}

/**
 * @param {Object} deps
 * @param {typeof import('child_process').spawn} deps.spawn
 * @param {typeof import('os')} deps.os
 * @param {string} [deps.platform]
 * @param {NodeJS.ProcessEnv} [deps.env]
 * @param {typeof import('fs/promises') | null} [deps.fs]  for the run's temp directory (#329)
 * @param {typeof import('path') | null} [deps.path]
 * @param {SandboxForSpawn | null} [deps.sandbox]  sandbox service; without it runs are not isolated (#329)
 * @param {((programPath: string, options: { root: string | null, approved: Array<{ name: string, id: string }> })
 *   => Promise<{ env: Record<string, string>, unavailable: string[] }>) | null} [deps.readAllowanceCredentials]
 *   the decrypted credentials of a program allowance (#1262)
 * @returns {import('../../application/ports/shell-execution-port').ShellExecutionPort & {
 *   detect: () => Promise<ShellDescription>, disposeSync: () => void }}
 */
function createShellRunnerService({
  spawn,
  os,
  platform = process.platform,
  env = process.env,
  fs = null,
  path = null,
  sandbox = null,
  readAllowanceCredentials = null,
}) {
  // Ergebnis der letzten Erkennung. Synchron abrufbar, weil die Tool-Liste
  // ohne Warten gebaut wird.
  // `error` is the detail Settings shows next to "No shell found": a
  // catalogue message, or the quoted output of the probe (#338). The model
  // never reads it — `run()` has its own English sentence.
  /** @type {ShellDescription} */
  let detected = { found: false, error: createMessage('runner.error.notChecked') };

  /**
   * @param {string} command
   * @param {string} invocation
   * @returns {Promise<{ ok: true, path: string } | { ok: false, error: string | import('../../shared/contracts/message').Message }>}
   */
  function probe(command, invocation) {
    return new Promise((resolve) => {
      let child;
      try {
        child = spawn(command, buildShellArgs(invocation, probeCommandFor(invocation)), {
          stdio: ['ignore', 'pipe', 'pipe'],
          env,
          windowsHide: true,
        });
      } catch (e) {
        resolve({ ok: false, error: e?.message || createMessage('runner.error.startFailed') });
        return;
      }
      let out = '';
      let err = '';
      const timer = setTimeout(() => {
        try { child.kill('SIGKILL'); } catch { /* schon weg */ }
        resolve({ ok: false, error: createMessage('runner.error.probeTimeout') });
      }, SHELL_EXECUTION_LIMITS.PROBE_TIMEOUT_MS);
      child.stdout?.on('data', (c) => { out += String(c); });
      child.stderr?.on('data', (c) => { err += String(c); });
      child.on('error', (e) => {
        clearTimeout(timer);
        resolve({ ok: false, error: e?.message || createMessage('runner.error.notFound') });
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        // Ein Login-Profil darf schwatzen (MOTD, Versionshinweise) — es zaehlt
        // nur, dass der Marker wirklich aus der Shell kommt.
        const parsed = parseProbeOutput(out);
        if (code === 0 && parsed.marker) resolve({ ok: true, path: parsed.path });
        else resolve({ ok: false, error: err.trim().split('\n')[0] || createMessage('runner.error.exitCode', { code }) });
      });
    });
  }

  /**
   * Sucht eine Shell und liest dabei den PATH des Nutzers mit. Scheitert ein
   * Versuch (exotisches Profil, `-i` oder `-l` nicht unterstuetzt), kommt die
   * naechste Aufrufform derselben Shell dran, bevor die naechste Shell
   * probiert wird — lieber ein knapper PATH als gar keine Shell.
   */
  async function runDetection() {
    /** @type {string | import('../../shared/contracts/message').Message} */
    let firstError = '';
    for (const candidate of shellCandidates(platform, env)) {
      for (const attempt of candidate.attempts) {
        const result = await probe(candidate.command, attempt.probe);
        if (result.ok) {
          detected = {
            found: true,
            command: candidate.command,
            label: candidate.label,
            invocation: attempt.run,
            login: attempt.run === INVOCATIONS.LOGIN,
            // Womit erkannt wurde, gehoert ins Ergebnis: nur die interaktive
            // Form sieht `.zshrc`, und genau das macht den Unterschied im PATH.
            probeInvocation: attempt.probe,
            interactive: attempt.probe === INVOCATIONS.LOGIN_INTERACTIVE,
            path: result.path || '',
          };
          return detected;
        }
        if (!firstError && result.error) firstError = result.error;
      }
    }
    detected = {
      found: false,
      error: createMessage(firstError ? 'runner.error.triedWithDetail' : 'runner.error.tried', {
        ...(platform === 'win32'
          ? { candidates: 'pwsh.exe, powershell.exe, cmd.exe' }
          : { candidatesKey: 'runner.shell.posixCandidates' }),
        ...(firstError ? { detail: firstError } : {}),
      }),
    };
    return detected;
  }

  // Genau ein Profil-Lauf je App-Start (Issue #111). Die Einstellungen rufen
  // `detect()` bei jedem Speichern, und der Python-Runner haengt sich an
  // dasselbe Versprechen — ohne diesen Merker startete bei jedem Klick eine
  // neue Login-Shell. An der Erkennung gibt es nichts zu aktualisieren: eine
  // Shell kommt zur Laufzeit weder dazu noch weg.
  /** @type {Promise<ShellDescription> | null} */
  let detection = null;
  function detect() {
    if (!detection) detection = runDetection();
    return detection;
  }

  /**
   * Umgebung fuer Kindprozesse: der bei der Erkennung gelesene PATH schlaegt
   * den kargen PATH einer aus dem Finder gestarteten App (Issue #111). Ohne
   * gelesenen PATH (Windows, gescheiterte Erkennung) bleibt alles beim Alten.
   */
  function childEnv() {
    return detected.path ? { ...env, PATH: detected.path } : env;
  }

  // Time limit, "Stop", output cap and the process tree (CR-B03-01).
  const children = createChildRunner({ spawn, platform });

  /**
   * The credentials the approved plan names for its allowance (#1262),
   * decrypted. A store that cannot be read gives none, and says which.
   *
   * @param {ShellExecutionRequest['programAllowance']} allowance
   * @returns {Promise<{ env: Record<string, string>, unavailable: string[] }>}
   */
  async function allowanceCredentials(allowance) {
    const approved = Array.isArray(allowance?.credentials) ? allowance.credentials : [];
    if (approved.length === 0 || typeof allowance?.path !== 'string') return { env: {}, unavailable: [] };
    if (typeof readAllowanceCredentials !== 'function') return { env: {}, unavailable: approved.map((entry) => entry.name) };
    try {
      return await readAllowanceCredentials(allowance.path, { root: allowance.root ?? null, approved });
    } catch {
      // An unreadable store hands out nothing; the model hears which variables are missing.
      return { env: {}, unavailable: approved.map((entry) => entry.name) };
    }
  }

  /** @param {Partial<ShellExecutionRequest>} [request]  a missing command is refused, not thrown */
  async function run({
    command,
    stdin,
    timeoutMs,
    cwd,
    workspaceRoot,
    networkDomains,
    programAllowance = null,
    // Allowed on a sandbox card (#792): `{ writePaths, readPaths, hosts }`.
    sandboxGrants = null,
    // Asks the user about a connection while the command waits (#792).
    onSandboxNetworkAsk = null,
    sandboxDisabled = false,
    // The workspace's environment variables (#1560), from the approved plan.
    environment = [],
    abortSignal,
  } = {}) {
    // Read once: `detected` is replaced as a whole by a later detection.
    const { command: shellCommand, label } = detected;
    if (!detected.found || !shellCommand) {
      return { error: 'No shell is available.' };
    }
    const shellName = label ?? shellCommand;
    const line = typeof command === 'string' ? command : '';
    if (!line.trim()) return { error: 'No command was given.' };
    if (line.length > SHELL_EXECUTION_LIMITS.MAX_COMMAND_CHARS) {
      return { error: `The command is longer than ${SHELL_EXECUTION_LIMITS.MAX_COMMAND_CHARS} characters.` };
    }
    // Zweite Verteidigungslinie hinter der Freigabe (Konzept §9): der Planer
    // lehnt gesperrte Wirkungen schon vor der Karte ab, der Runner noch einmal
    // fuer jeden Weg, der nicht ueber den Planer laeuft.
    const guard = checkShellCommand(line);
    if (guard.blocked) return { error: guard.reason, blocked: true };

    const limit = clampTimeout(timeoutMs);
    const startedAt = Date.now();

    // Isolation (#329): besides the workspace, the run's own temp directory
    // is the only place it may write to; caches are redirected there too.
    // Switched off for this workspace (#357), the run needs none of that.
    let runTmp = '';
    if (sandbox && !sandboxDisabled && fs && path) {
      try {
        runTmp = await fs.mkdtemp(path.join(os.tmpdir(), 'snotra-sh-'));
      } catch (e) {
        return { error: `The run's temp directory could not be created: ${e?.message || e}` };
      }
    }
    const removeRunTmp = () => (runTmp && fs ? fs.rm(runTmp, { recursive: true, force: true }).catch(() => {}) : undefined);
    // The allowance's plain variables (#1554) over the workspace's (#1560):
    // `./…` against the open folder, and a directory the run may write in
    // exists before it starts — a `TMPDIR` that is not there is worse than none.
    const variables = path
      ? resolveAllowanceVariables(path, {
        variables: runVariables({
          allowanceVariables: Array.isArray(programAllowance?.variables) ? programAllowance.variables : [],
          credentials: Array.isArray(programAllowance?.credentials) ? programAllowance.credentials : [],
          environment,
        }),
        workspaceRoot: typeof workspaceRoot === 'string' ? workspaceRoot : '',
        writePaths: Array.isArray(programAllowance?.writePaths) ? programAllowance.writePaths : [],
      })
      : { env: {}, folders: [], dropped: [] };
    // Made in main, so only where the real path stays inside the project
    // folder or a write folder — not through a symlink the model laid.
    await makeVariableFolders({ fs, path }, variables.folders, [
      typeof workspaceRoot === 'string' ? workspaceRoot : '',
      ...(Array.isArray(programAllowance?.writePaths) ? programAllowance.writePaths : []),
    ]);
    // Every form of the run's credential values (#1262), to mask its output.
    /** @type {string[]} */
    let secrets = [];
    const mask = (/** @type {string} */ text) => (secrets.length > 0 ? redactOwnSecrets(text, secrets) : text);
    // What the command printed so far, for the card about a waiting connection.
    /** @type {(() => { stdout: string, stderr: string }) | null} */
    let readOutput = null;
    let target;
    try {
      target = await planSpawn({
        sandbox: runTmp ? sandbox : null,
        disabled: sandboxDisabled === true,
        // PowerShell puts itself into a Job Object first, so that what the
        // command leaves in the background ends with it (#991).
        argv: [shellCommand, ...buildShellArgs(
          detected.invocation,
          detected.invocation === INVOCATIONS.POWERSHELL ? withPowerShellJob(line) : line,
        )],
        workspaceRoot,
        runTmp,
        domains: networkDomains,
        // A program allowance's folders and trustd (#408); its domains are
        // already part of networkDomains.
        allowance: programAllowance,
        // Its plain variables (#1554), resolved above.
        variables: variables.env,
        grants: sandboxGrants,
        commandId: `shell-${startedAt.toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
        commandText: line,
        onNetworkAsk: onSandboxNetworkAsk,
        readOutput: () => {
          const output = readOutput?.();
          return output ? { stdout: mask(output.stdout), stderr: mask(output.stderr) } : null;
        },
        abortSignal,
      });
    } catch (e) {
      await removeRunTmp();
      if (e?.name === 'AbortError') {
        return {
          stdout: '', stderr: '', exitCode: null, timedOut: false, aborted: true,
          truncated: false, durationMs: Date.now() - startedAt, shell: shellName,
        };
      }
      return { error: e?.message || 'The sandbox could not be prepared.' };
    }

    // Only an isolated run gets an allowance's credentials: outside the
    // sandbox its domains would not hold the token to them (#1262).
    const credentials = target.isolation?.isolated === true
      ? await allowanceCredentials(programAllowance)
      : { env: {}, unavailable: [] };
    secrets = expandSecrets(Object.values(credentials.env));
    /** @type {Record<string, string>} */
    const credentialEnv = { ...credentials.env };
    // `gh` and `glab` give up when their locked configuration cannot be read;
    // with the token from the allowance they get an empty one in the run's
    // temp directory, and the lock stays where it is.
    // A helper script (#1418) may start either of them.
    const lockedDirs = Object.keys(credentials.env).length > 0 && runTmp && fs && path
      ? lockedConfigDirs(programAllowance?.path, programAllowance?.script === true)
      : [];
    for (const [program, configVariable] of lockedDirs) {
      if (!fs || !path || Object.hasOwn(credentialEnv, configVariable)) continue;
      const configDir = path.join(runTmp, 'config', program);
      try {
        await fs.mkdir(configDir, { recursive: true });
        credentialEnv[configVariable] = configDir;
      } catch {
        /* without it the program says itself what it could not read */
      }
    }

    try {
      const outcome = await children.run({
        command: target.command,
        args: target.args,
        cwd: cwd || os.homedir(),
        // The sandbox's own variables come last and win over a credential.
        // An allowance's plain variables (#1554) are set here for a run
        // without isolation; an isolated one gets them inside the wrapper,
        // where nothing of the sandbox's overwrites them afterwards.
        env: { ...childEnv(), ...variables.env, ...credentialEnv, ...target.env },
        stdin,
        maxStdinChars: SHELL_EXECUTION_LIMITS.MAX_STDIN_CHARS,
        maxOutputBytes: SHELL_EXECUTION_LIMITS.MAX_OUTPUT_BYTES,
        timeoutMs: limit,
        abortSignal,
        exposeOutput: (read) => { readOutput = read; },
        startError: 'The shell could not be started.',
      });
      // Narrows the union for the type check (#1098); the error is never empty.
      if ('error' in outcome) return { error: mask(outcome.error) };
      // What the sandbox refused (#792): as a list for the chat's tool row,
      // and in stderr for the model (#329). Looked up before annotating.
      const blocked = await target.blocked?.({
        failed: outcome.exitCode !== 0 && !outcome.aborted,
        output: outcome.stderr,
      });
      const stderr = target.annotate(mask(outcome.stderr));
      /** @type {ShellExecutionResult} */
      const result = {
        ...outcome,
        stdout: mask(outcome.stdout),
        // cmd.exe cannot make a Job Object; the model hears so (#991).
        stderr: platform === 'win32' && detected.invocation === INVOCATIONS.CMD ? noteUncontained(stderr) : stderr,
        durationMs: Date.now() - startedAt,
        shell: shellName,
      };
      if (target.isolation) result.isolation = target.isolation;
      if (blocked) result.sandboxBlocked = blocked;
      const credentialNames = Object.keys(credentials.env);
      if (credentialNames.length > 0 || credentials.unavailable.length > 0) {
        result.credentials = { set: credentialNames, unavailable: credentials.unavailable };
      }
      return result;
    } finally {
      target.release();
      await removeRunTmp();
    }
  }

  /** For the app quitting (#506): ends every command still running. */
  function disposeSync() {
    children.disposeSync();
  }

  return {
    detect,
    describe: () => ({ ...detected }),
    isAvailable: () => detected.found === true,
    run,
    disposeSync,
  };
}

module.exports = {
  createShellRunnerService,
  shellCandidates,
  buildShellArgs,
  shellLabel,
  clampTimeout,
  parseProbeOutput,
  probeCommandFor,
  INVOCATIONS,
  PROBE_MARKER,
  PATH_MARKER,
};
