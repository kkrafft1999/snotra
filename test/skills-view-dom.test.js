'use strict';

// A level's skills in the preview (#1691, #1696), through the real host and
// view, with main as a stand-in.

const test = require('node:test');
const assert = require('node:assert/strict');
const { importRenderer, setupRendererDom } = require('./helpers/dom.js');

async function mount(t, source, { more = [], scopes = {}, usesGlobal = true } = {}) {
  const dom = setupRendererDom();
  const { setLocale } = await importRenderer('i18n.js');
  setLocale('en', { force: true });
  const { createFileViewHost } = await importRenderer('file-views', 'host.js');
  const skill = (name, from, status = 'active') => ({ name, source: from, status, description: `About ${name}.`, path: `/x/${name}` });
  const s = {
    skills: [
      skill('review', 'workspace-agents', 'available'), skill('harvest', 'workspace-agents'),
      skill('minutes', 'user-agents'), skill('mails', 'user-agents', 'available'), skill('snotra-help', 'system'), ...more,
    ],
    usesGlobal,
    calls: [],
  };
  const api = {
    setUIPrefs: async (prefs) => {
      if (!prefs.activeSkills) return {};
      s.calls.push(['prefs', prefs.activeSkills]);
      s.skills = s.skills.map((entry) => (entry.status === 'invalid' ? entry : { ...entry, status: prefs.activeSkills.includes(entry.name) ? 'active' : 'available' }));
      return {};
    },
    readFile: async () => ({ content: '' }),
    writeFile: async () => ({ ok: true }),
    getSkillCatalog: async () => ({ skills: s.skills.map((entry) => ({ ...entry })) }),
    getChatConfiguration: async () => ({
      skills: Object.entries(scopes).map(([name, scope]) => ({ name, scope })),
      workspaceSettings: { knowledge: { skillsUserEnabled: { base: true, workspace: s.usesGlobal ? null : false, effective: s.usesGlobal } } },
    }),
    setWorkspaceScope: async (request) => { s.calls.push(['scope', request]); return { ok: true }; },
    setWorkspaceSetting: async (request) => { s.calls.push(['setting', request]); s.usesGlobal = request.value !== false; return { ok: true }; },
    readKnowledgeFile: async (ref) => ({ content: '', size: 0, path: `/x/${ref.kind}`, location: '~/.agents/skills' }),
    writeKnowledgeFile: async () => ({ ok: true }),
    deleteSkill: async (ref) => { s.calls.push(['delete', ref]); s.skills = s.skills.filter((entry) => entry.name !== ref.name); return { ok: true }; },
    makeSkillGlobal: async (name) => { s.calls.push(['global', name]); return { cancelled: true }; },
    reloadSkills: async () => { s.calls.push(['reload']); return { skills: s.skills }; },
    newSkill: async () => ({ ok: true }),
  };
  const host = createFileViewHost({ api, getWorkspaceRoot: () => '/ws', openFile: async () => ({ ok: true }), openSettings: () => {} });
  t.after(async () => {
    host.dispose();
    dom.cleanup();
    await dom.window.happyDOM.close();
  });
  s.$ = (selector) => document.querySelector(selector);
  s.$$ = (selector) => [...document.querySelectorAll(selector)];
  s.names = () => s.$$('.rule-entry__name').map((node) => node.textContent);
  s.titles = () => s.$$('.rule-section__title').map((node) => node.textContent);
  s.row = (name) => s.$$('.rule-entry').find((node) => node.querySelector('.rule-entry__name').textContent === name);
  s.press = async (scope, label) => {
    [...scope.querySelectorAll('button')].find((node) => node.textContent === label).click();
    await s.settle();
  };
  s.settle = async () => {
    for (let i = 0; i < 10; i += 1) await new Promise((resolve) => { setTimeout(resolve, 2); });
  };
  await host.openKnowledge({ kind: 'skills', source, name: '' });
  await s.settle();
  return s;
}

test('the global list has the user\'s skills, then the built-in ones; what only lies there stands below with Add', async (t) => {
  const s = await mount(t, 'user');
  assert.equal(s.$('#preview-filename').textContent, 'Global skills');
  assert.deepEqual(s.names(), ['minutes', 'snotra-help', 'mails']);
  assert.deepEqual(s.titles(), ['Not used']);
  assert.equal(s.$('.memory-view__page input') === null, true, 'nothing to switch: what is in the list is used');
  assert.equal(s.row('snotra-help').querySelector('button.rule-entry__name') === null, true, 'not the user\'s to open');

  await s.press(s.row('mails'), 'Add');
  assert.deepEqual(s.calls, [['prefs', ['harvest', 'minutes', 'snotra-help', 'mails']]], 'the whole selection, one name more');
  assert.deepEqual(s.titles(), [], 'and it moved up');
});

test('one that comes with the app can only be left unused, at once and with the way back', async (t) => {
  const s = await mount(t, 'user');
  const out = s.row('snotra-help').querySelector('.memory-item__forget');
  assert.equal(out.getAttribute('aria-label'), 'Stop using it: snotra-help');
  out.click();
  await s.settle();
  assert.deepEqual(s.calls, [['prefs', ['harvest', 'minutes']]]);
  await s.press(s.$('.memory-view__notice'), 'Undo');
  assert.deepEqual(s.calls.at(-1), ['prefs', ['harvest', 'minutes', 'snotra-help']]);
});

test('a skill is deleted only after being asked', async (t) => {
  const s = await mount(t, 'user');
  s.row('mails').querySelector('.memory-item__forget').click();
  await s.settle();
  assert.deepEqual(s.calls, []);
  assert.deepEqual([...s.row('mails').querySelectorAll('.rule-entry__ask button')].map((node) => node.textContent), ['Move to the trash', 'Cancel'], 'it is not used anyway');
  await s.press(s.row('mails'), 'Move to the trash');
  assert.deepEqual(s.calls, [['delete', { source: 'user-agents', name: 'mails' }]]);
  assert.deepEqual(s.names(), ['minutes', 'snotra-help']);
  assert.match(s.$('.memory-view__notice').textContent, /mails is in the trash/);
});

test('the workspace\'s list: whether it uses the global ones, its own, and what came with the folder', async (t) => {
  const s = await mount(t, 'workspace');
  assert.deepEqual(s.titles(), ['Switches for this workspace', 'Skills of this workspace']);
  assert.deepEqual(s.names(), ['Use the global skills', 'harvest', 'review']);
  const input = () => s.row('Use the global skills').querySelector('input');
  assert.match(s.row('Use the global skills').textContent, /1 skill/, 'those in use, without the ones that come with Snotra');
  input().click();
  await s.settle();
  assert.deepEqual(s.calls, [['setting', { root: '/ws', key: 'skillsUserEnabled', value: false }]]);
  assert.equal(input().checked, false);
  input().click();
  await s.settle();
  assert.deepEqual(s.calls.at(-1), ['setting', { root: '/ws', key: 'skillsUserEnabled', value: null }]);
  s.row('harvest').querySelector('[aria-label="Make available everywhere: harvest"]').click();
  await s.settle();
  assert.deepEqual(s.calls.at(-1), ['global', 'harvest']);
  assert.equal(s.$('.memory-view__notice').textContent, '', 'a dialog the user closed is no error');
});

test('a skill of the workspace has one switch, on or off, and stays where it is (#1708)', async (t) => {
  const s = await mount(t, 'workspace');
  const input = (name) => s.row(name).querySelector('input[role="switch"]');
  assert.deepEqual([input('harvest').checked, input('review').checked], [true, false]);
  assert.equal(input('review').getAttribute('aria-label'), 'Switch the skill review on in this workspace');
  assert.match(s.$('.rule-section__about').textContent, /off until you switch it on/);
  assert.equal([...s.row('review').querySelectorAll('button')].some((node) => node.textContent === 'Add'), false);

  input('review').click();
  await s.settle();
  assert.deepEqual(s.calls.at(-1), ['prefs', ['harvest', 'minutes', 'snotra-help', 'review']]);
  assert.deepEqual(s.names(), ['Use the global skills', 'harvest', 'review'], 'nothing moves');
  assert.equal(input('review').checked, true);
  assert.ok(s.$('.rule-section__about'), 'nor does the sentence above them go');

  // The trash is a matter of its own: it no longer asks whether to stop using it.
  s.row('review').querySelector('[aria-label="Move to the trash: review"]').click();
  await s.settle();
  assert.deepEqual([...s.row('review').querySelectorAll('.rule-entry__ask button')].map((node) => node.textContent), ['Move to the trash', 'Cancel']);
  await s.press(s.row('review'), 'Move to the trash');
  assert.deepEqual(s.calls.at(-1), ['delete', { source: 'workspace-agents', name: 'review' }]);
});

test('a skill of the workspace that can\'t be read has a switch that does nothing', async (t) => {
  const broken = { name: 'zebra', source: 'workspace-agents', status: 'invalid', description: '', path: '/x/zebra', detail: '' };
  const s = await mount(t, 'workspace', { more: [broken] });
  assert.deepEqual([s.row('zebra').querySelector('input').checked, s.row('zebra').querySelector('input').disabled], [false, true]);
});

test('a single global skill that was set apart here before is said, with the way back', async (t) => {
  const s = await mount(t, 'workspace', { scopes: { minutes: 'offHere' } });
  assert.equal(s.titles().includes('Global ones that differ here'), true);
  assert.equal(s.row('minutes').querySelector('input').checked, false, 'off in this workspace, whatever it is elsewhere');
  assert.equal(s.row('minutes').querySelector('.memory-item__forget') === null, true);
  s.row('minutes').querySelector('input').click();
  await s.settle();
  assert.deepEqual(s.calls.at(-1), ['scope', { root: '/ws', kind: 'skills', names: ['minutes'], scope: 'inherit' }]);
  assert.match(s.$('.memory-view__notice').textContent, /minutes is here as everywhere again/);
  await s.press(s.$('.memory-view__notice'), 'Undo');
  assert.deepEqual(s.calls.at(-1), ['scope', { root: '/ws', kind: 'skills', names: ['minutes'], scope: 'offHere' }]);
});

test('a skill that can\'t be read is on top, with the sign and the reason', async (t) => {
  const broken = { name: 'zebra', source: 'user-agents', status: 'invalid', description: '', path: '/x/zebra', detail: { key: 'skills.invalid.missingFile', params: { file: 'SKILL.md' } } };
  const s = await mount(t, 'user', { more: [broken] });
  assert.equal(s.names()[0], 'zebra');
  const alert = s.row('zebra').querySelector('.rule-entry__alert');
  assert.equal(alert.textContent, 'Not readable: SKILL.md is missing');
  assert.ok(alert.querySelector('svg'));
  assert.equal(s.row('mails').querySelector('.rule-entry__alert') === null, true);
});

test('the skills are read again by hand', async (t) => {
  const s = await mount(t, 'user');
  await s.press(s.$('.memory-view__page'), 'Reload skills');
  assert.deepEqual(s.calls, [['reload']]);
  assert.match(s.$('.memory-view__notice').textContent, /^Skills reloaded/);
});
