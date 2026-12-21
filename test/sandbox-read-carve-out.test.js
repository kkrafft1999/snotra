// On Linux the sandbox hides a folder that may not be read, such as ~/.ssh,
// under an empty tmpfs and binds back what may still be read in it — the
// public keys and known_hosts — each named when the command is wrapped. A file
// removed before bubblewrap starts used to stop the start with "Can't find
// source path", and the command never ran (#1617): on the CI's Linux runner
// the SSH test writes a key into ~/.ssh and removes it again while other
// files run commands in the sandbox. scripts/patch-sandbox-runtime.js binds
// those carve-outs with --ro-bind-try. These tests drive the patch on a copy,
// check the installed runtime, and take the race out of the timing in a real
// run.

const test = require('node:test');
const assert = require('node:assert/strict');
const childProcess = require('node:child_process');
const fs = require('node:fs/promises');
const { existsSync, rmSync } = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  patchReadCarveOuts, linuxPath,
  CARVE_OUT_ANCHOR, CARVE_OUT_PATCHED, CARVE_OUT_AGAIN_ANCHOR, CARVE_OUT_AGAIN_PATCHED,
} = require('../scripts/patch-sandbox-runtime');
const { createSandboxService } = require('../src/main/services/sandbox-service');
const { createShellRunnerService } = require('../src/main/services/shell-runner-service');
const { removeTempDir } = require('./helpers/temp-dir');

const REQUIRED = process.env.SNOTRA_REQUIRE_SANDBOX === '1';

/** A copy of the installed runtime's linux-sandbox-utils.js as it came from npm. */
async function unpatchedCopy(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'snotra-carve-out-patch-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const installed = await fs.readFile(linuxPath(), 'utf8');
  const file = path.join(dir, 'linux-sandbox-utils.js');
  await fs.writeFile(file, installed
    .replace(CARVE_OUT_PATCHED, CARVE_OUT_ANCHOR)
    .replace(CARVE_OUT_AGAIN_PATCHED, CARVE_OUT_AGAIN_ANCHOR));
  return file;
}

/** How often `word`, quotes included, stands in `source`. */
const count = (source, word) => source.split(`'${word}'`).length - 1;

test('the patch binds both read carve-outs back with --ro-bind-try, and nothing else (#1617)', async (t) => {
  const file = await unpatchedCopy(t);
  const before = await fs.readFile(file, 'utf8');
  assert.equal(patchReadCarveOuts(file), 'patched');
  assert.equal(patchReadCarveOuts(file), 'already');
  const after = await fs.readFile(file, 'utf8');

  assert.equal(count(after, '--ro-bind-try'), count(before, '--ro-bind-try') + 2);
  // A deny, a mask and a write path keep their binds: a source of theirs
  // that is gone still stops the start, rather than leave a path open.
  assert.equal(count(after, '--ro-bind'), count(before, '--ro-bind') - 2);
  assert.equal(count(after, '--bind'), count(before, '--bind'));
  assert.equal(count(after, '--bind-try'), count(before, '--bind-try'));
});

test('the read carve-out patch reports a moved line instead of guessing (#1617)', async (t) => {
  const file = await unpatchedCopy(t);
  const moved = (await fs.readFile(file, 'utf8')).replace(CARVE_OUT_AGAIN_ANCHOR, CARVE_OUT_AGAIN_ANCHOR.replace('restored.source', 'restored.from'));
  await fs.writeFile(file, moved);
  assert.equal(patchReadCarveOuts(file), 'missing');
  assert.equal(await fs.readFile(file, 'utf8'), moved, 'nothing patched, not even the line that was there');
});

test('the installed runtime binds read carve-outs back with --ro-bind-try (#1617)', async () => {
  // Fails after a runtime update that moved a line: postinstall then only warned.
  const source = await fs.readFile(linuxPath(), 'utf8');
  assert.ok(source.includes(CARVE_OUT_PATCHED) && source.includes(CARVE_OUT_AGAIN_PATCHED),
    'run `node scripts/patch-sandbox-runtime.js` and check its warnings');
});

/** A run's outcome for an assertion message. */
function said(result) {
  return `exit ${result.exitCode}; stdout: ${String(result.stdout ?? '').trim() || '(empty)'}; `
    + `stderr: ${String(result.stderr ?? result.error ?? '').trim() || '(empty)'}`;
}

test('a public key removed after the wrap does not stop the run, and the private key stays closed (#1617)', async (t) => {
  if (process.platform !== 'linux') {
    t.skip('Linux only: Seatbelt names paths and binds nothing back');
    return;
  }
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'snotra-carve-out-'));
  // A home of its own, so the real ~/.ssh is never touched: the sandbox reads
  // `~` from HOME, through os.homedir(), at every wrap.
  const savedHome = process.env.HOME;
  t.after(async () => {
    process.env.HOME = savedHome;
    await removeTempDir(base);
  });
  const home = path.join(base, 'home');
  const sshDir = path.join(home, '.ssh');
  const workspace = path.join(base, 'workspace');
  const userData = path.join(base, 'user-data');
  await fs.mkdir(sshDir, { recursive: true, mode: 0o700 });
  for (const dir of [workspace, userData]) await fs.mkdir(dir);
  await fs.writeFile(path.join(sshDir, 'known_hosts'), 'example.com ssh-ed25519 AAAAtest\n');
  await fs.writeFile(path.join(sshDir, 'id_test'), '-----BEGIN OPENSSH PRIVATE KEY-----\n');
  const publicKey = path.join(sshDir, 'id_test.pub');
  await fs.writeFile(publicKey, 'ssh-ed25519 AAAAtest test\n');
  process.env.HOME = home;

  /** @type {(() => void) | null} */
  let beforeStart = null;
  let shellRunner = null;
  const sandbox = createSandboxService({
    readScriptPaths: async () => [],
    os, path, fs, existsSync,
    spawn: childProcess.spawn,
    userDataPath: userData,
    readShellPath: async () => (await shellRunner.detect()).path || '',
  });
  t.after(() => sandbox.shutdown());
  shellRunner = createShellRunnerService({
    // By the time the run's process is spawned its command is wrapped, the
    // public key among the binds; it goes before bubblewrap can mount it.
    spawn: (command, args, options) => {
      const hook = beforeStart;
      beforeStart = null;
      hook?.();
      return childProcess.spawn(command, args, options);
    },
    os, fs, path, sandbox, env: { ...process.env, SHELL: '/bin/sh' },
  });
  await shellRunner.detect();
  const described = await sandbox.detect();
  if (!described.isolated) {
    const why = `sandbox not available: ${described.reason} ${described.detail}`.trim();
    if (REQUIRED) assert.fail(why);
    t.skip(why);
    return;
  }

  beforeStart = () => rmSync(publicKey);
  const result = await shellRunner.run({
    command: `cat '${sshDir}/known_hosts'; test -e '${publicKey}' || echo 'public key gone'; `
      + `cat '${sshDir}/id_test' 2>/dev/null || echo 'private key closed'`,
    cwd: workspace,
    workspaceRoot: workspace,
    timeoutMs: 20_000,
  });

  assert.equal(beforeStart, null, 'the public key went right before the start');
  assert.equal(existsSync(publicKey), false);
  assert.equal(result.exitCode, 0, said(result));
  assert.match(result.stdout, /^example\.com ssh-ed25519 AAAAtest$/m, said(result));
  assert.match(result.stdout, /^public key gone$/m, said(result));
  assert.match(result.stdout, /^private key closed$/m, said(result));
  assert.doesNotMatch(result.stdout, /PRIVATE KEY/, said(result));
});
