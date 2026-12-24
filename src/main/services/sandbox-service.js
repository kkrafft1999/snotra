'use strict';

/**
 * Operating system isolation for `shell_execute` and `run_python` (#329).
 *
 * The runners stay in charge of their process — time limit, output cap,
 * process-tree kill, "Stop". This service only rewrites *what* they spawn:
 * the command goes through `@anthropic-ai/sandbox-runtime`, which puts it
 * under a generated Seatbelt profile on macOS (`sandbox-exec`) and into
 * `bubblewrap` with a removed network namespace on Linux. Network access runs
 * through a proxy in this process that only lets the allowed domains through.
 *
 * What a sandboxed run may do:
 * - write inside the workspace and its own temp directory, nowhere else;
 * - read everything except the credential and profile locations below;
 * - reach the network only for the domains its approval named.
 *
 * When isolation is not available — Windows, Linux without bubblewrap/socat/
 * ripgrep, a kernel that refuses unprivileged user namespaces (Ubuntu 24.04+
 * as shipped) — `prepare()` returns null and the runner falls back to the
 * unisolated flow. That is never silent: `describe()` says why, and the
 * approval card and the tool result carry it.
 *
 * Whether isolation works is decided by a **self-test**, not by the
 * library's dependency check. On Ubuntu 24.04 `initialize()` succeeds and
 * every single command then fails; only running one tells the difference
 * (spike on #329).
 */

const { normalizeDomains } = require('../../shared/runtime/sandbox-domains');
const { isPathInside } = require('../../shared/runtime/path-inside');
const { PLATFORM_CAPABILITIES } = require('../../shared/contracts/platform-capabilities');
const { platformSupports } = require('../platforms');
const {
  summarizeViolations, describeForModel, widerFolder, widerHost, grantedHosts, parseViolationLine, NETWORK_REASONS,
} = require('./sandbox-violations');

const { SANDBOX_REASONS } = require('../../shared/contracts/sandbox-reasons');
const { quoteArgv } = require('../../shared/runtime/quote-argv');

/** The Linux packages the runtime needs, as the distributions name them. */
const LINUX_PACKAGES = Object.freeze(['bubblewrap', 'socat', 'ripgrep']);

/**
 * The macOS services a program allowance's certificate check opens besides
 * `com.apple.trustd.agent` (the runtime's `enableWeakerNetworkIsolation`).
 * Apple's system libcurl — git's HTTPS transport, `/usr/bin/curl` — verifies
 * against `/etc/ssl/cert.pem` first and, for a root that is only in the
 * keychain, falls back to the Security framework, which asks
 * `com.apple.TrustEvaluationAgent`. trustd.agent alone leaves that fallback
 * closed and git fails with "unable to get local issuer certificate" (#1398).
 * Same class of risk as trustd: a system service outside the sandbox.
 */
const TRUST_EVALUATION_SERVICES = Object.freeze(['com.apple.TrustEvaluationAgent']);

const LIMITS = Object.freeze({
  SELF_TEST_TIMEOUT_MS: 15_000,
  PIP_PROBE_TIMEOUT_MS: 10_000,
});

/**
 * Locations a sandboxed run must not read: keys, cloud and package-registry
 * credentials, CLI token stores, shell and REPL histories, other AI tools'
 * credentials, browser and mail profiles, the keychain, and Snotra's own
 * settings and key storage. `~` is expanded by the runtime.
 *
 * Files that ordinary builds read stay readable even where they may hold a
 * credential (`~/.m2/settings.xml`, `~/.gradle/gradle.properties`) — denying
 * them would break `mvn` and `gradle` inside the sandbox (CR-B03-04).
 *
 * @param {{ platform?: string, userDataPath?: string }} [options]
 */
function sensitiveReadPaths({ platform, userDataPath } = {}) {
  const common = [
    '~/.ssh',
    '~/.gnupg',
    '~/.aws',
    '~/.azure',
    '~/.kube',
    '~/.docker',
    '~/.config/gcloud',
    '~/.config/gh',
    '~/.netrc',
    '~/.git-credentials',
    '~/.npmrc',
    '~/.pypirc',
    '~/.password-store',
    // CLI token stores (CR-B03-04)
    '~/.config/op',
    '~/.vault-token',
    '~/.terraform.d',
    '~/.cargo/credentials',
    '~/.cargo/credentials.toml',
    '~/.gem/credentials',
    '~/.config/hub',
    '~/.config/glab-cli',
    '~/.config/hcloud',
    '~/.config/doctl',
    '~/.oci',
    '~/.databrickscfg',
    '~/.pgpass',
    '~/.my.cnf',
    '~/.config/rclone',
    // Shell and REPL histories: where `export TOKEN=…` ends up. The runs are
    // not interactive and never need them (CR-B03-04).
    '~/.zsh_history',
    '~/.bash_history',
    '~/.local/share/fish/fish_history',
    '~/.python_history',
    '~/.node_repl_history',
    '~/.psql_history',
    '~/.mysql_history',
    // Other AI tools, with API keys or OAuth tokens in their files (CR-B03-04)
    '~/.claude.json',
    '~/.claude/.credentials.json',
    '~/.codex',
    '~/.config/github-copilot',
  ];
  const perPlatform = platform === 'darwin'
    ? [
      '~/Library/Keychains',
      '~/Library/Cookies',
      '~/Library/Safari',
      '~/Library/Application Support/Google/Chrome',
      '~/Library/Application Support/Chromium',
      '~/Library/Application Support/BraveSoftware',
      '~/Library/Application Support/Microsoft Edge',
      '~/Library/Application Support/Arc',
      '~/Library/Application Support/Firefox',
      '~/Library/Application Support/Vivaldi',
      '~/Library/Application Support/com.operasoftware.Opera',
      '~/Library/Thunderbird',
      '~/Library/Mail',
      '~/Library/Messages',
    ]
    : [
      '~/.local/share/keyrings',
      '~/.config/google-chrome',
      '~/.config/chromium',
      '~/.config/BraveSoftware',
      '~/.config/microsoft-edge',
      '~/.config/vivaldi',
      '~/.config/opera',
      '~/.mozilla',
      '~/.thunderbird',
    ];
  const own = typeof userDataPath === 'string' && userDataPath ? [userDataPath] : [];
  return [...common, ...perPlatform, ...own];
}

/**
 * Paths the runtime keeps writable by default for Claude Code's own use.
 * They have no business being writable for Snotra's runs.
 */
const DENY_WRITE_DEFAULTS = Object.freeze(['/tmp/claude', '~/.claude/debug']);

/**
 * Git over SSH on macOS (#932). The runtime tunnels git's SSH through its
 * proxy with `nc -X 5`, but the proxy wants credentials BSD nc cannot send,
 * so every connection was refused with "This proxy requires authentication".
 * `ssh-proxy.pl` opens the tunnel with an HTTP CONNECT that carries them;
 * Perl because it ships with macOS — Snotra's own binary cannot run scripts
 * with the RunAsNode fuse off.
 */
const SSH_PERL = '/usr/bin/perl';
const SSH_PROXY_SCRIPT = 'ssh-proxy.pl';

/**
 * What SSH needs from `~/.ssh` that is no secret: the known hosts, the config,
 * and the public keys — with `IdentitiesOnly yes` ssh picks the agent's key by
 * its public half. The private keys stay unreadable; the agent signs (#932).
 */
/** @param {string} home */
function sshReadPaths(home) {
  return ['known_hosts', 'config', '*.pub'].map((name) => `${home}/.ssh/${name}`);
}

/**
 * The `GIT_SSH_COMMAND` for a sandboxed run, in place of the runtime's. The
 * script's path travels in its own variable, so a space in it (`Snotra
 * Agent.app`) survives both shells: git's for the command, ssh's for the
 * ProxyCommand. Connection sharing stays off, as the runtime has it — its
 * socket would sit in `~/.ssh`.
 */
/** @param {string} scriptPath */
function sshEnvExports(scriptPath) {
  const proxyCommand = `${SSH_PERL} "$SNOTRA_SSH_PROXY" %h %p`;
  const sshCommand = `ssh -o ControlMaster=no -o ControlPath=none -o ProxyCommand=${quoteArgv([proxyCommand])}`;
  return `export SNOTRA_SSH_PROXY=${quoteArgv([scriptPath])} GIT_SSH_COMMAND=${quoteArgv([sshCommand])}`;
}

/**
 * Git over SSH on Linux (#1155). The runtime's seccomp filter refuses every
 * Unix socket inside a run, so ssh there cannot reach the ssh-agent. Git's
 * SSH command hands the request to a relay instead, which the patched
 * runtime starts before the filter (scripts/patch-sandbox-runtime.js); its
 * launcher checks the request and runs ssh with the agent. Shell scripts,
 * because /bin/sh and socat are all a Linux sandbox has for certain.
 */
const SSH_RELAY_SCRIPT = 'ssh-relay.sh';
const SSH_RELAY_CLIENT_SCRIPT = 'ssh-relay-client.sh';

/**
 * Git's SSH command for a sandboxed run on Linux: the relay's client. Its
 * path travels in its own variable, as in `sshEnvExports()`; the variant
 * tells git to pass the port and GIT_PROTOCOL the way OpenSSH takes them.
 * `exec`, because git runs the command through `sh -c`, and a shell left
 * waiting there would hold git's input open after the relay has closed —
 * a failed sign-in would hang.
 *
 * @param {string} clientPath
 */
function sshRelayExports(clientPath) {
  return `export SNOTRA_SSH_CLIENT=${quoteArgv([clientPath])} GIT_SSH_VARIANT=ssh `
    + `GIT_SSH_COMMAND=${quoteArgv(['exec /bin/sh "$SNOTRA_SSH_CLIENT"'])}`;
}

/**
 * `pip 24.2 from …` → [24, 2]; null when the output says nothing usable.
 *
 * @param {unknown} text
 * @returns {[number, number] | null}
 */
function parsePipVersion(text) {
  const match = /\bpip\s+(\d+)\.(\d+)/.exec(String(text || ''));
  return match ? [Number(match[1]), Number(match[2])] : null;
}

/**
 * pip ≥ 24.2 verifies TLS through the operating system's trust store
 * (`truststore`). On macOS that is the `trustd` service, which the Seatbelt
 * profile keeps closed — the library calls opening it a potential
 * exfiltration channel. `PIP_USE_DEPRECATED=legacy-certs` sends pip back to
 * its bundled certifi instead. Older pip rejects the value and aborts, hence
 * the version check (decision on #329).
 *
 * @param {unknown} version  `[major, minor]`, as `parsePipVersion` returns it
 */
function needsLegacyCerts(version) {
  if (!Array.isArray(version)) return false;
  const [major, minor] = version;
  return major > 24 || (major === 24 && minor >= 2);
}

/**
 * The runtime resolves its vendored helpers (the Linux seccomp binary, the
 * JVM proxy agent) relative to its own module. Inside a packaged app that is
 * a path into `app.asar`, which no external process can open. The files are
 * unpacked next to the archive (`asar.unpack` in package.json); this points
 * the configuration there.
 *
 * @template T
 * @param {T} filePath
 * @param {(candidate: string) => boolean} exists
 * @returns {T | string}
 */
function unpackedPath(filePath, exists) {
  if (typeof filePath !== 'string' || !/app\.asar[\\/]/.test(filePath)) return filePath;
  const candidate = filePath.replace(/app\.asar([\\/])/, 'app.asar.unpacked$1');
  return exists(candidate) ? candidate : filePath;
}

/**
 * Which packages a dependency error list names, in distribution terms.
 *
 * @param {unknown} errors
 */
function missingPackages(errors) {
  const text = (Array.isArray(errors) ? errors : []).join('\n').toLowerCase();
  /** @type {string[]} */
  const found = [];
  if (text.includes('bubblewrap') || text.includes('bwrap')) found.push('bubblewrap');
  if (text.includes('socat')) found.push('socat');
  if (text.includes('ripgrep') || /\brg\b/.test(text)) found.push('ripgrep');
  return found;
}

/**
 * The proxy consults one process-wide domain list per request; a per-call
 * configuration does not reach it (spike on #329). Runs with the same domain
 * set can share that list and run side by side — the common case is two runs
 * without any network. A run with a different set waits until the others are
 * done, so no run can ever reach a domain its card did not name. FIFO, so a
 * stream of same-set runs cannot starve a waiting one.
 */
function createDomainGate() {
  /** @type {string | null} */
  let activeKey = null;
  let active = 0;
  /** @type {Array<{ key: string, grant: (release: () => void) => void }>} */
  const waiting = [];

  function makeRelease() {
    let done = false;
    return () => {
      if (done) return;
      done = true;
      active -= 1;
      if (active === 0) activeKey = null;
      pump();
    };
  }

  function pump() {
    while (waiting.length > 0) {
      const next = waiting[0];
      if (active > 0 && next.key !== activeKey) return;
      waiting.shift();
      activeKey = next.key;
      active += 1;
      next.grant(makeRelease());
    }
  }

  /**
   * @param {string} key
   * @param {AbortSignal} [abortSignal]
   * @returns {Promise<() => void>}
   */
  function acquire(key, abortSignal) {
    return new Promise((resolve, reject) => {
      if (abortSignal?.aborted) {
        reject(abortError());
        return;
      }
      if (waiting.length === 0 && (active === 0 || key === activeKey)) {
        activeKey = key;
        active += 1;
        resolve(makeRelease());
        return;
      }
      /** @type {{ key: string, grant: (release: () => void) => void }} */
      const entry = { key, grant: () => {} };
      const onAbort = () => {
        const index = waiting.indexOf(entry);
        if (index < 0) return;
        waiting.splice(index, 1);
        reject(abortError());
        pump();
      };
      entry.grant = (release) => {
        abortSignal?.removeEventListener('abort', onAbort);
        resolve(release);
      };
      abortSignal?.addEventListener('abort', onAbort, { once: true });
      waiting.push(entry);
    });
  }

  return {
    acquire,
    snapshot: () => ({ activeKey, active, waiting: waiting.length }),
  };
}

function abortError() {
  const error = new Error('Aborted while waiting for the sandbox.');
  error.name = 'AbortError';
  return error;
}

/** A plain promise chain: one critical section at a time. */
function createMutex() {
  let tail = Promise.resolve();
  /**
   * @template T
   * @param {() => T | Promise<T>} fn
   * @returns {Promise<T>}
   */
  return function exclusive(fn) {
    const run = tail.then(fn, fn);
    tail = run.then(() => {}, () => {});
    return run;
  };
}

/**
 * The domains a run may reach: what its card named, and what sandbox cards opened.
 *
 * @param {unknown} allowedDomains
 * @param {{ hosts?: string[] } | null | undefined} grants
 */
function runDomains(allowedDomains, grants) {
  const domains = [...normalizeDomains(allowedDomains), ...grantedHosts(grants?.hosts)];
  return [...new Set([...domains, ...sshFallbacksFor(domains)])];
}

/**
 * Where git's SSH goes when a network blocks port 22 (#1598): the port-443
 * endpoint of the same service, with the same host keys. `ssh-proxy.pl` and
 * `ssh-relay.sh` carry the same table; whoever may reach the one may reach
 * the other, without a second card.
 */
const SSH_FALLBACKS = Object.freeze([
  Object.freeze({ host: 'github.com', port: 22, fallbackHost: 'ssh.github.com', fallbackPort: 443 }),
  Object.freeze({ host: 'gitlab.com', port: 22, fallbackHost: 'altssh.gitlab.com', fallbackPort: 443 }),
]);

/**
 * The fallback endpoints the allowed patterns open along with their host.
 *
 * @param {string[]} patterns
 * @returns {string[]}
 */
function sshFallbacksFor(patterns) {
  return SSH_FALLBACKS
    .filter((f) => patterns.some((pattern) => matchesHostPattern(pattern, f.host, f.port)))
    .map((f) => `${f.fallbackHost}:${f.fallbackPort}`);
}

/**
 * The host and port a fallback endpoint stands in for, or null.
 *
 * @param {string} host
 * @param {number} port
 * @returns {{ host: string, port: number } | null}
 */
function sshFallbackPrimary(host, port) {
  const f = SSH_FALLBACKS.find((entry) => entry.fallbackHost === host && entry.fallbackPort === port);
  return f ? { host: f.host, port: f.port } : null;
}

/**
 * `pypi.org:443`, `*.pytorch.org` or `pypi.org` against one destination.
 *
 * @param {string} pattern
 * @param {string} host
 * @param {number} port
 */
function matchesHostPattern(pattern, host, port) {
  const m = /^(.*?)(?::(\d+))?$/.exec(pattern);
  if (!m) return false;
  if (m[2] !== undefined && Number(m[2]) !== port) return false;
  return m[1].startsWith('*.') ? host.endsWith(m[1].slice(1)) : host === m[1];
}

/**
 * What a card may offer for a connection (#792): exactly the host and port,
 * and every host of the domain above it where that is one program's domain.
 * Nothing for a destination that is not a host Snotra can name.
 *
 * @param {unknown} host
 * @param {number} port
 * @returns {string[]}
 */
function networkGrantOptions(host, port) {
  const h = String(host || '').toLowerCase();
  if (!Number.isInteger(port) || port < 1 || port > 65535) return [];
  const exact = `${h}:${port}`;
  if (grantedHosts([exact]).length === 0) return [];
  const wider = widerHost(h);
  return wider ? [exact, wider] : [exact];
}

/**
 * One run as the network prompt sees it (#792): what the user allowed for it
 * while it ran, whether they turned one of its connections down, and the
 * connections waiting for an answer. One question at a time per run: a
 * second host waits until the first is answered, and is not asked about at
 * all when that answer covers it. After a denial nothing more is asked —
 * the user said no to this command's network.
 *
 * `onNetworkAsk(request, { signal })` puts the question to the user and
 * resolves to `{ outcome: 'allowed', pattern }`, `{ outcome: 'denied' }` or
 * anything else for "not answered". `signal` aborts once the command's
 * process has ended; a question still open then goes back unanswered, and
 * the card after the run takes it up.
 *
 * @param {{ key?: string, domains?: string[], onNetworkAsk?: import('./sandboxed-spawn').NetworkAsk|null,
 *   readOutput?: (() => { stdout?: string, stderr?: string } | null) | null }} [run]
 */
function createLiveRun({ key, domains = [], onNetworkAsk = null, readOutput = null } = {}) {
  /** @type {string[]} */
  const allowed = [];
  let denied = false;
  let closed = false;
  /** @type {Map<string, Promise<boolean>>} */
  const waiting = new Map();
  const ended = new AbortController();
  const endedPromise = new Promise((_, reject) => {
    ended.signal.addEventListener('abort', () => reject(new Error('The command has ended.')), { once: true });
  });
  endedPromise.catch(() => {});
  let queue = Promise.resolve();

  /**
   * @param {string} host
   * @param {number} port
   * @returns {boolean | undefined}
   */
  const decided = (host, port) => {
    if (allowed.some((pattern) => matchesHostPattern(pattern, host, port))) return true;
    // A card that allowed github.com:22 allowed its port-443 stand-in (#1598).
    const primary = sshFallbackPrimary(host, port);
    if (primary && allowed.some((pattern) => matchesHostPattern(pattern, primary.host, primary.port))) return true;
    return denied ? false : undefined;
  };

  /**
   * @param {string} host
   * @param {number} port
   * @param {number} since
   * @returns {Promise<boolean>}
   */
  async function put(host, port, since) {
    const known = decided(host, port);
    if (known !== undefined) return known;
    if (ended.signal.aborted) throw new Error('The command has ended.');
    const options = networkGrantOptions(host, port);
    if (options.length === 0) throw new Error('This destination cannot be allowed.');
    /** @type {{ stdout?: string, stderr?: string } | null} */
    let output = null;
    try { output = readOutput?.() || null; } catch { output = null; }
    const request = {
      host,
      port,
      target: `${host}:${port}`,
      allow: options,
      domains: [...domains, ...allowed],
      waitedMs: Date.now() - since,
      stdout: String(output?.stdout || ''),
      stderr: String(output?.stderr || ''),
    };
    // A handler that does not listen for the end must not hold the run.
    if (typeof onNetworkAsk !== 'function') throw new Error('Nobody to ask.');
    const answer = await Promise.race([onNetworkAsk(request, { signal: ended.signal }), endedPromise]);
    if (answer?.outcome === 'allowed') {
      allowed.push(options.includes(answer.pattern) ? answer.pattern : options[0]);
      return true;
    }
    if (answer?.outcome === 'denied') {
      denied = true;
      return false;
    }
    throw new Error('The connection was not answered.');
  }

  return {
    key,
    get closed() { return closed; },
    /**
     * @param {string} host
     * @param {number} port
     * @returns {Promise<boolean>}
     */
    ask(host, port) {
      const known = decided(host, port);
      if (known !== undefined) return Promise.resolve(known);
      if (closed || typeof onNetworkAsk !== 'function') return Promise.reject(new Error('Nobody to ask.'));
      const id = `${host}:${port}`;
      const open = waiting.get(id);
      if (open) return open;
      const since = Date.now();
      const asked = queue.then(() => put(host, port, since));
      queue = asked.then(() => {}, () => {});
      waiting.set(id, asked);
      const forget = () => { if (waiting.get(id) === asked) waiting.delete(id); };
      asked.then(forget, forget);
      return asked;
    },
    /**
     * The command's process has ended: what still waits goes back
     * unanswered, and the runtime records it as refused — under this run's
     * command key, before its violations are read.
     */
    async close() {
      closed = true;
      if (waiting.size === 0) return;
      ended.abort();
      await Promise.allSettled([...waiting.values()]);
      await new Promise((resolve) => setImmediate(resolve));
    },
    end() {
      closed = true;
      ended.abort();
    },
  };
}

/**
 * @param {object} deps
 * @param {string} [deps.platform]
 * @param {typeof import('os')} deps.os
 * @param {typeof import('path')} deps.path
 * @param {typeof import('fs/promises')} deps.fs
 * @param {(p: string) => boolean} [deps.existsSync]
 * @param {typeof import('child_process').spawn} deps.spawn
 * @param {() => any} [deps.loadRuntime]  returns the sandbox-runtime module
 * @param {string} [deps.userDataPath]    Snotra's settings and key storage
 * @param {() => Promise<string>} [deps.readShellPath]   PATH from the profile (#111)
 * @param {() => Promise<string>} [deps.readPythonCommand]  interpreter for the pip check
 * @param {NodeJS.ProcessEnv} [deps.env]
 * @param {number} [deps.violationSettleMs]  how long a finished run waits for late violations
 * @param {number} [deps.monitorStartMs]  how long detection waits for the macOS monitor's own check (#1633)
 * @param {number} [deps.monitorWaitMs]  how long a run that reports a refusal waits, at most, for the
 *   macOS monitor to catch up with it (#1633)
 * @param {string[]} [deps.protectedWritePaths]  folders a run may never write (#548, #650)
 * @param {(workspaceRoot: string) => Promise<string[]>} [deps.readScriptPaths]
 *   the helper scripts with an allowance in a workspace (#1418), kept unwritable for every run
 * @param {() => Promise<string[]>} [deps.readInterpreterPaths]
 *   every Python interpreter set in the settings, each workspace's own included (#1582), kept
 *   unwritable like a helper script: Snotra starts it outside the sandbox to ask its version
 * @param {string} [deps.sshProxyScript]  the SSH tunnel helper (#932)
 * @param {string} [deps.sshRelayScript]  the SSH relay's launcher, Linux (#1155)
 * @param {string} [deps.sshRelayClientScript]  git's SSH command for the relay, Linux (#1155)
 */
function createSandboxService({
  platform = process.platform,
  os,
  path,
  fs,
  existsSync = () => false,
  spawn,
  loadRuntime = () => require('@anthropic-ai/sandbox-runtime'),
  userDataPath = '',
  readShellPath = async () => '',
  readPythonCommand = async () => 'python3',
  env = process.env,
  // The Seatbelt monitor reads `log stream` in a child process, so a refusal
  // can still be on its way when the run's process has closed (#792). In
  // practice it is there already; the wait is a margin, not a measurement.
  violationSettleMs = platform === 'darwin' ? 100 : 0,
  // How far behind the monitor may be is not a fixed time (#1633): a run
  // waits for the monitor's own check instead, and these only bound it.
  monitorStartMs = 5_000,
  monitorWaitMs = 10_000,
  /**
   * Folders a run may never write, even when the open folder contains them:
   * the global skill folders (#548, #650). Opened as `~`, the workspace would
   * otherwise make them writable for every command.
   */
  protectedWritePaths = [],
  readScriptPaths = async () => [],
  readInterpreterPaths = async () => [],
  /** The SSH tunnel helper (#932); unpacked next to app.asar in a build, see package.json. */
  sshProxyScript = path.join(__dirname, SSH_PROXY_SCRIPT),
  /** The SSH relay (#1155); unpacked next to app.asar in a build, like the tunnel helper. */
  sshRelayScript = path.join(__dirname, SSH_RELAY_SCRIPT),
  sshRelayClientScript = path.join(__dirname, SSH_RELAY_CLIENT_SCRIPT),
}) {
  /** @type {{ status: string, reason?: string, platform?: string, missing?: string[], detail?: string }} */
  let state = { status: 'unknown' };
  /** @type {any} */
  let runtime = null;
  let pipLegacyCerts = false;
  /** @type {ReturnType<typeof runDetection> | null} */
  let detection = null;
  const gate = createDomainGate();
  const exclusive = createMutex();
  /** Runs between `prepare()` and `release()`, by command key (#792). */
  const liveRuns = new Map();
  /** Whether the macOS monitor's own check came through at detection (#1633). */
  let monitorVerified = false;
  /** Checks of the monitor so far, for a key of their own each. */
  let monitorChecks = 0;

  /**
   * The runtime's question about a connection that matches no rule (#792).
   * The proxy holds the connection until this resolves. Which command opened
   * it comes as `encodedCommand` — passed on by a one-line patch of the
   * runtime (scripts/patch-sandbox-runtime.js). Without that key, or for a
   * command no longer running, nobody is asked and the connection is refused
   * — the runtime records it under the command it came from, and the card
   * after that command's run offers it with a retry. Guessing from the runs
   * in flight could put one chat's connection on another chat's card.
   */
  /** @param {{ host?: string, port?: number, encodedCommand?: string }} [request] */
  async function askNetwork({ host, port, encodedCommand } = {}) {
    const run = liveRuns.get(decodeCommandKey(encodedCommand));
    if (!run || run.closed) throw new Error('This connection belongs to no running command.');
    return run.ask(String(host || '').toLowerCase(), Number(port));
  }

  function vendorPaths() {
    const out = {};
    try {
      const root = path.dirname(path.dirname(require.resolve('@anthropic-ai/sandbox-runtime')));
      const jar = path.join(root, 'vendor', 'java-proxy-agent', 'srt-proxy-agent.jar');
      const resolvedJar = unpackedPath(jar, existsSync);
      if (resolvedJar !== jar) out.javaAgentJarPath = resolvedJar;
      if (platform === 'linux') {
        const arch = process.arch === 'arm64' ? 'arm64' : 'x64';
        const seccomp = path.join(root, 'vendor', 'seccomp', arch, 'apply-seccomp');
        const resolvedSeccomp = unpackedPath(seccomp, existsSync);
        if (resolvedSeccomp !== seccomp) out.seccomp = { applyPath: resolvedSeccomp };
      }
    } catch {
      /* not resolvable (tests with a fake runtime) — the defaults apply */
    }
    return out;
  }

  /**
   * The tunnel helper for git over SSH, or null where it does not apply: off
   * macOS (on Linux the runtime's socat sends the credentials itself), or
   * without Perl — then the runtime's own route stays and `annotate()` says
   * why it fails (#932).
   */
  function sshTunnel() {
    if (platform !== 'darwin') return null;
    const script = unpackedPath(sshProxyScript, existsSync);
    return existsSync(SSH_PERL) && existsSync(script) ? script : null;
  }

  /** The ssh-agent's socket, for a run's SSH to sign in with (#932). */
  function agentSocket() {
    if (!platformSupports(platform, PLATFORM_CAPABILITIES.SANDBOX_GIT_SSH)) return null;
    const socket = env?.SSH_AUTH_SOCK;
    return typeof socket === 'string' && path.isAbsolute(socket) ? socket : null;
  }

  /**
   * The SSH relay's two scripts, or null where it does not apply: off Linux,
   * or without an agent — then nothing could sign in through it, and git's
   * SSH takes the runtime's own route, which fails the same way and gets the
   * same note (#1155).
   *
   * @returns {{ launcher: string, client: string } | null}
   */
  function sshRelay() {
    if (platform !== 'linux' || !agentSocket()) return null;
    const launcher = unpackedPath(sshRelayScript, existsSync);
    const client = unpackedPath(sshRelayClientScript, existsSync);
    return existsSync(launcher) && existsSync(client) ? { launcher, client } : null;
  }

  /**
   * ssh tries its key files before it asks the agent, and the sandbox refuses
   * them every time (#932). That is the design, not something to offer on a
   * card: the private keys stay closed, the agent signs, and a failed sign-in
   * is explained by `annotateSsh()`. Only ssh's own reads inside `~/.ssh`;
   * any other program reaching for them still shows up. Seatbelt's lines
   * only: on Linux the kernel reports writes, not reads, and the relay's ssh
   * runs outside the observed filter (#1155).
   */
  /** @param {string} line */
  function isExpectedSshRead(line) {
    if (!platformSupports(platform, PLATFORM_CAPABILITIES.SANDBOX_GIT_SSH)) return false;
    const v = parseViolationLine(line);
    return v?.kind === 'read' && v.process === 'ssh' && isPathInside(path, path.join(os.homedir(), '.ssh'), v.target);
  }

  const expandHome = (/** @type {string} */ p) => (p === '~' ? os.homedir() : p.startsWith('~/') ? path.join(os.homedir(), p.slice(2)) : p);
  const around = (/** @type {string} */ a, /** @type {string} */ b) => isPathInside(path, a, b) || isPathInside(path, b, a);

  /**
   * Whether a write the sandbox refused may be allowed on its card (#792).
   * Never the root, the home folder or anything above it, nothing in or
   * around Snotra's own storage, the protected locations or the global skill
   * folders — the same lines a program allowance may not cross (#408), and
   * ones a model must not get a user to cross by a convincing error message.
   *
   * @param {unknown} target
   */
  function isGrantableWritePath(target) {
    if (typeof target !== 'string' || !path.isAbsolute(target)) return false;
    const p = path.resolve(target);
    if (p === path.parse(p).root || isPathInside(path, p, os.homedir()) || isAlwaysUnwritable(p)) return false;
    const guarded = [userDataPath, ...sensitiveReadPaths({ platform, userDataPath }), ...protectedWritePaths]
      .filter((entry) => typeof entry === 'string' && entry)
      .map((entry) => path.resolve(expandHome(entry)));
    return !guarded.some((guard) => around(guard, p) || around(guard, privateAlias(p)));
  }

  /**
   * Whether a refused read may be allowed: a protected location may be
   * opened for a run, Snotra's own storage never — the keys of its providers
   * stay in the app, whatever the user is asked.
   */
  /** @param {unknown} target */
  function isGrantableReadPath(target) {
    if (typeof target !== 'string' || !path.isAbsolute(target)) return false;
    const p = path.resolve(target);
    if (p === path.parse(p).root || isPathInside(path, p, os.homedir())) return false;
    if (!userDataPath) return true;
    const own = path.resolve(userDataPath);
    return !around(own, p) && !around(own, privateAlias(p));
  }

  const exists = (/** @type {string} */ p) => fs.stat(p).then(() => true, () => false);

  /**
   * The targets of observed `mkdir` attempts that are folders already (#792).
   *
   * @param {string[]} lines
   */
  async function foldersThatExist(lines) {
    /** @type {Set<string>} */
    const targets = new Set();
    for (const line of lines) {
      const parsed = parseViolationLine(line);
      if (parsed?.observed && /^mkdir/.test(parsed.operation)) targets.add(parsed.target);
      if (targets.size >= 200) break;
    }
    /** @type {Set<string>} */
    const out = new Set();
    for (const target of targets) {
      const stat = await fs.stat(target).catch(() => null);
      if (stat && (typeof stat.isDirectory !== 'function' || stat.isDirectory())) out.add(target);
    }
    return out;
  }

  /**
   * What the card may offer for each blocked resource (#792): the path
   * itself and, for a write, the folder one level up. An entry without
   * options can only be shown, not allowed.
   *
   * bubblewrap can only open a path that exists. On Linux a missing path is
   * therefore offered only when the program was making it a folder — Snotra
   * creates it before the retry — and a file that does not exist yet is
   * offered as the folder it was to go into.
   */
  /** @param {import('./sandbox-violations').ViolationEntry} entry */
  async function grantOptions(entry) {
    if (entry.kind === 'write') {
      // No folder around it would help: the runtime refuses it inside any.
      if (isAlwaysUnwritable(entry.target)) return [];
      let target = entry.target;
      const makesFolder = entry.folder === true
        || (Array.isArray(entry.operations) && entry.operations.some((op) => /^mkdir/.test(op)));
      if (platform === 'linux' && !makesFolder && !(await exists(target))) target = path.dirname(target);
      const wider = widerFolder(target, os.homedir());
      /**
       * @param {string | null} p
       * @param {number} i
       * @param {Array<string | null>} all
       * @returns {p is string}
       */
      const offered = (p, i, all) => !!p && isGrantableWritePath(p) && all.indexOf(p) === i;
      return [target, wider].filter(offered);
    }
    if (entry.kind === 'read') {
      // The folder one level up as well (#1538), as a write already has it:
      // the exact file is often no use as a lasting entry — a keychain file
      // is named afresh each time — while its folder is.
      const wider = widerFolder(entry.target, os.homedir());
      return [entry.target, wider].filter(
        /**
         * @param {string | null} p
         * @param {number} i
         * @param {Array<string | null>} all
         * @returns {p is string}
         */
        (p, i, all) => !!p && isGrantableReadPath(p) && all.indexOf(p) === i
      );
    }
    // A connection nobody could be asked about while it waited (#792); one
    // the user turned down is not offered again.
    if (entry.kind === 'network' && entry.reason === NETWORK_REASONS.NOT_ALLOWED) {
      const m = /^(.+):(\d{1,5})$/.exec(entry.target);
      return m ? networkGrantOptions(m[1], Number(m[2])) : [];
    }
    return [];
  }

  /**
   * On Linux, the granted folders that do not exist yet are made before the run (see grantOptions).
   *
   * @param {{ writePaths?: string[] } | null | undefined} grants
   */
  async function makeGrantedFolders(grants) {
    if (platform !== 'linux' || !Array.isArray(grants?.writePaths)) return;
    for (const folder of grants.writePaths.filter(isGrantableWritePath)) {
      if (!(await exists(folder))) await fs.mkdir(folder, { recursive: true }).catch(() => {});
    }
  }

  /**
   * What no run may write because a helper script with an allowance lives
   * there (#1418): the script's folder, so that neither the script nor a
   * module it loads from beside it can be swapped by a run — or the script
   * alone where its folder is the open folder itself or holds it. Only what a
   * writable folder contains needs the rule; the rest is closed anyway.
   *
   * @param {unknown} scriptPaths
   * @param {string[]} allowWrite
   * @returns {string[]}
   */
  function guardedScriptPaths(scriptPaths, allowWrite) {
    /** @type {string[]} */
    const out = [];
    for (const script of Array.isArray(scriptPaths) ? scriptPaths : []) {
      if (typeof script !== 'string' || !path.isAbsolute(script)) continue;
      const folder = path.dirname(script);
      const guard = allowWrite.some((dir) => isPathInside(path, folder, dir)) ? script : folder;
      if (allowWrite.some((dir) => isPathInside(path, dir, guard)) && !out.includes(guard)) out.push(guard);
    }
    return out;
  }

  /**
   * The complete runtime configuration for one run. A program allowance
   * (#408) adds its folders to the writable ones, its read folders to the
   * readable ones (#1538) and, on macOS only, opens the trust service for
   * certificate checks.
   *
   * @param {{ workspaceRoot?: string, runTmp?: string, allowedDomains?: string[], extraWritePaths?: string[],
   *   extraReadPaths?: string[], weakerNetworkIsolation?: boolean,
   *   grants?: { writePaths?: string[], readPaths?: string[], hosts?: string[] } | null,
   *   scriptPaths?: string[] }} [request]
   */
  function buildConfig({
    workspaceRoot = '',
    runTmp = '',
    allowedDomains = [],
    extraWritePaths = [],
    extraReadPaths = [],
    weakerNetworkIsolation = false,
    grants = null,
    scriptPaths = [],
  } = {}) {
    // What the user allowed on a sandbox card (#792), checked again here: the
    // card offered only grantable paths, and nothing else gets through.
    const grantedWrites = (Array.isArray(grants?.writePaths) ? grants.writePaths : []).filter(isGrantableWritePath);
    const grantedReads = (Array.isArray(grants?.readPaths) ? grants.readPaths : []).filter(isGrantableReadPath);
    // A program allowance's read folders (#1538), held to the same line as a
    // card's: a location with credentials may be opened for this one program,
    // the home folder and Snotra's own storage never. The store checks them
    // when they are saved; this is the second line, as for the card's.
    const allowanceReads = (Array.isArray(extraReadPaths) ? extraReadPaths : []).filter(isGrantableReadPath);
    const allowWrite = [workspaceRoot, runTmp, ...(Array.isArray(extraWritePaths) ? extraWritePaths : []), ...grantedWrites]
      .filter((p, index, all) => typeof p === 'string' && p && all.indexOf(p) === index);
    // A protected folder is denied only where a writable folder contains it —
    // elsewhere it is not writable anyway, and on Linux the runtime would
    // mount /dev/null over a missing one for every run. A program allowance
    // that names the folder itself, or a folder inside it, is the user's
    // explicit decision and wins; the open folder merely containing it does
    // not (#650).
    const extras = Array.isArray(extraWritePaths) ? extraWritePaths.filter((p) => typeof p === 'string' && p) : [];
    const protectedPaths = (Array.isArray(protectedWritePaths) ? protectedWritePaths : [])
      .filter((p) => typeof p === 'string' && p)
      .filter((p) => allowWrite.some((dir) => isPathInside(path, dir, p)))
      .filter((p) => !extras.some((extra) => isPathInside(path, p, extra)));
    const scriptGuards = guardedScriptPaths(scriptPaths, allowWrite);
    // Git over SSH (#932): the agent signs, ssh reads only what is no secret.
    // macOS opens the agent's socket to the run; on Linux only the relay
    // outside the seccomp filter can use it (#1155), and it needs the socket
    // visible where a protected folder would hide it.
    const socket = agentSocket();
    const relay = sshRelay();
    const deniedReads = sensitiveReadPaths({ platform, userDataPath }).map((p) => path.resolve(expandHome(p)));
    const hiddenSocket = relay && socket && deniedReads.some((denied) => isPathInside(path, denied, socket)) ? [socket] : [];
    const trustServices = platform === 'darwin' && weakerNetworkIsolation === true;
    const allowRead = [
      ...grantedReads,
      ...allowanceReads,
      // Without an agent too: an unknown host is then not what SSH reports.
      ...(platformSupports(platform, PLATFORM_CAPABILITIES.SANDBOX_GIT_SSH) ? sshReadPaths(os.homedir()) : []),
      ...hiddenSocket,
    ];
    return {
      // Hosts a sandbox card opened (#792) join the domains the call named.
      network: {
        allowedDomains: runDomains(allowedDomains, grants),
        deniedDomains: [],
        ...(socket && platform === 'darwin' ? { allowUnixSockets: [socket] } : {}),
        // The certificate check of a program allowance: trustd.agent below,
        // and the service Apple's libcurl falls back to (#1398).
        ...(trustServices ? { allowMachLookup: [...TRUST_EVALUATION_SERVICES] } : {}),
      },
      filesystem: {
        denyRead: sensitiveReadPaths({ platform, userDataPath }),
        ...(allowRead.length ? { allowRead: [...new Set(allowRead)] } : {}),
        allowWrite,
        denyWrite: [...DENY_WRITE_DEFAULTS, ...protectedPaths, ...scriptGuards],
      },
      ...(trustServices ? { enableWeakerNetworkIsolation: true } : {}),
      ...vendorPaths(),
    };
  }

  /**
   * Environment additions for a run: caches into its temp dir, pip's CA.
   * TMPDIR is not among them — the runtime overrides it inside the sandbox,
   * see `prepare()`.
   *
   * @param {string} [runTmp]
   * @param {string} [relayLauncher]  the SSH relay's launcher on Linux (#1155)
   */
  function runEnv(runTmp = '', relayLauncher = '') {
    /** @type {Record<string, string>} */
    const extra = {
      PIP_CACHE_DIR: path.join(runTmp, 'cache', 'pip'),
      npm_config_cache: path.join(runTmp, 'cache', 'npm'),
      XDG_CACHE_HOME: path.join(runTmp, 'cache'),
    };
    if (pipLegacyCerts) extra.PIP_USE_DEPRECATED = 'legacy-certs';
    // Read by the patched runtime's inner script, before the run starts (#1155).
    if (relayLauncher) extra.SNOTRA_SSH_RELAY = relayLauncher;
    return extra;
  }

  /**
   * @param {string} command
   * @param {string[]} args
   * @param {{ cwd: string, childEnv: NodeJS.ProcessEnv, timeoutMs: number }} options
   * @returns {Promise<{ code: number | null, out: string, err: string }>}
   */
  function spawnAndWait(command, args, { cwd, childEnv, timeoutMs }) {
    return new Promise((resolve) => {
      /** @type {import('child_process').ChildProcess} */
      let child;
      try {
        child = spawn(command, args, { cwd, env: childEnv, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
      } catch (e) {
        resolve({ code: null, out: '', err: e?.message || 'spawn failed' });
        return;
      }
      let out = '';
      let err = '';
      const timer = setTimeout(() => {
        const { pid } = child;
        try {
          if (pid === undefined) throw new Error('no process id');
          process.kill(-pid, 'SIGKILL');
        } catch { try { child.kill('SIGKILL'); } catch { /* gone */ } }
      }, timeoutMs);
      child.stdout?.on('data', (c) => { out += String(c); });
      child.stderr?.on('data', (c) => { err += String(c); });
      child.on('error', (e) => { clearTimeout(timer); resolve({ code: null, out, err: err || e?.message || '' }); });
      child.on('close', (code) => { clearTimeout(timer); resolve({ code, out, err }); });
    });
  }

  /**
   * Whether the macOS violation monitor has caught up (#1633). Has Seatbelt
   * refuse a write of its own — a command under a key of its own, with
   * nothing writable — and resolves true once that refusal has come through
   * the monitor. `log stream` hands refusals over in the order the kernel
   * reported them, so by then every refusal of a run whose process had
   * already closed has come too, however far behind the stream was. Tries
   * again, with growing pauses, in case a check got lost; false at
   * `deadline`, on `signal`, or when no check can be made.
   *
   * @param {number} deadline  a `Date.now()` value
   * @param {AbortSignal} [signal]
   * @returns {Promise<boolean>}
   */
  async function monitorCaughtUp(deadline, signal) {
    const manager = runtime?.SandboxManager;
    if (platform !== 'darwin' || !manager) return false;
    let arrived = false;
    let wake = () => {};
    const done = () => arrived || signal?.aborted || Date.now() >= deadline;
    signal?.addEventListener('abort', () => wake(), { once: true });
    /** @type {{ stop: () => void }[]} */
    const collectors = [];
    try {
      for (let pauseMs = MONITOR_CHECK_RETRY_MS; !done(); pauseMs *= 2) {
        monitorChecks += 1;
        const key = `${MONITOR_CHECK_KEY}${process.pid}-${monitorChecks}`;
        // Listening before the check runs, so its refusal cannot come first.
        const collector = collectViolations(manager, key, { onLine: () => { arrived = true; wake(); } });
        if (!collector) return false;
        collectors.push(collector);
        const target = path.join(os.tmpdir(), `${MONITOR_CHECK_FILE}${process.pid}-${monitorChecks}`);
        const wrapped = await exclusive(() => manager.wrapWithSandbox(`echo > ${quoteArgv([target])}`, '/bin/sh', {
          network: { allowedDomains: [], deniedDomains: [] },
          filesystem: { denyRead: [], allowWrite: [], denyWrite: [] },
        }, undefined, { commandId: key, commandText: 'Snotra checks its sandbox monitor', snotraNetwork: {} }));
        const result = await spawnAndWait('/bin/sh', ['-c', wrapped], {
          cwd: os.tmpdir(), childEnv: env, timeoutMs: Math.max(1_000, deadline - Date.now()),
        });
        if (result.code === 0) {
          // The write went through: nothing to wait for, and nothing to leave behind.
          await fs.rm(target, { force: true }).catch(() => { /* an empty file in the temp folder, at worst */ });
          return false;
        }
        if (done()) break;
        await new Promise((/** @type {(value?: unknown) => void} */ resolve) => {
          wake = () => resolve();
          setTimeout(resolve, Math.max(0, Math.min(pauseMs, deadline - Date.now())));
        });
      }
      return arrived;
    } catch {
      // No check could be made (a runtime shut down, a wrap that failed): the
      // caller keeps its fixed wait, which is the answer to that.
      return false;
    } finally {
      for (const collector of collectors) collector.stop();
    }
  }

  /**
   * `monitorCaughtUp`, remembering a check that came through.
   *
   * @param {number} deadline
   * @param {AbortSignal} [signal]
   */
  async function checkMonitor(deadline, signal) {
    const caught = await monitorCaughtUp(deadline, signal);
    if (caught) monitorVerified = true;
    return caught;
  }

  async function shellEnv() {
    const shellPath = String((await readShellPath()) || '').trim();
    return shellPath ? { ...env, PATH: shellPath } : env;
  }

  /**
   * pip version of the interpreter the tools will use — macOS only. Asked
   * inside the sandbox, after the self-test (#1582): `-m pip` starts the
   * interpreter with its site-packages, whose `.pth` files run code, and a
   * workspace's own interpreter keeps its site-packages where every sandboxed
   * run may write.
   */
  async function detectPipLegacyCerts() {
    if (platform !== 'darwin') return false;
    let dir = '';
    try {
      const python = String((await readPythonCommand()) || '').trim() || 'python3';
      dir = await fs.mkdtemp(path.join(os.tmpdir(), 'snotra-pip-check-'));
      const prepared = await prepare({
        command: quoteArgv([python, '-m', 'pip', '--version']), runTmp: dir, allowedDomains: [], skipDetect: true,
      });
      if (!prepared) return false;
      try {
        const result = await spawnAndWait(prepared.command, prepared.args, {
          cwd: dir,
          childEnv: { ...(await shellEnv()), ...prepared.env },
          timeoutMs: LIMITS.PIP_PROBE_TIMEOUT_MS,
        });
        return result.code === 0 && needsLegacyCerts(parsePipVersion(result.out));
      } finally {
        prepared.release();
      }
    } catch {
      // No answer is an answer: pip keeps its own certificates.
      return false;
    } finally {
      if (dir) await fs.rm(dir, { recursive: true, force: true }).catch(() => { /* a leftover temp folder, nothing more */ });
    }
  }

  /**
   * Runs two commands through the real sandbox: one that must succeed and
   * one that must be refused. Both halves matter — on Ubuntu 24.04 "refused"
   * alone would pass because nothing runs at all.
   */
  async function selfTest() {
    const base = await fs.mkdtemp(path.join(os.tmpdir(), 'snotra-sandbox-selftest-'));
    const allowed = path.join(base, 'allowed');
    const outside = path.join(base, 'outside');
    await fs.mkdir(allowed);
    await fs.mkdir(outside);
    const probeFile = path.join(outside, 'probe.txt');
    try {
      const attempt = async (/** @type {string} */ command) => {
        const prepared = await prepare({ command, workspaceRoot: '', runTmp: allowed, allowedDomains: [], skipDetect: true });
        // Only a run that skips the detection can come back unwrapped, and this one does.
        if (!prepared) throw new Error('The self-test could not be wrapped.');
        try {
          return await spawnAndWait(prepared.command, prepared.args, {
            cwd: allowed,
            childEnv: { ...env, ...prepared.env },
            timeoutMs: LIMITS.SELF_TEST_TIMEOUT_MS,
          });
        } finally {
          prepared.release();
        }
      };
      const ok = await attempt(`echo ok > ${quoteArgv([path.join(allowed, 'ok.txt')])}`);
      if (ok.code !== 0) {
        return { ok: false, detail: firstLine(ok.err) || `exit ${ok.code}` };
      }
      const denied = await attempt(`echo x > ${quoteArgv([probeFile])}`);
      const leaked = await fs.stat(probeFile).then(() => true, () => false);
      if (denied.code === 0 || leaked) {
        return { ok: false, detail: 'A write outside the allowed folders was not refused.' };
      }
      return { ok: true };
    } finally {
      await fs.rm(base, { recursive: true, force: true }).catch(() => {});
    }
  }

  async function runDetection() {
    if (!platformSupports(platform, PLATFORM_CAPABILITIES.EXECUTION_SANDBOX)) {
      state = { status: 'unavailable', reason: SANDBOX_REASONS.PLATFORM, platform };
      return describe();
    }
    try {
      runtime = loadRuntime();
    } catch (e) {
      state = { status: 'unavailable', reason: SANDBOX_REASONS.START, platform, detail: firstLine(e?.message) };
      return describe();
    }
    const manager = runtime.SandboxManager;
    /** @type {{ errors?: string[] }} */
    let deps;
    try {
      deps = manager.checkDependencies();
    } catch (e) {
      deps = { errors: [e?.message || 'dependency check failed'] };
    }
    if (Array.isArray(deps?.errors) && deps.errors.length > 0) {
      const missing = missingPackages(deps.errors);
      state = {
        status: 'unavailable',
        reason: missing.length > 0 ? SANDBOX_REASONS.DEPENDENCIES : SANDBOX_REASONS.START,
        platform,
        missing,
        detail: firstLine(deps.errors.join('; ')),
      };
      return describe();
    }
    try {
      // With the monitor, refused writes and reads are recorded per run, not
      // only refused connections (#792): Seatbelt's log on macOS, the seccomp
      // observer on Linux. With the callback, a connection to a host outside
      // the run's domains waits for the user instead of failing at once.
      await manager.initialize(buildConfig({}), askNetwork, true);
    } catch (e) {
      state = { status: 'unavailable', reason: SANDBOX_REASONS.START, platform, detail: firstLine(e?.message) };
      return describe();
    }
    state = { status: 'testing', platform };
    const result = await selfTest().catch((e) => ({ ok: false, detail: firstLine(e?.message) }));
    if (!result.ok) {
      state = { status: 'unavailable', reason: SANDBOX_REASONS.SELF_TEST, platform, detail: result.detail };
      await manager.reset?.().catch?.(() => {});
      return describe();
    }
    // No run starts before the macOS monitor is seen to deliver (#1633): a
    // refusal made before `log stream` is listening is lost for good. Only a
    // monitor seen to work is waited for past the fixed time behind a run.
    [pipLegacyCerts] = await Promise.all([
      detectPipLegacyCerts(),
      checkMonitor(Date.now() + monitorStartMs),
    ]);
    state = { status: 'isolated', platform };
    return describe();
  }

  /** Detection runs once per app start, like the shell detection (#111). */
  function detect() {
    if (!detection) detection = runDetection();
    return detection;
  }

  function describe() {
    return {
      isolated: state.status === 'isolated',
      status: state.status,
      reason: state.reason || '',
      platform: state.platform || platform,
      missing: Array.isArray(state.missing) ? [...state.missing] : [],
      detail: state.detail || '',
      pipLegacyCerts,
    };
  }

  /**
   * Wraps one command. Returns what to spawn — `/bin/sh -c <wrapped>` plus
   * environment additions — or null when the run is not isolated. The caller
   * must call `release()` once its process has closed; until then the
   * domain allowance of this run stays in force.
   *
   * @param {object} [request]
   * @param {string} [request.command]   a complete shell command line; without one nothing runs
   * @param {string} [request.workspaceRoot]
   * @param {string} [request.runTmp]    the run's own temp directory
   * @param {string[]} [request.allowedDomains]
   * @param {string[]} [request.extraWritePaths]  a program allowance's folders (#408)
   * @param {string[]} [request.extraReadPaths]  a program allowance's read folders (#1538)
   * @param {boolean} [request.weakerNetworkIsolation]  a program allowance's trustd (#408)
   * @param {Record<string, string>} [request.extraEnv]  a program allowance's plain variables (#1554)
   * @param {{writePaths?: string[], readPaths?: string[], hosts?: string[]} | null} [request.grants]  allowed on a sandbox card (#792)
   * @param {string} [request.commandId]
   * @param {string} [request.commandText]  what the user sees, for violations
   * @param {import('./sandboxed-spawn').NetworkAsk | null} [request.onNetworkAsk]
   *   asks the user about a connection while the command waits (#792); without it nobody is asked
   * @param {(() => {stdout: string, stderr: string} | null) | null} [request.readOutput]  what the command printed so far
   * @param {AbortSignal} [request.abortSignal]
   * @param {boolean} [request.skipDetect]  the self-test, which runs inside detection: skip it and the isolation check
   */
  async function prepare({
    command,
    workspaceRoot = '',
    runTmp,
    allowedDomains = [],
    extraWritePaths = [],
    extraReadPaths = [],
    weakerNetworkIsolation = false,
    extraEnv = {},
    grants = null,
    commandId,
    commandText,
    onNetworkAsk = null,
    readOutput = null,
    abortSignal,
    skipDetect = false,
  } = {}) {
    if (!skipDetect) {
      await detect();
      if (state.status !== 'isolated') return null;
    }
    const domains = runDomains(allowedDomains, grants);
    const key = [...domains].sort().join(',');
    const release = await gate.acquire(key, abortSignal);
    const manager = runtime.SandboxManager;
    await makeGrantedFolders(grants);
    // Unreadable allowances grant nothing, so there is no script to guard either.
    // The interpreters set in the settings (#1582) are guarded the same way, in
    // every run whose writable folders hold one — the open folder's own, and
    // another workspace's inside a parent folder opened as the workspace: the
    // runner asks them for their version outside the sandbox, on a folder
    // switch, a settings save or the next start.
    const scriptPaths = [
      ...await readScriptPaths(workspaceRoot).catch(() => /* see above */ []),
      ...await readInterpreterPaths().catch(() => /* the reader keeps its last list */ []),
    ];
    const config = buildConfig({
      workspaceRoot, runTmp, allowedDomains: domains, extraWritePaths, extraReadPaths, weakerNetworkIsolation, grants, scriptPaths,
    });
    const trustd = config.enableWeakerNetworkIsolation === true;
    // The runtime sets TMPDIR to its own /tmp/claude, a directory every run
    // (and Claude Code) shares and Snotra keeps closed. The run's temp dir
    // takes its place — assigned inside, after the runtime's assignment.
    // GIT_SSH_COMMAND the same way: the runtime's route cannot authenticate
    // to its own proxy on macOS (#932), nor reach the agent on Linux (#1155).
    const ssh = sshTunnel();
    // The launcher runs outside the seccomp filter: never one the run could
    // have rewritten, as a checkout of Snotra opened as the workspace could.
    const candidate = sshRelay();
    const relay = candidate && !config.filesystem.allowWrite.some((dir) => isPathInside(path, dir, candidate.launcher))
      ? candidate
      : null;
    const inner = [
      // zsh writes a here-document's helper file under TMPPREFIX, /tmp/zsh by
      // default, outside anything the run may write (#1418).
      ...(runTmp ? [`export TMPDIR=${quoteArgv([runTmp])}`, `export TMPPREFIX=${quoteArgv([path.join(runTmp, 'zsh')])}`] : []),
      // A program allowance's own variables (#1554), after the run's temp
      // directory so a deliberate redirect wins over it, and before the SSH
      // wiring below, which is Snotra's and stays Snotra's. Quoted like
      // every other export: a value is a value, never a shell expansion.
      ...Object.entries(extraEnv || {})
        .filter(([name, value]) => typeof name === 'string' && name && typeof value === 'string')
        .map(([name, value]) => `export ${name}=${quoteArgv([value])}`),
      ...(ssh ? [sshEnvExports(ssh)] : []),
      ...(relay ? [sshRelayExports(relay.client)] : []),
      command,
    ].join('; ');
    /** @type {string} */
    let wrapped;
    try {
      // Filesystem rules are compiled at wrap time, so update and wrap must
      // not interleave with another run's update.
      wrapped = await exclusive(async () => {
        manager.updateConfig(config);
        return manager.wrapWithSandbox(inner, '/bin/sh', undefined, abortSignal, {
          ...(commandId ? { commandId } : {}),
          ...(commandText ? { commandText } : {}),
        });
      });
    } catch (e) {
      release();
      throw e;
    }
    /** @type {number | undefined} */
    let proxyPort;
    try { proxyPort = manager.getProxyPort?.(); } catch { /* no proxy, nothing to name */ }
    /** @type {number | undefined} */
    let socksPort;
    try { socksPort = manager.getSocksProxyPort?.(); } catch { /* no SOCKS proxy */ }
    // A refused connection to one of these went to the proxy, not around it (#1164).
    const proxyPorts = [proxyPort, socksPort].filter((p) => Number.isInteger(p)).map(Number);
    const commandKey = String(commandId || inner).slice(0, COMMAND_KEY_LENGTH);
    const live = createLiveRun({ key: commandKey, domains, onNetworkAsk, readOutput });
    liveRuns.set(commandKey, live);
    const collector = collectViolations(manager, commandId || inner);
    const isPermittedWrite = collector ? await writeRules(config.filesystem) : () => false;
    /** @type {import('./sandbox-violations').ViolationSummary | null | undefined} undefined until `blocked()` has looked; then the summary or null. */
    let summary;
    // Folders that already existed when `mkdir` was tried on them (Linux, see
    // summarizeViolations): looked up once, in `blocked()`.
    /** @type {Set<string>} */
    let existingFolders = new Set();
    const summarize = () => summarizeViolations((collector?.lines ?? []).filter((line) => !isExpectedSshRead(line)), {
      homeDir: os.homedir(),
      isPermittedWrite: (target, operation) => isPermittedWrite(target)
        || (/^mkdir/.test(operation || '') && existingFolders.has(target)),
      proxyPorts,
    });
    let released = false;
    return {
      command: '/bin/sh',
      args: ['-c', wrapped],
      env: runEnv(runTmp, relay?.launcher),
      domains,
      // What a program allowance added (#408), as the run actually got it.
      writePaths: config.filesystem.allowWrite.filter((p) => p !== workspaceRoot && p !== runTmp),
      // The read folders of that allowance (#1538), likewise as the run got them.
      readPaths: (Array.isArray(extraReadPaths) ? extraReadPaths : []).filter(isGrantableReadPath),
      trustd,
      release() {
        if (released) return;
        released = true;
        live.end();
        if (liveRuns.get(commandKey) === live) liveRuns.delete(commandKey);
        collector?.stop();
        try { manager.cleanupAfterCommand?.(); } catch { /* best effort */ }
        release();
      },
      /**
       * What the sandbox refused during this run (#792), or null. Called once
       * the process has closed, before `annotate()`. A run that failed, or
       * whose output reports a refused permission, is the likely victim of a
       * refusal and waits longer for late lines — the latter on macOS until
       * the monitor is seen to have caught up with the run (#1633).
       */
      /** @param {{ failed?: boolean, output?: string }} [options] */
      async blocked({ failed = false, output = '' } = {}) {
        if (summary !== undefined) return summary;
        // A connection still waiting for the user is refused now that the
        // command has given up on it, and lands among this run's refusals.
        await live.close();
        if (!collector) {
          summary = null;
          return summary;
        }
        // A program that says it was refused something is waited for even
        // when it exits 0: `echo x > refused; echo done` still has a line on
        // its way, and the model must hear it (#1460, #1611).
        const refused = PERMISSION_ERROR.test(String(output || ''));
        await settleViolations(collector, {
          settleMs: violationSettleMs,
          failed,
          refused,
          hasRefusal: () => summarize() !== null,
          // A monitor not seen to work yet is checked all the same, but not
          // waited for past the fixed time; its check goes on after the run
          // and has it trusted once it comes through (#1633).
          caughtUp: (signal) => checkMonitor(Date.now() + monitorWaitMs, monitorVerified ? signal : undefined),
          caughtUpMs: monitorVerified ? monitorWaitMs : 0,
        });
        existingFolders = await foldersThatExist(collector.lines);
        summary = summarize();
        if (summary) {
          for (const entry of summary.entries) entry.allow = await grantOptions(entry);
        }
        return summary;
      },
      /** @param {unknown} stderr */
      annotate(stderr) {
        // Whether the proxy was unreachable is read from what the command
        // wrote, never from the notes added below: a `<sandbox_blocked>` line
        // naming the proxy port would read as a failed connect (#1164).
        const unreachable = proxyNotReached(String(stderr ?? ''), proxyPort);
        let text = String(stderr ?? '');
        if (collector) {
          // In place of the runtime's raw lines, which with the monitor on
          // also carry the system queries every run makes.
          const note = describeForModel(summary === undefined ? summarize() : summary);
          if (note) text = `${text}${text && !text.endsWith('\n') ? '\n' : ''}\n${note}\n`;
        } else {
          try {
            text = manager.annotateStderrWithSandboxFailures(commandId || inner, text);
          } catch { /* keep stderr as it is */ }
        }
        if (unreachable) text = annotateUnreachableProxy(text, proxyPort);
        if (platform === 'linux') return annotateSsh(text, { tunnel: true, agent: Boolean(agentSocket()), platform });
        if (platform !== 'darwin') return text;
        text = annotateSsh(text, { tunnel: Boolean(ssh), agent: Boolean(agentSocket()), platform });
        return trustd ? text : annotateBlockedTrustd(text);
      },
    };
  }

  /**
   * A local MCP server's launch in the sandbox (#1272). Unlike a command in a
   * chat it runs for as long as Snotra does, so it neither takes a slot of
   * the domain gate nor changes the shared configuration: its rules travel
   * with the wrap (`customConfig`), and its network is a proxy of its own
   * (`network`, from mcp-sandbox-network.js) that the patched runtime hands
   * to the platform wrapper. It writes to `serverDir` — a folder of its own
   * outside Snotra's storage, where its package caches and temp files go —
   * and to the extra folders in its dialog that pass the same check as a
   * program allowance's (#408). It reads what any command may read.
   *
   * Returns null when the sandbox is not available; the caller then decides
   * whether the server runs without it.
   *
   * @param {object} request
   * @param {string} request.serverId
   * @param {string} request.command
   * @param {string[]} [request.args]
   * @param {string} request.serverDir
   * @param {string[]} [request.folders]
   * @param {{ httpProxyPort?: number, socketPath?: string, proxyAuthToken?: string }} request.network
   */
  async function prepareServer({ serverId, command, args = [], serverDir, folders = [], network }) {
    await detect();
    if (state.status !== 'isolated') return null;
    if (!serverDir || !path.isAbsolute(serverDir)) throw new Error('A sandboxed MCP server needs a folder of its own.');
    const manager = runtime.SandboxManager;
    const dirs = {
      tmp: path.join(serverDir, 'tmp'),
      cache: path.join(serverDir, 'cache'),
      data: path.join(serverDir, 'data'),
    };
    for (const dir of Object.values(dirs)) await fs.mkdir(dir, { recursive: true });
    const extra = (Array.isArray(folders) ? folders : []).filter(isGrantableWritePath);
    const allowWrite = [serverDir, ...extra].filter((p, i, all) => all.indexOf(p) === i);
    const protectedPaths = (Array.isArray(protectedWritePaths) ? protectedWritePaths : [])
      .filter((p) => typeof p === 'string' && p)
      .filter((p) => allowWrite.some((dir) => isPathInside(path, dir, p)));
    const customConfig = {
      network: { allowedDomains: [], deniedDomains: [] },
      filesystem: {
        denyRead: sensitiveReadPaths({ platform, userDataPath }),
        allowWrite,
        denyWrite: [...DENY_WRITE_DEFAULTS, ...protectedPaths],
      },
    };
    const exports = {
      TMPDIR: dirs.tmp,
      TMPPREFIX: path.join(dirs.tmp, 'zsh'),
      XDG_CACHE_HOME: dirs.cache,
      XDG_DATA_HOME: dirs.data,
      npm_config_cache: path.join(dirs.cache, 'npm'),
      PIP_CACHE_DIR: path.join(dirs.cache, 'pip'),
      UV_CACHE_DIR: path.join(dirs.cache, 'uv'),
      UV_TOOL_DIR: path.join(dirs.data, 'uv-tools'),
      // npm reads ~/.npmrc, which the sandbox keeps closed: it may hold a token.
      NPM_CONFIG_USERCONFIG: path.join(serverDir, 'npmrc'),
      // Node's own fetch goes through HTTP(S)_PROXY only with this.
      NODE_USE_ENV_PROXY: '1',
      ...(pipLegacyCerts ? { PIP_USE_DEPRECATED: 'legacy-certs' } : {}),
    };
    const inner = [
      ...Object.entries(exports).map(([key, value]) => `export ${key}=${quoteArgv([value])}`),
      `exec ${quoteArgv([command, ...(Array.isArray(args) ? args : [])])}`,
    ].join('; ');
    const commandId = `mcp-server:${serverId}`;
    const wrapped = await exclusive(async () => manager.wrapWithSandbox(inner, '/bin/sh', customConfig, undefined, {
      commandId,
      commandText: `MCP server ${serverId}`,
      snotraNetwork: network || {},
    }));
    const collector = collectViolations(manager, commandId, { keepLast: MAX_SERVER_VIOLATIONS });
    const isPermittedWrite = collector ? await writeRules(customConfig.filesystem) : () => false;
    let stopped = false;
    return {
      command: '/bin/sh',
      args: ['-c', wrapped],
      writePaths: extra,
      /**
       * Reads and writes the sandbox refused, the latest ones: `{ kind, target }`.
       * A server's own folder is not among them, even where the Linux
       * observer reports a write there.
       */
      fileRefusals() {
        const summary = summarizeViolations(collector?.lines ?? [], {
          homeDir: os.homedir(),
          isPermittedWrite: (target) => isPermittedWrite(target),
        });
        return (summary?.entries ?? [])
          .filter((entry) => entry.kind === 'read' || entry.kind === 'write')
          .map((entry) => ({ kind: entry.kind, target: entry.target }));
      },
      release() {
        if (stopped) return;
        stopped = true;
        collector?.stop();
      },
    };
  }

  /**
   * Whether this run was allowed to write to a path: inside one of its
   * writable folders and not inside a protected one (#792). Each folder in
   * both spellings, as given and resolved — the Linux observer reports the
   * path the kernel saw.
   */
  /** @param {{ allowWrite?: string[], denyWrite?: string[] }} rules */
  async function writeRules({ allowWrite = [], denyWrite = [] }) {
    const home = os.homedir();
    const spellings = async (/** @type {string[]} */ list) => {
      /** @type {string[]} */
      const out = [];
      for (const raw of list) {
        if (typeof raw !== 'string' || !raw || /[*?[]/.test(raw)) continue;
        const p = raw === '~' ? home : raw.startsWith('~/') ? path.join(home, raw.slice(2)) : raw;
        out.push(p);
        const real = await fs.realpath(p).catch(() => p);
        if (real !== p) out.push(real);
      }
      return out;
    };
    // bubblewrap mounts its own /dev and /proc, writable, and the observer
    // still reports writes there.
    const writable = [...(await spellings(allowWrite)), '/dev', '/proc'];
    const protectedDirs = await spellings(denyWrite);
    return (/** @type {string} */ target) => writable.some((dir) => isPathInside(path, dir, target))
      && !protectedDirs.some((dir) => isPathInside(path, dir, target));
  }

  async function shutdown() {
    if (runtime?.SandboxManager?.reset) {
      await runtime.SandboxManager.reset().catch(() => {});
    }
  }

  return {
    detect,
    describe,
    isAvailable: () => state.status === 'isolated',
    prepare,
    prepareServer,
    shutdown,
    buildConfig,
    isGrantableWritePath,
    isGrantableReadPath,
  };
}

/**
 * Files and folders the runtime keeps unwritable inside every writable folder
 * (its DANGEROUS_FILES and dangerous directories, not exported): a card that
 * opened one would only see the retry refused again (#792). Compared in lower
 * case, as the runtime does.
 */
const ALWAYS_UNWRITABLE_FILES = new Set([
  '.gitconfig', '.gitmodules', '.bashrc', '.bash_profile', '.zshrc', '.zprofile', '.profile', '.ripgreprc', '.mcp.json',
]);
const ALWAYS_UNWRITABLE_DIRS = ['.vscode', '.idea', '.claude/commands', '.claude/agents', '.git/hooks', '.git/config'];

/** @param {string} p */
function isAlwaysUnwritable(p) {
  const lower = p.toLowerCase();
  if (ALWAYS_UNWRITABLE_FILES.has(lower.split('/').pop() ?? '')) return true;
  return ALWAYS_UNWRITABLE_DIRS.some((dir) => lower.endsWith(`/${dir}`) || lower.includes(`/${dir}/`));
}

/**
 * `/private/var/x` for `/var/x` and back: macOS links /var, /tmp and /etc into /private.
 *
 * @param {string} p
 */
function privateAlias(p) {
  const m = /^\/private(\/(?:var|tmp|etc)(?:\/.*)?)$/.exec(p);
  if (m) return m[1];
  return /^\/(?:var|tmp|etc)(?:\/|$)/.test(p) ? `/private${p}` : p;
}

const pause = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms));
/** A failed run waits up to this many times the settle time for late lines. */
const FAILED_RUN_SETTLE_FACTOR = 6;
/**
 * One whose own output says it was not permitted something waits up to this
 * many — where the monitor's own check cannot be made (#1633).
 */
const REFUSED_RUN_SETTLE_FACTOR = 20;
/** What a program prints when the system refused it something. */
const PERMISSION_ERROR = /operation not permitted|permission denied|\bEPERM\b|\bEACCES\b/i;
/** Lines that have stopped arriving for this long are taken as complete. */
const VIOLATIONS_QUIET_MS = 50;
/** The key of the macOS monitor's own checks (#1633), never a run's. */
const MONITOR_CHECK_KEY = 'snotra-monitor-check:';
/** The file a check tries to write, in the temp folder; it is never written. */
const MONITOR_CHECK_FILE = 'snotra-monitor-check-';
/** A check that has not come through by then is made once more, after twice the pause. */
const MONITOR_CHECK_RETRY_MS = 500;

/**
 * Waits for refusals still on their way (#792). Seatbelt's lines come
 * through `log stream`, a child process; under load they arrive a few hundred
 * milliseconds after the run's process has closed. Every run waits the
 * settle time. A failed run waits longer: until a refusal has come and the
 * lines have gone quiet, or six times the settle time when none comes at all.
 *
 * A run whose program itself reported a refused permission is all but
 * certain to have a line on its way — whether it failed or not: a command
 * that goes on after the refused write still exits 0 (#1611). How late that
 * line comes is not a matter of a fixed time: on a busy machine `log stream`
 * stalls for seconds and then hands over everything at once (#1633). Such a
 * run waits for the monitor itself instead: `caughtUp` has Seatbelt refuse
 * something of its own, and once that has come through, the run's lines have
 * too, since they were reported first, and the wait ends then, even when
 * no line of the run's own came: the refusal was not Seatbelt's. Up to
 * `caughtUpMs` for a monitor seen to work, twenty settle times otherwise, and
 * off macOS, where there is no check.
 *
 * Only a refusal or the monitor's check ends the wait early. The system
 * queries every run makes reach the log too, and first; when they ended it,
 * the refusal behind them missed the run under load and no card was shown
 * (#906).
 *
 * @param {{ lines: string[], lastAt: () => number }} collector
 * @param {{
 *   settleMs: number, failed: boolean, refused?: boolean, hasRefusal?: () => boolean,
 *   caughtUp?: ((signal: AbortSignal) => Promise<boolean>) | null, caughtUpMs?: number,
 * }} options
 */
async function settleViolations(collector, {
  settleMs, failed, refused = false, hasRefusal = () => true, caughtUp = null, caughtUpMs = 0,
}) {
  if (!(settleMs > 0)) return;
  const started = Date.now();
  await pause(settleMs);
  if (!failed && !refused) return;
  const fixed = settleMs * (refused ? REFUSED_RUN_SETTLE_FACTOR : FAILED_RUN_SETTLE_FACTOR);
  let longest = fixed;
  let caught = false;
  const check = new AbortController();
  if (refused && caughtUp && !hasRefusal()) {
    longest = Math.max(fixed, caughtUpMs);
    caughtUp(check.signal).then((ok) => {
      if (ok) caught = true;
      // A check that could not be made leaves the fixed wait.
      else longest = fixed;
    }, () => { longest = fixed; });
  }
  try {
    // Looked at again only when a line has come since.
    let looked = 0;
    let found = false;
    while (Date.now() - started < longest) {
      if (collector.lines.length !== looked) {
        looked = collector.lines.length;
        found = hasRefusal();
      }
      if (caught) return;
      if (found && Date.now() - collector.lastAt() >= VIOLATIONS_QUIET_MS) return;
      await pause(VIOLATIONS_QUIET_MS / 2);
    }
  } finally {
    check.abort();
  }
}

/** The runtime's SANDBOXED_COMMAND_KEY_LENGTH: how much of a command key a violation carries. */
const COMMAND_KEY_LENGTH = 100;
/** Lines one run keeps; past that, a run is not going to be read line by line. */
const MAX_COLLECTED_VIOLATIONS = 1000;
/** Lines a running MCP server keeps (#1272): the latest, since it never ends. */
const MAX_SERVER_VIOLATIONS = 200;

/**
 * Collects one run's violations as they arrive (#792). The runtime keeps the
 * last 100 of all runs together, which a single pip install fills with cache
 * writes, so the run keeps its own. Null when the runtime has no store to
 * listen to; the run then falls back to the runtime's own annotation.
 *
 * A server runs for hours; it keeps the latest `keepLast` lines instead of
 * the first ones (#1272). `onLine` is told of every line the moment it comes.
 *
 * @param {any} manager  the runtime's `SandboxManager`, which has no typings here
 * @param {string} key
 * @param {{ keepLast?: number, onLine?: () => void }} [options]
 */
function collectViolations(manager, key, { keepLast = 0, onLine } = {}) {
  /** @type {{ subscribe: (listener: (list: any[]) => void) => () => void, getTotalCount: () => number } | null} */
  let store = null;
  try {
    store = manager.getSandboxViolationStore?.() || null;
  } catch {
    store = null;
  }
  if (!store || typeof store.subscribe !== 'function' || typeof store.getTotalCount !== 'function') return null;
  const wanted = String(key).slice(0, COMMAND_KEY_LENGTH);
  /** @type {string[]} */
  const lines = [];
  let lastAt = 0;
  let seen = store.getTotalCount();
  // The store calls back after every single addition, with its whole tail.
  const unsubscribe = store.subscribe((list) => {
    const total = store.getTotalCount();
    const fresh = Math.min(total - seen, Array.isArray(list) ? list.length : 0);
    seen = total;
    if (fresh <= 0) return;
    for (const violation of list.slice(-fresh)) {
      if (decodeCommandKey(violation?.encodedCommand) !== wanted) continue;
      if (keepLast > 0) {
        lines.push(String(violation.line ?? ''));
        if (lines.length > keepLast) lines.shift();
      } else if (lines.length < MAX_COLLECTED_VIOLATIONS) {
        lines.push(String(violation.line ?? ''));
      } else {
        continue;
      }
      lastAt = Date.now();
      onLine?.();
    }
  });
  return {
    lines,
    lastAt: () => lastAt,
    stop() {
      try { unsubscribe(); } catch { /* already gone */ }
    },
  };
}

/** @param {unknown} encoded */
function decodeCommandKey(encoded) {
  if (typeof encoded !== 'string' || !encoded) return '';
  return Buffer.from(encoded, 'base64').toString('utf8');
}

/** @param {unknown} text */
function firstLine(text) {
  return String(text || '').trim().split('\n')[0].slice(0, 300);
}

/**
 * Whether a command's stderr says it could not connect to the sandbox's
 * proxy, and carries no note about it yet (see annotateUnreachableProxy).
 *
 * @param {string} text
 * @param {number|undefined} proxyPort
 */
function proxyNotReached(text, proxyPort) {
  if (!Number.isInteger(proxyPort) || text.includes('<sandbox_network>')) return false;
  const namesPort = new RegExp(`(?:port\\s+|:)${proxyPort}\\b`).test(text)
    && /connect|refused|not permitted/i.test(text);
  const namesProxy = /(?:unable to|cannot|can't|could not) connect to (?:the )?proxy/i.test(text);
  return namesPort || namesProxy;
}

/**
 * A command that cannot reach the sandbox's own network proxy fails with an
 * ordinary connection error — curl's "Failed to connect to localhost port …"
 * reads as if the target host were down (#368). The runtime records nothing
 * in that case, so the run says it here: nothing left the sandbox, and the
 * cause is the proxy, not the host. Only an error naming the proxy port, or a
 * client's own "cannot connect to proxy", counts; anything else stays as it is.
 *
 * @param {string} stderr  already annotated by the runtime
 * @param {number|undefined} proxyPort
 */
function annotateUnreachableProxy(stderr, proxyPort) {
  const text = String(stderr ?? '');
  if (!proxyNotReached(text, proxyPort)) return text;
  const note = `The sandbox's network proxy on localhost:${proxyPort} did not accept the connection, `
    + 'so this command could not reach the network at all. This is a problem of the sandbox, '
    + 'not a sign that the target host is down.';
  return `${text}${text && !text.endsWith('\n') ? '\n' : ''}\n<sandbox_network>\n${note}\n</sandbox_network>\n`;
}

/**
 * Go's certificate check on macOS asks the system trust service, which the
 * sandbox keeps closed; the check then fails with `OSStatus -26276`
 * (errSecInternalComponent) before a single byte reaches the host (#408).
 * Without a word the model reads that as a broken certificate or a host that
 * is down, so the run says what happened and where the user can change it.
 *
 * Apple's libcurl — git over HTTPS, curl — says "unable to get local issuer
 * certificate" when the server's root is only in the keychain: its fallback to
 * the Security framework is closed as well (#1398). The same words also stand
 * for a certificate nobody trusts, so that note is conditional. Only called
 * on macOS and only for a run without the certificate check.
 */
/** @param {unknown} stderr */
function annotateBlockedTrustd(stderr) {
  const text = String(stderr ?? '');
  if (text.includes('<sandbox_certificates>')) return text;
  // A program allowance lives on a workspace page or in the base kit (#1583).
  const where = 'on the program\'s row in the workspace\'s kit, or for every workspace under '
    + 'Settings › All workspaces › Security › Programs with more room';
  let note = '';
  if (/x509: OSStatus -26276\b/.test(text)) {
    note = 'The certificate check was refused inside the sandbox: this program verifies certificates '
      + 'through the macOS trust service (trustd), which the sandbox keeps closed. The host was not reached. '
      + `If the user trusts the program, they can allow certificate checks for it ${where}. `
      + 'Tell them that instead of working around it.';
  } else if (/SSL certificate problem: unable to get local issuer certificate/.test(text)) {
    note = 'The certificate check may have failed because of the sandbox: this program (git over HTTPS, curl) '
      + 'falls back to the macOS trust services for a root certificate that is only in the keychain, and the '
      + 'sandbox keeps them closed. If the same command works in a terminal, the user can allow certificate '
      + `checks for the program ${where}. Tell them that; never turn certificate verification off.`;
  }
  if (!note) return text;
  return `${text}${text && !text.endsWith('\n') ? '\n' : ''}\n<sandbox_certificates>\n${note}\n</sandbox_certificates>\n`;
}

/**
 * What an SSH failure inside the sandbox means (#932, #1155). ssh's own words
 * point at the wrong place — a proxy password, a broken key — while the cause
 * is what the sandbox lets through: no key files, only the agent; no prompt
 * to accept an unknown host; no tunnel without Perl (macOS). Only these three
 * messages get a note, and each only once.
 *
 * @param {string} stderr
 * @param {{tunnel: boolean, agent: boolean, platform?: string}} state  whether the run had the
 *   tunnel helper and the agent socket, and where it ran (`darwin` unless named)
 */
function annotateSsh(stderr, { tunnel, agent, platform = 'darwin' }) {
  const text = String(stderr ?? '');
  if (text.includes('<sandbox_ssh>')) return text;
  let note = '';
  if (!tunnel && /This proxy requires authentication/.test(text)) {
    note = 'Git over SSH could not be routed through the sandbox\'s network proxy: the helper that opens '
      + `the tunnel needs ${SSH_PERL}, which was not found. The host was not reached. Git over HTTPS works instead.`;
  } else if (/Permission denied \(publickey/.test(text)) {
    note = 'Inside the sandbox SSH signs in only through the ssh-agent: the private key files in ~/.ssh stay '
      + 'unreadable for every command. '
      + (agent
        ? 'If the same command works in a terminal, the key is probably not loaded in the agent. '
        : 'No ssh-agent was found for this run (SSH_AUTH_SOCK is not set). ')
      + (platform === 'linux'
        ? 'Tell the user to load the key with `ssh-add ~/.ssh/<key>` in a session whose ssh-agent Snotra '
          + 'was started from, or to add `AddKeysToAgent yes` to ~/.ssh/config, then try again. Only git '
          + 'signs in through the agent here: `ssh` or `scp` called on their own cannot reach it inside the '
          + 'sandbox on Linux.'
        : 'Tell the user to load it with `ssh-add --apple-use-keychain ~/.ssh/<key>`, or to add '
          + '`AddKeysToAgent yes` and `UseKeychain yes` to ~/.ssh/config, then try again.');
  } else if (/snotra-ssh-proxy: the sandbox refused the connection to \S+ \(HTTP\/1\.\d 50[234]|snotra-ssh-relay: no SSH server answered on /.test(text)) {
    // #1598: the proxy was allowed to connect, but the network let nothing through.
    note = 'The sandbox\'s proxy could not reach that host over SSH: the network this computer is on most likely blocks it. '
      + 'For github.com and gitlab.com Snotra has already tried their SSH endpoints on port 443 as well. '
      + 'Do not set GIT_SSH_COMMAND or another SSH port yourself: that bypasses the sandbox\'s tunnel and fails '
      + 'too. Git over HTTPS works instead, or tell the user that this network blocks SSH.';
  } else if (/Host key verification failed/.test(text)) {
    note = 'The host is not in ~/.ssh/known_hosts, and inside the sandbox SSH can neither ask whether to '
      + 'trust it nor add it. Tell the user to connect to it once from a terminal, then try again.';
  }
  if (!note) return text;
  return `${text}${text && !text.endsWith('\n') ? '\n' : ''}\n<sandbox_ssh>\n${note}\n</sandbox_ssh>\n`;
}

module.exports = {
  createSandboxService,
  annotateBlockedTrustd,
  annotateSsh,
  sshEnvExports,
  sshRelayExports,
  sshReadPaths,
  createDomainGate,
  createLiveRun,
  networkGrantOptions,
  grantedHosts,
  matchesHostPattern,
  runDomains,
  sshFallbacksFor,
  normalizeDomains,
  quoteArgv,
  parsePipVersion,
  needsLegacyCerts,
  unpackedPath,
  missingPackages,
  sensitiveReadPaths,
  SANDBOX_REASONS,
  LINUX_PACKAGES,
  DENY_WRITE_DEFAULTS,
  isAlwaysUnwritable,
  MONITOR_CHECK_KEY,
};
