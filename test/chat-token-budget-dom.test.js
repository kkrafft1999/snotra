// Der Zaehler unter dem Eingabefeld zaehlt gegen das Budget des Verlaufs
// (#1555).
//
// Geprueft wird die Verdrahtung in der Leiste: dass beide Zahlen aus demselben
// Mass kommen, dass die Stufen ab 75 % und 90 % am Knopf haengen — und dass
// die Farbe nie allein steht, sondern der Text mitwaechst. Ohne Budget bleibt
// alles, wie es vor #1555 war.

const test = require('node:test');
const assert = require('node:assert/strict');
const { importRenderer, setupRendererDom } = require('./helpers/dom.js');
const {
  CONTEXT_PART_GROUPS,
  createContextBreakdown,
} = require('../src/shared/contracts/context-breakdown');

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function breakdownWith(budget) {
  return createContextBreakdown({
    promptTokens: 9000,
    parts: [{
      id: 'history:messages',
      group: CONTEXT_PART_GROUPS.HISTORY,
      label: 'Nachrichten',
      chars: 300,
    }],
    ...(budget ? { budget } : {}),
  });
}

async function mount(t) {
  const dom = setupRendererDom();
  t.after(dom.cleanup);
  const { initChatStream } = await importRenderer('components', 'ChatStream.js');
  const { appStore } = await importRenderer('state', 'store.js');

  const sends = [];
  const listeners = {};
  const refreshed = [];
  const budgets = [];
  const api = {
    onChatDelta: () => () => {},
    onChatProgress: (cb) => { listeners.progress = cb; return () => {}; },
    onChatToolLine: () => () => {},
    getChatHistory: async () => ({ sessions: [], activeChatId: null }),
    setActiveChatId: async () => {},
    upsertChatSession: async () => ({ ok: true }),
    nameChat: async () => ({ title: null }),
    abortChat: () => {},
    setHistoryBudget: async (chars) => {
      budgets.push(chars);
      return { ok: chars !== 2_000_000 };
    },
    chat: (messages, options) => new Promise((resolve) => sends.push({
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
    // Main's state after a step: the chat's own budget is the one just set.
    refreshLlmState: async () => {
      refreshed.push(true);
      const chars = budgets.at(-1);
      if (chars && chars !== 2_000_000) appStore.llmState.historyBudget = { ...appStore.llmState.historyBudget, chars };
    },
    onWorkspaceFileWritten() {},
    approvalCards: { mount() {}, beginRun() {}, retainChats() {}, pendingChatIds: () => new Set() },
  });

  appStore.chatRuns.clear();
  appStore.rootPath = '/ws';
  appStore.currentChatId = 'chat-a';
  appStore.currentChatWorkspace = '/ws';
  appStore.chatMessages = [];
  appStore.chatContextBreakdown = null;
  appStore.chatTokenUsage = { prompt: 0, completion: 0, total: 0 };
  appStore.llmState = {
    chatTarget: { providerId: 'openai-compatible' },
    providers: [],
    presets: [],
    historyBudget: { chars: null, prefChars: null, steps: [40_000, 200_000, 500_000, 2_000_000] },
  };
  chat.renderChatMessages();

  const input = document.getElementById('chat-input');
  const counter = document.getElementById('chat-token-usage');
  const value = document.getElementById('chat-token-usage-value');

  /** Sends a turn and lets it come back with this breakdown. */
  async function answerWith(budget) {
    input.value = 'Frage';
    const pending = chat.sendChatMessage();
    await flush();
    sends.pop().resolve({
      content: 'Antwort',
      contextUsage: { prompt: 9000, completion: 100, total: 9100 },
      contextBreakdown: breakdownWith(budget),
    });
    await pending;
    await flush();
  }

  return { chat, appStore, counter, value, answerWith, budgets, refreshed };
}

test('der Zaehler nennt Verbrauch und Budget, beide im selben Mass (#1555)', async (t) => {
  const { counter, value, answerWith } = await mount(t);

  await answerWith({ chars: 200_000, usedChars: 100_000, dropped: 0, shortened: 0 });

  // 100.000 Zeichen = 25 K Tokens, 200.000 = 50 K.
  assert.match(value.textContent, /25\s*K/);
  assert.match(value.textContent, /50\s*K/);
  assert.equal(value.querySelector('.chat-token-usage__note'), null, 'unter 75 % keine Worte');
  assert.equal(counter.classList.contains('chat-token-usage--warn'), false);
  assert.equal(counter.classList.contains('chat-token-usage--critical'), false);
  // Die echte Zahl des Anbieters bleibt im Titel.
  assert.match(counter.title, /9[.,]000/);
});

test('ab 75 % warnt der Zaehler, ab 90 % wird er kritisch — immer mit Worten (#1555)', async (t) => {
  const { counter, value, answerWith } = await mount(t);

  await answerWith({ chars: 200_000, usedChars: 160_000, dropped: 0, shortened: 0 });
  assert.equal(counter.classList.contains('chat-token-usage--warn'), true);
  assert.equal(counter.classList.contains('chat-token-usage--critical'), false);
  const warnNote = value.querySelector('.chat-token-usage__note')?.textContent || '';
  assert.ok(warnNote.trim().length > 1, 'die Farbe steht nicht allein');
  // Der Name des Knopfes traegt beides, auch wo die Leiste die Worte verbirgt.
  assert.ok(counter.getAttribute('aria-label').includes(warnNote.replace(/^\s*·\s*/, '')));

  await answerWith({ chars: 200_000, usedChars: 190_000, dropped: 0, shortened: 0 });
  assert.equal(counter.classList.contains('chat-token-usage--critical'), true);
  assert.equal(counter.classList.contains('chat-token-usage--warn'), false);
  const critNote = value.querySelector('.chat-token-usage__note')?.textContent || '';
  assert.notEqual(critNote, warnNote, 'die beiden Stufen sagen Verschiedenes');
});

test('eine Runde ohne Budget zaehlt wie vor #1555', async (t) => {
  const { counter, value, answerWith } = await mount(t);

  await answerWith(null);

  assert.doesNotMatch(value.textContent, /\//, 'keine Bezugsgroesse ohne Budget');
  assert.equal(counter.classList.contains('chat-token-usage--warn'), false);
  assert.equal(counter.classList.contains('chat-token-usage--critical'), false);
  assert.equal(counter.getAttribute('aria-label'), null, 'ohne Budget kein eigener Name');
});

test('was weggelassen wurde, sagt der Zaehler einmal (#1555)', async (t) => {
  const { value, answerWith } = await mount(t);

  await answerWith({ chars: 200_000, usedChars: 190_000, dropped: 3, shortened: 1 });

  const note = value.textContent;
  assert.ok(/3/.test(note), 'die Zahl der weggelassenen Nachrichten');
  assert.doesNotMatch(note, /\//, 'waehrend des Hinweises steht dort keine Bilanz');
});

test('nur gekuerzte Tool-Ergebnisse werden ebenfalls gesagt (#1555)', async (t) => {
  const { value, answerWith } = await mount(t);

  await answerWith({ chars: 200_000, usedChars: 150_000, dropped: 0, shortened: 2 });

  assert.ok(/2/.test(value.textContent));
});

// A step chosen in the panel shows at the counter at once (#1565), not with the
// next request: otherwise the choice looks as if it had not been taken.

async function chooseStep(counter, chars) {
  const panel = document.getElementById('chat-token-breakdown');
  if (panel.classList.contains('hidden')) counter.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  const label = `${chars / 4000} K`;
  const step = [...panel.querySelectorAll('.token-breakdown__budget-step')]
    .find((button) => button.textContent.replace(/\s/g, ' ').trim() === label);
  assert.ok(step, `a step for ${label}`);
  step.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  for (let i = 0; i < 5; i += 1) await flush();
  return panel;
}

test('a larger step shows at the counter at once, against what went out last (#1565)', async (t) => {
  const { counter, value, answerWith } = await mount(t);
  await answerWith({ chars: 200_000, usedChars: 160_000, dropped: 0, shortened: 0 });
  assert.equal(counter.classList.contains('chat-token-usage--warn'), true);

  const panel = await chooseStep(counter, 500_000);

  // 160.000 Zeichen = 40 K, 500.000 = 125 K.
  assert.match(value.textContent, /40\s*K\s*\/\s*125\s*K/);
  assert.equal(counter.classList.contains('chat-token-usage--warn'), false, 'room again, the warning goes');
  assert.equal(value.querySelector('.chat-token-usage__note'), null);
  // The panel's meter says the same as the counter.
  assert.equal(panel.querySelector('.token-breakdown__budget-fill').style.width, '32%');
  assert.match(panel.querySelector('.token-breakdown__budget-legend').textContent, /125\s*K/);
});

test('a smaller step shows full at once: the next request leaves the oldest behind (#1565)', async (t) => {
  const { counter, value, answerWith } = await mount(t);
  await answerWith({ chars: 200_000, usedChars: 100_000, dropped: 0, shortened: 0 });
  assert.equal(counter.classList.contains('chat-token-usage--critical'), false);

  await chooseStep(counter, 40_000);

  assert.match(value.textContent, /10\s*K\s*\/\s*10\s*K/);
  assert.equal(counter.classList.contains('chat-token-usage--critical'), true);
  assert.ok(value.querySelector('.chat-token-usage__note'), 'the colour does not stand alone');
});

test('a step main refused leaves the counter as it was (#1565)', async (t) => {
  const { value, counter, answerWith } = await mount(t);
  await answerWith({ chars: 200_000, usedChars: 100_000, dropped: 0, shortened: 0 });
  const before = value.textContent;

  await chooseStep(counter, 2_000_000);

  assert.equal(value.textContent, before);
});

test('a chat switch that brings another budget redraws the counter (#1565)', async (t) => {
  const { chat, appStore, value, answerWith } = await mount(t);
  await answerWith({ chars: 200_000, usedChars: 100_000, dropped: 0, shortened: 0 });
  assert.match(value.textContent, /25\s*K\s*\/\s*50\s*K/);

  appStore.llmState.historyBudget = { ...appStore.llmState.historyBudget, chars: 500_000 };
  chat.syncTokenUsage();

  assert.match(value.textContent, /25\s*K\s*\/\s*125\s*K/);
});
