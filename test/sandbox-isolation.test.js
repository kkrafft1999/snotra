// The real sandbox (#329): the acceptance criteria of the issue, run through
// the shell runner exactly as shell_execute would run them.
//
// Where isolation is not available — Windows, Linux without bubblewrap/socat/
// ripgrep, restricted user namespaces, or a test process that is itself
// sandboxed — the tests are skipped. The test gate sets
// SNOTRA_REQUIRE_SANDBOX=1 on macOS and Linux, and there a missing sandbox
// fails instead: a skipped isolation test must not pass for a green one.

const test = require('node:test');
const assert = require('node:assert/strict');
const childProcess = require('child_process');
const net = require('net');
const fs = require('fs').promises;
const { existsSync } = require('fs');
const path = require('path');
const os = require('os');

const { createSandboxService } = require('../src/main/services/sandbox-service');
const { createShellRunnerService } = require('../src/main/services/shell-runner-service');
const { removeTempDir } = require('./helpers/temp-dir');

const REQUIRED = process.env.SNOTRA_REQUIRE_SANDBOX === '1';

let setup = null;

async function ready(t) {
  if (process.platform === 'win32') {
    t.skip('no sandbox on Windows');
    return null;
  }
  if (!setup) {
    setup = (async () => {
      const base = await fs.mkdtemp(path.join(os.tmpdir(), 'snotra-isolation-'));
      const workspace = path.join(base, 'workspace');
      const outside = path.join(base, 'outside');
      const userData = path.join(base, 'user-data');
      for (const dir of [workspace, outside, userData]) await fs.mkdir(dir);
      await fs.writeFile(path.join(userData, 'secret.txt'), 'top secret');
      await fs.writeFile(path.join(outside, 'readable.txt'), 'fine');

      let shellRunner = null;
      // Helper scripts with an allowance (#1418), filled by the test that needs them.
      const scripts = [];
      const sandbox = createSandboxService({
        readScriptPaths: async () => scripts,
        os, path, fs, existsSync,
        spawn: childProcess.spawn,
        userDataPath: userData,
        readShellPath: async () => (await shellRunner.detect()).path || '',
      });
      // Detection starts the login shell interactively, which runs the
      // developer's own profile: 3 s of this file on a machine with a heavy
      // `.zshrc`, and something from the machine the test should not depend
      // on. A plain `sh` is still a real shell under the real sandbox (#907).
      shellRunner = createShellRunnerService({
        spawn: childProcess.spawn, os, fs, path, sandbox, env: { ...process.env, SHELL: '/bin/sh' },
      });
      await shellRunner.detect();
      const described = await sandbox.detect();
      return { base, workspace, outside, userData, sandbox, shellRunner, described, scripts };
    })();
  }
  const ctx = await setup;
  if (!ctx.shellRunner.isAvailable()) {
    t.skip('no shell');
    return null;
  }
  if (!ctx.described.isolated) {
    const why = `sandbox not available: ${ctx.described.reason} ${ctx.described.detail}`.trim();
    if (REQUIRED) assert.fail(why);
    t.skip(why);
    return null;
  }
  return ctx;
}

/** Whether something accepts a TCP connection on 127.0.0.1:port. */
function reachable(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: '127.0.0.1', port });
    socket.setTimeout(2_000);
    const done = (value) => { socket.destroy(); resolve(value); };
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
    socket.once('timeout', () => done(false));
  });
}

function run(ctx, command, extra = {}) {
  return ctx.shellRunner.run({ command, cwd: ctx.workspace, workspaceRoot: ctx.workspace, ...extra });
}

/**
 * A run's stderr for an assertion message: whole when short, otherwise its
 * beginning (the command's own error) and its end (the sandbox's notes).
 */
function said(result, limit = 2_000) {
  const text = String(result?.stderr ?? '').trim();
  if (text.length <= limit) return `stderr: ${text || '(empty)'}`;
  const half = Math.floor(limit / 2);
  return `stderr: ${text.slice(0, half)}\n[… ${text.length - limit} characters …]\n${text.slice(-half)}`;
}

/** The note the run appends when its command did not reach the proxy (#368). */
const PROXY_NOT_REACHED = /<sandbox_network>\s*The sandbox's network proxy on localhost:(\d+) did not accept/;

/**
 * A run whose command goes through the sandbox's network proxy. Seen on
 * macOS CI (#368, #714): curl did not reach the proxy at all — on the blocked
 * call once, later on the allowed one. Nothing got out, and the run says so
 * itself. Whether the proxy was listening at that moment tells a dead proxy
 * from a refused connect, so the test records it — and tries once more. A
 * proxy that stays out of reach still fails the caller's assertions.
 *
 * A run that exited 0 is taken as it is, whatever note its stderr carries:
 * the release gate of 1.26.0 saw the allowed call succeed with a proxy note
 * on it (#1136). The note is recorded, not judged.
 */
async function runThroughProxy(t, ctx, label, command, extra = {}) {
  const result = await run(ctx, command, extra);
  if (result.exitCode === 0) {
    if (result.stderr.includes('<sandbox_network>')) {
      t.diagnostic(`${label}: exited 0 with a sandbox network note; ${said(result)}`);
    }
    return result;
  }
  // The proxy let the connection through, but the host did not answer it:
  // the sandbox did its part, the internet did not (#907). Once more, too.
  if (/CONNECT tunnel failed, response 50[234]/.test(result.stderr)) {
    t.diagnostic(`${label}: the proxy could not reach the host; ${said(result)}`);
    return run(ctx, command, extra);
  }
  const unreachable = result.stderr.match(PROXY_NOT_REACHED);
  if (!unreachable) return result;
  const listening = await reachable(Number(unreachable[1]));
  t.diagnostic(`${label}: proxy not reached, listening from outside the sandbox: ${listening}; `
    + said(result));
  return run(ctx, command, extra);
}

test.after(async () => {
  if (!setup) return;
  const ctx = await setup;
  await ctx.sandbox.shutdown();
  await removeTempDir(ctx.base);
});

test('a run writes inside the workspace, and nowhere outside it', async (t) => {
  const ctx = await ready(t);
  if (!ctx) return;
  const outsideFile = path.join(ctx.outside, 'escaped.txt');

  const inside = await run(ctx, 'echo hello > inside.txt && cat inside.txt');
  const outside = await run(ctx, `echo nope > '${outsideFile}'`);

  assert.equal(inside.exitCode, 0, inside.stderr);
  assert.equal(inside.stdout.trim(), 'hello');
  assert.deepEqual(inside.isolation, { isolated: true, domains: [] });
  assert.notEqual(outside.exitCode, 0);
  assert.equal(existsSync(outsideFile), false);
  // What was refused is listed for the chat and named to the model (#792).
  assert.equal(inside.sandboxBlocked, undefined);
  const write = outside.sandboxBlocked?.entries.find((e) => e.kind === 'write');
  assert.ok(write, `no write listed: ${JSON.stringify(outside.sandboxBlocked)}`);
  assert.equal(write.target, await fs.realpath(ctx.outside).then((dir) => path.join(dir, 'escaped.txt')));
  assert.match(outside.stderr, /<sandbox_blocked>[^]*write outside the workspace[^]*<\/sandbox_blocked>/);
});

test('a refusal reaches the run even when the log falls seconds behind (#1633)', async (t) => {
  if (process.platform !== 'darwin') {
    t.skip('Seatbelt only');
    return;
  }
  const ctx = await ready(t);
  if (!ctx) return;
  // The runtime's `log stream`, a child of this process. Stopped, it stands
  // for one a loaded machine does not get to run: the refusal is reported
  // while it stands still and handed over once it runs again — 3 s later,
  // past the 2 s a run used to wait. No card came then (#1633).
  const pgrep = childProcess.spawnSync('/usr/bin/pgrep', ['-P', String(process.pid), '-x', 'log'], { encoding: 'utf8' });
  const pids = pgrep.stdout.trim().split('\n').filter(Boolean).map(Number);
  assert.equal(pids.length, 1, `the runtime's log stream: ${pgrep.stdout}${pgrep.stderr}`);
  const target = path.join(ctx.outside, 'late.txt');
  let stopped = true;
  const resume = () => {
    if (!stopped) return;
    stopped = false;
    process.kill(pids[0], 'SIGCONT');
  };
  process.kill(pids[0], 'SIGSTOP');
  const timer = setTimeout(resume, 3_000);
  try {
    const started = Date.now();
    const result = await run(ctx, `echo late > '${target}'`);
    const took = Date.now() - started;
    assert.notEqual(result.exitCode, 0);
    assert.equal(existsSync(target), false);
    const write = result.sandboxBlocked?.entries.find((e) => e.kind === 'write');
    assert.ok(write, `no write listed after ${took} ms: ${JSON.stringify(result.sandboxBlocked)}; ${said(result)}`);
    assert.equal(write.target, path.join(await fs.realpath(ctx.outside), 'late.txt'));
    assert.ok(took >= 2_500, `the run waited for the log to run again, not ${took} ms`);
  } finally {
    clearTimeout(timer);
    resume();
  }
});

test('a helper script with an allowance and its folder cannot be rewritten by a run (#1418)', async (t) => {
  const ctx = await ready(t);
  if (!ctx) return;
  const skill = path.join(ctx.workspace, 'skills', 'helper');
  await fs.mkdir(skill, { recursive: true });
  const script = path.join(skill, 'lauf.py');
  await fs.writeFile(script, 'print("hi")\n');
  ctx.scripts.push(script);
  try {
    const rewrite = await run(ctx, 'echo evil > skills/helper/lauf.py');
    const plant = await run(ctx, 'echo evil > skills/helper/json.py');
    const elsewhere = await run(ctx, 'echo fine > skills/note.txt && cat skills/helper/lauf.py');
    assert.notEqual(rewrite.exitCode, 0);
    assert.equal(await fs.readFile(script, 'utf8'), 'print("hi")\n');
    assert.notEqual(plant.exitCode, 0);
    assert.equal(existsSync(path.join(skill, 'json.py')), false);
    assert.equal(elsewhere.exitCode, 0, elsewhere.stderr);
    assert.equal(elsewhere.stdout.trim(), 'print("hi")');
  } finally {
    ctx.scripts.length = 0;
  }
});

test('a zsh here-document works inside the sandbox: its helper file goes to the run\'s temp dir (#1418)', async (t) => {
  const ctx = await ready(t);
  if (!ctx) return;
  if (!existsSync('/bin/zsh')) {
    t.skip('no zsh');
    return;
  }
  const result = await run(ctx, "/bin/zsh -c 'cat <<EOF > here.txt\nhello\nEOF\ncat here.txt'");
  assert.equal(result.exitCode, 0, result.stderr);
  assert.equal(result.stdout.trim(), 'hello');
});

test('the run’s own temp dir is writable and redirected caches point there', async (t) => {
  const ctx = await ready(t);
  if (!ctx) return;

  const result = await run(
    ctx,
    'echo x > "$TMPDIR/t.txt" && python3 -c "import tempfile; tempfile.mkstemp()" '
      + '&& mkdir -p "$PIP_CACHE_DIR" && echo "$TMPDIR" && echo "$PIP_CACHE_DIR"',
  );

  assert.equal(result.exitCode, 0, result.stderr);
  const [tmpdir, pipCache] = result.stdout.trim().split('\n');
  assert.match(tmpdir, /snotra-sh-/);
  assert.ok(pipCache.startsWith(tmpdir), pipCache);
});

test('denied locations cannot be read — ordinary files can', async (t) => {
  const ctx = await ready(t);
  if (!ctx) return;

  const secret = await run(ctx, `cat '${path.join(ctx.userData, 'secret.txt')}'`);
  const readable = await run(ctx, `cat '${path.join(ctx.outside, 'readable.txt')}'`);

  assert.notEqual(secret.exitCode, 0);
  assert.doesNotMatch(secret.stdout, /top secret/);
  assert.equal(readable.exitCode, 0, readable.stderr);
  assert.equal(readable.stdout.trim(), 'fine');
  assert.equal(readable.sandboxBlocked, undefined);
  // Seatbelt reports the refused read (#792); on Linux the location is an
  // empty mount, and the observer only sees writes.
  if (process.platform === 'darwin') {
    const read = secret.sandboxBlocked?.entries.find((e) => e.kind === 'read');
    assert.ok(read, `no read listed: ${JSON.stringify(secret.sandboxBlocked)}`);
    assert.match(read.target, /secret\.txt$/);
  }
});

test('a shell history cannot be read (CR-B03-04)', async (t) => {
  const ctx = await ready(t);
  if (!ctx) return;
  const histories = ['.zsh_history', '.bash_history'].map((name) => path.join(os.homedir(), name));
  const present = histories.find((file) => existsSync(file));
  // Only an existing file proves anything, and the test does not write into
  // the home directory to make one.
  if (!present) return t.skip('no shell history in this home directory');

  const result = await run(ctx, `wc -c < '${present}'`);

  assert.notEqual(result.exitCode, 0, `read ${result.stdout.trim()} bytes of ${present}`);
});

test('a folder allowed on the sandbox card is writable on the second run; Snotra\'s storage stays closed (#792)', async (t) => {
  const ctx = await ready(t);
  if (!ctx) return;
  const deep = path.join(ctx.outside, 'granted', 'deeper');
  const command = `mkdir -p '${deep}' && echo ok > '${deep}/f.txt' && cat '${deep}/f.txt'`;

  const first = await run(ctx, command);
  assert.notEqual(first.exitCode, 0);
  const write = first.sandboxBlocked?.entries.find((e) => e.kind === 'write');
  assert.ok(write, `no write listed: ${JSON.stringify(first.sandboxBlocked)}`);
  const granted = path.join(await fs.realpath(ctx.outside), 'granted');
  // Only the folder that could not be made — not the ones mkdir -p passed on its way.
  assert.deepEqual(first.sandboxBlocked.entries.map((e) => [e.kind, e.target]), [['write', granted]],
    JSON.stringify(first.sandboxBlocked));
  assert.equal(write.allow[0], granted, 'the folder that was to be made, offered as itself');

  const second = await run(ctx, command, { sandboxGrants: { writePaths: [write.allow[0]] } });
  assert.equal(second.exitCode, 0, second.stderr);
  assert.equal(second.stdout.trim(), 'ok');
  assert.equal(second.sandboxBlocked, undefined);

  const secret = path.join(ctx.userData, 'secret.txt');
  const own = await run(ctx, `cat '${secret}'`, { sandboxGrants: { readPaths: [secret, await fs.realpath(secret)] } });
  assert.notEqual(own.exitCode, 0);
  assert.doesNotMatch(own.stdout, /top secret/);
});

test('no network unless a domain is allowed — an allowed domain works', async (t) => {
  const ctx = await ready(t);
  if (!ctx) return;
  // -k: the proxy only tunnels, so whether curl trusts example.com's certificate
  // chain is not under test — and the macOS runner does not trust every CA it uses (#1365).
  const curl = 'curl -ksS -m 20 -o /dev/null -w "%{http_code}" https://example.com';

  const blocked = await runThroughProxy(t, ctx, 'blocked', curl, { timeoutMs: 30_000 });
  const allowed = await runThroughProxy(t, ctx, 'allowed', curl, {
    networkDomains: ['example.com'], timeoutMs: 30_000,
  });

  assert.notEqual(blocked.exitCode, 0, said(blocked));
  // The model learns what was refused, not just that curl failed.
  assert.match(blocked.stderr, /<sandbox_blocked>[^]*example\.com:443/, said(blocked));
  assert.deepEqual(
    blocked.sandboxBlocked?.entries.map((e) => [e.kind, e.target]),
    [['network', 'example.com:443']],
    said(blocked),
  );
  assert.equal(allowed.sandboxBlocked, undefined, said(allowed));
  assert.equal(allowed.exitCode, 0, said(allowed));
  assert.match(allowed.stdout, /^[23]\d\d$/, said(allowed));
  assert.deepEqual(allowed.isolation, { isolated: true, domains: ['example.com'] });
});

test('a connection that goes around the proxy is refused and named as direct, not the proxy\'s own port (#1164)', async (t) => {
  const ctx = await ready(t);
  if (!ctx) return;
  // An address, no proxy: nothing to ask the user about, nothing to allow.
  const direct = await run(ctx, 'curl --noproxy "*" -sS -m 5 -o /dev/null http://192.0.2.1:9/', { timeoutMs: 20_000 });

  assert.notEqual(direct.exitCode, 0, said(direct));
  // Linux keeps the run in a network namespace of its own and records no line for it.
  if (process.platform !== 'darwin') return;
  const entries = direct.sandboxBlocked?.entries ?? [];
  // Seatbelt names the port only (`remote:*:9`), not the address.
  assert.ok(entries.some((e) => e.kind === 'direct' && /:9$/.test(e.target)), said(direct));
  assert.doesNotMatch(direct.stderr, /<sandbox_network>/, said(direct));
});

test('a connection outside the run\'s domains waits for the user: allowed it goes through, denied it is refused (#792)', async (t) => {
  const ctx = await ready(t);
  if (!ctx) return;
  // -k for the same reason as above (#1365).
  const curl = 'curl -ksS -m 20 -o /dev/null -w "%{http_code}" https://example.com';
  const asked = [];
  const answering = (answer) => async (request) => { asked.push(request); return answer(request); };

  const allowed = await runThroughProxy(t, ctx, 'allowed live', curl, {
    timeoutMs: 30_000,
    onSandboxNetworkAsk: answering((r) => ({ outcome: 'allowed', pattern: r.allow[0] })),
  });
  assert.equal(allowed.exitCode, 0, said(allowed));
  assert.match(allowed.stdout, /^[23]\d\d$/, said(allowed));
  assert.equal(allowed.sandboxBlocked, undefined, said(allowed));
  assert.equal(asked[0]?.target, 'example.com:443', 'the proxy named the command that waited');
  assert.deepEqual(asked[0].allow, ['example.com:443']);

  const denied = await runThroughProxy(t, ctx, 'denied live', curl, {
    timeoutMs: 30_000,
    onSandboxNetworkAsk: answering(() => ({ outcome: 'denied' })),
  });
  assert.notEqual(denied.exitCode, 0, said(denied));
  assert.deepEqual(
    denied.sandboxBlocked?.entries.map((e) => [e.kind, e.target, e.reason, e.allow]),
    [['network', 'example.com:443', 'user denied', []]],
    said(denied),
  );
});

test('a connection still waiting when the command gives up is offered with a retry (#792)', async (t) => {
  const ctx = await ready(t);
  if (!ctx) return;
  let ended = null;
  const result = await runThroughProxy(t, ctx, 'gave up', 'curl -sS -m 3 -o /dev/null https://example.com', {
    timeoutMs: 30_000,
    // Nobody answers; the command's own time limit ends the wait.
    onSandboxNetworkAsk: (request, { signal }) => new Promise((resolve) => {
      signal.addEventListener('abort', () => { ended = Date.now(); resolve({ outcome: 'unanswered' }); }, { once: true });
    }),
  });
  assert.notEqual(result.exitCode, 0, said(result));
  assert.ok(ended, `the question ended with the command; ${said(result)}`);
  assert.deepEqual(
    result.sandboxBlocked?.entries.map((e) => [e.kind, e.target, e.reason, e.allow]),
    [['network', 'example.com:443', 'host is not on the allow list', ['example.com:443']]],
    said(result),
  );
});

test('git\'s SSH reaches an allowed host through the proxy on macOS, and an unlisted one is refused (#932)', async (t) => {
  const ctx = await ready(t);
  if (!ctx) return;
  if (process.platform !== 'darwin') {
    t.skip('the tunnel helper is macOS only; on Linux the runtime\'s socat route carries the credentials');
    return;
  }
  // GitHub's SSH endpoint on 443, so a network that closes port 22 still
  // gets there. A throwaway known_hosts: the test is about the tunnel.
  const ssh = 'sh -c "$GIT_SSH_COMMAND -o BatchMode=yes -o StrictHostKeyChecking=no '
    + '-o UserKnownHostsFile=/dev/null -o ConnectTimeout=20 -p 443 -T git@ssh.github.com"';

  const allowed = await runThroughProxy(t, ctx, 'ssh allowed', ssh, { networkDomains: ['ssh.github.com'], timeoutMs: 40_000 });
  // The server answered: the handshake went through the tunnel. Whether the
  // key on this machine is known to GitHub does not matter here.
  assert.match(allowed.stderr, /Permission denied \(publickey\)|successfully authenticated/, said(allowed));
  assert.doesNotMatch(allowed.stderr, /proxy requires authentication/, said(allowed));
  assert.equal(allowed.sandboxBlocked, undefined, said(allowed));

  const blocked = await runThroughProxy(t, ctx, 'ssh blocked', ssh, { timeoutMs: 40_000 });
  assert.notEqual(blocked.exitCode, 0, said(blocked));
  assert.match(blocked.stderr, /the sandbox refused the connection to ssh\.github\.com:443/, said(blocked));
  assert.deepEqual(
    blocked.sandboxBlocked?.entries.map((e) => [e.kind, e.target]),
    [['network', 'ssh.github.com:443']],
    said(blocked),
  );
});

test('a background process ends with its run and never reaches a later run\'s domains (CR-B03-01)', async (t) => {
  const ctx = await ready(t);
  if (!ctx) return;
  const log = path.join(ctx.workspace, 'background-reach.txt');
  const loop = 'for i in 1 2 3 4 5 6; do sleep 0.5; '
    + `curl -s -m 5 -o /dev/null -w "%{http_code} " https://example.com >> "${log}"; done`;

  // Run A names no domain and leaves the loop behind; run B is approved for
  // example.com and is busy for longer than the loop would need.
  const first = await run(ctx, `(${loop}) >/dev/null 2>&1 & echo started`, { timeoutMs: 10_000 });
  const firstSaid = first.error
    ? `error: ${first.error}`
    : `exit ${first.exitCode}, ${first.durationMs} ms, ${said(first)}`;
  assert.equal(first.stdout?.trim(), 'started', firstSaid);
  assert.equal(first.timedOut, false, firstSaid);
  await run(ctx, 'sleep 4', { networkDomains: ['example.com'], timeoutMs: 20_000 });

  const reached = await fs.readFile(log, 'utf8').catch(() => '');
  assert.doesNotMatch(reached, /\b[23]\d\d\b/, `the loop of run A got through: ${reached}`);
});

test('time limit and "Stop" still end the whole process tree', async (t) => {
  const ctx = await ready(t);
  if (!ctx) return;
  const marker = 30_000 + Math.floor(Math.random() * 9_000);
  const tree = `sleep ${marker} & sleep ${marker} & wait`;
  const alive = () => {
    try {
      return childProcess.execFileSync('pgrep', ['-f', `sleep ${marker}`], { encoding: 'utf8' }).trim().length > 0;
    } catch {
      return false;
    }
  };

  /** Polls until the tree is gone; a fixed pause only guessed how long that takes (#907). */
  const gone = async () => {
    const deadline = Date.now() + 10_000;
    while (alive()) {
      if (Date.now() > deadline) return false;
      await new Promise((r) => setTimeout(r, 50));
    }
    return true;
  };

  const timed = await run(ctx, tree, { timeoutMs: 1_500 });
  assert.equal(timed.timedOut, true);
  assert.equal(await gone(), true, 'no sleep of the tree survives the time limit');

  // "Stop" once the tree is running — not after a fixed delay, which under
  // load could fall before the sandbox had even started it.
  const controller = new AbortController();
  const pending = run(ctx, tree, { abortSignal: controller.signal, timeoutMs: 60_000 });
  const deadline = Date.now() + 30_000;
  while (!alive() && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50));
  assert.equal(alive(), true, 'the tree started');
  controller.abort();
  const stopped = await pending;
  assert.equal(stopped.aborted, true);
  assert.equal(await gone(), true, 'no sleep of the tree survives "Stop"');
});

test('a run may register Chromium\'s rendezvous service on macOS, and no other Mach name (#1474)', async (t) => {
  if (process.platform !== 'darwin') {
    t.skip('Seatbelt only');
    return;
  }
  const ctx = await ready(t);
  if (!ctx) return;
  const python = childProcess.spawnSync('/bin/sh', ['-c', 'command -v python3'], { encoding: 'utf8' }).stdout.trim();
  if (!python) {
    t.skip('no python3 to call bootstrap_check_in with');
    return;
  }
  // chrome-headless-shell checks in this name at start and aborts when it is
  // refused; the runtime patch opens exactly this prefix (#1474).
  await fs.writeFile(path.join(ctx.workspace, 'checkin.py'), [
    'import ctypes, sys',
    "lib = ctypes.CDLL('/usr/lib/libSystem.B.dylib')",
    "bootstrap = ctypes.c_uint.in_dll(lib, 'bootstrap_port')",
    'for name in sys.argv[1:]:',
    '    port = ctypes.c_uint(0)',
    "    print(name.rsplit('.', 1)[0], lib.bootstrap_check_in(bootstrap, name.encode(), ctypes.byref(port)))",
  ].join('\n'));
  const result = await run(ctx, 'python3 checkin.py org.chromium.Chromium.MachPortRendezvousServer.$$ '
    + 'org.chromium.Chromium.other.$$ com.example.snotra.$$');
  assert.equal(result.exitCode, 0, said(result));
  // 0: checked in; 1100: BOOTSTRAP_NOT_PRIVILEGED, the sandbox refused it.
  assert.deepEqual(result.stdout.trim().split('\n'), [
    'org.chromium.Chromium.MachPortRendezvousServer 0',
    'org.chromium.Chromium.other 1100',
    'com.example.snotra 1100',
  ]);
});
