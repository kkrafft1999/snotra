'use strict';

// *Read only* for an MCP server in a workspace (#1685), as it is stored and
// what it takes away. The choice belongs to the server: no list of tools is
// kept, so what a server brings later is judged like what it had.

const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../src/shared/contracts/workspace-scopes');

const A = '/work/a';
const B = '/work/b';
const SERVERS = [{ id: 'jira', enabled: true }, { id: 'wiki', enabled: false }];
const NAMES = ['get_issue', 'jira_search', 'create_issue', 'get_and_delete', 'frobnicate'].map((name) => `mcp__jira__${name}`);
const set = (scopes, choice, options, names = ['jira'], root = A, kind = 'mcpServers') => S.applyWorkspaceScope(scopes, root, kind, names, choice, options);
const off = (workspaceScopes, { root = A, prefs = {}, names = NAMES, overrides = null } = {}) => (
  // Python and the shell are on here: a workspace without them has two more off (#1696).
  S.chatDisabledToolNames({ shellExecutionEnabled: true, pythonExecutionEnabled: true, workspaceScopes, ...prefs }, root, overrides, { mcpServers: SERVERS, toolNames: names }).map((name) => name.replace('mcp__jira__', '')).sort()
);
const WRITING = ['create_issue', 'frobnicate', 'get_and_delete'];

test('read only takes away what may change something or is not known, in this workspace only', () => {
  const scopes = set(null, 'readOnly');
  assert.deepEqual(scopes, { [A]: { mcpReadOnly: { jira: [] } } });
  assert.deepEqual(off(scopes), WRITING);
  assert.deepEqual(off(scopes, { root: B }), []);
  assert.deepEqual(off(scopes, { root: null }), []);
});

test('a tool the server brings later, or under a new name, is judged the same', () => {
  const scopes = set(null, 'readOnly');
  assert.deepEqual(off(scopes, { names: [...NAMES, 'mcp__jira__list_boards', 'mcp__jira__drop_board', 'mcp__jira__get_issue_v2__delete'] }),
    [...WRITING, 'drop_board', 'get_issue_v2__delete'].sort());
});

test('read only never adds: what is off everywhere, off here or off in the chat stays off', () => {
  const scopes = set({ [A]: { tools: { on: [], off: ['mcp__jira__jira_search'] } } }, 'readOnly', { reads: ['get_issue', 'jira_search', 'create_issue'] });
  assert.deepEqual(off(scopes, { prefs: { disabledTools: ['mcp__jira__get_issue'] }, overrides: { tools: { off: ['mcp__jira__create_issue'] } } }), NAMES.map((n) => n.replace('mcp__jira__', '')).sort());
  // A server that is off everywhere is not switched on by it.
  const wiki = set(null, 'readOnly', {}, ['wiki']);
  assert.equal(S.isMcpServerAvailable(SERVERS[1], wiki, A), false);
  assert.equal(S.mcpServerScope(SERVERS[1], wiki, A), 'off');
});

test('neither "Only here" for one tool nor a card of the chat lifts it', () => {
  const scopes = set({ [A]: { tools: { on: ['mcp__jira__create_issue'], off: [] } } }, 'readOnly');
  assert.deepEqual(off(scopes, { overrides: { tools: { on: NAMES } } }), WRITING);
  assert.deepEqual(off(scopes, { names: [] }), ['create_issue'], 'also where nobody asked about it');
});

test('what the user says reads stays on, and that can be taken back', () => {
  let scopes = set(null, 'readOnly');
  scopes = set(scopes, 'reads', {}, ['mcp__jira__frobnicate', 'mcp__jira__get_and_delete'], A, 'tools');
  assert.deepEqual(off(scopes), ['create_issue']);
  assert.equal(S.toolScope({ workspaceScopes: scopes }, A, 'mcp__jira__frobnicate'), 'everywhere');
  scopes = set(scopes, 'readsNot', {}, ['mcp__jira__get_and_delete'], A, 'tools');
  assert.deepEqual(scopes[A].mcpReadOnly, { jira: ['frobnicate'] });
  // About a server without the restriction there is nothing to say.
  assert.equal(set(null, 'reads', {}, ['mcp__jira__frobnicate'], A, 'tools'), null);
});

test('the choices of a server: each does one thing, and only the user\'s own ones loosen it', () => {
  const kept = { [A]: { mcpReadOnly: { jira: ['frobnicate'] } } };
  assert.deepEqual(set(kept, 'readOnly'), kept, 'chosen again, the corrections stay');
  const gone = set(kept, 'offHere');
  assert.deepEqual(gone[A], { mcpServers: { on: [], off: ['jira'] }, mcpReadOnly: { jira: ['frobnicate'] } });
  assert.deepEqual(set(gone, 'follow'), kept, 'back the way it was');
  assert.deepEqual(set(gone, 'readOnly'), kept);
  assert.deepEqual(set(gone, 'readOnly', { tighten: true }), gone, 'out of an approval a server that is off stays off');
  assert.equal(set(gone, 'inherit'), null);
  assert.equal(set(gone, 'allTools'), null);
  const here = set({ [A]: { mcpServers: { on: ['wiki'], off: [] } } }, 'readOnly', {}, ['wiki']);
  assert.deepEqual(here[A], { mcpServers: { on: ['wiki'], off: [] }, mcpReadOnly: { wiki: [] } });
  assert.deepEqual(set(here, 'follow', {}, ['wiki'])[A], { mcpReadOnly: { wiki: [] } }, 'off with the base kit, and read-only once it is on again');
  assert.deepEqual(set(here, 'here', {}, ['wiki']), here, 'a setup list does not loosen it');
  assert.deepEqual(set(here, 'allTools', {}, ['wiki'])[A], { mcpServers: { on: ['wiki'], off: [] } });
});

test('a choice of another kind changes nothing', () => {
  for (const kind of ['tools', 'skills']) for (const choice of ['readOnly', 'allTools', 'follow']) assert.equal(set(null, choice, {}, ['x'], A, kind), null);
  for (const choice of ['reads', 'readsNot']) assert.equal(set({ [A]: { mcpReadOnly: { jira: [] } } }, choice)[A].mcpReadOnly.jira.length, 0);
});

test('a damaged file keeps the restriction and loses only what loosened it', () => {
  for (const value of [null, true, 'all', 7, {}, { create_issue: true }]) {
    assert.deepEqual(S.normalizeWorkspaceScopes({ [A]: { mcpReadOnly: { jira: value } } }), { [A]: { mcpReadOnly: { jira: [] } } });
    assert.deepEqual(off({ [A]: { mcpReadOnly: { jira: value } } }), WRITING);
  }
  assert.deepEqual(S.normalizeWorkspaceScopes({ [A]: { mcpReadOnly: { jira: ['x', 7, ' ', 'x'], 'No Id': [], a__b: [] } } }), { [A]: { mcpReadOnly: { jira: ['x'] } } });
});

test('names an object has by itself are no servers and no tools', () => {
  const scopes = set(null, 'readOnly');
  for (const id of ['constructor', 'tostring', 'valueof']) assert.equal(S.readOnlyServerIn(scopes, A, id), null);
  const own = set(null, 'readOnly', {}, ['constructor']);
  assert.deepEqual(S.readOnlyServerIn(own, A, 'constructor'), []);
  assert.equal(S.isTakenAwayByReadOnly(own, A, 'mcp__constructor__create'), true);
  assert.equal(S.isTakenAwayByReadOnly(own, 'constructor', 'mcp__constructor__create'), false);
});

test('a tool taken away says so, before "off here", and one that is off everywhere stays that', () => {
  const workspaceScopes = set({ [A]: { tools: { on: [], off: ['mcp__jira__create_issue', 'mcp__jira__get_issue'] } } }, 'readOnly');
  const scope = (name, disabledTools = []) => S.toolScope({ workspaceScopes, disabledTools }, A, `mcp__jira__${name}`);
  assert.deepEqual([scope('create_issue'), scope('get_issue'), scope('jira_search')], ['readOnly', 'offHere', 'everywhere']);
  assert.equal(scope('frobnicate', ['mcp__jira__frobnicate']), 'off');
  assert.equal(S.isToolOffHere({ workspaceScopes }, A, 'mcp__jira__frobnicate', SERVERS), true);
});

test('a server that was deleted or runs something else now loses what the user said about its tools, nowhere the restriction', () => {
  const scopes = { [A]: { mcpReadOnly: { jira: ['x'], wiki: ['y'] } }, [B]: { mcpReadOnly: { jira: ['z'] }, tools: { on: ['t'], off: [] } } };
  assert.deepEqual(S.withoutServerGrants(scopes, 'jira'), {
    [A]: { mcpReadOnly: { jira: [], wiki: ['y'] } }, [B]: { mcpReadOnly: { jira: [] }, tools: { on: ['t'], off: [] } },
  });
  assert.equal(S.withoutServerGrants(null, 'jira'), null);
  // One that a workspace alone used is off there, and one it had switched off stays off (#1696).
  assert.deepEqual(S.withoutServerGrants({ [A]: { mcpServers: { on: ['jira', 'wiki'], off: [] } }, [B]: { mcpServers: { on: [], off: ['jira'] } } }, 'jira'), {
    [A]: { mcpServers: { on: ['wiki'], off: [] } }, [B]: { mcpServers: { on: [], off: ['jira'] } },
  });
});

test('the request from the window: which tools read goes with one server and a choice that can leave it read-only', () => {
  const ask = (more) => S.normalizeWorkspaceScopeRequest({ root: A, kind: 'mcpServers', names: ['jira'], scope: 'readOnly', ...more });
  assert.deepEqual(ask({}), { root: A, kind: 'mcpServers', names: ['jira'], scope: 'readOnly' });
  assert.deepEqual(ask({ reads: ['x', 7] }).reads, ['x']);
  assert.deepEqual(ask({ scope: 'offHere', reads: [] }).reads, []);
  for (const more of [{ reads: 'x' }, { scope: 'inherit', reads: [] }, { scope: 'allTools', reads: [] }, { scope: 'follow', reads: [] },
    { names: ['jira', 'wiki'], reads: [] }, { kind: 'skills' }, { kind: 'tools', scope: 'readOnly' }, { kind: 'tools', scope: 'reads', reads: [] }, { scope: 'reads' }]) {
    assert.equal(ask(more), null, JSON.stringify(more));
  }
});
