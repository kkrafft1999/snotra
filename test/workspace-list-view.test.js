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
  assert.deepEqual(words({ kind: 'web', value: 'perplexity' }), ['Perplexity', 'Search provider']);
  assert.deepEqual(words({ kind: 'search', name: 'web_search' }), ['web_search', 'Tool'], 'a kind without a word of its own is a tool');
});

test('the kit counts what a workspace has of its own, kind by kind', async (t) => {
  const { roomKit } = await view(t);
  const says = (items, id) => { const kind = roomKit(items, plural).find((entry) => entry.id === id); return kind.own ? kind.text : null; };
  const n = (key, count) => `${count} workspaceList.kit.${key}`;
  assert.deepEqual(roomKit([], plural).map((kind) => kind.id), ['memory', 'rules', 'skill', 'files', 'shell', 'web', 'mcp', 'image', 'chats', 'settings']);
  assert.equal(says([{ kind: 'memory', count: 8 }], 'memory'), n('facts', 8));
  assert.equal(says([{ kind: 'rules', name: 'units' }, { kind: 'rules', off: true }], 'rules'), 'Off here', 'rules that are off count for nothing');
  assert.equal(says([{ kind: 'rules', name: 'units' }, { kind: 'agents' }], 'rules'), n('own.rules', 2), 'AGENTS.md is one of them (#1696)');
  assert.equal(says([{ kind: 'rules', part: 'global', off: true }], 'rules'), 'Global rules off here');
  assert.equal(says([{ kind: 'memory', count: 2 }, { kind: 'memory', part: 'self', off: true }], 'memory'), `${n('facts', 2)}, Remembering on its own off here`);
  assert.equal(says([{ kind: 'skill', name: 'a' }, { kind: 'skill', name: 'b' }, { kind: 'skill', name: 'b', off: true }], 'skill'), `${n('own.skill', 1)}, ${n('off', 1)}`);
  assert.equal(says([{ kind: 'skill', name: 'a' }, { kind: 'skill', name: 'b', idle: true }], 'skill'), `${n('own.skill', 1)}, ${n('idle', 1)}`, 'in the folder, but not switched on');
  assert.equal(says([{ kind: 'skill', name: 'web_search' }], 'skill'), n('own.skill', 1), 'a skill called like a tool');
  assert.equal(says([{ kind: 'mcp', name: 'a' }, { kind: 'mcp', name: 'b', readOnly: true }], 'mcp'), `${n('own.mcp', 1)}, ${n('readOnly', 1)}`);
  assert.equal(says([{ kind: 'folder', name: 'x' }, { kind: 'files', name: 'write_file_text', off: true }], 'files'), `${n('folder', 1)}, ${n('toolsOff', 1)}`);
  assert.equal(says([{ kind: 'host', name: 'h' }, { kind: 'program', name: 'git' }, { kind: 'python', value: './.venv' }], 'shell'), `${n('program', 1)}, ${n('host', 1)}, its own Python interpreter`);
  assert.equal(says([{ kind: 'web', name: 'web_search', off: true }], 'web'), 'Search the web off here');
  assert.equal(says([{ kind: 'web', name: 'web_search', off: true }, { kind: 'web', name: 'fetch_url', off: true }], 'web'), 'Off here');
  assert.equal(says([{ kind: 'web', value: 'perplexity' }], 'web'), 'Search with Perplexity');
  assert.equal(says([{ kind: 'chats', name: 'read_chats' }], 'chats'), 'Read chats of other workspaces');
  assert.equal(says([{ kind: 'mode', value: 'auto' }, { kind: 'sandbox', off: true }], 'settings'), 'Mode: Auto, Sandbox off here');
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
