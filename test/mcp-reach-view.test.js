// How far an MCP server reaches in a workspace (#1685): off, its reading tools
// or all of them, and its tools one by one, as the lists of the preview offer
// it. What a choice changes is worked out by the contract main uses, so the
// row is seen with what really comes of it. The rule itself is tested in
// mcp-tool-reading.test.js, main's part in workspace-read-only.test.js, the
// list in e2e/mcp-read-only.test.mjs.

const test = require('node:test');
const assert = require('node:assert/strict');
const { importRenderer } = require('./helpers/dom.js');
const { ROOT, sources } = require('./helpers/workspace-page.js');
const {
  applyWorkspaceScope, classifyItemScope, isTakenAwayByReadOnly, readOnlyServerIn, scopeFor,
} = require('../src/shared/contracts/workspace-scopes');
const { isReadingMcpTool } = require('../src/shared/contracts/mcp-tool-reading');

const TOOLS = ['jira_get_issue', 'jira_search', 'jira_add_comment', 'jira_delete_issue', 'jira_whatever'];

/** What main reports for a server `desk` with these scopes, as `describe()` of the configuration service does. */
function dataFor({ scopes = {}, enabled = true, tools = TOOLS, connected = true, offEverywhere = [] } = {}) {
  const base = sources();
  const scope = classifyItemScope(enabled, scopeFor(scopes, ROOT, 'mcpServers'), 'desk');
  const available = scope === 'everywhere' || scope === 'here';
  const reads = readOnlyServerIn(scopes, ROOT, 'desk');
  const rows = tools.map((title) => {
    const name = `mcp__desk__${title}`;
    const own = classifyItemScope(!offEverywhere.includes(title), scopeFor(scopes, ROOT, 'tools'), name);
    const taken = isTakenAwayByReadOnly(scopes, ROOT, name);
    const byName = isReadingMcpTool(title, 'desk');
    return {
      name, title, serverId: 'desk', mcpServer: 'Desk', group: 'mcp', reason: null, setup: null,
      reads: byName ? 'name' : (reads || []).includes(title) ? 'user' : 'no',
      scope: taken && own === 'everywhere' ? 'readOnly' : own,
      on: available && !taken && own === 'everywhere',
    };
  });
  return {
    ...base,
    config: {
      ...base.config,
      tools: [...base.config.tools.filter((tool) => tool.group !== 'mcp'), ...rows],
      mcpServers: [{ id: 'desk', label: 'Desk', enabled, available, scope, ...(reads ? { readOnly: true, reads } : {}) }],
    },
    catalog: {
      servers: [{ id: 'desk', label: 'Desk', enabled, knownTools: tools }],
      connections: connected && available ? [{ serverId: 'desk', state: 'ready', toolCount: tools.length }] : [],
    },
  };
}

/** The server's row, and what its control and its switches ask main for, carried out by the contract main uses. */
async function serverRow(options = {}) {
  const { describeWorkspacePage } = await importRenderer('utils', 'workspace-page-view.js');
  const { setLocale } = await importRenderer('i18n.js');
  setLocale('en', { force: true });
  let scopes = options.scopes || {};
  const row = () => describeWorkspacePage(dataFor({ ...options, scopes }), { root: ROOT })
    .kinds.flatMap((kind) => kind.sections).flatMap((section) => section.rows).find((entry) => entry.id === 'mcp:desk');
  const carryOut = (item, kind) => { scopes = applyWorkspaceScope(scopes, ROOT, item.kind || kind, item.names, item.choice, { reads: item.reads }) || {}; };
  return {
    row,
    scopes: () => scopes,
    value: () => row().reach?.value ?? null,
    pick(id) {
      const { item } = row().reach.stops.find((stop) => stop.id === id);
      carryOut(item, 'mcpServers');
      return item.choice;
    },
    flip(title) {
      const { item } = row().reach.groups.flatMap((group) => group.tools).find((tool) => tool.title === title);
      carryOut(item, 'tools');
      return item.choice;
    },
    groups: () => row().reach.groups.map((group) => [group.title, group.tools.map((tool) => [tool.title, tool.note, tool.item ? tool.on : null])]),
  };
}

test('a server goes from all its tools to the reading ones and off, and back without leaving a trace', async () => {
  const s = await serverRow();
  assert.equal(s.value(), 'all');
  assert.equal(s.pick('read'), 'readOnly');
  assert.equal(s.value(), 'read');
  assert.equal(s.row().readsOnly, true);
  assert.equal(s.row().differs, true);
  assert.equal(s.pick('off'), 'offHere');
  assert.equal(s.row().keptReadOnly, true, 'off keeps what was chosen');
  assert.equal(s.pick('all'), 'inherit');
  assert.deepEqual(s.scopes(), {}, 'as everywhere leaves nothing behind');
});

test('off everywhere has no control; one that is on only here goes off with the others again', async () => {
  const off = await serverRow({ enabled: false });
  assert.equal(off.row().reach, null);
  const s = await serverRow({ enabled: false, scopes: { [ROOT]: { mcpServers: { on: ['desk'], off: [] } } } });
  s.pick('read');
  assert.equal(s.value(), 'read');
  assert.deepEqual(scopeFor(s.scopes(), ROOT, 'mcpServers').on, ['desk'], 'still on here');
  assert.equal(s.pick('all'), 'allTools');
  assert.equal(s.value(), 'all');
  assert.equal(s.pick('off'), 'follow');
});

test('one tool can be corrected, and taken back; what is off globally cannot be switched on here', async () => {
  const s = await serverRow({ scopes: { [ROOT]: { mcpReadOnly: { desk: [] } } }, offEverywhere: ['jira_search'] });
  assert.deepEqual(s.groups(), [
    ['Reading tools: 1 of 1 on', [['jira_get_issue', '', true]]],
    ['May change something: 0 of 3 on', [['jira_add_comment', '', false], ['jira_delete_issue', '', false], ['jira_whatever', '', false]]],
    ['Off globally (1)', [['jira_search', '', null]]],
  ]);
  assert.equal(s.flip('jira_whatever'), 'reads');
  assert.deepEqual(s.groups()[1], ['May change something: 1 of 3 on', [
    ['jira_add_comment', '', false], ['jira_delete_issue', '', false], ['jira_whatever', 'You said it only reads', true],
  ]], 'it stays where it was');
  assert.equal(s.flip('jira_whatever'), 'readsNot');
  assert.equal(s.groups()[1][0], 'May change something: 0 of 3 on');
});

test('a tool switched off here keeps its own way back, whatever the server is set to', async () => {
  const s = await serverRow({ scopes: { [ROOT]: { tools: { on: [], off: ['mcp__desk__jira_search'] } } } });
  s.pick('read');
  s.pick('all');
  assert.deepEqual(scopeFor(s.scopes(), ROOT, 'tools').off, ['mcp__desk__jira_search'], 'the choice about one tool is kept');
  assert.equal(s.groups()[0][0], 'Tools: 4 of 5 on');
  assert.equal(s.flip('jira_search'), 'inherit');
  assert.equal(s.groups()[0][0], 'Tools: 5 of 5 on');
});

test('undo puts a server back exactly as it was: on, off or only here, and what the user said reads', async () => {
  const { itemThatUndoes } = await importRenderer('utils', 'workspace-changes.js');
  const { describeWorkspacePage } = await importRenderer('utils', 'workspace-page-view.js');
  const rowFor = (scopes, enabled) => describeWorkspacePage(dataFor({ scopes, enabled }), { root: ROOT })
    .kinds.flatMap((kind) => kind.sections).flatMap((section) => section.rows).find((row) => row.id === 'mcp:desk');
  const lists = [{ on: [], off: [] }, { on: [], off: ['desk'] }, { on: ['desk'], off: [] }];
  for (const enabled of [true, false]) {
    for (const mcpServers of lists) {
      // Not reachable: on only here while it is on everywhere, or left out of a base kit that has it off.
      if (enabled ? mcpServers.on.length : mcpServers.off.length) continue;
      for (const mcpReadOnly of [undefined, { desk: [] }, { desk: ['jira_whatever'] }]) {
        const before = applyWorkspaceScope({ [ROOT]: { mcpServers, ...(mcpReadOnly ? { mcpReadOnly } : {}) } }, ROOT, 'mcpServers', [], 'here') || {};
        // What the control, the menu, the field and the card ask for in that state.
        const offered = enabled ? ['offHere', 'readOnly', 'follow', 'inherit'] : mcpServers.on.length ? ['readOnly', 'allTools', 'follow'] : ['here'];
        for (const choice of offered) {
          const item = { choice, names: ['desk'] };
          const after = applyWorkspaceScope(before, ROOT, 'mcpServers', item.names, item.choice) || {};
          const undo = itemThatUndoes(rowFor(before, enabled), item);
          const back = applyWorkspaceScope(after, ROOT, 'mcpServers', undo.names, undo.choice, { reads: undo.reads }) || {};
          // Off, then *Read only*, then undone: off again, and the stricter choice is kept.
          const kept = choice === 'readOnly' && mcpServers.off.length && !mcpReadOnly;
          assert.deepEqual(back, kept ? { [ROOT]: { ...before[ROOT], mcpReadOnly: { desk: [] } } } : before, `${choice} from ${JSON.stringify(before)} (${enabled ? 'on' : 'off'} everywhere)`);
        }
      }
    }
  }
});

test('the field finds *read only* for a server, and the state says what is left', async () => {
  const { describeWorkspacePage } = await importRenderer('utils', 'workspace-page-view.js');
  const { setLocale } = await importRenderer('i18n.js');
  const { buildSearchIndex, searchWorkspace, entryState } = await importRenderer('utils', 'workspace-search.js');
  const find = (options, query, id) => {
    const index = buildSearchIndex(describeWorkspacePage(dataFor(options), { root: ROOT }));
    return searchWorkspace(index, query).hits.map((hit) => hit.entry).find((entry) => entry.id === id);
  };
  setLocale('de', { force: true });
  assert.deepEqual(find({}, 'desk nur lesen', 'mcp:desk=read').item, { choice: 'readOnly', names: ['desk'] });
  setLocale('en', { force: true });
  assert.deepEqual(find({}, 'desk read only', 'mcp:desk=read').item, { choice: 'readOnly', names: ['desk'] });
  assert.deepEqual(find({ enabled: false }, 'desk read only', 'mcp:desk=read').item, { choice: 'here', names: ['desk'], reads: [] }, 'off everywhere: on here, and only reading');
  const readOnly = { scopes: { [ROOT]: { mcpReadOnly: { desk: [] } } } };
  assert.deepEqual(entryState(find(readOnly, 'desk', 'mcp:desk')), { kind: 'on', text: 'Only reads here, 2 of 5 tools' });
  assert.equal(find(readOnly, 'desk read only', 'mcp:desk=read').action, 'none', 'nothing left to do');
});
