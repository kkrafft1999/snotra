'use strict';

/**
 * Eight changes to @anthropic-ai/sandbox-runtime, made after every install.
 *
 * **The ask callback (#792).** The runtime's network proxy asks the host
 * application about a connection that matches no rule — and passes host and
 * port only. Which command opened the connection is known at that very spot
 * (`encodedCommand`, from the proxy credentials every sandboxed command
 * carries), it just is not handed on. Without it Snotra could only guess which
 * run, and so which chat, a waiting connection belongs to; a process that
 * slipped out of its command's process group could then show its connections
 * on another command's card. This adds the command key to the callback's
 * argument, nothing else. Without it Snotra asks about no connection while it
 * waits and offers it on the card after the run instead.
 *
 * **The log monitor (#881).** On macOS the runtime learns what Seatbelt
 * refused from `log stream`, and its monitor reads one entry per chunk of that
 * stream's output: the first deny line it finds, paired with the first
 * `CMD64_` line. Under load `log stream` hands over several entries in one
 * chunk — every one after the first was dropped, often the very refusal a run
 * was about — and an entry split between two chunks could be paired with
 * another entry's command. This puts `snotraOnLogEntry` in front of the
 * monitor, which hands it one complete entry at a time. Without it a refusal
 * can go missing from a run's card and from what the model is told.
 *
 * **The log monitor's filter (#1633).** The monitor's predicate,
 * `eventMessage ENDSWITH <suffix>`, is evaluated by `log stream` itself, so
 * every message of every process on the machine passes through it. When that
 * process falls behind — a busy machine, or a CI runner with several apps
 * starting — the system drops what it cannot hand over ("Messages dropped
 * during live streaming"), and a refusal among them never reaches the run: no
 * card, however long Snotra waits. Seatbelt reports from the kernel, so the
 * predicate starts with `processIdentifier == 0`, which the system applies
 * before handing anything over. Measured with the stream stopped for 4 s
 * among other processes' logging, a refusal made late in the stop was lost
 * every time without it and arrived every time with it. It also keeps out a
 * line any other process writes to the log with the same ending. Without the
 * patch a refusal can still go missing on a loaded machine.
 *
 * **The SSH relay (#1155).** On Linux the runtime's seccomp filter refuses
 * every `socket(AF_UNIX)` inside a run, so ssh there cannot reach the
 * ssh-agent, and the filter cannot tell one socket path from another. Only
 * the lines the runtime's inner script runs before `apply-seccomp` may open
 * one — that is where its own proxy relays start. This adds one more relay
 * there, and only for a run whose environment names Snotra's launcher in
 * `SNOTRA_SSH_RELAY`: it listens on the run's own loopback and hands each
 * connection to the launcher, which checks git's request and runs ssh with
 * the agent. Without it Git over SSH cannot sign in inside the Linux sandbox.
 * A runtime update has to keep four things, each checked by
 * `test/sandbox-ssh-relay.test.js`: the anchor closes the relay list in
 * `buildSandboxCommand`, ahead of `apply-seccomp`; the runtime still sets a
 * Linux `GIT_SSH_COMMAND` that goes out through its proxy (the launcher runs
 * it); the inner script still runs in the run's own network namespace with
 * `socat`; and the whole route on the Linux runner still signs in.
 *
 * **The shell lookup (#1427).** Snotra hands the runtime an absolute shell,
 * `/bin/sh`, and the runtime looks it up with `which` all the same, on every
 * command — a child process with a one-second timeout. On a loaded machine
 * spawning `which` takes longer than that, the lookup returns nothing, and
 * the run fails with "Shell '/bin/sh' not found in PATH" before it starts.
 * This lets `whichSync` take an absolute path to an executable file as it is
 * and spawn `which` only for a bare name. Without it a busy machine can fail
 * a sandboxed command at random.
 *
 * **A network of a server's own (#1271, #1272).** The runtime has one proxy
 * for the whole process, with one list of allowed hosts. A local MCP server
 * runs for as long as Snotra does and must reach its own hosts, not the ones
 * a command in a chat was just allowed, and no command may reach the
 * server's. The platform wrappers already take the proxy endpoint for each
 * wrap — a port on macOS, a socket on Linux — only `wrapWithSandbox` always
 * fills in the shared one. This lets a wrap name its own endpoint in
 * `options.snotraNetwork` (`{ httpProxyPort, socketPath, proxyAuthToken }`,
 * or `{}` for no network at all); Snotra runs one proxy per server in the
 * main process, built from the runtime's own proxy modules
 * (`src/main/services/mcp-sandbox-network.js`). A wrap without it is left
 * exactly as it was. Without the patch a server's own endpoint is ignored
 * and the server is not started in the sandbox: Snotra checks the patch is
 * there before it relies on it. A runtime update has to keep the two calls
 * `return wrapCommandWithSandboxMacOS({` and `return
 * wrapCommandWithSandboxLinux({` in `wrapWithSandboxOnce`, and the
 * parameter names the helper sets; `test/sandbox-own-network.test.js` checks
 * both, and drives a real server-like process through its own proxy.
 *
 * **Chromium's rendezvous service (#1474).** At start a Chromium browser
 * registers a Mach service of its own, `org.chromium.Chromium.
 * MachPortRendezvousServer.<pid>`, and every child process it starts looks it
 * up to receive its ports. The runtime's Seatbelt profile refuses both, and
 * has no option for `mach-register` at all, so `chrome-headless-shell` (what
 * Playwright and Puppeteer run headless) aborts at once. This allows
 * registering and looking up that one name prefix in every run, nothing else:
 * no other system service, and none of Google Chrome's own names — the app
 * needs far more than this and stays out of reach. Without it a headless
 * browser cannot start inside the macOS sandbox.
 *
 * **Read carve-outs that are gone by the start (#1617).** On Linux the
 * runtime hides a folder that may not be read, such as `~/.ssh`, under an
 * empty tmpfs and binds back what may still be read in it — there the public
 * keys and `known_hosts` — each named when the command is wrapped. A file
 * removed between the wrap and bubblewrap's start makes bubblewrap stop with
 * "Can't find source path", and the command never runs. This binds those
 * carve-outs with `--ro-bind-try`, which skips a source that is gone: the
 * file is then missing in the run as it is on the host, and the folder stays
 * hidden around it. Only the binds that give read access back change; a
 * deny, a mask and a write path keep failing the start when their source is
 * gone. Without it, removing a public key while a command starts — or a
 * test that writes one into `~/.ssh` beside the other tests — fails that
 * command at random.
 *
 * Nothing breaks when a line to patch is not there; the install only warns.
 * `test/sandbox-live-network.test.js`, `test/sandbox-log-monitor.test.js`,
 * `test/sandbox-ssh-relay.test.js`, `test/sandbox-which.test.js`,
 * `test/sandbox-own-network.test.js`, `test/sandbox-chromium-rendezvous.test.js`
 * and `test/sandbox-read-carve-out.test.js` fail in that case, so that a
 * runtime update that moved a line is noticed instead of quietly losing what
 * it was for.
 */

const fs = require('fs');
const path = require('path');

const ANCHOR = 'await sandboxAskCallback({ host, port })';
const PATCHED = 'await sandboxAskCallback({ host, port, encodedCommand })';

const MONITOR_ANCHOR = "logProcess.stdout?.on('data', (data) => {";
const MONITOR_PATCHED = "snotraOnLogEntry(logProcess.stdout, (data) => {";

const PREDICATE_ANCHOR = '`(eventMessage ENDSWITH "${sessionSuffix}")`,';
const PREDICATE_PATCHED = '`(processIdentifier == 0) AND (eventMessage ENDSWITH "${sessionSuffix}")`,';

const RELAY_ANCHOR = '        ...RELAYS_LISTEN,\n    ];';
const RELAY_PATCHED = '        ...RELAYS_LISTEN,\n        ...snotraSshRelay(socat),\n    ];';
const RELAY_MARKER = '// Added by Snotra, scripts/patch-sandbox-runtime.js (#1155).';

const WHICH_IMPORT_ANCHOR = "import { spawnSync } from 'node:child_process';";
const WHICH_IMPORT_PATCHED = `${WHICH_IMPORT_ANCHOR}\nimport { accessSync as snotraAccessSync, statSync as snotraStatSync, constants as snotraFsConstants } from 'node:fs';`;
const WHICH_ANCHOR = 'export function whichSync(bin) {';
const WHICH_PATCHED = `${WHICH_ANCHOR}\n    const snotraPath = snotraAbsoluteExecutable(bin);\n    if (snotraPath) return snotraPath;`;
const WHICH_MARKER = '// Added by Snotra, scripts/patch-sandbox-runtime.js (#1427).';

const OWN_MAC_ANCHOR = 'return wrapCommandWithSandboxMacOS({';
const OWN_MAC_PATCHED = 'return snotraOwnNetwork(wrapCommandWithSandboxMacOS, options, {';
const OWN_LINUX_ANCHOR = 'return wrapCommandWithSandboxLinux({';
const OWN_LINUX_PATCHED = 'return snotraOwnNetwork(wrapCommandWithSandboxLinux, options, {';
const OWN_MARKER = '// Added by Snotra, scripts/patch-sandbox-runtime.js (#1272).';

const RENDEZVOUS_PREFIX = 'org.chromium.Chromium.MachPortRendezvousServer.';
const RENDEZVOUS_ANCHOR = "        '; POSIX IPC - shared memory',";
const RENDEZVOUS_PATCHED = "        '; Chromium rendezvous service - added by Snotra, scripts/patch-sandbox-runtime.js (#1474)',\n"
  + `        '(allow mach-register (global-name-prefix "${RENDEZVOUS_PREFIX}"))',\n`
  + `        '(allow mach-lookup (global-name-prefix "${RENDEZVOUS_PREFIX}"))',\n`
  + "        '',\n"
  + RENDEZVOUS_ANCHOR;

// The two places the Linux wrapper binds a read carve-out back over the tmpfs
// of a read-denied folder: the first pass, and the pass that lays the tmpfs
// again where a denyWrite bind has exposed the folder once more.
const CARVE_OUT_ANCHOR = "        args.push('--ro-bind', placement.source, placement.dest);\n"
  + '        restoredReads.push(placement);';
const CARVE_OUT_PATCHED = "        args.push('--ro-bind-try', placement.source, placement.dest);\n"
  + '        restoredReads.push(placement);';
const CARVE_OUT_AGAIN_ANCHOR = '            for (const restored of [...unit.restoredWrites, ...unit.restoredReads]) {\n'
  + "                args.push('--ro-bind', restored.source, restored.dest);";
const CARVE_OUT_AGAIN_PATCHED = '            for (const restored of [...unit.restoredWrites, ...unit.restoredReads]) {\n'
  + "                args.push('--ro-bind-try', restored.source, restored.dest);";

function runtimeFile(name) {
  const entry = require.resolve('@anthropic-ai/sandbox-runtime');
  return path.join(path.dirname(entry), 'sandbox', name);
}

function managerPath() {
  return runtimeFile('sandbox-manager.js');
}

function monitorPath() {
  return runtimeFile('macos-sandbox-utils.js');
}

function linuxPath() {
  return runtimeFile('linux-sandbox-utils.js');
}

/**
 * Calls `handler` once per `log stream` entry instead of once per chunk: a
 * Seatbelt deny line together with the `CMD64_…` line that follows it. Its
 * source is copied into the runtime as it stands, so it must not use anything
 * from this file.
 *
 * @param {import('stream').Readable|null|undefined} stream  stdout of `log stream`
 * @param {(entry: string) => void} handler  the runtime's chunk handler
 */
function snotraOnLogEntry(stream, handler) {
  if (!stream) return;
  let rest = '';
  let pending = null;
  stream.on('data', (chunk) => {
    const lines = (rest + chunk.toString()).split('\n');
    rest = lines.pop() ?? '';
    for (const line of lines) {
      if (line.includes('Sandbox:') && line.includes('deny')) {
        // A deny line whose command line never came still counts, as before.
        if (pending !== null) handler(pending);
        pending = line;
      } else if (line.startsWith('CMD64_') && pending !== null) {
        handler(`${pending}\n${line}`);
        pending = null;
      }
    }
  });
}

/**
 * The inner-script line that starts the SSH relay (#1155), for a run whose
 * environment sets `SNOTRA_SSH_RELAY` to the launcher. It runs before the
 * seccomp filter, beside the runtime's own relays and with the same `socat`;
 * the launcher is started by absolute path, never looked up. The port is the
 * one `ssh-relay-client.sh` connects to; it exists only in the run's own
 * network namespace.
 *
 * How the launcher is started decides whether a connection can end. With
 * `nofork` socat's process for the connection becomes the launcher, which
 * then reads and writes the TCP connection itself: git's end of input
 * reaches ssh as such, and the connection closes when the launcher ends.
 * With a socat process in between (EXEC or SYSTEM, socket pair or pipes) one
 * of the two directions always stayed open after its side had ended, and a
 * sign-in that failed at once hung until the timeout (#1155). socat splits
 * EXEC's command at spaces, so the shell's words are separated by tabs; an
 * empty IFS and `set -f` keep a space in the launcher's path from splitting
 * it, and `exec` leaves no shell behind.
 *
 * Copied into the runtime as it stands, so it must not use anything from
 * this file; no `!` anywhere and no `,` in the command (the runtime's note
 * on RELAYS_LISTEN; socat's address syntax).
 *
 * @param {string} socat  the runtime's socat, already quoted for the shell
 * @returns {string[]}
 */
function snotraSshRelay(socat) {
  return [
    '[ -z "${SNOTRA_SSH_RELAY:-}" ] || ' + socat
      + " TCP-LISTEN:2222,bind=127.0.0.1,fork,reuseaddr 'EXEC:/bin/sh -c IFS=;set\t-f;exec\t/bin/sh\t$SNOTRA_SSH_RELAY,nofork'"
      + ' >/dev/null 2>&1 &',
  ];
}

/**
 * An absolute path to an executable file, as it is — what `which` would
 * answer for it, without spawning `which` (#1427). Anything else, a bare
 * name included, is left to the runtime's lookup. Copied into the runtime as
 * it stands; the three `snotra…` names are the imports the patch adds there.
 *
 * @param {unknown} bin
 * @returns {string|null}
 */
function snotraAbsoluteExecutable(bin) {
  if (typeof bin !== 'string' || !bin.startsWith('/')) return null;
  try {
    if (!snotraStatSync(bin).isFile()) return null;
    snotraAccessSync(bin, snotraFsConstants.X_OK);
    return bin;
  } catch {
    return null;
  }
}

/**
 * Appends a helper's source ahead of the source map comment, which stays the
 * file's last line.
 *
 * @param {string} source
 * @param {string} helper
 */
function withHelper(source, helper) {
  const map = source.lastIndexOf('\n//# sourceMappingURL=');
  return map >= 0 ? `${source.slice(0, map)}${helper}${source.slice(map)}` : `${source}${helper}`;
}

/**
 * @param {string} [file]  the runtime's sandbox-manager.js
 * @returns {'patched'|'already'|'missing'}
 */
function patchSandboxRuntime(file = managerPath()) {
  const source = fs.readFileSync(file, 'utf8');
  if (source.includes(PATCHED)) return 'already';
  const count = source.split(ANCHOR).length - 1;
  if (count !== 1) return 'missing';
  fs.writeFileSync(file, source.replace(ANCHOR, PATCHED));
  return 'patched';
}

/**
 * @param {string} [file]  the runtime's macos-sandbox-utils.js
 * @returns {'patched'|'already'|'missing'}
 */
function patchLogMonitor(file = monitorPath()) {
  const source = fs.readFileSync(file, 'utf8');
  if (source.includes(MONITOR_PATCHED)) return 'already';
  const count = source.split(MONITOR_ANCHOR).length - 1;
  if (count !== 1) return 'missing';
  const helper = `\n// Added by Snotra, scripts/patch-sandbox-runtime.js (#881).\n${snotraOnLogEntry.toString()}\n`;
  fs.writeFileSync(file, withHelper(source.replace(MONITOR_ANCHOR, MONITOR_PATCHED), helper));
  return 'patched';
}

/**
 * @param {string} [file]  the runtime's macos-sandbox-utils.js
 * @returns {'patched'|'already'|'missing'}
 */
function patchLogPredicate(file = monitorPath()) {
  const source = fs.readFileSync(file, 'utf8');
  if (source.includes(PREDICATE_PATCHED)) return 'already';
  if (source.split(PREDICATE_ANCHOR).length !== 2) return 'missing';
  fs.writeFileSync(file, source.replace(PREDICATE_ANCHOR, PREDICATE_PATCHED));
  return 'patched';
}

/**
 * @param {string} [file]  the runtime's linux-sandbox-utils.js
 * @returns {'patched'|'already'|'missing'}
 */
function patchSshRelay(file = linuxPath()) {
  const source = fs.readFileSync(file, 'utf8');
  const helper = `\n${RELAY_MARKER}\n${snotraSshRelay.toString()}\n`;
  if (source.includes(RELAY_PATCHED)) {
    if (source.includes(helper)) return 'already';
    // Patched by an older Snotra: its line stays, the helper is replaced.
    const start = source.indexOf(`\n${RELAY_MARKER}\n`);
    const end = source.indexOf('\n}\n', start);
    if (start < 0 || end < 0) return 'missing';
    fs.writeFileSync(file, `${source.slice(0, start)}${helper}${source.slice(end + 3)}`);
    return 'patched';
  }
  const count = source.split(RELAY_ANCHOR).length - 1;
  if (count !== 1) return 'missing';
  fs.writeFileSync(file, withHelper(source.replace(RELAY_ANCHOR, RELAY_PATCHED), helper));
  return 'patched';
}

function whichPath() {
  const entry = require.resolve('@anthropic-ai/sandbox-runtime');
  return path.join(path.dirname(entry), 'utils', 'which.js');
}

/**
 * @param {string} [file]  the runtime's utils/which.js
 * @returns {'patched'|'already'|'missing'}
 */
function patchWhich(file = whichPath()) {
  const source = fs.readFileSync(file, 'utf8');
  if (source.includes(WHICH_PATCHED)) return 'already';
  if (source.split(WHICH_ANCHOR).length !== 2 || source.split(WHICH_IMPORT_ANCHOR).length !== 2) return 'missing';
  const helper = `\n${WHICH_MARKER}\n${snotraAbsoluteExecutable.toString()}\n`;
  const patched = source
    .replace(WHICH_IMPORT_ANCHOR, WHICH_IMPORT_PATCHED)
    .replace(WHICH_ANCHOR, WHICH_PATCHED);
  fs.writeFileSync(file, withHelper(patched, helper));
  return 'patched';
}

/**
 * Hands the platform wrapper the endpoint a wrap named for itself, in place
 * of the shared proxy's. Copied into the runtime by `patchOwnNetwork`, so it
 * must not use anything from this file. `{}` restricts the network and
 * names no proxy: nothing gets out.
 *
 * @param {(params: any) => any} wrap
 * @param {{ snotraNetwork?: { httpProxyPort?: number, socketPath?: string, proxyAuthToken?: string } } | undefined} options
 * @param {Record<string, unknown>} params
 */
function snotraOwnNetwork(wrap, options, params) {
  const own = options && options.snotraNetwork;
  if (own === undefined || own === null) return wrap(params);
  return wrap({
    ...params,
    needsNetworkRestriction: true,
    httpProxyPort: own.httpProxyPort,
    socksProxyPort: own.httpProxyPort,
    httpSocketPath: own.socketPath,
    socksSocketPath: own.socketPath,
    proxyAuthToken: own.proxyAuthToken,
    javaAgentJarPath: undefined,
  });
}

/**
 * @param {string} [file]  the runtime's sandbox-manager.js
 * @returns {'patched'|'already'|'missing'}
 */
function patchOwnNetwork(file = managerPath()) {
  const source = fs.readFileSync(file, 'utf8');
  if (source.includes(OWN_MAC_PATCHED) && source.includes(OWN_LINUX_PATCHED)) return 'already';
  if (source.split(OWN_MAC_ANCHOR).length !== 2 || source.split(OWN_LINUX_ANCHOR).length !== 2) return 'missing';
  const helper = `\n${OWN_MARKER}\n${snotraOwnNetwork.toString()}\n`;
  const patched = source.replace(OWN_MAC_ANCHOR, OWN_MAC_PATCHED).replace(OWN_LINUX_ANCHOR, OWN_LINUX_PATCHED);
  fs.writeFileSync(file, withHelper(patched, helper));
  return 'patched';
}

/** Whether the installed runtime takes a wrap's own endpoint (#1272). */
function hasOwnNetwork(file = managerPath()) {
  try {
    const source = fs.readFileSync(file, 'utf8');
    return source.includes(OWN_MAC_PATCHED) && source.includes(OWN_LINUX_PATCHED) && source.includes(OWN_MARKER);
  } catch {
    return false;
  }
}

/**
 * @param {string} [file]  the runtime's macos-sandbox-utils.js
 * @returns {'patched'|'already'|'missing'}
 */
function patchChromiumRendezvous(file = monitorPath()) {
  const source = fs.readFileSync(file, 'utf8');
  if (source.includes(RENDEZVOUS_PATCHED)) return 'already';
  if (source.split(RENDEZVOUS_ANCHOR).length !== 2) return 'missing';
  fs.writeFileSync(file, source.replace(RENDEZVOUS_ANCHOR, RENDEZVOUS_PATCHED));
  return 'patched';
}

/**
 * @param {string} [file]  the runtime's linux-sandbox-utils.js
 * @returns {'patched'|'already'|'missing'}
 */
function patchReadCarveOuts(file = linuxPath()) {
  const source = fs.readFileSync(file, 'utf8');
  if (source.includes(CARVE_OUT_PATCHED) && source.includes(CARVE_OUT_AGAIN_PATCHED)) return 'already';
  if (source.split(CARVE_OUT_ANCHOR).length !== 2 || source.split(CARVE_OUT_AGAIN_ANCHOR).length !== 2) return 'missing';
  fs.writeFileSync(file, source
    .replace(CARVE_OUT_ANCHOR, CARVE_OUT_PATCHED)
    .replace(CARVE_OUT_AGAIN_ANCHOR, CARVE_OUT_AGAIN_PATCHED));
  return 'patched';
}

const PATCHES = [
  {
    name: 'ask callback',
    apply: () => patchSandboxRuntime(),
    without: 'connections are offered after the run instead of while it waits (#792)',
  },
  {
    name: 'log monitor',
    apply: () => patchLogMonitor(),
    without: 'refusals that arrive together in the log may go missing from a run (#881)',
  },
  {
    name: 'log predicate',
    apply: () => patchLogPredicate(),
    without: 'a refusal may be dropped from the log on a loaded machine and show no card (#1633)',
  },
  {
    name: 'ssh relay',
    apply: () => patchSshRelay(),
    without: 'Git over SSH cannot sign in inside the Linux sandbox (#1155)',
  },
  {
    name: 'shell lookup',
    apply: () => patchWhich(),
    without: 'a slow `which` on a busy machine can fail a sandboxed command (#1427)',
  },
  {
    name: 'own network',
    apply: () => patchOwnNetwork(),
    without: 'local MCP servers start outside the sandbox, shown as not isolated (#1272)',
  },
  {
    name: 'chromium rendezvous',
    apply: () => patchChromiumRendezvous(),
    without: 'a headless browser cannot start inside the macOS sandbox (#1474)',
  },
  {
    name: 'read carve-outs',
    apply: () => patchReadCarveOuts(),
    without: 'a public key removed while a command starts fails that command on Linux (#1617)',
  },
];

if (require.main === module) {
  for (const patch of PATCHES) {
    let result;
    try {
      result = patch.apply();
    } catch (e) {
      result = `failed (${e?.message || e})`;
    }
    if (result === 'patched' || result === 'already') {
      console.log(`[patch-sandbox-runtime] ${patch.name}: ${result}`);
    } else {
      // A warning, not a failed install: the app still works without it.
      console.warn(`[patch-sandbox-runtime] ${patch.name}: `
        + `${result === 'missing' ? 'the line to patch was not found' : result} — ${patch.without}.`);
    }
  }
}

module.exports = {
  patchSandboxRuntime, managerPath, ANCHOR, PATCHED,
  patchLogMonitor, monitorPath, MONITOR_ANCHOR, MONITOR_PATCHED, snotraOnLogEntry,
  patchLogPredicate, PREDICATE_ANCHOR, PREDICATE_PATCHED,
  patchSshRelay, linuxPath, RELAY_ANCHOR, RELAY_PATCHED, snotraSshRelay,
  patchWhich, whichPath, WHICH_ANCHOR, WHICH_PATCHED, WHICH_IMPORT_PATCHED, snotraAbsoluteExecutable,
  patchOwnNetwork, hasOwnNetwork, OWN_MAC_ANCHOR, OWN_MAC_PATCHED, OWN_LINUX_ANCHOR, OWN_LINUX_PATCHED, OWN_MARKER,
  snotraOwnNetwork,
  patchChromiumRendezvous, RENDEZVOUS_PREFIX, RENDEZVOUS_ANCHOR, RENDEZVOUS_PATCHED,
  patchReadCarveOuts, CARVE_OUT_ANCHOR, CARVE_OUT_PATCHED, CARVE_OUT_AGAIN_ANCHOR, CARVE_OUT_AGAIN_PATCHED,
};
