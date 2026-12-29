'use strict';

// The preview's two lists of *Autonomy & safety* (#1691, #1696): this
// workspace's and the global one, through the real host and views, with main as
// a stand-in. What the sentence on the mode says is in autonomy-view.test.js.

const test = require('node:test');
const assert = require('node:assert/strict');
const { importRenderer, setupRendererDom } = require('./helpers/dom.js');

const { describeSecurityOverview } = require('../src/application/permissions/security-overview');

const grant = (id, more = {}) => ({
  id, chatId: 'chat-a', chatTitle: 'Release notes', current: true, tool: 'write_file_text', classes: ['write'], grantedAt: Date.UTC(2026, 8, 29, 12, 30),
  scope: { key: 'approval.sessionScope.targets', params: { tool: 'write_file_text', paths: `docs/${id}.md`, effectKeys: [] } }, ...more,
});

const RULES = [
  { id: 'c1', effect: 'allow', scope: 'workspace', root: '/ws', tool: 'shell_execute', riskClass: null, pathPattern: '**', command: 'npm test', cwd: 'web', networkDomains: ['seeds.example.org'] },
  { id: 'd1', effect: 'deny', scope: 'workspace', root: '/ws', tool: null, riskClass: 'write', pathPattern: 'docs/**' },
  { id: 'a1', effect: 'allow', scope: 'workspace', root: '/ws', tool: 'read_file_text', riskClass: null, pathPattern: '**' },
];

async function mount(t, source, { prepare = null } = {}) {
  const dom = setupRendererDom();
  const { setLocale } = await importRenderer('i18n.js');
  setLocale('en', { force: true });
  const { createFileViewHost } = await importRenderer('file-views', 'host.js');
  const s = {
    calls: [],
    settings: [],
    permissions: {
      workspaceMode: 'smart',
      platformCapabilities: { secureStorage: true },
      workspaceRules: RULES,
      globalRules: [{ id: 'g1', effect: 'allow', scope: 'global', root: null, tool: null, riskClass: 'read', pathPattern: '**' }],
    },
    overview: {
      platformCapabilities: { executionSandbox: true, secureStorage: true },
      sandbox: { status: 'ok', isolated: true },
      workspaces: [{ root: '/ws', sandboxOff: false }],
      global: {},
    },
    model: { base: 'p1', workspace: null },
    llm: {
      providers: [{ id: 'openai', defaultModel: 'gpt-5' }],
      presets: [
        { id: 'p1', providerId: 'openai', model: 'gpt-5', configured: true },
        { id: 'p2', providerId: 'openai', model: 'gpt-5-mini', configured: true },
      ],
    },
    releases: { available: true, paired: true, released: [] },
  };
  prepare?.(s);
  const note = (name, apply = () => {}) => async (...args) => {
    s.calls.push([name, ...args]);
    if (s.refuse) return { ok: false, error: 'no', code: 'cancelled' };
    apply(...args);
    return { ok: true };
  };
  const api = {
    getToolPermissionState: async () => s.permissions,
    getSandboxOverview: async () => s.overview,
    getChatConfiguration: async () => ({ tools: [{ name: 'write_file_text' }, { name: 'read_file_text' }], workspaceSettings: { defaultModel: s.model } }),
    getLLMState: async () => s.llm,
    remote: {
      getReleases: async () => s.releases,
      setReleased: note('phone', (root, on) => { s.releases = { ...s.releases, released: on ? [root] : [] }; }),
      onReleasesChanged: (callback) => { s.released = callback; return () => { s.released = null; }; },
    },
    developerMode: { get: async () => ({ on: false }) },
    setWorkspaceMode: note('mode', (mode) => { s.permissions = { ...s.permissions, workspaceMode: mode }; }),
    setWorkspaceSetting: note('setting', ({ value }) => { s.model = { ...s.model, workspace: value }; }),
    setWorkspaceSandbox: note('sandbox', (on) => { s.overview = { ...s.overview, workspaces: [{ root: '/ws', sandboxOff: !on }] }; }),
    getSecurityOverview: async () => describeSecurityOverview({
      root: '/ws', mode: s.permissions.workspaceMode, tools: [{ name: 'read_file_text', shortDescription: '', riskClasses: ['read'], available: true, disabled: false, mcpServer: null }],
      execution: { sandbox: { status: 'isolated', isolated: true, reason: '', platform: 'darwin' }, programAllowances: [] },
    }),
    revokeToolSessionGrant: note('revoke', (id) => { s.permissions = { ...s.permissions, sessionGrants: s.permissions.sessionGrants.filter((entry) => entry.id !== id) }; }),
    clearToolSessionGrants: note('revokeAll', () => { s.permissions = { ...s.permissions, sessionGrants: [] }; }),
    resetSandboxEverywhere: note('resetSandbox'),
    resetAllToolPermissions: note('resetAll'),
    addToolPermissionRule: note('add'),
    removeToolPermissionRule: note('remove', (id) => {
      const without = (rules) => rules.filter((rule) => rule.id !== id);
      s.permissions = { ...s.permissions, workspaceRules: without(s.permissions.workspaceRules), globalRules: without(s.permissions.globalRules) };
    }),
    onToolPermissionsChanged: () => () => {},
    readFile: async () => ({ content: '' }),
    writeFile: async () => ({ ok: true }),
    readKnowledgeFile: async (ref) => ({ content: '', size: 0, path: `/x/${ref.kind}-${ref.source}`, location: '' }),
    writeKnowledgeFile: async () => ({ ok: true }),
  };
  const host = createFileViewHost({
    api, getWorkspaceRoot: () => '/ws', openFile: async () => ({ ok: true }), openSettings: (request) => s.settings.push(request),
  });
  t.after(async () => {
    host.dispose();
    dom.cleanup();
    await dom.window.happyDOM.close();
  });
  s.$ = (selector) => document.querySelector(selector);
  s.$$ = (selector) => [...document.querySelectorAll(selector)];
  s.names = () => s.$$('.rule-entry__name').map((node) => node.textContent);
  s.row = (name) => s.$$('.rule-entry').find((node) => node.querySelector('.rule-entry__name').textContent === name);
  s.titles = () => s.$$('.rule-section__title').map((node) => node.textContent);
  s.words = (name) => s.row(name).querySelector('.rule-entry__desc')?.textContent;
  s.settle = async () => {
    for (let i = 0; i < 10; i += 1) await new Promise((resolve) => { setTimeout(resolve, 2); });
  };
  s.click = async (node) => { node.click(); await s.settle(); };
  await host.openKnowledge({ kind: 'settings', source, name: '' });
  await s.settle();
  return s;
}

const ALSO = 'Global allowances and blocks hold here as well';

test('the settings of the workspace: its values with a control each, then what is allowed and blocked', async (t) => {
  const s = await mount(t, 'workspace');
  assert.equal(s.$('.memory-view__title').textContent, 'Autonomy & safety in this workspace');
  assert.deepEqual(s.$$('.rule-section__title, .rule-entry__name').map((node) => node.textContent), [
    'Switches for this workspace', 'Default mode', 'Default model', 'Sandbox', 'Phone access',
    'Allowances and blocks of this workspace', ALSO, 'npm test', 'All calls of the class “Change”', 'Tool read_file_text',
  ], 'what is global stands with what is its own, not among the switches');
  assert.equal(s.words('npm test'), 'Allowed · in web · reaches seeds.example.org', 'a remembered command says which one it is');
  assert.equal(s.words('All calls of the class “Change”'), 'Blocked · docs/**');
  assert.equal(s.words('Tool read_file_text'), 'Allowed · all paths');
  assert.equal(s.row('Sandbox').querySelector('.ws-state').textContent, 'on, isolated');
});

test('what the mode means here is one sentence, and In detail a line for each kind of call (#1696)', async (t) => {
  const s = await mount(t, 'workspace');
  const sentence = () => s.$('.autonomy__sentence');
  assert.match(sentence().textContent, /^In this workspace, Snotra reads without asking/);
  assert.equal(s.$('.autonomy__rows') === null, true);
  const toggle = () => sentence().querySelector('button');
  assert.deepEqual([toggle().textContent, toggle().getAttribute('aria-expanded')], ['In detail', 'false']);
  toggle().focus();
  await s.click(toggle());
  assert.deepEqual([toggle().textContent, toggle().getAttribute('aria-expanded')], ['Show less', 'true']);
  assert.equal(document.activeElement === toggle(), true, 'the keyboard stays');
  assert.equal(s.$$('.autonomy__row').length, 6);
  assert.match(s.$('.autonomy__row').textContent, /^ReadRuns/);
  await s.click(s.$('.default-mode input[value="ask-all"]'));
  assert.match(s.$('.autonomy__row').textContent, /^ReadAsks/, 'another mode, unfolded still');
  await s.click(toggle());
  assert.equal(s.$('.autonomy__rows') === null, true);
});

test('the global allowances and blocks are one line with a lock, and the way to them', async (t) => {
  const s = await mount(t, 'workspace');
  assert.equal(s.words(ALSO), '1 rule');
  assert.equal(s.row(ALSO).querySelector('input, .memory-item__forget') === null, true);
  await s.click(s.row(ALSO).querySelector('.rule-entry__link'));
  assert.equal(s.$('.memory-view__title').textContent, 'Autonomy & safety in every workspace');
  const none = await mount(t, 'workspace', { prepare: (state) => { state.permissions.globalRules = []; } });
  assert.equal(none.names().includes(ALSO), false);
});

test('what was allowed for one chat: by chat, revoked one by one or all at once (#447, #1696)', async (t) => {
  const s = await mount(t, 'workspace', { prepare: (state) => {
    state.permissions.sessionGrants = [grant('bg', { chatId: 'chat-b', chatTitle: 'Tree filter', current: false }), grant('one'), grant('two')];
  } });
  assert.equal(s.titles().at(-1), 'Session allowances');
  const grants = () => s.$$('.rule-entry').slice(-s.permissions.sessionGrants.length);
  assert.match(grants()[0].textContent, /docs\/one\.md.*Release notes · open chat · .*granted at /i, 'the open chat first');
  assert.match(grants()[2].textContent, /docs\/bg\.md.*Tree filter · running in the background/);
  await s.click(grants()[0].querySelector('[aria-label^="Revoke: "]'));
  assert.deepEqual(s.calls, [['revoke', 'one']]);
  assert.match(s.$('.memory-view__notice').textContent, /next identical call asks again/);
  await s.click(s.$('[data-focus-key="grants:all"]'));
  assert.deepEqual(s.calls.at(-1), ['revokeAll']);
  assert.equal(s.titles().includes('Session allowances'), false, 'nothing left, nothing said');
  assert.match(s.$('.memory-view__notice').textContent, /All session allowances revoked/);
  const single = await mount(t, 'workspace', { prepare: (state) => { state.permissions.sessionGrants = [grant('one')]; } });
  assert.equal(single.$('[data-focus-key="grants:all"]') === null, true, 'for one there is no all');
});

test('below it stands what the sandbox always does; settings that were not signed are said on top', async (t) => {
  const s = await mount(t, 'workspace', { prepare: (state) => { state.permissions.integrity = 'invalid'; } });
  assert.match(s.$('.list-notes').textContent, /What the sandbox always does.*Always closed.*Always open.*Not covered.*On this computer/);
  assert.notEqual(s.$('.memory-view__blocked')?.textContent ?? '', '');
  const without = await mount(t, 'workspace', { prepare: (state) => { state.overview.platformCapabilities.executionSandbox = false; } });
  assert.doesNotMatch(without.$('.list-notes').textContent, /Always closed/);
});

test('the mode is picked in its row; declined in the system dialog it stays as it was', async (t) => {
  const s = await mount(t, 'workspace');
  const checked = () => s.$('.default-mode input:checked').value;
  assert.equal(checked(), 'smart');
  const [other] = s.$$('.default-mode input').filter((node) => !node.checked && node.value !== 'auto');
  other.focus();
  await s.click(other);
  assert.deepEqual(s.calls, [['mode', other.value]]);
  assert.equal(checked(), other.value);
  assert.equal(document.activeElement === s.$(`.default-mode input[value="${other.value}"]`), true, 'the keyboard stays');
  s.refuse = true;
  await s.click(s.$('.default-mode input[value="auto"]'));
  assert.equal(checked(), other.value);
  assert.equal(s.$('.memory-view__notice').textContent, '', 'a dialog the user closed is no failure');
});

test('the model is picked from those set up; the first entry goes back to the one chosen last', async (t) => {
  const s = await mount(t, 'workspace');
  const select = () => s.$('.list-choice__select');
  assert.deepEqual([...select().options].map((node) => node.textContent), ['The one chosen last (gpt-5)', 'gpt-5', 'gpt-5-mini']);
  const pick = async (value) => {
    select().value = value;
    select().dispatchEvent(new window.Event('change', { bubbles: true }));
    await s.settle();
  };
  await pick('p2');
  assert.equal(select().value, 'p2');
  await pick('');
  assert.deepEqual(s.calls.map(([, request]) => request.value), ['p2', null]);
  assert.equal(select().value, '');
});

test('a model that is gone says so on top; without any there is the way to set one up', async (t) => {
  const s = await mount(t, 'workspace', { prepare: (state) => { state.model = { base: 'p1', workspace: 'old', workspaceUsable: false }; } });
  assert.equal(s.names()[0], 'Default model');
  assert.ok(s.row('Default model').querySelector('.rule-entry__alert'));
  assert.equal(s.$('.list-choice__select').value, 'gone');
  const none = await mount(t, 'workspace', { prepare: (state) => { state.model = { base: null, workspace: null }; state.llm = { providers: [], presets: [] }; } });
  await none.click(none.row('Default model').querySelector('.rule-entry__link'));
  assert.deepEqual(none.settings, [{ menu: 'settings.models', panel: 'models' }]);
});

test('sandbox and phone are switches; off, the sandbox says what that means', async (t) => {
  const s = await mount(t, 'workspace');
  await s.click(s.row('Sandbox').querySelector('.ds-switch'));
  await s.click(s.row('Phone access').querySelector('.ds-switch'));
  assert.deepEqual(s.calls, [['sandbox', false, '/ws'], ['phone', '/ws', true]]);
  assert.equal(s.row('Sandbox').querySelector('.ws-state--warning').textContent, 'off, not isolated');
  assert.equal(s.words('Sandbox'), 'Commands and Python run with your full rights.');
  assert.equal(s.row('Phone access').querySelector('.ds-switch').checked, true);
  // Closed again from the settings: the open list follows.
  s.releases = { ...s.releases, released: [] };
  s.released();
  await s.settle();
  assert.equal(s.row('Phone access').querySelector('.ds-switch').checked, false);
});

test('without a sandbox there is nothing to switch, and without encryption it cannot be switched off', async (t) => {
  const none = await mount(t, 'workspace', { prepare: (state) => { state.overview.platformCapabilities.executionSandbox = false; state.releases = { available: false }; } });
  assert.equal(none.row('Sandbox').querySelector('.ds-switch'), null);
  assert.match(none.words('Sandbox'), /has no sandbox/);
  assert.equal(Boolean(none.row('Phone access')), false);
  const locked = await mount(t, 'workspace', { prepare: (state) => { state.overview.platformCapabilities.secureStorage = false; } });
  assert.equal(locked.row('Sandbox').querySelector('.ds-switch').disabled, true);
});

test('a rule that is removed can be brought back; a command cannot, so it is asked about', async (t) => {
  const s = await mount(t, 'workspace');
  const bin = (name) => s.row(name).querySelector('.memory-item__forget');
  await s.click(bin('All calls of the class “Change”'));
  assert.deepEqual(s.calls.pop(), ['remove', 'd1']);
  await s.click(s.$('.memory-view__notice button'));
  assert.deepEqual(s.calls.pop(), ['add', { effect: 'deny', scope: 'workspace', tool: null, riskClass: 'write', pathPattern: 'docs/**' }]);
  await s.click(bin('npm test'));
  assert.equal(s.calls.length, 0, 'asked first');
  await s.click(s.$('.rule-entry__ask button'));
  assert.deepEqual(s.calls.pop(), ['remove', 'c1']);
  assert.equal(s.$('.memory-view__notice button'), null);
});

test('hidden characters of a remembered command are shown', async (t) => {
  const s = await mount(t, 'workspace', { prepare: (state) => { state.permissions.workspaceRules = [{ ...RULES[0], command: 'ls \u202egnp.exe' }]; } });
  assert.equal(s.names().at(-1).includes('\u202e'), false);
});

test('a rule is added where the list stands, and the keyboard comes back', async (t) => {
  for (const [source, scope] of [['workspace', 'workspace'], ['user', 'global']]) {
    const s = await mount(t, source);
    await s.click(s.$('[data-focus-key="add:rules"]'));
    const dialog = s.$('.ws-rule-dialog');
    assert.match(dialog.querySelector('.ws-rule-dialog__intro').textContent, source === 'user' ? /every workspace, on top/ : /in ws only/);
    dialog.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    await s.settle();
    assert.equal(s.calls.at(-1)[0], 'add');
    assert.equal(s.calls.at(-1)[1].scope, scope);
    assert.equal(s.$('.ws-rule-dialog'), null);
    assert.equal(document.activeElement === s.$('[data-focus-key="add:rules"]'), true);
  }
});

test('the global list: the rules of every workspace, asked about before they go, and the ways to start over (#1696)', async (t) => {
  const s = await mount(t, 'user');
  assert.deepEqual(s.names(), ['All calls of the class “Read”', 'Reset the sandbox everywhere', 'Reset all permissions']);
  assert.equal(s.$('.memory-view__page input') === null, true, 'nothing to switch here');
  await s.click(s.row('All calls of the class “Read”').querySelector('.memory-item__forget'));
  assert.equal(s.calls.length, 0);
  await s.click(s.$('.rule-entry__ask button'));
  assert.deepEqual(s.calls.pop(), ['remove', 'g1']);
  assert.equal(s.$('.rule-section__empty').textContent, 'None yet.');

  const reset = (name) => s.click(s.row(name).querySelector('.rule-entry__link'));
  s.refuse = true;
  await reset('Reset all permissions');
  assert.equal(s.$('.memory-view__notice').textContent.includes('Reset.'), false, 'the system dialog was closed: nothing was reset');
  assert.equal(s.$('.memory-view__notice').classList.contains('is-error'), false);
  s.refuse = false;
  await reset('Reset the sandbox everywhere');
  assert.equal(s.$('.memory-view__notice').textContent, 'Reset.');
  await reset('Reset all permissions');
  assert.deepEqual(s.calls.map(([name]) => name), ['resetAll', 'resetSandbox', 'resetAll']);
});
