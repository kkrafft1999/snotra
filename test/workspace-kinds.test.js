'use strict';

// The kinds everything in a workspace is sorted by (#1681): one order for the
// kit, the field and the names in the settings, and what a kind says in few
// words. How the kit draws it is tested in kit-panel-dom.test.js.

const test = require('node:test');
const assert = require('node:assert/strict');
const { importRenderer, setupRendererDom } = require('./helpers/dom.js');
const contracts = require('../src/shared/contracts');

const { FURNISHING_KINDS, WORKSPACE_KINDS, furnishingKindOfTool, isNamedTool, workspaceKindOf } = contracts;

test('every furnishing kind belongs to exactly one kind, in the order of the graphic', () => {
  assert.deepEqual(WORKSPACE_KINDS.map((kind) => kind.id),
    ['memory', 'rules', 'skill', 'files', 'shell', 'web', 'mcp', 'image', 'chats', 'settings']);
  const symbols = WORKSPACE_KINDS.flatMap((kind) => kind.symbols);
  assert.deepEqual([...symbols].sort(), [...Object.values(FURNISHING_KINDS)].sort());
  assert.equal(new Set(symbols).size, symbols.length);
  for (const [symbol, kind] of [['agents', 'rules'], ['program', 'shell'], ['host', 'shell'], ['env', 'shell'], ['folder', 'files'], ['phone', 'settings']]) {
    assert.equal(workspaceKindOf(symbol), kind);
  }
  assert.equal(workspaceKindOf('sofa'), null);
});

test('a built-in tool goes to its kind; one nobody named works on files under its own name', () => {
  assert.equal(workspaceKindOf(furnishingKindOfTool('run_python')), 'shell');
  assert.equal(workspaceKindOf(furnishingKindOfTool('view_image')), 'image');
  assert.equal(workspaceKindOf(furnishingKindOfTool('search_chats')), 'chats');
  assert.equal(workspaceKindOf(furnishingKindOfTool('delegate_task')), 'files');
  assert.deepEqual([isNamedTool('fetch_url'), isNamedTool('delegate_task'), isNamedTool(null)], [true, false, false]);
});

async function view(t) {
  const dom = setupRendererDom();
  t.after(dom.cleanup);
  t.after(() => dom.window.happyDOM.close());
  const { setLocale } = await importRenderer('i18n.js');
  setLocale('en', { force: true });
  return {
    ...await importRenderer('utils', 'workspace-kind-view.js'),
    ...await importRenderer('utils', 'workspace-kind-words.js'),
  };
}

const row = (symbol, name, scope, kind = 'on', extra = {}) => ({
  id: `${symbol}:${name}`, symbol, name, scope, state: { kind, text: kind }, differs: scope === 'here' || scope === 'offHere', ...extra,
});
const kindOf = (id, rows, column = 'demand') => ({ id, column, sections: [{ id, rows }] });
const many = (count, make) => Array.from({ length: count }, (_, i) => make(i + 1));

test('what is different is named while it is little and counted when it is much', async (t) => {
  const { differencesOf } = await view(t);
  assert.deepEqual(differencesOf(kindOf('mcp', [row('mcp', 'Tickets', 'here'), row('mcp', 'Wiki', 'offHere', 'off'), ...many(3, (i) => row('mcp', `s${i}`, 'everywhere'))])),
    ['Only here: Tickets', 'Off here: Wiki']);
  assert.deepEqual(differencesOf(kindOf('skill', [...many(9, (i) => row('skill', `a${i}`, 'here')), ...many(4, (i) => row('skill', `b${i}`, 'offHere', 'off'))])),
    ['Only here: 9 skills', 'Off here: 4 skills']);
  assert.deepEqual(differencesOf(kindOf('shell', [row('program', 'git', 'here'), row('host', 'a', 'here'), row('host', 'b', 'here'), row('shell', 'Run commands', 'everywhere', 'on', { tool: true })])),
    ['Only here: 1 program, 2 hosts']);
  assert.deepEqual(differencesOf(kindOf('mcp', [{ ...row('mcp', 'Desk', 'everywhere'), readsOnly: true, differs: true }])), ['Only reads here: Desk']);
  assert.deepEqual(differencesOf(kindOf('settings', [row('mode', 'Default mode', 'here'), row('sandbox', 'Sandbox', 'everywhere')], 'settings')), ['Mode: on']);
  assert.deepEqual(differencesOf(kindOf('web', [row('web', 'Search the web', 'everywhere')])), []);
});

test('with every kind different, each still says something of its own', async (t) => {
  const { differencesOf } = await view(t);
  const words = [
    kindOf('memory', [row('memory', 'Facts of this folder', 'here', 'on', { count: 24 })]),
    kindOf('rules', many(12, (i) => row('rules', `r${i}`, 'here'))),
    kindOf('agents', [row('agents', 'AGENTS.md', 'here')]),
    kindOf('files', [row('folder', '../x', 'here')]),
    kindOf('web', [row('web', 'Search the web', 'offHere', 'off', { tool: true })]),
    kindOf('chats', [row('chats', 'Read chats of other workspaces', 'here', 'on', { tool: true })]),
  ].map((kind) => differencesOf(kind).join());
  assert.equal(words.every(Boolean), true);
  assert.equal(new Set(words).size, words.length, words.join(' | '));
});

test('a missing key is something to set up, a missing program something broken', async (t) => {
  const { attentionOf } = await view(t);
  assert.equal(attentionOf([row('web', 'Search the web', 'everywhere', 'attention', { tool: true, unset: true })]), '');
  assert.equal(attentionOf([row('web', 'Search the web', 'everywhere')]), '');
  const gone = attentionOf([row('program', 'glab', 'here', 'attention'), row('program', 'git', 'here', 'attention')]);
  assert.match(gone, /^glab: attention/);
  assert.match(gone, /1/, 'and how many more');
});

test('whether a kind asks first follows the mode new chats start in', async (t) => {
  const { kindMarks } = await view(t);
  assert.deepEqual(kindMarks('web', 'smart'), ['asks', 'network']);
  assert.deepEqual(kindMarks('web', 'auto'), ['network']);
  assert.deepEqual([kindMarks('files', 'smart'), kindMarks('files', 'ask-all')], [[], ['asks']]);
  assert.deepEqual(kindMarks('shell', undefined), ['asks'], 'an unknown mode is Smart, as in main');
  assert.deepEqual(kindMarks('memory', 'ask-all'), []);
});
