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
const IMAGE_BLOCK = { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } };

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

test('the transcript names the roles and carries the images of earlier turns (#1527)', () => {
  assert.deepEqual(transcriptOf([]), []);
  const blocks = transcriptOf([
    { role: 'user', content: 'look', attachments: [IMAGE] },
    { role: 'assistant', content: 'a cat' },
  ]);
  assert.deepEqual(blocks.map((b) => b.type), ['text', 'image', 'text']);
  assert.match(blocks[0].text, /<conversation>\n<user>$/);
  assert.deepEqual(blocks[1], IMAGE_BLOCK);
  assert.equal(blocks[2].text, 'look\n</user>\n<assistant>\na cat\n</assistant>\n</conversation>');
  // No note where the image itself went along.
  assert.ok(!JSON.stringify(blocks).includes('image attached'));
});

test('a turn that is nothing but a screenshot keeps its place in the transcript', () => {
  const blocks = transcriptOf([{ role: 'user', content: '', attachments: [IMAGE] }]);
  assert.deepEqual(blocks.map((b) => b.type), ['text', 'image', 'text']);
  assert.equal(blocks[2].text, '</user>\n</conversation>');
});

test('only the newest images travel; the older ones stay a note (#1527)', () => {
  const four = [IMAGE, IMAGE, { ...IMAGE, dataBase64: 'BBBB' }, { ...IMAGE, dataBase64: 'CCCC' }];
  const blocks = transcriptOf([
    { role: 'user', content: 'first', attachments: four },
    { role: 'user', content: 'second', attachments: [{ ...IMAGE, dataBase64: 'DDDD' }] },
  ], 2);
  const images = blocks.filter((b) => b.type === 'image');
  assert.deepEqual(images.map((b) => b.source.data), ['CCCC', 'DDDD']);
  // The three that did not fit are named where they were sent, the question's are not.
  const texts = blocks.filter((b) => b.type === 'text').map((b) => b.text).join('\n');
  assert.match(texts, /\[3 images attached\]\nfirst/);
  assert.ok(!/1 image attached/.test(texts));
});

test('without room no image travels and every turn keeps its note', () => {
  const texts = transcriptOf([{ role: 'user', content: 'look', attachments: [IMAGE] }], 0)
    .map((b) => b.text).join('\n');
  assert.match(texts, /\[1 image attached\]\nlook/);
});

test('the user message carries the transcript, the images and then the question', () => {
  const content = userContentOf({ role: 'user', content: 'what is this?', attachments: [IMAGE] }, [{ type: 'text', text: 'T' }]);
  assert.deepEqual(content, [
    { type: 'text', text: 'T' },
    IMAGE_BLOCK,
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
