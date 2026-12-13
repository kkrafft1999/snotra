// What happens around a turn in the chat stream — findings of the B11 review.
//
//   * The list follows new output only while the user is at its end (#587).
//   * A chat or folder switch empties the whole composer, images included (#588).
//   * Images still being prepared hold their slot, and Send waits for them (#589).
//   * A finished tool step drops the workspace image cache (#590).
//   * Error bubbles carry their prefix from the catalogue (#591).
//   * A turn's outcome is announced once; a redraw announces nothing (#592).
//   * A run never draws into another chat's list (#593).
//   * Smaller ones from the bundle (#595): sizes by locale, the folder name.
//   * A running turn is saved after every finished step; one cut off comes
//     back marked as interrupted (#979).
//   * A streaming answer renders only its open block on each frame, and a
//     finished answer is rendered once and copied on the next redraw (#998).
//   * A settled turn says how long it took (#1254).
//   * Every message offers Copy, which puts its source on the clipboard (#1255).

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { RENDERER_DIR, importRenderer, setupRendererDom } = require('./helpers/dom.js');
const { fakeChatHistoryApi } = require('./helpers/chat-history-api.js');

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
// happy-dom runs animation frames on a timer of its own.
const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));

async function until(check, what) {
  for (let i = 0; i < 200; i += 1) {
    if (check()) return;
    await flush();
  }
  assert.fail(`timed out waiting for ${what}`);
}

function deferred() {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
}

async function mount({
  history = { sessions: [], activeChatId: null },
  activateChatSession,
  readWorkspaceImage,
  imageLimit = null,
  upsertChatSession = null,
  writeClipboardText = null,
} = {}) {
  const dom = setupRendererDom();
  // The image intake reads files as data URLs; the helper does not hand it out.
  globalThis.FileReader = dom.window.FileReader;
  // A real `marked`, so that `![x](y)` becomes an <img>; DOMPurify passes
  // through — sanitizing is checked in real Chromium (e2e/smoke.test.mjs).
  require(path.join(RENDERER_DIR, 'vendor', 'marked.umd.js'));
  globalThis.DOMPurify = { addHook() {}, sanitize: (html) => html };
  const { clearWorkspaceImageCache } = await importRenderer('chat', 'workspaceImages.js');
  clearWorkspaceImageCache();
  const { initChatStream } = await importRenderer('components', 'ChatStream.js');
  const { appStore } = await importRenderer('state', 'store.js');
  const { setLocale } = await importRenderer('i18n.js');
  setLocale('en', { force: true });

  const listeners = {};
  const sends = [];
  const imageReads = [];
  // What each save sent, as IPC would carry it: copied at the call.
  const saves = [];
  const api = {
    onChatDelta: (cb) => { listeners.delta = cb; return () => {}; },
    onChatProgress: (cb) => { listeners.progress = cb; return () => {}; },
    onChatToolLine: (cb) => { listeners.toolLine = cb; return () => {}; },
    ...fakeChatHistoryApi(() => history?.sessions, { activeChatId: () => history?.activeChatId ?? null }),
    setActiveChatId: async () => {},
    upsertChatSession: async (row) => {
      saves.push(JSON.parse(JSON.stringify(row)));
      return upsertChatSession ? upsertChatSession(row) : { ok: true };
    },
    nameChat: async () => ({ title: null }),
    abortChat: () => {},
    ...(writeClipboardText ? { writeClipboardText } : {}),
    readWorkspaceImage: async (src) => {
      imageReads.push(src);
      return readWorkspaceImage
        ? readWorkspaceImage(src, imageReads.length)
        : { ok: true, mime: 'image/png', base64: 'AAAA' };
    },
    chat: (message, options) =>
      new Promise((resolve) => {
        const send = { message, options, settled: false };
        // The reply and main's end marker, apart or together: the reply can
        // overtake the events, the marker comes behind the last one (#721).
        send.reply = (result) => { send.settled = true; resolve(result); };
        send.end = () => listeners.progress?.({ type: 'run-end', chatId: options?.chatId, runId: options?.runId });
        send.resolve = (result) => { send.reply(result); send.end(); };
        sends.push(send);
      }),
  };

  const chat = initChatStream({
    api,
    appStore,
    onInputChanged() {},
    stopChatVoiceListening() {},
    activeProviderConfigured: () => true,
    activeProviderSupportsImages: () => imageLimit === null,
    activeImageLimit: () => imageLimit,
    syncLiveDot() {},
    syncChatTitle() {},
    onWorkspaceFileWritten() {},
    approvalCards: { mount() {}, beginRun() {}, retainChats() {}, pendingChatIds: () => new Set() },
    ...(activateChatSession ? { activateChatSession } : {}),
  });

  appStore.chatRuns.clear();
  appStore.rootPath = '/ws';
  appStore.currentChatId = 'chat-a';
  appStore.currentChatWorkspace = '/ws';
  appStore.currentChatTitle = '';
  appStore.chatMessages = [];
  chat.renderChatMessages();

  const list = document.getElementById('chat-messages');
  const input = document.getElementById('chat-input');

  function ask(text) {
    input.value = text;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('btn-chat-send').click();
  }

  function emit(channel, send, payload) {
    listeners[channel]({ ...payload, chatId: send.options.chatId, runId: send.options.runId });
  }

  function paste(name = 'shot.png') {
    const file = new File([new Uint8Array([1, 2, 3, 4])], name, { type: 'image/png' });
    const event = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', {
      value: { items: [{ kind: 'file', getAsFile: () => file }] },
    });
    input.dispatchEvent(event);
  }

  const chips = () => document.querySelectorAll('#chat-attachments .chat-attachment-chip').length;

  /** Fakes the list's geometry: happy-dom has no layout. */
  function layout({ scrollHeight, clientHeight = 200 }) {
    Object.defineProperty(list, 'scrollHeight', { configurable: true, get: () => scrollHeight });
    Object.defineProperty(list, 'clientHeight', { configurable: true, get: () => clientHeight });
  }

  function scrollTo(top) {
    list.scrollTop = top;
    list.dispatchEvent(new Event('scroll'));
  }

  async function cleanup() {
    for (const send of sends) if (!send.settled) send.resolve({ cancelled: true, content: '', toolTrace: [] });
    await flush();
    await flush();
    delete globalThis.createImageBitmap;
    delete globalThis.FileReader;
    dom.cleanup();
  }

  return { cleanup, chat, appStore, sends, saves, imageReads, list, input, ask, emit, paste, chips, layout, scrollTo, setLocale };
}

// --- #587 ---------------------------------------------------------------------

test('a user who scrolled up during a run stays where they are (#587)', async (t) => {
  const env = await mount();
  t.after(env.cleanup);
  const { list, sends, ask, emit, layout, scrollTo } = env;

  ask('Explain the build.');
  await flush();
  layout({ scrollHeight: 1000 });
  scrollTo(100);

  emit('delta', sends[0], { text: 'The build starts with' });
  await nextFrame();
  await nextFrame();
  assert.match(list.textContent, /The build starts with/, 'the delta was drawn');
  assert.equal(list.scrollTop, 100, 'a streamed frame must not pull the view down');

  emit('toolLine', sends[0], { phase: 'start', line: 'Reading package.json', tool: 'read_file', callIndex: 0 });
  assert.equal(list.scrollTop, 100, 'a tool line must not pull the view down');

  sends[0].resolve({ content: 'The build starts with forge.', toolTrace: [] });
  await flush();
  assert.equal(list.scrollTop, 100, 'the settle must not pull the view down');
});

test('at the end of the list, new output is followed (#587)', async (t) => {
  const env = await mount();
  t.after(env.cleanup);
  const { list, sends, ask, emit, layout, scrollTo } = env;

  ask('Explain the build.');
  await flush();
  layout({ scrollHeight: 1000 });
  scrollTo(790); // 10 px above the end

  layout({ scrollHeight: 1400 });
  emit('delta', sends[0], { text: 'More text' });
  await nextFrame();
  await nextFrame();
  assert.equal(list.scrollTop, 1400);

  // Scrolled up, a send of the user's own still lands at the end.
  sends[0].resolve({ content: 'Done.', toolTrace: [] });
  await flush();
  scrollTo(0);
  ask('And the tests?');
  assert.equal(list.scrollTop, 1400);
});

// --- #588 / #589 ----------------------------------------------------------------

test('a new chat and a folder switch take the pending images along with the text (#588)', async (t) => {
  const env = await mount();
  t.after(env.cleanup);
  const { chat, sends, input, ask, paste, chips } = env;

  paste();
  await until(() => chips() === 1, 'the chip');
  input.value = 'draft';
  await chat.startNewChat();
  assert.equal(chips(), 0, 'new chat: the chip is gone');
  assert.equal(input.value, '');

  paste();
  await until(() => chips() === 1, 'the chip');
  await chat.loadChatForWorkspace('/other');
  assert.equal(chips(), 0, 'folder switch: the chip is gone');

  ask('Hello');
  await flush();
  assert.equal(sends.length, 1);
  assert.equal(sends[0].message.attachments, undefined, 'nothing from the earlier draft travels along');
});

test('an image still being prepared at a switch does not land in the next chat (#588)', async (t) => {
  const env = await mount();
  t.after(env.cleanup);
  const { chat, paste, chips } = env;

  const bitmap = deferred();
  globalThis.createImageBitmap = () => bitmap.promise;
  paste();
  await flush();
  await chat.startNewChat();
  bitmap.resolve(null);
  await flush();
  await flush();
  await flush();
  assert.equal(chips(), 0);
});

test('images being prepared hold their slot: a fifth paste is refused (#589)', async (t) => {
  const env = await mount();
  t.after(env.cleanup);
  const { paste, chips } = env;

  const bitmaps = [];
  globalThis.createImageBitmap = () => {
    const d = deferred();
    bitmaps.push(d);
    return d.promise;
  };
  for (let i = 0; i < 5; i += 1) paste(`shot-${i}.png`);
  await flush();
  assert.equal(bitmaps.length, 4, 'the fifth image was not even started');
  assert.match(document.getElementById('chat-token-usage-value').textContent, /4|image/i, 'the user is told');
  for (const d of bitmaps) d.resolve(null);
  await until(() => chips() === 4, 'four chips');
  await flush();
  assert.equal(chips(), 4);
});

test('Enter right after a paste waits for the image instead of sending without it (#589)', async (t) => {
  const env = await mount();
  t.after(env.cleanup);
  const { sends, input, ask, paste } = env;

  const bitmap = deferred();
  globalThis.createImageBitmap = () => bitmap.promise;
  paste();
  await flush();
  ask('What is wrong here?');
  await flush();
  assert.equal(sends.length, 0, 'held while the image is prepared');
  assert.equal(input.value, 'What is wrong here?', 'the question stays in the input meanwhile');

  bitmap.resolve(null);
  await until(() => sends.length === 1, 'the send');
  const question = sends[0].message;
  assert.equal(question.content, 'What is wrong here?');
  assert.equal(question.attachments?.length, 1, 'the image went along');
});

// --- #590 -----------------------------------------------------------------------

test('a finished tool step makes the next answer read its image again (#590)', async (t) => {
  const env = await mount();
  t.after(env.cleanup);
  const { chat, sends, imageReads, ask, emit } = env;

  ask('Plot it.');
  await flush();
  sends[0].resolve({ content: '![plot](plot.png)', toolTrace: [] });
  await until(() => imageReads.length === 1, 'the first read');

  chat.renderChatMessages();
  await flush();
  assert.equal(imageReads.length, 1, 'a redraw is served from the cache');

  ask('Make the bars red.');
  await flush();
  emit('toolLine', sends[1], { phase: 'start', line: 'Running Python', tool: 'run_python', callIndex: 0 });
  emit('toolLine', sends[1], { phase: 'done', line: 'Ran Python', tool: 'run_python', callIndex: 0 });
  sends[1].resolve({ content: '![plot](plot.png)', toolTrace: [{ line: 'Ran Python', tool: 'run_python' }] });
  await until(() => imageReads.length >= 2, 'a fresh read');
});

test('a failed image read is asked again next time (#590)', async (t) => {
  const env = await mount({
    readWorkspaceImage: (_src, n) => (n === 1
      ? { ok: false, reason: 'NOT_FOUND' }
      : { ok: true, mime: 'image/png', base64: 'AAAA' }),
  });
  t.after(env.cleanup);
  const { chat, sends, imageReads, list, ask } = env;

  ask('Show the plot.');
  await flush();
  sends[0].resolve({ content: '![plot](missing.png)', toolTrace: [] });
  await until(() => imageReads.length === 1, 'the first read');
  await flush();
  assert.ok(list.querySelector('.chat-md-image--placeholder'));

  chat.renderChatMessages();
  await until(() => imageReads.length === 2, 'a second read');
  await until(() => list.querySelector('img.chat-md-image-img'), 'the image');
});

// --- #591 / #592 ----------------------------------------------------------------

test('the error prefix follows the interface language (#591)', async (t) => {
  const env = await mount();
  t.after(env.cleanup);
  const { list, sends, ask, setLocale } = env;

  ask('Hi');
  await flush();
  sends[0].resolve({ error: 'The provider is not reachable.' });
  await flush();
  const prefix = () => list.querySelector('.chat-msg.error .chat-msg-error-prefix')?.textContent;
  assert.equal(prefix(), 'Error:');
  setLocale('de', { force: true });
  assert.equal(prefix(), 'Fehler:');
});

test('a redraw announces nothing; a settled turn is announced once (#592)', async (t) => {
  const env = await mount();
  t.after(env.cleanup);
  const { chat, list, sends, ask, emit } = env;
  const announcer = document.getElementById('chat-announcer');

  const log = document.getElementById('chat-log');
  assert.equal(log.getAttribute('role'), 'log');
  assert.equal(log.getAttribute('aria-live'), 'off', 'the redrawn list is no live region');
  assert.equal(list.parentElement, log, 'the log wraps the list (#1103)');
  assert.equal(list.tagName, 'OL');
  assert.equal(list.hasAttribute('role'), false, 'the list keeps its own role');
  assert.equal(announcer.getAttribute('aria-live'), 'polite');

  ask('Summarise.');
  await flush();
  emit('delta', sends[0], { text: 'Half' });
  await nextFrame();
  chat.renderChatMessages();
  assert.equal(announcer.textContent, '', 'nothing while the answer streams or the list is redrawn');

  sends[0].resolve({ content: 'All **done**.', toolTrace: [] });
  await flush();
  assert.equal(announcer.textContent, 'All done.');

  ask('Again.');
  await flush();
  sends[1].resolve({ error: 'Out of tokens.' });
  await flush();
  assert.equal(announcer.textContent, 'Error: Out of tokens.');
});

// --- #593 -----------------------------------------------------------------------

test('a background run never draws into the chat on screen (#593)', async (t) => {
  const env = await mount();
  t.after(env.cleanup);
  const { chat, list, sends, ask, emit } = env;

  ask('Question in A');
  await flush();
  await chat.startNewChat();
  ask('Question in B');
  await flush();
  assert.equal(sends.length, 2);
  const [runA, runB] = sends;

  emit('delta', runB, { text: 'Answer of B' });
  emit('delta', runA, { text: 'Answer of A' });
  emit('toolLine', runA, { phase: 'start', line: 'Step of A', tool: 'read_file', callIndex: 0 });
  await nextFrame();
  await nextFrame();

  const bubble = list.querySelector('.chat-msg.assistant:last-of-type');
  assert.match(bubble.textContent, /Answer of B/);
  assert.doesNotMatch(list.textContent, /Answer of A|Step of A/);
});

test('a running chat opened again is drawn before the round trips (#593)', async (t) => {
  const history = { sessions: [], activeChatId: null };
  const activation = deferred();
  let holdActivation = false;
  const env = await mount({
    history,
    activateChatSession: async () => {
      if (holdActivation) await activation.promise;
    },
  });
  t.after(env.cleanup);
  const { chat, list, sends, ask, emit, appStore } = env;

  ask('Question in A');
  await flush();
  await chat.startNewChat();
  ask('Question in B');
  await flush();
  const [runA] = sends;

  // Back to A through its folder; its run is still in memory.
  history.sessions = [{ id: 'chat-a', messages: [{ role: 'user', content: 'Question in A' }] }];
  history.activeChatId = 'chat-a';
  holdActivation = true;
  const switching = chat.loadChatForWorkspace('/ws');
  await until(() => appStore.currentChatId === 'chat-a', 'A on screen');

  // The activation round trip has not answered yet.
  assert.match(list.textContent, /Question in A/, 'the list shows A already');
  assert.doesNotMatch(list.textContent, /Question in B/);
  emit('delta', runA, { text: 'Answer of A' });
  await nextFrame();
  await nextFrame();
  assert.match(list.querySelector('.chat-msg.assistant:last-of-type').textContent, /Answer of A/);

  activation.resolve();
  await switching;
});

// --- #595 -----------------------------------------------------------------------

test('the size of a pasted image follows the interface language (#595)', async (t) => {
  const env = await mount();
  t.after(env.cleanup);
  const { input, chips, setLocale } = env;
  setLocale('de', { force: true });

  const file = new File([new Uint8Array(Math.round(2.3 * 1024 * 1024))], 'big.png', { type: 'image/png' });
  const event = new Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', { value: { items: [{ kind: 'file', getAsFile: () => file }] } });
  input.dispatchEvent(event);
  await until(() => chips() === 1, 'the chip');
  assert.equal(document.querySelector('.chat-attachment-size').textContent, '2,3 MB');
});

test('a folder name with Markdown in it is greeted as it is written (#595)', async (t) => {
  const env = await mount();
  t.after(env.cleanup);
  const { chat, appStore, list } = env;

  appStore.rootPath = '/projects/a*b*c [x](mailto:a@example.com)';
  await chat.startNewChat();
  const greeting = list.querySelector('.chat-msg.assistant .chat-md');
  assert.equal(greeting.querySelector('em, a'), null);
  assert.match(greeting.textContent, /a\*b\*c \[x\]\(mailto:a@example\.com\)/);
});

// --- #995 ---------------------------------------------------------------------

test('an image refused for the provider names Snotra and the provider, not the model (#995)', async (t) => {
  const env = await mount({ imageLimit: { limitedBy: 'provider', provider: 'Anthropic (Claude)' } });
  t.after(env.cleanup);
  const { paste, chips } = env;

  paste();
  await flush();
  assert.equal(chips(), 0);
  assert.equal(
    document.getElementById('chat-token-usage').textContent.trim(),
    'Snotra does not pass images to Anthropic (Claude) yet.',
  );
});

test('an image refused for a connection points at its switch (#995)', async (t) => {
  const env = await mount({ imageLimit: { limitedBy: 'connection', provider: '' } });
  t.after(env.cleanup);
  const { paste, chips, setLocale } = env;
  setLocale('de', { force: true });

  paste();
  await flush();
  assert.equal(chips(), 0);
  assert.equal(
    document.getElementById('chat-token-usage').textContent.trim(),
    'Für diese Verbindung sind Bild-Anhänge ausgeschaltet.',
  );
});

// --- #721 ---------------------------------------------------------------------

test('events that arrive after the reply still reach their run (#721)', async (t) => {
  const env = await mount();
  t.after(env.cleanup);
  const { appStore, sends, list, ask, emit } = env;

  ask('Fix the second line.');
  await flush();
  emit('toolLine', sends[0], { phase: 'start', line: 'Changing file notes.txt …', tool: 'edit_file', callIndex: 0 });
  const done = {
    line: 'Changed file notes.txt',
    tool: 'edit_file',
    changes: [{ id: 'a1-1', relativePath: 'notes.txt', status: 'text', added: 1, removed: 1 }],
  };
  // The reply overtakes the done event, as it did on the macOS runner.
  sends[0].reply({ content: 'Done.', toolTrace: [done] });
  await flush();
  await flush();
  assert.equal(appStore.chatInFlight, true, 'the run waits for its end marker');

  emit('toolLine', sends[0], { phase: 'done', callIndex: 0, ...done });
  sends[0].end();
  await until(() => !appStore.chatInFlight, 'the settled run');

  const row = list.querySelector('.chat-msg.assistant:last-of-type .chat-tool-lines .chat-tool-line');
  assert.ok(row.classList.contains('chat-tool-line--done'));
  assert.equal(row.querySelector('.chat-tool-line-text').textContent, 'Changed file notes.txt');
  assert.ok(list.querySelector('.chat-changes button.chat-change-file'), 'the diff can be opened');
});

// --- #979 -----------------------------------------------------------------------

test('a run is saved by main, not here: no write on send, after a step, or when it settles (#979, #981)', async (t) => {
  const env = await mount();
  t.after(env.cleanup);
  const { sends, saves, ask, emit } = env;

  ask('Read both notes.');
  await flush();
  assert.deepEqual(sends[0].message, { content: 'Read both notes.' }, 'only the question goes to main');
  emit('toolLine', sends[0], { phase: 'start', line: 'Reading a.txt', tool: 'read_file', callIndex: 0 });
  emit('toolLine', sends[0], { phase: 'done', line: 'Read a.txt', tool: 'read_file', callIndex: 0 });
  sends[0].resolve({ content: 'Both read.', toolTrace: [{ line: 'Read a.txt' }] });
  await flush();
  await flush();
  assert.equal(saves.length, 0);
});

test('a turn cut off by a crash or reload comes back marked as interrupted (#979)', async (t) => {
  const history = {
    sessions: [{
      id: 'chat-a',
      workspaceRoot: '/ws',
      messages: [
        { role: 'user', content: 'Read the notes.' },
        { role: 'assistant', content: '', toolTrace: [{ line: 'Read a.txt', tool: 'read_file' }], interrupted: true, streaming: false, isError: false, reasoningText: '' },
      ],
    }],
    activeChatId: 'chat-a',
  };
  const env = await mount({ history });
  t.after(env.cleanup);
  const { chat, list, setLocale } = env;

  await chat.loadChatForWorkspace('/ws');
  const note = list.querySelector('.chat-msg.assistant .chat-interrupted-note');
  assert.ok(note, 'the note is there');
  assert.equal(note.getAttribute('role'), 'note');
  assert.match(note.textContent, /^Interrupted\. Snotra was closed or reloaded/);
  assert.match(list.textContent, /Read a\.txt/, 'the finished step is shown above it');

  setLocale('de', { force: true });
  assert.match(note.textContent, /^Unterbrochen\. Snotra wurde geschlossen oder neu geladen/, 'the note follows the language');
});

test('an answer that settled carries no interrupted note (#979)', async (t) => {
  const env = await mount();
  t.after(env.cleanup);
  const { list, sends, ask } = env;
  ask('Hello');
  await flush();
  sends[0].resolve({ content: 'Hi.', toolTrace: [] });
  await until(() => /Hi\./.test(list.textContent), 'the answer');
  assert.equal(list.querySelector('.chat-interrupted-note'), null);
});

test('a cancelled reply after a reload is not drawn as a turn the user stopped (#979)', async (t) => {
  const env = await mount();
  t.after(env.cleanup);
  const { appStore, sends, ask, emit } = env;

  ask('Read the notes.');
  await flush();
  emit('toolLine', sends[0], { phase: 'start', line: 'Reading a.txt', tool: 'read_file', callIndex: 0 });
  emit('toolLine', sends[0], { phase: 'done', line: 'Read a.txt', tool: 'read_file', callIndex: 0 });
  const answer = appStore.chatMessages.at(-1);

  // The window reloads; main stops the run and keeps its last save (#981),
  // and the cancelled reply still comes in.
  window.dispatchEvent(new Event('beforeunload'));
  sends[0].resolve({ cancelled: true, content: '', toolTrace: [{ line: 'Read a.txt' }, { line: 'Read b.txt' }] });
  await flush();
  await flush();
  assert.equal(appStore.chatRuns.size, 0, 'the run is let go');
  assert.equal(answer.streaming, true, 'the turn is not settled as a stopped one');
  assert.equal(answer.toolTrace.length, 1, 'nothing of the cancelled reply is taken in');
});

// --- #998 -----------------------------------------------------------------------

/**
 * Records what marked was asked to parse, until the test ends. Its exports are
 * getters that ignore an assignment, so the spy is a copy of them.
 */
function spyOnMarkdown(t) {
  const original = globalThis.marked;
  const parsed = [];
  const spy = {};
  for (const key of Object.keys(original)) spy[key] = original[key];
  spy.parse = (text, options) => {
    parsed.push(text);
    return original.parse(text, options);
  };
  globalThis.marked = spy;
  t.after(() => { globalThis.marked = original; });
  return parsed;
}

/** What rendering `markdown` as a whole puts into the answer, for comparison. */
function wholeRender(markdown) {
  const template = document.createElement('template');
  template.innerHTML = globalThis.marked.parse(markdown, { breaks: true, gfm: true });
  return template.innerHTML;
}

test('a streaming answer renders only its open block on each frame (#998)', async (t) => {
  const env = await mount();
  t.after(env.cleanup);
  const { list, sends, ask, emit } = env;
  ask('Plan it.');
  await flush();
  const stream = () => list.querySelector('.chat-msg.assistant:last-of-type .chat-md-streaming');

  // Node identity is compared with `===`: a failing assert.equal on a
  // happy-dom node spends minutes printing it.
  emit('delta', sends[0], { text: '## The plan\n\nFirst we read the notes.\n\n' });
  await nextFrame();
  const heading = stream().querySelector('h2');
  assert.ok(heading);

  const text = '## The plan\n\nFirst we read the notes.\n\n- one\n- two\n\nThen we write the summary.\n';
  const whole = wholeRender(text);
  const parsed = spyOnMarkdown(t);
  emit('delta', sends[0], { text: '- one\n- two\n' });
  await nextFrame();
  // The paragraph is closed now, the list is the open block.
  const paragraph = stream().querySelector('p');
  assert.ok(paragraph);
  emit('delta', sends[0], { text: '\nThen we write' });
  await nextFrame();
  emit('delta', sends[0], { text: ' the summary.\n' });
  await nextFrame();

  assert.equal(stream().innerHTML, whole, 'the pieces add up to the whole answer');
  assert.ok(stream().querySelector('h2') === heading, 'a finished block stays the node it was');
  assert.ok(stream().querySelector('p') === paragraph, 'so does the paragraph closed on the way');
  assert.ok(parsed.every((markdown) => !markdown.includes('The plan')), 'the heading is not parsed again');
  assert.equal(parsed.filter((markdown) => markdown.includes('First we read')).length, 1, 'the paragraph is parsed once more, as it closes');
  assert.equal(parsed.at(-1), 'Then we write the summary.\n', 'the last frame parses the open block alone');
});

test('a streaming answer with raw HTML is rendered whole on each frame (#998)', async (t) => {
  const env = await mount();
  t.after(env.cleanup);
  const { list, sends, ask, emit } = env;
  ask('Fold it.');
  await flush();
  const parsed = spyOnMarkdown(t);

  emit('delta', sends[0], { text: '<details>\n\nInside the fold.\n\n' });
  await nextFrame();
  emit('delta', sends[0], { text: '</details>\n\nAfter' });
  await nextFrame();

  const text = '<details>\n\nInside the fold.\n\n</details>\n\nAfter';
  assert.equal(parsed.at(-1), text);
  const stream = list.querySelector('.chat-msg.assistant:last-of-type .chat-md-streaming');
  assert.equal(stream.innerHTML, wholeRender(text));
  assert.match(stream.querySelector('details').textContent, /Inside the fold/, 'the fold holds what was written into it');
});

test('a finished answer renders as the whole text once its run settles (#998)', async (t) => {
  const env = await mount();
  t.after(env.cleanup);
  const { list, sends, ask, emit } = env;
  ask('Plan it.');
  await flush();
  const text = 'First.\n\n- one\n- two\n\nLast.';
  emit('delta', sends[0], { text });
  await nextFrame();
  sends[0].resolve({ content: text, toolTrace: [] });
  await until(() => !list.querySelector('.chat-md-streaming'), 'the settled answer');
  const answer = list.querySelector('.chat-msg.assistant:last-of-type .chat-md');
  assert.equal(answer.innerHTML, wholeRender(text));
});

test('a finished answer is rendered once and copied on the next redraw (#998)', async (t) => {
  const env = await mount();
  t.after(env.cleanup);
  const { chat, appStore, list, imageReads } = env;
  const answers = ['## One\n\nFirst answer.', '## Two\n\n![chart](chart.png)\n\nSecond answer.'];
  appStore.chatMessages = [
    { role: 'user', content: 'First?' },
    { role: 'assistant', content: answers[0] },
    { role: 'user', content: 'Second?' },
    { role: 'assistant', content: answers[1] },
  ];
  const parsed = spyOnMarkdown(t);
  chat.renderChatMessages();
  const before = [...list.querySelectorAll('.chat-msg.assistant .chat-md')];
  await until(() => imageReads.length === 1, 'the image read');
  await until(() => list.querySelector('.chat-md img')?.getAttribute('src'), 'the image shown');
  assert.deepEqual(parsed, answers);

  // Away and back: a chat switch draws the same answers again.
  appStore.chatMessages = [{ role: 'user', content: 'Elsewhere' }];
  chat.renderChatMessages();
  appStore.chatMessages = [
    { role: 'user', content: 'First?' },
    { role: 'assistant', content: answers[0] },
    { role: 'user', content: 'Second?' },
    { role: 'assistant', content: answers[1] },
  ];
  chat.renderChatMessages();
  const after = [...list.querySelectorAll('.chat-msg.assistant .chat-md')];
  assert.deepEqual(parsed, answers, 'nothing was parsed again');
  assert.equal(after.length, 2);
  assert.ok(after[0].firstChild !== before[0].firstChild, 'each redraw gets nodes of its own');
  assert.equal(after[0].innerHTML, before[0].innerHTML);
  // The image is filled in on the copy, from the image cache this time.
  await until(() => after[1].querySelector('img')?.getAttribute('src'), 'the image in the copy');
  assert.equal(after[1].innerHTML, before[1].innerHTML);
});

// --- #1254 ----------------------------------------------------------------------

const durationLine = (li) => li?.querySelector('.chat-turn-duration')?.textContent ?? null;

test('a settled answer shows how long it took, in the interface language (#1254)', async (t) => {
  const env = await mount();
  t.after(env.cleanup);
  const { list, sends, ask, setLocale } = env;
  ask('Hello');
  await flush();
  sends[0].resolve({ content: 'Hi.', toolTrace: [], durationMs: 4_200 });
  await until(() => /Hi\./.test(list.textContent), 'the answer');
  const answer = list.querySelector('.chat-msg.assistant:last-of-type');
  assert.equal(durationLine(answer), 'Answered in 4.2 sec');
  const line = answer.querySelector('.chat-turn-duration');
  // In the message's action row (#1255), which is the last thing in it.
  assert.ok(line.parentElement === answer.lastElementChild, 'the line is in the last row of the message');
  assert.ok(answer.lastElementChild.classList.contains('chat-msg-actions'));
  assert.match(line.title, /including any wait for your approval/);
  assert.equal(line.querySelector('svg').getAttribute('aria-hidden'), 'true');

  setLocale('de', { force: true });
  assert.equal(durationLine(list.querySelector('.chat-msg.assistant:last-of-type')), 'Antwort in 4,2 Sek.');
});

test('a stopped answer and a failed turn say how long they ran (#1254)', async (t) => {
  const env = await mount();
  t.after(env.cleanup);
  const { list, sends, ask } = env;
  ask('Tell me');
  await flush();
  sends[0].resolve({ cancelled: true, content: 'Half', toolTrace: [], durationMs: 12_000 });
  await until(() => /Half/.test(list.textContent), 'the stopped answer');
  assert.equal(durationLine(list.querySelector('.chat-msg.assistant:last-of-type')), 'Stopped after 12 sec');

  ask('Again');
  await flush();
  sends[1].resolve({ error: 'Out of tokens.', durationMs: 3_100 });
  await until(() => list.querySelector('.chat-msg.error'), 'the error');
  const error = list.querySelector('.chat-msg.error');
  assert.equal(durationLine(error), 'Failed after 3.1 sec');
  assert.equal(list.querySelectorAll('.chat-turn-duration').length, 2, 'one line per turn');
});

test('a reply without a duration shows no line (#1254)', async (t) => {
  const env = await mount();
  t.after(env.cleanup);
  const { list, sends, ask } = env;
  ask('Hello');
  await flush();
  sends[0].resolve({ content: 'Hi.', toolTrace: [] });
  await until(() => /Hi\./.test(list.textContent), 'the answer');
  assert.equal(list.querySelector('.chat-turn-duration'), null);
});

test('a chat opened again shows the stored durations; one from before shows none (#1254)', async (t) => {
  const assistant = (content, extra = {}) => ({ role: 'assistant', content, toolTrace: [], streaming: false, isError: false, reasoningText: '', ...extra });
  const history = {
    sessions: [{
      id: 'chat-a',
      workspaceRoot: '/ws',
      messages: [
        { role: 'user', content: 'One' },
        assistant('Old answer'),
        { role: 'user', content: 'Two' },
        assistant('Long answer', { durationMs: 185_000 }),
        { role: 'user', content: 'Three' },
        assistant('Very long answer', { durationMs: 3_730_000 }),
        { role: 'user', content: 'Four' },
        { role: 'assistant', content: 'Boom', isError: true, durationMs: 59_600 },
      ],
    }],
    activeChatId: 'chat-a',
  };
  const env = await mount({ history });
  t.after(env.cleanup);
  const { chat, list } = env;
  await chat.loadChatForWorkspace('/ws');
  const lines = [...list.querySelectorAll('.chat-msg.assistant')].map(durationLine);
  assert.deepEqual(lines, [null, 'Answered in 3:05 min', 'Answered in 1:02:10 h', 'Failed after 1:00 min']);
});

// --- #1255 ---------------------------------------------------------------------

/** A clipboard behind main: records what it was given, answers like the preload. */
function fakeClipboard({ ok = true } = {}) {
  const written = [];
  const write = async (text) => {
    written.push(text);
    return ok ? { ok: true } : { ok: false, error: 'denied' };
  };
  return { written, write };
}

const copyButton = (li) => li?.querySelector(':scope > .chat-msg-actions > .chat-msg-copy') ?? null;

test('Copy puts an answer\'s Markdown on the clipboard, not its rendered text (#1255)', async (t) => {
  const clipboard = fakeClipboard();
  const env = await mount({ writeClipboardText: clipboard.write });
  t.after(env.cleanup);
  const { list, sends, ask } = env;
  ask('Plan it.');
  await flush();
  const markdown = '## Plan\n\n- **one**\n- `two`\n\n| a | b |\n| - | - |\n| 1 | 2 |';
  sends[0].resolve({ content: markdown, toolTrace: [], durationMs: 1_500 });
  await until(() => !list.querySelector('.chat-md-streaming'), 'the settled answer');

  const answer = list.querySelector('.chat-msg.assistant:last-of-type');
  const button = copyButton(answer);
  assert.ok(button, 'the answer offers Copy');
  assert.equal(button.getAttribute('type'), 'button');
  assert.equal(button.getAttribute('aria-label'), 'Copy message');
  assert.equal(button.title, 'Copy message');
  assert.ok(button.querySelectorAll('svg[aria-hidden="true"]').length === 2, 'the glyphs are decorative');
  const row = [...answer.querySelector('.chat-msg-actions').children].map((el) => el.className);
  assert.deepEqual(row, ['chat-msg-copy', 'chat-turn-duration'], 'Copy first, then the duration');

  button.click();
  await until(() => button.classList.contains('chat-msg-copy--done'), 'the check mark');
  assert.deepEqual(clipboard.written, [markdown]);
  assert.equal(button.getAttribute('aria-label'), 'Copied');
  assert.equal(document.getElementById('chat-announcer').textContent, 'Copied');
});

test('each code block of an answer copies exactly its own text (#1493)', async (t) => {
  const clipboard = fakeClipboard();
  const env = await mount({ writeClipboardText: clipboard.write });
  t.after(env.cleanup);
  const { list, chat, appStore } = env;
  const markdown = '## Title\n\n```\nMy post title\n```\n\nBody:\n\n```text\nLine one.\n\nLine **two**.\n```\n\nInline `code` gets none.';
  appStore.chatMessages = [
    { role: 'user', content: 'Draft it.' },
    { role: 'assistant', content: markdown, toolTrace: [] },
  ];
  chat.renderChatMessages();
  const answer = list.querySelector('.chat-msg.assistant:last-of-type');
  const frames = [...answer.querySelectorAll('.chat-md .chat-code-block')];
  assert.equal(frames.length, 2, 'one frame per fenced block, none for inline code');
  const buttons = frames.map((frame) => frame.querySelector(':scope > .chat-code-copy'));
  assert.ok(buttons.every(Boolean), 'each frame has its button');
  assert.ok(frames.every((frame) => frame.querySelector(':scope > pre')), 'the block stays inside its frame');
  assert.equal(buttons[0].getAttribute('type'), 'button');
  assert.equal(buttons[0].getAttribute('aria-label'), 'Copy code');
  assert.equal(copyButton(answer).getAttribute('aria-label'), 'Copy message', 'the message button keeps its own words');

  buttons[1].click();
  await until(() => buttons[1].classList.contains('chat-code-copy--done'), 'the check mark');
  assert.deepEqual(clipboard.written, ['Line one.\n\nLine **two**.']);
  assert.equal(buttons[1].getAttribute('aria-label'), 'Code copied');
  assert.equal(document.getElementById('chat-announcer').textContent, 'Code copied');
  assert.ok(!buttons[0].classList.contains('chat-code-copy--done'), 'only the clicked block');

  buttons[0].click();
  await until(() => clipboard.written.length === 2, 'the second write');
  assert.equal(clipboard.written[1], 'My post title');

  chat.renderChatMessages();
  const again = list.querySelector('.chat-msg.assistant:last-of-type');
  assert.equal(again.querySelectorAll('.chat-code-copy').length, 2, 'a redraw from the cache brings one button per block, not two');
});

test('a failed code copy says so in the code button\'s words (#1493)', async (t) => {
  const clipboard = fakeClipboard({ ok: false });
  const env = await mount({ writeClipboardText: clipboard.write });
  t.after(env.cleanup);
  const { list, chat, appStore } = env;
  appStore.chatMessages = [
    { role: 'user', content: 'Show it.' },
    { role: 'assistant', content: '```\nnpm test\n```', toolTrace: [] },
  ];
  chat.renderChatMessages();
  const button = list.querySelector('.chat-code-copy');
  button.click();
  await until(() => button.classList.contains('chat-code-copy--failed'), 'the failure');
  assert.equal(button.getAttribute('aria-label'), 'The code could not be copied.');
  assert.equal(button.querySelector('.chat-code-copy__note').textContent, 'Not copied');
});

test('Copy puts a question on the clipboard as it was typed (#1255)', async (t) => {
  const clipboard = fakeClipboard();
  const env = await mount({ writeClipboardText: clipboard.write });
  t.after(env.cleanup);
  const { list, chat, appStore } = env;
  const typed = 'Rename *all* files\n  in src/ — keep `index.js`';
  appStore.chatMessages = [
    { role: 'user', content: typed },
    { role: 'assistant', content: 'Done.' },
  ];
  chat.renderChatMessages();
  const question = list.querySelector('.chat-msg.user');
  const button = copyButton(question);
  assert.ok(button, 'the question offers Copy');
  button.click();
  await until(() => clipboard.written.length === 1, 'the write');
  assert.equal(clipboard.written[0], typed);
});

test('an answer still being written offers no Copy until it settles (#1255)', async (t) => {
  const clipboard = fakeClipboard();
  const env = await mount({ writeClipboardText: clipboard.write });
  t.after(env.cleanup);
  const { list, sends, ask, emit } = env;
  ask('Explain.');
  await flush();
  emit('delta', sends[0], { text: 'Half of' });
  await nextFrame();
  const answer = () => list.querySelector('.chat-msg.assistant:last-of-type');
  assert.ok(copyButton(answer()) === null, 'no Copy while streaming');
  assert.ok(copyButton(list.querySelector('.chat-msg.user')), 'the question has it already');

  sends[0].resolve({ content: 'Half of it, and the rest.', toolTrace: [] });
  await until(() => copyButton(answer()), 'Copy after the settle');
  copyButton(answer()).click();
  await until(() => clipboard.written.length === 1, 'the write');
  assert.equal(clipboard.written[0], 'Half of it, and the rest.');
  assert.equal(answer().querySelectorAll('.chat-msg-copy').length, 1, 'one button, not one per frame');
});

test('the greeting, an empty answer and a message of images alone offer no Copy (#1255)', async (t) => {
  const clipboard = fakeClipboard();
  const env = await mount({ writeClipboardText: clipboard.write });
  t.after(env.cleanup);
  const { list, chat, appStore } = env;
  appStore.chatMessages = [
    { role: 'assistant', content: 'Hello, ws.', greeting: true },
    { role: 'user', content: '', attachments: [{ kind: 'image', name: 'a.png', mime: 'image/png' }] },
    { role: 'assistant', content: '', toolTrace: [] },
  ];
  chat.renderChatMessages();
  assert.equal(list.querySelectorAll('.chat-msg-copy').length, 0);
  assert.equal(list.querySelectorAll('.chat-msg-actions').length, 0, 'no empty rows either');
});

test('a failed copy says so, on the button and to a screen reader (#1255)', async (t) => {
  const clipboard = fakeClipboard({ ok: false });
  const env = await mount({ writeClipboardText: clipboard.write });
  t.after(env.cleanup);
  const { list, chat, appStore } = env;
  appStore.chatMessages = [{ role: 'user', content: 'Hi' }];
  chat.renderChatMessages();
  const button = copyButton(list.querySelector('.chat-msg.user'));
  button.click();
  await until(() => button.classList.contains('chat-msg-copy--failed'), 'the failure');
  assert.ok(!button.classList.contains('chat-msg-copy--done'));
  assert.equal(button.getAttribute('aria-label'), 'The message could not be copied.');
  assert.equal(button.querySelector('.chat-msg-copy__note').textContent, 'Not copied');
  assert.equal(document.getElementById('chat-announcer').textContent, 'The message could not be copied.');
});

test('an error message offers its text; the label follows the interface language (#1255)', async (t) => {
  const clipboard = fakeClipboard();
  const env = await mount({ writeClipboardText: clipboard.write });
  t.after(env.cleanup);
  const { list, sends, ask, setLocale } = env;
  ask('Again');
  await flush();
  sends[0].resolve({ error: 'Out of tokens.', durationMs: 3_100 });
  await until(() => list.querySelector('.chat-msg.error'), 'the error');
  copyButton(list.querySelector('.chat-msg.error')).click();
  await until(() => clipboard.written.length === 1, 'the write');
  assert.equal(clipboard.written[0], 'Out of tokens.');

  setLocale('de', { force: true });
  const labels = [...list.querySelectorAll('.chat-msg-copy')].map((b) => b.getAttribute('aria-label'));
  assert.deepEqual(labels, ['Nachricht kopieren', 'Nachricht kopieren']);
});

test('without a clipboard channel there is no Copy, and the duration stays (#1255)', async (t) => {
  const env = await mount();
  t.after(env.cleanup);
  const { list, chat, appStore } = env;
  appStore.chatMessages = [
    { role: 'user', content: 'Hi' },
    { role: 'assistant', content: 'Hello.', durationMs: 900 },
  ];
  chat.renderChatMessages();
  assert.equal(list.querySelectorAll('.chat-msg-copy').length, 0);
  assert.match(list.querySelector('.chat-msg-actions .chat-turn-duration').textContent, /Answered in/);
});

// --- #1488 --------------------------------------------------------------------

/** What an answer shows, top to bottom: texts as `text: …`, groups as `steps: …`. */
function answerOrder(answer) {
  const out = [];
  const visit = (el) => {
    for (const child of el.children) {
      if (child.classList.contains('chat-turn-history') || child.classList.contains('chat-turn-segment')) visit(child);
      else if (child.classList.contains('chat-md') || child.classList.contains('chat-md-streaming')) {
        if (child.textContent.trim()) out.push(`text: ${child.textContent.trim()}`);
      } else if (child.classList.contains('chat-tool-log')) {
        const lines = [...child.querySelectorAll('.chat-tool-lines > .chat-tool-line .chat-tool-line-text')].map((n) => n.textContent.trim());
        if (lines.length) out.push(`steps: ${lines.join(' | ')}`);
      }
    }
  };
  visit(answer);
  return out;
}

test('text and steps of an answer stand in the order they came, live and settled (#1488)', async (t) => {
  const clipboard = fakeClipboard();
  const env = await mount({ writeClipboardText: clipboard.write });
  t.after(env.cleanup);
  const { list, sends, ask, emit } = env;
  ask('Merge it.');
  await flush();
  const send = sends[0];
  const answer = () => list.querySelector('.chat-msg.assistant:last-of-type');

  emit('delta', send, { text: 'I merge #249 first.' });
  // The call is still being written: its text closes, above its line.
  emit('toolLine', send, { phase: 'pending', line: 'Running gh', tool: 'run_command', callIndex: 0 });
  await nextFrame();
  assert.deepEqual(answerOrder(answer()), ['text: I merge #249 first.', 'steps: Running gh']);
  emit('toolLine', send, { phase: 'start', line: 'Running gh', tool: 'run_command', callIndex: 0, lead: 'I merge #249 first.' });
  emit('toolLine', send, { phase: 'done', line: 'Ran gh', tool: 'run_command', callIndex: 0, lead: 'I merge #249 first.' });
  // The next round: its text after the first group, glued to nothing.
  emit('delta', send, { text: '#249 is merged.' });
  await nextFrame();
  assert.deepEqual(answerOrder(answer()), ['text: I merge #249 first.', 'steps: Ran gh', 'text: #249 is merged.']);
  // A call that was not streamed opens its group at its start.
  emit('toolLine', send, { phase: 'start', line: 'Reading', tool: 'read_file', callIndex: 0, lead: '#249 is merged.' });
  emit('toolLine', send, { phase: 'done', line: 'Read', tool: 'read_file', callIndex: 0, lead: '#249 is merged.' });
  emit('toolLine', send, { phase: 'start', line: 'Listing', tool: 'list_directory', callIndex: 1 });
  emit('toolLine', send, { phase: 'done', line: 'Listed', tool: 'list_directory', callIndex: 1 });
  emit('delta', send, { text: 'All done.' });
  await nextFrame();
  const live = ['text: I merge #249 first.', 'steps: Ran gh', 'text: #249 is merged.', 'steps: Read | Listed', 'text: All done.'];
  assert.deepEqual(answerOrder(answer()), live);

  send.resolve({
    content: 'All done.',
    toolTrace: [
      { line: 'Ran gh', tool: 'run_command', lead: 'I merge #249 first.' },
      { line: 'Read', tool: 'read_file', lead: '#249 is merged.' },
      { line: 'Listed', tool: 'list_directory' },
    ],
  });
  await until(() => !list.querySelector('.chat-md-streaming'), 'the settled answer');
  assert.deepEqual(answerOrder(answer()), live, 'settling keeps the order');
  assert.equal(answer().querySelectorAll(':scope > .chat-tool-log').length, 1, 'only the last group is the message\'s own log');
  assert.equal(answer().querySelector(':scope > .chat-md').textContent.trim(), 'All done.');

  // Drawn again from the message, as a chat opened later is.
  env.chat.renderChatMessages();
  assert.deepEqual(answerOrder(answer()), live, 'a redraw keeps the order');

  copyButton(answer()).click();
  await until(() => clipboard.written.length === 1, 'the copy');
  assert.equal(clipboard.written[0], 'I merge #249 first.\n\n#249 is merged.\n\nAll done.');
});

test('an answer saved before #1488 keeps its steps on top and its text below (#1488)', async (t) => {
  const env = await mount();
  t.after(env.cleanup);
  const { list, chat, appStore } = env;
  appStore.chatMessages = [
    { role: 'user', content: 'Merge it.' },
    { role: 'assistant', content: 'All done.', toolTrace: [{ line: 'Ran gh', tool: 'run_command' }, 'Read'] },
  ];
  chat.renderChatMessages();
  const answer = list.querySelector('.chat-msg.assistant:last-of-type');
  assert.equal(answer.querySelector('.chat-turn-history'), null);
  assert.deepEqual(answerOrder(answer), ['steps: Ran gh | Read', 'text: All done.']);
});

test('text that no call followed is the answer\'s text again when the turn is stopped (#1488)', async (t) => {
  const env = await mount();
  t.after(env.cleanup);
  const { list, sends, ask, emit } = env;
  ask('Merge it.');
  await flush();
  emit('delta', sends[0], { text: 'I merge #249 first.' });
  emit('toolLine', sends[0], { phase: 'pending', line: 'Running gh', tool: 'run_command', callIndex: 0 });
  sends[0].resolve({ cancelled: true, content: '', toolTrace: [] });
  await until(() => !list.querySelector('.chat-md-streaming'), 'the settled answer');
  const answer = list.querySelector('.chat-msg.assistant:last-of-type');
  assert.equal(answer.querySelector(':scope > .chat-md').textContent.trim(), 'I merge #249 first.');
  assert.equal(answer.querySelector('.chat-turn-history'), null);
});
