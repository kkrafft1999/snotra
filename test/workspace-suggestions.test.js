// The rules behind the welcome's suggestions (#1585): what lies in the folder,
// held against what this computer has. No model, and nothing suggested that
// one click cannot give.

const test = require('node:test');
const assert = require('node:assert/strict');
const { suggestForWorkspace, namedPaths, isSkillFor, MAX_SHOWN_SUGGESTIONS, MAX_SUGGESTED_FOLDERS } = require('../src/application/permissions/workspace-suggestions');

const input = (patch = {}) => ({
  files: [], gitlabCi: false, outsideFolders: [], sharedLibrary: false, mode: 'smart', skills: [], mcpServers: [], ...patch,
});
const ids = (patch) => suggestForWorkspace(input(patch)).map((entry) => entry.id);

test('office files suggest a skill the user has and that is off here', () => {
  const files = ['a.docx', 'sub/b.DOCX', 'sub/~$b.docx', 'old.doc', 'notes.md'];
  const [suggestion] = suggestForWorkspace(input({ files, skills: [{ name: 'docx', off: true }] }));
  assert.deepEqual(suggestion, { id: 'skill:docx', kind: 'skill', name: 'docx', preselected: true, reason: 'word', count: 3 });
  assert.deepEqual(ids({ files, skills: [{ name: 'docx', off: false }] }), [], 'on already');
  assert.deepEqual(ids({ files, skills: [{ name: 'word-letters', off: true }, { name: 'docx', off: false }] }), [], 'another one does the job');
  assert.deepEqual(ids({ files, skills: [{ name: 'xlsx', off: true }] }), [], 'no skill for it');
  assert.deepEqual(ids({ files: ['a.md'], skills: [{ name: 'docx', off: true }] }), [], 'no file for it');
});

test('a skill is for a format by its name, not when it only writes one', () => {
  assert.equal(isSkillFor('docx', ['docx', 'word']), true);
  assert.equal(isSkillFor('company-word-template', ['docx', 'word']), true);
  assert.equal(isSkillFor('md-to-docx', ['docx', 'word']), false);
  assert.equal(isSkillFor('md-2-pdf', ['pdf']), false);
  assert.equal(isSkillFor('password-check', ['docx', 'word']), false);
});

test('.gitlab-ci.yml suggests a GitLab server that is set up and not on here', () => {
  const server = { id: 'srv1', label: 'GitLab', available: false };
  const [suggestion] = suggestForWorkspace(input({ gitlabCi: true, mcpServers: [server] }));
  assert.deepEqual([suggestion.id, suggestion.name, suggestion.target], ['mcp:srv1', 'GitLab', 'srv1']);
  assert.deepEqual(ids({ gitlabCi: true, mcpServers: [{ ...server, available: true }] }), []);
  assert.deepEqual(ids({ gitlabCi: true }), [], 'none set up: nothing a click could give');
  assert.deepEqual(ids({ mcpServers: [server] }), []);
});

test('a shared library suggests to ask always; folders outside are never ticked', () => {
  assert.deepEqual(ids({ sharedLibrary: true }), ['mode:ask-all']);
  assert.deepEqual(ids({ sharedLibrary: true, mode: 'ask-all' }), []);
  const folders = suggestForWorkspace(input({ outsideFolders: ['/a', '/b', '/c', '/d'] }));
  assert.equal(folders.length, MAX_SUGGESTED_FOLDERS);
  assert.equal(folders.some((entry) => entry.preselected), false);
});

test('the best three stand first, the rest waits without a tick', () => {
  const suggested = suggestForWorkspace(input({
    files: ['a.docx', 'b.docx', 'c.xlsx', 'd.xlsx', 'e.xlsx', 'f.pdf'],
    skills: ['docx', 'xlsx', 'pdf'].map((name) => ({ name, off: true })),
    gitlabCi: true, mcpServers: [{ id: 'srv1', label: 'GitLab', available: false }],
    sharedLibrary: true, outsideFolders: ['/a'],
  }));
  assert.deepEqual(suggested.map((entry) => entry.id), ['mode:ask-all', 'mcp:srv1', 'skill:xlsx', 'skill:docx', 'skill:pdf', 'folder:/a']);
  assert.deepEqual(suggested.map((entry) => [entry.preselected, entry.more === true]), [
    [true, false], [true, false], [true, false], [false, true], [false, true], [false, true],
  ]);
  assert.equal(MAX_SHOWN_SUGGESTIONS, 3);
});

test('as many files of two kinds: the order of the kinds decides', () => {
  const skills = [{ name: 'xlsx', off: true }, { name: 'docx', off: true }];
  assert.deepEqual(ids({ files: ['b.xlsx', 'a.docx'], skills }), ['skill:docx', 'skill:xlsx']);
});

test('paths are read from the text of AGENTS.md; a network path never is', () => {
  const text = [
    'Templates are in `~/OneDrive - Contoso/Templates`, colours in ../shared/styleguide.',
    'See [the notes](../notes) and "/Users/u/My Files".',
    'Run `npm test`, visit https://example.com/a, never `\\\\host\\share` or `//host/share`.',
    'Patterns like `../**/*.md` name no folder.',
  ].join('\n');
  assert.deepEqual(namedPaths(text), ['~/OneDrive - Contoso/Templates', '../shared/styleguide', '../notes', '/Users/u/My Files']);
  assert.deepEqual(namedPaths('nothing here'), []);
});
