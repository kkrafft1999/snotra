'use strict';

// The preview's lists of AGENTS.md (#1691).

const test = require('node:test');
const assert = require('node:assert/strict');
const { importRenderer, setupRendererDom } = require('./helpers/dom.js');

async function mount(t, source, agents = {}) {
  const dom = setupRendererDom();
  const { setLocale } = await importRenderer('i18n.js');
  setLocale('en', { force: true });
  const { createFileViewHost } = await importRenderer('file-views', 'host.js');
  const file = (from, path, on = true) => ({ source: from, path, key: from, on, description: `About ${from}.`, covert: [] });
  const s = {
    agents: {
      enabled: true, enabledHere: true, workspace: null,
      found: [file('workspace-agents', 'AGENTS.md'), file('user-agents', '~/.agents/AGENTS.md', false)],
      ...agents,
    },
    calls: [],
  };
  const api = {
    getKnowledgeState: async () => ({ agents: s.agents }),
    readFile: async () => ({ content: '' }),
    writeFile: async () => ({ ok: true }),
    readKnowledgeFile: async (ref) => ({ content: '', size: 0, path: `/x/${ref.kind}`, location: '~/.snotra/AGENTS.md' }),
    writeKnowledgeFile: async () => ({ ok: true }),
    setInstructionsSwitch: async (change) => { s.calls.push(['switch', change]); return { ok: true }; },
    newInstructions: async (request) => { s.calls.push(['new', request]); return { ok: true }; },
    deleteInstructions: async (request) => { s.calls.push(['delete', request]); return { ok: true }; },
    setWorkspaceSetting: async (request) => { s.calls.push(['here', request]); return { ok: true }; },
  };
  const host = createFileViewHost({ api, getWorkspaceRoot: () => '/ws', openFile: async () => ({ ok: true }), openSettings: () => {} });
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
  await host.openKnowledge({ kind: 'instructions', source, name: '' });
  await s.settle();
  return s;
}

test('the workspace\'s list holds its AGENTS.md; with one there is nothing to add', async (t) => {
  const s = await mount(t, 'workspace');
  assert.deepEqual(s.names(), ['AGENTS.md']);
  assert.equal(s.$('.memory-view__add'), null);
  assert.equal(s.$('.rule-action').textContent, 'Turn off all instructions in this workspace');
  s.$('.rule-action').click();
  await s.settle();
  assert.deepEqual(s.calls.at(-1), ['here', { root: '/ws', key: 'projectInstructionsEnabled', value: false }]);
});

test('a global file is named by its path, switched, and deleted after asking', async (t) => {
  const s = await mount(t, 'user');
  assert.deepEqual(s.names(), ['~/.agents/AGENTS.md']);
  const input = s.$('.rule-entry input');
  assert.equal(input.checked, false);
  input.click();
  await s.settle();
  assert.deepEqual(s.calls.at(-1), ['switch', { key: 'user-agents', enabled: true }]);
  s.$('.memory-item__forget').click();
  assert.equal(s.calls.at(-1)[0], 'switch', 'asked first');
  s.$('.rule-entry__ask button').click();
  await s.settle();
  assert.deepEqual(s.calls.at(-1), ['delete', { source: 'user-agents' }]);
  assert.match(s.$('.memory-view__notice').textContent, /is in the trash/);
});

test('where there is none, one is made at once; off in this workspace is said, with the way back', async (t) => {
  const s = await mount(t, 'user', { found: [], enabledHere: false, workspace: false });
  assert.match(s.$('.memory-view__blocked').textContent, /not the global ones either/);
  assert.equal(s.$('.rule-action').textContent, 'As everywhere');
  s.$('.memory-view__add').click();
  await s.settle();
  assert.ok(s.calls.some((call) => call[0] === 'new' && call[1].level === 'user'));
});
