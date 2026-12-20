const test = require('node:test');
const assert = require('node:assert/strict');
const {
  COMPACTION_MIN_ROOM_CHARS,
  COMPACTION_SUMMARY_HEADER,
  planCompaction,
  compactionFingerprint,
  compactionChunks,
  compactionInput,
  summaryMessage,
  isSummaryMessage,
  cleanSummary,
  summaryCharLimit,
} = require('../src/application/chat/chat-history-compaction');
const { estimateMessageChars } = require('../src/application/chat/chat-history-trim');
const { normalizeChatCompaction } = require('../src/shared/contracts/chat-compaction');

// #1621: the part of a history that no longer fits is condensed, not cut.

/** A chat of `turns` question/answer pairs, each message `size` characters long. */
function chat(turns, size) {
  const messages = [];
  for (let i = 0; i < turns; i += 1) {
    messages.push({ role: 'user', content: `Q${i} ${'q'.repeat(size)}` });
    messages.push({ role: 'assistant', content: `A${i} ${'a'.repeat(size)}` });
  }
  messages.push({ role: 'user', content: 'And now?' });
  return messages;
}

const total = (messages) => messages.reduce((sum, m) => sum + estimateMessageChars(m), 0);

test('a history that fits is left alone', () => {
  const messages = chat(3, 1000);
  assert.deepEqual(planCompaction({ messages, room: total(messages) + 1 }), { action: 'none' });
});

test('a room too small to condense into keeps the trim', () => {
  const messages = chat(20, 2000);
  assert.deepEqual(planCompaction({ messages, room: COMPACTION_MIN_ROOM_CHARS - 1 }), { action: 'none' });
});

test('a history that does not fit is condensed up to a question, keeping the newest within 60 % of the room', () => {
  const messages = chat(20, 2000);
  const room = 40_000;
  const plan = planCompaction({ messages, room });
  assert.equal(plan.action, 'compact');
  assert.equal(plan.from, 0);
  assert.equal(plan.previous, null);
  assert.equal(messages[plan.through].role, 'user', 'the messages after the summary start with a question');
  const kept = total(messages.slice(plan.through));
  assert.ok(kept + plan.summaryChars <= room * 0.6, `kept ${kept} + summary ${plan.summaryChars} within 60 % of ${room}`);
  assert.ok(plan.through > 0 && plan.through < messages.length - 1);
});

test('a stored summary that still describes the chat is reused while the rest fits', () => {
  const messages = chat(20, 2000);
  const room = 40_000;
  const first = planCompaction({ messages, room });
  const stored = {
    summary: 'Earlier: the user asked twenty questions.',
    through: first.through,
    fingerprint: compactionFingerprint(messages, first.through),
    at: '2026-12-20T10:00:00.000Z',
  };
  const plan = planCompaction({ messages, room, stored });
  assert.equal(plan.action, 'reuse');
  assert.equal(plan.compaction.through, first.through);
});

test('a stored summary is extended from where it ended once the rest outgrows the room', () => {
  const messages = chat(20, 2000);
  const room = 40_000;
  const first = planCompaction({ messages, room });
  const stored = {
    summary: 'Earlier: the user asked questions.',
    through: first.through,
    fingerprint: compactionFingerprint(messages, first.through),
    at: '2026-12-20T10:00:00.000Z',
  };
  const longer = [...messages.slice(0, -1), ...chat(8, 2000).slice(0, -1).map((m, i) => ({ ...m, content: `${m.content} later ${i}` })), { role: 'user', content: 'Next?' }];
  const plan = planCompaction({ messages: longer, room, stored });
  assert.equal(plan.action, 'compact');
  assert.equal(plan.from, first.through, 'only what fell out since is condensed');
  assert.equal(plan.previous.summary, stored.summary);
  assert.ok(plan.through > first.through);
});

test('a summary of a chat that changed since is not taken for it', () => {
  const messages = chat(20, 2000);
  const room = 40_000;
  const first = planCompaction({ messages, room });
  const stored = {
    summary: 'Something else.',
    through: first.through,
    fingerprint: compactionFingerprint(messages, first.through),
    at: '2026-12-20T10:00:00.000Z',
  };
  const edited = messages.map((m, i) => (i === 0 ? { ...m, content: 'A different first question' } : m));
  const plan = planCompaction({ messages: edited, room, stored });
  assert.equal(plan.action, 'compact');
  assert.equal(plan.from, 0);
  assert.equal(plan.previous, null);
});

test('the fingerprint ignores answers, which a finished background task rewrites (#1475)', () => {
  const messages = chat(3, 100);
  const rewritten = messages.map((m) => (m.role === 'assistant' ? { ...m, content: `[steps] ${m.content}` } : m));
  assert.equal(compactionFingerprint(messages, 4), compactionFingerprint(rewritten, 4));
  assert.notEqual(compactionFingerprint(messages, 4), compactionFingerprint(messages, 2));
});

test('the chunks cover the condensed part once, in order, each within the room', () => {
  const messages = chat(40, 3000);
  const room = 30_000;
  const chunks = compactionChunks(messages, 2, 60, room, summaryCharLimit(room));
  assert.equal(chunks[0].start, 2);
  assert.equal(chunks.at(-1).end, 60);
  for (let i = 1; i < chunks.length; i += 1) assert.equal(chunks[i].start, chunks[i - 1].end);
  assert.ok(chunks.length > 1, 'more than fits in one request is split');
  for (const chunk of chunks) assert.ok(chunk.text.length <= room, `chunk of ${chunk.text.length}`);
  assert.match(chunks[0].text, /^### User\nQ1 /);
});

test('a message longer than a request is shortened in it, not left out', () => {
  const messages = [{ role: 'user', content: 'x'.repeat(200_000) }, { role: 'user', content: 'Then?' }];
  const [chunk] = compactionChunks(messages, 0, 1, 20_000, summaryCharLimit(20_000));
  assert.ok(chunk.text.length < 30_000);
  assert.match(chunk.text, /… \[shortened\]$/);
});

test('the request carries the summary so far and the next part, the summary goes out as a marked message', () => {
  assert.equal(compactionInput('', 'T'), '<conversation_part>\nT\n</conversation_part>');
  assert.match(compactionInput('S', 'T'), /^<summary_so_far>\nS\n<\/summary_so_far>\n\n<conversation_part>/);
  const message = summaryMessage('  The goal is X.  ');
  assert.equal(message.role, 'user');
  assert.ok(message.content.startsWith(COMPACTION_SUMMARY_HEADER));
  assert.match(message.content, /<summary>\nThe goal is X\.\n<\/summary>$/);
  assert.ok(isSummaryMessage(message));
  assert.equal(isSummaryMessage({ role: 'user', content: 'The goal is X.' }), false);
});

test('a summary is kept without a copied wrapper, and only as one', () => {
  assert.equal(cleanSummary('<summary>\n- goal\n</summary>'), '- goal');
  assert.equal(cleanSummary('  '), '');
  assert.equal(cleanSummary(null), '');
  assert.equal(normalizeChatCompaction({ summary: 'x', through: 0, fingerprint: 'f' }), null);
  assert.equal(normalizeChatCompaction({ summary: '', through: 2, fingerprint: 'f' }), null);
  assert.deepEqual(normalizeChatCompaction({ summary: ' x ', through: 2, fingerprint: 'f', at: '2026-12-20T10:00:00.000Z', extra: 1 }), {
    summary: 'x',
    through: 2,
    fingerprint: 'f',
    at: '2026-12-20T10:00:00.000Z',
  });
});
