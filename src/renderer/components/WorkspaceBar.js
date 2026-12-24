/**
 * The bar of workspace signs at the left edge of the window (#1689): the list
 * of workspaces, folded up. On top the way to the whole list, then up to nine
 * workspaces, below them the others in a drawer, and *New workspace…*. After
 * the look *Zeichen* in docs/ui-design/workspace-experience/.
 *
 *  - **It switches nothing itself.** The rooms, what a click does and the
 *    list come from `WorkspaceList.js`, so switching is the same from both.
 *  - **A sign keeps its place** while the window is open: which nine, and in
 *    which order, is decided in `utils/workspace-bar-view.js`.
 *  - **One stop of the Tab key.** Up and Down, Home and End move inside.
 *    Name, state and shortcut are in each button's label; the bubble beside a
 *    sign shows the same for the eye and has nothing of its own.
 *  - **It shows as many signs as fit.** What does not is counted among the
 *    others, so the bar never scrolls.
 */

import { getLocale, onLocaleChange, t, tPlural } from '../i18n.js';
import { basenameOf, parentDirOf } from '../utils/nativePath.js';
import { dismissOnFocusLeave, dismissOnOutsideClick } from '../utils/helpers.js';
import { slideRoom } from '../utils/room-slide.js';
import { groupRooms, roomStateText, roomTime } from '../utils/workspace-list-view.js';
import { BAR_PLACES, barPlaces, barView } from '../utils/workspace-bar-view.js';
import { SIGN_LOOKS, WAITING_BUBBLE, roomSign } from './WorkspaceSign.js';
import contracts from '../generated/contracts.js';

const { WORKSPACE_ROOM_STATES } = contracts;

/** Signs in px: in the bar, and in a line of the drawer. */
const BAR_SIGN_PX = 40;
const DRAWER_SIGN_PX = 30;

const icon = (body) => `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.875" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
const ALL_ICON = icon('<rect x="4" y="4" width="6.5" height="6.5" rx="1"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1"/>');
const NEW_ICON = icon('<path d="M12 5v14M5 12h14"/>');
const SEARCH_ICON = icon('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.6-3.6"/>');

const isMac = () => navigator.userAgent.includes('Mac');

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(className) {
  const node = el('button', className);
  node.type = 'button';
  return node;
}

/** The nodes of `next` in this order; one that stays is not taken out, so focus and motion go on. */
function arrange(parent, next) {
  for (const node of [...parent.children]) if (!next.includes(node)) node.remove();
  next.forEach((node, i) => {
    if (parent.children[i] !== node) parent.insertBefore(node, parent.children[i] ?? null);
  });
}

/** Up, Down, Home and End among `stops`; true when the key was one of them. */
function moveFocus(event, stops) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return false;
  const at = stops.indexOf(document.activeElement);
  const next = { ArrowUp: at - 1, ArrowDown: at + 1, Home: 0, End: stops.length - 1 }[event.key];
  if (next === undefined || at < 0) return false;
  event.preventDefault();
  stops[Math.max(0, Math.min(stops.length - 1, next))].focus();
  return true;
}

/**
 * @param {object} deps
 * @param {object} deps.workspaces  the list (`initWorkspaceList`)
 * @param {ReturnType<typeof import('../state/workspace-signs.js').createWorkspaceSigns>|null} [deps.signs]
 * @param {() => string|null} deps.getOpenRoot
 * @param {(visible: boolean) => Promise<unknown>} [deps.persist]  keeps whether the bar is shown
 * @param {() => void} [deps.onShown]  the bar came or went
 */
export function initWorkspaceBar({ workspaces, signs = null, getOpenRoot, persist = async () => {}, onShown = () => {} }) {
  const bar = document.getElementById('workspace-bar');
  const buttons = document.getElementById('workspace-bar-buttons');
  const drawer = document.getElementById('workspace-bar-drawer');
  // Feedback, usage and settings belong to the app, not to the open folder:
  // they stand at the foot of the bar, and in the sidebar only without one.
  const foot = document.getElementById('sidebar-footer');
  const footHome = foot?.parentElement ?? null;
  if (!bar || !buttons || !drawer) return { setVisible() {}, toggle: async () => {}, goTo: () => false };

  /** Not before the preferences are read. */
  let visible = false;
  /** Who stands where, by root; and the workspace that was open at the last look. */
  let places = [];
  let openRoot = null;
  /** The buttons on screen by key, each with what it was drawn from. */
  let drawn = new Map();
  /** The key of the button the Tab key stops at. */
  let stop = null;
  let rest = [];
  let height = 0;

  const isDrawerOpen = () => !drawer.classList.contains('hidden');
  const stops = () => [...buttons.querySelectorAll('button')];

  /** Two folders of one name are told apart by the folder they lie in. */
  function nameOf(room) {
    const place = workspaces.sharedNames().has(room.name) ? basenameOf(parentDirOf(room.root)) : '';
    return { name: room.name, place };
  }

  // ── The buttons ───────────────────────────────────────────────────────────

  /**
   * The bubble beside a button: what its label says, for the eye. The shortcut
   * is drawn by the stylesheet: it is no word of the label (WCAG 2.5.3), a
   * screen reader has it from `aria-keyshortcuts`.
   */
  function tip({ name, place = '', state = '', shortcut = '' }) {
    const box = el('span', 'workspace-bar__tip');
    box.setAttribute('aria-hidden', 'true');
    box.append(el('b', '', name));
    if (place) box.append(' ', el('span', '', place));
    if (state) box.append(' ', el('span', '', state));
    if (shortcut) box.dataset.shortcut = shortcut;
    return box;
  }

  function labelled(node, words) {
    node.setAttribute('aria-label', [words.name, words.place, words.state].filter(Boolean).join(', '));
    node.append(tip(words));
    return node;
  }

  function signButton(room, place) {
    const node = button('workspace-bar__sign');
    const here = room.root === openRoot;
    if (here) node.setAttribute('aria-current', 'true');
    node.append(roomSign(room, { signs, size: BAR_SIGN_PX, look: here ? SIGN_LOOKS.HERE : SIGN_LOOKS.SOFT }));
    if (place) node.setAttribute('aria-keyshortcuts', `${isMac() ? 'Meta' : 'Control'}+${place}`);
    return labelled(node, {
      ...nameOf(room),
      state: roomStateText(room) || (room.missing ? t('sidebar.history.folderMissing') : ''),
      shortcut: place ? t(isMac() ? 'workspaceBar.shortcut.mac' : 'workspaceBar.shortcut', { place }) : '',
    });
  }

  function allButton(count) {
    const node = button('workspace-bar__action');
    node.setAttribute('aria-haspopup', 'dialog');
    node.innerHTML = ALL_ICON;
    return labelled(node, { name: tPlural('workspaceBar.all', count) });
  }

  function newButton() {
    const node = button('workspace-bar__action');
    node.innerHTML = NEW_ICON;
    return labelled(node, { name: t('workspaceList.new') });
  }

  function moreButton(count, waits) {
    const node = button('workspace-bar__action workspace-bar__more');
    node.setAttribute('aria-expanded', String(isDrawerOpen()));
    node.setAttribute('aria-controls', drawer.id);
    const more = tPlural('workspaceBar.more', count);
    node.append(el('b', '', String(count)), ' ', el('span', '', more));
    // The number says enough, unless one of them wants something.
    node.setAttribute('aria-label', waits ? `${count} ${more}, ${waits}` : tPlural('workspaceBar.others', count));
    if (waits) {
      node.insertAdjacentHTML('beforeend', WAITING_BUBBLE);
      node.append(' ', tip({ name: waits }));
    }
    return node;
  }

  /** What stands in the bar, top to bottom: a key, what it is drawn from, and how. */
  function plan(fit) {
    const rooms = workspaces.rooms();
    const { shown, apart, rest: others } = barView(places, rooms, { openRoot, fit });
    const twins = workspaces.sharedNames();
    const roomEntry = (room, place) => ({
      key: `room ${room.root}`,
      from: [room.name, room.state, room.missing, room.root === openRoot, twins.has(room.name), place, signs?.signOf(room.root)],
      make: () => signButton(room, place),
    });
    const waiting = others.filter((room) => room.state === WORKSPACE_ROOM_STATES.WAITING).length;
    return {
      others,
      entries: [
        { key: 'all', from: [rooms.length], make: () => allButton(rooms.length) },
        ...shown.map((room, i) => roomEntry(room, i + 1)),
        ...(apart ? [
          { key: 'line', from: [], make: () => el('hr', 'workspace-bar__line') },
          // Too low a window can put one here that has a place, and its digit.
          roomEntry(apart, places.indexOf(apart.root) + 1),
        ] : []),
        ...(others.length > 0 ? [{ key: 'more', from: [others.length, waiting], make: () => moreButton(others.length, waiting ? tPlural('workspaceBar.waiting', waiting) : '') }] : []),
        { key: 'new', from: [], make: newButton },
      ],
    };
  }

  function put(entries) {
    const held = [...drawn].find(([, { node }]) => node === document.activeElement)?.[0];
    drawn = new Map(entries.map(({ key, from, make }) => {
      const text = JSON.stringify([getLocale(), ...from]);
      const before = drawn.get(key);
      if (before?.text === text) return [key, before];
      const node = make();
      node.dataset.key = key;
      return [key, { text, node }];
    }));
    arrange(buttons, [...drawn.values()].map(({ node }) => node));
    if (held && !buttons.contains(document.activeElement)) (drawn.get(held) || drawn.get('all')).node.focus({ preventScroll: true });
    if (!drawn.has(stop)) stop = drawn.has(`room ${openRoot}`) ? `room ${openRoot}` : 'all';
    for (const [key, { node }] of drawn) if (node.tagName === 'BUTTON') node.tabIndex = key === stop ? 0 : -1;
  }

  /**
   * Puts the foot where it belongs. In the bar its buttons get the bubble of
   * the signs instead of the system's tooltip, in the words of their label.
   */
  function placeFoot() {
    if (!foot || !footHome) return;
    const inBar = !bar.hidden;
    const held = foot.contains(document.activeElement) ? document.activeElement : null;
    if (inBar && foot.parentElement !== bar) bar.append(foot);
    else if (!inBar && foot.parentElement !== footHome) footHome.append(foot);
    for (const node of foot.querySelectorAll('button')) {
      node.querySelector('.workspace-bar__tip')?.remove();
      if (inBar) {
        node.removeAttribute('title');
        node.append(tip({ name: node.getAttribute('aria-label') }));
      } else node.title = node.getAttribute('aria-label');
    }
    if (held && document.activeElement !== held) held.focus({ preventScroll: true });
  }

  function draw() {
    const rooms = workspaces.rooms();
    const left = openRoot;
    openRoot = getOpenRoot();
    places = barPlaces(places, rooms, { openRoot, leftRoot: left });
    const hidden = !visible || rooms.length === 0;
    if (bar.hidden !== hidden) {
      bar.hidden = hidden;
      onShown();
    }
    // Before the signs are fitted: the foot takes its height from them.
    placeFoot();
    if (bar.hidden) {
      closeDrawer();
      return;
    }
    // As many signs as the window is high enough for, tried from the top.
    for (let fit = BAR_PLACES; fit > 0; fit -= 1) {
      const { entries, others } = plan(fit);
      put(entries);
      rest = others;
      if (buttons.scrollHeight <= buttons.clientHeight) break;
    }
    if (isDrawerOpen()) {
      if (rest.length > 0) drawDrawer();
      else closeDrawer();
    }
  }

  // ── The drawer with the others ────────────────────────────────────────────

  let drawerFrom = '';
  const drawerStops = () => [...drawer.querySelectorAll('button')];

  function lineOf(room) {
    const node = button('workspace-bar__room');
    node.dataset.root = room.root;
    node.title = room.root;
    const { name, place } = nameOf(room);
    const words = el('span', 'workspace-bar__room-name', name);
    if (place) words.append(' ', el('span', 'workspace-bar__room-place', place));
    const state = roomStateText(room);
    node.append(
      roomSign(room, { signs, size: DRAWER_SIGN_PX, look: SIGN_LOOKS.SOFT }), words, ' ',
      el('span', `workspace-bar__room-end${state ? ' workspace-bar__room-end--now' : ''}`, state || (room.missing ? t('sidebar.history.folderMissing') : roomTime(room.at, { short: true }))),
    );
    return node;
  }

  /** The same order and groups as in the list, one line each. */
  function drawDrawer() {
    const from = JSON.stringify([getLocale(), rest, rest.map((room) => signs?.signOf(room.root))]);
    if (from === drawerFrom) return;
    drawerFrom = from;
    const held = drawer.contains(document.activeElement) ? document.activeElement.dataset.root ?? '' : null;
    const title = el('h2', 'workspace-bar__drawer-title', tPlural('workspaceBar.others', rest.length));
    title.id = 'workspace-bar-drawer-title';
    const lines = el('div', 'workspace-bar__rooms');
    for (const group of groupRooms(rest)) {
      const label = el('h3', 'workspace-bar__group', group.label);
      label.id = `workspace-bar-group-${group.key}`;
      const box = el('div');
      box.setAttribute('role', 'group');
      box.setAttribute('aria-labelledby', label.id);
      box.append(label, ...group.rooms.map(lineOf));
      lines.append(box);
    }
    const search = button('btn-secondary workspace-bar__search');
    search.innerHTML = SEARCH_ICON;
    search.append(t('workspaceBar.search'));
    search.addEventListener('click', () => openList());
    const top = drawer.querySelector('.workspace-bar__rooms')?.scrollTop ?? 0;
    drawer.replaceChildren(title, lines, search);
    lines.scrollTop = top;
    if (held !== null) (drawerStops().find((node) => node.dataset.root === held) || drawerStops()[0]).focus({ preventScroll: true });
  }

  function showExpanded() {
    drawn.get('more')?.node.setAttribute('aria-expanded', String(isDrawerOpen()));
  }

  function openDrawer({ focus }) {
    drawDrawer();
    drawer.classList.remove('hidden');
    showExpanded();
    if (focus) drawerStops()[0]?.focus();
  }

  function closeDrawer({ returnFocus = false } = {}) {
    if (!isDrawerOpen()) return;
    drawer.classList.add('hidden');
    drawerFrom = '';
    showExpanded();
    if (returnFocus) drawn.get('more')?.node.focus();
  }

  function openList() {
    closeDrawer();
    workspaces.open({ from: drawn.get('all')?.node });
  }

  function enter(root) {
    const room = workspaces.rooms().find((entry) => entry.root === root);
    if (!room) return false;
    // Nothing to slide to: it is on screen, or the user has yet to point at it.
    if (room.root === openRoot || room.missing) workspaces.enter(room);
    else {
      // Those without a sign of their own stand below all of them.
      const at = (of) => (places.includes(of) ? places.indexOf(of) : places.length);
      slideRoom(document, at(root) < at(openRoot) ? 'down' : 'up', () => workspaces.enter(room));
    }
    return true;
  }

  // ── Pointer and keys ──────────────────────────────────────────────────────

  buttons.addEventListener('click', (event) => {
    const key = event.target.closest('button')?.dataset.key;
    if (!key) return;
    if (key === 'all') openList();
    else if (key === 'new') workspaces.pickNew();
    // A click by key has no `detail`; then the focus goes along.
    else if (key === 'more') (isDrawerOpen() ? closeDrawer : openDrawer)({ focus: event.detail === 0 });
    else enter(key.slice('room '.length));
  });

  // The foot's bubbles come and go like those of the signs.
  const showFootTips = () => delete foot.dataset.quiet;
  foot?.addEventListener('pointerover', showFootTips);
  foot?.addEventListener('focusin', showFootTips);
  foot?.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || bar.hidden || foot.dataset.quiet !== undefined) return;
    foot.dataset.quiet = '';
    event.stopPropagation();
  });

  /** The bubble shows again once the pointer or the focus comes to a button. */
  const showTips = () => delete buttons.dataset.quiet;
  buttons.addEventListener('pointerover', (event) => {
    showTips();
    // An HTML page in the preview lies over everything the window draws. With
    // the sidebar hidden it is where the bubble would be: the system's then.
    const node = event.target.closest('button');
    if (!node) return;
    const covered = document.getElementById('app')?.classList.contains('app--no-sidebar') && document.querySelector('.html-view');
    if (covered) node.title = node.getAttribute('aria-label');
    else node.removeAttribute('title');
  });
  buttons.addEventListener('focusin', (event) => {
    showTips();
    const node = event.target.closest('button');
    if (!node) return;
    stop = node.dataset.key;
    for (const other of stops()) other.tabIndex = other === node ? 0 : -1;
  });
  buttons.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') {
      moveFocus(event, stops());
    } else if (!isDrawerOpen() && buttons.dataset.quiet === undefined) {
      // Escape puts the bubble away, and nothing else with it.
      buttons.dataset.quiet = '';
      event.stopPropagation();
    }
  });

  drawer.addEventListener('click', (event) => {
    const root = event.target.closest('[data-root]')?.dataset.root;
    if (!root) return;
    const byKey = drawer.contains(document.activeElement);
    closeDrawer({ returnFocus: byKey });
    enter(root);
  });
  drawer.addEventListener('keydown', (event) => moveFocus(event, drawerStops()));
  bar.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !isDrawerOpen()) return;
    event.preventDefault();
    // The drawer alone: a card in the chat would take the key as a no.
    event.stopPropagation();
    closeDrawer({ returnFocus: true });
  });
  const ownsTarget = (target) => drawer.contains(target) || Boolean(drawn.get('more')?.node.contains(target));
  dismissOnOutsideClick({ isOpen: isDrawerOpen, ownsTarget, onDismiss: () => closeDrawer() });
  dismissOnFocusLeave({ container: bar, isOpen: isDrawerOpen, onDismiss: () => closeDrawer() });

  /**
   * Cmd/Ctrl+1 to 9 (#1689), by the key and not by the character on it, which
   * is another one without Shift on a French keyboard. Behind a dialog they
   * do nothing, as the other shortcuts of the window.
   */
  document.addEventListener('keydown', (event) => {
    const place = /^Digit([1-9])$/.exec(event.code)?.[1];
    const held = isMac() ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
    if (!place || !held || event.altKey || event.shiftKey || event.isComposing) return;
    if (event.repeat || !goTo(Number(place))) return;
    event.preventDefault();
  });

  function goTo(place) {
    if (bar.hidden || document.querySelector('.modal:not(.hidden)')) return false;
    closeDrawer();
    return enter(places[place - 1]);
  }

  // ── Shown or not ──────────────────────────────────────────────────────────

  /** Off, it follows nothing; on again, the rooms are read anew. */
  let stopFollowing = null;
  function setVisible(next) {
    visible = next;
    stopFollowing?.();
    stopFollowing = visible ? workspaces.subscribe(draw) : null;
    draw();
    if (visible) workspaces.refresh().catch((err) => console.warn('[workspace bar] could not be read:', err?.message ?? err));
  }

  /** *View › Toggle Workspace Bar*. */
  async function toggle() {
    const before = visible;
    setVisible(!before);
    try {
      await persist(visible);
    } catch (err) {
      console.warn('[workspace bar] the choice could not be kept:', err?.message ?? err);
      setVisible(before);
    }
  }

  signs?.subscribe(draw);
  onLocaleChange(draw);
  if (typeof ResizeObserver === 'function') {
    new ResizeObserver(() => {
      if (bar.clientHeight === height) return;
      height = bar.clientHeight;
      draw();
    }).observe(bar);
  }
  draw();

  return { setVisible, toggle, goTo };
}
