'use strict';

/**
 * The MCP endpoint the Claude Code provider hands to the CLI (#428): a small
 * Streamable-HTTP server on 127.0.0.1 that lists Snotra's tools and takes the
 * CLI's tool calls. A call is not executed here — it is handed to the session,
 * which returns it to Snotra's chat engine as an ordinary tool call, so the
 * permission modes, approvals and the sandbox decide as for every provider.
 *
 * One server for the app's lifetime, started on first use; every CLI process
 * gets its own bearer token, and a request without a known token is refused.
 */

const http = require('node:http');
const crypto = require('node:crypto');
const { MCP_PROTOCOL_VERSION } = require('../../shared/contracts/mcp');
const { isRecord } = require('../../shared/runtime/is-record');

const MAX_BODY_BYTES = 4 * 1024 * 1024;

/**
 * @typedef {Object} EndpointCall
 * @property {string} toolUseId   the CLI's tool_use id, or '' when it sent none
 * @property {string} name        the tool name as the CLI knows it (no prefix)
 * @property {Record<string, unknown>} args
 * @property {AbortSignal} signal fires when the CLI gives up on the call
 *
 * @typedef {Object} EndpointHandler
 * @property {() => Array<{ name: string, description: string, inputSchema: object }>} listTools
 * @property {(call: EndpointCall) => Promise<{ text: string, isError?: boolean,
 *   images?: Array<{ mediaType: string, dataBase64: string }> }>} callTool
 */

/**
 * @param {unknown} id
 * @param {unknown} result
 */
function rpcResult(id, result) {
  return { jsonrpc: '2.0', id, result };
}

/**
 * @param {unknown} id
 * @param {number} code
 * @param {string} message
 */
function rpcError(id, code, message) {
  return { jsonrpc: '2.0', id: id ?? null, error: { code, message } };
}


function createClaudeCodeMcpEndpoint() {
  /** @type {http.Server|null} */
  let server = null;
  /** @type {Promise<number>|null} */
  let listening = null;
  /** @type {Map<string, EndpointHandler>} */
  const handlers = new Map();

  /**
   * @param {EndpointHandler} handler
   * @param {Record<string, unknown>} message
   * @param {AbortSignal} signal
   */
  async function dispatch(handler, message, signal) {
    const { id, method } = message;
    const params = isRecord(message.params) ? message.params : {};
    const isNotification = id === undefined;
    switch (method) {
      case 'initialize': {
        const asked = typeof params.protocolVersion === 'string' ? params.protocolVersion : '';
        return rpcResult(id, {
          protocolVersion: asked || MCP_PROTOCOL_VERSION,
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: 'snotra', version: '1' },
        });
      }
      case 'ping':
        return rpcResult(id, {});
      case 'tools/list':
        return rpcResult(id, { tools: handler.listTools() });
      case 'tools/call': {
        const meta = isRecord(params._meta) ? params._meta : {};
        const toolUseId = typeof meta['claudecode/toolUseId'] === 'string' ? meta['claudecode/toolUseId'] : '';
        const out = await handler.callTool({
          toolUseId,
          name: typeof params.name === 'string' ? params.name : '',
          args: isRecord(params.arguments) ? /** @type {Record<string, unknown>} */ (params.arguments) : {},
          signal,
        });
        // An image view_image read (#1478) goes back as MCP image content.
        const images = Array.isArray(out.images) ? out.images : [];
        return rpcResult(id, {
          content: [
            { type: 'text', text: out.text },
            ...images.map((image) => ({ type: 'image', data: image.dataBase64, mimeType: image.mediaType })),
          ],
          isError: out.isError === true,
        });
      }
      default:
        // Notifications (initialized, cancelled …) need no answer.
        if (isNotification) return null;
        return rpcError(id, -32601, `Method not found: ${String(method)}`);
    }
  }

  /**
   * @param {http.IncomingMessage} req
   * @param {http.ServerResponse} res
   */
  async function onRequest(req, res) {
    const auth = String(req.headers.authorization || '');
    const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
    const handler = token ? handlers.get(token) : undefined;
    if (!handler) {
      res.writeHead(401).end();
      return;
    }
    if (req.method !== 'POST') {
      // No server-to-client stream: the tool list does not change while a
      // process runs, so there is nothing to push.
      res.writeHead(405, { Allow: 'POST' }).end();
      return;
    }
    const controller = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) controller.abort();
    });
    let size = 0;
    /** @type {Buffer[]} */
    const chunks = [];
    for await (const chunk of req) {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        res.writeHead(413).end();
        return;
      }
      chunks.push(chunk);
    }
    /** @type {unknown} */
    let body;
    try {
      body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
      // A body that is no JSON gets the JSON-RPC parse error, as the protocol says.
      res.writeHead(400, { 'Content-Type': 'application/json' }).end(JSON.stringify(rpcError(null, -32700, 'Parse error')));
      return;
    }
    const batch = Array.isArray(body) ? body : [body];
    /** @type {unknown[]} */
    const answers = [];
    for (const message of batch) {
      if (!isRecord(message)) {
        answers.push(rpcError(null, -32600, 'Invalid request'));
        continue;
      }
      try {
        const answer = await dispatch(handler, message, controller.signal);
        if (answer) answers.push(answer);
      } catch (err) {
        answers.push(rpcError(message.id, -32603, err instanceof Error ? err.message : String(err)));
      }
    }
    if (res.writableEnded || controller.signal.aborted) return;
    if (answers.length === 0) {
      res.writeHead(202).end();
      return;
    }
    const payload = Array.isArray(body) ? answers : answers[0];
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(payload));
  }

  /** @returns {Promise<number>} the port */
  function ensureListening() {
    if (listening) return listening;
    listening = new Promise((resolve, reject) => {
      const created = http.createServer((req, res) => {
        onRequest(req, res).catch((err) => {
          // The request failed after its answer started; nothing left to tell the CLI.
          if (!res.headersSent) res.writeHead(500).end();
          console.error('Claude Code MCP endpoint:', err);
        });
      });
      created.on('error', (err) => {
        listening = null;
        reject(err);
      });
      created.listen(0, '127.0.0.1', () => {
        server = created;
        const address = created.address();
        resolve(typeof address === 'object' && address ? address.port : 0);
      });
    });
    return listening;
  }

  /**
   * Registers one CLI process. The URL and token go into its MCP config.
   *
   * @param {EndpointHandler} handler
   * @returns {Promise<{ url: string, token: string, unregister: () => void }>}
   */
  async function register(handler) {
    const port = await ensureListening();
    const token = crypto.randomBytes(32).toString('hex');
    handlers.set(token, handler);
    return {
      url: `http://127.0.0.1:${port}/mcp`,
      token,
      unregister: () => { handlers.delete(token); },
    };
  }

  function close() {
    handlers.clear();
    server?.close();
    server?.closeAllConnections?.();
    server = null;
    listening = null;
  }

  return { register, close };
}

module.exports = { createClaudeCodeMcpEndpoint };
