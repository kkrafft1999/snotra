'use strict';

// One search over everything a workspace can have (#1682), without the DOM:
// what is found by which word, and what Return does with it. The index is
// built from the rows `describeWorkspacePage()` makes, so these tests start
// from what main answers and not from made-up entries. The field itself is
// tested in workspace-search-dom.test.js.

const test = require('node:test');
const assert = require('node:assert/strict');
const { importRenderer, setupRendererDom } = require('./helpers/dom.js');
const contracts = require('../src/shared/contracts');
const { MESSAGES } = require('../src/shared/i18n');
const { createWorkspaceToolRegistry } = require('../src/application/tools/workspace-tool-registry');

const ROOT = '/Users/u/garden-planner';

/** Skills as people write them, in both languages; several name a word they are *not* for. */
const SKILLS = [
  ['mail-cli', 'Searches, reads and answers mail and saves drafts. Do not use for appointments and calendars (calendar-cli).'],
  ['calendar-cli', 'Lists appointments, finds free slots and books rooms.'],
  ['protokoll', 'Schreibt aus der Mitschrift einer Besprechung ein Protokoll. Nicht verwenden für Termine und Kalender.'],
  ['xlsx', 'Reads, calculates and writes spreadsheets.'],
  ['docx', 'Liest und schreibt Word-Dokumente nach einer Vorlage.'],
  ['pptx', 'Builds slides from an outline.'],
  ['praesentieren', 'Übt einen Vortrag mit dir.'],
  ['research', 'Collects sources from the internet, compares them and names each one.'],
  ['umlaute', 'Prüft Überschriften auf Größe und Maß.'],
];

const scoped = (name, scope, extra = {}) => ({ name, scope, on: scope === 'everywhere' || scope === 'here', reason: null, setup: null, ...extra });

function sources(patch = {}) {
  return {
    config: {
      skills: SKILLS.map(([name, description], i) => ({ name, description, source: 'user-agents', state: i === 0 ? 'on' : 'off', scope: i === 0 ? 'everywhere' : 'off' })),
      tools: [
        scoped('read_file', 'everywhere', { group: 'read' }),
        scoped('write_file', 'everywhere', { group: 'write' }),
        scoped('delete_item', 'offHere', { group: 'write' }),
        scoped('shell_execute', 'offHere', { group: 'exec' }),
        scoped('run_python', 'offHere', { group: 'exec', execution: 'python' }),
        scoped('web_search', 'offHere', { group: 'web' }),
        scoped('fetch_url', 'everywhere', { group: 'web' }),
        scoped('generate_image', 'everywhere', { group: 'image', on: false, reason: 'notConfigured', setup: 'imageGeneration' }),
        scoped('view_image', 'everywhere', { group: 'image' }),
        scoped('search_chats', 'everywhere', { group: 'read' }),
        scoped('read_chats', 'offHere', { group: 'read', otherWorkspaces: true }),
      ],
      mcpServers: [
        { id: 'tracker', available: false, scope: 'offHere' },
        { id: 'broken', available: true, scope: 'everywhere' },
      ],
      workspaceSettings: {
        pythonInterpreter: { base: '', workspace: null },
        defaultModel: { base: 'p1', workspace: null },
      },
    },
    catalog: {
      servers: [
        { id: 'tracker', label: 'Work', enabled: true, knownTools: ['jira_get_issue', 'jira_search'] },
        { id: 'broken', label: 'Broken', enabled: true },
      ],
      connections: [{ serverId: 'broken', state: 'failed', error: 'refused' }],
    },
    python: { available: true, found: true, enabled: true, command: 'python3', version: 'Python 3.12.4' },
    overview: {
      homeDir: '/Users/u',
      sandbox: { isolated: true, status: 'isolated' },
      platformCapabilities: { executionSandbox: true },
      global: { programs: [], hosts: ['pypi.org'], readFolders: [], environment: [] },
      workspaces: [{
        root: ROOT, sandboxOff: true, programs: [{ path: '/usr/bin/git', domains: ['github.com'], writePaths: [] }],
        hosts: ['api.example.com'], readFolders: [{ path: '/Users/u/photos' }], environment: [{ name: 'LANG', value: 'de_DE.UTF-8' }],
      }],
    },
    permissions: { workspaceMode: 'smart', workspaceRules: [], encryptionAvailable: true },
    knowledge: {
      rules: [
        { level: 'workspace', enabled: true, enabledHere: false, workspace: false, available: true, files: [{ name: 'beds', description: 'How beds are named', on: true }] },
        { level: 'user', enabled: true, available: true, files: [{ name: 'writing', description: 'Short sentences', on: false }] },
      ],
      agents: { enabled: true, workspace: null, files: [{ source: 'workspace-agents', path: 'AGENTS.md', inFolder: true }] },
    },
    memory: { available: true, scopes: [{ scope: 'workspace', path: '/x/.agents/memory.md', enabled: false, enabledHere: false, workspace: null, entries: [{}] }] },
    releases: { available: true, paired: false, released: [] },
    llm: { providers: [{ id: 'openai', defaultModel: 'gpt-5' }], presets: [{ id: 'p1', providerId: 'openai', model: 'gpt-5', configured: true }, { id: 'p2', providerId: 'openai', model: 'gpt-5-mini', configured: true }] },
    files: { '/usr/bin/git': 'executable' },
    ...patch,
  };
}

async function setup(t, { locale = 'en', data = sources() } = {}) {
  const dom = setupRendererDom();
  t.after(dom.cleanup);
  t.after(() => dom.window.happyDOM.close());
  const { setLocale } = await importRenderer('i18n.js');
  setLocale(locale, { force: true });
  const { describeWorkspacePage } = await importRenderer('utils', 'workspace-page-view.js');
  const search = await importRenderer('utils', 'workspace-search.js');
  const model = describeWorkspacePage(data, { root: ROOT });
  const index = search.buildSearchIndex(model);
  const ids = (query) => search.searchWorkspace(index, query).hits.map((hit) => hit.entry.id);
  return { ...search, model, index, ids, first: (query) => ids(query)[0] ?? null, entry: (id) => index.find((candidate) => candidate.id === id) };
}

for (const locale of ['en', 'de']) {
  test(`${locale}: everyday words of both languages find the right thing first`, async (t) => {
    const s = await setup(t, { locale });
    const wanted = {
      termin: 'skill:calendar-cli', Termine: 'skill:calendar-cli', kalender: 'skill:calendar-cli', appointment: 'skill:calendar-cli', appointments: 'skill:calendar-cli', calendar: 'skill:calendar-cli',
      excel: 'skill:xlsx', tabelle: 'skill:xlsx', spreadsheet: 'skill:xlsx',
      internet: 'tool:web_search', google: 'tool:web_search', online: 'tool:web_search', webseite: 'tool:fetch_url', website: 'tool:fetch_url',
      word: 'skill:docx', powerpoint: 'skill:pptx', folien: 'skill:pptx', slides: 'skill:pptx',
      mail: 'skill:mail-cli', email: 'skill:mail-cli', 'e-mail': 'skill:mail-cli', 'E-Mails': 'skill:mail-cli',
      jira: 'mcp:tracker', ticket: 'mcp:tracker',
      terminal: 'tool:shell_execute', statistik: 'tool:run_python', statistics: 'tool:run_python',
      foto: 'tool:view_image', malen: 'tool:generate_image', draw: 'tool:generate_image',
      nachfragen: 'mode=ask-all', 'gpt-5-mini': 'model=p2', protokoll: 'skill:protokoll', minutes: 'skill:protokoll',
      sandbox: 'sandbox', merken: 'memory:workspace', remember: 'memory:workspace',
      'ich brauche termine': 'skill:calendar-cli', 'I need a calendar': 'skill:calendar-cli', 'skill kalender': 'skill:calendar-cli',
      git: 'program-here:/usr/bin/git', 'pypi.org': 'host-everywhere:pypi.org',
    };
    const found = Object.fromEntries(Object.keys(wanted).map((query) => [query, s.first(query)]));
    assert.deepEqual(found, wanted);
  });
}

test('umlauts, capitals and one slip of the finger do not get in the way', async (t) => {
  const s = await setup(t, { locale: 'de' });
  for (const query of ['präsentation', 'Prasentation', 'PRÄSENTATION', 'praesentation']) assert.equal(s.first(query), 'skill:pptx', query);
  for (const query of ['uberschriften', 'überschriften', 'ueberschriften', 'maß', 'MASS']) assert.equal(s.first(query), 'skill:umlaute', query);
  for (const [query, id] of [['exel', 'skill:xlsx'], ['excle', 'skill:xlsx'], ['kalneder', 'skill:calendar-cli'], ['calender', 'skill:calendar-cli'], ['intrnet', 'tool:web_search'], ['tremin', 'skill:calendar-cli']]) {
    assert.equal(s.first(query), id, query);
  }
});

test('a word that is not there finds nothing, a slip does not turn one word into another', async (t) => {
  const s = await setup(t);
  for (const query of ['rechnung', 'invoice', 'quux', 'zzz', '…', '   ', '']) assert.deepEqual(s.ids(query), [], JSON.stringify(query));
  assert.equal(s.fitOf('word', 'work', { loose: true }), 0);
  assert.ok(s.fitOf('exel', 'excel', { loose: true }) > 0);
});

test('a skill is not found by what its description says it is not for', async (t) => {
  const s = await setup(t);
  const hits = s.ids('termine');
  assert.equal(hits[0], 'skill:calendar-cli');
  assert.equal(hits.includes('skill:mail-cli'), false);
});

test('the name of a kind finds the kind; what can be added is found as well', async (t) => {
  const s = await setup(t);
  assert.equal(s.first('procedures'), 'kind:skill');
  assert.ok(s.ids('commands').includes('kind:shell'));
  assert.deepEqual(s.ids('folder').slice(0, 2), ['add:folder:add-read', 'add:folder:add-write']);
  assert.ok(s.ids('host').includes('add:host'));
  assert.ok(s.ids('variable').includes('add:environment'));
  // What an "Add …" menu switches on is a row already; it is not there twice.
  assert.equal(s.index.filter((entry) => entry.name === 'xlsx').length, 1);
  assert.equal(new Set(s.index.map((entry) => entry.id)).size, s.index.length, 'every entry has an id of its own');
});

test('Return does what the row\'s own menu does, for every sort of row', async (t) => {
  const s = await setup(t);
  const says = (id) => { const { action, item } = s.entry(id); return [action, item?.choice ?? null, item?.names ?? item?.value ?? null]; };
  // A switch: the menu's own item, name for name.
  assert.deepEqual(says('tool:web_search'), ['switch', 'inherit', ['web_search']]);
  assert.deepEqual(says('tool:run_python'), ['switch', 'here', ['run_python']], 'what runs commands is granted (#1696)');
  assert.deepEqual(says('tool:shell_execute'), ['switch', 'here', ['shell_execute']]);
  assert.deepEqual(says('mcp:tracker'), ['switch', 'follow', ['tracker']]);
  assert.deepEqual(says('read-chats'), ['switch', 'here', ['read_chats']]);
  assert.deepEqual(says('rules:workspace'), ['switch', 'inherit', null]);
  assert.deepEqual(says('memory:workspace'), ['switch', 'here', true]);
  assert.deepEqual(says('sandbox'), ['switch', 'sandbox-on', true]);
  assert.deepEqual(says('mode=ask-all'), ['switch', 'mode:ask-all', 'ask-all']);
  assert.deepEqual(says('model=p2'), ['switch', 'model:p2', 'p2']);
  // A group that is partly on: both ways are on its row.
  assert.deepEqual(says('tools:write'), ['show', null, null]);
  // The item is the one of the row, not a copy that could drift.
  for (const entry of s.index.filter((candidate) => candidate.type !== 'add' && candidate.item)) {
    assert.equal(entry.row.menu.items.includes(entry.item) || entry.row.readOnlyItem === entry.item, true, entry.id);
  }
  // On already: nothing happens.
  for (const id of ['tool:fetch_url', 'tool:view_image', 'skill:mail-cli', 'mode=smart', 'agents:workspace-agents', 'host-here:api.example.com', 'host-everywhere:pypi.org', 'read-here:/Users/u/photos', 'program-here:/usr/bin/git', 'env-here:LANG', 'folder']) {
    assert.deepEqual(says(id), ['none', null, null], id);
  }
  // Something is missing, or switched somewhere else: there.
  assert.deepEqual(says('tool:generate_image'), ['link', null, null]);
  assert.deepEqual(says('rule:user:writing'), ['link', null, null]);
  assert.deepEqual(says('skill:xlsx'), ['link', null, null], 'global skills are used as a whole');
  assert.deepEqual(says('mcp:broken'), ['show', null, null]);
  assert.deepEqual(says('mode'), ['show', null, null]);
  // What was not allowed yet goes through the dialog that allows it.
  for (const id of ['add:host', 'add:program', 'add:environment', 'add:rule', 'add:folder:add-read']) assert.equal(s.entry(id).action, 'add', id);
});

test('it says beforehand where the system asks', async (t) => {
  const s = await setup(t);
  assert.deepEqual(s.index.filter((entry) => entry.asks).map((entry) => entry.id), ['tool:shell_execute', 'tool:run_python', 'mode=auto']);
});

test('what is on is switched off only where that can be taken back in one step', async (t) => {
  const s = await setup(t);
  const off = Object.fromEntries(s.index.filter((entry) => entry.off).map((entry) => [entry.id, entry.off.choice]));
  assert.deepEqual(off, {
    'agents:workspace-agents': 'offHere', 'tools:read': 'offHere', 'tool:fetch_url': 'offHere', 'tool:view_image': 'offHere', 'tool:search_chats': 'offHere',
  });
});

test('a group that is off here as a whole is switched on as a whole', async (t) => {
  const data = sources();
  data.config.tools.find((tool) => tool.name === 'write_file').scope = 'offHere';
  data.config.tools.find((tool) => tool.name === 'write_file').on = false;
  const s = await setup(t, { data });
  const { action, item } = s.entry('tools:write');
  assert.deepEqual([action, item.choice, item.names], ['switch', 'inherit', ['write_file', 'delete_item']]);
});

test('a part that could not be read has no entries, and the rest is still found', async (t) => {
  const s = await setup(t, { data: sources({ config: null, overview: null }) });
  assert.equal(s.first('internet'), 'kind:web', 'the kind is there, its tools are not');
  assert.equal(s.first('merken'), 'memory:workspace');
});

test('hits say why: the words to mark, or the word that is not on screen', async (t) => {
  const s = await setup(t, { locale: 'de' });
  const [calendar] = s.searchWorkspace(s.index, 'termin').hits;
  assert.deepEqual([...calendar.marks], ['calendar']);
  assert.equal(calendar.because, null);
  const [web] = s.searchWorkspace(s.index, 'internet').hits;
  assert.equal(web.because, 'internet');
  assert.equal(s.searchWorkspace(s.index, 'jira').hits[0].because, 'jira_get_issue');
  assert.equal(s.searchWorkspace(s.index, 'gesprach').hits[0].because, 'gespräch', 'as it is written, not as it was typed');
  assert.deepEqual(s.markWords('calendar-cli', new Set(['calendar'])).map((part) => [part.text, part.marked]), [['calendar', true], ['-', false], ['cli', false]]);
});

test('many hits are cut and counted', async (t) => {
  const data = sources();
  data.config.skills = Array.from({ length: 60 }, (_, i) => ({ name: `annex-${i}`, description: `Checks annex ${i}.`, source: 'user-agents', state: 'off', scope: 'off' }));
  const s = await setup(t, { data });
  const { hits, more } = s.searchWorkspace(s.index, 'annex');
  assert.equal(hits.length, s.MAX_HITS);
  assert.equal(more, 60 - s.MAX_HITS);
});

test('every built-in tool with a name for people, every kind, mode and topic has its words in both languages', async (t) => {
  const { SEARCH_TOPICS } = await setup(t);
  const tools = createWorkspaceToolRegistry({ fsService: {} }).listDefinitions().map((tool) => tool.name).filter((name) => contracts.isNamedTool(name) && name !== 'read_chats');
  assert.ok(tools.length >= 7);
  const keys = [
    ...tools.map((name) => `words.tool.${name}`), 'words.chats.others',
    ...contracts.WORKSPACE_KINDS.map((kind) => `words.kind.${kind.id}`),
    ...Object.values(contracts.TOOL_PERMISSION_MODES).map((mode) => `words.mode.${mode}`),
    ...SEARCH_TOPICS.map((topic) => `topic.${topic}`),
  ];
  const missing = ['en', 'de'].flatMap((locale) => keys.filter((key) => !MESSAGES[locale][`workspaceSearch.${key}`]).map((key) => `${locale}: ${key}`));
  assert.deepEqual(missing, []);
  const topicsInMessages = Object.keys(MESSAGES.en).filter((key) => key.startsWith('workspaceSearch.topic.')).map((key) => key.split('.').at(-1));
  assert.deepEqual(topicsInMessages.sort(), [...SEARCH_TOPICS].sort(), 'no topic without its words, no words without a topic');
});
