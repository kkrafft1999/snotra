// The kit in the sidebar, above the file tree (#1690): one panel for both,
// choosing files or choosing what the workspace is furnished with.
//
//  - **Closed** is the normal case: a strip with the symbols of what only
//    this workspace has, the way to add more, and the files below it.
//  - **Half** the tree has been pushed down, and the kinds stand above it.
//  - **Full** the kit has the height; of the tree one line is left, and a
//    click on it brings the files back.
//
// What stands inside is the workspace page (`WorkspacePage.js`) in its plain
// form, mounted while the panel is open: the same rows, menus and questions
// as in the dialog. The strip and the words beside the kinds are the ones of
// the workspace list (`roomKit`).
//
// The height is pushed at the grip between the two — by pointer or, as a
// WAI-ARIA window splitter, by keyboard — and is remembered; the app starts
// with the panel closed.

import { onLocaleChange, t, tPlural } from '../i18n.js';
import { roomKit } from '../utils/workspace-list-view.js';
import {
  KIT_STATES, heightByKey, heightByPointer, openLayout, stripFit,
} from '../utils/kit-panel-view.js';
import { symbolAs } from './WorkspaceKinds.js';
import { kitLook } from './WorkspacePage.js';

/** The symbols of the strip, in px. */
const STRIP_SYMBOL_PX = 24;
/** A held arrow key fires many times a second; written is where it comes to rest. */
const PERSIST_DELAY_MS = 300;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/**
 * @param {object} deps
 * @param {object} deps.api
 * @param {{ mount: Function }} deps.page  `createWorkspacePage(...)`, the dialog's own
 * @param {() => string|null} deps.getRoot  the open folder
 * @param {(prefs: { kitPanelHeight?: number, kitPanelFull?: boolean }) => Promise<unknown>|void} [deps.persist]
 */
export function initKitPanel({ api, page, getRoot, persist = () => {} }) {
  const byId = (id) => document.getElementById(id);
  const sidebar = byId('sidebar');
  const panel = byId('kit-panel');
  const same = byId('kit-same');
  const strip = byId('kit-strip');
  const addButton = byId('btn-kit-add');
  const toggleButton = byId('btn-kit-toggle');
  const body = byId('kit-panel-body');
  const grip = byId('kit-divider');
  const filesHead = byId('files-head');
  const showTreeButton = byId('btn-show-tree');

  let state = KIT_STATES.CLOSED;
  /** The height the user gave it, or null as long as they did not. */
  let wanted = null;
  /** Whether it had the whole height when it was last open. */
  let wantedFull = false;
  /** The page while it is mounted. */
  let instance = null;
  /** What only this workspace has, by kind; null until it is read. */
  let kit = null;
  let kitRoot = null;
  let ticket = 0;
  /** Where the keyboard came from by ⌘J, and whether the panel was opened for it. */
  let visit = null;
  let persistTimer = null;

  const isOpen = () => state !== KIT_STATES.CLOSED;
  const available = () => Boolean(getRoot());

  // ── What only this workspace has ────────────────────────────────────────

  /** As main sent it, to word it again in another language. */
  let answer = null;

  async function readKit() {
    const root = getRoot();
    const mine = ++ticket;
    if (root !== kitRoot) {
      kitRoot = root;
      answer = null;
      wordKit();
    }
    if (!root) return;
    let read = null;
    try {
      read = await api.getOpenWorkspaceKit();
    } catch (err) {
      console.warn('[kit panel] the kit could not be read:', err?.message ?? err);
    }
    // Overtaken by a later read, or by another folder.
    if (mine !== ticket || root !== getRoot() || !read?.ok) return;
    answer = read;
    wordKit();
  }

  function wordKit() {
    kit = answer ? roomKit(answer.own || [], tPlural, answer.offEverywhere || []) : null;
    drawStrip();
    instance?.redraw();
  }

  function stripButton(className, label, run) {
    const button = el('button', className);
    button.type = 'button';
    button.title = label;
    button.setAttribute('aria-label', label);
    button.addEventListener('click', run);
    return button;
  }

  function drawStrip() {
    const own = (kit || []).filter((kind) => kind.own);
    const held = strip.contains(document.activeElement) ? document.activeElement.dataset.kind || null : null;
    const { shown, more } = stripFit(own.length, strip.clientWidth);
    strip.hidden = isOpen() || own.length === 0;
    same.hidden = isOpen() || !kit || own.length > 0;
    panel.classList.toggle('kit-panel--same', !isOpen() && own.length === 0);
    strip.replaceChildren(...own.slice(0, shown).map((kind) => {
      const button = stripButton('kit-strip__thing', `${kind.name}: ${kind.text}`, () => open({ kind: kind.id }));
      button.dataset.kind = kind.id;
      button.append(symbolAs(kind.symbol, kitLook(kind), STRIP_SYMBOL_PX));
      return button;
    }));
    if (more > 0) {
      const button = stripButton('kit-strip__more', tPlural('kitPanel.more', more), () => open());
      button.dataset.kind = 'more';
      button.append(el('span', '', '…'));
      strip.append(button);
    }
    if (held && !strip.hidden) (strip.querySelector(`[data-kind="${CSS.escape(held)}"]`) || toggleButton).focus({ preventScroll: true });
  }

  // ── The three positions ─────────────────────────────────────────────────

  /** What kit and tree can share: the sidebar without everything that keeps its place. */
  function room() {
    const total = sidebar.clientHeight;
    if (!total) return 0;
    const fixed = [...sidebar.children]
      .filter((node) => node !== panel && !node.matches('#tree-container, #tree-filter, #tree-filter-results, #tree-filter-status'))
      .reduce((sum, node) => sum + node.offsetHeight, 0);
    return Math.max(0, total - fixed);
  }

  /** Draws the state; a height is fitted into the room there is, the wish stays. */
  function layout() {
    const space = room();
    const { state: shown, height, min, max } = openLayout({ state, wanted, room: space });
    sidebar.dataset.kit = available() ? shown : '';
    panel.style.height = shown === KIT_STATES.HALF ? `${height}px` : '';
    grip.setAttribute('aria-valuemin', '0');
    grip.setAttribute('aria-valuemax', String(Math.round(space)));
    grip.setAttribute('aria-valuenow', String(Math.round({ [KIT_STATES.CLOSED]: 0, [KIT_STATES.HALF]: height, [KIT_STATES.FULL]: space }[shown])));
    grip.setAttribute('aria-valuetext', t(`kitPanel.value.${shown}`));
    showTreeButton.hidden = shown !== KIT_STATES.FULL;
    return { shown, height, min, max, space };
  }

  function render() {
    const there = available();
    for (const node of [panel, grip, filesHead]) node.hidden = !there;
    const label = t(isOpen() ? 'kitPanel.close' : 'kitPanel.open');
    toggleButton.setAttribute('aria-expanded', String(isOpen()));
    toggleButton.setAttribute('aria-label', label);
    toggleButton.title = label;
    addButton.hidden = isOpen();
    body.hidden = !isOpen();
    drawStrip();
    layout();
  }

  /** Mounts the page or takes it down, as the state asks for. */
  function setState(next) {
    if (!available() && next !== KIT_STATES.CLOSED) return false;
    const was = isOpen();
    state = next;
    if (isOpen()) wantedFull = state === KIT_STATES.FULL;
    if (isOpen() && !was) {
      instance = page.mount(body, { labelHost: body, panel: { kit: () => kit, onRead } });
    } else if (!isOpen() && was) {
      const held = body.contains(document.activeElement);
      takeDown();
      visit = null;
      render();
      if (held) toggleButton.focus({ preventScroll: true });
      return true;
    }
    render();
    return true;
  }

  function takeDown() {
    try {
      instance?.unmount();
    } catch (err) {
      console.warn('[kit panel] the page failed to unmount:', err?.message ?? err);
    }
    instance = null;
    body.replaceChildren();
    body.removeAttribute('aria-label');
  }

  /** The page has read, after a change of its own or of somebody else: the words beside the kinds follow. */
  function onRead() {
    readKit().catch((err) => console.warn('[kit panel] could not follow:', err?.message ?? err));
  }

  /** Opens it as it was left; `kind` opens there with it. */
  function open({ kind = null } = {}) {
    if (!isOpen() && !setState(wantedFull ? KIT_STATES.FULL : KIT_STATES.HALF)) return false;
    if (kind) instance?.reveal({ kind });
    return true;
  }

  function close() {
    if (isOpen()) setState(KIT_STATES.CLOSED);
  }

  /** The files come back: beside the kit where there is room for both. */
  function showTree() {
    if (layout().shown !== KIT_STATES.FULL) return;
    // Too low a window shows one of the two.
    setState(KIT_STATES.HALF);
    if (layout().shown === KIT_STATES.FULL) close();
    else save();
  }

  /**
   * *What do you need here?* (⌘J, and the plus): opens the panel on the
   * field. Escape leads back to where the keyboard was. False without a folder.
   */
  function find() {
    if (!available()) return false;
    const from = document.activeElement;
    if (!panel.contains(from) || !isOpen()) visit = { from, opened: !isOpen() };
    open();
    instance?.find();
    return true;
  }

  panel.addEventListener('keydown', (event) => {
    // A menu, and a field with something in it, take their Escape for themselves.
    if (event.key !== 'Escape' || event.defaultPrevented || !visit) return;
    event.preventDefault();
    const { from, opened } = visit;
    visit = null;
    if (opened) close();
    const back = from?.isConnected && from !== document.body && from.getClientRects().length > 0 ? from : toggleButton;
    back.focus({ preventScroll: true });
  });

  toggleButton.addEventListener('click', () => (isOpen() ? close() : open()));
  addButton.addEventListener('click', find);
  showTreeButton.addEventListener('click', () => {
    showTree();
    const first = byId('tree-container')?.querySelector('[role="treeitem"][tabindex="0"]');
    (first || toggleButton).focus({ preventScroll: true });
  });

  // ── The grip ────────────────────────────────────────────────────────────

  /** What a push arrives at: a state, and for the half one its height. */
  function push(to) {
    if (!to) return;
    if (to.state === KIT_STATES.HALF) wanted = Math.round(to.height);
    if (to.state !== state) setState(to.state);
    else layout();
  }

  function save() {
    clearTimeout(persistTimer);
    persistTimer = null;
    const prefs = { kitPanelFull: wantedFull, ...(wanted === null ? {} : { kitPanelHeight: wanted }) };
    Promise.resolve(persist(prefs)).catch((err) => console.warn('[kit panel] the height could not be kept:', err?.message ?? err));
  }

  let drag = null;
  grip.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    // The browser would mark text along the way.
    event.preventDefault();
    grip.focus({ preventScroll: true });
    drag = { id: event.pointerId, at: event.clientY - grip.getBoundingClientRect().top, moved: false };
    grip.setPointerCapture?.(event.pointerId);
    grip.classList.add('dragging');
  });
  grip.addEventListener('pointermove', (event) => {
    if (!drag || event.pointerId !== drag.id) return;
    drag.moved = true;
    const height = event.clientY - drag.at - panel.getBoundingClientRect().top;
    push(heightByPointer({ height, room: room() }));
  });
  const drop = (event) => {
    if (!drag || event.pointerId !== drag.id) return;
    const { moved } = drag;
    drag = null;
    grip.classList.remove('dragging');
    if (moved) save();
  };
  grip.addEventListener('pointerup', drop);
  grip.addEventListener('pointercancel', drop);
  grip.addEventListener('lostpointercapture', drop);

  grip.addEventListener('keydown', (event) => {
    if (event.altKey || event.metaKey || event.ctrlKey) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      if (isOpen()) close();
      else open();
      return;
    }
    const { shown, height, space } = layout();
    const to = heightByKey({ key: event.key, large: event.shiftKey, state: shown, height, room: space });
    if (!to) return;
    event.preventDefault();
    push(to);
    clearTimeout(persistTimer);
    persistTimer = setTimeout(save, PERSIST_DELAY_MS);
  });

  if (typeof ResizeObserver === 'function') {
    let frame = 0;
    new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (!available()) return;
        drawStrip();
        layout();
      });
    }).observe(sidebar);
  }

  // ── What it follows ─────────────────────────────────────────────────────

  /** The page reads by itself while it is open, and tells when it has. */
  const follow = () => { if (!isOpen()) onRead(); };
  api.onToolPermissionsChanged?.(follow);
  api.onSkillsChanged?.(follow);
  onLocaleChange(() => {
    wordKit();
    render();
    instance?.applyLabels();
  });

  render();

  return {
    isOpen, open, close, find, showTree,
    /** The preview shows another file (#1691): the mark on its row follows. */
    markShown: () => instance?.markShown(),
    /** What the preferences hold; the panel itself starts closed. */
    restore({ kitPanelHeight, kitPanelFull } = {}) {
      wanted = Number.isFinite(kitPanelHeight) ? kitPanelHeight : null;
      wantedFull = kitPanelFull === true;
      layout();
    },
    /** The folder, or something it is furnished with, changed. */
    async refresh() {
      if (!available()) {
        close();
        render();
      }
      if (panel.hidden && available()) render();
      if (instance) await instance.refresh();
      else await readKit();
    },
  };
}
