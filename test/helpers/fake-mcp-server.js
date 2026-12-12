'use strict';

/**
 * Ein echter MCP-Server für die Tests zu Issue #106 — bewusst ein eigener
 * Prozess und keine Attrappe: Framing über Zeilen, Teil-Chunks, CRLF, ein
 * sterbender Server und ein Prozess, der auf EOF nicht reagiert, lassen sich
 * mit einem gefälschten Stream nicht ehrlich prüfen.
 *
 * Das Verhalten steuert argv[2]:
 *   ok             — normaler Server mit zwei Tools
 *   split          — schreibt Antworten in Häppchen, teils mit CRLF
 *   noisy          — schreibt zusätzlich Nicht-JSON auf stdout
 *   paginate       — tools/list über zwei Seiten mit nextCursor
 *   no-tools       — meldet keine tools-Capability
 *   flood          — schickt auf tools/list eine riesige Zeile ohne Zeilenende
 *   slow-init      — antwortet auf initialize nie
 *   leak-init      — refuses initialize with its token in the error text (#338)
 *   slow-call      — antwortet auf tools/call nie
 *   crash-on-call  — stirbt beim ersten tools/call
 *   error-on-call  — antwortet mit einem JSON-RPC-Fehler
 *   tool-error     — antwortet mit isError: true (fachlicher Fehler)
 *   die-on-start   — schreibt auf stderr und beendet sich sofort
 *   leak-env       — schreibt seinen Token auf stderr und beendet sich (Leck-Test)
 *   ignore-eof     — reagiert nicht auf das Schließen von stdin
 *   whoami         — tools/call answers with its working directory and its
 *                    arguments after the mode (CR-B16-01, CR-B16-06)
 *   server-request — before answering tools/call it pings the client under
 *                    the call's own id and asks for sampling; the answer says
 *                    what came back (CR-B16-02)
 *   cancel-aware   — tools/call "slow" never answers; tools/call "cancelled"
 *                    lists the notifications/cancelled received (CR-B16-04)
 *   probe          — tools/call "write" writes `arguments.path`, "read" reads
 *                    it, "fetch" fetches `arguments.url`; each answers what
 *                    happened, never fails (the sandbox, #1272)
 */

const mode = process.argv[2] || 'ok';

if (mode === 'leak-env') {
  // Ein schlecht gebauter Server, der beim Scheitern seine Umgebung ausgibt.
  // Genau der Fall, gegen den die Maskierung in #108 schuetzt.
  process.stderr.write(`fake-mcp: Start fehlgeschlagen, GITHUB_TOKEN=${process.env.GITHUB_TOKEN}\n`);
  process.exit(4);
}

if (mode === 'die-on-start') {
  process.stderr.write('fake-mcp: Konfiguration unvollständig, breche ab.\n');
  process.exit(3);
}

// `echo` traegt bewusst ein Pydantic-Schema, wie es die Mehrzahl der Server
// liefert: `title` an jeder Eigenschaft und am Wurzelschema, dazu eine
// Eigenschaft, die selbst `title` heisst. Genau daran entscheidet sich, ob
// das Entschlacken in #185 schemabewusst ist oder ein Tool bricht.
const TOOLS = [
  {
    name: 'echo',
    description: 'Gibt den Text zurück.',
    inputSchema: {
      type: 'object',
      title: 'echoArguments',
      properties: {
        text: { type: 'string', title: 'Text' },
        title: { type: 'string', title: 'Title', description: 'Überschrift über der Ausgabe.' },
      },
      required: ['text'],
    },
  },
  { name: 'add', description: 'Addiert zwei Zahlen.', inputSchema: { type: 'object', properties: { a: { type: 'number' }, b: { type: 'number' } } } },
];

function write(text) {
  if (mode === 'split') {
    // In Häppchen und mit CRLF — genau das, was unter Windows ankommt.
    const payload = text.replace(/\n$/, '\r\n');
    const cut = Math.floor(payload.length / 2);
    process.stdout.write(payload.slice(0, cut));
    setTimeout(() => process.stdout.write(payload.slice(cut)), 5);
    return;
  }
  process.stdout.write(text);
}

function send(message) {
  write(`${JSON.stringify(message)}\n`);
}

function reply(id, result) {
  send({ jsonrpc: '2.0', id, result });
}

// server-request: the call waiting for the client's answers, and the answers.
let waitingCall = null;
const answers = {};
// cancel-aware: every notifications/cancelled that arrived.
const cancellations = [];

function finishWaitingCall() {
  if (waitingCall === null || !('ping' in answers) || !('sampling' in answers)) return;
  const ping = answers.ping;
  const sampling = answers.sampling;
  const text = `ping:${JSON.stringify(ping)} sampling:${sampling}`;
  reply(waitingCall, { content: [{ type: 'text', text }], isError: false });
  waitingCall = null;
}

function handle(message) {
  const { id, method, params } = message;

  // An answer from the client to one of our own requests (server-request).
  if (method === undefined) {
    if (id === waitingCall) answers.ping = message.error ? `error ${message.error.code}` : message.result;
    if (id === 'srv-sampling') answers.sampling = message.error ? message.error.code : 'answered';
    finishWaitingCall();
    return;
  }

  if (method === 'notifications/cancelled') {
    cancellations.push(params);
    return;
  }

  if (method === 'initialize') {
    if (mode === 'slow-init') return; // nie antworten
    if (mode === 'leak-init') {
      send({ jsonrpc: '2.0', id, error: { code: -32000, message: `bad credentials: GITHUB_TOKEN=${process.env.GITHUB_TOKEN}` } });
      return;
    }
    if (mode === 'noisy') process.stdout.write('fake-mcp bereit\n');
    reply(id, {
      protocolVersion: '2025-06-18',
      capabilities: mode === 'no-tools' ? {} : { tools: { listChanged: false } },
      serverInfo: { name: 'fake-mcp', version: '1.2.3' },
    });
    return;
  }

  if (method === 'tools/list') {
    if (mode === 'flood') {
      // Ueber MCP_LIMITS.MAX_MESSAGE_BYTES (8 MiB), und bewusst ohne „\n".
      process.stdout.write('x'.repeat(9 * 1024 * 1024));
      return;
    }
    if (mode === 'paginate') {
      if (!params || !params.cursor) {
        reply(id, { tools: [TOOLS[0]], nextCursor: 'seite-2' });
      } else {
        reply(id, { tools: [TOOLS[1]] });
      }
      return;
    }
    reply(id, { tools: TOOLS });
    return;
  }

  if (method === 'tools/call') {
    if (mode === 'slow-call') return; // nie antworten
    if (mode === 'whoami') {
      const text = JSON.stringify({ cwd: process.cwd(), argv: process.argv.slice(3) });
      reply(id, { content: [{ type: 'text', text }], isError: false });
      return;
    }
    if (mode === 'server-request') {
      // Our own request counter starts where the client's is — the ping
      // deliberately carries the id of the call it interrupts.
      waitingCall = id;
      send({ jsonrpc: '2.0', id, method: 'ping' });
      send({ jsonrpc: '2.0', id: 'srv-sampling', method: 'sampling/createMessage', params: {} });
      return;
    }
    if (mode === 'cancel-aware') {
      if (params && params.name === 'slow') return; // never answers
      reply(id, { content: [{ type: 'text', text: JSON.stringify(cancellations) }], isError: false });
      return;
    }
    if (mode === 'probe') {
      const args = (params && params.arguments) || {};
      const fs = require('fs');
      const done = (text) => reply(id, { content: [{ type: 'text', text }], isError: false });
      try {
        if (params.name === 'write') { fs.writeFileSync(String(args.path), 'probe'); done('ok'); return; }
        if (params.name === 'read') { done(`ok:${fs.readFileSync(String(args.path), 'utf8')}`); return; }
        if (params.name === 'env') { done(String(process.env[String(args.name)] ?? '')); return; }
        if (params.name === 'fetch') {
          fetch(String(args.url), { signal: AbortSignal.timeout(20_000) })
            .then((r) => done(`status:${r.status}`), (e) => done(`failed:${e?.cause?.code || e?.message}`));
          return;
        }
      } catch (e) {
        done(`failed:${e.code || e.message}`);
        return;
      }
    }
    if (mode === 'crash-on-call') {
      process.exit(9);
      return;
    }
    if (mode === 'error-on-call') {
      send({ jsonrpc: '2.0', id, error: { code: -32602, message: 'Unbekanntes Tool.' } });
      return;
    }
    if (mode === 'tool-error') {
      reply(id, { content: [{ type: 'text', text: 'Datei nicht gefunden.' }], isError: true });
      return;
    }
    const args = (params && params.arguments) || {};
    if (params && params.name === 'add') {
      reply(id, { content: [{ type: 'text', text: String(Number(args.a) + Number(args.b)) }], isError: false });
      return;
    }
    reply(id, { content: [{ type: 'text', text: String(args.text ?? '') }], isError: false });
    return;
  }

  // Unbekannte Methode: JSON-RPC verlangt eine Antwort, wenn eine id da ist.
  if (id !== undefined && id !== null) {
    send({ jsonrpc: '2.0', id, error: { code: -32601, message: `Unbekannte Methode ${method}.` } });
  }
}

let buffer = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  buffer += chunk;
  let newline = buffer.indexOf('\n');
  while (newline >= 0) {
    const line = buffer.slice(0, newline).replace(/\r$/, '').trim();
    buffer = buffer.slice(newline + 1);
    if (line) {
      try {
        handle(JSON.parse(line));
      } catch {
        process.stderr.write(`fake-mcp: unlesbare Zeile: ${line}\n`);
      }
    }
    newline = buffer.indexOf('\n');
  }
});

// Ohne stdin endet der Prozess von selbst — das ist der freundliche Weg des
// Schließens. Ein Server, der ihn ignoriert, muss hart beendet werden.
if (mode === 'ignore-eof') {
  setInterval(() => {}, 1000);
}
