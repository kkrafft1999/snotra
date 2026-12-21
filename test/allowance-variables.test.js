// Plain environment variables on a program allowance (#1554): a name and a
// value in plain sight, set for runs the allowance applies to. They exist to
// point a program at a path — `TMPDIR` into the project folder — which a run
// cannot do for itself: `TMPDIR=… glab …` is a compound line and loses the
// allowance. The wrapper order is in sandbox-service.test.js, the runner's
// folder creation in sandbox-runners.test.js.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');

const {
  CREDENTIAL_NAME_PROBLEMS,
  VARIABLE_VALUE_PROBLEMS,
  PROGRAM_ALLOWANCE_LIMITS,
  credentialNameProblem,
  variableNameProblem,
  variableValueProblem,
  isRedirectVariable,
  normalizeVariables,
  normalizeProgramAllowance,
  combineProgramAllowances,
  combinationTooLarge,
  grantsSomething,
  isNarrowing,
} = require('../src/shared/contracts/program-allowances');
const { resolveAllowanceVariables, namesDirectory } = require('../src/shared/runtime/allowance-variables');
const { programAllowanceDialog } = require('../src/main/services/tool-permission-dialogs');
const { createTranslator } = require('../src/shared/i18n');

const GLAB = '/opt/homebrew/bin/glab';
const entry = (variables, extra = {}) => normalizeProgramAllowance({ path: GLAB, domains: ['gitlab.com'], variables, ...extra });

// ── Names and values ────────────────────────────────────────────────────────

test('a variable may redirect what the sandbox sets; a credential still may not', () => {
  for (const name of ['TMPDIR', 'TMP', 'TEMP', 'TMPPREFIX', 'XDG_CACHE_HOME', 'PIP_CACHE_DIR', 'npm_config_cache']) {
    assert.equal(variableNameProblem(name), null, name);
    assert.equal(credentialNameProblem(name), CREDENTIAL_NAME_PROBLEMS.RESERVED, name);
    assert.equal(isRedirectVariable(name), true, name);
  }
  assert.equal(variableNameProblem('GOFLAGS'), null);
  assert.equal(isRedirectVariable('GOFLAGS'), false);
});

test('what decides how a program starts stays refused for a variable too', () => {
  for (const name of ['PATH', 'HOME', 'SHELL', 'BASH_ENV', 'ZDOTDIR', 'IFS', 'HTTPS_PROXY', 'NO_PROXY', 'SSH_AUTH_SOCK',
    'DYLD_INSERT_LIBRARIES', 'LD_PRELOAD', 'SNOTRA_ANYTHING', 'path']) {
    assert.equal(variableNameProblem(name), CREDENTIAL_NAME_PROBLEMS.RESERVED, name);
  }
  assert.equal(variableNameProblem(''), CREDENTIAL_NAME_PROBLEMS.EMPTY);
  assert.equal(variableNameProblem('1ABC'), CREDENTIAL_NAME_PROBLEMS.INVALID);
  assert.equal(variableNameProblem('A-B'), CREDENTIAL_NAME_PROBLEMS.INVALID);
});

test('a value is one line, not empty and not too long; it may be short', () => {
  assert.equal(variableValueProblem('1'), null);
  assert.equal(variableValueProblem('  ./tmp  '), null);
  assert.equal(variableValueProblem('   '), VARIABLE_VALUE_PROBLEMS.EMPTY);
  assert.equal(variableValueProblem('a\nb'), VARIABLE_VALUE_PROBLEMS.INVALID);
  assert.equal(variableValueProblem('a\0b'), VARIABLE_VALUE_PROBLEMS.INVALID);
  assert.equal(variableValueProblem('x'.repeat(PROGRAM_ALLOWANCE_LIMITS.MAX_VARIABLE_VALUE_CHARS)), null);
  assert.equal(variableValueProblem('x'.repeat(PROGRAM_ALLOWANCE_LIMITS.MAX_VARIABLE_VALUE_CHARS + 1)), VARIABLE_VALUE_PROBLEMS.LONG);
});

test('the list keeps valid rows once each, trimmed and sorted, up to the limit', () => {
  assert.deepEqual(normalizeVariables([
    { name: ' TMPDIR ', value: ' ./tmp ' },
    { name: 'PATH', value: '/evil' },
    { name: 'TMPDIR', value: './other' },
    { name: 'EMPTY', value: '' },
    { name: 'A_DIR', value: '/x' },
    'nonsense',
  ]), [{ name: 'A_DIR', value: '/x' }, { name: 'TMPDIR', value: './tmp' }]);
  const many = Array.from({ length: 9 }, (_, i) => ({ name: `V${i}`, value: 'x' }));
  assert.equal(normalizeVariables(many).length, PROGRAM_ALLOWANCE_LIMITS.MAX_VARIABLES);
  // An entry written before #1554 has none.
  assert.deepEqual(normalizeProgramAllowance({ path: GLAB, domains: ['gitlab.com'] }).variables, []);
});

// ── The entry ───────────────────────────────────────────────────────────────

test('a variable on its own is an allowance; a new one or another value is a widening', () => {
  assert.equal(grantsSomething(normalizeProgramAllowance({ path: GLAB, variables: [{ name: 'TMPDIR', value: './tmp' }] })), true);
  const before = entry([{ name: 'TMPDIR', value: './tmp' }]);
  assert.equal(isNarrowing(before, entry([])), true, 'taking one away needs no confirmation');
  assert.equal(isNarrowing(before, entry([{ name: 'TMPDIR', value: './tmp' }])), true);
  assert.equal(isNarrowing(before, entry([{ name: 'TMPDIR', value: '/elsewhere' }])), false);
  assert.equal(isNarrowing(before, entry([{ name: 'TMPDIR', value: './tmp' }, { name: 'GOFLAGS', value: '-x' }])), false);
  // An entry written before #1554 has none: adding the first is a widening.
  const old = { path: GLAB, domains: ['gitlab.com'], writePaths: [], trustd: false, credentials: [] };
  assert.equal(isNarrowing(old, entry([{ name: 'TMPDIR', value: './tmp' }])), false);
});

test('a global and a workspace allowance add their variables up, the workspace\'s winning', () => {
  const [combined] = combineProgramAllowances(
    [entry([{ name: 'TMPDIR', value: '/global' }, { name: 'GOFLAGS', value: '-a' }])],
    [entry([{ name: 'TMPDIR', value: './own' }])],
  );
  assert.deepEqual(combined.variables, [{ name: 'GOFLAGS', value: '-a' }, { name: 'TMPDIR', value: './own' }]);
  const three = (prefix) => entry(['A', 'B', 'C'].map((n) => ({ name: `${prefix}${n}`, value: 'x' })));
  assert.equal(combinationTooLarge(three('G_'), three('W_')), true, 'six variables are more than one allowance holds');
  assert.equal(combinationTooLarge(three('S_'), three('S_')), false, 'the same three are still three');
});

test('the sandbox runtime\'s SRT_ names are refused for a variable and a credential (#1560)', () => {
  for (const name of ['SRT_SSH_PROXY_COMMAND', 'srt_debug', 'SRT_ENCODED_CMD']) {
    assert.equal(variableNameProblem(name), CREDENTIAL_NAME_PROBLEMS.RESERVED, name);
    assert.equal(credentialNameProblem(name), CREDENTIAL_NAME_PROBLEMS.RESERVED, name);
  }
  // A name that only starts with the letters is not the runtime's.
  assert.equal(variableNameProblem('SRTX'), null);
});

test('a single program\'s allowance keeps the code-loading names the workspace refuses (#1554 unchanged)', () => {
  for (const name of ['PYTHONPATH', 'PYTHONPYCACHEPREFIX', 'GIT_SSH_COMMAND', 'XDG_DATA_HOME', 'NPM_CONFIG_GIT', 'GH_PAGER']) {
    assert.equal(variableNameProblem(name), null, name);
  }
});

// ── A run ───────────────────────────────────────────────────────────────────

test('./ is the open folder, and nothing climbs out of it', () => {
  const { env, folders, dropped } = resolveAllowanceVariables(path.posix, {
    variables: [
      { name: 'TMPDIR', value: './.agents/tmp' },
      { name: 'ROOT_DIR', value: '.' },
      { name: 'UP_DIR', value: './../outside' },
      { name: 'GOFLAGS', value: '-mod=mod' },
      { name: 'LITERAL', value: '$HOME/x' },
    ],
    workspaceRoot: '/w/project',
  });
  assert.deepEqual(env, {
    TMPDIR: '/w/project/.agents/tmp',
    ROOT_DIR: '/w/project',
    GOFLAGS: '-mod=mod',
    // Nothing is expanded: the value is what the user wrote.
    LITERAL: '$HOME/x',
  });
  assert.deepEqual(dropped, ['UP_DIR']);
  assert.deepEqual(folders, ['/w/project/.agents/tmp', '/w/project']);
});

test('without an open folder a ./ value has nothing to stand on and is left out', () => {
  const { env, dropped } = resolveAllowanceVariables(path.posix, { variables: [{ name: 'TMPDIR', value: './tmp' }] });
  assert.deepEqual(env, {});
  assert.deepEqual(dropped, ['TMPDIR']);
});

test('a dropped variable keeps its name: a later entry of that name does not stand in for it (#1560)', () => {
  // The allowance's ./ value has no folder to stand on; the workspace's value
  // of the same name must not slip in behind it — the card names only the
  // allowance's.
  const noFolder = resolveAllowanceVariables(path.posix, {
    variables: [{ name: 'TMPDIR', value: './tmp' }, { name: 'TMPDIR', value: '/elsewhere' }, { name: 'LANG', value: 'C' }],
  });
  assert.deepEqual(noFolder.env, { LANG: 'C' });
  assert.deepEqual(noFolder.dropped, ['TMPDIR']);
  const climbing = resolveAllowanceVariables(path.posix, {
    variables: [{ name: 'CACHE_DIR', value: './../out' }, { name: 'CACHE_DIR', value: './cache' }],
    workspaceRoot: '/w/project',
  });
  assert.deepEqual(climbing.env, {});
  assert.deepEqual(climbing.folders, []);
  assert.deepEqual(climbing.dropped, ['CACHE_DIR']);
});

test('a directory is made only where the run may write, and only for a name that means a directory', () => {
  const { env, folders } = resolveAllowanceVariables(path.posix, {
    variables: [
      { name: 'GLAB_CONFIG_DIR', value: '/data/glab/config' },
      { name: 'CARGO_HOME', value: '/w/project/.cargo' },
      { name: 'CACHE_DIR', value: '/elsewhere/cache' },
      { name: 'GIT_CONFIG_GLOBAL', value: '/w/project/gitconfig' },
      { name: 'TMPPREFIX', value: '/w/project/zsh' },
    ],
    workspaceRoot: '/w/project',
    writePaths: ['/data/glab'],
  });
  assert.equal(Object.keys(env).length, 5, 'every variable is set');
  // A file path is never turned into a folder; TMPPREFIX is a file prefix.
  assert.deepEqual(folders, ['/data/glab/config', '/w/project/.cargo']);
  assert.equal(namesDirectory('tmpdir'), true);
  assert.equal(namesDirectory('TMPPREFIX'), false);
});

// ── What the user sees ──────────────────────────────────────────────────────

test('the native confirmation names each variable with its value (en/de)', () => {
  const allowance = entry([{ name: 'TMPDIR', value: '/home/u/project/.agents/tmp' }, { name: 'GOFLAGS', value: '-mod=mod' }]);
  assert.match(programAllowanceDialog(allowance, createTranslator('en'), '/home/u', null).detail,
    /it runs with GOFLAGS=-mod=mod, TMPDIR=~\/project\/\.agents\/tmp\./);
  assert.match(programAllowanceDialog(allowance, createTranslator('de'), '/home/u', null).detail,
    /läuft es mit GOFLAGS=-mod=mod, TMPDIR=~\/project\/\.agents\/tmp\./);
});

test('the settings row and the card show name and value (en/de)', async () => {
  const load = (file) => import(pathToFileURL(path.join(__dirname, '..', 'src', 'renderer', file)).href);
  const { setLocale } = await load('i18n.js');
  const { describeAllowanceRow, describeAllowanceOnCard } = await load('utils/program-allowance-view.js');
  try {
    setLocale('en');
    const row = describeAllowanceRow(entry([{ name: 'TMPDIR', value: './.agents/tmp' }]));
    assert.deepEqual(row.facts.at(-1), { label: 'Variables', values: ['TMPDIR=./.agents/tmp'], mono: true });
    const isolation = {
      isolated: true,
      domains: ['gitlab.com'],
      allowance: { program: 'glab', path: GLAB, writePaths: [], trustd: false, credentials: [], variables: [{ name: 'TMPDIR', value: '/home/u/p/.agents/tmp' }] },
    };
    assert.equal(describeAllowanceOnCard(isolation, { homeDir: '/home/u' }).text,
      'its domains are listed under Network. It runs with TMPDIR=~/p/.agents/tmp.');
    setLocale('de');
    assert.equal(describeAllowanceOnCard(isolation, { homeDir: '/home/u' }).text,
      'ihre Domains stehen unter Netzwerk. Es läuft mit TMPDIR=~/p/.agents/tmp.');
    assert.equal(describeAllowanceRow(entry([{ name: 'TMPDIR', value: './tmp' }])).facts.at(-1).label, 'Variablen');
  } finally {
    setLocale('en');
  }
});

test('a card for an allowance that only sets a variable does not speak of domains', async () => {
  const load = (file) => import(pathToFileURL(path.join(__dirname, '..', 'src', 'renderer', file)).href);
  const { setLocale } = await load('i18n.js');
  const { describeAllowanceOnCard } = await load('utils/program-allowance-view.js');
  setLocale('en');
  const isolation = {
    isolated: true,
    domains: [],
    allowance: { program: 'mktemp', path: '/usr/bin/mktemp', writePaths: [], trustd: false, credentials: [], variables: [{ name: 'TMPDIR', value: '/w/.agents/tmp' }] },
  };
  assert.equal(describeAllowanceOnCard(isolation).text, 'It runs with TMPDIR=/w/.agents/tmp.');
});

test('the card\'s isolation keeps the variables on their way to the renderer', () => {
  const { createToolApprovalRequestDto } = require('../src/shared/contracts/tool-permissions');
  const dto = createToolApprovalRequestDto({
    requestId: 'r1',
    tool: 'shell_execute',
    mode: 'smart',
    preview: { kind: 'command', text: 'mktemp', isolation: {
      isolated: true,
      domains: [],
      allowance: { program: 'mktemp', path: '/usr/bin/mktemp', variables: [{ name: 'TMPDIR', value: './tmp' }, { name: 'X' }, 'junk'] },
    } },
  });
  assert.deepEqual(dto.preview.isolation.allowance.variables, [{ name: 'TMPDIR', value: './tmp' }]);
});
