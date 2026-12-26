'use strict';

// Tools, MCP servers and skills per workspace (#1581): the base kit plus what
// a workspace adds (*Only here*) or leaves out (*Off here*). The pure rules,
// and the preferences file that keeps them.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const {
  ITEM_SCOPES,
  MAX_WORKSPACE_SCOPE_ROOTS,
  applyScopeToNames,
  applyWorkspaceScope,
  chatDisabledToolNames,
  effectiveDisabledToolNames,
  isMcpServerAvailable,
  isToolOffHere,
  mcpServerScope,
  normalizeWorkspaceScopeRequest,
  normalizeWorkspaceScopes,
  skillScope,
  toolScope,
  workspaceBlockedToolNames,
} = require('../src/shared/contracts/workspace-scopes');
const { normalizeUiPrefs, normalizeUiPrefsPatch } = require('../src/shared/contracts/settings');
const contracts = require('../src/shared/contracts');
const { createStorageService } = require('../src/main/services/storage-service');
const { createConfirmationReceipts, CONFIRMATION_ACTIONS } = require('../src/application/permissions/user-confirmation');
const { createMockProviderCatalog } = require('./helpers/provider-ports');
const { removeTempDir } = require('./helpers/temp-dir');

const A = path.resolve('/work/a');
const B = path.resolve('/work/b');

// --- Normalising ---------------------------------------------------------------

test('normalising drops empty lists, unknown kinds and empty roots, and keeps an item in one list', () => {
  const out = normalizeWorkspaceScopes({
    [A]: {
      tools: { on: ['web_search', ' web_search ', 'read_chats'], off: ['read_chats', 'find_files', 42] },
      mcpServers: { on: [], off: [] },
      colours: { on: ['blue'] },
    },
    [B]: { skills: { on: [], off: [] } },
    '': { tools: { on: ['x'] } },
    __proto__: { tools: { on: ['x'] } },
  });
  assert.deepEqual(out, { [A]: { tools: { on: ['web_search', 'read_chats'], off: ['find_files'] } } });
  assert.equal(normalizeWorkspaceScopes({}), null);
  assert.equal(normalizeWorkspaceScopes([]), null);
  assert.equal(normalizeWorkspaceScopes('x'), null);
});

test('normalising caps the number of workspaces', () => {
  const raw = {};
  for (let i = 0; i < MAX_WORKSPACE_SCOPE_ROOTS + 20; i += 1) raw[`/r${i}`] = { tools: { off: ['web_search'] } };
  assert.equal(Object.keys(normalizeWorkspaceScopes(raw)).length, MAX_WORKSPACE_SCOPE_ROOTS);
});

test('the UI preferences keep the scopes; the patch from the renderer never carries them', () => {
  const scopes = { [A]: { tools: { off: ['web_search'] } } };
  assert.deepEqual(normalizeUiPrefs({ workspaceScopes: scopes }).workspaceScopes, { [A]: { tools: { on: [], off: ['web_search'] } } });
  assert.equal('workspaceScopes' in normalizeUiPrefs({}), false, 'absence means inherit: no migration');
  assert.equal('workspaceScopes' in normalizeUiPrefsPatch({ workspaceScopes: scopes }), false);
});

test('the shared module reaches the renderer bundle through the contracts index', () => {
  for (const name of ['ITEM_SCOPES', 'WORKSPACE_SCOPE_KINDS', 'effectiveDisabledToolNames', 'toolScope', 'mcpServerScope', 'skillScope']) {
    assert.ok(name in contracts, name);
  }
});

test('applying a choice moves names between the lists; inherit takes them out', () => {
  let scopes = applyWorkspaceScope(null, A, 'tools', ['web_search'], 'offHere');
  assert.deepEqual(scopes, { [A]: { tools: { on: [], off: ['web_search'] } } });
  scopes = applyWorkspaceScope(scopes, A, 'tools', ['web_search', 'read_chats'], 'here');
  assert.deepEqual(scopes[A].tools, { on: ['web_search', 'read_chats'], off: [] });
  scopes = applyWorkspaceScope(scopes, A, 'mcpServers', ['github'], 'offHere');
  scopes = applyWorkspaceScope(scopes, A, 'tools', ['web_search', 'read_chats'], 'inherit');
  assert.deepEqual(scopes, { [A]: { mcpServers: { on: [], off: ['github'] } } });
  assert.equal(applyWorkspaceScope(scopes, A, 'mcpServers', ['github'], 'inherit'), null);
});

test('a request is checked field by field', () => {
  assert.deepEqual(normalizeWorkspaceScopeRequest({ root: ' /a ', kind: 'skills', names: ['x', 'x'], scope: 'here' }),
    { root: '/a', kind: 'skills', names: ['x'], scope: 'here' });
  assert.equal(normalizeWorkspaceScopeRequest({ root: '/a', kind: 'colours', names: ['x'], scope: 'here' }), null);
  assert.equal(normalizeWorkspaceScopeRequest({ root: '/a', kind: 'tools', names: ['x'], scope: 'on' }), null);
  assert.equal(normalizeWorkspaceScopeRequest({ root: '', kind: 'tools', names: ['x'], scope: 'here' }), null);
  assert.equal(normalizeWorkspaceScopeRequest({ root: '/a', kind: 'tools', names: [], scope: 'here' }), null);
  assert.equal(normalizeWorkspaceScopeRequest(null), null);
});

// --- Effective sets ---------------------------------------------------------------

/** Python and the shell on, so that the lists below are about the other tools. */
const RUNNING = { shellExecutionEnabled: true, pythonExecutionEnabled: true };

test('effective tools: what is off for everyone minus what the workspace adds, plus what it leaves out', () => {
  const prefs = {
    ...RUNNING,
    disabledTools: ['web_search', 'read_chats'],
    workspaceScopes: { [A]: { tools: { on: ['web_search'], off: ['find_files'] } } },
  };
  assert.deepEqual(effectiveDisabledToolNames(prefs, A).sort(), ['find_files', 'read_chats']);
  assert.deepEqual(effectiveDisabledToolNames(prefs, B).sort(), ['read_chats', 'web_search']);
  assert.deepEqual(effectiveDisabledToolNames(prefs, null).sort(), ['read_chats', 'web_search']);
  assert.deepEqual(effectiveDisabledToolNames({}, A), ['shell_execute', 'run_python'], 'nothing stored: only what runs commands is off');
});

test('an execution tool on only in one workspace stays off everywhere else, and no card brings it back', () => {
  const prefs = { workspaceScopes: { [A]: { tools: { on: ['shell_execute'] } } } };
  assert.equal(effectiveDisabledToolNames(prefs, A).includes('shell_execute'), false);
  assert.equal(effectiveDisabledToolNames(prefs, B).includes('shell_execute'), true);
  assert.equal(chatDisabledToolNames(prefs, B, { tools: { on: ['shell_execute'] } }).includes('shell_execute'), true);
  assert.equal(effectiveDisabledToolNames({}, B).includes('shell_execute'), true, 'off until a workspace switches it on (#1696)');
  // With the global switch on it is part of the base kit like any other tool.
  const global = { shellExecutionEnabled: true, workspaceScopes: { [A]: { tools: { off: ['shell_execute'] } } } };
  assert.equal(effectiveDisabledToolNames(global, A).includes('shell_execute'), true);
  assert.equal(effectiveDisabledToolNames(global, B).includes('shell_execute'), false);
});

test('a chat card switches inside the workspace\'s set, never past what the workspace blocks', () => {
  const prefs = { ...RUNNING, disabledTools: ['web_search'], workspaceScopes: { [A]: { tools: { off: ['find_files'] } } } };
  const off = chatDisabledToolNames(prefs, A, { tools: { on: ['web_search', 'find_files'], off: ['read_chats'] } });
  assert.deepEqual(off.sort(), ['find_files', 'read_chats']);
});

test('MCP servers: on by their switch, added or left out per workspace; their tools follow', () => {
  const servers = [{ id: 'github', enabled: true }, { id: 'jira', enabled: false }];
  const scopes = { [A]: { mcpServers: { on: ['jira'], off: ['github'] } } };
  assert.equal(isMcpServerAvailable(servers[0], scopes, A), false);
  assert.equal(isMcpServerAvailable(servers[0], scopes, B), true);
  assert.equal(isMcpServerAvailable(servers[1], scopes, A), true);
  assert.equal(isMcpServerAvailable(servers[1], scopes, B), false);
  const toolNames = ['mcp__github__issues', 'mcp__jira__search', 'read_file_text'];
  const prefs = { ...RUNNING, workspaceScopes: scopes };
  assert.deepEqual(effectiveDisabledToolNames(prefs, A, { mcpServers: servers, toolNames }), ['mcp__github__issues']);
  assert.deepEqual(effectiveDisabledToolNames(prefs, B, { mcpServers: servers, toolNames }), ['mcp__jira__search']);
  assert.deepEqual(workspaceBlockedToolNames(prefs, A, { mcpServers: servers, toolNames }), ['mcp__github__issues']);
  assert.equal(isToolOffHere(prefs, A, 'mcp__github__issues', servers), true);
  assert.equal(isToolOffHere(prefs, B, 'mcp__github__issues', servers), false);
});

test('skills: the global selection with what the workspace adds and leaves out', () => {
  const scopes = { [A]: { skills: { on: ['notes'], off: ['snotra-capabilities'] } } };
  assert.deepEqual(applyScopeToNames(['snotra-capabilities', 'pdf'], scopes, A).sort(), ['notes', 'pdf']);
  assert.deepEqual(applyScopeToNames(['snotra-capabilities', 'pdf'], scopes, B), ['snotra-capabilities', 'pdf']);
});

// --- Scope per item ------------------------------------------------------------------

test('every item says where it applies: everywhere, here, off here, or off', () => {
  const prefs = {
    disabledTools: ['read_chats'],
    workspaceScopes: { [A]: { tools: { on: ['read_chats'], off: ['web_search'] }, mcpServers: { on: ['jira'], off: ['github'] }, skills: { on: ['notes'], off: ['pdf'] } } },
  };
  assert.equal(toolScope(prefs, A, 'read_chats'), ITEM_SCOPES.HERE);
  assert.equal(toolScope(prefs, A, 'web_search'), ITEM_SCOPES.OFF_HERE);
  assert.equal(toolScope(prefs, A, 'find_files'), ITEM_SCOPES.EVERYWHERE);
  // Granted, and not here: the workspace can switch it on, and Snotra can ask for it (#1696).
  assert.equal(toolScope(prefs, B, 'read_chats'), ITEM_SCOPES.OFF_HERE);
  assert.equal(toolScope(prefs, A, 'web_search', { essential: true }), ITEM_SCOPES.EVERYWHERE);
  assert.equal(toolScope({}, A, 'shell_execute'), ITEM_SCOPES.OFF_HERE);
  assert.equal(mcpServerScope({ id: 'jira', enabled: false }, prefs.workspaceScopes, A), ITEM_SCOPES.HERE);
  assert.equal(mcpServerScope({ id: 'github', enabled: true }, prefs.workspaceScopes, A), ITEM_SCOPES.OFF_HERE);
  assert.equal(mcpServerScope({ id: 'github', enabled: true }, prefs.workspaceScopes, B), ITEM_SCOPES.EVERYWHERE);
  assert.equal(skillScope(false, prefs.workspaceScopes, A, 'notes'), ITEM_SCOPES.HERE);
  assert.equal(skillScope(true, prefs.workspaceScopes, A, 'pdf'), ITEM_SCOPES.OFF_HERE);
  assert.equal(skillScope(false, prefs.workspaceScopes, B, 'notes'), ITEM_SCOPES.OFF);
});

// --- The preferences file ------------------------------------------------------------

async function makeStorage(t, confirmationReceipts) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'snotra-scopes-'));
  t.after(() => removeTempDir(dir));
  return createStorageService({
    userDataPath: dir,
    secretStore: { isEncryptionAvailable: () => false },
    fs,
    path,
    providerCatalog: createMockProviderCatalog(() => null),
    maxChatSessions: 3,
    maxFolderHistory: 5,
    defaultProviderId: 'openai',
    confirmationReceipts,
  });
}

test('the scopes survive a write and a read, cleaned', async (t) => {
  const storage = await makeStorage(t, { redeem: () => false });
  await storage.updateUIPrefs((prefs) => ({
    ...prefs,
    workspaceScopes: { [A]: { tools: { off: ['web_search', 'web_search'] }, skills: { on: [] } } },
  }));
  const read = await storage.readUIPrefs();
  assert.deepEqual(read.workspaceScopes, { [A]: { tools: { on: [], off: ['web_search'] } } });
});

test('an execution tool switched on for a workspace needs a receipt bound to that root', async (t) => {
  const receipts = createConfirmationReceipts();
  const storage = await makeStorage(t, { redeem: receipts.redeem });
  const scopes = (root, tools) => ({ [root]: { tools: { on: tools } } });

  // No receipt: the execution tool stays out, the rest of the change is written.
  let saved = await storage.updateUIPrefs((prefs) => ({ ...prefs, workspaceScopes: scopes(A, ['shell_execute', 'web_search']) }));
  assert.deepEqual(saved.workspaceScopes[A].tools.on, ['web_search']);

  // A receipt for another root does not count.
  const forB = receipts.issue({ action: CONFIRMATION_ACTIONS.SHELL_EXECUTION, subject: B });
  saved = await storage.updateUIPrefs(
    (prefs) => ({ ...prefs, workspaceScopes: scopes(A, ['shell_execute', 'web_search']) }),
    { scopeConfirmations: [{ root: A, tool: 'shell_execute', receipt: forB }] },
  );
  assert.deepEqual(saved.workspaceScopes[A].tools.on, ['web_search']);

  // The global switch's receipt does not count either: it is bound to no root.
  const global = receipts.issue({ action: CONFIRMATION_ACTIONS.SHELL_EXECUTION, subject: '' });
  saved = await storage.updateUIPrefs(
    (prefs) => ({ ...prefs, workspaceScopes: scopes(A, ['shell_execute']) }),
    { scopeConfirmations: [{ root: A, tool: 'shell_execute', receipt: global }] },
  );
  assert.equal(saved.workspaceScopes, undefined);

  // The right one passes, once.
  const forA = receipts.issue({ action: CONFIRMATION_ACTIONS.SHELL_EXECUTION, subject: A });
  saved = await storage.updateUIPrefs(
    (prefs) => ({ ...prefs, workspaceScopes: scopes(A, ['shell_execute']) }),
    { scopeConfirmations: [{ root: A, tool: 'shell_execute', receipt: forA }] },
  );
  assert.deepEqual(saved.workspaceScopes[A].tools.on, ['shell_execute']);
  // Already on here: a later write keeps it without asking again.
  saved = await storage.updateUIPrefs((prefs) => ({ ...prefs, ignoredUpdateVersion: '9.9.9' }));
  assert.deepEqual(saved.workspaceScopes[A].tools.on, ['shell_execute']);
  // The same receipt does not open a second workspace.
  saved = await storage.updateUIPrefs(
    (prefs) => ({ ...prefs, workspaceScopes: { ...prefs.workspaceScopes, ...scopes(B, ['shell_execute']) } }),
    { scopeConfirmations: [{ root: B, tool: 'shell_execute', receipt: forA }] },
  );
  assert.equal(saved.workspaceScopes[B], undefined);
});

test('leaving an execution tool out needs no receipt', async (t) => {
  const storage = await makeStorage(t, { redeem: () => false });
  const saved = await storage.updateUIPrefs((prefs) => ({ ...prefs, workspaceScopes: { [A]: { tools: { off: ['run_python'] } } } }));
  assert.deepEqual(saved.workspaceScopes[A].tools.off, ['run_python']);
});

test('the global switch on does not let an execution tool into a workspace without its own receipt', async (t) => {
  const receipts = createConfirmationReceipts();
  const storage = await makeStorage(t, { redeem: receipts.redeem });
  const global = receipts.issue({ action: CONFIRMATION_ACTIONS.PYTHON_EXECUTION, subject: '' });
  let saved = await storage.updateUIPrefs((prefs) => ({ ...prefs, pythonExecutionEnabled: true }), { confirmations: { pythonExecutionEnabled: global } });
  assert.equal(saved.pythonExecutionEnabled, true);
  saved = await storage.updateUIPrefs((prefs) => ({ ...prefs, workspaceScopes: { [B]: { tools: { on: ['run_python'] } } } }));
  assert.equal(saved.workspaceScopes, undefined, 'Only here outlives the global switch, so it needs its own receipt');
});

test('confirmed for a workspace while the global switch is on, the tool stays on there once the switch goes off', async (t) => {
  const receipts = createConfirmationReceipts();
  const storage = await makeStorage(t, { redeem: receipts.redeem });
  const global = receipts.issue({ action: CONFIRMATION_ACTIONS.PYTHON_EXECUTION, subject: '' });
  await storage.updateUIPrefs((prefs) => ({ ...prefs, pythonExecutionEnabled: true }), { confirmations: { pythonExecutionEnabled: global } });
  const forB = receipts.issue({ action: CONFIRMATION_ACTIONS.PYTHON_EXECUTION, subject: B });
  await storage.updateUIPrefs(
    (prefs) => ({ ...prefs, workspaceScopes: { [B]: { tools: { on: ['run_python'] } } } }),
    { scopeConfirmations: [{ root: B, tool: 'run_python', receipt: forB }] },
  );
  const saved = await storage.updateUIPrefs((prefs) => ({ ...prefs, pythonExecutionEnabled: false }));
  assert.equal(saved.pythonExecutionEnabled, false);
  assert.deepEqual(saved.workspaceScopes[B].tools.on, ['run_python']);
  assert.equal(effectiveDisabledToolNames(saved, B).includes('run_python'), false, 'on in B: the user\'s confirmed choice');
  assert.equal(effectiveDisabledToolNames(saved, A).includes('run_python'), true, 'off everywhere else');
});

