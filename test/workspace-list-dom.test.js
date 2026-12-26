// The list of workspaces (#1680) and the recent-folder chips on the welcome
// page (#638), on the real DOM. What the groups and the search say is in
// `workspace-list-view.test.js`; what main sends in `workspace-list.test.js`;
// keys that depend on a layout in `e2e/workspace-list.test.mjs`.
//
// Nodes are compared as booleans: a failing `assert.equal` on a happy-dom node
// formats the whole DOM graph and hangs.

const test = require('node:test');
const assert = require('node:assert/strict');
const { importRenderer, setupRendererDom, flush } = require('./helpers/dom.js');

// One path of each kind the list has to read the right way round.
const POSIX = '/Users/k/snotra';
const WINDOWS = 'C:\\Users\\x\\repo';
const UNC = '\\\\server\\share\\plans';
const HOUR = 60 * 60 * 1000;

const nameOf = (root) => root.split(/[\\/]/).at(-1);

/** A room as main sends it; the first is the one used last. */
function room(root, index, patch = {}) {
  return {
    root, name: nameOf(root), missing: false, open: false, at: Date.now() - index * HOUR, state: null,
    chat: { id: `chat-${index}`, title: `Chat ${index}`, recap: `You finished part ${index}.`, lastQuestion: `What about part ${index}?`, updatedAt: 1 },
    ...patch,
  };
}

async function setup(t, {
  paths = [POSIX, WINDOWS, UNC], patches = {}, own = {}, chosenFolder = null, workspaceReadiness = null,
  onFolderFound = undefined, removal = null, resetGrants = null, offEverywhere = [], workspaceDialog = undefined,
} = {}) {
  const dom = setupRendererDom();
  t.after(dom.cleanup);
  t.after(() => dom.window.happyDOM.close());
  const { initFileTree } = await importRenderer('components', 'FileTree.js');
  const { appStore } = await importRenderer('state', 'store.js');
  appStore.rootPath = null;
  appStore.activeTreeItem = null;
  appStore.showHiddenFiles = false;

  let history = [...paths];
  const removed = [];
  const activated = [];
  const dialogs = [];
  const opened = [];
  const revealed = [];
  const listeners = [];
  const reads = { list: 0, details: 0 };
  const isGone = (root) => patches[root]?.missing === true;
  const rooms = () => history.map((root) => room(root, paths.indexOf(root), { open: root === appStore.rootPath, ...patches[root] }));
  const answer = () => ({
    paths: history.filter((h) => !isGone(h)),
    entries: history.map((h) => ({ path: h, missing: isGone(h) })),
  });
  const tree = initFileTree({
    api: {
      activateFolder: async (p) => {
        activated.push(p);
        return { ok: true };
      },
      findFolder: async (missing) => {
        dialogs.push(`findFolder ${missing}`);
        return chosenFolder;
      },
      openFolder: async () => {
        dialogs.push('openFolder');
        return chosenFolder;
      },
      getFolderHistory: async () => answer(),
      listWorkspaces: async () => { reads.list += 1; return { ok: true, rooms: rooms() }; },
      getWorkspaceDetails: async () => { reads.details += 1; return { ok: true, rooms: rooms(), own, offEverywhere }; },
      resetWorkspaceSandbox: async (p) => resetGrants(p),
      removeFolderFromHistory: async (p) => {
        if (removal) return removal(p);
        removed.push(p);
        history = history.filter((h) => h !== p);
        return { ok: true, ...answer() };
      },
      readDirectory: async () => ({ entries: [], hidden: 0 }),
      onFsTreeChanged: () => () => {},
      onFsItemDeleted: () => {},
      onChatProgress: (listener) => { listeners.push(listener); },
    },
    appStore,
    onInputChanged() {},
    onWorkspaceChanged() {},
    onProjectOpened() {},
    sendChatMessage() {},
    activeProviderConfigured: () => true,
    revealSidebar: () => revealed.push('sidebar'),
    revealChatPanel: () => revealed.push('chat'),
    openChat: async (id) => { opened.push(id); },
    workspaceReadiness,
    workspaceDialog,
    onFolderFound,
  });
  const settle = async () => { for (let i = 0; i < 8; i += 1) await flush(); };
  await settle();

  const { document } = dom;
  const byId = (id) => document.getElementById(id);
  const options = () => [...byId('rooms-list').querySelectorAll('[role="option"]')];
  return {
    dom, document, tree, appStore, removed, activated, dialogs, opened, revealed, reads, patches, options, byId, settle,
    /** Where the keyboard was before the list opened. */
    button: byId('btn-toggle-sidebar'),
    search: byId('rooms-search'),
    list: byId('rooms-list'),
    preview: byId('rooms-preview'),
    isOpen: () => !byId('modal-workspaces').classList.contains('hidden'),
    /** Whether `el` has the focus, as a boolean (see the note at the top). */
    focused: (el) => document.activeElement === el,
    names: () => options().map((option) => option.querySelector('.room__name-text').textContent),
    /** The folder of the chosen room, as search and list point to it. */
    chosen() {
      const id = byId('rooms-search').getAttribute('aria-activedescendant');
      assert.equal(byId('rooms-list').getAttribute('aria-activedescendant'), id);
      const selected = options().filter((option) => option.getAttribute('aria-selected') === 'true');
      assert.deepEqual(selected.map((option) => option.id), id ? [id] : []);
      return selected[0]?.dataset.root ?? null;
    },
    action: (name) => byId('rooms-preview').querySelector(`[data-action="${name}"]`),
    progress(payload) { for (const listener of listeners) listener(payload); },
    async open() {
      byId('btn-toggle-sidebar').focus();
      tree.openWorkspaceList();
      await settle();
    },
    async type(text) {
      byId('rooms-search').value = text;
      byId('rooms-search').dispatchEvent(new dom.window.Event('input', { bubbles: true }));
      await settle();
    },
    key(target, key) {
      const event = new dom.window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
      target.dispatchEvent(event);
      return event;
    },
  };
}

/** The name `aria-labelledby` gives an element: the texts it points to, one space apart. */
function labelledName(document, el) {
  return (el.getAttribute('aria-labelledby') || '')
    .split(/\s+/)
    .filter(Boolean)
    .map((id) => document.getElementById(id)?.textContent ?? '')
    .filter(Boolean)
    .join(' ');
}

// ── The list ─────────────────────────────────────────────────────────────────

test('the list opens as a dialog with the keyboard in the search and the first room chosen', async (t) => {
  const s = await setup(t);
  await s.open();
  assert.equal(s.isOpen(), true);
  assert.equal(s.focused(s.search), true);
  assert.deepEqual(s.names(), ['snotra', 'repo', 'plans']);
  assert.equal(s.chosen(), POSIX);
  // The row is named by its text; what is no text in it is hidden.
  assert.match(s.options()[0].textContent, /^snotra You finished part 0\. (today|yesterday), /);
  assert.equal(s.options()[0].title, POSIX);
  assert.match(s.preview.textContent, /snotra.*You finished part 0\..*Your last question.*“What about part 0\?”/s);
});

test('up and down choose from the search and stop at the ends; in the list Home and End jump', async (t) => {
  const s = await setup(t);
  await s.open();
  assert.equal(s.key(s.search, 'ArrowDown').defaultPrevented, true);
  assert.equal(s.chosen(), WINDOWS);
  s.key(s.search, 'ArrowDown');
  s.key(s.search, 'ArrowDown');
  assert.equal(s.chosen(), UNC, 'it stops at the last');
  s.key(s.search, 'ArrowUp');
  assert.equal(s.chosen(), WINDOWS);
  s.list.focus();
  s.key(s.list, 'End');
  assert.equal(s.chosen(), UNC);
  s.key(s.list, 'Home');
  assert.equal(s.chosen(), POSIX);
  assert.equal(s.focused(s.list), true, 'the choice moves, not the focus');
});

test('Escape empties a search first, then closes and gives the focus back to the button', async (t) => {
  const s = await setup(t);
  await s.open();
  await s.type('repo');
  assert.deepEqual(s.names(), ['repo']);
  s.key(s.search, 'Escape');
  assert.equal(s.search.value, '');
  assert.equal(s.isOpen(), true);
  assert.equal(s.options().length, 3);
  const event = s.key(s.search, 'Escape');
  assert.equal(event.defaultPrevented, true);
  assert.equal(s.isOpen(), false);
  assert.equal(s.focused(s.button), true);
});

test('Enter opens the chosen folder and the chat its row was about', async (t) => {
  const s = await setup(t);
  await s.open();
  s.key(s.search, 'ArrowDown');
  s.key(s.search, 'Enter');
  await s.settle();
  assert.equal(s.isOpen(), false);
  assert.deepEqual(s.activated, [WINDOWS]);
  assert.equal(s.appStore.rootPath, WINDOWS);
  assert.deepEqual(s.opened, ['chat-1']);
});

test('the open workspace keeps the chat on screen, unless another one there waits for the user', async (t) => {
  const s = await setup(t);
  await s.tree.openProject(POSIX);
  await s.settle();
  await s.open();
  assert.equal(s.chosen(), POSIX);
  s.key(s.search, 'Enter');
  await s.settle();
  assert.deepEqual([s.activated.length, s.opened], [1, []], 'neither switched again nor another chat');
  s.patches[POSIX] = { state: 'waiting' };
  await s.open();
  assert.equal(s.action('enter').textContent, 'Answer');
  s.action('enter').click();
  await s.settle();
  assert.deepEqual(s.opened, ['chat-0']);
});

test('what waits stands before what works, and both before the rest', async (t) => {
  const s = await setup(t, { patches: { [WINDOWS]: { state: 'working' }, [UNC]: { state: 'waiting' } } });
  await s.open();
  assert.deepEqual(s.names(), ['plans', 'repo', 'snotra']);
  const groups = [...s.list.querySelectorAll('[role="group"]')];
  assert.deepEqual(groups.map((group) => labelledName(s.document, group)), ['Now', 'Last 7 days']);
  assert.match(s.options()[0].textContent, /Waiting for you/);
  assert.match(s.options()[1].textContent, /Snotra is working/);
});

test('the sentence, the question and names are text, never markup', async (t) => {
  const evil = '<img src=x onerror=alert(1)> **bold** [link](https://example.org)';
  const s = await setup(t, {
    paths: [POSIX],
    patches: { [POSIX]: { name: evil, chat: { id: 'c', title: evil, recap: evil, lastQuestion: evil, updatedAt: 1 } } },
    own: { [POSIX]: [{ kind: 'skill', name: evil }] },
  });
  await s.open();
  const dialog = s.byId('modal-workspaces');
  assert.equal(dialog.querySelectorAll('img, a, strong').length, 0);
  assert.equal(s.options()[0].querySelector('.room__line').textContent, evil);
  assert.equal(s.preview.querySelector('.room-preview__recap').textContent, evil);
});

test('two folders of one name are told apart by the folder they lie in', async (t) => {
  const s = await setup(t, { paths: ['/work/site', '/private/site', POSIX] });
  await s.open();
  assert.deepEqual(s.options().map((option) => option.querySelector('.room__place')?.textContent ?? null), ['work', 'private', null]);
});

test('without a sentence the last question stands in, without a chat the row says so', async (t) => {
  const s = await setup(t, {
    patches: {
      [POSIX]: { chat: { id: 'c', title: 'A chat', recap: null, lastQuestion: 'Is it all done now?', updatedAt: 1 } },
      [WINDOWS]: { chat: null },
    },
  });
  await s.open();
  const lines = s.options().map((option) => option.querySelector('.room__line').textContent);
  assert.deepEqual(lines.slice(0, 2), ['“Is it all done now?”', 'No chat yet']);
});

// ── Search ───────────────────────────────────────────────────────────────────

test('the search finds by what a workspace has of its own, says so, and announces the number', async (t) => {
  const s = await setup(t, { own: { [UNC]: [{ kind: 'mcp', name: 'ticket-desk' }] } });
  await s.open();
  await s.type('ticket');
  assert.deepEqual(s.names(), ['plans']);
  assert.equal(s.chosen(), UNC, 'the first hit is chosen');
  assert.equal(s.options()[0].querySelector('.room__line').textContent, 'ticket-desk · MCP server');
  assert.equal(s.byId('rooms-status').textContent, '1 workspace found');
});

test('a search without a hit says where it looked and can be cleared', async (t) => {
  const s = await setup(t);
  await s.open();
  await s.type('zzz');
  assert.equal(s.list.hidden, true);
  assert.equal(s.search.getAttribute('aria-expanded'), 'false');
  assert.equal(s.search.hasAttribute('aria-activedescendant'), false);
  assert.match(s.byId('rooms-empty').textContent, /No workspace matches “zzz”/);
  s.key(s.search, 'Enter');
  await s.settle();
  assert.deepEqual(s.activated, []);
  s.byId('rooms-empty').querySelector('button').click();
  assert.equal(s.options().length, 3);
  assert.equal(s.focused(s.search), true);
});

test('left, right, Home, End and Backspace belong to the text while something is typed', async (t) => {
  const s = await setup(t);
  await s.open();
  await s.type('p');
  for (const key of ['ArrowLeft', 'ArrowRight', 'Home', 'End', 'Backspace', 'Delete', ' ']) {
    assert.equal(s.key(s.search, key).defaultPrevented, false, key);
  }
  assert.deepEqual(s.removed, []);
});

// ── Removing ─────────────────────────────────────────────────────────────────

test('Delete in the list takes the room off it, chooses its neighbour and says so', async (t) => {
  const s = await setup(t);
  await s.open();
  s.list.focus();
  s.key(s.list, 'ArrowDown');
  s.key(s.list, 'Delete');
  await s.settle();
  assert.deepEqual(s.removed, [WINDOWS]);
  assert.equal(s.isOpen(), true, 'the list stays for the next one');
  assert.equal(s.chosen(), UNC);
  assert.equal(s.focused(s.list), true);
  assert.equal(s.byId('rooms-status').textContent, 'repo removed from the list');
  const hint = s.byId(s.list.getAttribute('aria-describedby').split(' ').at(-1));
  assert.match(hint.textContent, /Delete or Backspace/);
});

test('the cross of a row and the button of the preview remove; the cross is no stop and no bin (#1669)', async (t) => {
  const s = await setup(t);
  await s.open();
  const cross = s.options()[2].querySelector('.room__remove');
  assert.equal(cross.getAttribute('aria-hidden'), 'true');
  assert.deepEqual([...cross.querySelector('svg').children].map((el) => el.tagName.toLowerCase()), ['line', 'line']);
  cross.dispatchEvent(new s.dom.window.MouseEvent('click', { bubbles: true }));
  await s.settle();
  assert.deepEqual([s.removed, s.activated], [[UNC], []], 'removed, not opened');
  const remove = s.action('remove');
  assert.equal(remove.getAttribute('aria-label'), 'Remove from list: snotra');
  remove.focus();
  remove.click();
  await s.settle();
  assert.deepEqual(s.removed, [UNC, POSIX]);
  assert.equal(s.focused(s.search), true, 'its button went with the room');
});

test('a room whose folder is gone can take its allowances along, and stays when they could not be removed (#1696)', async (t) => {
  const own = { [POSIX]: [{ kind: 'host', name: 'a.example' }], [WINDOWS]: [], [UNC]: [{ kind: 'host', name: 'b.example' }] };
  const asked = [];
  let answer = { ok: false };
  const s = await setup(t, { own, patches: { [UNC]: { missing: true } }, resetGrants: (root) => { asked.push(root); return answer; } });
  await s.open();
  assert.equal(s.action('forget') === null, true, 'the folder is there: its allowances are looked after in the kit');
  s.key(s.search, 'End');
  assert.equal(s.chosen(), UNC);
  s.action('forget').click();
  await s.settle();
  assert.deepEqual([asked, s.removed], [[UNC], []]);
  assert.notEqual(s.byId('rooms-status').textContent, '');
  answer = { ok: true };
  s.action('forget').click();
  await s.settle();
  assert.deepEqual([asked, s.removed], [[UNC, UNC], [UNC]]);
});

test('a room that could not be removed stays', async (t) => {
  const s = await setup(t, { removal: async () => ({ ok: false, paths: [], entries: [] }) });
  await s.open();
  s.action('remove').click();
  await s.settle();
  assert.equal(s.options().length, 3);
  assert.equal(s.byId('rooms-status').textContent, '');
});

// ── Empty, missing, ready ────────────────────────────────────────────────────

test('without a workspace the list says how to get one, and "New workspace…" is there', async (t) => {
  const s = await setup(t, { paths: [], chosenFolder: '/Users/k/other' });
  await s.open();
  assert.match(s.byId('rooms-empty').textContent, /No workspace yet/);
  assert.equal(s.preview.childElementCount, 0);
  s.byId('rooms-open-folder').click();
  await s.settle();
  assert.deepEqual(s.dialogs, ['openFolder']);
  assert.equal(s.isOpen(), false);
  assert.equal(s.appStore.rootPath, '/Users/k/other');
});

test('a cancelled folder dialog opens nothing', async (t) => {
  const s = await setup(t);
  await s.open();
  s.byId('rooms-open-folder').click();
  await s.settle();
  assert.deepEqual([s.dialogs, s.appStore.rootPath], [['openFolder'], null]);
});

test('a folder that has gone says so and offers Find…, which opens the found one (#1585)', async (t) => {
  const found = [];
  const s = await setup(t, {
    patches: { [WINDOWS]: { missing: true } },
    own: { [WINDOWS]: [] },
    chosenFolder: POSIX,
    onFolderFound: (missing, folder) => found.push([missing, folder, s.activated.length]),
  });
  await s.open();
  s.key(s.search, 'ArrowDown');
  assert.equal(s.options()[1].querySelector('.room__state').textContent, 'Folder missing');
  assert.equal(Boolean(s.options()[1].querySelector('.ws-sign--outline, .ws-sign--missing')), true);
  assert.equal(s.action('enter').textContent, 'Find…');
  assert.doesNotMatch(s.preview.textContent, /Everything as in every workspace/, 'nobody could look');
  s.key(s.search, 'Enter');
  await s.settle();
  assert.deepEqual(s.dialogs, [`findFolder ${WINDOWS}`]);
  assert.deepEqual(found, [[WINDOWS, POSIX, 0]], 'told before the found folder opens');
  assert.deepEqual(s.activated, [POSIX]);
});

/** A reader that answers with `counts` and remembers what it was asked. */
function readinessOf(counts) {
  const asked = [];
  return {
    asked,
    async read(roots) {
      asked.push([...roots]);
      return new Map(Object.entries(counts).filter(([root]) => roots.includes(root)));
    },
  };
}

test('a workspace where something is missing says so in row and preview; a gone one is not asked about (#1579)', async (t) => {
  const readiness = readinessOf({ [POSIX]: 0, [UNC]: 3 });
  const s = await setup(t, { patches: { [WINDOWS]: { missing: true } }, workspaceReadiness: readiness });
  await s.open();
  const states = s.options().map((option) => option.querySelector('.room__state').textContent);
  assert.deepEqual(states, ['', 'Folder missing', '3 missing']);
  assert.deepEqual(readiness.asked.at(-1), [POSIX, UNC]);
  assert.match(s.preview.querySelector('.room-preview__note').textContent, /ready/);
  s.key(s.search, 'End');
  s.key(s.search, 'ArrowDown');
  assert.match(s.preview.querySelector('.room-preview__note').textContent, /3 missing/);
});

test('a reader that does not answer claims nothing (#1579)', async (t) => {
  const s = await setup(t, { workspaceReadiness: { read: async () => null } });
  await s.open();
  assert.equal(Boolean(s.preview.querySelector('.room-preview__note')), false);
});

test('what a room has of its own does not wait for the reader of what is missing', async (t) => {
  let answer;
  const slow = new Promise((resolve) => { answer = resolve; });
  const s = await setup(t, { own: { [POSIX]: [{ kind: 'skill', name: 'release-notes' }] }, workspaceReadiness: { read: () => slow } });
  await s.open();
  assert.match(s.preview.textContent, /1 of its own/);
  assert.equal(Boolean(s.preview.querySelector('.room-preview__note')), false);
  answer(new Map([[POSIX, 2]]));
  await s.settle();
  assert.match(s.preview.querySelector('.room-preview__note').textContent, /2 missing/);
});

test('for a question of one word row and preview give the chat\'s title, the preview the question as well', async (t) => {
  const s = await setup(t, { patches: { [POSIX]: { chat: { id: 'c', title: 'Sowing in summer', recap: '', lastQuestion: 'yes', updatedAt: 1 } } } });
  await s.open();
  assert.equal(s.options()[0].querySelector('.room__line').textContent, 'Sowing in summer');
  assert.equal(s.preview.querySelector('.room-preview__recap').textContent, 'Sowing in summer');
  assert.equal(s.preview.querySelector('.room-preview__question').textContent, '“yes”');
});

// ── The pointer ──────────────────────────────────────────────────────────────

/** Moves the pointer to a place in the row of a room. */
function pointTo(s, root, clientX, clientY) {
  const row = s.options().find((option) => option.dataset.root === root);
  row.dispatchEvent(new s.dom.window.MouseEvent('pointermove', { clientX, clientY, bubbles: true }));
}

test('the preview follows the pointer down the list at once, without a rest', async (t) => {
  const s = await setup(t);
  await s.open();
  pointTo(s, POSIX, 300, 100);
  pointTo(s, WINDOWS, 304, 150);
  assert.equal(s.chosen(), WINDOWS);
  assert.match(s.preview.querySelector('.room-preview__name').textContent, /^repo$/);
  pointTo(s, UNC, 310, 200);
  assert.equal(s.chosen(), UNC);
  pointTo(s, WINDOWS, 306, 150);
  assert.equal(s.chosen(), WINDOWS, 'and up again');
});

test('on the way over to the preview the rooms crossed do not take the choice; a rest does', async (t) => {
  const s = await setup(t);
  await s.open();
  pointTo(s, POSIX, 300, 100);
  pointTo(s, WINDOWS, 380, 150);
  pointTo(s, UNC, 460, 200);
  assert.equal(s.chosen(), POSIX, 'its buttons are still about the room it came from');
  s.list.dispatchEvent(new s.dom.window.MouseEvent('pointerleave'));
  await new Promise((resolve) => { setTimeout(resolve, 200); });
  assert.equal(s.chosen(), POSIX, 'arrived there, nothing follows late');

  pointTo(s, POSIX, 300, 100);
  pointTo(s, WINDOWS, 380, 150);
  await new Promise((resolve) => { setTimeout(resolve, 200); });
  assert.equal(s.chosen(), WINDOWS, 'it stopped there');
});

// ── The preview ──────────────────────────────────────────────────────────────

/** The rows of the kit by the kind's name: what they say, and how they are marked. */
const kitOf = (s) => Object.fromEntries([...s.preview.querySelectorAll('.room-kit__row')].map((row) => [
  row.querySelector('.room-kit__name').textContent,
  `${row.classList.contains('room-kit__row--own') ? '*' : ''}${row.querySelector('.room-kit__state').textContent}`,
]));

test('the preview shows the whole kit: every kind, and marked what only this workspace has', async (t) => {
  const s = await setup(t, {
    own: { [POSIX]: [{ kind: 'skill', name: 'release-notes' }, { kind: 'web', name: 'web_search', off: true }], [WINDOWS]: [], [UNC]: [{ kind: 'host', name: 'a.example' }] },
    patches: { [UNC]: { missing: true } },
    offEverywhere: ['shell'],
  });
  await s.open();
  assert.deepEqual(kitOf(s), {
    Memory: 'As everywhere', Rules: 'As everywhere', Skills: '*1 of its own',
    Files: 'As everywhere', Commands: 'Off, as everywhere', Web: '*Search the web off here', 'MCP servers': 'As everywhere',
    Images: 'As everywhere', 'Earlier chats': 'As everywhere', 'Autonomy & safety': 'As everywhere',
  });
  assert.match(s.preview.querySelector('.room-kit__legend').textContent, /only this workspace/);
  assert.equal(s.preview.querySelector('.room-kit__row--own').title, 'release-notes · Skill', 'the names are behind the numbers');
  s.key(s.search, 'ArrowDown');
  assert.equal(s.preview.querySelectorAll('.room-kit__row').length, 10);
  assert.equal(s.preview.querySelectorAll('.room-kit__row--own').length, 0);
  assert.match(s.preview.querySelector('.room-kit__legend').textContent, /as in every workspace/);
  s.key(s.search, 'ArrowDown');
  assert.deepEqual(kitOf(s), { Commands: '*1 host' }, 'a folder that has gone says nothing about the rest');
});

test('the kit of another workspace is changed on its page, once it is open', async (t) => {
  const pages = [];
  const s = await setup(t, { patches: { [UNC]: { missing: true } }, workspaceDialog: { refresh: async () => {}, open: () => { pages.push(s.appStore.rootPath); return true; } } });
  await s.open();
  s.key(s.search, 'ArrowDown');
  assert.equal(s.action('change').textContent, 'Change kit');
  s.action('change').click();
  await s.settle();
  assert.deepEqual([s.activated, pages, s.isOpen()], [[WINDOWS], [WINDOWS], false]);
  await s.open();
  assert.equal(s.chosen(), WINDOWS);
  s.action('change').click();
  await s.settle();
  assert.deepEqual([s.activated, pages], [[WINDOWS], [WINDOWS, WINDOWS]], 'the open one is not opened again');
  await s.open();
  s.key(s.search, 'End');
  s.key(s.search, 'ArrowDown');
  assert.equal(s.chosen(), UNC);
  assert.equal(Boolean(s.action('change')), false, 'nothing to change in one that has gone');
});

test('the open list follows a chat that got its sentence; the closed one does not read', async (t) => {
  const s = await setup(t);
  const before = s.reads.list;
  s.progress({ type: 'chat-recap', chatId: 'chat-0' });
  await new Promise((resolve) => setTimeout(resolve, 320));
  assert.equal(s.reads.list, before);
  await s.open();
  s.patches[POSIX] = { chat: { id: 'chat-0', title: 'x', recap: 'You planted the beans.', lastQuestion: 'Beans?', updatedAt: 2 } };
  const open = s.reads.list;
  s.progress({ type: 'chat-recap', chatId: 'chat-0' });
  s.progress({ type: 'chat-saved', chatId: 'chat-0' });
  await new Promise((resolve) => setTimeout(resolve, 320));
  await s.settle();
  assert.equal(s.reads.list, open + 1, 'once for a burst');
  assert.equal(s.options()[0].querySelector('.room__line').textContent, 'You planted the beans.');
});

test('a language switch words the open list again and keeps the choice', async (t) => {
  const s = await setup(t, { own: { [WINDOWS]: [{ kind: 'memory', count: 3 }] } });
  const { setLocale } = await importRenderer('i18n.js');
  await s.open();
  s.key(s.search, 'ArrowDown');
  setLocale('de', { force: true });
  try {
    await s.settle();
    assert.equal(s.isOpen(), true);
    assert.equal(s.chosen(), WINDOWS);
    assert.match(s.preview.textContent, /3 eigene Fakten/);
    assert.equal(s.action('remove').getAttribute('aria-label'), 'Aus der Liste nehmen: repo');
  } finally {
    // Back to English while the DOM is still there: the open list redraws.
    setLocale('en', { force: true });
    await s.settle();
  }
});

// ── The welcome screen ───────────────────────────────────────────────────────

test('a recent-folder chip is a button inside a list item, without a role of its own', async (t) => {
  const { document, tree } = await setup(t);
  await tree.refreshWelcomeRecent();
  const list = document.getElementById('welcome-recent-list');
  assert.equal(list.getAttribute('role'), 'list');
  assert.equal(list.children.length, 3);
  for (const item of list.children) {
    assert.equal(item.getAttribute('role'), 'listitem');
    const chip = item.firstElementChild;
    assert.equal(chip?.tagName, 'BUTTON');
    assert.equal(chip.getAttribute('role'), null);
  }
  const first = list.children[0].firstElementChild;
  assert.equal(labelledName(document, first), `snotra ${POSIX}`);
  const path = first.querySelector('.chip-recent-path > bdi[dir="ltr"]');
  assert.equal(path?.textContent, POSIX);
});

test('a recent-folder chip opens the sidebar, also for the folder already open', async (t) => {
  const { document, tree, appStore, revealed } = await setup(t);
  await tree.refreshWelcomeRecent();
  const chip = () => document.querySelector('#welcome-recent-list .chip--recent');
  chip().click();
  await flush();
  await flush();
  assert.equal(appStore.rootPath, POSIX);
  assert.deepEqual(revealed, ['sidebar']);
  chip().click();
  await flush();
  assert.deepEqual(revealed, ['sidebar', 'sidebar']);
});

test('a quick-start chip opens the chat and leaves the sidebar alone', async (t) => {
  const { document, revealed } = await setup(t);
  document.querySelector('#welcome-actions-list .chip[data-action="review"]').click();
  await flush();
  assert.deepEqual(revealed, ['chat']);
  assert.match(document.getElementById('chat-input').value, /^Do a code review/);
});

test('a folder the phone asks for opens as from the list, and the window answers (#1194)', async (t) => {
  const dom = setupRendererDom();
  t.after(dom.cleanup);
  const { initFileTree } = await importRenderer('components', 'FileTree.js');
  const { appStore } = await importRenderer('state', 'store.js');
  appStore.rootPath = null;
  const answers = [];
  const activated = [];
  let requested = () => {};
  initFileTree({
    api: {
      activateFolder: async (p) => { activated.push(p); return p === POSIX ? { ok: true } : { ok: false }; },
      getFolderHistory: async () => ({ paths: [POSIX] }),
      readDirectory: async () => ({ entries: [], hidden: 0 }),
      onFsTreeChanged: () => () => {},
      onFsItemDeleted: () => {},
      onWorkspaceSwitchRequested: (cb) => { requested = cb; },
      answerWorkspaceSwitch: (answer) => answers.push(answer),
    },
    appStore,
    onInputChanged() {},
    onWorkspaceChanged() {},
    onProjectOpened() {},
    sendChatMessage() {},
    activeProviderConfigured: () => true,
  });
  await flush();

  requested({ requestId: 'r1', folderPath: POSIX });
  requested({ requestId: 'r2', folderPath: WINDOWS });
  requested({ requestId: 42, folderPath: POSIX });
  for (let i = 0; i < 6; i += 1) await flush();
  assert.deepEqual(activated, [POSIX, WINDOWS], 'through main, as the list does; a request without an id is ignored');
  assert.deepEqual(answers.sort((a, b) => a.requestId.localeCompare(b.requestId)), [
    { requestId: 'r1', outcome: 'switched' },
    { requestId: 'r2', outcome: 'refused' },
  ]);
  assert.equal(appStore.rootPath, POSIX);
});
