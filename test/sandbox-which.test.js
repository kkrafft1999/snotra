// The sandbox runtime looked up even an absolute shell with `which`, a child
// process with a one-second timeout; on a loaded machine that lookup failed
// and a run ended with "Shell '/bin/sh' not found in PATH" (#1427).
// scripts/patch-sandbox-runtime.js lets `whichSync` take an absolute path to
// an executable as it is. These tests drive the patch on a copy, the patched
// lookup with `which` out of reach, and check the installed runtime.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const {
  patchWhich, whichPath, WHICH_ANCHOR, WHICH_PATCHED, WHICH_IMPORT_PATCHED, snotraAbsoluteExecutable,
} = require('../scripts/patch-sandbox-runtime');

const posix = process.platform !== 'win32';

/** A patched copy of the installed runtime's which.js, as an ES module. */
async function patchedCopy(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'snotra-which-patch-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const original = await fs.readFile(whichPath(), 'utf8');
  // The installed file is patched already; the copy starts from the original.
  const unpatched = original
    .replace(WHICH_IMPORT_PATCHED, "import { spawnSync } from 'node:child_process';")
    .replace(WHICH_PATCHED, WHICH_ANCHOR)
    .replace(/\n\/\/ Added by Snotra, scripts\/patch-sandbox-runtime\.js \(#1427\)\.\n[\s\S]*?\n}\n/, '');
  const file = path.join(dir, 'which.mjs');
  await fs.writeFile(file, unpatched);
  return { dir, file, unpatched };
}

/** Runs `fn` with no PATH at all, so that spawning `which` cannot work. */
async function withoutWhich(fn) {
  const saved = process.env.PATH;
  process.env.PATH = '';
  try {
    return await fn();
  } finally {
    process.env.PATH = saved;
  }
}

test('the patch adds the import and the early return, keeps the source map last, and runs only once', async (t) => {
  const { file, unpatched } = await patchedCopy(t);
  assert.ok(!unpatched.includes('snotra'), 'the copy starts unpatched');
  assert.equal(patchWhich(file), 'patched');
  const patched = await fs.readFile(file, 'utf8');
  assert.ok(patched.includes(WHICH_IMPORT_PATCHED));
  assert.ok(patched.includes(WHICH_PATCHED));
  assert.ok(patched.includes(snotraAbsoluteExecutable.toString()));
  assert.ok(patched.trimEnd().endsWith('//# sourceMappingURL=which.js.map'), 'the source map comment stays last');
  assert.equal(patchWhich(file), 'already');
  assert.equal(await fs.readFile(file, 'utf8'), patched, 'a second run changes nothing');
  await fs.writeFile(file, '// an update that moved the function\n');
  assert.equal(patchWhich(file), 'missing');
});

test('without the patch an absolute shell is lost when `which` cannot run (the failure of #1427)', { skip: !posix && 'the sandbox runs on macOS and Linux' }, async (t) => {
  const { file } = await patchedCopy(t);
  const { whichSync } = await import(pathToFileURL(file).href);
  assert.equal(await withoutWhich(() => whichSync('/bin/sh')), null);
});

test('with the patch an absolute executable is taken as it is, without `which`', { skip: !posix && 'the sandbox runs on macOS and Linux' }, async (t) => {
  const { dir, file } = await patchedCopy(t);
  patchWhich(file);
  const { whichSync } = await import(pathToFileURL(file).href);
  const notExecutable = path.join(dir, 'plain.txt');
  await fs.writeFile(notExecutable, 'text');
  await fs.chmod(notExecutable, 0o644);
  await withoutWhich(() => {
    assert.equal(whichSync('/bin/sh'), '/bin/sh');
    assert.equal(whichSync('/no/such/shell'), null, 'a missing file is still not found');
    assert.equal(whichSync(notExecutable), null, 'a file that cannot run is not taken');
    assert.equal(whichSync(dir), null, 'a directory is not taken');
    assert.equal(whichSync('sh'), null, 'a bare name still goes through `which`');
  });
  // With PATH back, a bare name is looked up as before.
  assert.match(whichSync('sh') ?? '', /\/sh$/);
});

test('the installed runtime takes an absolute shell without `which` (scripts/patch-sandbox-runtime.js)', { skip: !posix && 'the sandbox runs on macOS and Linux' }, async () => {
  const source = await fs.readFile(whichPath(), 'utf8');
  assert.ok(source.includes(WHICH_PATCHED),
    'The shell lookup patched after `npm install` is missing — did an update of @anthropic-ai/sandbox-runtime move it? '
    + 'Check scripts/patch-sandbox-runtime.js (#1427).');
  const { whichSync } = await import(pathToFileURL(whichPath()).href);
  assert.equal(await withoutWhich(() => whichSync('/bin/sh')), '/bin/sh');
});
