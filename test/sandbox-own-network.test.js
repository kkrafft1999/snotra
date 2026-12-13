// A local MCP server runs in the sandbox behind a proxy of its own (#1271,
// #1272). scripts/patch-sandbox-runtime.js lets a wrap name its own proxy
// endpoint; src/main/services/mcp-sandbox-network.js builds that proxy from
// the runtime's own modules. These tests drive the patch on a copy, check the
// installed runtime, and run the fake MCP server through the real sandbox:
// it reaches the hosts of its own list and nothing else, writes to its own
// folder and nowhere else, and the shared proxy of the chat's commands never
// sees its traffic.

const test = require('node:test');
const assert = require('node:assert/strict');
const childProcess = require('child_process');
const fs = require('node:fs/promises');
const { existsSync } = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  patchOwnNetwork, managerPath, OWN_MAC_ANCHOR, OWN_MAC_PATCHED, OWN_LINUX_ANCHOR, OWN_LINUX_PATCHED, OWN_MARKER,
  snotraOwnNetwork,
} = require('../scripts/patch-sandbox-runtime');
const {
  createServerNetwork, runtimeHasOwnNetwork, OWN_NETWORK_MARKER, MAX_REFUSED_HOSTS,
} = require('../src/main/services/mcp-sandbox-network');
const { createSandboxService } = require('../src/main/services/sandbox-service');
const { createMcpService } = require('../src/main/services/mcp-service');
const { MCP_CONNECTION_STATES } = require('../src/shared/contracts/mcp');
const { removeTempDir } = require('./helpers/temp-dir');

const REQUIRED = process.env.SNOTRA_REQUIRE_SANDBOX === '1';
const FAKE = path.join(__dirname, 'helpers', 'fake-mcp-server.js');

test('the patch routes both platform wrappers through the helper, keeps the source map last, and runs once', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'snotra-own-network-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const installed = await fs.readFile(managerPath(), 'utf8');
  const start = installed.indexOf(`\n${OWN_MARKER}\n`);
  const end = installed.indexOf('\n}\n', start);
  const unpatched = (start >= 0 ? `${installed.slice(0, start)}${installed.slice(end + 3)}` : installed)
    .replace(OWN_MAC_PATCHED, OWN_MAC_ANCHOR)
    .replace(OWN_LINUX_PATCHED, OWN_LINUX_ANCHOR);
  const file = path.join(dir, 'sandbox-manager.js');
  await fs.writeFile(file, unpatched);
  assert.ok(!unpatched.includes('snotraOwnNetwork'), 'the copy starts unpatched');

  assert.equal(patchOwnNetwork(file), 'patched');
  const patched = await fs.readFile(file, 'utf8');
  assert.ok(patched.includes(OWN_MAC_PATCHED) && patched.includes(OWN_LINUX_PATCHED));
  assert.ok(patched.includes(snotraOwnNetwork.toString()));
  assert.ok(patched.trimEnd().endsWith('//# sourceMappingURL=sandbox-manager.js.map'), 'the source map comment stays last');
  assert.equal(patchOwnNetwork(file), 'already');
  await fs.writeFile(file, '// an update that moved the calls\n');
  assert.equal(patchOwnNetwork(file), 'missing');
});

test('the installed runtime carries the patch, and main recognises it by the same marker', () => {
  assert.equal(OWN_NETWORK_MARKER, OWN_MARKER);
  assert.equal(runtimeHasOwnNetwork(), true, 'npm install runs scripts/patch-sandbox-runtime.js');
  assert.equal(runtimeHasOwnNetwork(() => 'an unpatched runtime'), false);
});

test('the helper hands the wrapper the wrap’s own endpoint and leaves a wrap without one alone', () => {
  const shared = { needsNetworkRestriction: false, httpProxyPort: 1, socksProxyPort: 2, httpSocketPath: '/s', socksSocketPath: '/s', proxyAuthToken: 'shared', javaAgentJarPath: '/j', command: 'x' };
  const echo = (/** @type {any} */ params) => params;
  assert.equal(snotraOwnNetwork(echo, undefined, shared), shared);
  assert.equal(snotraOwnNetwork(echo, {}, shared), shared);
  const own = snotraOwnNetwork(echo, { snotraNetwork: { httpProxyPort: 7, proxyAuthToken: 'own' } }, shared);
  assert.deepEqual(own, {
    ...shared, needsNetworkRestriction: true, httpProxyPort: 7, socksProxyPort: 7,
    httpSocketPath: undefined, socksSocketPath: undefined, proxyAuthToken: 'own', javaAgentJarPath: undefined,
  });
  // `{}` is no network at all: restricted, and no proxy to reach.
  const none = snotraOwnNetwork(echo, { snotraNetwork: {} }, shared);
  assert.equal(none.needsNetworkRestriction, true);
  assert.equal(none.httpProxyPort, undefined);
  assert.equal(none.httpSocketPath, undefined);
});

test('a server with no host gets no proxy; refused hosts are kept, the latest last and each once', async () => {
  const none = await createServerNetwork({ hosts: [] });
  assert.deepEqual(none.endpoint, {});
  await none.close();

  /** @type {(port: number, host: string) => boolean} */
  let filter = () => true;
  const fake = {
    createHttpProxyServer: (/** @type {any} */ o) => { filter = o.filter; return {}; },
    createSocksProxyServer: () => ({ handleConnection() {} }),
    createMuxProxyServer: () => ({
      listenHttpBackend: async () => {},
      server: { once() {}, listen: (/** @type {any[]} */ ...a) => a.at(-1)() },
      getPort: () => 4242,
      close: async () => {},
    }),
    matchesDomainPattern: (/** @type {string} */ host, /** @type {string} */ pattern) => host === pattern,
  };
  const seen = [];
  const network = await createServerNetwork({ hosts: ['api.github.com'], platform: 'darwin', modules: fake, onRefused: (h) => seen.push(h) });
  assert.equal(network.endpoint.httpProxyPort, 4242);
  assert.match(String(network.endpoint.proxyAuthToken), /^[0-9a-f]{48}$/);
  assert.equal(filter(443, 'API.github.com'), true);
  assert.equal(filter(443, 'example.com'), false);
  assert.equal(filter(80, 'example.org'), false);
  assert.equal(filter(443, 'example.com'), false);
  assert.deepEqual(network.refused(), ['example.org:80', 'example.com:443']);
  assert.deepEqual(seen, ['example.com:443', 'example.org:80', 'example.com:443']);
  for (let i = 0; i < MAX_REFUSED_HOSTS + 3; i += 1) filter(443, `h${i}.example`);
  assert.equal(network.refused().length, MAX_REFUSED_HOSTS);
  assert.equal(network.refused().at(-1), `h${MAX_REFUSED_HOSTS + 2}.example:443`);
});

// The real thing: the fake MCP server under the real sandbox.

let setup = null;

async function ready(t) {
  if (process.platform === 'win32') {
    t.skip('no sandbox on Windows');
    return null;
  }
  if (!setup) {
    setup = (async () => {
      const base = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'snotra-mcp-sandbox-')));
      const userData = path.join(base, 'user-data');
      const outside = path.join(base, 'outside');
      const extra = path.join(base, 'extra');
      for (const dir of [userData, outside, extra]) await fs.mkdir(dir);
      await fs.writeFile(path.join(userData, 'secret.txt'), 'top secret');
      const sandbox = createSandboxService({
        os, path, fs, existsSync, spawn: childProcess.spawn, userDataPath: userData,
      });
      const described = await sandbox.detect();
      return { base, userData, outside, extra, sandbox, described };
    })();
  }
  const ctx = await setup;
  if (!ctx.described.isolated) {
    const why = `sandbox not available: ${ctx.described.reason} ${ctx.described.detail}`.trim();
    if (REQUIRED) assert.fail(why);
    t.skip(why);
    return null;
  }
  return ctx;
}

test.after(async () => {
  if (!setup) return;
  const ctx = await setup;
  await ctx.sandbox.shutdown();
  await removeTempDir(ctx.base);
});

/**
 * @param {any} ctx
 * @param {{ hosts?: string[], folders?: string[], enabled?: boolean }} sandbox
 */
function serviceFor(ctx, sandbox) {
  const children = [];
  const service = createMcpService({
    spawn: (command, args, options) => {
      const child = childProcess.spawn(command, args, options);
      children.push(child);
      return child;
    },
    timeouts: { HANDSHAKE_MS: 30_000, REQUEST_MS: 30_000 },
    sandbox: ctx.sandbox,
    ownNetworkReady: () => runtimeHasOwnNetwork(),
    createNetwork: (options) => createServerNetwork(options),
    serverDir: (id) => path.join(ctx.base, 'servers', id),
  });
  service.setServers([{
    id: 'probe', label: 'Probe', command: process.execPath, args: [FAKE, 'probe'], cwd: ctx.base, sandbox,
  }]);
  return { service, children };
}

/** @param {any} result */
const textOf = (result) => String(result?.content?.[0]?.text ?? '');

test('a sandboxed server writes to its own folder and an allowed one, nowhere else, and cannot read Snotra’s storage', async (t) => {
  const ctx = await ready(t);
  if (!ctx) return;
  const { service } = serviceFor(ctx, { hosts: [], folders: [ctx.extra] });
  t.after(() => service.shutdown());
  const own = path.join(ctx.base, 'servers', 'probe', 'tmp', 'own.txt');

  const status = await service.connect('probe');
  assert.equal(status?.state, MCP_CONNECTION_STATES.READY, JSON.stringify(status));
  assert.deepEqual(status?.isolation && { isolated: status.isolation.isolated, reason: status.isolation.reason }, { isolated: true, reason: '' });

  const call = (name, args) => service.callTool({ serverId: 'probe', name, args });
  assert.equal(textOf(await call('write', { path: own })), 'ok');
  assert.equal(textOf(await call('write', { path: path.join(ctx.extra, 'allowed.txt') })), 'ok');
  assert.match(textOf(await call('write', { path: path.join(ctx.outside, 'nope.txt') })), /^failed:(EPERM|EACCES|EROFS)/);
  assert.match(textOf(await call('read', { path: path.join(ctx.userData, 'secret.txt') })), /^failed:/);
  assert.equal(existsSync(path.join(ctx.outside, 'nope.txt')), false);
  assert.equal(textOf(await call('env', { name: 'TMPDIR' })), path.join(ctx.base, 'servers', 'probe', 'tmp'));
});

test('a sandboxed server reaches the hosts of its own list through its own proxy and nothing else (#1271)', async (t) => {
  const ctx = await ready(t);
  if (!ctx) return;
  const { service } = serviceFor(ctx, { hosts: ['example.com'] });
  t.after(() => service.shutdown());
  const call = (url) => service.callTool({ serverId: 'probe', name: 'fetch', args: { url } });

  const allowed = textOf(await call('https://example.com/'));
  // The proxy let it through; whether the internet answered is not under test (#907).
  if (!/^status:/.test(allowed)) t.diagnostic(`allowed host: ${allowed}`);
  const refused = textOf(await call('https://example.org/'));
  assert.match(refused, /^failed:/);
  const status = service.describeConnections().find((s) => s.serverId === 'probe');
  // Compared as host names, entry by entry: these are the proxy's records, not URLs.
  const refusedNames = (status?.isolation?.refusedHosts ?? []).map((entry) => entry.split(':')[0]);
  assert.equal(refusedNames.filter((name) => name === 'example.org').length, 1, JSON.stringify(status?.isolation));
  assert.equal(refusedNames.filter((name) => name === 'example.com').length, 0, JSON.stringify(status?.isolation));
  // The chat's commands share the runtime's proxy; the server never used it.
  assert.deepEqual(ctx.sandbox.buildConfig({}).network.allowedDomains, []);
});

test('a server with the sandbox switched off is not isolated and starts as it is', async (t) => {
  const ctx = await ready(t);
  if (!ctx) return;
  const { service, children } = serviceFor(ctx, { enabled: false });
  t.after(() => service.shutdown());
  const status = await service.connect('probe');
  assert.equal(status?.state, MCP_CONNECTION_STATES.READY);
  assert.deepEqual(status?.isolation, { isolated: false, reason: 'off', refusedHosts: [], refusedFiles: [] });
  assert.equal(children[0]?.spawnargs[0], process.execPath, 'no sandbox wrapper');
});
