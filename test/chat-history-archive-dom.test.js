// The archive (#1508) in the history column, on the real DOM: the box
// between the bookmark and the bin, which archives in one click without a
// question, and the dialog behind *Archive* in the header, which gives a
// chat back.

const test = require('node:test');
const assert = require('node:assert/strict');
const { importRenderer, setupRendererDom, flush } = require('./helpers/dom.js');

const WS = '/work/garden';
const SESSIONS = [
  { id: 'live', title: 'Fix the flaky test', updatedAt: 30, workspaceRoot: WS },
  { id: 'other', title: 'Plan the release', updatedAt: 20, workspaceRoot: WS },
];
const ARCHIVED = [
  { id: 'old', title: 'Watering schedule', updatedAt: 9, workspaceRoot: WS },
  { id: 'older', title: 'Order list', updatedAt: 8, workspaceRoot: WS },
];
const LIMITS = { folder: { count: 2, max: 200 }, overall: { count: 4, max: 2000, reached: false } };

async function setup(t, { locale = 'en', setChatArchived, getArchivedChats, currentChatId = 'chat-elsewhere' } = {}) {
  const dom = setupRendererDom();
  t.after(() => dom.cleanup?.());
  const { initChatHistoryPanel } = await importRenderer('components', 'ChatHistoryPanel.js');
  const { appStore } = await importRenderer('state', 'store.js');
  const { setLocale } = await importRenderer('i18n.js');
  setLocale(locale);

  const state = {
    sessions: SESSIONS.map((s) => ({ ...s })),
    archived: ARCHIVED.map((s) => ({ ...s })),
  };
  const calls = [];
  appStore.currentChatId = currentChatId;
  appStore.chatMessages = [];
  appStore.rootPath = WS;

  const panel = initChatHistoryPanel({
    api: {
      getChatHistory: async () => ({ sessions: state.sessions, orphaned: [], activeChatId: null, workspaceRoot: WS, limits: LIMITS }),
      setActiveChatId: async () => ({ ok: true }),
      setUIPrefs: async () => ({ ok: true }),
      getChatSession: async () => ({ session: null }),
      setChatKeep: async () => ({ ok: true, keep: true }),
      getArchivedChats: getArchivedChats || (async () => {
        calls.push(['listArchived']);
        return { sessions: state.archived, workspaceRoot: WS };
      }),
      setChatArchived: setChatArchived || (async (id, archived) => {
        calls.push(['archive', id, archived]);
        if (archived) {
          const moved = state.sessions.filter((s) => s.id === id);
          state.sessions = state.sessions.filter((s) => s.id !== id);
          state.archived.push(...moved);
        } else {
          const moved = state.archived.filter((s) => s.id === id);
          state.archived = state.archived.filter((s) => s.id !== id);
          state.sessions.push(...moved);
        }
        return { ok: true, archived };
      }),
    },
    appStore,
    stopChatVoiceListening: () => {},
    renderChatMessages: () => {},
    updateChatChrome: () => {},
    onInputChanged: () => {},
    setChatTokenUsage: () => {},
    resetChatTokenUsage: () => {},
    seedGreetingIfWorkspace: () => {},
    onNewChatStarted: async () => {},
    activateChatSession: async () => {},
  });
  await panel.renderHistoryList();
  const document = dom.document;
  const row = (id) => document.querySelector(`.chat-history-row[data-chat-id="${id}"]`);
  return {
    document,
    appStore,
    calls,
    panel,
    row,
    rows: () => [...document.querySelectorAll('.chat-history-row[data-chat-id]')].map((el) => el.dataset.chatId),
    archiveButton: (id) => row(id).querySelector('.chat-history-row-archive'),
    status: () => document.getElementById('chat-history-status').textContent,
    modal: () => document.getElementById('modal-chat-archive'),
    archiveRows: () => [...document.querySelectorAll('.chat-archive-row')].map((el) => el.dataset.chatId),
    restore: (id) => document.querySelector(`.chat-archive-row[data-chat-id="${id}"] .chat-archive-row-restore`),
    dialogStatus: () => document.getElementById('modal-chat-archive-status').textContent,
  };
}

test('the box sits between the bookmark and the bin, and is named', async (t) => {
  const { row, archiveButton } = await setup(t);
  const buttons = [...row('live').children].map((el) => el.className);
  assert.deepEqual(buttons, [
    'chat-history-row-main',
    'chat-history-row-keep',
    'chat-history-row-archive',
    'chat-history-row-delete',
  ]);
  assert.equal(archiveButton('live').getAttribute('aria-label'), 'Archive chat');
  assert.match(archiveButton('live').title, /back from the archive/);
});

test('one click archives, without a question, and the row goes', async (t) => {
  const { archiveButton, calls, rows, status, appStore, document } = await setup(t);
  archiveButton('live').click();
  await flush();
  assert.deepEqual(calls, [['archive', 'live', true]]);
  assert.equal(document.querySelector('.chat-history-row-confirm'), null, 'nothing is asked');
  assert.deepEqual(rows(), ['other']);
  assert.equal(status(), '“Fix the flaky test” is archived.');
  assert.equal(appStore.currentChatId, 'chat-elsewhere', 'the row did not open the chat');
});

test('archiving the chat on screen puts an empty new chat in its place', async (t) => {
  const { archiveButton, appStore } = await setup(t, { currentChatId: 'live' });
  archiveButton('live').click();
  await flush();
  assert.notEqual(appStore.currentChatId, 'live');
  assert.deepEqual(appStore.chatMessages, []);
});

test('a chat that could not be archived stays in the list, and the status line says so', async (t) => {
  const { archiveButton, rows, status } = await setup(t, { setChatArchived: async () => ({ ok: false }) });
  archiveButton('live').click();
  await flush();
  assert.deepEqual(rows(), ['live', 'other']);
  assert.equal(status(), 'The chat could not be archived.');
});

test('the header button opens the dialog with the archived chats, newest first', async (t) => {
  const { panel, modal, archiveRows, document } = await setup(t);
  assert.ok(modal().classList.contains('hidden'));
  await panel.openArchive();
  await flush();
  assert.equal(modal().classList.contains('hidden'), false);
  assert.deepEqual(archiveRows(), ['old', 'older']);
  const dialog = modal().querySelector('.chat-archive-dialog');
  assert.equal(dialog.getAttribute('role'), 'dialog');
  assert.equal(dialog.getAttribute('aria-modal'), 'true');
  assert.equal(document.getElementById('modal-chat-archive-empty').classList.contains('hidden'), true);
});

test('restore takes the chat out of the archive and back into the column', async (t) => {
  const { panel, restore, archiveRows, rows, dialogStatus, calls } = await setup(t);
  await panel.openArchive();
  await flush();
  restore('old').click();
  await flush();
  await flush();
  assert.deepEqual(calls.at(-1), ['archive', 'old', false]);
  assert.deepEqual(archiveRows(), ['older']);
  assert.equal(dialogStatus(), '“Watering schedule” is back in the history.');
  assert.deepEqual(rows().sort(), ['live', 'old', 'other']);
});

test('an empty archive says so, and a restore that failed says so too', async (t) => {
  const { panel, document } = await setup(t, { getArchivedChats: async () => ({ sessions: [], workspaceRoot: WS }) });
  await panel.openArchive();
  await flush();
  assert.equal(document.getElementById('modal-chat-archive-empty').classList.contains('hidden'), false);
  assert.deepEqual([...document.querySelectorAll('.chat-archive-row')], []);
});

test('a restore that main refused leaves the row where it is', async (t) => {
  const { panel, restore, archiveRows, dialogStatus } = await setup(t, { setChatArchived: async () => ({ ok: false }) });
  await panel.openArchive();
  await flush();
  restore('old').click();
  await flush();
  assert.deepEqual(archiveRows(), ['old', 'older']);
  assert.equal(dialogStatus(), 'The chat could not be restored.');
});

test('an archive that could not be read says so instead of listing nothing quietly', async (t) => {
  const { panel, dialogStatus } = await setup(t, { getArchivedChats: async () => { throw new Error('nope'); } });
  await panel.openArchive();
  await flush();
  assert.equal(dialogStatus(), 'The archive could not be read.');
});

test('Escape closes the dialog and gives the focus back', async (t) => {
  const { panel, modal, document } = await setup(t);
  const opener = document.getElementById('btn-chat-archive');
  opener.focus();
  opener.click();
  await flush();
  assert.equal(modal().classList.contains('hidden'), false);
  modal().dispatchEvent(new document.defaultView.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await flush();
  assert.equal(modal().classList.contains('hidden'), true);
  assert.equal(document.activeElement, opener);
  assert.ok(panel);
});

test('the German words are there too', async (t) => {
  const { archiveButton, status, panel, document } = await setup(t, { locale: 'de' });
  assert.equal(archiveButton('live').getAttribute('aria-label'), 'Chat archivieren');
  archiveButton('live').click();
  await flush();
  assert.equal(status(), '„Fix the flaky test“ ist archiviert.');
  await panel.openArchive();
  await flush();
  assert.equal(document.querySelector('.chat-archive-row-restore').textContent, 'Zurückholen');
});
