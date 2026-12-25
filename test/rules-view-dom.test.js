'use strict';

// A level's rules in the preview (#1691), through the real host and view, with
// main as a stand-in.

const test = require('node:test');
const assert = require('node:assert/strict');
const { importRenderer, setupRendererDom } = require('./helpers/dom.js');

const GLOBAL = { kind: 'rules', source: 'user', name: '' };

async function mount(t) {
  const dom = setupRendererDom();
  const { setLocale } = await importRenderer('i18n.js');
  setLocale('en', { force: true });
  const { createFileViewHost } = await importRenderer('file-views', 'host.js');
  const rule = (name) => ({ source: 'user-snotra', name, key: `user:${name}`, description: `About ${name}.`, on: true });
  const elsewhere = { ...rule('shared'), source: 'user-agents', path: '~/.agents/rules/shared.md' };
  const s = { files: [rule('tone'), rule('mails'), ...(t.name.includes('second folder') ? [elsewhere] : [])], calls: [], saved: 0 };
  const api = {
    setUIPrefs: async () => ({}),
    readFile: async () => ({ content: '' }),
    writeFile: async () => ({ ok: true }),
    getKnowledgeState: async () => ({ rules: [{ level: 'user', enabled: true, files: s.files.map((file) => ({ ...file })) }] }),
    readKnowledgeFile: async (ref) => (ref.kind === 'rules'
      ? { content: '', size: 0, path: '/home/.snotra/rules', location: '~/.snotra/rules' }
      : { content: 'text', size: 4, path: `/home/.snotra/rules/${ref.name}.md`, location: `~/.snotra/rules/${ref.name}.md` }),
    writeKnowledgeFile: async () => ({ ok: true }),
    setRuleSwitch: async (change) => { s.calls.push(['switch', change]); return { ok: true }; },
    deleteRuleFile: async (file) => { s.calls.push(['delete', file]); s.files = s.files.filter((entry) => entry.name !== file.name); return { ok: true, text: 'kept' }; },
    restoreRuleFile: async (file) => { s.calls.push(['restore', file]); s.files.push(rule(file.name)); return { ok: true }; },
    newRuleFile: async () => ({ ok: true }),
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
  s.names = () => [...document.querySelectorAll('.rule-entry__name')].map((node) => node.textContent);
  s.settle = async () => {
    for (let i = 0; i < 10; i += 1) await new Promise((resolve) => { setTimeout(resolve, 2); });
  };
  await host.openKnowledge(GLOBAL);
  await s.settle();
  return s;
}

test('the list names the level and its folder, and switches a rule', async (t) => {
  const s = await mount(t);
  assert.equal(s.$('#preview-filename').textContent, 'Global rules');
  assert.equal(s.$('#preview-location').textContent, '~/.snotra/rules');
  assert.deepEqual(s.names(), ['tone', 'mails']);
  s.$('.rule-entry input').click();
  await s.settle();
  assert.deepEqual(s.calls, [['switch', { key: 'user:tone', enabled: false }]]);
  assert.equal(s.saved, 1);
});

test('a deleted rule can be brought back', async (t) => {
  const s = await mount(t);
  s.$('.rule-entry .memory-item__forget').click();
  await s.settle();
  assert.deepEqual(s.names(), ['mails']);
  s.$('.memory-view__notice button').click();
  await s.settle();
  assert.deepEqual(s.calls.at(-1), ['restore', { source: 'user-snotra', name: 'tone', text: 'kept' }]);
  assert.deepEqual(s.names(), ['mails', 'tone']);
});

test('a name opens the file, with its full path as the headline', async (t) => {
  const s = await mount(t);
  s.$('.rule-entry__name').click();
  await s.settle();
  assert.equal(s.$('#preview-filename').textContent, '~/.snotra/rules/tone.md');
});

test('a rule from the second folder says where it lies', async (t) => {
  const s = await mount(t);
  const lines = [...document.querySelectorAll('.rule-entry')].map((item) => [...item.querySelectorAll('.rule-entry__desc')].map((node) => node.textContent));
  assert.deepEqual(s.names(), ['tone', 'mails', 'shared']);
  assert.deepEqual(lines.map((of) => of.includes('~/.agents/rules/shared.md')), [false, false, true]);
});
