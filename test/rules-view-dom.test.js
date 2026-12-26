'use strict';

// A level's rules in the preview (#1691, #1696), through the real host and
// view, with main as a stand-in: the workspace's list with its switches on
// top, the global one, and `AGENTS.md` as the first entry of both. What the
// review says and the last changes are in knowledge-hints-dom.test.js.

const test = require('node:test');
const assert = require('node:assert/strict');
const { importRenderer, setupRendererDom } = require('./helpers/dom.js');

const rule = (source, name, more = {}) => ({ source, name, key: `${source}:${name}`, path: `~/.snotra/rules/${name}.md`, description: `About ${name}.`, on: true, ...more });
const agentsFile = (source, path, more = {}) => ({ source, path, key: source, on: true, description: `About ${source}.`, covert: [], ...more });

async function mount(t, source, { prepare = null } = {}) {
  const dom = setupRendererDom();
  const { setLocale } = await importRenderer('i18n.js');
  setLocale('en', { force: true });
  const { createFileViewHost } = await importRenderer('file-views', 'host.js');
  const s = {
    calls: [],
    saved: 0,
    reads: 0,
    levels: {
      workspace: { level: 'workspace', enabled: true, files: [rule('workspace', 'units'), rule('workspace', 'beds', { on: false })] },
      user: { level: 'user', enabled: true, enabledHere: true, files: [rule('user-snotra', 'tone'), rule('user-snotra', 'mails')] },
    },
    agents: { enabled: true, enabledHere: true, files: [], found: [agentsFile('workspace-agents', 'AGENTS.md'), agentsFile('user-snotra', '~/.snotra/AGENTS.md')] },
    more: {},
  };
  prepare?.(s);
  const note = (name, apply = () => {}) => async (...args) => { s.calls.push([name, ...args]); return { ok: true, ...apply(...args) }; };
  const levelOf = (from) => s.levels[from === 'workspace' ? 'workspace' : 'user'];
  const api = {
    readFile: async () => ({ content: '' }),
    writeFile: async () => ({ ok: true }),
    getKnowledgeState: async () => { s.reads += 1; return structuredClone({ workspaceRoot: '/ws', rules: Object.values(s.levels), agents: s.agents, journal: [], hints: [], ...s.more }); },
    readKnowledgeFile: async (ref) => (ref.kind === 'rules'
      ? { content: '', size: 0, path: `/x/${ref.source}/rules`, location: ref.source === 'user' ? '~/.snotra/rules' : '.agents/rules' }
      : { content: 'text', size: 4, path: `/x/${ref.kind}/${ref.name}.md`, location: ref.kind === 'agents' ? '~/.snotra/AGENTS.md' : `~/.snotra/rules/${ref.name}.md` }),
    writeKnowledgeFile: async () => ({ ok: true }),
    setRuleSwitch: note('switch', ({ key, enabled }) => { for (const level of Object.values(s.levels)) for (const file of level.files) if (file.key === key) file.on = enabled; }),
    deleteRuleFile: note('delete', (file) => { const level = levelOf(file.source); level.files = level.files.filter((entry) => entry.name !== file.name); return { text: 'kept' }; }),
    restoreRuleFile: note('restore', (file) => { levelOf(file.source).files.push(rule(file.source, file.name)); }),
    newRuleFile: note('newRule'),
    setInstructionsSwitch: note('agents', ({ key, enabled }) => { s.agents.found.find((file) => file.key === key).on = enabled; }),
    newInstructions: note('newAgents'),
    deleteInstructions: note('deleteAgents', ({ source: from }) => { s.agents.found = s.agents.found.filter((file) => file.source !== from); }),
    setWorkspaceSetting: note('setting', ({ key, value }) => {
      if (key === 'rulesUserEnabled') s.levels.user.enabledHere = value ?? s.levels.user.enabled;
      if (key === 'rulesWorkspaceEnabled') s.levels.workspace.enabledHere = true;
    }),
    moveSystemPrompt: note('prompt'),
  };
  const host = createFileViewHost({
    api,
    getWorkspaceRoot: () => '/ws',
    openFile: async () => ({ ok: true }),
    openSettings: () => {},
    onKnowledgeSaved: () => { s.saved += 1; },
  });
  t.after(async () => {
    host.dispose();
    dom.cleanup();
    await dom.window.happyDOM.close();
  });
  s.$ = (selector) => document.querySelector(selector);
  s.$$ = (selector) => [...document.querySelectorAll(selector)];
  s.names = () => s.$$('.rule-entry__name').map((node) => node.textContent);
  /** What stands under each heading, in order: `[heading, names]`. */
  s.sections = () => s.$$('.rule-section__title').map((title) => {
    let list = title.nextElementSibling;
    while (list && !list.matches('.memory-view__list, .rule-section__empty')) list = list.nextElementSibling;
    return [title.textContent, [...list.querySelectorAll('.rule-entry__name')].map((node) => node.textContent)];
  });
  s.row = (name) => s.$$('.rule-entry').find((node) => node.querySelector('.rule-entry__name').textContent === name);
  s.press = async (scope, label) => {
    [...scope.querySelectorAll('button')].find((node) => node.textContent === label || node.getAttribute('aria-label') === label).click();
    await s.settle();
  };
  s.settle = async () => {
    for (let i = 0; i < 10; i += 1) await new Promise((resolve) => { setTimeout(resolve, 2); });
  };
  await host.openKnowledge({ kind: 'rules', source, name: '' });
  await s.settle();
  return s;
}

test('the global list names the level and its folder, AGENTS.md first, and has nothing to switch', async (t) => {
  const s = await mount(t, 'user');
  assert.equal(s.$('#preview-filename').textContent, 'Global rules');
  assert.equal(s.$('#preview-location').textContent, '~/.snotra/rules');
  assert.deepEqual(s.names(), ['AGENTS.md', 'tone', 'mails']);
  assert.equal(s.$('.memory-view__page input') === null, true, 'what stands here holds');
  assert.deepEqual(s.$$('.memory-view__add').map((node) => node.textContent), ['Add rule'], 'one AGENTS.md per place');
});

test('the workspace\'s list: its switches on top, what is its own, then what is not used', async (t) => {
  const s = await mount(t, 'workspace');
  assert.deepEqual(s.sections(), [
    ['Switches for this workspace', ['Use the global rules']],
    ['Rules of this workspace', ['AGENTS.md', 'units']],
    ['Not used', ['beds']],
  ]);
  assert.equal(s.$$('.rule-entry input').length, 1, 'only the switch is one');
  await s.press(s.row('beds'), 'Add');
  assert.deepEqual(s.calls, [['switch', { key: 'workspace:beds', enabled: true }]]);
  assert.deepEqual(s.sections().at(-1), ['Rules of this workspace', ['AGENTS.md', 'units', 'beds']]);
});

test('the global rules are used as a whole or not at all; as everywhere, the workspace keeps no value', async (t) => {
  const s = await mount(t, 'workspace');
  const row = () => s.row('Use the global rules');
  const input = () => row().querySelector('input');
  assert.equal(input().getAttribute('aria-label'), 'Use the global rules');
  assert.equal(row().querySelector('.rule-entry__desc').textContent, 'AGENTS.md · 2 rules');
  const reads = s.reads;
  input().focus();
  input().click();
  await s.settle();
  assert.deepEqual(s.calls, [['setting', { root: '/ws', key: 'rulesUserEnabled', value: false }]]);
  assert.equal(s.reads > reads, true, 'read anew');
  assert.equal(s.saved, 1, 'and the kit hears of it');
  assert.equal(input().checked, false);
  assert.equal(document.activeElement === input(), true, 'the keyboard stays');
  assert.match(row().querySelector('.rule-entry__desc').textContent, /^Off\./);
  input().click();
  await s.settle();
  assert.deepEqual(s.calls.at(-1), ['setting', { root: '/ws', key: 'rulesUserEnabled', value: null }]);
  await s.press(row(), 'View');
  assert.equal(s.$('#preview-filename').textContent, 'Global rules');
});

test('what was switched off as a whole before says so with the way back, and is never offered anew', async (t) => {
  const s = await mount(t, 'workspace', { prepare: (state) => { state.levels.workspace.enabledHere = false; state.agents.enabledHere = false; } });
  assert.deepEqual(s.sections()[0][1], ['Use the global rules', 'Rules of this workspace', 'AGENTS.md, of this workspace and global']);
  s.row('Rules of this workspace').querySelector('input').click();
  await s.settle();
  assert.deepEqual(s.calls.at(-1), ['setting', { root: '/ws', key: 'rulesWorkspaceEnabled', value: null }]);
  assert.equal(s.sections()[0][1].includes('Rules of this workspace'), false);
});

test('taking a rule out asks whether it is no longer used or goes to the trash; both can be undone', async (t) => {
  const s = await mount(t, 'user');
  const takeOut = () => s.row('tone').querySelector('.memory-item__forget');
  assert.equal(takeOut().getAttribute('aria-label'), 'Take out: tone');
  takeOut().click();
  assert.deepEqual(s.calls, [], 'asked first');
  assert.equal(document.activeElement.textContent, 'Stop using it');
  document.activeElement.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(document.activeElement === takeOut(), true, 'Escape goes back');
  takeOut().click();
  await s.press(s.row('tone'), 'Stop using it');
  assert.deepEqual(s.calls.at(-1), ['switch', { key: 'user-snotra:tone', enabled: false }]);
  assert.deepEqual(s.sections(), [['Not used', ['tone']]]);
  await s.press(s.$('.memory-view__notice'), 'Undo');
  assert.deepEqual(s.names(), ['AGENTS.md', 'tone', 'mails']);

  takeOut().click();
  await s.press(s.row('tone'), 'Move to the trash');
  assert.deepEqual(s.names(), ['AGENTS.md', 'mails']);
  await s.press(s.$('.memory-view__notice'), 'Undo');
  assert.deepEqual(s.calls.at(-1), ['restore', { source: 'user-snotra', name: 'tone', text: 'kept' }]);
  assert.deepEqual(s.names(), ['AGENTS.md', 'mails', 'tone']);
});

test('a name opens the file, with its full path as the headline', async (t) => {
  const s = await mount(t, 'user');
  await s.press(s.row('tone'), 'tone');
  assert.equal(s.$('#preview-filename').textContent, '~/.snotra/rules/tone.md');
});

test('a rule from the second folder says where it lies; what could hide an instruction or is not read is said', async (t) => {
  const s = await mount(t, 'user', { prepare: (state) => {
    state.levels.user.files.push(rule('user-agents', 'shared', { path: '~/.agents/rules/shared.md', covert: ['addressed'] }));
    state.levels.user.inSubfolders = 2;
    state.levels.user.invalid = ['Bad Name.md'];
  } });
  const lines = (name) => [...s.row(name).querySelectorAll('.rule-entry__desc')].map((node) => node.textContent);
  assert.equal(lines('shared').includes('~/.agents/rules/shared.md'), true);
  assert.equal(lines('tone').some((line) => line.includes('/rules/')), false);
  assert.equal(lines('shared').length, 3, 'and that it speaks to the assistant');
  const notes = s.$$('.memory-view__blocked').map((node) => node.textContent);
  assert.equal(notes[0], 'Not read, in subfolders: 2 files');
  assert.match(notes[1], /Bad Name\.md/);
});

test('AGENTS.md: made at once where there is none, and gone to the trash after asking', async (t) => {
  const s = await mount(t, 'user');
  s.row('AGENTS.md').querySelector('.memory-item__forget').click();
  await s.press(s.row('AGENTS.md'), 'Move to the trash');
  assert.deepEqual(s.calls.at(-1), ['deleteAgents', { source: 'user-snotra' }]);
  assert.match(s.$('.memory-view__notice').textContent, /AGENTS\.md is in the trash/);
  assert.deepEqual(s.$$('.memory-view__add').map((node) => node.textContent), ['Add rule', 'Create AGENTS.md']);
  await s.press(s.$('.memory-view__adds'), 'Create AGENTS.md');
  assert.deepEqual(s.calls.at(-1), ['newAgents', { level: 'user' }]);
  assert.equal(s.$('#preview-filename').textContent, '~/.snotra/AGENTS.md', 'it opens, to be written');
});

test('a system prompt that was not moved stands in the global list, with the way into AGENTS.md', async (t) => {
  const s = await mount(t, 'user', { prepare: (state) => { state.more.systemPrompt = 'Answer briefly.'; } });
  const name = 'Your former system prompt';
  assert.equal(s.names()[0], name);
  assert.match(s.row(name).textContent, /Answer briefly\./);
  await s.press(s.row(name), 'Move into AGENTS.md');
  assert.deepEqual(s.calls, [['prompt']]);
  await s.press(s.$('.memory-view__notice'), 'Undo');
  assert.deepEqual(s.calls.at(-1), ['prompt', { back: true }]);
  const here = await mount(t, 'workspace', { prepare: (state) => { state.more.systemPrompt = 'Answer briefly.'; } });
  assert.equal(here.names().includes(name), false, 'it held everywhere');
});

test('a new rule is asked for its name and when it applies, made in this level, and opened', async (t) => {
  const s = await mount(t, 'workspace');
  await s.press(s.$('.memory-view__page'), 'Add rule');
  const [name, description] = s.$$('.rule-new input');
  assert.equal(document.activeElement === name, true);
  for (const [field, value] of [[name, 'watering'], [description, 'When you plan watering']]) {
    field.value = value;
    field.dispatchEvent(new window.Event('input', { bubbles: true }));
  }
  s.$('.rule-new').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  await s.settle();
  assert.deepEqual(s.calls.at(-1), ['newRule', { level: 'workspace', name: 'watering', description: 'When you plan watering', always: false, open: false }]);
  assert.equal(s.$('#preview-filename').textContent, '~/.snotra/rules/watering.md');
});
