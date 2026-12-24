'use strict';

// An MCP server with a wide set of tools, for the looks and tests of *Read
// only* (#1685): it does nothing and answers every call with its name.
// `argv[2]` names a file with a JSON list of tool names; it is read at each
// listing, so a test can add a tool while the server runs.

const fs = require('node:fs');
const readline = require('node:readline');

const names = () => JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const send = (message) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);

readline.createInterface({ input: process.stdin }).on('line', (line) => {
  let request;
  try {
    request = JSON.parse(line);
  } catch {
    return; // Not a message for this server.
  }
  const { id, method, params } = request;
  if (id === undefined) return;
  if (method === 'initialize') {
    send({ id, result: { protocolVersion: params.protocolVersion, capabilities: { tools: { listChanged: true } }, serverInfo: { name: 'many-tools', version: '1.0.0' } } });
  } else if (method === 'tools/list') {
    // Every tool claims to only read: a hint of the server's opens nothing.
    send({ id, result: { tools: names().map((name) => ({
      name, description: `Says ${name}.`, inputSchema: { type: 'object', properties: { text: { type: 'string' } } }, annotations: { readOnlyHint: true },
    })) } });
  } else if (method === 'tools/call') {
    send({ id, result: { content: [{ type: 'text', text: `ran ${params.name}` }] } });
  } else {
    send({ id, error: { code: -32601, message: 'unknown' } });
  }
});
process.stdin.on('end', () => process.exit(0));
