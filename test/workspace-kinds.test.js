'use strict';

// The kinds everything in a workspace is sorted by (#1681): one order for the
// kit, the field and the names in the settings, and what a kind says where
// something needs a look. How the kit draws it is tested in kit-panel-dom.test.js.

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
