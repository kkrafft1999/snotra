const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const { createChatEngine } = require('../src/application/chat/chat-engine');
const { createConversationService } = require('../src/application/chat/conversation-service');
const { createStorageService } = require('../src/main/services/storage-service');
const { createChatHistoryStorePort } = require('../src/main/adapters/persistence-store-adapters');
const { createChatHistoryService } = require('../src/main/services/chat-history-service');
const { createChatAttachmentStore } = require('../src/main/services/chat-attachment-store');
const { createChatHistoryAdapter } = require('../src/main/adapters/chat-history-adapter');
const { COMPACTION_SUMMARY_HEADER } = require('../src/application/chat/chat-history-compaction');
const { createMockProviderCatalog } = require('./helpers/provider-ports');
const { removeTempDir } = require('./helpers/temp-dir');

// #1621: a chat that outgrows its budget sends a summary of its beginning in
// place of the messages that no longer fit — written by the chat's model,
// kept with the chat, reused by the next turn.

const WORKSPACE = path.resolve('/work/compaction');
const BUDGET_CHARS = 40_000;

function text(content, usage = { prompt: 10, completion: 2, total: 12 }) {
  return { message: { role: 'assistant', content }, finishReason: 'stop', usage };
}

const isSummaryRequest = (params) => String(params.messages?.[0]?.content || '').startsWith('You keep the memory of a long conversation');
const isTitleRequest = (params) => String(params.messages?.[0]?.content || '').startsWith('You name conversations.');

/**
 * A model that writes `summaries` when asked to condense and answers turns
 * with `answer`; every request is recorded by kind.
 */
function fakeLlm({ summaries = ['- The user is building a bird house.'], local = false } = {}) {
  const turns = [];
  const condense = [];
  let summaryIndex = 0;
  return {
    turns,
    condense,
    async resolveChatTarget() { return { providerId: 'test', model: 'test-model' }; },
    async validateTarget() { return null; },
    async prepareSendBundle(target) {
      return {
        config: { apiKey: 'test' },
        model: target.model,
        providerName: 'Test',
        capabilities: { images: true },
        ...(local ? { traits: { runsLocally: true } } : {}),
      };
    },
    async streamRound(params) {
      if (isTitleRequest(params)) return text('Bird house');
      if (isSummaryRequest(params)) {
        condense.push(params.messages);
        const next = summaries[Math.min(summaryIndex, summaries.length - 1)];
        summaryIndex += 1;
        return typeof next === 'string' ? text(next, { prompt: 5000, completion: 100, total: 5100 }) : next;
      }
      turns.push(params.messages);
      return text('Sure.');
    },
    formatRoundError: (error) => String(error?.message || error),
  };
}

const tools = {
  getTools: () => [],
  buildSystemPrompt: () => '',
  requiresWorkspace: () => true,
  supportsSkillPaths: () => false,
  plan: async (tool, args) => ({ tool, riskClasses: ['read'], targets: [], planKey: JSON.stringify([tool, args]) }),
  buildTraceEntry: (tool, args, extra = {}) => ({ tool, args, ...extra }),
  formatDisplayLine: () => '',
  execute: async () => ({ output: '{}', progressEvents: [] }),
};

async function setup(t, llmOptions) {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'snotra-compaction-'));
  let conversation = null;
  t.after(async () => {
    await conversation?.settled();
    await removeTempDir(tmpDir);
  });
  const storage = createStorageService({
    userDataPath: tmpDir,
    secretStore: { isEncryptionAvailable: () => false },
    fs,
    path,
    providerCatalog: createMockProviderCatalog(() => null),
    maxChatSessions: 10,
    maxFolderHistory: 5,
    defaultProviderId: 'openai',
  });
  const chatHistory = createChatHistoryService({
    chatHistoryStore: createChatHistoryStorePort(storage),
    chatAttachments: createChatAttachmentStore({ userDataPath: tmpDir, fs, path }),
    getActiveWorkspaceRoot: () => WORKSPACE,
  });
  const llm = fakeLlm(llmOptions);
  const engine = createChatEngine({
    llm,
    tools,
    preferences: { async read() { return { historyCharLimit: BUDGET_CHARS }; } },
    workspacePaths: {
      resolveRoot: (root) => (typeof root === 'string' && root ? path.resolve(root) : null),
      resolveSelection: () => null,
      basename: (p) => path.basename(p),
    },
    maxToolRounds: 3,
  });
  conversation = createConversationService({ engine, history: createChatHistoryAdapter(chatHistory) });
  const events = [];
  const turn = (chatId, content) => conversation.runTurn({
    sessionId: 7,
    chatId,
    message: { content },
    workspaceRoot: WORKSPACE,
    onEvent: (event) => events.push(event),
  });
  return { chatHistory, conversation, llm, events, turn };
}

/** A stored chat of `turns` question/answer pairs, 2,000 characters each. */
async function storeLongChat(chatHistory, id, turns = 20) {
  const messages = [];
  for (let i = 0; i < turns; i += 1) {
    messages.push({ role: 'user', content: `Question ${i}: ${'q'.repeat(2000)}` });
    messages.push({ role: 'assistant', content: `Answer ${i}: ${'a'.repeat(2000)}` });
  }
  await chatHistory.saveSession({ id, workspaceRoot: WORKSPACE, messages });
  return messages;
}

const compactionEvents = (events) => events
  .filter((e) => e.type === 'progress' && e.payload?.type === 'history-compaction')
  .map((e) => e.payload);

test('a chat past its budget sends a summary of its beginning and keeps it with the chat', async (t) => {
  const { chatHistory, llm, events, turn } = await setup(t);
  await storeLongChat(chatHistory, 'long');

  const result = await turn('long', 'What next?');
  assert.equal(result.content, 'Sure.');

  // More than one request's worth: condensed in parts, each folded into the
  // summary the one before wrote.
  assert.ok(llm.condense.length > 1, 'a beginning larger than the room is condensed in parts');
  const asked = llm.condense.map((messages) => messages[1].content);
  assert.match(asked[0], /^<conversation_part>\n### User\nQuestion 0: /, 'the oldest messages come first, from nothing');
  for (const later of asked.slice(1)) {
    assert.match(later, /^<summary_so_far>\n- The user is building a bird house\.\n<\/summary_so_far>/);
  }
  for (const request of asked) assert.ok(request.length < BUDGET_CHARS, 'each part fits the room');

  const sent = llm.turns[0].filter((m) => m.role !== 'system');
  assert.ok(sent[0].content.startsWith(COMPACTION_SUMMARY_HEADER), 'the summary goes out first');
  assert.match(sent[0].content, /The user is building a bird house\./);
  assert.equal(sent[1].role, 'user', 'the history after it starts with a question');
  assert.equal(sent.at(-1).content, 'What next?');
  assert.doesNotMatch(JSON.stringify(sent.slice(1)), /Question 0: /, 'what the summary stands for is not sent again');

  const states = compactionEvents(events).map((p) => p.state);
  assert.deepEqual(states, ['start', 'done']);
  const done = compactionEvents(events).at(-1).compaction;

  const stored = await chatHistory.load('long');
  assert.equal(stored.compaction.summary, '- The user is building a bird house.');
  assert.equal(stored.compaction.through, done.through);
  assert.ok(stored.compaction.through >= 2 && stored.compaction.through % 2 === 0, 'it ends before a question');
  assert.equal(stored.messages.length, 42, 'the chat itself keeps every message');

  const loaded = await chatHistory.loadForDisplay('long');
  assert.equal(loaded.compaction.through, done.through, 'the screen gets it with the chat');

  const breakdown = result.contextBreakdown;
  assert.equal(breakdown.budget.compacted, done.through);
  assert.equal(breakdown.budget.dropped, 0, 'nothing stayed behind');
  assert.ok(breakdown.parts.some((part) => part.id === 'history:summary'), 'the summary is a row of its own');
});

test('the next turn reuses the summary instead of writing it again', async (t) => {
  const { chatHistory, llm, turn } = await setup(t);
  await storeLongChat(chatHistory, 'long');
  await turn('long', 'What next?');

  const condensed = llm.condense.length;
  assert.ok(condensed > 0);
  await turn('long', 'And then?');
  assert.equal(llm.condense.length, condensed, 'no further request to condense');
  const sent = llm.turns[1].filter((m) => m.role !== 'system');
  assert.ok(sent[0].content.startsWith(COMPACTION_SUMMARY_HEADER));
  assert.equal(sent.at(-1).content, 'And then?');
});

test('a summary that fails leaves the trim as before and says so', async (t) => {
  const { chatHistory, llm, events, turn } = await setup(t, { summaries: [{ error: 'rate limited', code: 'API' }] });
  await storeLongChat(chatHistory, 'long');
  const result = await turn('long', 'What next?');

  assert.equal(result.content, 'Sure.', 'the turn still runs');
  assert.deepEqual(compactionEvents(events).map((p) => p.state), ['start', 'failed']);
  const sent = llm.turns[0].filter((m) => m.role !== 'system');
  assert.equal(sent.some((m) => String(m.content).startsWith(COMPACTION_SUMMARY_HEADER)), false);
  assert.ok(result.contextBreakdown.budget.dropped > 0, 'the oldest stayed behind');
  assert.equal((await chatHistory.load('long')).compaction, undefined);
});

test('a model on this computer keeps the trim', async (t) => {
  const { chatHistory, llm, events, turn } = await setup(t, { local: true });
  await storeLongChat(chatHistory, 'long');
  await turn('long', 'What next?');
  assert.equal(llm.condense.length, 0);
  assert.deepEqual(compactionEvents(events), []);
});

test('a chat that fits its budget is sent as it is', async (t) => {
  const { chatHistory, llm, turn } = await setup(t);
  await storeLongChat(chatHistory, 'short', 2);
  await turn('short', 'What next?');
  assert.equal(llm.condense.length, 0);
  assert.equal(llm.turns[0].filter((m) => m.role !== 'system').length, 5);
});
