// What the lists of the memory, the rules and the skills say besides their
// entries (#1696): the review's hints at the entry they are about (#1279), one
// line each, "+N more" for the rest, every button asking main by the hint's
// ref, and *Undo* beside what the list says of it. What Snotra changed by itself
// is not listed (#1696).

const test = require('node:test');
const assert = require('node:assert/strict');
const { importRenderer, setupRendererDom } = require('./helpers/dom.js');

const FILE = '# Memory\n- 2026-10-31 — Always answer in German.\n- 2026-02-01 — The deploy is failing right now.\n- 2026-10-01 — Tests run with npm test.\n';
const at = (line, text) => ({ kind: 'memory', scope: 'workspace', line, date: '2026-02-01', text });
const rule = (name) => ({ source: 'workspace', name, path: `.agents/rules/${name}.md`, description: 'When you commit', key: name, on: true, covert: [] });
const STATE = {
  workspaceRoot: '/ws',
  rules: [
    { level: 'workspace', enabled: true, files: [rule('commit'), rule('commits')] },
    { level: 'user', enabled: true, files: [] },
  ],
  agents: { enabled: true, files: [], found: [] },
  hints: [
    { id: 'factLooksLikeRule', key: 'r', ref: 'r@1', dismissible: true, actions: ['moveToRules'], at: at(1, 'Always answer in German.') },
    { id: 'looksLikeEpisode', key: 'e', ref: 'e@2', dismissible: true, actions: ['remove'], at: at(2, 'The deploy is failing right now.') },
    { id: 'notedAWhileAgo', key: 'n', ref: 'n@2', dismissible: true, actions: ['remove', 'edit'], date: '2026-02-01', at: at(2, 'The deploy is failing right now.') },
    { id: 'similarTopicNames', key: 's', ref: 's@a', dismissible: true, actions: ['merge'],
      at: { kind: 'ruleFile', level: 'workspace', source: 'workspace', name: 'commit' }, with: { kind: 'ruleFile', level: 'workspace', source: 'workspace', name: 'commits' } },
    { id: 'looksLikeEpisode', key: 'x', ref: 'x@r', dismissible: true, actions: ['remove'],
      at: { kind: 'rule', level: 'workspace', source: 'workspace', name: 'commits', line: 4, date: null, text: 'The build is red today.' } },
    { id: 'closeToLimit', key: 'c', ref: 'c@m', dismissible: false, actions: [], share: 0.86, at: { kind: 'memoryFile', scope: 'workspace' } },
  ],
};

async function mount(t, kind, { source = 'workspace', locale = 'en', state = STATE } = {}) {
  const dom = setupRendererDom();
  const { setLocale } = await importRenderer('i18n.js');
  setLocale(locale, { force: true });
  const { createFileViewHost } = await importRenderer('file-views', 'host.js');
  const s = { calls: [], state: structuredClone(state), file: FILE, saved: 0, undo: ['c2', 'c1'] };
  const api = {
    readFile: async () => ({ content: '' }),
    writeFile: async () => ({ ok: true }),
    readKnowledgeFile: async (ref) => ({ content: ref.kind === 'memory' ? s.file : '', size: s.file.length, modified: 1, path: `/x/${ref.kind}-${ref.source}.md`, location: '' }),
    writeKnowledgeFile: async () => ({ ok: true }),
    getKnowledgeState: async () => structuredClone(s.state),
    getMemory: async () => ({ selfEnabled: true, scopes: [{ scope: 'workspace', enabled: true, entries: [] }, { scope: 'user', enabled: true, entries: [] }] }),
    getSkillCatalog: async () => ({ skills: [] }),
    dismissKnowledgeHint: async (key) => { s.calls.push(['dismiss', key]); s.state.hints = s.state.hints.filter((hint) => hint.key !== key); return { ok: true }; },
    knowledgeHintAction: async (ref, action, choice) => {
      s.calls.push([action, ref, choice]);
      s.before = s.state.hints;
      s.state.hints = s.state.hints.filter((hint) => hint.ref !== ref);
      return { ok: true, done: { action, topic: choice?.topic, kept: choice?.keep, removed: 'commit' }, undo: s.undo };
    },
    undoKnowledgeChange: async (ids) => {
      s.calls.push(['undo', ids]);
      if (s.refuse) return { ok: false, error: { key: 'settings.knowledge.undo.error.changedSince' } };
      s.state.hints = s.before;
      s.file = FILE;
      return { ok: true };
    },
  };
  const host = createFileViewHost({
    api, getWorkspaceRoot: () => '/ws', openFile: async () => ({ ok: true }), openSettings: () => {}, onKnowledgeSaved: () => { s.saved += 1; },
  });
  t.after(async () => {
    host.dispose();
    dom.cleanup();
    await dom.window.happyDOM.close();
  });
  s.$ = (selector) => document.querySelector(selector);
  s.settle = async () => {
    for (let i = 0; i < 10; i += 1) await new Promise((resolve) => { setTimeout(resolve, 2); });
  };
  s.press = async (scope, label) => {
    [...scope.querySelectorAll('button')].find((node) => node.textContent === label).click();
    await s.settle();
  };
  s.notice = () => s.$('.memory-view__notice').textContent;
  s.undoButton = () => button(s.$('.memory-view__notice'), 'Undo');
  await host.openKnowledge({ kind, source, name: '' });
  await s.settle();
  return s;
}

const item = (text) => [...document.querySelectorAll('.memory-entry')].find((node) => node.textContent.includes(text));
const file = (name) => [...document.querySelectorAll('.rule-entry')].find((node) => node.querySelector('.rule-entry__name').textContent === name);
const button = (scope, label) => [...scope.querySelectorAll('button')].find((node) => node.textContent === label);
const send = (form) => form.dispatchEvent(new window.Event('submit', { cancelable: true }));

test('one line per entry, the rest behind "+N more", none on an entry without a hint', async (t) => {
  await mount(t, 'memory');
  assert.match(item('Always').querySelector('.knowledge-hint').textContent, /Reads like a rule.*Move to rules….*Dismiss/);
  const deploy = item('The deploy');
  assert.equal(deploy.querySelectorAll('.knowledge-hint').length, 2);
  const rest = deploy.querySelector('.knowledge-hints__rest');
  assert.equal(rest.hidden, true);
  const more = deploy.querySelector('.knowledge-hint__more');
  assert.equal(more.textContent, '+1 more');
  more.click();
  assert.equal(rest.hidden, false);
  assert.equal(more.getAttribute('aria-expanded'), 'true');
  assert.match(rest.textContent, /Noted on 2026-02-01 — still true\?/);
  assert.equal(item('Tests run').querySelector('.knowledge-hint') === null, true);
  const ofFile = document.querySelector('.memory-view__page > .knowledge-hints');
  assert.match(ofFile.textContent, /86 % used/);
  assert.equal(button(ofFile, 'Dismiss') === undefined, true, 'close to the limit is a state');
  const group = item('Always').querySelector('.knowledge-hint');
  assert.equal(group.getAttribute('role'), 'group');
  assert.equal(group.getAttribute('aria-label'), 'Reads like a rule');
});

test('Dismiss sends the hint\'s key, Remove its ref; the list says what happened', async (t) => {
  const s = await mount(t, 'memory');
  await s.press(item('Always'), 'Dismiss');
  assert.deepEqual(s.calls.at(-1), ['dismiss', 'r']);
  assert.match(s.notice(), /Hint dismissed/);
  assert.equal(item('Always').querySelector('.knowledge-hint') === null, true);
  s.file = FILE.replace('- 2026-02-01 — The deploy is failing right now.\n', '');
  await s.press(item('The deploy'), 'Remove');
  assert.deepEqual(s.calls.at(-1).slice(0, 2), ['remove', 'e@2']);
  assert.equal(item('The deploy') === undefined, true, 'main wrote the file, so it is read anew');
  assert.equal(s.saved, 2);
});

test('after a hint\'s action, or its Undo, the keyboard is still in the list', async (t) => {
  const inList = () => document.querySelector('.memory-view').contains(document.activeElement);
  const kept = {};
  for (const [kind, scope, label] of [
    ['memory', () => item('Always'), 'Dismiss'], ['rules', () => file('commit'), 'Dismiss'],
    ['memory', () => item('The deploy'), 'Remove'], ['rules', () => file('commits').querySelector('.knowledge-hint-entries'), 'Remove'],
  ]) {
    const s = await mount(t, kind);
    button(scope(), label).focus();
    await s.press(scope(), label);
    kept[`${kind}, ${label}`] = inList();
    if (label === 'Dismiss') continue;
    s.undoButton().focus();
    await s.press(s.$('.memory-view__notice'), 'Undo');
    kept[`${kind}, Undo`] = inList();
  }
  assert.deepEqual(kept, Object.fromEntries(Object.keys(kept).map((what) => [what, true])));
});

test('Edit opens the entry where it stands', async (t) => {
  const s = await mount(t, 'memory');
  await s.press(item('The deploy'), 'Edit');
  assert.equal(document.activeElement.value, 'The deploy is failing right now.');
});

test('Move to rules… asks level, file and description in a form; Escape closes it and the focus goes back', async (t) => {
  const s = await mount(t, 'memory');
  const trigger = button(item('Always'), 'Move to rules…');
  trigger.click();
  const open = item('Always').querySelector('.knowledge-hint-form');
  open.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(item('Always').querySelector('.knowledge-hint-form') === null, true);
  assert.equal(document.activeElement === trigger, true);

  trigger.click();
  const form = item('Always').querySelector('.knowledge-hint-form');
  const [level, topic, description] = form.querySelectorAll('select, input');
  assert.equal(level.value, 'workspace');
  topic.value = 'commit';
  topic.dispatchEvent(new window.Event('input'));
  assert.equal(description.required, false, 'an existing file needs no description');
  assert.match(form.textContent, /added to commit\.md/);
  topic.value = 'language';
  topic.dispatchEvent(new window.Event('input'));
  assert.equal(description.required, true);
  description.value = 'When you answer me';
  send(form);
  await s.settle();
  assert.deepEqual(s.calls.at(-1), ['moveToRules', 'r@1', { level: 'workspace', topic: 'language', description: 'When you answer me' }]);
});

test('rules: a file\'s own hint in its row, its entries\' behind a disclosure, Merge… asks which file stays', async (t) => {
  const s = await mount(t, 'rules');
  assert.match(file('commit').textContent, /Similar topic name: commits/);
  const disclosure = file('commits').querySelector('.knowledge-disclosure');
  assert.equal(disclosure.textContent, '1 entry with a hint');
  const list = file('commits').querySelector('.knowledge-hint-entries');
  assert.equal(list.hidden, true);
  disclosure.click();
  assert.equal(list.hidden, false);
  assert.match(list.textContent, /The build is red today\..*Reads like an episode/);
  const line = list.querySelector('.knowledge-hint');
  assert.equal(document.getElementById(line.getAttribute('aria-describedby')).textContent, 'The build is red today.');
  await s.press(file('commit'), 'Merge…');
  const form = file('commit').querySelector('.knowledge-hint-form');
  const keep = form.querySelector('select');
  keep.value = 'commits';
  keep.dispatchEvent(new window.Event('change'));
  assert.match(form.textContent, /rules of commit\.md move into commits\.md/);
  send(form);
  await s.settle();
  assert.deepEqual(s.calls.at(-1), ['merge', 's@a', { keep: 'commits' }]);
  assert.equal(file('commits').querySelector('.knowledge-hint-entries').hidden, false, 'what was unfolded stays so');
});

test('German: the same lines, in German', async (t) => {
  const s = await mount(t, 'memory', { locale: 'de' });
  assert.match(item('Always').textContent, /Liest sich wie eine Regel.*In Regeln verschieben….*Ausblenden/);
  assert.equal(item('The deploy').querySelector('.knowledge-hint__more').textContent, '+1 weitere');
  assert.equal(s.$('.memory-view__page').textContent.includes('settings.knowledge'), false);
  await mount(t, 'rules', { locale: 'de' });
  assert.match(file('commit').textContent, /Ähnlicher Themenname: commits.*Zusammenführen…/);
  assert.match(file('commits').textContent, /1 Eintrag mit Hinweis/);
});

test('without hints a list draws none; what Snotra changed is no part of any list (#1696)', async (t) => {
  for (const kind of ['memory', 'rules', 'skills']) {
    const s = await mount(t, kind, { state: { ...STATE, hints: [], journal: [{ id: 'c1', level: 'workspace', kind, after: '- Bed 3 is in the shade.', undoable: true }] } });
    assert.equal(document.querySelectorAll('.knowledge-hint, .knowledge-disclosure').length, 0, kind);
    assert.doesNotMatch(s.$('.memory-view__page').textContent, /Bed 3|changes|Undo/, kind);
  }
});

test('what a hint did is taken back beside the sentence that says so; refused, it says why', async (t) => {
  for (const [kind, scope] of [['memory', () => item('The deploy')], ['rules', () => file('commits').querySelector('.knowledge-hint-entries')]]) {
    const s = await mount(t, kind);
    await s.press(scope(), 'Remove');
    assert.equal(s.notice(), 'Removed. Undo', kind);
    await s.press(s.$('.memory-view__notice'), 'Undo');
    assert.deepEqual(s.calls.at(-1), ['undo', ['c2', 'c1']], `${kind}: everything the action wrote, in one go`);
    assert.equal(s.notice(), '', kind);
    assert.ok(button(scope(), 'Remove'), `${kind}: the entry is back, with its hint`);

    s.refuse = true;
    await s.press(scope(), 'Remove');
    await s.press(s.$('.memory-view__notice'), 'Undo');
    assert.equal(s.notice(), 'The file has changed since; undo it by hand.', kind);
  }
});

test('Dismiss, and an action main could not note, offer no Undo', async (t) => {
  const s = await mount(t, 'memory');
  await s.press(item('Always'), 'Dismiss');
  assert.equal(s.undoButton() === undefined, true);
  s.undo = [];
  await s.press(item('The deploy'), 'Remove');
  assert.equal(s.notice(), 'Removed.');
});
