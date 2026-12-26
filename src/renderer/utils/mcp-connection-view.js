import contracts from '../generated/contracts.js';
import { t, tPlural, tMessage } from '../i18n.js';
import { formatTokensShort } from './token-format.js';

const { MCP_CONNECTION_STATES, MCP_TRANSPORTS } = contracts;

/**
 * The connection state of one MCP server, in words and in a shape. Settings ›
 * MCP and Settings › Security (#462) say the same thing about a server, so
 * both draw it from here.
 *
 * The shape carries the meaning, not the colour (no green status colours):
 * a filled dot is connected, a ring is off or not yet connected, an
 * exclamation mark is an error.
 */
export function describeConnection(server, connection) {
  if (!server?.enabled) return { kind: 'off', text: t('settings.mcp.state.off') };
  const state = connection?.state;
  if (state === MCP_CONNECTION_STATES.READY) {
    // What its tools take of every request, once the registry has them (#1219).
    const tokens = Number.isFinite(connection.contextTokens) && connection.contextTokens > 0
      ? connection.contextTokens
      : 0;
    return {
      kind: 'on',
      text: tokens > 0
        ? tPlural('settings.mcp.state.connectedTokens', connection.toolCount ?? 0, { tokens: formatTokensShort(tokens) })
        : tPlural('settings.mcp.state.connected', connection.toolCount ?? 0),
    };
  }
  // A remote server is connected to, not started (#341).
  const remote = server.transport === MCP_TRANSPORTS.HTTP;
  if (state === MCP_CONNECTION_STATES.FAILED) {
    return {
      kind: 'error',
      text: t(remote ? 'settings.mcp.state.connectFailed' : 'settings.mcp.state.startFailed'),
      detail: tMessage(connection.error),
      stderr: connection.stderr,
    };
  }
  if (state === MCP_CONNECTION_STATES.STARTING) {
    return { kind: 'off', text: t(remote ? 'settings.mcp.state.connecting' : 'settings.mcp.state.starting'), pending: true };
  }
  // IDLE means: switched on, but never needed yet. Connecting lazily is
  // intended (#106) — it must not look like an error.
  return { kind: 'off', text: t('settings.mcp.state.notConnected') };
}

/**
 * That a local server runs outside the sandbox (#1272), in words and with the
 * struck-through shield — never by colour alone.
 *
 * @param {{ reason: string }} isolation
 */
export function notIsolatedPill({ reason }) {
  const wrap = document.createElement('span');
  wrap.className = 'mcp-row__isolation';
  const pill = document.createElement('span');
  pill.className = 'mcp-isolation mcp-isolation--off';
  pill.innerHTML = '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true" focusable="false"><path d="M8 1.6 3.2 3.4v3.9c0 3 2 5.5 4.8 6.7 2.8-1.2 4.8-3.7 4.8-6.7V3.4z"/><path d="M1.8 1.8 14.2 14.2"/></svg>';
  pill.title = t('settings.mcp.isolation.notIsolatedTitle');
  const words = document.createElement('span');
  words.textContent = `${t('settings.mcp.isolation.notIsolated')} · ${t(`settings.mcp.isolation.reason.${reason || 'unavailable'}`)}`;
  pill.append(words);
  wrap.append(pill);
  return wrap;
}

/** The status as an inline element: the shape, then the words. */
export function connectionStatusElement(status) {
  const wrap = document.createElement('span');
  wrap.className = 'mcp-status';
  const mark = document.createElement('span');
  mark.setAttribute('aria-hidden', 'true');
  if (status.kind === 'error') {
    mark.className = 'mcp-status__badge';
    mark.textContent = '!';
  } else {
    mark.className = `mcp-status__dot mcp-status__dot--${status.kind}`;
  }
  const text = document.createElement('span');
  text.textContent = status.text;
  wrap.append(mark, text);
  return wrap;
}
