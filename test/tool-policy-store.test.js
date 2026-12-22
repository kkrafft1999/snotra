// Signierter Policy-Speicher (Issue #66, Konzept §7): Standard, Migration,
// Signatur, Manipulation, fehlende Verschlüsselung, Regeln und Reset.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { createToolPolicyStore, POLICY_FILENAME, POLICY_KEY_FILENAME, MAX_WORKSPACE_HOSTS } = require('../src/main/services/tool-policy-store');
const { removeTempDir } = require('./helpers/temp-dir');

// The store's own logic, with every loosening confirmed. That it refuses a
// loosening without a receipt of the user-confirmation port (#980) is
// test/user-confirmation.test.js.
const CONFIRM_ALL = { redeem: () => true };

function makeSafeStorage(available = true) {
  return {
    isEncryptionAvailable: () => available,
    encryptString: (plain) => Buffer.from(`enc:${plain}`, 'utf8'),
    decryptString: (buf) => {
      const s = buf.toString('utf8');
      if (!s.startsWith('enc:')) throw new Error('bad cipher');
      return s.slice(4);
    },
  };
}

async function makeStore(t, { available = true, legacyPrefs } = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'snotra-policy-'));
  t.after(() => removeTempDir(dir));
  const uiPrefsPath = path.join(dir, 'ui-preferences.json');
  if (legacyPrefs) await fs.writeFile(uiPrefsPath, JSON.stringify(legacyPrefs), 'utf8');
  const store = createToolPolicyStore({ confirmationReceipts: CONFIRM_ALL,
    userDataPath: dir,
    secretStore: makeSafeStorage(available),
    fs,
    path,
    crypto,
    uiPrefsPath,
    log: { warn() {} },
    now: () => 1000,
  });
  return { dir, store, uiPrefsPath };
}

test('the first change survives reads that found no policy file yet (#1667)', async (t) => {
  // Several rounds: before the fix the defaults won most of them, not all.
  for (let round = 0; round < 10; round += 1) {
    const { store } = await makeStore(t);
    const reads = [store.read(), store.read(), store.read()];
    const changed = await store.addRule({ effect: 'deny', kind: 'tool', value: 'write_file', tool: 'write_file' });
    assert.equal(changed.ok, true);
    await Promise.all(reads);
    const after = await store.read();
    assert.equal(after.integrity, 'ok');
    assert.equal(after.revision, changed.revision, `round ${round}: the change is still there`);
    assert.equal(after.rules.length, 1);
  }
});

test('Erststart legt eine signierte Standard-Policy mit Modus smart an', async (t) => {
  const { dir, store } = await makeStore(t);
  const state = await store.read();
  assert.equal(state.mode, 'smart');
  assert.deepEqual(state.rules, []);
  assert.deepEqual(state.sensitivePathPatterns, []);
  assert.equal(state.integrity, 'ok');
  assert.equal(state.encryptionAvailable, true);
  assert.equal(state.legacyWriteMigrated, false);
  assert.equal(state.policyVersion, '0:ok');

  const file = JSON.parse(await fs.readFile(path.join(dir, POLICY_FILENAME), 'utf8'));
  assert.equal(file.version, 1);
  assert.match(file.signature, /^[0-9a-f]{64}$/);
  const key = await fs.readFile(path.join(dir, POLICY_KEY_FILENAME), 'utf8');
  assert.equal(Buffer.from(key, 'base64').toString('utf8').startsWith('enc:'), true, 'Schlüssel liegt nur verschlüsselt');
});

test('Migration: beide Altwerte von allowWorkspaceWrite werden zu smart und setzen den Hinweis', async (t) => {
  for (const legacy of [true, false]) {
    const { store } = await makeStore(t, { legacyPrefs: { allowWorkspaceWrite: legacy } });
    const state = await store.read();
    assert.equal(state.mode, 'smart', `allowWorkspaceWrite=${legacy}`);
    assert.equal(state.legacyWriteMigrated, true);
    const cleared = await store.clearLegacyMigrationNotice();
    assert.equal(cleared.legacyWriteMigrated, false);
  }
  const { store } = await makeStore(t, { legacyPrefs: { appLocale: 'de' } });
  assert.equal((await store.read()).legacyWriteMigrated, false, 'ohne Altwert kein Hinweis');
});

test('Änderungen erhöhen die Revision und bleiben signiert lesbar', async (t) => {
  const { store } = await makeStore(t);
  const afterMode = await store.setMode('ask-all');
  assert.equal(afterMode.ok, true);
  assert.equal(afterMode.mode, 'ask-all');
  assert.equal(afterMode.revision, 1);

  const added = await store.addRule({ effect: 'deny', tool: 'write_file_text', pathPattern: 'src/**' });
  assert.equal(added.ok, true);
  assert.equal(added.rules.length, 1);
  assert.equal(added.rules[0].effect, 'deny');
  assert.match(added.rules[0].id, /^[0-9a-f-]{36}$/);
  assert.equal(added.rules[0].createdAt, 1000);

  const patterns = await store.setSensitivePathPatterns(['personal/**', '**', 'personal/**']);
  assert.deepEqual(patterns.sensitivePathPatterns, ['personal/**']);

  const reread = await store.read();
  assert.equal(reread.integrity, 'ok');
  assert.equal(reread.mode, 'ask-all');
  assert.equal(reread.revision, 3);
  assert.equal(reread.policyVersion, '3:ok');

  const removed = await store.removeRule(added.rules[0].id);
  assert.equal(removed.ok, true);
  assert.deepEqual(removed.rules, []);
  assert.equal((await store.removeRule('gibt-es-nicht')).ok, false);
});

test('Workspace-Regeln hängen an der kanonischen Wurzel und lassen sich getrennt zurücksetzen', async (t) => {
  const { store } = await makeStore(t);
  await store.addRule({ effect: 'deny', scope: 'workspace', root: '/a', tool: 'edit_file' });
  await store.addRule({ effect: 'deny', scope: 'workspace', root: '/b', tool: 'edit_file' });
  await store.addRule({ effect: 'deny', scope: 'global', tool: 'apply_patch' });
  let state = await store.read();
  assert.deepEqual(Object.keys(state.workspaceRules).sort(), ['/a', '/b']);
  assert.equal(state.rules.length, 3);

  state = await store.resetWorkspaceRules('/a');
  assert.deepEqual(Object.keys(state.workspaceRules), ['/b']);
  assert.equal(state.globalRules.length, 1);

  await store.setMode('auto');
  state = await store.resetAll();
  assert.equal(state.mode, 'smart');
  assert.deepEqual(state.rules, []);
  assert.deepEqual(state.sensitivePathPatterns, []);
});

test('manipulierte Datei: Fail-safe behält Sperren und Muster, verwirft Erlaubnisse und Auto', async (t) => {
  const { dir, store } = await makeStore(t);
  await store.setMode('auto');
  await store.addRule({ effect: 'allow', riskClass: 'write' });
  await store.addRule({ effect: 'deny', tool: 'apply_patch' });
  await store.setSensitivePathPatterns(['personal/**']);

  const filePath = path.join(dir, POLICY_FILENAME);
  const file = JSON.parse(await fs.readFile(filePath, 'utf8'));
  // Ein Werkzeug „bessert“ die Datei blind nach: gleiche Regeln, anderer Text.
  file.payload.mode = 'auto';
  file.payload.globalRules.push({ id: 'evil', effect: 'allow', riskClass: 'read', scope: 'global', pathPattern: '**' });
  await fs.writeFile(filePath, JSON.stringify(file), 'utf8');

  const state = await store.read();
  assert.equal(state.integrity, 'invalid');
  assert.equal(state.mode, 'smart');
  assert.deepEqual(state.rules.map((r) => r.effect), ['deny']);
  assert.deepEqual(state.sensitivePathPatterns, ['personal/**']);
  assert.equal(state.policyVersion.endsWith(':invalid'), true);

  // Die nächste Änderung schreibt wieder signiert und heilt den Zustand.
  const healed = await store.setMode('ask-all');
  assert.equal(healed.ok, true);
  assert.equal((await store.read()).integrity, 'ok');
});

test('unsignierte oder kaputte Datei löst ebenfalls Fail-safe aus', async (t) => {
  const { dir, store } = await makeStore(t);
  const filePath = path.join(dir, POLICY_FILENAME);
  await fs.writeFile(filePath, JSON.stringify({ version: 1, payload: { mode: 'auto', globalRules: [{ id: 'd', effect: 'deny', tool: 'x' }] } }), 'utf8');
  let state = await store.read();
  assert.equal(state.integrity, 'unsigned');
  assert.equal(state.mode, 'smart');
  assert.equal(state.rules.length, 1);

  await fs.writeFile(filePath, '{ kaputt', 'utf8');
  state = await store.read();
  assert.equal(state.integrity, 'invalid');
  assert.equal(state.mode, 'smart');
  assert.deepEqual(state.rules, []);
});

test('ohne safeStorage: kein Auto, keine dauerhaften Erlaubnisse, Sperren funktionieren', async (t) => {
  const { store } = await makeStore(t, { available: false });
  const state = await store.read();
  assert.equal(state.encryptionAvailable, false);
  assert.equal(state.integrity, 'unsigned');
  assert.equal(state.mode, 'smart');

  const auto = await store.setMode('auto');
  assert.equal(auto.ok, false);
  assert.deepEqual(auto.error, { key: 'permissions.error.autoNeedsEncryption' });
  const allow = await store.addRule({ effect: 'allow', riskClass: 'read' });
  assert.equal(allow.ok, false);
  const deny = await store.addRule({ effect: 'deny', riskClass: 'external' });
  assert.equal(deny.ok, true);
  assert.equal((await store.read()).rules.length, 1);
  assert.equal((await store.setMode('ask-all')).mode, 'ask-all');
});

test('ungültige Regeln werden abgewiesen, gleiche IDs nicht doppelt vergeben', async (t) => {
  const { store } = await makeStore(t);
  assert.equal((await store.addRule({ effect: 'allow', riskClass: 'delete' })).ok, false);
  assert.equal((await store.addRule({ effect: 'deny' })).ok, false);
  assert.equal((await store.addRule({ id: 'fix', effect: 'deny', tool: 'a' })).ok, true);
  assert.equal((await store.addRule({ id: 'fix', effect: 'deny', tool: 'b' })).ok, false);
  assert.equal((await store.findRule('fix')).tool, 'a');
  assert.equal(await store.findRule('nope'), null);
});

// Per-workspace sandbox opt-out (#357): stored by canonical root, off by
// default, loosening like an allow rule.
test('sandbox opt-out: off by default, stored per canonical root, back on without a trace', async (t) => {
  const { store } = await makeStore(t);
  assert.deepEqual((await store.read()).unsandboxedWorkspaces, []);
  assert.equal(await store.isWorkspaceSandboxDisabled('/a'), false);

  const off = await store.setWorkspaceSandbox('/a', false);
  assert.equal(off.ok, true);
  assert.deepEqual(off.unsandboxedWorkspaces, ['/a']);
  assert.equal(await store.isWorkspaceSandboxDisabled('/a'), true);
  // A folder of the same name elsewhere shares nothing (concept §7).
  assert.equal(await store.isWorkspaceSandboxDisabled('/b/a'), false);
  // Switching off twice keeps one entry.
  assert.deepEqual((await store.setWorkspaceSandbox('/a', false)).unsandboxedWorkspaces, ['/a']);

  const on = await store.setWorkspaceSandbox('/a', true);
  assert.equal(on.ok, true);
  assert.deepEqual(on.unsandboxedWorkspaces, []);
  assert.equal(await store.isWorkspaceSandboxDisabled('/a'), false);
});

test('sandbox opt-out: without a workspace nothing is stored', async (t) => {
  const { store } = await makeStore(t);
  const result = await store.setWorkspaceSandbox('', false);
  assert.equal(result.ok, false);
  assert.deepEqual(result.error, { key: 'permissions.error.noWorkspace' });
  assert.equal(await store.isWorkspaceSandboxDisabled(''), false);
});

test('sandbox opt-out: needs safeStorage to switch off, never to switch back on', async (t) => {
  const { store } = await makeStore(t, { available: false });
  const off = await store.setWorkspaceSandbox('/a', false);
  assert.equal(off.ok, false);
  assert.deepEqual(off.error, { key: 'permissions.error.sandboxOffNeedsEncryption' });
  assert.equal(await store.isWorkspaceSandboxDisabled('/a'), false);
  assert.equal((await store.setWorkspaceSandbox('/a', true)).ok, true);
});

test('sandbox opt-out: a failed signature isolates every workspace again', async (t) => {
  const { dir, store } = await makeStore(t);
  await store.setWorkspaceSandbox('/a', false);
  const filePath = path.join(dir, POLICY_FILENAME);
  const file = JSON.parse(await fs.readFile(filePath, 'utf8'));
  file.payload.unsandboxedWorkspaces.push('/b');
  await fs.writeFile(filePath, JSON.stringify(file), 'utf8');

  const state = await store.read();
  assert.equal(state.integrity, 'invalid');
  assert.deepEqual(state.unsandboxedWorkspaces, []);
  assert.equal(await store.isWorkspaceSandboxDisabled('/a'), false);
});

test('sandbox opt-out: resetting the workspace rules or everything switches it back on', async (t) => {
  const { store } = await makeStore(t);
  await store.setWorkspaceSandbox('/a', false);
  await store.setWorkspaceSandbox('/b', false);

  let state = await store.resetWorkspaceRules('/a');
  assert.deepEqual(state.unsandboxedWorkspaces, ['/b']);

  state = await store.resetAll();
  assert.deepEqual(state.unsandboxedWorkspaces, []);
});

// ── Program allowances (#408) ───────────────────────────────────────────────

const GH = { path: '/opt/bin/gh', domains: ['api.github.com'], writePaths: [], trustd: true };
const TODO = { path: '/home/u/bin/ms-todo-cli', domains: ['graph.microsoft.com'], writePaths: ['/home/u/.cache/todo'], trustd: false };

test('program allowances: none by default, stored normalized, an edit keeps its place', async (t) => {
  const { store } = await makeStore(t);
  assert.deepEqual((await store.read()).programAllowances, []);

  await store.setProgramAllowance(GH);
  const added = await store.setProgramAllowance({ ...TODO, domains: ['Graph.Microsoft.com'] });
  assert.equal(added.ok, true);
  assert.deepEqual(added.programAllowances.map((entry) => entry.path), [GH.path, TODO.path]);
  assert.deepEqual(added.programAllowances[1].domains, ['graph.microsoft.com']);

  // Edited under a new program path: the old entry is replaced in place.
  const moved = await store.setProgramAllowance({ ...GH, path: '/usr/local/bin/gh' }, { replacePath: GH.path });
  assert.deepEqual(moved.programAllowances.map((entry) => entry.path), ['/usr/local/bin/gh', TODO.path]);
  assert.deepEqual(await store.readProgramAllowances(), moved.programAllowances);

  const removed = await store.removeProgramAllowance('/usr/local/bin/gh');
  assert.deepEqual(removed.programAllowances.map((entry) => entry.path), [TODO.path]);
  assert.equal((await store.setProgramAllowance({ path: 'relative' })).ok, false);
});

test('program allowances: without safeStorage none can be stored, and stored ones do not count', async (t) => {
  const { dir, store } = await makeStore(t);
  await store.setProgramAllowance(TODO);
  const locked = createToolPolicyStore({ confirmationReceipts: CONFIRM_ALL,
    userDataPath: dir, secretStore: makeSafeStorage(false), fs, path, crypto, log: { warn() {} }, now: () => 1000,
  });
  // The signature cannot be checked, so the allowance is dropped like an allow rule.
  assert.deepEqual(await locked.readProgramAllowances(), []);
  const added = await locked.setProgramAllowance(TODO);
  assert.equal(added.ok, false);
  assert.equal(added.error.key, 'permissions.allowance.error.needsEncryption');
  assert.equal((await locked.removeProgramAllowance(TODO.path)).ok, true);
});

test('program allowances: an edit that only takes rights away is not a widening', async (t) => {
  const { store } = await makeStore(t);
  await store.setProgramAllowance({ ...TODO, trustd: true });
  const narrower = await store.setProgramAllowance({ ...TODO, trustd: false, domains: [] });
  assert.equal(narrower.ok, true);
  assert.deepEqual(narrower.programAllowances[0].domains, []);
});

test('program allowances: a failed signature drops them, resetting everything clears them', async (t) => {
  const { dir, store } = await makeStore(t);
  await store.setProgramAllowance(GH);
  const filePath = path.join(dir, POLICY_FILENAME);
  const file = JSON.parse(await fs.readFile(filePath, 'utf8'));
  file.payload.programAllowances.push(TODO);
  await fs.writeFile(filePath, JSON.stringify(file), 'utf8');
  const state = await store.read();
  assert.equal(state.integrity, 'invalid');
  assert.deepEqual(state.programAllowances, []);
  assert.deepEqual(await store.readProgramAllowances(), []);

  const { store: fresh } = await makeStore(t);
  await fresh.setProgramAllowance(GH);
  // Workspace rules are per folder; allowances are global and stay.
  assert.equal((await fresh.resetWorkspaceRules('/a')).programAllowances.length, 1);
  assert.deepEqual((await fresh.resetAll()).programAllowances, []);
});

// ── Hosts kept open per workspace (#946) ────────────────────────────────────

test('workspace hosts: none by default, kept per root in the card\'s form, each once', async (t) => {
  const { store } = await makeStore(t);
  assert.deepEqual((await store.read()).workspaceHosts, {});
  await store.addWorkspaceHosts('/a', ['GitLab.Example.com:22']);
  const state = await store.addWorkspaceHosts('/a', ['gitlab.example.com:22', '*.pytorch.org']);
  assert.equal(state.ok, true);
  assert.deepEqual(state.workspaceHosts, { '/a': ['gitlab.example.com:22', '*.pytorch.org'] });
  // Another folder keeps nothing of it.
  assert.equal(state.workspaceHosts['/b'], undefined);
});

test('workspace hosts: only what a card could offer is kept — no shared domain, no free text', async (t) => {
  const { store } = await makeStore(t);
  for (const bad of [[], ['*.amazonaws.com'], ['*.org'], ['http://x.example.com'], ['a b'], [42]]) {
    const result = await store.addWorkspaceHosts('/a', bad);
    assert.equal(result.ok, false, JSON.stringify(bad));
    assert.equal(result.error.key, 'permissions.workspaceHosts.error.invalid');
  }
  const none = await store.addWorkspaceHosts('', ['x.example.com:22']);
  assert.equal(none.error.key, 'permissions.error.noWorkspace');
  assert.deepEqual((await store.read()).workspaceHosts, {});
});

test('workspace hosts: at most a fixed number per workspace', async (t) => {
  const { store } = await makeStore(t);
  const hosts = Array.from({ length: MAX_WORKSPACE_HOSTS }, (_, i) => `h${i}.example.com:22`);
  assert.equal((await store.addWorkspaceHosts('/a', hosts)).ok, true);
  const over = await store.addWorkspaceHosts('/a', ['one-more.example.com:22']);
  assert.equal(over.ok, false);
  assert.equal(over.error.key, 'permissions.workspaceHosts.error.tooMany');
  assert.equal((await store.read()).workspaceHosts['/a'].length, MAX_WORKSPACE_HOSTS);
});

test('workspace hosts: without safeStorage none can be kept, and kept ones do not count', async (t) => {
  const { dir, store } = await makeStore(t);
  await store.addWorkspaceHosts('/a', ['gitlab.example.com:22']);
  const locked = createToolPolicyStore({ confirmationReceipts: CONFIRM_ALL,
    userDataPath: dir, secretStore: makeSafeStorage(false), fs, path, crypto, log: { warn() {} }, now: () => 1000,
  });
  assert.deepEqual((await locked.read()).workspaceHosts, {});
  const added = await locked.addWorkspaceHosts('/a', ['other.example.com:443']);
  assert.equal(added.ok, false);
  assert.equal(added.error.key, 'permissions.workspaceHosts.error.needsEncryption');
  // Closing one is a tightening and always works.
  assert.equal((await locked.removeWorkspaceHost('/a', 'gitlab.example.com:22')).ok, true);
});

test('workspace hosts: a failed signature drops them', async (t) => {
  const { dir, store } = await makeStore(t);
  await store.addWorkspaceHosts('/a', ['gitlab.example.com:22']);
  const filePath = path.join(dir, POLICY_FILENAME);
  const file = JSON.parse(await fs.readFile(filePath, 'utf8'));
  file.payload.workspaceHosts['/a'].push('evil.example.com:443');
  await fs.writeFile(filePath, JSON.stringify(file), 'utf8');
  const state = await store.read();
  assert.equal(state.integrity, 'invalid');
  assert.deepEqual(state.workspaceHosts, {});
});

test('workspace hosts: one can be closed; resetting the workspace or everything removes them', async (t) => {
  const { store } = await makeStore(t);
  await store.addWorkspaceHosts('/a', ['gitlab.example.com:22', 'pypi.org:443']);
  await store.addWorkspaceHosts('/b', ['pypi.org:443']);
  let state = await store.removeWorkspaceHost('/a', 'pypi.org:443');
  assert.deepEqual(state.workspaceHosts, { '/a': ['gitlab.example.com:22'], '/b': ['pypi.org:443'] });
  state = await store.removeWorkspaceHost('/a', 'gitlab.example.com:22');
  assert.deepEqual(state.workspaceHosts, { '/b': ['pypi.org:443'] }, 'a folder without hosts has no entry');
  await store.addWorkspaceHosts('/a', ['gitlab.example.com:22']);
  state = await store.resetWorkspaceRules('/a');
  assert.deepEqual(state.workspaceHosts, { '/b': ['pypi.org:443'] });
  assert.deepEqual((await store.resetAll()).workspaceHosts, {});
});

// ── Default mode per workspace (#413) ───────────────────────────────────────

test('workspace default mode: none by default, stored per canonical root, "smart" removes it', async (t) => {
  const { store } = await makeStore(t);
  assert.deepEqual((await store.read()).workspaceModes, {});
  assert.equal(await store.readWorkspaceMode('/a'), 'smart');

  const auto = await store.setWorkspaceMode('/a', 'auto');
  assert.equal(auto.ok, true);
  assert.deepEqual(auto.workspaceModes, { '/a': 'auto' });
  assert.equal(await store.readWorkspaceMode('/a'), 'auto');
  // A folder of the same name elsewhere shares nothing (concept §7).
  assert.equal(await store.readWorkspaceMode('/b/a'), 'smart');

  await store.setWorkspaceMode('/b', 'ask-all');
  assert.equal(await store.readWorkspaceMode('/b'), 'ask-all');

  const smart = await store.setWorkspaceMode('/a', 'smart');
  assert.deepEqual(smart.workspaceModes, { '/b': 'ask-all' });
  // The workspace default does not touch the mode of the chat on screen.
  assert.equal(smart.mode, 'smart');
});

test('workspace default mode: an unknown mode or no workspace stores nothing', async (t) => {
  const { store } = await makeStore(t);
  const unknown = await store.setWorkspaceMode('/a', 'yolo');
  assert.equal(unknown.ok, false);
  assert.deepEqual(unknown.error, { key: 'permissions.error.unknownMode' });
  const noRoot = await store.setWorkspaceMode('', 'ask-all');
  assert.equal(noRoot.ok, false);
  assert.deepEqual(noRoot.error, { key: 'permissions.error.noWorkspace' });
  assert.deepEqual((await store.read()).workspaceModes, {});
  assert.equal(await store.readWorkspaceMode(''), 'smart');
});

test('workspace default mode: "auto" needs safeStorage, "always ask" does not', async (t) => {
  const { store } = await makeStore(t, { available: false });
  const auto = await store.setWorkspaceMode('/a', 'auto');
  assert.equal(auto.ok, false);
  assert.deepEqual(auto.error, { key: 'permissions.error.autoNeedsEncryption' });
  assert.equal((await store.setWorkspaceMode('/a', 'ask-all')).ok, true);
  assert.equal(await store.readWorkspaceMode('/a'), 'ask-all');
});

test('workspace default mode: a failed signature drops "auto" and keeps "always ask"', async (t) => {
  const { dir, store } = await makeStore(t);
  await store.setWorkspaceMode('/a', 'auto');
  await store.setWorkspaceMode('/b', 'ask-all');
  const filePath = path.join(dir, POLICY_FILENAME);
  const file = JSON.parse(await fs.readFile(filePath, 'utf8'));
  file.payload.workspaceModes['/c'] = 'auto';
  await fs.writeFile(filePath, JSON.stringify(file), 'utf8');

  const state = await store.read();
  assert.equal(state.integrity, 'invalid');
  assert.deepEqual(state.workspaceModes, { '/b': 'ask-all' });
});

test('workspace default mode: values that are not a mode never become a default', async (t) => {
  const { dir, store } = await makeStore(t);
  await store.setWorkspaceMode('/a', 'ask-all');
  const filePath = path.join(dir, POLICY_FILENAME);
  const file = JSON.parse(await fs.readFile(filePath, 'utf8'));
  file.payload.workspaceModes = { '/a': 'ask-all', '/b': 'smart', '/c': 'nope', '': 'ask-all', '/d': 7 };
  await fs.writeFile(filePath, JSON.stringify(file), 'utf8');
  const state = await store.read();
  assert.deepEqual(state.workspaceModes, { '/a': 'ask-all' });
});

test('workspace default mode: resetting the workspace rules or everything removes it', async (t) => {
  const { store } = await makeStore(t);
  await store.setWorkspaceMode('/a', 'auto');
  await store.setWorkspaceMode('/b', 'ask-all');

  let state = await store.resetWorkspaceRules('/a');
  assert.deepEqual(state.workspaceModes, { '/b': 'ask-all' });

  state = await store.resetAll();
  assert.deepEqual(state.workspaceModes, {});
});

// ── "Always ask" through the fail-safe (#419) ───────────────────────────────

test('without safeStorage "Always ask" is stored and read back, "Auto" is not', async (t) => {
  const { store } = await makeStore(t, { available: false });
  const set = await store.setMode('ask-all');
  assert.equal(set.ok, true);
  const state = await store.read();
  assert.equal(state.integrity, 'unsigned');
  assert.equal(state.mode, 'ask-all');
  assert.equal((await store.setMode('auto')).ok, false);
  assert.equal((await store.read()).mode, 'ask-all');
  assert.equal((await store.setMode('smart')).ok, true);
  assert.equal((await store.read()).mode, 'smart');
});

test('a tampered or unsigned file keeps "Always ask", never anything looser than "Smart"', async (t) => {
  const { dir, store } = await makeStore(t);
  const filePath = path.join(dir, POLICY_FILENAME);
  await store.setMode('ask-all');
  const file = JSON.parse(await fs.readFile(filePath, 'utf8'));
  file.payload.globalRules = [{ id: 'a', effect: 'allow', riskClass: 'read', scope: 'global' }];
  await fs.writeFile(filePath, JSON.stringify(file), 'utf8');
  let state = await store.read();
  assert.equal(state.integrity, 'invalid');
  assert.equal(state.mode, 'ask-all');
  assert.deepEqual(state.globalRules, []);

  await fs.writeFile(filePath, JSON.stringify({ version: 1, payload: { mode: 'ask-all' } }), 'utf8');
  state = await store.read();
  assert.equal(state.integrity, 'unsigned');
  assert.equal(state.mode, 'ask-all');
});

// ── A file that cannot be read is not a broken file (#512) ──────────────────

async function makeFlakyStore(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'snotra-policy-'));
  t.after(() => removeTempDir(dir));
  const failures = new Map();
  const flakyFs = {
    ...fs,
    readFile: async (file, ...rest) => {
      const name = path.basename(file);
      const code = failures.get(name);
      if (code) {
        if (!code.endsWith('!')) failures.delete(name);
        const error = new Error(code.replace('!', ''));
        error.code = code.replace('!', '');
        throw error;
      }
      return fs.readFile(file, ...rest);
    },
  };
  const store = createToolPolicyStore({ confirmationReceipts: CONFIRM_ALL,
    userDataPath: dir,
    secretStore: makeSafeStorage(true),
    fs: flakyFs,
    path,
    crypto,
    log: { warn() {} },
    now: () => 1000,
  });
  await store.read();
  await store.addRule({ effect: 'deny', scope: 'global', riskClass: 'read', pathPattern: 'private/**' });
  await store.addRule({ effect: 'allow', scope: 'global', riskClass: 'read', pathPattern: 'docs/**' });
  await store.setSensitivePathPatterns(['personal/**']);
  await store.setMode('ask-all');
  // `once` fails the next read of that file, `always` every read.
  const fail = (file, code, always = false) => failures.set(file, always ? `${code}!` : code);
  const heal = () => failures.clear();
  return { dir, store, fail, heal };
}

for (const code of ['EBUSY', 'EACCES']) {
  test(`an unreadable policy file (${code}) is reported, and no update writes over it (#512)`, async (t) => {
    const { store, fail, heal } = await makeFlakyStore(t);
    fail(POLICY_FILENAME, code, true);
    const during = await store.read();
    assert.equal(during.integrity, 'unreadable');
    assert.deepEqual(during.rules.filter((rule) => rule.effect === 'allow'), [], 'grants nothing while unreadable');

    const update = await store.setMode('smart');
    assert.equal(update.ok, false);
    assert.equal(update.error.key, 'permissions.error.policyUnreadable');

    heal();
    const after = await store.read();
    assert.equal(after.integrity, 'ok');
    assert.equal(after.mode, 'ask-all');
    assert.equal(after.rules.length, 2, 'deny and allow rule survive');
    assert.deepEqual(after.sensitivePathPatterns, ['personal/**']);
  });
}

test('an unreadable key file is not replaced (#512)', async (t) => {
  const { dir, store } = await makeFlakyStore(t);
  const keyBefore = await fs.readFile(path.join(dir, POLICY_KEY_FILENAME), 'utf8');
  // A fresh store, so the key is not cached from the set-up.
  const fresh = createToolPolicyStore({ confirmationReceipts: CONFIRM_ALL,
    userDataPath: dir,
    secretStore: makeSafeStorage(true),
    fs: { ...fs, readFile: async (file, ...rest) => {
      if (path.basename(file) === POLICY_KEY_FILENAME) {
        const error = new Error('EACCES');
        error.code = 'EACCES';
        throw error;
      }
      return fs.readFile(file, ...rest);
    } },
    path,
    crypto,
    log: { warn() {} },
  });
  const during = await fresh.read();
  assert.equal(during.integrity, 'unreadable');
  assert.equal((await fresh.setMode('smart')).ok, false);
  assert.equal(await fs.readFile(path.join(dir, POLICY_KEY_FILENAME), 'utf8'), keyBefore, 'key untouched');
  const after = await store.read();
  assert.equal(after.integrity, 'ok');
  assert.equal(after.rules.length, 2);
});

test('a key that is read but cannot be decrypted is lost and replaced (concept §7)', async (t) => {
  const { dir } = await makeFlakyStore(t);
  await fs.writeFile(path.join(dir, POLICY_KEY_FILENAME), Buffer.from('not-a-key').toString('base64'), 'utf8');
  const fresh = createToolPolicyStore({ confirmationReceipts: CONFIRM_ALL,
    userDataPath: dir,
    secretStore: makeSafeStorage(true),
    fs,
    path,
    crypto,
    log: { warn() {} },
  });
  const state = await fresh.read();
  assert.equal(state.integrity, 'invalid');
  assert.equal(state.mode, 'ask-all', 'ask-all only tightens and stays (#419)');
  assert.deepEqual(state.rules.map((rule) => rule.effect), ['deny']);
});

// #1406: Electron's async decrypt says when a ciphertext should be encrypted
// again (a rotated key, or one of another security level). The policy key is
// then written again under the new key — the same key, so every signature
// made with it still holds.
//
// The write happens in the background, after read() has returned. The tests
// wait for it with `idle()` and read the key file only afterwards: reading it
// in a loop while the store renames over it is what made the rename fail on
// Windows (EPERM while a handle is open) and lost the write (#1588). A warning
// the store logs is collected and becomes the failure message, so a write that
// did not happen says why.

function makeRotatedSafeStorage() {
  const calls = { encrypt: 0 };
  const rotated = {
    calls,
    isEncryptionAvailable: () => true,
    encryptString: async (plain) => {
      calls.encrypt += 1;
      return Buffer.from(`enc2:${plain}`, 'utf8');
    },
    decryptString: async (buf) => (await rotated.decryptWithStatus(buf)).plainText,
    decryptWithStatus: async (buf) => {
      const s = buf.toString('utf8');
      if (s.startsWith('enc2:')) return { plainText: s.slice(5), shouldReEncrypt: false };
      if (s.startsWith('enc:')) return { plainText: s.slice(4), shouldReEncrypt: true };
      throw new Error('bad cipher');
    },
  };
  return rotated;
}

function restartWithRotatedKey(dir, { fs: storeFs = fs } = {}) {
  const warnings = [];
  const secretStore = makeRotatedSafeStorage();
  const store = createToolPolicyStore({ confirmationReceipts: CONFIRM_ALL,
    userDataPath: dir,
    secretStore,
    fs: storeFs,
    path,
    crypto,
    uiPrefsPath: path.join(dir, 'ui-preferences.json'),
    log: { warn: (message) => warnings.push(String(message)) },
    now: () => 1000,
  });
  return { store, warnings, secretStore };
}

async function readKeyFile(dir) {
  return Buffer.from(await fs.readFile(path.join(dir, POLICY_KEY_FILENAME), 'utf8'), 'base64').toString('utf8');
}

test('a policy key the keychain wants re-encrypted is written again, unchanged (#1406)', async (t) => {
  const { dir, store } = await makeStore(t);
  await store.read();
  const before = await readKeyFile(dir);
  assert.match(before, /^enc:/);

  const { store: restarted, warnings, secretStore } = restartWithRotatedKey(dir);
  assert.equal((await restarted.read()).integrity, 'ok');
  await restarted.idle();
  assert.deepEqual(warnings, [], `the store warned: ${warnings.join(' | ')}`);
  assert.equal(await readKeyFile(dir), `enc2:${before.slice(4)}`, 'the same key, under the new encryption');

  assert.equal((await restarted.read()).integrity, 'ok', 'still verifies after the rewrite');
  await restarted.idle();
  assert.equal(secretStore.calls.encrypt, 1, 'written once, not on every read');
});

test('a re-encryption that cannot be written is logged, leaves the old key, and the next start tries again (#1406, #1588)', async (t) => {
  const { dir, store } = await makeStore(t);
  await store.read();
  const before = await readKeyFile(dir);

  const failingFs = {
    ...fs,
    rename: async () => {
      const error = new Error('EIO: the disk said no');
      error.code = 'EIO';
      throw error;
    },
  };
  const first = restartWithRotatedKey(dir, { fs: failingFs });
  assert.equal((await first.store.read()).integrity, 'ok', 'the old key still verifies');
  await first.store.idle();
  assert.equal(first.warnings.length, 1, `one warning: ${first.warnings.join(' | ')}`);
  assert.match(first.warnings[0], /could not be encrypted again: EIO/);
  assert.equal(await readKeyFile(dir), before, 'the old key file is left as it was');
  const leftovers = (await fs.readdir(dir)).filter((name) => name.includes('.tmp-'));
  assert.deepEqual(leftovers, [], 'no temporary file is left behind');

  const second = restartWithRotatedKey(dir);
  assert.equal((await second.store.read()).integrity, 'ok');
  await second.store.idle();
  assert.deepEqual(second.warnings, [], `the store warned: ${second.warnings.join(' | ')}`);
  assert.equal(await readKeyFile(dir), `enc2:${before.slice(4)}`, 'the next start re-encrypts');
});

test('idle() resolves at once when the store started nothing in the background', async (t) => {
  const { store } = await makeStore(t);
  await store.read();
  await store.idle();
});

// ── Read folders outside the open folder (#1461) ────────────────────────────

test('read folders: none by default; kept per workspace or for every one, each once', async (t) => {
  const { store } = await makeStore(t);
  const fresh = await store.read();
  assert.deepEqual(fresh.workspaceReadFolders, {});
  assert.deepEqual(fresh.globalReadFolders, []);
  await store.addReadFolders([{ path: '/srv/docs' }], { root: '/a' });
  const state = await store.addReadFolders([{ path: '/srv/docs' }, { path: '/srv/spec.md', file: true }], { root: '/a' });
  assert.equal(state.ok, true);
  assert.deepEqual(state.workspaceReadFolders, { '/a': [{ path: '/srv/docs' }, { path: '/srv/spec.md', file: true }] });
  const global = await store.addReadFolders([{ path: '/srv/ref' }]);
  assert.deepEqual(global.globalReadFolders, [{ path: '/srv/ref' }]);
  assert.equal(global.workspaceReadFolders['/b'], undefined);
});

test('read folders: a loosening — a receipt for exactly these paths and that scope, and safeStorage', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'snotra-policy-'));
  t.after(() => removeTempDir(dir));
  const { readFoldersSubject } = require('../src/application/permissions/user-confirmation');
  const seen = [];
  const store = createToolPolicyStore({
    confirmationReceipts: { redeem: (receipt, action, subject) => { seen.push([action, subject]); return receipt === 'ok'; } },
    userDataPath: dir, secretStore: makeSafeStorage(true), fs, path, crypto, log: { warn() {} }, now: () => 1000,
  });
  const refused = await store.addReadFolders([{ path: '/srv/docs' }], { root: '/a' });
  assert.equal(refused.ok, false);
  assert.equal((await store.addReadFolders([{ path: '/srv/docs' }], { root: '/a', confirmation: 'ok' })).ok, true);
  assert.deepEqual(seen.at(-1), ['read-folders', readFoldersSubject(['/srv/docs'], '/a')]);
  assert.notEqual(readFoldersSubject(['/srv/docs'], '/a'), readFoldersSubject(['/srv/docs'], null),
    'one workspace\'s confirmation is not good for every workspace');

  const locked = createToolPolicyStore({ confirmationReceipts: CONFIRM_ALL,
    userDataPath: dir, secretStore: makeSafeStorage(false), fs, path, crypto, log: { warn() {} }, now: () => 1000,
  });
  assert.deepEqual((await locked.read()).workspaceReadFolders, {}, 'unsigned, kept folders do not count');
  const added = await locked.addReadFolders([{ path: '/srv/other' }], { root: '/a' });
  assert.equal(added.error.key, 'permissions.readFolders.error.needsEncryption');
});

test('read folders: only absolute paths, at most a fixed number, removed without a receipt', async (t) => {
  const { store } = await makeStore(t);
  for (const bad of [[], [{ path: 'relative/x' }], [{ path: '' }], ['/srv/docs'], [{ path: 42 }]]) {
    const result = await store.addReadFolders(bad, { root: '/a' });
    assert.equal(result.ok, false, JSON.stringify(bad));
    assert.equal(result.error.key, 'permissions.readFolders.error.invalid');
  }
  const many = Array.from({ length: 20 }, (_, i) => ({ path: `/srv/f${i}` }));
  assert.equal((await store.addReadFolders(many, { root: '/a' })).ok, true);
  const over = await store.addReadFolders([{ path: '/srv/one-more' }], { root: '/a' });
  assert.equal(over.error.key, 'permissions.readFolders.error.tooMany');
  const removed = await store.removeReadFolder('/srv/f0', { root: '/a' });
  assert.equal(removed.workspaceReadFolders['/a'].length, 19);
  await store.addReadFolders([{ path: '/srv/ref' }]);
  assert.deepEqual((await store.removeReadFolder('/srv/ref')).globalReadFolders, []);
});

test('read folders go with the sandbox resets and with "reset everything"', async (t) => {
  const { store } = await makeStore(t);
  await store.addReadFolders([{ path: '/srv/docs' }], { root: '/a' });
  await store.addReadFolders([{ path: '/srv/docs' }], { root: '/b' });
  await store.addReadFolders([{ path: '/srv/ref' }]);
  const one = await store.resetWorkspaceSandbox('/a');
  assert.deepEqual(Object.keys(one.workspaceReadFolders), ['/b']);
  assert.deepEqual(one.globalReadFolders, [{ path: '/srv/ref' }], 'what holds everywhere stays');
  const all = await store.resetSandboxEverywhere();
  assert.deepEqual(all.workspaceReadFolders, {});
  assert.deepEqual(all.globalReadFolders, []);
});

test('writable folders (#1519): the mark is kept, the receipt names the access, one call keeps one access', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'snotra-policy-'));
  t.after(() => removeTempDir(dir));
  const { readFoldersSubject } = require('../src/application/permissions/user-confirmation');
  const seen = [];
  const store = createToolPolicyStore({
    confirmationReceipts: { redeem: (receipt, action, subject) => { seen.push([action, subject]); return receipt === 'ok'; } },
    userDataPath: dir, secretStore: makeSafeStorage(true), fs, path, crypto, log: { warn() {} }, now: () => 1000,
  });
  const added = await store.addReadFolders([{ path: '/srv/shared', write: true }], { root: '/a', confirmation: 'ok' });
  assert.equal(added.ok, true);
  assert.deepEqual(added.workspaceReadFolders, { '/a': [{ path: '/srv/shared', write: true }] });
  assert.deepEqual(seen.at(-1), ['read-folders', readFoldersSubject(['/srv/shared'], '/a', 'write')]);
  assert.notEqual(readFoldersSubject(['/srv/shared'], '/a', 'write'), readFoldersSubject(['/srv/shared'], '/a'),
    'a confirmation for reading is not good for writing');

  // The same path again, this time for reading only: one entry, lowered.
  const lowered = await store.addReadFolders([{ path: '/srv/shared' }], { root: '/a', confirmation: 'ok' });
  assert.deepEqual(lowered.workspaceReadFolders, { '/a': [{ path: '/srv/shared' }] });
  // And back up again, with the file mark carried along.
  const raised = await store.addReadFolders([{ path: '/srv/shared', file: true, write: true }], { root: '/a', confirmation: 'ok' });
  assert.deepEqual(raised.workspaceReadFolders, { '/a': [{ path: '/srv/shared', file: true, write: true }] });

  const mixed = await store.addReadFolders([{ path: '/srv/one', write: true }, { path: '/srv/two' }], { root: '/a', confirmation: 'ok' });
  assert.equal(mixed.ok, false);
  assert.equal(mixed.error.key, 'permissions.readFolders.error.invalid');

  const written = JSON.parse(await fs.readFile(path.join(dir, 'tool-policy.json'), 'utf8'));
  const payload = written.payload ?? written;
  assert.deepEqual(payload.workspaceReadFolders['/a'], [{ path: '/srv/shared', file: true, write: true }],
    'the mark survives a round trip through the file');
});
