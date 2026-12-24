'use strict';

// MCP servers per workspace (#1581): a server's availability is its own
// switch plus what the asking folder adds or leaves out. Started for the
// folder of the run that needs it, refused for a call from a folder where it
// is not available, and closed on a switch when no folder still needs it.
// Against the real fake server process, like test/mcp-service.test.js.

const test = require('node:test');
const assert = require('node:assert/strict');
const childProcess = require('child_process');
const path = require('path');
const { createMcpService } = require('../src/main/services/mcp-service');
const { MCP_CONNECTION_STATES } = require('../src/shared/contracts/mcp');

const FAKE = path.join(__dirname, 'helpers', 'fake-mcp-server.js');
const A = path.resolve('/work/a');
const B = path.resolve('/work/b');

const server = (id, extra = {}) => ({ id, label: id, command: process.execPath, args: [FAKE, 'ok'], ...extra });

function makeService(scopes) {
  const children = [];
  const service = createMcpService({
    spawn: (command, args, opts) => {
      const child = childProcess.spawn(command, args, opts);
      children.push(child);
      return child;
    },
    timeouts: { HANDSHAKE_MS: 4_000, REQUEST_MS: 4_000 },
    readWorkspaceScopes: async () => scopes.current,
  });
  return { service, children };
}

const stateOf = (service, id) => service.describeConnections().find((entry) => entry.serverId === id)?.state;

test('a server off in the base kit starts for the folder that adds it, and only there', async (t) => {
  const scopes = { current: { [A]: { mcpServers: { on: ['jira'] } } } };
  const { service, children } = makeService(scopes);
  t.after(() => service.shutdown());
  service.setServers([server('jira', { enabled: false })]);

  assert.deepEqual(await service.listTools({ workspaceRoot: B }), []);
  assert.equal(children.length, 0, 'not started for a folder that does not add it');

  const tools = await service.listTools({ workspaceRoot: A });
  assert.deepEqual(tools.map((tool) => tool.name), ['echo', 'add']);
  const result = await service.callTool({ serverId: 'jira', name: 'add', args: { a: 1, b: 2 } }, { workspaceRoot: A });
  assert.deepEqual(result.content, [{ type: 'text', text: '3' }]);
  await assert.rejects(() => service.callTool({ serverId: 'jira', name: 'add', args: {} }, { workspaceRoot: B }), /is switched off\./);
});

test('a server left out of a folder is refused for a call from there, decided at the call', async (t) => {
  const scopes = { current: null };
  const { service } = makeService(scopes);
  t.after(() => service.shutdown());
  service.setServers([server('github')]);
  await service.callTool({ serverId: 'github', name: 'add', args: { a: 1, b: 1 } }, { workspaceRoot: A });

  scopes.current = { [A]: { mcpServers: { off: ['github'] } } };
  await assert.rejects(
    () => service.callTool({ serverId: 'github', name: 'add', args: {} }, { workspaceRoot: A }),
    /switched off in this workspace/,
  );
  const fromB = await service.callTool({ serverId: 'github', name: 'add', args: { a: 2, b: 2 } }, { workspaceRoot: B });
  assert.deepEqual(fromB.content, [{ type: 'text', text: '4' }]);
});

test('on a switch, servers available neither in the new folder nor in a running run\'s folder are closed', async (t) => {
  const scopes = { current: { [A]: { mcpServers: { on: ['jira'] } }, [B]: { mcpServers: { off: ['github'] } } } };
  const { service } = makeService(scopes);
  t.after(() => service.shutdown());
  service.setServers([server('jira', { enabled: false }), server('github')]);
  await service.listTools({ workspaceRoot: A });
  assert.equal(stateOf(service, 'jira'), MCP_CONNECTION_STATES.READY);
  assert.equal(stateOf(service, 'github'), MCP_CONNECTION_STATES.READY);

  // To B while a run in A goes on: both stay, A's run still needs them.
  assert.deepEqual(await service.pruneConnections([B, A]), []);
  assert.equal(stateOf(service, 'jira'), MCP_CONNECTION_STATES.READY);

  // The run in A is over: jira (only A adds it) and github (B leaves it out) go.
  const closed = await service.pruneConnections([B]);
  assert.deepEqual(closed.sort(), ['github', 'jira']);
  assert.equal(stateOf(service, 'jira'), MCP_CONNECTION_STATES.STOPPED);
  assert.equal(stateOf(service, 'github'), MCP_CONNECTION_STATES.STOPPED);

  // Lazy as always: the next run in A starts them again (#106).
  const again = await service.listTools({ workspaceRoot: A });
  assert.equal(again.length, 4);
});

test('the listed tools cover every connected server: each run leaves out what its folder does not have', async (t) => {
  const scopes = { current: { [A]: { mcpServers: { on: ['jira'] } } } };
  const { service } = makeService(scopes);
  t.after(() => service.shutdown());
  service.setServers([server('jira', { enabled: false }), server('github')]);
  await service.listTools({ workspaceRoot: A });
  // A run in B prepares while the run in A still holds jira: the registry keeps jira's tools.
  const listed = await service.listTools({ workspaceRoot: B });
  assert.deepEqual([...new Set(listed.map((tool) => tool.serverId))].sort(), ['github', 'jira']);
});

test('a run without a folder keeps the servers that are on by their own switch (#1581)', async (t) => {
  const scopes = { current: { [B]: { mcpServers: { off: ['github'] } } } };
  const { service } = makeService(scopes);
  t.after(() => service.shutdown());
  service.setServers([server('github')]);
  await service.listTools({ workspaceRoot: null });
  assert.equal(stateOf(service, 'github'), MCP_CONNECTION_STATES.READY);
  // To B, which leaves github out, while a run without a folder still uses it.
  assert.deepEqual(await service.pruneConnections([B, null]), []);
  assert.equal(stateOf(service, 'github'), MCP_CONNECTION_STATES.READY);
  assert.deepEqual(await service.pruneConnections([B]), ['github']);
});

test('scopes that cannot be read fall back on the last good read, never on each server\'s own switch', async (t) => {
  const scopes = { current: { [A]: { mcpServers: { off: ['github'] } } } };
  const children = [];
  let broken = false;
  const service = createMcpService({
    spawn: (command, args, opts) => {
      const child = childProcess.spawn(command, args, opts);
      children.push(child);
      return child;
    },
    timeouts: { HANDSHAKE_MS: 4_000, REQUEST_MS: 4_000 },
    readWorkspaceScopes: async () => {
      if (broken) throw new Error('EIO');
      return scopes.current;
    },
  });
  t.after(() => service.shutdown());
  service.setServers([server('github')]);
  await assert.rejects(() => service.callTool({ serverId: 'github', name: 'add', args: {} }, { workspaceRoot: A }), /switched off in this workspace/);
  broken = true;
  await assert.rejects(
    () => service.callTool({ serverId: 'github', name: 'add', args: {} }, { workspaceRoot: A }),
    /switched off in this workspace/,
    'the block holds while the file cannot be read',
  );
});

test('the tools of a server on only for a workspace are marked as off in the base kit', async (t) => {
  const scopes = { current: { [A]: { mcpServers: { on: ['jira'] } } } };
  const { service } = makeService(scopes);
  t.after(() => service.shutdown());
  service.setServers([server('jira', { enabled: false }), server('github')]);
  const tools = await service.listTools({ workspaceRoot: A });
  const marks = Object.fromEntries(tools.map((tool) => [`${tool.serverId}/${tool.name}`, tool.offInBaseKit === true]));
  assert.deepEqual(marks, { 'jira/echo': true, 'jira/add': true, 'github/echo': false, 'github/add': false });
});

test('a server that only reads in a folder gets no call that may change something, decided right before it is sent (#1685)', async (t) => {
  const scopes = { current: { [A]: { mcpReadOnly: { github: [] } } } };
  const { service } = makeService(scopes);
  t.after(() => service.shutdown());
  service.setServers([server('github')]);
  const add = (workspaceRoot, name = 'add') => service.callTool({ serverId: 'github', name, args: { a: 1, b: 1 } }, { workspaceRoot });

  await assert.rejects(() => add(A), /set to read only in this workspace, and “add” may change something/);
  await assert.rejects(() => add(A, 'echo'), /read only/, 'a name nobody knows counts as changing something');
  assert.deepEqual((await add(B)).content, [{ type: 'text', text: '2' }]);
  // The user said it reads.
  scopes.current = { [A]: { mcpReadOnly: { github: ['add'] } } };
  assert.deepEqual((await add(A)).content, [{ type: 'text', text: '2' }]);
});
