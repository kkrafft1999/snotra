// What comes along into a new workspace (#1683), without a DOM: one tick per
// thing, what may be only one of several, and what entering has to do.

const test = require('node:test');
const assert = require('node:assert/strict');
const { importRenderer } = require('./helpers/dom.js');
const { ROOT, sources } = require('./helpers/workspace-page.js');

const SKILL = { id: 'skill:meeting-protocol', kind: 'skill', name: 'meeting-protocol', preselected: true, reason: 'word', count: 2 };
const MODE = { id: 'mode:ask-all', kind: 'mode', name: 'ask-all', preselected: true, reason: 'shared' };
const folder = (name) => ({ id: `folder:/${name}`, kind: 'folder', name: `/${name}`, preselected: false, reason: 'agents' });

async function setup() {
  const { createSelection } = await importRenderer('utils', 'workspace-selection.js');
  const { buildSearchIndex } = await importRenderer('utils', 'workspace-search.js');
  const { describeWorkspacePage } = await importRenderer('utils', 'workspace-page-view.js');
  /** @param {Record<string, string>} here  scopes set for this folder */
  const modelOf = (here = {}) => {
    const data = sources();
    data.config.skills = data.config.skills.map((skill) => {
      const scope = here[skill.name] || (skill.state === 'on' ? 'everywhere' : 'off');
      return { ...skill, scope, state: scope === 'everywhere' || scope === 'here' ? 'on' : 'off' };
    });
    data.config.tools = data.config.tools.map((tool) => {
      const scope = here[tool.name] || (tool.on ? 'everywhere' : 'offHere');
      return { ...tool, scope, on: scope === 'everywhere' || scope === 'here' };
    });
    data.permissions = { workspaceMode: here.mode || 'smart' };
    return describeWorkspacePage(data, { root: ROOT, homeDir: '/Users/u' });
  };
  const selection = createSelection();
  const entry = (id, model = modelOf()) => buildSearchIndex(model).find((candidate) => candidate.id === id);
  return { selection, modelOf, entry, keys: () => selection.rows().map((row) => row.key), on: () => selection.rows().filter((row) => row.on).map((row) => row.key) };
}

test('a suggestion and a hit of the field for the same thing are one row', async () => {
  const { selection, entry, keys, on } = await setup();
  selection.applySuggestions([SKILL]);
  selection.toggle(SKILL.id, false);
  selection.take(entry('skill:meeting-protocol'));
  assert.deepEqual(keys(), [SKILL.id]);
  assert.deepEqual(on(), [SKILL.id]);
  assert.equal(selection.plan().picks.length, 0, 'taken over as the suggestion it is');
});

test('of the modes only one keeps its tick', async () => {
  const { selection, entry, on } = await setup();
  selection.applySuggestions([MODE, SKILL]);
  const other = entry('mode=auto');
  assert.ok(other, 'the field knows the mode');
  selection.take(other);
  assert.deepEqual(on(), [SKILL.id, 'mode:auto']);
  selection.toggle(MODE.id, true);
  assert.deepEqual(on(), [MODE.id, SKILL.id]);
});

test('off here is no thing that comes along, but it is something to do', async () => {
  const { selection, entry, modelOf } = await setup();
  const images = entry('tool:generate_image', modelOf({ generate_image: 'everywhere' }));
  assert.ok(images.off, 'on everywhere, so it can stay out');
  const row = selection.leaveOut(images);
  assert.deepEqual([selection.things(), selection.changes(), selection.stateOf(images)], [0, true, 'without']);
  const { item, back } = selection.itemsOf(row);
  assert.equal(item.choice, 'offHere');
  assert.equal(back.choice, 'inherit');
});

test('entering: what is ticked comes, what lost its tick goes, and a second time nothing', async () => {
  const { selection } = await setup();
  selection.applySuggestions([MODE, SKILL, folder('a')]);
  assert.deepEqual(selection.asking().map((row) => row.key), []);
  selection.toggle('folder:/a', true);
  assert.deepEqual(selection.asking().map((row) => row.key), ['folder:/a']);
  const { suggestions } = selection.plan();
  assert.deepEqual(suggestions.map((row) => row.key), [MODE.id, SKILL.id, 'folder:/a']);
  for (const row of suggestions) row.done = { back: () => {} };
  assert.deepEqual([selection.changes(), selection.entered()], [false, true]);
  selection.toggle(MODE.id, false);
  const again = selection.plan();
  assert.deepEqual([again.undo.map((row) => row.key), again.suggestions, again.picks], [[MODE.id], [], []]);
});

test('read again: ticks stay, what came true elsewhere has no row any more', async () => {
  const { selection, entry, modelOf, keys, on } = await setup();
  selection.applySuggestions([MODE, folder('a')]);
  selection.toggle(MODE.id, false);
  selection.take(entry('tool:generate_image'));
  selection.applySuggestions([MODE]);
  selection.applyModel(modelOf());
  assert.deepEqual(keys(), [MODE.id, 'tool:generate_image']);
  assert.deepEqual(on(), ['tool:generate_image']);
  selection.applyModel(modelOf({ generate_image: 'everywhere' }));
  assert.deepEqual(keys(), [MODE.id]);
});

test('a fourth suggestion waits, even if main forgot to say so', async () => {
  const { selection, keys, on } = await setup();
  selection.applySuggestions([MODE, folder('a'), folder('b'), { ...SKILL }]);
  assert.deepEqual([keys().length, selection.hidden(), on()], [3, 1, [MODE.id]]);
  selection.showMore();
  assert.deepEqual([keys().length, selection.hidden(), on()], [4, 0, [MODE.id]]);
});
