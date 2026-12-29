// The main side of the HTML view (#479): what a page may load, where its
// links lead, and how its view is kept — against fakes of Electron's session,
// WebContentsView and the file system. Whether Chromium really runs the page
// in isolation is the smoke test's part (`e2e/smoke.test.mjs`).

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');

const {
  createHtmlPreviewService,
  HTML_PREVIEW_SCHEME_PRIVILEGES,
  previewUrl,
  parsePreviewUrl,
} = require('../src/main/electron/html-preview-service');
const {
  HTML_PREVIEW_PARTITION,
  MAX_HTML_PREVIEW_BYTES,
  MAX_CHAT_LINK_PROMPT_CHARS,
  parseChatLink,
} = require('../src/shared/contracts/html-preview');

const ROOT = '/ws';
const PAGE = '/ws/site/index.html';
const BLOCKED_PUSH_WAIT_MS = 130;

const settle = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

function fakeEnvironment({ files = {}, zoom = 1, root = ROOT, known = [], allowed = [], systemProxy = async () => 'DIRECT', storeFails = false } = {}) {
  const hosts = { stored: [...allowed] };
  const pushed = [];
  const external = [];
  const openedPaths = [];
  const views = [];
  let clock = 10_000;
  let hostCount = 0;
  let nextContentsId = 100;

  const ses = {
    handlers: {},
    protocol: { handle(scheme, fn) { ses.scheme = scheme; ses.serve = fn; } },
    webRequest: {
      onBeforeRequest(fn) { ses.beforeRequest = fn; },
      onBeforeSendHeaders(fn) { ses.beforeSendHeaders = fn; },
      onCompleted(fn) { ses.completed = fn; },
      onErrorOccurred(fn) { ses.errorOccurred = fn; },
    },
    setPermissionRequestHandler(fn) { ses.permissionRequest = fn; },
    setPermissionCheckHandler(fn) { ses.permissionCheck = fn; },
    setDevicePermissionHandler(fn) { ses.deviceCheck = fn; },
    on(event, fn) { ses.handlers[event] = fn; },
    setSpellCheckerEnabled(value) { ses.spellChecker = value; },
    setProxy(config) { ses.proxy = config; return Promise.resolve(); },
    getUserAgent() { return 'Mozilla/5.0 Chrome/1'; },
    setUserAgent(agent) { ses.userAgent = agent; },
  };
  const session = {
    fromPartition(name) {
      session.partition = name;
      return ses;
    },
  };

  class FakeContents extends EventEmitter {
    constructor() {
      super();
      this.id = nextContentsId++;
      this.loaded = [];
      this.closed = false;
      this.crashed = 0;
      this.freshReloads = 0;
      this.focused = 0;
      this.scroll = [0, 0];
      this.stuck = false;
      this.isolated = [];
    }
    loadURL(url) { this.loaded.push(url); return Promise.resolve(); }
    setWindowOpenHandler(fn) { this.openHandler = fn; }
    setWebRTCIPHandlingPolicy(policy) { this.webrtc = policy; }
    executeJavaScriptInIsolatedWorld(worldId, scripts) {
      this.isolated.push({ worldId, code: scripts[0].code });
      return this.stuck ? new Promise(() => {}) : Promise.resolve(this.scroll);
    }
    reloadIgnoringCache() { this.freshReloads += 1; }
    forcefullyCrashRenderer() { this.crashed += 1; }
    focus() { this.focused += 1; }
    close() { this.closed = true; }
    isDestroyed() { return this.closed; }
  }

  class FakeView {
    constructor(options) {
      this.options = options;
      this.webContents = new FakeContents();
      this.bounds = null;
      this.visible = null;
      views.push(this);
    }
    setBounds(bounds) { this.bounds = bounds; }
    setVisible(visible) { this.visible = visible; }
    setBackgroundColor(color) { this.background = color; }
  }

  const win = new EventEmitter();
  win.webContents = new EventEmitter();
  win.webContents.getZoomFactor = () => zoom;
  win.webContents.focus = () => { win.focused = (win.focused ?? 0) + 1; };
  win.isDestroyed = () => false;
  win.contentView = {
    children: [],
    addChildView(view) { this.children.push(view); },
    removeChildView(view) { this.children = this.children.filter((child) => child !== view); },
  };

  const inside = (absPath) => absPath.startsWith(`${root}/`);
  const service = createHtmlPreviewService({
    session,
    WebContentsView: FakeView,
    shell: {
      openExternal: async (url) => { external.push(url); },
      openPath: async (absPath) => { openedPaths.push(absPath); return ''; },
    },
    getMainWindow: () => win,
    getWorkspaceRoot: () => root,
    readWorkspaceFile: async (workspaceRoot, absPath, maxBytes) => {
      if (!inside(absPath)) return { reason: 'outside-workspace' };
      const file = files[absPath];
      if (!file) return { reason: 'not-found' };
      if (file.outside) return { reason: 'outside-workspace' };
      const buffer = Buffer.from(file.content);
      if (buffer.length > maxBytes) return { reason: 'too-large', size: buffer.length };
      return { buffer, stats: { size: buffer.length, mtimeMs: file.mtimeMs ?? 1 } };
    },
    resolveCheckedWorkspacePath: async (absPath) => (inside(absPath) ? { absPath } : { error: 'outside' }),
    stat: async (absPath) => {
      const file = files[absPath];
      if (!file) throw new Error('ENOENT');
      return { size: Buffer.byteLength(file.content), mtimeMs: file.mtimeMs ?? 1, isFile: () => true };
    },
    push: (payload) => pushed.push(payload),
    hosts: {
      read: async () => [...hosts.stored],
      change: async (_root, names, on) => {
        if (storeFails) throw new Error('EACCES');
        hosts.stored = [...hosts.stored.filter((host) => !names.includes(host)), ...(on ? names : [])];
        return [...hosts.stored];
      },
    },
    resolveProxy: systemProxy,
    isKnownWorkspace: async (absPath) => known.includes(absPath),
    appVersion: '1.2.3',
    platform: 'darwin',
    now: () => clock,
    newHost: () => (++hostCount).toString(16).padStart(32, '0'),
    log: { warn() {}, error() {} },
  });

  return {
    service,
    files,
    pushed,
    external,
    openedPaths,
    views,
    ses,
    session,
    win,
    hosts,
    /** The answer to a request of the page: true when it may go out. */
    asks(contents, url, more = {}) {
      let response;
      ses.beforeRequest({ url, method: 'GET', resourceType: 'script', webContentsId: contents.id, ...more }, (value) => { response = value; });
      return response.cancel !== true;
    },
    /** Where the proxy script leads a request. */
    way(url) {
      if (ses.proxy.mode === 'fixed_servers') {
        const { protocol, hostname, port } = new URL(url);
        const open = protocol === 'https:' && !port && ses.proxy.proxyBypassRules.split(',').includes(`https://${hostname}:443`);
        return open ? 'DIRECT' : ses.proxy.proxyRules.replace('http://', 'PROXY ');
      }
      const script = Buffer.from(ses.proxy.pacScript.split('base64,')[1], 'base64').toString('utf8');
      return new Function(`${script}; return FindProxyForURL`)()(url, new URL(url).hostname);
    },
    tick(ms) { clock += ms; },
    request(url, method = 'GET') { return ses.serve({ url, method }); },
    gesture(view, type = 'mouseUp') { view.webContents.emit('input-event', {}, { type }); },
    events(type) { return pushed.filter((event) => event.type === type); },
  };
}

function siteFiles() {
  return {
    [PAGE]: { content: '<!doctype html><link rel="stylesheet" href="style.css"><p>Hi</p>' },
    '/ws/site/style.css': { content: 'p { color: red }' },
    '/ws/site/other.html': { content: '<p>Other</p>' },
  };
}

async function openedPage(options = {}) {
  const env = fakeEnvironment({ files: siteFiles(), ...options });
  const result = await env.service.open(PAGE);
  assert.equal(result.ok, true);
  return { env, result, view: env.views[0], contents: env.views[0].webContents };
}

// ── Scheme and URLs ────────────────────────────────────────────────────────

test('the scheme is standard and secure, but bypasses no CSP and has no service workers', () => {
  assert.equal(HTML_PREVIEW_SCHEME_PRIVILEGES.scheme, 'snotra-html');
  const { privileges } = HTML_PREVIEW_SCHEME_PRIVILEGES;
  assert.equal(privileges.standard, true);
  assert.equal(privileges.secure, true);
  assert.equal(privileges.bypassCSP, undefined);
  assert.equal(privileges.allowServiceWorkers, undefined);
});

test('a URL carries the absolute path, and comes back to it', () => {
  const url = previewUrl('abc', '/Users/me/my site/index.html', 'darwin');
  assert.equal(url, 'snotra-html://abc/Users/me/my%20site/index.html');
  assert.deepEqual(parsePreviewUrl(url, 'darwin'), { host: 'abc', absPath: '/Users/me/my site/index.html', fragment: '' });

  const win = previewUrl('abc', 'C:\\Users\\me\\index.html', 'win32');
  assert.equal(win, 'snotra-html://abc/C%3A/Users/me/index.html');
  assert.equal(parsePreviewUrl(`${win}#part`, 'win32').absPath, 'C:\\Users\\me\\index.html');
  assert.equal(parsePreviewUrl(`${win}#part`, 'win32').fragment, 'part');
  // A UNC share has no place in the scheme.
  assert.equal(previewUrl('abc', '\\\\server\\share\\x.html', 'win32'), null);
});

test('climbing out resolves to a path outside, never one clamped to the folder', () => {
  const page = previewUrl('abc', '/ws/site/index.html', 'darwin');
  const climbed = new URL('../../../etc/passwd', page).href;
  assert.equal(parsePreviewUrl(climbed, 'darwin').absPath, '/etc/passwd');
  // An encoded separator cannot smuggle a path segment in.
  assert.equal(parsePreviewUrl('snotra-html://abc/ws/a%2F..%2F..%2Fetc', 'darwin').absPath, null);
  assert.equal(parsePreviewUrl('https://abc/ws/x.html', 'darwin'), null);
});

// ── Opening a page ─────────────────────────────────────────────────────────

test('without an open folder, outside of it, missing or too large, no view is made', async () => {
  const big = 'x'.repeat(MAX_HTML_PREVIEW_BYTES + 1);
  const env = fakeEnvironment({ files: { '/ws/big.html': { content: big } } });
  assert.deepEqual(await env.service.open('/elsewhere/x.html'), { ok: false, reason: 'outside-workspace' });
  assert.deepEqual(await env.service.open('/ws/none.html'), { ok: false, reason: 'not-found' });
  assert.deepEqual(await env.service.open('/ws/big.html'), { ok: false, reason: 'too-large', size: big.length });
  assert.deepEqual(await env.service.open('/ws/notes.txt'), { ok: false, reason: 'not-found' });
  assert.equal(env.views.length, 0);

  const noFolder = fakeEnvironment({ root: '' });
  assert.deepEqual(await noFolder.service.open(PAGE), { ok: false, reason: 'no-workspace' });
});

test('a page gets a view of its own: own session, no preload, sandboxed, no Node', async () => {
  const { env, result, view, contents } = await openedPage();
  assert.equal(result.id, '1'.padStart(32, '0'));
  assert.equal(result.size, Buffer.byteLength(siteFiles()[PAGE].content));
  assert.equal(env.session.partition, HTML_PREVIEW_PARTITION);
  assert.ok(!HTML_PREVIEW_PARTITION.startsWith('persist:'), 'kept in memory only');

  const prefs = view.options.webPreferences;
  assert.equal(prefs.session, env.ses);
  assert.equal(prefs.preload, undefined);
  assert.equal(prefs.sandbox, true);
  assert.equal(prefs.contextIsolation, true);
  assert.equal(prefs.nodeIntegration, false);
  assert.equal(prefs.nodeIntegrationInSubFrames, false);
  assert.equal(prefs.webviewTag, false);
  assert.equal(prefs.webSecurity, true);
  assert.equal(prefs.disableDialogs, true);
  assert.equal(prefs.devTools, false);
  assert.equal(contents.webrtc, 'disable_non_proxied_udp');

  // Laid over the window, hidden until the renderer says where.
  assert.deepEqual(env.win.contentView.children, [view]);
  assert.equal(view.visible, false);
  assert.deepEqual(contents.loaded, ['snotra-html://00000000000000000000000000000001/ws/site/index.html']);
});

test('the session refuses every permission, every download, and goes through a proxy that leads nowhere', async () => {
  const { env } = await openedPage();
  let granted = null;
  env.ses.permissionRequest(null, 'media', (answer) => { granted = answer; });
  assert.equal(granted, false);
  assert.equal(env.ses.permissionCheck(null, 'clipboard-read'), false);
  assert.equal(env.ses.deviceCheck({}), false);
  assert.equal(env.ses.spellChecker, false);
  assert.equal(env.ses.proxy.mode, 'fixed_servers', 'no script without need: it does not work on Linux');
  assert.equal(env.way('https://example.com/x'), 'PROXY 127.0.0.1:9');
  assert.equal(env.way('http://cdnjs.cloudflare.com/x'), 'PROXY 127.0.0.1:9', 'https only');
  assert.equal(env.way('https://cdnjs.cloudflare.com/x'), 'DIRECT');
});

test('a fragment from the link goes along with the first load', async () => {
  const env = fakeEnvironment({ files: siteFiles() });
  await env.service.open(PAGE, { fragment: 'teil 2' });
  assert.match(env.views[0].webContents.loaded[0], /index\.html#teil%202$/);
});

// ── What the page gets ─────────────────────────────────────────────────────

test('the page and its files come with their type, never sniffed, never cached', async () => {
  const { env, result } = await openedPage();
  const base = `snotra-html://${result.id}/ws/site/`;
  const page = await env.request(`${base}index.html`);
  assert.equal(page.status, 200);
  assert.equal(page.headers.get('content-type'), 'text/html; charset=utf-8');
  assert.equal(page.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(page.headers.get('cache-control'), 'no-store');
  const css = await env.request(`${base}style.css`);
  assert.equal(css.headers.get('content-type'), 'text/css; charset=utf-8');
  assert.equal(await css.text(), 'p { color: red }');
  assert.equal((await env.request(`${base}style.css`, 'POST')).status, 405);
});

test('outside, missing and too large are refused and listed', async () => {
  const files = { ...siteFiles(), '/ws/site/huge.png': { content: 'x'.repeat(10 * 1024 * 1024 + 1) }, '/ws/site/link.css': { content: '', outside: true } };
  const env = fakeEnvironment({ files });
  const { id } = await env.service.open(PAGE);
  const base = `snotra-html://${id}/ws/site/`;
  assert.equal((await env.request(new URL('../../../etc/passwd', base).href)).status, 403);
  assert.equal((await env.request(`${base}link.css`)).status, 403);
  assert.equal((await env.request(`${base}gone.js`)).status, 404);
  assert.equal((await env.request(`${base}huge.png`)).status, 413);
  // Another page's host gets nothing.
  assert.equal((await env.request('snotra-html://ffff/ws/site/index.html')).status, 404);
  await settle(BLOCKED_PUSH_WAIT_MS);
  const [last] = env.events('blocked').slice(-1);
  assert.deepEqual(last.entries, [
    { url: '/etc/passwd', reason: 'outside-workspace' },
    { url: 'site/link.css', reason: 'outside-workspace' },
    { url: 'site/gone.js', reason: 'not-found' },
    { url: 'site/huge.png', reason: 'too-large' },
  ]);
  assert.equal(last.total, 4);
});

test('the network is cancelled and listed, local schemes pass', async () => {
  const { env, result, contents } = await openedPage();
  const answer = (url) => {
    let response;
    env.ses.beforeRequest({ url, webContentsId: contents.id }, (value) => { response = value; });
    return response;
  };
  assert.deepEqual(answer('https://cdn.example.com/lib.js'), { cancel: true });
  assert.deepEqual(answer('wss://socket.example.com/'), { cancel: true });
  assert.deepEqual(answer('http://localhost:8080/api'), { cancel: true });
  assert.deepEqual(answer('file:///etc/passwd'), { cancel: true });
  assert.deepEqual(answer(`snotra-html://${result.id}/ws/site/style.css`), {});
  assert.deepEqual(answer('data:text/plain,hi'), {});
  assert.deepEqual(answer('blob:snotra-html://x/1'), {});
  // The same request twice is listed once.
  answer('https://cdn.example.com/lib.js');
  await settle(BLOCKED_PUSH_WAIT_MS);
  const [last] = env.events('blocked').slice(-1);
  assert.deepEqual(last.entries.map((entry) => entry.reason), ['network', 'network', 'network', 'outside-workspace']);
  assert.equal(last.total, 4);
});

const THREE = 'https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js';
const lastBlocked = async (env) => {
  await settle(BLOCKED_PUSH_WAIT_MS);
  return env.events('blocked').at(-1);
};

test('the known CDNs deliver parts of a page, and nothing else goes to them (#1709)', async () => {
  const { env, contents } = await openedPage();
  assert.ok(env.asks(contents, THREE));
  assert.ok(env.asks(contents, 'https://fonts.googleapis.com/css2?family=Overpass', { resourceType: 'stylesheet' }));
  assert.ok(env.asks(contents, 'https://fonts.gstatic.com/s/a.woff2', { resourceType: 'font' }));
  assert.ok(env.asks(contents, 'https://cdn.jsdelivr.net/npm/x/y.png', { resourceType: 'image' }));
  for (const [url, more] of [
    [THREE, { resourceType: 'xhr' }], [THREE, { resourceType: 'ping' }], [THREE, { resourceType: 'subFrame' }],
    [THREE, { method: 'POST' }], [THREE.replace('https:', 'http:'), {}], [THREE.replace('.com/', '.com:8443/'), {}],
    ['https://cdnjs.cloudflare.com@evil.example/x.js', {}], ['https://cdnjs.cloudflare.com.evil.example/x.js', {}],
    [THREE, { webContentsId: undefined }],
  ]) assert.equal(env.asks(contents, url, more), false, `${url} ${JSON.stringify(more)}`);
  env.ses.completed({ url: THREE, method: 'GET', resourceType: 'script', statusCode: 200, webContentsId: contents.id });
  assert.deepEqual((await lastBlocked(env)).used, [{ host: 'cdnjs.cloudflare.com', own: false }]);
  // From the memory cache a reload asks nobody; the server is still in use.
  await env.service.reload(env.service.openPages[0]);
  assert.deepEqual((await lastBlocked(env)).used, [{ host: 'cdnjs.cloudflare.com', own: false }]);
});

test('no referrer goes along', async () => {
  const { env } = await openedPage();
  let sent;
  env.ses.beforeSendHeaders({ requestHeaders: { Referer: 'snotra-html://x/ws', Accept: '*/*' } }, (value) => { sent = value; });
  assert.deepEqual(sent, { requestHeaders: { Accept: '*/*' } });
});

test('another server is asked about; allowed, the page loads anew and gets it, taken back it does not', async () => {
  const { env, contents } = await openedPage();
  const url = 'https://tiles.example.org/a.js';
  assert.equal(env.asks(contents, url), false);
  assert.equal(env.asks(contents, 'https://api.example.org/data', { resourceType: 'xhr' }), false);
  assert.equal(env.asks(contents, 'https://192.168.0.1/a.js'), false);
  assert.deepEqual((await lastBlocked(env)).asked, ['tiles.example.org'], 'only what allowing would help');

  const loads = contents.loaded.length;
  assert.deepEqual(await env.service.setHosts(['tiles.example.org'], true), { ok: true });
  assert.equal(contents.loaded.length, loads + 1);
  assert.equal(env.way(url), 'DIRECT');
  assert.ok(env.asks(contents, url));
  assert.deepEqual((await lastBlocked(env)).used, [{ host: 'tiles.example.org', own: true }]);

  assert.deepEqual(await env.service.setHosts(['tiles.example.org'], false), { ok: true });
  assert.equal(contents.freshReloads, 1, 'past the memory cache, which asks nobody');
  assert.equal(env.way(url), 'PROXY 127.0.0.1:9');
  assert.equal(env.asks(contents, url), false);
  assert.deepEqual((await lastBlocked(env)).used, []);
  env.service.closeAll();
  assert.deepEqual(await env.service.setHosts(['tiles.example.org'], true), { ok: true }, 'undone without a page');
  assert.deepEqual(env.hosts.stored, ['tiles.example.org']);
});

test('a server no page asked for cannot be allowed, not even by taking it back first', async () => {
  const { env } = await openedPage();
  assert.deepEqual(await env.service.setHosts(['evil.example'], true), { ok: false });
  await env.service.setHosts(['evil.example'], false);
  assert.deepEqual(await env.service.setHosts(['evil.example'], true), { ok: false });
  assert.deepEqual(env.hosts.stored, []);
});

test('a server that cannot be stored stays blocked', async () => {
  const { env, contents } = await openedPage({ storeFails: true });
  env.asks(contents, 'https://tiles.example.org/a.js');
  assert.deepEqual(await env.service.setHosts(['tiles.example.org'], true), { ok: false });
  assert.equal(env.asks(contents, 'https://tiles.example.org/a.js'), false);
});

test('an allowed server that does not deliver is counted apart from what was blocked', async () => {
  const { env, contents } = await openedPage();
  const request = { url: THREE, method: 'GET', resourceType: 'script', webContentsId: contents.id };
  env.ses.errorOccurred({ ...request, error: 'net::ERR_ABORTED' });
  env.ses.errorOccurred({ ...request, error: 'net::ERR_CACHE_MISS' });
  env.ses.completed({ ...request, url: `${THREE}.map`, statusCode: 404 });
  env.ses.errorOccurred({ ...request, url: `${THREE}.gif`, error: 'net::ERR_BLOCKED_BY_ORB' });
  assert.equal((await lastBlocked(env)).offline, false, 'a server that answered is no sign of being offline');
  env.ses.errorOccurred({ ...request, error: 'net::ERR_INTERNET_DISCONNECTED' });
  const last = await lastBlocked(env);
  assert.equal(last.offline, true);
  assert.deepEqual([last.total, last.unreachable, last.entries.map((entry) => entry.reason)], [0, 3, ['unreachable', 'unreachable', 'unreachable']]);
});

test('an allowed server is reached the way the system reaches it', async () => {
  const { env } = await openedPage({ allowed: ['tiles.example.org'], systemProxy: async (url) => (url.includes('tiles') ? 'PROXY proxy.corp:8080' : Promise.reject(new Error('no'))) });
  assert.equal(env.ses.proxy.mode, 'pac_script');
  assert.equal(env.way('https://tiles.example.org/a'), 'PROXY proxy.corp:8080');
  assert.equal(env.way('https://evil.example/a'), 'PROXY 127.0.0.1:9');
  assert.equal(env.way(THREE), 'DIRECT');
});

test('a download is refused and listed', async () => {
  const { env, contents } = await openedPage();
  let prevented = false;
  env.ses.handlers['will-download']({ preventDefault() { prevented = true; } }, { getURL: () => 'blob:x' }, contents);
  assert.equal(prevented, true);
  await settle(BLOCKED_PUSH_WAIT_MS);
  assert.deepEqual(env.events('blocked').slice(-1)[0].entries, [{ url: 'blob:x', reason: 'download' }]);
});

test('a new document starts with an empty list', async () => {
  const { env, contents } = await openedPage();
  env.ses.beforeRequest({ url: 'https://a.example/', webContentsId: contents.id }, () => {});
  await settle(BLOCKED_PUSH_WAIT_MS);
  contents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false });
  assert.deepEqual(env.events('blocked').slice(-1)[0], { id: env.service.openPages[0], type: 'blocked', entries: [], total: 0, asked: [], unreachable: 0, offline: false, used: [] });
});

// ── Where the page may go ──────────────────────────────────────────────────

test('popups are always denied; a click opens the web in the browser and a local file in the preview', async () => {
  const { env, result, contents } = await openedPage();
  env.gesture(env.views[0]);
  assert.deepEqual(contents.openHandler({ url: 'https://example.com/docs' }), { action: 'deny' });
  await settle();
  assert.deepEqual(env.external, ['https://example.com/docs']);

  env.gesture(env.views[0], 'rawKeyDown');
  assert.deepEqual(contents.openHandler({ url: `snotra-html://${result.id}/ws/site/other.html#top` }), { action: 'deny' });
  assert.deepEqual(env.events('open-file'), [{ id: result.id, type: 'open-file', path: '/ws/site/other.html', fragment: 'top' }]);
});

test('without a click nothing leads out, and the attempt is listed', async () => {
  const { env, result, contents } = await openedPage();
  contents.openHandler({ url: 'https://evil.example/?data=secret' });
  // A click long ago does not count.
  env.gesture(env.views[0]);
  env.tick(5000);
  const details = { url: `snotra-html://${result.id}/ws/site/other.html`, isMainFrame: true, preventDefault() { this.prevented = true; } };
  contents.emit('will-frame-navigate', details);
  assert.equal(details.prevented, true);
  await settle(BLOCKED_PUSH_WAIT_MS);
  assert.deepEqual(env.external, []);
  assert.deepEqual(env.events('open-file'), []);
  assert.deepEqual(env.events('blocked').slice(-1)[0].entries, [
    { url: 'https://evil.example/?data=secret', reason: 'navigation' },
    { url: 'site/other.html', reason: 'navigation' },
  ]);
});

// ── Chat links (#1542) ─────────────────────────────────────────────────────

/** @param {object} contents @param {string} url */
function clickChatLink(contents, url) {
  const details = { url, isMainFrame: true, preventDefault() { this.prevented = true; } };
  contents.emit('will-frame-navigate', details);
  return details;
}

test('a page can tell it runs in Snotra', async () => {
  const { env } = await openedPage();
  assert.equal(env.ses.userAgent, 'Mozilla/5.0 Chrome/1 Snotra/1.2.3');
});

test('a chat link after a click opens a new chat in the page\'s folder, the prompt as written', async () => {
  const { env, result, contents } = await openedPage();
  env.gesture(env.views[0]);
  const prompt = 'Erstelle einen Bericht\nmit Umlauten: äöü & 100%';
  const details = clickChatLink(contents, `snotra://chat/new?q=${encodeURIComponent(prompt)}`);
  assert.equal(details.prevented, true);
  await settle();
  assert.deepEqual(env.events('open-chat'), [{ id: result.id, type: 'open-chat', prompt, folder: ROOT, root: ROOT }]);
  assert.deepEqual(env.external, []);
});

test('a chat link may name a folder opened before, through a popup as well', async () => {
  const { env, result, contents } = await openedPage({ known: ['/Projects/Kunde'] });
  env.gesture(env.views[0]);
  assert.deepEqual(contents.openHandler({ url: 'snotra://chat/new?q=Hallo&folder=%2FProjects%2FKunde%2F' }), { action: 'deny' });
  await settle();
  assert.deepEqual(env.events('open-chat'), [{ id: result.id, type: 'open-chat', prompt: 'Hallo', folder: '/Projects/Kunde', root: ROOT }]);
});

test('a chat link to an unknown or relative folder is refused and listed', async () => {
  const { env, contents } = await openedPage({ known: ['/Projects/Kunde'] });
  env.gesture(env.views[0]);
  clickChatLink(contents, 'snotra://chat/new?q=x&folder=%2Fetc');
  await settle();
  env.gesture(env.views[0]);
  clickChatLink(contents, 'snotra://chat/new?q=x&folder=Kunde');
  await settle(BLOCKED_PUSH_WAIT_MS);
  assert.deepEqual(env.events('open-chat'), []);
  assert.deepEqual(env.events('blocked').slice(-1)[0].entries, [
    { url: 'snotra://chat/new → /etc', reason: 'outside-workspace' },
    { url: 'snotra://chat/new → Kunde', reason: 'outside-workspace' },
  ]);
});

test('a chat link without a click, or with a prompt over the limit, opens nothing', async () => {
  const { env, contents } = await openedPage();
  clickChatLink(contents, 'snotra://chat/new?q=heimlich');
  env.gesture(env.views[0]);
  clickChatLink(contents, `snotra://chat/new?q=${'a'.repeat(MAX_CHAT_LINK_PROMPT_CHARS + 1)}`);
  await settle(BLOCKED_PUSH_WAIT_MS);
  assert.deepEqual(env.events('open-chat'), []);
  assert.deepEqual(env.events('blocked').slice(-1)[0].entries, [
    { url: 'snotra://chat/new', reason: 'navigation' },
    { url: 'snotra://chat/new', reason: 'too-large' },
  ]);
});

test('a prompt at the limit passes', async () => {
  const { env, contents } = await openedPage();
  env.gesture(env.views[0]);
  const prompt = 'ä'.repeat(MAX_CHAT_LINK_PROMPT_CHARS);
  clickChatLink(contents, `snotra://chat/new?q=${encodeURIComponent(prompt)}`);
  await settle();
  assert.equal(env.events('open-chat')[0]?.prompt, prompt);
});

test('only snotra://chat/new is a chat link', () => {
  assert.deepEqual(parseChatLink('snotra://chat/new?q=a+b&folder=%2Fx'), { prompt: 'a b', folder: '/x' });
  assert.deepEqual(parseChatLink('SNOTRA://chat/new'), { prompt: '', folder: '' });
  assert.equal(parseChatLink('snotra://chat/old?q=a'), null);
  assert.equal(parseChatLink('snotra://chat/newer?q=a'), null);
  assert.equal(parseChatLink('claude://code/new?q=a'), null);
  assert.equal(parseChatLink('snotra://chat/new?q=a%00b'), null);
});

test('one click opens one thing', async () => {
  const { env, contents } = await openedPage();
  env.gesture(env.views[0]);
  contents.openHandler({ url: 'https://one.example/' });
  contents.openHandler({ url: 'https://two.example/' });
  await settle();
  assert.deepEqual(env.external, ['https://one.example/']);
});

test('the page may reload itself and fill its frames locally, nothing else', async () => {
  const { env, result, contents } = await openedPage();
  const navigate = (url, isMainFrame) => {
    const details = { url, isMainFrame, preventDefault() { this.prevented = true; } };
    contents.emit('will-frame-navigate', details);
    return details.prevented === true;
  };
  assert.equal(navigate(`snotra-html://${result.id}/ws/site/index.html`, true), false, 'a reload of itself');
  assert.equal(navigate(`snotra-html://${result.id}/ws/site/other.html`, false), false, 'a local frame');
  assert.equal(navigate('about:blank', false), false);
  assert.equal(navigate('https://frame.example/', false), true);
  assert.equal(navigate('snotra-html://other-host/ws/site/other.html', false), true);
});

test('F6 hands the keyboard back to the app, Tab stays with the page', async () => {
  const { env, result, contents } = await openedPage();
  const press = (input) => {
    let prevented = false;
    contents.emit('before-input-event', { preventDefault() { prevented = true; } }, { type: 'keyDown', ...input });
    return prevented;
  };
  assert.equal(press({ key: 'Tab' }), false);
  assert.equal(press({ key: 'F6', control: true }), false);
  assert.equal(press({ key: 'F6', shift: true }), true);
  assert.equal(env.win.focused, 1);
  assert.deepEqual(env.events('focus-leave'), [{ id: result.id, type: 'focus-leave', reverse: true }]);
});

// ── The view ───────────────────────────────────────────────────────────────

test('bounds come in CSS pixels and go out in window coordinates; nothing sane hides the view', async () => {
  const { env, result, view } = await openedPage({ zoom: 1.25 });
  assert.deepEqual(env.service.setBounds(result.id, { x: 100, y: 40, width: 400, height: 300 }), { ok: true, visible: true });
  assert.deepEqual(view.bounds, { x: 125, y: 50, width: 500, height: 375 });
  assert.equal(view.visible, true);
  assert.deepEqual(env.service.setBounds(result.id, null), { ok: true, visible: false });
  assert.equal(view.visible, false);
  env.service.setBounds(result.id, { x: 1, y: 1, width: Number.NaN, height: 10 });
  assert.equal(view.visible, false);
  assert.deepEqual(env.service.setBounds('nope', { x: 0, y: 0, width: 1, height: 1 }), { ok: false });
});

test('a reload keeps the scroll position; a page that does not answer gets a fresh process', async () => {
  const { env, result, contents } = await openedPage();
  contents.scroll = [0, 480];
  await env.service.reload(result.id);
  assert.equal(contents.loaded.length, 2);
  // As soon as the document is parsed, and once more when all is loaded.
  contents.emit('dom-ready');
  assert.equal(contents.isolated.at(-1).code, 'window.scrollTo(0, 480)');
  assert.notEqual(contents.isolated.at(-1).worldId, 0, 'not in the page\'s own world');
  contents.isolated.length = 0;
  contents.emit('did-finish-load');
  assert.equal(contents.isolated.at(-1).code, 'window.scrollTo(0, 480)');
  contents.isolated.length = 0;
  contents.emit('dom-ready');
  assert.deepEqual(contents.isolated, [], 'a later document of the page is not scrolled');

  contents.stuck = true;
  await env.service.reload(result.id);
  assert.equal(contents.crashed, 1);
  assert.equal(contents.loaded.length, 3);
  // The process it ended on purpose is no news.
  contents.emit('render-process-gone', {}, { reason: 'killed' });
  assert.deepEqual(env.events('gone'), []);
  contents.emit('render-process-gone', {}, { reason: 'crashed' });
  assert.deepEqual(env.events('gone'), [{ id: result.id, type: 'gone', reason: 'crashed' }]);
});

test('a check reloads only when the page, a file it loaded or a file it missed changed', async () => {
  const { env, result, contents } = await openedPage();
  const base = `snotra-html://${result.id}/ws/site/`;
  await env.request(`${base}index.html`);
  await env.request(`${base}style.css`);
  await env.request(`${base}later.js`);

  assert.deepEqual(await env.service.check(result.id), {
    ok: true, reloaded: false, size: Buffer.byteLength(env.files[PAGE].content), mtimeMs: 1,
  });
  assert.equal(contents.loaded.length, 1);

  env.files['/ws/site/style.css'] = { content: 'p { color: blue }', mtimeMs: 2 };
  assert.equal((await env.service.check(result.id)).reloaded, true);
  assert.equal(contents.loaded.length, 2);

  await env.request(`${base}index.html`);
  await env.request(`${base}style.css`);
  await env.request(`${base}later.js`);
  env.files['/ws/site/later.js'] = { content: 'console.log(1)' };
  assert.equal((await env.service.check(result.id)).reloaded, true);

  delete env.files[PAGE];
  assert.deepEqual(await env.service.check(result.id), { ok: false, reason: 'not-found' });
  env.files[PAGE] = { content: 'x'.repeat(MAX_HTML_PREVIEW_BYTES + 1) };
  assert.equal((await env.service.check(result.id)).reason, 'too-large');
});

test('the same change reported twice is loaded once, at the old position', async () => {
  const { env, result, contents } = await openedPage();
  const base = `snotra-html://${result.id}/ws/site/`;
  await env.request(`${base}index.html`);
  await env.request(`${base}style.css`);
  contents.scroll = [0, 600];
  env.files['/ws/site/style.css'] = { content: 'p { color: blue }', mtimeMs: 2 };

  // The watcher and the tree, at the same moment.
  const answers = await Promise.all([env.service.check(result.id), env.service.check(result.id), env.service.check(result.id)]);
  assert.equal(contents.loaded.length, 2, 'one reload');
  assert.equal(answers.filter((answer) => answer.reloaded).length, 1);
  contents.emit('did-finish-load');
  assert.equal(contents.isolated.at(-1).code, 'window.scrollTo(0, 600)');
});

test('a reload right behind another keeps the position the first one owes', async () => {
  const { env, result, contents } = await openedPage();
  contents.scroll = [0, 600];
  await env.service.reload(result.id);
  // The fresh document is at its top and has not finished loading.
  contents.scroll = [0, 0];
  await env.service.reload(result.id);
  contents.emit('did-finish-load');
  assert.equal(contents.isolated.at(-1).code, 'window.scrollTo(0, 600)');
});

test('closing takes the view off the window and ends the page', async () => {
  const { env, result, view, contents } = await openedPage();
  assert.deepEqual(env.service.close(result.id), { ok: true });
  assert.deepEqual(env.win.contentView.children, []);
  assert.equal(contents.closed, true);
  assert.deepEqual(env.service.openPages, []);
  // A late request of the closed page gets nothing.
  assert.equal((await env.request(`snotra-html://${result.id}/ws/site/index.html`)).status, 404);
  assert.deepEqual(env.service.setBounds(result.id, { x: 0, y: 0, width: 10, height: 10 }), { ok: false });
  assert.equal(view.visible, false);
});

test('when the app window reloads, its pages go with it', async () => {
  const { env } = await openedPage();
  await env.service.open('/ws/site/other.html');
  env.win.webContents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false });
  assert.deepEqual(env.service.openPages, []);
  assert.deepEqual(env.win.contentView.children, []);
});

test('focus goes into the page on request', async () => {
  const { env, result, contents } = await openedPage();
  assert.deepEqual(env.service.focus(result.id), { ok: true });
  assert.equal(contents.focused, 1);
});

test('"Open in browser" hands over HTML files of the folder only', async () => {
  const env = fakeEnvironment({ files: siteFiles() });
  assert.deepEqual(await env.service.openInBrowser(PAGE), { ok: true });
  assert.deepEqual(env.openedPaths, [PAGE]);
  assert.equal((await env.service.openInBrowser('/elsewhere/x.html')).ok, false);
  assert.equal((await env.service.openInBrowser('/ws/run.sh')).ok, false);
  assert.deepEqual(env.openedPaths, [PAGE]);
});
