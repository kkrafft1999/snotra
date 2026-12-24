'use strict';

// Counting what a turn used (#1686), apart from the engine.

const test = require('node:test');
const assert = require('node:assert/strict');
const { createChatUseCounter, ownGrantsIn } = require('../src/application/chat/chat-use-counter');

const ROOT = '/work/portal';
const GLAB = '/opt/tools/bin/glab';
const HOST = 'gitlab.example.com:443';
const FOLDER = '/home/u/Templates';
const GRANTS = { programs: [GLAB], hosts: [HOST], folders: [FOLDER] };

function started(patch = {}) {
  const counter = createChatUseCounter();
  counter.begin({
    scopes: { [ROOT]: { tools: { on: ['web_search', 'view_image'], off: [] }, mcpServers: { on: ['tickets', 'down'], off: [] }, skills: { on: ['release-notes', 'gone'], off: [] } } },
    workspaceRoot: ROOT,
    toolNames: ['read_file', 'web_search', 'shell_execute'],
    deferredToolNames: ['mcp__tickets__read'],
    skillNames: ['release-notes', 'plain-words'],
    executions: ['shell'],
    readsFiles: true,
    grants: GRANTS,
    ...patch,
  });
  counter.answered();
  return counter;
}
const all = ['tool:web_search', 'server:tickets', 'skill:release-notes', `program:${GLAB}`, `host:${HOST}`, `folder:${FOLDER}`];

test('at hand is what this workspace fetched for itself and the turn could use', () => {
  assert.deepEqual(started().result(), { counted: true, used: [], unseen: [], idle: all });
  assert.deepEqual(started({ executions: [], readsFiles: false }).result().idle, all.slice(0, 3), 'no commands, no files: no chance for a grant');
  assert.deepEqual(started({ executions: ['python'] }).result().idle, all.filter((key) => !key.startsWith('program')), 'a program allowance is for a command');
});

test('a turn the model never answered, or one without tools, tells nothing', () => {
  const silent = createChatUseCounter();
  assert.equal(silent.result(), null);
  assert.equal(started({ toolNames: [] }).result(), null);
});

test('a call counts for its tool, its server and its skill', () => {
  const counter = started();
  counter.ran({ toolName: 'mcp__tickets__read' });
  counter.ran({ toolName: 'load_skill', args: { name: 'release-notes' } });
  counter.ran({ toolName: 'read_file', plan: { targets: [{ absPath: `${FOLDER}/a/b.txt`, outsideGranted: true }] }, folders: [FOLDER, '/home/u/Temp'] });
  const { used, idle } = counter.result();
  assert.deepEqual(used, ['tool:mcp__tickets__read', 'server:tickets', 'tool:load_skill', 'skill:release-notes', 'tool:read_file', `folder:${FOLDER}`]);
  assert.deepEqual(idle, ['tool:web_search', `program:${GLAB}`, `host:${HOST}`]);
});

test('a command hides which hosts and folders it reached; its program is known by name', () => {
  const run = (command, sandbox = {}) => {
    const counter = started();
    counter.ran({ toolName: 'shell_execute', args: { command }, plan: { targets: [], sandbox } });
    return counter.result();
  };
  assert.deepEqual(run('ls').unseen, ['host', 'folder']);
  assert.equal(run('ls').idle.includes(`program:${GLAB}`), true);
  assert.equal(run('glab mr list', { allowance: { path: GLAB } }).used.includes(`program:${GLAB}`), true);
  assert.equal(run('cd x && glab mr list | head').used.includes(`program:${GLAB}`), true, 'in a chain, where the allowance does not apply');
  assert.equal(run('glab mr list', { disabled: true }).used.includes(`program:${GLAB}`), true, 'without the sandbox');
  assert.equal(run('my-glab-notes --list').used.includes(`program:${GLAB}`), false);
  assert.equal(JSON.stringify(run('glab auth --token abc')).includes('abc'), false, 'nothing of the command is kept');
});

test('what a card allowed for the workspace while a command ran was used', () => {
  const counter = started();
  counter.ran({ toolName: 'shell_execute', args: { command: 'x' }, plan: { sandbox: {} }, hosts: ['new.example.com:443'], program: '/usr/bin/x' });
  assert.deepEqual(counter.result().used, ['tool:shell_execute', 'host:new.example.com:443', 'program:/usr/bin/x']);
});

test('a folder reached under another name counts for none and against none', () => {
  const counter = started();
  counter.ran({ toolName: 'read_file', plan: { targets: [{ absPath: '/private/elsewhere/a.txt', outsideGranted: true }] }, folders: [FOLDER] });
  assert.deepEqual(counter.result().unseen, ['folder']);
});

test('while a task goes on in the background, what was not used is not known', () => {
  const counter = started();
  counter.leftTask();
  counter.leftTask();
  assert.equal(counter.result(), null);
  counter.ran({ toolName: 'web_search' });
  assert.deepEqual(counter.result(), { used: ['tool:web_search'], unseen: [] });
  assert.equal(counter.taskEnded().counted, undefined);
  const last = counter.taskEnded();
  assert.equal(last.counted, true);
  assert.equal(last.idle.includes('tool:web_search'), false);
});

test('the workspace\'s own grants come out of the policy by its root alone', () => {
  assert.deepEqual(ownGrantsIn({
    workspaceProgramPaths: { [ROOT]: [GLAB], '/other': ['/usr/bin/x'] }, workspaceHosts: { [ROOT]: [HOST] }, workspaceReadFolders: { [ROOT]: [{ path: FOLDER, write: true }] },
  }, ROOT), GRANTS);
  assert.deepEqual(ownGrantsIn(undefined, ROOT), { programs: [], hosts: [], folders: [] });
});
