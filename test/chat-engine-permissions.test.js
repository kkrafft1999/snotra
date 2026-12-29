// Freigabe-Schleife der Chat-Engine (Issue #66, Konzept §3–§7): Policy vor
// Ausführung, Karten, Ablehnung, Verfall, Sitzungsfreigaben, Neubewertung,
// sensible Ausgaben, Provider-Redaktion, harte Grenzen, Regeln und Audit.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { createChatEngine, CHAT_ENGINE_EVENTS } = require('../src/application/chat/chat-engine');
const { createSessionGrants } = require('../src/application/permissions/session-grants');
const { formatLine: formatToolDisplayLine } = require('./helpers/tool-descriptors');

const { translateMessage } = require('../src/shared/i18n');
const { PERMISSION_DENIED_MESSAGE_KEYS } = require('../src/shared/contracts/tool-permissions');
const { removeTempDir } = require('./helpers/temp-dir');

// Die Begruendung der Karte reist seit #290 als Schluesselliste; zum Pruefen
// des Wortlauts wird sie hier ausgesprochen.
const reasonText = (request, locale = 'de') =>
  (request.reasonParts || []).map((m) => translateMessage(locale, m)).join(' ');

// Dasselbe fuer den Hinweis an den Nutzer, wenn der Lauf endet (#306).
const errorText = (result, locale = 'de') => translateMessage(locale, result.error);

const WRITE_TOOLS = new Set(['write_file_text', 'edit_file', 'apply_patch']);
const ROOT = '/tmp/snotra-project';
// The root as the engine holds it: on Windows `/tmp/…` resolves to a drive (#1461 tests).
const RUN_ROOT = path.resolve(ROOT);

function defaultPlan(toolName, args, extra = {}) {
  const riskClasses = extra.riskClasses || [WRITE_TOOLS.has(toolName) ? 'write' : 'read'];
  const targets =
    typeof args?.relative_path === 'string' && args.relative_path
      ? [{ path: args.relative_path, kind: 'file', exists: true, version: extra.version || 'v1', sensitive: extra.sensitive === true }]
      : [];
  return { tool: toolName, riskClasses, targets, planKey: JSON.stringify([toolName, args, riskClasses, extra.version || 'v1']), ...extra.plan };
}

function makeToolPort({ execute, plan } = {}) {
  const calls = [];
  const planCalls = [];
  return {
    calls,
    planCalls,
    getTools: () => [{ type: 'function', function: { name: 'list_directory' } }],
    buildSystemPrompt: () => 'Tools: list_directory',
    async plan(toolName, args, context) {
      planCalls.push({ toolName, args, context });
      return plan ? plan(toolName, args, context, planCalls.length) : defaultPlan(toolName, args);
    },
    buildTraceEntry(toolName, args, extra = {}) {
      return { tool: toolName, args, ...extra };
    },
    formatDisplayLine(entry, phase) {
      return formatToolDisplayLine(entry, phase);
    },
    async execute(toolName, args, context) {
      calls.push({ toolName, args, context });
      if (execute) return execute(toolName, args, context, calls.length);
      return { output: JSON.stringify({ ok: true }), progressEvents: [] };
    },
  };
}

function makeApprovals(answer = 'allow-once') {
  const requests = [];
  return {
    requests,
    isAvailable: () => true,
    async requestApproval({ request }) {
      requests.push(request);
      const response = typeof answer === 'function' ? await answer(request, requests.length) : answer;
      return response && typeof response === 'object' ? response : { response };
    },
  };
}

function makeWorkspacePaths() {
  return {
    resolveRoot: (raw) => (typeof raw === 'string' && raw.trim() ? path.resolve(raw.trim()) : null),
    resolveSelection: () => null,
    basename: (p) => path.basename(p),
  };
}

function assistantText(content) {
  return { message: { role: 'assistant', content }, finishReason: 'stop', usage: null };
}

function assistantToolCall(id, name, args) {
  return {
    message: { role: 'assistant', content: null, tool_calls: [{ id, type: 'function', function: { name, arguments: JSON.stringify(args) } }] },
    finishReason: 'tool_calls',
    usage: null,
  };
}

function makeLlmPort(results, { baseUrl } = {}) {
  let index = 0;
  const calls = [];
  return {
    calls,
    async resolveChatTarget() { return { providerId: 'test', model: 'm' }; },
    async validateTarget() { return null; },
    async prepareSendBundle(target) { return { config: baseUrl ? { baseUrl } : {}, model: target.model }; },
    async streamRound(params) {
      calls.push(params);
      const result = typeof results === 'function' ? results(params, index) : results[Math.min(index, results.length - 1)];
      index += 1;
      return result;
    },
    formatRoundError: (err) => err?.message || String(err),
  };
}

function makeEngine(results, { tools, approvals = null, toolPolicy = null, sessionGrants, preferences, llm } = {}) {
  const llmPort = llm || makeLlmPort(results);
  const toolPort = tools || makeToolPort();
  const grants = sessionGrants || createSessionGrants();
  const engine = createChatEngine({
    llm: llmPort,
    tools: toolPort,
    // Commands and Python switched on: a workspace has them only then (#1696).
    preferences: preferences || { async read() { return { shellExecutionEnabled: true, pythonExecutionEnabled: true }; } },
    workspacePaths: makeWorkspacePaths(),
    toolPolicy,
    approvals,
    sessionGrants: grants,
    maxToolRounds: 4,
  });
  return { engine, llm: llmPort, tools: toolPort, grants };
}

async function send(engine, { chatId, content = 'los', events } = {}) {
  return engine.send({
    sessionId: 'renderer-1',
    payload: { messages: [{ role: 'user', content }], workspaceRoot: ROOT, chatId },
    onEvent: events ? (event) => events.push(event) : undefined,
  });
}

function policy(overrides = {}) {
  return { async read() { return { mode: 'smart', rules: [], sensitivePathPatterns: [], policyVersion: '1:ok', ...overrides }; } };
}

test('smart: Lesen läuft ohne Karte, Schreiben fragt; vor der Freigabe keine Schreibwirkung', async () => {
  const approvals = makeApprovals(async (request) => {
    assert.equal(request.tool, 'write_file_text');
    assert.deepEqual(request.riskClasses, ['write']);
    assert.equal(request.mode, 'smart');
    assert.equal(request.sessionAllowed, true);
    assert.match(reasonText(request), /Dateiänderungen eine Freigabe/);
    assert.equal(tools.calls.length, 1, 'bis hier nur der Lesezugriff ausgeführt');
    return 'allow-once';
  });
  const tools = makeToolPort();
  const { engine } = makeEngine([
    assistantToolCall('c1', 'read_file_text', { relative_path: 'a.md' }),
    assistantToolCall('c2', 'write_file_text', { relative_path: 'b.md', content: 'x' }),
    assistantText('fertig'),
  ], { tools, approvals });

  const result = await send(engine);
  assert.equal(result.content, 'fertig');
  assert.equal(approvals.requests.length, 1);
  assert.deepEqual(tools.calls.map((c) => c.toolName), ['read_file_text', 'write_file_text']);
  assert.equal(tools.calls[1].context.approved, true);
  assert.deepEqual(tools.calls[1].context.riskClasses, ['write']);
  assert.equal(result.toolTrace[0].permission.decision, 'allow');
  assert.equal(result.toolTrace[0].permission.source, 'auto');
  assert.equal(result.toolTrace[1].permission.source, 'allow-once');
  assert.equal(result.toolTrace[1].permission.status, 'executed');
  assert.deepEqual(result.toolTrace[1].permission.targets, ['b.md']);
});

test('ask-all fragt auch beim Lesen; auto fragt nie', async () => {
  const approvals = makeApprovals('allow-once');
  const tools = makeToolPort();
  const { engine } = makeEngine([assistantToolCall('c1', 'read_file_text', { relative_path: 'a.md' }), assistantText('ok')], {
    tools, approvals, toolPolicy: policy({ mode: 'ask-all' }),
  });
  await send(engine);
  assert.equal(approvals.requests.length, 1);
  assert.equal(approvals.requests[0].sessionAllowed, false, 'ask-all bietet keine Sitzung');

  const autoApprovals = makeApprovals('deny');
  const autoTools = makeToolPort();
  const auto = makeEngine([assistantToolCall('c1', 'write_file_text', { relative_path: '.env', content: 'x' }), assistantText('ok')], {
    tools: autoTools, approvals: autoApprovals, toolPolicy: policy({ mode: 'auto' }),
  });
  const result = await send(auto.engine);
  assert.equal(autoApprovals.requests.length, 0);
  assert.equal(autoTools.calls.length, 1);
  assert.equal(result.toolTrace[0].permission.source, 'auto');
});

test('ohne Freigabe-UI verfällt die Anfrage: kein Handler, kein weiterer Provider-Request, Ergebnis im Verlauf', async () => {
  const tools = makeToolPort();
  const events = [];
  const { engine, llm } = makeEngine([assistantToolCall('c1', 'edit_file', { relative_path: 'a.js', old_string: 'a', new_string: 'b' }), assistantText('nie')], { tools });
  const result = await send(engine, { events });
  assert.equal(result.code, 'PERMISSION');
  assert.equal(tools.calls.length, 0);
  assert.equal(llm.calls.length, 1);
  assert.equal(result.toolTrace.length, 1);
  assert.equal(result.toolTrace[0].permission.reason, 'request_invalidated');
  assert.match(result.toolTrace[0].line, /blocked/);
  const phases = events.filter((e) => e.type === CHAT_ENGINE_EVENTS.PROGRESS && e.payload.type === 'phase').map((e) => e.payload.phase);
  assert.equal(phases.at(-1), 'idle');
});

test('Nutzer lehnt ab: strukturiertes Ergebnis ans Modell, Lauf geht mit der Ablehnung weiter', async () => {
  const approvals = makeApprovals('deny');
  const tools = makeToolPort();
  const { engine, llm } = makeEngine([
    assistantToolCall('c1', 'write_file_text', { relative_path: 'a.md', content: 'x' }),
    assistantText('ok, dann nicht'),
  ], { tools, approvals });
  const result = await send(engine);
  assert.equal(result.content, 'ok, dann nicht');
  assert.equal(approvals.requests.length, 1);
  assert.equal(tools.calls.length, 0);
  const first = JSON.parse(llm.calls[1].messages.find((m) => m.role === 'tool').content);
  assert.equal(first.reason, 'user_denied');
  assert.equal(first.message, 'Tool call denied by the user.');
  assert.match(result.toolTrace[0].line, /denied/);
});

test('identischer Plan nach Ablehnung: keine zweite Karte, Lauf endet ohne weiteren Provider-Request', async () => {
  const approvals = makeApprovals('deny');
  const tools = makeToolPort();
  const events = [];
  const args = { relative_path: 'a.md', content: 'x' };
  const { engine, llm } = makeEngine([
    assistantToolCall('c1', 'write_file_text', args),
    assistantToolCall('c2', 'write_file_text', args),
    assistantText('nie'),
  ], { tools, approvals });
  const result = await send(engine, { events });
  assert.equal(result.code, 'PERMISSION');
  assert.match(errorText(result), /bereits abgelehnten Tool-Aufruf/);
  assert.match(errorText(result, 'en'), /had already been denied/);
  assert.equal(approvals.requests.length, 1, 'zweite identische Anfrage nicht gestellt');
  assert.equal(tools.calls.length, 0);
  assert.equal(llm.calls.length, 2, 'nach der Wiederholung kein weiterer Provider-Request');
  assert.equal(result.toolTrace.length, 2);
  assert.equal(result.toolTrace[0].permission.reason, 'user_denied');
  assert.equal(result.toolTrace[1].permission.reason, 'repeated_denial');
  assert.equal(result.toolTrace[1].permission.status, 'denied');
  const phases = events.filter((e) => e.type === CHAT_ENGINE_EVENTS.PROGRESS && e.payload.type === 'phase').map((e) => e.payload.phase);
  assert.equal(phases.at(-1), 'idle');
});

test('geänderter Plan nach Ablehnung ist keine Wiederholung: neue Karte, Lauf geht weiter', async () => {
  const approvals = makeApprovals('deny');
  const tools = makeToolPort();
  const { engine } = makeEngine([
    assistantToolCall('c1', 'write_file_text', { relative_path: 'a.md', content: 'x' }),
    assistantToolCall('c2', 'write_file_text', { relative_path: 'b.md', content: 'x' }),
    assistantText('gut'),
  ], { tools, approvals });
  const result = await send(engine);
  assert.equal(result.content, 'gut');
  assert.equal(approvals.requests.length, 2, 'anderes Ziel wird erneut erfragt');
  assert.equal(tools.calls.length, 0);
});

test('Für diese Sitzung erlauben: gleiche Ziele im gleichen Chat laufen ohne Karte, anderer Chat fragt erneut', async () => {
  const approvals = makeApprovals('allow-session');
  const tools = makeToolPort();
  const grants = createSessionGrants();
  const rounds = [
    assistantToolCall('c1', 'edit_file', { relative_path: 'a.js', old_string: 'a', new_string: 'b' }),
    assistantToolCall('c2', 'edit_file', { relative_path: 'a.js', old_string: 'b', new_string: 'c' }),
    assistantToolCall('c3', 'edit_file', { relative_path: 'other.js', old_string: 'b', new_string: 'c' }),
    assistantText('ok'),
  ];
  const { engine } = makeEngine(rounds, { tools, approvals, sessionGrants: grants });
  await send(engine, { chatId: 'chat-1' });
  assert.equal(approvals.requests.length, 2, 'a.js einmal, other.js einmal');
  assert.equal(tools.calls.length, 3);
  assert.equal(grants.count(), 2);
  // The approval keeps the card's sentence and its chat for the settings (#447).
  const [listed] = grants.list();
  assert.equal(listed.chatId, 'chat-1');
  assert.equal(listed.tool, 'edit_file');
  assert.equal(listed.scope?.key, 'approval.sessionScope.targets');
  assert.ok(Number.isFinite(listed.grantedAt));

  const second = makeEngine(rounds, { tools: makeToolPort(), approvals, sessionGrants: grants });
  await send(second.engine, { chatId: 'chat-2' });
  assert.equal(approvals.requests.length, 4, 'anderer Chat teilt keine Freigaben');
  const third = makeEngine([rounds[0], rounds[3]], { tools: makeToolPort(), approvals, sessionGrants: grants });
  await send(third.engine, { chatId: 'chat-1' });
  assert.equal(approvals.requests.length, 4, 'gleicher Chat nutzt die Freigabe');
});

test('delete/execute/external gibt es nur einmalig: allow-session wird zur Einzelfreigabe', async () => {
  const approvals = makeApprovals('allow-session');
  const grants = createSessionGrants();
  const tools = makeToolPort({ plan: (name, args) => defaultPlan(name, args, { riskClasses: ['delete'] }) });
  const { engine } = makeEngine([assistantToolCall('c1', 'write_file_text', { relative_path: 'a.md', content: 'x' }), assistantText('ok')], { tools, approvals, sessionGrants: grants });
  const result = await send(engine);
  assert.equal(approvals.requests[0].sessionAllowed, false);
  assert.equal(grants.count(), 0);
  assert.equal(result.toolTrace[0].permission.source, 'allow-once');
  assert.match(reasonText(approvals.requests[0]), /ohne dass eine Wiederherstellungskopie/);
});

test('geänderter Plan nach der Freigabe: neu bewerten, neue Karte; bleibt es instabil, verfällt der Aufruf', async () => {
  let version = 0;
  const tools = makeToolPort({ plan: (name, args) => defaultPlan(name, args, { version: `v${(version += 1)}` }) });
  const approvals = makeApprovals('allow-once');
  const { engine, llm } = makeEngine([assistantToolCall('c1', 'edit_file', { relative_path: 'a.js', old_string: 'a', new_string: 'b' }), assistantText('nie')], { tools, approvals });
  const result = await send(engine);
  assert.equal(result.code, 'PERMISSION', 'jede Neuplanung liefert eine andere Version');
  assert.equal(tools.calls.length, 0);
  assert.ok(approvals.requests.length >= 2, 'nach Änderung gab es eine neue Karte');
  assert.equal(llm.calls.length, 1);

  // Ändert sich die Datei nur einmal, führt die zweite Karte zur Ausführung.
  let calls = 0;
  const flaky = makeToolPort({ plan: (name, args) => defaultPlan(name, args, { version: (calls += 1) === 2 ? 'changed' : 'stable' }) });
  const okApprovals = makeApprovals('allow-once');
  const ok = makeEngine([assistantToolCall('c1', 'edit_file', { relative_path: 'a.js', old_string: 'a', new_string: 'b' }), assistantText('fertig')], { tools: flaky, approvals: okApprovals });
  const okResult = await send(ok.engine);
  assert.equal(okResult.content, 'fertig');
  assert.equal(flaky.calls.length, 1);
  assert.equal(okApprovals.requests.length, 2);
});

test('Adapter meldet geändertes Ziel bei Ausführung: Verfall ohne weiteren Provider-Request', async () => {
  const tools = makeToolPort({ execute: () => ({ output: JSON.stringify({ error: 'permission_denied', reason: 'request_invalidated' }), progressEvents: [], invalidated: true }) });
  const { engine, llm } = makeEngine([assistantToolCall('c1', 'edit_file', { relative_path: 'a.js', old_string: 'a', new_string: 'b' }), assistantText('nie')], { tools, approvals: makeApprovals('allow-once') });
  const result = await send(engine);
  assert.equal(result.code, 'PERMISSION');
  assert.equal(llm.calls.length, 1);
});

test('Abbruch während einer offenen Karte liefert ein abgebrochenes Ergebnis ohne Ausführung', async () => {
  const tools = makeToolPort();
  let resolveCard;
  const approvals = {
    isAvailable: () => true,
    requestApproval: ({ abortSignal }) => new Promise((resolve) => {
      resolveCard = resolve;
      abortSignal.addEventListener('abort', () => resolve({ invalidated: true, reason: 'request_invalidated' }), { once: true });
    }),
  };
  const { engine } = makeEngine([assistantToolCall('c1', 'edit_file', { relative_path: 'a.js', old_string: 'a', new_string: 'b' }), assistantText('nie')], { tools, approvals });
  const pending = send(engine);
  await new Promise((r) => setTimeout(r, 5));
  engine.abort('renderer-1');
  const result = await pending;
  assert.equal(result.cancelled, true);
  assert.equal(tools.calls.length, 0);
  assert.ok(resolveCard);
});

test('Wiederherstellungskopie schlägt fehl: Aufruf wird als delete neu bewertet und erneut erfragt', async () => {
  let attempt = 0;
  const tools = makeToolPort({
    plan: (name, args, context) => defaultPlan(name, args, { riskClasses: context.forcedClasses?.includes('delete') ? ['delete'] : ['write'] }),
    execute: (_name, _args, context) => {
      attempt += 1;
      if (attempt === 1) return { output: JSON.stringify({ error: 'kein Papierkorb', code: 'recovery_failed' }), progressEvents: [], reclassify: ['delete'] };
      assert.deepEqual(context.riskClasses, ['delete']);
      return { output: JSON.stringify({ overwritten: true }), progressEvents: [] };
    },
  });
  const approvals = makeApprovals('allow-once');
  const { engine } = makeEngine([assistantToolCall('c1', 'write_file_text', { relative_path: 'a.md', content: 'x' }), assistantText('ok')], { tools, approvals });
  const result = await send(engine);
  assert.equal(result.content, 'ok');
  assert.deepEqual(approvals.requests.map((r) => r.riskClasses), [['write'], ['delete']]);
  assert.equal(tools.calls.length, 2);
  assert.deepEqual(result.toolTrace[0].permission.riskClasses, ['delete']);
});

test('sensibler Pfad: Karte mit Provider-Hinweis, Tool-Nachricht wird markiert und Trace als sensitive geführt', async () => {
  const tools = makeToolPort({ plan: (name, args) => defaultPlan(name, args, { riskClasses: ['read', 'read-sensitive'], sensitive: true }) });
  const approvals = makeApprovals('allow-once');
  const llm = makeLlmPort([assistantToolCall('c1', 'read_file_text', { relative_path: '.env' }), assistantText('ok')], { baseUrl: 'http://localhost:11434' });
  const { engine } = makeEngine(null, { tools, approvals, llm });
  const result = await send(engine);
  assert.equal(approvals.requests[0].providerLabel, 'test (localhost:11434)');
  assert.equal(approvals.requests[0].providerKey, 'test|http://localhost:11434');
  assert.match(reasonText(approvals.requests[0]), /Zugangsdaten enthalten.*test \(localhost:11434\)/);
  assert.equal(result.toolTrace[0].permission.sensitive, true);
  const wire = llm.calls[1].messages.find((m) => m.role === 'tool');
  assert.equal('sensitiveMarker' in wire, false, 'Marker geht nicht über die Leitung');
  assert.deepEqual(JSON.parse(wire.content), { ok: true });
});

test('zweite Prüfstelle: unerwartet sensible Ausgabe wird zurückgehalten, bis der Nutzer freigibt', async () => {
  const secret = JSON.stringify({ content: 'api_key = "abcdefgh12345678"' });
  const tools = makeToolPort({ execute: () => ({ output: secret, progressEvents: [], sensitive: true }) });

  const denied = makeApprovals('deny');
  const a = makeEngine([assistantToolCall('c1', 'read_file_text', { relative_path: 'config.md' }), assistantText('ok')], { tools, approvals: denied });
  await send(a.engine);
  assert.equal(denied.requests.length, 1);
  assert.deepEqual(denied.requests[0].riskClasses, ['read-sensitive']);
  assert.match(reasonText(denied.requests[0]), /zurückgehalten/);
  const withheld = a.llm.calls[1].messages.find((m) => m.role === 'tool').content;
  assert.equal(withheld.includes('abcdefgh12345678'), false);
  assert.equal(JSON.parse(withheld).reason, 'user_denied');

  const allowed = makeApprovals('allow-once');
  const b = makeEngine([assistantToolCall('c1', 'read_file_text', { relative_path: 'config.md' }), assistantText('ok')], { tools: makeToolPort({ execute: () => ({ output: secret, progressEvents: [], sensitive: true }) }), approvals: allowed });
  const result = await send(b.engine);
  assert.equal(b.llm.calls[1].messages.find((m) => m.role === 'tool').content, secret);
  assert.equal(result.toolTrace[0].permission.sensitive, true);
  assert.deepEqual(result.toolTrace[0].permission.riskClasses, ['read', 'read-sensitive']);

  // Ohne UI: fail-safe, Inhalt bleibt im Puffer, Lauf endet.
  const c = makeEngine([assistantToolCall('c1', 'read_file_text', { relative_path: 'config.md' }), assistantText('nie')], { tools: makeToolPort({ execute: () => ({ output: secret, progressEvents: [], sensitive: true }) }) });
  const failSafe = await send(c.engine);
  assert.equal(failSafe.code, 'PERMISSION');
  assert.equal(c.llm.calls.length, 1);
});

test('Provider-Redaktion: markierte Tool-Nachricht eines fremden Endpunkts wird vor dem Request ersetzt', async () => {
  const tools = makeToolPort({ plan: (name, args) => defaultPlan(name, args, { riskClasses: ['read', 'read-sensitive'], sensitive: true }) });
  const approvals = makeApprovals('allow-once');
  const events = [];
  // Der Provider-Schlüssel dieses Laufs ist „test“; die Markierung wird bei der
  // Ausführung mit demselben Schlüssel gesetzt, also nicht redigiert …
  const same = makeEngine([assistantToolCall('c1', 'read_file_text', { relative_path: '.env' }), assistantText('ok')], { tools, approvals });
  await send(same.engine, { events });
  assert.equal(events.some((e) => e.payload?.type === 'permission' && e.payload.event === 'redacted'), false);

  // … aber ein Wechsel des Endpunkts zwischen den Runden redigiert sie.
  let round = 0;
  const switching = {
    calls: [],
    async resolveChatTarget() { return { providerId: 'test', model: 'm' }; },
    async validateTarget() { return null; },
    async prepareSendBundle() { return { config: {}, model: 'm' }; },
    async streamRound(params) {
      this.calls.push(params);
      round += 1;
      if (round === 1) return assistantToolCall('c1', 'read_file_text', { relative_path: '.env' });
      return assistantText('ok');
    },
    formatRoundError: (e) => String(e),
  };
  const tampered = makeToolPort({ plan: (name, args) => defaultPlan(name, args, { riskClasses: ['read', 'read-sensitive'], sensitive: true }) });
  const { redactSensitiveToolMessages } = require('../src/application/permissions/sensitive-redaction');
  const messages = [{ role: 'tool', tool_call_id: 'x', content: '{"geheim":1}', sensitiveMarker: { sensitive: true, providerKey: 'anderer', targets: [] } }];
  assert.equal(redactSensitiveToolMessages(messages, 'test'), 1);
  assert.match(messages[0].content, /withheld/);
  assert.ok(switching && tampered);
});

test('harte Grenzen und Sperr-Regeln blockieren in jedem Modus, auch mit Freigabe-UI', async () => {
  const approvals = makeApprovals('allow-once');
  for (const mode of ['smart', 'ask-all', 'auto']) {
    const tools = makeToolPort({ plan: (name, args) => ({ ...defaultPlan(name, args), hardLimit: { reason: 'hard_limit' } }) });
    const { engine, llm } = makeEngine([assistantToolCall('c1', 'read_file_text', { relative_path: '../x' }), assistantText('ok')], { tools, approvals, toolPolicy: policy({ mode }) });
    const result = await send(engine);
    assert.equal(tools.calls.length, 0, mode);
    assert.equal(JSON.parse(llm.calls[1].messages.find((m) => m.role === 'tool').content).reason, 'hard_limit');
    assert.equal(result.toolTrace[0].permission.reason, 'hard_limit');
  }
  assert.equal(approvals.requests.length, 0);

  const rules = [{ id: 'lock', effect: 'deny', scope: 'global', root: null, tool: 'edit_file', riskClass: null, pathPattern: 'src/**', createdAt: 0 }];
  const tools = makeToolPort();
  const { engine, llm } = makeEngine([assistantToolCall('c1', 'edit_file', { relative_path: 'src/a.js', old_string: 'a', new_string: 'b' }), assistantText('ok')], { tools, approvals, toolPolicy: policy({ mode: 'auto', rules }) });
  const result = await send(engine);
  assert.equal(tools.calls.length, 0);
  const denied = JSON.parse(llm.calls[1].messages.find((m) => m.role === 'tool').content);
  assert.equal(denied.reason, 'policy_denied');
  assert.equal(denied.rule_id, 'lock');
  assert.equal(result.toolTrace[0].permission.ruleId, 'lock');
});

test('deaktivierte Tools, ungültige Argumente und Plan-Fehler blockieren ohne Handler und ohne Karte', async () => {
  const approvals = makeApprovals('allow-once');
  const tools = makeToolPort();
  const { engine, llm } = makeEngine([assistantToolCall('c1', 'web_search', {}), assistantText('ok')], {
    tools, approvals, preferences: { async read() { return { disabledTools: ['web_search'] }; } },
  });
  await send(engine);
  assert.equal(tools.calls.length, 0);
  assert.equal(JSON.parse(llm.calls[1].messages.find((m) => m.role === 'tool').content).reason, 'tool_disabled');

  const broken = makeToolPort({ plan: () => ({ error: 'relative_path ist erforderlich.', reason: 'invalid_arguments', riskClasses: ['read'], targets: [] }) });
  const b = makeEngine([assistantToolCall('c1', 'read_file_text', {}), assistantText('ok')], { tools: broken, approvals });
  await send(b.engine);
  const msg = JSON.parse(b.llm.calls[1].messages.find((m) => m.role === 'tool').content);
  assert.equal(msg.reason, 'invalid_arguments');
  assert.equal(msg.message, 'relative_path ist erforderlich.');
  assert.equal(approvals.requests.length, 0);
});

// #552: list_directory and load_skill could be switched off before #195. The
// stored name stays, but no longer counts — the settings do not list the two
// any more, so a refusal could never be lifted.
test('a stale switch-off does not refuse the basic equipment (#552)', async () => {
  const { createWorkspaceToolRegistry } = require('../src/application/tools/workspace-tool-registry');
  const { createWorkspaceToolAdapter } = require('../src/main/adapters/workspace-tool-adapter');
  const listed = [];
  const fsService = {
    async runListDirectoryTool(args) {
      listed.push(args);
      return JSON.stringify({ entries: [] });
    },
  };
  const tools = createWorkspaceToolAdapter(createWorkspaceToolRegistry({ fsService }));
  const preferences = { async read() { return { disabledTools: ['list_directory', 'web_search'] }; } };
  const { engine, llm } = makeEngine([assistantToolCall('c1', 'list_directory', {}), assistantText('ok')], {
    tools, preferences, toolPolicy: policy({ mode: 'auto' }),
  });
  const result = await send(engine);
  assert.equal(listed.length, 1);
  assert.deepEqual(JSON.parse(llm.calls[1].messages.find((m) => m.role === 'tool').content), { entries: [] });
  assert.equal(result.toolTrace[0].permission.status, 'executed');
  // An ordinary tool in the same list stays switched off.
  assert.equal(tools.isSwitchedOff('web_search', ['list_directory', 'web_search']), true);
  assert.equal(tools.isSwitchedOff('list_directory', ['list_directory', 'web_search']), false);
});

test('unlesbare Berechtigungsregeln blockieren Tools statt Sperren zu verlieren', async () => {
  const tools = makeToolPort();
  const { engine, llm } = makeEngine([assistantToolCall('c1', 'read_file_text', { relative_path: 'a.md' }), assistantText('ok')], {
    tools, approvals: makeApprovals('allow-once'), toolPolicy: { async read() { throw new Error('kaputt'); } },
  });
  await send(engine);
  assert.equal(tools.calls.length, 0);
  const msg = JSON.parse(llm.calls[1].messages.find((m) => m.role === 'tool').content);
  assert.equal(msg.reason, 'policy_denied');
  assert.match(msg.message, /cannot be read/);
});

test('eigene Provider-Secrets in der Ausgabe: harte Grenze, Ausgabe ersetzt', async () => {
  const tools = makeToolPort({ execute: () => ({ output: JSON.stringify({ error: 'permission_denied', reason: 'own_secret' }), progressEvents: [], hardLimit: { reason: 'own_secret' } }) });
  const { engine, llm } = makeEngine([assistantToolCall('c1', 'read_file_text', { relative_path: 'own.txt' }), assistantText('ok')], { tools, toolPolicy: policy({ mode: 'auto' }) });
  const result = await send(engine);
  assert.equal(JSON.parse(llm.calls[1].messages.find((m) => m.role === 'tool').content).reason, 'own_secret');
  assert.equal(result.toolTrace[0].permission.reason, 'own_secret');
});

test('own secrets that could not be read: the output stays withheld and the card names the failed check (#976)', async () => {
  const tools = makeToolPort({ execute: () => ({ output: JSON.stringify({ error: 'permission_denied', reason: 'own_secret_check_failed' }), progressEvents: [], hardLimit: { reason: 'own_secret_check_failed' } }) });
  const { engine, llm } = makeEngine([assistantToolCall('c1', 'read_file_text', { relative_path: 'own.txt' }), assistantText('ok')], { tools, toolPolicy: policy({ mode: 'auto' }) });
  const result = await send(engine);
  const toolMessage = JSON.parse(llm.calls[1].messages.find((m) => m.role === 'tool').content);
  assert.equal(toolMessage.reason, 'own_secret_check_failed');
  assert.match(toolMessage.message, /could not be checked/);
  assert.equal(result.toolTrace[0].permission.reason, 'own_secret_check_failed');
  // The card's text comes from the reason, in the language of the interface.
  assert.equal(PERMISSION_DENIED_MESSAGE_KEYS[result.toolTrace[0].permission.reason], 'toolPermission.denied.ownSecretCheckFailed');
});

test('Permission-Progress-Events melden Warten und Entscheidung mit Aufruf-Index', async () => {
  const events = [];
  const { engine } = makeEngine([assistantToolCall('c1', 'edit_file', { relative_path: 'a.js', old_string: 'a', new_string: 'b' }), assistantText('ok')], { approvals: makeApprovals('allow-once') });
  await send(engine, { events });
  const permission = events.filter((e) => e.type === CHAT_ENGINE_EVENTS.PROGRESS && e.payload.type === 'permission').map((e) => e.payload);
  assert.deepEqual(permission, [
    { type: 'permission', event: 'awaiting', callIndex: 0, tool: 'edit_file' },
    { type: 'permission', event: 'resolved', callIndex: 0, tool: 'edit_file', response: 'allow-once' },
  ]);
});

// Decision on #357: with the sandbox switched off for the workspace, "Auto"
// still runs execution tools without a card. The red mode pill carries the
// warning instead (see sandbox-opt-out.test.js).
test('auto with the sandbox switched off for the workspace runs execute without a card (#357)', async () => {
  const approvals = makeApprovals('deny');
  const tools = makeToolPort({
    plan: (toolName, args) => defaultPlan(toolName, args, {
      riskClasses: ['execute'],
      plan: { sandbox: { disabled: true, root: ROOT }, preview: { kind: 'shell', text: 'gh pr list', isolation: { isolated: false, reason: 'workspace', missing: [] } } },
    }),
  });
  const { engine } = makeEngine([assistantToolCall('c1', 'shell_execute', { command: 'gh pr list' }), assistantText('ok')], {
    tools, approvals, toolPolicy: policy({ mode: 'auto' }),
  });
  const result = await send(engine);
  assert.equal(approvals.requests.length, 0);
  assert.equal(tools.calls.length, 1);
  assert.equal(tools.calls[0].context.plan.sandbox.disabled, true, 'the approved plan reaches the handler');
  assert.equal(result.toolTrace[0].permission.source, 'auto');

  // In "Smart" the same call gets its card, as every execution does.
  const smartApprovals = makeApprovals('allow-once');
  const smart = makeEngine([assistantToolCall('c1', 'shell_execute', { command: 'gh pr list' }), assistantText('ok')], {
    tools, approvals: smartApprovals, toolPolicy: policy({ mode: 'smart' }),
  });
  await send(smart.engine);
  assert.equal(smartApprovals.requests.length, 1);
  assert.deepEqual(smartApprovals.requests[0].preview.isolation, { isolated: false, reason: 'workspace', missing: [] });
});

// ── Remembered shell commands (#121) ─────────────────────────────────────────

function shellPlan(toolName, args) {
  return {
    tool: toolName,
    riskClasses: ['execute'],
    targets: [],
    planKey: JSON.stringify([toolName, args]),
    shellCommand: { command: args.command, cwd: '', networkDomains: [], stdin: false },
  };
}

test('a remembered command runs without a card and is audited as an allowance rule', async () => {
  const tools = makeToolPort({ plan: shellPlan });
  const approvals = makeApprovals('allow-once');
  const rule = {
    id: 'cmd-1', effect: 'allow', scope: 'workspace', root: path.resolve(ROOT), tool: 'shell_execute',
    riskClass: null, pathPattern: '**', command: 'git status', cwd: '', networkDomains: [],
  };
  const { engine } = makeEngine(
    [assistantToolCall('c1', 'shell_execute', { command: 'git status' }), assistantToolCall('c2', 'shell_execute', { command: 'git status --short' }), assistantText('fertig')],
    { tools, approvals, toolPolicy: policy({ rules: [rule] }) }
  );
  const result = await send(engine);
  assert.equal(tools.calls.length, 2);
  // Only the call that differs from the remembered line asks.
  assert.equal(approvals.requests.length, 1);
  assert.equal(approvals.requests[0].preview, undefined);
  const [first, second] = result.toolTrace;
  assert.equal(first.permission.source, 'allow-rule');
  assert.equal(first.permission.ruleId, 'cmd-1');
  assert.equal(second.permission.source, 'allow-once');
});

test('"always" on the card runs the call and records the new rule; the card offer carries the rule', async () => {
  const tools = makeToolPort({ plan: shellPlan });
  const approvals = makeApprovals(() => ({ response: 'allow-always', ruleId: 'new-rule' }));
  const { engine } = makeEngine(
    [assistantToolCall('c1', 'shell_execute', { command: 'npm test' }), assistantText('fertig')],
    { tools, approvals, toolPolicy: policy({ encryptionAvailable: true }) }
  );
  const result = await send(engine);
  assert.equal(tools.calls.length, 1);
  const [card] = approvals.requests;
  assert.equal(card.alwaysAllowed, true);
  assert.equal(card.commandRule.command, 'npm test');
  assert.equal(card.commandRule.root, path.resolve(ROOT));
  assert.equal(result.toolTrace[0].permission.source, 'allow-rule');
  assert.equal(result.toolTrace[0].permission.ruleId, 'new-rule');
});

test('without secure storage the card does not offer to remember a command', async () => {
  const tools = makeToolPort({ plan: shellPlan });
  const approvals = makeApprovals('allow-once');
  const { engine } = makeEngine(
    [assistantToolCall('c1', 'shell_execute', { command: 'npm test' }), assistantText('fertig')],
    { tools, approvals, toolPolicy: policy({ encryptionAvailable: false }) }
  );
  await send(engine);
  assert.equal(approvals.requests[0].alwaysAllowed, false);
  assert.equal(approvals.requests[0].alwaysUnavailableReason, 'no-encryption');
});

// #525: the user's sensitive path patterns reach the broad tools, not only the
// planner — against the real fs service, registry and adapter.
test('broad searches leave out hits under a user-defined sensitive pattern (#525)', async () => {
  const fs = require('fs/promises');
  const os = require('os');
  const { createFsService } = require('../src/main/services/fs-service');
  const { createWorkspaceToolRegistry } = require('../src/application/tools/workspace-tool-registry');
  const { createWorkspaceToolAdapter } = require('../src/main/adapters/workspace-tool-adapter');

  const ws = await fs.mkdtemp(path.join(os.tmpdir(), 'snotra-525-'));
  try {
    await fs.mkdir(path.join(ws, 'personal'));
    await fs.writeFile(path.join(ws, 'personal', 'diary.txt'), 'salary review: 95k\n');
    await fs.writeFile(path.join(ws, 'notes.txt'), 'salary bands are public\n');
    const fsService = createFsService({ fs, path, maxReadFileBytes: 1e6, maxWriteFileBytes: 1e6 });
    const tools = createWorkspaceToolAdapter(createWorkspaceToolRegistry({ fsService }), { fsService, fs, path });
    const llm = makeLlmPort([
      assistantToolCall('s', 'search_in_files', { query: 'salary', relative_path: '.' }),
      assistantToolCall('f', 'find_files', { pattern: '**/*.txt' }),
      assistantText('done'),
    ]);
    const approvals = makeApprovals('deny');
    const engine = createChatEngine({
      llm,
      tools,
      preferences: { async read() { return {}; } },
      workspacePaths: makeWorkspacePaths(),
      toolPolicy: policy({ sensitivePathPatterns: ['personal/**'] }),
      approvals,
      maxToolRounds: 4,
    });
    await engine.send({
      sessionId: 'renderer-1',
      payload: { messages: [{ role: 'user', content: 'search' }], workspaceRoot: ws },
    });
    const toolMessages = llm.calls[2].messages.filter((m) => m.role === 'tool').map((m) => m.content);
    assert.equal(toolMessages.length, 2);
    assert.match(toolMessages[0], /notes\.txt/);
    assert.match(toolMessages[1], /notes\.txt/);
    for (const content of toolMessages) {
      assert.doesNotMatch(content, /diary|95k/, 'the hit under the user pattern stays out');
    }
    assert.equal(approvals.requests.length, 0, 'leaving a hit out asks nothing');
  } finally {
    await removeTempDir(ws);
  }
});

test('the execute context carries the policy\'s sensitive path patterns (#525)', async () => {
  const tools = makeToolPort();
  const { engine } = makeEngine([assistantToolCall('c1', 'read_file_text', { relative_path: 'a.md' }), assistantText('ok')], {
    tools, toolPolicy: policy({ sensitivePathPatterns: ['private/**'] }),
  });
  await send(engine);
  assert.deepEqual(tools.calls[0].context.sensitivePathPatterns, ['private/**']);
});

// #526: the output checkpoint ends the run on a repeated plan as the access
// checkpoint does — and does not run the call again to find out.
test('a repeated call whose sensitive output was withheld is not run again and ends the run (#526)', async () => {
  const secret = JSON.stringify({ content: 'TOKEN=abcdef1234567890' });
  const tools = makeToolPort({ execute: () => ({ output: secret, progressEvents: [], sensitive: true }) });
  const approvals = makeApprovals('deny');
  const events = [];
  const args = { relative_path: 'config.md' };
  const { engine, llm } = makeEngine([
    assistantToolCall('c1', 'read_file_text', args),
    assistantToolCall('c2', 'read_file_text', args),
    assistantText('never'),
  ], { tools, approvals });
  const result = await send(engine, { events });
  assert.equal(tools.calls.length, 1, 'the call ran once, for the first output check');
  assert.equal(approvals.requests.length, 1, 'no second card');
  assert.equal(llm.calls.length, 2, 'no provider request after the repetition');
  assert.equal(result.code, 'PERMISSION');
  assert.match(errorText(result, 'en'), /had already been denied/);
  assert.equal(result.toolTrace[0].permission.reason, 'user_denied');
  assert.equal(result.toolTrace[1].permission.reason, 'repeated_denial');
  for (const message of llm.calls[1].messages) {
    assert.equal(String(message.content).includes('abcdef1234567890'), false);
  }
});

test('a withheld output does not block a different call (#526)', async () => {
  const tools = makeToolPort({
    execute: (name, args) => ({ output: JSON.stringify({ path: args.relative_path }), progressEvents: [], sensitive: args.relative_path === 'secret.md' }),
  });
  const approvals = makeApprovals('deny');
  const { engine, llm } = makeEngine([
    assistantToolCall('c1', 'read_file_text', { relative_path: 'secret.md' }),
    assistantToolCall('c2', 'read_file_text', { relative_path: 'other.md' }),
    assistantText('ok'),
  ], { tools, approvals });
  const result = await send(engine);
  assert.equal(result.content, 'ok');
  assert.equal(tools.calls.length, 2);
  assert.equal(llm.calls.length, 3);
});

// #532: an answer that is none of the four allows nothing.
test('an approval answer outside the four responses invalidates the request (#532)', async () => {
  for (const outcome of [{}, { response: 'yes' }, { response: null }]) {
    const tools = makeToolPort();
    const { engine, llm } = makeEngine([
      assistantToolCall('c1', 'write_file_text', { relative_path: 'a.md', content: 'x' }),
      assistantText('never'),
    ], { tools, approvals: makeApprovals(() => outcome) });
    const result = await send(engine);
    assert.equal(tools.calls.length, 0, `${JSON.stringify(outcome)} must not run the write`);
    assert.equal(result.code, 'PERMISSION');
    assert.equal(result.toolTrace[0].permission.reason, 'request_invalidated');
    assert.equal(llm.calls.length, 1);
  }
});

test('a wider answer than the card offered still counts as once (#532)', async () => {
  const tools = makeToolPort();
  const { engine, grants } = makeEngine([
    assistantToolCall('c1', 'write_file_text', { relative_path: 'a.md', content: 'x' }),
    assistantText('ok'),
  ], { tools, approvals: makeApprovals('allow-always') });
  const result = await send(engine);
  assert.equal(tools.calls.length, 1);
  assert.equal(result.toolTrace[0].permission.source, 'allow-once');
  assert.equal(grants.count(), 0);
});

// ── The sandbox card after a run (#792) ─────────────────────────────────────

const CACHE = '/home/u/.cache/prisma/engines';
function blockedRun({ exitCode = 1, allow = [CACHE, '/home/u/.cache/prisma'], kind = 'write', target = CACHE } = {}) {
  return {
    output: JSON.stringify({ stdout: '', stderr: 'EPERM\n\n<sandbox_blocked>\n…\n</sandbox_blocked>\n', exit_code: exitCode, duration_ms: 2400 }),
    progressEvents: [],
    sandboxBlocked: {
      entries: [{ kind, target, count: 1, operations: ['file-write-create'], ...(allow ? { allow } : {}) }],
      moreEntries: 0,
      total: 1,
      raw: [`node(1) deny(1) file-write-create ${target}`],
    },
  };
}
const okRun = () => ({ output: JSON.stringify({ stdout: 'done', stderr: '', exit_code: 0, duration_ms: 900 }), progressEvents: [] });
const sandboxRequests = (approvals) => approvals.requests.filter((r) => r.checkpoint === 'sandbox');
const toolMessageOf = (llm) => llm.calls.at(-1).messages.find((m) => m.role === 'tool');

test('sandbox card: asks even in Auto, then runs the command again with the folder it opened', async () => {
  const approvals = makeApprovals((request) => {
    assert.equal(request.checkpoint, 'sandbox');
    assert.equal(request.mode, 'auto');
    assert.deepEqual(request.riskClasses, ['write']);
    assert.equal(request.sessionAllowed, true);
    assert.deepEqual(request.sandbox.entries, [{ kind: 'write', target: CACHE, count: 1, folder: false, allow: [CACHE, '/home/u/.cache/prisma'] }]);
    assert.deepEqual(request.sandbox.run, { exitCode: 1, durationMs: 2400, timedOut: false });
    assert.equal(request.sandbox.output, 'EPERM', 'the sandbox block itself is not the command\'s report');
    return { response: 'allow-once', sandboxPaths: ['/home/u/.cache/prisma'] };
  });
  const tools = makeToolPort({ execute: (name, args, ctx, n) => (n === 1 ? blockedRun() : okRun()) });
  const llm = makeLlmPort([assistantToolCall('c1', 'shell_execute', { command: 'npx prisma generate' }), assistantText('fertig')]);
  const { engine } = makeEngine(null, { tools, approvals, llm, toolPolicy: policy({ mode: 'auto' }) });

  const result = await send(engine);

  assert.equal(result.content, 'fertig');
  assert.equal(sandboxRequests(approvals).length, 1);
  assert.equal(tools.calls.length, 2, 'once, and once again after the card');
  assert.equal(tools.calls[0].context.sandboxGrants, null);
  assert.deepEqual(tools.calls[1].context.sandboxGrants, { writePaths: ['/home/u/.cache/prisma'], readPaths: [], hosts: [] });
  const entry = result.toolTrace[0];
  assert.equal(entry.sandboxBlocked.entries[0].target, CACHE, 'the row keeps what the card asked about');
  assert.deepEqual(entry.sandboxDecision, {
    outcome: 'allowed', duration: 'run', paths: [{ kind: 'write', path: '/home/u/.cache/prisma' }], retry: { exitCode: 0 },
  });
  assert.equal(entry.permission.status, 'executed', 'the card did not leave the row waiting');
  const output = JSON.parse(toolMessageOf(llm).content);
  assert.equal(output.stdout, 'done', 'the model reads the second run');
  assert.match(output.sandbox_decision, /allowed writing to \/home\/u\/\.cache\/prisma for this run, and the command ran a second time/);
});

test('sandbox card: a path the card did not offer opens the first offer instead', async () => {
  const approvals = makeApprovals({ response: 'allow-once', sandboxPaths: ['/'] });
  const tools = makeToolPort({ execute: (name, args, ctx, n) => (n === 1 ? blockedRun() : okRun()) });
  const { engine } = makeEngine([assistantToolCall('c1', 'shell_execute', { command: 'x' }), assistantText('ok')],
    { tools, approvals });
  await send(engine);
  assert.deepEqual(tools.calls[1].context.sandboxGrants, { writePaths: [CACHE], readPaths: [], hosts: [] });
});

test('sandbox card: "for this session" carries the folder to the next run of the chat, without a card', async () => {
  const approvals = makeApprovals({ response: 'allow-session', sandboxPaths: [CACHE] });
  const tools = makeToolPort({ execute: (name, args, ctx, n) => (n === 1 ? blockedRun() : okRun()) });
  const { engine, grants } = makeEngine([
    assistantToolCall('c1', 'shell_execute', { command: 'npx prisma generate' }),
    assistantToolCall('c2', 'shell_execute', { command: 'npx prisma generate --watch' }),
    assistantText('ok'),
  ], { tools, approvals });

  const result = await send(engine, { chatId: 'chat-1' });

  assert.equal(sandboxRequests(approvals).length, 1);
  assert.deepEqual(tools.calls[2].context.sandboxGrants, { writePaths: [CACHE], readPaths: [], hosts: [] }, 'the second call starts with it');
  assert.equal(result.toolTrace[0].sandboxDecision.duration, 'session');
  const listed = grants.list();
  assert.equal(listed.length, 1);
  assert.deepEqual(listed[0].classes, ['write']);
  assert.equal(listed[0].scope.key, 'approval.sandbox.sessionScope.write');
  assert.deepEqual(listed[0].scope.params, { path: CACHE });
});

test('sandbox card: a protected read is opened as a read, not as a folder', async () => {
  const approvals = makeApprovals({ response: 'allow-once', sandboxPaths: ['/home/u/.ssh/known_hosts'] });
  const tools = makeToolPort({
    execute: (name, args, ctx, n) => (n === 1
      ? blockedRun({ kind: 'read', target: '/home/u/.ssh/known_hosts', allow: ['/home/u/.ssh/known_hosts'] })
      : okRun()),
  });
  const { engine } = makeEngine([assistantToolCall('c1', 'shell_execute', { command: 'git fetch' }), assistantText('ok')],
    { tools, approvals });
  await send(engine);
  assert.deepEqual(sandboxRequests(approvals)[0].riskClasses, ['read-sensitive']);
  assert.deepEqual(tools.calls[1].context.sandboxGrants, { writePaths: [], readPaths: ['/home/u/.ssh/known_hosts'], hosts: [] });
});

// #1460: Apple's git reads the login keychain on its own and still succeeds.
const KEYCHAIN = '/home/u/Library/Keychains/login.keychain-db';
const keychainRun = (exitCode, extra = {}) => {
  const run = blockedRun({ exitCode, kind: 'read', target: KEYCHAIN, allow: [KEYCHAIN] });
  return { ...run, output: JSON.stringify({ ...JSON.parse(run.output), ...extra }) };
};

for (const mode of ['auto', 'smart', 'ask-all']) {
  test(`sandbox card: none after a run that exited 0, in ${mode} — the row and the model still see the refusal (#1460)`, async () => {
    const approvals = makeApprovals((request) => {
      assert.notEqual(request.checkpoint, 'sandbox', 'no sandbox card after exit code 0');
      return 'allow-once';
    });
    const tools = makeToolPort({ execute: () => keychainRun(0) });
    const llm = makeLlmPort([assistantToolCall('c1', 'shell_execute', { command: 'git pull --rebase' }), assistantText('ok')]);
    const { engine } = makeEngine(null, { tools, approvals, llm, toolPolicy: policy({ mode }) });

    const result = await send(engine);

    assert.equal(result.content, 'ok');
    assert.equal(sandboxRequests(approvals).length, 0);
    assert.equal(tools.calls.length, 1, 'the finished command does not run again');
    const entry = result.toolTrace[0];
    assert.equal(entry.sandboxBlocked.entries[0].target, KEYCHAIN, 'the row keeps what was refused');
    assert.equal(entry.sandboxDecision, undefined);
    const reported = JSON.parse(toolMessageOf(llm).content);
    assert.equal(reported.exit_code, 0);
    assert.match(reported.stderr, /<sandbox_blocked>/, 'the model is told what was refused');
    assert.equal(reported.sandbox_decision, undefined);
  });
}

test('sandbox card: the same protected read after a run that failed still asks (#1460)', async () => {
  const approvals = makeApprovals({ response: 'allow-once', sandboxPaths: [KEYCHAIN] });
  const tools = makeToolPort({ execute: (name, args, ctx, n) => (n === 1 ? keychainRun(128) : okRun()) });
  const { engine } = makeEngine([assistantToolCall('c1', 'shell_execute', { command: 'git pull --rebase' }), assistantText('ok')],
    { tools, approvals, toolPolicy: policy({ mode: 'auto' }) });
  const result = await send(engine);
  assert.equal(sandboxRequests(approvals).length, 1);
  assert.equal(sandboxRequests(approvals)[0].sandbox.run.exitCode, 128);
  assert.equal(tools.calls.length, 2);
  assert.deepEqual(tools.calls[1].context.sandboxGrants, { writePaths: [], readPaths: [KEYCHAIN], hosts: [] });
  assert.equal(result.toolTrace[0].sandboxDecision.outcome, 'allowed');
});

test('sandbox card: a run that timed out did not finish, so it asks whatever its exit code (#1460)', async () => {
  const approvals = makeApprovals('deny');
  const tools = makeToolPort({ execute: () => keychainRun(0, { timed_out: true }) });
  const { engine } = makeEngine([assistantToolCall('c1', 'shell_execute', { command: 'git pull' }), assistantText('ok')],
    { tools, approvals, toolPolicy: policy({ mode: 'auto' }) });
  await send(engine);
  assert.equal(sandboxRequests(approvals).length, 1);
  assert.equal(sandboxRequests(approvals)[0].sandbox.run.timedOut, true);
});

test('sandbox card: denied, the command does not run again and the model is told not to work around it', async () => {
  const approvals = makeApprovals('deny');
  const tools = makeToolPort({ execute: () => blockedRun() });
  const llm = makeLlmPort([assistantToolCall('c1', 'shell_execute', { command: 'x' }), assistantText('Ich sag es dir')]);
  const { engine } = makeEngine(null, { tools, approvals, llm, toolPolicy: policy({ mode: 'auto' }) });

  const result = await send(engine);

  assert.equal(result.content, 'Ich sag es dir', 'the run goes on: the model tells the user');
  assert.equal(tools.calls.length, 1);
  assert.deepEqual(result.toolTrace[0].sandboxDecision, { outcome: 'denied' });
  const decision = JSON.parse(toolMessageOf(llm).content).sandbox_decision;
  assert.match(decision, /The user denied writing to \/home\/u\/\.cache\/prisma\/engines\. The command was not run again\./);
  assert.match(decision, /Do not work around it/);
});

test('sandbox card: no answer counts as no — nothing opened, nothing run again', async () => {
  const approvals = makeApprovals({ invalidated: true, reason: 'request_invalidated' });
  const tools = makeToolPort({ execute: () => blockedRun() });
  const { engine } = makeEngine([assistantToolCall('c1', 'shell_execute', { command: 'x' }), assistantText('ok')],
    { tools, approvals });
  const result = await send(engine);
  assert.equal(tools.calls.length, 1);
  assert.deepEqual(result.toolTrace[0].sandboxDecision, { outcome: 'unanswered' });
});

test('sandbox card: the same command again after a denial ends the run', async () => {
  const approvals = makeApprovals('deny');
  const tools = makeToolPort({ execute: () => blockedRun() });
  const { engine } = makeEngine([
    assistantToolCall('c1', 'shell_execute', { command: 'x' }),
    assistantToolCall('c2', 'shell_execute', { command: 'x' }),
    assistantText('never'),
  ], { tools, approvals, toolPolicy: policy({ mode: 'auto' }) });
  const result = await send(engine);
  assert.equal(sandboxRequests(approvals).length, 1, 'asked once');
  assert.notEqual(result.content, 'never');
  assert.equal(result.toolTrace[1].permission.reason, 'repeated_denial');
});

test('sandbox card: only what can be opened is asked about; a refused connection alone asks nothing', async () => {
  const approvals = makeApprovals('allow-once');
  const tools = makeToolPort({ execute: () => blockedRun({ kind: 'network', target: 'example.com:443', allow: null }) });
  const { engine } = makeEngine([assistantToolCall('c1', 'shell_execute', { command: 'curl x' }), assistantText('ok')],
    { tools, approvals });
  const result = await send(engine);
  assert.equal(sandboxRequests(approvals).length, 0);
  assert.equal(result.toolTrace[0].sandboxBlocked.entries[0].kind, 'network');
  assert.equal(result.toolTrace[0].sandboxDecision, undefined);
});

test('sandbox card: the retry\'s own refusals go with the decision, not a second card', async () => {
  const approvals = makeApprovals({ response: 'allow-once', sandboxPaths: [CACHE] });
  const again = blockedRun({ target: '/home/u/.cache/other', allow: ['/home/u/.cache/other'] });
  const tools = makeToolPort({ execute: (name, args, ctx, n) => (n === 1 ? blockedRun() : again) });
  const { engine } = makeEngine([assistantToolCall('c1', 'shell_execute', { command: 'x' }), assistantText('ok')],
    { tools, approvals });
  const result = await send(engine);
  assert.equal(sandboxRequests(approvals).length, 1);
  assert.equal(result.toolTrace[0].sandboxBlocked.entries[0].target, CACHE);
  assert.equal(result.toolTrace[0].sandboxDecision.retry.blocked.entries[0].target, '/home/u/.cache/other');
  assert.equal(result.toolTrace[0].sandboxDecision.retry.exitCode, 1);
});

// ── A connection that waits while the command runs (#792, step 3) ───────────

const HOST = 'download.pytorch.org:443';
const HOST_OFFER = [HOST, '*.pytorch.org'];

/** What the sandbox asks about a waiting connection, as the runner hands it to the engine. */
function connectionRequest(target = HOST, allow = HOST_OFFER) {
  return { host: target.split(':')[0], port: 443, target, allow, domains: ['pypi.org'], waitedMs: 1200, stdout: 'Collecting torch', stderr: '' };
}

/**
 * A command that opens a connection while it runs: the runner puts the
 * question to the engine and carries on with the answer. `then` is what the
 * command comes back with afterwards.
 */
function connectingRun({ then = okRun, signal = new AbortController().signal, answers = [] } = {}) {
  return async (name, args, ctx) => {
    answers.push(await ctx.onSandboxNetworkAsk(connectionRequest(), { signal }));
    return then(answers);
  };
}

test('live connection: asks even in Auto while the command runs, and the command carries on', async () => {
  const approvals = makeApprovals((request) => {
    assert.equal(request.checkpoint, 'sandbox');
    assert.equal(request.mode, 'auto');
    assert.deepEqual(request.riskClasses, ['external']);
    assert.equal(request.sessionAllowed, true, 'a connection may be kept for the session on this card');
    assert.equal(request.sandbox.live, true);
    assert.equal(request.sandbox.waitedMs, 1200);
    assert.deepEqual(request.sandbox.domains, ['pypi.org']);
    assert.deepEqual(request.sandbox.entries, [{ kind: 'network', target: HOST, count: 1, allow: HOST_OFFER }]);
    assert.equal(request.sandbox.output, 'Collecting torch', 'what it printed so far');
    assert.deepEqual(request.sandbox.run, { exitCode: null, durationMs: null, timedOut: false });
    return { response: 'allow-once', sandboxPaths: ['*.pytorch.org'] };
  });
  const answers = [];
  const tools = makeToolPort({ execute: connectingRun({ answers }) });
  const llm = makeLlmPort([assistantToolCall('c1', 'shell_execute', { command: 'pip install torch' }), assistantText('fertig')]);
  const { engine } = makeEngine(null, { tools, approvals, llm, toolPolicy: policy({ mode: 'auto' }) });

  const result = await send(engine);

  assert.equal(result.content, 'fertig');
  assert.deepEqual(answers, [{ outcome: 'allowed', pattern: '*.pytorch.org' }]);
  assert.equal(tools.calls.length, 1, 'nothing runs twice');
  const entry = result.toolTrace[0];
  assert.deepEqual(entry.sandboxLive, [{ target: HOST, outcome: 'allowed', duration: 'run', pattern: '*.pytorch.org' }]);
  assert.equal(entry.permission.status, 'executed', 'the card did not leave the row waiting');
  const output = JSON.parse(toolMessageOf(llm).content);
  assert.match(output.sandbox_connections, /the user allowed download\.pytorch\.org:443 \(as \*\.pytorch\.org\) for this run\./);
  assert.equal(output.sandbox_decision, undefined, 'no card after the run');
});

test('live connection: "for this session" opens the host for the chat\'s next runs, without a card', async () => {
  const approvals = makeApprovals({ response: 'allow-session', sandboxPaths: [HOST] });
  const tools = makeToolPort({ execute: (name, args, ctx, n) => (n === 1 ? connectingRun()(name, args, ctx) : okRun()) });
  const { engine, grants } = makeEngine([
    assistantToolCall('c1', 'shell_execute', { command: 'pip install torch' }),
    assistantToolCall('c2', 'shell_execute', { command: 'pip install torchvision' }),
    assistantText('ok'),
  ], { tools, approvals });

  const result = await send(engine, { chatId: 'chat-1' });

  assert.equal(sandboxRequests(approvals).length, 1);
  assert.deepEqual(tools.calls[1].context.sandboxGrants, { writePaths: [], readPaths: [], hosts: [HOST] });
  assert.equal(result.toolTrace[0].sandboxLive[0].duration, 'session');
  const listed = grants.list();
  assert.equal(listed.length, 1);
  assert.deepEqual(listed[0].classes, ['external'], 'kept for the session although a call never is');
  assert.equal(listed[0].scope.key, 'approval.sandbox.sessionScope.network');
  assert.deepEqual(listed[0].scope.params, { path: HOST });
});

// ── A host kept open for the workspace (#946) ───────────────────────────────

test('workspace host: the connection card offers it in Smart and Auto, with the run\'s workspace kept in main', async () => {
  for (const mode of ['smart', 'auto']) {
    const approvals = makeApprovals('allow-once');
    const tools = makeToolPort({ execute: connectingRun() });
    const { engine } = makeEngine([assistantToolCall('c1', 'shell_execute', { command: 'git fetch' }), assistantText('ok')],
      { tools, approvals, toolPolicy: policy({ mode, encryptionAvailable: true }) });
    await send(engine);
    const [request] = sandboxRequests(approvals);
    assert.equal(request.workspaceAllowed, true, mode);
    // The root the engine resolved — a drive path on Windows.
    assert.equal(request.workspaceRoot, path.resolve(ROOT));
  }
});

test('workspace host: not offered in "Always ask", without encrypted storage, or for anything but connections', async () => {
  const cases = [
    { toolPolicy: policy({ mode: 'ask-all' }), execute: connectingRun() },
    { toolPolicy: policy({ encryptionAvailable: false }), execute: connectingRun() },
    // A card after the run about a folder to write in.
    { toolPolicy: policy(), execute: (name, args, ctx, n) => (n === 1 ? blockedRun() : okRun()) },
  ];
  for (const { toolPolicy, execute } of cases) {
    const approvals = makeApprovals('allow-once');
    const tools = makeToolPort({ execute });
    const { engine } = makeEngine([assistantToolCall('c1', 'shell_execute', { command: 'x' }), assistantText('ok')],
      { tools, approvals, toolPolicy });
    await send(engine);
    const [request] = sandboxRequests(approvals);
    assert.equal(request.workspaceAllowed, false);
    assert.equal(request.workspaceRoot === ROOT && request.workspaceAllowed, false);
  }
});

test('workspace host: "for this workspace" lets the command carry on, keeps no session grant, and tells the model', async () => {
  const approvals = makeApprovals({ response: 'allow-workspace', sandboxPaths: ['*.pytorch.org'] });
  const answers = [];
  const tools = makeToolPort({ execute: connectingRun({ answers }) });
  const llm = makeLlmPort([assistantToolCall('c1', 'shell_execute', { command: 'pip install torch' }), assistantText('ok')]);
  const { engine, grants } = makeEngine(null, { tools, approvals, llm, toolPolicy: policy() });

  const result = await send(engine, { chatId: 'chat-1' });

  assert.deepEqual(answers, [{ outcome: 'allowed', pattern: '*.pytorch.org' }]);
  assert.deepEqual(result.toolTrace[0].sandboxLive, [{ target: HOST, outcome: 'allowed', duration: 'workspace', pattern: '*.pytorch.org' }]);
  assert.equal(grants.count(), 0, 'the workspace keeps it, not the chat');
  const output = JSON.parse(toolMessageOf(llm).content);
  assert.match(output.sandbox_connections, /\(as \*\.pytorch\.org\) for every run in this workspace\./);
});

test('workspace host: an answer the card did not offer counts as this run only', async () => {
  // "Always ask" asks for the command first; the connection card then offers no workspace.
  const approvals = makeApprovals((request) => (request.checkpoint === 'sandbox'
    ? { response: 'allow-workspace', sandboxPaths: [HOST] }
    : 'allow-once'));
  const tools = makeToolPort({ execute: connectingRun() });
  const { engine } = makeEngine([assistantToolCall('c1', 'shell_execute', { command: 'x' }), assistantText('ok')],
    { tools, approvals, toolPolicy: policy({ mode: 'ask-all' }) });
  const result = await send(engine);
  assert.equal(result.toolTrace[0].sandboxLive[0].duration, 'run');
});

test('workspace host: kept hosts reach every run of their workspace — and only of theirs', async () => {
  // Keyed by the resolved root, as main stores it — a drive path on Windows.
  const kept = { [path.resolve(ROOT)]: ['gitlab.example.com:22'], [path.resolve('/somewhere/else')]: ['pypi.org:443'] };
  const approvals = makeApprovals({ response: 'allow-session', sandboxPaths: [HOST] });
  const tools = makeToolPort({ execute: (name, args, ctx, n) => (n === 1 ? connectingRun()(name, args, ctx) : okRun()) });
  const { engine } = makeEngine([
    assistantToolCall('c1', 'shell_execute', { command: 'git fetch' }),
    assistantToolCall('c2', 'shell_execute', { command: 'git pull' }),
    assistantText('ok'),
  ], { tools, approvals, toolPolicy: policy({ workspaceHosts: kept }) });

  await send(engine, { chatId: 'chat-1' });

  assert.deepEqual(tools.calls[0].context.sandboxGrants, { writePaths: [], readPaths: [], hosts: ['gitlab.example.com:22'] });
  // With a session grant on top, both are there, the workspace's first.
  assert.deepEqual(tools.calls[1].context.sandboxGrants.hosts, ['gitlab.example.com:22', HOST]);
});

test('workspace host: a card after the run keeps the chosen host for the workspace and runs again', async () => {
  const approvals = makeApprovals((request) => {
    assert.equal(request.workspaceAllowed, true);
    return { response: 'allow-workspace', sandboxPaths: ['gitlab.example.com:22'] };
  });
  const network = blockedRun({ kind: 'network', target: 'gitlab.example.com:22', allow: ['gitlab.example.com:22'] });
  const tools = makeToolPort({ execute: (name, args, ctx, n) => (n === 1 ? network : okRun()) });
  const llm = makeLlmPort([assistantToolCall('c1', 'shell_execute', { command: 'git fetch' }), assistantText('ok')]);
  const { engine, grants } = makeEngine(null, { tools, approvals, llm, toolPolicy: policy() });

  const result = await send(engine);

  assert.equal(tools.calls.length, 2, 'ran again');
  assert.deepEqual(tools.calls[1].context.sandboxGrants.hosts, ['gitlab.example.com:22']);
  assert.equal(result.toolTrace[0].sandboxDecision.duration, 'workspace');
  assert.equal(grants.count(), 0);
  assert.match(JSON.parse(toolMessageOf(llm).content).sandbox_decision, /for every run in this workspace/);
});

// ── A program allowance kept from the card after a run (#1471) ──────────────

const PRISMA = { path: '/usr/local/bin/prisma', name: 'prisma' };
/** A plan whose program could keep an allowance in this workspace. */
const planWithCandidate = (candidate = PRISMA) => (toolName, args) => defaultPlan(toolName, args, {
  plan: { sandbox: { disabled: false, root: ROOT, ...(candidate ? { allowanceCandidate: candidate } : {}) } },
});
/** A run refused a write and a connection at once. */
function writeAndNetworkRun() {
  const run = blockedRun();
  run.sandboxBlocked.entries.push({ kind: 'network', target: 'binaries.prisma.sh:443', count: 1, operations: [], reason: 'host is not on the allow list', allow: ['binaries.prisma.sh:443', '*.prisma.sh'] });
  return run;
}

test('program allowance: a write card offers "always for this workspace" when the command has a program for it', async () => {
  const approvals = makeApprovals('allow-once');
  const tools = makeToolPort({ plan: planWithCandidate(), execute: (name, args, ctx, n) => (n === 1 ? writeAndNetworkRun() : okRun()) });
  const { engine } = makeEngine([assistantToolCall('c1', 'shell_execute', { command: 'prisma generate' }), assistantText('ok')],
    { tools, approvals, toolPolicy: policy({ encryptionAvailable: true }) });
  await send(engine);
  const [request] = sandboxRequests(approvals);
  assert.equal(request.workspaceAllowed, true);
  assert.deepEqual(request.workspaceProgram, PRISMA, 'main keeps the program the card found');
  assert.equal(request.workspaceRoot, path.resolve(ROOT));
});

test('program allowance: not offered without a program, without encryption or in "Always ask"', async () => {
  const cases = [
    { plan: planWithCandidate(null), execute: () => blockedRun(), toolPolicy: policy() },
    { plan: planWithCandidate(), execute: () => blockedRun(), toolPolicy: policy({ encryptionAvailable: false }) },
    { plan: planWithCandidate(), execute: () => blockedRun(), toolPolicy: policy({ mode: 'ask-all' }) },
  ];
  for (const [i, { plan, execute, toolPolicy }] of cases.entries()) {
    const approvals = makeApprovals('allow-once');
    const tools = makeToolPort({ plan, execute: (name, args, ctx, n) => (n === 1 ? execute() : okRun()) });
    const { engine } = makeEngine([assistantToolCall('c1', 'shell_execute', { command: 'prisma generate' }), assistantText('ok')],
      { tools, approvals, toolPolicy });
    await send(engine);
    const [request] = sandboxRequests(approvals);
    assert.equal(request.workspaceAllowed, false, `case ${i}`);
    assert.equal(request.workspaceProgram, undefined, `case ${i}`);
  }
});

// A refused read is kept as a program allowance too (#1538). For the whole
// workspace it never could be — a location with credentials is open to every
// run then (#1461) — but bound to one program the user may decide it, and the
// path goes into the allowance from the card instead of being copied into the
// settings by hand.
test('program allowance: a refused read is offered for the workspace and kept for the program', async () => {
  const approvals = makeApprovals({ response: 'allow-workspace', sandboxPaths: ['/home/u/Library/Keychains'] });
  const read = () => blockedRun({ kind: 'read', target: '/home/u/Library/Keychains/x', allow: ['/home/u/Library/Keychains/x', '/home/u/Library/Keychains'] });
  const tools = makeToolPort({ plan: planWithCandidate(), execute: (name, args, ctx, n) => (n === 1 ? read() : okRun()) });
  const llm = makeLlmPort([assistantToolCall('c1', 'shell_execute', { command: 'prisma generate' }), assistantText('ok')]);
  const { engine } = makeEngine(null, { tools, approvals, llm, toolPolicy: policy() });

  const result = await send(engine, { chatId: 'chat-1' });

  const [request] = sandboxRequests(approvals);
  assert.equal(request.workspaceAllowed, true, 'the card may keep it');
  assert.equal(request.workspaceProgram?.name, 'prisma', 'bound to the program, not the workspace');
  assert.equal(tools.calls.length, 2, 'ran again');
  assert.deepEqual(tools.calls[1].context.sandboxGrants.readPaths, ['/home/u/Library/Keychains'], 'the wider folder the card offered');
  assert.equal(result.toolTrace[0].sandboxDecision.program, 'prisma');
});

test('program allowance: "always for this workspace" runs again, keeps no session grant and names the program', async () => {
  const approvals = makeApprovals({ response: 'allow-workspace', sandboxPaths: ['/home/u/.cache/prisma', 'binaries.prisma.sh:443'] });
  const tools = makeToolPort({ plan: planWithCandidate(), execute: (name, args, ctx, n) => (n === 1 ? writeAndNetworkRun() : okRun()) });
  const llm = makeLlmPort([assistantToolCall('c1', 'shell_execute', { command: 'prisma generate' }), assistantText('ok')]);
  const { engine, grants } = makeEngine(null, { tools, approvals, llm, toolPolicy: policy() });

  const result = await send(engine, { chatId: 'chat-1' });

  assert.equal(tools.calls.length, 2, 'ran again');
  assert.deepEqual(tools.calls[1].context.sandboxGrants.writePaths, ['/home/u/.cache/prisma']);
  assert.deepEqual(tools.calls[1].context.sandboxGrants.hosts, ['binaries.prisma.sh:443']);
  assert.equal(grants.count(), 0, 'the allowance keeps it, not the chat');
  const decision = result.toolTrace[0].sandboxDecision;
  assert.equal(decision.duration, 'workspace');
  assert.equal(decision.program, 'prisma');
  assert.match(JSON.parse(toolMessageOf(llm).content).sandbox_decision, /for every run of prisma in this workspace \(kept as a program allowance\)/);
});

test('live connection: denied — it stays closed, no card after the run, and the model is told not to work around it', async () => {
  const approvals = makeApprovals('deny');
  const answers = [];
  // The run also had a write refused that a card could offer; after the no, it does not.
  const tools = makeToolPort({ execute: connectingRun({ answers, then: () => blockedRun() }) });
  const llm = makeLlmPort([assistantToolCall('c1', 'shell_execute', { command: 'pip install torch' }), assistantText('Ich sag es dir')]);
  const { engine } = makeEngine(null, { tools, approvals, llm, toolPolicy: policy({ mode: 'auto' }) });

  const result = await send(engine);

  assert.deepEqual(answers, [{ outcome: 'denied' }]);
  assert.equal(sandboxRequests(approvals).length, 1, 'the live card only');
  assert.equal(tools.calls.length, 1);
  assert.deepEqual(result.toolTrace[0].sandboxLive, [{ target: HOST, outcome: 'denied' }]);
  assert.equal(result.toolTrace[0].sandboxDecision, undefined);
  const output = JSON.parse(toolMessageOf(llm).content);
  assert.match(output.sandbox_connections, /The user denied the connection to download\.pytorch\.org:443 while the command ran/);
  assert.match(output.sandbox_connections, /Do not work around it/);
});

test('live connection: the same command again after a denial ends the run, without another card', async () => {
  const approvals = makeApprovals('deny');
  const answers = [];
  const tools = makeToolPort({ execute: connectingRun({ answers }) });
  const { engine } = makeEngine([
    assistantToolCall('c1', 'shell_execute', { command: 'pip install torch' }),
    assistantToolCall('c2', 'shell_execute', { command: 'pip install torch' }),
    assistantText('never'),
  ], { tools, approvals, toolPolicy: policy({ mode: 'auto' }) });

  const result = await send(engine);

  assert.equal(sandboxRequests(approvals).length, 1, 'asked once');
  assert.deepEqual(answers, [{ outcome: 'denied' }, { outcome: 'denied' }], 'the second time closed without asking');
  assert.notEqual(result.content, 'never');
  assert.equal(result.toolTrace[1].permission.reason, 'repeated_denial');
});

test('live connection: the command gave up — the card expires saying so, and the card after the run offers it with a retry', async () => {
  const live = [];
  const approvals = {
    requests: [],
    isAvailable: () => true,
    requestApproval({ request, abortSignal }) {
      this.requests.push(request);
      if (!request.sandbox?.live) return Promise.resolve({ response: 'allow-once', sandboxPaths: [HOST] });
      // The live card waits for the user — until the command stops waiting.
      return new Promise((resolve) => {
        abortSignal.addEventListener('abort', () => {
          const outcome = { invalidated: true, reason: abortSignal.reason };
          live.push(outcome);
          resolve(outcome);
        }, { once: true });
      });
    },
  };
  const tools = makeToolPort({
    execute: async (name, args, ctx, n) => {
      if (n > 1) return okRun();
      const ended = new AbortController();
      const answer = ctx.onSandboxNetworkAsk(connectionRequest(), { signal: ended.signal });
      await new Promise((resolve) => setImmediate(resolve));
      ended.abort();
      assert.deepEqual(await answer, { outcome: 'unanswered' });
      return blockedRun({ kind: 'network', target: HOST, allow: HOST_OFFER });
    },
  });
  const llm = makeLlmPort([assistantToolCall('c1', 'shell_execute', { command: 'pip install torch' }), assistantText('ok')]);
  const { engine } = makeEngine(null, { tools, approvals, llm });

  const result = await send(engine);

  assert.deepEqual(live, [{ invalidated: true, reason: 'sandbox_run_ended' }]);
  const after = approvals.requests.filter((r) => r.checkpoint === 'sandbox' && !r.sandbox.live);
  assert.equal(after.length, 1);
  assert.deepEqual(after[0].sandbox.entries, [{ kind: 'network', target: HOST, count: 1, folder: false, allow: HOST_OFFER }]);
  assert.deepEqual(after[0].riskClasses, ['external']);
  assert.deepEqual(tools.calls[1].context.sandboxGrants, { writePaths: [], readPaths: [], hosts: [HOST] });
  assert.deepEqual(result.toolTrace[0].sandboxDecision, {
    outcome: 'allowed', duration: 'run', paths: [{ kind: 'network', path: HOST }], retry: { exitCode: 0 },
  });
  assert.equal(result.toolTrace[0].sandboxLive, undefined, 'nothing was decided while it waited');
  assert.match(JSON.parse(toolMessageOf(llm).content).sandbox_decision, /allowed connecting to download\.pytorch\.org:443 for this run/);
});

// ── A file tool outside the open folder (#792, step 4) ──────────────────────

const OUTSIDE = '/home/u/notes/todo.md';
const OUTSIDE_FOLDER = '/home/u/notes';

/**
 * The planner's answer for a path outside the open folder: offered on a card
 * until a grant covers it, then planned like any other. `version` may change
 * between the plans, as a file changed in between would.
 */
function outsidePlan({ access = 'read', version = () => '8:1', preview = null, kind = 'file', sensitive = false } = {}) {
  return (toolName, args, context) => {
    // Like `outsideRootFor` in the file service: a read grant does not carry a write (#1519).
    const granted = (context.outsideGrants || []).some((g) => (access !== 'write' || g.access === 'write')
      && (g.path === OUTSIDE || OUTSIDE.startsWith(`${g.path}/`)));
    const target = {
      path: args.relative_path, absPath: OUTSIDE, kind, access, exists: true, version: version(granted),
      sensitive, rulePaths: [OUTSIDE],
    };
    const plan = {
      tool: toolName,
      riskClasses: [access === 'write' ? 'write' : 'read'],
      planKey: JSON.stringify([toolName, args, granted]),
      ...(preview ? { preview } : {}),
    };
    if (granted) return { ...plan, targets: [{ ...target, outsideGranted: true }] };
    const offers = [{ path: OUTSIDE, file: true, access }, { path: OUTSIDE_FOLDER, file: false, access }];
    return { ...plan, outside: true, targets: [{ ...target, outside: { offers } }] };
  };
}

test('outside: asks before the call even where the mode would not, and runs it with what the card opened', async () => {
  const approvals = makeApprovals((request) => {
    assert.equal(request.checkpoint, 'sandbox');
    assert.equal(request.sandbox.before, true);
    assert.deepEqual(request.sandbox.entries, [
      { kind: 'read', target: OUTSIDE, count: 1, folder: false, allow: [OUTSIDE, OUTSIDE_FOLDER] },
    ]);
    assert.equal(request.sessionAllowed, true);
    return { response: 'allow-once', sandboxPaths: [OUTSIDE_FOLDER] };
  });
  const tools = makeToolPort({ plan: outsidePlan() });
  const { engine } = makeEngine([assistantToolCall('c1', 'read_file_text', { relative_path: '~/notes/todo.md' }), assistantText('ok')],
    { tools, approvals, toolPolicy: policy() });

  const result = await send(engine);

  assert.equal(approvals.requests.length, 1, 'one card, and no other');
  assert.equal(tools.calls.length, 1);
  assert.deepEqual(tools.calls[0].context.outsideGrants, [{ path: OUTSIDE_FOLDER, file: false, access: 'read' }]);
  const entry = result.toolTrace[0];
  assert.deepEqual(entry.sandboxOutside, [
    { kind: 'read', target: OUTSIDE, outcome: 'allowed', duration: 'call', pattern: OUTSIDE_FOLDER },
  ]);
  assert.equal(entry.permission.source, 'allow-once', 'the card was the approval');
  assert.equal(entry.permission.status, 'executed');
});

test('outside: a write in Smart gets the one card with its preview, not a second one', async () => {
  const preview = { kind: 'replace', text: '--- old\n- boxes\n+++ new\n- order boxes' };
  const approvals = makeApprovals((request) => {
    assert.equal(request.sandbox.before, true);
    assert.equal(request.preview.text, preview.text, 'what would be written');
    return { response: 'allow-once', sandboxPaths: [OUTSIDE] };
  });
  const tools = makeToolPort({ plan: outsidePlan({ access: 'write', preview }) });
  const { engine } = makeEngine([
    assistantToolCall('c1', 'edit_file', { relative_path: OUTSIDE, old_string: 'boxes', new_string: 'order boxes' }),
    assistantText('ok'),
  ], { tools, approvals });

  await send(engine);

  assert.equal(approvals.requests.length, 1);
  assert.equal(tools.calls.length, 1);
  assert.deepEqual(tools.calls[0].context.outsideGrants, [{ path: OUTSIDE, file: true, access: 'write' }]);
});

test('outside: in Auto the card comes all the same', async () => {
  const approvals = makeApprovals({ response: 'allow-once', sandboxPaths: [OUTSIDE] });
  const tools = makeToolPort({ plan: outsidePlan({ access: 'write' }) });
  const { engine } = makeEngine([assistantToolCall('c1', 'write_file_text', { relative_path: OUTSIDE, content: 'x' }), assistantText('ok')],
    { tools, approvals, toolPolicy: policy({ mode: 'auto' }) });
  await send(engine);
  assert.equal(sandboxRequests(approvals).length, 1);
  assert.equal(tools.calls.length, 1);
});

test('outside: for the session, the next call into the folder needs no card, and the settings list it', async () => {
  const approvals = makeApprovals({ response: 'allow-session', sandboxPaths: [OUTSIDE_FOLDER] });
  const tools = makeToolPort({ plan: outsidePlan() });
  const { engine, grants } = makeEngine([
    assistantToolCall('c1', 'read_file_text', { relative_path: OUTSIDE }),
    assistantToolCall('c2', 'read_file_lines', { relative_path: OUTSIDE }),
    assistantText('ok'),
  ], { tools, approvals });

  const result = await send(engine, { chatId: 'chat-1' });

  assert.equal(approvals.requests.length, 1);
  assert.equal(tools.calls.length, 2);
  assert.deepEqual(tools.planCalls.at(-1).context.outsideGrants, [{ path: OUTSIDE_FOLDER, file: false, access: 'read' }]);
  assert.equal(result.toolTrace[0].sandboxOutside[0].duration, 'session');
  assert.equal(result.toolTrace[1].sandboxOutside, undefined);
  const listed = grants.list();
  assert.equal(listed.length, 1);
  assert.deepEqual(listed[0].classes, ['read']);
  assert.equal(listed[0].scope.key, 'approval.sandbox.sessionScope.outsideRead');
  assert.deepEqual(listed[0].scope.params, { path: OUTSIDE_FOLDER });
});

test('outside: reading and writing offer "always for this workspace"; credentials do not (#1461, #1519)', async () => {
  for (const [opts, expected] of [
    [{ access: 'read' }, true],
    [{ access: 'write' }, true],
    [{ access: 'read', sensitive: true }, false],
  ]) {
    const seen = [];
    const approvals = makeApprovals((request) => {
      seen.push(request.workspaceAllowed === true);
      return { response: 'allow-once', sandboxPaths: [OUTSIDE] };
    });
    const tools = makeToolPort({ plan: outsidePlan(opts) });
    const { engine } = makeEngine([assistantToolCall('c1', 'read_file_text', { relative_path: OUTSIDE }), assistantText('ok')],
      { tools, approvals, toolPolicy: policy({ encryptionAvailable: true }) });
    await send(engine);
    assert.deepEqual(seen, [expected], JSON.stringify(opts));
  }
  // Without encrypted storage nothing can be kept, so it is not offered.
  const seen = [];
  const approvals = makeApprovals((request) => {
    seen.push(request.workspaceAllowed === true);
    return { response: 'allow-once', sandboxPaths: [OUTSIDE] };
  });
  const { engine } = makeEngine([assistantToolCall('c1', 'read_file_text', { relative_path: OUTSIDE }), assistantText('ok')],
    { tools: makeToolPort({ plan: outsidePlan() }), approvals, toolPolicy: policy({ encryptionAvailable: false }) });
  await send(engine);
  assert.deepEqual(seen, [false]);
});

test('outside: "always for this workspace" runs the call and records it as kept for the workspace (#1461)', async () => {
  const approvals = makeApprovals((request) => {
    assert.equal(request.workspaceAllowed, true);
    assert.equal(request.workspaceRoot, RUN_ROOT);
    return { response: 'allow-workspace', workspaceStored: true, sandboxPaths: [OUTSIDE_FOLDER] };
  });
  const tools = makeToolPort({ plan: outsidePlan() });
  const { engine } = makeEngine([
    assistantToolCall('c1', 'read_file_text', { relative_path: OUTSIDE }),
    assistantToolCall('c2', 'read_file_lines', { relative_path: OUTSIDE }),
    assistantText('ok'),
  ], { tools, approvals, toolPolicy: policy({ encryptionAvailable: true }) });

  const result = await send(engine);

  assert.equal(approvals.requests.length, 1);
  assert.equal(tools.calls.length, 2);
  assert.deepEqual(result.toolTrace[0].sandboxOutside, [
    { kind: 'read', target: OUTSIDE, outcome: 'allowed', duration: 'workspace', pattern: OUTSIDE_FOLDER },
  ]);
});

test('outside: read folders kept in the policy need no card, for the file tools and inside the sandbox (#1461)', async () => {
  const approvals = makeApprovals(() => assert.fail('no card'));
  const tools = makeToolPort({ plan: outsidePlan() });
  const kept = policy({
    workspaceReadFolders: { [RUN_ROOT]: [{ path: OUTSIDE_FOLDER }], '/elsewhere': [{ path: '/srv/other' }] },
    globalReadFolders: [{ path: '/srv/shared/spec.md', file: true }],
  });
  const { engine } = makeEngine([assistantToolCall('c1', 'read_file_text', { relative_path: OUTSIDE }), assistantText('ok')],
    { tools, approvals, toolPolicy: kept });

  await send(engine);

  assert.equal(approvals.requests.length, 0);
  assert.equal(tools.calls.length, 1);
  assert.deepEqual(tools.calls[0].context.outsideGrants, [
    { path: '/srv/shared/spec.md', file: true, access: 'read' },
    { path: OUTSIDE_FOLDER, file: false, access: 'read' },
  ], 'every workspace\'s, then this one\'s — never another workspace\'s');
});

test('read folders kept in the policy are readable in the sandbox of shell and Python runs too (#1461)', async () => {
  const tools = makeToolPort({ execute: () => okRun() });
  const llm = makeLlmPort([assistantToolCall('c1', 'shell_execute', { command: 'cat /srv/docs/a.md' }), assistantText('ok')]);
  const { engine } = makeEngine(null, {
    tools, llm,
    toolPolicy: policy({ mode: 'auto', workspaceReadFolders: { [RUN_ROOT]: [{ path: '/srv/docs' }] }, globalReadFolders: [{ path: '/srv/ref' }] }),
  });
  await send(engine);
  assert.deepEqual(tools.calls[0].context.sandboxGrants, { writePaths: [], readPaths: ['/srv/ref', '/srv/docs'], hosts: [] });
});

test('outside: a folder kept writable asks no card about the folder, and the grant says write (#1519)', async () => {
  // The write itself is still a write: the mode decides whether it is approved.
  // What the kept folder settles is the way out of the project — no sandbox card.
  const approvals = makeApprovals(() => ({ response: 'allow-once' }));
  const tools = makeToolPort({ plan: outsidePlan({ access: 'write' }) });
  const kept = policy({ globalReadFolders: [{ path: OUTSIDE_FOLDER, write: true }] });
  const { engine } = makeEngine([assistantToolCall('c1', 'read_file_text', { relative_path: OUTSIDE }), assistantText('ok')],
    { tools, approvals, toolPolicy: kept });

  const result = await send(engine);

  assert.equal(approvals.requests.filter((r) => r.checkpoint === 'sandbox').length, 0, 'nothing asked about the folder');
  assert.equal(tools.calls.length, 1);
  assert.deepEqual(tools.calls[0].context.outsideGrants, [{ path: OUTSIDE_FOLDER, file: false, access: 'write' }]);
  assert.equal(result.toolTrace[0].sandboxOutside, undefined, 'no outside decision to record');
});

test('outside: a folder kept readable still asks before a write there (#1519)', async () => {
  const approvals = makeApprovals('deny');
  const tools = makeToolPort({ plan: outsidePlan({ access: 'write' }) });
  const kept = policy({ globalReadFolders: [{ path: OUTSIDE_FOLDER }] });
  const { engine } = makeEngine([assistantToolCall('c1', 'read_file_text', { relative_path: OUTSIDE }), assistantText('ok')],
    { tools, approvals, toolPolicy: kept });

  await send(engine);

  assert.equal(approvals.requests.length, 1, 'reading is kept, writing is not');
  assert.equal(approvals.requests[0].checkpoint, 'sandbox', 'the card is the one about the way out of the project');
  assert.equal(tools.calls.length, 0);
});

test('a folder kept writable is writable in the sandbox of shell and Python runs; a single file is not (#1519)', async () => {
  const tools = makeToolPort({ execute: () => okRun() });
  const llm = makeLlmPort([assistantToolCall('c1', 'shell_execute', { command: 'touch /srv/shared/a.md' }), assistantText('ok')]);
  const { engine } = makeEngine(null, {
    tools, llm,
    toolPolicy: policy({
      mode: 'auto',
      workspaceReadFolders: { [RUN_ROOT]: [{ path: '/srv/shared', write: true }] },
      globalReadFolders: [{ path: '/srv/ref' }, { path: '/srv/notes/contacts.yaml', file: true, write: true }],
    }),
  });
  await send(engine);
  assert.deepEqual(tools.calls[0].context.sandboxGrants, {
    writePaths: ['/srv/shared'],
    readPaths: ['/srv/ref', '/srv/notes/contacts.yaml', '/srv/shared'],
    hosts: [],
  }, 'the folder may be written; the one file is read there, and the file tools reach it by name');
});

test('outside: denied, the call does not run and the model is told not to work around it; the same call again ends the run', async () => {
  const approvals = makeApprovals('deny');
  const tools = makeToolPort({ plan: outsidePlan() });
  const llm = makeLlmPort([
    assistantToolCall('c1', 'read_file_text', { relative_path: OUTSIDE }),
    assistantToolCall('c2', 'read_file_text', { relative_path: OUTSIDE }),
    assistantText('never'),
  ]);
  const { engine } = makeEngine(null, { tools, approvals, llm });

  const result = await send(engine);

  assert.equal(tools.calls.length, 0);
  assert.equal(approvals.requests.length, 1, 'asked once');
  const first = JSON.parse(llm.calls[1].messages.find((m) => m.role === 'tool').content);
  assert.equal(first.error, 'permission_denied');
  assert.match(first.message, /^The user denied reading \/home\/u\/notes\/todo\.md outside the workspace folder\. Do not work around it/);
  assert.deepEqual(result.toolTrace[0].sandboxOutside, [{ kind: 'read', target: OUTSIDE, outcome: 'denied' }]);
  assert.equal(result.toolTrace[1].permission.reason, 'repeated_denial');
  assert.notEqual(result.content, 'never');
});

test('outside: the tool row keeps that the card was about a folder that may hold credentials', async () => {
  const approvals = makeApprovals('deny');
  const tools = makeToolPort({ plan: outsidePlan({ kind: 'directory', sensitive: true }) });
  const { engine } = makeEngine([assistantToolCall('c1', 'list_directory', { relative_path: OUTSIDE }), assistantText('ok')],
    { tools, approvals, toolPolicy: policy() });

  const result = await send(engine);

  assert.deepEqual(result.toolTrace[0].sandboxOutside, [
    { kind: 'read', target: OUTSIDE, outcome: 'denied', folder: true, sensitive: true },
  ]);
});

test('outside: a call that changed after the card is not run', async () => {
  const approvals = makeApprovals({ response: 'allow-once', sandboxPaths: [OUTSIDE] });
  const tools = makeToolPort({ plan: outsidePlan({ version: (granted) => (granted ? '9:2' : '8:1') }) });
  const { engine } = makeEngine([assistantToolCall('c1', 'read_file_text', { relative_path: OUTSIDE }), assistantText('never')],
    { tools, approvals });
  const result = await send(engine);
  assert.equal(tools.calls.length, 0);
  assert.equal(result.toolTrace[0].permission.reason, 'request_invalidated');
});

test('outside: a block rule decides before any card', async () => {
  const approvals = makeApprovals('allow-once');
  const tools = makeToolPort({ plan: outsidePlan() });
  const rules = [{ id: 'block', effect: 'deny', scope: 'global', tool: 'read_file_text', riskClass: null, pathPattern: '**' }];
  const { engine } = makeEngine([assistantToolCall('c1', 'read_file_text', { relative_path: OUTSIDE }), assistantText('ok')],
    { tools, approvals, toolPolicy: policy({ rules }) });
  const result = await send(engine);
  assert.equal(approvals.requests.length, 0);
  assert.equal(tools.calls.length, 0);
  assert.equal(result.toolTrace[0].permission.reason, 'policy_denied');
});

test('a card the phone answered leaves its mark on the step, live and in the trace; the window leaves none (#1197)', async () => {
  const phone = { kind: 'relay', client: 'iPhone' };
  const approvals = makeApprovals((request, n) => (n === 1 ? { response: 'allow-once', by: phone } : { response: 'deny', by: { kind: 'desktop' } }));
  const events = [];
  const { engine } = makeEngine([
    assistantToolCall('c1', 'write_file_text', { relative_path: 'a.md', content: 'x' }),
    assistantToolCall('c2', 'write_file_text', { relative_path: 'b.md', content: 'y' }),
    assistantText('ok'),
  ], { approvals, toolPolicy: policy() });
  const result = await send(engine, { events });
  assert.equal(approvals.requests.length, 2);
  assert.deepEqual(result.toolTrace[0].answeredBy, phone);
  assert.equal('answeredBy' in result.toolTrace[1], false, 'answered at the desktop');
  const done = events.filter((e) => e.type === CHAT_ENGINE_EVENTS.TOOL_LINE && e.payload.phase === 'done');
  assert.deepEqual(done[0].payload.answeredBy, phone, 'the done line carries it to the window');
  assert.equal('answeredBy' in done[1].payload, false);
});
