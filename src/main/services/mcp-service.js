'use strict';

/**
 * Verbindungsverwaltung für MCP-Server (Issue #106, Teil von #62).
 *
 * A server is a local process (stdio, #106) or a remote endpoint (Streamable
 * HTTP, #341). Which transport carries the messages is decided once, in
 * `transportFor`; everything below it reads the same for both.
 *
 * Hier steht, was die Protokollnachrichten bedeuten — `initialize`,
 * `tools/list`, `tools/call` — und wie aus mehreren Servern eine Liste von
 * Tools wird. Wie die Nachrichten über die Leitung gehen, weiß nur der
 * Transport; er kommt als `createTransport` herein und ist damit die Stelle,
 * an der später ein SDK den eigenen Client ablösen kann.
 *
 * Verbunden wird träge: erst wenn jemand Tools braucht, nicht beim App-Start.
 * Ein MCP-Server ist ein fremder Prozess, und keiner davon soll starten, weil
 * die App startet — sondern weil er gebraucht wird.
 *
 * Ein Server, der nicht startet oder mitten im Betrieb stirbt, ist ein
 * normaler Zustand, kein Ausnahmefall: seine Tools verschwinden aus dem
 * Katalog, die übrigen Server laufen weiter, und der Grund steht samt
 * stderr-Auszug im Status.
 */

const {
  MCP_TRANSPORTS,
  MCP_CONNECTION_STATES,
  MCP_PROTOCOL_VERSION,
  MCP_LIMITS,
  MCP_TIMEOUTS,
  createMcpConnectionStatus,
  normalizeMcpToolCatalog,
  validateMcpServerConfig,
  MCP_ISOLATION_REASONS,
  isMcpContainerCommand,
  qualifiedMcpToolName,
} = require('../../shared/contracts/mcp');
const { normalizeDomains, registryHostsFor } = require('../../shared/runtime/sandbox-domains');
const { createMessage } = require('../../shared/contracts/message');
const { createStdioTransport } = require('./mcp-stdio-transport');
const { createHttpTransport } = require('./mcp-http-transport');
const { isRecord } = require('../../shared/runtime/is-record');
const { isMcpServerAvailable, isTakenAwayByReadOnly } = require('../../shared/contracts/workspace-scopes');

/** @typedef {import('../../shared/contracts/mcp').McpServerConfig} McpServerConfig */
/** @typedef {import('../../shared/contracts/mcp').McpToolCatalogEntry} McpToolCatalogEntry */
/** @typedef {import('../../shared/contracts/message').Message} Message */
/** @typedef {import('./mcp-transport-errors').McpTransport} McpTransport */
/** @typedef {import('./mcp-transport-errors').McpTransportDeps} McpTransportDeps */
/** @typedef {(deps: McpTransportDeps) => McpTransport} CreateTransport */

/**
 * One server of the list: its configuration and what the service knows of
 * its connection.
 *
 * @typedef {Object} Connection
 * @property {McpServerConfig} config
 * @property {McpTransport|null} transport
 * @property {string} state  an MCP_CONNECTION_STATES value
 * @property {McpToolCatalogEntry[]} tools
 * @property {string|Message} error  what Settings shows (#338)
 * @property {string} modelError  the sentence a failed `callTool` hands to the model
 * @property {string} stderr
 * @property {string} serverName
 * @property {string} serverVersion
 * @property {string} protocolVersion
 * @property {Promise<Connection>|null} starting  keeps a server from starting twice
 * @property {number} generation  counts deliberate closes (CR-B16-03)
 * @property {{ refused: () => string[] } | null} network  the last start's own proxy (#1272)
 * @property {{ fileRefusals: () => Array<{ kind: string, target: string }> } | null} launch  the last start in the sandbox
 * @property {boolean} sandboxMissing  the last start found no sandbox and ran without it
 * @property {boolean} scoped  connected for a workspace that adds the server while it is off
 *   in the base kit (#1581); its tools are listed while it lasts
 */

/**
 * Fehlertext eines geworfenen Fehlers, ohne „[object Object]"-Überraschungen.
 * @param {{ message?: unknown } | null | undefined} error
 * @param {string} fallback
 */
function messageOf(error, fallback) {
  const text = typeof error?.message === 'string' ? error.message.trim() : '';
  return text || fallback;
}

/**
 * What reaches the process or the endpoint. Only a change here restarts a
 * server (CR-B16-03): the label only names it, and `knownTools` is what the
 * service itself writes back after every connection — comparing those
 * restarted a server on the next save of any other one.
 *
 * @param {McpServerConfig} config
 */
function processKey(config) {
  const { transport, command, args, env, cwd, url, headers, enabled, sandbox } = config;
  return JSON.stringify({ transport, command, args, env, cwd, url, headers, enabled, sandbox });
}

/**
 * Requests a server may send us (CR-B16-02). Only `ping`, which MCP expects
 * either side to answer at any time; the client declares no capability that
 * would invite anything else, so everything else is "method not found".
 *
 * @param {string} method
 */
function answerServerRequest(method) {
  return method === 'ping' ? { result: {} } : null;
}

/**
 * @param {Object} deps
 * @param {typeof import('child_process').spawn} deps.spawn
 * @param {CreateTransport|null} [deps.createTransport] one transport for
 *   every server, for tests; otherwise `createStdio` or `createHttp` by the
 *   server's `transport`
 * @param {CreateTransport} [deps.createStdio]
 * @param {CreateTransport} [deps.createHttp]
 * @param {typeof fetch} [deps.fetch] for the HTTP transport
 * @param {() => Promise<string>} [deps.readShellPath] PATH aus dem Shell-Profil (Issue #111)
 * @param {{ name: string, version: string }} [deps.clientInfo]
 * @param {{ HANDSHAKE_MS?: number, REQUEST_MS?: number, SHUTDOWN_MS?: number }} [deps.timeouts]
 *   Ueberschreibbar, weil der Verbindungstest im Settings-Dialog (#109) nicht
 *   zwanzig Sekunden auf einen toten Server warten soll.
 * @param {(serverId: string, toolNames: string[]) => Promise<unknown>} [deps.rememberTools]
 * @param {NodeJS.ProcessEnv} [deps.env]
 * @param {{ prepareServer: Function, describe: () => { status: string } } | null} [deps.sandbox]
 * @param {() => boolean} [deps.ownNetworkReady]
 * @param {(options: { hosts: string[], platform: string, onRefused?: (hostPort: string) => void }) => Promise<{ endpoint: object, refused: () => string[], close: () => Promise<void> }>} [deps.createNetwork]
 * @param {(id: string) => string} [deps.serverDir]
 * @param {string} [deps.platform]
 * @param {() => Promise<unknown>} [deps.readWorkspaceScopes]  the workspaces' scopes (#1581)
 */
function createMcpService({
  spawn,
  createTransport = null,
  createStdio = createStdioTransport,
  createHttp = createHttpTransport,
  fetch: fetchImpl,
  readShellPath = async () => '',
  clientInfo = { name: 'Snotra Agent', version: '0.0.0' },
  timeouts = MCP_TIMEOUTS,
  /**
   * Wird nach jeder geglueckten Verbindung mit dem Tool-Katalog gerufen, damit
   * die Oberflaeche ihn auch bei stehendem Server zeigen kann (#170). Fehler
   * hier duerfen keine Verbindung kosten — es ist nur ein Merkzettel.
   */
  rememberTools = async () => {},
  env = process.env,
  platform = process.platform,
  /**
   * The sandbox for local servers (#1272): `prepareServer` and `describe`
   * of sandbox-service.js. Null runs every local server outside it, shown as
   * not isolated.
   * @type {{ prepareServer: Function, describe: () => { status: string } } | null}
   */
  sandbox = null,
  /** Whether the installed runtime takes a server's own proxy (the patch in scripts/patch-sandbox-runtime.js). */
  ownNetworkReady = () => false,
  /** @type {(options: { hosts: string[], platform: string, onRefused?: (hostPort: string) => void }) => Promise<{ endpoint: object, refused: () => string[], close: () => Promise<void> }>} */
  createNetwork = async () => { throw new Error('No network for sandboxed MCP servers.'); },
  /** A server's own folder, outside Snotra's storage: its caches and temp files. */
  serverDir = (/** @type {string} */ _id) => '',
  /**
   * What each workspace adds to the base kit or leaves out (#1581): a server
   * is available in a folder by its own switch and that folder's scope.
   * Read afresh for every decision; without it, the switch alone decides.
   * @type {() => Promise<unknown>}
   */
  readWorkspaceScopes = async () => null,
}) {
  const limits = { ...MCP_TIMEOUTS, ...timeouts };
  /** @type {Map<string, Connection>} */
  const connections = new Map();
  /** @type {string|null} */
  let shellPath = null;

  /**
   * @param {McpServerConfig} config
   * @returns {Connection}
   */
  function blank(config) {
    return {
      config,
      transport: null,
      state: MCP_CONNECTION_STATES.IDLE,
      tools: [],
      // Two channels (#338): `error` is what Settings shows — a catalogue
      // message, or a third-party text quoted as it is — and `modelError` the
      // English sentence a failed `callTool` hands to the model.
      error: '',
      modelError: '',
      stderr: '',
      serverName: '',
      serverVersion: '',
      protocolVersion: '',
      starting: null,
      // Counts deliberate closes, so a start that fails because it was closed
      // on purpose is not mistaken for a server that failed (CR-B16-03).
      generation: 0,
      network: null,
      launch: null,
      sandboxMissing: false,
      scoped: false,
    };
  }

  /**
   * The scopes last read without an error: a read that fails falls back on
   * them, never on "every server by its own switch" (#1581).
   * @type {unknown}
   */
  let lastScopes = null;

  /** The workspaces' scopes right now; the last good read when they cannot be read. */
  async function scopesNow() {
    try {
      lastScopes = await readWorkspaceScopes();
    } catch {
      // Unreadable now: the last good read decides, so a block does not lapse.
    }
    return lastScopes;
  }

  /**
   * Is the server available in `root` (#1581)? Without a folder, or without
   * scopes, its own switch decides — as before workspaces had scopes.
   *
   * @param {Connection} connection
   * @param {unknown} scopes
   * @param {string|null|undefined} root
   */
  function availableIn(connection, scopes, root) {
    return isMcpServerAvailable({ id: connection.config.id, enabled: connection.config.enabled }, scopes, root ?? null);
  }

  /**
   * Whether a local server runs in the sandbox, and if not, why (#1272).
   * Decided from its settings and the computer before it starts, so the row
   * says it while the server is still off; a start that finds no sandbox
   * after all says so from then on.
   *
   * @param {Connection} connection
   * @returns {{ isolated: boolean, reason: string } | null}
   */
  function isolationOf(connection) {
    const { config } = connection;
    if (config.transport === MCP_TRANSPORTS.HTTP) return null;
    if (config.sandbox?.enabled === false) return { isolated: false, reason: MCP_ISOLATION_REASONS.OFF };
    if (isMcpContainerCommand(config.command)) return { isolated: false, reason: MCP_ISOLATION_REASONS.CONTAINER };
    if (!sandboxUsable() || connection.sandboxMissing) {
      return { isolated: false, reason: MCP_ISOLATION_REASONS.UNAVAILABLE };
    }
    return { isolated: true, reason: '' };
  }

  function sandboxUsable() {
    if (!sandbox || platform === 'win32' || !ownNetworkReady()) return false;
    let status = 'unknown';
    try { status = sandbox.describe()?.status || 'unknown'; } catch { /* unknown */ }
    // Before the first detection it is not known yet; it says so once a start looked.
    return status === 'isolated' || status === 'unknown' || status === 'testing';
  }

  /**
   * What the transport runs for a server in the sandbox: its own proxy, its
   * own folder, the rules for it. Null runs it as it is — with the sandbox
   * switched off, a container, or no sandbox on this computer.
   *
   * @param {Connection} connection
   */
  function launchPreparer(connection) {
    const isolation = isolationOf(connection);
    if (!isolation?.isolated || !sandbox) return null;
    const { config } = connection;
    return async (/** @type {{ command: string, args: string[] }} */ { command, args }) => {
      const hosts = normalizeDomains([...registryHostsFor(command, args), ...(config.sandbox?.hosts || [])]);
      const network = await createNetwork({ hosts, platform });
      connection.network = network;
      connection.launch = null;
      /** @type {any} */
      let prepared = null;
      try {
        prepared = await sandbox.prepareServer({
          serverId: config.id,
          command,
          args,
          serverDir: serverDir(config.id),
          folders: config.sandbox?.folders || [],
          network: network.endpoint,
        });
      } catch (e) {
        await network.close().catch(() => { /* a proxy that does not close has nothing left to serve */ });
        throw e;
      }
      if (!prepared) {
        // No sandbox here after all: the server runs as it would on Windows,
        // and its row says it is not isolated.
        await network.close().catch(() => { /* a proxy that does not close has nothing left to serve */ });
        connection.network = null;
        connection.sandboxMissing = true;
        return null;
      }
      connection.launch = prepared;
      return {
        command: prepared.command,
        args: prepared.args,
        release() {
          prepared.release();
          network.close().catch(() => { /* a proxy that does not close has nothing left to serve */ });
        },
      };
    };
  }

  /**
   * Umgebung für die Kindprozesse. Der PATH einer aus dem Finder gestarteten
   * App findet weder `npx` noch `uvx` (Issue #111) — genau die Kommandos, mit
   * denen MCP-Server üblicherweise eingetragen werden. Deshalb wird der PATH
   * aus dem Login-Profil einmal gelesen und dann wiederverwendet.
   */
  async function baseEnv() {
    if (shellPath === null) {
      shellPath = String((await readShellPath().catch(() => '')) || '').trim();
    }
    return shellPath ? { ...env, PATH: shellPath } : { ...env };
  }

  /**
   * Übernimmt die Serverliste. Server, die verschwinden oder sich ändern,
   * werden geschlossen — sonst liefe die alte Konfiguration weiter, während
   * der Nutzer die neue vor sich sieht.
   *
   * @param {unknown} rawList
   * @returns {{ ok: boolean, servers: McpServerConfig[],
   *   errors: Array<{ id: string, errors: Message[] }> }}
   */
  function setServers(rawList) {
    const list = Array.isArray(rawList) ? rawList : [];
    /** @type {McpServerConfig[]} */
    const servers = [];
    /** @type {Array<{ id: string, errors: Message[] }>} */
    const errors = [];
    /** @type {Set<string>} */
    const seen = new Set();

    for (const raw of list) {
      const { ok, value, errors: problems } = validateMcpServerConfig(raw);
      if (!ok || !value) {
        errors.push({ id: typeof raw?.id === 'string' ? raw.id : '', errors: problems });
        continue;
      }
      if (seen.has(value.id)) {
        errors.push({ id: value.id, errors: [createMessage('mcp.error.idDuplicate', { id: value.id })] });
        continue;
      }
      seen.add(value.id);
      servers.push(value);
    }

    /** @type {Promise<void>[]} */
    const closed = [];
    for (const [id, connection] of connections) {
      const next = servers.find((server) => server.id === id);
      if (!next || processKey(next) !== processKey(connection.config)) {
        closed.push(disconnect(id));
      }
    }
    // Abgeräumt wird im Hintergrund: der Aufrufer wartet auf eine
    // Konfigurationsänderung, nicht auf das Sterben alter Prozesse.
    Promise.allSettled(closed).catch(() => {});

    for (const server of servers) {
      const known = connections.get(server.id);
      if (known) known.config = server;
      else connections.set(server.id, blank(server));
    }
    for (const id of [...connections.keys()]) {
      if (!seen.has(id)) connections.delete(id);
    }

    return { ok: errors.length === 0, servers, errors };
  }

  /**
   * Holt den Tool-Katalog, über `nextCursor` hinweg.
   * @param {McpTransport} transport
   * @param {string} serverId
   * @returns {Promise<McpToolCatalogEntry[]>}
   */
  async function fetchTools(transport, serverId) {
    /** @type {McpToolCatalogEntry[]} */
    const tools = [];
    /** @type {string|undefined} */
    let cursor;
    // Schleifengrenze statt `while (cursor)`: ein Server, der immer denselben
    // Cursor zurückgibt, soll uns nicht endlos beschäftigen.
    for (let page = 0; page < 20; page += 1) {
      const result = await transport.request('tools/list', cursor ? { cursor } : {}, {
        timeoutMs: limits.REQUEST_MS,
      });
      const answer = isRecord(result) ? result : {};
      tools.push(...normalizeMcpToolCatalog(answer.tools, serverId));
      const next = typeof answer.nextCursor === 'string' ? answer.nextCursor : '';
      if (!next || next === cursor || tools.length >= MCP_LIMITS.MAX_TOOLS) break;
      cursor = next;
    }
    return tools.slice(0, MCP_LIMITS.MAX_TOOLS);
  }

  /**
   * Fehlerzustand festhalten und den Prozess loswerden.
   * @param {Connection} connection
   * @param {{ message?: unknown, userMessage?: string | Message, stderr?: unknown } | null | undefined} error
   */
  function markFailed(connection, error) {
    connection.state = MCP_CONNECTION_STATES.FAILED;
    connection.error = error?.userMessage || messageOf(error, '') || createMessage('mcp.connection.unreachable');
    connection.modelError = messageOf(error, 'The MCP server is not reachable.');
    connection.stderr = typeof error?.stderr === 'string' ? error.stderr : connection.transport?.stderrText?.() || '';
    connection.tools = [];
    const transport = connection.transport;
    connection.transport = null;
    transport?.close?.().catch(() => {});
  }

  /** @param {McpServerConfig} config */
  function transportFor(config) {
    if (createTransport) return createTransport;
    return config.transport === MCP_TRANSPORTS.HTTP ? createHttp : createStdio;
  }

  /** @param {Connection} connection */
  async function handshake(connection) {
    const remote = connection.config.transport === MCP_TRANSPORTS.HTTP;
    const transport = transportFor(connection.config)({
      config: connection.config,
      spawn,
      // A remote server starts no process, so it needs no PATH from the
      // login shell — reading it would only cost time.
      baseEnv: remote ? {} : await baseEnv(),
      platform,
      ...(fetchImpl ? { fetch: fetchImpl } : {}),
      timeouts: limits,
      onRequest: answerServerRequest,
      // A request we gave up on keeps running on the server unless it is told
      // (CR-B16-04). `initialize` must not be cancelled; a server that does not
      // answer it is closed anyway.
      onCancel: ({ id, method, reason }) => {
        if (method !== 'initialize') transport.notify('notifications/cancelled', { requestId: id, reason });
      },
      ...(remote ? {} : { prepareLaunch: launchPreparer(connection) }),
    });
    connection.transport = transport;

    // Stirbt der Server später von selbst, darf sein Katalog nicht stehen
    // bleiben — sonst bietet das Modell Tools an, die niemand mehr ausführt.
    transport.onExit(({ reason, reasonMessage, stderr, expected, sessionExpired }) => {
      if (connection.transport !== transport) return;
      connection.transport = null;
      connection.tools = [];
      // A remote server that forgot its session (#341) is not broken: the
      // next need runs a fresh `initialize`, as after a deliberate stop.
      if (expected || sessionExpired) {
        connection.state = MCP_CONNECTION_STATES.STOPPED;
        return;
      }
      connection.state = MCP_CONNECTION_STATES.FAILED;
      connection.error = createMessage('mcp.transport.exited', {
        label: connection.config.label,
        reason: reasonMessage || reason,
      });
      connection.modelError = `The MCP server “${connection.config.label}” exited unexpectedly (${reason}).`;
      connection.stderr = stderr || '';
    });

    await transport.start();
    const result = await transport.request(
      'initialize',
      {
        protocolVersion: MCP_PROTOCOL_VERSION,
        capabilities: {},
        clientInfo: { name: clientInfo.name, version: clientInfo.version },
      },
      { timeoutMs: limits.HANDSHAKE_MS },
    );

    // Der Server bestimmt die Version, auf die man sich einigt. Wir
    // protokollieren sie nur — ablehnen würde im MVP mehr kaputtmachen als
    // helfen, solange wir ohnehin nur `tools` benutzen.
    const info = isRecord(result) ? result : {};
    const serverInfo = isRecord(info.serverInfo) ? info.serverInfo : {};
    connection.protocolVersion = typeof info.protocolVersion === 'string' ? info.protocolVersion : '';
    connection.serverName = String(serverInfo.name || '');
    connection.serverVersion = String(serverInfo.version || '');

    transport.notify('notifications/initialized', {});

    if (!isRecord(info.capabilities) || !info.capabilities.tools) {
      // Kein Fehler, aber auch nichts zu holen: ein Server ohne `tools` ist
      // für uns leer, statt in einem scheiternden tools/list zu enden.
      connection.tools = [];
      connection.state = MCP_CONNECTION_STATES.READY;
      connection.error = '';
      connection.modelError = '';
      return;
    }

    connection.tools = await fetchTools(transport, connection.config.id);
    connection.state = MCP_CONNECTION_STATES.READY;
    connection.error = '';
    connection.modelError = '';
    connection.stderr = '';

    try {
      await rememberTools(connection.config.id, connection.tools.map((tool) => tool.name));
    } catch {
      // Der Katalog ist Komfort, kein Vertrag: schlaegt das Schreiben fehl,
      // laeuft die Verbindung trotzdem.
    }
  }

  /**
   * Stellt sicher, dass ein Server verbunden ist. Mehrfache Aufrufe teilen
   * sich denselben Startvorgang; ein gescheiterter Start wird nicht von
   * allein wiederholt — sonst stürbe bei jedem Tool-Aufruf ein Prozess neu.
   *
   * `scoped` starts a server that is off in the base kit because the asking
   * workspace adds it (#1581).
   *
   * @param {string} id
   * @param {{ evenIfOff?: boolean, scoped?: boolean }} [options]
   * @returns {Promise<Connection|null>}
   */
  function ensureConnected(id, { evenIfOff = false, scoped = false } = {}) {
    const connection = connections.get(id);
    if (!connection) return Promise.resolve(null);
    if (scoped && !connection.config.enabled) connection.scoped = true;
    if (connection.state === MCP_CONNECTION_STATES.READY && connection.transport?.isAlive()) {
      return Promise.resolve(connection);
    }
    if (connection.starting) return connection.starting;
    if (connection.state === MCP_CONNECTION_STATES.FAILED) return Promise.resolve(connection);
    if (!connection.config.enabled && !evenIfOff && !connection.scoped) return Promise.resolve(connection);

    connection.state = MCP_CONNECTION_STATES.STARTING;
    connection.error = '';
    connection.modelError = '';
    const { generation } = connection;
    connection.starting = handshake(connection)
      .catch((error) => {
        // Closed on purpose while it started — a changed configuration, a
        // reconnect. That leaves it `stopped`, and the next need starts it
        // again; `failed` would keep it off until someone presses "Test".
        if (connection.generation !== generation) return;
        markFailed(connection, error);
      })
      .then(() => {
        connection.starting = null;
        return connection;
      });
    return connection.starting;
  }

  /**
   * Verbindet einen Server neu, auch nach einem Fehlschlag — what "Test
   * connection" does. A switched-off server is tested too: an imported one,
   * or one whose address changed (#341), is off until the user has seen it
   * answer. It is closed again right after, so its tools never reach the
   * model and no process or session lingers for it.
   *
   * @param {string} id
   */
  async function connect(id) {
    const connection = connections.get(id);
    if (!connection) return null;
    if (connection.starting) await connection.starting;
    if (connection.transport) await disconnect(id);
    connection.state = MCP_CONNECTION_STATES.IDLE;
    connection.error = '';
    connection.modelError = '';
    await ensureConnected(id, { evenIfOff: true });
    const status = describeOne(id);
    if (!connection.config.enabled && connection.transport) await disconnect(id);
    return status;
  }

  /** @param {string} id */
  async function disconnect(id) {
    const connection = connections.get(id);
    if (!connection) return;
    const transport = connection.transport;
    connection.transport = null;
    connection.tools = [];
    connection.state = MCP_CONNECTION_STATES.STOPPED;
    connection.scoped = false;
    connection.generation += 1;
    if (transport) await transport.close().catch(() => {});
  }

  /**
   * Tools aller eingeschalteten Server; ein kaputter Server bremst die anderen nicht.
   *
   * With `workspaceRoot`, the servers available in that folder are the ones
   * started (#1581) — a server the folder adds as well, one it leaves out
   * not. The list holds every connected server's tools: the registry is
   * shared by runs in different folders, and each run leaves out the tools
   * of servers that are not available in its own.
   *
   * @param {{ workspaceRoot?: string|null }} [options]
   */
  async function listTools({ workspaceRoot = null } = {}) {
    const scopes = await scopesNow();
    await Promise.allSettled(
      [...connections.entries()].map(([id, connection]) => (availableIn(connection, scopes, workspaceRoot)
        ? ensureConnected(id, { scoped: !connection.config.enabled })
        : null)),
    );
    const out = [];
    for (const connection of connections.values()) {
      if (connection.state !== MCP_CONNECTION_STATES.READY) continue;
      if (!connection.config.enabled && !connection.scoped) continue;
      const disabled = new Set(connection.config.disabledTools);
      // Connected only for a workspace that adds it (#1581): not available in the base kit.
      const offInBaseKit = !connection.config.enabled;
      for (const tool of connection.tools) {
        if (!disabled.has(tool.name)) out.push(offInBaseKit ? { ...tool, offInBaseKit: true } : tool);
      }
    }
    return out;
  }

  /**
   * Ruft ein Tool auf. Ein fachlicher Fehler des Servers (`isError`) ist ein
   * Ergebnis, kein Wurf — das Modell soll ihn lesen können. Geworfen wird
   * nur, was den Aufruf gar nicht erst zustande kommen lässt.
   *
   * @type {import('../../application/ports/mcp-port').McpPort['callTool']}
   */
  async function callTool({ serverId, name, args }, { signal, timeoutMs = limits.REQUEST_MS, workspaceRoot = null } = {}) {
    const connection = connections.get(serverId);
    // Only the model reads these: they end up in the tool result (#338).
    if (!connection) throw new Error(`Unknown MCP server “${serverId}”.`);
    // Available in the calling run's folder, decided now (#1581): the
    // engine refuses first, this holds for any other caller.
    const scopes = await scopesNow();
    if (!availableIn(connection, scopes, workspaceRoot)) {
      if (connection.config.enabled) {
        throw new Error(`The MCP server “${connection.config.label}” is switched off in this workspace.`);
      }
      throw new Error(`The MCP server “${connection.config.label}” is switched off.`);
    }
    if (connection.config.disabledTools.includes(name)) {
      throw new Error(`The tool “${name}” is deselected for “${connection.config.label}”.`);
    }

    const call = async () => {
      await ensureConnected(serverId, { scoped: !connection.config.enabled });
      if (connection.state !== MCP_CONNECTION_STATES.READY || !connection.transport) {
        throw new Error(connection.modelError || `The MCP server “${connection.config.label}” is not connected.`);
      }
      // Read once more after connecting, which can take a while: a server that
      // only reads in this workspace gets no call that may change something (#1685).
      if (isTakenAwayByReadOnly(await scopesNow(), workspaceRoot, qualifiedMcpToolName(serverId, name))) {
        throw new Error(`The MCP server “${connection.config.label}” is set to read only in this workspace, and “${name}” may change something.`);
      }
      if (!connection.transport) throw new Error(`The MCP server “${connection.config.label}” is not connected.`);
      return connection.transport.request(
        'tools/call',
        { name, arguments: args && typeof args === 'object' ? args : {} },
        { timeoutMs, signal },
      );
    };
    let result;
    try {
      result = await call();
    } catch (error) {
      // A remote server that forgot the session refused the call before it
      // ran (#341), so one more try on a fresh session is safe.
      if (!error?.sessionExpired) throw error;
      result = await call();
    }
    const answer = isRecord(result) ? result : {};
    return {
      content: Array.isArray(answer.content) ? answer.content : [],
      isError: answer.isError === true,
      ...(answer.structuredContent !== undefined ? { structuredContent: answer.structuredContent } : {}),
    };
  }

  /** @param {Connection} connection */
  function statusOf(connection) {
    return createMcpConnectionStatus({
      serverId: connection.config.id,
      label: connection.config.label,
      state: connection.state,
      toolCount: connection.tools.length,
      toolNames: connection.tools.map((tool) => tool.name),
      serverName: connection.serverName,
      serverVersion: connection.serverVersion,
      protocolVersion: connection.protocolVersion,
      error: connection.error,
      stderr: connection.stderr,
      isolation: isolationStatus(connection),
    });
  }

  /** @param {Connection} connection */
  function isolationStatus(connection) {
    const isolation = isolationOf(connection);
    if (!isolation) return null;
    /** @type {string[]} */
    let refusedHosts = [];
    /** @type {Array<{ kind: string, target: string }>} */
    let refusedFiles = [];
    try { refusedHosts = connection.network?.refused() ?? []; } catch { /* closed */ }
    try { refusedFiles = connection.launch?.fileRefusals() ?? []; } catch { /* closed */ }
    return { ...isolation, refusedHosts, refusedFiles };
  }

  /** @param {string} id */
  function describeOne(id) {
    const connection = connections.get(id);
    return connection ? statusOf(connection) : null;
  }

  function describeConnections() {
    return [...connections.values()].map(statusOf);
  }

  /**
   * Closes every server that is available in none of `roots` (#1581): on a
   * workspace switch, the new folder and those of runs still going. A
   * server needed again starts on its next use, as always (#106).
   *
   * @param {Iterable<string|null>} roots
   * @returns {Promise<string[]>} the servers closed
   */
  async function pruneConnections(roots) {
    const scopes = await scopesNow();
    const keep = [...roots];
    /** @type {string[]} */
    const closed = [];
    for (const [id, connection] of connections) {
      if (!connection.transport && !connection.starting) continue;
      if (keep.some((root) => availableIn(connection, scopes, root))) continue;
      closed.push(id);
    }
    await Promise.allSettled(closed.map((id) => disconnect(id)));
    return closed;
  }

  /**
   * Beim App-Ende: alle Prozesse weg. Wird bewusst über alle Server parallel
   * gefahren und wartet auf jeden — ein zurückbleibender MCP-Server hielte
   * sonst ein Terminal oder eine Netzverbindung offen.
   */
  async function shutdown() {
    await Promise.allSettled([...connections.keys()].map((id) => disconnect(id)));
  }

  /**
   * Synchrones Gegenstueck zu `shutdown()` fuer das App-Ende: `will-quit`
   * wartet auf nichts, und ein `detached` gestarteter Kindprozess wuerde die
   * App sonst ueberleben. Hier wird deshalb sofort hart beendet.
   */
  function disposeSync() {
    for (const connection of connections.values()) {
      const transport = connection.transport;
      connection.transport = null;
      connection.tools = [];
      connection.state = MCP_CONNECTION_STATES.STOPPED;
      transport?.kill?.();
    }
  }

  return {
    setServers,
    listTools,
    callTool,
    connect,
    disconnect,
    pruneConnections,
    describeConnections,
    describeConnection: describeOne,
    shutdown,
    disposeSync,
  };
}

/** @typedef {ReturnType<typeof createMcpService>} McpService */

module.exports = { createMcpService };
