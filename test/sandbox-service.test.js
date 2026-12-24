// Sandbox service (#329) against a fake sandbox-runtime: detection, the
// self-test, the domain gate and what one run is configured with. The real
// runtime is exercised in sandbox-isolation.test.js.

const test = require('node:test');
const assert = require('node:assert/strict');
const childProcess = require('child_process');
const fs = require('fs').promises;
const path = require('path');
const os = require('os');

const {
  createSandboxService,
  createDomainGate,
  quoteArgv,
  parsePipVersion,
  needsLegacyCerts,
  unpackedPath,
  missingPackages,
  sensitiveReadPaths,
  annotateBlockedTrustd,
  annotateSsh,
  runDomains,
  sshEnvExports,
  sshRelayExports,
  sshReadPaths,
  SANDBOX_REASONS,
  MONITOR_CHECK_KEY,
} = require('../src/main/services/sandbox-service');
const { normalizeDomains, suggestDomains, resolveNetworkDomains } = require('../src/shared/runtime/sandbox-domains');
const { removeTempDir } = require('./helpers/temp-dir');

const posixOnly = { skip: process.platform === 'win32' ? 'needs /bin/sh' : false };

/**
 * A stand-in for the runtime. `wrap` decides what a command turns into; by
 * default the "sandbox" lets the allowed write through and refuses the one
 * outside, like the real thing.
 */
function fakeRuntime({ errors = [], wrap, initialize, proxyPort, store, monitor } = {}) {
  const calls = { updateConfig: [], wrap: [], cleanup: 0, reset: 0, initialize: 0, monitor: [], checks: [] };
  const runtime = {
    SandboxManager: {
      checkDependencies: () => ({ errors, warnings: [] }),
      async initialize(config, ask, enableLogMonitor) {
        calls.initialize += 1;
        calls.monitor.push(enableLogMonitor);
        if (initialize) await initialize(config);
      },
      ...(store ? { getSandboxViolationStore: () => store } : {}),
      updateConfig(config) { calls.updateConfig.push(config); },
      async wrapWithSandbox(command, shell, custom, signal, options) {
        // The macOS monitor's own check (#1633): Seatbelt refuses its write,
        // and the refusal comes through the pretended `log stream` — at once
        // unless the test hands in a `monitor` of its own.
        if (String(options?.commandId ?? '').startsWith(MONITOR_CHECK_KEY)) {
          calls.checks.push({ command, custom, options });
          const deliver = monitor ?? ((key, line) => store?.add(key, line));
          deliver(options.commandId, 'sh(1) deny(1) file-write-create /tmp/snotra-monitor-check-1');
          return 'exit 1';
        }
        calls.wrap.push({ command, shell, options });
        if (wrap) return wrap(command);
        return command.includes('/outside/') ? 'exit 1' : command;
      },
      annotateStderrWithSandboxFailures: (key, stderr) => `${stderr}[annotated:${key}]`,
      getProxyPort: () => proxyPort,
      cleanupAfterCommand() { calls.cleanup += 1; },
      async reset() { calls.reset += 1; },
    },
  };
  return { runtime, calls };
}

function makeService(overrides = {}) {
  const { runtime, calls } = fakeRuntime(overrides.fake);
  let loaded = 0;
  const service = createSandboxService({
    platform: 'linux',
    os,
    path,
    fs,
    spawn: childProcess.spawn,
    loadRuntime: () => { loaded += 1; return runtime; },
    userDataPath: '/home/u/.config/Snotra AI',
    ...overrides.deps,
  });
  return { service, calls, loaded: () => loaded };
}

// ── Domains ─────────────────────────────────────────────────────────────────

test('domains are normalised: host names only, no IP literals, no wildcards for everything', () => {
  assert.deepEqual(
    normalizeDomains(['PyPI.org', 'https://api.github.com/repos', '10.0.0.1', '*', '*.example.dev:8443', 'pypi.org', 42, '']),
    ['pypi.org', 'api.github.com', '*.example.dev:8443'],
  );
  assert.deepEqual(normalizeDomains('pypi.org'), []);
});

test('package installs bring their registries, other commands nothing', () => {
  assert.deepEqual(suggestDomains('python3 -m pip install requests'), ['pypi.org', 'files.pythonhosted.org']);
  assert.deepEqual(suggestDomains('npm ci && npm test'), ['registry.npmjs.org']);
  assert.deepEqual(suggestDomains('uv sync'), ['pypi.org', 'files.pythonhosted.org']);
  assert.deepEqual(suggestDomains('git status'), []);
  assert.deepEqual(suggestDomains('echo "pip is a word"'), []);
});

test('the domains of a call: declared plus suggested for the shell, declared only for Python', () => {
  assert.deepEqual(
    resolveNetworkDomains('shell', { command: 'pip install x', network_domains: ['pypi.org', 'api.github.com'] }),
    ['pypi.org', 'api.github.com', 'files.pythonhosted.org'],
  );
  assert.deepEqual(resolveNetworkDomains('python', { code: 'pip install x' }), []);
});

// ── Helpers ─────────────────────────────────────────────────────────────────

test('quoteArgv survives the trip through sh -c', posixOnly, async () => {
  const argv = ['printf', '%s|', 'plain', "it's", 'with space', '$HOME', '`id`', 'a"b'];
  const out = childProcess.execFileSync('/bin/sh', ['-c', quoteArgv(argv)], { encoding: 'utf8' });
  assert.equal(out, "plain|it's|with space|$HOME|`id`|a\"b|");
});

test('pip needs the certifi fallback from 24.2 on, older pip must not get it', () => {
  assert.deepEqual(parsePipVersion('pip 24.2 from /x (python 3.12)'), [24, 2]);
  assert.equal(parsePipVersion('no pip here'), null);
  assert.equal(needsLegacyCerts([24, 2]), true);
  assert.equal(needsLegacyCerts([26, 0]), true);
  assert.equal(needsLegacyCerts([24, 1]), false);
  assert.equal(needsLegacyCerts([21, 3]), false);
  assert.equal(needsLegacyCerts(null), false);
});

test('vendored helpers are pointed out of app.asar when the unpacked copy exists', () => {
  const inside = '/Applications/Snotra AI.app/Contents/Resources/app.asar/node_modules/x/vendor/a.jar';
  const unpacked = '/Applications/Snotra AI.app/Contents/Resources/app.asar.unpacked/node_modules/x/vendor/a.jar';
  assert.equal(unpackedPath(inside, (p) => p === unpacked), unpacked);
  assert.equal(unpackedPath(inside, () => false), inside);
  assert.equal(unpackedPath('/dev/node_modules/x/a.jar', () => true), '/dev/node_modules/x/a.jar');
});

test('dependency errors are named as the distributions name the packages', () => {
  assert.deepEqual(
    missingPackages(['ripgrep (rg) not found', 'bubblewrap (bwrap) not installed', 'socat not installed']),
    ['bubblewrap', 'socat', 'ripgrep'],
  );
  assert.deepEqual(missingPackages(['something else']), []);
});

test('credential stores and Snotra’s own storage are not readable', () => {
  const mac = sensitiveReadPaths({ platform: 'darwin', userDataPath: '/Users/u/Library/Application Support/Snotra AI' });
  const linux = sensitiveReadPaths({ platform: 'linux' });
  for (const entry of ['~/.ssh', '~/.aws', '~/.gnupg', '~/.config/gcloud', '~/.npmrc']) {
    assert.ok(mac.includes(entry) && linux.includes(entry), entry);
  }
  assert.ok(mac.includes('~/Library/Keychains'));
  assert.ok(mac.includes('/Users/u/Library/Application Support/Snotra AI'));
  assert.ok(linux.includes('~/.mozilla'));
  assert.ok(!linux.includes('~/Library/Keychains'));
});

test('histories, CLI token stores and other AI tools are not readable either (CR-B03-04)', () => {
  const mac = sensitiveReadPaths({ platform: 'darwin' });
  const linux = sensitiveReadPaths({ platform: 'linux' });
  for (const entry of [
    '~/.zsh_history', '~/.bash_history', '~/.python_history',
    '~/.config/op', '~/.vault-token', '~/.terraform.d', '~/.cargo/credentials.toml', '~/.pgpass',
    '~/.claude.json', '~/.codex',
  ]) {
    assert.ok(mac.includes(entry) && linux.includes(entry), entry);
  }
  assert.ok(mac.includes('~/Library/Mail') && mac.includes('~/Library/Thunderbird'));
  assert.ok(linux.includes('~/.thunderbird') && linux.includes('~/.config/vivaldi'));
  // What builds read stays readable — a trade-off, written down in the code.
  assert.ok(!mac.includes('~/.m2/settings.xml') && !mac.includes('~/.gradle/gradle.properties'));
});

// ── Domain gate ─────────────────────────────────────────────────────────────

test('runs with the same domain set share the gate, a different set waits', async () => {
  const gate = createDomainGate();
  const a = await gate.acquire('');
  const b = await gate.acquire('');
  let cGranted = false;
  const c = gate.acquire('pypi.org').then((release) => { cGranted = true; return release; });

  await new Promise((r) => setImmediate(r));
  assert.equal(cGranted, false);
  a();
  await new Promise((r) => setImmediate(r));
  assert.equal(cGranted, false, 'one run with the old set is still active');
  b();
  const releaseC = await c;
  assert.equal(cGranted, true);
  releaseC();
  assert.deepEqual(gate.snapshot(), { activeKey: null, active: 0, waiting: 0 });
});

test('the gate is FIFO: a waiting run is not overtaken by later runs of the active set', async () => {
  const gate = createDomainGate();
  const order = [];
  const first = await gate.acquire('');
  const waiting = gate.acquire('x').then((r) => { order.push('x'); return r; });
  const late = gate.acquire('').then((r) => { order.push('late'); return r; });

  first();
  (await waiting)();
  (await late)();
  assert.deepEqual(order, ['x', 'late']);
});

test('"Stop" while waiting leaves the queue and rejects with an AbortError', async () => {
  const gate = createDomainGate();
  const release = await gate.acquire('');
  const controller = new AbortController();
  const pending = gate.acquire('other', controller.signal);
  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  release();
  assert.deepEqual(gate.snapshot(), { activeKey: null, active: 0, waiting: 0 });
  // Releasing twice must not drive the count negative.
  release();
  assert.equal(gate.snapshot().active, 0);
});

// ── Detection ───────────────────────────────────────────────────────────────

test('Windows is not isolated, and the runtime is not even loaded', async () => {
  const { service, loaded } = makeService({ deps: { platform: 'win32' } });
  const described = await service.detect();

  assert.equal(described.isolated, false);
  assert.equal(described.reason, SANDBOX_REASONS.PLATFORM);
  assert.equal(loaded(), 0);
  assert.equal(await service.prepare({ command: 'dir', runTmp: 'C:\\tmp' }), null);
});

test('missing Linux packages are reported by name', async () => {
  const { service, calls } = makeService({
    fake: { errors: ['bubblewrap (bwrap) not installed', 'socat not installed'] },
  });
  const described = await service.detect();

  assert.equal(described.isolated, false);
  assert.equal(described.reason, SANDBOX_REASONS.DEPENDENCIES);
  assert.deepEqual(described.missing, ['bubblewrap', 'socat']);
  assert.equal(calls.initialize, 0);
});

test('a runtime that cannot be loaded or started falls back visibly', async () => {
  const broken = createSandboxService({
    platform: 'linux', os, path, fs, spawn: childProcess.spawn,
    loadRuntime: () => { throw new Error('Cannot find module'); },
  });
  assert.equal((await broken.detect()).reason, SANDBOX_REASONS.START);

  const { service } = makeService({ fake: { initialize: async () => { throw new Error('proxy failed'); } } });
  const described = await service.detect();
  assert.equal(described.reason, SANDBOX_REASONS.START);
  assert.match(described.detail, /proxy failed/);
});

test('the self-test decides: a working sandbox is isolated', posixOnly, async () => {
  const { service, calls } = makeService();
  const described = await service.detect();

  assert.equal(described.isolated, true);
  assert.equal(described.status, 'isolated');
  assert.equal(calls.initialize, 1);
  // Both halves ran through the sandbox, and each released its gate.
  assert.equal(calls.wrap.length, 2);
  assert.equal(calls.cleanup, 2);
});

test('a sandbox in which nothing runs is not isolated — Ubuntu 24.04 as shipped', posixOnly, async () => {
  const { service, calls } = makeService({ fake: { wrap: () => 'echo "bwrap: loopback: Failed RTM_NEWADDR" >&2; exit 1' } });
  const described = await service.detect();

  assert.equal(described.isolated, false);
  assert.equal(described.reason, SANDBOX_REASONS.SELF_TEST);
  assert.match(described.detail, /RTM_NEWADDR/);
  assert.equal(calls.reset, 1);
});

test('a sandbox that lets the forbidden write through is not isolated either', posixOnly, async () => {
  const { service } = makeService({ fake: { wrap: (command) => command } });
  const described = await service.detect();

  assert.equal(described.isolated, false);
  assert.equal(described.reason, SANDBOX_REASONS.SELF_TEST);
  assert.match(described.detail, /not refused/);
});

test('detection runs once per app start', posixOnly, async () => {
  const { service, calls } = makeService();
  await Promise.all([service.detect(), service.detect()]);
  await service.detect();
  assert.equal(calls.initialize, 1);
});

// ── One run ─────────────────────────────────────────────────────────────────

test('a run may write to the workspace and its temp dir and reach only its domains', posixOnly, async () => {
  const { service, calls } = makeService();
  await service.detect();
  calls.updateConfig.length = 0;

  const prepared = await service.prepare({
    command: 'git status',
    workspaceRoot: '/home/u/project',
    runTmp: '/tmp/snotra-sh-1',
    allowedDomains: ['PyPI.org', '127.0.0.1'],
    commandId: 'shell-1',
    commandText: 'git status',
  });

  const config = calls.updateConfig[0];
  assert.deepEqual(config.network, { allowedDomains: ['pypi.org'], deniedDomains: [] });
  assert.deepEqual(config.filesystem.allowWrite, ['/home/u/project', '/tmp/snotra-sh-1']);
  assert.ok(config.filesystem.denyRead.includes('~/.ssh'));
  assert.ok(config.filesystem.denyRead.includes('/home/u/.config/Snotra AI'));
  assert.ok(config.filesystem.denyWrite.includes('/tmp/claude'));

  assert.equal(prepared.command, '/bin/sh');
  // TMPDIR is set inside: the runtime would point it at its shared /tmp/claude.
  assert.deepEqual(prepared.args, ['-c', 'export TMPDIR=/tmp/snotra-sh-1; export TMPPREFIX=/tmp/snotra-sh-1/zsh; git status']);
  assert.deepEqual(prepared.domains, ['pypi.org']);
  assert.equal('TMPDIR' in prepared.env, false);
  assert.equal(prepared.env.PIP_CACHE_DIR, path.join('/tmp/snotra-sh-1', 'cache', 'pip'));
  assert.equal(prepared.env.npm_config_cache, path.join('/tmp/snotra-sh-1', 'cache', 'npm'));
  assert.equal('PIP_USE_DEPRECATED' in prepared.env, false, 'Linux never needs the certifi fallback');
  assert.deepEqual(calls.wrap.at(-1).options, { commandId: 'shell-1', commandText: 'git status' });
  assert.equal(prepared.annotate('denied'), 'denied[annotated:shell-1]');

  const before = calls.cleanup;
  prepared.release();
  prepared.release();
  assert.equal(calls.cleanup, before + 1, 'release is idempotent');
});

test('a proxy the command could not reach is named as a sandbox problem (#368)', posixOnly, async () => {
  const { service } = makeService({ fake: { proxyPort: 49737 } });
  await service.detect();
  const prepared = await service.prepare({ command: 'curl https://example.com', runTmp: '/tmp/r', commandId: 'shell-2' });
  const note = /<sandbox_network>\nThe sandbox's network proxy on localhost:49737 did not accept the connection/;

  const curl = prepared.annotate("curl: (7) Failed to connect to localhost port 49737 after 0 ms: Couldn't connect to server\n");
  assert.match(curl, /^curl: \(7\).*\n\[annotated:shell-2\]\n\n<sandbox_network>/s, 'after the runtime’s own annotation');
  assert.match(curl, note);
  assert.match(prepared.annotate("ProxyError('Unable to connect to proxy', NewConnectionError('[Errno 61] Connection refused'))"), note);
  assert.equal(prepared.annotate(curl), `${curl}[annotated:shell-2]`, 'never twice');

  for (const other of [
    'curl: (7) Failed to connect to localhost port 8080 after 0 ms: Couldn\'t connect to server',
    'curl: (56) CONNECT tunnel failed, response 403',
    'listening on 49737',
    '',
  ]) {
    assert.doesNotMatch(prepared.annotate(other), /sandbox_network/, other);
  }
  prepared.release();
});

test('without a proxy port nothing is added', posixOnly, async () => {
  const { service } = makeService();
  await service.detect();
  const prepared = await service.prepare({ command: 'true', runTmp: '/tmp/r', commandId: 'shell-3' });
  assert.equal(prepared.annotate('Unable to connect to proxy'), 'Unable to connect to proxy[annotated:shell-3]');
  prepared.release();
});

test('without a workspace only the run’s temp dir is writable', posixOnly, async () => {
  const { service, calls } = makeService();
  await service.detect();
  const prepared = await service.prepare({ command: 'true', runTmp: '/tmp/snotra-py-1' });
  assert.deepEqual(calls.updateConfig.at(-1).filesystem.allowWrite, ['/tmp/snotra-py-1']);
  prepared.release();
});

test('on macOS a pip from 24.2 on gets the certifi fallback, an older one does not', posixOnly, async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'snotra-fake-python-'));
  const fakePython = async (version) => {
    const file = path.join(dir, `python-${version}`);
    await fs.writeFile(file, `#!/bin/sh\necho "pip ${version} from /x (python 3.12)"\n`, { mode: 0o755 });
    return file;
  };
  try {
    const modern = makeService({ deps: { platform: 'darwin', readPythonCommand: async () => fakePython('25.1') } });
    const old = makeService({ deps: { platform: 'darwin', readPythonCommand: async () => fakePython('23.0') } });
    assert.equal((await modern.service.detect()).pipLegacyCerts, true);
    assert.equal((await old.service.detect()).pipLegacyCerts, false);

    const prepared = await modern.service.prepare({ command: 'pip install x', runTmp: '/tmp/r' });
    assert.equal(prepared.env.PIP_USE_DEPRECATED, 'legacy-certs');
    prepared.release();
  } finally {
    await removeTempDir(dir);
  }
});

// ── Program allowances (#408) ───────────────────────────────────────────────

test('a program allowance adds its folders to the writable ones, trustd stays closed off macOS', posixOnly, async () => {
  const { service, calls } = makeService();
  await service.detect();
  const prepared = await service.prepare({
    command: '/opt/bin/tool lists',
    workspaceRoot: '/home/u/project',
    runTmp: '/tmp/snotra-sh-2',
    allowedDomains: ['graph.microsoft.com'],
    extraWritePaths: ['/home/u/.cache/tool', '/home/u/project'],
    weakerNetworkIsolation: true,
  });
  const config = calls.updateConfig.at(-1);
  assert.deepEqual(config.filesystem.allowWrite, ['/home/u/project', '/tmp/snotra-sh-2', '/home/u/.cache/tool']);
  assert.equal('enableWeakerNetworkIsolation' in config, false, 'Linux has no trust service to open');
  assert.equal('allowMachLookup' in config.network, false, 'nor Mach services');
  assert.deepEqual(prepared.writePaths, ['/home/u/.cache/tool']);
  assert.equal(prepared.trustd, false);
  prepared.release();
});

test('on macOS trustd opens only for a run whose allowance asks for it, and a blocked check is explained', posixOnly, async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'snotra-fake-python-'));
  const python = path.join(dir, 'python');
  await fs.writeFile(python, '#!/bin/sh\necho "pip 23.0 from /x (python 3.12)"\n', { mode: 0o755 });
  try {
    const { service, calls } = makeService({ deps: { platform: 'darwin', readPythonCommand: async () => python } });
    await service.detect();
    const tls = 'Get "https://login.microsoftonline.com/x": tls: failed to verify certificate: x509: OSStatus -26276';

    const curl = "fatal: unable to access 'https://git.example.com/x.git/': SSL certificate problem: unable to get local issuer certificate";

    const open = await service.prepare({ command: 'tool', runTmp: '/tmp/r1', weakerNetworkIsolation: true });
    assert.equal(calls.updateConfig.at(-1).enableWeakerNetworkIsolation, true);
    // Apple's libcurl falls back to this service for a root only in the keychain (#1398).
    assert.deepEqual(calls.updateConfig.at(-1).network.allowMachLookup, ['com.apple.TrustEvaluationAgent']);
    assert.equal(open.trustd, true);
    assert.doesNotMatch(open.annotate(tls), /sandbox_certificates/);
    assert.doesNotMatch(open.annotate(curl), /sandbox_certificates/, 'with the check open, the words mean the certificate');
    open.release();

    const closed = await service.prepare({ command: 'tool', runTmp: '/tmp/r2' });
    assert.equal('enableWeakerNetworkIsolation' in calls.updateConfig.at(-1), false);
    assert.equal('allowMachLookup' in calls.updateConfig.at(-1).network, false);
    assert.equal(closed.trustd, false);
    const annotated = closed.annotate(tls);
    assert.match(annotated, /<sandbox_certificates>/);
    assert.match(annotated, /on the program's row in the workspace's kit, or for every workspace under Settings › All workspaces › Security › Programs with more room\. /);
    const curlNote = closed.annotate(curl);
    assert.match(curlNote, /<sandbox_certificates>/);
    assert.match(curlNote, /Programs with more room/);
    closed.release();
  } finally {
    await removeTempDir(dir);
  }
});

test('the trustd note answers Go\'s blocked check and curl\'s missing issuer, each only once', () => {
  assert.equal(annotateBlockedTrustd('curl: (60) SSL certificate problem'), 'curl: (60) SSL certificate problem');
  assert.equal(
    annotateBlockedTrustd('SSL certificate problem: certificate has expired'),
    'SSL certificate problem: certificate has expired',
    'an expired certificate is not the sandbox\'s doing',
  );
  const once = annotateBlockedTrustd('x509: OSStatus -26276');
  assert.match(once, /^x509: OSStatus -26276\n\n<sandbox_certificates>\n/);
  assert.match(once, /The host was not reached/);
  assert.equal(annotateBlockedTrustd(once), once);

  // git over HTTPS through Apple's libcurl (#1398): conditional, since the
  // same words stand for a certificate nobody trusts.
  const issuer = 'fatal: unable to access \'https://git.example.com/x.git/\': SSL certificate problem: unable to get local issuer certificate';
  const curlOnce = annotateBlockedTrustd(issuer);
  assert.match(curlOnce, /\n\n<sandbox_certificates>\n.*may have failed because of the sandbox/s);
  assert.match(curlOnce, /If the same command works in a terminal/);
  assert.match(curlOnce, /never turn certificate verification off/);
  assert.doesNotMatch(curlOnce, /The host was not reached/, 'curl did reach the host');
  assert.equal(annotateBlockedTrustd(curlOnce), curlOnce);
});

// ── Git over SSH (#932) ─────────────────────────────────────────────────────

// No pip probe: these tests are about SSH.
const noPython = async () => '/nonexistent/python';

test('on macOS a run gets the ssh-agent and what SSH needs from ~/.ssh, never the private keys', posixOnly, async () => {
  const deps = { platform: 'darwin', env: { SSH_AUTH_SOCK: '/private/tmp/launchd-1/Listeners' }, existsSync: () => true, readPythonCommand: noPython };
  const { service, calls } = makeService({ deps });
  await service.detect();
  (await service.prepare({ command: 'git fetch', runTmp: '/tmp/r' })).release();

  const config = calls.updateConfig.at(-1);
  assert.deepEqual(config.network.allowUnixSockets, ['/private/tmp/launchd-1/Listeners']);
  assert.deepEqual(config.filesystem.allowRead, sshReadPaths(os.homedir()));
  assert.deepEqual(sshReadPaths('/Users/u'), ['/Users/u/.ssh/known_hosts', '/Users/u/.ssh/config', '/Users/u/.ssh/*.pub']);
  assert.ok(config.filesystem.denyRead.includes('~/.ssh'), 'the folder itself stays closed');

  const noAgent = makeService({ deps: { ...deps, env: {} } });
  await noAgent.service.detect();
  (await noAgent.service.prepare({ command: 'git fetch', runTmp: '/tmp/r' })).release();
  assert.equal('allowUnixSockets' in noAgent.calls.updateConfig.at(-1).network, false);
});

test('on Linux git\'s SSH goes through the relay outside the seccomp filter, never the key files (#1155)', posixOnly, async () => {
  const relayDir = '/opt/Snotra/resources/app.asar/src/main/services';
  const unpacked = relayDir.replace('app.asar/', 'app.asar.unpacked/');
  const present = new Set([`${unpacked}/ssh-relay.sh`, `${unpacked}/ssh-relay-client.sh`]);
  const deps = {
    env: { SSH_AUTH_SOCK: '/run/user/1000/ssh-agent' },
    existsSync: (p) => present.has(p),
    sshRelayScript: `${relayDir}/ssh-relay.sh`,
    sshRelayClientScript: `${relayDir}/ssh-relay-client.sh`,
  };
  const { service, calls } = makeService({ deps });
  await service.detect();
  const prepared = await service.prepare({ command: 'git fetch', workspaceRoot: '/home/u/app', runTmp: '/tmp/r' });
  const config = calls.updateConfig.at(-1);
  // Linux ignores the list, and the run itself never gets the socket.
  assert.equal('allowUnixSockets' in config.network, false);
  assert.deepEqual(config.filesystem.allowRead, sshReadPaths(os.homedir()));
  assert.ok(config.filesystem.denyRead.includes('~/.ssh'), 'the folder itself stays closed');
  assert.equal(prepared.args[1], `export TMPDIR=/tmp/r; export TMPPREFIX=/tmp/r/zsh; ${sshRelayExports(`${unpacked}/ssh-relay-client.sh`)}; git fetch`);
  assert.equal(prepared.env.SNOTRA_SSH_RELAY, `${unpacked}/ssh-relay.sh`, 'the patched runtime starts the relay');
  prepared.release();

  // Without an agent nothing could sign in through it: the runtime's route stays.
  const noAgent = makeService({ deps: { ...deps, env: {} } });
  await noAgent.service.detect();
  const plain = await noAgent.service.prepare({ command: 'git fetch', runTmp: '/tmp/r' });
  assert.equal(plain.args[1], 'export TMPDIR=/tmp/r; export TMPPREFIX=/tmp/r/zsh; git fetch');
  assert.equal('SNOTRA_SSH_RELAY' in plain.env, false);
  // known_hosts stays readable, so the failure is the missing agent's.
  assert.deepEqual(noAgent.calls.updateConfig.at(-1).filesystem.allowRead, sshReadPaths(os.homedir()));
  plain.release();
});

test('the relay\'s launcher is never one the run could rewrite', posixOnly, async () => {
  const checkout = '/home/u/snotra';
  const deps = {
    env: { SSH_AUTH_SOCK: '/run/user/1000/ssh-agent' },
    existsSync: () => true,
    sshRelayScript: `${checkout}/src/main/services/ssh-relay.sh`,
    sshRelayClientScript: `${checkout}/src/main/services/ssh-relay-client.sh`,
  };
  const { service } = makeService({ deps });
  await service.detect();
  const inside = await service.prepare({ command: 'git fetch', workspaceRoot: checkout, runTmp: '/tmp/r' });
  assert.equal('SNOTRA_SSH_RELAY' in inside.env, false);
  assert.doesNotMatch(inside.args[1], /GIT_SSH_COMMAND/);
  inside.release();
  const elsewhere = await service.prepare({ command: 'git fetch', workspaceRoot: '/home/u/app', runTmp: '/tmp/r' });
  assert.equal(elsewhere.env.SNOTRA_SSH_RELAY, `${checkout}/src/main/services/ssh-relay.sh`);
  elsewhere.release();
});

test('an agent socket inside a protected folder stays visible for the relay, the folder does not', posixOnly, async () => {
  const socket = path.join(os.homedir(), '.ssh', 'agent.sock');
  const { service, calls } = makeService({ deps: { env: { SSH_AUTH_SOCK: socket }, existsSync: () => true } });
  await service.detect();
  (await service.prepare({ command: 'git fetch', runTmp: '/tmp/r' })).release();
  const { filesystem } = calls.updateConfig.at(-1);
  assert.deepEqual(filesystem.allowRead, [...sshReadPaths(os.homedir()), socket]);
  assert.ok(filesystem.denyRead.includes('~/.ssh'));
});

test('the Linux SSH notes speak of Linux', () => {
  const denied = 'git@gitlab.example.com: Permission denied (publickey).';
  const linux = annotateSsh(denied, { tunnel: true, agent: true, platform: 'linux' });
  assert.match(linux, /<sandbox_ssh>[^]*not loaded in the agent[^]*ssh-add ~\/\.ssh\/<key>[^]*Only git signs in/);
  assert.doesNotMatch(linux, /apple-use-keychain|UseKeychain/);
  assert.match(annotateSsh(denied, { tunnel: true, agent: false, platform: 'linux' }), /SSH_AUTH_SOCK is not set/);
  assert.match(annotateSsh('Host key verification failed.', { tunnel: true, agent: true, platform: 'linux' }),
    /known_hosts[^]*terminal/);
});

test('a Linux run annotates SSH failures', posixOnly, async () => {
  const { service } = makeService({ deps: { env: { SSH_AUTH_SOCK: '/run/user/1000/ssh-agent' }, existsSync: () => true } });
  await service.detect();
  const prepared = await service.prepare({ command: 'git fetch', runTmp: '/tmp/r' });
  assert.match(prepared.annotate('Host key verification failed.'), /<sandbox_ssh>/);
  prepared.release();
});

test('on macOS git\'s SSH goes through the tunnel helper — unless Perl is missing', posixOnly, async () => {
  const script = '/Applications/Snotra Agent.app/Contents/Resources/app.asar/src/main/services/ssh-proxy.pl';
  const unpacked = script.replace('app.asar/', 'app.asar.unpacked/');
  const present = new Set(['/usr/bin/perl', unpacked]);
  const { service } = makeService({ deps: { platform: 'darwin', sshProxyScript: script, existsSync: (p) => present.has(p), readPythonCommand: noPython } });
  await service.detect();
  const prepared = await service.prepare({ command: 'git fetch', runTmp: '/tmp/r' });
  assert.equal(prepared.args[1], `export TMPDIR=/tmp/r; export TMPPREFIX=/tmp/r/zsh; ${sshEnvExports(unpacked)}; git fetch`);
  prepared.release();

  present.delete('/usr/bin/perl');
  const without = await service.prepare({ command: 'git fetch', runTmp: '/tmp/r' });
  assert.equal(without.args[1], 'export TMPDIR=/tmp/r; export TMPPREFIX=/tmp/r/zsh; git fetch');
  assert.match(without.annotate('This proxy requires authentication'), /<sandbox_ssh>[^]*\/usr\/bin\/perl/);
  without.release();
});

test('the SSH command survives git\'s shell and ssh\'s parser, with a space in the helper\'s path', posixOnly, async (t) => {
  const exports = sshEnvExports('/Applications/Snotra Agent.app/x/ssh-proxy.pl');
  // git runs GIT_SSH_COMMAND through sh; `ssh -G` prints what it parsed.
  const script = `${exports}; printf '%s\\n' "$SNOTRA_SSH_PROXY"; sh -c "$GIT_SSH_COMMAND -G example.com"`;
  const result = childProcess.spawnSync('/bin/sh', ['-c', script], { encoding: 'utf8' });
  if (result.error || /not found/.test(result.stderr)) {
    t.skip('no ssh client');
    return;
  }
  const lines = result.stdout.split('\n');
  assert.equal(lines[0], '/Applications/Snotra Agent.app/x/ssh-proxy.pl');
  assert.ok(lines.includes('proxycommand /usr/bin/perl "$SNOTRA_SSH_PROXY" %h %p'), result.stdout);
  assert.ok(lines.includes('controlmaster false'), result.stdout);
});

test('SSH failures inside the sandbox name the real cause, once', () => {
  const denied = 'git@gitlab.example.com: Permission denied (publickey,password).';
  const withAgent = annotateSsh(denied, { tunnel: true, agent: true });
  assert.match(withAgent, /<sandbox_ssh>[^]*not loaded in the agent[^]*ssh-add --apple-use-keychain/);
  assert.equal(annotateSsh(withAgent, { tunnel: true, agent: true }), withAgent);
  assert.match(annotateSsh(denied, { tunnel: true, agent: false }), /SSH_AUTH_SOCK is not set/);
  assert.match(annotateSsh('Host key verification failed.', { tunnel: true, agent: true }), /known_hosts[^]*terminal/);
  // With the tunnel in place the proxy message cannot come from SSH.
  assert.equal(annotateSsh('This proxy requires authentication', { tunnel: true, agent: true }), 'This proxy requires authentication');
  assert.equal(annotateSsh('fatal: repository not found', { tunnel: true, agent: true }), 'fatal: repository not found');
});

test('an unavailable sandbox prepares nothing — the runner falls back', async () => {
  const { service } = makeService({ fake: { errors: ['socat not installed'] } });
  assert.equal(await service.prepare({ command: 'ls', runTmp: '/tmp/x' }), null);
  assert.equal(service.isAvailable(), false);
});

// ── Global skill folders (#548, #650) ───────────────────────────────────────

test('the global skill folders are denied for writing when the open folder contains them', posixOnly, async () => {
  const skills = ['/home/u/.snotra/skills', '/home/u/.agents/skills'];
  const { service, calls } = makeService({ deps: { protectedWritePaths: skills } });

  await service.prepare({ command: 'ls', workspaceRoot: '/home/u', runTmp: '/tmp/snotra-sh-1', commandId: 'a', commandText: 'ls' });
  assert.deepEqual(calls.updateConfig.at(-1).filesystem.denyWrite.slice(-2), skills);

  // Not under a writable folder: nothing to deny, and nothing for the runtime
  // to mount over a missing path.
  await service.prepare({ command: 'ls', workspaceRoot: '/home/u/project', runTmp: '/tmp/snotra-sh-2', commandId: 'b', commandText: 'ls' });
  const denied = calls.updateConfig.at(-1).filesystem.denyWrite;
  assert.equal(skills.some((dir) => denied.includes(dir)), false);
});

test('commands still cannot write the global knowledge files, those under ~/.snotra included (#1495)', posixOnly, async () => {
  const { globalKnowledgePaths, snotraKnowledgePaths } = require('../src/shared/contracts/knowledge-files');
  const { service, calls } = makeService({ deps: { protectedWritePaths: globalKnowledgePaths(path.posix, '/home/u') } });
  await service.prepare({ command: 'ls', workspaceRoot: '/home/u', runTmp: '/tmp/snotra-sh-1495', commandId: 'k', commandText: 'ls' });
  const denied = calls.updateConfig.at(-1).filesystem.denyWrite;
  for (const p of [...snotraKnowledgePaths(path.posix, '/home/u'), '/home/u/.agents/rules']) {
    assert.ok(denied.includes(p), `${p} stays closed to shell and Python`);
  }
  // Snotra's own storage is not even readable for a run.
  assert.ok(calls.updateConfig.at(-1).filesystem.denyRead.includes('/home/u/.config/Snotra AI'));
  // The composition still hands them to the sandbox: the file tools' card does not open them for commands.
  const core = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'main', 'composition', 'create-core.js'), 'utf8');
  assert.match(core, /protectedWritePaths: \[\.\.\.globalSkillRoots, \.\.\.globalKnowledge\]/);
});

test('a program allowance that names a skill folder keeps it writable', posixOnly, async () => {
  const { service, calls } = makeService({ deps: { protectedWritePaths: ['/home/u/.agents/skills', '/home/u/.snotra/skills'] } });
  await service.prepare({
    command: 'ls',
    workspaceRoot: '/home/u',
    runTmp: '/tmp/snotra-sh-3',
    extraWritePaths: ['/home/u/.agents/skills/mine'],
    commandId: 'c',
    commandText: 'ls',
  });
  const denied = calls.updateConfig.at(-1).filesystem.denyWrite;
  assert.equal(denied.includes('/home/u/.agents/skills'), false);
  assert.equal(denied.includes('/home/u/.snotra/skills'), true);
});

// ── Helper scripts with an allowance (#1418) ────────────────────────────────

test('a helper script\'s folder is closed for writing; a script in the open folder itself alone', posixOnly, async () => {
  const scripts = ['/home/u/project/.agents/skills/morgenblick/lauf.py', '/home/u/project/tool.py', '/elsewhere/x.py'];
  const { service, calls } = makeService({ deps: { readScriptPaths: async (root) => (root === '/home/u/project' ? scripts : []) } });
  await service.prepare({ command: 'ls', workspaceRoot: '/home/u/project', runTmp: '/tmp/snotra-sh-9', commandId: 'h', commandText: 'ls' });
  const denied = calls.updateConfig.at(-1).filesystem.denyWrite;
  assert.equal(denied.includes('/home/u/project/.agents/skills/morgenblick'), true);
  // Its folder is the open folder: closing that would close everything.
  assert.equal(denied.includes('/home/u/project'), false);
  assert.equal(denied.includes('/home/u/project/tool.py'), true);
  // Not writable anyway: nothing for the runtime to mount over.
  assert.equal(denied.some((entry) => entry.startsWith('/elsewhere')), false);
});

test('an unreadable list of helper scripts closes nothing extra and does not stop the run', posixOnly, async () => {
  const { service, calls } = makeService({ deps: { readScriptPaths: async () => { throw new Error('boom'); } } });
  assert.ok(await service.prepare({ command: 'ls', workspaceRoot: '/home/u/project', runTmp: '/tmp/snotra-sh-10', commandId: 'i', commandText: 'ls' }));
  assert.ok(calls.updateConfig.at(-1).filesystem.denyWrite.length > 0);
});

// ── Interpreters set in the settings (#1582) ────────────────────────────────

/** The reader create-core hands the sandbox, over fixed settings and links. */
function interpreterPaths(prefs, links = {}) {
  const { createInterpreterPathsReader } = require('../src/main/services/workspace-settings-service');
  return createInterpreterPathsReader({
    readUIPrefs: async () => {
      if (prefs === 'unreadable') throw new Error('boom');
      return prefs;
    },
    path,
    fs: { realpath: async (p) => links[p] || p },
  });
}

async function deniedFor(readInterpreterPaths, workspaceRoot) {
  const { service, calls } = makeService({ deps: { readInterpreterPaths } });
  const prepared = await service.prepare({ command: 'ls', workspaceRoot, runTmp: '/tmp/snotra-sh-15', commandId: 'p', commandText: 'ls' });
  prepared.release();
  return calls.updateConfig.at(-1).filesystem.denyWrite;
}

test('a workspace\'s own interpreter is closed for writing in a run there: the folder its link sits in', posixOnly, async () => {
  const prefs = {
    pythonInterpreterPath: '/usr/bin/python3',
    workspaceScopes: {
      '/home/u/a': { settings: { pythonInterpreterPath: './.venv/bin/python' } },
      '/home/u/b': { settings: { pythonInterpreterPath: './env/bin/python' } },
    },
  };
  // A's link points into the workspace, B's to a Python outside it.
  const read = interpreterPaths(prefs, {
    '/home/u/a/.venv/bin/python': '/home/u/a/tools/cpython/bin/python3.12',
    '/home/u/b/env/bin/python': '/opt/python/bin/python3.12',
  });
  const inA = await deniedFor(read, '/home/u/a');
  assert.equal(inA.includes('/home/u/a/.venv/bin'), true, 'the link can neither be replaced nor renamed away');
  assert.equal(inA.includes('/home/u/a/tools/cpython/bin'), true, 'nor what it points to, inside the workspace');
  assert.equal(inA.includes('/home/u/a'), false, 'the open folder itself stays writable');
  assert.equal(inA.some((p) => p.startsWith('/home/u/b') || p.startsWith('/opt') || p.startsWith('/usr')), false,
    'what no writable folder holds needs no rule');

  const inB = await deniedFor(read, '/home/u/b');
  assert.equal(inB.includes('/home/u/b/env/bin'), true);
  assert.equal(inB.some((p) => p.startsWith('/home/u/a')), false, 'A\'s interpreter is not B\'s business');

  // A folder that holds A, opened as the workspace, could swap A's venv too.
  const inParent = await deniedFor(read, '/home/u');
  assert.equal(inParent.includes('/home/u/a/.venv/bin'), true);
  assert.equal(inParent.includes('/home/u/b/env/bin'), true);
});

test('an interpreter path not made yet is closed as well, and unreadable settings keep the last list', posixOnly, async () => {
  const prefs = { workspaceScopes: { '/home/u/a': { settings: { pythonInterpreterPath: './.venv/bin/python' } } } };
  let current = prefs;
  const { createInterpreterPathsReader } = require('../src/main/services/workspace-settings-service');
  const read = createInterpreterPathsReader({
    readUIPrefs: async () => { if (current === null) throw new Error('boom'); return current; },
    path,
    fs: { realpath: async () => { throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }); } },
  });
  assert.deepEqual(await read(), ['/home/u/a/.venv/bin/python']);
  current = null;
  assert.deepEqual(await read(), ['/home/u/a/.venv/bin/python'], 'a read error does not open it');
  assert.equal((await deniedFor(read, '/home/u/a')).includes('/home/u/a/.venv/bin'), true);
});

test('on macOS the pip check runs inside the sandbox: `-m pip` loads site-packages a run may write', posixOnly, async () => {
  const { service, calls } = makeService({ deps: { platform: 'darwin', readPythonCommand: async () => '/home/u/a/.venv/bin/python' } });
  await service.detect();
  const check = calls.wrap.find((call) => call.command.includes('-m pip --version'));
  assert.ok(check, 'wrapped like every run');
  assert.equal(check.command.endsWith('; /home/u/a/.venv/bin/python -m pip --version'), true);
});

// ── What the sandbox refused (#792) ─────────────────────────────────────────

/** The runtime's violation store as far as the service uses it. */
function fakeViolationStore() {
  let violations = [];
  let total = 0;
  const listeners = new Set();
  return {
    add(command, line) {
      violations.push({ line, encodedCommand: Buffer.from(command).toString('base64'), timestamp: new Date() });
      total += 1;
      if (violations.length > 100) violations = violations.slice(-100);
      listeners.forEach((l) => l([...violations]));
    },
    getTotalCount: () => total,
    subscribe(listener) {
      listeners.add(listener);
      listener([...violations]);
      return () => listeners.delete(listener);
    },
    listeners: () => listeners.size,
  };
}

async function preparedWithStore(commandId = 'shell-9', deps = {}, fake = {}) {
  const store = fakeViolationStore();
  const { service, calls } = makeService({
    fake: { store, ...fake },
    deps: { violationSettleMs: 0, os: { ...os, homedir: () => '/home/u' }, ...deps },
  });
  await service.detect();
  const prepared = await service.prepare({
    command: 'pip install x', workspaceRoot: '/home/u/project', runTmp: '/tmp/snotra-sh-9', commandId,
  });
  return { store, prepared, calls };
}

test('the runtime is started with its violation monitor (#792)', async () => {
  const { service, calls } = makeService();
  await service.detect();
  assert.deepEqual(calls.monitor, [true]);
});

test('a run collects its own refusals, not those of other runs (#792)', posixOnly, async () => {
  const { store, prepared } = await preparedWithStore();
  store.add('shell-other', 'deny network-outbound elsewhere.example:443 (host is not on the allow list)');
  store.add('shell-9', 'deny openat /home/u/.cache/pip/http/a');
  store.add('shell-9', 'deny openat /home/u/.cache/pip/http/b');
  store.add('shell-9', 'deny network-outbound download.pytorch.org:443 (host is not on the allow list)');

  const blocked = await prepared.blocked();

  assert.deepEqual(blocked.entries.map((e) => [e.kind, e.target, e.count]), [
    ['write', '/home/u/.cache/pip/http', 2],
    ['network', 'download.pytorch.org:443', 1],
  ]);
  assert.equal(await prepared.blocked(), blocked, 'looked up once');
});

test('ssh reaching for its key files is no refusal to show on macOS; any other program reaching for them is (#932)', posixOnly, async () => {
  const { store, prepared } = await preparedWithStore('shell-9', { platform: 'darwin', readPythonCommand: async () => '/nonexistent/python' });
  store.add('shell-9', 'ssh(64155) deny(1) file-read-data /home/u/.ssh/id_rsa');
  store.add('shell-9', 'ssh(64155) deny(1) file-read-data /home/u/.ssh/id_ed25519');
  store.add('shell-9', 'cat(64170) deny(1) file-read-data /home/u/.ssh/id_rsa');
  store.add('shell-9', 'ssh(64155) deny(1) file-read-data /home/u/.aws/credentials');

  const blocked = await prepared.blocked();

  assert.deepEqual(blocked.entries.map((e) => [e.kind, e.target]), [
    ['read', '/home/u/.ssh/id_rsa'],
    ['read', '/home/u/.aws/credentials'],
  ]);
  assert.equal(blocked.total, 2);
});

test('a refused connection to the sandbox\'s own proxy port is no bypass and no unreachable proxy (#1164)', posixOnly, async () => {
  const { store, prepared } = await preparedWithStore('shell-9', { platform: 'darwin', readPythonCommand: async () => '/nonexistent/python' },
    { proxyPort: 49283 });
  // The line macOS CI logged on a curl through the proxy that exited 0.
  store.add('shell-9', 'curl(5120) deny(1) network-outbound remote:*:49283');

  assert.equal(await prepared.blocked(), null);
  const text = prepared.annotate('');
  assert.doesNotMatch(text, /sandbox_blocked/);
  assert.doesNotMatch(text, /sandbox_network/);
  prepared.release();
});

test('a direct connection is still reported next to the proxy port, without an unreachable-proxy note (#1164)', posixOnly, async () => {
  const { store, prepared } = await preparedWithStore('shell-9', { platform: 'darwin', readPythonCommand: async () => '/nonexistent/python' },
    { proxyPort: 49283 });
  store.add('shell-9', 'curl(5120) deny(1) network-outbound remote:*:49283');
  store.add('shell-9', 'psql(77) deny(1) network-outbound 10.0.0.5:5432');
  store.add('shell-9', 'nc(78) deny(1) network-outbound 10.0.0.5:49283');

  const blocked = await prepared.blocked();
  assert.deepEqual(blocked.entries.map((e) => [e.kind, e.target]), [
    ['direct', '10.0.0.5:5432'],
    ['direct', '10.0.0.5:49283'],
  ]);
  // The block note names port 49283 and "connection"; that is no failed connect to the proxy.
  const text = prepared.annotate('psql: error: connection to server failed\n');
  assert.match(text, /<sandbox_blocked>/);
  assert.doesNotMatch(text, /sandbox_network/);
  prepared.release();
});

test('a run keeps refusals past the runtime\'s hundred (#792)', posixOnly, async () => {
  const { store, prepared } = await preparedWithStore();
  for (let i = 0; i < 150; i += 1) store.add('shell-9', `deny openat /home/u/.cache/pip/http/${i}`);
  const blocked = await prepared.blocked();
  assert.equal(blocked.entries[0].count, 150);
  assert.equal(blocked.total, 150);
});

test('the model reads the summary instead of the runtime\'s raw lines (#792)', posixOnly, async () => {
  const { store, prepared } = await preparedWithStore();
  store.add('shell-9', 'deny network-outbound download.pytorch.org:443 (host is not on the allow list)');
  await prepared.blocked();
  const text = prepared.annotate('ERROR: could not fetch');
  assert.match(text, /^ERROR: could not fetch\n\n<sandbox_blocked>\n/);
  assert.match(text, /download\.pytorch\.org:443/);
  assert.doesNotMatch(text, /\[annotated:/, 'not the runtime\'s own block');
});

test('a run without refusals has nothing to show and stderr stays as it was (#792)', posixOnly, async () => {
  const { store, prepared } = await preparedWithStore();
  store.add('shell-9', 'sh(1) deny(1) sysctl-read kern.iossupportversion');
  assert.equal(await prepared.blocked(), null);
  assert.equal(prepared.annotate('fine'), 'fine');
});

test('an observed Linux write inside the run\'s workspace is no refusal (#792)', posixOnly, async () => {
  const { store, prepared } = await preparedWithStore();
  store.add('shell-9', 'deny openat /home/u/project/inside.txt');
  store.add('shell-9', 'deny openat /tmp/snotra-sh-9/cache/x');
  store.add('shell-9', 'deny openat /dev/tty');
  assert.equal(await prepared.blocked(), null);
});

test('an observed mkdir on a folder that exists already is no refusal (#792)', posixOnly, async () => {
  const { store, prepared } = await preparedWithStore();
  const existing = os.tmpdir();
  store.add('shell-9', `deny mkdirat ${existing}`);
  store.add('shell-9', 'deny mkdirat /no/such/folder/anywhere');
  const blocked = await prepared.blocked();
  assert.deepEqual(blocked.entries.map((e) => e.target), ['/no/such/folder/anywhere']);
});

test('an observed Linux write outside it, or into a protected folder, is one (#792)', posixOnly, async () => {
  const { store, prepared } = await preparedWithStore('shell-9', { protectedWritePaths: ['/home/u/project/.agents/skills'] });
  store.add('shell-9', 'deny openat /home/u/elsewhere.txt');
  store.add('shell-9', 'deny openat /home/u/project/.agents/skills/x/SKILL.md');
  const blocked = await prepared.blocked();
  assert.deepEqual(blocked.entries.map((e) => e.target), ['/home/u/elsewhere.txt', '/home/u/project/.agents/skills/x/SKILL.md']);
});

test('a failed run waits for a refusal still on its way, a successful one does not (#792)', posixOnly, async () => {
  const late = async (failed) => {
    const { store, prepared } = await preparedWithStore('shell-9', { violationSettleMs: 40 });
    setTimeout(() => store.add('shell-9', 'x(1) deny(1) file-read-data /home/u/.ssh/config'), 120);
    return prepared.blocked({ failed });
  };
  assert.equal(await late(false), null);
  assert.equal((await late(true))?.entries[0].target, '/home/u/.ssh/config');
});

test('a run that reports a refused permission waits longer for its line (#792)', posixOnly, async () => {
  const { store, prepared } = await preparedWithStore('shell-9', { violationSettleMs: 20 });
  setTimeout(() => store.add('shell-9', 'x(1) deny(1) file-read-data /home/u/.ssh/config'), 250);
  const blocked = await prepared.blocked({ failed: true, output: 'cat: /home/u/.ssh/config: Operation not permitted' });
  assert.equal(blocked?.entries[0].target, '/home/u/.ssh/config', 'past six settle times, within twenty');
});

test('a run that exits 0 but reports a refused permission waits for its line too (#1611)', posixOnly, async () => {
  // `echo x > refused; echo done` exits 0. Before #1611 only a failed run
  // waited past the settle time, so under load the model missed the refusal.
  const { store, prepared } = await preparedWithStore('shell-9', { violationSettleMs: 20 });
  setTimeout(() => store.add('shell-9', 'zsh(1) deny(1) file-write-create /home/u/Library/Caches/x'), 250);
  const blocked = await prepared.blocked({ failed: false, output: 'zsh:1: operation not permitted: /home/u/Library/Caches/x' });
  assert.deepEqual(blocked?.entries.map((e) => e.target), ['/home/u/Library/Caches/x']);
});

test('lines that are no refusal do not end the wait for one (#906)', posixOnly, async () => {
  // Every run's system queries reach the log as well, and come first. Before
  // #906 the wait ended once any line had come and gone quiet, so under load
  // the refusal that followed missed the run and no card was shown.
  const { store, prepared } = await preparedWithStore('shell-9', { violationSettleMs: 20 });
  store.add('shell-9', 'sh(1) deny(1) sysctl-read kern.iossupportversion');
  store.add('shell-9', 'deny openat /home/u/project/inside.txt');
  setTimeout(() => store.add('shell-9', 'zsh(1) deny(1) file-write-create /home/u/Library/Caches/x'), 250);
  const blocked = await prepared.blocked({ failed: true, output: 'zsh:1: operation not permitted: /home/u/Library/Caches/x' });
  assert.deepEqual(blocked?.entries.map((e) => e.target), ['/home/u/Library/Caches/x']);
});

/**
 * A pretended `log stream` that has fallen behind (#1633): it hands over
 * every refusal `lagMs` after the kernel reported it, and in that order.
 */
function laggingMonitor(store, lagMs) {
  let last = 0;
  return (key, line) => {
    const at = Math.max(Date.now() + lagMs, last);
    last = at;
    setTimeout(() => store.add(key, line), at - Date.now());
  };
}

/** A run on macOS whose monitor is `monitor(store)`; nothing is checked until `blocked()`. */
async function preparedOnMac(deps = {}, monitor = null) {
  const store = fakeViolationStore();
  const send = monitor ? monitor(store) : (key, line) => store.add(key, line);
  const { service, calls } = makeService({
    fake: { store, monitor: send },
    deps: {
      platform: 'darwin',
      violationSettleMs: 20,
      os: { ...os, homedir: () => '/home/u' },
      readPythonCommand: async () => '/nonexistent/python',
      ...deps,
    },
  });
  const described = await service.detect();
  const next = (commandId = 'shell-9') => service.prepare({
    command: 'echo x > ~/Library/Caches/x', workspaceRoot: '/home/u/project', runTmp: '/tmp/snotra-sh-9', commandId,
  });
  return { store, send, prepared: await next(), next, calls, described };
}

test('a refusal the monitor hands over after the fixed wait still reaches the run (#1633)', posixOnly, async () => {
  // The stream is 600 ms behind, past twenty settle times (400 ms). Before
  // #1633 the run gave up at 400 ms, and the card never came.
  const { send, prepared, calls } = await preparedOnMac({}, (store) => laggingMonitor(store, 600));
  const atDetection = calls.checks.length;
  send('shell-9', 'bash(1) deny(1) file-write-create /home/u/Library/Caches/x');
  const started = Date.now();
  const blocked = await prepared.blocked({ failed: true, output: 'bash: /home/u/Library/Caches/x: Operation not permitted' });
  const waited = Date.now() - started;
  assert.deepEqual(blocked?.entries.map((e) => e.target), ['/home/u/Library/Caches/x']);
  assert.ok(waited >= 550 && waited < 2_000, `waited ${waited} ms`);
  assert.ok(calls.checks.length > atDetection, 'the monitor was checked behind the run');
});

test('a refused permission the sandbox did not refuse ends with the monitor\'s check, not after a fixed wait (#1633)', posixOnly, async () => {
  // `cat /etc/sudoers` says "Permission denied" by itself; no line is coming.
  const { prepared } = await preparedOnMac({ violationSettleMs: 50 });
  const started = Date.now();
  assert.equal(await prepared.blocked({ failed: true, output: 'cat: /etc/sudoers: Permission denied' }), null);
  const waited = Date.now() - started;
  assert.ok(waited < 500, `waited ${waited} ms, twenty settle times would be 1000`);
});

test('a run whose refusal has come already makes no check (#1633)', posixOnly, async () => {
  const { send, prepared, calls } = await preparedOnMac();
  send('shell-9', 'bash(1) deny(1) file-write-create /home/u/Library/Caches/x');
  const blocked = await prepared.blocked({ failed: true, output: 'Operation not permitted' });
  assert.equal(blocked?.entries.length, 1);
  assert.equal(calls.checks.length, 1, 'only the one at detection');
});

test('the wait for a monitor that has stopped is bounded (#1633)', posixOnly, async () => {
  // Seen to work at detection, then nothing comes through any more.
  let stalled = false;
  const { prepared } = await preparedOnMac({ monitorWaitMs: 600 }, (store) => (key, line) => {
    if (!stalled) store.add(key, line);
  });
  stalled = true;
  const started = Date.now();
  assert.equal(await prepared.blocked({ failed: true, output: 'Operation not permitted' }), null);
  const waited = Date.now() - started;
  assert.ok(waited >= 550 && waited < 1_500, `waited ${waited} ms`);
});

test('a monitor not seen to work at detection is waited for no longer than before, and trusted once a check comes through (#1633)', posixOnly, async () => {
  let working = false;
  const started = Date.now();
  const { store, prepared, next, described } = await preparedOnMac({ monitorStartMs: 300 }, (s) => {
    const lagging = laggingMonitor(s, 600);
    return (key, line) => { if (working) lagging(key, line); };
  });
  assert.equal(described.isolated, true, 'the sandbox isolates all the same');
  assert.ok(Date.now() - started < 2_000, 'detection did not wait past its bound');

  // Nothing comes through: twenty settle times (400 ms), as before #1633.
  let waitedFrom = Date.now();
  assert.equal(await prepared.blocked({ failed: true, output: 'Operation not permitted' }), null);
  let waited = Date.now() - waitedFrom;
  assert.ok(waited >= 350 && waited < 1_500, `waited ${waited} ms`);
  prepared.release();

  // The monitor comes to life, 600 ms behind. A run's check gets through,
  // past the run's fixed wait: from then on the monitor is waited for.
  working = true;
  const second = await next('shell-10');
  await second.blocked({ failed: true, output: 'Operation not permitted' });
  second.release();
  await new Promise((resolve) => setTimeout(resolve, 400));
  const third = await next('shell-11');
  store.add('shell-other', 'unrelated');
  setTimeout(() => store.add('shell-11', 'bash(1) deny(1) file-write-create /home/u/Library/Caches/x'), 600);
  waitedFrom = Date.now();
  const blocked = await third.blocked({ failed: true, output: 'Operation not permitted' });
  waited = Date.now() - waitedFrom;
  assert.deepEqual(blocked?.entries.map((e) => e.target), ['/home/u/Library/Caches/x'], `after ${waited} ms`);
});

test('the monitor is checked on macOS only (#1633)', posixOnly, async () => {
  const { service, calls } = makeService({ fake: { store: fakeViolationStore() } });
  await service.detect();
  assert.equal(calls.checks.length, 0);
});

test('the check refuses a write of its own, under a key of its own, with nothing writable (#1633)', posixOnly, async () => {
  const { calls } = await preparedOnMac();
  const [check] = calls.checks;
  assert.match(check.options.commandId, new RegExp(`^${MONITOR_CHECK_KEY}`));
  assert.notEqual(check.options.commandId, 'shell-9');
  assert.deepEqual(check.custom.filesystem.allowWrite, []);
  assert.deepEqual(check.custom.network.allowedDomains, []);
  assert.match(check.command, /^echo > .*snotra-monitor-check-/);
});

test('a failed run without refusals gives up after six settle times (#792)', posixOnly, async () => {
  const { prepared } = await preparedWithStore('shell-9', { violationSettleMs: 20 });
  const started = Date.now();
  assert.equal(await prepared.blocked({ failed: true }), null);
  const waited = Date.now() - started;
  assert.ok(waited >= 115 && waited < 1000, `waited ${waited} ms`);
});

test('releasing a run stops listening to the store (#792)', posixOnly, async () => {
  const { store, prepared } = await preparedWithStore();
  assert.equal(store.listeners(), 1);
  prepared.release();
  assert.equal(store.listeners(), 0);
});

// ── An allowance's plain variables (#1554) ──────────────────────────────────

test('an allowance\'s variables are exported after the temp dir and before the SSH wiring, quoted', posixOnly, async () => {
  const script = '/Applications/Snotra Agent.app/Contents/Resources/app.asar/src/main/services/ssh-proxy.pl';
  const unpacked = script.replace('app.asar/', 'app.asar.unpacked/');
  const present = new Set(['/usr/bin/perl', unpacked]);
  const { service } = makeService({ deps: { platform: 'darwin', sshProxyScript: script, existsSync: (p) => present.has(p), readPythonCommand: noPython } });
  await service.detect();
  const prepared = await service.prepare({
    command: 'glab mr list',
    runTmp: '/tmp/r',
    extraEnv: { TMPDIR: '/home/u/project/.agents/tmp', NOTE: 'two words $HOME' },
  });
  // A deliberate TMPDIR wins over the run's own, TMPPREFIX stays where the
  // run may write, and Snotra's SSH route is not the allowance's to replace.
  assert.equal(prepared.args[1], [
    'export TMPDIR=/tmp/r',
    'export TMPPREFIX=/tmp/r/zsh',
    'export TMPDIR=/home/u/project/.agents/tmp',
    "export NOTE='two words $HOME'",
    sshEnvExports(unpacked),
    'glab mr list',
  ].join('; '));
  prepared.release();
});

test('the exported value reaches the command as written: no expansion, no word splitting', posixOnly, async (t) => {
  const { service } = makeService();
  await service.detect();
  const prepared = await service.prepare({ command: 'printf %s "$NOTE"', runTmp: '/tmp/r', extraEnv: { NOTE: "a 'quote' $HOME `id`" } });
  const inner = prepared.args[1];
  prepared.release();
  const out = require('child_process').spawnSync('/bin/sh', ['-c', inner.replace(/^export TMPDIR=[^;]+; export TMPPREFIX=[^;]+; /, '')], { encoding: 'utf8' });
  if (out.error) return t.skip('no /bin/sh');
  assert.equal(out.stdout, "a 'quote' $HOME `id`");
});

test('a network that blocks SSH gets a note that keeps the agent from bypassing the tunnel (#1598)', () => {
  const mac = annotateSsh('snotra-ssh-proxy: the sandbox refused the connection to ssh.github.com:443 (HTTP/1.1 502 Bad Gateway)\n',
    { tunnel: true, agent: true });
  assert.match(mac, /<sandbox_ssh>\nThe sandbox's proxy could not reach that host over SSH/);
  assert.match(mac, /Do not set GIT_SSH_COMMAND/);
  const linux = annotateSsh('snotra-ssh-relay: no SSH server answered on github.com:22 or ssh.github.com:443\n',
    { tunnel: true, agent: true, platform: 'linux' });
  assert.match(linux, /most likely blocks it/);
  // A refusal by the sandbox itself is no network problem.
  const denied = 'snotra-ssh-proxy: the sandbox refused the connection to github.com:22 (HTTP/1.1 403 Forbidden)\n';
  assert.equal(annotateSsh(denied, { tunnel: true, agent: true }), denied);
});

test('whoever may reach github.com or gitlab.com on port 22 may reach their port-443 SSH endpoints (#1598)', () => {
  assert.deepEqual(runDomains(['github.com'], null), ['github.com', 'ssh.github.com:443']);
  assert.deepEqual(runDomains([], { hosts: ['gitlab.com:22'] }), ['gitlab.com:22', 'altssh.gitlab.com:443']);
  assert.deepEqual(runDomains(['github.com:443', 'example.com'], null), ['github.com:443', 'example.com']);
});
