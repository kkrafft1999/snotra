'use strict';

// Environment variables for every shell and Python run of a workspace, or of
// every workspace (#1560), through the layers: the names refused, the signed
// store and its receipts, the precedence (allowance over workspace over
// global), the plan that carries them to the run and the card, both runners,
// the native confirmation in main, and the run bound to its own folder.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const childProcess = require('child_process');
const { pathToFileURL } = require('url');

const {
  ENVIRONMENT_NAME_PROBLEMS,
  environmentNameProblem,
  combineEnvironment,
  normalizeEnvironment,
} = require('../src/shared/contracts/workspace-environment');
const { createToolPolicyStore, POLICY_FILENAME } = require('../src/main/services/tool-policy-store');
const {
  CONFIRMATION_ACTIONS,
  createConfirmationReceipts,
  environmentVariableSubject,
} = require('../src/application/permissions/user-confirmation');
const { runVariables, resolveAllowanceVariables } = require('../src/shared/runtime/allowance-variables');
const { createWorkspaceToolRegistry } = require('../src/application/tools/workspace-tool-registry');
const { createToolCallPlanner } = require('../src/application/tools/tool-call-planner');
const { createToolApprovalRequestDto } = require('../src/shared/contracts/tool-permissions');
const { createShellRunnerService } = require('../src/main/services/shell-runner-service');
const { createPythonRunnerService } = require('../src/main/services/python-runner-service');
const { makeVariableFolders } = require('../src/main/services/variable-folders');
const { registerToolPermissionsForTest: registerToolPermissionHandlers } = require('./helpers/tool-permission-handlers');
const { createToolApprovalAdapter } = require('../src/main/adapters/tool-approval-adapter');
const { createSessionGrants } = require('../src/application/permissions/session-grants');
const { REQUEST_CHANNELS: REQ, PUSH_CHANNELS: PUSH } = require('../src/shared/ipc-channels');
const { createMockIpcMain } = require('./helpers/mock-ipc');
const { createTestConfirmations } = require('./helpers/confirmations');
const { removeTempDir } = require('./helpers/temp-dir');

const A = path.resolve('/tmp/snotra-env-a');
const B = path.resolve('/tmp/snotra-env-b');
const posixOnly = { skip: process.platform === 'win32' ? 'the sandbox is macOS/Linux only' : false };

function makeSafeStorage(available = true) {
  return {
    isEncryptionAvailable: () => available,
    encryptString: (plain) => Buffer.from(`enc:${plain}`, 'utf8'),
    decryptString: (buf) => buf.toString('utf8').slice(4),
  };
}

async function makeStore(t, { available = true } = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'snotra-env-'));
  t.after(() => removeTempDir(dir));
  const receipts = createConfirmationReceipts();
  const store = createToolPolicyStore({
    confirmationReceipts: { redeem: receipts.redeem },
    userDataPath: dir,
    secretStore: makeSafeStorage(available),
    fs,
    path,
    crypto,
    log: { warn() {} },
    now: () => 1000,
  });
  const confirmed = (name, value, root = null) => ({
    confirmation: receipts.issue({ action: CONFIRMATION_ACTIONS.ENVIRONMENT_VARIABLE, subject: environmentVariableSubject(name, value, root) }),
  });
  return { dir, store, confirmed };
}

// ── Names ───────────────────────────────────────────────────────────────────

test('names: #1554\'s hard list stays refused, code-loading names are refused here, redirects and plain names pass', () => {
  for (const name of ['PATH', 'HOME', 'LD_PRELOAD', 'DYLD_INSERT_LIBRARIES', 'BASH_ENV', 'ENV', 'ZDOTDIR', 'SNOTRA_X', 'HTTPS_PROXY']) {
    assert.equal(environmentNameProblem(name), ENVIRONMENT_NAME_PROBLEMS.RESERVED, name);
  }
  for (const name of ['PYTHONPATH', 'pythonstartup', 'NODE_OPTIONS', 'PERL5OPT', 'RUBYOPT', 'JAVA_TOOL_OPTIONS', 'GIT_SSH_COMMAND',
    'GIT_CONFIG_COUNT', 'GIT_CONFIG_KEY_0', 'GIT_DIR', 'GH_CONFIG_DIR', 'XDG_CONFIG_HOME', 'NPM_CONFIG_USERCONFIG', 'PAGER', 'BASH_FUNC_x%%']) {
    assert.equal(environmentNameProblem(name), name.includes('%') ? ENVIRONMENT_NAME_PROBLEMS.INVALID : ENVIRONMENT_NAME_PROBLEMS.LOADS_CODE, name);
  }
  for (const name of ['LANG', 'NO_PROXY_TESTS', 'GOFLAGS', 'CACHE_DIR', 'TMPDIR', 'XDG_CACHE_HOME', 'NPM_CONFIG_CACHE']) {
    assert.equal(environmentNameProblem(name), null, name);
  }
  assert.equal(environmentNameProblem('1X'), ENVIRONMENT_NAME_PROBLEMS.INVALID);
  assert.equal(environmentNameProblem(''), ENVIRONMENT_NAME_PROBLEMS.EMPTY);
  assert.equal(environmentNameProblem('SRT_SSH_PROXY_COMMAND'), ENVIRONMENT_NAME_PROBLEMS.RESERVED, 'the sandbox runtime\'s own');
});

test('names: PYTHON…, NPM_CONFIG_…, XDG_… and GIT_… are refused as families, but for their short allowlists', () => {
  const families = {
    // .pyc from a prefix the model writes, a module imported by name, a path searched for modules
    PYTHON: {
      refused: ['PYTHONPYCACHEPREFIX', 'PYTHONBREAKPOINT', 'PYTHONWARNINGS', 'PYTHONPATH', 'PYTHONSTARTUP', 'PYTHONHOME',
        'PYTHONUSERBASE', 'PYTHONSAFEPATH', 'PYTHON_HISTORY', 'pythonpycacheprefix'],
      allowed: ['PYTHONUNBUFFERED', 'PYTHONIOENCODING', 'PYTHONUTF8', 'PYTHONDONTWRITEBYTECODE', 'PYTHONHASHSEED', 'pythonutf8'],
    },
    // programs npm runs, folders it runs them from, where packages come from
    NPM_CONFIG_: {
      refused: ['NPM_CONFIG_GIT', 'NPM_CONFIG_NODE_GYP', 'NPM_CONFIG_SHELL', 'NPM_CONFIG_EDITOR', 'NPM_CONFIG_BROWSER',
        'NPM_CONFIG_PREFIX', 'NPM_CONFIG_SCRIPT_SHELL', 'NPM_CONFIG_USERCONFIG', 'NPM_CONFIG_REGISTRY', 'npm_config_git'],
      allowed: ['NPM_CONFIG_CACHE', 'NPM_CONFIG_LOGLEVEL', 'NPM_CONFIG_FUND', 'NPM_CONFIG_UPDATE_NOTIFIER', 'npm_config_cache'],
    },
    // gh's extensions live under XDG_DATA_HOME; config holds aliases
    XDG_: {
      refused: ['XDG_DATA_HOME', 'XDG_DATA_DIRS', 'XDG_CONFIG_HOME', 'XDG_CONFIG_DIRS', 'XDG_STATE_HOME', 'XDG_RUNTIME_DIR', 'xdg_data_home'],
      allowed: ['XDG_CACHE_HOME', 'xdg_cache_home'],
    },
    // the program or the repository git runs
    GIT_: {
      refused: ['GIT_SSH_COMMAND', 'GIT_SSH', 'GIT_CONFIG_GLOBAL', 'GIT_CONFIG_PARAMETERS', 'GIT_DIR', 'GIT_EXEC_PATH', 'GIT_PAGER',
        'GIT_TRACE', 'GIT_ASKPASS', 'GIT_EXTERNAL_DIFF', 'GIT_TEMPLATE_DIR', 'GIT_SSL_CAINFO', 'git_ssh_command'],
      allowed: ['GIT_AUTHOR_NAME', 'GIT_AUTHOR_EMAIL', 'GIT_AUTHOR_DATE', 'GIT_COMMITTER_NAME', 'GIT_COMMITTER_EMAIL',
        'GIT_COMMITTER_DATE', 'GIT_TERMINAL_PROMPT', 'GIT_OPTIONAL_LOCKS'],
    },
  };
  for (const [family, { refused, allowed }] of Object.entries(families)) {
    for (const name of refused) assert.equal(environmentNameProblem(name), ENVIRONMENT_NAME_PROBLEMS.LOADS_CODE, `${family}: ${name}`);
    for (const name of allowed) assert.equal(environmentNameProblem(name), null, `${family}: ${name}`);
  }
  // Commands gh and less run on their own behalf.
  for (const name of ['GH_PAGER', 'GH_EDITOR', 'GH_BROWSER', 'LESSOPEN', 'LESSCLOSE', 'LESSKEYIN', 'MANPAGER']) {
    assert.equal(environmentNameProblem(name), ENVIRONMENT_NAME_PROBLEMS.LOADS_CODE, name);
  }
  // A name that only resembles a family is not part of it.
  for (const name of ['GITHUB_REPOSITORY', 'GH_HOST', 'PY_COLORS', 'NPM_TOKEN_FILE_X', 'XDGX']) {
    assert.equal(environmentNameProblem(name), null, name);
  }
});

test('a list keeps valid entries once, sorted; the workspace\'s own wins over the one for every workspace', () => {
  assert.deepEqual(normalizeEnvironment([
    { name: 'LANG', value: ' de_DE.UTF-8 ' }, { name: 'LANG', value: 'x' }, { name: 'PATH', value: '/x' },
    { name: 'A', value: 'line\nbreak' }, { name: 'CACHE_DIR', value: './cache' }, { name: 'EMPTY', value: '  ' },
  ]), [{ name: 'CACHE_DIR', value: './cache' }, { name: 'LANG', value: 'de_DE.UTF-8' }]);
  assert.deepEqual(combineEnvironment(
    [{ name: 'LANG', value: 'en_US.UTF-8' }, { name: 'NO_COLOR', value: '1' }],
    [{ name: 'LANG', value: 'de_DE.UTF-8' }],
  ), [
    { name: 'LANG', value: 'de_DE.UTF-8', scope: 'workspace' },
    { name: 'NO_COLOR', value: '1', scope: 'global' },
  ]);
});

// ── Store ───────────────────────────────────────────────────────────────────

test('store: a new variable or another value needs a receipt for exactly that name, value and scope', async (t) => {
  const { store, confirmed } = await makeStore(t);
  let result = await store.setEnvironmentVariable({ name: 'LANG', value: 'de_DE.UTF-8' }, { root: A });
  assert.equal(result.ok, false);
  assert.equal(result.error.key, 'permissions.error.notConfirmed');
  // A receipt for every workspace is not one for this workspace, nor for another value.
  result = await store.setEnvironmentVariable({ name: 'LANG', value: 'de_DE.UTF-8' }, { root: A, ...confirmed('LANG', 'de_DE.UTF-8', null) });
  assert.equal(result.ok, false);
  result = await store.setEnvironmentVariable({ name: 'LANG', value: 'de_DE.UTF-8' }, { root: A, ...confirmed('LANG', 'C', A) });
  assert.equal(result.ok, false);
  result = await store.setEnvironmentVariable({ name: 'LANG', value: 'de_DE.UTF-8' }, { root: A, ...confirmed('LANG', 'de_DE.UTF-8', A) });
  assert.equal(result.ok, true);
  assert.deepEqual(result.workspaceEnvironment, { [A]: [{ name: 'LANG', value: 'de_DE.UTF-8' }] });
  // The same again changes nothing and asks for nothing.
  result = await store.setEnvironmentVariable({ name: 'LANG', value: 'de_DE.UTF-8' }, { root: A });
  assert.equal(result.ok, true);
  assert.equal(result.unchanged, true);
  // Every workspace, and a renamed one.
  await store.setEnvironmentVariable({ name: 'LANG', value: 'en_US.UTF-8' }, confirmed('LANG', 'en_US.UTF-8'));
  await store.setEnvironmentVariable({ name: 'CACHE_DIR', value: './c' }, { root: A, ...confirmed('CACHE_DIR', './c', A) });
  result = await store.setEnvironmentVariable({ name: 'BUILD_CACHE', value: './c' }, { root: A, previousName: 'CACHE_DIR', ...confirmed('BUILD_CACHE', './c', A) });
  assert.deepEqual(result.workspaceEnvironment[A].map((entry) => entry.name), ['BUILD_CACHE', 'LANG']);
  assert.deepEqual(await store.readEnvironment(A), [
    { name: 'BUILD_CACHE', value: './c', scope: 'workspace' },
    { name: 'LANG', value: 'de_DE.UTF-8', scope: 'workspace' },
  ]);
  assert.deepEqual(await store.readEnvironment(B), [{ name: 'LANG', value: 'en_US.UTF-8', scope: 'global' }]);
});

test('store: a refused name is refused by the store too; removing needs no receipt', async (t) => {
  const { store, confirmed } = await makeStore(t);
  const refused = await store.setEnvironmentVariable({ name: 'PYTHONPATH', value: './lib' }, { root: A, ...confirmed('PYTHONPATH', './lib', A) });
  assert.equal(refused.ok, false);
  assert.equal(refused.error.key, 'permissions.environment.error.invalid');
  await store.setEnvironmentVariable({ name: 'GOFLAGS', value: '-mod=mod' }, { root: A, ...confirmed('GOFLAGS', '-mod=mod', A) });
  const removed = await store.removeEnvironmentVariable('GOFLAGS', { root: A });
  assert.equal(removed.ok, true);
  assert.deepEqual(removed.workspaceEnvironment, {});
});

test('store: without encrypted storage nothing is set; a policy whose signature fails has no variables', async (t) => {
  const plain = await makeStore(t, { available: false });
  const refused = await plain.store.setEnvironmentVariable({ name: 'LANG', value: 'C' }, plain.confirmed('LANG', 'C'));
  assert.equal(refused.error.key, 'permissions.environment.error.needsEncryption');

  const { dir, store, confirmed } = await makeStore(t);
  await store.setEnvironmentVariable({ name: 'LANG', value: 'C' }, confirmed('LANG', 'C'));
  await store.setEnvironmentVariable({ name: 'GOFLAGS', value: 'x' }, { root: A, ...confirmed('GOFLAGS', 'x', A) });
  const file = path.join(dir, POLICY_FILENAME);
  const stored = JSON.parse(await fs.readFile(file, 'utf8'));
  stored.payload.environment.push({ name: 'NO_COLOR', value: '1' });
  await fs.writeFile(file, JSON.stringify(stored), 'utf8');
  const state = await store.read();
  assert.equal(state.integrity, 'invalid');
  assert.deepEqual(state.environment, []);
  assert.deepEqual(state.workspaceEnvironment, {});
  assert.deepEqual(await store.readEnvironment(A), []);
});

// ── Precedence ──────────────────────────────────────────────────────────────

test('precedence: an allowance\'s variable over the workspace\'s, the workspace\'s over every workspace\'s; a credential\'s name is left out', () => {
  const environment = combineEnvironment(
    [{ name: 'LANG', value: 'en_US.UTF-8' }, { name: 'TMPDIR', value: '/tmp/global' }, { name: 'GH_TOKEN', value: 'plain' }],
    [{ name: 'TMPDIR', value: './ws-tmp' }, { name: 'GOFLAGS', value: '-mod=ws' }],
  );
  const list = runVariables({
    allowanceVariables: [{ name: 'GOFLAGS', value: '-mod=allowance' }],
    credentials: [{ name: 'GH_TOKEN', id: 'abcdefgh' }],
    environment,
  });
  const { env } = resolveAllowanceVariables(path.posix, { variables: list, workspaceRoot: '/w' });
  assert.deepEqual(env, { GOFLAGS: '-mod=allowance', LANG: 'en_US.UTF-8', TMPDIR: '/w/ws-tmp' });
});

// ── Planner, card and handler ──────────────────────────────────────────────

function makeFsServiceStub() {
  return {
    async resolveToolPath(workspaceRoot, relativePath) {
      return { absPath: path.resolve(workspaceRoot, typeof relativePath === 'string' ? relativePath : ''), root: workspaceRoot, prefix: '' };
    },
    async resolveExistingRealPath(p) { return p; },
  };
}

function makeRegistry() {
  const shellCalls = [];
  const pythonCalls = [];
  const ok = { stdout: '', stderr: '', exitCode: 0, timedOut: false, aborted: false, truncated: false, durationMs: 1 };
  const registry = createWorkspaceToolRegistry({
    fsService: makeFsServiceStub(),
    shellRunner: { isAvailable: () => true, run: (request) => { shellCalls.push(request); return { ...ok, shell: 'zsh' }; } },
    pythonRunner: { isAvailable: () => true, run: async (request) => { pythonCalls.push(request); return ok; } },
  });
  return { registry, shellCalls, pythonCalls };
}

const ENV = {
  [A]: [{ name: 'GOFLAGS', value: '-mod=mod', scope: 'workspace' }, { name: 'LANG', value: 'de_DE.UTF-8', scope: 'workspace' }],
  [B]: [{ name: 'LANG', value: 'en_US.UTF-8', scope: 'global' }],
};

function makePlanner({ environment = (root) => ENV[root] || [], allowance = null } = {}) {
  return createToolCallPlanner({
    fsService: makeFsServiceStub(),
    fs,
    path,
    describeShell: () => ({ label: 'zsh', login: true }),
    describeSandbox: async () => ({ isolated: true }),
    isSandboxDisabled: async () => false,
    matchProgramAllowance: async (request) => (allowance && request.command.startsWith('glab') ? allowance : null),
    readProgramAllowances: async () => (allowance ? [allowance.entry] : []),
    readEnvironment: async (root) => environment(root),
  });
}

test('planner: the plan carries the workspace\'s variables, they are part of its key, and the card lists them', async () => {
  const { registry } = makeRegistry();
  const planner = makePlanner();
  const shell = registry.getDefinition('shell_execute');
  const plan = await planner.plan(shell, { command: 'go build ./...' }, { workspaceRoot: A });
  assert.deepEqual(plan.sandbox.environment, ENV[A]);
  assert.deepEqual(plan.preview.environment, ENV[A]);
  const other = await makePlanner({ environment: () => [] }).plan(shell, { command: 'go build ./...' }, { workspaceRoot: A });
  assert.notEqual(other.planKey, plan.planKey, 'an approval does not carry over to other variables');

  const python = await planner.plan(registry.getDefinition('run_python'), { code: 'print(1)' }, { workspaceRoot: A });
  assert.deepEqual(python.sandbox.environment, ENV[A], 'run_python gets them too');

  // What reaches the renderer, and how the card says it.
  const dto = createToolApprovalRequestDto({ requestId: 'r1', tool: 'shell_execute', riskClasses: ['execute'], targets: [], mode: 'smart', preview: plan.preview });
  assert.deepEqual(dto.preview.environment, ENV[A]);
  const { describeEnvironment } = await import(pathToFileURL(path.join(__dirname, '..', 'src', 'renderer', 'utils', 'tool-approval-view.js')).href);
  assert.deepEqual(describeEnvironment([...dto.preview.environment, { name: 'CACHE', value: '/Users/u/.cache/x', scope: 'global' }], { homeDir: '/Users/u' }),
    ['GOFLAGS=-mod=mod', 'LANG=de_DE.UTF-8', 'CACHE=~/.cache/x']);
});

test('planner: a line for a program allowance keeps it; the card leaves out what the allowance sets itself', async () => {
  const GLAB = '/opt/homebrew/bin/glab';
  const entry = { path: GLAB, domains: ['gitlab.example.com'], writePaths: [], readPaths: [], trustd: false, credentials: [{ name: 'GITLAB_TOKEN', id: 'abcdefgh' }], variables: [{ name: 'LANG', value: 'C' }] };
  const allowance = {
    allowance: { path: GLAB, program: 'glab', domains: entry.domains, writePaths: [], readPaths: [], trustd: false, credentials: entry.credentials, variables: entry.variables },
    command: `${GLAB} mr list`,
    entry,
  };
  const planner = makePlanner({ allowance, environment: () => [...ENV[A], { name: 'GITLAB_TOKEN', value: 'plain', scope: 'global' }] });
  const { registry, shellCalls } = makeRegistry();
  const plan = await planner.plan(registry.getDefinition('shell_execute'), { command: 'glab mr list' }, { workspaceRoot: A });
  assert.equal(plan.sandbox.allowance.command, `${GLAB} mr list`, 'no leading assignment, the allowance applies');
  assert.deepEqual(plan.preview.environment.map((variable) => variable.name), ['GOFLAGS'], 'LANG and the token come from the allowance');
  assert.deepEqual(plan.preview.isolation.allowance.variables, [{ name: 'LANG', value: 'C' }]);

  await registry.execute('shell_execute', { command: 'glab mr list' }, { approved: true, workspaceRoot: A, plan });
  assert.equal(shellCalls[0].command, `${GLAB} mr list`);
  assert.deepEqual(shellCalls[0].programAllowance.variables, [{ name: 'LANG', value: 'C' }]);
  assert.deepEqual(shellCalls[0].environment.map((variable) => variable.name).sort(), ['GITLAB_TOKEN', 'GOFLAGS', 'LANG'],
    'the runner gets the whole list and lets the allowance win');
});

test('handler: both run tools get the plan\'s variables, never the store\'s; without a plan none', async () => {
  const { registry, shellCalls, pythonCalls } = makeRegistry();
  const plan = { sandbox: { disabled: false, root: A, environment: ENV[A] } };
  await registry.execute('shell_execute', { command: 'env' }, { approved: true, workspaceRoot: A, plan });
  await registry.execute('run_python', { code: 'print(1)' }, { approved: true, workspaceRoot: A, plan });
  const bare = [{ name: 'GOFLAGS', value: '-mod=mod' }, { name: 'LANG', value: 'de_DE.UTF-8' }];
  assert.deepEqual(shellCalls[0].environment, bare);
  assert.deepEqual(pythonCalls[0].environment, bare);
  await registry.execute('shell_execute', { command: 'env' }, { approved: true, workspaceRoot: A });
  assert.deepEqual(shellCalls[1].environment, []);
});

test('run binding: a call planned in A runs with A\'s variables after the folder switched to B; a change is caught before it runs', async () => {
  let open = A;
  const stored = { ...ENV };
  // The store answers by root; "the open folder" plays no part in it.
  const planner = makePlanner({ environment: (root) => stored[root] || [] });
  const { registry, shellCalls } = makeRegistry();
  const plan = await planner.plan(registry.getDefinition('shell_execute'), { command: 'go test' }, { workspaceRoot: open });
  open = B;
  assert.deepEqual(await planner.verifyTargets(plan), { ok: true }, 'the switch alone changes nothing');
  await registry.execute('shell_execute', { command: 'go test' }, { approved: true, workspaceRoot: A, plan });
  assert.deepEqual(shellCalls[0].environment.map((variable) => variable.value), ['-mod=mod', 'de_DE.UTF-8']);
  assert.equal(open, B);

  stored[A] = [{ name: 'LANG', value: 'C', scope: 'workspace' }];
  const changed = await planner.verifyTargets(plan);
  assert.equal(changed.ok, false);
  assert.match(changed.error, /environment variables of this workspace changed/);
});

// ── Runners ─────────────────────────────────────────────────────────────────

function fakeSandbox({ available = true } = {}) {
  const calls = { prepare: [] };
  return {
    calls,
    describe: () => ({ isolated: available, reason: available ? '' : 'dependencies', missing: [] }),
    async prepare(request) {
      calls.prepare.push(request);
      if (!available) return null;
      return { command: '/bin/sh', args: ['-c', request.command], env: {}, domains: [], annotate: (s) => s, release() {} };
    },
  };
}

const TEST_ENV = { ...process.env, SHELL: '/bin/sh' };

test('shell runner: the workspace\'s variables go into the wrapper, behind an allowance\'s own; ./ is the project folder', posixOnly, async (t) => {
  const sandbox = fakeSandbox();
  const shell = createShellRunnerService({ spawn: childProcess.spawn, os, fs, path, sandbox, env: TEST_ENV });
  await shell.detect();
  if (!shell.isAvailable()) return t.skip('no shell');
  const project = await fs.mkdtemp(path.join(os.tmpdir(), 'snotra-env-run-'));
  t.after(() => removeTempDir(project));
  await shell.run({
    command: 'true',
    workspaceRoot: project,
    cwd: project,
    programAllowance: { path: '/opt/bin/go', writePaths: [], variables: [{ name: 'GOFLAGS', value: '-mod=allowance' }] },
    environment: [{ name: 'GOFLAGS', value: '-mod=ws' }, { name: 'CACHE_DIR', value: './.cache/build' }],
  });
  assert.deepEqual(sandbox.calls.prepare[0].extraEnv, { GOFLAGS: '-mod=allowance', CACHE_DIR: path.join(project, '.cache', 'build') });
  assert.equal(await fs.stat(path.join(project, '.cache', 'build')).then(() => true, () => false), true, 'the folder is made first');
});

test('shell runner: without isolation the variables reach the command, without any allowance', posixOnly, async (t) => {
  const shell = createShellRunnerService({ spawn: childProcess.spawn, os, fs, path, sandbox: fakeSandbox({ available: false }), env: TEST_ENV });
  await shell.detect();
  if (!shell.isAvailable()) return t.skip('no shell');
  const result = await shell.run({ command: 'printf %s "$LANG_TEST"', cwd: os.tmpdir(), environment: [{ name: 'LANG_TEST', value: 'de_DE.UTF-8' }] });
  assert.equal(result.stdout, 'de_DE.UTF-8');
});

test('python runner: the workspace\'s variables go into the wrapper, and reach a run without isolation', posixOnly, async (t) => {
  const sandbox = fakeSandbox();
  const python = createPythonRunnerService({ spawn: childProcess.spawn, fs, path, os, sandbox });
  await python.detect();
  if (!python.isAvailable()) return t.skip('no Python 3');
  const project = await fs.mkdtemp(path.join(os.tmpdir(), 'snotra-env-py-'));
  t.after(() => removeTempDir(project));
  await python.run({ code: 'print(1)', workspaceRoot: project, cwd: project, environment: [{ name: 'DATA_DIR', value: './data' }] });
  assert.deepEqual(sandbox.calls.prepare[0].extraEnv, { DATA_DIR: path.join(project, 'data') });

  const plain = createPythonRunnerService({ spawn: childProcess.spawn, fs, path, os, sandbox: fakeSandbox({ available: false }) });
  await plain.detect();
  const result = await plain.run({ code: 'import os; print(os.environ.get("GREETING"))', cwd: os.tmpdir(), environment: [{ name: 'GREETING', value: 'moin' }] });
  assert.equal(result.stdout.trim(), 'moin');
});

test('shell runner: an allowance variable that cannot be resolved keeps the workspace\'s value of its name out too', posixOnly, async (t) => {
  const sandbox = fakeSandbox();
  const shell = createShellRunnerService({ spawn: childProcess.spawn, os, fs, path, sandbox, env: TEST_ENV });
  await shell.detect();
  if (!shell.isAvailable()) return t.skip('no shell');
  // No open folder: the allowance's ./ value is dropped, and the card says the
  // allowance sets TMPDIR — so the workspace's TMPDIR must not apply either.
  await shell.run({
    command: 'true',
    cwd: os.tmpdir(),
    programAllowance: { path: '/opt/bin/go', writePaths: [], variables: [{ name: 'TMPDIR', value: './tmp' }] },
    environment: [{ name: 'TMPDIR', value: '/ws/tmp' }, { name: 'LANG', value: 'C' }],
  });
  assert.deepEqual(sandbox.calls.prepare[0].extraEnv, { LANG: 'C' });
});

test('folders: made only where the real path stays inside a root — not through a symlink the model laid', posixOnly, async (t) => {
  const base = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'snotra-env-link-')));
  t.after(() => removeTempDir(base));
  const project = path.join(base, 'project');
  const outside = path.join(base, 'outside');
  await fs.mkdir(project);
  await fs.mkdir(outside);
  await fs.symlink(outside, path.join(project, '.cache'));
  await fs.symlink(path.join(base, 'missing'), path.join(project, '.dangling'));
  await fs.writeFile(path.join(project, 'file'), 'x');
  const exists = (p) => fs.stat(p).then(() => true, () => false);

  const made = await makeVariableFolders({ fs, path }, [
    path.join(project, '.cache', 'build'),
    path.join(project, '.dangling', 'x'),
    path.join(project, 'file', 'below'),
    path.join(project, 'real', 'cache'),
  ], [project]);
  assert.deepEqual(made, [path.join(project, 'real', 'cache')]);
  assert.equal(await exists(path.join(outside, 'build')), false, 'nothing made through the symlink');
  assert.equal(await exists(path.join(base, 'missing')), false, 'nor at a dangling symlink\'s target');
  // A root that is itself reached through a symlink is compared by its real path.
  await fs.symlink(project, path.join(base, 'alias'));
  assert.deepEqual(await makeVariableFolders({ fs, path }, [path.join(base, 'alias', 'new')], [path.join(base, 'alias')]),
    [path.join(project, 'new')]);
  // A symlink to inside the root is fine.
  await fs.mkdir(path.join(project, 'target'));
  await fs.symlink(path.join(project, 'target'), path.join(project, 'inner'));
  assert.deepEqual(await makeVariableFolders({ fs, path }, [path.join(project, 'inner', 'x')], [project]),
    [path.join(project, 'target', 'x')]);
});

test('shell and python runner: a variable through a symlink out of the project makes no folder there', posixOnly, async (t) => {
  const base = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'snotra-env-runlink-')));
  t.after(() => removeTempDir(base));
  const project = path.join(base, 'project');
  const outside = path.join(base, 'outside');
  await fs.mkdir(project);
  await fs.mkdir(outside);
  await fs.symlink(outside, path.join(project, '.cache'));
  const exists = (p) => fs.stat(p).then(() => true, () => false);

  const shell = createShellRunnerService({ spawn: childProcess.spawn, os, fs, path, sandbox: fakeSandbox(), env: TEST_ENV });
  await shell.detect();
  if (shell.isAvailable()) {
    await shell.run({ command: 'true', workspaceRoot: project, cwd: project, environment: [{ name: 'CACHE_DIR', value: './.cache/sh' }] });
    assert.equal(await exists(path.join(outside, 'sh')), false, 'shell: nothing made outside');
  }
  const python = createPythonRunnerService({ spawn: childProcess.spawn, fs, path, os, sandbox: fakeSandbox() });
  await python.detect();
  if (python.isAvailable()) {
    await python.run({ code: 'print(1)', workspaceRoot: project, cwd: project, environment: [{ name: 'DATA_DIR', value: './.cache/py' }] });
    assert.equal(await exists(path.join(outside, 'py')), false, 'python: nothing made outside');
  }
});

// ── Main: the native confirmation ──────────────────────────────────────────

async function setupMain(t, { dialogResponse = 0 } = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'snotra-env-ipc-'));
  t.after(() => removeTempDir(dir));
  const dialogCalls = [];
  const dialog = {
    async showMessageBox(_win, options) {
      dialogCalls.push(options || _win);
      return { response: dialogResponse };
    },
  };
  const getMainWindow = () => ({ isDestroyed: () => false });
  const { confirmations, storeReceipts } = createTestConfirmations({ dialog, getMainWindow });
  const toolPolicyStore = createToolPolicyStore({
    userDataPath: dir, secretStore: makeSafeStorage(), fs, path, crypto, log: { warn() {} }, confirmationReceipts: storeReceipts,
  });
  const ipcMain = createMockIpcMain();
  registerToolPermissionHandlers({
    ipcMain,
    dialog,
    confirmations,
    getMainWindow,
    toolPolicyStore,
    approvals: createToolApprovalAdapter({ randomUUID: () => crypto.randomUUID(), PUSH, log: { warn() {} } }),
    sessionGrants: createSessionGrants(),
    getActiveWorkspaceRoot: () => A,
    REQ,
    PUSH,
    getLocale: () => 'en',
    listKnownWorkspaces: async () => [],
    listRecentWorkspaces: async () => [],
    folderExists: async () => true,
    platform: 'darwin',
    homeDir: '/Users/u',
  });
  const sender = { id: 1, sent: [], send() {}, isDestroyed: () => false, once() {} };
  const call = (channel, ...args) => ipcMain.handlers.get(channel)({ sender }, ...args);
  return { toolPolicyStore, dialogCalls, call };
}

test('main: setting a variable asks natively with name, value and scope; the overview shows it; removing asks nothing', async (t) => {
  const s = await setupMain(t);
  const res = await s.call(REQ.TOOL_PERMISSIONS_SET_ENVIRONMENT_VARIABLE, { scope: 'workspace', root: A, name: 'TMPDIR', value: './tmp' });
  assert.equal(res.ok, true);
  assert.equal(s.dialogCalls.length, 1);
  assert.equal(s.dialogCalls[0].message, 'Set TMPDIR for this workspace?');
  assert.match(s.dialogCalls[0].detail, /TMPDIR=\.\/tmp/);
  assert.match(s.dialogCalls[0].detail, /The sandbox sets TMPDIR for every run itself/);
  assert.match(s.dialogCalls[0].detail, new RegExp(`workspace ${A.replace(/[/\\]/g, '.')}`));
  const global = await s.call(REQ.TOOL_PERMISSIONS_SET_ENVIRONMENT_VARIABLE, { scope: 'global', name: 'NO_COLOR', value: '1' });
  assert.equal(global.ok, true);
  assert.match(s.dialogCalls[1].detail, /every workspace/);
  const overview = await s.call(REQ.TOOL_PERMISSIONS_GET_SANDBOX_OVERVIEW);
  assert.deepEqual(overview.global.environment, [{ name: 'NO_COLOR', value: '1' }]);
  assert.deepEqual(overview.workspaces.find((ws) => ws.root === A).environment, [{ name: 'TMPDIR', value: './tmp' }]);
  const same = await s.call(REQ.TOOL_PERMISSIONS_SET_ENVIRONMENT_VARIABLE, { scope: 'global', name: 'NO_COLOR', value: '1' });
  assert.equal(same.unchanged, true);
  assert.equal(s.dialogCalls.length, 2, 'nothing new, nothing asked');
  const removed = await s.call(REQ.TOOL_PERMISSIONS_REMOVE_ENVIRONMENT_VARIABLE, { scope: 'workspace', root: A, name: 'TMPDIR' });
  assert.equal(removed.ok, true);
  assert.equal(s.dialogCalls.length, 2);
  assert.deepEqual(await s.toolPolicyStore.readEnvironment(A), [{ name: 'NO_COLOR', value: '1', scope: 'global' }]);
});

test('main: a refused name is said before any dialog; a cancelled dialog stores nothing; an unknown root is refused', async (t) => {
  const s = await setupMain(t, { dialogResponse: 1 });
  const refused = await s.call(REQ.TOOL_PERMISSIONS_SET_ENVIRONMENT_VARIABLE, { scope: 'workspace', root: A, name: 'NODE_OPTIONS', value: '--require ./x.js' });
  assert.equal(refused.ok, false);
  assert.equal(refused.error.key, 'permissions.environment.error.nameLoadsCode');
  assert.equal(s.dialogCalls.length, 0);
  const cancelled = await s.call(REQ.TOOL_PERMISSIONS_SET_ENVIRONMENT_VARIABLE, { scope: 'workspace', root: A, name: 'LANG', value: 'C' });
  assert.equal(cancelled.ok, false);
  assert.equal(cancelled.error.key, 'permissions.environment.error.notSaved');
  assert.deepEqual(await s.toolPolicyStore.readEnvironment(A), []);
  const unknown = await s.call(REQ.TOOL_PERMISSIONS_SET_ENVIRONMENT_VARIABLE, { scope: 'workspace', root: '/somewhere/else', name: 'LANG', value: 'C' });
  assert.equal(unknown.error.key, 'permissions.error.noWorkspace');
});
