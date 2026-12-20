'use strict';

// Helper scripts as program allowances (#1418): a skill's `lauf.py` that
// starts several allowed command-line tools gets one allowance, bound to its
// interpreter and to the fingerprint of its content. Real files in a temp
// folder, like program-allowances.test.js: identity is the file.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs').promises;
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const {
  normalizeProgramAllowance,
  combineProgramAllowances,
  combinationTooLarge,
  isNarrowing,
  lockedConfigDirs,
  PROGRAM_ALLOWANCE_SKIP_REASONS,
} = require('../src/shared/contracts/program-allowances');
const { createProgramAllowances } = require('../src/main/services/program-allowances-service');
const { createToolCallPlanner } = require('../src/application/tools/tool-call-planner');
const { createWorkspaceToolRegistry } = require('../src/application/tools/workspace-tool-registry');
const { removeTempDir } = require('./helpers/temp-dir');

const posixOnly = { skip: process.platform === 'win32' ? 'no sandbox, no allowances on Windows' : false };
const sha = (text) => crypto.createHash('sha256').update(text).digest('hex');

const SCRIPT_TEXT = '#!/usr/bin/env python3\nprint("hi")\n';

// ── The entry ───────────────────────────────────────────────────────────────

test('contract: a script entry keeps its interpreter and fingerprint, or is dropped', () => {
  const base = { path: '/w/skills/lauf.py', domains: ['example.com'] };
  const entry = normalizeProgramAllowance({ ...base, script: { interpreter: '/usr/bin/python3', sha256: sha('x').toUpperCase() } });
  assert.deepEqual(entry.script, { interpreter: '/usr/bin/python3', sha256: sha('x') });
  // Half a script must never become an allowance for whatever the file holds later.
  assert.equal(normalizeProgramAllowance({ ...base, script: { interpreter: '/usr/bin/python3' } }), null);
  assert.equal(normalizeProgramAllowance({ ...base, script: { interpreter: 'python3', sha256: sha('x') } }), null);
  assert.equal(normalizeProgramAllowance({ ...base, script: 'yes' }), null);
  // A program entry stays as it was: no script key at all.
  assert.equal('script' in normalizeProgramAllowance(base), false);
});

test('contract: other content or another interpreter is a widening, never a narrowing', () => {
  const before = normalizeProgramAllowance({ path: '/w/lauf.py', domains: ['a.com', 'b.com'], script: { interpreter: '/usr/bin/python3', sha256: sha('1') } });
  const fewer = { ...before, domains: ['a.com'] };
  assert.equal(isNarrowing(before, fewer), true);
  assert.equal(isNarrowing(before, { ...fewer, script: { interpreter: '/usr/bin/python3', sha256: sha('2') } }), false);
  assert.equal(isNarrowing(before, { ...fewer, script: { interpreter: '/opt/bin/python3', sha256: sha('1') } }), false);
  const { script, ...program } = fewer;
  assert.equal(isNarrowing(before, program), false);
});

test('contract: global and workspace entries of one script add up only for the same content', () => {
  const script = { interpreter: '/usr/bin/python3', sha256: sha('1') };
  const global = { path: '/w/lauf.py', domains: ['a.com'], script };
  const same = { path: '/w/lauf.py', domains: ['b.com'], script };
  assert.deepEqual(combineProgramAllowances([global], [same])[0].domains, ['a.com', 'b.com']);
  const other = { path: '/w/lauf.py', domains: ['b.com'], script: { ...script, sha256: sha('2') } };
  const [combined] = combineProgramAllowances([global], [other]);
  assert.deepEqual(combined.domains, ['b.com']);
  assert.equal(combined.script.sha256, sha('2'));
  assert.equal(combinationTooLarge(normalizeProgramAllowance(global), normalizeProgramAllowance(other)), false);
});

test('contract: a helper script gets a stand-in for every locked configuration', () => {
  assert.deepEqual(lockedConfigDirs('/opt/bin/gh'), [['gh', 'GH_CONFIG_DIR']]);
  assert.deepEqual(lockedConfigDirs('/opt/bin/jq'), []);
  assert.deepEqual(lockedConfigDirs('/w/lauf.py', true).map(([, variable]) => variable).sort(), ['GH_CONFIG_DIR', 'GLAB_CONFIG_DIR']);
});

// ── The service, against real files ─────────────────────────────────────────

async function makeFixture() {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'snotra-helper-')));
  const home = path.join(root, 'home');
  const bin = path.join(root, 'bin');
  const workspace = path.join(root, 'ws');
  const skill = path.join(workspace, '.agents', 'skills', 'morgenblick');
  for (const dir of [home, bin, skill, path.join(workspace, 'out')]) await fs.mkdir(dir, { recursive: true });
  const python = path.join(bin, 'python3');
  await fs.writeFile(python, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  const node = path.join(bin, 'node');
  await fs.writeFile(node, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  const script = path.join(skill, 'lauf.py');
  await fs.writeFile(script, SCRIPT_TEXT, { mode: 0o644 });
  const executable = path.join(skill, 'run.sh');
  await fs.writeFile(executable, '#!/bin/sh\necho run\n', { mode: 0o755 });
  const plain = path.join(skill, 'tool.js');
  await fs.writeFile(plain, 'console.log(1)\n', { mode: 0o644 });
  return { root, home, bin, workspace, skill, python, node, script, executable, plain };
}

function makeService(fx, allowances = []) {
  return createProgramAllowances({
    fs,
    path,
    os: { homedir: () => fx.home },
    platform: 'darwin',
    readUserPath: async () => `${fx.bin}:/usr/bin:/bin`,
    readAllowances: async () => allowances,
  });
}

test('service: a script that cannot be executed is a helper script, with interpreter and fingerprint', posixOnly, async () => {
  const fx = await makeFixture();
  try {
    const service = makeService(fx);
    // `#!/usr/bin/env python3` → python3 through the user's PATH.
    assert.deepEqual(await service.resolveProgram(fx.script), {
      ok: true, path: fx.script, name: 'lauf.py', scriptCapable: true,
      script: { interpreter: fx.python, sha256: sha(SCRIPT_TEXT) },
    });
    // No first line: the file ending names the interpreter.
    assert.equal((await service.resolveProgram(fx.plain)).script.interpreter, fx.node);
    // An executable script stays a program unless the dialog asks for it as a script.
    assert.deepEqual(await service.resolveProgram(fx.executable), { ok: true, path: fx.executable, name: 'run.sh', scriptCapable: true });
    assert.deepEqual((await service.resolveProgram(fx.executable, { asScript: true })).script, {
      interpreter: '/bin/sh', sha256: sha('#!/bin/sh\necho run\n'),
    });
  } finally {
    await removeTempDir(fx.root);
  }
});

test('service: a script whose interpreter is not there, or that is too large, is refused', posixOnly, async () => {
  const fx = await makeFixture();
  try {
    const odd = path.join(fx.skill, 'odd.py');
    await fs.writeFile(odd, '#!/usr/bin/env no-such-interpreter\n');
    const service = makeService(fx);
    assert.equal((await service.resolveProgram(odd)).error.key, 'permissions.allowance.error.scriptInterpreter');
    const big = path.join(fx.skill, 'big.py');
    await fs.writeFile(big, `#!/usr/bin/env python3\n${'#'.repeat(1024 * 1024)}\n`);
    assert.equal((await service.resolveProgram(big)).error.key, 'permissions.allowance.error.scriptUnreadable');
  } finally {
    await removeTempDir(fx.root);
  }
});

test('service: prepareEntry stores the script with its fingerprint', posixOnly, async () => {
  const fx = await makeFixture();
  try {
    const prepared = await makeService(fx).prepareEntry({ program: fx.script, domains: ['graph.microsoft.com'], trustd: true });
    assert.equal(prepared.ok, true);
    assert.deepEqual(prepared.entry.script, { interpreter: fx.python, sha256: sha(SCRIPT_TEXT) });
    assert.equal(prepared.entry.trustd, true);
  } finally {
    await removeTempDir(fx.root);
  }
});

function scriptEntry(fx, overrides = {}) {
  return {
    path: fx.script,
    domains: ['graph.microsoft.com'],
    writePaths: [],
    trustd: true,
    credentials: [],
    script: { interpreter: fx.python, sha256: sha(SCRIPT_TEXT) },
    ...overrides,
  };
}

test('matching: the interpreter with the script as its first argument gets the allowance, by absolute paths', posixOnly, async () => {
  const fx = await makeFixture();
  try {
    const service = makeService(fx, [scriptEntry(fx)]);
    const result = await service.match({ command: 'python3 .agents/skills/morgenblick/lauf.py --day today > out/run.json', cwd: fx.workspace, workspaceRoot: fx.workspace });
    assert.equal(result.allowance.program, 'lauf.py');
    assert.deepEqual(result.allowance.script, { interpreter: fx.python, sha256: sha(SCRIPT_TEXT) });
    assert.deepEqual(result.allowance.domains, ['graph.microsoft.com']);
    assert.equal(result.command, `${fx.python} ${fx.script} --day today > out/run.json`);
    // Started from the script's folder, by its bare name.
    const local = await service.match({ command: 'python3 lauf.py', cwd: fx.skill, workspaceRoot: fx.workspace });
    assert.equal(local.command, `${fx.python} ${fx.script}`);
  } finally {
    await removeTempDir(fx.root);
  }
});

test('matching: an executable script started on its own runs through its confirmed interpreter', posixOnly, async () => {
  const fx = await makeFixture();
  try {
    const entry = scriptEntry(fx, { path: fx.executable, script: { interpreter: '/bin/sh', sha256: sha('#!/bin/sh\necho run\n') } });
    const result = await makeService(fx, [entry]).match({ command: './run.sh now', cwd: fx.skill, workspaceRoot: fx.workspace });
    assert.equal(result.command, `/bin/sh ${fx.executable} now`);
  } finally {
    await removeTempDir(fx.root);
  }
});

test('matching: changed content, another interpreter or a chain keep it off and say why', posixOnly, async () => {
  const fx = await makeFixture();
  try {
    const service = makeService(fx, [scriptEntry(fx)]);
    const match = (command) => service.match({ command, cwd: fx.skill, workspaceRoot: fx.workspace });
    assert.deepEqual(await match('node lauf.py'), { skipped: { program: 'lauf.py', reason: PROGRAM_ALLOWANCE_SKIP_REASONS.OTHER_INTERPRETER } });
    // A program that only names the script concerns no allowance.
    assert.equal(await match('cat lauf.py'), null);
    // Options in front of the script: not the confirmed way to start it.
    assert.equal(await match('python3 -u lauf.py'), null);
    assert.deepEqual(await match('python3 lauf.py && rm -rf x'), { skipped: { program: 'lauf.py', reason: PROGRAM_ALLOWANCE_SKIP_REASONS.COMPOUND } });
    assert.deepEqual(await match('python3 lauf.py > /tmp/out.json'), { skipped: { program: 'lauf.py', reason: PROGRAM_ALLOWANCE_SKIP_REASONS.REDIRECT_OUTSIDE } });

    await fs.writeFile(fx.script, `${SCRIPT_TEXT}import os\n`);
    assert.deepEqual(await match('python3 lauf.py'), { skipped: { program: 'lauf.py', reason: PROGRAM_ALLOWANCE_SKIP_REASONS.SCRIPT_CHANGED } });
  } finally {
    await removeTempDir(fx.root);
  }
});

test('matching: a file of the same name elsewhere is not the confirmed script', posixOnly, async () => {
  const fx = await makeFixture();
  try {
    await fs.writeFile(path.join(fx.workspace, 'lauf.py'), SCRIPT_TEXT);
    const result = await makeService(fx, [scriptEntry(fx)]).match({ command: 'python3 lauf.py', cwd: fx.workspace, workspaceRoot: fx.workspace });
    assert.equal(result, null);
  } finally {
    await removeTempDir(fx.root);
  }
});

// ── The planner checks the content once more before the run ────────────────

test('planner: a script changed between card and run voids the approval', posixOnly, async () => {
  const fx = await makeFixture();
  try {
    const entries = [scriptEntry(fx)];
    const service = makeService(fx, entries);
    const planner = createToolCallPlanner({
      fsService: {
        async resolveToolPath(root, relative) { return { absPath: path.resolve(root, relative || ''), root, prefix: '' }; },
        async resolveExistingRealPath(p) { return p; },
      },
      fs,
      path,
      describeShell: () => ({ label: 'zsh', login: true }),
      describeSandbox: async () => ({ isolated: true }),
      isSandboxDisabled: async () => false,
      matchProgramAllowance: (request) => service.match(request),
      readProgramAllowances: async () => entries,
      fingerprintScript: (filePath) => service.fingerprint(filePath),
    });
    const definition = createWorkspaceToolRegistry({
      fsService: { async resolveToolPath() { return {}; } },
      shellRunner: { isAvailable: () => true, run: async () => ({}) },
    }).getDefinition('shell_execute');
    const plan = await planner.plan(definition, { command: 'python3 .agents/skills/morgenblick/lauf.py' }, { workspaceRoot: fx.workspace });
    assert.equal(plan.sandbox.allowance.program, 'lauf.py');
    assert.equal(plan.preview?.isolation?.allowance?.script, true);
    assert.deepEqual(await planner.verifyTargets(plan), { ok: true });

    await fs.writeFile(fx.script, `${SCRIPT_TEXT}# changed\n`);
    const changed = await planner.verifyTargets(plan);
    assert.equal(changed.ok, false);
    assert.match(changed.error, /program allowance for this command changed/);
  } finally {
    await removeTempDir(fx.root);
  }
});

// ── What the user reads ─────────────────────────────────────────────────────

test('interface: the native dialog, the settings row and the card name the script and its interpreter (en/de)', async () => {
  const { programAllowanceDialog } = require('../src/main/services/tool-permission-dialogs');
  const { createTranslator } = require('../src/shared/i18n');
  const { pathToFileURL } = require('url');
  const entry = normalizeProgramAllowance({
    path: '/home/u/ws/skills/lauf.py', domains: ['graph.microsoft.com'], trustd: true,
    script: { interpreter: '/usr/bin/python3', sha256: sha(SCRIPT_TEXT) },
  });
  const en = programAllowanceDialog(entry, createTranslator('en'), '/home/u', '/home/u/ws').detail;
  assert.match(en, /helper script ~\/ws\/skills\/lauf\.py through \/usr\/bin\/python3 in workspace ~\/ws/);
  assert.match(en, new RegExp(`fingerprint ${sha(SCRIPT_TEXT).slice(0, 12)}`));
  assert.match(en, /every program the script starts gets these rights/);
  const de = programAllowanceDialog(entry, createTranslator('de'), '/home/u', null).detail;
  assert.match(de, /Hilfsskript ~\/ws\/skills\/lauf\.py mit \/usr\/bin\/python3 startet, in jedem Arbeitsraum/);

  const load = (file) => import(pathToFileURL(path.join(__dirname, '..', 'src', 'renderer', ...file)).href);
  const { setLocale } = await load(['i18n.js']);
  const { describeAllowanceRow, describeAllowanceOnCard } = await load(['utils', 'program-allowance-view.js']);
  try {
    setLocale('en');
    const row = describeAllowanceRow(entry, { homeDir: '/home/u' });
    assert.equal(row.name, 'lauf.py');
    assert.deepEqual(row.facts[0], {
      label: 'Helper script', values: [`run by python3 · fingerprint ${sha(SCRIPT_TEXT).slice(0, 12)}`], mono: false,
    });
    const card = describeAllowanceOnCard({
      isolated: true,
      allowance: { program: 'lauf.py', path: entry.path, writePaths: [], trustd: true, credentials: [], script: true, interpreter: 'python3' },
    });
    assert.equal(card.prefix, 'Allowance for the helper script lauf.py, run by python3:');
    const skipped = describeAllowanceOnCard({ isolated: true, allowanceSkipped: { program: 'lauf.py', reason: 'scriptChanged' } });
    assert.match(skipped.text, /the script has changed since you confirmed it/);
    setLocale('de');
    assert.match(describeAllowanceOnCard({ isolated: true, allowanceSkipped: { program: 'lauf.py', reason: 'otherInterpreter' } }).text,
      /anderen Programm als dem bestätigten Interpreter/);
  } finally {
    setLocale('en');
  }
});

// ── What a sandbox card may keep as an allowance (#1471) ─────────────────────

test('candidate: one program on its own is kept by its file, through the PATH', posixOnly, async () => {
  const fx = await makeFixture();
  try {
    const tool = path.join(fx.bin, 'prisma');
    await fs.writeFile(tool, '\0binary', { mode: 0o755 });
    const service = makeService(fx);
    const ask = (command) => service.candidateFor({ command, cwd: fx.workspace, workspaceRoot: fx.workspace });
    assert.deepEqual(await ask('prisma generate --schema db/schema.prisma'), { path: tool, name: 'prisma' });
    // Output into the open folder or nowhere keeps it one program; elsewhere it would not apply.
    assert.deepEqual(await ask('prisma generate > out/log.txt 2>&1'), { path: tool, name: 'prisma' });
    assert.deepEqual(await ask('prisma generate 2>/dev/null'), { path: tool, name: 'prisma' });
    assert.equal(await ask(`prisma generate > ${path.join(fx.home, 'log.txt')}`), null);
  } finally {
    await removeTempDir(fx.root);
  }
});

test('candidate: chains, expansions, launchers, a bare interpreter and unknown programs get none', posixOnly, async () => {
  const fx = await makeFixture();
  try {
    const tool = path.join(fx.bin, 'prisma');
    await fs.writeFile(tool, '\0binary', { mode: 0o755 });
    for (const name of ['env', 'xargs', 'sudo']) await fs.writeFile(path.join(fx.bin, name), '\0', { mode: 0o755 });
    const service = makeService(fx);
    const ask = (command) => service.candidateFor({ command, cwd: fx.workspace, workspaceRoot: fx.workspace });
    for (const command of [
      'prisma generate && prisma migrate', 'prisma generate | tee x', 'prisma $ARGS', 'FOO=1 prisma generate',
      'env prisma generate', 'xargs prisma', 'sudo prisma',
      'python3 -c "print(1)"', 'python3', 'nosuchtool run', '',
    ]) {
      assert.equal(await ask(command), null, command);
    }
  } finally {
    await removeTempDir(fx.root);
  }
});

test('candidate: a helper script is kept by its content, run through an interpreter or by its own path', posixOnly, async () => {
  const fx = await makeFixture();
  try {
    const service = makeService(fx);
    const ask = (command) => service.candidateFor({ command, cwd: fx.workspace, workspaceRoot: fx.workspace });
    assert.deepEqual(await ask('python3 .agents/skills/morgenblick/lauf.py --day today'), {
      path: fx.script, name: 'lauf.py', script: { interpreter: fx.python, sha256: sha(SCRIPT_TEXT) },
    });
    assert.deepEqual(await ask('./.agents/skills/morgenblick/run.sh'), {
      path: fx.executable, name: 'run.sh', script: { interpreter: '/bin/sh', sha256: sha('#!/bin/sh\necho run\n') },
    });
    // What it stores is what the matcher applies the next time.
    const entry = normalizeProgramAllowance({ ...(await ask('python3 .agents/skills/morgenblick/lauf.py')), writePaths: [fx.home] });
    const matching = makeService(fx, [entry]);
    const matched = await matching.match({ command: 'python3 .agents/skills/morgenblick/lauf.py', cwd: fx.workspace, workspaceRoot: fx.workspace });
    assert.equal(matched.allowance.path, fx.script);
  } finally {
    await removeTempDir(fx.root);
  }
});

test('candidate: none where the platform has no sandbox', async () => {
  const service = createProgramAllowances({ fs, path, os, platform: 'win32' });
  assert.equal(await service.candidateFor({ command: 'git status', cwd: os.tmpdir() }), null);
});
