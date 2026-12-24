'use strict';

// *Undo* for folders kept open outside the workspace (#1686): only what main
// took away itself comes back, and only after the system's question.

const test = require('node:test');
const assert = require('node:assert/strict');
const { createRemovedReadFolders } = require('../src/main/services/removed-read-folders');

const ROOT = '/work/portal';
const READ = { path: '/data/templates' };
const WRITE = { path: '/data/exports', write: true };

function setup({ confirm = () => true, allowed = () => true, encrypted = true } = {}) {
  const asked = [];
  const added = [];
  let notified = 0;
  const folders = createRemovedReadFolders({
    toolPolicyStore: {
      read: async () => ({ workspaceReadFolders: { [ROOT]: [READ, WRITE] } }),
      addReadFolders: async (list, options) => { added.push([list, options.root, options.confirmation]); return { ok: true }; },
    },
    resolveRoot: async (root) => (root === ROOT ? ROOT : null),
    folderAllowed: async (folder) => allowed(folder),
    confirmLoosening: async (action, subject, prompt) => { asked.push({ action, subject, prompt }); return confirm(asked.length) ? { receipt: asked.length } : null; },
    canStoreLoosening: async () => encrypted,
    getLocale: () => 'en',
  });
  return {
    asked, added, notified: () => notified,
    async take(...paths) { for (const p of paths) (await folders.beforeRemoval(ROOT, p)).keep(); },
    beforeRemoval: folders.beforeRemoval,
    restore: (paths, root = ROOT) => folders.restore(() => { notified += 1; }, { root, paths }),
  };
}

test('a folder main did not take away is refused, whatever the renderer names', async () => {
  const s = setup();
  await s.take(READ.path);
  assert.equal((await s.restore(['/etc'])).ok, false);
  assert.equal((await s.restore([READ.path, '/etc'])).ok, false);
  assert.equal((await s.restore([])).ok, false);
  assert.equal((await s.restore([READ.path], '/elsewhere')).ok, false);
  assert.equal(s.asked.length, 0);
  assert.equal(s.added.length, 0);
});

test('a removal that did not go through is not remembered', async () => {
  const s = setup();
  await s.beforeRemoval(ROOT, READ.path);
  assert.equal((await s.restore([READ.path])).ok, false);
});

test('reading and changing are two questions, each stored with its receipt', async () => {
  const s = setup();
  await s.take(READ.path, WRITE.path);
  const answer = await s.restore([WRITE.path, READ.path]);
  assert.deepEqual([answer.ok, answer.restored], [true, [READ.path, WRITE.path]]);
  assert.equal(s.asked.length, 2);
  assert.deepEqual(s.added, [[[READ], ROOT, { receipt: 1 }], [[WRITE], ROOT, { receipt: 2 }]]);
  assert.equal(s.notified(), 2);
  assert.equal((await s.restore([READ.path])).ok, false, 'back is back: it is not remembered twice');
});

test('a no leaves the folder away and lets the user try again', async () => {
  const s = setup({ confirm: (n) => n !== 2 });
  await s.take(READ.path, WRITE.path);
  const answer = await s.restore([READ.path, WRITE.path]);
  assert.deepEqual([answer.ok, answer.code, answer.restored], [false, 'cancelled', [READ.path]]);
  assert.equal((await s.restore([WRITE.path])).ok, true);
});

test('a folder that may no longer be opened, or a store that cannot keep it, asks nothing', async () => {
  const closed = setup({ allowed: () => false });
  await closed.take(READ.path);
  assert.equal((await closed.restore([READ.path])).ok, false);
  const plain = setup({ encrypted: false });
  await plain.take(READ.path);
  assert.equal((await plain.restore([READ.path])).ok, false);
  assert.equal(closed.asked.length + plain.asked.length, 0);
});
