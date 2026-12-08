// The MCP endpoint of the Claude Code provider (#428): a request without the
// process's token is refused, the tools are listed, and a call reaches the
// handler with the CLI's tool_use id and an abort signal.

const test = require('node:test');
const assert = require('node:assert/strict');

const { createClaudeCodeMcpEndpoint } = require('../src/main/providers/claude-code-mcp-endpoint');

const TOOLS = [{ name: 'read_file', description: 'Read', inputSchema: { type: 'object' } }];

async function post(url, token, body) {
  return fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

test('a request without the token is refused', async (t) => {
  const endpoint = createClaudeCodeMcpEndpoint();
  t.after(() => endpoint.close());
  const { url } = await endpoint.register({ listTools: () => TOOLS, callTool: async () => ({ text: '' }) });
  assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/mcp$/);
  assert.equal((await post(url, '', { jsonrpc: '2.0', id: 1, method: 'tools/list' })).status, 401);
  assert.equal((await post(url, 'wrong', { jsonrpc: '2.0', id: 1, method: 'tools/list' })).status, 401);
});

test('initialize, tools/list and notifications answer as MCP expects', async (t) => {
  const endpoint = createClaudeCodeMcpEndpoint();
  t.after(() => endpoint.close());
  const { url, token } = await endpoint.register({ listTools: () => TOOLS, callTool: async () => ({ text: '' }) });

  const init = await (await post(url, token, { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } })).json();
  assert.equal(init.result.protocolVersion, '2025-06-18');
  assert.deepEqual(init.result.capabilities, { tools: { listChanged: false } });

  const notified = await post(url, token, { jsonrpc: '2.0', method: 'notifications/initialized' });
  assert.equal(notified.status, 202);

  const listed = await (await post(url, token, { jsonrpc: '2.0', id: 2, method: 'tools/list' })).json();
  assert.deepEqual(listed.result.tools, TOOLS);

  const unknown = await (await post(url, token, { jsonrpc: '2.0', id: 3, method: 'resources/list' })).json();
  assert.equal(unknown.error.code, -32601);

  const broken = await post(url, token, '{not json');
  assert.equal(broken.status, 400);
  assert.equal((await broken.json()).error.code, -32700);
});

test('a call reaches the handler with the tool_use id and returns its text', async (t) => {
  const endpoint = createClaudeCodeMcpEndpoint();
  t.after(() => endpoint.close());
  const calls = [];
  const { url, token, unregister } = await endpoint.register({
    listTools: () => TOOLS,
    callTool: async (call) => {
      calls.push(call);
      return { text: 'file body', isError: false };
    },
  });
  const answer = await (await post(url, token, {
    jsonrpc: '2.0',
    id: 7,
    method: 'tools/call',
    params: { name: 'read_file', arguments: { path: 'a.txt' }, _meta: { 'claudecode/toolUseId': 'toolu_9' } },
  })).json();
  assert.deepEqual(answer.result, { content: [{ type: 'text', text: 'file body' }], isError: false });
  assert.equal(calls[0].toolUseId, 'toolu_9');
  assert.equal(calls[0].name, 'read_file');
  assert.deepEqual(calls[0].args, { path: 'a.txt' });
  assert.ok(calls[0].signal instanceof AbortSignal);

  unregister();
  assert.equal((await post(url, token, { jsonrpc: '2.0', id: 8, method: 'tools/list' })).status, 401);
});

test('a call the CLI gives up on aborts the handler', async (t) => {
  const endpoint = createClaudeCodeMcpEndpoint();
  t.after(() => endpoint.close());
  let seen;
  const aborted = new Promise((resolve) => {
    seen = resolve;
  });
  const { url, token } = await endpoint.register({
    listTools: () => TOOLS,
    callTool: (call) => new Promise(() => {
      call.signal.addEventListener('abort', () => seen(true), { once: true });
    }),
  });
  const controller = new AbortController();
  const request = fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'read_file', arguments: {} } }),
    signal: controller.signal,
  }).catch(() => null);
  await new Promise((resolve) => setTimeout(resolve, 50));
  controller.abort();
  await request;
  assert.equal(await aborted, true);
});
