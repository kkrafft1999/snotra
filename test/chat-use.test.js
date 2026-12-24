'use strict';

// What a chat used, and what the last chats of a workspace had no use for
// (#1686): the bounds of the entry and the rule behind the offer.

const test = require('node:test');
const assert = require('node:assert/strict');
const { CHAT_USE_LIMITS, UNUSED_AFTER_CHATS, chatUseElsewhere, mergeChatUse, normalizeChatUse, parseChatUseKey, unusedInChats } = require('../src/shared/contracts/chat-use');

const HOST = 'host:gitlab.example.com:443';
const SKILL = 'skill:release-notes';
const counted = (use = {}) => ({ use: { counted: true, idle: [HOST, SKILL], ...use } });
const chats = (count, make = () => counted()) => Array.from({ length: count }, (_, i) => make(i));

test('an entry holds known kinds alone, each once, and a thing used is not idle', () => {
  assert.deepEqual(
    normalizeChatUse({ used: [SKILL, SKILL, 'secret:x', 'tool:', 7], idle: [SKILL, HOST], unseen: ['host', 'nonsense'], counted: true, args: { a: 1 } }),
    { used: [SKILL], idle: [HOST], unseen: ['host'], counted: true },
  );
  assert.deepEqual(normalizeChatUse({}), {}, 'a chat that is counted from now on, with nothing yet');
  for (const none of [undefined, null, 'x', []]) assert.equal(normalizeChatUse(none), null);
  assert.deepEqual(parseChatUseKey(HOST), { kind: 'host', name: 'gitlab.example.com:443' });
  assert.equal(parseChatUseKey('constructor:x'), null);
});

test('an entry is bounded, and a name too long is dropped rather than cut', () => {
  const many = Array.from({ length: 500 }, (_, i) => `tool:t${i}`);
  const use = normalizeChatUse({ used: many, idle: many.map((key) => `${key}-idle`), kept: many });
  assert.equal(use.used.length, CHAT_USE_LIMITS.USED);
  assert.equal(use.idle.length, CHAT_USE_LIMITS.IDLE);
  assert.equal(use.kept.length, CHAT_USE_LIMITS.KEPT);
  assert.deepEqual(normalizeChatUse({ used: [`folder:/${'x'.repeat(CHAT_USE_LIMITS.KEY_CHARS)}`] }), {});
});

test('used once is used for good, whatever later runs did not use', () => {
  const first = mergeChatUse({}, { counted: true, used: [SKILL], idle: [HOST] });
  assert.deepEqual(mergeChatUse(first, { counted: true, idle: [SKILL, HOST], unseen: ['host'] }), { used: [SKILL], idle: [HOST], unseen: ['host'], counted: true });
  assert.deepEqual(mergeChatUse(first, { used: [HOST] }), { used: [SKILL, HOST], counted: true });
});

test('unused is what every one of the last 20 counted chats had at hand and none used', () => {
  assert.equal(UNUSED_AFTER_CHATS, 20);
  assert.deepEqual(unusedInChats(chats(19)), { counted: 19, needed: 20, unused: [] }, 'too few: nothing at all');
  assert.deepEqual(unusedInChats(chats(20)).unused, [HOST, SKILL]);
  assert.deepEqual(unusedInChats(chats(20, (i) => counted(i === 19 ? { used: [SKILL] } : {}))).unused, [HOST], 'used in the 20th');
  assert.deepEqual(unusedInChats(chats(30, (i) => counted(i === 20 ? { used: [SKILL] } : {}))).unused, [HOST, SKILL], 'used in the 21st is long ago');
});

test('something new is not offered before it had 20 chats of its own', () => {
  const NEW = 'server:tickets';
  const after = (n) => unusedInChats(chats(40, (i) => counted(i < n ? { idle: [HOST, SKILL, NEW] } : {}))).unused;
  assert.equal(after(19).includes(NEW), false);
  assert.equal(after(20).includes(NEW), true);
});

test('a chat from before counts neither way; one that goes on counts only for what it uses', () => {
  const old = { updatedAt: 1 };
  assert.deepEqual(unusedInChats([...chats(10), old, old, ...chats(9)]), { counted: 19, needed: 20, unused: [] });
  const late = { use: { late: true, counted: true, used: [SKILL], idle: [HOST] } };
  const answer = unusedInChats([...chats(10), late, ...chats(10)]);
  assert.equal(answer.counted, 20);
  assert.deepEqual(answer.unused, [HOST]);
  assert.equal(unusedInChats([...chats(19), { use: {} }]).counted, 19, 'a chat the model never answered');
});

test('a chat that could not see everything says nothing about that kind', () => {
  assert.deepEqual(unusedInChats(chats(20, (i) => counted(i === 5 ? { unseen: ['host', 'folder'] } : {}))).unused, [SKILL]);
  const full = Array.from({ length: CHAT_USE_LIMITS.USED }, (_, i) => `tool:t${i}`);
  assert.equal(unusedInChats(chats(20, (i) => counted(i === 0 ? { used: full } : {}))).counted, 19, 'its list is full: it no longer knows');
});

test('what the user decided about stays out of the offer until 20 newer chats went by', () => {
  const at = (n) => unusedInChats(chats(45, (i) => counted(i === n ? { kept: [SKILL] } : {}))).unused;
  assert.deepEqual(at(0), [HOST]);
  assert.deepEqual(at(19), [HOST]);
  assert.deepEqual(at(20), [HOST, SKILL]);
});

test('a chat taken into another workspace takes along what it used, not what it did not', () => {
  assert.deepEqual(chatUseElsewhere({ counted: true, used: [SKILL], idle: [HOST], kept: [HOST], unseen: ['host'] }), { counted: true, used: [SKILL], late: true });
  assert.equal(chatUseElsewhere(undefined), undefined);
});
