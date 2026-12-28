// The kit in the sidebar, above the file tree (#1690): one of the two has the
// height, the other is one line.
//
//  - **Closed** is the normal case: a line with the word, the symbols of what
//    only this workspace has, and the files below it.
//  - **Open** the kit has the height; of the tree one line is left, and a
//    click on it brings the files back.
//
// On top stands the switch *This workspace | Global* (#1696): under *Global*
// is what holds in every workspace, to be looked at, changed, added and
// removed. It needs no open folder; without one it is all there is. A change
// of the workspace leads back to *This workspace*, and the switch follows what
// the preview shows.
//
// Below it is the workspace page (`WorkspacePage.js`), mounted while the panel
// is open: the field, and the kinds, each opening its list in the preview.
// Every start begins with the panel closed.

import contracts from '../generated/contracts.js';
import { onLocaleChange, t, tPlural } from '../i18n.js';
import { roomKit } from '../utils/workspace-list-view.js';
import { initHoverTip } from '../utils/hover-tip.js';
import { stripFit } from '../utils/kit-panel-view.js';
import { symbolAs } from './WorkspaceKinds.js';
import { kitLook } from './WorkspacePage.js';

const { listAtLevel, listOfKind, listOfRef } = contracts;

/** Whose lists the kit opens. */
const LEVELS = Object.freeze({ WORKSPACE: 'workspace', GLOBAL: 'user' });

const line = (paths, size = 14) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${paths}</svg>`;
const HOUSE = '<path d="M4 11.5 12 4.5l8 7V20a1 1 0 0 1-1 1h-4.5v-6h-5v6H5a1 1 0 0 1-1-1Z"/>';
const GLOBE = '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.5 3.5 5.5 3.5 9s-1 6.5-3.5 9c-2.5-2.5-3.5-5.5-3.5-9s1-6.5 3.5-9Z"/>';
const ALERT = '<path d="M12 3 21.8 20.3H2.2z"/><path d="M12 9.6v5M12 17.5v.01"/>';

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
 * @param {{ mount: Function }} deps.page  `createWorkspacePage(...)`
 * @param {() => string|null} deps.getRoot  the open folder
 * @param {() => object|null} [deps.getShown]  the knowledge reference the preview shows, or null
 * @param {(ref: object) => void} [deps.openList]  shows a list in the preview
 * @param {() => void} [deps.reveal]  brings the sidebar back where it is hidden
 */
export function initKitPanel({ api, page, getRoot, getShown = () => null, openList = () => {}, reveal = () => {} }) {
  const byId = (id) => document.getElementById(id);
  const sidebar = byId('sidebar');
  const panel = byId('kit-panel');
  const title = byId('kit-title');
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

  /** *This workspace*, or *Global*; without a folder there is only the latter. */
  let chosenLevel = LEVELS.WORKSPACE;
  /** What is global and needs a look, in words; said at *Global*. */
  let globalAlert = '';
  /** The folder the level was chosen in: in another one it starts anew. */
  let levelRoot = null;
  const levelSwitch = el('div', 'kit-level');

  const isOpen = () => opened;
  const level = () => (getRoot() ? chosenLevel : LEVELS.GLOBAL);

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

  // ── This workspace, or every one (#1696) ────────────────────────────────

  function levelOption(value, name, icon, { disabled = false, alert = '' } = {}) {
    const option = el('label', 'ds-segmented__option');
    const input = el('input', 'ds-segmented__input');
    input.type = 'radio';
    input.name = 'kit-level';
    input.value = value;
    input.checked = level() === value;
    input.disabled = disabled;
    input.addEventListener('change', () => chooseLevel(value));
    const words = el('span', 'kit-level__name');
    words.innerHTML = line(icon);
    words.append(name);
    if (alert) {
      const sign = el('span', 'kit-kind__alert');
      sign.innerHTML = line(ALERT, 13);
      sign.title = alert;
      sign.append(el('span', 'sr-only', alert));
      words.append(sign);
    }
    option.append(input, words);
    return option;
  }

  function drawLevel() {
    const held = levelSwitch.contains(document.activeElement);
    const group = el('div', 'ds-segmented');
    group.setAttribute('role', 'radiogroup');
    group.setAttribute('aria-label', t('kitPanel.level'));
    group.append(
      levelOption(LEVELS.WORKSPACE, t('kitPanel.level.workspace'), HOUSE, { disabled: !getRoot() }),
      levelOption(LEVELS.GLOBAL, t('kitPanel.level.global'), GLOBE, { alert: level() === LEVELS.WORKSPACE ? globalAlert : '' }),
    );
    levelSwitch.replaceChildren(group);
    if (held) group.querySelector('input:checked')?.focus({ preventScroll: true });
    const global = level() === LEVELS.GLOBAL;
    title.replaceChildren();
    if (global) {
      const sign = el('span', 'kit-title__globe');
      sign.innerHTML = line(GLOBE, 16);
      title.append(sign);
    }
    title.append(t(global ? 'kitPanel.global' : 'workspacePage.title'));
  }

  function setLevel(value) {
    if (value === chosenLevel) return;
    chosenLevel = value;
    drawLevel();
    instance?.levelChanged();
  }

  /** The user's own choice: a list on show gives way to the same one at the other level. */
  function chooseLevel(value) {
    setLevel(value);
    const shown = getShown();
    if (!shown || !listAtLevel(shown, LEVELS.WORKSPACE)) return;
    // A kind with nothing to look after globally leads to the first that has.
    openList(listAtLevel(shown, value) ?? listOfKind('memory', value));
  }

  /** The preview shows a list of the other level: the switch follows. */
  function followShown() {
    const shown = getShown();
    const list = shown && listAtLevel(shown, LEVELS.WORKSPACE) ? listOfRef(shown) : null;
    if (isOpen() && getRoot() && list) setLevel(list.source === LEVELS.GLOBAL ? LEVELS.GLOBAL : LEVELS.WORKSPACE);
  }

  /** Another folder starts with itself. */
  function levelOfFolder() {
    if (getRoot() === levelRoot) return;
    levelRoot = getRoot();
    chosenLevel = LEVELS.WORKSPACE;
    globalAlert = '';
    drawLevel();
    instance?.levelChanged();
  }

  // ── Closed and open ─────────────────────────────────────────────────────

  function render() {
    const root = getRoot();
    panel.hidden = false;
    filesHead.hidden = !root;
    sidebar.dataset.kit = isOpen() ? 'open' : 'closed';
    drawLevel();
    toggleButton.setAttribute('aria-expanded', String(isOpen()));
    // The whole line is the button, so no system tooltip over all of it.
    toggleButton.setAttribute('aria-label', t(isOpen() ? 'kitPanel.close' : 'kitPanel.open'));
    showTreeButton.hidden = !isOpen() || !root;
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
  function onRead(read = null) {
    if (read && read.globalAlert !== globalAlert) {
      globalAlert = read.globalAlert;
      drawLevel();
    }
    readKit().catch((err) => console.warn('[kit panel] could not follow:', err?.message ?? err));
  }

  /** Opens it, with the sidebar where that is hidden; `kind` opens there with it. */
  function open({ kind = null } = {}) {
    reveal();
    if (!isOpen()) {
      opened = true;
      // Reopened while closing: the page is still there.
      clearTimeout(closingTimer);
      closingTimer = null;
      body.hidden = false;
      if (!instance) {
        body.append(levelSwitch);
        instance = page.mount(body, { kit: () => kit, level, onRead });
      }
      render();
      followShown();
    }
    if (kind) instance?.reveal(kind);
    return true;
  }

  function close() {
    if (!isOpen()) return;
    const held = body.contains(document.activeElement);
    opened = false;
    visit = null;
    const wait = closingMs();
    if (wait) closingTimer = setTimeout(takeDown, wait);
    else takeDown();
    // The line of the closed kit is about this workspace.
    chosenLevel = LEVELS.WORKSPACE;
    render();
    if (held) toggleButton.focus({ preventScroll: true });
  }

  /** The files come back. */
  function showTree() {
    close();
  }

  /**
   * *What do you need here?* (⌘J): opens the panel on the field, which then is
   * about this workspace, whatever level was on show. Escape leads
   * back to where the keyboard was. Without a folder it opens nothing: false.
   */
  function find() {
    if (!getRoot()) return false;
    const from = document.activeElement;
    if (!panel.contains(from) || !isOpen()) visit = { from, opened: !isOpen() };
    open();
    setLevel(LEVELS.WORKSPACE);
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
        drawStrip();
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

  levelRoot = getRoot();
  render();

  return {
    isOpen, open, close, find, showTree,
    /** The preview shows another file (#1691): the mark on its kind follows, and the level (#1696). */
    markShown() {
      followShown();
      instance?.markShown();
    },
    /** The folder, or something it is furnished with, changed. */
    async refresh() {
      if (getRoot() !== levelRoot) {
        levelOfFolder();
        render();
      }
      if (instance) await instance.refresh();
      else await readKit();
    },
  };
}
