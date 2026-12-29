// The approval card as a component (CR-B13-05, #600): the click or key that
// becomes a permission decision. The view model has tests of its own
// (tool-approval-view.test.js); this file holds the wiring — one decision per
// request, a failed answer, Escape (CR-B13-02), background chats (#320), the
// outcome and the focus (CR-B13-03), a language change (#290) and invisible
// characters (CR-B13-01).
//
// happy-dom has no layout: `getClientRects()` returns a rectangle for every
// element, hidden or not. The card asks it whether an overlay is open and
// whether the card can be seen, so the tests lay out by the classes and
// attributes that hide things in the real stylesheet.

const test = require('node:test');
const assert = require('node:assert/strict');
const { setupRendererDom, importRenderer, focusFixup: fixup } = require('./helpers/dom.js');

const RLO = String.fromCodePoint(0x202e);
const LRI = String.fromCodePoint(0x2066);
const PDI = String.fromCodePoint(0x2069);
const PDF = String.fromCodePoint(0x202c);

function layoutByClasses(window) {
  const proto = window.Element.prototype;
  const original = proto.getClientRects;
  proto.getClientRects = function getClientRects() {
    if (!this.isConnected) return [];
    for (let node = this; node; node = node.parentElement) {
      if (node.hidden || node.classList.contains('hidden')) return [];
      if (node.id === 'chat-panel' && node.ownerDocument.getElementById('app')?.classList.contains('app--no-chat')) return [];
    }
    return [{ x: 0, y: 0, width: 10, height: 10 }];
  };
  return () => { proto.getClientRects = original; };
}

function dto(requestId, patch = {}) {
  return {
    contractVersion: 1,
    requestId,
    chatId: 'chat-a',
    tool: 'edit_file',
    riskClasses: ['write'],
    targets: [{ path: 'src/config.js', kind: 'file', exists: true, sensitive: false }],
    reason: 'In “Smart” mode, file changes need an approval.',
    mode: 'smart',
    sessionAllowed: false,
    ...patch,
  };
}

/** A frame in Chromium: see `focusFixup` in the helper (CR-B13-03). */
function focusFixup() {
  fixup(document, { isLaidOut: (node) => node.getClientRects().length > 0 });
}

const settle = async () => {
  focusFixup();
  await new Promise((resolve) => setTimeout(resolve, 0));
  focusFixup();
};

/** The card component over a stand-in API; `respond` decides each answer. */
async function mountCards({ respond = async () => ({ ok: true }), currentChatId = 'chat-a' } = {}) {
  const { initToolApprovalCards } = await importRenderer('components', 'ToolApprovalCard.js');
  const calls = [];
  const handlers = {};
  const api = {
    onToolApprovalRequest: (fn) => { handlers.request = fn; },
    onToolApprovalResolved: (fn) => { handlers.resolved = fn; },
    respondToolApproval: async (requestId, response, extra) => {
      calls.push(extra ? [requestId, response, extra] : [requestId, response]);
      return respond(requestId, response);
    },
  };
  const appStore = { currentChatId, chatRuns: new Map() };
  const messages = document.getElementById('chat-messages');
  const bubble = document.createElement('li');
  bubble.className = 'chat-msg assistant';
  messages.appendChild(bubble);
  const cards = initToolApprovalCards({ api, appStore });
  return {
    cards,
    calls,
    appStore,
    bubble,
    request: (value) => handlers.request(value),
    resolve: (payload) => handlers.resolved(payload),
  };
}

function card(id) {
  return document.querySelector(`.chat-approval-card[data-request-id="${id}"]`);
}

function button(id, response) {
  return card(id).querySelector(`.chat-approval-card__actions button[data-response="${response}"]`);
}

function escapeOn(target) {
  const event = new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
  target.dispatchEvent(event);
  return event;
}

function withDom(fn) {
  return async () => {
    const dom = setupRendererDom();
    const restore = layoutByClasses(dom.window);
    try {
      await fn(dom);
    } finally {
      restore();
      dom.cleanup();
    }
  };
}

test('one decision per request: a second click while it is sent sends nothing', withDom(async () => {
  let release;
  const page = await mountCards({ respond: () => new Promise((resolve) => { release = resolve; }) });
  page.request(dto('r1'));
  button('r1', 'allow-once').click();
  button('r1', 'deny').click();
  button('r1', 'allow-once').click();
  assert.deepEqual(page.calls, [['r1', 'allow-once']]);
  assert.equal(card('r1').querySelector('.chat-approval-card__status').textContent, 'Passing the decision on …');
  assert.equal([...card('r1').querySelectorAll('.chat-approval-card__actions button')].every((b) => b.disabled), true);
  release({ ok: true });
  await settle();
  // The answer was taken; the outcome comes as a push from main.
  page.resolve({ requestId: 'r1', response: 'allow-once' });
  assert.equal(card('r1').dataset.state, 'allowed');
  assert.equal(card('r1').querySelector('.chat-approval-card__actions').hidden, true);
  assert.match(card('r1').querySelector('.chat-approval-card__result').textContent, /^Allowed once/);
  assert.equal(card('r1').querySelector('.chat-approval-card__status').textContent, 'Allowed once.');
}));

test('a decision by keyboard keeps the focus on the card, not at the top of the window', withDom(async () => {
  const page = await mountCards();
  page.request(dto('r1'));
  const once = button('r1', 'allow-once');
  once.focus();
  once.click();
  focusFixup();
  // The card takes the focus before its buttons are disabled (CR-B13-03).
  assert.equal(document.activeElement === card('r1'), true);
  await settle();
  page.resolve({ requestId: 'r1', response: 'allow-once' });
  focusFixup();
  // Folded, the card's one line takes it: the button that opens it again.
  assert.equal(document.activeElement === card('r1').querySelector('.chat-approval-card__toggle'), true);
  assert.equal(card('r1').tabIndex, -1);
}));

test('a decided card folds to one line that names the decision and the question, and opens again', withDom(async () => {
  const page = await mountCards();
  page.request(dto('r1'));
  assert.equal(card('r1').querySelector('.chat-approval-card__toggle'), null, 'an open request does not fold');
  page.resolve({ requestId: 'r1', response: 'deny' });
  const toggle = card('r1').querySelector('.chat-approval-card__toggle');
  const body = card('r1').querySelector('.chat-approval-card__body');
  assert.equal(card('r1').firstElementChild === toggle, true);
  assert.equal(card('r1').classList.contains('chat-approval-card--folded'), true);
  assert.equal(toggle.getAttribute('aria-expanded'), 'false');
  assert.equal(toggle.getAttribute('aria-controls'), body.id);
  assert.equal(body.hidden, true);
  assert.equal(toggle.querySelector('.chat-approval-card__toggle-label').textContent, 'Denied');
  const line = toggle.querySelector('.chat-approval-card__toggle-headline');
  assert.match(line.textContent, /src\/config\.js/);
  assert.equal(line.querySelectorAll('[id]').length, 0, 'the copied headline carries no ids');
  // Everything the card said stays in the fold, the result included.
  assert.equal(body.contains(card('r1').querySelector('.chat-approval-card__facts')), true);
  assert.match(body.querySelector('.chat-approval-card__result').textContent, /^Denied/);
  // The status line stays outside, for the screen reader only.
  const status = card('r1').querySelector('.chat-approval-card__status');
  assert.equal(body.contains(status), false);
  assert.equal(status.classList.contains('sr-only'), true);
  assert.equal(status.textContent, 'Denied.');

  toggle.click();
  assert.equal(toggle.getAttribute('aria-expanded'), 'true');
  assert.equal(body.hidden, false);
  assert.equal(card('r1').classList.contains('chat-approval-card--folded'), false);
  toggle.click();
  assert.equal(body.hidden, true);
}));

test('a card answered on the phone says so next to the decision, folded and open (#1197)', withDom(async () => {
  const page = await mountCards();
  page.request(dto('r1'));
  page.request(dto('r2'));
  page.resolve({ requestId: 'r1', response: 'allow-once', by: { kind: 'relay', client: 'iPhone' } });
  page.resolve({ requestId: 'r2', response: 'deny' });
  const toggle = card('r1').querySelector('.chat-approval-card__toggle');
  const tag = toggle.querySelector('.chat-origin-tag');
  assert.ok(tag, 'the folded line carries the phone');
  assert.equal(toggle.querySelector('.chat-approval-card__toggle-label').nextElementSibling, tag, 'right after the decision');
  assert.equal(tag.querySelector('.chat-origin-tag__name').textContent, 'iPhone');
  assert.match(toggle.textContent, /Answered on iPhone/, 'the button\'s name says it to a screen reader');
  assert.ok(card('r1').querySelector('.chat-approval-card__result .chat-origin-tag'), 'and the open card too');
  assert.equal(card('r2').querySelector('.chat-origin-tag'), null, 'an answer at the desk leaves no mark');
}));

test('an opened decided card stays open across a language change (#290)', withDom(async () => {
  const { setLocale } = await importRenderer('i18n.js');
  const page = await mountCards();
  page.request(dto('r1'));
  page.resolve({ requestId: 'r1', response: 'allow-once' });
  card('r1').querySelector('.chat-approval-card__toggle').click();
  try {
    setLocale('de');
    const toggle = card('r1').querySelector('.chat-approval-card__toggle');
    assert.equal(toggle.getAttribute('aria-expanded'), 'true');
    assert.equal(card('r1').querySelector('.chat-approval-card__body').hidden, false);
    assert.equal(toggle.querySelector('.chat-approval-card__toggle-label').textContent, 'Einmal erlaubt');
    assert.equal(card('r1').querySelectorAll('.chat-approval-card__toggle').length, 1);
  } finally {
    setLocale('en');
  }
}));

test('a failed answer gives the buttons back, says why, and the focus returns to the button', withDom(async () => {
  const page = await mountCards({ respond: async () => ({ ok: false, error: 'the request belongs to another window' }) });
  page.request(dto('r1'));
  button('r1', 'deny').focus();
  button('r1', 'deny').click();
  await settle();
  assert.equal(button('r1', 'deny').disabled, false);
  assert.equal(button('r1', 'allow-once').disabled, false);
  assert.equal(
    card('r1').querySelector('.chat-approval-card__status').textContent,
    'Answer not accepted: the request belongs to another window. You can decide again.',
  );
  assert.equal(document.activeElement === button('r1', 'deny'), true);
  // And it can be answered again.
  button('r1', 'allow-once').click();
  await settle();
  assert.equal(page.calls.length, 2);
}));

test('an answer that fails after the request expired leaves the card resolved', withDom(async () => {
  let release;
  const page = await mountCards({ respond: () => new Promise((resolve) => { release = resolve; }) });
  page.request(dto('r1'));
  button('r1', 'allow-once').click();
  page.resolve({ requestId: 'r1', invalidated: true, reason: 'request_invalidated' });
  release({ ok: false, error: 'there is no open request with this ID' });
  await settle();
  assert.equal(card('r1').dataset.state, 'invalidated');
  assert.equal(card('r1').querySelector('.chat-approval-card__actions').hidden, true);
  assert.doesNotMatch(card('r1').querySelector('.chat-approval-card__status').textContent, /not accepted/);
}));

test('a cancelled "always" dialog leaves the card open without an error line (#121)', withDom(async () => {
  const page = await mountCards({
    respond: async () => ({ error: { key: 'approval.error.alwaysNotConfirmed' }, code: 'cancelled' }),
  });
  page.request(dto('r1', {
    tool: 'shell_execute',
    riskClasses: ['execute'],
    targets: [],
    alwaysAllowed: true,
    preview: { kind: 'shell', text: 'gh pr list', shell: 'zsh', cwd: '/work' },
  }));
  button('r1', 'allow-always').focus();
  button('r1', 'allow-always').click();
  await settle();
  assert.equal(card('r1').dataset.state, 'pending');
  assert.equal(button('r1', 'allow-always').disabled, false);
  assert.equal(card('r1').querySelector('.chat-approval-card__status').textContent, 'Waiting for your decision. Esc denies.');
  assert.equal(document.activeElement === button('r1', 'allow-always'), true);
}));

test('Esc denies the oldest visible card of the chat on screen, from the composer or from nowhere', withDom(async () => {
  const page = await mountCards();
  page.request(dto('r1'));
  page.request(dto('r2'));
  const input = document.getElementById('chat-input');
  input.focus();
  const first = escapeOn(input);
  assert.equal(first.defaultPrevented, true);
  assert.deepEqual(page.calls, [['r1', 'deny']]);
  input.blur();
  escapeOn(document.body);
  assert.deepEqual(page.calls, [['r1', 'deny'], ['r2', 'deny']]);
}));

test('Esc leaves the card of a chat in the background alone (#320)', withDom(async () => {
  const page = await mountCards();
  page.request(dto('r1', { chatId: 'chat-b' }));
  assert.equal(card('r1') === null, true, 'not mounted while its chat is not on screen');
  escapeOn(document.body);
  assert.deepEqual(page.calls, []);
}));

test('Esc is left to an open overlay, the composer\'s completions and other fields (CR-B13-02)', withDom(async () => {
  const page = await mountCards();
  page.request(dto('r1'));
  const input = document.getElementById('chat-input');

  // The skill menu (`/`) and the mention menu (`@`) are listboxes.
  for (const id of ['chat-skill-menu', 'chat-mention-menu']) {
    const menu = document.getElementById(id);
    menu.classList.remove('hidden');
    let composerSaw = false;
    const listener = (e) => { if (e.key === 'Escape') composerSaw = true; };
    input.addEventListener('keydown', listener);
    input.focus();
    const event = escapeOn(input);
    input.removeEventListener('keydown', listener);
    menu.classList.add('hidden');
    assert.deepEqual(page.calls, [], `${id}: no denial`);
    assert.equal(event.defaultPrevented, false, `${id}: the key goes on`);
    assert.equal(composerSaw, true, `${id}: the composer's own handler gets the key`);
  }

  // Settings open above the chat.
  document.getElementById('modal-settings').classList.remove('hidden');
  escapeOn(document.body);
  document.getElementById('modal-settings').classList.add('hidden');
  assert.deepEqual(page.calls, []);

  // A field of its own — the PDF page number, a rename, a search.
  const field = document.createElement('input');
  document.getElementById('content-pane')?.appendChild(field) || document.body.appendChild(field);
  field.focus();
  escapeOn(field);
  assert.deepEqual(page.calls, []);
  assert.equal(card('r1').dataset.state, 'pending');
}));

test('Esc does not deny a card while the chat column is switched off (CR-B13-02)', withDom(async () => {
  const page = await mountCards();
  page.request(dto('r1'));
  document.getElementById('app').classList.add('app--no-chat');
  escapeOn(document.body);
  assert.deepEqual(page.calls, []);
  document.getElementById('app').classList.remove('app--no-chat');
  escapeOn(document.body);
  assert.deepEqual(page.calls, [['r1', 'deny']]);
}));

test('a background chat\'s card waits for its message, and leaves with its chat (#320)', withDom(async () => {
  const page = await mountCards();
  const message = { id: 'm-b' };
  page.cards.beginRun('chat-b', message);
  page.request(dto('r1', { chatId: 'chat-b' }));
  assert.equal(card('r1') === null, true);
  assert.deepEqual([...page.cards.pendingChatIds()], ['chat-b']);

  // The user opens chat B: its message is drawn and the card mounted into it.
  page.appStore.currentChatId = 'chat-b';
  const bubble = document.createElement('li');
  bubble.className = 'chat-msg assistant';
  document.getElementById('chat-messages').appendChild(bubble);
  page.cards.mount(bubble, message);
  assert.ok(bubble.contains(card('r1')));
  page.cards.mount(page.bubble, { id: 'other' });
  assert.ok(bubble.contains(card('r1')), 'another message does not take it');

  // Chat B is left and has nothing running: its cards go.
  page.cards.retainChats(['chat-a']);
  assert.equal(card('r1') === null, true);
  assert.equal(page.cards.pendingCount(), 0);
}));

test('a decided card stays with its message when the next run begins, and the new run\'s cards go to the new one', withDom(async () => {
  const page = await mountCards();
  const first = { id: 'm-1' };
  page.cards.beginRun('chat-a', first);
  page.request(dto('r1'));
  page.resolve({ requestId: 'r1', response: 'allow-once' });
  assert.ok(card('r1').classList.contains('chat-approval-card--folded'));

  // The follow-up question: a new run, and the list drawn again from scratch.
  const second = { id: 'm-2' };
  page.cards.beginRun('chat-a', second);
  const messages = document.getElementById('chat-messages');
  const [bubble1, bubble2] = [first, second].map(() => {
    const bubble = document.createElement('li');
    bubble.className = 'chat-msg assistant';
    return bubble;
  });
  messages.replaceChildren(bubble1, bubble2);
  page.cards.mount(bubble1, first);
  page.cards.mount(bubble2, second);
  assert.ok(bubble1.contains(card('r1')), 'still where it was asked');
  assert.ok(card('r1').classList.contains('chat-approval-card--folded'), 'and still folded');

  page.request(dto('r2'));
  assert.ok(bubble2.contains(card('r2')));
  page.cards.mount(bubble1, first);
  assert.ok(bubble2.contains(card('r2')), 'the earlier message does not take it');
}));

test('"cancelled" only for a run stopped here; otherwise an expiry says why', withDom(async () => {
  const page = await mountCards();
  page.request(dto('r1'));
  page.appStore.chatRuns.set('chat-a', { aborted: true });
  page.resolve({ requestId: 'r1', invalidated: true, reason: 'request_invalidated' });
  assert.equal(card('r1').dataset.state, 'cancelled');
  assert.match(card('r1').querySelector('.chat-approval-card__result').textContent, /^Run cancelled/);

  page.request(dto('r2'));
  page.appStore.chatRuns.set('chat-a', { aborted: false });
  page.resolve({ requestId: 'r2', invalidated: true, reason: 'request_invalidated' });
  assert.equal(card('r2').dataset.state, 'invalidated');
  assert.match(card('r2').querySelector('.chat-approval-card__result').textContent, /^Request expired/);

  // A second resolution, or one for a request nobody knows, changes nothing.
  page.resolve({ requestId: 'r2', response: 'allow-once' });
  page.resolve({ requestId: 'unknown', response: 'allow-once' });
  assert.equal(card('r2').dataset.state, 'invalidated');
}));

test('a language change rebuilds an open card, keeps a decision on its way locked, and keeps the focus (#290)', withDom(async () => {
  const { setLocale } = await importRenderer('i18n.js');
  let release;
  const page = await mountCards({ respond: () => new Promise((resolve) => { release = resolve; }) });
  page.request(dto('r1'));
  page.request(dto('r2'));
  button('r1', 'allow-once').click();
  button('r2', 'deny').focus();
  try {
    setLocale('de');
    assert.equal(card('r1').querySelector('.chat-approval-card__title').textContent, 'Änderung bestätigen');
    assert.equal(button('r1', 'allow-once').disabled, true, 'the decision on its way stays locked');
    assert.equal(card('r1').querySelector('.chat-approval-card__status').textContent, 'Entscheidung wird übermittelt …');
    assert.equal(button('r2', 'deny').disabled, false);
    assert.equal(document.activeElement === button('r2', 'deny'), true, 'the focus follows into the new card');
  } finally {
    setLocale('en');
    release({ ok: true });
  }
}));

test('invisible characters are marked where they sit and named above the preview (CR-B13-01)', withDom(async () => {
  const page = await mountCards();
  const command = `echo safe ${RLO}${LRI}; echo PWNED ${PDI} ${LRI}#${PDI}${PDF}`;
  page.request(dto('r1', {
    tool: 'shell_execute',
    riskClasses: ['execute'],
    targets: [],
    alwaysUnavailableReason: 'not-simple',
    preview: { kind: 'shell', text: command, shell: 'zsh', cwd: '/work' },
  }));
  const preview = card('r1').querySelector('.chat-approval-card__preview-text');
  assert.equal(preview.textContent, 'echo safe ⟨U+202E⟩⟨U+2066⟩; echo PWNED ⟨U+2069⟩ ⟨U+2066⟩#⟨U+2069⟩⟨U+202C⟩');
  const warning = card('r1').querySelector('.chat-approval-card__warning--invisible');
  assert.ok(warning, 'the card says so');
  assert.match(warning.textContent, /^Careful: This call contains 6 invisible characters/);
  // The warning comes before the preview it is about.
  assert.equal(warning.compareDocumentPosition(preview) & window.Node.DOCUMENT_POSITION_FOLLOWING, window.Node.DOCUMENT_POSITION_FOLLOWING);

  page.request(dto('r2', { targets: [{ path: `invoice${RLO}fdp.exe`, kind: 'file', exists: false, sensitive: false }] }));
  assert.equal(card('r2').querySelector('.chat-approval-card__targets code').textContent, 'invoice⟨U+202E⟩fdp.exe');
  assert.match(card('r2').querySelector('.chat-approval-card__headline').textContent, /invoice⟨U\+202E⟩fdp\.exe/);

  page.request(dto('r3'));
  assert.equal(card('r3').querySelector('.chat-approval-card__warning--invisible') === null, true, 'nothing to say about plain text');
}));

test('cards of two parallel tasks name their task on top, and each answer goes to its own card (#1476)', withDom(async () => {
  const page = await mountCards();
  page.request(dto('r1', { task: 'Check sowing dates', taskId: 'task-a', taskNumber: 1 }));
  page.request(dto('r2', { task: 'Update the bed plan', taskId: 'task-b', taskNumber: 2 }));
  const first = card('r1');
  const second = card('r2');
  assert.equal(first.dataset.taskId, 'task-a');
  assert.equal(second.dataset.taskId, 'task-b');
  const tag = first.firstElementChild;
  assert.ok(tag.classList.contains('chat-approval-card__task'), 'the task comes first');
  assert.equal(tag.querySelector('.chat-approval-card__task-number').textContent, '1');
  assert.equal(tag.querySelector('.chat-approval-card__task-number').getAttribute('aria-hidden'), 'true');
  assert.equal(tag.textContent, '1Task 1: Task “Check sowing dates”');
  // The group is named by its task first, then by its title.
  const [tagId, titleId] = first.getAttribute('aria-labelledby').split(' ');
  assert.equal(tagId, tag.id);
  assert.equal(document.getElementById(titleId).classList.contains('chat-approval-card__title'), true);
  assert.equal(second.querySelector('.chat-approval-card__task-number').textContent, '2');
  // The old "From task" line is gone: the tag says it.
  assert.ok(![...first.querySelectorAll('dt')].some((dt) => /task/i.test(dt.textContent)));

  button('r2', 'allow-once').click();
  await settle();
  assert.deepEqual(page.calls, [['r2', 'allow-once']]);
  page.resolve({ requestId: 'r2', response: 'allow-once' });
  assert.equal(card('r2').dataset.state, 'allowed');
  assert.equal(card('r1').dataset.state, 'pending', 'the other task still waits');
}));

test('a card of a single task names it without a number, in German too (#1476)', withDom(async () => {
  const i18n = await importRenderer('', 'i18n.js');
  i18n.setLocale('de');
  const page = await mountCards();
  page.request(dto('r1', { task: 'Tests laufen lassen', taskId: 'task-a' }));
  const tag = card('r1').querySelector('.chat-approval-card__task');
  assert.equal(tag.querySelector('.chat-approval-card__task-number'), null);
  assert.equal(tag.textContent, 'Aufgabe „Tests laufen lassen“');
  i18n.setLocale('en');
}));

test('a card stays at the group of its step when the answer goes on with new text and steps (#1488)', withDom(async () => {
  const page = await mountCards();
  const message = { id: 'm-1', toolTrace: [{ line: 'Editing', tool: 'edit_file', lead: 'I change the config.' }] };
  page.cards.beginRun('chat-a', message);
  page.request(dto('r1'));
  page.resolve({ requestId: 'r1', response: 'allow-once' });

  // The model writes on and runs another step: the answer is drawn again
  // with the first group above, in a segment of its own.
  message.toolTrace.push({ line: 'Reading', tool: 'read_file', lead: 'Now I check it.' });
  const bubble = document.createElement('li');
  bubble.className = 'chat-msg assistant';
  const history = document.createElement('div');
  history.className = 'chat-turn-history';
  const segment = document.createElement('div');
  segment.className = 'chat-turn-segment';
  segment.dataset.turnGroup = '0';
  history.append(segment);
  const log = document.createElement('details');
  log.className = 'chat-tool-log';
  const text = document.createElement('div');
  text.className = 'chat-md';
  bubble.append(history, log, text);
  document.getElementById('chat-messages').replaceChildren(bubble);
  page.cards.mount(bubble, message);
  assert.ok(segment.contains(card('r1')), 'with the first group, not under the last');

  // A card of the step now running goes under the answer's own log.
  page.request(dto('r2'));
  assert.equal(card('r2').parentElement, bubble.querySelector(':scope > .chat-approval-cards'));
  assert.equal(card('r2').parentElement.nextElementSibling, text, 'above the text');
}));

const mcpDto = (id, patch = {}) => dto(id, {
  tool: 'mcp__desk__add_comment', riskClasses: ['external', 'write'], targets: [],
  readOnlyOffer: { server: 'Desk', off: 19, reads: 12 }, ...patch,
});
const lasting = (id) => card(id).querySelector('.chat-approval-card__lasting');

test('an MCP call that may change something has a third answer, set apart, that says what it does (#1685)', withDom(async () => {
  let release;
  const page = await mountCards({ respond: () => new Promise((resolve) => { release = resolve; }) });
  page.request(mcpDto('r1'));
  assert.deepEqual([...card('r1').querySelectorAll('.chat-approval-card__actions button')].map((b) => b.dataset.response), ['allow-once', 'deny'],
    'no dead *for this session* beside it');
  const button = lasting('r1').querySelector('button');
  assert.equal(button.textContent, 'Only read in this workspace');
  const effect = document.getElementById(button.getAttribute('aria-describedby')).textContent;
  assert.match(effect, /Desk/);
  assert.match(effect, /19/);
  assert.match(effect, /12/);

  button.click();
  button.click();
  assert.deepEqual(page.calls, [['r1', 'deny', { readOnlyHere: true }]], 'sent once: it refuses, and it lasts');
  assert.equal(button.disabled, true);
  release({ ok: true });
  await settle();
  page.resolve({ requestId: 'r1', response: 'deny', readOnlyHere: true });
  assert.equal(card('r1').dataset.state, 'denied');
  assert.equal(lasting('r1').hidden, true);
  assert.match(card('r1').querySelector('.chat-approval-card__result').textContent, /Desk/);
  assert.notEqual(card('r1').querySelector('.chat-approval-card__toggle-label').textContent, 'Declined');
}));

test('a plain refusal stays one, and a card without the offer has no third answer (#1685)', withDom(async () => {
  const page = await mountCards();
  page.request(mcpDto('r1'));
  button('r1', 'deny').click();
  await settle();
  page.resolve({ requestId: 'r1', response: 'deny' });
  assert.deepEqual(page.calls, [['r1', 'deny']]);
  assert.doesNotMatch(card('r1').querySelector('.chat-approval-card__result').textContent, /Desk/);
  page.request(mcpDto('r2', { readOnlyOffer: undefined }));
  assert.equal(Boolean(lasting('r2')), false);
}));

test('when the workspace could not be changed the card stays open, and the keyboard goes back to the answer (#1685)', withDom(async () => {
  const page = await mountCards({ respond: async () => ({ ok: false, error: 'not stored' }) });
  page.request(mcpDto('r1'));
  const button = lasting('r1').querySelector('button');
  button.focus();
  button.click();
  await settle();
  assert.equal(card('r1').dataset.state, 'pending');
  assert.equal(button.disabled, false);
  assert.equal(document.activeElement === button, true);
  assert.match(card('r1').querySelector('.chat-approval-card__status').textContent, /not stored/);
}));
