import contracts from '../generated/contracts.js';

const { MCP_TRANSPORTS, normalizeMcpSandbox } = contracts;

/** A stored value stays as it is: a secret as `keep`, since this side never knows it. */
function keepAll(entries) {
  const out = {};
  for (const entry of entries || []) {
    out[entry.key] = entry.secret ? { secret: true, keep: true } : { secret: false, value: entry.value ?? '' };
  }
  return out;
}

/**
 * A server from the catalogue as a save payload — with its transport (B16
 * review on #341) and every env and header value kept, so that switching it
 * on or off changes nothing else. Shared by *Settings › Setup* and the
 * workspace page's *Make available everywhere* (#1583).
 *
 * @param {any} server  as `getMcpCatalog` lists it
 * @param {object} [patch]  e.g. `{ enabled: true }`
 */
export function mcpServerPayload(server, patch = {}) {
  const endpoint = server?.transport === MCP_TRANSPORTS.HTTP
    ? { transport: MCP_TRANSPORTS.HTTP, url: server.url, headers: keepAll(server.headers) }
    : {
      transport: MCP_TRANSPORTS.STDIO, command: server.command, args: server.args, cwd: server.cwd, env: keepAll(server.env),
      // Sent as stored, so a switch or a rename never narrows it (#1272).
      sandbox: normalizeMcpSandbox(server.sandbox),
    };
  return {
    id: server.id,
    label: server.label,
    ...endpoint,
    enabled: server.enabled,
    // One switch per tool since #449, on the Security page; the server keeps
    // no deselection of its own (mcp-disabled-tools-migration.js).
    disabledTools: [],
    knownTools: server.knownTools,
    ...patch,
  };
}
