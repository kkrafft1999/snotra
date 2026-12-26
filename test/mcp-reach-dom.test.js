// The control of an MCP server on the workspace page (#1685) on the real
// markup: *Off*, *Read only*, *As everywhere*, what that leaves of the server,
// and its tools one by one. Main is faked, but what a choice changes is worked
// out by the contract main uses, so the page is seen with what really comes of
// it. The rule itself is tested in mcp-tool-reading.test.js, main's part in
// workspace-read-only.test.js.

const test = require('node:test');
const assert = require('node:assert/strict');
const { importRenderer } = require('./helpers/dom.js');
const { ROOT, sources, setup, text } = require('./helpers/workspace-page.js');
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

async function open(t, options = {}, { locale = 'en', fail = null } = {}) {
  let scopes = options.scopes || {};
  const s = await setup(t, {
    locale,
    data: dataFor(options),
    setScope: (request, { setData }) => {
      if (fail) return fail;
      scopes = applyWorkspaceScope(scopes, ROOT, request.kind, request.names, request.scope, { reads: request.reads }) || {};
      setData(dataFor({ ...options, scopes }));
      return { ok: true, root: request.root };
    },
  });
  await s.openFolder();
  await s.openPage();
  const row = () => s.row('mcp:desk');
  const stop = (id) => row().querySelector(`.ws-reach__stops input[value="${id}"]`);
  return {
    ...s,
    row,
    stop,
    scopes: () => scopes,
    picked: () => row().querySelector('.ws-reach__stops input:checked')?.value ?? null,
    left: () => text(row().querySelector('.ws-reach__left')),
    note: () => text(row().querySelector('.ws-row__note')),
    chip: () => text(row().querySelector('.ws-scope')),
    async pick(id) {
      const input = stop(id);
      input.focus();
      input.checked = true;
      input.dispatchEvent(new s.dom.window.Event('change', { bubbles: true }));
      await s.settle();
    },
    async flip(title) {
      const input = row().querySelector(`[data-focus-key="reach-tool:mcp__desk__${title}"]`);
      input.focus();
      input.click();
      await s.settle();
    },
    showTools() { row().querySelector('.ws-reach__toggle').click(); },
    groups: () => [...row().querySelectorAll('.ws-reach__group')].map((group) => [
      text(group.querySelector('.ws-reach__title')),
      [...group.querySelectorAll('.ws-reach__tool')].map((tool) => [text(tool.querySelector('code')), text(tool.querySelector('.ws-reach__by')), tool.querySelector('.ds-switch')?.checked ?? null]),
    ]),
    last: () => s.calls.filter(([kind]) => kind === 'setScope').at(-1)?.[1],
  };
}

test('one control per server: off, read only, as everywhere — named, native, and with what is left', async (t) => {
  const s = await open(t);
  const control = s.row().querySelector('.ws-reach__stops');
  assert.equal(control.getAttribute('role'), 'radiogroup');
  assert.equal(control.getAttribute('aria-label'), 'How far Desk reaches in this workspace');
  assert.deepEqual([...control.querySelectorAll('label')].map(text), ['Off', 'Read only', 'As everywhere']);
  assert.equal(s.picked(), 'all');
  assert.equal(s.left(), '', 'all on as everywhere needs no words');

  await s.pick('read');
  assert.deepEqual(s.last(), { root: ROOT, kind: 'mcpServers', names: ['desk'], scope: 'readOnly' });
  assert.equal(s.picked(), 'read');
  assert.equal(s.left(), 'Reads with 2 of 5 tools. New ones that may change something stay off.');
  assert.equal(s.chip(), 'Only reads here');
  const described = s.row().querySelector('.ws-reach__stops').getAttribute('aria-describedby');
  assert.equal(text(s.document.getElementById(described)), s.left(), 'the control is described by what it leaves');
  assert.equal(s.document.activeElement === s.stop('read'), true, 'the keyboard stays on the control');
  assert.equal(text(s.cell('mcp')).includes('Only reads here: Desk'), true, 'the overview of the page says it too');

  await s.pick('off');
  assert.equal(s.last().scope, 'offHere');
  assert.equal(s.left(), 'It comes back with its reading tools only.', 'off keeps what was chosen, and says so');
  await s.pick('all');
  assert.equal(s.last().scope, 'inherit');
  assert.deepEqual(s.scopes(), {}, 'as everywhere leaves nothing behind');
});

test('off everywhere has no control: it stays off until it is switched on here from its menu', async (t) => {
  const s = await open(t, { enabled: false });
  assert.equal(Boolean(s.row().querySelector('.ws-reach')), false);
  assert.equal(Boolean(s.row().querySelector('.ws-row__menu-btn')), true);
});

test('one that is on only here goes off with the base kit again, and all its tools are not *as everywhere*', async (t) => {
  const s = await open(t, { enabled: false, scopes: { [ROOT]: { mcpServers: { on: ['desk'], off: [] } } } });
  assert.deepEqual([...s.row().querySelectorAll('.ws-reach__stops label')].map(text), ['Off', 'Read only', 'All tools']);
  await s.pick('read');
  assert.equal(s.picked(), 'read');
  assert.deepEqual(scopeFor(s.scopes(), ROOT, 'mcpServers').on, ['desk'], 'still on here');
  await s.pick('all');
  assert.equal(s.last().scope, 'allTools');
  assert.equal(s.picked(), 'all');
  await s.pick('off');
  assert.equal(s.last().scope, 'follow');
});

test('one tool can be corrected, and taken back; what is off in the settings cannot be switched on here', async (t) => {
  const s = await open(t, { scopes: { [ROOT]: { mcpReadOnly: { desk: [] } } }, offEverywhere: ['jira_search'] });
  assert.equal(text(s.row().querySelector('.ws-reach__toggle')), 'Show 5 tools');
  assert.equal(s.row().querySelector('.ws-reach__toggle').getAttribute('aria-label'), 'Show 5 tools: Desk', 'named by what it shows, and whose');
  s.showTools();
  assert.equal(s.row().querySelector('.ws-reach__toggle').getAttribute('aria-expanded'), 'true');
  assert.deepEqual(s.groups(), [
    ['Reading tools: 1 of 1 on', [['jira_get_issue', '', true]]],
    ['May change something: 0 of 3 on', [['jira_add_comment', '', false], ['jira_delete_issue', '', false], ['jira_whatever', '', false]]],
    ['Off globally (1)', [['jira_search', '', null]]],
  ]);
  await s.flip('jira_whatever');
  assert.deepEqual(s.last(), { root: ROOT, kind: 'tools', names: ['mcp__desk__jira_whatever'], scope: 'reads' });
  assert.deepEqual(s.groups()[1], ['May change something: 1 of 3 on', [
    ['jira_add_comment', '', false], ['jira_delete_issue', '', false], ['jira_whatever', 'You said it only reads', true],
  ]], 'it stays where it was');
  assert.equal(s.left().startsWith('Reads with 2 of 5 tools.'), true);
  assert.equal(s.document.activeElement?.dataset.focusKey, 'reach-tool:mcp__desk__jira_whatever', 'the keyboard stays with the tool');
  await s.flip('jira_whatever');
  assert.equal(s.last().scope, 'readsNot');
  assert.equal(s.groups()[1][0], 'May change something: 0 of 3 on');
});

test('a tool switched off here keeps its own way back, whatever the control says', async (t) => {
  const s = await open(t, { scopes: { [ROOT]: { tools: { on: [], off: ['mcp__desk__jira_search'] } } } });
  assert.equal(s.left(), '4 of 5 tools are on here.');
  await s.pick('read');
  assert.equal(s.left().startsWith('Reads with 1 of 5 tools.'), true, 'read only adds nothing');
  await s.pick('all');
  assert.deepEqual(scopeFor(s.scopes(), ROOT, 'tools').off, ['mcp__desk__jira_search'], 'the choice about one tool is kept');
  s.showTools();
  assert.equal(s.groups()[0][0], 'Tools: 4 of 5 on');
  await s.flip('jira_search');
  assert.deepEqual(s.last(), { root: ROOT, kind: 'tools', names: ['mcp__desk__jira_search'], scope: 'inherit' });
});

test('what is left is said honestly: not connected', async (t) => {
  const last = await open(t, { scopes: { [ROOT]: { mcpReadOnly: { desk: [] } } }, connected: false });
  assert.equal(last.left(), 'Reads with 2 of 5 tools, as of the last connection. New ones that may change something stay off.');
});

test('what is left is said honestly: never connected', async (t) => {
  const never = await open(t, { scopes: { [ROOT]: { mcpReadOnly: { desk: [] } } }, connected: false, tools: [] });
  assert.equal(never.left(), 'How many tools that leaves is known once it has been connected.');
  assert.equal(Boolean(never.row().querySelector('.ws-reach__toggle')), false, 'no list of nothing');
});

test('what is left is said honestly: nothing reads', async (t) => {
  const none = await open(t, { scopes: { [ROOT]: { mcpReadOnly: { desk: [] } } }, tools: ['jira_add_comment', 'jira_whatever'] });
  assert.equal(none.left(), 'None of its 2 tools counts as reading or is on, so nothing of it is left here.');
});

test('a change that did not go through shows what still holds, and says so', async (t) => {
  const s = await open(t, {}, { fail: { ok: false, error: { key: 'workspacePage.menu.failed' } } });
  await s.pick('read');
  assert.equal(s.picked(), 'all', 'never the choice that was not made');
  assert.equal(s.note(), 'The change could not be made.');
});

test('German: Aus, Nur lesen, Wie überall', async (t) => {
  const s = await open(t, { scopes: { [ROOT]: { mcpReadOnly: { desk: [] } } } }, { locale: 'de' });
  assert.deepEqual([...s.row().querySelectorAll('.ws-reach__stops label')].map(text), ['Aus', 'Nur lesen', 'Wie überall']);
  assert.equal(s.left(), 'Liest mit 2 von 5 Werkzeugen. Neue, die etwas ändern könnten, bleiben aus.');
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
