const test = require('node:test');
const assert = require('node:assert/strict');
const {
  inferChatTitle,
  sanitizeChatMessagesForStore,
  normalizeTokenUsageForStore,
  normalizeLoadedMessages,
  normalizeSessionForStore,
  normalizeSessionForLoad,
  storedChatMessagesChanged,
} = require('../src/main/services/chat-history-normalization');

test('inferChatTitle uses first user message and truncates long text', () => {
  assert.equal(inferChatTitle([{ role: 'user', content: '  Hallo   Welt  ' }]), 'Hallo Welt');
  assert.equal(
    inferChatTitle([{ role: 'user', content: 'x'.repeat(60) }]).length,
    48
  );
  assert.deepEqual(inferChatTitle([]), { key: 'chat.title.new' });
  assert.deepEqual(inferChatTitle([{ role: 'assistant', content: 'only bot' }]), { key: 'chat.title.new' });
});

test('sanitizeChatMessagesForStore strips UI fields and keeps rich assistant data', () => {
  const stored = sanitizeChatMessagesForStore([
    { role: 'user', content: [{ type: 'text', text: 'Multimodal' }] },
    {
      role: 'assistant',
      content: 'Answer',
      streaming: true,
      phase: 'generating',
      toolTrace: [{ line: 'Tool läuft …' }, 'Tool fertig'],
      reasoningText: '  denkt nach  ',
      isError: false,
    },
    { role: 'system', content: 'ignored' },
  ]);

  assert.deepEqual(stored, [
    { role: 'user', content: 'Multimodal' },
    {
      role: 'assistant',
      content: 'Answer',
      // Still streaming when written: stored as cut off (#979).
      interrupted: true,
      toolTrace: ['Tool läuft …', 'Tool fertig'],
      reasoningText: 'denkt nach',
    },
  ]);
  assert.equal(stored[0].streaming, undefined);
  assert.equal(stored[1].streaming, undefined);
  assert.equal(stored[1].phase, undefined);
});

test('normalizeLoadedMessages adds renderer-ready assistant shape', () => {
  const loaded = normalizeLoadedMessages([
    { role: 'user', content: 'Hi' },
    {
      role: 'assistant',
      content: 'Hey',
      toolTrace: ['done'],
      reasoningText: 'r',
      isError: true,
    },
  ]);

  assert.deepEqual(loaded[1], {
    role: 'assistant',
    content: 'Hey',
    toolTrace: ['done'],
    reasoningText: 'r',
    streaming: false,
    isError: true,
  });
});

test('sanitizeChatMessagesForStore uses toolTrace precedence line -> summary -> text', () => {
  const stored = sanitizeChatMessagesForStore([
    {
      role: 'assistant',
      content: '',
      toolTrace: [
        { text: 'from-text', summary: 'from-summary', line: 'from-line' },
        { text: 'text-only', summary: 'summary-wins' },
        { text: 'fallback-text' },
      ],
    },
  ]);
  assert.deepEqual(stored[0].toolTrace, ['from-line', 'summary-wins', 'fallback-text']);
});

test('sanitizeChatMessagesForStore drops empty users but keeps metadata-only assistants', () => {
  const stored = sanitizeChatMessagesForStore([
    { role: 'user', content: '   ' },
    { role: 'assistant', content: '', toolTrace: ['Tool fertig'] },
    { role: 'assistant', content: '', reasoningText: 'denkt' },
    { role: 'assistant', content: '', isError: true },
    { role: 'assistant', content: '   ' },
  ]);
  assert.equal(stored.length, 3);
  assert.equal(stored[0].toolTrace[0], 'Tool fertig');
  assert.equal(stored[1].reasoningText, 'denkt');
  assert.equal(stored[2].isError, true);
});

test('normalizeLoadedMessages applies the same toolTrace precedence', () => {
  const loaded = normalizeLoadedMessages([
    {
      role: 'assistant',
      content: 'x',
      toolTrace: [{ text: 't', summary: 's', line: 'l' }],
    },
  ]);
  assert.deepEqual(loaded[0].toolTrace, ['l']);
});

test('normalizeSessionForStore rejects empty sanitized messages only when requireMessages is set', () => {
  assert.equal(
    normalizeSessionForStore(
      { id: 'empty', messages: [{ role: 'user', content: '  ' }] },
      { normalizeWorkspaceRoot: (p) => p, requireMessages: true }
    ),
    null
  );
});

test('normalizeSessionForStore preserves legacy sessions with empty message arrays', () => {
  const session = normalizeSessionForStore(
    {
      id: 'legacy',
      title: 'Legacy',
      updatedAt: 1,
      messages: [],
    },
    { normalizeWorkspaceRoot: (p) => p }
  );
  assert.equal(session.id, 'legacy');
  assert.equal(session.title, 'Legacy');
  assert.deepEqual(session.messages, []);
});

test('normalizeSessionForLoad keeps legacy sessions with empty messages readable', () => {
  const loaded = normalizeSessionForLoad({
    id: 'legacy',
    title: 'Legacy',
    updatedAt: 1,
    messages: [],
  });
  assert.equal(loaded.title, 'Legacy');
  assert.deepEqual(loaded.messages, []);
});

test('normalizeSessionForStore preserves existingTitle when payload omits title', () => {
  const session = normalizeSessionForStore(
    {
      id: 's1',
      workspaceRoot: '/tmp/ws',
      updatedAt: 42,
      messages: [{ role: 'user', content: 'Neue Nachricht' }],
    },
    { normalizeWorkspaceRoot: (p) => p, existingTitle: 'Gespeicherter Titel' }
  );
  assert.equal(session.title, 'Gespeicherter Titel');
});

test('normalizeSessionForStore infers title when omitted and no existing title', () => {
  const session = normalizeSessionForStore(
    {
      id: 's1',
      workspaceRoot: '/tmp/ws',
      updatedAt: 42,
      messages: [{ role: 'user', content: 'Mein Thema' }],
    },
    { normalizeWorkspaceRoot: (p) => p }
  );
  assert.equal(session.title, 'Mein Thema');
});

test('normalizeSessionForLoad normalizes legacy sessions without tokenUsage', () => {
  const loaded = normalizeSessionForLoad({
    id: 'legacy',
    workspaceRoot: null,
    title: 'Saved',
    updatedAt: 1,
    messages: [{ role: 'assistant', content: 'old', toolTrace: ['x'] }],
  });
  assert.equal(loaded.title, 'Saved');
  assert.deepEqual(loaded.tokenUsage, { prompt: 0, completion: 0, total: 0 });
  assert.equal(loaded.messages[0].streaming, false);
  assert.deepEqual(loaded.messages[0].toolTrace, ['x']);
});

test('normalizeTokenUsageForStore coerces partial numeric fields', () => {
  assert.deepEqual(normalizeTokenUsageForStore({ prompt: 10.2, completion: '3' }), {
    prompt: 10,
    completion: 3,
    total: 13,
  });
});

test('sanitizeChatMessagesForStore keeps the tool name alongside the line', () => {
  const stored = sanitizeChatMessagesForStore([
    {
      role: 'assistant',
      content: 'ok',
      toolTrace: [
        { line: 'Datei a.js gelesen', tool: 'read_file_text', args: { relative_path: 'a.js' } },
        { line: 'Ordner src durchsucht', tool: '' },
        'Alt-Eintrag ohne Tool',
      ],
    },
  ]);
  // Nur Einträge mit Tool-Namen werden Objekte; die Argumente bleiben draußen.
  assert.deepEqual(stored[0].toolTrace, [
    { line: 'Datei a.js gelesen', tool: 'read_file_text' },
    'Ordner src durchsucht',
    'Alt-Eintrag ohne Tool',
  ]);
});

test('normalizeLoadedMessages keeps the tool name for loaded sessions', () => {
  const loaded = normalizeLoadedMessages([
    {
      role: 'assistant',
      content: 'ok',
      toolTrace: [{ line: 'Nach „foo“ gesucht', tool: 'search_in_files' }, 'Alt-Eintrag'],
    },
  ]);
  assert.deepEqual(loaded[0].toolTrace, [
    { line: 'Nach „foo“ gesucht', tool: 'search_in_files' },
    'Alt-Eintrag',
  ]);
});

// --- Bild-Anhaenge im gespeicherten Verlauf (Issue #94) ---------------------

const REF_PNG = { kind: 'image', mediaType: 'image/png', file: `${'b'.repeat(64)}.png`, bytes: 512 };

test('inferChatTitle benennt eine erste Nachricht, die nur aus Bildern besteht', () => {
  assert.deepEqual(inferChatTitle([{ role: 'user', content: '', attachments: [REF_PNG] }]), { key: 'chat.title.image' });
  assert.deepEqual(
    inferChatTitle([{ role: 'user', content: '', attachments: [REF_PNG, REF_PNG] }]),
    { key: 'chat.title.images', params: { count: 2 } }
  );
  // Text schlaegt Bild — der Titel bleibt die Frage.
  assert.equal(inferChatTitle([{ role: 'user', content: 'Was ist das?', attachments: [REF_PNG] }]), 'Was ist das?');
  // Ohne Anhang bleibt es beim bisherigen Verhalten.
  assert.deepEqual(inferChatTitle([{ role: 'user', content: '   ' }]), { key: 'chat.title.new' });
});

test('sanitizeChatMessagesForStore behaelt Bild-Referenzen und wirft Base64 weg', () => {
  const stored = sanitizeChatMessagesForStore([
    {
      role: 'user',
      content: '',
      attachments: [
        { ...REF_PNG, dataBase64: 'AAAA', name: 'Screenshot.png' },
        // Ohne Datei-Referenz gibt es nichts abzulegen.
        { kind: 'image', mediaType: 'image/png', dataBase64: 'AAAA' },
      ],
    },
  ]);
  assert.equal(stored.length, 1);
  assert.deepEqual(stored[0].attachments, [{ ...REF_PNG, name: 'Screenshot.png' }]);
  assert.equal(JSON.stringify(stored).includes('dataBase64'), false);
});

test('sanitizeChatMessagesForStore wirft eine Nachricht ohne Text und ohne Bild weg', () => {
  assert.deepEqual(sanitizeChatMessagesForStore([{ role: 'user', content: '   ' }]), []);
  assert.deepEqual(
    sanitizeChatMessagesForStore([{ role: 'user', content: '   ', attachments: [{ file: 'kaputt' }] }]),
    []
  );
});

test('messageContentForStore laesst Bild-Teile nicht als JSON in den Verlauf sickern', () => {
  const [onlyImage] = sanitizeChatMessagesForStore([
    {
      role: 'assistant',
      content: [{ type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } }],
      toolTrace: ['etwas passiert'],
    },
  ]);
  assert.equal(onlyImage.content, '');
  const [mixed] = sanitizeChatMessagesForStore([
    {
      role: 'user',
      content: [
        { type: 'image', source: { data: 'AAAA' } },
        { type: 'text', text: 'Was steht da?' },
      ],
    },
  ]);
  assert.equal(mixed.content, 'Was steht da?');
});

test('normalizeLoadedMessages reicht Bild-Referenzen an den Renderer durch', () => {
  const loaded = normalizeLoadedMessages([
    { role: 'user', content: '', attachments: [REF_PNG, { mediaType: 'image/png', file: '../weg.png' }] },
  ]);
  assert.equal(loaded.length, 1);
  assert.deepEqual(loaded[0].attachments, [REF_PNG]);
});

test('normalizeSessionForStore benennt eine Bild-Session und bleibt schlank', () => {
  const session = normalizeSessionForStore({
    id: 'chat-1',
    updatedAt: 1,
    messages: [{ role: 'user', content: '', attachments: [{ ...REF_PNG, dataBase64: 'AAAA' }] }],
  });
  // The fallback is not stored: it is worked out in the language the chat is
  // read in (#359).
  assert.equal(session.title, '');
  assert.ok(JSON.stringify(session).length < 400);
});

/** Modell und Freigabemodus eines Chats (Issue #211). */
const CHAT_WITH_SETTINGS = {
  id: 'chat-1',
  updatedAt: 1,
  messages: [{ role: 'user', content: 'Hallo' }],
};

test('Modell und Modus des Chats gehen durch Speichern und Laden', () => {
  const stored = normalizeSessionForStore({
    ...CHAT_WITH_SETTINGS,
    modelPresetId: '  preset-a  ',
    toolPermissionMode: 'ask-all',
  });
  assert.equal(stored.modelPresetId, 'preset-a');
  assert.equal(stored.toolPermissionMode, 'ask-all');

  const loaded = normalizeSessionForLoad(stored);
  assert.equal(loaded.modelPresetId, 'preset-a');
  assert.equal(loaded.toolPermissionMode, 'ask-all');
});

test('ein unbekannter Modus wird verworfen statt auf „Intelligent“ normalisiert', () => {
  // „nichts gespeichert“ und „ausdruecklich intelligent“ laufen gleich, sagen
  // aber nicht dasselbe — und ein zugespielter Wert darf nie zur Freigabe werden.
  const stored = normalizeSessionForStore({
    ...CHAT_WITH_SETTINGS,
    toolPermissionMode: 'alles-erlauben',
  });
  assert.equal('toolPermissionMode' in stored, false);
});

test('ein Chat ohne eigene Wahl bekommt auch keine Felder', () => {
  const stored = normalizeSessionForStore(CHAT_WITH_SETTINGS);
  assert.equal('modelPresetId' in stored, false);
  assert.equal('toolPermissionMode' in stored, false);

  // Verlaeufe von vor der Aenderung laufen unveraendert weiter.
  const loaded = normalizeSessionForLoad({ id: 'alt', updatedAt: 1, messages: [] });
  assert.equal('modelPresetId' in loaded, false);
  assert.equal('toolPermissionMode' in loaded, false);
});

test('storedChatMessagesChanged erkennt einen Zug, aber kein blosses Wiederschreiben (#245)', () => {
  const stand = [
    { role: 'user', content: 'Frage' },
    { role: 'assistant', content: 'Antwort' },
  ];

  assert.equal(storedChatMessagesChanged(stand, stand), false);
  assert.equal(
    storedChatMessagesChanged(stand, [...stand, { role: 'user', content: 'Nachfrage' }]),
    true,
    'eine Nachricht mehr'
  );
  assert.equal(
    storedChatMessagesChanged(stand, [stand[0], { role: 'assistant', content: 'Antwort, vollstaendig' }]),
    true,
    'gleiche Anzahl, aber die Antwort ist eingetroffen'
  );
  assert.equal(storedChatMessagesChanged(undefined, stand), true, 'ohne Vorstand ist alles neu');
  assert.equal(storedChatMessagesChanged([], []), false);
});

test('storedChatMessagesChanged sieht ueber die Form aelterer Verlaeufe hinweg (#245)', () => {
  // Wie eine alte Zeile auf der Platte steht: andere Schluesselreihenfolge,
  // dazu Reste, die die Sanitisierung heute wegnimmt.
  const gespeichert = [
    { content: 'Frage', role: 'user' },
    { streaming: false, role: 'assistant', content: 'Antwort', toolTrace: [{ text: 'ok' }], isError: false },
  ];
  const heute = sanitizeChatMessagesForStore(gespeichert);

  assert.equal(storedChatMessagesChanged(gespeichert, heute), false);
});

// --- Fallback titles in the interface language (#359) -----------------------

test('normalizeSessionForStore drops a German fallback title written before #359', () => {
  const imageOnly = [{ role: 'user', content: '', attachments: [REF_PNG] }];
  for (const title of ['Neuer Chat', 'Bild', '3 Bilder', 'Chat']) {
    assert.equal(normalizeSessionForStore({ id: 'c', title, messages: imageOnly }).title, '');
    assert.equal(normalizeSessionForStore({ id: 'c', messages: imageOnly }, { existingTitle: title }).title, '');
  }
});

test('normalizeSessionForStore keeps titles that only look like a fallback', () => {
  // The chat opened with the word itself, so the old rule never made it up.
  const session = normalizeSessionForStore({ id: 'c', messages: [{ role: 'user', content: 'Bild' }] });
  assert.equal(session.title, 'Bild');
  const named = normalizeSessionForStore({
    id: 'c',
    title: 'Screenshot of the login page',
    messages: [{ role: 'user', content: '', attachments: [REF_PNG] }],
  });
  assert.equal(named.title, 'Screenshot of the login page');
});

// What a chat switched on a card (#774) is kept with the chat, bounded, and
// left out when there is nothing.
test('a session keeps its config overrides, cleaned, and drops an empty set', () => {
  const opts = { normalizeWorkspaceRoot: (p) => p };
  const row = (configOverrides) => ({ id: 'c', messages: [{ role: 'user', content: 'hi' }], configOverrides });
  const kept = normalizeSessionForStore(row({
    tools: { on: ['fetch_url', 'fetch_url', 42], off: ['find_files'] },
    skills: { on: [], off: ['release'] },
    declined: ['tool:on:shell_execute'],
    extra: 'dropped',
  }), opts);
  assert.deepEqual(kept.configOverrides, {
    tools: { on: ['fetch_url'], off: ['find_files'] },
    skills: { off: ['release'] },
    declined: ['tool:on:shell_execute'],
  });
  assert.deepEqual(normalizeSessionForLoad({ ...kept }).configOverrides, kept.configOverrides);
  assert.equal(Object.hasOwn(normalizeSessionForStore(row({ tools: { on: [] } }), opts), 'configOverrides'), false);
  assert.equal(Object.hasOwn(normalizeSessionForStore(row('nonsense'), opts), 'configOverrides'), false);
});

// A turn saved while its run goes on (#979) is stored as cut off; the write
// after the run settles drops the mark. A crash leaves the mark behind.
test('a turn written mid-run is stored as interrupted, a settled one is not (#979)', () => {
  const running = sanitizeChatMessagesForStore([
    { role: 'user', content: 'Read the notes' },
    { role: 'assistant', content: '', streaming: true, toolTrace: [{ line: 'Read notes.txt', tool: 'read_file' }], phase: 'waiting' },
  ]);
  assert.deepEqual(running[1], {
    role: 'assistant',
    content: '',
    interrupted: true,
    toolTrace: [{ line: 'Read notes.txt', tool: 'read_file' }],
  });

  const settled = sanitizeChatMessagesForStore([
    { role: 'user', content: 'Read the notes' },
    { role: 'assistant', content: 'Done.', streaming: false, toolTrace: [{ line: 'Read notes.txt', tool: 'read_file' }] },
  ]);
  assert.equal(settled[1].interrupted, undefined);
});

test('a turn cut off before its first step is kept with its mark, and comes back with it (#979)', () => {
  const stored = sanitizeChatMessagesForStore([
    { role: 'user', content: 'Hello' },
    { role: 'assistant', content: '', streaming: true, toolTrace: [] },
  ]);
  assert.deepEqual(stored, [
    { role: 'user', content: 'Hello' },
    { role: 'assistant', content: '', interrupted: true },
  ]);
  const loaded = normalizeLoadedMessages(stored);
  assert.equal(loaded.length, 2);
  assert.equal(loaded[1].interrupted, true);
  assert.equal(loaded[1].streaming, false);
  // Stored again after the restart, the mark stays.
  assert.equal(sanitizeChatMessagesForStore(loaded)[1].interrupted, true);
  // An ordinary answer has no mark at all, not a `false` one.
  assert.equal('interrupted' in normalizeLoadedMessages([{ role: 'assistant', content: 'Hi' }])[0], false);
});

test('a question from the phone keeps its origin through saving and loading (#1197)', () => {
  const stored = sanitizeChatMessagesForStore([
    { role: 'user', content: 'from the phone', origin: { kind: 'relay', client: '  iPhone\n15  ' } },
    { role: 'user', content: 'from the window' },
    { role: 'user', content: 'a kind nobody marks', origin: { kind: 'desktop', client: 'x' } },
    { role: 'assistant', content: 'an answer', origin: { kind: 'relay', client: 'iPhone' } },
  ]);
  assert.deepEqual(stored, [
    { role: 'user', content: 'from the phone', origin: { kind: 'relay', client: 'iPhone 15' } },
    { role: 'user', content: 'from the window' },
    { role: 'user', content: 'a kind nobody marks' },
    { role: 'assistant', content: 'an answer' },
  ]);
  const loaded = normalizeLoadedMessages(stored);
  assert.deepEqual(loaded[0].origin, { kind: 'relay', client: 'iPhone 15' });
  assert.equal('origin' in loaded[1], false);
  assert.equal('origin' in loaded[3], false, 'only a question has an origin');
});

test('a chat stored before #1197 loads unchanged, without an origin anywhere', () => {
  const before = [
    { role: 'user', content: 'question' },
    { role: 'assistant', content: 'answer', toolTrace: [{ line: 'Read a.md', tool: 'read_file', permission: { decision: 'allow', source: 'allow-once' } }] },
  ];
  const loaded = normalizeLoadedMessages(before);
  assert.deepEqual(loaded[0], { role: 'user', content: 'question' });
  assert.deepEqual(loaded[1].toolTrace, [{ line: 'Read a.md', tool: 'read_file', permission: { decision: 'allow', source: 'allow-once' } }]);
  assert.deepEqual(sanitizeChatMessagesForStore(loaded), sanitizeChatMessagesForStore(before));
});

test('a step whose card the phone answered keeps who answered it (#1197)', () => {
  const [answer] = sanitizeChatMessagesForStore([{
    role: 'assistant',
    content: '',
    toolTrace: [
      { line: 'Ran npm test', tool: 'shell_execute', answeredBy: { kind: 'relay', client: 'iPhone' } },
      { line: 'Ran ls', tool: 'shell_execute', answeredBy: { kind: 'desktop' } },
      { line: 'Ran pwd', answeredBy: { kind: 'relay', client: 'x'.repeat(200) } },
    ],
  }]);
  assert.deepEqual(answer.toolTrace[0], { line: 'Ran npm test', tool: 'shell_execute', answeredBy: { kind: 'relay', client: 'iPhone' } });
  assert.deepEqual(answer.toolTrace[1], { line: 'Ran ls', tool: 'shell_execute' });
  assert.equal(answer.toolTrace[2].answeredBy.client.length, 64, 'the name is bounded');
  assert.deepEqual(normalizeLoadedMessages([answer])[0].toolTrace[0].answeredBy, { kind: 'relay', client: 'iPhone' });
});

test('a turn\'s duration and its stop are stored and loaded; anything else in their place is dropped (#1254)', () => {
  const stored = sanitizeChatMessagesForStore([
    { role: 'user', content: 'Hi', durationMs: 5 },
    { role: 'assistant', content: 'One', durationMs: 4200.4 },
    { role: 'assistant', content: 'Two', durationMs: 900, stopped: true },
    { role: 'assistant', content: 'Three', durationMs: -1, stopped: 'yes' },
    { role: 'assistant', content: 'Four', durationMs: '12' },
    { role: 'assistant', content: 'Five', durationMs: Number.NaN },
  ]);
  assert.deepEqual(stored.map((m) => [m.content, m.durationMs, m.stopped]), [
    ['Hi', undefined, undefined],
    ['One', 4200, undefined],
    ['Two', 900, true],
    ['Three', undefined, undefined],
    ['Four', undefined, undefined],
    ['Five', undefined, undefined],
  ]);
  const loaded = normalizeLoadedMessages([...stored, { role: 'assistant', content: 'Before #1254' }]);
  assert.deepEqual(loaded.slice(1).map((m) => [m.content, m.durationMs, m.stopped]), [
    ['One', 4200, undefined],
    ['Two', 900, true],
    ['Three', undefined, undefined],
    ['Four', undefined, undefined],
    ['Five', undefined, undefined],
    ['Before #1254', undefined, undefined],
  ]);
});

test('what view_image showed stays on its step as references, never as image data (#1478)', () => {
  const file = `${'c'.repeat(64)}.png`;
  const [answer] = sanitizeChatMessagesForStore([{
    role: 'assistant',
    content: '',
    toolTrace: [{
      line: 'Image shots/page.png viewed',
      tool: 'view_image',
      category: 'view',
      images: [
        { kind: 'image', mediaType: 'image/png', path: 'shots/page.png', file, width: 323, height: 1568, region: { x: 0, y: 0, width: 1440, height: 7000 }, dataBase64: 'AAAA' },
        { kind: 'image', mediaType: 'image/png', path: 'x.png', file: '../../etc/passwd' },
        { kind: 'image', mediaType: 'text/html', path: 'y.png' },
      ],
    }],
  }]);
  assert.deepEqual(answer.toolTrace[0].images, [
    { kind: 'image', mediaType: 'image/png', path: 'shots/page.png', file, width: 323, height: 1568, region: { x: 0, y: 0, width: 1440, height: 7000 } },
    { kind: 'image', mediaType: 'image/png', path: 'x.png' },
  ]);
  assert.deepEqual(normalizeLoadedMessages([answer])[0].toolTrace[0].images, answer.toolTrace[0].images);
});
