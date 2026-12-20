// Where a chat's condensed beginning ends (#1621): a marker after the last
// message the summary stands for, the summary behind it, and a status line
// that says what the run is doing while the summary is written.

const test = require('node:test');
const assert = require('node:assert/strict');
const { importRenderer, setupRendererDom } = require('./helpers/dom.js');
const { CONTEXT_PART_GROUPS, createContextBreakdown } = require('../src/shared/contracts/context-breakdown');

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

const COMPACTION = {
  summary: '## Goal\n- Build a **bird house**.',
  through: 4,
  fingerprint: 'f.1',
  at: '2026-12-20T10:00:00.000Z',
};

function storedMessages() {
  return [
    { role: 'user', content: 'Q0' },
    { role: 'assistant', content: 'A0', toolTrace: [] },
    { role: 'user', content: 'Q1' },
    { role: 'assistant', content: 'A1', toolTrace: [] },
    { role: 'user', content: 'Q2' },
    { role: 'assistant', content: 'A2', toolTrace: [] },
  ];
}

async function mount(t) {
  const dom = setupRendererDom();
  t.after(dom.cleanup);
  const { initChatStream } = await importRenderer('components', 'ChatStream.js');
  const { appStore } = await importRenderer('state', 'store.js');

  const sends = [];
  const listeners = {};
  const api = {
    onChatDelta: () => () => {},
    onChatProgress: (cb) => { listeners.progress = cb; return () => {}; },
    onChatToolLine: () => () => {},
    getChatHistory: async () => ({ sessions: [], activeChatId: null }),
    setActiveChatId: async () => {},
    upsertChatSession: async () => ({ ok: true }),
    nameChat: async () => ({ title: null }),
    abortChat: () => {},
    chat: (messages, options) => new Promise((resolve) => sends.push({
      options,
      resolve(result) {
        resolve(result);
        listeners.progress?.({ type: 'run-end', chatId: options?.chatId, runId: options?.runId });
      },
    })),
  };
  const chat = initChatStream({
    api,
    appStore,
    onInputChanged() {},
    stopChatVoiceListening() {},
    activeProviderConfigured: () => true,
    activeProviderSupportsImages: () => false,
    syncLiveDot() {},
    syncChatTitle() {},
    refreshLlmState: async () => {},
    onWorkspaceFileWritten() {},
    approvalCards: { mount() {}, beginRun() {}, retainChats() {}, pendingChatIds: () => new Set() },
  });
  appStore.chatRuns.clear();
  appStore.rootPath = '/ws';
  appStore.currentChatId = 'chat-a';
  appStore.currentChatWorkspace = '/ws';
  appStore.chatMessages = storedMessages();
  appStore.llmState = { chatTarget: { providerId: 'openai' }, providers: [], presets: [], historyBudget: { chars: null, prefChars: null, steps: [] } };
  return { chat, appStore, sends, listeners };
}

/** The list as text: one entry per row, the marker as `--`. */
function rows() {
  return [...document.querySelectorAll('#chat-messages > li')].map((li) => {
    if (li.classList.contains('chat-compaction')) return '--';
    return li.textContent.trim().slice(0, 2);
  });
}

test('the marker follows the last message the summary stands for, and unfolds to the summary', async (t) => {
  const { chat } = await mount(t);
  chat.setChatTokenUsage({ prompt: 0, completion: 0, total: 0 }, { compaction: COMPACTION });
  chat.renderChatMessages();

  assert.deepEqual(rows(), ['Q0', 'A0', 'Q1', 'A1', '--', 'Q2', 'A2']);
  const marker = document.querySelector('.chat-compaction');
  const summary = marker.querySelector('summary');
  assert.equal(summary.textContent.trim(), '4 earlier messages condensed');
  const details = marker.querySelector('details');
  assert.equal(details.open, false, 'folded until asked for');
  // DOMPurify does not sanitise under happy-dom; the Markdown itself is the
  // answer renderer's, checked in the app. Here: the summary is in it.
  assert.match(marker.querySelector('.chat-compaction__text').textContent, /bird house/);
  assert.match(marker.querySelector('.chat-compaction__note').textContent, /no longer gets the messages above word for word/);
});

test('the greeting is the screen\'s and is not counted', async (t) => {
  const { chat, appStore } = await mount(t);
  appStore.chatMessages = [{ role: 'assistant', greeting: true, content: 'Hi there' }, ...storedMessages()];
  chat.setChatTokenUsage(null, { compaction: COMPACTION });
  chat.renderChatMessages();
  assert.deepEqual(rows(), ['Hi', 'Q0', 'A0', 'Q1', 'A1', '--', 'Q2', 'A2']);
});

test('a chat without a summary, or another chat, shows no marker', async (t) => {
  const { chat } = await mount(t);
  chat.setChatTokenUsage(null, { compaction: COMPACTION });
  chat.resetChatTokenUsage();
  chat.renderChatMessages();
  assert.equal(document.querySelector('.chat-compaction'), null);
  chat.setChatTokenUsage(null, { compaction: { summary: 'x', through: 0, fingerprint: 'f' } });
  chat.renderChatMessages();
  assert.equal(document.querySelector('.chat-compaction'), null, 'a summary of nothing is none');
});

test('a summary the last request did without — the budget was raised — shows no marker', async (t) => {
  const { chat } = await mount(t);
  const budget = (compacted) => createContextBreakdown({
    promptTokens: 9000,
    parts: [{ id: 'history:messages', group: CONTEXT_PART_GROUPS.HISTORY, label: 'Messages', chars: 300 }],
    budget: { chars: 800_000, usedChars: 300_000, dropped: 0, shortened: 0, compacted },
  });
  chat.setChatTokenUsage({ prompt: 9000, completion: 1, total: 9001 }, { breakdown: budget(0), compaction: COMPACTION });
  chat.renderChatMessages();
  assert.equal(document.querySelector('.chat-compaction'), null);
  chat.setChatTokenUsage({ prompt: 9000, completion: 1, total: 9001 }, { breakdown: budget(4), compaction: COMPACTION });
  chat.renderChatMessages();
  assert.ok(document.querySelector('.chat-compaction'));
});

test('while the summary is written the status line says so; once it is there, the marker shows', async (t) => {
  const { chat, sends, listeners } = await mount(t);
  chat.renderChatMessages();
  document.getElementById('chat-input').value = 'Q3';
  const pending = chat.sendChatMessage();
  await flush();
  const { options } = sends.at(-1);
  const event = (fields) => listeners.progress({ chatId: options.chatId, runId: options.runId, ...fields });

  event({ type: 'history-compaction', state: 'start', count: 4 });
  const phase = () => document.querySelector('.chat-msg.assistant:last-of-type .chat-phase')?.textContent || '';
  assert.match(phase(), /^Condensing earlier messages/);

  event({ type: 'history-compaction', state: 'done', compaction: COMPACTION });
  assert.ok(document.querySelector('.chat-compaction'), 'the marker is drawn at once');
  assert.match(phase(), /^Model is thinking/, 'the status line goes back to thinking');
  assert.equal(document.getElementById('chat-token-usage-value').textContent, '4 earlier messages condensed', 'said once where the figure stands');

  sends.pop().resolve({ content: 'A3' });
  await pending;
  await flush();
  assert.deepEqual(rows().slice(0, 8), ['Q0', 'A0', 'Q1', 'A1', '--', 'Q2', 'A2', 'Q3'], 'the marker stays where it was after the turn');
});
