const test = require('node:test');
const assert = require('node:assert/strict');
const {
  DEFAULT_HISTORY_CHAR_LIMIT,
  DEFAULT_LOCAL_HISTORY_CHAR_LIMIT,
  HISTORY_CHAR_LIMIT_MIN,
  HISTORY_CHAR_LIMIT_MAX,
  TOOL_OUTPUT_PLACEHOLDER,
  clampHistoryCharLimit,
  resolveHistoryCharLimit,
  estimateMessageChars,
  estimateTokens,
  HISTORY_BUDGET_STEPS,
  trimHistoryMessages,
  truncateStaleToolOutputs,
  limitToolImages,
} = require('../src/application/chat/chat-history-trim');
const { IMAGE_ATTACHMENT_CHAR_COST } = require('../src/shared/contracts/attachments');
const { redactSensitiveToolMessages } = require('../src/application/permissions/sensitive-redaction');

test('clampHistoryCharLimit clamps to bounds and rejects non-numbers', () => {
  assert.equal(clampHistoryCharLimit(100), HISTORY_CHAR_LIMIT_MIN);
  assert.equal(clampHistoryCharLimit(10_000_000), HISTORY_CHAR_LIMIT_MAX);
  assert.equal(clampHistoryCharLimit(50_000.6), 50_001);
  assert.equal(clampHistoryCharLimit('50000'), undefined);
  assert.equal(clampHistoryCharLimit(NaN), undefined);
});

test('resolveHistoryCharLimit falls back to the default', () => {
  assert.equal(resolveHistoryCharLimit({}), DEFAULT_HISTORY_CHAR_LIMIT);
  assert.equal(resolveHistoryCharLimit(undefined), DEFAULT_HISTORY_CHAR_LIMIT);
  assert.equal(resolveHistoryCharLimit({ historyCharLimit: 10_000 }), 10_000);
});

test('a new chat starts on the 200 K step (#1610)', () => {
  // 200 K tokens at four characters each, the third step of the panel.
  assert.equal(DEFAULT_HISTORY_CHAR_LIMIT, 800_000);
  assert.equal(HISTORY_BUDGET_STEPS[2], DEFAULT_HISTORY_CHAR_LIMIT);
  assert.equal(resolveHistoryCharLimit({}, false), 800_000);
  // A model on your own machine keeps its narrow default.
  assert.equal(resolveHistoryCharLimit({}, true), 40_000);
});

test('resolveHistoryCharLimit uses a tighter default for local models', () => {
  // Whether the models are local is the provider's trait (#996); which
  // providers and addresses count is tested in provider-capabilities.test.js.
  assert.equal(resolveHistoryCharLimit({}, true), DEFAULT_LOCAL_HISTORY_CHAR_LIMIT);
  assert.equal(resolveHistoryCharLimit({}, false), DEFAULT_HISTORY_CHAR_LIMIT);
  assert.equal(resolveHistoryCharLimit({}, undefined), DEFAULT_HISTORY_CHAR_LIMIT);
  assert.ok(DEFAULT_LOCAL_HISTORY_CHAR_LIMIT < DEFAULT_HISTORY_CHAR_LIMIT);
});

test('an explicit setting outranks the local default', () => {
  assert.equal(resolveHistoryCharLimit({ historyCharLimit: 150_000 }, true), 150_000);
});

test("the chat's own budget outranks the setting and the default (#1555)", () => {
  assert.equal(resolveHistoryCharLimit({ historyCharLimit: 300_000 }, false, 500_000), 500_000);
  assert.equal(resolveHistoryCharLimit({}, true, 500_000), 500_000);
  // Clamped like the setting: a chat cannot carry a budget the settings refuse.
  assert.equal(resolveHistoryCharLimit({}, false, 10), HISTORY_CHAR_LIMIT_MIN);
  assert.equal(resolveHistoryCharLimit({}, false, 10_000_000), HISTORY_CHAR_LIMIT_MAX);
});

test('a chat without its own budget keeps behaving as before (#1555)', () => {
  assert.equal(resolveHistoryCharLimit({ historyCharLimit: 300_000 }, false, null), 300_000);
  assert.equal(resolveHistoryCharLimit({}, false, undefined), DEFAULT_HISTORY_CHAR_LIMIT);
  assert.equal(resolveHistoryCharLimit({}, true, 'a lot'), DEFAULT_LOCAL_HISTORY_CHAR_LIMIT);
});

test('the budget steps stay inside the bounds and rise (#1555)', () => {
  // 50 K, 100 K, 200 K and 500 K tokens (#1575).
  assert.deepEqual([...HISTORY_BUDGET_STEPS], [200_000, 400_000, 800_000, 2_000_000]);
  assert.ok(HISTORY_BUDGET_STEPS.includes(DEFAULT_HISTORY_CHAR_LIMIT));
  assert.ok(!HISTORY_BUDGET_STEPS.includes(DEFAULT_LOCAL_HISTORY_CHAR_LIMIT));
  for (const step of HISTORY_BUDGET_STEPS) {
    assert.equal(clampHistoryCharLimit(step), step);
  }
  const sorted = [...HISTORY_BUDGET_STEPS].sort((a, b) => a - b);
  assert.deepEqual([...HISTORY_BUDGET_STEPS], sorted);
});

test('estimateMessageChars counts content and tool_calls arguments', () => {
  const plain = estimateMessageChars({ role: 'user', content: 'x'.repeat(100) });
  assert.ok(plain >= 100);

  const withTools = estimateMessageChars({
    role: 'assistant',
    content: null,
    tool_calls: [
      { id: 'c1', type: 'function', function: { name: 'read_file_text', arguments: 'y'.repeat(200) } },
    ],
  });
  assert.ok(withTools >= 200);

  assert.equal(estimateMessageChars(null), 0);
});

test('estimateTokens uses the chars/4 heuristic', () => {
  const messages = [{ role: 'user', content: 'x'.repeat(376) }]; // 376 + 24 overhead = 400
  assert.equal(estimateTokens(messages), 100);
});

test('trimHistoryMessages keeps the newest messages within budget', () => {
  const messages = Array.from({ length: 10 }, (_, i) => ({
    role: i % 2 === 0 ? 'user' : 'assistant',
    content: `${i}:${'x'.repeat(1000)}`,
  }));
  // each message ≈ 1026 chars → budget for about 3
  const { messages: kept, dropped } = trimHistoryMessages(messages, 3200);
  assert.equal(dropped, 7);
  assert.deepEqual(kept.map((m) => m.content[0]), ['7', '8', '9']);
});

test('trimHistoryMessages always keeps the latest message even when over budget', () => {
  const messages = [
    { role: 'user', content: 'old' },
    { role: 'user', content: 'x'.repeat(50_000) },
  ];
  const { messages: kept, dropped } = trimHistoryMessages(messages, 4000);
  assert.equal(kept.length, 1);
  assert.equal(kept[0].content.length, 50_000);
  assert.equal(dropped, 1);
});

test('trimHistoryMessages keeps everything when within budget', () => {
  const messages = [
    { role: 'user', content: 'a' },
    { role: 'assistant', content: 'b' },
  ];
  const { messages: kept, dropped } = trimHistoryMessages(messages, 4000);
  assert.deepEqual(kept, messages);
  assert.equal(dropped, 0);
});

function makeRound(idSuffix, outputSize) {
  return [
    {
      role: 'assistant',
      content: null,
      tool_calls: [
        { id: `call_${idSuffix}`, type: 'function', function: { name: 'read_file_text', arguments: '{}' } },
      ],
    },
    { role: 'tool', tool_call_id: `call_${idSuffix}`, content: 'x'.repeat(outputSize) },
  ];
}

test('truncateStaleToolOutputs shortens old tool outputs but never the latest round', () => {
  const apiMessages = [
    { role: 'system', content: 'sys' },
    { role: 'user', content: 'frage' },
    ...makeRound('a', 5000),
    ...makeRound('b', 5000),
  ];
  const truncated = truncateStaleToolOutputs(apiMessages, 6000);
  assert.equal(truncated, 1, 'only the stale round-a output may be truncated');
  assert.equal(apiMessages[3].content, TOOL_OUTPUT_PLACEHOLDER);
  assert.equal(apiMessages[5].content.length, 5000, 'latest round output must stay intact');
  assert.equal(apiMessages[3].tool_call_id, 'call_a', 'pairing must be preserved');
});

test('truncateStaleToolOutputs truncates oldest-first until under budget', () => {
  const apiMessages = [
    { role: 'user', content: 'frage' },
    ...makeRound('a', 3000),
    ...makeRound('b', 3000),
    ...makeRound('c', 3000),
  ];
  const truncated = truncateStaleToolOutputs(apiMessages, 7000);
  assert.equal(truncated, 1);
  assert.equal(apiMessages[2].content, TOOL_OUTPUT_PLACEHOLDER, 'oldest output goes first');
  assert.equal(apiMessages[4].content.length, 3000);
});

test('truncateStaleToolOutputs does nothing within budget and leaves non-tool messages alone', () => {
  const apiMessages = [
    { role: 'user', content: 'x'.repeat(3000) },
    ...makeRound('a', 100),
  ];
  assert.equal(truncateStaleToolOutputs(apiMessages, 200_000), 0);
  const big = [
    { role: 'user', content: 'x'.repeat(50_000) },
    ...makeRound('a', 100),
  ];
  assert.equal(truncateStaleToolOutputs(big, 4000), 0, 'user content must never be truncated');
  assert.equal(big[0].content.length, 50_000);
});

// Bild-Anhaenge (Issue #84): sie stehen nicht im Content, kosten den Anbieter
// aber Tokens. Ohne eigenen Posten fensterte der Verlauf sie als gratis.
test('estimateMessageChars rechnet Bild-Anhaenge mit ein', () => {
  const { estimateMessageChars } = require('../src/application/chat/chat-history-trim');
  const { IMAGE_ATTACHMENT_CHAR_COST } = require('../src/shared/contracts/attachments');
  const PNG_1PX =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

  const ohne = { role: 'user', content: 'Hallo' };
  const mit = {
    role: 'user',
    content: 'Hallo',
    attachments: [{ kind: 'image', mediaType: 'image/png', dataBase64: PNG_1PX }],
  };

  assert.equal(estimateMessageChars(mit) - estimateMessageChars(ohne), IMAGE_ATTACHMENT_CHAR_COST);
});

// #169: the budget covers what actually goes out, and tool outputs are cut
// while they are appended rather than once the total has overflowed.
const {
  MIN_TOOL_OUTPUT_CHARS,
  estimateToolDefsChars,
  toolOutputRoom,
  capToolOutput,
} = require('../src/application/chat/chat-history-trim');

test('estimateToolDefsChars measures the serialized schemas', () => {
  const defs = [{ type: 'function', function: { name: 'x', description: 'd'.repeat(500) } }];
  assert.equal(estimateToolDefsChars(defs), JSON.stringify(defs).length);
  assert.equal(estimateToolDefsChars(undefined), 0);
  assert.equal(estimateToolDefsChars([]), 0);
});

test('capToolOutput leaves an output alone that fits', () => {
  assert.equal(capToolOutput('short', 10_000), null);
  assert.equal(capToolOutput(undefined, 10), null);
});

test('capToolOutput cuts an output larger than the room and says so', () => {
  const content = 'line\n"quoted"\n'.repeat(2000);
  const capped = capToolOutput(content, 5000);
  assert.ok(capped.content.length <= 5000, `${capped.content.length} > 5000`);
  const parsed = JSON.parse(capped.content);
  assert.match(parsed.note, /cut to fit the context budget/);
  assert.equal(parsed.partialOutput, content.slice(0, capped.keptChars));
  assert.equal(capped.originalChars, content.length);
  assert.ok(capped.keptChars > 3000, 'most of the room carries output, not the note');
});

test('capToolOutput keeps a minimum even when no room is left', () => {
  const capped = capToolOutput('x'.repeat(50_000), -20_000);
  assert.ok(capped.content.length <= MIN_TOOL_OUTPUT_CHARS);
  assert.ok(capped.keptChars > 0);
});

test('toolOutputRoom counts older tool outputs at placeholder size', () => {
  const big = 'o'.repeat(30_000);
  const messages = [
    { role: 'user', content: 'q' },
    { role: 'assistant', content: null, tool_calls: [{ id: 'a', function: { name: 'r', arguments: '{}' } }] },
    { role: 'tool', tool_call_id: 'a', content: big },
    { role: 'assistant', content: null, tool_calls: [{ id: 'b', function: { name: 'r', arguments: '{}' } }] },
  ];
  const room = toolOutputRoom(messages, 40_000);
  assert.ok(room > 35_000, `the older output must not eat the room, got ${room}`);
  // An output of the current round counts in full.
  messages.push({ role: 'tool', tool_call_id: 'b', content: big });
  assert.ok(toolOutputRoom(messages, 40_000) < 10_000);
});


// ── Images in tool results (#1478) ───────────────────────────────────────────

function toolImage(name) {
  return { kind: 'image', mediaType: 'image/png', dataBase64: 'iVBORw0KGgo=', bytes: 8, name };
}

function viewRound(index) {
  return [
    { role: 'assistant', content: '', tool_calls: [{ id: `c${index}`, type: 'function', function: { name: 'view_image', arguments: '{}' } }] },
    { role: 'tool', tool_call_id: `c${index}`, content: `{"n":${index}}`, attachments: [toolImage(`shot-${index}.png`)] },
  ];
}

test('a tool image counts in the estimate like a pasted one', () => {
  const plain = estimateMessageChars({ role: 'tool', content: '{}' });
  const withImage = estimateMessageChars({ role: 'tool', content: '{}', attachments: [toolImage('a.png')] });
  assert.equal(withImage - plain, IMAGE_ATTACHMENT_CHAR_COST);
});

test('limitToolImages keeps the newest eight and names the older ones', () => {
  const messages = [{ role: 'user', content: 'go', attachments: [toolImage('pasted.png')] }];
  for (let i = 1; i <= 10; i += 1) messages.push(...viewRound(i));
  assert.equal(limitToolImages(messages), 2);
  const tools = messages.filter((m) => m.role === 'tool');
  assert.equal(tools[0].attachments, undefined);
  assert.equal(tools[1].attachments, undefined);
  assert.equal(tools[0].content, '{"n":1}\n[image viewed: shot-1.png — no longer attached; call view_image again to look at it]');
  assert.ok(tools.slice(2).every((m) => m.attachments.length === 1));
  // The image the user pasted is theirs, and stays.
  assert.equal(messages[0].attachments.length, 1);
  // Nothing left to do on a second pass.
  assert.equal(limitToolImages(messages), 0);
});

test('over budget, stale tool images go first and leave their line', () => {
  const messages = [{ role: 'user', content: 'go' }, ...viewRound(1), ...viewRound(2), { role: 'assistant', content: 'next' }];
  const limit = estimateMessageChars(messages[0]) + 2000;
  truncateStaleToolOutputs(messages, limit + IMAGE_ATTACHMENT_CHAR_COST);
  const tools = messages.filter((m) => m.role === 'tool');
  assert.equal(tools[0].attachments, undefined);
  assert.match(tools[0].content, /\[image viewed: shot-1\.png/);
  assert.equal(tools[1].attachments.length, 1, 'one image fits, the newer one stays');
});

test('a tool result held back for another provider loses its image too', () => {
  const messages = [{
    role: 'tool', tool_call_id: 'c1', content: '{}', attachments: [toolImage('secret.png')],
    sensitiveMarker: { sensitive: true, providerKey: 'other' },
  }];
  assert.equal(redactSensitiveToolMessages(messages, 'this'), 1);
  assert.equal(messages[0].attachments, undefined);
});
