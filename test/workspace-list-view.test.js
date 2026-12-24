// What the list of workspaces says (#1680), without DOM: groups, times, the
// second line, the words for what a workspace has of its own, and the search.

const test = require('node:test');
const assert = require('node:assert/strict');
const { importRenderer } = require('./helpers/dom.js');

const NOW = new Date(2026, 11, 23, 9, 30);
const at = (...parts) => new Date(...parts).getTime();
const plural = (key, count) => `${count} ${key}`;

async function view(t, locale = 'en') {
  const { setLocale } = await importRenderer('i18n.js');
  setLocale(locale, { force: true });
  t.after(() => setLocale('en', { force: true }));
  return importRenderer('utils', 'workspace-list-view.js');
}

const room = (name, patch = {}) => ({ root: `/w/${name}`, name, at: null, state: null, missing: false, chat: null, ...patch });
const chat = (patch) => ({ id: 'c', title: 'Beans', recap: null, lastQuestion: null, ...patch });

test('now first — what waits before what works —, then the last days, months, and the rest', async (t) => {
  const { groupRooms } = await view(t);
  const rooms = [
    room('never'),
    room('last-year', { at: at(2025, 10, 3) }),
    room('october', { at: at(2026, 9, 3) }),
    room('works', { at: at(2026, 11, 23, 9), state: 'working' }),
    room('yesterday', { at: at(2026, 11, 22) }),
    room('today', { at: at(2026, 11, 23, 8) }),
    room('waits', { at: at(2026, 10, 1), state: 'waiting' }),
    room('december', { at: at(2026, 11, 16, 23, 59) }),
  ];
  const groups = groupRooms(rooms, { now: NOW }).map((group) => [group.label, group.recent, group.rooms.map(({ name }) => name)]);
  assert.deepEqual(groups, [
    ['Now', true, ['waits', 'works']],
    ['Last 7 days', true, ['today', 'yesterday']],
    ['December', false, ['december']],
    ['October', false, ['october']],
    ['Older', false, ['last-year', 'never']],
  ]);
});

test('times read as people say them, in the language of the interface', async (t) => {
  const { roomTime } = await view(t);
  assert.match(roomTime(at(2026, 11, 23, 8, 5), { now: NOW }), /^today, 8:05\sAM$/);
  assert.match(roomTime(at(2026, 11, 22, 17, 40), { now: NOW }), /^yesterday, 5:40\sPM$/);
  assert.match(roomTime(at(2026, 11, 20, 10), { now: NOW }), /^Sunday, /);
  assert.match(roomTime(at(2026, 9, 3), { now: NOW }), /October/);
  assert.match(roomTime(at(2025, 9, 3), { now: NOW }), /2025/);
  assert.equal(roomTime(null, { now: NOW }), '');
  const german = await view(t, 'de');
  assert.match(german.roomTime(at(2026, 11, 22, 17, 40), { now: NOW }), /^gestern, 17:40/);
});

test('the second line: the sentence, else the last question in quotes, else the chat\'s name', async (t) => {
  const { roomLine } = await view(t);
  assert.deepEqual(roomLine(room('a', { chat: chat({ recap: 'You planted.', lastQuestion: 'Where?' }) })), { text: 'You planted.', quoted: false });
  assert.deepEqual(roomLine(room('a', { chat: chat({ lastQuestion: 'Where do the beans go?' }) })), { text: '“Where do the beans go?”', quoted: true });
  assert.deepEqual(roomLine(room('a', { chat: chat() })), { text: 'Beans', quoted: false });
  assert.equal(roomLine(room('a')).text, 'No chat yet');
});

test('a last question of a word or two gives way to the chat\'s title, if that says more', async (t) => {
  const { roomLine, matchRoom } = await view(t);
  const line = (patch) => roomLine(room('a', { chat: chat(patch) }));
  for (const lastQuestion of ['ja', '/traffic', ' all  folders ', 'yes, do it']) {
    assert.deepEqual(line({ lastQuestion }), { text: 'Beans', quoted: false }, lastQuestion);
  }
  assert.deepEqual(line({ lastQuestion: 'yes, please do it' }), { text: '“yes, please do it”', quoted: true });
  assert.equal(line({ lastQuestion: 'ja', recap: 'You planted.' }).text, 'You planted.', 'the sentence comes first');
  assert.equal(line({ lastQuestion: 'Beans', title: 'beans' }).text, '“Beans”', 'a title taken from the question says no more');
  assert.equal(line({ lastQuestion: 'ja', title: '' }).text, '“ja”');
  assert.equal(line({ lastQuestion: 'ja', title: { key: 'chat.title.new' } }).text, '“ja”', 'a chat without a title has none to show');
  assert.equal(matchRoom(room('a', { chat: chat({ lastQuestion: '/traffic' }) }), 'traffic').because.kind, 'question', 'still found by the question');
});

test('what a workspace has of its own, in words', async (t) => {
  const { ownItemWords } = await view(t);
  const words = (item) => { const { name, what } = ownItemWords(item, plural); return [name, what]; };
  assert.deepEqual(words({ kind: 'skill', name: 'docx' }), ['docx', 'Skill']);
  assert.deepEqual(words({ kind: 'skill', name: 'docx', off: true }), ['docx', 'Skill, off here']);
  assert.deepEqual(words({ kind: 'rules', name: 'units' }), ['units', 'Rule']);
  assert.deepEqual(words({ kind: 'rules', off: true }), ['Rules', 'off here']);
  assert.deepEqual(words({ kind: 'agents' }), ['AGENTS.md', 'Instructions']);
  assert.deepEqual(words({ kind: 'memory', count: 2 }), ['2 workspaceList.own.facts', 'Memory']);
  assert.deepEqual(words({ kind: 'python', value: './.venv/bin/python' }), ['./.venv/bin/python', 'Python interpreter']);
  assert.deepEqual(words({ kind: 'search', name: 'web_search' }), ['web_search', 'Tool'], 'a kind without a word of its own is a tool');
});

test('the search looks in name, path, sentence, question, chat and own things', async (t) => {
  const { matchRoom } = await view(t);
  const garden = room('garden', { root: '/Users/u/Projects/garden', chat: chat({ recap: 'Du hast über Beete gesprochen.', lastQuestion: 'Passt der Mangold?' }) });
  const own = [{ kind: 'mcp', name: 'ticket-desk', what: 'MCP server', off: false }];
  const because = (query) => { const match = matchRoom(garden, query, own); return match && (match.because?.kind ?? 'shown'); };
  assert.equal(because(''), 'shown');
  assert.equal(because('GARD'), 'shown');
  assert.equal(because('uber'), 'shown', 'without the dots');
  assert.equal(because('mangold'), 'question');
  assert.equal(because('beans'), 'chat');
  assert.equal(because('projects'), 'path');
  assert.equal(because('mcp'), 'own');
  assert.equal(because('garden ticket'), 'own', 'every word counts, wherever it is');
  assert.equal(because('garden zzz'), null);
});
