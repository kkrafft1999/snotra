'use strict';

// An MCP server that only reads in this workspace (#1685), in a run: what the
// model is offered, what happens to a call, and *Only read in this workspace*
// on the card of a call that may change something. The engine, the cards, the
// services behind the answers and the scopes are the real ones.

const test = require('node:test');
const assert = require('node:assert/strict');

const { applyWorkspaceScope } = require('../src/shared/contracts/workspace-scopes');
const { PHONE, ROOT, OTHER, WINDOW, call, propose, setup } = require('./helpers/workspace-card-run');

const TOOLS = ['search', 'get_ticket', 'create_ticket', 'get_and_delete', 'frobnicate'];
const T = (name) => `mcp__tickets__${name}`;
const server = (more = {}) => ({ id: 'tickets', label: 'Tickets', enabled: true, knownTools: TOOLS, ...more });
const run = (options = {}) => setup({ servers: [server()], mcpAsks: true, ...options });
const choose = (s, scope, more = {}) => {
  s.state.prefs.workspaceScopes = applyWorkspaceScope(s.state.prefs.workspaceScopes, ROOT, 'mcpServers', ['tickets'], scope, more);
};
const readOnly = (s) => s.state.prefs.workspaceScopes?.[ROOT]?.mcpReadOnly;
const offered = (s, round = -1) => s.requests.at(round).tools.filter((name) => name.startsWith('mcp__')).map((name) => name.slice(T('').length));

// ── What a run gets ─────────────────────────────────────────────────────

test('the model gets the reading tools only, and a call of another one is refused with a reason', async () => {
  const s = run({ mode: 'auto' });
  choose(s, 'readOnly');
  await s.run([[call(T('create_ticket')), call(T('get_and_delete')), call(T('frobnicate')), call(T('unheard_of')), call(T('search'))]]);
  assert.deepEqual(offered(s, 0), ['search', 'get_ticket']);
  assert.deepEqual(s.executed, [T('search')]);
  for (const told of s.told().slice(0, 4)) assert.match(JSON.stringify(told), /set this tool's MCP server to read only in this workspace/);
});

test('what is left is asked for as before: reading by its name is no approval', async () => {
  const s = run();
  choose(s, 'readOnly');
  const card = s.nextCard();
  const ran = s.run([call(T('search'))]);
  const dto = await card;
  assert.deepEqual(dto.riskClasses, ['execute', 'external']);
  assert.equal(dto.readOnlyOffer, undefined, 'a reading tool offers no third answer');
  await s.answer(dto.requestId, 'deny');
  await ran;
  assert.deepEqual(s.executed, []);
});

test('a tool that comes along while the run goes on is not offered and does not run', async () => {
  const tickets = server({ has: [...TOOLS] });
  const s = run({ mode: 'auto', servers: [tickets, { id: 'wiki', label: 'Wiki', enabled: true, knownTools: ['read'] }] });
  choose(s, 'readOnly');
  tickets.has.push('list_boards');
  const ran = s.run([call(T('search')), call(T('drop_board')), call(T('list_boards'))]);
  tickets.has.push('drop_board');
  await ran;
  assert.deepEqual(s.executed, [T('search'), T('list_boards')]);
  for (const { tools } of s.requests) assert.equal(tools.includes(T('drop_board')), false);
});

test('set while a card waits: the approved call does not run any more', async () => {
  const s = run();
  const card = s.nextCard();
  const ran = s.run([call(T('create_ticket'))]);
  const dto = await card;
  choose(s, 'readOnly');
  await s.answer(dto.requestId, 'allow-once');
  await ran;
  assert.deepEqual(s.executed, []);
});

test('a tool the user says reads runs — still asked for — and none that is off besides', async () => {
  const s = run({ off: { tools: [T('get_ticket')] }, prefs: { disabledTools: [T('frobnicate')] } });
  choose(s, 'readOnly', { reads: ['create_ticket', 'frobnicate', 'get_ticket'] });
  const card = s.nextCard();
  const ran = s.run([[call(T('frobnicate')), call(T('get_ticket')), call(T('create_ticket'))]]);
  const dto = await card;
  assert.equal(dto.tool, T('create_ticket'));
  assert.equal(dto.readOnlyOffer, undefined, 'it only reads here already: the third answer would change nothing');
  await s.answer(dto.requestId, 'allow-once');
  await ran;
  assert.deepEqual(offered(s, 0), ['search', 'create_ticket']);
  assert.deepEqual(s.executed, [T('create_ticket')]);
});

test('another workspace keeps all of them', async () => {
  const s = run({ mode: 'auto' });
  choose(s, 'readOnly');
  await s.run([call(T('create_ticket'))], { workspaceRoot: OTHER });
  assert.deepEqual(s.executed, [T('create_ticket')]);
});

// ── What the model may ask for ──────────────────────────────────────────

test('the model cannot get a tool lifted that read only takes away: no card, for this chat or for the workspace', async () => {
  const cases = [{}, { off: { tools: [T('create_ticket')] } }, { prefs: { disabledTools: [T('create_ticket')] } }];
  for (const options of cases) {
    const s = run(options);
    choose(s, 'readOnly');
    await s.run([[propose(T('create_ticket')), propose('tickets', 'mcp_server'), propose('Tickets', 'mcp_server')]]);
    assert.equal(s.window.cards.length, 0);
    for (const told of s.told()) assert.match(told.error, /read only in this workspace.*only the user can change it/);
    assert.deepEqual(readOnly(s), { tickets: [] });
  }
});

test('the model hears which servers only read here', async () => {
  const s = run();
  choose(s, 'readOnly');
  const config = await s.configuration.describeForModel({ workspaceRoot: ROOT, canPropose: true });
  assert.deepEqual(config.mcp_servers_read_only_in_this_workspace, [{ name: 'tickets', label: 'Tickets' }]);
  assert.equal(config.mcp_servers_off_in_this_workspace, undefined);
});

test('a server that is off here comes back read-only when it was, and the card says so', async () => {
  const s = run({ mode: 'auto' });
  choose(s, 'readOnly', { reads: ['frobnicate'] });
  choose(s, 'offHere');
  const card = s.nextCard();
  const ran = s.run([propose('tickets', 'mcp_server'), call(T('create_ticket')), call(T('frobnicate'))]);
  const dto = await card;
  assert.equal(dto.config.readOnly, true);
  assert.equal((await s.answer(dto.requestId, 'allow-workspace')).ok, true);
  await ran;
  assert.deepEqual([s.offHere('mcpServers'), readOnly(s)], [[], { tickets: ['frobnicate'] }]);
  assert.deepEqual(s.executed, [T('frobnicate')]);
});

test('the card about a server lifts nothing it did not say: read only came or went while it waited', async () => {
  for (const before of [true, false]) {
    const s = run();
    if (before) choose(s, 'readOnly');
    choose(s, 'offHere');
    const card = s.nextCard();
    const ran = s.run([propose('tickets', 'mcp_server')]);
    const dto = await card;
    choose(s, before ? 'inherit' : 'readOnly');
    choose(s, 'offHere');
    const answer = await s.answer(dto.requestId, 'allow-workspace');
    assert.equal(answer.error.key, 'approval.here.error.changed');
    assert.deepEqual(s.offHere('mcpServers'), ['tickets']);
    await s.answer(dto.requestId, 'deny');
    await ran;
  }
});

// ── The third answer ────────────────────────────────────────────────────

test('only read in this workspace: the call is refused, the workspace is set first, and the run goes on with what is left', async () => {
  const s = run();
  const card = s.nextCard();
  const ran = s.run([call(T('create_ticket')), call(T('frobnicate'))]);
  const dto = await card;
  assert.deepEqual(dto.readOnlyOffer, { server: 'Tickets', off: 3, reads: 2 }, 'neither the folder nor the identifier goes to the window');
  const answer = await s.answer(dto.requestId, 'deny', { readOnlyHere: true });
  assert.deepEqual([answer.ok, answer.response, answer.readOnlyHere], [true, 'deny', true]);
  await ran;
  assert.deepEqual(readOnly(s), { tickets: [] });
  assert.deepEqual(s.executed, []);
  assert.deepEqual(offered(s, 0), TOOLS);
  assert.deepEqual(offered(s, 1), ['search', 'get_ticket']);
  assert.match(JSON.stringify(s.told()[0]), /declined this call and set the MCP server .*Tickets.* to read only in this workspace/);
  assert.equal(s.window.resolved[0].readOnlyHere, true);
  assert.equal(s.window.cards.length, 1, 'the next one is refused without a card');
  assert.equal(s.state.asked.length, 0, 'the system asks nothing');
});

test('it is a plain no for whoever does not know it, and no yes can carry it', async () => {
  const s = run();
  let card = s.nextCard();
  const ran = s.run([call(T('create_ticket')), call(T('frobnicate'))]);
  let dto = await card;
  card = s.nextCard();
  // A no without the word sets nothing …
  await s.answer(dto.requestId, 'deny');
  dto = await card;
  assert.equal(readOnly(s), undefined);
  // … and next to a yes the word is dropped.
  const answer = await s.answer(dto.requestId, 'allow-once', { readOnlyHere: true });
  await ran;
  assert.deepEqual([answer.response, answer.readOnlyHere, readOnly(s)], ['allow-once', undefined, undefined]);
  assert.deepEqual(s.executed, [T('frobnicate')]);
});

test('where it was not offered it is no answer, and the card stays open', async () => {
  const s = run({ off: { mcpServers: ['tickets'] } });
  const card = s.nextCard();
  const ran = s.run([call('write_file_text')]);
  const dto = await card;
  assert.equal((await s.answer(dto.requestId, 'deny', { readOnlyHere: true })).ok, false);
  assert.equal((await s.answer('card-99', 'deny', { readOnlyHere: true })).ok, false);
  assert.equal(readOnly(s), undefined);
  assert.equal(s.approvals.pendingCount(), 1);
  await s.answer(dto.requestId, 'deny');
  await ran;
});

test('what cannot be stored leaves the card open and the call waiting', async () => {
  const s = run();
  const card = s.nextCard();
  const ran = s.run([call(T('create_ticket'))]);
  const dto = await card;
  s.state.onWrite = () => { throw new Error('disk full'); };
  assert.equal((await s.answer(dto.requestId, 'deny', { readOnlyHere: true })).ok, false);
  assert.equal(s.approvals.pendingCount(), 1);
  s.state.onWrite = null;
  // A second click while the first is on its way is not a second answer.
  const both = await Promise.all([1, 2].map(() => s.answer(dto.requestId, 'deny', { readOnlyHere: true })));
  assert.deepEqual(both.map((answer) => answer.ok), [true, false]);
  await ran;
  assert.deepEqual(readOnly(s), { tickets: [] });
});

test('it only takes away: a server switched off here while the card waited stays off', async () => {
  const s = run();
  const card = s.nextCard();
  const ran = s.run([call(T('create_ticket'))]);
  const dto = await card;
  choose(s, 'offHere');
  await s.answer(dto.requestId, 'deny', { readOnlyHere: true });
  await ran;
  assert.deepEqual([s.offHere('mcpServers'), readOnly(s)], [['tickets'], { tickets: [] }]);
  assert.deepEqual(offered(s), []);
});

test('the phone is not offered it and cannot give it', async () => {
  const s = run({ phoneFollows: true });
  const card = s.nextCard();
  const ran = s.run([call(T('create_ticket'))]);
  const dto = await card;
  assert.equal(s.approvals.respondFromRemote(dto.requestId, { response: 'deny', readOnlyHere: true }, PHONE).ok, true);
  await ran;
  assert.equal(readOnly(s), undefined);
  assert.equal(s.window.resolved[0].readOnlyHere, undefined);
});

test('nobody but main can say that it was stored', async () => {
  const s = run();
  const card = s.nextCard();
  const ran = s.run([call(T('create_ticket'))]);
  const dto = await card;
  assert.equal(s.approvals.respond(WINDOW, { requestId: dto.requestId, response: 'deny', readOnlyHere: true }).ok, true);
  await ran;
  assert.equal(s.window.resolved[0].readOnlyHere, undefined);
});
