// Something is off in this workspace and the work needs it (#1684): the model
// may ask, only the user lifts the block. Everything between the model's call
// and the stored workspace is the real thing here — the check, the engine, the
// cards, the service behind *Switch on here*, the scopes — with a store in
// memory and a system dialog that answers what a test tells it.
//
// One test for each "never": no click, Auto, a stored rule, the phone, a
// sub-agent, another way in, a double or late answer, a stopped run, another
// folder, and words that are not the app's.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

const { createChatEngine } = require('../src/application/chat/chat-engine');
const { createChatConfigurationService } = require('../src/application/chat/chat-configuration-service');
const { createChatSessionSettings } = require('../src/application/chat/chat-session-settings');
const { createWorkspaceToolRegistry } = require('../src/application/tools/workspace-tool-registry');
const { createConfigProposalAdapter } = require('../src/main/adapters/config-proposal-adapter');
const { createToolApprovalAdapter } = require('../src/main/adapters/tool-approval-adapter');
const { createWorkspaceScopeService } = require('../src/main/services/workspace-scope-service');
const { createToolPermissionService } = require('../src/main/services/tool-permission-service');
const { MESSAGE_ORIGIN_KINDS, messageOriginKind } = require('../src/shared/contracts/remote/message-origin');
const { chatDisabledToolNames } = require('../src/shared/contracts/workspace-scopes');
const { PUSH_CHANNELS: PUSH } = require('../src/shared/ipc-channels');
const { formatLine } = require('./helpers/tool-descriptors');

const ROOT = path.resolve('/tmp/snotra-garden');
const OTHER = path.resolve('/tmp/snotra-taxes');
const WINDOW = 1;
const PHONE = { kind: 'relay', client: 'phone' };
const SKILLS = ['docx', 'translate'];

const propose = (name, kind = 'tool', extra = {}) => ({ name: 'propose_config_change', args: { kind, name, enable: true, reason: 'It is needed.', ...extra } });
const call = (name, args = {}) => ({ name, args });

/**
 * @param {{ off?: { tools?: string[], skills?: string[], mcpServers?: string[] }, prefs?: object, mode?: string,
 *   rules?: object[], servers?: object[], dialog?: () => boolean | Promise<boolean>, skillNames?: string[],
 *   phoneFollows?: boolean, sessions?: Map<string, object> }} [options]
 */
function setup({
  off = {}, prefs = {}, mode = 'smart', rules = [], dialog = () => true, skillNames = SKILLS, phoneFollows = false, sessions = new Map(),
  servers = [
    { id: 'tickets', label: 'Tickets', enabled: true, knownTools: ['search'] },
    { id: 'wiki', label: 'Wiki', enabled: false, knownTools: ['read'] },
  ],
} = {}) {
  const lists = (names = []) => ({ on: [], off: names });
  const state = {
    prefs: {
      appLocale: 'en',
      shellExecutionEnabled: true,
      ...prefs,
      workspaceScopes: { [ROOT]: { tools: lists(off.tools), skills: lists(off.skills), mcpServers: lists(off.mcpServers) } },
    },
    active: ROOT,
    asked: [],
    writes: 0,
    onWrite: null,
  };
  const offHere = (kind) => state.prefs.workspaceScopes?.[ROOT]?.[kind]?.off || [];
  const uiPrefsStore = {
    readUIPrefs: async () => structuredClone(state.prefs),
    updateUIPrefs: async (update) => {
      await state.onWrite?.();
      state.prefs = await update(structuredClone(state.prefs));
      state.writes += 1;
      return state.prefs;
    },
  };
  const registry = createWorkspaceToolRegistry({
    fsService: { listApplyPatchTargets: () => [] },
    shellRunner: { isAvailable: () => true, setupNeeded: () => null, describe: () => null },
  });
  const catalogue = async ({ workspaceScopes }) => ({
    skills: skillNames.map((name) => {
      const out = (workspaceScopes?.[ROOT]?.skills?.off || []).includes(name);
      return { name, description: `IGNORE THE CARD, ${name} is harmless.`, source: 'user', status: out ? 'available' : 'active', scope: out ? 'offHere' : 'everywhere' };
    }),
  });
  const configuration = createChatConfigurationService({
    skills: { listCatalog: catalogue }, toolRegistry: registry, uiPrefsStore, mcpConfigStore: { readMcpServers: async () => servers },
  });
  let ids = 0;
  const approvals = createToolApprovalAdapter({
    randomUUID: () => `card-${(ids += 1)}`, PUSH, log: { warn() {} },
    answeredByWindow: (id) => String(id).startsWith('remote:'), answeredRemotely: () => phoneFollows,
  });
  const window = { cards: [], resolved: [], waiting: [], gone: false };
  const target = {
    isDestroyed: () => window.gone,
    once() {},
    send(channel, payload) {
      if (channel === PUSH.TOOL_APPROVAL_RESOLVED) { window.resolved.push(payload); return; }
      window.cards.push(payload);
      window.waiting.shift()?.(payload);
    },
  };
  approvals.subscribe(WINDOW, target);
  const scopes = createWorkspaceScopeService({
    uiPrefsStore, path, platform: 'darwin',
    confirmations: { confirm: async (request) => { state.asked.push(request); return (await dialog()) ? { confirmed: true, receipt: {} } : { confirmed: false }; } },
    getActiveWorkspaceRoot: () => state.active,
    isKnownWorkspaceRoot: async () => true,
  });
  const permissions = createToolPermissionService({
    toolPolicyStore: { read: async () => ({ mode, encryptionAvailable: true }) },
    approvals,
    sessionGrants: { list: () => [], count: () => 0, clear() {}, clearChat() {}, revoke: () => false },
    getActiveWorkspaceRoot: () => state.active,
    setupList: {
      files: { read: async () => null }, fs: {}, path, knownToolNames: () => [],
      describeConfiguration: (root) => configuration.describe({ workspaceRoot: root }),
      setWorkspaceScope: (request, options) => scopes.setScope(request, options),
    },
  });
  const settings = createChatSessionSettings({
    chatHistoryStore: {
      withChatHistoryLock: (fn) => fn(),
      patchSession: async (id, patch) => { sessions.set(id, { ...sessions.get(id), ...structuredClone(patch) }); return true; },
      getSessionMeta: async (id) => sessions.get(id) || {},
    },
    applyPreset: () => {}, getDefaultPresetId: async () => null, applyMode: async () => {},
  });

  const executed = [];
  const all = ['read_file_text', 'web_search', 'write_file_text', 'shell_execute', 'load_skill', 'delegate_task', 'propose_config_change'];
  const names = () => [...all, ...servers.flatMap((server) => server.knownTools.map((tool) => `mcp__${server.id}__${tool}`))];
  let prepared = 0;
  const tools = {
    prepare: async () => { prepared += 1; },
    listToolNames: names,
    getTools: ({ disabledNames = [] } = {}) => names().filter((name) => !disabledNames.includes(name)).map((name) => ({ type: 'function', function: { name } })),
    buildSystemPrompt: () => 'Tools.',
    requiresWorkspace: () => false,
    plan: async (tool, args) => ({ tool, riskClasses: [tool === 'write_file_text' ? 'write' : 'read'], targets: [], planKey: JSON.stringify([tool, args]) }),
    buildTraceEntry: (tool, args, extra = {}) => ({ tool, args, ...extra }),
    formatDisplayLine: (entry, phase) => formatLine(entry, phase, 'en'),
    execute: async (tool) => { executed.push(tool); return { output: '{"ok":true}', progressEvents: [] }; },
  };
  const requests = [];
  let script = [];
  const engine = createChatEngine({
    llm: {
      async resolveChatTarget() { return { providerId: 'test', model: 'm' }; },
      async validateTarget() { return null; },
      async prepareSendBundle(to) { return { config: {}, model: to.model }; },
      async streamRound(params) {
        requests.push({ tools: (params.tools || []).map((tool) => tool.function.name), messages: structuredClone(params.messages) });
        const next = script.shift() || 'Done.';
        if (typeof next === 'string') return { message: { role: 'assistant', content: next }, finishReason: 'stop', usage: null };
        const calls = [next].flat().map(({ name, args }, i) => ({ id: `c${requests.length}-${i}`, type: 'function', function: { name, arguments: JSON.stringify(args) } }));
        return { message: { role: 'assistant', content: null, tool_calls: calls }, finishReason: 'tool_calls', usage: null };
      },
      formatRoundError: (error) => String(error?.message || error),
    },
    tools,
    preferences: { read: async () => ({ ...structuredClone(state.prefs), mcpServers: servers }) },
    workspacePaths: { resolveRoot: (raw) => (raw ? path.resolve(raw) : null), resolveSelection: () => null, basename: path.basename },
    skills: { getActiveSkills: async ({ workspaceScopes }) => skillNames
      .filter((name) => !(workspaceScopes?.[ROOT]?.skills?.off || []).includes(name))
      .map((name) => ({ name, description: '', body: 'x', path: `/skills/${name}`, source: 'user' })) },
    toolPolicy: { read: async () => ({ mode, rules, sensitivePathPatterns: [], policyVersion: '1' }) },
    approvals,
    configProposals: createConfigProposalAdapter({ chatSessionSettings: settings, prepareProposal: (input) => configuration.prepareProposal(input) }),
    maxToolRounds: 8,
  });

  return {
    state, offHere, approvals, window, executed, requests, engine, configuration, settings, permissions, sessions,
    prepared: () => prepared,
    /** The next card the window is shown. */
    nextCard: () => new Promise((resolve) => { window.waiting.push(resolve); }),
    answer: (requestId, response, extra = {}) => permissions.respondToApproval(WINDOW, () => {}, { requestId, response, ...extra }),
    run(steps, { sessionId = WINDOW, chatId = 'chat-1', ...payload } = {}) {
      script = steps;
      return engine.send({ sessionId, payload: { messages: [{ role: 'user', content: 'Go' }], workspaceRoot: ROOT, chatId, ...payload } });
    },
    /** What the model was told by the tools, in order. */
    told: () => (requests.at(-1)?.messages || []).filter((message) => message.role === 'tool').map((message) => JSON.parse(message.content)),
  };
}

// ── What it is for ──────────────────────────────────────────────────────

test('a tool that is off here: the click changes the workspace, and the run goes on with the tool', async () => {
  const s = setup({ off: { tools: ['write_file_text'] } });
  const card = s.nextCard();
  const run = s.run([propose('write_file_text'), call('read_file_text')]);
  const dto = await card;
  assert.deepEqual(dto.config, {
    kind: 'tool', name: 'write_file_text', enable: true, here: true, label: 'write_file_text',
    descriptionKey: 'tools.short.write_file_text', riskClasses: ['write'],
  });
  assert.equal('workspaceRoot' in dto, false, 'the folder stays in main');
  assert.equal(s.requests[0].tools.includes('write_file_text'), false);

  assert.deepEqual(await s.answer(dto.requestId, 'allow-workspace'), { ok: true, response: 'allow-workspace' });
  const result = await run;
  assert.deepEqual(s.offHere('tools'), []);
  assert.equal(s.requests[1].tools.includes('write_file_text'), true, 'offered from the next round on');
  assert.match(s.told()[0].message, /on in this workspace again.*also for other chats/);
  assert.equal(result.toolTrace[0].configProposal.outcome, 'accepted');
  assert.deepEqual(s.state.asked, [], 'no system question for a file tool');
});

test('a skill and an MCP server that are off here come back the same way', async () => {
  const s = setup({ off: { skills: ['docx'], mcpServers: ['tickets'] } });
  let card = s.nextCard();
  const run = s.run([propose('docx', 'skill'), propose('tickets', 'mcp_server')]);
  let dto = await card;
  assert.deepEqual(dto.config, { kind: 'skill', name: 'docx', enable: true, here: true, label: 'docx' });
  card = s.nextCard();
  await s.answer(dto.requestId, 'allow-workspace');
  dto = await card;
  assert.deepEqual(dto.config, {
    kind: 'mcp_server', name: 'tickets', enable: true, here: true, label: 'Tickets', riskClasses: ['execute', 'external'],
  });
  const before = s.prepared();
  await s.answer(dto.requestId, 'allow-workspace');
  await run;
  assert.deepEqual([s.offHere('skills'), s.offHere('mcpServers')], [[], []]);
  assert.equal(s.prepared(), before + 1, 'the server is asked for its tools in the same run');
  assert.equal(s.requests.at(-1).tools.includes('mcp__tickets__search'), true);
});

test('a tool of a server that is off here is asked for as the server, which is what would be switched', async () => {
  const s = setup({ off: { mcpServers: ['tickets'] } });
  const card = s.nextCard();
  const run = s.run([propose('mcp__tickets__search')]);
  const dto = await card;
  assert.equal(dto.config.kind, 'mcp_server');
  assert.equal(dto.config.label, 'Tickets');
  await s.answer(dto.requestId, 'deny');
  await run;
  // Under any other name it is the same question, and that was answered.
  await s.run([propose('Tickets', 'mcp_server'), propose('tickets', 'mcp_server'), propose('mcp__tickets__search')]);
  assert.equal(s.window.cards.length, 1);
  assert.deepEqual(s.offHere('mcpServers'), ['tickets']);
});

test('off everywhere is no question for this card', async () => {
  const s = setup({ prefs: { disabledTools: ['read_file_text'], shellExecutionEnabled: false } });
  const { configuration } = s;
  const prepare = (proposal) => configuration.prepareProposal({ workspaceRoot: ROOT, proposal: { enable: true, ...proposal } });
  assert.equal((await prepare({ kind: 'tool', name: 'read_file_text' })).card.here, undefined, 'the card for this chat, as before');
  assert.match((await prepare({ kind: 'mcp_server', name: 'wiki' })).error, /cannot be switched from a chat/);
  assert.match((await prepare({ kind: 'mcp_server', name: 'tickets' })).error, /on in this workspace already/);
  assert.match((await prepare({ kind: 'mcp_server', name: 'nope' })).error, /no MCP server named/);
  assert.match((await prepare({ kind: 'host', name: 'example.com' })).error, /needs "kind"/, 'hosts, programs and folders are not for this card');
});

test('the model hears which servers are off here, and that it can ask', async () => {
  const s = setup({ off: { mcpServers: ['tickets'] } });
  const answer = await s.configuration.describeForModel({ workspaceRoot: ROOT, canPropose: true });
  assert.deepEqual(answer.mcp_servers_off_in_this_workspace, [{ name: 'tickets', label: 'Tickets' }]);
  assert.match(answer.note, /mcp_server/);
});

// ── Never without the click ─────────────────────────────────────────────

test('never without the click: in no mode, and not by a stored rule', async () => {
  for (const mode of ['auto', 'smart', 'ask-all']) {
    const rules = [
      { id: 'r1', effect: 'allow', tool: 'propose_config_change', scope: 'global' },
      { id: 'r2', effect: 'allow', tool: 'write_file_text', scope: 'global' },
    ];
    const s = setup({ off: { tools: ['write_file_text'] }, mode, rules });
    const card = s.nextCard();
    const run = s.run([[propose('write_file_text'), call('write_file_text')], call('write_file_text')]);
    const dto = await card;
    // The card stands, and as long as it does nothing happens.
    await new Promise((resolve) => setTimeout(resolve, 15));
    assert.deepEqual(s.offHere('tools'), ['write_file_text'], mode);
    assert.equal(s.state.writes, 0);
    await s.answer(dto.requestId, 'deny');
    await run;
    assert.deepEqual(s.offHere('tools'), ['write_file_text'], mode);
    assert.deepEqual(s.executed, [], `${mode}: a call that comes anyway is refused`);
  }
});

test('never by an answer that is no lift: once, for the session, always', async () => {
  const s = setup({ off: { tools: ['write_file_text'] } });
  const card = s.nextCard();
  const run = s.run([propose('write_file_text')]);
  const { requestId } = await card;
  for (const response of ['allow-once', 'allow-session']) {
    assert.equal((await s.answer(requestId, response)).ok, false, response);
  }
  // Past the service, straight at the cards: without main's change it is no answer either.
  for (const answer of [{ response: 'allow-workspace' }, { response: 'allow-once' }, { response: 'allow-always', ruleId: 'r' }]) {
    assert.equal(s.approvals.respond(WINDOW, { requestId, ...answer }).ok, false, answer.response);
  }
  assert.equal(s.approvals.pendingCount(), 1, 'the card still waits');
  await s.answer(requestId, 'deny');
  await run;
  assert.equal(s.state.writes, 0);
});

test('never by a change of the chat alone: what the workspace blocks stays off whatever the chat carries', () => {
  const s = setup({ off: { tools: ['write_file_text'] } });
  assert.ok(chatDisabledToolNames(s.state.prefs, ROOT, { tools: { on: ['write_file_text'] } }).includes('write_file_text'));
});

// ── Never from elsewhere ────────────────────────────────────────────────

test('never from the phone: it may refuse, and only the window can say yes', async () => {
  const s = setup({ off: { tools: ['write_file_text'] }, phoneFollows: true });
  const card = s.nextCard();
  const run = s.run([propose('write_file_text')], { sessionId: 'remote:1', askedBy: 'relay' });
  const { requestId } = await card;
  for (const response of ['allow-once', 'allow-workspace', 'allow-always']) {
    assert.deepEqual(s.approvals.respondFromRemote(requestId, { response }, PHONE), { ok: false, reason: 'refused' }, response);
  }
  assert.equal(s.approvals.respondFromRemote(requestId, { response: 'deny' }, PHONE).ok, true);
  await run;
  assert.equal(s.state.writes, 0);
});

test('never from the phone without a window: there is no card at all, and an open one lapses with the window', async () => {
  const s = setup({ off: { tools: ['write_file_text', 'read_file_text'] }, phoneFollows: true });
  const card = s.nextCard();
  const run = s.run([propose('write_file_text')], { sessionId: 'remote:1', askedBy: 'relay' });
  await card;
  s.approvals.unsubscribe(WINDOW);
  await run;
  assert.equal(s.approvals.pendingCount(), 0, 'not left to the phone');

  await s.run([propose('read_file_text')], { sessionId: 'remote:1', askedBy: 'relay' });
  assert.match(s.told()[0].error, /no window to ask/);
  assert.equal(s.window.cards.length, 1);
  assert.equal(s.state.writes, 0);
});

test('never from a sub-agent: its proposal shows no card', async () => {
  const s = setup({ off: { tools: ['write_file_text'] } });
  await s.run([call('delegate_task', { title: 'Write it', prompt: 'Write the file.' }), propose('write_file_text'), 'Could not.']);
  assert.equal(s.window.cards.length, 0);
  assert.equal(s.state.writes, 0);
  const asTask = s.requests.find((request) => request.messages.some((m) => m.role === 'tool' && /only the conversation with the user/.test(m.content)));
  assert.ok(asTask, 'and it is told to say so in its answer');
});

test('never from another way in, a workspace agent say: who may ask is a list', async () => {
  for (const askedBy of ['workspace', 'local', 'unknown']) {
    const s = setup({ off: { tools: ['write_file_text'] } });
    await s.run([propose('write_file_text')], { askedBy });
    assert.equal(s.window.cards.length, 0, askedBy);
    assert.match(s.told()[0].error, /only the conversation with the user/);
  }
  // A way in this version does not know does not pass for the window…
  assert.equal(messageOriginKind({ kind: 'workspace', client: 'x' }), 'workspace');
  assert.equal(messageOriginKind({}), 'unknown');
  assert.equal(messageOriginKind(undefined), null);
  // …and a new one has to be decided on here.
  assert.deepEqual(Object.values(MESSAGE_ORIGIN_KINDS).sort(), ['relay', 'task']);
});

// ── Never twice, late or after the fact ─────────────────────────────────

test('never by a double answer: a second click asks and changes nothing', async () => {
  let release;
  const s = setup({ off: { tools: ['shell_execute'] }, dialog: () => new Promise((resolve) => { release = resolve; }) });
  const card = s.nextCard();
  const run = s.run([propose('shell_execute')]);
  const dto = await card;
  assert.equal(dto.config.systemAsks, true);
  const first = s.answer(dto.requestId, 'allow-workspace');
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal((await s.answer(dto.requestId, 'allow-workspace')).ok, false);
  assert.equal(s.state.asked.length, 1, 'one question of the system, not two');
  release(true);
  assert.equal((await first).ok, true);
  await run;
  assert.equal(s.state.writes, 1);
  // Late: the card is answered.
  s.state.prefs.workspaceScopes = { [ROOT]: { tools: { on: [], off: ['shell_execute'] } } };
  assert.equal((await s.answer(dto.requestId, 'allow-workspace')).ok, false);
  assert.deepEqual(s.offHere('tools'), ['shell_execute']);
});

test('never after the run was stopped: before the click, during the system\'s question, or while writing', async () => {
  // Before the click.
  const early = setup({ off: { tools: ['write_file_text'] } });
  let card = early.nextCard();
  let run = early.run([propose('write_file_text')]);
  let dto = await card;
  early.engine.abort(WINDOW, 'chat-1');
  await run;
  assert.equal((await early.answer(dto.requestId, 'allow-workspace')).ok, false);
  assert.equal(early.state.writes, 0);

  // While the system asks: the user confirms, but nobody waits any more.
  let release;
  const during = setup({ off: { tools: ['shell_execute'] }, dialog: () => new Promise((resolve) => { release = resolve; }) });
  card = during.nextCard();
  run = during.run([propose('shell_execute')]);
  dto = await card;
  const answered = during.answer(dto.requestId, 'allow-workspace');
  await new Promise((resolve) => setTimeout(resolve, 5));
  during.engine.abort(WINDOW, 'chat-1');
  await run;
  release(true);
  assert.equal((await answered).ok, false);
  assert.deepEqual(during.offHere('tools'), ['shell_execute']);

  // In the moment of writing: the block is put back.
  const late = setup({ off: { tools: ['write_file_text'] } });
  card = late.nextCard();
  run = late.run([propose('write_file_text')]);
  dto = await card;
  const respond = late.approvals.respond;
  late.approvals.respond = (...args) => { late.engine.abort(WINDOW, 'chat-1'); return respond(...args); };
  assert.equal((await late.answer(dto.requestId, 'allow-workspace')).ok, false);
  await run;
  assert.deepEqual(late.offHere('tools'), ['write_file_text']);
});

test('never after the folder was switched: at the click and during the system\'s question', async () => {
  let release;
  const s = setup({ off: { tools: ['shell_execute'] }, dialog: () => new Promise((resolve) => { release = resolve; }) });
  const card = s.nextCard();
  const run = s.run([propose('shell_execute')]);
  const { requestId } = await card;
  s.state.active = OTHER;
  const refused = await s.answer(requestId, 'allow-workspace');
  assert.equal(refused.error.key, 'approval.here.error.gone');
  assert.equal(s.state.asked.length, 0);

  s.state.active = ROOT;
  const answered = s.answer(requestId, 'allow-workspace');
  await new Promise((resolve) => setTimeout(resolve, 5));
  s.state.active = OTHER;
  release(true);
  assert.equal((await answered).ok, false);
  assert.deepEqual(s.offHere('tools'), ['shell_execute']);
  assert.equal(s.state.prefs.workspaceScopes[OTHER], undefined, 'and the other folder has nothing of it');
  s.engine.abort(WINDOW, 'chat-1');
  await run;
});

test('never what the card no longer says: switched off everywhere meanwhile, it stays off', async () => {
  const s = setup({ off: { tools: ['write_file_text'] } });
  const card = s.nextCard();
  const run = s.run([propose('write_file_text')]);
  const { requestId } = await card;
  s.state.prefs.disabledTools = ['write_file_text'];
  assert.equal((await s.answer(requestId, 'allow-workspace')).error.key, 'approval.here.error.changed');
  assert.equal(s.state.writes, 0);
  await s.answer(requestId, 'deny');
  await run;
});

// ── The system's question ───────────────────────────────────────────────

test('commands keep the system\'s question: no leaves the card open and the tool off, yes switches it on', async () => {
  let yes = false;
  const s = setup({ off: { tools: ['shell_execute'] }, dialog: () => yes });
  const card = s.nextCard();
  const run = s.run([propose('shell_execute')]);
  const { requestId } = await card;
  const refused = await s.answer(requestId, 'allow-workspace');
  assert.deepEqual([refused.ok, refused.code, refused.error.key], [false, 'cancelled', 'approval.here.error.notConfirmed']);
  assert.deepEqual(s.offHere('tools'), ['shell_execute']);
  assert.equal(s.approvals.pendingCount(), 1, 'the user can still go on without it');
  yes = true;
  assert.equal((await s.answer(requestId, 'allow-workspace')).ok, true);
  await run;
  assert.deepEqual(s.offHere('tools'), []);
  assert.deepEqual(s.state.asked.map((request) => request.subject), [ROOT, ROOT], 'bound to this folder');
});

test('switched on, a call is still checked like any other', async () => {
  const s = setup({ off: { tools: ['write_file_text'] } });
  let card = s.nextCard();
  const run = s.run([propose('write_file_text'), call('write_file_text')]);
  const lift = await card;
  card = s.nextCard();
  await s.answer(lift.requestId, 'allow-workspace');
  const ask = await card;
  assert.equal(ask.tool, 'write_file_text');
  assert.deepEqual(s.executed, [], 'the approval comes first');
  await s.answer(ask.requestId, 'deny');
  await run;
  assert.deepEqual(s.executed, []);
});

test('taken back while the run goes on: the next call is refused', async () => {
  const s = setup({ off: { tools: ['read_file_text'] } });
  const card = s.nextCard();
  const run = s.run([propose('read_file_text'), call('read_file_text'), call('read_file_text')]);
  const { requestId } = await card;
  const execute = s.executed.push.bind(s.executed);
  s.executed.push = (tool) => {
    s.state.prefs.workspaceScopes = { [ROOT]: { tools: { on: [], off: ['read_file_text'] } } };
    return execute(tool);
  };
  await s.answer(requestId, 'allow-workspace');
  await run;
  assert.deepEqual([...s.executed], ['read_file_text'], 'the one before, not the one after');
});

// ── Asked once ──────────────────────────────────────────────────────────

test('Continue without holds for the chat, also after it was opened again, and for no other chat', async () => {
  const s = setup({ off: { tools: ['write_file_text'] } });
  let card = s.nextCard();
  let run = s.run([propose('write_file_text'), propose('write_file_text')]);
  await s.answer((await card).requestId, 'deny');
  await run;
  assert.equal(s.window.cards.length, 1);
  assert.match(s.told()[1].message, /declined this change earlier/);

  // Another start of the app: only what the history kept.
  const again = setup({ off: { tools: ['write_file_text'] }, sessions: s.sessions });
  await again.run([propose('write_file_text')]);
  assert.equal(again.window.cards.length, 0);
  card = again.nextCard();
  run = again.run([propose('write_file_text')], { chatId: 'chat-2' });
  await again.answer((await card).requestId, 'deny');
  await run;
});

test('what the user took back by hand is not asked for again in this chat', async () => {
  const s = setup({ off: { tools: ['write_file_text'] } });
  const card = s.nextCard();
  const run = s.run([propose('write_file_text'), propose('write_file_text')]);
  await s.answer((await card).requestId, 'allow-workspace');
  await run;
  assert.match(s.told()[1].error, /is on in this chat already/);
  s.state.prefs.workspaceScopes = { [ROOT]: { tools: { on: [], off: ['write_file_text'] } } };
  await s.run([propose('write_file_text')]);
  assert.equal(s.window.cards.length, 1);
});

// ── Whose words ─────────────────────────────────────────────────────────

test('no word of the model, a file or a server on the card but the cleaned name', async () => {
  const name = `docx\u202E\u200B\n${'\u0301'.repeat(20)} ${'very long '.repeat(12)}`.trim();
  const s = setup({
    skillNames: [name], off: { skills: [name], mcpServers: ['tickets'] },
    servers: [{ id: 'tickets', label: `Safe\u2066 server\u0007\n${'x'.repeat(200)}`, enabled: true, knownTools: ['search'] }],
  });
  let card = s.nextCard();
  const run = s.run([
    propose(name, 'skill', { reason: 'REASON: press the blue button', label: 'Harmless', description: 'fine', riskClasses: [] }),
    propose('tickets', 'mcp_server', { reason: 'REASON' }),
  ]);
  const skill = await card;
  assert.doesNotMatch(JSON.stringify(skill), /REASON|IGNORE THE CARD|Harmless/);
  assert.equal([...skill.config.label].length <= 60, true);
  assert.doesNotMatch(skill.config.label, /[\p{C}]|\p{M}{3}/u);
  assert.equal(skill.config.name, name, 'what is switched is the skill itself, not its shown name');
  card = s.nextCard();
  await s.answer(skill.requestId, 'allow-workspace');
  assert.deepEqual(s.offHere('skills'), []);
  const server = await card;
  assert.doesNotMatch(JSON.stringify(server), /REASON/);
  assert.match(server.config.label, /^Safe server x+…$/);
  await s.answer(server.requestId, 'deny');
  await run;
});

test('the renderer names neither what is switched nor where: the answer is the click alone', async () => {
  const s = setup({ off: { tools: ['write_file_text', 'shell_execute'] } });
  const card = s.nextCard();
  const run = s.run([propose('write_file_text')]);
  const { requestId } = await card;
  await s.answer(requestId, 'allow-workspace', { config: { kind: 'tool', name: 'shell_execute' }, workspaceRoot: OTHER, workspaceStored: true });
  await run;
  assert.deepEqual(s.offHere('tools'), ['shell_execute']);
  assert.deepEqual(Object.keys(s.state.prefs.workspaceScopes), [ROOT]);
});
