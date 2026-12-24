// The kit in the sidebar, above the file tree (#1690): one of the two has the
// height, the other is one line.
//
//  - **Closed** is the normal case: a line with the word, the symbols of what
//    only this workspace has, and the files below it.
//  - **Open** the kit has the height; of the tree one line is left, and a
//    click on it brings the files back.
//
// What stands inside is the workspace page (`WorkspacePage.js`) in its plain
// form, mounted while the panel is open: the same rows, menus and questions
// as in the dialog. The symbols and the words beside the kinds are the ones of
// the workspace list (`roomKit`). Every start begins with the panel closed.

import { onLocaleChange, t, tPlural } from '../i18n.js';
import { roomKit } from '../utils/workspace-list-view.js';
import { initHoverTip } from '../utils/hover-tip.js';
import { stripFit } from '../utils/kit-panel-view.js';
import { symbolAs } from './WorkspaceKinds.js';
import { kitLook } from './WorkspacePage.js';

/** The symbols of the strip, in px. */
const STRIP_SYMBOL_PX = 24;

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
 */
export function initKitPanel({ api, page, getRoot }) {
  const byId = (id) => document.getElementById(id);
  const sidebar = byId('sidebar');
  const panel = byId('kit-panel');
  const same = byId('kit-same');
  const strip = byId('kit-strip');
  const toggleButton = byId('btn-kit-toggle');
  const body = byId('kit-panel-body');
  const filesHead = byId('files-head');
  const showTreeButton = byId('btn-show-tree');

  let opened = false;
  /** Waits for the panel to have closed before the page is taken down. */
  let closingTimer = null;
  /** The page while it is mounted. */
  let instance = null;
  /** What only this workspace has, by kind; null until it is read. */
  let kit = null;
  let kitRoot = null;
  let ticket = 0;
  /** Where the keyboard came from by ⌘J, and whether the panel was opened for it. */
  let visit = null;
  const tip = initHoverTip(strip);

  const isOpen = () => opened;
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
    button.dataset.tip = label;
    button.setAttribute('aria-label', label);
    button.addEventListener('click', run);
    return button;
  }

  function drawStrip() {
    const own = (kit || []).filter((kind) => kind.own);
    const held = strip.contains(document.activeElement) ? document.activeElement.dataset.kind || null : null;
    tip.hide();
    strip.hidden = isOpen() || own.length === 0;
    same.hidden = isOpen() || !kit || own.length > 0;
    // Measured while it is shown; its right padding keeps clear of the arrow.
    const width = strip.clientWidth ? strip.clientWidth - parseFloat(getComputedStyle(strip).paddingRight || '0') : 0;
    const { shown, more } = stripFit(own.length, width);
    strip.replaceChildren(...own.slice(0, shown).map((kind) => {
      const button = stripButton('kit-strip__thing', `${kind.name}: ${kind.text}`, () => open({ kind: kind.id }));
      button.dataset.kind = kind.id;
      button.append(symbolAs(kind.symbol, kitLook(kind), STRIP_SYMBOL_PX));
      return button;
    }));
    if (more > 0) {
      const names = own.slice(shown).map((kind) => kind.name).join(', ');
      const button = stripButton('kit-strip__more', tPlural('kitPanel.more', more, { names }), () => open());
      button.dataset.kind = 'more';
      button.append(el('span', '', '…'));
      strip.append(button);
    }
    if (held && !strip.hidden) (strip.querySelector(`[data-kind="${CSS.escape(held)}"]`) || toggleButton).focus({ preventScroll: true });
  }

  // ── Closed and open ─────────────────────────────────────────────────────

  function render() {
    const there = available();
    for (const node of [panel, filesHead]) node.hidden = !there;
    sidebar.dataset.kit = there ? (isOpen() ? 'open' : 'closed') : '';
    toggleButton.setAttribute('aria-expanded', String(isOpen()));
    // The whole line is the button, so no system tooltip over all of it.
    toggleButton.setAttribute('aria-label', t(isOpen() ? 'kitPanel.close' : 'kitPanel.open'));
    showTreeButton.hidden = !isOpen();
    body.hidden = !isOpen() && !instance;
    body.inert = !isOpen();
    drawStrip();
  }

  /** How long the panel takes to close, as the stylesheet says; nothing without one. */
  function closingMs() {
    const seconds = parseFloat(getComputedStyle(panel).transitionDuration || '');
    return Number.isFinite(seconds) && seconds > 0.01 ? seconds * 1000 : 0;
  }

  function takeDown() {
    clearTimeout(closingTimer);
    closingTimer = null;
    if (!instance) return;
    try {
      instance.unmount();
    } catch (err) {
      console.warn('[kit panel] the page failed to unmount:', err?.message ?? err);
    }
    instance = null;
    body.replaceChildren();
    body.removeAttribute('aria-label');
    body.hidden = true;
  }

  /** The page has read, after a change of its own or of somebody else: the words beside the kinds follow. */
  function onRead() {
    readKit().catch((err) => console.warn('[kit panel] could not follow:', err?.message ?? err));
  }

  /** Opens it; `kind` opens there with it. */
  function open({ kind = null } = {}) {
    if (!isOpen()) {
      if (!available()) return false;
      opened = true;
      // Reopened while closing: the page is still there.
      clearTimeout(closingTimer);
      closingTimer = null;
      body.hidden = false;
      if (!instance) instance = page.mount(body, { labelHost: body, panel: { kit: () => kit, onRead } });
      render();
    }
    if (kind) instance?.reveal({ kind });
    return true;
  }

  function close() {
    if (!isOpen()) return;
    const held = body.contains(document.activeElement);
    opened = false;
    visit = null;
    const wait = available() ? closingMs() : 0;
    if (wait) closingTimer = setTimeout(takeDown, wait);
    else takeDown();
    render();
    if (held && available()) toggleButton.focus({ preventScroll: true });
  }

  /** The files come back. */
  function showTree() {
    close();
  }

  /**
   * *What do you need here?* (⌘J): opens the panel on the field. Escape leads
   * back to where the keyboard was. False without a folder.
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
    const { from, opened: forIt } = visit;
    visit = null;
    if (forIt) close();
    const back = from?.isConnected && from !== document.body && from.getClientRects().length > 0 ? from : toggleButton;
    back.focus({ preventScroll: true });
  });

  toggleButton.addEventListener('click', () => (isOpen() ? close() : open()));
  showTreeButton.addEventListener('click', () => {
    showTree();
    const first = byId('tree-container')?.querySelector('[role="treeitem"][tabindex="0"]');
    (first || toggleButton).focus({ preventScroll: true });
  });

  if (typeof ResizeObserver === 'function') {
    let frame = 0;
    new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (available()) drawStrip();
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
    /** The folder, or something it is furnished with, changed. */
    async refresh() {
      if (!available()) {
        close();
        takeDown();
        render();
      }
      if (panel.hidden && available()) render();
      if (instance) await instance.refresh();
      else await readKit();
    },
  };
}
