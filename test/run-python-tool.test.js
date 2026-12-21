// Tool run_python in der Registry (Issue #86). Der Runner ist gemockt — hier
// geht es um Sichtbarkeit, Vertrag und Ergebnisform, nicht um Python selbst.

const test = require('node:test');
const assert = require('node:assert/strict');
const { createWorkspaceToolRegistry } = require('../src/application/tools/workspace-tool-registry');
const { summarize: summarizeToolCall } = require('./helpers/tool-descriptors');
const { TOOL_CATEGORIES } = require('../src/shared/contracts/tool-categories');
const { descriptorOf } = require('./helpers/tool-descriptors');
const { createToolCallPlanner } = require('../src/application/tools/tool-call-planner');

function makeRegistry({ available = true, run } = {}) {
  const calls = [];
  const registry = createWorkspaceToolRegistry({
    fsService: {},
    pythonRunner: {
      isAvailable: () => available,
      async run(request) {
        calls.push(request);
        if (run) return run(request);
        return { stdout: 'ok\n', stderr: '', exitCode: 0, timedOut: false, aborted: false, truncated: false, durationMs: 7 };
      },
    },
  });
  return { registry, calls };
}

function exec(registry, args, context = {}) {
  return registry.execute('run_python', args, { approved: true, ...context });
}

test('run_python erscheint dem Modell nur, wenn es erlaubt und ein Interpreter da ist', () => {
  const aus = makeRegistry({ available: false }).registry;
  const an = makeRegistry({ available: true }).registry;

  assert.equal(aus.getTools().some((t) => t.function.name === 'run_python'), false);
  assert.equal(an.getTools().some((t) => t.function.name === 'run_python'), true);
  // Seit #182 zaehlt der System-Prompt keine Tool-Namen mehr auf; sichtbar
  // wird ein Tool ausschliesslich ueber sein Schema.
  assert.equal(aus.getTools().some((t) => t.function.name === 'run_python'), false);
  assert.equal(an.getTools().some((t) => t.function.name === 'run_python'), true);
});

test('run_python trägt die höchste Risikoklasse und ist damit nie dauerhaft freigebbar', () => {
  const { registry } = makeRegistry();
  const {
    SESSION_GRANTABLE_CLASSES,
    PERSISTENT_ALLOW_CLASSES,
  } = require('../src/shared/contracts/tool-permissions');

  assert.equal(registry.getDefinition('run_python').riskClass, 'execute');
  // Konzept §6/§7: „execute" steht in keiner der beiden Listen — es wird vor
  // jedem Lauf erneut gefragt, ein „für diese Sitzung merken" gibt es nicht.
  assert.equal(SESSION_GRANTABLE_CLASSES.includes('execute'), false);
  assert.equal(PERSISTENT_ALLOW_CLASSES.includes('execute'), false);
});

test('run_python läuft nicht, wenn es abgeschaltet oder nicht eingerichtet ist', async () => {
  const gesperrt = makeRegistry({ available: false });
  assert.match(JSON.parse(await exec(gesperrt.registry, { code: 'print(1)' })).error, /not configured/);
  assert.equal(gesperrt.calls.length, 0);

  const abgewaehlt = makeRegistry();
  const out = JSON.parse(await exec(abgewaehlt.registry, { code: 'print(1)' }, { disabledNames: ['run_python'] }));
  assert.match(out.error, /switched off/);
  assert.equal(abgewaehlt.calls.length, 0);
});

test('run_python läuft ohne Freigabe der Policy nicht', async () => {
  const { registry, calls } = makeRegistry();
  await registry.execute('run_python', { code: 'print(1)' }, {});
  assert.equal(calls.length, 0);
});

test('run_python reicht Code, stdin, argv, Zeitlimit und Arbeitsordner durch', async () => {
  const { registry, calls } = makeRegistry();
  const signal = new AbortController().signal;

  await exec(
    registry,
    { code: 'print(1)', stdin: 'x', argv: ['a'], timeout_ms: 2500 },
    { workspaceRoot: '/tmp/projekt', abortSignal: signal },
  );

  assert.deepEqual(calls[0], {
    code: 'print(1)',
    stdin: 'x',
    argv: ['a'],
    timeoutMs: 2500,
    cwd: '/tmp/projekt',
    workspaceRoot: '/tmp/projekt',
    networkDomains: [],
    sandboxDisabled: false,
    environment: [],
    sandboxGrants: null,
    onSandboxNetworkAsk: null,
    abortSignal: signal,
  });
});

test('run_python only gets the domains it declares — no guessing from the code (#329)', async () => {
  const { registry, calls } = makeRegistry();

  await exec(
    registry,
    { code: 'import subprocess; subprocess.run(["pip", "install", "x"])', network_domains: ['api.github.com'] },
    { workspaceRoot: '/tmp/projekt' },
  );

  assert.deepEqual(calls[0].networkDomains, ['api.github.com']);
});

test('run_python liefert ein strukturiertes Ergebnis', async () => {
  const { registry } = makeRegistry({
    run: () => ({ stdout: '5050\n', stderr: 'warnung\n', exitCode: 0, timedOut: false, aborted: false, truncated: false, durationMs: 12 }),
  });

  const out = JSON.parse(await exec(registry, { code: 'print(1)' }));
  assert.deepEqual(out, { stdout: '5050\n', stderr: 'warnung\n', exit_code: 0, duration_ms: 12 });
});

test('run_python meldet Zeitüberschreitung, Abbruch und Kappung als Felder', async () => {
  const zeit = makeRegistry({
    run: () => ({ stdout: '', stderr: '', exitCode: null, timedOut: true, aborted: false, truncated: false, durationMs: 10000 }),
  });
  const outZeit = JSON.parse(await exec(zeit.registry, { code: 'while True: pass' }));
  assert.equal(outZeit.timed_out, true);
  assert.match(outZeit.note, /time limit/);

  const stop = makeRegistry({
    run: () => ({ stdout: '', stderr: '', exitCode: null, timedOut: false, aborted: true, truncated: false, durationMs: 400 }),
  });
  const outStop = JSON.parse(await exec(stop.registry, { code: 'x' }));
  assert.equal(outStop.aborted, true);

  const viel = makeRegistry({
    run: () => ({ stdout: 'x', stderr: '', exitCode: 0, timedOut: false, aborted: false, truncated: true, durationMs: 30 }),
  });
  assert.equal(JSON.parse(await exec(viel.registry, { code: 'x' })).truncated, true);
});

test('run_python gibt einen Fehler des Runners als Tool-Ergebnis zurück', async () => {
  const { registry } = makeRegistry({ run: () => ({ error: 'No Python 3 interpreter is available.' }) });
  assert.equal(JSON.parse(await exec(registry, { code: 'x' })).error, 'No Python 3 interpreter is available.');
});

test('die Freigabe-Karte bekommt den vollständigen Quelltext als Vorschau', async () => {
  const { registry } = makeRegistry();
  const planner = createToolCallPlanner({
    fsService: {},
    fs: require('fs').promises,
    path: require('path'),
  });

  const plan = await planner.plan(registry.getDefinition('run_python'), { code: 'print("hallo")' }, {
    workspaceRoot: '/tmp/projekt',
  });

  assert.equal(plan.preview.kind, 'code');
  assert.equal(plan.preview.text, 'print("hallo")');
  assert.deepEqual(plan.riskClasses, ['execute']);
});

test('run_python has a category of its own and a display line', () => {
  assert.equal(descriptorOf('run_python').category, TOOL_CATEGORIES.EXEC);
  assert.equal(summarizeToolCall('run_python', { code: 'print(1)' }, 'start'), 'Running Python (1 line) …');
  assert.equal(
    summarizeToolCall('run_python', { code: 'a = 1\n\nprint(a)' }, 'done'),
    'Python run (2 lines)',
  );
  assert.equal(summarizeToolCall('run_python', {}, 'done'), 'Python run');
});
