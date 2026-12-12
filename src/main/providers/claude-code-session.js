'use strict';

/**
 * One running `claude -p` process and the chat it serves (#428).
 *
 * The CLI runs its own agent loop; Snotra's chat engine runs rounds. The
 * session joins the two: when the CLI calls one of Snotra's tools over MCP,
 * the call is held open and the current round ends with that call as an
 * ordinary `tool_calls` entry. The engine executes it — permission modes,
 * approvals and the sandbox included — and opens the next round with the
 * result, which the session hands back to the waiting CLI. From the engine's
 * side Claude Code looks like any other provider.
 *
 * @typedef {import('../ports/provider-runtime-port').StreamCallbacks} StreamCallbacks
 * @typedef {import('../../shared/contracts/usage').Usage} Usage
 *
 * @typedef {Object} PendingCall
 * @property {string} id
 * @property {string} alias      the name the CLI used
 * @property {string} name       Snotra's tool name
 * @property {Record<string, unknown>} args
 * @property {boolean} returned  handed to the engine already
 * @property {(out: { text: string, isError?: boolean, images?: import('../../shared/contracts/attachments').ImageAttachment[] }) => void} respond
 *
 * @typedef {{ kind: 'tools', calls: PendingCall[] }
 *   | { kind: 'result', event: Record<string, any> }
 *   | { kind: 'exit', detail: string }
 *   | { kind: 'cancelled' }} RoundStop
 */

const crypto = require('node:crypto');
const { mergeUsage } = require('../../shared/contracts/usage');

// A call that the CLI sends together with others arrives within moments; the
// round waits this long so they end up in one round.
const CALL_SETTLE_MS = 40;
const STDERR_LIMIT = 8 * 1024;

/**
 * @param {object} input
 * @param {import('node:child_process').ChildProcess} input.child
 * @param {(child: import('node:child_process').ChildProcess) => void} input.killTree
 * @param {() => void} [input.onGone]  the process ended, for whatever reason
 */
function createClaudeCodeSession({ child, killTree, onGone }) {
  /** @type {Map<string, PendingCall>} */
  const calls = new Map();
  /** @type {Map<string, string>} */
  let toSnotra = new Map();
  /** @type {Array<{ name: string, description: string, inputSchema: object }>} */
  let toolList = [];

  let alive = true;
  let stderr = '';
  /** @type {Record<string, any>|null} */
  let rateLimit = null;

  // The part of the CLI's output that belongs to the current round.
  let text = '';
  /** @type {Usage|null} */
  let usage = null;
  /** @type {Record<string, any>|null} */
  let messageUsage = null;
  /** @type {RoundStop|null} */
  let stop = null;
  /** @type {StreamCallbacks|null} */
  let callbacks = null;
  let markedGenerating = false;
  /** @type {((stop: RoundStop) => void)|null} */
  let wake = null;
  /** @type {ReturnType<typeof setTimeout>|null} */
  let settleTimer = null;

  /** @param {RoundStop} next */
  function setStop(next) {
    if (stop && stop.kind !== 'tools') return;
    stop = next;
    if (wake) {
      const resolve = wake;
      wake = null;
      resolve(next);
    }
  }

  function scheduleToolStop() {
    if (settleTimer) return;
    settleTimer = setTimeout(() => {
      settleTimer = null;
      const open = [...calls.values()].filter((c) => !c.returned);
      if (open.length > 0) setStop({ kind: 'tools', calls: open });
    }, CALL_SETTLE_MS);
  }

  function flushMessageUsage() {
    if (messageUsage) usage = mergeUsage(usage, messageUsage);
    messageUsage = null;
  }

  /** @param {string} delta */
  function emitText(delta) {
    if (!delta) return;
    text += delta;
    if (!callbacks) return;
    if (!markedGenerating) {
      markedGenerating = true;
      callbacks.onMarkGenerating();
    }
    callbacks.onTextDelta(delta);
  }

  /** @param {Record<string, any>} event */
  function onStreamEvent(event) {
    switch (event?.type) {
      case 'message_start':
        flushMessageUsage();
        messageUsage = { ...(event.message?.usage || {}) };
        break;
      case 'message_delta':
        // The final counts of the message; they replace the opening ones.
        if (event.usage) messageUsage = { ...(messageUsage || {}), ...event.usage };
        break;
      case 'message_stop':
        flushMessageUsage();
        break;
      case 'content_block_delta':
        if (event.delta?.type === 'text_delta') emitText(String(event.delta.text || ''));
        else if (event.delta?.type === 'thinking_delta' && event.delta.thinking) callbacks?.onReasoningDelta?.(String(event.delta.thinking));
        break;
      default:
        break;
    }
  }

  /** @param {Record<string, any>} event */
  function onEvent(event) {
    switch (event?.type) {
      case 'stream_event':
        onStreamEvent(event.event || {});
        break;
      case 'rate_limit_event':
        rateLimit = event.rate_limit_info || null;
        break;
      case 'result':
        flushMessageUsage();
        setStop({ kind: 'result', event });
        break;
      default:
        break;
    }
  }

  let lineBuffer = '';
  child.stdout?.setEncoding('utf8');
  child.stdout?.on('data', (chunk) => {
    lineBuffer += chunk;
    let index;
    while ((index = lineBuffer.indexOf('\n')) >= 0) {
      const line = lineBuffer.slice(0, index).trim();
      lineBuffer = lineBuffer.slice(index + 1);
      if (!line) continue;
      try {
        onEvent(JSON.parse(line));
      } catch {
        // A line that is no JSON is the CLI talking to a terminal; keep it as detail.
        stderr = `${stderr}${line}\n`.slice(-STDERR_LIMIT);
      }
    }
  });
  child.stderr?.setEncoding('utf8');
  child.stderr?.on('data', (chunk) => {
    stderr = `${stderr}${chunk}`.slice(-STDERR_LIMIT);
  });
  // A write to a process that just ended must not take the app down.
  child.stdin?.on('error', () => {});

  /** @param {string} detail */
  function gone(detail) {
    if (!alive) return;
    alive = false;
    for (const call of calls.values()) call.respond({ text: 'The chat ended before the tool ran.', isError: true });
    calls.clear();
    setStop({ kind: 'exit', detail });
    onGone?.();
  }
  child.on('error', (err) => gone(err.message));
  child.on('close', (code, signal) => gone(stderr.trim() || `exit code ${code ?? signal}`));

  /** @type {import('./claude-code-mcp-endpoint').EndpointHandler} */
  const endpointHandler = {
    listTools: () => toolList,
    callTool({ toolUseId, name, args, signal }) {
      return new Promise((resolve) => {
        const id = toolUseId || `call_${crypto.randomBytes(8).toString('hex')}`;
        const snotraName = toSnotra.get(name);
        if (!alive || !snotraName) {
          resolve({ text: `Unknown tool: ${name}`, isError: true });
          return;
        }
        /** @type {PendingCall} */
        const call = {
          id,
          alias: name,
          name: snotraName,
          args,
          returned: false,
          respond: (out) => {
            calls.delete(id);
            resolve(out);
          },
        };
        calls.set(id, call);
        // The CLI gave up on the call (its own timeout, or it stopped).
        signal.addEventListener('abort', () => calls.delete(id), { once: true });
        scheduleToolStop();
      });
    },
  };

  /**
   * The tools the CLI may call, by the names it sees.
   *
   * @param {{ list: Array<{ name: string, description: string, inputSchema: object }>, toSnotra: Map<string, string> }} catalog
   */
  function setTools(catalog) {
    toolList = catalog.list;
    toSnotra = catalog.toSnotra;
  }

  /** @param {Array<Record<string, unknown>>} content */
  function sendUser(content) {
    const line = JSON.stringify({ type: 'user', message: { role: 'user', content } });
    child.stdin?.write(`${line}\n`);
  }

  /** The ids of calls the engine has and still owes an answer for. */
  function awaitedCallIds() {
    return [...calls.values()].filter((c) => c.returned).map((c) => c.id);
  }

  /**
   * Hands the engine's tool results back to the waiting CLI.
   *
   * @param {Map<string, string>} results
   * @param {Map<string, import('../../shared/contracts/attachments').ImageAttachment[]>} [images]
   *   what `view_image` read, by call id (#1478)
   */
  function answerCalls(results, images = new Map()) {
    for (const call of [...calls.values()]) {
      if (!call.returned) continue;
      const out = results.get(call.id);
      const own = images.get(call.id);
      call.respond(out === undefined
        ? { text: 'No result.', isError: true }
        : { text: out, ...(own && own.length > 0 ? { images: own } : {}) });
    }
  }

  /**
   * Streams until the CLI calls a tool, finishes its turn or ends.
   *
   * @param {{ callbacks: StreamCallbacks, abortSignal?: AbortSignal }} input
   * @returns {Promise<{ stop: RoundStop, text: string, usage: Usage|null }>}
   */
  async function round({ callbacks: roundCallbacks, abortSignal }) {
    callbacks = roundCallbacks;
    markedGenerating = false;
    // Text that arrived between two rounds belongs to this one.
    if (text) {
      markedGenerating = true;
      roundCallbacks.onMarkGenerating();
      roundCallbacks.onTextDelta(text);
    }
    /** @type {RoundStop} */
    const reached = stop || await new Promise((resolve) => {
      wake = resolve;
      if (abortSignal) {
        if (abortSignal.aborted) resolve({ kind: 'cancelled' });
        else abortSignal.addEventListener('abort', () => resolve({ kind: 'cancelled' }), { once: true });
      }
    });
    wake = null;
    const out = { stop: reached, text, usage };
    if (reached.kind === 'tools') for (const call of reached.calls) call.returned = true;
    // The next round starts empty.
    text = '';
    usage = null;
    stop = null;
    callbacks = null;
    return out;
  }

  function dispose() {
    if (settleTimer) clearTimeout(settleTimer);
    if (alive) killTree(child);
    gone('stopped');
  }

  return {
    endpointHandler,
    setTools,
    sendUser,
    round,
    answerCalls,
    awaitedCallIds,
    dispose,
    isAlive: () => alive,
    rateLimit: () => rateLimit,
    stderr: () => stderr,
  };
}

module.exports = { createClaudeCodeSession };
