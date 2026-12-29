'use strict';

// HTML files as live pages in the file preview (#479).
//
// The page runs, scripts included, but nowhere near the app:
//
//   * its own `WebContentsView`, laid by main over the preview column — its
//     own renderer process, no preload, `sandbox`, `contextIsolation`, no
//     Node. The app's renderer keeps its CSP and its `webPreferences`; an
//     `<iframe>` would have needed both relaxed (`frame-src`, `script-src`).
//   * its own in-memory session. Nothing the page stores outlives the app,
//     and every page gets a host of its own, so no two pages share an origin.
//   * its own scheme, `snotra-html:`, which only that session knows. The URL
//     carries the absolute path of the file, so `../../..` and `/etc/x`
//     resolve to paths outside the folder and are refused by name instead of
//     being clamped to the root without a word.
//   * hardly any network (#1709). A script, a stylesheet, a font or an image
//     comes over https from the known CDNs and from servers the user allowed
//     for the workspace. Every other request that is not `snotra-html:`,
//     `data:`, `blob:` or `about:` is cancelled and listed — `fetch` too,
//     whatever the server; proxy settings that lead every other server
//     nowhere and the WebRTC policy catch what does not pass `webRequest`.
//   * no permissions, no downloads, no dialogs, no popups, no navigation of
//     its own: a link leads out only after a click — another HTML file of the
//     folder opens in the preview, a web address in the browser.
//
// The renderer only says which file and where the view goes; it never sees a
// byte of the page. Main reads every file through the same checks as images
// and PDFs (`readWorkspaceFile`: inside the folder lexically and after
// `realpath`, a regular file, a size limit).

const nodePath = require('path');
const { randomBytes } = require('crypto');
const {
  HTML_PREVIEW_SCHEME,
  HTML_PREVIEW_PARTITION,
  MAX_HTML_PREVIEW_BYTES,
  MAX_HTML_ASSET_BYTES,
  MAX_HTML_PREVIEW_BLOCKED,
  HTML_PREVIEW_ERRORS: ERRORS,
  HTML_PREVIEW_BLOCK_REASONS: BLOCK,
  HTML_PREVIEW_USER_AGENT_TOKEN,
  HTML_PREVIEW_CDN_HOSTS,
  previewNetworkRequest,
  isHtmlFileName,
  htmlPreviewMimeType,
  parseChatLink,
} = require('../../shared/contracts/html-preview');
const { isOpenableUrl } = require('../../shared/contracts/links');

/**
 * @param {WorkspaceFileRead} read
 * @returns {read is Extract<WorkspaceFileRead, { reason: string }>}
 */
function isRefused(read) {
  return Boolean(read.reason);
}

const SCHEME_PREFIX = `${HTML_PREVIEW_SCHEME}:`;

// What never leaves the machine. `about:` for `about:blank` frames.
const LOCAL_SCHEMES = new Set([SCHEME_PREFIX, 'data:', 'blob:', 'about:']);

// A link leads out of the page only this long after a click or a key press:
// `location = 'https://…?' + document.body.innerText` must not open a tab.
const GESTURE_WINDOW_MS = 1000;
const GESTURE_INPUTS = new Set(['mouseDown', 'mouseUp', 'rawKeyDown', 'keyDown', 'gestureTap', 'touchEnd']);

// A page that does not answer within this time is taken to be stuck, and a
// reload starts its process anew instead of waiting on it.
const SCROLL_READ_TIMEOUT_MS = 500;

// How long to wait for a process ended on purpose before loading anew.
const PROCESS_EXIT_TIMEOUT_MS = 500;

// The isolated world for reading and restoring the scroll position: the
// page's own script can neither see nor fake what runs there.
const ISOLATED_WORLD_ID = 1479;

const BLOCKED_PUSH_DELAY_MS = 100;
const MAX_LISTED_URL_LENGTH = 400;

// Requests that slip past `webRequest` — WebRTC over TCP, a preconnect — go
// to a proxy that is not there.
const NOWHERE_PROXY = '127.0.0.1:9';

// Failures that say nothing about the server: a page left or reloaded while
// it loaded, what main cancelled itself, and Chromium's look into its cache
// before it loads a font for real.
const OWN_ENDINGS = new Set(['net::ERR_ABORTED', 'net::ERR_BLOCKED_BY_CLIENT', 'net::ERR_CACHE_MISS']);

// Failures on the way to a server. Others — a wrong content type, say — come
// from one that answered, and nobody is told they may be offline.
const NO_CONNECTION = /^net::ERR_(?:INTERNET_DISCONNECTED|NAME_NOT_RESOLVED|NAME_RESOLUTION_FAILED|ADDRESS_UNREACHABLE|TIMED_OUT|CONNECTION_\w+|PROXY_CONNECTION_FAILED|TUNNEL_CONNECTION_FAILED|NETWORK_\w+)$/;

// Window coordinates beyond any screen are no position.
const MAX_COORDINATE = 100000;

/** @type {Record<string, number>} */
const STATUS_FOR_REASON = {
  [ERRORS.OUTSIDE_WORKSPACE]: 403,
  [ERRORS.TOO_LARGE]: 413,
};

/** The scheme for the app's start, before `app.whenReady()`. */
const HTML_PREVIEW_SCHEME_PRIVILEGES = Object.freeze({
  scheme: HTML_PREVIEW_SCHEME,
  // `standard` for relative URLs and an origin per host, `secure` for the
  // APIs a page expects (`crypto.randomUUID`), fetch and CORS for a page that
  // reads `data.json` next to it. No service workers, no bypass of any CSP.
  privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
});

/**
 * The session's proxy settings: an allowed server goes the way the system
 * takes to it, everything else nowhere. Without a system proxy, exceptions
 * from the proxy that is not there say all of it. With one it takes a script.
 * That is not used for both: on Linux, Electron 45 answers every script,
 * stylesheet, font and image of a page with
 * ERR_MANDATORY_PROXY_CONFIGURATION_FAILED once a proxy script is set. Behind
 * a system proxy there, they stay unreachable — closed, not open.
 *
 * @param {Record<string, string>} routes  server → the system's answer, "DIRECT" or "PROXY host:port"
 * @returns {import('electron').ProxyConfig}
 */
function proxyConfig(routes) {
  if (Object.values(routes).every((way) => way === 'DIRECT')) {
    return {
      mode: 'fixed_servers',
      proxyRules: `http://${NOWHERE_PROXY}`,
      proxyBypassRules: Object.keys(routes).map((host) => `https://${host}:443`).join(','),
    };
  }
  const script = `var routes = ${JSON.stringify(routes)};
function FindProxyForURL(url, host) {
  if (url.substring(0, 6) === 'https:' && Object.prototype.hasOwnProperty.call(routes, host)) return routes[host];
  return ${JSON.stringify(`PROXY ${NOWHERE_PROXY}`)};
}`;
  return { mode: 'pac_script', pacScript: `data:application/x-ns-proxy-autoconfig;base64,${Buffer.from(script).toString('base64')}` };
}

/** @param {unknown} url */
function schemeOf(url) {
  const match = /^([a-z][a-z0-9+.-]*:)/i.exec(String(url ?? ''));
  return match ? match[1].toLowerCase() : '';
}

/**
 * The segments of an absolute path as they go into the URL, or null.
 *
 * @param {string} absPath
 * @param {string} platform
 */
function pathSegments(absPath, platform) {
  if (platform === 'win32') {
    const resolved = nodePath.win32.resolve(absPath);
    // A drive path only; a UNC share has no place in this scheme.
    if (!/^[A-Za-z]:\\/.test(resolved)) return null;
    const [drive, ...rest] = resolved.split('\\');
    return [drive, ...rest.filter(Boolean)];
  }
  return nodePath.posix.resolve(absPath).split('/').slice(1).filter(Boolean);
}

/**
 * @param {string} host
 * @param {string} absPath
 * @param {string} platform
 */
function previewUrl(host, absPath, platform) {
  const segments = pathSegments(absPath, platform);
  if (!segments) return null;
  return `${HTML_PREVIEW_SCHEME}://${host}/${segments.map(encodeURIComponent).join('/')}`;
}

/**
 * `{ host, absPath, fragment }` for a URL of the scheme, null for anything
 * else. `absPath` is null when the path cannot be a file — an encoded
 * separator, or on Windows no drive in front.
 *
 * @param {string} rawUrl
 * @param {string} platform
 * @returns {{ host: string, absPath: string|null, fragment: string }|null}
 */
function parsePreviewUrl(rawUrl, platform) {
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  if (url.protocol !== SCHEME_PREFIX) return null;
  const fragment = url.hash ? safeDecode(url.hash.slice(1)) ?? '' : '';
  /** @type {{ host: string, absPath: string|null, fragment: string }} */
  const base = { host: url.host.toLowerCase(), absPath: null, fragment };
  /** @type {string[]} */
  const segments = [];
  for (const raw of url.pathname.split('/').slice(1).filter(Boolean)) {
    const segment = safeDecode(raw);
    if (segment === null || /[\\/\0]/.test(segment)) return base;
    segments.push(segment);
  }
  if (platform === 'win32') {
    const [drive, ...rest] = segments;
    if (!/^[A-Za-z]:$/.test(drive ?? '')) return base;
    return { ...base, absPath: nodePath.win32.join(`${drive}\\`, ...rest) };
  }
  return { ...base, absPath: `/${segments.join('/')}` };
}

/** @param {string} text */
function safeDecode(text) {
  try {
    return decodeURIComponent(text);
  } catch {
    return null;
  }
}

/**
 * What `readWorkspaceFile` answers: the file's bytes, or the reason it is not
 * shown (a code of HTML_PREVIEW_ERRORS) and, for a file that is too large, its size.
 *
 * @typedef {{ buffer: Buffer, stats: { size: number, mtimeMs: number }, reason?: undefined, size?: undefined }
 *   | { reason: string, size?: number, buffer?: undefined, stats?: undefined }} WorkspaceFileRead
 */

/**
 * One open page: the view and everything main knows about what it asked for.
 *
 * @typedef {object} PageState
 * @property {string} host  its own origin, and the id the renderer knows it by
 * @property {string} root
 * @property {string} filePath
 * @property {string} url
 * @property {Map<string, { size: number, mtimeMs: number }>} resources  every file it loaded, as it was then
 * @property {Set<string>} missing  files it asked for and did not find
 * @property {Array<{ url: string, reason: string }>} blocked
 * @property {Set<string>} blockedKeys
 * @property {number} blockedTotal
 * @property {Set<string>} allowedHosts  servers the user allowed for the page's workspace (#1709)
 * @property {Set<string>} askedHosts  servers it would load from, were they allowed
 * @property {Set<string>} usedHosts  servers it loaded from since it was opened, and allowed ones it tried
 * @property {number} unreachable  files allowed servers did not deliver
 * @property {boolean} offline  a server did not answer at all
 * @property {ReturnType<typeof setTimeout>|null} blockedTimer
 * @property {number} gestureAt  when the last click or key press reached the page, 0 for none
 * @property {[number, number]|null} restoreScroll
 * @property {boolean} unresponsive
 * @property {number} expectedExits  render processes ended on purpose, still to be reported
 * @property {Promise<unknown>|null} runningCheck
 * @property {Promise<unknown>|null} queuedCheck
 * @property {boolean} closed
 *
 * @typedef {PageState & { view: import('electron').WebContentsView }} Page
 */

/**
 * @param {object} deps
 * @param {Pick<typeof import('electron').session, 'fromPartition'>} deps.session
 * @param {typeof import('electron').WebContentsView} deps.WebContentsView
 * @param {Pick<import('electron').Shell, 'openExternal' | 'openPath'>} deps.shell
 * @param {() => import('electron').BrowserWindow|null} deps.getMainWindow
 * @param {() => string|null|undefined} deps.getWorkspaceRoot
 * @param {(root: string, absPath: string, maxBytes: number) => Promise<WorkspaceFileRead>} deps.readWorkspaceFile
 * @param {(absPath: string) => Promise<{ absPath?: string, error?: string }>} deps.resolveCheckedWorkspacePath
 * @param {(absPath: string) => Promise<{ size: number, mtimeMs: number, isFile?: () => boolean }>} deps.stat
 * @param {(payload: object) => unknown} [deps.push]
 * @param {{ read: (root: string) => Promise<string[]>, change: (root: string, hosts: string[], allowed: boolean) => Promise<string[]> }} [deps.hosts]
 *   the servers allowed per workspace (#1709)
 * @param {(url: string) => Promise<string>} [deps.resolveProxy]  the system's way to a server, as `Session.resolveProxy` answers
 * @param {(absPath: string) => boolean|Promise<boolean>} [deps.isKnownWorkspace]  a folder opened before, where a chat link may start a chat (#1542)
 * @param {string} [deps.appVersion]  goes into the pages' user agent
 * @param {string} [deps.platform]
 * @param {() => number} [deps.now]
 * @param {() => string} [deps.newHost]
 * @param {{ warn?: (...args: unknown[]) => void, error?: (...args: unknown[]) => void }} [deps.log]
 */
function createHtmlPreviewService({
  session,
  WebContentsView,
  shell,
  getMainWindow,
  getWorkspaceRoot,
  // (root, absPath, maxBytes) → { buffer, stats } | { reason, size? }
  readWorkspaceFile,
  // (absPath) → { absPath } | { error } — the folder check of the tree's menu.
  resolveCheckedWorkspacePath,
  stat,
  push = () => {},
  hosts: hostStore = { read: async () => [], change: async () => [] },
  resolveProxy = async () => 'DIRECT',
  isKnownWorkspace = () => false,
  appVersion = '',
  platform = process.platform,
  now = Date.now,
  newHost = () => randomBytes(16).toString('hex'),
  log = console,
}) {
  const path = platform === 'win32' ? nodePath.win32 : nodePath.posix;
  /** @type {Map<string, Page>} */
  const pages = new Map();
  /** @type {Map<number, Page>} */
  const pagesByContents = new Map();
  /** @type {Promise<import('electron').Session>|null} */
  let sessionReady = null;
  /** @type {import('electron').BrowserWindow|null} */
  let watchedWindow = null;
  let routedBy = '';
  /** @type {Promise<unknown>} */
  let routing = Promise.resolve();
  // Taken back since the start, as "root\0host": these may be brought back.
  /** @type {Set<string>} */
  const takenBack = new Set();

  function setUpSession() {
    const ses = session.fromPartition(HTML_PREVIEW_PARTITION);
    ses.protocol.handle(HTML_PREVIEW_SCHEME, (request) => serve(request));
    ses.webRequest.onBeforeRequest((details, callback) => {
      const scheme = schemeOf(details.url);
      if (LOCAL_SCHEMES.has(scheme)) {
        callback({});
        return;
      }
      const page = pageOf(details);
      const host = page ? previewNetworkRequest(details) : null;
      if (page && host && isAllowed(page, host)) {
        // One the user allowed shows even when it does not answer: there it is taken back.
        if (page.allowedHosts.has(host)) use(page, host);
        callback({});
        return;
      }
      if (page && host) page.askedHosts.add(host);
      if (page) record(page, details.url, scheme === 'file:' ? BLOCK.OUTSIDE_WORKSPACE : BLOCK.NETWORK);
      callback({ cancel: true });
    });
    // Where the page lies is nobody's business. Chromium sends no referrer
    // from this scheme; this holds should that change.
    ses.webRequest.onBeforeSendHeaders((details, callback) => {
      const requestHeaders = Object.fromEntries(
        Object.entries(details.requestHeaders ?? {}).filter(([name]) => name.toLowerCase() !== 'referer'));
      callback({ requestHeaders });
    });
    ses.webRequest.onCompleted((details) => {
      const page = pageOf(details);
      const host = page ? previewNetworkRequest(details) : null;
      if (!page || !host) return;
      if (details.statusCode >= 400) record(page, details.url, BLOCK.UNREACHABLE);
      else use(page, host);
    });
    ses.webRequest.onErrorOccurred((details) => {
      const page = pageOf(details);
      const host = page ? previewNetworkRequest(details) : null;
      if (!page || !host || !isAllowed(page, host) || OWN_ENDINGS.has(details.error)) return;
      if (NO_CONNECTION.test(details.error)) page.offline = true;
      record(page, details.url, BLOCK.UNREACHABLE);
    });
    ses.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    ses.setPermissionCheckHandler(() => false);
    ses.setDevicePermissionHandler?.(() => false);
    ses.on('will-download', (event, item, contents) => {
      event.preventDefault();
      const page = pagesByContents.get(contents?.id);
      if (page) record(page, item?.getURL?.() ?? '', BLOCK.DOWNLOAD);
    });
    // The spell checker would fetch its dictionaries from the web.
    ses.setSpellCheckerEnabled?.(false);
    // A page can tell it runs in Snotra and offer chat links (#1542).
    const token = appVersion ? `${HTML_PREVIEW_USER_AGENT_TOKEN}/${appVersion}` : HTML_PREVIEW_USER_AGENT_TOKEN;
    const agent = ses.getUserAgent?.() ?? '';
    ses.setUserAgent?.(agent ? `${agent} ${token}` : token);
    return Promise.resolve(ses);
  }

  /** @param {{ webContentsId?: number }} details */
  function pageOf(details) {
    return details.webContentsId === undefined ? undefined : pagesByContents.get(details.webContentsId);
  }

  /**
   * @param {PageState} page
   * @param {string} host
   */
  function isAllowed(page, host) {
    return HTML_PREVIEW_CDN_HOSTS.includes(host) || page.allowedHosts.has(host);
  }

  /**
   * @param {PageState} page
   * @param {string} host
   */
  function use(page, host) {
    if (page.usedHosts.has(host)) return;
    page.usedHosts.add(host);
    scheduleBlockedPush(page);
  }

  /**
   * Opens the way to the allowed servers of every open page and closes every
   * other. Asked anew with each load: a VPN or a network change may have moved
   * the system's proxy. One at a time, so that the last one stands.
   *
   * @param {Iterable<string>} [more]  servers of a page about to open
   */
  function route(more = []) {
    const wanted = [...more];
    routing = routing.then(async () => {
      const ses = await ensureSession();
      const names = new Set([...HTML_PREVIEW_CDN_HOSTS, ...wanted, ...[...pages.values()].flatMap((page) => [...page.allowedHosts])]);
      /** @type {Record<string, string>} */
      const routes = {};
      await Promise.all([...names].sort().map(async (host) => {
        routes[host] = await Promise.resolve(resolveProxy(`https://${host}/`)).catch(() => /* no answer: straight there */ '') || 'DIRECT';
      }));
      const config = proxyConfig(Object.fromEntries(Object.entries(routes).sort(([a], [b]) => (a < b ? -1 : 1))));
      const wantedBy = JSON.stringify(config);
      if (wantedBy === routedBy) return;
      await ses.setProxy?.(config);
      routedBy = wantedBy;
    }).catch((err) => log.warn?.('HTML preview: the proxy could not be set:', err?.message ?? err));
    return routing;
  }

  /**
   * Allows servers for the open workspace's pages, or takes them back, and
   * loads its open pages anew. Allowed is only what an open page asked for, or
   * what was taken back since the start: the renderer cannot name a server of
   * its own.
   *
   * @param {string[]} names
   * @param {boolean} allowed
   */
  async function setHosts(names, allowed) {
    const active = getWorkspaceRoot();
    if (typeof active !== 'string' || !active) return { ok: false };
    const root = path.resolve(active);
    const here = [...pages.values()].filter((page) => page.root === root);
    if (!names.length || (allowed && !names.every((name) =>
      takenBack.has(`${root}\0${name}`) || here.some((page) => page.askedHosts.has(name))))) return { ok: false };
    /** @type {string[]} */
    let now;
    /** @type {string[]} */
    let before;
    try {
      before = await hostStore.read(root);
      now = await hostStore.change(root, names, allowed);
    } catch (err) {
      log.warn?.('HTML preview: the servers could not be stored:', /** @type {Error} */ (err)?.message ?? err);
      return { ok: false };
    }
    if (allowed && !names.every((name) => now.includes(name))) return { ok: false };
    for (const name of names) {
      if (allowed) takenBack.delete(`${root}\0${name}`);
      else if (before.includes(name)) takenBack.add(`${root}\0${name}`);
    }
    for (const page of here) page.allowedHosts = new Set(now);
    // Taken back, the page starts in a fresh process: the old one would go on
    // showing what its memory cache has of the server.
    await Promise.all(here.map((page) => reload(page.host, { fresh: !allowed })));
    return { ok: true };
  }

  function ensureSession() {
    if (!sessionReady) sessionReady = setUpSession();
    return sessionReady;
  }

  // ── What the page gets ──────────────────────────────────────────────────

  /** @param {Request} request */
  async function serve(request) {
    const target = parsePreviewUrl(request.url, platform);
    const page = target ? pages.get(target.host) : null;
    if (!target || !page) return new Response(null, { status: 404 });
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405 });
    if (!target.absPath) {
      // On Windows `../../..` climbs above the drive: no file path, but the
      // notice still says where it pointed.
      record(page, safeDecode(new URL(request.url).pathname) ?? request.url, BLOCK.OUTSIDE_WORKSPACE);
      return new Response(null, { status: 403 });
    }
    const max = isHtmlFileName(target.absPath) ? MAX_HTML_PREVIEW_BYTES : MAX_HTML_ASSET_BYTES;
    /** @type {WorkspaceFileRead} */
    let read;
    try {
      read = await readWorkspaceFile(page.root, target.absPath, max);
    } catch {
      read = { reason: ERRORS.NOT_FOUND };
    }
    if (isRefused(read)) {
      if (read.reason === ERRORS.NOT_FOUND) page.missing.add(target.absPath);
      record(page, describeLocal(page, target.absPath), blockReasonFor(read.reason));
      return new Response(null, { status: STATUS_FOR_REASON[read.reason] ?? 404 });
    }
    page.resources.set(target.absPath, { size: read.stats.size, mtimeMs: read.stats.mtimeMs });
    return new Response(request.method === 'HEAD' ? null : read.buffer, {
      status: 200,
      headers: {
        'Content-Type': htmlPreviewMimeType(target.absPath),
        'Content-Length': String(read.stats.size),
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  /** @param {string} reason */
  function blockReasonFor(reason) {
    if (reason === ERRORS.TOO_LARGE) return BLOCK.TOO_LARGE;
    if (reason === ERRORS.OUTSIDE_WORKSPACE || reason === ERRORS.NO_WORKSPACE) return BLOCK.OUTSIDE_WORKSPACE;
    return BLOCK.NOT_FOUND;
  }

  /**
   * A local path as the notice lists it: relative to the folder, else as it is.
   *
   * @param {PageState} page
   * @param {string} absPath
   */
  function describeLocal(page, absPath) {
    const relative = path.relative(page.root, absPath);
    const inside = relative && !relative.startsWith('..') && !path.isAbsolute(relative);
    return inside ? relative.split(path.sep).join('/') : absPath;
  }

  // ── What the page was refused ───────────────────────────────────────────

  /**
   * @param {PageState} page
   * @param {unknown} url
   * @param {string} reason
   */
  function record(page, url, reason) {
    const text = String(url ?? '').slice(0, MAX_LISTED_URL_LENGTH);
    const key = `${reason} ${text}`;
    if (page.blockedKeys.has(key)) return;
    page.blockedKeys.add(key);
    if (reason === BLOCK.UNREACHABLE) page.unreachable += 1;
    else page.blockedTotal += 1;
    if (page.blocked.length < MAX_HTML_PREVIEW_BLOCKED) page.blocked.push({ url: text, reason });
    scheduleBlockedPush(page);
  }

  /** @param {PageState} page */
  function scheduleBlockedPush(page) {
    if (page.blockedTimer) return;
    page.blockedTimer = setTimeout(() => {
      page.blockedTimer = null;
      pushBlocked(page);
    }, BLOCKED_PUSH_DELAY_MS);
  }

  /** @param {PageState} page */
  function pushBlocked(page) {
    if (page.closed) return;
    push({
      id: page.host,
      type: 'blocked',
      entries: page.blocked.slice(),
      total: page.blockedTotal,
      asked: [...page.askedHosts],
      unreachable: page.unreachable,
      offline: page.offline,
      used: [...page.usedHosts].filter((host) => isAllowed(page, host)).map((host) => ({ host, own: page.allowedHosts.has(host) })),
    });
  }

  /**
   * A new document: what the old one asked for is no longer of interest.
   *
   * @param {PageState} page
   */
  function resetDocument(page) {
    page.resources.clear();
    page.missing.clear();
    page.blocked = [];
    page.blockedKeys.clear();
    page.blockedTotal = 0;
    page.askedHosts.clear();
    // `usedHosts` stays: what a reload takes from Chromium's memory cache
    // passes no `webRequest`, and the globe would go although the page uses it.
    page.unreachable = 0;
    page.offline = false;
    if (page.blockedTimer) clearTimeout(page.blockedTimer);
    page.blockedTimer = null;
    pushBlocked(page);
  }

  // ── Where the page may go ───────────────────────────────────────────────

  /** @param {PageState} page */
  function consumeGesture(page) {
    const fresh = page.gestureAt > 0 && now() - page.gestureAt <= GESTURE_WINDOW_MS;
    page.gestureAt = 0;
    return fresh;
  }

  /**
   * A link the page wants followed: never inside the view, only after a click.
   *
   * @param {PageState} page
   * @param {string} rawUrl
   */
  function follow(page, rawUrl) {
    const gesture = consumeGesture(page);
    const chat = parseChatLink(rawUrl);
    if (chat) {
      void openChat(page, rawUrl, chat, gesture);
      return;
    }
    const target = parsePreviewUrl(rawUrl, platform);
    if (target) {
      if (target.host !== page.host || !target.absPath) {
        record(page, rawUrl, BLOCK.OUTSIDE_WORKSPACE);
        return;
      }
      if (!gesture) {
        record(page, describeLocal(page, target.absPath), BLOCK.NAVIGATION);
        return;
      }
      push({ id: page.host, type: 'open-file', path: target.absPath, fragment: target.fragment });
      return;
    }
    if (isOpenableUrl(rawUrl)) {
      if (!gesture) {
        record(page, rawUrl, BLOCK.NAVIGATION);
        return;
      }
      Promise.resolve(shell?.openExternal?.(String(rawUrl).trim()))
        .catch((err) => log.warn?.('HTML preview: openExternal failed:', err?.message ?? err));
      return;
    }
    record(page, rawUrl, schemeOf(rawUrl) === 'file:' ? BLOCK.OUTSIDE_WORKSPACE : BLOCK.NETWORK);
  }

  /**
   * A chat link (#1542): a new chat with the prompt in the input, never sent.
   * Only after a click, and only in the page's folder or one opened before.
   *
   * @param {PageState} page
   * @param {string} rawUrl
   * @param {ReturnType<typeof parseChatLink>} chat
   * @param {boolean} gesture
   */
  async function openChat(page, rawUrl, chat, gesture) {
    const listed = String(rawUrl).split('?')[0];
    if (!chat || 'error' in chat) {
      record(page, listed, BLOCK.TOO_LARGE);
      return;
    }
    if (!gesture) {
      record(page, listed, BLOCK.NAVIGATION);
      return;
    }
    let folder = page.root;
    if (chat.folder) {
      const resolved = path.isAbsolute(chat.folder) ? path.resolve(chat.folder) : null;
      let known = false;
      try {
        known = Boolean(resolved && (resolved === page.root || (await isKnownWorkspace(resolved))));
      } catch (err) {
        log.warn?.('HTML preview: the folder of a chat link could not be checked:', err?.message ?? err);
        known = false;
      }
      if (page.closed) return;
      if (!resolved || !known) {
        record(page, `${listed} → ${chat.folder}`, BLOCK.OUTSIDE_WORKSPACE);
        return;
      }
      folder = resolved;
    }
    push({ id: page.host, type: 'open-chat', prompt: chat.prompt, folder, root: page.root });
  }

  /**
   * @param {PageState} page
   * @param {Pick<import('electron').Event<import('electron').WebContentsWillFrameNavigateEventParams>, 'preventDefault'> & { url?: string, isMainFrame?: boolean }} details
   */
  function onWillFrameNavigate(page, details) {
    const url = details?.url ?? '';
    const target = parsePreviewUrl(url, platform);
    const own = Boolean(target && target.host === page.host && target.absPath);
    if (details?.isMainFrame) {
      // The page reloading itself stays; anything else leaves the view.
      if (own && target?.absPath === page.filePath) return;
      details.preventDefault?.();
      follow(page, url);
      return;
    }
    // A frame inside the page may show its own files and inline content —
    // not those of another page's host.
    const scheme = schemeOf(url);
    if (own || (scheme !== SCHEME_PREFIX && LOCAL_SCHEMES.has(scheme))) return;
    details.preventDefault?.();
    record(page, url, schemeOf(url) === 'file:' ? BLOCK.OUTSIDE_WORKSPACE : BLOCK.NETWORK);
  }

  // ── The view ────────────────────────────────────────────────────────────

  /** @param {import('electron').BrowserWindow} win */
  function watchWindow(win) {
    if (watchedWindow === win) return;
    watchedWindow = win;
    // A renderer that reloads or dies has lost its views; they must not
    // stay on top of a pane that no longer knows them.
    win.webContents.on('did-start-navigation', (details) => {
      if (details?.isMainFrame !== false && !details?.isSameDocument) closeAll();
    });
    win.webContents.on('render-process-gone', () => closeAll());
    win.on('closed', () => {
      closeAll();
      if (watchedWindow === win) watchedWindow = null;
    });
  }

  /**
   * @param {PageState} page
   * @param {import('electron').Session} ses
   * @param {import('electron').BrowserWindow} win
   */
  function createView(page, ses, win) {
    const view = new WebContentsView({
      webPreferences: {
        session: ses,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        nodeIntegrationInWorker: false,
        nodeIntegrationInSubFrames: false,
        webviewTag: false,
        webSecurity: true,
        allowRunningInsecureContent: false,
        javascript: true,
        disableDialogs: true,
        navigateOnDragDrop: false,
        spellcheck: false,
        devTools: false,
        autoplayPolicy: 'user-gesture-required',
      },
    });
    // The page is shown as authored; white is what a browser puts behind one.
    view.setBackgroundColor?.('#FFFFFF');
    view.setVisible(false);
    const contents = view.webContents;
    contents.setWebRTCIPHandlingPolicy?.('disable_non_proxied_udp');
    contents.setWindowOpenHandler(({ url }) => {
      follow(page, url);
      return { action: 'deny' };
    });
    contents.on('will-frame-navigate', (details) => onWillFrameNavigate(page, details));
    contents.on('did-start-navigation', (details) => {
      if (details?.isMainFrame && !details.isSameDocument) resetDocument(page);
    });
    contents.on('input-event', (_event, input) => {
      if (GESTURE_INPUTS.has(input?.type)) page.gestureAt = now();
    });
    // F6 leaves the page, as it moves between panes in a browser. Tab stays
    // the page's own.
    contents.on('before-input-event', (event, input) => {
      if (input?.type !== 'keyDown' || input.key !== 'F6' || input.control || input.meta || input.alt) return;
      event.preventDefault();
      const main = getMainWindow();
      if (main && !main.isDestroyed()) main.webContents.focus();
      push({ id: page.host, type: 'focus-leave', reverse: input.shift === true });
    });
    // The position comes back as soon as the document is parsed, so the page
    // does not show its top while images and fonts load, and once more when
    // everything is in, since they may have moved what lies at that spot.
    /** @param {[number, number]|null} scroll */
    const restore = (scroll) => {
      if (!scroll) return;
      const [x, y] = scroll;
      contents.executeJavaScriptInIsolatedWorld(ISOLATED_WORLD_ID, [{ code: `window.scrollTo(${x}, ${y})` }])
        .catch(() => {});
    };
    contents.on('dom-ready', () => restore(page.restoreScroll));
    contents.on('did-finish-load', () => {
      const scroll = page.restoreScroll;
      page.restoreScroll = null;
      restore(scroll);
      push({ id: page.host, type: 'loaded' });
    });
    contents.on('unresponsive', () => {
      page.unresponsive = true;
      push({ id: page.host, type: 'unresponsive' });
    });
    contents.on('responsive', () => {
      page.unresponsive = false;
      push({ id: page.host, type: 'responsive' });
    });
    contents.on('render-process-gone', (_event, details) => {
      // A process ended on purpose, by a reload of a stuck page, is no news.
      if (page.closed) return;
      if (page.expectedExits > 0) {
        page.expectedExits -= 1;
        return;
      }
      push({ id: page.host, type: 'gone', reason: details?.reason ?? '' });
    });
    win.contentView.addChildView(view);
    return view;
  }

  /**
   * @param {Page} page
   * @param {{ fragment?: string, scroll?: [number, number]|null }} [options]
   */
  function load(page, { fragment = '', scroll = null } = {}) {
    let url = page.url;
    if (fragment) {
      const withFragment = new URL(page.url);
      withFragment.hash = fragment;
      url = withFragment.href;
    }
    page.restoreScroll = scroll;
    resetDocument(page);
    page.view.webContents.loadURL(url).catch(() => {
      // An aborted load — a reload overtaking it, a page closed meanwhile —
      // is no failure worth a word; a page that is not there shows empty.
    });
  }

  /**
   * Opens `filePath` as a page. Answers `{ ok: true, id, size, mtimeMs }`
   * or `{ ok: false, reason, size? }` with a reason of HTML_PREVIEW_ERRORS.
   */
  /**
   * @param {unknown} filePath
   * @param {{ fragment?: unknown }} [options]
   */
  async function open(filePath, { fragment = '' } = {}) {
    const root = getWorkspaceRoot();
    if (typeof root !== 'string' || !root) return { ok: false, reason: ERRORS.NO_WORKSPACE };
    if (typeof filePath !== 'string' || !filePath.trim() || !isHtmlFileName(filePath)) {
      return { ok: false, reason: ERRORS.NOT_FOUND };
    }
    const absPath = path.resolve(root, filePath);
    /** @type {WorkspaceFileRead} */
    let checked;
    try {
      checked = await readWorkspaceFile(root, absPath, MAX_HTML_PREVIEW_BYTES);
    } catch {
      checked = { reason: ERRORS.NOT_FOUND };
    }
    if (isRefused(checked)) {
      return { ok: false, reason: checked.reason, ...(Number.isFinite(checked.size) ? { size: checked.size } : {}) };
    }
    const win = getMainWindow();
    if (!win || win.isDestroyed()) return { ok: false, reason: ERRORS.UNAVAILABLE };
    const host = newHost();
    const url = previewUrl(host, absPath, platform);
    if (!url) return { ok: false, reason: ERRORS.UNAVAILABLE };
    const allowedHosts = new Set(await hostStore.read(path.resolve(root)));
    /** @type {PageState} */
    const state = {
      host,
      root: path.resolve(root),
      filePath: absPath,
      url,
      resources: new Map(),
      missing: new Set(),
      blocked: [],
      blockedKeys: new Set(),
      blockedTotal: 0,
      allowedHosts,
      askedHosts: new Set(),
      usedHosts: new Set(),
      unreachable: 0,
      offline: false,
      blockedTimer: null,
      gestureAt: 0,
      restoreScroll: null,
      unresponsive: false,
      expectedExits: 0,
      runningCheck: null,
      queuedCheck: null,
      closed: false,
    };
    /** @type {Page} */
    let page;
    try {
      const ses = await ensureSession();
      await route(allowedHosts);
      watchWindow(win);
      page = Object.assign(state, { view: createView(state, ses, win) });
    } catch (err) {
      log.error?.('HTML preview: the view could not be created:', err);
      return { ok: false, reason: ERRORS.UNAVAILABLE };
    }
    pages.set(host, page);
    pagesByContents.set(page.view.webContents.id, page);
    load(page, { fragment: typeof fragment === 'string' ? fragment : '' });
    return { ok: true, id: host, size: checked.stats.size, mtimeMs: checked.stats.mtimeMs };
  }

  /** @param {string} id */
  function livePage(id) {
    const page = pages.get(id);
    if (!page || page.closed) return null;
    if (page.view.webContents.isDestroyed?.()) {
      close(id);
      return null;
    }
    return page;
  }

  /**
   * Where the view goes, in the renderer's CSS pixels; null hides it. Main
   * turns them into window coordinates with the window's zoom.
   */
  /**
   * @param {string} id
   * @param {Parameters<typeof windowRect>[0]} bounds
   */
  function setBounds(id, bounds) {
    const page = livePage(id);
    if (!page) return { ok: false };
    const rect = windowRect(bounds);
    if (!rect) {
      page.view.setVisible(false);
      return { ok: true, visible: false };
    }
    page.view.setBounds(rect);
    page.view.setVisible(true);
    return { ok: true, visible: true };
  }

  /** @param {{ x?: unknown, y?: unknown, width?: unknown, height?: unknown }|null|undefined} bounds */
  function windowRect(bounds) {
    if (!bounds || typeof bounds !== 'object') return null;
    const { x, y, width, height } = bounds;
    /**
     * @param {unknown} v
     * @returns {v is number}
     */
    const sane = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= MAX_COORDINATE;
    if (!sane(x) || !sane(y) || !sane(width) || !sane(height) || width < 1 || height < 1) return null;
    const win = getMainWindow();
    const zoom = win && !win.isDestroyed() ? win.webContents.getZoomFactor() : 1;
    const factor = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
    const left = Math.round(x * factor);
    const top = Math.round(y * factor);
    return {
      x: left,
      y: top,
      width: Math.max(1, Math.round((x + width) * factor) - left),
      height: Math.max(1, Math.round((y + height) * factor) - top),
    };
  }

  /** `[x, y]`, null when the page has none, 'stuck' when it does not answer. */
  /** @param {Page} page */
  async function readScroll(page) {
    /** @type {ReturnType<typeof setTimeout>|undefined} */
    let timer;
    const timeout = new Promise((resolve) => {
      timer = setTimeout(() => resolve('stuck'), SCROLL_READ_TIMEOUT_MS);
    });
    const read = page.view.webContents
      .executeJavaScriptInIsolatedWorld(ISOLATED_WORLD_ID, [{ code: '[window.scrollX, window.scrollY]' }])
      .then((value) => (Array.isArray(value) && value.every(Number.isFinite) ? value : null), () => null);
    try {
      return await Promise.race([read, timeout]);
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Loads the page again, where it was scrolled to. A page that does not
   * answer — an endless loop — gets a fresh process instead of a wait.
   */
  /**
   * @param {string} id
   * @param {{ fresh?: boolean }} [options]  in a new process, whatever state the page is in
   */
  async function reload(id, { fresh = false } = {}) {
    const page = livePage(id);
    if (!page) return { ok: false };
    // A load that has not finished yet still owes the old position: a second
    // reload right behind it must not read the fresh document's top instead.
    const owed = page.restoreScroll;
    let scroll = page.unresponsive || fresh ? 'stuck' : owed ?? await readScroll(page);
    if (scroll === 'stuck') {
      // A load handed to a process that is just ending is lost with it, so
      // the new one waits until the old one is gone.
      const contents = page.view.webContents;
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, PROCESS_EXIT_TIMEOUT_MS);
        contents.once('render-process-gone', () => {
          clearTimeout(timer);
          resolve(undefined);
        });
        try {
          contents.forcefullyCrashRenderer();
          page.expectedExits += 1;
        } catch {
          // Already gone.
          clearTimeout(timer);
          resolve(undefined);
        }
      });
      page.unresponsive = false;
      scroll = null;
    }
    await route();
    if (page.closed) return { ok: false };
    load(page, { scroll });
    return { ok: true };
  }

  /** @param {string} absPath */
  async function statOrNull(absPath) {
    try {
      const stats = await stat(absPath);
      return stats.isFile?.() === false ? null : stats;
    } catch {
      return null;
    }
  }

  /**
   * The file or something it loaded may have changed on disk: reloads when
   * the page, one of its files, or a file it missed differs. Answers
   * `{ ok: true, reloaded, size, mtimeMs }`, or `{ ok: false, reason, size? }`
   * when the page itself can no longer be shown.
   */
  /** @param {string} id */
  function check(id) {
    const page = livePage(id);
    if (!page) return Promise.resolve({ ok: false, reason: ERRORS.UNAVAILABLE });
    // The watcher and the tree often report the same change twice. One check
    // at a time per page, and one queued behind it, so the change is seen
    // once and loaded once.
    if (page.queuedCheck) return page.queuedCheck;
    const run = () => compareAndReload(id, page);
    if (!page.runningCheck) {
      page.runningCheck = run().finally(() => { page.runningCheck = null; });
      return page.runningCheck;
    }
    page.queuedCheck = page.runningCheck.then(() => {
      page.queuedCheck = null;
      page.runningCheck = run().finally(() => { page.runningCheck = null; });
      return page.runningCheck;
    });
    return page.queuedCheck;
  }

  /**
   * @param {string} id
   * @param {Page} page
   */
  async function compareAndReload(id, page) {
    const own = await statOrNull(page.filePath);
    if (!own) return { ok: false, reason: ERRORS.NOT_FOUND };
    if (own.size > MAX_HTML_PREVIEW_BYTES) return { ok: false, reason: ERRORS.TOO_LARGE, size: own.size };
    let changed = false;
    for (const [absPath, seen] of page.resources) {
      const stats = await statOrNull(absPath);
      if (!stats || stats.size !== seen.size || stats.mtimeMs !== seen.mtimeMs) {
        changed = true;
        break;
      }
    }
    if (!changed) {
      for (const absPath of page.missing) {
        if (await statOrNull(absPath)) {
          changed = true;
          break;
        }
      }
    }
    if (page.closed) return { ok: false, reason: ERRORS.UNAVAILABLE };
    if (changed) await reload(id);
    return { ok: true, reloaded: changed, size: own.size, mtimeMs: own.mtimeMs };
  }

  /** @param {string} id */
  function focus(id) {
    const page = livePage(id);
    if (!page) return { ok: false };
    page.view.webContents.focus();
    return { ok: true };
  }

  /** @param {string} id */
  function close(id) {
    const page = pages.get(id);
    if (!page) return { ok: false };
    page.closed = true;
    pages.delete(id);
    if (page.blockedTimer) clearTimeout(page.blockedTimer);
    const contents = page.view?.webContents;
    for (const [contentsId, candidate] of pagesByContents) {
      if (candidate === page) pagesByContents.delete(contentsId);
    }
    try {
      const win = getMainWindow();
      if (win && !win.isDestroyed()) win.contentView.removeChildView(page.view);
    } catch {
      // The window is gone, and the view with it.
    }
    try {
      if (contents && !contents.isDestroyed?.()) contents.close();
    } catch (err) {
      log.warn?.('HTML preview: the page could not be closed:', err?.message ?? err);
    }
    return { ok: true };
  }

  function closeAll() {
    for (const id of [...pages.keys()]) close(id);
  }

  /** "Open in browser": the file goes to the system, which picks the browser. */
  /** @param {unknown} filePath */
  async function openInBrowser(filePath) {
    if (typeof filePath !== 'string' || !isHtmlFileName(filePath)) return { ok: false, reason: ERRORS.NOT_FOUND };
    const checked = await resolveCheckedWorkspacePath(filePath);
    if (!checked?.absPath) return { ok: false, reason: ERRORS.OUTSIDE_WORKSPACE };
    try {
      const failure = await shell.openPath(checked.absPath);
      return failure ? { ok: false, reason: ERRORS.UNAVAILABLE, error: failure } : { ok: true };
    } catch (err) {
      return { ok: false, reason: ERRORS.UNAVAILABLE, error: err?.message ?? String(err) };
    }
  }

  return {
    open,
    setBounds,
    reload,
    check,
    focus,
    close,
    closeAll,
    openInBrowser,
    setHosts,
    /** For tests: the pages that are open, by id. */
    get openPages() {
      return [...pages.keys()];
    },
  };
}

module.exports = {
  createHtmlPreviewService,
  HTML_PREVIEW_SCHEME_PRIVILEGES,
  previewUrl,
  parsePreviewUrl,
  GESTURE_WINDOW_MS,
};
