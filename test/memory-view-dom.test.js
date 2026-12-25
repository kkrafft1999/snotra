'use strict';

// A memory in the preview (#1691), through the real host and view, with main
// as a stand-in that compares what it is given with what it holds.

const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('crypto');
const { importRenderer, setupRendererDom } = require('./helpers/dom.js');

const sha256 = (text) => createHash('sha256').update(text, 'utf8').digest('hex');
const FILE = '# Memory\n\n- 2026-11-28 — Bed 3 is in the shade.\n- 2026-12-15 (remembered on its own) — No chard next to spinach.\n- Water in the evening.\n';
const MINE = { kind: 'memory', source: 'user', name: '' };
const HERE = { kind: 'memory', source: 'workspace', name: '' };

async function mount(t, { content = FILE, ref = HERE, failWith = null, scope = {} } = {}) {
  const dom = setupRendererDom();
  const { setLocale } = await importRenderer('i18n.js');
  setLocale('en', { force: true });
  const { createFileViewHost } = await importRenderer('file-views', 'host.js');
  const places = { workspace: '/ws/.agents/memory.md', user: '/home/.snotra/memory.md' };
  const disk = { workspace: content, user: content };
  const s = { disk, writes: 0, shown: [], saved: 0, settings: [], opened: [], failWith, scope: { enabled: true, ...scope } };
  const api = {
    setUIPrefs: async () => ({}),
    readFile: async (path) => ({ content: 'plain', size: 5, modified: 1, path }),
    writeFile: async () => ({ ok: true }),
    getMemory: async () => ({ scopes: ['workspace', 'user'].map((id) => ({ scope: id, ...s.scope })) }),
    readKnowledgeFile: async (file) => ({
      content: disk[file.source], size: disk[file.source].length, modified: 1, path: places[file.source], shown: places[file.source],
    }),
    writeKnowledgeFile: async (file, text, { baseHash }) => {
      s.writes += 1;
      if (s.failWith) return { error: 'x', reason: s.failWith };
      if (baseHash !== sha256(disk[file.source])) return { conflict: 'changed' };
      disk[file.source] = text;
      return { ok: true, size: text.length, modified: 2 };
    },
  };
  s.host = createFileViewHost({
    api,
    getWorkspaceRoot: () => '/ws',
    openFile: async (path) => { s.opened.push(path); return { ok: await s.host.open({ path, name: path.split('/').at(-1) }) }; },
    openSettings: (request) => s.settings.push(request),
    onShown: (item) => s.shown.push(item?.knowledge?.source ?? item?.name ?? null),
    onKnowledgeSaved: () => { s.saved += 1; },
  });
  t.after(async () => {
    s.host.dispose();
    dom.cleanup();
    await dom.window.happyDOM.close();
  });
  const $ = (selector) => document.querySelector(selector);
  Object.assign(s, {
    $,
    texts: () => [...document.querySelectorAll('.memory-entry__text')].map((node) => node.textContent),
    entry: (n) => document.querySelectorAll('.memory-entry')[n],
    input: () => $('.memory-entry__input'),
    notice: () => $('.memory-view__notice'),
    async settle() {
      // The hash runs on the thread pool.
      for (let i = 0; i < 10; i += 1) await new Promise((resolve) => { setTimeout(resolve, 2); });
    },
    async click(node) { node.click(); await s.settle(); },
    async type(value) {
      s.input().value = value;
      s.input().dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    },
    async press(key) {
      s.input().dispatchEvent(new dom.window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
      await s.settle();
    },
  });
  await s.host.openKnowledge(ref);
  await s.settle();
  return s;
}

test('the entries stand with their date and origin, under what the memory is', async (t) => {
  const s = await mount(t);
  assert.equal(s.$('#preview-filename').textContent, 'Memory of this workspace');
  assert.equal(s.$('#preview-meta').hidden, true);
  assert.deepEqual(s.texts(), ['Bed 3 is in the shade.', 'No chard next to spinach.', 'Water in the evening.']);
  assert.deepEqual([...document.querySelectorAll('.memory-entry__date')].map((node) => node.textContent), ['2026-11-28', '2026-12-15', '']);
  assert.equal(s.entry(1).querySelector('.memory-entry__origin').textContent, 'remembered on its own');
  assert.equal(s.$('.memory-view__foot'), null, 'nothing is left out');
  s.$('.memory-view__about .memory-view__link').click();
  assert.deepEqual(s.settings, [{ panel: 'memory', target: 'knowledge-section-facts' }]);
  assert.deepEqual(s.shown, ['workspace']);
});

test('an entry is changed in place by Enter; Escape and an empty field change nothing', async (t) => {
  const s = await mount(t);
  await s.click(s.entry(0).querySelector('.memory-entry__text'));
  assert.equal(document.activeElement === s.input(), true);
  await s.type('Bed 3 is\nsunny.');
  assert.equal(s.host.hasUnsavedChanges(), true);
  await s.press('Enter');
  assert.equal(s.disk.workspace, FILE.replace('Bed 3 is in the shade.', 'Bed 3 is sunny.'));
  assert.equal(s.host.hasUnsavedChanges(), false);
  assert.equal(s.saved, 1);
  assert.equal(s.$('.file-edit-status').textContent, 'Saved');
  assert.equal(document.activeElement === s.entry(0).querySelector('.memory-entry__text'), true, 'the keyboard is back on the entry');

  await s.click(s.entry(2).querySelector('.memory-entry__text'));
  await s.type('Never.');
  await s.press('Escape');
  await s.click(s.entry(2).querySelector('.memory-entry__text'));
  await s.type('   ');
  await s.press('Enter');
  assert.equal(s.texts()[2], 'Water in the evening.');
  assert.equal(s.writes, 1);
});

test('a new one goes to the end, with today and the heading a fresh file gets', async (t) => {
  const s = await mount(t, { content: '', ref: MINE });
  assert.match(s.$('.memory-view__empty').textContent, /Nothing remembered yet/);
  await s.click(s.$('.memory-view__add'));
  await s.type('Answer briefly.');
  await s.press('Enter');
  assert.match(s.disk.user, /^# .+\n\n- \d{4}-\d{2}-\d{2} — Answer briefly\.\n$/);
  assert.deepEqual(s.texts(), ['Answer briefly.']);
  assert.equal(document.activeElement === s.$('.memory-view__add'), true);
});

test('deleting can be taken back as long as nothing else was written', async (t) => {
  const s = await mount(t);
  await s.click(s.entry(1).querySelector('.memory-item__forget'));
  assert.deepEqual(s.texts(), ['Bed 3 is in the shade.', 'Water in the evening.']);
  assert.equal(document.activeElement === s.entry(1).querySelector('.memory-item__forget'), true, 'on the one that took its place');
  await s.click(s.notice().querySelector('button'));
  assert.equal(s.disk.workspace, FILE);
  assert.equal(s.notice().textContent, '');

  await s.click(s.entry(1).querySelector('.memory-item__forget'));
  s.disk.workspace += '- From elsewhere.\n';
  await s.click(s.notice().querySelector('button'));
  assert.match(s.disk.workspace, /From elsewhere/);
  assert.doesNotMatch(s.disk.workspace, /chard/);
  assert.match(s.notice().textContent, /Not brought back/);
});

test('a file changed meanwhile keeps both changes; an entry gone meanwhile keeps what was typed', async (t) => {
  const s = await mount(t);
  await s.click(s.entry(0).querySelector('.memory-entry__text'));
  await s.type('Bed 3 is sunny.');
  s.disk.workspace = s.disk.workspace.replace('# Memory\n\n', '# Memory\n\n- Put in front.\n');
  await s.press('Enter');
  assert.deepEqual(s.texts(), ['Put in front.', 'Bed 3 is sunny.', 'No chard next to spinach.', 'Water in the evening.']);

  await s.click(s.entry(3).querySelector('.memory-entry__text'));
  await s.type('Water in the morning.');
  s.disk.workspace = '- All new.\n';
  await s.press('Enter');
  assert.match(s.notice().textContent, /no longer there/);
  assert.equal(s.input().value, 'Water in the morning.');
  assert.equal(s.host.hasUnsavedChanges(), true);
  await s.press('Enter');
  assert.deepEqual(s.texts(), ['All new.', 'Water in the morning.']);
});

test('what cannot be saved stays in the field, and the pane does not leave it', async (t) => {
  const s = await mount(t, { failWith: 'permission' });
  await s.click(s.entry(0).querySelector('.memory-entry__text'));
  await s.type('Other.');
  await s.press('Enter');
  assert.equal(s.input().value, 'Other.');
  assert.equal(s.notice().classList.contains('is-error'), true);
  assert.match(s.notice().textContent, /permission/);
  assert.equal(await s.host.open({ path: '/ws/a.txt', name: 'a.txt' }), false);
  s.failWith = null;
  assert.equal(await s.host.open({ path: '/ws/a.txt', name: 'a.txt' }), true, 'saved on the way out');
  assert.match(s.disk.workspace, /— Other\./);
});

test('while a chat runs nothing can be changed, and what it remembered shows when it ends', async (t) => {
  const s = await mount(t);
  await s.click(s.entry(0).querySelector('.memory-entry__text'));
  await s.type('Bed 3 is sunny.');
  s.host.setEditingBlocked(true);
  await s.settle();
  assert.match(s.disk.workspace, /sunny/, 'typed before the run, it is saved');
  assert.equal(s.input(), null);
  await s.click(s.entry(0).querySelector('.memory-entry__text'));
  assert.equal(s.input(), null);
  assert.equal(s.$('.memory-view__add').getAttribute('aria-disabled'), 'true');
  s.disk.workspace += '- Remembered in the run.\n';
  s.host.setEditingBlocked(false);
  await s.settle();
  assert.equal(s.texts().at(-1), 'Remembered in the run.');
  assert.equal(s.$('.memory-view__blocked'), null);
});

test('a change from outside under the field moves the field along', async (t) => {
  const s = await mount(t);
  await s.click(s.entry(2).querySelector('.memory-entry__text'));
  await s.type('Water at noon.');
  s.disk.workspace = s.disk.workspace.replace('# Memory\n\n', '# Memory\n\n- Put in front.\n');
  await s.host.refresh('/ws/.agents/memory.md');
  await s.settle();
  assert.equal(s.input().value, 'Water at noon.');
  assert.equal(document.activeElement === s.input(), true);
  await s.press('Enter');
  assert.deepEqual(s.texts(), ['Put in front.', 'Bed 3 is in the shade.', 'No chard next to spinach.', 'Water at noon.']);
});

test('Markdown shows the file as it is, and its editor and the list share one text', async (t) => {
  const s = await mount(t, { content: `Prose.\n${FILE}` });
  assert.match(s.$('.memory-view__foot').textContent, /more in the file/);
  assert.equal(s.host.runCommand('toggle-source'), true);
  await s.settle();
  assert.equal(s.$('.memory-view').hidden, true);
  assert.equal(s.$('#preview-content').textContent, `Prose.\n${FILE}`);
  assert.equal(s.$('#preview-meta').hidden, false);
  await s.click(s.$('.file-edit-toggle'));
  const editor = s.$('.text-editor');
  editor.value = '- Only this.\n';
  editor.dispatchEvent(new window.Event('input', { bubbles: true }));
  s.host.runCommand('toggle-source');
  await s.settle();
  assert.equal(s.disk.workspace, '- Only this.\n');
  assert.deepEqual(s.texts(), ['Only this.']);
});

test('a memory switched off says so; a nearly full one says how full', async (t) => {
  const s = await mount(t, { content: `- ${'x'.repeat(8100)}\n`, scope: { enabledHere: false } });
  assert.match(s.$('.memory-view__about').textContent, /Switched off/);
  assert.match(s.$('.memory-view__foot').textContent, /8,103 of 8,000/);
});

test('the history leads back to a memory by its own name, and the same file from the tree is a file', async (t) => {
  const s = await mount(t, { ref: MINE });
  await s.host.open({ path: '/ws/a.txt', name: 'a.txt' });
  assert.equal(s.$('.preview-history__button[data-direction="back"]').getAttribute('aria-label'), 'Back to Global memory');
  assert.equal(await s.host.goBack(), true);
  assert.deepEqual(s.opened, [], 'the tree is not asked for a file it has no row for');
  assert.deepEqual(s.host.shownKnowledge(), MINE);
  await s.host.openKnowledge(HERE);
  await s.host.open({ path: '/ws/.agents/memory.md', name: 'memory.md' });
  assert.equal(s.host.shownKnowledge(), null);
  assert.equal(s.$('.file-view').dataset.view, 'markdown');
  assert.deepEqual(s.shown, ['user', 'a.txt', 'user', 'workspace', 'memory.md']);
});
