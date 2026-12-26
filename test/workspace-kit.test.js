'use strict';

// Where a workspace's switches start (#1696): moved once out of the settings
// for every workspace, and taken over from the last one by a new workspace.

const test = require('node:test');
const assert = require('node:assert/strict');
const { kitIntoWorkspaces, openWorkspaceKit, inheritedScope, isUntouched } = require('../src/shared/contracts/workspace-kit');
const { effectiveDisabledToolNames } = require('../src/shared/contracts/workspace-scopes');
const { NO_WORKSPACE, withWorkspaceKnowledge } = require('../src/shared/contracts/workspace-settings');
const { normalizeUiPrefs } = require('../src/shared/contracts/settings');

const A = '/work/a';
const B = '/work/b';
const NEW = '/work/new';

/** What the user had before: a few things off for everyone, one workspace that differs. */
const before = () => normalizeUiPrefs({
  disabledTools: ['web_search', 'read_chats', 'mcp__jira__delete_issue'],
  shellExecutionEnabled: true,
  rulesUserEnabled: false,
  memorySelfEnabled: false,
  workspaceScopes: { [B]: { tools: { on: ['web_search'], off: ['generate_image', 'shell_execute'] } } },
});
const off = (prefs, root) => effectiveDisabledToolNames(prefs, root).filter((name) => !name.startsWith('mcp__')).sort();
const moved = (prefs = before(), known = {}) => normalizeUiPrefs(kitIntoWorkspaces(prefs, { roots: [A, B], last: A, globalRuleKeys: ['user-snotra:commits'], ...known }));

test('in every known workspace the same is on as before', () => {
  const now = moved();
  for (const root of [A, B]) assert.deepEqual(off(now, root), off(before(), root), root);
  // Nothing is off for everyone any more but what is granted per workspace.
  assert.deepEqual(now.disabledTools.filter((name) => !name.startsWith('mcp__')), ['read_chats']);
  assert.equal(now.shellExecutionEnabled, false);
  // Which tools a server offers at all stays with the server.
  assert.ok(now.disabledTools.includes('mcp__jira__delete_issue'));
});

test('the switches over the knowledge move too; global rules that were off go out of use', () => {
  const now = moved();
  assert.equal(withWorkspaceKnowledge(now, A).memorySelfEnabled, false);
  assert.equal(now.memorySelfEnabled, true, 'nobody reads it for everyone any more');
  assert.equal(now.rulesUserEnabled, true);
  assert.deepEqual(now.disabledRules, ['user-snotra:commits']);
});

test('it happens once', () => {
  const now = moved();
  assert.equal(kitIntoWorkspaces(now, { roots: [A, B, NEW], last: B }), now);
});

test('a new workspace starts with the switches of the last one, and never with what runs commands', () => {
  const now = normalizeUiPrefs(openWorkspaceKit(moved(), NEW));
  assert.deepEqual(off(now, NEW), ['read_chats', 'run_python', 'shell_execute', 'web_search']);
  assert.equal(withWorkspaceKnowledge(now, NEW).memorySelfEnabled, false);
  assert.deepEqual(now.workspaceKit.fresh, { root: NEW, like: A });
  assert.equal(isUntouched(now, NEW), true);
  // Opened again it keeps what it has.
  const changed = { ...now, workspaceScopes: { ...now.workspaceScopes, [NEW]: { tools: { on: [], off: [] } } } };
  assert.deepEqual(off(normalizeUiPrefs(openWorkspaceKit(changed, NEW)), NEW), ['read_chats', 'run_python', 'shell_execute']);
});

test('a known workspace that differs in nothing is not taken for a new one', () => {
  const plain = normalizeUiPrefs(kitIntoWorkspaces(normalizeUiPrefs({}), { roots: [A, B], last: B }));
  const now = openWorkspaceKit(openWorkspaceKit(plain, B), A);
  assert.equal(now.workspaceKit.fresh, undefined);
  assert.equal(now.workspaceKit.last, A);
});

test('what is passed on: what is left out, the knowledge, the search provider — no grant, file, model or mode', () => {
  const scope = {
    tools: { on: ['shell_execute'], off: ['web_search'] },
    mcpServers: { on: ['jira'], off: ['wiki'] },
    settings: { memorySelfEnabled: false, webSearchProvider: 'perplexity', pythonInterpreterPath: './.venv/bin/python', defaultModelId: 'p1' },
  };
  assert.deepEqual(inheritedScope({ [A]: scope }, A), {
    tools: { on: [], off: ['web_search'] },
    mcpServers: { on: [], off: ['wiki'] },
    settings: { memorySelfEnabled: false, webSearchProvider: 'perplexity' },
  });
  assert.equal(inheritedScope({ [A]: { tools: { on: ['shell_execute'], off: [] } } }, A), null);
});

test('without a folder the switches of the last workspace hold', () => {
  const now = normalizeUiPrefs(openWorkspaceKit(openWorkspaceKit(moved(), A), null));
  assert.ok(now.workspaceScopes[NO_WORKSPACE].tools.off.includes('web_search'));
  assert.deepEqual(off(now, null), ['read_chats', 'run_python', 'shell_execute', 'web_search']);
});
