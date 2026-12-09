// Pure helpers of the Claude Code provider (#428): what a round says about the
// chat, the names the CLI sees, and the transcript a fresh process gets.

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  splitMessages,
  splitQuestion,
  trailingToolResults,
  historyKey,
  transcriptOf,
  userContentOf,
  toolCatalogOf,
  setupKey,
} = require('../src/main/providers/claude-code-history');

const IMAGE = { kind: 'image', mediaType: 'image/PNG', dataBase64: 'AAAA', name: 'a.png' };

test('the system prompt is joined, the conversation keeps its order', () => {
  const { system, conversation } = splitMessages([
    { role: 'system', content: 'one' },
    { role: 'user', content: 'q' },
    { role: 'system', content: 'two' },
  ]);
  assert.equal(system, 'one\n\ntwo');
  assert.deepEqual(conversation.map((m) => m.role), ['user']);
});

test('only the results after the last assistant message continue a turn', () => {
  const results = trailingToolResults([
    { role: 'user', content: 'q' },
    { role: 'assistant', content: null, tool_calls: [] },
    { role: 'tool', tool_call_id: 'old', content: 'x' },
    { role: 'assistant', content: null, tool_calls: [] },
    { role: 'tool', tool_call_id: 'a', content: 'A' },
    { role: 'tool', tool_call_id: 'b', content: { ok: true } },
  ]);
  assert.deepEqual([...results.entries()], [['b', '{"ok":true}'], ['a', 'A']]);
  assert.equal(trailingToolResults([{ role: 'user', content: 'q' }]).size, 0);
});

test('the question is the last user message; earlier turns keep only text', () => {
  const { earlier, question } = splitQuestion([
    { role: 'user', content: 'first' },
    { role: 'assistant', content: 'answer' },
    { role: 'tool', tool_call_id: 'x', content: 'ignored' },
    { role: 'user', content: 'second' },
  ]);
  assert.equal(question.content, 'second');
  assert.deepEqual(earlier.map((m) => m.content), ['first', 'answer']);
  assert.equal(splitQuestion([]).question, null);
});

test('the history key changes with any word of a turn and ignores tool rounds', () => {
  const base = [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }];
  assert.equal(historyKey(base), historyKey([...base, { role: 'tool', content: 'x' }]));
  assert.equal(historyKey(base), historyKey([{ role: 'user', content: ' a ' }, { role: 'assistant', content: 'b' }]));
  assert.notEqual(historyKey(base), historyKey([{ role: 'user', content: 'a' }, { role: 'assistant', content: 'c' }]));
  assert.notEqual(historyKey(base), historyKey([{ role: 'user', content: 'a', attachments: [IMAGE] }, { role: 'assistant', content: 'b' }]));
});

test('the transcript names roles and images and is empty without turns', () => {
  assert.equal(transcriptOf([]), '');
  const text = transcriptOf([
    { role: 'user', content: 'look', attachments: [IMAGE] },
    { role: 'assistant', content: 'a cat' },
  ]);
  assert.match(text, /<conversation>\n<user>\n\[1 image attached\]\nlook\n<\/user>\n<assistant>\na cat\n<\/assistant>\n<\/conversation>$/);
});

test('the user message carries the transcript, the images and then the question', () => {
  const content = userContentOf({ role: 'user', content: 'what is this?', attachments: [IMAGE] }, 'T');
  assert.deepEqual(content, [
    { type: 'text', text: 'T' },
    { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } },
    { type: 'text', text: 'what is this?' },
  ]);
  // An image without a question is a valid message; no empty text block.
  assert.deepEqual(userContentOf({ role: 'user', content: '', attachments: [IMAGE] }).map((b) => b.type), ['image']);
});

test('a long tool name gets a short alias that maps back', () => {
  const long = `mcp__${'server'.repeat(6)}__${'tool'.repeat(8)}`;
  const { list, toSnotra } = toolCatalogOf([
    { type: 'function', function: { name: 'read_file', description: 'Read', parameters: { type: 'object' } } },
    { type: 'function', function: { name: long } },
    { type: 'function', function: {} },
  ]);
  assert.equal(list.length, 2);
  assert.equal(list[0].name, 'read_file');
  const alias = list[1].name;
  assert.ok(`mcp__snotra__${alias}`.length <= 64);
  assert.match(alias, /^[A-Za-z0-9_-]+$/);
  assert.equal(toSnotra.get(alias), long);
  assert.deepEqual(list[1].inputSchema, { type: 'object', properties: {} });
});

test('the setup key ignores the order of the tools', () => {
  const a = setupKey({ model: 'sonnet', effort: 'low', system: 's', toolNames: ['a', 'b'] });
  assert.equal(a, setupKey({ model: 'sonnet', effort: 'low', system: 's', toolNames: ['b', 'a'] }));
  assert.notEqual(a, setupKey({ model: 'opus', effort: 'low', system: 's', toolNames: ['a', 'b'] }));
});
