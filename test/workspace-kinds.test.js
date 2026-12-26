'use strict';

// The kinds everything in a workspace is sorted by (#1681): one order for the
// workspace page, the overview of all workspaces and the settings, and what a
// kind says in the complete view. How the page draws it is tested in
// workspace-page-dom.test.js.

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
const kindOf = (id, rows, patch = {}) => ({ id, symbol: id, sections: [{ id, rows }], failed: false, ...patch });
const many = (count, make) => Array.from({ length: count }, (_, i) => make(i + 1));

test('what is different is named while it is little and counted when it is much; the rest is one number', async (t) => {
  const { describeCell } = await view(t);
  const few = describeCell(kindOf('mcp', [row('mcp', 'Tickets', 'here'), row('mcp', 'Wiki', 'offHere', 'off'), ...many(3, (i) => row('mcp', `s${i}`, 'everywhere'))]));
  assert.deepEqual([few.here, few.offHere, few.rest], ['Only here: Tickets', 'Off here: Wiki', '3 as everywhere']);
  assert.equal(few.look, 'own');

  const much = describeCell(kindOf('skill', [...many(9, (i) => row('skill', `a${i}`, 'here')), ...many(4, (i) => row('skill', `b${i}`, 'offHere', 'off')), ...many(38, (i) => row('skill', `c${i}`, 'everywhere'))]));
  assert.deepEqual([much.here, much.offHere, much.rest], ['Only here: 9 skills', 'Off here: 4 skills', '38 as everywhere']);

  const commands = describeCell(kindOf('shell', [row('program', 'git', 'here'), row('host', 'a', 'here'), row('host', 'b', 'here'), row('shell', 'Run commands', 'everywhere', 'on', { tool: true })]));
  assert.equal(commands.here, 'Only here: 1 program, 2 hosts');
  assert.deepEqual(commands.extra, ['program', 'host'], 'their objects stand beside the kind\'s own');
});

test('with every kind different, each still says something of its own', async (t) => {
  const { describeCell } = await view(t);
  const cells = [
    kindOf('memory', [row('memory', 'Facts of this folder', 'here', 'on', { count: 24 })]),
    kindOf('rules', many(12, (i) => row('rules', `r${i}`, 'here'))),
    kindOf('agents', [row('agents', 'AGENTS.md', 'here')]),
    kindOf('files', [row('folder', '../x', 'here')]),
    kindOf('web', [row('web', 'Search the web', 'offHere', 'off', { tool: true })]),
    kindOf('chats', [row('chats', 'Read chats of other workspaces', 'here', 'on', { tool: true })]),
  ].map(describeCell);
  assert.equal(cells.every((cell) => cell.differs), true);
  const words = cells.map((cell) => cell.here || cell.offHere);
  assert.equal(new Set(words).size, cells.length, words.join(' | '));
});

test('a kind is struck through only when nothing of it is left here, and pale when nothing of it is on anywhere', async (t) => {
  const { describeCell } = await view(t);
  const look = (...rows) => describeCell(kindOf('mcp', rows)).look;
  assert.equal(look(row('mcp', 'a', 'offHere', 'off'), row('mcp', 'b', 'everywhere')), 'base', 'one of two is off here');
  assert.equal(look(row('mcp', 'a', 'offHere', 'off')), 'offHere');
  assert.equal(look(row('mcp', 'a', 'everywhere', 'off')), 'off');
  assert.equal(look(), 'off');
  assert.equal(describeCell(kindOf('mcp', [])).rest, 'None yet');
});

test('a missing key is something to set up, a missing program something broken; a failed read says neither', async (t) => {
  const { describeCell } = await view(t);
  const key = describeCell(kindOf('web', [row('web', 'Search the web', 'everywhere', 'attention', { tool: true, unset: true })]));
  assert.equal(key.attention.broken, false);
  const gone = describeCell(kindOf('shell', [row('program', 'glab', 'here', 'attention'), row('program', 'git', 'here', 'attention')]));
  assert.equal(gone.attention.broken, true);
  assert.match(gone.attention.text, /^glab: attention/);
  assert.match(gone.attention.text, /1/, 'and how many more');
  assert.equal(describeCell(kindOf('rules', [], { failed: true })).rest, '', 'not "none"');
});

test('the names of what is off end in a number once there are too many', async (t) => {
  const { describeCell } = await view(t);
  const cell = describeCell(kindOf('skill', many(60, (i) => row('skill', `a-skill-with-a-name-${i}`, 'everywhere', 'off'))));
  assert.equal(cell.offNames.shown.length + cell.offNames.more, 60);
  assert.equal(cell.offNames.shown.length < 12, true);
  assert.equal(describeCell(kindOf('mcp', [row('mcp', 'a', 'everywhere', 'off')])).offNames, null, 'skills alone');
});

test('a short list keeps no headings, a fixed one its order', async (t) => {
  const { arrangeSection, createPlaces } = await view(t);
  const rows = [row('mode', 'Mode', 'everywhere'), row('model', 'Model', 'here')];
  const order = (section) => arrangeSection(section, createPlaces());
  assert.deepEqual(order({ id: 'x', rows }).parts.flatMap((part) => part.rows).map((entry) => entry.name), ['Model', 'Mode'], 'what differs comes first');
  assert.deepEqual(order({ id: 'x', fixed: true, rows }).parts.flatMap((part) => part.rows).map((entry) => entry.name), ['Mode', 'Model']);
  assert.equal(order({ id: 'x', rows }).divided, false);
});

test('whether a kind asks first follows the mode new chats start in', async (t) => {
  const { kindMarks } = await view(t);
  assert.deepEqual(kindMarks('web', 'smart'), ['asks', 'network']);
  assert.deepEqual(kindMarks('web', 'auto'), ['network']);
  assert.deepEqual([kindMarks('files', 'smart'), kindMarks('files', 'ask-all')], [[], ['asks']]);
  assert.deepEqual(kindMarks('shell', undefined), ['asks'], 'an unknown mode is Smart, as in main');
  assert.deepEqual(kindMarks('memory', 'ask-all'), []);
});
