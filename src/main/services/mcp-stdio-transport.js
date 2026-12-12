'use strict';

/**
 * JSON-RPC 2.0 über stdin/stdout eines MCP-Kindprozesses (Issue #106).
 *
 * Diese Datei kennt das Protokoll *nicht* — sie kennt nur Nachrichten: Zeilen
 * rein, Zeilen raus, Antworten über die Request-`id` zuordnen. Was
 * `initialize` oder `tools/call` bedeuten, steht im mcp-service. Genau diese
 * Trennung ist die Wechselstelle: Ein SDK-gestützter Transport müsste nur
 * `start`, `request`, `notify` und `close` in derselben Form anbieten, der
 * Dienst darüber bliebe unverändert (Entscheidung zu #106). The Streamable
 * HTTP transport (#341) does exactly that; the interface is written down in
 * mcp-transport-errors.js.
 *
 * Das Framing ist zeilenbasiert, so schreibt es der stdio-Transport von MCP
 * vor: eine Nachricht je Zeile, keine eingebetteten Zeilenumbrüche. Unter
 * Windows kommen die Zeilen mit CRLF an, deshalb wird das „\r" abgeschnitten
 * statt in JSON.parse zu laufen.
 *
 * Kindprozess-Muster wie in python-runner-service.js: eigene Prozessgruppe,
 * Kill des ganzen Baums. Ein MCP-Server startet gern selbst noch Kinder
 * (`npx` → `node`), und die sollen beim App-Ende nicht weiterlaufen.
 */

const fs = require('fs');
const { resolveHomeDir } = require('./home-dir');
const path = require('path');
const { MCP_LIMITS, MCP_TIMEOUTS } = require('../../shared/contracts/mcp');
const { createOutputSink } = require('./child-output-sink');
const { createMessage } = require('../../shared/contracts/message');
const { mergeWindowsEnv, windowsLaunch } = require('./windows-command');
const { transportError, detailOf, serverErrorOf } = require('./mcp-transport-errors');
const { isRecord } = require('../../shared/runtime/is-record');

/** @typedef {import('./mcp-transport-errors').ExitReason} ExitReason */
/** @typedef {import('./mcp-transport-errors').McpTransport} McpTransport */
/** @typedef {import('./mcp-transport-errors').McpTransportExit} McpTransportExit */
/** @typedef {import('./mcp-transport-errors').McpRequestOptions} McpRequestOptions */
/** @typedef {import('./mcp-transport-errors').JsonRpcMessage} JsonRpcMessage */

/**
 * Why the process ended, for both channels.
 * @param {number|null} code
 * @param {string|null} signal
 * @returns {ExitReason}
 */
function exitReasonOf(code, signal) {
  return signal
    ? { text: `signal ${signal}`, message: createMessage('mcp.transport.reason.signal', { signal }) }
    : { text: `exit code ${code}`, message: createMessage('mcp.transport.reason.code', { code }) };
}

/** @param {string} file */
function isFile(file) {
  try { return fs.statSync(file).isFile(); } catch { return false; }
}

/** @param {string} dir */
async function isDirectory(dir) {
  try { return (await fs.promises.stat(dir)).isDirectory(); } catch { return false; }
}

/**
 * @param {Object} deps
 * @param {import('../../shared/contracts/mcp').McpServerConfig} deps.config
 * @param {typeof import('child_process').spawn} deps.spawn
 * @param {NodeJS.ProcessEnv} [deps.baseEnv] Umgebung samt aufgeräumtem PATH
 * @param {string} [deps.platform]
 * @param {string} [deps.homeDir] where an empty or relative working directory
 *   starts from (CR-B16-06)
 * @param {import('./mcp-transport-errors').McpOnRequest} [deps.onRequest]
 *   answers a request the server sends; `null` means "not supported" and is
 *   answered with "method not found" (CR-B16-02). What a method means is the
 *   service's business, not the transport's.
 * @param {import('./mcp-transport-errors').McpOnCancel} [deps.onCancel]
 *   told when a request is given up — aborted or timed out — so the service
 *   can tell the server (CR-B16-04)
 * @param {((launch: { command: string, args: string[] }) => Promise<{ command: string, args: string[], release: () => void } | null>) | null} [deps.prepareLaunch]
 *   wraps the command for the sandbox (#1272); null runs it as it is. Its
 *   `release` is called once the process is gone.
 * @returns {McpTransport}
 */
function createStdioTransport({
  config,
  spawn,
  baseEnv = process.env,
  platform = process.platform,
  homeDir = resolveHomeDir(),
  onRequest = () => null,
  onCancel = () => {},
  prepareLaunch = null,
}) {
  const stderr = createOutputSink(MCP_LIMITS.STDERR_MAX_BYTES);
  /** @type {Map<number, { resolve: (result: unknown) => void, reject: (error: Error) => void, timer: NodeJS.Timeout, cleanup: () => void }>} */
  const pending = new Map();
  /** @type {import('child_process').ChildProcessWithoutNullStreams|null} */
  let child = null;
  let nextId = 1;
  let buffer = '';
  // Warum der Prozess weg ist — unterscheidet „wir haben zugemacht" von
  // „er ist gestorben", was im Fehlertext einen Unterschied macht.
  let closing = false;
  let exited = false;
  /** @type {ExitReason|null} */
  let exitReason = null;
  /** @type {Set<(exit: McpTransportExit) => void>} */
  const exitListeners = new Set();
  /** @type {(() => void) | null} */
  let releaseLaunch = null;

  function release() {
    const done = releaseLaunch;
    releaseLaunch = null;
    try { done?.(); } catch { /* best effort */ }
  }

  function stderrText() {
    return stderr.text();
  }

  /**
   * Alle offenen Anfragen scheitern lassen — nie hängen bleiben.
   * @param {Error} error
   */
  function failPending(error) {
    const open = [...pending.values()];
    pending.clear();
    for (const entry of open) {
      entry.cleanup();
      entry.reject(error);
    }
  }

  function killTree() {
    if (!child || exited) return;
    try {
      if (platform === 'win32') {
        spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
      } else {
        // No pid means no process to signal; the fallback below ends it.
        if (child.pid === undefined) throw new Error('The process has no pid.');
        process.kill(-child.pid, 'SIGKILL');
      }
    } catch {
      try { child.kill('SIGKILL'); } catch { /* schon weg */ }
    }
  }

  /** @param {ExitReason} reason */
  function handleExit(reason) {
    if (exited) return;
    exited = true;
    exitReason = reason;
    release();
    const text = stderrText();
    failPending(closing
      ? transportError(
        'The MCP server was stopped while the request was running.',
        text,
        createMessage('mcp.transport.stoppedDuringRequest'),
      )
      : transportError(
        `The MCP server “${config.label}” exited unexpectedly (${reason.text}).`,
        text,
        createMessage('mcp.transport.exited', { label: config.label, reason: reason.message }),
      ));
    for (const listener of exitListeners) {
      try {
        listener({ reason: reason.text, reasonMessage: reason.message, stderr: text, expected: closing });
      } catch { /* egal */ }
    }
    exitListeners.clear();
  }

  /** @param {Record<string, unknown>} message */
  function send(message) {
    if (!child || exited) return;
    try {
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
    } catch { /* der Exit meldet sich ohnehin */ }
  }

  /**
   * A request from the server (CR-B16-02). It always gets an answer — MCP
   * expects one for `ping` at any time, and anything we do not support is
   * refused at once instead of leaving the server waiting.
   *
   * @param {JsonRpcMessage} message
   * @param {string} method
   */
  function answerServerRequest(message, method) {
    /** @type {{ result: unknown } | null} */
    let answer = null;
    try {
      answer = onRequest(method, message.params);
    } catch { /* counts as not supported */ }
    if (answer && Object.prototype.hasOwnProperty.call(answer, 'result')) {
      send({ id: message.id, result: answer.result });
    } else {
      send({ id: message.id, error: { code: -32601, message: `Method not found: ${method}` } });
    }
  }

  /**
   * Eine eingegangene Zeile zuordnen. Unbekanntes wird still verworfen.
   * @param {string} line
   */
  function handleMessage(line) {
    /** @type {JsonRpcMessage} */
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      // Ein Server, der Text auf stdout schreibt, ist kaputt — aber kein
      // Grund, die Verbindung zu kappen. Die Zeile landet nur nirgends.
      return;
    }
    if (!message || typeof message !== 'object') return;
    const hasId = message.id !== undefined && message.id !== null;
    // A message with a method comes from the server's side: a notification,
    // or a request with an id of its own counting. Its id says nothing about
    // ours, so it must never resolve one of our requests (CR-B16-02).
    if (typeof message.method === 'string') {
      if (hasId) answerServerRequest(message, message.method);
      return;
    }
    if (!hasId || typeof message.id !== 'number') return;
    const entry = pending.get(message.id);
    if (!entry) return;
    pending.delete(message.id);
    entry.cleanup();
    if (message.error) {
      entry.reject(serverErrorOf(isRecord(message.error) ? message.error : {}, stderrText()));
      return;
    }
    entry.resolve(message.result === undefined ? {} : message.result);
  }

  /** @param {unknown} chunk */
  function onStdout(chunk) {
    buffer += String(chunk);
    if (buffer.length > MCP_LIMITS.MAX_MESSAGE_BYTES) {
      // Kein Zeilenumbruch in Sicht: der Server hält sich nicht ans Framing.
      // Lieber abbrechen als unbegrenzt puffern.
      buffer = '';
      failPending(transportError(
        `The MCP server “${config.label}” sent an oversized answer without a line break.`,
        stderrText(),
        createMessage('mcp.transport.oversized', { label: config.label }),
      ));
      return;
    }
    let newline = buffer.indexOf('\n');
    while (newline >= 0) {
      const line = buffer.slice(0, newline).replace(/\r$/, '').trim();
      buffer = buffer.slice(newline + 1);
      if (line) handleMessage(line);
      newline = buffer.indexOf('\n');
    }
  }

  /** Startet den Prozess. Wirft mit Klartext, wenn das Kommando fehlt. */
  async function start() {
    if (child) return;
    // On Windows `Path` and `PATH` are one variable; the service's PATH from
    // the shell profile and one in the server's own env must replace it.
    const env = platform === 'win32' ? mergeWindowsEnv(baseEnv, config.env) : { ...baseEnv, ...config.env };
    // Empty means the home folder, and a relative path starts from there
    // (CR-B16-06) — the main process's own working directory is `/` when the
    // app is started from the Finder, and nothing a user could predict.
    const pathApi = platform === 'win32' ? path.win32 : path.posix;
    const cwd = pathApi.resolve(homeDir, config.cwd || '.');
    // Node reports a missing working directory as `spawn <command> ENOENT`,
    // which points at the command field. Say what is actually missing.
    if (!(await isDirectory(cwd))) {
      throw transportError(
        `The working directory “${cwd}” of the MCP server “${config.label}” does not exist.`,
        '',
        createMessage('mcp.transport.cwdMissing', { label: config.label, cwd }),
      );
    }
    // On Windows a bare `npx` has to be found over PATHEXT and a `.cmd` has to
    // go through cmd.exe (CR-B16-01).
    /** @type {{ command: string, args: string[], release: () => void } | null} */
    let sandboxed = null;
    if (prepareLaunch && platform !== 'win32') {
      try {
        sandboxed = await prepareLaunch({ command: config.command, args: config.args });
      } catch (e) {
        const detail = detailOf(e);
        throw transportError(
          `The MCP server “${config.label}” could not be started: ${detail.text}`,
          '',
          createMessage('mcp.transport.startFailed', { label: config.label, detail: detail.message }),
        );
      }
    }
    releaseLaunch = sandboxed ? sandboxed.release : null;
    const launch = platform === 'win32'
      ? windowsLaunch({ command: config.command, args: config.args, env, cwd, isFile })
      : sandboxed
        ? { command: sandboxed.command, args: sandboxed.args, options: {} }
        : { command: config.command, args: config.args, options: {} };
    try {
      child = spawn(launch.command, launch.args, {
        cwd,
        stdio: ['pipe', 'pipe', 'pipe'],
        env,
        // Eigene Prozessgruppe, damit killTree auch Enkel erwischt.
        detached: platform !== 'win32',
        // Snotra has no console; without this every server would get a
        // console window of its own on Windows (CR-B16-01, as in #442).
        windowsHide: true,
        ...launch.options,
      });
    } catch (e) {
      child = null;
      release();
      const detail = detailOf(e);
      throw transportError(
        `The MCP server “${config.label}” could not be started: ${detail.text}`,
        '',
        createMessage('mcp.transport.startFailed', { label: config.label, detail: detail.message }),
      );
    }

    child.stdout?.setEncoding('utf8');
    child.stdout?.on('data', onStdout);
    child.stderr?.on('data', (/** @type {Buffer|string} */ chunk) => stderr.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk))));
    // EPIPE, wenn der Server stirbt, während wir schreiben — das meldet
    // bereits der Exit, hier würde es nur den Prozess mitreißen.
    child.stdin?.on('error', () => {});
    child.on('error', (e) => handleExit(detailOf(e)));
    child.on('close', (code, signal) => handleExit(exitReasonOf(code, signal)));

    // Ein Kommando, das es nicht gibt, meldet sich erst im nächsten Tick als
    // 'error'. Einen Tick warten, damit `start` selbst schon scheitert und
    // nicht erst der Handshake in einen Timeout läuft.
    await new Promise((resolve) => setImmediate(resolve));
    if (exitReason) {
      throw transportError(
        `The MCP server “${config.label}” could not be started (${exitReason.text}).`,
        stderrText(),
        createMessage('mcp.transport.startFailedReason', { label: config.label, reason: exitReason.message }),
      );
    }
  }

  /**
   * A request we stopped waiting for; a late answer finds no entry and is dropped.
   * @param {number} id
   * @param {string} method
   * @param {string} reason
   */
  function giveUp(id, method, reason) {
    try { onCancel({ id, method, reason }); } catch { /* only a courtesy to the server */ }
  }

  /**
   * Eine Anfrage mit Antwort. Zeitlimit und AbortSignal beenden das Warten,
   * nicht den Server — ein abgebrochener `tools/call` lässt die Verbindung
   * stehen, damit der nächste Aufruf nicht neu starten muss.
   *
   * @param {string} method
   * @param {unknown} [params]
   * @param {McpRequestOptions} [options]
   * @returns {Promise<unknown>}
   */
  function request(method, params, { timeoutMs = MCP_TIMEOUTS.REQUEST_MS, signal } = {}) {
    if (!child || exited) {
      return Promise.reject(transportError(
        `The MCP server “${config.label}” is not connected.`,
        stderrText(),
        createMessage('mcp.transport.notConnected', { label: config.label }),
      ));
    }
    if (signal?.aborted) {
      return Promise.reject(transportError('Request cancelled.', '', createMessage('mcp.transport.cancelled')));
    }
    const id = nextId;
    nextId += 1;
    const target = child;
    return new Promise((resolve, reject) => {
      const onAbort = () => {
        const entry = pending.get(id);
        if (!entry) return;
        pending.delete(id);
        entry.cleanup();
        giveUp(id, method, 'The client cancelled the request.');
        reject(transportError('Request cancelled.', '', createMessage('mcp.transport.cancelled')));
      };
      const timer = setTimeout(() => {
        const entry = pending.get(id);
        if (!entry) return;
        pending.delete(id);
        entry.cleanup();
        const seconds = Math.round(timeoutMs / 1000);
        giveUp(id, method, `No answer within ${timeoutMs} ms.`);
        reject(transportError(
          `The MCP server “${config.label}” did not answer “${method}” within ${seconds} s.`,
          stderrText(),
          createMessage('mcp.transport.timeout', { label: config.label, method, seconds }),
        ));
      }, timeoutMs);
      const cleanup = () => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
      };
      pending.set(id, { resolve, reject, timer, cleanup });
      signal?.addEventListener('abort', onAbort, { once: true });
      try {
        target.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
      } catch (e) {
        pending.delete(id);
        cleanup();
        const detail = detailOf(e);
        reject(transportError(
          `The request to “${config.label}” could not be written: ${detail.text}`,
          stderrText(),
          createMessage('mcp.transport.writeFailed', { label: config.label, detail: detail.message }),
        ));
      }
    });
  }

  /**
   * Benachrichtigung ohne Antwort (`notifications/initialized`).
   * @param {string} method
   * @param {unknown} [params]
   */
  function notify(method, params) {
    send({ method, params });
  }

  /**
   * Erst freundlich (stdin schließen), dann hart. Ohne die harte Stufe bliebe
   * ein Server, der auf EOF nicht reagiert, als Waise zurück.
   */
  function close() {
    closing = true;
    if (!child || exited) {
      failPending(transportError(
        `The MCP server “${config.label}” is not connected.`,
        stderrText(),
        createMessage('mcp.transport.notConnected', { label: config.label }),
      ));
      return Promise.resolve();
    }
    const target = child;
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        resolve(undefined);
      };
      const timer = setTimeout(() => {
        killTree();
        // Auch wenn der Kill nichts mehr bewirkt: nicht ewig hier stehen.
        setTimeout(done, 200).unref?.();
      }, MCP_TIMEOUTS.SHUTDOWN_MS);
      exitListeners.add(done);
      try { target.stdin?.end(); } catch { /* schon zu */ }
    });
  }

  /**
   * Sofort und synchron beenden — fuer das App-Ende (`will-quit`). Der
   * freundliche Weg ueber `close()` ist asynchron und kaeme dort zu spaet:
   * die Kindprozesse laufen in einer eigenen Prozessgruppe (`detached`) und
   * wuerden den Elternprozess sonst als Waisen ueberleben.
   */
  function kill() {
    closing = true;
    killTree();
  }

  return {
    start,
    request,
    notify,
    close,
    kill,
    stderrText,
    isAlive: () => Boolean(child) && !exited,
    onExit: (listener) => { exitListeners.add(listener); },
  };
}

module.exports = { createStdioTransport };
