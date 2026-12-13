'use strict';

/**
 * A network of its own for one local MCP server in the sandbox (#1271, #1272).
 *
 * The sandbox runtime runs one proxy for the whole app, with one list of
 * allowed hosts that every command in a chat changes. A server runs for as
 * long as Snotra does: it must reach the hosts in its own dialog, and nothing
 * a chat allows may reach it. So each server gets a proxy of its own, built
 * here from the runtime's own proxy modules — the same HTTP and SOCKS code,
 * the same host patterns, behind the same kind of password. The runtime hands
 * the endpoint to the sandbox through `options.snotraNetwork`, which
 * scripts/patch-sandbox-runtime.js adds.
 *
 * Nothing here asks the user: a server runs unattended, and a question nobody
 * expects in the middle of a chat helps nobody. A host that is not on the
 * list is refused and remembered, so the server's row can name it and offer
 * to add it.
 */

const crypto = require('crypto');
const fsSync = require('fs');
const os = require('os');
const path = require('path');

/** How many refused hosts a server remembers — the latest ones. */
const MAX_REFUSED_HOSTS = 10;

/** The line the patch leaves in the runtime; see scripts/patch-sandbox-runtime.js. */
const OWN_NETWORK_MARKER = '// Added by Snotra, scripts/patch-sandbox-runtime.js (#1272).';

/**
 * The runtime's proxy modules. The package has no `exports` map, so its
 * files can be loaded by path, next to the entry point.
 */
function loadProxyModules() {
  const entry = require.resolve('@anthropic-ai/sandbox-runtime');
  const dir = path.join(path.dirname(entry), 'sandbox');
  return {
    createHttpProxyServer: require(path.join(dir, 'http-proxy.js')).createHttpProxyServer,
    createSocksProxyServer: require(path.join(dir, 'socks-proxy.js')).createSocksProxyServer,
    createMuxProxyServer: require(path.join(dir, 'mux-proxy.js')).createMuxProxyServer,
    matchesDomainPattern: require(path.join(dir, 'domain-pattern.js')).matchesDomainPattern,
  };
}

/**
 * Whether the installed runtime takes a wrap's own endpoint. Without the
 * patch it would quietly use the shared proxy, so a server is then not
 * started in the sandbox at all.
 *
 * @param {(file: string) => string} [readFile]
 */
function runtimeHasOwnNetwork(readFile = (file) => fsSync.readFileSync(file, 'utf8')) {
  try {
    const entry = require.resolve('@anthropic-ai/sandbox-runtime');
    return readFile(path.join(path.dirname(entry), 'sandbox', 'sandbox-manager.js')).includes(OWN_NETWORK_MARKER);
  } catch {
    // No runtime, or not readable: then it cannot take a server's endpoint either.
    return false;
  }
}

/**
 * @typedef {Object} ServerNetwork
 * @property {{ httpProxyPort?: number, socketPath?: string, proxyAuthToken?: string }} endpoint
 *   what the patched runtime takes as `options.snotraNetwork`; `{}` is no network
 * @property {() => string[]} refused  hosts refused so far, the latest last, as `host:port`
 * @property {() => Promise<void>} close
 */

/**
 * Starts the proxy for one server. With no host allowed there is no proxy:
 * the server gets no network at all, which the sandbox enforces by itself.
 *
 * @param {Object} options
 * @param {string[]} options.hosts  host patterns, as `normalizeDomains` leaves them
 * @param {string} [options.platform]
 * @param {(hostPort: string) => void} [options.onRefused]
 * @param {ReturnType<typeof loadProxyModules>} [options.modules]
 * @param {string} [options.socketDir]  where the Linux socket goes
 * @returns {Promise<ServerNetwork>}
 */
async function createServerNetwork({
  hosts,
  platform = process.platform,
  onRefused = () => {},
  modules = loadProxyModules(),
  socketDir = os.tmpdir(),
}) {
  /** @type {string[]} */
  const refused = [];
  const allowed = Array.isArray(hosts) ? hosts.filter((h) => typeof h === 'string' && h) : [];
  if (allowed.length === 0) {
    return { endpoint: {}, refused: () => [...refused], close: async () => {} };
  }
  const token = crypto.randomBytes(24).toString('hex');
  /**
   * @param {number} port
   * @param {string} host
   */
  const filter = (port, host) => {
    const name = String(host || '').toLowerCase();
    if (allowed.some((pattern) => modules.matchesDomainPattern(name, pattern))) return true;
    const entry = `${name}:${port}`;
    const known = refused.indexOf(entry);
    if (known >= 0) refused.splice(known, 1);
    refused.push(entry);
    if (refused.length > MAX_REFUSED_HOSTS) refused.shift();
    try { onRefused(entry); } catch { /* the display is not the proxy's business */ }
    return false;
  };
  const http = modules.createHttpProxyServer({ filter, proxyAuthToken: token });
  const socks = modules.createSocksProxyServer({ filter, proxyAuthToken: token });
  const mux = modules.createMuxProxyServer({
    httpServer: http,
    handleSocksConnection: (/** @type {any} */ socket) => socks.handleConnection(socket),
  });
  await mux.listenHttpBackend();
  const close = async () => {
    try { await mux.close(); } catch { /* already closed */ }
  };
  try {
    if (platform === 'linux') {
      // The sandbox has a network of its own on Linux; the runtime's relay
      // inside reaches the proxy over this socket.
      const socketPath = path.join(socketDir, `snotra-mcp-${crypto.randomBytes(6).toString('hex')}.sock`);
      await new Promise((resolve, reject) => {
        mux.server.once('error', reject);
        mux.server.listen(socketPath, () => resolve(undefined));
      });
      try { fsSync.chmodSync(socketPath, 0o600); } catch { /* the token still guards it */ }
      const closeSocket = async () => {
        await close();
        try { fsSync.rmSync(socketPath, { force: true }); } catch { /* gone already */ }
      };
      return { endpoint: { socketPath, proxyAuthToken: token }, refused: () => [...refused], close: closeSocket };
    }
    await new Promise((resolve, reject) => {
      mux.server.once('error', reject);
      mux.server.listen(0, '127.0.0.1', () => resolve(undefined));
    });
    return { endpoint: { httpProxyPort: mux.getPort(), proxyAuthToken: token }, refused: () => [...refused], close };
  } catch (e) {
    await close();
    throw e;
  }
}

/**
 * A server's own folder (#1272): its package caches, temp files and data.
 * Outside Snotra's storage, which no sandboxed process may read, and in the
 * place the system keeps caches — it may be deleted at any time and is
 * filled again on the next start.
 *
 * @param {{ os: typeof import('os'), path: typeof import('path'), platform: string,
 *   env: NodeJS.ProcessEnv, userDataPath: string, id: string }} options
 */
function mcpServerDir({ os: osApi, path: pathApi, platform, env, userDataPath, id }) {
  const app = pathApi.basename(userDataPath || 'Snotra Agent');
  const home = osApi.homedir();
  const root = platform === 'darwin'
    ? pathApi.join(home, 'Library', 'Caches', app)
    : pathApi.join(env.XDG_CACHE_HOME && pathApi.isAbsolute(env.XDG_CACHE_HOME) ? env.XDG_CACHE_HOME : pathApi.join(home, '.cache'), app.toLowerCase().replace(/\s+/g, '-'));
  return pathApi.join(root, 'mcp-servers', id);
}

/**
 * What `createMcpService` needs to start local servers in the sandbox (#1272):
 * the sandbox, the patch check, a proxy per server and a folder per server.
 *
 * @param {{ sandbox: any, os: typeof import('os'), path: typeof import('path'), userDataPath: string }} options
 */
function mcpSandboxDeps({ sandbox, os: osApi, path: pathApi, userDataPath }) {
  return {
    sandbox,
    ownNetworkReady: () => runtimeHasOwnNetwork(),
    createNetwork: (/** @type {{ hosts: string[], platform: string }} */ options) => createServerNetwork(options),
    serverDir: (/** @type {string} */ id) => mcpServerDir({
      os: osApi, path: pathApi, platform: process.platform, env: process.env, userDataPath, id,
    }),
  };
}

module.exports = {
  mcpSandboxDeps,
  mcpServerDir,
  createServerNetwork,
  loadProxyModules,
  runtimeHasOwnNetwork,
  OWN_NETWORK_MARKER,
  MAX_REFUSED_HOSTS,
};
