'use strict';

/**
 * What the sandbox refused during one run, in a form the chat can show and
 * the model can act on (#792).
 *
 * The runtime records each refusal as one text line, in three dialects:
 *
 * - **macOS Seatbelt** (log monitor): `curl(4711) deny(1) file-write-create /Users/me/x`
 *   — also `file-read-*` for the protected locations and `network-outbound
 *   remote:*:5432` for a connection that bypassed the proxy (Seatbelt names
 *   the port, not the address);
 * - **Linux** (seccomp observer, write intents only): `deny openat /home/me/x`;
 * - **the network proxy**: `deny network-outbound host:443 (host is not on the allow list)`
 *   and `deny http-request GET https://host/path (reason)`.
 *
 * The lines are parsed here, not guessed from stderr. A program that writes a
 * cache writes hundreds of files, so writes are folded into the folder they
 * share — as long as that folder is not one of the broad ones every program
 * shares (`~/Library/Caches`, `~/.cache`, …), where folding would hide which
 * program it was.
 */

const KINDS = Object.freeze({
  /** A write outside the workspace and the run's temp directory. */
  WRITE: 'write',
  /** A read of a location the sandbox keeps closed (credentials, profiles). */
  READ: 'read',
  /** A connection through the sandbox's proxy to a host the run may not reach. */
  NETWORK: 'network',
  /** A connection that bypassed the proxy (`psql`, `ssh`, …); never allowable. */
  DIRECT: 'direct',
  /** Anything else the sandbox refused (system services, sockets, sysctl); not shown. */
  OTHER: 'other',
});

/** Lines kept for the raw view; the runtime keeps at most 100 itself. */
const MAX_RAW_LINES = 100;
/** Entries kept after grouping; the rest is counted, not listed. */
const MAX_ENTRIES = 20;

const SEATBELT_LINE = /^(.*)\((\d+)\) deny\(\d+\) (\S+)(?: (.*))?$/;
const PROXY_OUTBOUND = /^deny network-outbound (\S+) \((.*)\)$/;
const PROXY_REQUEST = /^deny http-request (\S+) (\S+) \((.*)\)$/;
const LINUX_LINE = /^deny (\S+) (\/.*)$/;

/**
 * A Chromium-based browser, by the name Seatbelt logs for its process (#1474).
 * The kernel may cut a long name short (`Google Chrome He`), so the start of
 * the name decides; `chrome` also covers `chrome-headless-shell`, and not
 * `chrome_crashpad_handler`.
 */
const CHROMIUM_PROCESS = /^(?:Google Chrome|Chromium|chrome|Microsoft Edge|Brave Browser|Arc|Vivaldi|Opera)\b/i;

/**
 * Whether a refusal the model is told about came from a Chromium-based
 * browser (#1474). Refused system services (`other`) do not count: a headless
 * browser that works is refused a dozen of them on every run.
 *
 * @param {Violation|null} v
 */
function isChromiumRefusal(v) {
  return !!v && v.kind !== KINDS.OTHER && CHROMIUM_PROCESS.test(v.process || '');
}

/**
 * Why the proxy refused a connection, as far as Snotra acts on it (#792).
 * With a live prompt in place the runtime no longer says "not on the allow
 * list": a connection nobody could be asked about — no single run to put it
 * to, or the command gave up before the user decided — comes back as "permission prompt
 * failed". For the user and the model that is the same thing, a host outside
 * the run's network domains, and it is the one a card after the run may
 * offer. "user denied" is a decision already taken and is not offered again.
 */
const NETWORK_REASONS = Object.freeze({
  NOT_ALLOWED: 'host is not on the allow list',
  USER_DENIED: 'user denied',
  DENY_LIST: 'host is on the deny list',
});
const UNASKED_REASON = 'permission prompt failed';

/**
 * One refusal. `observed`: a Linux write attempt the runtime filtered against
 * its start lists only.
 *
 * @typedef {{ kind: string, target: string, operation: string, process?: string, reason?: string,
 *   observed?: boolean }} Violation
 *
 * @typedef {{ kind: string, target: string, count: number, folder?: boolean, operations: string[],
 *   reason?: string, allow?: string[] }} ViolationEntry
 *
 * `chromium`: a Chromium-based browser was among the programs refused (#1474).
 *
 * @typedef {{ entries: ViolationEntry[], moreEntries: number, total: number, raw: string[],
 *   chromium?: true }} ViolationSummary
 */

/**
 * Whether a Seatbelt `network-outbound` target is the sandbox's own proxy
 * (#1164): one of its ports, on a loopback address or on `*`. Seatbelt logs
 * a refused connection without its address (`remote:*:49283`), so the port
 * is all there is to go by; the proxy's is an ephemeral one the runtime
 * picked, and a refused attempt to reach it went to the proxy, not around
 * it. On macOS CI a curl through the proxy exited 0 with such a line next to
 * it — one attempt refused, another one through.
 *
 * @param {string} target
 * @param {number[]} proxyPorts
 */
function isProxyTarget(target, proxyPorts) {
  if (proxyPorts.length === 0) return false;
  const m = /^(?:remote:)?(.*):(\d+)$/.exec(target);
  if (!m || !proxyPorts.includes(Number(m[2]))) return false;
  const host = m[1].replace(/^\[(.*)\]$/, '$1').toLowerCase();
  return host === '*' || host === 'localhost' || host === '::1'
    || /^(?:::ffff:)?127\.\d+\.\d+\.\d+$/.test(host);
}

/**
 * @param {unknown} line  one violation line as the runtime stored it
 * @param {{ proxyPorts?: number[] }} [options]  the ports of the sandbox's own network proxy
 * @returns {Violation|null}
 */
function parseViolationLine(line, { proxyPorts = [] } = {}) {
  const text = String(line ?? '').trim();
  if (!text) return null;

  let m = PROXY_OUTBOUND.exec(text);
  if (m) {
    const reason = m[2] === UNASKED_REASON ? NETWORK_REASONS.NOT_ALLOWED : m[2];
    return { kind: KINDS.NETWORK, target: m[1], operation: 'network-outbound', reason };
  }

  m = PROXY_REQUEST.exec(text);
  if (m) {
    return { kind: KINDS.NETWORK, target: hostOfUrl(m[2]) || m[2], operation: `http-request ${m[1]}`, reason: m[3] };
  }

  m = SEATBELT_LINE.exec(text);
  if (m) {
    const [, process, , operation, rest = ''] = m;
    const target = operation.startsWith('file-') ? withoutTrailingSlash(rest.trim()) : rest.trim();
    const base = { operation, process: process.trim(), target };
    if (operation.startsWith('file-write')) return { ...base, kind: KINDS.WRITE };
    if (operation.startsWith('file-read')) return { ...base, kind: KINDS.READ };
    // A path is a local socket, not a host: nothing left the machine. Nor did
    // a connection to the sandbox's own proxy, which is no bypass of it.
    if (operation === 'network-outbound' && target && !target.startsWith('/')
      && !isProxyTarget(target, proxyPorts)) return { ...base, kind: KINDS.DIRECT };
    return { ...base, kind: KINDS.OTHER };
  }

  // The kernel reports write *attempts*; the runtime filters them against the
  // lists it had at start, before any run had a workspace (`observed`).
  m = LINUX_LINE.exec(text);
  if (m) return { kind: KINDS.WRITE, target: withoutTrailingSlash(m[2]), operation: m[1], observed: true };

  return { kind: KINDS.OTHER, target: '', operation: text };
}

/**
 * `mkdir -p` names the folders it makes with a slash at the end; the path is the same.
 *
 * @param {string} p
 * @returns {string}
 */
function withoutTrailingSlash(p) {
  return p.length > 1 ? p.replace(/\/+$/, '') || '/' : p;
}

/**
 * @param {string} url
 * @returns {string}
 */
function hostOfUrl(url) {
  try {
    const u = new URL(url);
    return u.port ? `${u.hostname}:${u.port}` : `${u.hostname}:${u.protocol === 'http:' ? 80 : 443}`;
  } catch {
    return '';
  }
}

/**
 * Folders many programs share: a group that only has one of these in common is not one program's.
 *
 * @param {unknown} homeDir
 * @returns {Set<string>}
 */
function broadFolders(homeDir) {
  const home = trimSlash(homeDir);
  const shared = ['/', '/Users', '/home', '/private', '/private/var', '/private/var/folders', '/private/tmp',
    '/tmp', '/var', '/var/folders', '/var/tmp', '/opt', '/usr', '/usr/local', '/etc', '/Library',
    '/Library/Caches', '/Applications'];
  if (!home) return new Set(shared);
  const inHome = ['', '/Library', '/Library/Caches', '/Library/Application Support', '/Library/Preferences',
    '/Library/Containers', '/Library/Group Containers', '/Library/Logs', '/.cache', '/.config', '/.local',
    '/.local/share', '/.local/state', '/Documents', '/Desktop', '/Downloads'];
  return new Set([...shared, ...inHome.map((p) => `${home}${p}`)]);
}

/**
 * The folder one level above a blocked path, for "allow a little wider"
 * (#792): the program's cache folder instead of one version's subfolder.
 * Null where that would be a folder many programs share, the home folder or
 * something above it.
 *
 * @param {unknown} target
 * @param {unknown} [homeDir]
 * @returns {string|null}
 */
function widerFolder(target, homeDir = '') {
  const parent = parentOf(trimSlash(target));
  const home = trimSlash(homeDir);
  if (broadFolders(homeDir).has(parent)) return null;
  if (home && (parent === home || home.startsWith(`${parent}/`))) return null;
  return parent;
}

// Which hosts a card may open, and "a little wider" (#792): shared with the
// policy rules in the core (#1172).
const { widerHost, grantedHosts } = require('../../shared/runtime/granted-hosts');

/** @param {unknown} p */
function trimSlash(p) {
  const s = String(p || '');
  return s.length > 1 ? s.replace(/\/+$/, '') : s;
}

/** @param {string} p */
function parentOf(p) {
  const i = p.lastIndexOf('/');
  return i <= 0 ? '/' : p.slice(0, i);
}

/**
 * @param {string} a
 * @param {string} b
 */
function commonFolder(a, b) {
  const pa = a.split('/');
  const pb = b.split('/');
  /** @type {string[]} */
  const out = [];
  for (let i = 0; i < Math.min(pa.length, pb.length) && pa[i] === pb[i]; i += 1) out.push(pa[i]);
  return out.join('/') || '/';
}

/**
 * Folds written paths into groups that share a folder below the broad ones.
 * Returns `{ target, folder, count }`: `folder` is true when the target is a
 * folder that stands for several written paths.
 *
 * @param {string[]} paths
 * @param {unknown} [homeDir]
 * @returns {Array<{ target: string, folder: boolean, count: number }>}
 */
function groupWrites(paths, homeDir) {
  const broad = broadFolders(homeDir);
  /** @type {Array<{ target: string, folder: boolean, count: number }>} */
  const groups = [];
  for (const path of [...new Set(paths)].sort()) {
    const g = groups.find((x) => !broad.has(commonFolder(x.folder ? x.target : parentOf(x.target), parentOf(path))));
    if (g) {
      g.target = commonFolder(g.folder ? g.target : parentOf(g.target), parentOf(path));
      g.folder = true;
      g.count += 1;
    } else {
      groups.push({ target: path, folder: false, count: 1 });
    }
  }
  return groups;
}

/**
 * Every Seatbelt run refuses a few system queries (`sysctl-read
 * kern.iossupportversion`, `system-info`, `mach-lookup`) that no program
 * needs to succeed; those are left out, and a run that only had those has
 * nothing to show.
 *
 * On Linux the observer reports what the kernel saw a program *try*, checked
 * against the write rules the runtime had when it started — without the
 * workspace of any run. `isPermittedWrite` checks such an attempt against the
 * run's own rules, and an attempt the run was allowed is no refusal. It gets
 * the operation as well: `mkdir -p` tries every folder on its way, the ones
 * that exist already too, and those attempts wrote nothing.
 *
 * @param {string[]} lines  the run's violation lines, oldest first
 * @param {{homeDir?: string, isPermittedWrite?: (path: string, operation: string) => boolean,
 *   proxyPorts?: number[]}} [options]
 * @returns {ViolationSummary|null}
 */
function summarizeViolations(lines, { homeDir = '', isPermittedWrite, proxyPorts = [] } = {}) {
  const list = (Array.isArray(lines) ? lines : []).map((l) => String(l ?? '').trim()).filter(Boolean);
  if (list.length === 0) return null;
  const permitted = typeof isPermittedWrite === 'function' ? isPermittedWrite : () => false;
  const parsed = list.map((l) => parseViolationLine(l, { proxyPorts })).map((p) => (p?.observed && permitted(p.target, p.operation) ? null : p));

  /** @type {ViolationEntry[]} */
  const entries = [];
  /** @type {Map<string, ViolationEntry>} */
  const byKey = new Map();
  // `count` is the number of paths a write group stands for, and the number
  // of refusals for everything else.
  /**
   * @param {string} kind
   * @param {string} target
   * @param {string} operation
   * @param {{ count?: number, folder?: boolean, reason?: string }} [options]
   */
  const add = (kind, target, operation, { count = 1, ...extra } = {}) => {
    const key = `${kind}\u0000${target}`;
    let e = byKey.get(key);
    if (!e) {
      e = { kind, target, count: 0, operations: [], ...extra };
      byKey.set(key, e);
      entries.push(e);
    }
    e.count += count;
    if (operation && !e.operations.includes(operation)) e.operations.push(operation);
    return e;
  };

  const writes = parsed.filter((p) => p !== null).filter((p) => p.kind === KINDS.WRITE);
  /** @type {Map<string, Set<string>>} */
  const writeOps = new Map();
  for (const w of writes) {
    let operations = writeOps.get(w.target);
    if (!operations) {
      operations = new Set();
      writeOps.set(w.target, operations);
    }
    operations.add(w.operation);
  }
  for (const g of groupWrites(writes.map((w) => w.target), homeDir)) {
    /** @type {Set<string>} */
    const ops = new Set();
    for (const [path, set] of writeOps) {
      if (path === g.target || (g.folder && path.startsWith(`${g.target}/`))) set.forEach((o) => ops.add(o));
    }
    const e = add(KINDS.WRITE, g.target, '', { count: g.count, ...(g.folder ? { folder: true } : {}) });
    e.operations.push(...[...ops].sort());
  }
  for (const p of parsed) {
    if (!p || p.kind === KINDS.WRITE || p.kind === KINDS.OTHER) continue;
    const e = add(p.kind, p.target, p.operation);
    if (p.reason && !e.reason) e.reason = p.reason;
  }
  if (entries.length === 0) return null;

  /** @type {string[]} */
  const order = [KINDS.WRITE, KINDS.READ, KINDS.NETWORK, KINDS.DIRECT];
  entries.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
  const relevant = list.filter((l, i) => parsed[i] && parsed[i].kind !== KINDS.OTHER);
  return {
    entries: entries.slice(0, MAX_ENTRIES),
    moreEntries: Math.max(0, entries.length - MAX_ENTRIES),
    total: relevant.length,
    raw: relevant.slice(-MAX_RAW_LINES),
    ...(parsed.some(isChromiumRefusal) ? { chromium: /** @type {true} */ (true) } : {}),
  };
}

/**
 * What the model is told when a Chromium-based browser was refused (#1474).
 * Checked on macOS 27 with Chrome 159 and chrome-headless-shell 148 and 1228
 * (Playwright's revision): the app needs the clipboard, the window server and
 * more, and still crashes; the shell runs with Chromium's rendezvous service,
 * which the runtime patch opens, and these switches. Its proxy needs a
 * password the shell has no way to pass, so it reaches no network.
 */
const CHROMIUM_NOTE = 'A Chromium-based browser was refused. Google Chrome and the other browser apps (Chromium, Edge, '
  + 'Brave) cannot run in the sandbox at all, whatever the switches. chrome-headless-shell can, for files in the '
  + 'project folder (no network): MAC_CHROMIUM_TMPDIR="$TMPDIR" <path to chrome-headless-shell> --no-sandbox '
  + '--use-mock-keychain --user-data-dir="$TMPDIR/chrome" --screenshot=out.png (or --print-to-pdf=out.pdf) '
  + 'file://<absolute path>. Playwright keeps it under ~/Library/Caches/ms-playwright, Puppeteer under '
  + '~/.cache/puppeteer. If it is not installed, or the task needs the network or the user\'s own browser '
  + 'profile, tell the user instead.';

/**
 * What the model reads about the refusals, in place of the runtime's raw
 * violation lines: one line per resource, then what to do.
 *
 * @param {ViolationSummary|null|undefined} summary
 * @returns {string}
 */
function describeForModel(summary) {
  if (!summary || summary.entries.length === 0) return '';
  /** @type {Record<string, string>} */
  const label = {
    [KINDS.WRITE]: 'write outside the workspace',
    [KINDS.READ]: 'read of a protected location',
    [KINDS.NETWORK]: 'connection to a host outside network_domains',
    [KINDS.DIRECT]: 'direct connection that bypassed the sandbox proxy (cannot be allowed)',
  };
  const lines = summary.entries.map((e) => {
    const what = e.folder ? `${e.target}/ (${e.count} paths)` : e.target;
    return `- ${label[e.kind]}: ${what}${e.reason ? ` (${e.reason})` : ''}`;
  });
  if (summary.moreEntries > 0) lines.push(`- and ${summary.moreEntries} more`);
  // A host the user turned down while the command ran is not one to declare again.
  const hasNetwork = summary.entries.some((e) => e.kind === KINDS.NETWORK && e.reason !== NETWORK_REASONS.USER_DENIED);
  return [
    '<sandbox_blocked>',
    'The sandbox refused the following during this run. The user sees the same list in the chat.',
    ...lines,
    'Do not work around it: no other location, tool, environment variable or setting to get past the sandbox. '
      + 'Tell the user what was blocked and why the task needs it.'
      + (hasNetwork ? ' A host the task really needs may be named in network_domains of a new call, which the user approves.' : ''),
    // #1474: a browser app cannot run in the sandbox, the headless shell can.
    ...(summary.chromium ? [CHROMIUM_NOTE] : []),
    '</sandbox_blocked>',
  ].join('\n');
}

module.exports = {
  KINDS,
  NETWORK_REASONS,
  widerHost,
  grantedHosts,
  MAX_ENTRIES,
  MAX_RAW_LINES,
  parseViolationLine,
  summarizeViolations,
  describeForModel,
  groupWrites,
  widerFolder,
  broadFolders,
};
