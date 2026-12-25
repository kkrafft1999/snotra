// The bar of workspace signs (#1689) on the real DOM, with the real list
// behind it: what stands where is in `workspace-bar-view.test.js`, what needs
// a layout in `e2e/workspace-bar.test.mjs`.
//
// Nodes are compared as booleans: a failing `assert.equal` on a happy-dom node
// formats the whole DOM graph and hangs.

const test = require('node:test');
const assert = require('node:assert/strict');
const { importRenderer, setupRendererDom, flush } = require('./helpers/dom.js');

const HOUR = 60 * 60 * 1000;

async function setup(t, { count = 12, patches = {}, visible = true, persist = undefined, open = '/w/r1' } = {}) {
  const dom = setupRendererDom();
  t.after(dom.cleanup);
  t.after(() => dom.window.happyDOM.close());
  const { document } = dom;
  const { initWorkspaceList } = await importRenderer('components', 'WorkspaceList.js');
  const { initWorkspaceBar } = await importRenderer('components', 'WorkspaceBar.js');
  const calls = [];
  const listeners = [];
  const state = { open, chat: 'chat-1', reads: 0, patches, count };
  const now = Date.now();
  const rooms = () => Array.from({ length: state.count }, (_, i) => {
    const root = `/w/r${i + 1}`;
    return {
      root, name: `r${i + 1}`, at: now - i * HOUR, state: null, missing: false, open: root === state.open,
      chat: { id: `chat-${i + 1}`, title: `Chat ${i + 1}`, recap: 'Done.', lastQuestion: 'Well?', updatedAt: 1 }, ...state.patches[root],
    };
  });
  const workspaces = initWorkspaceList({
    api: {
      listWorkspaces: async () => { state.reads += 1; return { ok: true, rooms: rooms() }; },
      getWorkspaceDetails: async () => ({ ok: true, rooms: rooms(), own: {}, offEverywhere: [] }),
      onChatProgress: (listener) => { listeners.push(listener); },
    },
    getOpenRoot: () => state.open,
    getCurrentChatId: () => state.chat,
    openFolder: async (root) => {
      calls.push(`folder ${root}`);
      state.open = root;
      workspaces.folderChanged();
      return true;
    },
    openChat: async (id) => { calls.push(`chat ${id}`); state.chat = id; },
    pickFolder: async () => { calls.push('pick'); },
    findFolder: async (root) => { calls.push(`find ${root}`); },
  });
  const bar = initWorkspaceBar({ workspaces, getOpenRoot: () => state.open, ...(persist ? { persist } : {}) });
  const settle = async () => { for (let i = 0; i < 8; i += 1) await flush(); };
  await workspaces.refresh();
  bar.setVisible(visible);
  await settle();

  const nav = document.getElementById('workspace-bar');
  const drawer = document.getElementById('workspace-bar-drawer');
  const buttons = () => [...document.querySelectorAll('#workspace-bar-buttons button')];
  const byKey = (key) => buttons().find((node) => node.dataset.key === key);
  return {
    dom, document, bar, workspaces, state, calls, nav, drawer, buttons, byKey, settle, rooms,
    sign: (name) => byKey(`room /w/${name}`),
    labels: () => buttons().map((node) => node.getAttribute('aria-label')),
    focused: () => document.activeElement?.dataset.key ?? document.activeElement?.dataset.root ?? null,
    progress: (payload) => { for (const listener of listeners) listener(payload); },
    /** A click by key has no `detail`. */
    async click(node, detail = 1) {
      node.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true, detail }));
      await settle();
    },
    async press(node, key, init = {}) {
      const event = new dom.window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
      node.dispatchEvent(event);
      await settle();
      return event;
    },
  };
}

test('the list on top, nine signs, the others counted, and a new one', async (t) => {
  const { labels, sign, nav, document } = await setup(t, { patches: { '/w/r3': { state: 'waiting' }, '/w/r4': { state: 'working' }, '/w/r5': { missing: true } } });
  assert.equal(nav.hidden, false);
  assert.deepEqual(labels(), [
    'All 12 workspaces', 'r3, Waiting for you', 'r4, Snotra is working', 'r1', 'r2', 'r6', 'r7', 'r8', 'r9', 'r10', '3 more workspaces', 'New workspace…',
  ]);
  assert.equal(sign('r1').getAttribute('aria-current'), 'true');
  assert.equal(document.querySelectorAll('#workspace-bar [aria-current]').length, 1);
  assert.ok(sign('r3').querySelector('.room-bubble') && sign('r4').querySelector('.room-ring'));
  const tip = sign('r3').querySelector('.workspace-bar__tip');
  assert.equal(tip.textContent, 'r3 Waiting for you');
  assert.match(tip.dataset.shortcut, /^(⌘|Ctrl\+)1$/);
  assert.match(sign('r3').getAttribute('aria-keyshortcuts'), /^(Meta|Control)\+1$/);
});

test('a click switches the way the list does, with the chat, and no sign moves', async (t) => {
  const { click, sign, labels, calls, workspaces, state } = await setup(t);
  const before = labels();
  const node = sign('r4');
  await click(node);
  assert.deepEqual(calls, ['folder /w/r4', 'chat chat-4']);
  assert.equal(sign('r4').getAttribute('aria-current'), 'true');
  state.patches = { '/w/r4': { at: Date.now() + HOUR } };
  await workspaces.refresh();
  assert.deepEqual(labels(), before);
  assert.ok(sign('r2') && sign('r1').getAttribute('aria-current') === null);
});

test('a switch slides the work area: up to a sign further down, down to one further up', async (t) => {
  const { click, sign, byKey, drawer, document, calls } = await setup(t);
  const slides = [];
  document.startViewTransition = (change) => {
    slides.push(document.documentElement.dataset.roomSlide);
    const finished = Promise.resolve().then(change);
    return { ready: Promise.resolve(), finished };
  };
  await click(sign('r4'));
  await click(sign('r2'));
  await click(byKey('more'));
  await click(drawer.querySelector('[data-root="/w/r11"]'));
  assert.deepEqual(slides, ['up', 'down', 'up']);
  assert.deepEqual(calls.filter((call) => call.startsWith('folder')), ['folder /w/r4', 'folder /w/r2', 'folder /w/r11']);
  assert.equal(document.documentElement.dataset.roomSlide, undefined, 'gone with the move');
  await click(sign('r11'));
  assert.equal(slides.length, 3, 'the open one does not move');
});

test('one from the drawer stands below the line, and takes a place once it is left', async (t) => {
  const { click, sign, byKey, labels, drawer, document, calls } = await setup(t);
  await click(byKey('more'));
  assert.equal(byKey('more').getAttribute('aria-expanded'), 'true');
  assert.deepEqual([...drawer.querySelectorAll('[data-root]')].map((node) => node.dataset.root), ['/w/r10', '/w/r11', '/w/r12']);
  await click(drawer.querySelector('[data-root="/w/r11"]'));
  assert.ok(drawer.classList.contains('hidden'));
  assert.deepEqual(calls, ['folder /w/r11', 'chat chat-11']);
  assert.ok(document.querySelector('.workspace-bar__line').nextElementSibling === sign('r11'));
  assert.equal(sign('r11').hasAttribute('aria-keyshortcuts'), false);
  assert.equal(labels().at(-2), '2 more workspaces');
  await click(sign('r2'));
  assert.equal(document.querySelector('.workspace-bar__line'), null);
  assert.deepEqual(labels().slice(1, 10), ['r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7', 'r8', 'r11']);
});

test('a missing folder is looked for, and the number says when one of the others waits', async (t) => {
  const { click, sign, byKey, calls, state, workspaces } = await setup(t, { count: 3, patches: { '/w/r2': { missing: true } } });
  assert.equal(sign('r2').getAttribute('aria-label'), 'r2, Folder missing');
  assert.equal(byKey('more'), undefined);
  await click(sign('r2'));
  assert.deepEqual(calls, ['find /w/r2']);
  const many = await setup(t);
  many.state.patches = { '/w/r12': { state: 'waiting' } };
  await many.workspaces.refresh();
  assert.equal(many.byKey('more').getAttribute('aria-label'), '3 more, 1 is waiting for you');
  assert.ok(many.byKey('more').querySelector('.room-bubble'));
  assert.ok(state && workspaces);
});

test('one stop of the Tab key; the arrows move, and a redraw keeps the focus', async (t) => {
  const { buttons, sign, press, focused, state, workspaces, byKey } = await setup(t);
  const stops = () => buttons().filter((node) => node.tabIndex === 0).map((node) => node.dataset.key);
  assert.deepEqual(stops(), ['room /w/r1'], 'the open one');
  sign('r1').focus();
  await press(sign('r1'), 'ArrowDown');
  assert.equal(focused(), 'room /w/r2');
  assert.deepEqual(stops(), ['room /w/r2']);
  state.patches = { '/w/r2': { state: 'working' } };
  await workspaces.refresh();
  assert.equal(focused(), 'room /w/r2');
  await press(sign('r2'), 'End');
  assert.equal(focused(), 'new');
  await press(byKey('new'), 'Home');
  assert.equal(focused(), 'all');
});

test('the drawer by key: focus in, arrows, Escape back to the number', async (t) => {
  const { click, byKey, focused, press, document, drawer, calls } = await setup(t);
  byKey('more').focus();
  await click(byKey('more'), 0);
  assert.equal(focused(), '/w/r10');
  await press(document.activeElement, 'ArrowDown');
  assert.equal(focused(), '/w/r11');
  let reached = false;
  document.addEventListener('keydown', () => { reached = true; });
  await press(document.activeElement, 'Escape');
  assert.ok(drawer.classList.contains('hidden'));
  assert.equal(focused(), 'more');
  assert.equal(reached, false, 'a card in the chat does not take it as a no');
  assert.deepEqual(calls, []);
});

test('the list opens from the bar and gives the focus back to it; a new one goes through the same dialog', async (t) => {
  const { click, byKey, press, document, focused, calls, workspaces, state } = await setup(t);
  await click(byKey('all'));
  assert.equal(workspaces.isOpen(), true);
  await press(document.getElementById('rooms-search'), 'Escape');
  assert.equal(workspaces.isOpen(), false);
  assert.equal(focused(), 'all');
  // Drawn anew meanwhile, it is still the one in the bar that has the focus.
  await click(byKey('all'));
  state.count = 11;
  await workspaces.refresh();
  await press(document.getElementById('rooms-search'), 'Escape');
  assert.equal(focused(), 'all');
  assert.equal(byKey('all').getAttribute('aria-label'), 'All 11 workspaces');
  await click(byKey('new'));
  assert.deepEqual(calls, ['pick']);
});

test('Cmd/Ctrl+1 to 9 go by the key, and nowhere behind a dialog', async (t) => {
  const { press, document, calls, workspaces } = await setup(t, { count: 4 });
  const held = navigator.userAgent.includes('Mac') ? { metaKey: true } : { ctrlKey: true };
  // `&` is what the key of the 1 types on a French keyboard.
  const event = await press(document.body, 'é', { code: 'Digit2', ...held });
  assert.equal(event.defaultPrevented, true);
  assert.deepEqual(calls, ['folder /w/r2', 'chat chat-2']);
  for (const [key, init] of [['3', { code: 'Digit3' }], ['3', { code: 'Digit3', ...held, shiftKey: true }], ['3', { code: 'Digit3', ...held, altKey: true }], ['3', { code: 'Digit3', ...held, repeat: true }]]) {
    await press(document.body, key, init);
  }
  assert.equal((await press(document.body, '7', { code: 'Digit7', ...held })).defaultPrevented, false, 'no such place');
  workspaces.open();
  await press(document.body, '3', { code: 'Digit3', ...held });
  assert.equal(calls.length, 2);
});

test('it follows a run from its first event to its last, once for a burst', async (t) => {
  const { progress, state, sign, settle } = await setup(t);
  const wait = async () => { await new Promise((resolve) => { setTimeout(resolve, 300); }); await settle(); };
  const before = state.reads;
  state.patches = { '/w/r2': { state: 'working' } };
  for (let i = 0; i < 5; i += 1) progress({ type: 'phase', chatId: 'chat-2' });
  await wait();
  assert.equal(state.reads, before + 1);
  assert.equal(sign('r2').getAttribute('aria-label'), 'r2, Snotra is working');
  progress({ type: 'phase', chatId: 'chat-2' });
  await wait();
  assert.equal(state.reads, before + 1, 'a step in between says nothing new');
  state.patches = {};
  progress({ type: 'run-end', chatId: 'chat-2' });
  await wait();
  assert.equal(sign('r2').getAttribute('aria-label'), 'r2');
});

test('no workspace, no bar; and the switch in the menu keeps the choice', async (t) => {
  assert.equal((await setup(t, { count: 0, open: null })).nav.hidden, true);
  assert.equal((await setup(t, { visible: false })).nav.hidden, true);
  const kept = [];
  const { bar, nav, press, document, calls } = await setup(t, { persist: async (visible) => { kept.push(visible); } });
  await bar.toggle();
  assert.equal(nav.hidden, true);
  await press(document.body, '2', { code: 'Digit2', metaKey: true });
  await press(document.body, '2', { code: 'Digit2', ctrlKey: true });
  assert.deepEqual(calls, [], 'its digits go with it');
  await bar.toggle();
  assert.equal(nav.hidden, false);
  assert.deepEqual(kept, [false, true]);
  const refused = await setup(t, { persist: async () => { throw new Error('disk full'); } });
  await refused.bar.toggle();
  assert.equal(refused.nav.hidden, false);
});

test('feedback, usage and settings stand at the foot of the bar, and in the sidebar without it', async (t) => {
  const { document } = await setup(t);
  const foot = document.getElementById('sidebar-footer');
  const settings = document.getElementById('btn-sidebar-settings');
  assert.equal(foot.parentElement.id, 'workspace-bar');
  assert.equal(settings.hasAttribute('title'), false, 'one bubble, not the system’s too');
  assert.equal(settings.querySelector('.workspace-bar__tip b').textContent, settings.getAttribute('aria-label'));
  const hidden = await setup(t, { visible: false });
  assert.equal(hidden.document.getElementById('sidebar-footer').parentElement.id, 'sidebar');
  assert.equal(hidden.document.getElementById('btn-sidebar-settings').title, 'Settings');
});
