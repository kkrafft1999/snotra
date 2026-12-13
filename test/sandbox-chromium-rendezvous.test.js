// chrome-headless-shell registers a Mach service of its own at start,
// `org.chromium.Chromium.MachPortRendezvousServer.<pid>`, and aborts when the
// sandbox refuses it (#1474). scripts/patch-sandbox-runtime.js adds that one
// prefix to the runtime's Seatbelt profile. These tests drive the patch on a
// copy and check the installed runtime; test/sandbox-isolation.test.js checks
// what a run may register.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const {
  patchChromiumRendezvous, monitorPath, RENDEZVOUS_PREFIX, RENDEZVOUS_ANCHOR, RENDEZVOUS_PATCHED,
} = require('../scripts/patch-sandbox-runtime');

/** A copy of the installed runtime's macos-sandbox-utils.js as it came from npm. */
async function unpatchedCopy(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'snotra-rendezvous-patch-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const installed = await fs.readFile(monitorPath(), 'utf8');
  const file = path.join(dir, 'macos-sandbox-utils.js');
  await fs.writeFile(file, installed.replace(RENDEZVOUS_PATCHED, RENDEZVOUS_ANCHOR));
  return file;
}

test('the patch adds register and lookup for the rendezvous prefix, once (#1474)', async (t) => {
  const file = await unpatchedCopy(t);
  assert.equal(patchChromiumRendezvous(file), 'patched');
  assert.equal(patchChromiumRendezvous(file), 'already');
  const source = await fs.readFile(file, 'utf8');
  for (const rule of [
    `(allow mach-register (global-name-prefix "${RENDEZVOUS_PREFIX}"))`,
    `(allow mach-lookup (global-name-prefix "${RENDEZVOUS_PREFIX}"))`,
  ]) {
    assert.equal(source.split(rule).length - 1, 1, rule);
  }
  // Nothing wider: no other name and no Google Chrome prefix.
  assert.equal(source.split('mach-register').length - 1, 1);
  assert.doesNotMatch(source, /com\.google\.Chrome/);
});

test('the patch reports a moved line instead of guessing (#1474)', async (t) => {
  const file = await unpatchedCopy(t);
  const source = await fs.readFile(file, 'utf8');
  await fs.writeFile(file, source.replace(RENDEZVOUS_ANCHOR, "        '; POSIX IPC',"));
  assert.equal(patchChromiumRendezvous(file), 'missing');
  assert.doesNotMatch(await fs.readFile(file, 'utf8'), /mach-register/);
});

test('the installed runtime carries the rendezvous rules (#1474)', async () => {
  // Fails after a runtime update that moved the anchor: postinstall then only warned.
  assert.ok((await fs.readFile(monitorPath(), 'utf8')).includes(RENDEZVOUS_PATCHED),
    'run `node scripts/patch-sandbox-runtime.js` and check its warnings');
});
