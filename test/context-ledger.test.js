const test = require('node:test');
const assert = require('node:assert/strict');
const { createContextLedger, ledgerMessages, messageKey } = require('../src/application/chat/context-ledger');
const { createChatEngine } = require('../src/application/chat/chat-engine');
const {
  createContextBreakdown,
  normalizeContextBreakdown,
  normalizeContextBudget,
  projectContextBudget,
  estimateTokensFromChars,
  CONTEXT_CONTENT_KINDS,
  CHARS_PER_TOKEN_PROFILES,
} = require('../src/shared/contracts/context-breakdown');

// Every message estimated at ten tokens, whatever it says, so that the
// expected figures can be read off the test itself.
const TEN = () => 10;
const msgs = (...texts) => ledgerMessages(texts.map((content, i) => ({ role: i % 2 ? 'assistant' : 'user', content })), TEN);

test('the first request of a chat estimates its history and counts the fixed parts as the rest (#1599)', () => {
  const ledger = createContextLedger();
  const counted = ledger.record({ chatKey: 'c', fixedKey: 'f', messages: msgs('hi'), promptTokens: 1000 });
  assert.deepEqual(counted, { tokens: 10, estimatedTokens: 10 });
});

test('the next request with the same fixed parts counts the new messages from the difference (#1599)', () => {
  const ledger = createContextLedger();
  ledger.record({ chatKey: 'c', fixedKey: 'f', messages: msgs('hi'), promptTokens: 1000 });
  // 990 fixed + 10 estimated before; 1300 now: the answer and the next
  // question are 300 tokens, whatever their estimate said.
  const counted = ledger.record({ chatKey: 'c', fixedKey: 'f', messages: msgs('hi', 'answer', 'next'), promptTokens: 1300 });
  assert.deepEqual(counted, { tokens: 310, estimatedTokens: 10 });
  // And the request after that keeps them counted.
  const later = ledger.record({ chatKey: 'c', fixedKey: 'f', messages: msgs('hi', 'answer', 'next', 'more', 'again'), promptTokens: 1500 });
  assert.deepEqual(later, { tokens: 510, estimatedTokens: 10 });
});

test('messages the windowing left behind drop out of the count (#1599)', () => {
  const ledger = createContextLedger();
  ledger.record({ chatKey: 'c', fixedKey: 'f', messages: msgs('a'), promptTokens: 1000 });
  ledger.record({ chatKey: 'c', fixedKey: 'f', messages: msgs('a', 'b', 'c'), promptTokens: 1200 });
  // 'a' (10, estimated) left behind; 'b' and 'c' share the 200 counted ones.
  const withoutFirst = ledgerMessages([
    { role: 'assistant', content: 'b' }, { role: 'user', content: 'c' },
    { role: 'assistant', content: 'd' }, { role: 'user', content: 'e' },
  ], TEN);
  const counted = ledger.record({ chatKey: 'c', fixedKey: 'f', messages: withoutFirst, promptTokens: 1290 });
  // fixed 990 + b,c 200 + d,e 100
  assert.deepEqual(counted, { tokens: 300, estimatedTokens: 0 });
});

test('other fixed parts keep the counted history and count the fixed parts again (#1599)', () => {
  const ledger = createContextLedger();
  ledger.record({ chatKey: 'c', fixedKey: 'f', messages: msgs('a'), promptTokens: 1000 });
  ledger.record({ chatKey: 'c', fixedKey: 'f', messages: msgs('a', 'b', 'c'), promptTokens: 1200 });
  // A skill came in: the fixed parts changed. Known 210, the new message is
  // estimated, the fixed parts are the rest.
  const counted = ledger.record({ chatKey: 'c', fixedKey: 'g', messages: msgs('a', 'b', 'c', 'd'), promptTokens: 2000 });
  assert.deepEqual(counted, { tokens: 220, estimatedTokens: 20 });
  // From there on the difference counts again.
  const next = ledger.record({ chatKey: 'c', fixedKey: 'g', messages: msgs('a', 'b', 'c', 'd', 'e'), promptTokens: 2050 });
  assert.deepEqual(next, { tokens: 270, estimatedTokens: 20 });
});

test('a total smaller than what is known is not taken apart (#1599)', () => {
  const ledger = createContextLedger();
  ledger.record({ chatKey: 'c', fixedKey: 'f', messages: msgs('a'), promptTokens: 1000 });
  // Fewer tokens than the fixed parts alone: counted again from the start.
  const counted = ledger.record({ chatKey: 'c', fixedKey: 'f', messages: msgs('a', 'b'), promptTokens: 500 });
  assert.deepEqual(counted, { tokens: 20, estimatedTokens: 20 });
  // Not even the estimate fits: nothing is claimed.
  assert.equal(ledger.record({ chatKey: 'c', fixedKey: 'f', messages: msgs('a', 'b', 'c'), promptTokens: 5 }), null);
});

test('no key or no reported total leaves nothing to count (#1599)', () => {
  const ledger = createContextLedger();
  assert.equal(ledger.record({ chatKey: null, fixedKey: 'f', messages: msgs('a'), promptTokens: 100 }), null);
  assert.equal(ledger.record({ chatKey: 'c', fixedKey: 'f', messages: msgs('a'), promptTokens: 0 }), null);
});

test('chats are counted apart, and a forgotten one starts over (#1599)', () => {
  const ledger = createContextLedger();
  ledger.record({ chatKey: 'a', fixedKey: 'f', messages: msgs('x'), promptTokens: 1000 });
  ledger.record({ chatKey: 'b', fixedKey: 'f', messages: msgs('x'), promptTokens: 3000 });
  assert.deepEqual(ledger.record({ chatKey: 'a', fixedKey: 'f', messages: msgs('x', 'y'), promptTokens: 1100 }), { tokens: 110, estimatedTokens: 10 });
  ledger.forget('a');
  assert.deepEqual(ledger.record({ chatKey: 'a', fixedKey: 'f', messages: msgs('x', 'y'), promptTokens: 1100 }), { tokens: 20, estimatedTokens: 20 });
});

test('the ledger keeps a bounded number of chats (#1599)', () => {
  const ledger = createContextLedger({ maxChats: 2 });
  for (const key of ['a', 'b', 'c']) ledger.record({ chatKey: key, fixedKey: 'f', messages: msgs('x'), promptTokens: 1000 });
  // 'a' was forgotten: its next request is estimated again.
  assert.equal(ledger.record({ chatKey: 'a', fixedKey: 'f', messages: msgs('x', 'y'), promptTokens: 1100 }).estimatedTokens, 20);
  assert.equal(ledger.record({ chatKey: 'c', fixedKey: 'f', messages: msgs('x', 'y'), promptTokens: 1100 }).estimatedTokens, 10);
});

test('the same message twice counts twice, and a shortened one is a new one (#1599)', () => {
  const a = ledgerMessages([{ role: 'user', content: 'ok' }, { role: 'assistant', content: 'x' }, { role: 'user', content: 'ok' }], TEN);
  assert.equal(new Set(a.map((m) => m.key)).size, 3);
  assert.notEqual(
    messageKey({ role: 'tool', tool_call_id: '1', content: 'long output' }),
    messageKey({ role: 'tool', tool_call_id: '1', content: 'long…' })
  );
  // The system message is never part of the history.
  assert.equal(ledgerMessages([{ role: 'system', content: 's' }, { role: 'user', content: 'u' }], TEN).length, 1);
});

test('the characters a reported token stood for are kept per chat (#1599)', () => {
  const ledger = createContextLedger();
  assert.equal(ledger.charsPerToken('c'), null);
  ledger.observe('c', 20_000, 10_000);
  assert.equal(ledger.charsPerToken('c'), 2);
  ledger.observe('c', 0, 10);
  assert.equal(ledger.charsPerToken('c'), 2, 'nothing to learn from an empty request');
  ledger.forget('c');
  assert.equal(ledger.charsPerToken('c'), null);
});

// --- The breakdown ---------------------------------------------------------

const PARTS = [
  { id: 'system:base', group: 'system', chars: 4000, contentKind: 'prose' },
  { id: 'tools:builtin', group: 'tools', chars: 8000, contentKind: 'json' },
  { id: 'history:messages', group: 'history', chars: 2000, contentKind: 'prose' },
  { id: 'history:tool-results', group: 'history', chars: 2000, contentKind: 'json' },
];

test('a counted history takes its tokens, the fixed parts share the rest (#1599)', () => {
  const breakdown = createContextBreakdown({
    parts: PARTS, promptTokens: 10_000, tokenizerProfile: 'claude', history: { tokens: 4000, estimatedTokens: 100 },
  });
  const sum = (group) => breakdown.parts.filter((p) => p.group === group).reduce((s, p) => s + p.tokens, 0);
  assert.equal(sum('history'), 4000);
  assert.equal(sum('system') + sum('tools'), 6000);
  assert.equal(breakdown.total, 10_000);
  assert.deepEqual(breakdown.history, { tokens: 4000, estimatedTokens: 100 });
  // It travels over IPC and into the stored chat.
  assert.deepEqual(normalizeContextBreakdown(JSON.parse(JSON.stringify(breakdown))).history, breakdown.history);
});

test('a history count that cannot be part of the total is ignored (#1599)', () => {
  for (const history of [{ tokens: 20_000 }, { tokens: 0 }, null, 'x', { tokens: 9_999 }]) {
    const breakdown = createContextBreakdown({ parts: PARTS, promptTokens: 10_000, tokenizerProfile: 'claude', history });
    assert.equal(breakdown.history, undefined, JSON.stringify(history));
    assert.equal(breakdown.parts.reduce((s, p) => s + p.tokens, 0), 10_000);
  }
  // Without a reported total there is nothing to have counted from.
  assert.equal(createContextBreakdown({ parts: PARTS, history: { tokens: 10 } }).history, undefined);
});

test('the Claude profile weighs German prose denser than tool JSON (#1599)', () => {
  const claude = CHARS_PER_TOKEN_PROFILES.claude;
  assert.ok(claude.prose < CHARS_PER_TOKEN_PROFILES.o200k.prose);
  assert.equal(estimateTokensFromChars(2700, CONTEXT_CONTENT_KINDS.JSON, 'claude'), 1000);
});

test('the budget says whether its fill was counted (#1599)', () => {
  assert.equal(normalizeContextBudget({ chars: 400, usedChars: 100, counted: true }).counted, true);
  assert.equal(normalizeContextBudget({ chars: 400, usedChars: 100 }).counted, false);
  assert.equal(projectContextBudget({ chars: 400, usedChars: 100, counted: true }, 200).counted, true);
});

// --- Through the engine ----------------------------------------------------

function engineWith(rounds, { tokenizerProfile = 'claude', runsLocally = false, budgetChars = null } = {}) {
  let index = 0;
  const calls = [];
  const llm = {
    async resolveChatTarget() { return { providerId: 'test', model: 'm' }; },
    async validateTarget() { return null; },
    async prepareSendBundle() {
      return { config: {}, model: 'm', capabilities: { images: true }, traits: { tokenizerProfile, runsLocally } };
    },
    async streamRound(params) {
      calls.push(params);
      const prompt = rounds[Math.min(index, rounds.length - 1)];
      index += 1;
      return { message: { role: 'assistant', content: 'Antwort' }, finishReason: 'stop', usage: { prompt, completion: 5, total: prompt + 5 } };
    },
    formatRoundError(err) { return String(err); },
  };
  const engine = createChatEngine({
    llm,
    // No tools and no folder: the prompt is a system prompt and the history.
    tools: {
      getTools: () => [],
      buildSystemPrompt: () => '',
      requiresWorkspace: () => true,
      supportsSkillPaths: () => false,
      async plan() { return null; },
      buildTraceEntry: (tool, args) => ({ tool, args }),
      formatDisplayLine: () => '',
      async execute() { return { output: '', progressEvents: [] }; },
    },
    preferences: { async read() { return { baseSystemPrompt: 'Answer briefly.' }; } },
    resolveHistoryBudget: budgetChars ? async () => budgetChars : null,
    workspacePaths: { resolveRoot: () => null, resolveSelection: () => null, basename: (p) => p },
  });
  return { engine, calls };
}

const send = (engine, messages) => engine.send({ sessionId: 'w', payload: { chatId: 'chat-1', messages } });

test('the engine counts a chat\'s history between its requests and shows the reported fill (#1599)', async () => {
  const { engine } = engineWith([1000, 1300]);
  const first = await send(engine, [{ role: 'user', content: 'Hallo' }]);
  const estimate = estimateTokensFromChars(5, CONTEXT_CONTENT_KINDS.PROSE, 'claude');
  assert.deepEqual(first.contextBreakdown.history, { tokens: estimate, estimatedTokens: estimate });
  assert.equal(first.contextBreakdown.budget.counted, true);
  assert.equal(first.contextBreakdown.budget.usedChars, 4000, 'the reported 1000 tokens, in the budget\'s unit');

  const second = await send(engine, [
    { role: 'user', content: 'Hallo' },
    { role: 'assistant', content: 'Antwort' },
    { role: 'user', content: 'Und weiter?' },
  ]);
  assert.deepEqual(second.contextBreakdown.history, { tokens: estimate + 300, estimatedTokens: estimate });
  assert.equal(second.contextBreakdown.budget.usedChars, 1300 * 4);
});

test('a local model keeps the estimate: its servers report the prompt only in part (#1599)', async () => {
  const { engine } = engineWith([1000], { runsLocally: true, tokenizerProfile: 'local' });
  const result = await send(engine, [{ role: 'user', content: 'Hallo' }]);
  assert.equal(result.contextBreakdown.history, undefined);
  assert.equal(result.contextBreakdown.budget.counted, false);
});

test('the windowing converts the budget at the rate the chat really showed (#1599)', async () => {
  // A budget of 2,000 tokens (8,000 characters). Ten messages of 600
  // characters: at four characters a token all of them would fit; the
  // provider counts two characters a token, so only about half of them do.
  const history = Array.from({ length: 10 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: String(i).repeat(600) }));
  const { engine, calls } = engineWith([3000, 3000], { tokenizerProfile: 'local', budgetChars: 8000 });
  await send(engine, history.slice(0, 1));
  // The first request went out with some 600 characters and was reported
  // at 3000 tokens: far below four characters a token (the rate is held at
  // one at the least), so the next request is windowed tightly.
  await send(engine, history.concat([{ role: 'user', content: 'Q' }]));
  const sent = calls[1].messages.filter((m) => m.role !== 'system');
  assert.ok(sent.length < history.length, `windowed to ${sent.length} messages`);
});
