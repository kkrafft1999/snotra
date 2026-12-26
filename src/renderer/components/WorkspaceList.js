/**
 * The list of workspaces (#1680), opened from the bar at the
 * left edge; it took the place of the sidebar's folder menu. Left the search
 * and the rooms — what runs or waits for the user first, then by time —,
 * right a preview of the chosen one: where it stopped and what it is
 * furnished with. After the look *Zeichen* in docs/ui-design/workspace-experience/.
 *
 *  - **It is on screen at once.** The rooms known from before are drawn
 *    first and read again behind them; what a room has of its own comes in a
 *    second answer.
 *  - **The keyboard stays in the search.** Up and Down choose a room from
 *    there (`aria-activedescendant`), Enter opens it. The list itself is one
 *    stop of the Tab key further on; there Delete takes a room off the list.
 *  - **What a model or a file wrote is text.** The sentence, the question and
 *    every name go in through `textContent`.
 *
 * What to do with a chosen room — opening folders, finding a missing one —
 * is the file tree's business and comes in as functions.
 *
 * The bar at the left edge (#1689, `WorkspaceBar.js`) is this list folded up:
 * it reads the rooms here and enters them here, so there is one way to switch.
 */

import { getLocale, onLocaleChange, t, tPlural } from '../i18n.js';
import { basenameOf, parentDirOf } from '../utils/nativePath.js';
import { tildePath } from '../utils/program-allowance-view.js';
import { groupRooms, matchRoom, ownItemWords, roomKit, roomLine, roomStateText, roomTime } from '../utils/workspace-list-view.js';
import { SIGN_LOOKS, furnishingSymbol, roomSign } from './WorkspaceSign.js';
import { workspaceStateBadge } from './WorkspacePage.js';
import contracts from '../generated/contracts.js';

const { CHAT_PROGRESS_TYPES, WORKSPACE_KIND_COLUMNS, WORKSPACE_ROOM_STATES } = contracts;

/** Up to this many rooms every one is drawn large. */
const FEW_ROOMS = 7;
/** Signs in px: with few rooms, a recent one among many, an older one, the preview's. */
const SIGN_PX = Object.freeze({ large: 68, medium: 48, small: 40, preview: 92 });
/**
 * The preview follows the pointer at once. Only on its way over to the
 * preview, where it crosses other rooms, does the choice wait for this rest:
 * the button aimed at must still be about the room it was aimed from.
 */
const HOVER_MS = 120;
/** So far to the right for each px up or down is a way to the preview, not down the list. */
const WAY_SLOPE = 0.5;
/** After a pause this long the pointer sets out anew. */
const WAY_PAUSE_MS = 100;
/** Events of a run come in bursts; the open list reads again once after them. */
const REFRESH_MS = 250;

/** What happens to a chat that the list shows. */
const LIST_EVENTS = new Set([
  CHAT_PROGRESS_TYPES.CHAT_SAVED,
  CHAT_PROGRESS_TYPES.CHAT_NAMED,
  CHAT_PROGRESS_TYPES.CHAT_RECAP,
  CHAT_PROGRESS_TYPES.RUN_END,
]);

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';

const ENTER_ICON = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 10 4 15 9 20"/><path d="M20 4v7a4 4 0 0 1-4 4H4"/></svg>';
const CROSS_ICON = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><line x1="5" y1="5" x2="19" y2="19"/><line x1="19" y1="5" x2="5" y2="19"/></svg>';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/**
 * @param {object} deps
 * @param {object} deps.api
 * @param {() => string|null} deps.getOpenRoot
 * @param {() => string|null} deps.getCurrentChatId
 * @param {(root: string) => Promise<boolean>} deps.openFolder  switches to a folder of the list
 * @param {(chatId: string) => unknown} deps.openChat  a chat of the open folder
 * @param {() => Promise<unknown>} deps.pickFolder  *New workspace…*
 * @param {((root: string) => Promise<unknown>)|null} [deps.findFolder]  *Find…* for one that has gone
 * @param {(answer: { paths?: string[] }) => void} [deps.onRemoved]  main's answer after a room left the list
 * @param {{ open: (options: object) => boolean }|null} [deps.workspaceDialog]
 * @param {{ read: (roots: string[]) => Promise<Map<string, number>|null> }|null} [deps.readiness]
 * @param {ReturnType<typeof import('../state/workspace-signs.js').createWorkspaceSigns>|null} [deps.signs]
 * @param {() => string} [deps.getHomeDir]
 */
export function initWorkspaceList({
  api, getOpenRoot, getCurrentChatId, openFolder, openChat, pickFolder, findFolder = null, onRemoved = () => {},
  workspaceDialog = null, readiness = null, signs = null, getHomeDir = () => '',
}) {
  const modal = document.getElementById('modal-workspaces');
  const dialog = modal?.querySelector('.rooms-dialog');
  const search = document.getElementById('rooms-search');
  const list = document.getElementById('rooms-list');
  const empty = document.getElementById('rooms-empty');
  const preview = document.getElementById('rooms-preview');
  const announcer = document.getElementById('rooms-status');
  if (!modal || !dialog || !search || !list || !empty || !preview) {
    return {
      open() {}, close() {}, isOpen: () => false, refresh: async () => {},
      rooms: () => [], sharedNames: () => new Set(), subscribe: () => () => {}, enter() {}, pickNew() {}, folderChanged() {},
    };
  }

  let rooms = [];
  /** What each room has of its own, in words, by root; no entry: not read yet. */
  let own = new Map();
  /** How many things are missing, by root. */
  let gaps = new Map();
  /** The room chosen in the list. */
  let activeRoot = null;
  let readTicket = 0;
  let detailsTicket = 0;
  /** What the rows on screen were drawn from; the same again needs no new ones. */
  let drawnFrom = '';
  /** The chats with a run whose start has been noticed. */
  const atWork = new Set();
  let refreshTimer = null;
  let hoverTimer = null;
  /** Where the pointer set out, and when it last moved. */
  let way = null;
  let loaded = false;
  /** Who shows the rooms beside the list: the bar. */
  const watchers = new Set();
  /** Says where the focus goes when the list closes. */
  let focusTarget = () => null;

  const isOpen = () => !modal.classList.contains('hidden');
  const options = () => [...list.querySelectorAll('[role="option"]')];
  const optionOf = (root) => options().find((node) => node.dataset.root === root) || null;
  const roomOf = (root) => rooms.find((room) => room.root === root) || null;
  const pathOf = (root) => tildePath(root, getHomeDir());
  const canFind = (room) => room.missing && typeof findFolder === 'function';

  /** The rooms, or the folder that is open, changed. */
  function changed() {
    if (isOpen()) draw();
    for (const watcher of [...watchers]) watcher();
  }

  // ── Reading ───────────────────────────────────────────────────────────────

  async function ask(what, read) {
    try {
      const answer = await read();
      return answer?.ok ? answer : null;
    } catch (err) {
      console.warn(`[workspace list] ${what} could not be read:`, err?.message ?? err);
      return null;
    }
  }

  /** The rooms again; with the list on screen also what comes slower. */
  async function refresh({ details = isOpen() } = {}) {
    const mine = ++readTicket;
    const [answer] = await Promise.all([ask('the workspaces', () => api.listWorkspaces()), signs?.refresh()]);
    if (mine === readTicket) {
      loaded = true;
      if (answer) rooms = answer.rooms;
      changed();
    }
    if (details) await readDetails();
  }

  /** What each room has of its own, and whether something is missing there. */
  async function readDetails() {
    const mine = ++detailsTicket;
    const seen = readTicket;
    // Each is drawn when it is there: neither waits for the slower one.
    const things = ask('what the workspaces have of their own', () => api.getWorkspaceDetails()).then((more) => {
      if (mine !== detailsTicket || !more) return;
      ownItems = more.own || {};
      offEverywhere = more.offEverywhere || [];
      wordOwn();
      // The rooms come along with their last questions, unless read again since.
      if (seen === readTicket) rooms = more.rooms;
      if (isOpen()) draw();
    });
    const missing = readiness?.read(rooms.filter((room) => !room.missing).map((room) => room.root)).then((counts) => {
      if (mine !== detailsTicket || !(counts instanceof Map)) return;
      gaps = counts;
      if (isOpen()) draw();
    });
    await Promise.all([things, missing]);
  }

  /** The items as main sent them, to word them again in another language. */
  let ownItems = {};
  /** The kinds that are off in every workspace. */
  let offEverywhere = [];
  function wordOwn() {
    own = new Map(Object.entries(ownItems).map(([root, items]) => [root, items.map((item) => ownItemWords(item, tPlural))]));
  }

  /** Something happened to a chat: list and bar follow, once for a burst. */
  function follow() {
    const seen = () => isOpen() || watchers.size > 0;
    if (!seen() || refreshTimer !== null) return;
    refreshTimer = setTimeout(() => {
      refreshTimer = null;
      if (seen()) refresh({ details: false }).catch((err) => console.warn('[workspace list] could not follow:', err?.message ?? err));
    }, REFRESH_MS);
  }

  // ── The rows ──────────────────────────────────────────────────────────────

  const signOf = (room, size, look) => roomSign(room, { signs, size, look });

  /** The state in words: at work, waiting, gone, something missing, or on screen. */
  function stateOf(room) {
    const running = roomStateText(room);
    if (running) return { text: running, className: 'room__state--now' };
    if (room.missing) return { text: t('sidebar.history.folderMissing'), className: '' };
    const count = gaps.get(room.root);
    if (count > 0) return { text: tPlural('sidebar.history.missing', count), className: '' };
    return room.open ? { text: t('workspaceList.state.open'), className: '' } : { text: '', className: '' };
  }

  /** The second line: the find, when the row would not say why it is there. */
  function lineOf(room, because) {
    const line = el('span', 'room__line');
    if (because?.kind === 'own') {
      const symbol = furnishingSymbol(because.item.kind, { size: 18 });
      if (symbol) line.append(symbol);
      line.classList.add('room__line--find');
      line.append(el('span', '', `${because.item.name} · ${because.item.what}`));
    } else if (because) {
      line.classList.add('room__line--find');
      const text = { path: () => pathOf(room.root), question: () => t('workspaceList.quote', { text: because.text }), chat: () => because.text };
      line.append(el('span', '', text[because.kind]()));
    } else {
      line.textContent = roomLine(room).text;
    }
    return line;
  }

  /** Two folders of one name are told apart by the folder they lie in. */
  function sharedNames() {
    const seen = new Map();
    for (const room of rooms) seen.set(room.name, (seen.get(room.name) || 0) + 1);
    return new Set([...seen].filter(([, count]) => count > 1).map(([name]) => name));
  }

  function rowOf({ room, because }, { index, size, twins }) {
    // Named by its own text, in this order; sign and cross are decoration.
    const row = el('div', `room room--${size}`);
    row.id = `room-${index}`;
    row.setAttribute('role', 'option');
    row.dataset.root = room.root;
    row.title = room.root;
    if (room.missing) row.classList.add('room--missing');
    const name = el('span', 'room__name');
    name.append(el('span', 'room__name-text', room.name));
    const place = twins.has(room.name) ? basenameOf(parentDirOf(room.root)) : '';
    if (place) name.append(' ', el('span', 'room__place', place));
    const when = roomTime(room.at, { short: size === 'small' });
    const line = lineOf(room, because);
    const state = stateOf(room);
    if (room.state) row.classList.add('room--now');
    if (!state.text) row.classList.add('room--plain');
    const end = el('span', 'room__end');
    end.append(el('span', 'room__time', when), ' ', el('span', `room__state ${state.className}`.trim(), state.text));
    // For the pointer. The keyboard has Delete on the list, and the preview a
    // button: a control inside an option would be out of reach for both.
    const remove = el('span', 'room__remove');
    remove.setAttribute('aria-hidden', 'true');
    remove.title = t('workspaceList.remove');
    remove.innerHTML = CROSS_ICON;
    row.append(signOf(room, SIGN_PX[size], room.open ? SIGN_LOOKS.HERE : SIGN_LOOKS.SOFT), name, ' ', line, ' ', end, remove);
    return row;
  }

  function drawRows() {
    const query = search.value.trim();
    const found = rooms.flatMap((room) => {
      const match = matchRoom(room, query, own.get(room.root));
      return match ? [{ room, because: match.because }] : [];
    });
    const finds = new Map(found.map((entry) => [entry.room.root, entry]));
    const few = found.length <= FEW_ROOMS;
    const twins = sharedNames();
    let index = 0;
    const groups = groupRooms(found.map((entry) => entry.room)).map((group) => {
      const box = el('div', 'rooms-group');
      box.setAttribute('role', 'group');
      const label = el('div', 'rooms-group__label', group.label);
      label.id = `rooms-group-${group.key}`;
      box.setAttribute('aria-labelledby', label.id);
      let size = 'small';
      if (few) size = 'large';
      else if (group.recent) size = 'medium';
      // Two columns for the older ones — but not for hits: there only Up and
      // Down move the choice, Left and Right belong to the text typed.
      const body = el('div', `rooms-group__body${size === 'small' && !query ? ' rooms-group__body--two' : ''}`);
      for (const room of group.rooms) {
        body.append(rowOf(finds.get(room.root), { index, size, twins }));
        index += 1;
      }
      box.append(label, body);
      return box;
    });
    const top = list.scrollTop;
    list.replaceChildren(...groups);
    list.scrollTop = top;
    return { query, count: found.length };
  }

  function drawEmpty(query, count) {
    list.hidden = count === 0;
    empty.hidden = count > 0;
    dialog.classList.toggle('rooms-dialog--bare', count === 0);
    if (count > 0) return;
    empty.replaceChildren();
    if (!loaded) return;
    if (query) {
      const clear = el('button', 'btn-secondary', t('workspaceList.none.clear'));
      clear.type = 'button';
      clear.addEventListener('click', () => {
        search.value = '';
        draw();
        search.focus();
      });
      empty.append(el('p', 'rooms-empty__title', t('workspaceList.none.title', { query })), el('p', 'rooms-empty__text', t('workspaceList.none.text')), clear);
      return;
    }
    empty.append(el('p', 'rooms-empty__title', t('workspaceList.empty.title')), el('p', 'rooms-empty__text', t('workspaceList.empty.text')));
  }

  function draw() {
    // Rows that stay the same stay in place: a click under way keeps its row.
    const from = JSON.stringify([getLocale(), search.value, loaded, rooms, [...own], [...gaps], rooms.map((room) => signs?.signOf(room.root))]);
    if (from !== drawnFrom) {
      drawnFrom = from;
      const { query, count } = drawRows();
      drawEmpty(query, count);
      search.setAttribute('aria-expanded', String(count > 0));
    }
    choose(optionOf(activeRoot) || options()[0] || null, { scroll: false });
  }

  // ── The choice ────────────────────────────────────────────────────────────

  function choose(option, { scroll = true } = {}) {
    clearTimeout(hoverTimer);
    for (const node of options()) node.setAttribute('aria-selected', String(node === option));
    for (const node of [search, list]) {
      if (option) node.setAttribute('aria-activedescendant', option.id);
      else node.removeAttribute('aria-activedescendant');
    }
    activeRoot = option?.dataset.root ?? null;
    if (option && scroll) option.scrollIntoView?.({ block: 'nearest' });
    drawPreview();
  }

  /**
   * The room next to the chosen one in a direction, by where they stand: the
   * older ones are in two columns. Without a layout — in a test — the order
   * of the list decides.
   */
  function neighbour(key) {
    const all = options();
    const from = all.findIndex((node) => node.dataset.root === activeRoot);
    if (from < 0) return all[0] || null;
    const back = key === 'ArrowUp' || key === 'ArrowLeft';
    const here = all[from].getBoundingClientRect();
    if (here.height === 0) return all[from + (back ? -1 : 1)] || null;
    const boxes = all.map((node) => ({ node, box: node.getBoundingClientRect() }));
    if (key === 'ArrowLeft' || key === 'ArrowRight') {
      return boxes.find(({ node, box }) => node !== all[from] && Math.abs(box.top - here.top) < 1 && (back ? box.left < here.left : box.left > here.left))?.node || null;
    }
    const beyond = boxes.filter(({ box }) => (back ? box.top < here.top - 1 : box.top > here.top + 1));
    if (beyond.length === 0) return null;
    const row = back ? Math.max(...beyond.map(({ box }) => box.top)) : Math.min(...beyond.map(({ box }) => box.top));
    return beyond.filter(({ box }) => Math.abs(box.top - row) < 1)
      .sort((a, b) => Math.abs(a.box.left - here.left) - Math.abs(b.box.left - here.left))[0].node;
  }

  /** What Enter and a click do with the chosen room, in one word. */
  function actionLabel(room) {
    if (room.missing) return t('sidebar.history.find');
    if (room.state === WORKSPACE_ROOM_STATES.WAITING) return t('workspaceList.action.answer');
    if (room.state === WORKSPACE_ROOM_STATES.WORKING) return t('workspaceList.action.watch');
    return t('workspaceList.action.continue');
  }

  async function enter(room) {
    if (!room || (room.missing && !canFind(room))) return;
    close();
    if (room.missing) {
      await findFolder(room.root);
      return;
    }
    const wasOpen = room.root === getOpenRoot();
    if (!wasOpen && !(await openFolder(room.root))) return;
    // The chat the row was about: a folder may open with another one. The
    // folder on screen keeps its chat unless one there wants something.
    if (room.chat && room.chat.id !== getCurrentChatId() && room.root === getOpenRoot() && (!wasOpen || room.state)) {
      await openChat(room.chat.id);
    }
  }

  const go = (room) => enter(room).catch((err) => console.warn('[workspace list] the workspace could not be opened:', err?.message ?? err));

  /** The workspace page, where the kit is changed; it is about the open folder, so that comes first. */
  async function openPage(room) {
    close({ returnFocus: false });
    if (room.root !== getOpenRoot() && !(await openFolder(room.root))) return;
    if (room.root === getOpenRoot()) workspaceDialog.open({ returnTo: focusTarget() });
  }

  const changeKit = (room) => {
    openPage(room).catch((err) => console.warn('[workspace list] the workspace page could not be opened:', err?.message ?? err));
  };

  /**
   * Takes a room off the list; its folder, chats and setup stay as they are.
   * `withGrants`, for one whose folder is gone: what programs, hosts and
   * folders it was let use goes too, so that a new folder of that name does
   * not find it (#1696).
   */
  async function removeRoom(room, { withGrants = false } = {}) {
    const order = options().map((node) => node.dataset.root);
    const at = order.indexOf(room.root);
    let answer = null;
    try {
      // First the grants: main only touches those of a room it still knows.
      if (withGrants && !(await api.resetWorkspaceSandbox(room.root))?.ok) {
        announcer.textContent = t('workspacePage.menu.failed');
        return;
      }
      answer = await api.removeFolderFromHistory(room.root);
    } catch (err) {
      console.warn('[workspace list] the entry could not be removed:', err?.message ?? err);
    }
    if (answer?.ok) {
      if (activeRoot === room.root) activeRoot = order[at + 1] ?? order[at - 1] ?? null;
      announcer.textContent = t('workspaceList.removed', { name: room.name });
      onRemoved(answer);
    }
    // The button that did it goes away with the preview it stood in.
    const inPreview = preview.contains(document.activeElement);
    await refresh({ details: false });
    if (inPreview && isOpen()) search.focus();
  }

  const takeOff = (room, options) => {
    removeRoom(room, options).catch((err) => console.warn('[workspace list] the entry could not be removed:', err?.message ?? err));
  };

  // ── The preview ───────────────────────────────────────────────────────────

  /** One kind: its symbol, its name, and what the room has of it. */
  function kitRow(kind) {
    const row = el('li', 'room-kit__row');
    if (kind.own) row.classList.add('room-kit__row--own');
    if (kind.off) row.classList.add('room-kit__row--off');
    const symbol = furnishingSymbol(kind.symbol, { size: 28 });
    if (symbol) row.append(symbol);
    const words = el('span', 'room-kit__words');
    words.append(el('span', 'room-kit__name', kind.name), ' ', el('span', 'room-kit__state', kind.text));
    row.append(words);
    // The names behind the numbers.
    if (kind.names.length > 0) row.title = kind.names.join('\n');
    return row;
  }

  /** What the room is furnished with: every kind, and in blue what only it has. */
  function kitOf(room, items) {
    const all = roomKit(items, tPlural, offEverywhere);
    // A folder that has gone says nothing about its files; what is kept for it stands.
    const kinds = room.missing ? all.filter((kind) => kind.own) : all;
    if (kinds.length === 0) return null;
    const box = el('section', 'room-kit');
    const heading = el('h3', 'room-kit__heading', t('workspaceList.kit.heading'));
    heading.id = 'rooms-kit-heading';
    box.setAttribute('aria-labelledby', heading.id);
    box.append(heading, el('p', 'room-kit__legend', t(kinds.some((kind) => kind.own) ? 'workspaceList.kit.legend' : 'workspaceList.kit.none')));
    const columns = el('div', 'room-kit__columns');
    for (const column of [WORKSPACE_KIND_COLUMNS.ALWAYS, WORKSPACE_KIND_COLUMNS.DEMAND, WORKSPACE_KIND_COLUMNS.SETTINGS]) {
      const rows = kinds.filter((kind) => kind.column === column);
      if (rows.length === 0) continue;
      const part = el('div', `room-kit__column room-kit__column--${column}`);
      const items = el('ul', 'room-kit__rows');
      items.append(...rows.map(kitRow));
      if (column !== WORKSPACE_KIND_COLUMNS.SETTINGS) part.append(el('h4', 'room-kit__when', t(`workspaceKind.column.${column}`)));
      part.append(items);
      columns.append(part);
    }
    box.append(columns);
    return box;
  }

  function button(className, label, run) {
    const node = el('button', className, label);
    node.type = 'button';
    node.addEventListener('click', run);
    return node;
  }

  function drawPreview() {
    const room = roomOf(activeRoot);
    // A redraw behind the user's back must not take the focus off a button.
    const held = preview.contains(document.activeElement) ? document.activeElement.dataset.action : null;
    preview.replaceChildren();
    if (!room) return;
    const body = el('div', 'room-preview__body');
    const head = el('div', 'room-preview__head');
    const title = el('div', 'room-preview__title');
    title.append(el('h2', 'room-preview__name', room.name));
    head.append(signOf(room, SIGN_PX.preview, SIGN_LOOKS.HERE), title);
    body.append(head);

    const meta = el('p', 'room-preview__meta');
    meta.append(el('span', 'room-preview__path', pathOf(room.root)));
    const when = roomTime(room.at);
    if (when) meta.append(el('span', '', when));
    title.append(meta);

    const count = gaps.get(room.root);
    if (room.missing) {
      const note = el('p', 'room-preview__note');
      note.append(workspaceStateBadge('attention', t('sidebar.history.folderMissing')));
      note.append(el('span', '', t(canFind(room) ? 'sidebar.history.folderMissing.find' : 'sidebar.history.folderMissing.title')));
      body.append(note);
    } else if (typeof count === 'number') {
      const note = el('p', 'room-preview__note');
      note.append(workspaceStateBadge(count ? 'attention' : 'on', count ? tPlural('sidebar.history.missing', count) : t('sidebar.history.ready')));
      if (count) note.append(el('span', '', t('sidebar.history.missing.title')));
      body.append(note);
    }

    const running = roomStateText(room);
    if (running) body.append(el('p', 'room-preview__state', running));
    const line = roomLine(room);
    if (!line.quoted) body.append(el('p', 'room-preview__recap', line.text));
    if (room.chat?.lastQuestion) {
      body.append(el('p', 'room-preview__label', t('workspaceList.lastQuestion')), el('p', 'room-preview__question', t('workspaceList.quote', { text: room.chat.lastQuestion })));
    }
    // Not read yet: nothing is claimed. It comes last, so nothing above it moves.
    const kit = ownItems[room.root] ? kitOf(room, ownItems[room.root]) : null;
    if (kit) body.append(kit);

    const actions = el('div', 'room-preview__actions');
    if (!room.missing || canFind(room)) {
      const enterButton = button('btn-primary', actionLabel(room), () => go(room));
      enterButton.dataset.action = 'enter';
      enterButton.insertAdjacentHTML('beforeend', ENTER_ICON);
      actions.append(enterButton);
    }
    if (workspaceDialog && !room.missing) {
      const change = button('btn-secondary', t('workspaceList.action.change'), () => changeKit(room));
      change.dataset.action = 'change';
      if (room.root !== getOpenRoot()) change.title = t('workspaceList.action.change.opens');
      actions.append(change);
    }
    const remove = button('btn-tertiary', t('workspaceList.remove'), () => takeOff(room));
    remove.dataset.action = 'remove';
    remove.setAttribute('aria-label', t('workspaceList.remove.label', { name: room.name }));
    actions.append(remove);
    if (room.missing && ownItems[room.root]) {
      const forget = button('btn-tertiary', t('workspaceList.removeWithGrants'), () => takeOff(room, { withGrants: true }));
      forget.dataset.action = 'forget';
      forget.title = t('workspaceList.removeWithGrants.title');
      actions.append(forget);
    }
    preview.append(body, actions);
    if (held) actions.querySelector(`[data-action="${held}"]`)?.focus();
  }

  // ── Opening and closing ───────────────────────────────────────────────────

  /**
   * @param {{ returnTo?: (() => HTMLElement|null|undefined)|null }} [options]  the button that
   *   opened it, asked for on closing; without one the focus goes back to where it was
   */
  function open({ returnTo = null } = {}) {
    if (isOpen()) return;
    const before = document.activeElement;
    focusTarget = () => returnTo?.() || (before?.isConnected ? before : null);
    search.value = '';
    announcer.textContent = '';
    activeRoot = getOpenRoot();
    modal.classList.remove('hidden');
    modal.setAttribute('aria-hidden', 'false');
    list.scrollTop = 0;
    draw();
    optionOf(activeRoot)?.scrollIntoView?.({ block: 'nearest' });
    search.focus();
    refresh().catch((err) => console.warn('[workspace list] could not be read:', err?.message ?? err));
  }

  function close({ returnFocus = true } = {}) {
    if (!isOpen()) return;
    clearTimeout(hoverTimer);
    modal.classList.add('hidden');
    modal.setAttribute('aria-hidden', 'true');
    if (returnFocus) focusTarget()?.focus({ preventScroll: true });
  }

  document.getElementById('modal-workspaces-backdrop')?.addEventListener('click', () => close());
  document.getElementById('rooms-close')?.addEventListener('click', () => close());
  /** *New workspace…*, here and in the bar. */
  function pickNew() {
    close();
    Promise.resolve(pickFolder()).catch((err) => console.warn('[workspace list] no folder could be opened:', err?.message ?? err));
  }
  document.getElementById('rooms-open-folder')?.addEventListener('click', pickNew);

  search.addEventListener('input', () => {
    // The best hit is the first one, wherever the choice was before.
    if (search.value.trim()) activeRoot = null;
    draw();
    list.scrollTop = 0;
    announcer.textContent = search.value.trim() ? tPlural('workspaceList.hits', options().length) : '';
  });

  list.addEventListener('click', (event) => {
    const room = roomOf(event.target.closest('[role="option"]')?.dataset.root);
    if (!room) return;
    if (event.target.closest('.room__remove')) takeOff(room);
    else go(room);
  });
  // `pointermove`, not `pointerover`: a list that scrolls under a resting
  // pointer must not take the choice away from the keyboard.
  list.addEventListener('pointermove', (event) => {
    const { clientX: x, clientY: y } = event;
    const now = performance.now();
    if (!way || now - way.moved > WAY_PAUSE_MS) way = { x, y, moved: now };
    way.moved = now;
    const option = event.target.closest('[role="option"]');
    clearTimeout(hoverTimer);
    if (!option || option.dataset.root === activeRoot) return;
    const follow = () => {
      if (!option.isConnected || !isOpen()) return;
      way = { x, y, moved: now };
      choose(option, { scroll: false });
    };
    if (x - way.x > Math.abs(y - way.y) * WAY_SLOPE) hoverTimer = setTimeout(follow, HOVER_MS);
    else follow();
  });
  list.addEventListener('pointerleave', () => {
    clearTimeout(hoverTimer);
    way = null;
  });

  /** The keys of the list; true when one was meant for it. */
  function onListKey(event) {
    const inList = event.target === list;
    const typing = event.target === search && search.value !== '';
    if (event.altKey || event.ctrlKey || event.metaKey) return false;
    let next = null;
    switch (event.key) {
      case 'Enter':
        go(roomOf(activeRoot));
        return true;
      case 'ArrowLeft':
      case 'ArrowRight':
        if (typing) return false;
        next = neighbour(event.key);
        break;
      case 'ArrowUp':
      case 'ArrowDown':
        next = neighbour(event.key);
        break;
      case 'Home':
      case 'End':
        if (typing) return false;
        next = options().at(event.key === 'Home' ? 0 : -1);
        break;
      case ' ':
        if (!inList) return false;
        go(roomOf(activeRoot));
        return true;
      case 'Delete':
      case 'Backspace': {
        const room = inList ? roomOf(activeRoot) : null;
        if (!room) return false;
        takeOff(room);
        return true;
      }
      default:
        return false;
    }
    if (next) choose(next);
    return true;
  }

  modal.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      // The list does not reach the document's own Escape handlers.
      event.stopPropagation();
      if (event.target === search && search.value) {
        search.value = '';
        search.dispatchEvent(new Event('input'));
      } else {
        close();
      }
      return;
    }
    if ((event.target === search || event.target === list) && !event.isComposing && onListKey(event)) {
      event.preventDefault();
      return;
    }
    if (event.key !== 'Tab') return;
    const stops = [...dialog.querySelectorAll(FOCUSABLE)]
      .filter((node) => !node.closest('[hidden], .hidden') && node.getClientRects().length > 0);
    const first = stops[0];
    const last = stops.at(-1);
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first?.focus();
    }
  });

  signs?.subscribe(() => {
    if (isOpen()) draw();
  });
  api.onChatProgress?.((payload) => {
    const { type, chatId } = payload ?? {};
    // A run says nothing special when it starts: the first event of its chat does.
    const starts = type !== undefined && !LIST_EVENTS.has(type) && !atWork.has(chatId);
    if (starts) atWork.add(chatId);
    if (type === CHAT_PROGRESS_TYPES.RUN_END) atWork.delete(chatId);
    if (starts || LIST_EVENTS.has(type)) follow();
  });
  api.onToolApprovalRequest?.(follow);
  api.onToolApprovalResolved?.(follow);
  onLocaleChange(() => {
    wordOwn();
    if (isOpen()) draw();
  });

  return {
    open, close, isOpen, refresh, pickNew,
    /** What was read last; main's order says nothing, `groupRooms` does. */
    rooms: () => rooms,
    sharedNames,
    /** Switches as a click on the row does: with the chat the room stopped in. */
    enter: go,
    /** The folder on screen is another one: at once, before the rooms are read again. */
    folderChanged: () => { for (const watcher of [...watchers]) watcher(); },
    subscribe(watcher) {
      watchers.add(watcher);
      return () => watchers.delete(watcher);
    },
  };
}
