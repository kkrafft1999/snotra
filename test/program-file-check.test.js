// Whether an allowance's program is on this computer (#1579): the workspace
// page shows *not installed* for one that is not. A read-only channel —
// the contract bounds the question, the service answers per path, the
// handler changes nothing and tells no window to reload.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const { createProgramAllowances } = require('../src/main/services/program-allowances-service');
const { registerToolPermissionsForTest } = require('./helpers/tool-permission-handlers');
const { REQUEST_CHANNELS: REQ, PUSH_CHANNELS: PUSH } = require('../src/shared/ipc-channels');
const { createMockIpcMain } = require('./helpers/mock-ipc');
const {
  MAX_PROGRAM_FILE_CHECKS,
  PROGRAM_FILE_STATES,
  normalizeProgramFileCheck,
} = require('../src/shared/contracts/program-allowances');
const { removeTempDir } = require('./helpers/temp-dir');

test('the question is a bounded list of plain absolute paths, each once', () => {
  assert.deepEqual(normalizeProgramFileCheck([]), []);
  assert.deepEqual(normalizeProgramFileCheck(['/usr/bin/git', '/usr/bin/git', '/opt/homebrew/bin/glab']), ['/usr/bin/git', '/opt/homebrew/bin/glab']);
  for (const bad of [null, 'nope', {}, ['git'], ['./git'], ['/usr/../bin/sh'], ['/usr//bin/git'], ['/usr/bin/'], [' /usr/bin/git'], ['/a\0b'], [42]]) {
    assert.equal(normalizeProgramFileCheck(bad), null, JSON.stringify(bad));
  }
  const many = Array.from({ length: MAX_PROGRAM_FILE_CHECKS + 1 }, (_, i) => `/bin/p${i}`);
  assert.equal(normalizeProgramFileCheck(many), null, 'too many paths');
  assert.equal(normalizeProgramFileCheck(many.slice(1)).length, MAX_PROGRAM_FILE_CHECKS);
});

test('the service tells an executable from a plain file and from nothing', { skip: process.platform === 'win32' && 'POSIX modes' }, async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'snotra-program-files-'));
  t.after(() => removeTempDir(dir));
  const program = path.join(dir, 'glab');
  const script = path.join(dir, 'helper.py');
  await fs.writeFile(program, '#!/bin/sh\n');
  await fs.chmod(program, 0o755);
  await fs.writeFile(script, 'print(1)\n');
  await fs.chmod(script, 0o644);
  await fs.symlink(path.join(dir, 'gone'), path.join(dir, 'dangling'));
  const service = createProgramAllowances({ fs, path, os });
  assert.equal(await service.fileState(program), PROGRAM_FILE_STATES.EXECUTABLE);
  assert.equal(await service.fileState(script), PROGRAM_FILE_STATES.FILE);
  assert.equal(await service.fileState(path.join(dir, 'missing')), PROGRAM_FILE_STATES.MISSING);
  assert.equal(await service.fileState(path.join(dir, 'dangling')), PROGRAM_FILE_STATES.MISSING);
  assert.equal(await service.fileState(dir), PROGRAM_FILE_STATES.MISSING, 'a folder is no program');
});

function setup({ programAllowances }) {
  const ipcMain = createMockIpcMain();
  registerToolPermissionsForTest({
    ipcMain,
    toolPolicyStore: { read: async () => ({}) },
    approvals: { subscribe() {}, respond() {}, getPendingRequest() {}, listPending: () => [], invalidateAll() {}, invalidateChat() {} },
    sessionGrants: { list: () => [], count: () => 0, clear() {}, clearChat() {}, revoke() {} },
    getActiveWorkspaceRoot: () => '/work/project',
    programAllowances,
    platform: 'darwin',
    homeDir: '/Users/u',
    REQ,
    PUSH,
  });
  const sent = [];
  const sender = { id: 1, send: (channel) => sent.push(channel), isDestroyed: () => false, once() {} };
  return { invoke: (paths) => ipcMain.handlers.get(REQ.TOOL_PERMISSIONS_CHECK_PROGRAM_FILES)({ sender }, paths), sent };
}

test('the channel answers a state per path, refuses a malformed question and notifies nobody', async () => {
  const asked = [];
  const states = { '/opt/homebrew/bin/glab': 'missing', '/usr/bin/git': 'executable' };
  const { invoke, sent } = setup({
    programAllowances: {
      prepareEntry: async () => ({ ok: false }),
      resolveProgram: async () => ({ ok: false }),
      validateWritePath: async () => ({ ok: false }),
      validateReadPath: async () => ({ ok: false }),
      fileState: async (target) => { asked.push(target); return states[target]; },
    },
  });
  assert.deepEqual(await invoke(['/usr/bin/git', '/opt/homebrew/bin/glab']), {
    ok: true,
    files: { '/usr/bin/git': 'executable', '/opt/homebrew/bin/glab': 'missing' },
  });
  const refused = await invoke(['relative/glab']);
  assert.equal(refused.ok, false);
  assert.equal(refused.error.key, 'permissions.allowance.error.invalid');
  assert.equal((await invoke('nope')).ok, false);
  assert.deepEqual(asked, ['/usr/bin/git', '/opt/homebrew/bin/glab'], 'nothing malformed reaches the disk');
  assert.deepEqual(sent, [], 'reading tells no window to reload');
});

test('without program allowances the channel says so instead of guessing', async () => {
  const { invoke } = setup({ programAllowances: null });
  const answer = await invoke(['/usr/bin/git']);
  assert.equal(answer.ok, false);
  assert.equal(answer.error.key, 'permissions.allowance.error.unavailable');
});
