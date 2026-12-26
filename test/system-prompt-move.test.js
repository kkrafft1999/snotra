'use strict';

// The settings' system prompt goes into the global AGENTS.md (#1696): once,
// never twice, with the way back — and it keeps working where it can't move.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');
const path = require('path');
const { createSystemPromptMove } = require('../src/main/services/system-prompt-move');
const { createAppNotices } = require('../src/main/services/app-notices');
const os = require('os');
const { removeTempDir } = require('./helpers/temp-dir');

const PROMPT = 'Answer in German.\nBe brief.';

async function setup(t, { prefs = { baseSystemPrompt: PROMPT }, file = null } = {}) {
  const homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'snotra-prompt-'));
  t.after(() => removeTempDir(homeDir));
  const target = path.join(homeDir, '.snotra', 'AGENTS.md');
  if (file !== null) {
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, file, 'utf8');
  }
  const store = { prefs: { ...prefs } };
  const uiPrefsStore = {
    readUIPrefs: async () => ({ ...store.prefs }),
    updateUIPrefs: async (change) => { store.prefs = change(store.prefs); return store.prefs; },
  };
  const notices = createAppNotices({ log: null });
  const read = () => fs.readFile(target, 'utf8').catch(() => null);
  return { store, read, target, notices, uiPrefsStore, homeDir, make: () => createSystemPromptMove({ fs, path, homeDir, uiPrefsStore, notices, log: { warn() {} } }) };
}

test('it moves at the start, says so, and comes back with Undo', async (t) => {
  const { store, read, target, notices, make } = await setup(t);
  const move = make();
  await move.prepare();
  assert.equal(await read(), `${PROMPT}\n`);
  assert.equal(store.prefs.baseSystemPrompt, '');
  assert.deepEqual(notices.list().map(({ kind, location }) => [kind, location]), [['system-prompt-moved', target]]);

  assert.deepEqual(await move.undo(), { ok: true });
  assert.equal(await read(), null, 'the file it made is gone again');
  assert.equal(store.prefs.baseSystemPrompt, PROMPT);
  assert.deepEqual(notices.list(), []);
  // Taken back, no later start moves it again on its own.
  await make().prepare();
  assert.equal(store.prefs.baseSystemPrompt, PROMPT);
});

test('a file that is there keeps its text, and holds the prompt once', async (t) => {
  const { read, store, make } = await setup(t, { file: '# Me\n\nI like short answers.\n' });
  await make().prepare();
  const once = `# Me\n\nI like short answers.\n\n${PROMPT}\n`;
  assert.equal(await read(), once);
  // A start that wrote the file and did not get to the preferences: nothing twice.
  store.prefs = { baseSystemPrompt: PROMPT };
  await make().prepare();
  assert.equal(await read(), once);
  assert.equal(store.prefs.baseSystemPrompt, '');
});

test('Undo leaves a file alone that somebody changed since', async (t) => {
  const { read, target, store, make } = await setup(t);
  const move = make();
  await move.prepare();
  await fs.writeFile(target, 'My own words.\n', 'utf8');
  assert.deepEqual(await move.undo(), { ok: false });
  assert.equal(await read(), 'My own words.\n');
  assert.equal(store.prefs.baseSystemPrompt, '');
});

test('where the global AGENTS.md is switched off the prompt stays and works on; the list can move it', async (t) => {
  const { read, store, notices, make } = await setup(t, { file: 'Off.\n', prefs: { baseSystemPrompt: PROMPT, disabledInstructions: ['user-snotra'] } });
  const move = make();
  await move.prepare();
  assert.equal(store.prefs.baseSystemPrompt, PROMPT);
  assert.equal(await read(), 'Off.\n');
  assert.deepEqual(notices.list(), []);
  assert.deepEqual(await move.move(), { ok: true });
  assert.equal(await read(), `Off.\n\n${PROMPT}\n`);
});

test('without a prompt nothing is written; a file that cannot be written leaves the prompt where it is', async (t) => {
  const none = await setup(t, { prefs: { baseSystemPrompt: '  ' } });
  await none.make().prepare();
  assert.equal(await none.read(), null);
  const broken = await setup(t);
  const refusing = { ...fs, writeFile: async () => { throw new Error('EROFS'); } };
  await createSystemPromptMove({ fs: refusing, path, homeDir: broken.homeDir, uiPrefsStore: broken.uiPrefsStore, notices: broken.notices, log: { warn() {} } }).prepare();
  assert.equal(broken.store.prefs.baseSystemPrompt, PROMPT);
  assert.equal(broken.store.prefs.systemPromptMoved, undefined, 'the next start tries again');
});
