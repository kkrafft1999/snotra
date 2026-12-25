// The workspace page (#1579, concept `docs/concepts/workspace-concept.md`
// section 4): everything the open folder has, in one place. Since #1640 it
// opens in a dialog over the window (`WorkspaceDialog.js`) instead of in the
// middle column, where it took the place of the file on show.
//
// Step 1 of the concept makes the workspace *visible*: the page reads today's
// settings, and each row leads to the setting that changes it. Tool groups,
// MCP servers and the user's skills are changed on the page itself (#1581):
// a row menu sets them to *Off here*, *On here only* or back to *As
// everywhere* for this workspace; the base kit stays in the settings. The
// same menu sets the workspace's own values (#1582): memory, rules and
// AGENTS.md of the folder, the Python interpreter (through a small dialog),
// the default model, and reading other workspaces' chats. The workspace's
// environment variables (#1560) are added here — the first *Add …* of the
// page — and edited or removed through their row menu.
//
// Since #1681 it is sorted by the kinds of `agent-text-sources.svg`: the
// complete view (`WorkspaceKinds.js`) with a compartment per kind, and next to
// it the kind that is open, with its rows. Only the open kind is drawn.
//
// Since #1583 the page is where a workspace is set up: a list ends in an
// *Add …* — a folder outside, an MCP server, a program, a variable, a skill,
// a host — and what belongs to this workspace has *Remove* and *Make
// available everywhere* in its menu. Mode, sandbox and phone access are
// switched from their rows. The settings keep the base kit.
//
// The head carries the workspace's sign (#1679); a click on it opens the choice
// of another one (`WorkspaceSignPicker.js`).
//
// Above it stands the field *What do you need here?* (#1682,
// `WorkspaceFinder.js`), out of the scroll area. While something is typed the
// hits take the page's place. By ⌘J / Ctrl+J the field opens alone, in a small
// dialog, until something leads to the page: the same page, with the same
// reads and the same calls.
//
// The dialog mounts the page when it opens and takes it down when it closes.
// While it is shown it reads again when the folder changes, when a
// permission, a skill or the phone's access changes, and when the language
// switches.
//
// Since #1690 the same page also stands in the sidebar, above the file tree
// (`KitPanel.js`): `panel` draws its kinds as a plain list, blue where this
// workspace differs, and opens one in its place. Rows, menus, field and calls
// are the dialog's; what belongs to a whole page — its head, what is missing,
// tidying up — stays there.
//
// The page scrolls only itself (#1639). `focus()` and `scrollIntoView()`
// scroll every scrollable ancestor, and the window is one of them: once the
// page had scrolled as far as it could, the rest of the way came from the
// document, and title bar and headers slid out of sight. So every focus here
// passes `preventScroll`, and `reveal()` scrolls the page alone.

import { APP_LOCALES, t, tMessage, tPlural } from '../i18n.js';
import contracts from '../generated/contracts.js';
import {
  ADD_ACTIONS,
  MENU_ACTIONS,
  SETTING_MENU_KIND,
  describeWorkspacePage,
  rowsOfKinds,
  panelRuleRows,
  panelSkillRows,
} from '../utils/workspace-page-view.js';
import { arrangeSection, createPlaces } from '../utils/workspace-kind-view.js';
import { applyMenuItem, readWorkspace } from '../utils/workspace-changes.js';
import { isCancelledResult } from '../state/tool-permissions.js';
import { openInterpreterDialog } from './WorkspaceInterpreterDialog.js';
import { openEnvironmentVariableDialog } from './EnvironmentVariableDialog.js';
import { openHostDialog } from './HostDialog.js';
import { openWorkspaceRuleDialog } from './WorkspaceRuleDialog.js';
import { describeSetupListStatus } from '../utils/setup-list-view.js';
import { SIGN_LOOKS, furnishingSymbol, workspaceSign } from './WorkspaceSign.js';
import { kindMarkNodes, kindPicture, renderKinds, symbolAs } from './WorkspaceKinds.js';
import { createSignPicker } from './WorkspaceSignPicker.js';
import { createWorkspaceFinder } from './WorkspaceFinder.js';
import { createWorkspaceTidy } from './WorkspaceTidy.js';

const { WORKSPACE_KIND_COLUMNS, knowledgeRefKey } = contracts;

/** A read that answers within this shows no loading line at all. */
const LOADING_DELAY_MS = 150;

/** The sign in the head of the page (#1679), in px. */
const HEAD_SIGN_PX = 52;

/** The sign in front of the field, where it stands alone (#1682). */
const FIELD_SIGN_PX = 34;

/** The symbol in front of a row, where a list holds more than one sort of thing. */
const ROW_SYMBOL_PX = 26;

/** The symbol of a kind in the sidebar (#1690), in px. */
const PANEL_SYMBOL_PX = 24;
/** A row menu in the sidebar keeps this far from the window's edges and from its button, in px. */
const PANEL_MENU_MARGIN_PX = 8;
const PANEL_MENU_GAP_PX = 4;

/** Room left above or below what the page scrolls to, in px. */
const REVEAL_MARGIN_PX = 16;

/** From this many rows on a kind says at its top what it is divided into. */
const JUMPS_FROM_ROWS = 10;

/** The chip each scope carries (#1579, #1581): icon and message key. */
const SCOPE_CHIPS = Object.freeze({
  everywhere: { icon: 'globeSmall', key: 'workspacePage.scope.everywhere' },
  here: { icon: 'pin', key: 'workspacePage.scope.here' },
  offHere: { icon: 'pinOff', key: 'workspacePage.scope.offHere' },
  readOnly: { icon: 'eye', key: 'workspacePage.scope.readOnly' },
});

/** The chip of a row. A server that is on everywhere and only reads here says that (#1685). */
const chipScopeOf = (entry) => (entry.readsOnly && entry.scope === 'everywhere' ? 'readOnly' : entry.scope);

/** What the menu of a row shows: not what a control in the row does already (#1685). */
const shownItems = (entry) => (entry.menu?.items || []).filter((item) => !item.inControl);

const SVG = (body, size = 16) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;

/** Outline icons in one stroke; decorative — the words carry the meaning. */
const ICONS = Object.freeze({
  room: '<path d="M2.5 7 8 2.5 13.5 7v6.5h-11z"/><path d="M6.5 13.5V10h3v3.5"/>',
  folder: '<path d="M1.8 4.2c0-.6.5-1 1-1h3.3l1.4 1.6h5.7c.6 0 1 .4 1 1v6.6c0 .6-.4 1-1 1H2.8c-.5 0-1-.4-1-1z"/>',
  wrench: '<path d="M9.8 2.3a3.2 3.2 0 0 0-3.9 4.1L2.4 9.9a1.3 1.3 0 0 0 1.8 1.8l3.5-3.5a3.2 3.2 0 0 0 4.1-3.9L9.9 6.2 8.4 5.8 8 4.3z"/>',
  book: '<path d="M2.5 3c2-.6 3.8-.4 5.5.9 1.7-1.3 3.5-1.5 5.5-.9v9.6c-2-.6-3.8-.4-5.5.9-1.7-1.3-3.5-1.5-5.5-.9z"/><path d="M8 3.9v9.6"/>',
  link: '<path d="M6.8 9.2a2.6 2.6 0 0 0 3.7 0l2.1-2.1a2.6 2.6 0 0 0-3.7-3.7l-.8.8"/><path d="M9.2 6.8a2.6 2.6 0 0 0-3.7 0L3.4 8.9a2.6 2.6 0 0 0 3.7 3.7l.8-.8"/>',
  sliders: '<path d="M3 4h6M12 4h1M3 8h1M7 8h6M3 12h5M11 12h2"/><circle cx="10.5" cy="4" r="1.5"/><circle cx="5.5" cy="8" r="1.5"/><circle cx="9.5" cy="12" r="1.5"/>',
  search: '<circle cx="7" cy="7" r="4.2"/><path d="m10.2 10.2 3.3 3.3"/>',
  file: '<path d="M4 1.8h5l3 3v9.4H4z"/><path d="M9 1.8v3h3"/>',
  term: '<rect x="1.8" y="2.8" width="12.4" height="10.4" rx="1.2"/><path d="m4.5 6.3 2 1.7-2 1.7M8 10h3.5"/>',
  globe: '<circle cx="8" cy="8" r="6"/><path d="M2 8h12M8 2c1.7 1.8 2.5 3.8 2.5 6S9.7 12.2 8 14c-1.7-1.8-2.5-3.8-2.5-6S6.3 3.8 8 2z"/>',
  image: '<rect x="2" y="2.8" width="12" height="10.4" rx="1.2"/><circle cx="5.7" cy="6.2" r="1.1"/><path d="m2.5 12 3.6-3.5 2.4 2.3 1.8-1.6 3.2 2.8"/>',
  plug: '<path d="M6 1.8v3M10 1.8v3M4.2 4.8h7.6v2.6a3.8 3.8 0 0 1-7.6 0z"/><path d="M8 11.2v3"/>',
  list: '<path d="M6 4h7.5M6 8h7.5M6 12h7.5"/><circle cx="3" cy="4" r=".6"/><circle cx="3" cy="8" r=".6"/><circle cx="3" cy="12" r=".6"/>',
  bulb: '<path d="M5.6 10.4A4.3 4.3 0 1 1 10.4 10.4c-.6.5-.9 1.1-.9 1.8H6.5c0-.7-.3-1.3-.9-1.8z"/><path d="M6.5 14.2h3"/>',
  chat: '<path d="M2.2 3.8c0-.6.4-1 1-1h9.6c.6 0 1 .4 1 1v6.4c0 .6-.4 1-1 1H7l-3 2.5v-2.5h-.8c-.6 0-1-.4-1-1z"/>',
  shield: '<path d="M8 1.6 3.2 3.4v3.9c0 3 2 5.5 4.8 6.7 2.8-1.2 4.8-3.7 4.8-6.7V3.4z"/>',
  shieldOff: '<path d="M8 1.6 3.2 3.4v3.9c0 3 2 5.5 4.8 6.7 2.8-1.2 4.8-3.7 4.8-6.7V3.4z"/><path d="M1.8 1.8 14.2 14.2"/>',
  phone: '<rect x="4.2" y="1.6" width="7.6" height="12.8" rx="1.4"/><path d="M7 12h2"/>',
  globeSmall: '<circle cx="8" cy="8" r="5.6"/><path d="M2.4 8h11.2M8 2.4c1.6 1.7 2.3 3.6 2.3 5.6S9.6 11.9 8 13.6C6.4 11.9 5.7 10 5.7 8S6.4 4.1 8 2.4z"/>',
  pin: '<path d="M8 14.2s4.6-4.1 4.6-7.6a4.6 4.6 0 0 0-9.2 0c0 3.5 4.6 7.6 4.6 7.6z"/><circle cx="8" cy="6.6" r="1.6"/>',
  pinOff: '<path d="M8 14.2s4.6-4.1 4.6-7.6a4.6 4.6 0 0 0-9.2 0c0 3.5 4.6 7.6 4.6 7.6z"/><path d="M2.2 2.2 13.8 13.8"/>',
  eye: '<path d="M1.6 8S4 3.8 8 3.8 14.4 8 14.4 8 12 12.2 8 12.2 1.6 8 1.6 8z"/><circle cx="8" cy="8" r="1.9"/>',
  check: '<path d="m3.2 8.4 3 3 6.6-6.8"/>',
  alert: '<path d="M8 1.9 14.6 13.6H1.4z"/><path d="M8 6.4v3.4M8 11.7v.01"/>',
  partly: '<circle cx="8" cy="8" r="5.6"/><path d="M8 2.4a5.6 5.6 0 0 1 0 11.2z" fill="currentColor"/>',
  dot: '<circle cx="8" cy="8" r="3.2"/>',
  open: '<path d="M9.5 2.5h4v4M13.5 2.5 7.5 8.5"/><path d="M12 9.5v3.2c0 .5-.4.8-.8.8H3.3c-.5 0-.8-.3-.8-.8V4.8c0-.4.3-.8.8-.8h3.2"/>',
  back: '<path d="M10 3.5 5.5 8l4.5 4.5"/>',
  model: '<rect x="4.2" y="4.2" width="7.6" height="7.6" rx="1.2"/><path d="M6.5 1.8v2.4M9.5 1.8v2.4M6.5 11.8v2.4M9.5 11.8v2.4M1.8 6.5h2.4M1.8 9.5h2.4M11.8 6.5h2.4M11.8 9.5h2.4"/>',
  more: '<circle cx="3.5" cy="8" r=".9" fill="currentColor"/><circle cx="8" cy="8" r=".9" fill="currentColor"/><circle cx="12.5" cy="8" r=".9" fill="currentColor"/>',
  variable: '<path d="M5.2 2.5c-1.4 0-1.9.7-1.9 1.8v1.9c0 .8-.5 1.4-1.3 1.8.8.4 1.3 1 1.3 1.8v1.9c0 1.1.5 1.8 1.9 1.8M10.8 2.5c1.4 0 1.9.7 1.9 1.8v1.9c0 .8.5 1.4 1.3 1.8-.8.4-1.3 1-1.3 1.8v1.9c0 1.1-.5 1.8-1.9 1.8"/>',
  plus: '<path d="M8 3.2v9.6M3.2 8h9.6"/>',
  trash: '<path d="M2.8 4.2h10.4M6.2 4.2V2.8h3.6v1.4M4 4.2l.6 9h6.8l.6-9"/>',
  pencil: '<path d="M10.6 2.6a1.4 1.4 0 0 1 2 2L5.4 11.8l-2.6.6.6-2.6z"/>',
  block: '<circle cx="8" cy="8" r="5.6"/><path d="m4 4 8 8"/>',
});

/** The icon of each choice in the row menu: where the item ends up. */
const CHOICE_ICONS = Object.freeze({
  here: 'pin',
  offHere: 'pinOff',
  inherit: 'globeSmall',
  interpreter: 'pin',
  promote: 'globeSmall',
  remove: 'trash',
  edit: 'pencil',
  'add-read': 'folder',
  'add-write': 'folder',
  settings: 'open',
  'sandbox-on': 'shield',
  'sandbox-off': 'shieldOff',
  'phone-open': 'phone',
  'phone-close': 'phone',
});

/** The icon of an *Add …* entry, by the group it adds to. */
const ADD_ICONS = Object.freeze({ mcp: 'plug', skill: 'book' });

/** A menu id that belongs to a group's *Add …* button rather than to a row. */
const ADD_MENU = 'add:';

/** The menus that say where an item applies (#1581, #1582); the others say what can be done with it. */
const SCOPE_MENU_KINDS = new Set(['tools', 'mcpServers', 'skills', SETTING_MENU_KIND]);

/** A row menu's name: where it applies, or what can be done with it. */
function menuLabel(entry) {
  return SCOPE_MENU_KINDS.has(entry.menu?.kind)
    ? t('workspacePage.menu.label', { name: entry.name })
    : t('workspacePage.menu.actions', { name: entry.name });
}

/** Every list of the page. */
const sectionsOf = (model) => (model?.kinds || []).flatMap((kind) => kind.sections);

const STATE_ICONS = Object.freeze({ on: 'check', off: null, partly: 'partly', attention: 'alert', warning: 'shieldOff', neutral: 'dot', value: null });

function icon(name, size) {
  const span = document.createElement('span');
  span.className = 'ws-icon';
  span.innerHTML = SVG(ICONS[name] || ICONS.dot, size);
  return span;
}

/** The page's signs, for the overview of all workspaces (#1583). */
export function workspaceIcon(name, size = 14) {
  return icon(name, size);
}

/**
 * A state as the page shows it: icon and words in one badge. The switcher
 * borrows it for its readiness line (#1579), so both say it the same way.
 */
export function workspaceStateBadge(kind, text) {
  const badge = el('span', `ws-state ws-state--${kind}`);
  const stateIcon = STATE_ICONS[kind];
  if (stateIcon) badge.append(icon(stateIcon, 12));
  badge.append(el('span', '', text));
  return badge;
}

/** How a kind's symbol looks in the sidebar (#1690, #1691): pale or struck through only where it is off. */
export function kitLook(said) {
  if (said?.off) return said.own ? 'offHere' : 'off';
  return 'own';
}

/** What a kind says beside its name in the sidebar: that it is off, or runs unprotected; else nothing. */
function exceptionOf(said) {
  if (said?.off) return t(said.own ? 'kitPanel.offHere' : 'kitPanel.off');
  return said?.sandboxOff ? t('workspaceList.kit.sandboxOff') : '';
}

/** The sign that something needs a look, with what it is for the pointer and the ear. */
function alertSign(text) {
  const sign = el('span', 'kit-kind__alert');
  sign.title = text;
  sign.append(icon('alert', 13), el('span', 'sr-only', text));
  return sign;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/**
 * @param {object} deps
 * @param {object} deps.api
 * @param {() => string|null} deps.getRoot  the open folder
 * @param {() => string} [deps.getHomeDir]  for `~` in paths
 * @param {(request: object) => void} [deps.openSettings]  `settingsModal.openSettingsModal`
 * @param {{ open: Function, close?: Function }|null} [deps.allowanceDialog]  the program dialog (#408), for *Add program…*
 * @param {ReturnType<import('../state/workspace-signs.js').createWorkspaceSigns>|null} [deps.signs]
 *   the signs of the workspaces (#1679); without them the head has a plain tile
 * @param {((file: { kind: string, source: string, name: string }) => void)|null} [deps.openFile]
 *   shows a knowledge file in the preview (#1691); without it a name is only a name
 * @param {() => string} [deps.shownFile]  the `knowledgeRefKey` of the one on show there
 */
export function createWorkspacePage({
  api, getRoot, getHomeDir = () => '', openSettings = () => {}, allowanceDialog = null, openSetupList = null, openWelcome = null,
  signs = null, openFile = null, shownFile = () => '',
}) {
  /**
   * Draws the page into `hostEl`. `headHost` takes the head — the folder's
   * name and path — where it should stay in sight, the dialog's header; and
   * `labelHost` carries the page's name. Without them both stay on the page,
   * which is then a region of its own.
   *
   * With `alone` it starts as nothing but the field (#1682); `onGrow` hears
   * when the page comes out from behind it. `noteHost` takes the line that
   * says where a change applies.
   *
   * With `panel` it is the sidebar's (#1690): `panel.kit()` gives the words
   * beside each kind (`roomKit`), `panel.onRead` hears that the page has read.
   */
  function mount(hostEl, { headHost = null, labelHost = null, noteHost = null, alone: startsAlone = false, onGrow = () => {}, panel = null } = {}) {
    const page = el('div', panel ? 'ws-page ws-page--panel' : 'ws-page');
    // Panel and dialog can stand in the document together; their ids must not meet.
    const idOf = (id) => (panel ? `kit-${id}` : id);
    const labelled = labelHost || page;
    if (!labelHost) page.setAttribute('role', 'region');
    /** The field stands alone, the page behind it. */
    let alone = startsAlone;
    /** Where the page stood when the hits took its place. */
    let coveredAt = 0;
    /** The rows there were when an *Add …* was opened from the field: what is new afterwards came from it. */
    let addingFrom = null;
    let model = null;
    /** The kind that is open next to the complete view, or null — kept across redraws and folder switches. */
    let openKind = null;
    /** Where its rows stood when it was opened; they stay there until it is opened again. */
    let places = createPlaces();
    let placesRoot = null;
    /** What main said of the folder's setup list when the page read (#1584). */
    let setupList = null;
    /** What main said the last chats had no use for (#1686). */
    let unused = null;
    /** The tools the page read last: what *Add rule…* can name. */
    let toolNames = [];
    /** Where to go once the page has read: `{ kind, id }` (#1583). */
    let pendingReveal = null;
    let loading = false;
    // The loading line, once a read has taken long enough to need one.
    let loadingShown = false;
    let failed = false;
    let ticket = 0;
    let loadingTimer = null;
    let unmounted = false;
    // The row whose menu is open, kept across redraws (#1581).
    let menuRow = null;
    // A row whose change is under way: its menu button takes no second click.
    let busyRow = null;
    /** The servers whose tools are shown one by one (#1685). */
    const openTools = new Set();
    // A short word under a row after a change that did not go through.
    const notes = new Map();
    // The interpreter dialog while it is open (#1582).
    let dialog = null;
    // The choice of a sign while it is open (#1679), kept across redraws.
    let signPicker = null;

    /** Reads again; a failure is logged, the page keeps what it showed. */
    function reload() {
      load().catch((err) => console.warn('[workspace page] could not be drawn:', err));
    }

    const subscriptions = [
      api.onToolPermissionsChanged?.(reload),
      api.onSkillsChanged?.(reload),
      api.remote?.onReleasesChanged?.(reload),
      api.developerMode?.onChange?.(reload),
      signs?.subscribe(drawSign),
    ].filter((off) => typeof off === 'function');

    async function load() {
      if (unmounted) return;
      const root = getRoot();
      const mine = ++ticket;
      if (root !== findingIn) {
        // What was typed and changed was about the workspace before.
        findingIn = root;
        addingFrom = null;
        model = null;
        finder.reset();
        tidy.reset();
        cover();
      }
      if (!root) {
        model = null;
        render();
        return;
      }
      loading = true;
      failed = false;
      clearTimeout(loadingTimer);
      // Only a slow read shows the loading line; a quick one would flash it.
      loadingTimer = setTimeout(() => {
        if (mine !== ticket || !loading) return;
        loadingShown = true;
        render();
      }, LOADING_DELAY_MS);
      let sources;
      try {
        sources = await readWorkspace(api, root);
      } catch (err) {
        console.warn('[workspace page] reading failed:', err?.message ?? err);
        sources = null;
      }
      if (unmounted || mine !== ticket) return;
      loading = false;
      loadingShown = false;
      clearTimeout(loadingTimer);
      if (!sources) {
        failed = true;
        render();
        finder.refresh({ failure: true });
        return;
      }
      model = describeWorkspacePage(sources, { root, homeDir: getHomeDir() || sources.overview?.homeDir || '' });
      setupList = sources.setupList;
      unused = sources.unused;
      toolNames = [...new Set((Array.isArray(sources.config?.tools) ? sources.config.tools : [])
        .map((tool) => tool?.name).filter((name) => typeof name === 'string' && name))].sort();
      render();
      finder.refresh();
      if (pendingReveal) revealTarget();
      else noticeAdded();
      panel?.onRead?.();
    }

    // ── The field (#1682) ───────────────────────────────────────────────

    /** The hits take the page's place, or give it back where it stood. */
    function cover() {
      const covered = Boolean(getRoot()) && (alone || finder.query() !== '');
      if (covered && !page.hidden) coveredAt = page.scrollTop;
      const back = !covered && page.hidden;
      page.hidden = covered;
      if (noteHost) noteHost.hidden = !covered;
      if (back) page.scrollTop = coveredAt;
    }

    /** The page comes out from behind the field. */
    function grow() {
      if (!alone) return;
      alone = false;
      finder.setAlone(false);
      onGrow();
      drawFieldSign();
      render();
      cover();
    }

    /** From a hit to the page: its row, or its kind. */
    function showOnPage({ kind, id }) {
      grow();
      finder.empty();
      cover();
      if (id) showRow({ id, kind });
      else openFromCell(kind);
    }

    /** The complete view, with the keyboard on its heading. */
    function seeEverything() {
      grow();
      focusOn(byFocusKey('heading'));
    }

    /**
     * The start of the field while it stands alone and nothing is typed: how
     * this workspace differs, and what could be put away (#1686).
     */
    function renderStart() {
      return alone && model?.fullPath === getRoot() ? tidy.node({ alone: true, onSame: seeEverything }) : null;
    }

    /** The keyboard to what has `key`, in the field that stands alone or on the page. */
    function focusTidy(key) {
      const node = alone ? finder.node.querySelector(`[data-focus-key="${CSS.escape(key)}"]`) : byFocusKey(key);
      if (node) node.focus({ preventScroll: true });
      else if (alone) finder.focus();
      else focusOn(byFocusKey('tidy:start') || byFocusKey('heading'));
      if (node) reveal(node);
    }

    function drawFieldSign() {
      const sign = alone && signs ? workspaceSign(signs.signOf(getRoot()), { size: FIELD_SIGN_PX, look: SIGN_LOOKS.HERE }) : null;
      sign?.setAttribute('aria-hidden', 'true');
      finder.setLead(sign);
    }

    /** One change from the field: the call of the row's own menu, then a fresh read. */
    async function changeFromField(entry, item) {
      const root = getRoot();
      if (!root || !entry?.menu) return null;
      const answer = await applyMenuItem(api, root, entry, item);
      if (answer?.ok && !unmounted) await load();
      return answer;
    }

    const rowIds = () => new Set(rowsOfKinds(model?.kinds).map((entry) => entry.id));

    /** An *Add …* found in the field: the same dialog, or the same question of the system. */
    function addFromField(entry) {
      const root = getRoot();
      if (!root) return;
      addingFrom = rowIds();
      if (entry.item?.action === MENU_ACTIONS.ADD_FOLDER) {
        applyMenuItem(api, root, { menu: { kind: 'add' } }, entry.item)
          .then((answer) => {
            if (unmounted || isCancelledResult(answer)) return null;
            if (answer?.ok) return load();
            finder.report(entry.id, (answer && tMessage(answer.error)) || t('workspacePage.menu.failed'));
            return null;
          })
          .catch((err) => console.warn('[workspace page] the folder could not be added:', err?.message ?? err));
        return;
      }
      onAdd(entry.add, { typed: entry.typed || '' });
    }

    /** What an *Add …* of the field brought in, handed to it with the way back. */
    function noticeAdded() {
      if (!addingFrom || !page.hidden) return;
      const fresh = rowsOfKinds(model?.kinds).filter((entry) => !addingFrom.has(entry.id) && entry.menu?.items.some((item) => item.choice === 'remove'));
      if (fresh.length === 0) return;
      addingFrom = null;
      finder.added(fresh.map((entry) => entry.id));
    }

    /** Is `node` part of the page — its body or its head? */
    function holds(node) {
      return Boolean(node) && (page.contains(node) || Boolean(headHost?.contains(node)));
    }

    function byFocusKey(asked) {
      // In the panel a kind's own line is its heading, and the first one the page's.
      if (panel && asked === 'heading') return page.querySelector('.kit-kind__open');
      const key = panel && asked === 'kind-heading' ? `kind:${openKind}` : asked;
      const selector = `[data-focus-key="${CSS.escape(key)}"]`;
      return page.querySelector(selector) || headHost?.querySelector(selector) || null;
    }

    function prefersReducedMotion() {
      return window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches === true;
    }

    /**
     * Scrolls the page — and nothing around it — so that `node` is in sight:
     * `nearest` only when it is not, `start` with its top near the page's.
     */
    function reveal(node, { block = 'nearest', smooth = false } = {}) {
      if (!node || !page.contains(node)) return;
      const view = page.getBoundingClientRect();
      const box = node.getBoundingClientRect();
      let top = null;
      if (block === 'start' || box.top < view.top) top = page.scrollTop + box.top - view.top - REVEAL_MARGIN_PX;
      else if (box.bottom > view.bottom) top = page.scrollTop + box.bottom - view.bottom + REVEAL_MARGIN_PX;
      if (top === null) return;
      const behavior = smooth && !prefersReducedMotion() ? 'smooth' : 'auto';
      if (typeof page.scrollTo === 'function') page.scrollTo({ top: Math.max(0, top), behavior });
      else page.scrollTop = Math.max(0, top);
    }

    /** Focus without the browser scrolling for it; the page shows `node` itself. */
    function focusOn(node, { scroll = true } = {}) {
      // Behind the field nothing can take the keyboard; it goes back to the field.
      if (page.hidden) {
        finder.focus();
        return;
      }
      if (!node) return;
      node.focus({ preventScroll: true });
      // A menu of the panel lies above the page, not in it.
      if (scroll && !(panel && node.closest('.ws-menu'))) reveal(node);
    }

    function render() {
      // Where the focus was, by what it is rather than which node it was.
      const focusKey = holds(document.activeElement) ? document.activeElement.dataset.focusKey || null : null;
      const scrollTop = page.scrollTop;
      page.replaceChildren();
      headHost?.replaceChildren();
      const root = getRoot();
      finder.node.hidden = !root;
      if (!root) {
        labelled.removeAttribute('aria-label');
        cover();
        page.append(renderEmpty());
        return;
      }
      const shownModel = model?.fullPath === root ? model : null;
      const head = renderHead(shownModel, root);
      labelled.setAttribute('aria-label', t(alone ? 'workspaceSearch.region' : 'workspacePage.region', { name: head.dataset.name }));
      if (noteHost) noteHost.textContent = t('workspaceSearch.scope', { name: head.dataset.name });
      if (headHost) headHost.append(head);
      else if (!panel) page.append(head);
      const status = el('p', 'ws-page__status');
      status.setAttribute('role', 'status');
      page.append(status);
      if (failed) {
        status.textContent = t('workspacePage.failed');
        status.classList.add('ws-page__status--error');
      }
      const showing = model && model.fullPath === root;
      if (!showing) {
        page.setAttribute('aria-busy', 'true');
        if (loading && loadingShown) {
          status.classList.add('ws-page__status--loading');
          status.textContent = t('workspacePage.loading');
        }
        return;
      }
      page.removeAttribute('aria-busy');
      if (panel) page.append(renderPanelKinds());
      else renderWhole();
      // A menu open before the redraw stays open, as long as its row is shown.
      const menuEntry = menuRow ? rowEntry(menuRow) : null;
      if (shownItems(menuEntry || {}).length > 0 && menuButton(menuRow)?.isConnected) showMenu(menuRow, menuEntry);
      else menuRow = null;
      page.scrollTop = scrollTop;
      // The scroll position is back already; the focus must not move it.
      if (focusKey) focusOn(byFocusKey(focusKey), { scroll: false });
    }

    /** Everything the dialog shows: what is missing, what differs, the kinds, the way to the welcome. */
    function renderWhole() {
      const list = renderSetupList(setupList);
      if (list) page.append(list);
      page.append(renderGaps(model.gaps));
      // While a kind is open its rows are what it is about; the overview steps aside.
      const tidying = !alone && !openKind ? tidy.node() : null;
      if (tidying) page.append(tidying);
      page.append(renderBody());
      if (typeof openWelcome === 'function') page.append(renderWelcomeLine());
    }

    // ── The row menu (#1581) ────────────────────────────────────────────
    //
    // The keyboard model of the folder switcher (#583, #638): the focus goes
    // into the menu when it opens, the arrows, Home and End move it, Escape
    // hands it back to the button, and Tab past it closes it.

    /** The list whose *Add …* has `action`. */
    function addGroup(action) {
      return sectionsOf(model).find((section) => section.add?.action === action) || null;
    }

    /** The list that holds row `id`. */
    function groupOf(id) {
      return sectionsOf(model).find((section) => section.rows.some((entry) => entry.id === id)) || null;
    }

    /**
     * What a menu id stands for: a row, or — for `add:<action>` — the
     * *Add …* of a group, as an entry with a menu of its own (#1583).
     */
    function rowEntry(id) {
      if (String(id).startsWith(ADD_MENU)) {
        const add = addGroup(String(id).slice(ADD_MENU.length))?.add;
        return add?.menu ? { name: add.label, add: true, menu: { kind: 'add', items: add.menu } } : null;
      }
      return rowsOfKinds(model?.kinds).find((entry) => entry.id === id) || null;
    }

    function rowNode(id) {
      return page.querySelector(`.ws-row[data-row="${CSS.escape(id)}"]`);
    }

    function menuButton(id) {
      if (String(id).startsWith(ADD_MENU)) {
        return page.querySelector(`.ws-group__add[data-add="${CSS.escape(String(id).slice(ADD_MENU.length))}"]`);
      }
      return rowNode(id)?.querySelector('.ws-row__menu-btn') || null;
    }

    function menuItems(id) {
      return [...(menuButton(id)?.parentElement?.querySelectorAll('.ws-menu [role^="menuitem"]') || [])];
    }

    /** Where a short word about a change goes: under the row, or under the group's *Add …*. */
    function noteNode(id) {
      if (String(id).startsWith(ADD_MENU)) return page.querySelector(`.ws-group__note[data-add="${CSS.escape(String(id).slice(ADD_MENU.length))}"]`);
      return rowNode(id)?.querySelector('.ws-row__note') || null;
    }

    /** Draws the menu of row `id` under its button, without moving the focus. */
    function showMenu(id, entry) {
      const button = menuButton(id);
      const actions = button?.parentElement;
      if (!actions) return null;
      actions.querySelector('.ws-menu')?.remove();
      const menu = el('div', 'ws-menu');
      menu.id = idOf(`ws-menu-${String(id).replace(/[^A-Za-z0-9_-]/g, '-')}`);
      menu.setAttribute('role', 'menu');
      // An *Add …* menu is named by its button; a row's by what it changes.
      menu.setAttribute('aria-label', entry.add ? entry.name : menuLabel(entry));
      shownItems(entry).forEach((item, index) => {
        const option = el('button', 'ws-menu__item');
        option.type = 'button';
        // A list to pick one from — the default model (#1582) — says which is picked.
        const radio = typeof item.checked === 'boolean';
        option.setAttribute('role', radio ? 'menuitemradio' : 'menuitem');
        if (radio) option.setAttribute('aria-checked', item.checked ? 'true' : 'false');
        option.tabIndex = -1;
        option.dataset.choice = item.choice;
        option.dataset.focusKey = `menu:${id}:${item.choice}`;
        let lead;
        if (radio) {
          lead = item.checked ? icon('check', 14) : el('span', 'ws-icon');
        } else if (item.action === MENU_ACTIONS.ADD_SCOPE) {
          // The row's own sign, so the menu reads like the rows it switches on.
          lead = icon((item.icon && ICONS[item.icon] ? item.icon : null) || ADD_ICONS[addGroupKind(id)] || 'plus', 14);
        } else {
          lead = icon(CHOICE_ICONS[item.choice] || 'dot', 14);
        }
        lead.classList.add('ws-menu__icon');
        if (item.separated) option.classList.add('ws-menu__item--separated');
        const words = el('span', 'ws-menu__text');
        // The item is named by what it shows — the choice, then what it does
        // (WCAG 2.5.3, label in name): a name of the choice alone left the
        // visible description out of it.
        const label = el(item.labelCode ? 'code' : 'span', item.labelCode ? 'ws-menu__label ws-menu__label--code' : 'ws-menu__label', item.label);
        if (item.labelLang) label.lang = item.labelLang;
        words.append(label);
        if (item.description) words.append(el('span', 'ws-menu__desc', item.description));
        option.append(lead, words);
        option.addEventListener('click', (e) => {
          e.stopPropagation();
          choose(id, entry, item).catch((err) => console.warn('[workspace page] the choice could not be applied:', err?.message ?? err));
        });
        menu.append(option);
      });
      menu.addEventListener('keydown', (e) => onMenuKey(e, id));
      actions.append(menu);
      button.setAttribute('aria-expanded', 'true');
      button.setAttribute('aria-controls', menu.id);
      menuRow = id;
      placeMenu(menu, button);
      return menu;
    }

    /** Upwards when the page has no room under the row but has it above. */
    function placeMenu(menu, button) {
      if (panel) {
        placePanelMenu(menu, button);
        return;
      }
      const room = page.getBoundingClientRect();
      const at = button.getBoundingClientRect();
      const height = menu.getBoundingClientRect().height;
      const up = at.bottom + height + 8 > room.bottom && at.top - height - 8 >= room.top;
      menu.classList.toggle('ws-menu--up', up);
    }

    /**
     * The sidebar is too narrow and often too low for a menu: it opens in the
     * top layer, right-aligned with its button, inside the window.
     */
    function placePanelMenu(menu, button) {
      menu.classList.add('ws-menu--floating');
      if (!menu.hasAttribute('popover')) {
        menu.setAttribute('popover', 'manual');
        menu.showPopover?.();
      }
      const at = button.getBoundingClientRect();
      const size = menu.getBoundingClientRect();
      const { innerWidth, innerHeight } = window;
      const left = Math.min(at.right - size.width, innerWidth - size.width - PANEL_MENU_MARGIN_PX);
      const below = at.bottom + PANEL_MENU_GAP_PX;
      const above = at.top - PANEL_MENU_GAP_PX - size.height;
      const top = below + size.height + PANEL_MENU_MARGIN_PX > innerHeight && above >= PANEL_MENU_MARGIN_PX ? above : below;
      menu.style.left = `${Math.max(PANEL_MENU_MARGIN_PX, left)}px`;
      menu.style.top = `${Math.max(PANEL_MENU_MARGIN_PX, Math.min(top, innerHeight - size.height - PANEL_MENU_MARGIN_PX))}px`;
    }

    // A menu in the top layer does not scroll along: it follows its button, and goes with it.
    if (panel) {
      page.addEventListener('scroll', () => {
        const button = menuRow ? menuButton(menuRow) : null;
        const menu = button?.parentElement?.querySelector('.ws-menu');
        if (!menu) return;
        const view = page.getBoundingClientRect();
        const at = button.getBoundingClientRect();
        if (at.bottom < view.top || at.top > view.bottom) closeMenu();
        else placePanelMenu(menu, button);
      });
    }

    /** Which *Add …* a menu id is: `mcp`, `skill` … */
    function addGroupKind(id) {
      return String(id).startsWith(ADD_MENU) ? String(id).slice(ADD_MENU.length) : '';
    }

    function openMenu(id) {
      const entry = rowEntry(id);
      if (shownItems(entry || {}).length === 0) return;
      if (menuRow && menuRow !== id) closeMenu();
      notes.delete(id);
      const note = noteNode(id);
      if (note) note.textContent = '';
      showMenu(id, entry);
      // In a list to pick from, the keyboard starts on what is picked.
      const items = menuItems(id);
      focusOn(items.find((item) => item.getAttribute('aria-checked') === 'true') || items[0]);
    }

    /**
     * `focusButton`: back to the button after Escape or a choice; a click
     * elsewhere or Tab past the menu leaves the focus where it went.
     */
    function closeMenu({ focusButton = false } = {}) {
      const id = menuRow;
      menuRow = null;
      if (!id) return;
      const button = menuButton(id);
      button?.parentElement?.querySelector('.ws-menu')?.remove();
      button?.setAttribute('aria-expanded', 'false');
      button?.removeAttribute('aria-controls');
      if (focusButton) focusOn(button);
    }

    function onMenuKey(e, id) {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeMenu({ focusButton: true });
        return;
      }
      if (e.key === 'Tab') {
        // The focus moves on by itself; the menu does not stay open behind it.
        closeMenu();
        return;
      }
      const items = menuItems(id);
      if (items.length === 0) return;
      const index = items.indexOf(document.activeElement?.closest('[role^="menuitem"]'));
      let next = null;
      if (e.key === 'ArrowDown') next = items[(index + 1) % items.length];
      else if (e.key === 'ArrowUp') next = items[index <= 0 ? items.length - 1 : index - 1];
      else if (e.key === 'Home') next = items[0];
      else if (e.key === 'End') next = items[items.length - 1];
      if (!next) return;
      e.preventDefault();
      focusOn(next);
    }

    /** Says `text` under row `id`, and keeps it there across redraws. */
    function noteRow(id, text) {
      if (text) notes.set(id, text);
      else notes.delete(id);
      const note = noteNode(id);
      if (note) note.textContent = text || '';
    }

    /**
     * After a change went through: the page reads again at once rather than
     * waiting for the change event, so the keyboard lands on the button of
     * the row as it is now.
     */
    async function settle(id, focusHere, fallbacks = []) {
      await load();
      if (!focusHere || unmounted) return;
      focusOn(firstFocusable([id, ...fallbacks]));
    }

    /**
     * The first of `ids` that can take the keyboard: a row's menu button, its
     * way to the settings, an *Add …* button, the open kind's heading.
     */
    function firstFocusable(ids) {
      for (const key of ids) {
        if (!key) continue;
        const node = menuButton(key)
          || rowNode(key)?.querySelector('.ws-row__open')
          || byFocusKey(key);
        if (node?.isConnected) return node;
      }
      return null;
    }

    /**
     * Where the keyboard goes when row `id` is gone or has moved (#1583): the
     * row it became, the next row of its list, the list's *Add …*, the kind.
     */
    function fallbacksFor(id, item) {
      const group = groupOf(id);
      const rows = group?.rows || [];
      const at = rows.findIndex((entry) => entry.id === id);
      const next = at >= 0 ? rows[at + 1] || rows[at - 1] : null;
      const moved = item?.action === MENU_ACTIONS.PROMOTE_GRANT ? promotedRowId(id) : null;
      return [moved, next?.id, group?.add ? `${ADD_MENU}${group.add.action}` : null, 'kind-heading'];
    }

    /** `host-here:x` is `host-everywhere:x` once it is in the base kit. */
    function promotedRowId(id) {
      const text = String(id);
      for (const [here, everywhere] of [['host-here:', 'host-everywhere:'], ['read-here:', 'read-all:'], ['program-here:', 'program-everywhere:'], ['env-here:', 'env-everywhere:']]) {
        if (text.startsWith(here)) return `${everywhere}${text.slice(here.length)}`;
      }
      return null;
    }

    async function choose(id, entry, item) {
      if (busyRow) return;
      const root = getRoot();
      closeMenu({ focusButton: true });
      if (!root) return;
      if (item.dialog === 'interpreter') {
        openInterpreter(id, entry, root);
        return;
      }
      if (item.dialog === 'environment') {
        openEnvironment({ id, entry, root });
        return;
      }
      if (item.action === MENU_ACTIONS.EDIT_PROGRAM) {
        openProgram({ id, entry, root });
        return;
      }
      if (item.action === MENU_ACTIONS.SETTINGS) {
        // Where more of its kind is set up: the settings, above the dialog.
        openLink(item.link);
        return;
      }
      busyRow = id;
      menuButton(id)?.setAttribute('aria-disabled', 'true');
      let answer = null;
      try {
        answer = await applyMenuItem(api, root, entry, item);
      } catch (err) {
        console.warn('[workspace page] the change could not be made:', err?.message ?? err);
        answer = null;
      }
      busyRow = null;
      if (unmounted) return;
      menuButton(id)?.removeAttribute('aria-disabled');
      // A system dialog the user cancelled changed nothing, and says nothing.
      if (isCancelledResult(answer)) return;
      if (!answer?.ok) {
        noteRow(id, (answer && tMessage(answer.error)) || t('workspacePage.menu.failed'));
        return;
      }
      const declined = Array.isArray(answer.notConfirmed) ? answer.notConfirmed : [];
      noteRow(id, declined.length > 0 ? t('workspacePage.menu.notConfirmed', { names: declined.join(', ') }) : '');
      const focusHere = holds(document.activeElement) || document.activeElement === document.body;
      // From an *Add …* the keyboard goes to the row that was switched on.
      const target = item.action === MENU_ACTIONS.ADD_SCOPE ? item.row : id;
      await settle(target, focusHere, entry.add ? [id] : fallbacksFor(id, item));
    }

    /** *Use another interpreter here…* (#1582): a path for this workspace, checked by main. */
    function openInterpreter(id, entry, root) {
      if (dialog || typeof api.setWorkspaceSetting !== 'function') return;
      const item = entry.menu.items.find((candidate) => candidate.dialog === 'interpreter');
      busyRow = id;
      menuButton(id)?.setAttribute('aria-disabled', 'true');
      dialog = openInterpreterDialog({
        workspaceName: model?.name || root,
        current: entry.interpreter?.current || '',
        save: (value) => api.setWorkspaceSetting({ root, key: item.key, value }),
        onClose: ({ saved }) => {
          dialog = null;
          busyRow = null;
          if (unmounted) return;
          menuButton(id)?.removeAttribute('aria-disabled');
          noteRow(id, '');
          if (saved) {
            settle(id, true).catch((err) => console.warn('[workspace page] could not be drawn:', err));
          } else {
            focusOn(menuButton(id));
          }
        },
      });
    }

    /**
     * *Add variable…* and *Edit…* (#1560): one variable of this workspace,
     * checked and confirmed by main. `id` is the row it was opened from, or
     * the group's add button.
     */
    function openEnvironment({ id = null, entry = null, root, addKey = null }) {
      if (dialog || typeof api.setEnvironmentVariable !== 'function') return;
      const rows = addGroup(ADD_ACTIONS.ENVIRONMENT)?.rows || [];
      const own = rows.filter((row) => row.environment).map((row) => row.environment);
      const current = entry?.environment || null;
      if (id) {
        busyRow = id;
        menuButton(id)?.setAttribute('aria-disabled', 'true');
      }
      const back = () => (id ? menuButton(id) : page.querySelector(`[data-focus-key="${CSS.escape(addKey || '')}"]`));
      dialog = openEnvironmentVariableDialog({
        workspaceName: model?.name || root,
        current,
        taken: own.map((variable) => variable.name).filter((name) => name !== current?.name),
        inherited: (name) => rows.find((row) => row.scope === 'everywhere' && row.name === name)?.description || '',
        save: ({ name, value, previousName }) => api.setEnvironmentVariable({ scope: 'workspace', root, name, value, previousName }),
        onClose: ({ saved, name }) => {
          dialog = null;
          busyRow = null;
          if (unmounted) return;
          if (id) {
            menuButton(id)?.removeAttribute('aria-disabled');
            noteRow(id, '');
          }
          if (!saved) {
            focusOn(back());
            return;
          }
          // The keyboard lands on the saved variable's row.
          load()
            .then(() => {
              if (unmounted) return;
              focusOn(menuButton(`env-here:${name}`) || back());
            })
            .catch((err) => console.warn('[workspace page] could not be drawn:', err));
        },
      });
    }

    /**
     * *Add program…* and *Edit…* (#1583): the program dialog of the
     * settings (#408), for this workspace. Its own scope choice can still
     * put the program in every workspace.
     */
    function openProgram({ id = null, entry = null, root }) {
      if (!allowanceDialog || typeof allowanceDialog.open !== 'function') return;
      const addKey = `${ADD_MENU}${ADD_ACTIONS.PROGRAM}`;
      allowanceDialog.open({
        entry: entry?.allowance || null,
        entryRoot: entry ? root : null,
        scope: 'workspace',
        workspace: { root, label: model?.path || root },
        onSaved: (result) => {
          if (unmounted) return;
          const path = result?.entry?.path;
          const target = path ? (result?.root ? `program-here:${path}` : `program-everywhere:${path}`) : null;
          settle(target, true, [id, addKey]).catch((err) => console.warn('[workspace page] could not be drawn:', err));
        },
      });
    }

    /** *Add host…* (#1583): one host for this workspace, confirmed natively by main. */
    function openHost(root, { typed = '' } = {}) {
      if (dialog || typeof api.addSandboxHosts !== 'function') return;
      const addKey = `${ADD_MENU}${ADD_ACTIONS.HOST}`;
      dialog = openHostDialog({
        workspaceName: model?.name || root,
        initial: typed,
        save: (host) => api.addSandboxHosts({ hosts: [host], scope: 'workspace', root }),
        onClose: ({ saved, host }) => {
          dialog = null;
          if (unmounted) return;
          if (!saved) {
            focusOn(menuButton(addKey));
            return;
          }
          settle(`host-here:${host}`, true, [addKey]).catch((err) => console.warn('[workspace page] could not be drawn:', err));
        },
      });
    }

    /** A list's *Add …* without a menu (#1560, #1583): what it opens, by its action. */
    function onAdd(add, { typed = '' } = {}) {
      if (add.action === ADD_ACTIONS.SET_UP) {
        openLink(add.link);
        return;
      }
      const root = getRoot();
      if (!root) return;
      if (add.action === ADD_ACTIONS.ENVIRONMENT) openEnvironment({ root, addKey: `add:${add.action}` });
      else if (add.action === ADD_ACTIONS.PROGRAM) openProgram({ root });
      else if (add.action === ADD_ACTIONS.HOST) openHost(root, { typed });
      else if (add.action === ADD_ACTIONS.RULE) openRule(root);
    }

    /** *Add rule…* (#1583): an allowance or block for this workspace, confirmed by main where it loosens. */
    function openRule(root) {
      if (dialog || typeof api.addToolPermissionRule !== 'function') return;
      const addKey = `${ADD_MENU}${ADD_ACTIONS.RULE}`;
      dialog = openWorkspaceRuleDialog({
        workspaceName: model?.name || root,
        tools: toolNames,
        save: (rule) => api.addToolPermissionRule(rule),
        onClose: ({ saved }) => {
          dialog = null;
          if (unmounted) return;
          if (!saved) {
            focusOn(menuButton(addKey));
            return;
          }
          settle(addKey, true).catch((err) => console.warn('[workspace page] could not be drawn:', err));
        },
      });
    }

    function onDocumentClick(e) {
      if (!menuRow) return;
      const actions = menuButton(menuRow)?.parentElement;
      if (actions?.contains(e.target)) return;
      closeMenu();
    }
    document.addEventListener('click', onDocumentClick);

    // Focus that leaves the menu and its button closes it (#638). Focus that
    // goes nowhere is judged a moment later: a redraw drops it on the way
    // and gives it straight back.
    page.addEventListener('focusout', (e) => {
      if (!menuRow) return;
      const actions = menuButton(menuRow)?.parentElement;
      if (!actions || !actions.contains(e.target)) return;
      if (e.relatedTarget) {
        if (!actions.contains(e.relatedTarget)) closeMenu();
        return;
      }
      if (!document.hasFocus()) return;
      queueMicrotask(() => {
        if (!menuRow) return;
        const now = menuButton(menuRow)?.parentElement;
        if (now && !now.contains(document.activeElement)) closeMenu();
      });
    });

    function renderEmpty() {
      const box = el('div', 'ws-page__empty');
      box.append(icon('room', 28), el('h2', 'ws-page__empty-title', t('workspacePage.noFolder.title')), el('p', 'ws-page__empty-text', t('workspacePage.noFolder.text')));
      return box;
    }

    function renderHead(shown, root) {
      const head = el('div', 'ws-page__head');
      const text = el('div', 'ws-page__head-text');
      const name = shown?.name || root.split(/[\\/]/).filter(Boolean).pop() || root;
      head.dataset.name = name;
      const heading = el('h2', 'ws-page__name', name);
      heading.title = name;
      // Where opening the page puts the keyboard (#1579, #1640).
      heading.tabIndex = -1;
      heading.dataset.focusKey = 'heading';
      const path = el('p', 'ws-page__path', shown?.path || root);
      path.title = root;
      // The word every text uses for this place ("in der Ausstattung"); the dialog's own name carries it for a screen reader.
      const title = el('p', 'ws-page__title', t('workspacePage.title'));
      title.setAttribute('aria-hidden', 'true');
      text.append(title, heading, path);
      head.append(renderSign(root, name), text);
      return head;
    }

    // ── The sign (#1679) ────────────────────────────────────────────────

    /** The workspace's sign in the head, the way to choose another one. */
    function renderSign(root, name) {
      if (!signs) {
        const tile = el('span', 'ws-page__tile');
        tile.append(icon('room', 20));
        return tile;
      }
      if (signPicker && signPicker.root !== root) signPicker = null;
      const anchor = el('div', 'ws-page__sign');
      const canChange = signs.canChange();
      const holder = el(canChange ? 'button' : 'span', canChange ? 'ws-sign-button' : '');
      holder.append(el('span', 'ws-page__sign-slot'));
      if (canChange) {
        holder.type = 'button';
        holder.dataset.focusKey = 'sign';
        holder.title = t('workspaceSign.change');
        holder.setAttribute('aria-label', t('workspaceSign.change'));
        holder.setAttribute('aria-haspopup', 'dialog');
        holder.setAttribute('aria-expanded', String(Boolean(signPicker)));
        const mark = el('span', 'ws-sign-button__mark');
        mark.append(icon('pencil', 11));
        holder.append(mark);
        holder.addEventListener('click', () => (signPicker ? closeSignPicker() : openSignPicker(root, name)));
      }
      anchor.append(holder);
      if (signPicker) anchor.append(signPicker.node);
      drawSign(anchor);
      return anchor;
    }

    function signAnchor() {
      return (headHost || page).querySelector('.ws-page__sign');
    }

    /** The sign as it is stored now, in the head and in the open choice. */
    function drawSign(anchor = signAnchor()) {
      const slot = anchor?.querySelector('.ws-page__sign-slot');
      if (!slot || !signs) return;
      slot.replaceChildren(workspaceSign(signs.signOf(getRoot()), { size: HEAD_SIGN_PX, look: SIGN_LOOKS.HERE }));
      drawFieldSign();
      signPicker?.draw();
    }

    function openSignPicker(root, name) {
      const anchor = signAnchor();
      if (!anchor) return;
      closeMenu({ focusButton: false });
      const picker = createSignPicker({ signs, root, name });
      signPicker = { ...picker, root };
      picker.node.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        // Escape closes the choice, not the dialog behind it.
        e.preventDefault();
        e.stopPropagation();
        closeSignPicker({ focusButton: true });
      });
      // Tab past it closes it, like the row menus; a redraw takes the focus
      // away for a moment and puts it back.
      picker.node.addEventListener('focusout', (e) => {
        if (e.relatedTarget && !signAnchor()?.contains(e.relatedTarget)) closeSignPicker();
      });
      anchor.append(picker.node);
      const button = anchor.querySelector('.ws-sign-button');
      button?.setAttribute('aria-expanded', 'true');
      button?.setAttribute('aria-controls', picker.node.id);
      picker.focus();
    }

    function closeSignPicker({ focusButton = false } = {}) {
      if (!signPicker) return;
      const { node } = signPicker;
      signPicker = null;
      node.remove();
      const button = signAnchor()?.querySelector('.ws-sign-button');
      button?.setAttribute('aria-expanded', 'false');
      button?.removeAttribute('aria-controls');
      if (focusButton) button?.focus({ preventScroll: true });
    }

    /** A click next to the choice closes it; one on the sign is the button's own. */
    function onSignOutsideClick(e) {
      if (signPicker && !signAnchor()?.contains(e.target)) closeSignPicker();
    }
    document.addEventListener('click', onSignOutsideClick);

    function linkButton(link, className, label) {
      const button = el('button', className);
      button.type = 'button';
      button.dataset.focusKey = `link:${className}:${link.panel}:${link.target || ''}:${label || ''}`;
      button.addEventListener('click', () => openLink(link));
      return button;
    }

    /** The settings, above the dialog, at the place a link names. */
    function openLink(link) {
      openSettings({
        panel: link.panel,
        ...(link.target ? { target: link.target } : {}),
        ...(link.focus ? { focus: link.focus } : {}),
      });
    }

    /**
     * The folder's setup list (#1584), above what is missing: where the
     * workspace was set up from and when, or what it asks for that is new.
     */
    function renderSetupList(review) {
      const lang = document.documentElement.lang || undefined;
      const status = describeSetupListStatus(review, (at) => new Date(at).toLocaleDateString(lang, { dateStyle: 'medium' }));
      if (!status) return null;
      const section = el('section', `ws-setup-list ws-setup-list--${status.state}`);
      section.setAttribute('aria-label', t('setupList.page.title'));
      const body = el('div', 'ws-setup-list__text');
      const line = el('span', 'ws-setup-list__line');
      line.append(el('span', '', status.text), ' ', el('code', '', review.file || '.agents/workspace.json'));
      body.append(line);
      if (status.detail) body.append(el('span', 'ws-setup-list__detail', status.detail));
      section.append(icon(status.state === 'pending' || status.state === 'invalid' ? 'alert' : 'list', 16), body);
      if (status.action && typeof openSetupList === 'function') {
        const button = el('button', 'btn-secondary ws-gap__action', status.action);
        button.type = 'button';
        button.dataset.focusKey = 'setup-list';
        button.addEventListener('click', () => {
          Promise.resolve(openSetupList({ returnTo: button }))
            .catch((err) => console.warn('[workspace page] the setup list could not be shown:', err?.message ?? err));
        });
        section.append(button);
      }
      return section;
    }

    /** At the foot of the page: the way back to the welcome (#1585). */
    function renderWelcomeLine() {
      const section = el('section', 'ws-welcome-line');
      section.setAttribute('aria-label', t('workspaceWelcome.pageLine'));
      const body = el('div', 'ws-setup-list__text');
      body.append(el('span', 'ws-setup-list__line', t('workspaceWelcome.pageLine')));
      const button = el('button', 'btn-secondary ws-gap__action', t('workspaceWelcome.pageAction'));
      button.type = 'button';
      button.dataset.focusKey = 'welcome';
      button.addEventListener('click', () => {
        Promise.resolve(openWelcome())
          .catch((err) => console.warn('[workspace page] the welcome could not be shown:', err?.message ?? err));
      });
      section.append(icon('bulb', 16), body, button);
      return section;
    }

    function renderGaps(gaps) {
      const section = el('section', 'ws-gaps');
      section.setAttribute('aria-labelledby', 'ws-gaps-heading');
      const heading = el('h3', 'sr-only', t('workspacePage.missing.heading'));
      heading.id = 'ws-gaps-heading';
      section.append(heading);
      if (gaps.length === 0) {
        const fine = el('p', 'ws-gaps__none');
        fine.append(icon('check', 14), el('span', '', t('workspacePage.missing.none')));
        section.append(fine);
        return section;
      }
      const items = el('ul', 'ws-gaps__list');
      for (const gap of gaps) {
        const item = el('li', 'ws-gap');
        const body = el('div', 'ws-gap__text');
        body.append(el('strong', '', gap.text));
        if (gap.detail) body.append(el('span', 'ws-gap__detail', gap.detail));
        item.append(icon('alert', 16), body);
        if (gap.link) {
          const button = linkButton(gap.link, 'btn-secondary ws-gap__action', gap.id);
          button.textContent = t('workspacePage.missing.open');
          button.setAttribute('aria-label', gap.link.ariaLabel);
          button.title = gap.link.label;
          item.append(button);
        } else if (gap.row) {
          // What this workspace holds itself is changed on its row (#1583).
          const button = el('button', 'btn-secondary ws-gap__action', t('workspacePage.missing.show'));
          button.type = 'button';
          button.dataset.focusKey = `gap-show:${gap.id}`;
          button.setAttribute('aria-label', t('workspacePage.missing.show.label', { name: gap.row.name }));
          button.addEventListener('click', () => showRow(gap.row));
          item.append(button);
        }
        items.append(item);
      }
      section.append(items);
      return section;
    }

    /**
     * Goes where the opener asked (#1583): a row's menu, or an *Add …* —
     * once the page has read. A row that is not there leaves the kind open
     * with the keyboard on its heading.
     */
    function revealTarget() {
      const target = pendingReveal;
      pendingReveal = null;
      if (!target?.kind) return;
      grow();
      finder.empty();
      cover();
      openKindView(target.kind);
      const node = target.id ? (rowNode(target.id) || menuButton(target.id)) : null;
      if (!node) {
        focusOn(byFocusKey('kind-heading'));
        return;
      }
      if (String(target.id).startsWith(ADD_MENU)) {
        reveal(node, { block: 'center', smooth: true });
        focusOn(node, { scroll: false });
        return;
      }
      showRow({ id: target.id, kind: target.kind });
    }

    /** Opens the row's kind, scrolls the page to it and gives the keyboard to its menu (#1583). */
    function showRow({ id, kind }) {
      if (openKind !== kind) openKindView(kind);
      const node = rowNode(id);
      // In the sidebar it may stand behind a line (#1691): then the kind it is in.
      if (!node) {
        focusOn(byFocusKey('kind-heading'));
        return;
      }
      reveal(node, { block: 'start', smooth: true });
      focusOn(menuButton(id) || node.querySelector('.ws-row__open'), { scroll: false });
    }

    // ── The kinds (#1681) ───────────────────────────────────────────────

    /** Opens a kind next to the complete view, its rows sorted afresh. */
    function openKindView(id) {
      openKind = id;
      places = createPlaces();
      render();
    }

    /** From a compartment: the kind opens and the keyboard goes to its heading. */
    function openFromCell(id) {
      closeMenu();
      openKindView(id);
      const heading = byFocusKey('kind-heading');
      focusOn(heading, { scroll: false });
      // From its beginning — but where that is in sight, nothing moves.
      const view = page.getBoundingClientRect();
      const at = heading?.getBoundingClientRect();
      if (panel) {
        // Its rows open below it: up with it as far as they need.
        if (heading && heading.closest('.kit-kind').getBoundingClientRect().bottom > view.bottom) reveal(heading, { block: 'start', smooth: true });
        return;
      }
      if (at && (at.top < view.top || at.bottom > view.top + view.height / 2)) reveal(byFocusKey('kind-back'), { block: 'start' });
    }

    /** Back to the complete view, on the compartment that was open. */
    function closeKind() {
      const id = openKind;
      closeMenu();
      openKind = null;
      render();
      focusOn(byFocusKey(`kind:${id}`));
    }

    /** The complete view and, once one is open, the kind beside it. */
    function renderBody() {
      const kind = model.kinds.find((candidate) => candidate.id === openKind) || null;
      if (!kind) openKind = null;
      const body = el('div', `ws-body${kind ? ' ws-body--open' : ''}`);
      body.append(renderKinds({ kinds: model.kinds, open: openKind, icon, onOpen: openFromCell, onRow: showRow, focus: focusOn }));
      if (kind) body.append(renderKind(kind));
      else body.append(el('p', 'ws-body__hint', t(model.differs ? 'workspacePage.kinds.differs' : 'workspacePage.kinds.same')));
      return body;
    }

    // ── The kinds in the sidebar (#1690) ────────────────────────────────

    /**
     * Every kind on a line of its own, the open one with its rows below it, in
     * the columns of the dialog one under the other (#1691); the settings
     * stand apart, their one line is name enough.
     */
    function renderPanelKinds() {
      const words = new Map((panel.kit() || []).map((kind) => [kind.id, kind]));
      if (!model.kinds.some((kind) => kind.id === openKind)) openKind = null;
      const all = el('nav', 'kit-columns');
      all.setAttribute('aria-label', t('workspacePage.kinds.label'));
      for (const column of [WORKSPACE_KIND_COLUMNS.ALWAYS, WORKSPACE_KIND_COLUMNS.DEMAND, WORKSPACE_KIND_COLUMNS.SETTINGS]) {
        const kinds = model.kinds.filter((kind) => kind.column === column);
        if (kinds.length === 0) continue;
        const section = el('section', 'kit-column');
        section.dataset.column = column;
        const list = el('ul', 'kit-kinds');
        if (column !== WORKSPACE_KIND_COLUMNS.SETTINGS) {
          const heading = el('h3', 'kit-column__title', t(`workspaceKind.column.${column}`));
          heading.id = idOf(`ws-column-${column}`);
          list.setAttribute('aria-labelledby', heading.id);
          section.append(heading);
        }
        list.append(...kinds.map((kind) => renderPanelKind(kind, words.get(kind.id))));
        section.append(list);
        all.append(section);
      }
      all.addEventListener('keydown', (e) => {
        const from = e.target.closest?.('.kit-kind__open');
        const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
        if (!from || !step || e.altKey || e.metaKey || e.ctrlKey) return;
        e.preventDefault();
        const openers = [...all.querySelectorAll('.kit-kind__open')];
        focusOn(openers[openers.indexOf(from) + step]);
      });
      return all;
    }

    function renderPanelKind(kind, said) {
      const open = kind.id === openKind;
      const item = el('li', 'kit-kind');
      item.dataset.kind = kind.id;
      if (said?.off) item.dataset.off = '';
      const button = el('button', 'kit-kind__open');
      button.type = 'button';
      button.dataset.focusKey = `kind:${kind.id}`;
      button.setAttribute('aria-expanded', String(open));
      button.append(symbolAs(kind.symbol, kitLook(said), PANEL_SYMBOL_PX), el('span', 'kit-kind__name', said?.name || kind.name));
      const { attention } = kind.cell;
      if (attention?.broken) button.append(' ', alertSign(attention.text));
      const exception = exceptionOf(said);
      if (exception) button.append(' ', el('span', 'kit-kind__state', exception));
      button.addEventListener('click', () => (open ? closeKind() : openFromCell(kind.id)));
      item.append(button);
      if (open) {
        button.id = idOf('ws-kind-heading');
        item.append(renderPanelRows(kind));
      }
      return item;
    }

    function renderPanelRows(kind) {
      const box = el('div', 'kit-kind__rows');
      if (kind.failed) box.append(el('p', 'ws-kind__failed', t('workspacePage.kind.failed')));
      const arranged = arrangeKind(kind);
      if (!kind.failed && holdsNothing(arranged)) box.append(el('p', 'ws-group__empty', t('workspacePage.kind.empty')));
      for (const entry of arranged) box.append(renderSection(entry, { symbols: false, addInHead: false }));
      return box;
    }

    /** The lists of a kind, their rows where they stood when it was opened. */
    function arrangeKind(kind) {
      if (placesRoot !== model.fullPath) {
        places = createPlaces();
        placesRoot = model.fullPath;
      }
      return kind.sections.map((section) => ({ section, ...arrangeSection(section, places) }));
    }

    const holdsNothing = (arranged) => arranged.every(({ section }) => section.rows.length === 0 && !section.empty && !section.add);

    /** One kind, opened: what it is for, then its lists. */
    function renderKind(kind) {
      const node = el('section', 'ws-kind');
      node.dataset.kind = kind.id;
      node.setAttribute('aria-labelledby', 'ws-kind-heading');
      const back = el('button', 'ws-kind__back');
      back.type = 'button';
      back.dataset.focusKey = 'kind-back';
      back.append(icon('back', 14), el('span', '', t('workspacePage.kinds.back')));
      back.addEventListener('click', closeKind);

      const head = el('header', 'ws-kind__head');
      const words = el('div', 'ws-kind__words');
      const heading = el('h3', 'ws-kind__name', kind.name);
      heading.id = 'ws-kind-heading';
      heading.tabIndex = -1;
      heading.dataset.focusKey = 'kind-heading';
      words.append(heading, el('span', 'ws-kind__sub', kind.sub), ...kindMarkNodes(kind.marks));
      head.append(kindPicture(kind, { size: 44 }), words);
      // The *Add …* of a kind's only list stands beside the kind's name.
      const [only] = kind.sections;
      const addInHead = kind.sections.length === 1 && !only.label && Boolean(only.add);
      if (addInHead) head.append(renderAdd(only.add));
      node.append(back, head, el('p', 'ws-kind__about', kind.about));
      if (kind.failed) node.append(el('p', 'ws-kind__failed', t('workspacePage.kind.failed')));

      const symbols = new Set(kind.sections.flatMap((section) => section.rows.map((entry) => entry.symbol || entry.icon)));
      const arranged = arrangeKind(kind);
      const jumps = renderPartJumps(kind, arranged);
      if (jumps) node.append(jumps);
      if (holdsNothing(arranged) && !kind.failed) node.append(el('p', 'ws-group__empty', t('workspacePage.kind.empty')));
      for (const entry of arranged) node.append(renderSection(entry, { symbols: symbols.size > 1, addInHead }));
      return node;
    }

    /** What a long kind is divided into: its lists, or the parts of its only one. */
    function partsOf(arranged) {
      if (arranged.length > 1) {
        return arranged.filter(({ section }) => section.label && section.rows.length > 0)
          .map(({ section }) => ({ id: `ws-group-${section.id}`, label: section.label, count: section.rows.length }));
      }
      return arranged.flatMap(({ section, divided, parts }) => (divided ? parts.filter((part) => part.id).map((part) => ({
        id: `ws-part-${section.id}-${part.id}`, label: t(`workspaceKind.part.${part.id}`), count: part.rows.length,
      })) : []));
    }

    /** A chip per part, for a kind that is longer than a glance. */
    function renderPartJumps(kind, arranged) {
      const parts = partsOf(arranged);
      const rows = arranged.reduce((sum, { section }) => sum + section.rows.length, 0);
      if (parts.length < 2 || rows < JUMPS_FROM_ROWS) return null;
      const nav = el('nav', 'ws-jumps');
      nav.setAttribute('aria-label', t('workspacePage.kinds.jumps', { name: kind.name }));
      for (const part of parts) {
        const chip = el('button', 'ws-jump');
        chip.type = 'button';
        chip.dataset.focusKey = `jump:${part.id}`;
        chip.dataset.part = part.id;
        chip.append(el('span', '', part.label), el('span', 'ws-jump__count', String(part.count)));
        chip.addEventListener('click', () => {
          const target = document.getElementById(part.id);
          focusOn(target, { scroll: false });
          reveal(target, { block: 'start', smooth: true });
        });
        nav.append(chip);
      }
      return nav;
    }

    /**
     * A list: its label, its rows — or, empty, the sentence that says so —
     * and its *Add …* (#1560, #1583) beside the label, where a long list does
     * not push it out of sight.
     */
    function renderSection({ section, divided, parts }, { symbols, addInHead }) {
      // In the sidebar a list may stand behind another section's lines (#1691).
      if (panel && section.panelHidden) return document.createDocumentFragment();
      const node = el('div', 'ws-group');
      node.dataset.group = section.id;
      // In the sidebar most kinds are a few lines, and the preview lists what is behind them (#1691).
      const byKind = { 'rules-files': panelRuleRows, skills: panelSkillRows };
      const lines = panel ? byKind[section.id] ?? (section.panelRows ? () => section.panelRows : null) : null;
      const labelId = idOf(`ws-group-${section.id}`);
      // In the sidebar the *Add …* is the last line of its list.
      // Where the preview lists what there is, adding is done there as well.
      const adds = section.add && !addInHead && !lines;
      if ((section.label && !lines) || (adds && !panel)) {
        const head = el('div', 'ws-group__head');
        if (section.label) head.append(partHeading('h4', 'ws-group__label', labelId, section.label));
        if (adds && !panel) head.append(renderAdd(section.add));
        node.append(head);
      }
      let addNote = null;
      if (section.add?.menu) {
        addNote = el('p', 'ws-group__note', notes.get(`${ADD_MENU}${section.add.action}`) || '');
        addNote.setAttribute('role', 'status');
        addNote.dataset.add = section.add.action;
        if (!panel) node.append(addNote);
      }
      if (section.rows.length === 0 && section.empty) node.append(el('p', 'ws-group__empty', section.empty));
      const shownParts = lines ? [{ id: '', rows: lines(section.rows) }] : parts;
      for (const part of shownParts) {
        let labelledBy = section.label && !lines ? labelId : idOf('ws-kind-heading');
        if (divided && part.id) {
          labelledBy = idOf(`ws-part-${section.id}-${part.id}`);
          node.append(partHeading(section.label ? 'h5' : 'h4', 'ws-group__part', labelledBy, t(`workspaceKind.part.${part.id}`)));
        }
        const items = el('ul', 'ws-rows');
        items.setAttribute('aria-labelledby', labelledBy);
        for (const entry of part.rows) items.append(renderRow(entry, { symbol: symbols }));
        node.append(items);
      }
      if (panel && adds) node.append(renderAdd(section.add), ...(addNote ? [addNote] : []));
      return node;
    }

    /** A heading a chip can jump to. */
    function partHeading(tag, className, id, label) {
      const heading = el(tag, className, label);
      heading.id = id;
      heading.tabIndex = -1;
      return heading;
    }

    /** The *Add …* of a list, with the place its menu opens in. */
    function renderAdd(add) {
      const id = `${ADD_MENU}${add.action}`;
      const button = el('button', 'btn-secondary btn-compact ws-group__add');
      button.type = 'button';
      button.dataset.focusKey = id;
      button.dataset.add = add.action;
      button.innerHTML = SVG(ICONS[add.link ? 'open' : 'plus'], 14);
      button.append(el('span', '', add.label));
      const holder = el('div', 'ws-group__adder');
      holder.append(button);
      if (add.menu) {
        // A choice first (#1583): what to switch on here, or which kind of folder.
        button.setAttribute('aria-haspopup', 'menu');
        button.setAttribute('aria-expanded', 'false');
        if (busyRow === id) button.setAttribute('aria-disabled', 'true');
        button.addEventListener('click', (e) => {
          e.stopPropagation();
          if (button.getAttribute('aria-disabled') === 'true') return;
          if (menuRow === id) closeMenu();
          else openMenu(id);
        });
        button.addEventListener('keydown', (e) => {
          if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
          if (button.getAttribute('aria-disabled') === 'true') return;
          e.preventDefault();
          openMenu(id);
          if (e.key === 'ArrowUp') focusOn(menuItems(id).at(-1));
        });
      } else {
        if (add.link) button.title = add.link.label;
        else button.setAttribute('aria-haspopup', 'dialog');
        button.addEventListener('click', () => onAdd(add));
      }
      return holder;
    }

    /**
     * How far an MCP server reaches here (#1685): the control, what it leaves
     * in a sentence, and the server's tools one by one behind a button.
     */
    function renderReach(entry) {
      const { reach } = entry;
      const box = el('div', 'ws-reach');
      const line = el('div', 'ws-reach__line');
      const control = el('div', 'ds-segmented ws-reach__stops');
      control.setAttribute('role', 'radiogroup');
      control.setAttribute('aria-label', t('mcpReach.legend', { name: entry.name }));
      const sentenceId = idOf(`ws-reach-${entry.id.replace(/[^A-Za-z0-9_-]/g, '-')}`);
      if (reach.sentence) control.setAttribute('aria-describedby', sentenceId);
      for (const stop of reach.stops) {
        const option = el('label', 'ds-segmented__option');
        const input = el('input', 'ds-segmented__input');
        input.type = 'radio';
        input.name = sentenceId;
        input.value = stop.id;
        input.checked = stop.id === reach.value;
        input.dataset.focusKey = `reach:${entry.id}:${stop.id}`;
        input.addEventListener('change', () => pickReach(entry, stop.item, input.dataset.focusKey));
        option.append(input, el('span', '', stop.label));
        control.append(option);
      }
      line.append(control);
      if (reach.sentence) {
        const sentence = el('p', 'ws-reach__left', reach.sentence);
        sentence.id = sentenceId;
        line.append(sentence);
      }
      box.append(line);
      if (reach.groups.length === 0) return box;
      const open = openTools.has(entry.id);
      const toggle = el('button', 'ws-reach__toggle');
      toggle.type = 'button';
      toggle.dataset.focusKey = `reach-tools:${entry.id}`;
      toggle.setAttribute('aria-expanded', String(open));
      const says = open ? t('mcpReach.tools.hide') : tPlural('mcpReach.tools.show', reach.count);
      toggle.setAttribute('aria-label', t('mcpReach.tools.label', { what: says, name: entry.name }));
      toggle.append(el('span', '', says));
      toggle.addEventListener('click', () => {
        if (open) openTools.delete(entry.id);
        else openTools.add(entry.id);
        render();
      });
      line.append(toggle);
      if (open) box.append(...reach.groups.map((group) => renderToolGroup(entry, group)));
      return box;
    }

    /** One part of a server's tools: on here, off because it only reads, off here, off everywhere. */
    function renderToolGroup(entry, group) {
      const part = el('section', 'ws-reach__group');
      const title = el('h5', 'ws-reach__title', group.title);
      part.setAttribute('aria-label', group.title);
      part.append(title);
      if (group.note) part.append(el('p', 'ws-reach__note', group.note));
      const tools = el('ul', 'ws-reach__tools');
      for (const tool of group.tools) {
        const item = el('li', 'ws-reach__tool');
        const name = el('code', 'ws-reach__name', tool.title);
        name.title = tool.title;
        name.lang = APP_LOCALES.EN;
        item.append(name);
        if (tool.note) item.append(el('span', 'ws-reach__by', tool.note));
        if (tool.action) {
          const button = el('button', 'ws-reach__act', tool.action.label);
          button.type = 'button';
          button.dataset.focusKey = `reach-tool:${tool.name}`;
          button.setAttribute('aria-label', tool.action.ariaLabel);
          button.addEventListener('click', () => pickReach(entry, tool.action.item, button.dataset.focusKey));
          item.append(button);
        }
        tools.append(item);
      }
      part.append(tools);
      return part;
    }

    /**
     * A stop of the control, or a word about one tool, carried out. What did
     * not go through is drawn the way it still is, and says so under the row.
     */
    async function pickReach(entry, item, focusKey) {
      const root = getRoot();
      if (busyRow || !root) {
        render();
        return;
      }
      closeMenu();
      busyRow = entry.id;
      let answer = null;
      try {
        answer = await applyMenuItem(api, root, entry, item);
      } catch (err) {
        console.warn('[workspace page] the change could not be made:', err?.message ?? err);
      }
      busyRow = null;
      if (unmounted) return;
      const focusHere = holds(document.activeElement) || document.activeElement === document.body;
      noteRow(entry.id, answer?.ok ? '' : (answer && tMessage(answer.error)) || t('workspacePage.menu.failed'));
      if (answer?.ok) await load();
      else render();
      // A tool that went into another part of the list takes the keyboard along.
      if (focusHere && !unmounted) focusOn(byFocusKey(focusKey) || byFocusKey(`reach-tools:${entry.id}`), { scroll: false });
    }

    /** A name that opens its file in the preview (#1691); the one on show is marked. */
    function fileButton(entry, name) {
      const button = el('button', 'ws-row__file');
      button.type = 'button';
      button.dataset.focusKey = `file:${entry.id}`;
      button.dataset.file = knowledgeRefKey(entry.file);
      if (button.dataset.file === shownFile()) button.setAttribute('aria-current', 'true');
      button.append(name);
      if (panel && Number.isInteger(entry.count)) {
        // Heard, the description beside the button has it in words.
        const count = el('span', 'ws-row__count', String(entry.count));
        count.setAttribute('aria-hidden', 'true');
        button.append(' ', count);
      }
      button.addEventListener('click', () => openFile(entry.file));
      return button;
    }

    function renderRow(entry, { symbol = false } = {}) {
      const item = el('li', 'ws-row');
      item.dataset.row = entry.id;
      item.dataset.state = entry.state.kind;
      if (symbol) {
        // Its own sign, so that a program, a host and a variable are told apart at a glance.
        const lead = el('span', 'ws-row__icon ws-thing');
        // In the accent only what is different here, as in the complete view.
        lead.dataset.look = entry.differs && entry.scope !== 'offHere' ? 'own' : 'base';
        lead.append((entry.symbol && furnishingSymbol(entry.symbol, { size: ROW_SYMBOL_PX })) || icon(entry.icon, 16));
        item.append(lead);
      }
      const main = el('span', 'ws-row__main');
      // Under its kind's name in the sidebar, a source needs only what tells it from the others.
      const name = el(entry.code ? 'code' : 'span', 'ws-row__name', entry.name);
      // The sidebar has no room for the second line; the tooltip has.
      name.title = panel && entry.description ? `${entry.name}\n${entry.descriptionTitle || entry.description}` : entry.name;
      // A line of the sidebar whose list holds what needs a look (#1691).
      if (entry.alert) name.append(' ', alertSign(entry.alert));
      if (entry.file && openFile) main.append(fileButton(entry, name));
      else main.append(name);
      if (entry.description) {
        // A value — an environment variable's (#1560) — reads as code.
        const description = el(entry.descriptionCode ? 'code' : 'span', entry.descriptionCode ? 'ws-row__desc ws-row__desc--code' : 'ws-row__desc', entry.description);
        // A long path is cut in the row; the whole of it is in the tooltip.
        description.title = entry.descriptionTitle || entry.description;
        main.append(description);
      }
      item.append(main);

      const scope = el('span', 'ws-scope');
      if (entry.scope) {
        const scopeId = chipScopeOf(entry);
        scope.dataset.scope = scopeId;
        // Everywhere, Only here, or Off here (#1581): a base-kit item this
        // workspace leaves out.
        const chip = SCOPE_CHIPS[scopeId] || SCOPE_CHIPS.everywhere;
        scope.append(icon(chip.icon, 12), el('span', '', t(chip.key)));
        scope.title = t(`${chip.key}.title`);
      }
      const meta = el('span', 'ws-row__meta');

      const badge = workspaceStateBadge(entry.state.kind, entry.state.text);
      // A value — a mode, a model — can be longer than its column.
      if (entry.state.kind === 'value') badge.title = entry.state.text;
      // What it does here first, then whether that is different from everywhere.
      meta.append(badge, scope);
      item.append(meta);

      const actions = el('span', 'ws-row__actions');
      if (shownItems(entry).length > 0) {
        // Where the item applies in this workspace (#1581), changed here.
        const chip = SCOPE_CHIPS[chipScopeOf(entry)] || SCOPE_CHIPS.everywhere;
        const more = el('button', 'ws-row__menu-btn');
        more.type = 'button';
        more.innerHTML = SVG(ICONS.more, 16);
        more.dataset.focusKey = `menu-btn:${entry.id}`;
        more.setAttribute('aria-haspopup', 'menu');
        more.setAttribute('aria-expanded', 'false');
        if (SCOPE_MENU_KINDS.has(entry.menu.kind)) {
          more.setAttribute('aria-label', t('workspacePage.menu.button', { name: entry.name, scope: t(chip.key) }));
        } else {
          // A grant, a mode, the sandbox, the phone (#1583): what can be done with it.
          more.setAttribute('aria-label', menuLabel(entry));
        }
        more.title = menuLabel(entry);
        if (busyRow === entry.id) more.setAttribute('aria-disabled', 'true');
        more.addEventListener('click', (e) => {
          e.stopPropagation();
          if (more.getAttribute('aria-disabled') === 'true') return;
          if (menuRow === entry.id) closeMenu();
          else openMenu(entry.id);
        });
        more.addEventListener('keydown', (e) => {
          if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
          if (more.getAttribute('aria-disabled') === 'true') return;
          e.preventDefault();
          openMenu(entry.id);
          if (e.key === 'ArrowUp') focusOn(menuItems(entry.id).at(-1));
        });
        actions.append(more);
      } else {
        actions.append(el('span', 'ws-row__menu-gap'));
      }
      if (entry.link) {
        const button = linkButton(entry.link, 'ws-row__open', entry.id);
        button.innerHTML = SVG(ICONS.open, 14);
        button.setAttribute('aria-label', entry.link.ariaLabel);
        button.title = entry.link.label;
        actions.append(button);
      } else {
        actions.append(el('span', 'ws-row__open-gap'));
      }
      item.append(actions);
      if (entry.reach) item.append(renderReach(entry));
      if (entry.menu) {
        // A change that did not go through says so here, politely.
        const note = el('p', 'ws-row__note', notes.get(entry.id) || '');
        note.setAttribute('role', 'status');
        item.append(note);
      }
      return item;
    }

    const finder = createWorkspaceFinder({
      getModel: () => (model && model.fullPath === getRoot() ? model : null),
      change: changeFromField,
      onAdd: addFromField,
      onLink: openLink,
      onShow: showOnPage,
      onSeeAll: seeEverything,
      icon,
      badge: workspaceStateBadge,
      start: renderStart,
      onQuery: cover,
      ...(panel ? { placeholderKey: 'kitPanel.find' } : {}),
    });
    const tidy = createWorkspaceTidy({
      api,
      getRoot,
      getModel: () => (model && model.fullPath === getRoot() ? model : null),
      getUnused: () => unused,
      reload: () => (unmounted ? Promise.resolve() : load()),
      redraw() {
        if (unmounted) return;
        render();
        finder.refresh();
      },
      focus: (key) => { if (!unmounted) focusTidy(key); },
      onShow: showOnPage,
      say: (text) => finder.say(text),
      icon,
    });
    /** The folder the field was last about. */
    let findingIn = getRoot();
    finder.setAlone(alone);
    hostEl.append(finder.node, page);
    cover();

    // The heading is there at once, so that the keyboard has somewhere to go.
    render();
    drawFieldSign();
    reload();

    return {
      refresh: () => load(),
      /** The words beside the kinds changed (#1690); nothing is read again. */
      redraw: () => { if (model && !unmounted) render(); },
      /** The preview shows another file (#1691): only the mark moves. */
      markShown() {
        const shown = shownFile();
        for (const button of page.querySelectorAll('.ws-row__file')) {
          if (button.dataset.file === shown) button.setAttribute('aria-current', 'true');
          else button.removeAttribute('aria-current');
        }
      },
      applyLabels() {
        // Its words are of the language before.
        closeSignPicker();
        finder.applyLabels();
        reload();
      },
      reveal(target) {
        pendingReveal = target && typeof target === 'object' ? target : null;
        if (pendingReveal && model && !loading) revealTarget();
      },
      /** The keyboard into the field, with what is typed there marked (⌘J again, #1682). */
      find: () => finder.focus({ select: true }),
      unmount() {
        unmounted = true;
        finder.unmount();
        clearTimeout(loadingTimer);
        dialog?.close();
        allowanceDialog?.close?.();
        document.removeEventListener('click', onDocumentClick);
        document.removeEventListener('click', onSignOutsideClick);
        for (const off of subscriptions) off();
      },
    };
  }

  return { mount };
}
