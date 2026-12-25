'use strict';

// A level's skills in the preview (#1691), through the real host and view, with
// main as a stand-in.

const test = require('node:test');
const assert = require('node:assert/strict');
const { importRenderer, setupRendererDom } = require('./helpers/dom.js');

async function mount(t, source, more = []) {
  const dom = setupRendererDom();
  const { setLocale } = await importRenderer('i18n.js');
  setLocale('en', { force: true });
  const { createFileViewHost } = await importRenderer('file-views', 'host.js');
  const skill = (name, from, status = 'active') => ({ name, source: from, status, description: `About ${name}.`, path: `/x/${name}` });
  const s = {
    skills: [skill('review', 'workspace-agents', 'available'), skill('minutes', 'user-agents'), skill('mails', 'user-agents', 'available'), skill('snotra-help', 'system'), ...more],
    scopes: { minutes: 'offHere' },
    calls: [],
  };
  const api = {
    setUIPrefs: async (prefs) => { if (prefs.activeSkills) s.calls.push(['prefs', prefs.activeSkills]); return {}; },
    readFile: async () => ({ content: '' }),
    writeFile: async () => ({ ok: true }),
    getSkillCatalog: async () => ({ skills: s.skills.map((entry) => ({ ...entry })) }),
    getChatConfiguration: async () => ({ skills: Object.entries(s.scopes).map(([name, scope]) => ({ name, scope })) }),
    setWorkspaceScope: async (request) => { s.calls.push(['scope', request]); return { ok: true }; },
    readKnowledgeFile: async (ref) => ({ content: '', size: 0, path: `/x/${ref.kind}`, location: '~/.agents/skills' }),
    writeKnowledgeFile: async () => ({ ok: true }),
    deleteSkill: async (ref) => { s.calls.push(['delete', ref]); s.skills = s.skills.filter((entry) => entry.name !== ref.name); return { ok: true }; },
    makeSkillGlobal: async () => ({ cancelled: true }),
    newSkill: async () => ({ ok: true }),
  };
  const host = createFileViewHost({ api, getWorkspaceRoot: () => '/ws', openFile: async () => ({ ok: true }), openSettings: () => {} });
  t.after(async () => {
    host.dispose();
    dom.cleanup();
    await dom.window.happyDOM.close();
  });
  s.$ = (selector) => document.querySelector(selector);
  s.names = () => [...document.querySelectorAll('.rule-entry__name')].map((node) => node.textContent);
  s.row = (name) => [...document.querySelectorAll('.rule-entry')].find((node) => node.querySelector('.rule-entry__name').textContent === name);
  s.settle = async () => {
    for (let i = 0; i < 10; i += 1) await new Promise((resolve) => { setTimeout(resolve, 2); });
  };
  await host.openKnowledge({ kind: 'skills', source, name: '' });
  await s.settle();
  return s;
}

test('the global list has the user\'s skills, then the built-in ones, which are only switched', async (t) => {
  const s = await mount(t, 'user');
  assert.equal(s.$('#preview-filename').textContent, 'Global skills');
  assert.deepEqual(s.names(), ['mails', 'minutes', 'snotra-help']);
  assert.equal(s.row('snotra-help').querySelector('button.rule-entry__name'), null);
  assert.equal(s.row('snotra-help').querySelector('.memory-item__forget'), null);
  assert.match(s.row('minutes').textContent, /Off in this workspace/);

  s.row('mails').querySelector('input').click();
  await s.settle();
  assert.deepEqual(s.calls.at(-1), ['prefs', ['minutes', 'snotra-help', 'mails']], 'the whole selection, one name more');
});

test('what this workspace does differently is said and taken back', async (t) => {
  const s = await mount(t, 'user');
  s.row('minutes').querySelector('.rule-entry__link').click();
  await s.settle();
  assert.deepEqual(s.calls.at(-1), ['scope', { root: '/ws', kind: 'skills', names: ['minutes'], scope: 'inherit' }]);
});

test('a skill is deleted only after being asked', async (t) => {
  const s = await mount(t, 'user');
  s.row('mails').querySelector('.memory-item__forget').click();
  await s.settle();
  assert.deepEqual(s.calls, []);
  s.row('mails').querySelector('.rule-entry__ask button').click();
  await s.settle();
  assert.deepEqual(s.calls, [['delete', { source: 'user-agents', name: 'mails' }]]);
  assert.deepEqual(s.names(), ['minutes', 'snotra-help']);
  assert.match(s.$('.memory-view__notice').textContent, /mails is in the trash/);
});

test('the list of the workspace also names the global ones that differ here; a closed dialog is no error', async (t) => {
  const s = await mount(t, 'workspace');
  assert.deepEqual(s.names(), ['review', 'minutes']);
  assert.equal(s.$('.rule-section__title').textContent, 'Global ones that differ here');
  assert.equal(s.row('minutes').querySelector('input').checked, false, 'off in this workspace, whatever it is elsewhere');
  assert.equal(s.row('minutes').querySelector('.memory-item__forget'), null);
  s.row('review').querySelector('.rule-entry__link').click();
  await s.settle();
  assert.equal(s.$('.memory-view__notice').textContent, '');
});

test('a switch in the workspace\'s list is for this workspace, with the way back', async (t) => {
  const s = await mount(t, 'workspace');
  s.row('minutes').querySelector('input').click();
  await s.settle();
  assert.deepEqual(s.calls.at(-1), ['scope', { root: '/ws', kind: 'skills', names: ['minutes'], scope: 'inherit' }]);
  assert.match(s.$('.memory-view__notice').textContent, /minutes is here as everywhere again/);
  s.$('.memory-view__notice button').click();
  await s.settle();
  assert.deepEqual(s.calls.at(-1), ['scope', { root: '/ws', kind: 'skills', names: ['minutes'], scope: 'offHere' }]);
});

test('a skill that can\'t be read is on top, with the sign and the reason', async (t) => {
  const broken = { name: 'zebra', source: 'user-agents', status: 'invalid', description: '', path: '/x/zebra', detail: { key: 'skills.invalid.missingFile', params: { file: 'SKILL.md' } } };
  const s = await mount(t, 'user', [broken]);
  assert.equal(s.names()[0], 'zebra');
  const alert = s.row('zebra').querySelector('.rule-entry__alert');
  assert.equal(alert.textContent, 'Not readable: SKILL.md is missing');
  assert.ok(alert.querySelector('svg'));
  assert.equal(s.row('zebra').querySelector('input').disabled, true);
  assert.equal(s.row('mails').querySelector('.rule-entry__alert'), null);
});
