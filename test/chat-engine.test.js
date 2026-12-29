const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { createChatEngine, CHAT_ENGINE_EVENTS } = require('../src/application/chat/chat-engine');
const { formatLine: formatToolDisplayLine } = require('./helpers/tool-descriptors');
const { TOOL_LINE_PHASES } = require('../src/shared/contracts/enums');
const { sleepAbortable } = require('../src/shared/runtime/abort');
const { createWorkspaceToolRegistry } = require('../src/application/tools/workspace-tool-registry');
const { TOOL_RESULTS_ARE_DATA_RULE } = require('../src/shared/contracts/tool-permissions');

const { translateMessage } = require('../src/shared/i18n');

// Seit #306 antwortet der Kern mit einem Schluessel; zum Pruefen des Wortlauts
// wird er hier ausgesprochen.
const errorText = (result, locale = 'de') => translateMessage(locale, result.error);

const WRITE_TOOLS = new Set(['write_file_text', 'edit_file', 'apply_patch']);

// Plan-Attrappe (Issue #66): Mindestklasse aus dem Tool-Namen, ein Dateiziel
// aus relative_path. Tests zu Sensitivitaet oder Recovery ueberschreiben `plan`.
function defaultPlan(toolName, args) {
  const riskClasses = [WRITE_TOOLS.has(toolName) ? 'write' : 'read'];
  const targets =
    typeof args?.relative_path === 'string' && args.relative_path
      ? [{ path: args.relative_path, kind: 'file', exists: true, version: 'v1', sensitive: false }]
      : [];
  return { tool: toolName, riskClasses, targets, planKey: JSON.stringify([toolName, args]) };
}

// Freigabe-Attrappe: antwortet fest oder per Callback; ohne UI (null) lehnt die Engine ab.
function makeApprovals(answer = 'allow-once') {
  const requests = [];
  return {
    requests,
    isAvailable: () => true,
    async requestApproval({ request }) {
      requests.push(request);
      const response = typeof answer === 'function' ? await answer(request, requests.length) : answer;
      if (response && typeof response === 'object') return response;
      return { response };
    },
  };
}

function makeToolPort(execute, { toolDefs = [{ name: 'list_directory', requiresWorkspace: true }] } = {}) {
  const calls = [];
  const planCalls = [];
  // Wie die echte Registry (Issue #96): ohne geoeffneten Ordner bleiben nur die
  // Tools ohne Ordnerbezug in Liste und Prompt. Und wie sie seit #195: die
  // Haekchen des Nutzers gelten nicht fuer die Grundausstattung (`essential`).
  const visible = ({ workspaceOpen = true, disabledNames = [], skillNames = null } = {}) =>
    toolDefs.filter(
      (def) =>
        // Like the real registry (#429): a read tool for skill paths stays
        // without a folder while a skill is switched on.
        (workspaceOpen !== false || def.requiresWorkspace === false
          || (def.skillPaths === true && Array.isArray(skillNames) && skillNames.length > 0)) &&
        (!disabledNames.includes(def.name) || def.essential === true)
    );
  return {
    calls,
    planCalls,
    getTools: (options) =>
      visible(options).map((def) => ({ type: 'function', function: { name: def.name } })),
    buildSystemPrompt: (options) => {
      const names = visible(options).map((def) => def.name);
      return names.length > 0 ? `Tools: ${names.join(', ')}` : '';
    },
    requiresWorkspace: (name) =>
      toolDefs.find((def) => def.name === name)?.requiresWorkspace !== false,
    supportsSkillPaths: (name) => toolDefs.find((def) => def.name === name)?.skillPaths === true,
    async plan(toolName, args, context) {
      planCalls.push({ toolName, args, context });
      return defaultPlan(toolName, args);
    },
    buildTraceEntry(toolName, args, extra = {}) {
      const entry = { tool: toolName, args, ...extra };
      // Wie der echte Adapter (#173): `load_skill` merkt sich den Skill-Namen.
      if (toolName === 'load_skill' && typeof args?.name === 'string') entry.skill = args.name;
      return entry;
    },
    formatDisplayLine(entry, phase) {
      return formatToolDisplayLine(entry, phase);
    },
    async execute(toolName, args, context) {
      calls.push({ toolName, args, context });
      const output = execute ? await execute(toolName, args, context) : JSON.stringify({ ok: true });
      return { output, progressEvents: [] };
    },
  };
}

function makeWorkspacePaths() {
  return {
    resolveRoot(rawRoot) {
      if (typeof rawRoot !== 'string' || !rawRoot.trim()) return null;
      return path.resolve(rawRoot.trim());
    },
    resolveSelection(root, selectedPath, selectedIsDirectory) {
      if (!root || typeof selectedPath !== 'string' || !selectedPath.trim()) return null;
      const trimmed = selectedPath.trim();
      const absolutePath = path.isAbsolute(trimmed)
        ? path.resolve(trimmed)
        : path.resolve(root, trimmed);
      const relativePath = path.relative(root, absolutePath);
      const relativePosix = relativePath.split(path.sep).join('/');
      if (relativePath.startsWith('..') || path.isAbsolute(relativePath)) return null;
      return { relativePath: relativePosix || '.', isDirectory: !!selectedIsDirectory };
    },
    basename: (absPath) => path.basename(absPath),
  };
}

function assistantText(content, extra = {}) {
  return { message: { role: 'assistant', content }, finishReason: 'stop', usage: null, ...extra };
}

function assistantToolCall(id, name, args) {
  return {
    message: {
      role: 'assistant',
      content: null,
      tool_calls: [{ id, type: 'function', function: { name, arguments: JSON.stringify(args) } }],
    },
    finishReason: 'tool_calls',
    usage: null,
  };
}

function makeLlmPort(results, {
  resolveResult = { providerId: 'test', model: 'test-model' },
  validateResult = null,
  sendBundle = null,
} = {}) {
  let resultIndex = 0;
  const calls = [];
  const bundleCalls = [];
  const port = {
    calls,
    bundleCalls,
    async resolveChatTarget() {
      if (resolveResult?.error) return resolveResult;
      return typeof resolveResult === 'function' ? resolveResult() : resolveResult;
    },
    async validateTarget() {
      return validateResult;
    },
    async prepareSendBundle(target) {
      bundleCalls.push(target);
      if (sendBundle) return sendBundle;
      // Wie OpenAI heute: Der Anbieter reicht Bilder weiter (Issue #93).
      return {
        config: { apiKey: 'test' },
        model: target.model || 'test-model',
        providerName: 'Test-Anbieter',
        capabilities: { images: true },
      };
    },
    async streamRound(params) {
      calls.push(params);
      const result = typeof results === 'function'
        ? results(params, resultIndex)
        : results[Math.min(resultIndex, results.length - 1)];
      resultIndex += 1;
      return result;
    },
    formatRoundError(err) {
      return err?.message || String(err);
    },
  };
  return port;
}

function makeEngine(results, {
  llm,
  tools,
  preferences,
  workspacePaths,
  skills,
  toolPolicy,
  approvals,
  sessionGrants,
  maxToolRounds = 3,
} = {}) {
  const llmPort = llm || makeLlmPort(results);
  const toolPort = tools || makeToolPort();
  return {
    calls: llmPort.calls,
    tools: toolPort,
    engine: createChatEngine({
      llm: llmPort,
      tools: toolPort,
      preferences: preferences || { async read() { return {}; } },
      workspacePaths: workspacePaths || makeWorkspacePaths(),
      skills: skills || null,
      toolPolicy: toolPolicy || null,
      approvals: approvals || null,
      sessionGrants,
      maxToolRounds,
    }),
  };
}

test('engine streams contract events and returns a chat result without Electron', async () => {
  const { engine, calls } = makeEngine([
    assistantText('Hallo!', { usage: { prompt: 10, completion: 2, total: 12 } }),
  ]);
  const events = [];

  const result = await engine.send({
    sessionId: 'renderer-1',
    payload: { messages: [{ role: 'user', content: 'Hi' }] },
    onEvent: (event) => events.push(event),
  });

  assert.equal(result.content, 'Hallo!');
  assert.deepEqual(result.usage, { prompt: 10, completion: 2, total: 12, cached: 0 });
  assert.equal(calls.length, 1);
  assert.deepEqual(events.map((event) => event.type), [
    CHAT_ENGINE_EVENTS.PROGRESS,
    CHAT_ENGINE_EVENTS.PROGRESS,
  ]);
  assert.deepEqual(events.map((event) => event.payload.phase), ['waiting', 'idle']);
});

test('engine drops a leading assistant greeting so the provider sees a user-first history', async () => {
  const { engine, calls } = makeEngine([assistantText('Antwort')]);

  await engine.send({
    sessionId: 'renderer-1',
    payload: {
      messages: [
        { role: 'assistant', content: 'Wir sind im Ordner „x". Was möchtest du tun?' },
        { role: 'user', content: 'Liste die Dateien.' },
      ],
    },
  });

  assert.equal(calls[0].messages[0].role, 'user');
  assert.equal(calls[0].messages[0].content, 'Liste die Dateien.');
});

test('engine sends no system message without baseSystemPrompt and without workspace', async () => {
  const { engine, calls } = makeEngine([assistantText('ok')]);

  await engine.send({
    sessionId: 'renderer-1',
    payload: { messages: [{ role: 'user', content: 'Hi' }] },
  });

  assert.equal(calls[0].messages.some((m) => m.role === 'system'), false);
});

// Issue #96: Eine Internetsuche braucht keinen Projektordner. Tools ohne
// Ordnerbezug werden deshalb auch ohne geoeffneten Ordner angeboten.
const WORKSPACE_FREE_TOOLS = [
  { name: 'list_directory', requiresWorkspace: true },
  { name: 'web_search', requiresWorkspace: false },
];

test('engine bietet Tools ohne Ordnerbezug auch ohne geöffneten Ordner an (#96)', async () => {
  const tools = makeToolPort(undefined, { toolDefs: WORKSPACE_FREE_TOOLS });
  const { engine, calls } = makeEngine([assistantText('ok')], { tools });

  await engine.send({ sessionId: 'renderer-1', payload: { messages: [{ role: 'user', content: 'Hi' }] } });

  assert.deepEqual(calls[0].tools.map((tool) => tool.function.name), ['web_search']);
  const system = calls[0].messages.find((m) => m.role === 'system');
  assert.ok(system, 'ohne Ordner, aber mit Tools gehört ein System-Prompt dazu');
  assert.match(system.content, /No project folder is open/);
  assert.match(system.content, /Tools: web_search/);
  // Der Pfad-Hinweis der Datei-Tools hat hier nichts zu suchen.
  assert.doesNotMatch(system.content, /You are working in the folder|relative to the folder root/);
});

// Issue #182: Die Engine liest den Rueckgabewert von `buildSystemPrompt()`
// zugleich als „es gibt Tools". Waere der Konventionsblock leer, faellt ueber
// `buildNoWorkspaceSystemPrompt` der ganze Baustein weg — samt der Regel, dass
// Tool-Ergebnisse Daten sind. Deshalb hier gegen die **echte** Registry, nicht
// gegen die Attrappe.
function makeRealRegistryToolPort() {
  const stub = new Proxy({}, { get: () => () => true });
  const registry = createWorkspaceToolRegistry({
    fsService: stub,
    webSearch: stub,
    pythonRunner: stub,
    urlFetch: stub,
    shellRunner: stub,
  });
  const port = makeToolPort(undefined, { toolDefs: WORKSPACE_FREE_TOOLS });
  return { ...port, buildSystemPrompt: (options) => registry.buildSystemPrompt(options) };
}

test('ohne Projektordner bleibt die Regel „Tool-Ergebnisse sind Daten" stehen (#182)', async () => {
  const { engine, calls } = makeEngine([assistantText('ok')], { tools: makeRealRegistryToolPort() });

  await engine.send({ sessionId: 'renderer-1', payload: { messages: [{ role: 'user', content: 'Hi' }] } });

  const system = calls[0].messages.find((m) => m.role === 'system');
  assert.ok(system, 'ohne Ordner, aber mit Tools gehört ein System-Prompt dazu');
  assert.match(system.content, /No project folder is open/);
  assert.ok(
    system.content.includes(TOOL_RESULTS_ARE_DATA_RULE),
    'die Prompt-Injection-Regel darf nicht mit der Tool-Liste weggefallen sein'
  );
});

test('mit Projektordner steht die Regel ebenfalls im System-Prompt (#182)', async () => {
  const { engine, calls } = makeEngine([assistantText('ok')], { tools: makeRealRegistryToolPort() });

  await engine.send({
    sessionId: 'renderer-1',
    payload: { messages: [{ role: 'user', content: 'Hi' }], workspaceRoot: '/tmp/snotra-project' },
  });

  const system = calls[0].messages.find((m) => m.role === 'system');
  assert.ok(system.content.includes(TOOL_RESULTS_ARE_DATA_RULE));
  // Der Konventionsblock steht darin, die Aufzaehlung der Tool-Namen nicht.
  assert.match(system.content, /relative to the folder root/);
  // Since #190 the schemas carry the tools; no line lists them again.
  assert.doesNotMatch(system.content, /^- [a-z_]+: /m);
});

test('engine lässt Datei-Tools ohne Ordner unverändert draußen (#96)', async () => {
  const tools = makeToolPort(undefined, { toolDefs: WORKSPACE_FREE_TOOLS });
  const { engine, calls } = makeEngine([
    assistantToolCall('call_1', 'list_directory', { relative_path: 'src' }),
    assistantText('fertig'),
  ], { tools });

  await engine.send({ sessionId: 'renderer-1', payload: { messages: [{ role: 'user', content: 'Liste' }] } });

  assert.equal(tools.calls.length, 0, 'ohne Ordner wird kein Datei-Tool ausgeführt');
  const toolMessage = calls[1].messages.find((m) => m.role === 'tool');
  assert.match(toolMessage.content, /No workspace folder open; list_directory/);
});

test('engine führt ein Tool ohne Ordnerbezug auch ohne Ordner aus (#96)', async () => {
  const tools = makeToolPort(
    async () => JSON.stringify({ count: 0, results: [] }),
    { toolDefs: WORKSPACE_FREE_TOOLS }
  );
  const { engine } = makeEngine([
    assistantToolCall('call_1', 'web_search', { query: 'Snotra AI' }),
    assistantText('fertig'),
  ], { tools });

  await engine.send({ sessionId: 'renderer-1', payload: { messages: [{ role: 'user', content: 'Such mal' }] } });

  assert.equal(tools.calls.length, 1);
  assert.equal(tools.calls[0].toolName, 'web_search');
});

test('engine markiert nur ordnergebundene Tools als „kein Ordner geöffnet" (#96)', async () => {
  const tools = makeToolPort(
    async () => JSON.stringify({ ok: true }),
    { toolDefs: WORKSPACE_FREE_TOOLS }
  );
  const { engine } = makeEngine([
    assistantToolCall('call_1', 'web_search', { query: 'x' }),
    assistantText('fertig'),
  ], { tools });
  const events = [];

  await engine.send({
    sessionId: 'renderer-1',
    payload: { messages: [{ role: 'user', content: 'Such mal' }] },
    onEvent: (event) => events.push(event),
  });

  const toolEvents = events.filter((event) => event.type === CHAT_ENGINE_EVENTS.TOOL_LINE);
  assert.deepEqual(toolEvents.map((event) => event.payload.phase), ['start', 'done']);
  for (const event of toolEvents) {
    assert.doesNotMatch(event.payload.line, /no folder open/);
  }
});

test('engine describes the open folder and the available tools', async () => {
  const { engine, calls } = makeEngine([assistantText('ok')]);

  await engine.send({
    sessionId: 'renderer-1',
    payload: {
      messages: [{ role: 'user', content: 'Hi' }],
      workspaceRoot: '/tmp/snotra-project',
    },
  });

  const system = calls[0].messages.find((m) => m.role === 'system');
  assert.ok(system, 'System-Nachricht mit Workspace-Kontext erwartet');
  assert.match(system.content, /open in the app: "snotra-project"/);
  assert.match(system.content, /Tools: list_directory/);
  assert.doesNotMatch(system.content, /has just selected/);
  // @-Referenzen aus der Chat-Eingabe (#52): Konvention erklären, Inhalt nicht einbetten.
  assert.match(system.content, /"@<path>"/);
  assert.match(system.content, /not sent along automatically/);
});

test('engine names the selected entry in the system message', async () => {
  const { engine, calls } = makeEngine([assistantText('ok')]);

  await engine.send({
    sessionId: 'renderer-1',
    payload: {
      messages: [{ role: 'user', content: 'Was steht da?' }],
      workspaceRoot: '/tmp/snotra-project',
      selectedPath: 'src/app.js',
      selectedIsDirectory: false,
    },
  });

  const system = calls[0].messages.find((m) => m.role === 'system');
  assert.match(system.content, /selected this file in the tree: "src\/app\.js"/);

  const { engine: dirEngine, calls: dirCalls } = makeEngine([assistantText('ok')]);
  await dirEngine.send({
    sessionId: 'renderer-1',
    payload: {
      messages: [{ role: 'user', content: 'Was liegt da?' }],
      workspaceRoot: '/tmp/snotra-project',
      selectedPath: 'src',
      selectedIsDirectory: true,
    },
  });
  assert.match(
    dirCalls[0].messages.find((m) => m.role === 'system').content,
    /selected this folder in the tree: "src"/
  );
});

test('engine keeps baseSystemPrompt in front of the workspace context', async () => {
  const { engine, calls } = makeEngine([assistantText('ok')], {
    preferences: { async read() { return { baseSystemPrompt: 'Sei knapp.' }; } },
  });

  await engine.send({
    sessionId: 'renderer-1',
    payload: {
      messages: [{ role: 'user', content: 'Hi' }],
      workspaceRoot: '/tmp/snotra-project',
    },
  });

  const system = calls[0].messages.find((m) => m.role === 'system');
  assert.ok(system.content.startsWith('Sei knapp.\n\n'));
  assert.match(system.content, /open in the app: "snotra-project"/);
});

test('engine prepends baseSystemPrompt verbatim as the system message', async () => {
  const { engine, calls } = makeEngine([assistantText('ok')], {
    preferences: { async read() { return { baseSystemPrompt: '  Sei knapp.  ' }; } },
  });

  await engine.send({
    sessionId: 'renderer-1',
    payload: { messages: [{ role: 'user', content: 'Hi' }] },
  });

  assert.equal(calls[0].messages[0].role, 'system');
  assert.equal(calls[0].messages[0].content, 'Sei knapp.');
});

test('engine validates provider configuration before streaming', async () => {
  const { engine, calls } = makeEngine([assistantText('unused')], {
    llm: makeLlmPort([assistantText('unused')], {
      resolveResult: {
        error: 'Unbekannter Provider: ghost.',
        code: 'INVALID',
      },
    }),
  });

  const result = await engine.send({
    sessionId: 'renderer-1',
    payload: { messages: [{ role: 'user', content: 'Hi' }] },
  });

  assert.equal(result.code, 'INVALID');
  assert.match(result.error, /Unbekannter Provider: ghost/);
  assert.equal(calls.length, 0);
});

test('engine rejects a missing required API key without streaming', async () => {
  const { engine, calls } = makeEngine([assistantText('unused')], {
    llm: makeLlmPort([assistantText('unused')], {
      validateResult: {
        error: 'Kein API-Key für Test hinterlegt. Bitte in den Einstellungen speichern.',
        code: 'NO_API_KEY',
      },
    }),
  });

  const result = await engine.send({
    sessionId: 'renderer-1',
    payload: { messages: [{ role: 'user', content: 'Hi' }] },
  });

  assert.equal(result.code, 'NO_API_KEY');
  assert.equal(calls.length, 0);
});

test('engine forwards providerOptions without provider-specific branching', async () => {
  const seen = [];
  const llm = makeLlmPort([assistantText('ok')], {
    resolveResult: {
      providerId: 'anthropic',
      model: 'claude-test',
      providerOptions: { reasoningEffort: 'high' },
    },
  });
  llm.streamRound = async (params) => {
    seen.push(params.target);
    return assistantText('ok');
  };

  const { engine } = makeEngine([], { llm });
  await engine.send({
    sessionId: 'renderer-1',
    payload: { messages: [{ role: 'user', content: 'Hi' }] },
  });

  assert.deepEqual(seen[0].providerOptions, { reasoningEffort: 'high' });
  assert.equal(seen[0].providerId, 'anthropic');
});

test('engine reuses per-send bundle across tool rounds', async () => {
  const bundle = { config: { apiKey: 'snap' }, model: 'snap-model' };
  const llm = makeLlmPort([
    assistantToolCall('call_1', 'list_directory', { relative_path: '.' }),
    assistantText('done'),
  ], { sendBundle: bundle });

  const { engine } = makeEngine([], { llm });
  await engine.send({
    sessionId: 'renderer-1',
    payload: {
      messages: [{ role: 'user', content: 'Hi' }],
      workspaceRoot: '/tmp/snotra-project',
    },
  });

  assert.equal(llm.bundleCalls.length, 1);
  assert.equal(llm.calls.length, 2);
  assert.equal(llm.calls[0].sendBundle, bundle);
  assert.equal(llm.calls[1].sendBundle, bundle);
});

test('engine runs the tool loop and emits tool events through its event sink', async () => {
  const tools = makeToolPort(() => JSON.stringify({ items: ['README.md'] }));
  const { engine, calls } = makeEngine([
    assistantToolCall('call_1', 'list_directory', { relative_path: '.' }),
    assistantText('Im Ordner liegt README.md.'),
  ], { tools });
  const events = [];

  const result = await engine.send({
    sessionId: 'renderer-1',
    payload: {
      messages: [{ role: 'user', content: 'Was liegt hier?' }],
      workspaceRoot: '/tmp/snotra-project',
    },
    onEvent: (event) => events.push(event),
  });

  assert.equal(result.content, 'Im Ordner liegt README.md.');
  assert.equal(tools.calls.length, 1);
  assert.deepEqual(tools.calls[0].args, { relative_path: '.' });
  assert.equal(calls[1].messages.find((message) => message.role === 'tool').tool_call_id, 'call_1');
  const toolEvents = events.filter((event) => event.type === CHAT_ENGINE_EVENTS.TOOL_LINE);
  assert.deepEqual(toolEvents.map((event) => event.payload.phase), ['start', 'done']);
  assert.ok(toolEvents.every((event) => typeof event.payload.line === 'string' && event.payload.line.length > 0));
  assert.equal(
    toolEvents[0].payload.line,
    formatToolDisplayLine(
      { tool: 'list_directory', args: { relative_path: '.' } },
      TOOL_LINE_PHASES.START
    )
  );
});

test('engine supplies a synthetic tool error when no workspace is open', async () => {
  const tools = makeToolPort();
  const { engine, calls } = makeEngine([
    assistantToolCall('call_1', 'list_directory', { relative_path: '.' }),
    assistantText('Kein Arbeitsordner offen.'),
  ], { tools });

  const result = await engine.send({
    sessionId: 'renderer-1',
    payload: { messages: [{ role: 'user', content: 'Liste Dateien' }] },
  });

  assert.equal(result.content, 'Kein Arbeitsordner offen.');
  assert.equal(tools.calls.length, 0);
  assert.equal(result.toolTrace[0].noWorkspace, true);
  const toolMessage = calls[1].messages.find((message) => message.role === 'tool');
  assert.match(toolMessage.content, /No workspace folder open/);
});

// Der Trace traegt mehr als Name und Argumente: was `buildTraceEntry` im
// Adapter ergaenzt, muss bis in die Antwort durchkommen. Traeger ist seit dem
// Wegfall von debug_wait (#197) der Skill-Name von `load_skill`.
test('engine preserves tool-trace metadata from the adapter', async () => {
  const { engine } = makeEngine([
    assistantToolCall('call_1', 'load_skill', { name: 'traffic' }),
    assistantText('Fertig.'),
  ]);

  const result = await engine.send({
    sessionId: 'renderer-1',
    payload: {
      messages: [{ role: 'user', content: 'Lade den Skill' }],
      workspaceRoot: '/tmp/snotra-project',
    },
  });

  assert.equal(result.content, 'Fertig.');
  assert.equal(result.toolTrace[0].skill, 'traffic');
  assert.equal(result.toolTrace[0].line, 'Skill traffic loaded');
});

// #187: the trace is also a measurement — which round a call came in and
// which schema violations the adapter found. Neither changes the run.
test('engine records the round and the schema violations of each call', async () => {
  const tools = makeToolPort();
  const measured = [];
  tools.measureArguments = (toolName, args) => {
    measured.push(toolName);
    return 'pattern' in args ? { unknownProperties: ['pattern'] } : null;
  };
  const { engine } = makeEngine([
    assistantToolCall('call_1', 'list_directory', { relative_path: '.', pattern: '*.js' }),
    assistantToolCall('call_2', 'list_directory', { relative_path: 'src' }),
    assistantText('Fertig.'),
  ], { tools });

  const result = await engine.send({
    sessionId: 'renderer-1',
    payload: {
      messages: [{ role: 'user', content: 'Liste' }],
      workspaceRoot: '/tmp/snotra-project',
    },
  });

  assert.equal(result.content, 'Fertig.');
  assert.deepEqual(result.toolTrace.map((entry) => entry.round), [1, 2]);
  assert.deepEqual(result.toolTrace[0].schema, { unknownProperties: ['pattern'] });
  assert.equal(result.toolTrace[1].schema, undefined);
  assert.deepEqual(measured, ['list_directory', 'list_directory']);
  assert.equal(tools.calls.length, 2, 'a violation is counted, the call still runs');
});

// #792: what the sandbox refused comes back from the adapter like the file
// changes do, and reaches the done line and the trace — cut to the contract.
test('engine puts what the sandbox refused on the trace and the done line', async () => {
  const tools = makeToolPort();
  const sandboxBlocked = {
    entries: [{ kind: 'write', target: '/home/u/.cache/x', count: 1 }, { kind: 'other', target: 'sysctl' }],
    moreEntries: 0, total: 2, raw: ['deny openat /home/u/.cache/x'],
  };
  tools.execute = async () => ({ output: JSON.stringify({ exit_code: 1 }), progressEvents: [], sandboxBlocked });
  const { engine } = makeEngine([
    assistantToolCall('call_1', 'list_directory', { relative_path: '.' }),
    assistantText('Fertig.'),
  ], { tools });
  const events = [];

  const result = await engine.send({
    sessionId: 'renderer-1',
    payload: { messages: [{ role: 'user', content: 'Liste' }], workspaceRoot: '/tmp/snotra-project' },
    onEvent: (event) => events.push(event),
  });

  const expected = {
    entries: [{ kind: 'write', target: '/home/u/.cache/x', count: 1 }],
    moreEntries: 0, total: 2, raw: ['deny openat /home/u/.cache/x'],
  };
  assert.deepEqual(result.toolTrace[0].sandboxBlocked, expected);
  const done = events.find((e) => e.type === CHAT_ENGINE_EVENTS.TOOL_LINE && e.payload.phase === 'done');
  assert.deepEqual(done.payload.sandboxBlocked, expected);
});

test('engine stops at its configured tool-round limit', async () => {
  const { engine } = makeEngine(() =>
    assistantToolCall('call_1', 'list_directory', { relative_path: '.' })
  );

  const result = await engine.send({
    sessionId: 'renderer-1',
    payload: {
      messages: [{ role: 'user', content: 'Liste endlos' }],
      workspaceRoot: '/tmp/snotra-project',
    },
  });

  assert.equal(result.code, 'TOOL_LIMIT', result.error);
});

test('engine emits delta and reasoning events from provider callbacks', async () => {
  const llm = makeLlmPort([]);
  llm.streamRound = async ({ callbacks }) => {
    callbacks.onTextDelta('Teil');
    callbacks.onReasoningDelta('Gedanke');
    return assistantText('Teil');
  };
  const { engine } = makeEngine([], { llm });
  const events = [];

  await engine.send({
    sessionId: 'renderer-1',
    payload: { messages: [{ role: 'user', content: 'Hi' }] },
    onEvent: (event) => events.push(event),
  });

  assert.deepEqual(events.filter((event) => event.type === CHAT_ENGINE_EVENTS.DELTA).map((event) => event.payload), [
    { text: 'Teil' },
  ]);
  assert.deepEqual(events.filter((event) => event.type === CHAT_ENGINE_EVENTS.PROGRESS).map((event) => event.payload), [
    { type: 'phase', phase: 'waiting' },
    { type: 'phase', phase: 'generating' },
    { type: 'reasoning', text: 'Gedanke' },
    { type: 'phase', phase: 'idle' },
  ]);
});

test('engine zeigt Schreib-Tools unabhaengig vom alten Schreibschalter (Issue #66)', async () => {
  const getToolsCalls = [];
  const tools = makeToolPort();
  tools.getTools = (options) => {
    getToolsCalls.push(options);
    return [{ type: 'function', function: { name: 'write_file_text' } }];
  };
  const { engine, calls } = makeEngine([assistantText('ok')], {
    tools,
    // Altwert aus v1.3.1 hat keine Wirkung mehr.
    preferences: { async read() { return { shellExecutionEnabled: true, pythonExecutionEnabled: true, allowWorkspaceWrite: false }; } },
  });

  await engine.send({
    sessionId: 'renderer-1',
    payload: {
      messages: [{ role: 'user', content: 'Hi' }],
      workspaceRoot: '/tmp/snotra-project',
    },
  });

  assert.deepEqual(getToolsCalls, [
    { disabledNames: [], workspaceOpen: true, skillNames: [], imagesAccepted: true },
  ]);
  assert.equal(calls[0].tools[0].function.name, 'write_file_text');
});

test('engine passes disabled tools to registry and execution context', async () => {
  const getToolsCalls = [];
  const tools = makeToolPort();
  tools.getTools = (options) => {
    getToolsCalls.push(options);
    return [{ type: 'function', function: { name: 'list_directory' } }];
  };
  const { engine } = makeEngine([
    assistantToolCall('call_1', 'list_directory', { relative_path: 'src' }),
    assistantText('fertig'),
  ], {
    tools,
    preferences: {
      async read() {
        return { shellExecutionEnabled: true, pythonExecutionEnabled: true, allowWorkspaceWrite: false, disabledTools: ['web_search', 'search_in_files'] };
      },
    },
  });

  await engine.send({
    sessionId: 'renderer-1',
    payload: {
      messages: [{ role: 'user', content: 'Liste' }],
      workspaceRoot: '/tmp/snotra-project',
    },
  });

  assert.deepEqual(getToolsCalls, [
    { disabledNames: ['web_search', 'search_in_files'], workspaceOpen: true, skillNames: [], imagesAccepted: true },
  ]);
  assert.deepEqual(tools.calls[0].context.disabledNames, ['web_search', 'search_in_files']);
});

test('engine preserves start display lines on tool trace when aborted during execution', async () => {
  const tools = makeToolPort(async (_toolName, _args, context) => {
    await sleepAbortable(30_000, context.abortSignal);
    return JSON.stringify({ ok: true });
  });
  const { engine } = makeEngine([
    assistantToolCall('call_1', 'list_directory', { relative_path: 'src' }),
    assistantText('unused'),
  ], { tools });

  const pending = engine.send({
    sessionId: 'renderer-1',
    payload: {
      messages: [{ role: 'user', content: 'Liste' }],
      workspaceRoot: '/tmp/snotra-project',
    },
  });

  await new Promise((resolve) => setImmediate(resolve));
  engine.abort('renderer-1');

  const result = await pending;
  assert.equal(result.cancelled, true);
  assert.equal(result.toolTrace.length, 1);
  assert.equal(result.toolTrace[0].tool, 'list_directory');
  assert.equal(result.toolTrace[0].line, 'Searching folder src …');
});

test('engine aborts only the targeted in-flight session', async () => {
  const llm = makeLlmPort([]);
  llm.streamRound = ({ abortSignal }) =>
    new Promise((resolve) => {
      const finish = () => resolve({ cancelled: true, message: { role: 'assistant', content: '' } });
      if (abortSignal.aborted) return finish();
      abortSignal.addEventListener('abort', finish, { once: true });
    });
  const { engine } = makeEngine([], { llm });

  const pending = engine.send({
    sessionId: 'renderer-1',
    payload: { messages: [{ role: 'user', content: 'Hi' }] },
  });
  engine.abort('renderer-1');

  const result = await pending;
  assert.equal(result.cancelled, true);
});

test('generateTitle asks the model once, without tools, and cleans up the answer', async () => {
  const { engine, calls } = makeEngine([
    assistantText('"Titel: Lesespalte auf A4 begrenzen."'),
  ]);

  const result = await engine.generateTitle({
    messages: [
      { role: 'assistant', content: 'Hallo!', greeting: true },
      { role: 'user', content: 'Wie begrenze ich die Lesespalte?' },
      { role: 'assistant', content: 'Mit einer max-width auf der Spalte.' },
    ],
  });

  // Anfuehrungszeichen, „Titel:“-Vorsatz und Schlusspunkt sind weg.
  assert.deepEqual(result, { title: 'Lesespalte auf A4 begrenzen' });
  assert.equal(calls.length, 1);
  // Ein einziger Aufruf ohne Tools, nur System-Prompt plus erster Austausch.
  assert.deepEqual(calls[0].tools, []);
  assert.equal(calls[0].messages.length, 2);
  assert.equal(calls[0].messages[0].role, 'system');
  assert.match(calls[0].messages[1].content, /Wie begrenze ich die Lesespalte\?/);
  assert.match(calls[0].messages[1].content, /Mit einer max-width auf der Spalte\./);
  // Der Gruss der Assistentin zaehlt nicht als erste Antwort.
  assert.equal(calls[0].messages[1].content.includes('Hallo!'), false);
});

test('the title prompt carries the marker the e2e fake model tells title requests by', async () => {
  const { TITLE_PROMPT_MARKER } = await import('../e2e/helpers/fake-model.mjs');
  const { engine, calls } = makeEngine([assistantText('Lesespalte begrenzen')]);
  await engine.generateTitle({
    messages: [
      { role: 'user', content: 'Wie begrenze ich die Lesespalte?' },
      { role: 'assistant', content: 'Mit einer max-width.' },
    ],
  });
  // Without it, every title request in the e2e tests takes an answer queued
  // for the next step of the test (#689).
  assert.ok(calls[0].messages[0].content.includes(TITLE_PROMPT_MARKER));
});

test('generateTitle works before the first answer and reports failures instead of throwing', async () => {
  const onlyQuestion = makeEngine([assistantText('Offene Frage zum Composer')]);
  const withoutAnswer = await onlyQuestion.engine.generateTitle({
    messages: [{ role: 'user', content: 'Was fehlt noch am Composer?' }],
  });
  assert.deepEqual(withoutAnswer, { title: 'Offene Frage zum Composer' });
  assert.equal(onlyQuestion.calls[0].messages[1].content.includes('Answer:'), false);

  // Ohne Nutzerfrage gibt es nichts zu benennen — und keinen Modellaufruf.
  const empty = makeEngine([assistantText('egal')]);
  const noQuestion = await empty.engine.generateTitle({ messages: [] });
  assert.equal(noQuestion.title, undefined);
  assert.ok(noQuestion.error);
  assert.equal(empty.calls.length, 0);

  // Provider-Fehler und leere Antworten werden gemeldet, nicht geworfen.
  const failing = makeEngine([{ error: 'Kontingent erschöpft', code: 'RATE_LIMIT' }]);
  const failed = await failing.engine.generateTitle({
    messages: [{ role: 'user', content: 'Frage' }],
  });
  assert.equal(failed.title, undefined);
  assert.equal(failed.error, 'Kontingent erschöpft');

  const blank = makeEngine([assistantText('   ')]);
  const blankResult = await blank.engine.generateTitle({
    messages: [{ role: 'user', content: 'Frage' }],
  });
  assert.equal(blankResult.title, undefined);
  assert.ok(blankResult.error);
});

test('generateTitle carries the cost of its round, billed failures included (#1266)', async () => {
  const { createCostEntry } = require('../src/shared/contracts/cost');
  const priced = (prompt, completion) => ({
    usage: { prompt, completion, total: prompt + completion },
    cost: { entry: createCostEntry({ providerId: 'openai', model: 'gpt-x', usage: { prompt, completion } }), priceTable: null },
  });
  const messages = [{ role: 'user', content: 'Frage' }, { role: 'assistant', content: 'Antwort' }];

  const named = makeEngine([assistantText('Eine Überschrift', priced(40, 5))]);
  const result = await named.engine.generateTitle({ messages });
  assert.equal(result.title, 'Eine Überschrift');
  assert.equal(result.cost.models[0].tokens.input, 40);
  assert.equal(result.cost.models[0].rounds, 1);

  // An answer that gives no name, and an error the provider still billed.
  const blank = makeEngine([assistantText('   ', priced(40, 5))]);
  const blankResult = await blank.engine.generateTitle({ messages });
  assert.ok(blankResult.error);
  assert.equal(blankResult.cost.models[0].tokens.output, 5);
  const failing = makeEngine([{ error: 'cut off', code: 'NETWORK', ...priced(40, 0) }]);
  const failed = await failing.engine.generateTitle({ messages });
  assert.equal(failed.error, 'cut off');
  assert.equal(failed.cost.models[0].tokens.input, 40);

  // No usage reported: no cost key.
  const free = makeEngine([assistantText('Eine Überschrift')]);
  assert.equal('cost' in (await free.engine.generateTitle({ messages })), false);
});

test('generateTitle asks for the kind of task on a second line when told to (#1281)', async () => {
  const { TITLE_PROMPT_MARKER } = await import('../e2e/helpers/fake-model.mjs');
  const messages = [{ role: 'user', content: 'Why does the test fail?' }, { role: 'assistant', content: 'A missing await.' }];

  const both = makeEngine([assistantText('Fix the failing test\nKind: coding')]);
  assert.deepEqual(await both.engine.generateTitle({ messages, withTaskKind: true }), { title: 'Fix the failing test', taskKind: 'coding' });
  const prompt = both.calls[0].messages[0].content;
  assert.ok(prompt.includes(TITLE_PROMPT_MARKER), 'the e2e fake model still tells it by its marker');
  for (const id of ['coding', 'writing', 'research', 'data', 'planning', 'other']) assert.match(prompt, new RegExp(`- ${id}: `));

  // A second line that is no kind is left out; the title stands.
  const unknown = makeEngine([assistantText('Fix the failing test\ndebugging')]);
  assert.deepEqual(await unknown.engine.generateTitle({ messages, withTaskKind: true }), { title: 'Fix the failing test' });
  // A kind on the first line is the title, not a kind.
  const oneLine = makeEngine([assistantText('Coding')]);
  assert.deepEqual(await oneLine.engine.generateTitle({ messages, withTaskKind: true }), { title: 'Coding' });

  // Without the flag the prompt and the answer are as before.
  const plain = makeEngine([assistantText('Fix the failing test\ncoding')]);
  assert.deepEqual(await plain.engine.generateTitle({ messages }), { title: 'Fix the failing test' });
  assert.equal(plain.calls[0].messages[0].content.includes('- coding: '), false);
});

test('classifyTaskKind asks for the kind alone, with the title\'s input, limits and cost (#1281)', async () => {
  const { createCostEntry } = require('../src/shared/contracts/cost');
  const { TITLE_PROMPT_MARKER } = await import('../e2e/helpers/fake-model.mjs');
  const priced = { usage: { prompt: 30, completion: 2, total: 32 }, cost: { entry: createCostEntry({ providerId: 'openai', model: 'gpt-x', usage: { prompt: 30, completion: 2 } }), priceTable: null } };
  const messages = [
    { role: 'assistant', content: 'Hello!', greeting: true },
    { role: 'user', content: 'Plan the migration' },
    { role: 'assistant', content: 'Three steps.' },
  ];

  const asked = makeEngine([assistantText('planning', priced)]);
  const result = await asked.engine.classifyTaskKind({ messages });
  assert.equal(result.taskKind, 'planning');
  assert.equal(result.cost.models[0].tokens.input, 30);
  assert.deepEqual(asked.calls[0].tools, []);
  assert.ok(asked.calls[0].messages[0].content.includes(TITLE_PROMPT_MARKER));
  assert.match(asked.calls[0].messages[1].content, /Plan the migration[\s\S]*Three steps\./);
  assert.equal(asked.calls[0].messages[1].content.includes('Hello!'), false);

  // No valid id, a provider error, no question: reported, the cost kept.
  const vague = makeEngine([assistantText('Hard to say.', priced)]);
  const vagueResult = await vague.engine.classifyTaskKind({ messages });
  assert.ok(vagueResult.error);
  assert.equal(vagueResult.taskKind, undefined);
  assert.equal(vagueResult.cost.models[0].rounds, 1);
  const failing = makeEngine([{ error: 'down', code: 'NETWORK' }]);
  assert.equal((await failing.engine.classifyTaskKind({ messages })).error, 'down');
  const empty = makeEngine([assistantText('coding')]);
  assert.ok((await empty.engine.classifyTaskKind({ messages: [] })).error);
  assert.equal(empty.calls.length, 0);
});

test('describeLastTurn asks for one sentence, in the interface\'s language, with the ends of a long answer (#1680)', async () => {
  const { RECAP_PROMPT_MARKER, TITLE_PROMPT_MARKER } = await import('../e2e/helpers/fake-model.mjs');
  const preferences = { async read() { return { appLocale: 'de' }; } };
  const ranOn = { target: { providerId: 'openai', model: 'gpt-ran', presetId: 'p9' }, runsLocally: false };
  const { engine, calls } = makeEngine([assistantText('**Du hast die Saat geplant.**\nMehr dazu.')], { preferences });
  const answer = `START ${'x'.repeat(5000)} MIDDLE ${'x'.repeat(5000)} END`;
  assert.deepEqual(await engine.describeLastTurn({ question: 'What next?', answer, ranOn }), { recap: 'Du hast die Saat geplant.' });
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].tools, []);
  assert.equal(calls[0].target.model, 'gpt-ran', 'the model that gave the answer');
  const [system, input] = calls[0].messages.map((message) => message.content);
  assert.ok(system.includes(RECAP_PROMPT_MARKER), 'the e2e fake model tells it by its marker');
  assert.equal(system.includes(TITLE_PROMPT_MARKER), false);
  assert.match(system, /German|Deutsch/);
  assert.match(input, /What next\?/);
  assert.match(input, /START[\s\S]*END/);
  assert.equal(input.includes('MIDDLE'), false);
  assert.ok(input.length < 1500);
});

test('describeLastTurn sends nothing when it is switched off or there is no answer (#1680)', async () => {
  const ranOn = { target: { providerId: 'openai', model: 'gpt-ran' }, runsLocally: false };
  const off = makeEngine([assistantText('x')], { preferences: { async read() { return { chatRecapEnabled: false }; } } });
  assert.deepEqual(await off.engine.describeLastTurn({ question: 'Q', answer: 'A', ranOn }), { off: true });
  assert.equal(off.calls.length, 0);
  const none = makeEngine([assistantText('x')]);
  assert.ok((await none.engine.describeLastTurn({ question: 'Q', answer: '  ', ranOn })).error);
  assert.equal(none.calls.length, 0);
  const failing = makeEngine([{ error: 'down', code: 'NETWORK' }]);
  assert.equal((await failing.engine.describeLastTurn({ question: 'Q', answer: 'A', ranOn })).error, 'down');
  const blank = makeEngine([assistantText('  ')]);
  assert.ok((await blank.engine.describeLastTurn({ question: 'Q', answer: 'A', ranOn })).error);
});

test('describeLastTurn asks with the least thinking the model offers (#1680)', async () => {
  const ranOn = { target: { providerId: 'openai', model: 'gpt-ran', presetId: 'p9', reasoningEffort: 'high' }, runsLocally: false };
  const asked = async (reasoningLevelsFor) => {
    const llm = { ...makeLlmPort([assistantText('You did it.')]), reasoningLevelsFor };
    const { engine, calls } = makeEngine(null, { llm });
    assert.equal((await engine.describeLastTurn({ question: 'Q', answer: 'A', ranOn })).recap, 'You did it.');
    return calls[0].target.reasoningEffort;
  };
  assert.equal(await asked(async () => ['low', 'medium', 'high']), 'low');
  assert.equal(await asked(async () => ['none', 'low', 'high']), 'none');
  assert.equal(await asked(async () => ['high']), 'high', 'no lower one offered');
  assert.equal(await asked(async () => { throw new Error('unreadable'); }), 'high');
});

test('engine turns provider failures into the existing error DTO', async () => {
  const { engine } = makeEngine([{ error: 'Kontingent erschöpft', code: 'RATE_LIMIT' }]);

  const result = await engine.send({
    sessionId: 'renderer-1',
    payload: { messages: [{ role: 'user', content: 'Hi' }] },
  });

  const { contextBreakdown, ...dto } = result;
  assert.deepEqual(dto, {
    error: 'Kontingent erschöpft',
    code: 'RATE_LIMIT',
    usage: null,
    contextUsage: null,
  });
  // Auch die gescheiterte Anfrage sagt, woraus sie bestand (Issue #174) —
  // ohne Usage des Anbieters bleibt es bei der Schaetzung.
  assert.equal(contextBreakdown.scaled, false);
  assert.ok(contextBreakdown.parts.length > 0);
});

test('engine emits pending tool lines while the model still streams a tool call', async () => {
  const tools = makeToolPort(() => JSON.stringify({ ok: true }));
  const rounds = [
    assistantToolCall('call_1', 'write_file_text', { relative_path: 'docs/neu.md', content: 'Hallo' }),
    assistantText('Datei geschrieben.'),
  ];
  const { engine } = makeEngine((params, index) => {
    if (index === 0) {
      // Provider meldet den gestreamten Aufruf: erst der Name, dann die Argumente stückweise.
      params.callbacks.onToolCallStart({ index: 0, name: 'write_file_text' });
      params.callbacks.onToolCallArgumentsDelta({ index: 0, delta: '{"relative_path":"docs/' });
      params.callbacks.onToolCallArgumentsDelta({ index: 0, delta: 'neu.md","content":"Hal' });
      params.callbacks.onToolCallArgumentsDelta({ index: 0, delta: 'lo"}' });
    }
    return rounds[Math.min(index, rounds.length - 1)];
  }, { tools, approvals: makeApprovals('allow-once') });
  const events = [];

  const result = await engine.send({
    sessionId: 'renderer-1',
    payload: {
      messages: [{ role: 'user', content: 'Schreib docs/neu.md' }],
      workspaceRoot: '/tmp/snotra-project',
    },
    onEvent: (event) => events.push(event),
  });

  assert.equal(result.content, 'Datei geschrieben.');
  const toolEvents = events
    .filter((event) => event.type === CHAT_ENGINE_EVENTS.TOOL_LINE)
    .map((event) => [event.payload.phase, event.payload.callIndex, event.payload.line]);
  assert.deepEqual(toolEvents, [
    [TOOL_LINE_PHASES.PENDING, 0, 'Writing file …'],
    [TOOL_LINE_PHASES.PENDING, 0, 'Writing file docs/neu.md …'],
    [TOOL_LINE_PHASES.START, 0, 'Writing file docs/neu.md …'],
    [TOOL_LINE_PHASES.DONE, 0, 'File docs/neu.md written'],
  ]);
  // Vorläufige Zeilen landen nicht im Trace, der persistiert wird.
  assert.equal(result.toolTrace.length, 1);
  assert.equal(result.toolTrace[0].line, 'File docs/neu.md written');
  assert.equal(result.toolTrace[0].callIndex, undefined);
});

test('pending shell command lines name the command once it has streamed in (#1252)', async () => {
  const tools = makeToolPort(() => JSON.stringify({ ok: true }));
  const rounds = [
    assistantToolCall('call_1', 'shell_execute', { command: 'git status --short' }),
    assistantText('Fertig.'),
  ];
  const { engine } = makeEngine((params, index) => {
    if (index === 0) {
      params.callbacks.onToolCallStart({ index: 0, name: 'shell_execute' });
      params.callbacks.onToolCallArgumentsDelta({ index: 0, delta: '{"command":"git sta' });
      params.callbacks.onToolCallArgumentsDelta({ index: 0, delta: 'tus --short"}' });
    }
    return rounds[Math.min(index, rounds.length - 1)];
  }, { tools, approvals: makeApprovals('allow-once') });
  const events = [];

  await engine.send({
    sessionId: 'renderer-1',
    payload: {
      messages: [{ role: 'user', content: 'Was ist geändert?' }],
      workspaceRoot: '/tmp/snotra-project',
    },
    onEvent: (event) => events.push(event),
  });

  const pending = events
    .filter((event) => event.type === CHAT_ENGINE_EVENTS.TOOL_LINE && event.payload.phase === TOOL_LINE_PHASES.PENDING)
    .map((event) => event.payload.line);
  assert.deepEqual(pending, ['Running command …', 'Running command “git status --short” …']);
});

test('engine reports usage as sum of rounds and contextUsage as the last round', async () => {
  const tools = makeToolPort(() => JSON.stringify({ ok: true }));
  const { engine } = makeEngine([
    { ...assistantToolCall('c1', 'read_file_text', { relative_path: 'a.js' }), usage: { prompt: 100, completion: 10, total: 110 } },
    { ...assistantToolCall('c2', 'read_file_text', { relative_path: 'b.js' }), usage: { prompt: 150, completion: 12, total: 162 } },
    assistantText('Fertig.', { usage: { prompt: 210, completion: 20, total: 230 } }),
  ], { tools });

  const result = await engine.send({
    sessionId: 'renderer-1',
    payload: { messages: [{ role: 'user', content: 'x' }], workspaceRoot: '/tmp/snotra-project' },
    onEvent: () => {},
  });

  assert.equal(result.content, 'Fertig.');
  // usage bleibt der Verbrauch des ganzen Zugs (alle drei Runden summiert) …
  assert.deepEqual(result.usage, { prompt: 460, completion: 42, total: 502, cached: 0 });
  // … contextUsage ist nur die letzte Runde: ihr prompt ist das zuletzt
  // gesendete Kontextfenster, nicht die Summe.
  assert.deepEqual(result.contextUsage, { prompt: 210, completion: 20, total: 230, cached: 0 });
});

test('engine sums the estimated cost of every round per model (#949)', async () => {
  const { createCostEntry } = require('../src/shared/contracts/cost');
  const priced = (model, usage) => ({
    entry: createCostEntry({ providerId: 'openai', model, usage, price: { input: 1e-6, output: 2e-6 }, priceSource: 'table' }),
    priceTable: { date: '2026-10-15', origin: 'bundled' },
  });
  const tools = makeToolPort(() => JSON.stringify({ ok: true }));
  const { engine } = makeEngine([
    { ...assistantToolCall('c1', 'read_file_text', { relative_path: 'a.js' }), usage: { prompt: 100, completion: 10, total: 110 }, cost: priced('gpt-x', { prompt: 100, completion: 10 }) },
    { ...assistantToolCall('c2', 'read_file_text', { relative_path: 'b.js' }), usage: { prompt: 150, completion: 12, total: 162 } },
    assistantText('Fertig.', { usage: { prompt: 210, completion: 20, total: 230 }, cost: priced('gpt-x', { prompt: 210, completion: 20 }) }),
  ], { tools });

  const result = await engine.send({
    sessionId: 'renderer-1',
    payload: { messages: [{ role: 'user', content: 'x' }], workspaceRoot: '/tmp/snotra-project' },
    onEvent: () => {},
  });

  assert.equal(result.cost.models.length, 1);
  const [entry] = result.cost.models;
  assert.equal(entry.model, 'gpt-x');
  assert.equal(entry.rounds, 2);
  assert.deepEqual(entry.tokens, { input: 310, cacheRead: 0, cacheWrite: 0, output: 30, reasoning: 0 });
  assert.deepEqual(result.cost.priceTable, { date: '2026-10-15', origin: 'bundled' });
  // The usage the token display relies on is unchanged.
  assert.deepEqual(result.usage, { prompt: 460, completion: 42, total: 502, cached: 0 });
});

test('engine keeps the cost of paid rounds on an error result (#949)', async () => {
  const { createCostEntry } = require('../src/shared/contracts/cost');
  const tools = makeToolPort(() => JSON.stringify({ ok: true }));
  const { engine } = makeEngine([
    {
      ...assistantToolCall('c1', 'read_file_text', { relative_path: 'a.js' }),
      usage: { prompt: 100, completion: 10, total: 110 },
      cost: { entry: createCostEntry({ providerId: 'openai', model: 'gpt-x', usage: { prompt: 100, completion: 10 } }), priceTable: null },
    },
    { error: 'boom', code: 'NETWORK' },
  ], { tools });

  const result = await engine.send({
    sessionId: 'renderer-1',
    payload: { messages: [{ role: 'user', content: 'x' }], workspaceRoot: '/tmp/snotra-project' },
    onEvent: () => {},
  });

  assert.ok(result.error);
  assert.equal(result.cost.models[0].tokens.input, 100);
  // Unknown price: counted, never shown as free.
  assert.equal(result.cost.models[0].usd, null);
});

test('engine adds no cost when no round reported one (#949)', async () => {
  const { engine } = makeEngine([assistantText('Hallo!')]);
  const result = await engine.send({
    sessionId: 'renderer-1',
    payload: { messages: [{ role: 'user', content: 'x' }], workspaceRoot: '/tmp/snotra-project' },
    onEvent: () => {},
  });
  assert.equal('cost' in result, false);
});

test('engine keeps the last complete round as contextUsage when the final round has no usage', async () => {
  const tools = makeToolPort(() => JSON.stringify({ ok: true }));
  const { engine } = makeEngine([
    { ...assistantToolCall('c1', 'read_file_text', { relative_path: 'a.js' }), usage: { prompt: 100, completion: 10, total: 110 } },
    assistantText('Fertig.'), // usage: null (Provider ohne Usage-Angabe)
  ], { tools });

  const result = await engine.send({
    sessionId: 'renderer-1',
    payload: { messages: [{ role: 'user', content: 'x' }], workspaceRoot: '/tmp/snotra-project' },
    onEvent: () => {},
  });

  assert.deepEqual(result.contextUsage, { prompt: 100, completion: 10, total: 110, cached: 0 });
});

test('engine pending tool lines: complete arguments, repeated starts and parallel calls', async () => {
  const tools = makeToolPort(() => JSON.stringify({ ok: true }));
  const rounds = [
    {
      message: {
        role: 'assistant',
        content: null,
        tool_calls: [
          { id: 'c1', type: 'function', function: { name: 'read_file_text', arguments: '{"relative_path":"a.js"}' } },
          { id: 'c2', type: 'function', function: { name: 'search_in_files', arguments: '{"query":"TODO"}' } },
        ],
      },
      finishReason: 'tool_calls',
      usage: null,
    },
    assistantText('Fertig.'),
  ];
  const { engine } = makeEngine((params, index) => {
    if (index === 0) {
      // Provider mit kompletten Aufrufen (Google/Ollama): Argumente direkt dabei.
      params.callbacks.onToolCallStart({ index: 0, name: 'read_file_text', args: { relative_path: 'a.js' } });
      params.callbacks.onToolCallStart({ index: 0, name: 'read_file_text', args: { relative_path: 'a.js' } });
      params.callbacks.onToolCallArgumentsDelta({ index: 0, delta: '{"relative_path":"ignoriert"}' });
      params.callbacks.onToolCallStart({ index: 7, name: 'search_in_files' });
      params.callbacks.onToolCallArgumentsDelta({ index: 7, delta: '{"query":"TODO"}' });
    }
    return rounds[Math.min(index, rounds.length - 1)];
  }, { tools });
  const events = [];

  await engine.send({
    sessionId: 'renderer-1',
    payload: { messages: [{ role: 'user', content: 'x' }], workspaceRoot: '/tmp/snotra-project' },
    onEvent: (event) => events.push(event),
  });

  const toolEvents = events
    .filter((event) => event.type === CHAT_ENGINE_EVENTS.TOOL_LINE)
    .map((event) => [event.payload.phase, event.payload.callIndex, event.payload.line]);
  assert.deepEqual(toolEvents, [
    [TOOL_LINE_PHASES.PENDING, 0, 'Reading file a.js …'],
    [TOOL_LINE_PHASES.PENDING, 1, 'Searching files …'],
    [TOOL_LINE_PHASES.PENDING, 1, 'Searching for “TODO” …'],
    [TOOL_LINE_PHASES.START, 0, 'Reading file a.js …'],
    [TOOL_LINE_PHASES.DONE, 0, 'File a.js read'],
    [TOOL_LINE_PHASES.START, 1, 'Searching for “TODO” …'],
    [TOOL_LINE_PHASES.DONE, 1, 'Searched for “TODO”'],
  ]);
});

test('engine resets pending tool calls between rounds', async () => {
  const tools = makeToolPort(() => JSON.stringify({ ok: true }));
  const rounds = [
    assistantToolCall('c1', 'list_directory', { relative_path: 'src' }),
    assistantToolCall('c2', 'list_directory', { relative_path: 'docs' }),
    assistantText('Fertig.'),
  ];
  const { engine } = makeEngine((params, index) => {
    if (index < 2) {
      params.callbacks.onToolCallStart({ index: 0, name: 'list_directory' });
      params.callbacks.onToolCallArgumentsDelta({ index: 0, delta: JSON.stringify({ relative_path: index === 0 ? 'src' : 'docs' }) });
    }
    return rounds[Math.min(index, rounds.length - 1)];
  }, { tools });
  const events = [];

  await engine.send({
    sessionId: 'renderer-1',
    payload: { messages: [{ role: 'user', content: 'x' }], workspaceRoot: '/tmp/snotra-project' },
    onEvent: (event) => events.push(event),
  });

  const pendingLines = events
    .filter((event) => event.type === CHAT_ENGINE_EVENTS.TOOL_LINE && event.payload.phase === TOOL_LINE_PHASES.PENDING)
    .map((event) => [event.payload.callIndex, event.payload.line]);
  // Ohne Reset würde der Aufruf der zweiten Runde als „bereits gemeldet“ verschluckt.
  assert.deepEqual(pendingLines, [
    [0, 'Searching the project folder …'],
    [0, 'Searching folder src …'],
    [0, 'Searching the project folder …'],
    [0, 'Searching folder docs …'],
  ]);
});

test('engine injects the bodies of active skills into the system message', async () => {
  const skillCalls = [];
  const { engine, calls } = makeEngine([assistantText('ok')], {
    preferences: { async read() { return { activeSkills: ['snotra-capabilities'] }; } },
    skills: {
      async getActiveSkills(options) {
        skillCalls.push(options);
        return [
          {
            name: 'snotra-capabilities',
            description: 'Auskunft über die App',
            source: 'system',
            path: '/app/system-skills/snotra-capabilities',
            body: 'Snotra hat keine Shell.',
          },
        ];
      },
    },
  });

  await engine.send({
    sessionId: 'renderer-1',
    payload: { messages: [{ role: 'user', content: 'Was kannst du?' }] },
  });

  assert.deepEqual(skillCalls, [
    // `locale` seit #294: der Skill-Text zitiert Einstellungsseiten.
    { workspaceRoot: null, activeSkills: ['snotra-capabilities'], activeWorkspaceSkills: null, invokedSkills: [], locale: 'en' },
  ]);
  const system = calls[0].messages.find((m) => m.role === 'system');
  assert.ok(system, 'Skills gelten auch ohne geöffneten Ordner');
  assert.match(system.content, /## Skill: snotra-capabilities/);
  assert.match(system.content, /Snotra hat keine Shell\./);
});

test('engine orders user prompt, skills and workspace context', async () => {
  const { engine, calls } = makeEngine([assistantText('ok')], {
    preferences: { async read() { return { baseSystemPrompt: 'Sei knapp.' }; } },
    skills: {
      async getActiveSkills() {
        return [{ name: 'demo', description: 'd', source: 'system', path: '/x', body: 'Regel A.' }];
      },
    },
  });

  await engine.send({
    sessionId: 'renderer-1',
    payload: { messages: [{ role: 'user', content: 'Hi' }], workspaceRoot: '/tmp/snotra-project' },
  });

  const system = calls[0].messages.find((m) => m.role === 'system');
  const promptAt = system.content.indexOf('Sei knapp.');
  const skillAt = system.content.indexOf('## Skill: demo');
  const workspaceAt = system.content.indexOf('You are working in the folder currently open in the app');
  assert.ok(promptAt === 0 && promptAt < skillAt && skillAt < workspaceAt, system.content);
});

test('engine reicht die Verzeichnisse eingeschalteter Skills an die Tools weiter', async () => {
  const tools = makeToolPort();
  const { engine } = makeEngine([assistantToolCall('call-1', 'read_file_text', { relative_path: 'skill:demo/x.md' }), assistantText('fertig')], {
    tools,
    skills: {
      async getActiveSkills() {
        return [
          { name: 'demo', description: 'd', source: 'system', path: '/skills/demo', body: 'Regel A.' },
          // Ohne Verzeichnis darf kein Eintrag entstehen.
          { name: 'ohne-pfad', description: 'd', source: 'system', path: '', body: 'Regel B.' },
        ];
      },
    },
  });

  await engine.send({
    sessionId: 'renderer-1',
    payload: { messages: [{ role: 'user', content: 'Hi' }], workspaceRoot: '/tmp/snotra-project' },
  });

  assert.equal(tools.calls.length, 1);
  assert.deepEqual(tools.calls[0].context.skillRoots, [{ name: 'demo', dir: '/skills/demo' }]);
});

test('engine erklärt Skill-Pfade nur, wenn ein Ordner offen ist', async () => {
  const skills = {
    async getActiveSkills() {
      return [{ name: 'demo', description: 'd', source: 'system', path: '/skills/demo', body: 'Regel A.' }];
    },
  };

  const withFolder = makeEngine([assistantText('ok')], { skills });
  await withFolder.engine.send({
    sessionId: 'renderer-1',
    payload: { messages: [{ role: 'user', content: 'Hi' }], workspaceRoot: '/tmp/snotra-project' },
  });
  const withFolderSystem = withFolder.calls[0].messages.find((m) => m.role === 'system').content;
  assert.match(withFolderSystem, /skill:demo\/references\/guide\.md/);

  const withoutFolder = makeEngine([assistantText('ok')], { skills });
  await withoutFolder.engine.send({
    sessionId: 'renderer-1',
    payload: { messages: [{ role: 'user', content: 'Hi' }] },
  });
  const withoutFolderSystem = withoutFolder.calls[0].messages.find((m) => m.role === 'system').content;
  assert.match(withoutFolderSystem, /## Skill: demo/);
  assert.doesNotMatch(withoutFolderSystem, /skill:demo\//);
});

test('a skill file read by absolute path ends up as a skill access in the log (#427)', async () => {
  const tools = makeToolPort(undefined, { toolDefs: [{ name: 'read_file_text', requiresWorkspace: true }] });
  // The real planner maps the absolute path to the skill and says so.
  tools.plan = async (toolName, args) => {
    const plan = defaultPlan(toolName, args);
    plan.targets = plan.targets.map((target) => ({ ...target, skillName: 'demo', skillPath: 'skill:demo/assets/rules.md' }));
    return plan;
  };
  const { engine } = makeEngine([
    assistantToolCall('call-1', 'read_file_text', { relative_path: '/skills/demo/assets/rules.md' }),
    assistantText('fertig'),
  ], {
    tools,
    skills: {
      async getActiveSkills() {
        return [{ name: 'demo', description: 'd', source: 'workspace-agents', path: '/skills/demo', body: 'Regel A.' }];
      },
    },
  });
  const events = [];
  await engine.send({
    sessionId: 'renderer-1',
    payload: { messages: [{ role: 'user', content: 'Hi' }], workspaceRoot: '/tmp/snotra-project' },
    onEvent: (event) => events.push(event),
  });

  const done = events.find(
    (event) => event.type === CHAT_ENGINE_EVENTS.TOOL_LINE && event.payload.phase === TOOL_LINE_PHASES.DONE
  );
  assert.equal(done.payload.skill, 'demo');
  // Shown like a `skill:` path, not as the long absolute one.
  assert.match(done.payload.line, /assets\/rules\.md/);
  assert.match(done.payload.line, /demo/);
  assert.doesNotMatch(done.payload.line, /\/skills\/demo/);
});

test('engine tells the model not to stand in for a skill file it cannot read (#427)', async () => {
  const skills = {
    async getActiveSkills() {
      return [{ name: 'demo', description: 'd', source: 'system', path: '/skills/demo', body: 'Regel A.' }];
    },
  };
  for (const workspaceRoot of ['/tmp/snotra-project', undefined]) {
    const { engine, calls } = makeEngine([assistantText('ok')], { skills });
    await engine.send({
      sessionId: 'renderer-1',
      payload: { messages: [{ role: 'user', content: 'Hi' }], ...(workspaceRoot ? { workspaceRoot } : {}) },
    });
    const system = calls[0].messages.find((m) => m.role === 'system').content;
    assert.match(system, /If a file a skill depends on cannot be read, say so plainly/);
    assert.match(system, /Do not carry on with what you expect it to contain/);
  }
});

test('engine keeps answering when the skill port fails', async () => {
  const { engine, calls } = makeEngine([assistantText('ok')], {
    skills: {
      async getActiveSkills() {
        throw new Error('Skill-Verzeichnis kaputt');
      },
    },
  });

  const result = await engine.send({
    sessionId: 'renderer-1',
    payload: { messages: [{ role: 'user', content: 'Hi' }] },
  });

  assert.equal(result.content, 'ok');
  assert.equal(calls[0].messages.some((m) => m.role === 'system'), false);
});

test('engine leaves the system message untouched when no skill is active', async () => {
  const { engine, calls } = makeEngine([assistantText('ok')], {
    skills: { async getActiveSkills() { return []; } },
  });

  await engine.send({
    sessionId: 'renderer-1',
    payload: { messages: [{ role: 'user', content: 'Hi' }] },
  });

  assert.equal(calls[0].messages.some((m) => m.role === 'system'), false);
});

// Skills auf Abruf (Issue #173): Im Prompt steht nur noch die Kurzliste, den
// Body holt das Modell mit `load_skill`. Der Attrappen-ToolPort oben kennt
// dieses Tool nicht — deshalb reichen die Tests es ausdrücklich herein, wo es
// um das neue Verhalten geht, und lassen es weg, wo der Rückfall zählt.
const LOAD_SKILL_DEFS = [
  { name: 'list_directory', requiresWorkspace: true, essential: true },
  { name: 'load_skill', requiresWorkspace: false, essential: true },
];

function makeSkillPort(skills) {
  return { async getActiveSkills() { return skills; } };
}

test('engine nennt eingeschaltete Skills nur mit Beschreibung und lädt sie auf Abruf (#173)', async () => {
  const { engine, calls } = makeEngine([assistantText('ok')], {
    tools: makeToolPort(undefined, { toolDefs: LOAD_SKILL_DEFS }),
    skills: makeSkillPort([
      {
        name: 'traffic',
        description: 'Traffic-Report für snotra-ai.dev',
        source: 'system',
        path: '/skills/traffic',
        body: 'Rufe gcloud auf und baue den HTML-Report.',
      },
    ]),
  });

  await engine.send({
    sessionId: 'renderer-1',
    payload: { messages: [{ role: 'user', content: 'Hi' }], workspaceRoot: '/tmp/snotra-project' },
  });

  const system = calls[0].messages.find((m) => m.role === 'system');
  assert.match(system.content, /- traffic: Traffic-Report für snotra-ai\.dev/);
  assert.match(system.content, /load_skill/);
  // Der Body ist der ganze Punkt der Übung: Er darf nicht mehr im Prompt stehen.
  assert.equal(system.content.includes('Rufe gcloud auf'), false);
  assert.equal(system.content.includes('## Skill: traffic'), false);
});

test('engine schreibt per „/name" aufgerufene Skills weiterhin sofort aus (#173)', async () => {
  const { engine, calls } = makeEngine([assistantText('ok')], {
    tools: makeToolPort(undefined, { toolDefs: LOAD_SKILL_DEFS }),
    skills: makeSkillPort([
      {
        name: 'gerufen',
        description: 'Kurzbeschreibung',
        source: 'system',
        path: '/skills/gerufen',
        body: 'Sofort gültige Regel.',
        invoked: true,
      },
      {
        name: 'nur-gelistet',
        description: 'Andere Kurzbeschreibung',
        source: 'system',
        path: '/skills/nur-gelistet',
        body: 'Regel auf Abruf.',
      },
    ]),
  });

  await engine.send({
    sessionId: 'renderer-1',
    payload: { messages: [{ role: 'user', content: '/gerufen Los' }] },
  });

  const system = calls[0].messages.find((m) => m.role === 'system');
  assert.match(system.content, /## Skill: gerufen/);
  assert.match(system.content, /Sofort gültige Regel\./);
  // Der nicht gerufene Skill steht daneben nur in der Kurzliste.
  assert.match(system.content, /- nur-gelistet: Andere Kurzbeschreibung/);
  assert.equal(system.content.includes('Regel auf Abruf.'), false);
});

// Der Fehler hinter #195: Wer alle Tools abwaehlte, um Tokens zu sparen, nahm
// `load_skill` mit — und bekam dafür jede Skill-Anleitung in voller Länge in
// jede Anfrage. Aus ein paar hundert gesparten Token wurden mehrere tausend
// zusätzliche. Seit #195 ist `load_skill` Grundausstattung; abgewaehlt bleibt
// es trotzdem verfügbar, und die Skills bleiben auf Abruf.
test('alle Tools abgewählt lässt die Skills auf Abruf, statt sie auszuschreiben (#195)', async () => {
  const { engine, calls } = makeEngine([assistantText('ok')], {
    tools: makeToolPort(undefined, { toolDefs: LOAD_SKILL_DEFS }),
    preferences: {
      async read() {
        return { disabledTools: LOAD_SKILL_DEFS.map((def) => def.name) };
      },
    },
    skills: makeSkillPort([
      { name: 'demo', description: 'd', source: 'system', path: '/skills/demo', body: 'Regel A.' },
    ]),
  });

  await engine.send({
    sessionId: 'renderer-1',
    payload: { messages: [{ role: 'user', content: 'Hi' }] },
  });

  const system = calls[0].messages.find((m) => m.role === 'system');
  assert.match(system.content, /- demo: d/);
  assert.match(system.content, /load_skill/);
  assert.equal(system.content.includes('Regel A.'), false);
  assert.equal(system.content.includes('## Skill: demo'), false);
  // Und das Tool geht auch wirklich mit hinaus — sonst wäre die Kurzliste ein
  // Versprechen ohne Einlösung.
  assert.equal(
    calls[0].tools.some((tool) => tool.function.name === 'load_skill'),
    true
  );
});

test('engine fällt auf den vollen Body zurück, wenn es kein load_skill gibt (#173)', async () => {
  const { engine, calls } = makeEngine([assistantText('ok')], {
    // Ein Tool-Port ohne `load_skill`: seit #195 der einzige Weg hierher —
    // etwa ein Skill ohne eigenes Verzeichnis, den das enum nicht trägt.
    tools: makeToolPort(undefined, { toolDefs: [{ name: 'list_directory', requiresWorkspace: true }] }),
    skills: makeSkillPort([
      { name: 'demo', description: 'd', source: 'system', path: '/skills/demo', body: 'Regel A.' },
    ]),
  });

  await engine.send({
    sessionId: 'renderer-1',
    payload: { messages: [{ role: 'user', content: 'Hi' }] },
  });

  const system = calls[0].messages.find((m) => m.role === 'system');
  // Ohne Weg zur Anleitung wäre die Kurzliste ein stilles Versprechen.
  assert.match(system.content, /## Skill: demo/);
  assert.match(system.content, /Regel A\./);
  assert.equal(system.content.includes('load_skill'), false);
});

test('engine bietet load_skill nur an, wenn ein Skill eingeschaltet ist (#173)', async () => {
  const getToolsCalls = [];
  const tools = makeToolPort(undefined, { toolDefs: LOAD_SKILL_DEFS });
  const inner = tools.getTools;
  tools.getTools = (options) => {
    getToolsCalls.push(options);
    return inner(options);
  };

  const { engine } = makeEngine([assistantText('ok')], {
    tools,
    skills: makeSkillPort([
      { name: 'demo', description: 'd', source: 'system', path: '/skills/demo', body: 'Regel A.' },
    ]),
  });
  await engine.send({
    sessionId: 'renderer-1',
    payload: { messages: [{ role: 'user', content: 'Hi' }] },
  });
  assert.deepEqual(getToolsCalls.at(-1).skillNames, ['demo']);

  const { engine: leer } = makeEngine([assistantText('ok')], {
    tools,
    skills: makeSkillPort([]),
  });
  await leer.send({
    sessionId: 'renderer-2',
    payload: { messages: [{ role: 'user', content: 'Hi' }] },
  });
  assert.deepEqual(getToolsCalls.at(-1).skillNames, []);
});

// Bild-Anhaenge (Issue #84): Der Payload aus dem Renderer ist ungeprueft, also
// normalisiert die Engine selbst — gueltige Bilder erreichen den Provider,
// Muell nicht.
test('engine reicht normalisierte Bild-Anhaenge an den Provider weiter', async () => {
  const PNG_1PX =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const { engine, calls } = makeEngine([assistantText('Sehe ich.')]);

  await engine.send({
    sessionId: 'renderer-1',
    payload: {
      messages: [
        {
          role: 'user',
          content: 'Was ist das?',
          attachments: [
            { kind: 'image', mediaType: 'image/PNG', dataBase64: `data:image/png;base64,${PNG_1PX}` },
            { kind: 'image', mediaType: 'application/pdf', dataBase64: PNG_1PX },
          ],
        },
      ],
    },
    onEvent: () => {},
  });

  const sent = calls[0].messages.find((m) => m.role === 'user');
  assert.equal(sent.content, 'Was ist das?');
  assert.equal(sent.attachments.length, 1);
  assert.equal(sent.attachments[0].mediaType, 'image/png');
  assert.equal(sent.attachments[0].dataBase64, PNG_1PX);
});

// Issue #93: Der Composer laesst Bilder gar nicht erst zu, wenn der Anbieter
// sie nicht weiterreicht. Hier greift der Fall, dass nach dem Anhaengen auf ein
// anderes Modell umgeschaltet wurde — dann lieber eine Meldung als ein Bild,
// das unterwegs verschwindet.
test('engine lehnt Bild-Anhaenge ab, wenn der Anbieter keine Bilder kann', async () => {
  const PNG_1PX =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const llm = makeLlmPort([assistantText('unerreichbar')], {
    sendBundle: {
      config: { apiKey: 'test' },
      model: 'text-only',
      providerName: 'Ollama (lokal)',
      capabilities: { images: false },
    },
  });
  const { engine, calls } = makeEngine(null, { llm });

  const result = await engine.send({
    sessionId: 'renderer-1',
    payload: {
      messages: [
        {
          role: 'user',
          content: 'Was ist das?',
          attachments: [{ kind: 'image', mediaType: 'image/png', dataBase64: PNG_1PX }],
        },
      ],
    },
    onEvent: () => {},
  });

  assert.match(errorText(result), /Ollama \(lokal\)/);
  assert.equal(result.code, 'INVALID');
  assert.equal(calls.length, 0, 'ohne Bild-Faehigkeit darf kein Request rausgehen');
});

// #91: Gemini takes images, but no GIF. A GIF attached while another model was
// active is refused at send time, with the formats that do work.
test('the engine refuses an image format the provider does not take (#91)', async () => {
  const GIF_1PX = 'R0lGODlhAQABAAAAACw=';
  const PNG_1PX =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const sendBundle = {
    config: { apiKey: 'test' },
    model: 'gemini-2.5-flash',
    providerName: 'Google (Gemini)',
    capabilities: { images: true, imageMediaTypes: ['image/png', 'image/jpeg', 'image/webp'] },
  };
  const send = (engine, attachments) => engine.send({
    sessionId: 'renderer-1',
    payload: { messages: [{ role: 'user', content: 'What is this?', attachments }] },
    onEvent: () => {},
  });

  const refusing = makeEngine(null, { llm: makeLlmPort([assistantText('unreachable')], { sendBundle }) });
  const result = await send(refusing.engine, [
    { kind: 'image', mediaType: 'image/png', dataBase64: PNG_1PX },
    { kind: 'image', mediaType: 'image/gif', dataBase64: GIF_1PX },
  ]);
  assert.equal(result.code, 'INVALID');
  assert.equal(
    errorText(result, 'en'),
    'Google (Gemini) does not take GIF images, only PNG, JPEG, WebP. Remove the attachment or switch the model.',
  );
  assert.equal(refusing.calls.length, 0, 'nothing goes out with a format the provider refuses');

  const passing = makeEngine(null, { llm: makeLlmPort([assistantText('A dot.')], { sendBundle }) });
  const ok = await send(passing.engine, [{ kind: 'image', mediaType: 'image/png', dataBase64: PNG_1PX }]);
  assert.equal(ok.content, 'A dot.');
  assert.equal(passing.calls.length, 1);
});

test('engine laesst aeltere Bilder im Verlauf einen Textanbieter nicht blockieren', async () => {
  const PNG_1PX =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const llm = makeLlmPort([assistantText('Weiter geht es.')], {
    sendBundle: {
      config: { apiKey: 'test' },
      model: 'text-only',
      providerName: 'Ollama (lokal)',
      capabilities: { images: false },
    },
  });
  const { engine, calls } = makeEngine(null, { llm });

  const result = await engine.send({
    sessionId: 'renderer-1',
    payload: {
      messages: [
        {
          role: 'user',
          content: 'Was ist das?',
          attachments: [{ kind: 'image', mediaType: 'image/png', dataBase64: PNG_1PX }],
        },
        { role: 'assistant', content: 'Ein Diagramm.' },
        { role: 'user', content: 'Und was steht da?' },
      ],
    },
    onEvent: () => {},
  });

  assert.equal(result.content, 'Weiter geht es.');
  assert.equal(calls.length, 1);
});

test('engine haengt Nachrichten ohne Bild kein leeres attachments-Feld an', async () => {
  const { engine, calls } = makeEngine([assistantText('Ok')]);

  await engine.send({
    sessionId: 'renderer-1',
    payload: { messages: [{ role: 'user', content: 'Hi' }] },
    onEvent: () => {},
  });

  const sent = calls[0].messages.find((m) => m.role === 'user');
  assert.equal('attachments' in sent, false);
});

test('engine schlüsselt den Prompt nach Skills, Tools und Verlauf auf (#174)', async () => {
  const { engine } = makeEngine(
    [assistantText('ok', { usage: { prompt: 4000, completion: 20, total: 4020 } })],
    {
      tools: makeToolPort(undefined, {
        toolDefs: [
          { name: 'list_directory', requiresWorkspace: true },
          { name: 'mcp__atlassian__jira_get_issue', requiresWorkspace: false },
          { name: 'mcp__atlassian__jira_search', requiresWorkspace: false },
        ],
      }),
      skills: makeSkillPort([
        {
          name: 'grosser-skill',
          description: 'Kurz',
          source: 'system',
          path: '/skills/grosser-skill',
          body: 'A'.repeat(6000),
          invoked: true,
        },
        {
          name: 'kleiner-skill',
          description: 'Auch kurz',
          source: 'system',
          path: '/skills/kleiner-skill',
          body: 'B'.repeat(200),
          invoked: true,
        },
      ]),
      preferences: { async read() { return { baseSystemPrompt: 'Sei knapp.' }; } },
    }
  );

  const result = await engine.send({
    sessionId: 'renderer-1',
    payload: {
      messages: [{ role: 'user', content: 'Hi' }],
      workspaceRoot: '/tmp/snotra-project',
    },
  });

  const breakdown = result.contextBreakdown;
  assert.ok(breakdown, 'Ergebnis traegt eine Aufschlüsselung');
  assert.equal(breakdown.scaled, true);
  assert.equal(breakdown.promptTokens, 4000);
  assert.equal(
    breakdown.parts.reduce((sum, row) => sum + row.tokens, 0),
    4000,
    'die Zeilen gehen exakt auf die echte Zahl auf'
  );

  const byId = new Map(breakdown.parts.map((row) => [row.id, row]));
  // Jeder eingeschaltete Skill bekommt eine eigene Zeile — das ist der Kern
  // des Wunsches, nicht eine Sammelzeile „Skills".
  assert.ok(byId.has('skill:grosser-skill'));
  assert.ok(byId.has('skill:kleiner-skill'));
  assert.equal(byId.get('skill:grosser-skill').skillName, 'grosser-skill');
  assert.ok(
    byId.get('skill:grosser-skill').tokens > byId.get('skill:kleiner-skill').tokens * 5,
    'der grosse Skill kostet sichtbar mehr'
  );
  // Tools getrennt nach eingebaut und je MCP-Server.
  assert.ok(byId.has('tools:builtin'));
  assert.equal(byId.get('tools:mcp:atlassian').count, 2);
  assert.equal(byId.get('system:base').group, 'system');
  assert.equal(byId.get('history:messages').group, 'history');
});

test('engine schaetzt die Aufschlüsselung gegen den Tokenizer des Anbieters (#178)', async () => {
  // Gleiche Bausteine, zwei Tokenizer: nur das Gewicht der Tool-Zeile darf sich
  // unterscheiden, die Gesamtzahl nicht. The profile is the provider's trait
  // in the send bundle (#996), not its ID.
  async function toolShareFor(tokenizerProfile) {
    const { engine } = makeEngine(null, {
      llm: makeLlmPort([assistantText('ok', { usage: { prompt: 4000, completion: 20, total: 4020 } })], {
        resolveResult: { providerId: 'test', model: 'm' },
        sendBundle: { config: {}, model: 'm', capabilities: { images: true }, traits: { tokenizerProfile } },
      }),
      tools: makeToolPort(undefined, {
        toolDefs: [
          { name: 'list_directory', requiresWorkspace: true, description: 'X'.repeat(4000) },
        ],
      }),
    });
    const result = await engine.send({
      sessionId: 'renderer-1',
      payload: {
        messages: [{ role: 'user', content: 'Y'.repeat(4000) }],
        workspaceRoot: '/tmp/snotra-project',
      },
    });
    assert.equal(result.contextBreakdown.total, 4000);
    return result.contextBreakdown.parts.find((row) => row.id === 'tools:builtin').share;
  }

  const lokal = await toolShareFor('local');
  const openai = await toolShareFor('o200k');
  assert.ok(
    lokal > openai * 1.4,
    `Tool-Anteil lokal ${lokal} muss deutlich ueber OpenAI ${openai} liegen`
  );
});

test('engine lenkt alle Runden eines Chats auf denselben Prompt-Cache (#179)', async () => {
  const { engine, calls } = makeEngine([
    assistantToolCall('c1', 'read_file_text', { relative_path: 'a.js' }),
    assistantText('Fertig.', {
      usage: { prompt: 10000, completion: 20, total: 10020, cached: 9000 },
    }),
  ], {
    tools: makeToolPort(() => '{}', { toolDefs: [{ name: 'read_file_text', requiresWorkspace: true }] }),
  });

  const result = await engine.send({
    sessionId: 'renderer-1',
    payload: {
      chatId: 'chat-42',
      messages: [{ role: 'user', content: 'Lies a.js' }],
      workspaceRoot: '/tmp/snotra-project',
    },
  });

  assert.deepEqual(calls.map((call) => call.cacheKey), ['chat-42', 'chat-42']);
  // Der Cache-Anteil der letzten Runde erreicht die Anzeige.
  assert.equal(result.contextUsage.cached, 9000);
});

test('engine zaehlt Tool-Ergebnisse der letzten Runde in den Verlauf (#174)', async () => {
  const bigOutput = JSON.stringify({ text: 'C'.repeat(5000) });
  const { engine } = makeEngine(
    [
      assistantToolCall('c1', 'read_file_text', { relative_path: 'a.js' }),
      assistantText('Fertig.', { usage: { prompt: 3000, completion: 10, total: 3010 } }),
    ],
    { tools: makeToolPort(() => bigOutput, { toolDefs: [{ name: 'read_file_text', requiresWorkspace: true }] }) }
  );

  const result = await engine.send({
    sessionId: 'renderer-1',
    payload: {
      messages: [{ role: 'user', content: 'Lies a.js' }],
      workspaceRoot: '/tmp/snotra-project',
    },
  });

  const row = result.contextBreakdown.parts.find((p) => p.id === 'history:tool-results');
  assert.ok(row, 'Tool-Ergebnisse stehen als eigene Zeile im Verlauf');
  assert.equal(row.count, 1);
  assert.ok(row.share > 0.5, `Das grosse Ergebnis dominiert den Prompt, war aber ${row.share}`);
});

test('engine zeigt Bilder als eigene Zeile im Verlauf (#567)', async () => {
  const { engine } = makeEngine([
    assistantText('Ein Pixel.', { usage: { prompt: 3000, completion: 10, total: 3010 } }),
  ]);

  const result = await engine.send({
    sessionId: 'renderer-1',
    payload: {
      messages: [{
        role: 'user',
        content: 'Was ist das?',
        attachments: [{
          kind: 'image',
          mediaType: 'image/png',
          dataBase64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
        }],
      }],
    },
  });

  const row = result.contextBreakdown.parts.find((p) => p.id === 'history:images');
  assert.ok(row, 'das Bild steht als eigene Zeile im Verlauf');
  assert.ok(row.share > 0);
});

// ── Skill folders are read-only, skill data lives in the project (#548) ────

function skillToolPort({ loadOutput, toolDefs } = {}) {
  return makeToolPort(
    async (toolName, args) => {
      if (toolName === 'load_skill') {
        return loadOutput ? loadOutput(args) : JSON.stringify({ skill: args.name, truncated: false, instructions: 'Rules.' });
      }
      return JSON.stringify({ ok: true });
    },
    {
      toolDefs: toolDefs || [
        { name: 'load_skill', requiresWorkspace: false, essential: true },
        { name: 'read_file_text', requiresWorkspace: true, skillPaths: true },
        { name: 'write_file_text', requiresWorkspace: true },
      ],
    }
  );
}

function skillsPort(list) {
  return { async getActiveSkills() { return list; } };
}

const FOLDER_SKILL = { name: 'demo', description: 'd', source: 'user-agents', path: '/skills/demo', body: 'Rules.' };

test('no run hands the tools a skill to write to, loaded or called (#548)', async () => {
  const tools = skillToolPort();
  const { engine } = makeEngine([
    assistantToolCall('c1', 'load_skill', { name: 'demo' }),
    assistantToolCall('c2', 'write_file_text', { relative_path: 'skill:demo/assets/a.md', content: 'x' }),
    assistantText('fertig'),
  ], { tools, skills: skillsPort([{ ...FOLDER_SKILL, invoked: true }]) });

  await engine.send({
    sessionId: 'renderer-1',
    payload: { messages: [{ role: 'user', content: '/demo bitte' }], workspaceRoot: '/tmp/snotra-project' },
  });

  const write = tools.planCalls.find((call) => call.toolName === 'write_file_text');
  assert.ok(write, 'the write was planned');
  assert.equal('writableSkills' in write.context, false);
  for (const call of tools.calls) assert.equal('writableSkills' in call.context, false);
});

test('the skills prompt sends what a skill keeps to .agents/data (#548)', async () => {
  const withFolder = makeEngine([assistantText('ok')], { tools: skillToolPort(), skills: skillsPort([FOLDER_SKILL]) });
  await withFolder.engine.send({
    sessionId: 'renderer-1',
    payload: { messages: [{ role: 'user', content: 'Hi' }], workspaceRoot: '/tmp/snotra-project' },
  });
  const system = withFolder.calls[0].messages.find((m) => m.role === 'system').content;
  assert.match(system, /Global and built-in skill folders are read-only\. What a skill produces and wants to keep/);
  // A skill of the open folder is part of it (#1371).
  assert.match(system, /A skill under "\.agents\/skills\/" in the open folder is part of that folder/);
  assert.match(system, /"\.agents\/data\/" in the open folder/);
  assert.match(system, /"<workspace>\/\.agents\/data\/…" means exactly that place/);
  assert.doesNotMatch(system, /write tools reach its folder/);

  const noFolder = makeEngine([assistantText('ok')], { tools: skillToolPort(), skills: skillsPort([FOLDER_SKILL]) });
  await noFolder.engine.send({ sessionId: 'renderer-1', payload: { messages: [{ role: 'user', content: 'Hi' }] } });
  const bare = noFolder.calls[0].messages.find((m) => m.role === 'system').content;
  assert.match(bare, /Skill folders are read-only\./);
  assert.match(bare, /say that a folder needs to be opened first/);
});

test('without a folder a read tool runs for the skill folders instead of being refused (#429)', async () => {
  const withSkill = skillToolPort();
  const first = makeEngine([
    assistantToolCall('c1', 'read_file_text', { relative_path: 'skill:demo/assets/a.md' }),
    assistantText('fertig'),
  ], { tools: withSkill, skills: skillsPort([FOLDER_SKILL]) });
  const events = [];
  await first.engine.send({
    sessionId: 'renderer-1',
    payload: { messages: [{ role: 'user', content: 'Hi' }] },
    onEvent: (event) => events.push(event),
  });
  assert.equal(withSkill.calls.filter((call) => call.toolName === 'read_file_text').length, 1);
  const lines = events.filter((event) => event.type === CHAT_ENGINE_EVENTS.TOOL_LINE).map((event) => event.payload.line);
  assert.equal(lines.some((line) => /kein Ordner geöffnet|no folder open/i.test(line)), false);
  const system = first.calls[0].messages.find((m) => m.role === 'system').content;
  assert.match(system, /skill:demo\/references\/guide\.md/);
  assert.match(system, /the read tools reach only the folders of the switched-on skills/);

  // Without a skill switched on, the old answer stands.
  const noSkill = skillToolPort();
  const second = makeEngine([
    assistantToolCall('c1', 'read_file_text', { relative_path: 'a.md' }),
    assistantText('fertig'),
  ], { tools: noSkill, skills: skillsPort([]) });
  await second.engine.send({ sessionId: 'renderer-1', payload: { messages: [{ role: 'user', content: 'Hi' }] } });
  assert.equal(noSkill.calls.filter((call) => call.toolName === 'read_file_text').length, 0);
});

// #527: an error after a tool round keeps the tools that ran, so the renderer
// does not drop the turn and its record with it.
test('an error after a tool round carries the tool trace and the usage (#527)', async () => {
  const toolRound = () => ({
    ...assistantToolCall(`c${Math.random()}`, 'list_directory', { relative_path: '.' }),
    usage: { prompt: 10, completion: 2, total: 12 },
  });
  const cases = [
    { name: 'tool limit', results: () => toolRound(), code: 'TOOL_LIMIT', traced: 3 },
    { name: 'provider error', results: (_, i) => (i === 0 ? toolRound() : { error: 'rate limited', code: 'API' }), code: 'API', traced: 1 },
    { name: 'no message', results: (_, i) => (i === 0 ? toolRound() : {}), code: 'INVALID', traced: 1 },
    {
      name: 'provider throws',
      results: (_, i) => {
        if (i === 0) return toolRound();
        throw new Error('socket hang up');
      },
      code: 'NETWORK',
      traced: 1,
    },
  ];
  for (const { name, results, code, traced } of cases) {
    const llm = makeLlmPort(results);
    const { engine } = makeEngine(null, { llm });
    const result = await engine.send({
      sessionId: 'renderer-1',
      payload: { messages: [{ role: 'user', content: 'Hi' }], workspaceRoot: '/tmp/snotra-527' },
    });
    assert.equal(result.code, code, name);
    assert.equal(result.toolTrace?.length, traced, `${name}: the tools that ran are in the result`);
    assert.equal(result.usage?.prompt > 0, true, `${name}: the usage so far is in the result`);
  }
});

test('a throw outside the provider is the app\'s own error, not a network error (#527)', async () => {
  const tools = makeToolPort(() => {
    throw new Error('handler exploded');
  });
  const { engine } = makeEngine([assistantToolCall('c1', 'list_directory', { relative_path: '.' }), assistantText('never')], { tools });
  const result = await engine.send({
    sessionId: 'renderer-1',
    payload: { messages: [{ role: 'user', content: 'Hi' }], workspaceRoot: '/tmp/snotra-527' },
  });
  assert.equal(result.code, 'INTERNAL');
  assert.match(errorText(result, 'en'), /error of its own.*handler exploded/);
  assert.equal(result.toolTrace.length, 1);
});

test('an error before any tool ran carries no trace (#527)', async () => {
  const { engine } = makeEngine([{ error: 'rate limited', code: 'API' }]);
  const result = await engine.send({ sessionId: 'renderer-1', payload: { messages: [{ role: 'user', content: 'Hi' }] } });
  assert.equal(result.code, 'API');
  assert.equal('toolTrace' in result, false);
});

test('the history window starts with a user message after the trim, too (#532)', async () => {
  const { engine, calls } = makeEngine([assistantText('ok')], {
    preferences: { async read() { return { historyCharLimit: 4100 }; } },
  });
  await engine.send({
    sessionId: 'renderer-1',
    payload: {
      messages: [
        { role: 'user', content: 'u'.repeat(3000) },
        { role: 'assistant', content: 'a'.repeat(2000) },
        { role: 'user', content: 'q' },
      ],
    },
  });
  assert.deepEqual(calls[0].messages.map((m) => m.role), ['user']);
  assert.equal(calls[0].messages[0].content, 'q');
});

// #538: a round that was cut off keeps its text, says why, and runs none of
// its tool calls.
test('a cut-off round runs no tool call and keeps its text (#538)', async () => {
  const executed = [];
  const tools = makeToolPort((name) => {
    executed.push(name);
    return { content: '{}' };
  });
  const cutOffCall = {
    ...assistantToolCall('c1', 'list_directory', { relative_path: '.' }),
    finishReason: 'length',
  };
  const { engine, calls } = makeEngine([cutOffCall, assistantText('never')], { tools });
  const result = await engine.send({
    sessionId: 'renderer-1',
    payload: { messages: [{ role: 'user', content: 'Hi' }], workspaceRoot: '/tmp/snotra-538' },
  });
  assert.equal(result.code, 'INCOMPLETE');
  assert.equal(result.partial, true);
  assert.deepEqual(executed, [], 'the cut-off call must not run');
  assert.equal(calls.length, 1, 'no further round');
  assert.match(errorText(result, 'en'), /writing a tool call, so the call did not run/);

  const reasons = [
    ['length', /output limit/],
    ['content_filter', /content filter/],
    ['incomplete', /connection ended/],
  ];
  for (const [finishReason, sentence] of reasons) {
    const { engine: textEngine } = makeEngine([assistantText('Half an ans', { finishReason })]);
    const res = await textEngine.send({ sessionId: 'renderer-1', payload: { messages: [{ role: 'user', content: 'Hi' }] } });
    assert.equal(res.code, 'INCOMPLETE', finishReason);
    assert.equal(res.partial, true, finishReason);
    assert.match(errorText(res, 'en'), sentence, finishReason);
    assert.ok(errorText(res, 'de').length > 0, `${finishReason}: German sentence`);
  }
});

// #931: an OpenAI-compatible entry has its own output limit, and the
// sentence points there — the trait says so, not the provider ID (#996).
test('a cut-off round of an OpenAI-compatible entry names the output limit setting (#931)', async () => {
  const resolveResult = { providerId: 'test', model: 'qwen' };
  const sendBundle = { config: {}, model: 'qwen', capabilities: { images: false }, traits: { outputLimitSetting: true } };
  for (const [result, sentence] of [
    [assistantText('Half', { finishReason: 'length' }), /Max output tokens/],
    [{ ...assistantToolCall('c1', 'list_directory', {}), finishReason: 'length' }, /tool call.*Max output tokens/],
  ]) {
    const { engine } = makeEngine([result], { llm: makeLlmPort([result], { resolveResult, sendBundle }) });
    const res = await engine.send({ sessionId: 'renderer-1', payload: { messages: [{ role: 'user', content: 'Hi' }] } });
    assert.equal(res.code, 'INCOMPLETE');
    assert.match(errorText(res, 'en'), sentence);
    assert.match(errorText(res, 'de'), /Max\. Ausgabe-Tokens/);
  }
  // Other providers keep the sentence without the setting.
  const { engine } = makeEngine([assistantText('Half', { finishReason: 'length' })]);
  const res = await engine.send({ sessionId: 'renderer-1', payload: { messages: [{ role: 'user', content: 'Hi' }] } });
  assert.doesNotMatch(errorText(res, 'en'), /Max output tokens/);
});

test('a send resolves the target once, for its own chat (#725)', async () => {
  const llm = makeLlmPort([
    assistantToolCall('c1', 'read_file_text', { relative_path: 'a.js' }),
    assistantText('Fertig.'),
  ]);
  const asked = [];
  llm.resolveChatTarget = async (params) => {
    asked.push(params);
    return { providerId: 'test', model: 'test-model', reasoningEffort: 'high' };
  };
  const { engine, calls } = makeEngine(null, {
    llm,
    tools: makeToolPort(() => '{}', { toolDefs: [{ name: 'read_file_text', requiresWorkspace: true }] }),
  });

  await engine.send({
    sessionId: 'renderer-1',
    payload: {
      chatId: 'chat-42',
      messages: [{ role: 'user', content: 'Lies a.js' }],
      workspaceRoot: '/tmp/snotra-project',
    },
  });

  // Both rounds run with the level the send started with.
  assert.deepEqual(asked, [{ chatId: 'chat-42' }]);
  assert.deepEqual(calls.map((call) => call.target.reasoningEffort), ['high', 'high']);
});

// #169: the budget covers the system prompt and the tool schemas, and tool
// outputs are cut while they are appended.
const {
  DEFAULT_LOCAL_HISTORY_CHAR_LIMIT,
  MIN_TOOL_OUTPUT_CHARS,
  estimateMessagesChars,
  estimateToolDefsChars,
} = require('../src/application/chat/chat-history-trim');

function readFileToolPort(output, { description = '' } = {}) {
  const tools = makeToolPort(() => output, { toolDefs: [{ name: 'read_file_text', requiresWorkspace: true }] });
  if (description) {
    tools.getTools = () => [{ type: 'function', function: { name: 'read_file_text', description } }];
  }
  return tools;
}

function outgoingChars(call) {
  return estimateMessagesChars(call.messages) + estimateToolDefsChars(call.tools);
}

test('a local run stays inside the budget over several tool rounds (#169)', async () => {
  const rounds = 4;
  const results = [];
  for (let i = 0; i < rounds; i += 1) {
    results.push(assistantToolCall(`c${i}`, 'read_file_text', { relative_path: `f${i}.js` }));
  }
  results.push(assistantText('Done.'));
  const llm = makeLlmPort(results, {
    resolveResult: { providerId: 'test', model: 'qwen' },
    // A local model is the provider's trait (#996).
    sendBundle: { config: {}, model: 'qwen', capabilities: { images: false }, traits: { runsLocally: true } },
  });
  const { engine, calls } = makeEngine(null, {
    llm,
    tools: readFileToolPort(JSON.stringify({ text: 'C'.repeat(45_000) }), { description: 'd'.repeat(6000) }),
    maxToolRounds: rounds + 1,
  });

  const result = await engine.send({
    sessionId: 'renderer-1',
    payload: {
      messages: [
        { role: 'user', content: 'u'.repeat(20_000) },
        { role: 'assistant', content: 'a'.repeat(20_000) },
        { role: 'user', content: 'Read the files.' },
      ],
      workspaceRoot: '/tmp/snotra-169',
    },
  });

  assert.equal(result.content, 'Done.');
  assert.equal(calls.length, rounds + 1);
  for (const [i, call] of calls.entries()) {
    const chars = outgoingChars(call);
    assert.ok(chars <= DEFAULT_LOCAL_HISTORY_CHAR_LIMIT, `round ${i + 1} sent ${chars} characters`);
  }
  // The old history went, the schemas took their share of the budget.
  assert.equal(calls[0].messages.at(-1).content, 'Read the files.');
  assert.equal(calls[0].messages.some((m) => m.content === 'u'.repeat(20_000)), false);
  // Every read was cut, and the tool line says so.
  assert.equal(result.toolTrace.length, rounds);
  for (const entry of result.toolTrace) {
    assert.match(entry.line, /shortened to fit the context/);
  }
  const lastTool = calls.at(-1).messages.at(-1);
  assert.equal(lastTool.role, 'tool');
  assert.match(JSON.parse(lastTool.content).note, /cut to fit the context budget/);
});

test('a baseline larger than the budget still leaves the question and a minimum of output (#169)', async () => {
  const { engine, calls } = makeEngine([
    assistantToolCall('c1', 'read_file_text', { relative_path: 'a.js' }),
    assistantText('Done.'),
  ], {
    tools: readFileToolPort('x'.repeat(20_000), { description: 'd'.repeat(8000) }),
    preferences: { async read() { return { historyCharLimit: 4000 }; } },
  });

  const result = await engine.send({
    sessionId: 'renderer-1',
    payload: {
      messages: [
        { role: 'user', content: 'earlier' },
        { role: 'assistant', content: 'answer' },
        { role: 'user', content: 'Read a.js' },
      ],
      workspaceRoot: '/tmp/snotra-169',
    },
  });

  assert.equal(result.content, 'Done.');
  const history = calls[0].messages.filter((m) => m.role !== 'system');
  assert.deepEqual(history.map((m) => m.content), ['Read a.js']);
  const toolMessage = calls[1].messages.at(-1);
  assert.ok(toolMessage.content.length <= MIN_TOOL_OUTPUT_CHARS);
  assert.ok(JSON.parse(toolMessage.content).partialOutput.length > 0);
});

test('an output that fits is passed on untouched (#169)', async () => {
  const output = JSON.stringify({ text: 'small' });
  const { engine, calls } = makeEngine([
    assistantToolCall('c1', 'read_file_text', { relative_path: 'a.js' }),
    assistantText('Done.'),
  ], { tools: readFileToolPort(output) });

  const result = await engine.send({
    sessionId: 'renderer-1',
    payload: { messages: [{ role: 'user', content: 'Read a.js' }], workspaceRoot: '/tmp/snotra-169' },
  });

  assert.equal(calls[1].messages.at(-1).content, output);
  assert.doesNotMatch(result.toolTrace[0].line, /shortened/);
});

// ── view_image (#1478) ───────────────────────────────────────────────────────

function viewImageToolPort({ viewed = { kind: 'image', mediaType: 'image/png', path: 'shots/page.png', file: `${'b'.repeat(64)}.png`, width: 800, height: 600 } } = {}) {
  const port = makeToolPort(null, { toolDefs: [{ name: 'view_image', requiresWorkspace: true }] });
  port.execute = async (toolName, args, context) => {
    port.calls.push({ toolName, args, context });
    return {
      output: JSON.stringify({ relative_path: 'shots/page.png', format: 'PNG' }),
      progressEvents: [],
      images: [{
        attachment: { kind: 'image', mediaType: 'image/png', dataBase64: 'iVBORw0KGgo=', bytes: 8, name: 'shots/page.png' },
        viewed,
      }],
    };
  };
  return port;
}

test('view_image: the image rides on the tool message, the reference on the trace (#1478)', async () => {
  const tools = viewImageToolPort();
  const { engine, calls } = makeEngine([
    assistantToolCall('call_1', 'view_image', { relative_path: 'shots/page.png' }),
    assistantText('The heading wraps.'),
  ], { tools });

  const result = await engine.send({
    sessionId: 'renderer-1',
    payload: { messages: [{ role: 'user', content: 'Look' }], workspaceRoot: '/tmp/snotra-project' },
  });

  assert.deepEqual(tools.calls[0].context.imageMediaTypes, ['image/png', 'image/jpeg', 'image/gif', 'image/webp']);
  const toolMessage = calls[1].messages.find((m) => m.role === 'tool');
  assert.deepEqual(toolMessage.attachments, [
    { kind: 'image', mediaType: 'image/png', dataBase64: 'iVBORw0KGgo=', bytes: 8, name: 'shots/page.png' },
  ]);
  assert.deepEqual(result.toolTrace[0].images, [
    { kind: 'image', mediaType: 'image/png', path: 'shots/page.png', file: `${'b'.repeat(64)}.png`, width: 800, height: 600 },
  ]);
  // The trace keeps no image data.
  assert.doesNotMatch(JSON.stringify(result.toolTrace), /iVBORw0KGgo/);
});

test('view_image: a text-only model is told so through the offer, and gets no formats (#1478)', async () => {
  const getToolsCalls = [];
  const tools = viewImageToolPort();
  const original = tools.getTools;
  tools.getTools = (options) => { getToolsCalls.push(options); return original(options); };
  const llm = makeLlmPort([
    assistantToolCall('call_1', 'view_image', { relative_path: 'a.png' }),
    assistantText('ok'),
  ], { sendBundle: { config: {}, model: 'text-model', providerName: 'Text', capabilities: { images: false } } });
  const { engine } = makeEngine(null, { llm, tools });
  await engine.send({
    sessionId: 'renderer-1',
    payload: { messages: [{ role: 'user', content: 'Look' }], workspaceRoot: '/tmp/snotra-project' },
  });
  assert.equal(getToolsCalls[0].imagesAccepted, false);
  assert.deepEqual(tools.calls[0].context.imageMediaTypes, []);
});

test('view_image: tool images count in the context breakdown as images (#1478)', async () => {
  const tools = viewImageToolPort();
  const { engine } = makeEngine([
    assistantToolCall('call_1', 'view_image', { relative_path: 'shots/page.png' }),
    assistantText('done'),
  ], { tools });
  const result = await engine.send({
    sessionId: 'renderer-1',
    payload: { messages: [{ role: 'user', content: 'Look' }], workspaceRoot: '/tmp/snotra-project' },
  });
  const images = result.contextBreakdown.parts.find((part) => part.id === 'history:images');
  assert.ok(images, 'an images row');
  assert.equal(images.chars, 1600 * 4);
});
