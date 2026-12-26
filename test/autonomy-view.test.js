// What Snotra does on its own in a workspace and what it asks about, in words
// (#448, #1696): the sentence below the default mode, and *In detail* a line
// for each kind of call. The overviews are built by main's own builder, so the
// words are tested against what main would really send.

const test = require('node:test');
const assert = require('node:assert/strict');
const { importRenderer } = require('./helpers/dom.js');
const { describeSecurityOverview } = require('../src/application/permissions/security-overview');

const ROOT = '/work/snotra';
const SANDBOX = { status: 'isolated', isolated: true, reason: '', platform: 'darwin' };

function tool(name, riskClasses, extra = {}) {
  return { name, shortDescription: `${name} does its job.`, riskClasses, available: true, disabled: false, mcpServer: null, ...extra };
}

const TOOLS = [
  tool('read_file_text', ['read']), tool('write_file_text', ['write'], { mayOverwrite: true }), tool('edit_file', ['write']),
  tool('shell_execute', ['execute']), tool('fetch_url', ['external']),
];

async function words(patch = {}, locale = 'en') {
  const { setLocale } = await importRenderer('i18n.js');
  setLocale(locale, { force: true });
  const { autonomyRows, autonomySentence } = await importRenderer('utils', 'autonomy-view.js');
  const overview = describeSecurityOverview({ root: ROOT, mode: 'smart', tools: TOOLS, execution: { sandbox: SANDBOX, programAllowances: [] }, ...patch });
  const rows = autonomyRows(overview);
  return { sentence: autonomySentence(overview), rows, row: (key) => rows.find((entry) => entry.key === key) };
}

test('Smart: one sentence for the whole, and six kinds of calls with their state and why', async () => {
  const { sentence, rows, row } = await words();
  assert.equal(sentence, 'In this workspace, Snotra reads without asking, asks before changing a file, asks before every command (in the sandbox), and asks before it uses the web or MCP.');
  assert.deepEqual(rows.map((entry) => entry.key), ['read', 'read-sensitive', 'write', 'delete', 'execute', 'external']);
  assert.deepEqual([row('read').state, row('write').state, row('execute').status], ['Runs', 'Asks', 'asks']);
  assert.match(row('read').reason, /“Smart” reads without asking/);
  assert.deepEqual(rows.map((entry) => entry.exceptions).filter(Boolean), [], 'nothing configured, no exception');
});

test('Always ask and Auto say what they do', async () => {
  const ask = await words({ mode: 'ask-all' });
  assert.match(ask.sentence, /asks before reading, asks before changing/);
  assert.equal(ask.row('read').reason, '“Always ask” asks before every call.');
  const auto = await words({ mode: 'auto' });
  assert.match(auto.sentence, /reads without asking, changes files without asking, runs commands without asking/);
  assert.equal(auto.row('write').reason, '“Auto” runs it without asking.');
});

test('allowances, blocks, remembered commands, hosts and session allowances are the exceptions of their kind', async () => {
  const allow = (id, pathPattern, scope = 'global') => ({ id, effect: 'allow', scope, root: scope === 'workspace' ? ROOT : null, tool: null, riskClass: 'write', pathPattern });
  const { row } = await words({
    globalRules: [allow('a', 'docs/**'), allow('b', '*.md'), { id: 'd', effect: 'deny', scope: 'global', root: null, tool: null, riskClass: 'write', pathPattern: '.git/**' }],
    workspaceRules: [
      allow('c', 'notes/**', 'workspace'),
      { id: 'cmd', effect: 'allow', scope: 'workspace', root: ROOT, tool: 'shell_execute', riskClass: null, pathPattern: '**', command: 'npm test', cwd: '.' },
    ],
    execution: { sandbox: SANDBOX, programAllowances: [], workspaceHosts: ['gitlab.example.com:22', '*.pytorch.org'], globalHosts: ['gitlab.example.com:22'] },
    sessionGrants: [{ id: 'g', tool: 'edit_file', classes: ['write'], chatId: 'c', chatTitle: 'Release', current: true, scope: null }],
  });
  assert.equal(row('write').exceptions, '3 allowances · 1 session allowance · blocked on .git/**');
  assert.equal(row('execute').exceptions, '3 connections kept open · 1 remembered command', 'kept open here or everywhere: both reach the run');
});

test('all tools off: every kind is off, and the sentence says so', async () => {
  const { sentence, rows } = await words({ tools: TOOLS.map((entry) => ({ ...entry, disabled: true })) });
  assert.equal(rows.every((entry) => entry.status === 'off' && entry.state === 'Off'), true);
  assert.match(sentence, /reads nothing, changes no files, runs no commands, and uses no external service/);
});

test('without the sandbox the sentence says so; without a folder it speaks of none', async () => {
  const off = await words({ execution: { sandbox: SANDBOX, workspaceSandboxDisabled: true, unisolated: true } });
  assert.match(off.sentence, /asks before every command \(without the sandbox\)/);
  const none = await words({ root: null });
  assert.match(none.sentence, /^Without a folder Snotra/);
  assert.match(none.row('read').reason, /folders of switched-on skills/);
});

test('German: the same, derived and complete', async () => {
  const { sentence, rows } = await words({}, 'de');
  assert.match(sentence, /^In diesem Raum .*\.$/);
  for (const { name, state, reason } of rows) for (const text of [name, state, reason]) assert.doesNotMatch(text, /^$|^security\.|^permissions\./);
  const { setLocale } = await importRenderer('i18n.js');
  setLocale('en', { force: true });
});
