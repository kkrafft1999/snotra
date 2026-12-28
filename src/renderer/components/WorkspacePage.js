// The kit of a workspace, as it stands in the sidebar above the file tree
// (#1579, #1690; `KitPanel.js` opens and closes it): the field *What do you
// need here?* (#1682, `WorkspaceFinder.js`), and below it the kinds of
// `agent-text-sources.svg` (#1681), a line each. A kind opens its list in the
// preview (#1696) — of this workspace, or of what holds in every one —, and
// everything is changed there or from the field.
//
// It is the only place the kit is looked at and changed in, and it is about
// the open workspace. Until #1677 the same page also opened in a dialog over
// the window, with every kind's rows and their menus; the user found it one
// place too many once the lists were there (2026-12-28).
//
// While something is typed the hits take the kinds' place. At the foot stands
// what only comes up now and then: what the last chats had no use for (#1686),
// the folder's setup list (#1584) and the way back to the welcome (#1585).
//
// While it is shown it reads again when the folder changes, when a
// permission, a skill or the phone's access changes, and when the language
// switches.
//
// The page scrolls only itself (#1639). `focus()` and `scrollIntoView()`
// scroll every scrollable ancestor, and the window is one of them. So every
// focus here passes `preventScroll`, and `reveal()` scrolls the page alone.

import { t, tMessage } from '../i18n.js';
import contracts from '../generated/contracts.js';
import { describeWorkspacePage, globalAlert, globalModel, panelKinds, rowsOfKinds } from '../utils/workspace-page-view.js';
import { applyMenuItem, readWorkspace } from '../utils/workspace-changes.js';
import { describeSetupListStatus } from '../utils/setup-list-view.js';
import { symbolAs } from './WorkspaceKinds.js';
import { createAddDialogs } from './WorkspaceAddDialogs.js';
import { createWorkspaceFinder } from './WorkspaceFinder.js';
import { createWorkspaceTidy } from './WorkspaceTidy.js';

const { WORKSPACE_KIND_COLUMNS, knowledgeRefKey } = contracts;

/** A read that answers within this shows no loading line at all. */
const LOADING_DELAY_MS = 150;

/** The symbol of a kind, in px. */
const PANEL_SYMBOL_PX = 24;

/** Room left above or below what the page scrolls to, in px. */
const REVEAL_MARGIN_PX = 16;

const SVG = (body, size = 16) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;

/** Outline icons in one stroke; decorative — the words carry the meaning. */
const ICONS = Object.freeze({
  room: '<path d="M2.5 7 8 2.5 13.5 7v6.5h-11z"/><path d="M6.5 13.5V10h3v3.5"/>',
  folder: '<path d="M1.8 4.2c0-.6.5-1 1-1h3.3l1.4 1.6h5.7c.6 0 1 .4 1 1v6.6c0 .6-.4 1-1 1H2.8c-.5 0-1-.4-1-1z"/>',
  wrench: '<path d="M9.8 2.3a3.2 3.2 0 0 0-3.9 4.1L2.4 9.9a1.3 1.3 0 0 0 1.8 1.8l3.5-3.5a3.2 3.2 0 0 0 4.1-3.9L9.9 6.2 8.4 5.8 8 4.3z"/>',
  link: '<path d="M6.8 9.2a2.6 2.6 0 0 0 3.7 0l2.1-2.1a2.6 2.6 0 0 0-3.7-3.7l-.8.8"/><path d="M9.2 6.8a2.6 2.6 0 0 0-3.7 0L3.4 8.9a2.6 2.6 0 0 0 3.7 3.7l.8-.8"/>',
  search: '<circle cx="7" cy="7" r="4.2"/><path d="m10.2 10.2 3.3 3.3"/>',
  file: '<path d="M4 1.8h5l3 3v9.4H4z"/><path d="M9 1.8v3h3"/>',
  image: '<rect x="2" y="2.8" width="12" height="10.4" rx="1.2"/><circle cx="5.7" cy="6.2" r="1.1"/><path d="m2.5 12 3.6-3.5 2.4 2.3 1.8-1.6 3.2 2.8"/>',
  list: '<path d="M6 4h7.5M6 8h7.5M6 12h7.5"/><circle cx="3" cy="4" r=".6"/><circle cx="3" cy="8" r=".6"/><circle cx="3" cy="12" r=".6"/>',
  chat: '<path d="M2.2 3.8c0-.6.4-1 1-1h9.6c.6 0 1 .4 1 1v6.4c0 .6-.4 1-1 1H7l-3 2.5v-2.5h-.8c-.6 0-1-.4-1-1z"/>',
  shield: '<path d="M8 1.6 3.2 3.4v3.9c0 3 2 5.5 4.8 6.7 2.8-1.2 4.8-3.7 4.8-6.7V3.4z"/>',
  shieldOff: '<path d="M8 1.6 3.2 3.4v3.9c0 3 2 5.5 4.8 6.7 2.8-1.2 4.8-3.7 4.8-6.7V3.4z"/><path d="M1.8 1.8 14.2 14.2"/>',
  phone: '<rect x="4.2" y="1.6" width="7.6" height="12.8" rx="1.4"/><path d="M7 12h2"/>',
  check: '<path d="m3.2 8.4 3 3 6.6-6.8"/>',
  alert: '<path d="M8 1.9 14.6 13.6H1.4z"/><path d="M8 6.4v3.4M8 11.7v.01"/>',
  partly: '<circle cx="8" cy="8" r="5.6"/><path d="M8 2.4a5.6 5.6 0 0 1 0 11.2z" fill="currentColor"/>',
  dot: '<circle cx="8" cy="8" r="3.2"/>',
  open: '<path d="M9.5 2.5h4v4M13.5 2.5 7.5 8.5"/><path d="M12 9.5v3.2c0 .5-.4.8-.8.8H3.3c-.5 0-.8-.3-.8-.8V4.8c0-.4.3-.8.8-.8h3.2"/>',
  back: '<path d="M10 3.5 5.5 8l4.5 4.5"/>',
  model: '<rect x="4.2" y="4.2" width="7.6" height="7.6" rx="1.2"/><path d="M6.5 1.8v2.4M9.5 1.8v2.4M6.5 11.8v2.4M9.5 11.8v2.4M1.8 6.5h2.4M1.8 9.5h2.4M11.8 6.5h2.4M11.8 9.5h2.4"/>',
  more: '<circle cx="3.5" cy="8" r=".9" fill="currentColor"/><circle cx="8" cy="8" r=".9" fill="currentColor"/><circle cx="12.5" cy="8" r=".9" fill="currentColor"/>',
  plus: '<path d="M8 3.2v9.6M3.2 8h9.6"/>',
  trash: '<path d="M2.8 4.2h10.4M6.2 4.2V2.8h3.6v1.4M4 4.2l.6 9h6.8l.6-9"/>',
  pencil: '<path d="M10.6 2.6a1.4 1.4 0 0 1 2 2L5.4 11.8l-2.6.6.6-2.6z"/>',
  block: '<circle cx="8" cy="8" r="5.6"/><path d="m4 4 8 8"/>',
});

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
export function workspaceStateBadge(kind, text, sign = null) {
  const badge = el('span', `ws-state ws-state--${kind}`);
  // A state with a sign of its own — the sandbox's shield — shows it in the
  // sidebar too, where "on" is not said otherwise.
  if (sign) badge.dataset.sign = sign;
  const stateIcon = sign || STATE_ICONS[kind];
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
function exceptionOf(said, kind) {
  if (said?.off) return t(said.own ? 'kitPanel.offHere' : 'kitPanel.off');
  return said?.sandboxOff ? t('workspaceList.kit.sandboxOff') : kind.exception;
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
 * @param {(place: object) => void} [deps.openSettings]  a page of the settings, or a list of the kit
 * @param {{ open: Function, close?: Function }|null} [deps.allowanceDialog]  the program dialog (#408), for *Add program…*
 * @param {((options: object) => unknown)|null} [deps.openSetupList]  the folder's setup list, every request still open (#1584)
 * @param {(() => unknown)|null} [deps.openWelcome]  the welcome with its suggestions, again (#1585)
 * @param {((file: { kind: string, source: string, name: string }) => void)|null} [deps.openFile]
 *   shows a list or a knowledge file in the preview (#1691)
 * @param {() => string} [deps.shownFile]  the `knowledgeRefKey` of the one on show there
 */
export function createWorkspacePage({
  api, getRoot, getHomeDir = () => '', openSettings = () => {}, allowanceDialog = null, openSetupList = null, openWelcome = null,
  openFile = null, shownFile = () => '',
}) {
  /**
   * Draws the page into `hostEl`, which carries its name. `kit()` gives the
   * words beside each kind (`roomKit`), `level()` says whose lists it opens,
   * and `onRead` hears that the page has read, with what is global and needs a
   * look.
   *
   * @param {HTMLElement} hostEl
   * @param {{ kit: () => object[]|null, level: () => 'workspace'|'user', onRead?: (read: { globalAlert: string }) => void }} panel
   */
  function mount(hostEl, { kit, level, onRead = () => {} }) {
    const page = el('div', 'ws-page');
    /** Where the page stood when the hits took its place. */
    let coveredAt = 0;
    /** The rows there were when an *Add …* was opened from the field: what is new afterwards came from it. */
    let addingFrom = null;
    let model = null;
    /** What main said of the folder's setup list when the page read (#1584). */
    let setupList = null;
    /** What main said the last chats had no use for (#1686). */
    let unused = null;
    /** The kind to open once the page has read (#1583). */
    let pendingKind = null;
    let loading = false;
    // The loading line, once a read has taken long enough to need one.
    let loadingShown = false;
    let failed = false;
    let ticket = 0;
    let loadingTimer = null;
    let unmounted = false;
    const adds = createAddDialogs({ api, allowanceDialog });

    /** Reads again; a failure is logged, the page keeps what it showed. */
    function reload() {
      load().catch((err) => console.warn('[workspace page] could not be drawn:', err));
    }

    const subscriptions = [
      api.onToolPermissionsChanged?.(reload),
      api.onSkillsChanged?.(reload),
      api.remote?.onReleasesChanged?.(reload),
      api.developerMode?.onChange?.(reload),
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
      render();
      finder.refresh();
      if (pendingKind) revealKind();
      else noticeAdded();
      onRead({ globalAlert: globalAlert(model) });
    }

    // ── The field (#1682) ───────────────────────────────────────────────

    /** The hits take the page's place, or give it back where it stood. */
    function cover() {
      const covered = Boolean(getRoot()) && finder.query() !== '';
      if (covered && !page.hidden) coveredAt = page.scrollTop;
      const back = !covered && page.hidden;
      page.hidden = covered;
      if (back) page.scrollTop = coveredAt;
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

    /** An *Add …* found in the field: its dialog, or the question of the system. */
    function addFromField(entry) {
      addingFrom = rowIds();
      adds.open(entry, {
        root: getRoot(),
        model,
        onClose({ saved, error }) {
          if (unmounted) return;
          if (error) finder.report(entry.id, error);
          const read = saved ? load() : Promise.resolve();
          read.then(() => { if (!unmounted) finder.focus(); })
            .catch((err) => console.warn('[workspace page] could not be drawn:', err));
        },
      });
    }

    /** What an *Add …* of the field brought in, handed to it with the way back. */
    function noticeAdded() {
      if (!addingFrom || !page.hidden) return;
      const fresh = rowsOfKinds(model?.kinds).filter((entry) => !addingFrom.has(entry.id) && entry.menu?.items.some((item) => item.choice === 'remove'));
      if (fresh.length === 0) return;
      addingFrom = null;
      finder.added(fresh.map((entry) => entry.id));
    }

    // ── The keyboard and the scroll area ────────────────────────────────

    /** What has `key`; the page has no heading, its first kind stands for it. */
    function byFocusKey(key) {
      return page.querySelector(`[data-focus-key="${CSS.escape(key)}"]`);
    }

    /** Scrolls the page — and nothing around it — until `node` is in sight. */
    function reveal(node) {
      const view = page.getBoundingClientRect();
      const box = node.getBoundingClientRect();
      if (box.top < view.top) page.scrollTop = Math.max(0, page.scrollTop + box.top - view.top - REVEAL_MARGIN_PX);
      else if (box.bottom > view.bottom) page.scrollTop += box.bottom - view.bottom + REVEAL_MARGIN_PX;
    }

    /** Focus without the browser scrolling for it; the page shows `node` itself. */
    function focusOn(node, { scroll = true } = {}) {
      // Behind the hits nothing can take the keyboard; it goes back to the field.
      if (page.hidden) {
        finder.focus();
        return;
      }
      if (!node) return;
      node.focus({ preventScroll: true });
      if (scroll) reveal(node);
    }

    // ── What is shown ───────────────────────────────────────────────────

    function render() {
      // Where the focus was, by what it is rather than which node it was.
      const focusKey = page.contains(document.activeElement) ? document.activeElement.dataset.focusKey || null : null;
      const { scrollTop } = page;
      page.replaceChildren();
      const root = getRoot();
      finder.node.hidden = !root;
      const showing = Boolean(root) && model?.fullPath === root;
      const name = showing ? model.name : (root || '').split(/[\\/]/).filter(Boolean).pop() || root;
      hostEl.setAttribute('aria-label', root ? t('workspacePage.region', { name }) : t('kitPanel.global'));
      if (!root) {
        // What holds in every workspace is there without an open one (#1696).
        cover();
        page.append(renderKinds(null));
        if (focusKey) focusOn(byFocusKey(focusKey), { scroll: false });
        return;
      }
      const status = el('p', 'ws-page__status');
      status.setAttribute('role', 'status');
      page.append(status);
      if (failed) {
        status.textContent = t('workspacePage.failed');
        status.classList.add('ws-page__status--error');
      }
      if (!showing) {
        page.setAttribute('aria-busy', 'true');
        if (loading && loadingShown) {
          status.classList.add('ws-page__status--loading');
          status.textContent = t('workspacePage.loading');
        }
        return;
      }
      page.removeAttribute('aria-busy');
      page.append(renderKinds(model));
      // About this workspace alone, so not under *Global*.
      if (level() === 'workspace') page.append(...[tidy.node(), renderFoot()].filter(Boolean));
      page.scrollTop = scrollTop;
      // The scroll position is back already; the focus must not move it.
      if (focusKey) focusOn(byFocusKey(focusKey), { scroll: false });
    }

    // ── The kinds (#1681, #1690) ────────────────────────────────────────

    /** A kind is its list, shown in the preview (#1696). */
    function openList(id) {
      const kind = panelKinds(model, level()).find((candidate) => candidate.id === id);
      focusOn(byFocusKey(`kind:${id}`));
      if (kind) openFile?.(kind.opens);
    }

    function revealKind() {
      const id = pendingKind;
      pendingKind = null;
      finder.empty();
      openList(id);
    }

    /**
     * Every kind on a line of its own, the columns one under the
     * other (#1691); the settings stand apart, their one line is name
     * enough. Each opens its list in the preview (#1696).
     */
    function renderKinds(shownModel) {
      const shownLevel = getRoot() ? level() : 'user';
      const words = new Map(shownLevel === 'workspace' ? (kit() || []).map((kind) => [kind.id, kind]) : []);
      const all = el('nav', 'kit-columns');
      all.setAttribute('aria-label', t('workspacePage.kinds.label'));
      const kinds = panelKinds(shownModel, shownLevel);
      for (const column of [WORKSPACE_KIND_COLUMNS.ALWAYS, WORKSPACE_KIND_COLUMNS.DEMAND, WORKSPACE_KIND_COLUMNS.SETTINGS]) {
        const mine = kinds.filter((kind) => kind.column === column);
        if (mine.length === 0) continue;
        const section = el('section', 'kit-column');
        section.dataset.column = column;
        const list = el('ul', 'kit-kinds');
        if (column !== WORKSPACE_KIND_COLUMNS.SETTINGS) {
          const heading = el('h3', 'kit-column__title', t(`workspaceKind.column.${column}`));
          heading.id = `kit-column-${column}`;
          list.setAttribute('aria-labelledby', heading.id);
          section.append(heading);
        }
        list.append(...mine.map((kind) => renderKind(kind, words.get(kind.id))));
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

    function renderKind(kind, said) {
      const item = el('li', 'kit-kind');
      item.dataset.kind = kind.id;
      if (said?.off) item.dataset.off = '';
      const button = el('button', 'kit-kind__open');
      button.type = 'button';
      button.dataset.focusKey = `kind:${kind.id}`;
      const name = el('span', 'kit-kind__name', kind.name);
      button.append(symbolAs(kind.symbol, kitLook(said), PANEL_SYMBOL_PX), name);
      // Its list holds what needs a look, and says what that is on top.
      if (kind.alert) name.append(' ', alertSign(kind.alert));
      const exception = exceptionOf(said, kind);
      if (exception) button.append(' ', el('span', 'kit-kind__state', exception));
      button.dataset.file = knowledgeRefKey(kind.opens);
      if (button.dataset.file === shownFile()) button.setAttribute('aria-current', 'true');
      button.addEventListener('click', () => openFile?.(kind.opens));
      item.append(button);
      return item;
    }

    /** What comes up now and then: the folder's setup list, and the welcome. */
    function renderFoot() {
      const lines = [renderSetupList(setupList), renderWelcome()].filter(Boolean);
      if (lines.length === 0) return null;
      const foot = el('div', 'kit-foot');
      foot.append(...lines);
      return foot;
    }

    function footButton(label, focusKey, run) {
      const button = el('button', 'kit-foot__action', label);
      button.type = 'button';
      button.dataset.focusKey = focusKey;
      button.addEventListener('click', () => {
        Promise.resolve(run(button)).catch((err) => console.warn('[workspace page] could not be shown:', err?.message ?? err));
      });
      return button;
    }

    /**
     * The folder's setup list (#1584): where the workspace was set up from and
     * when, or what it asks for that is new.
     */
    function renderSetupList(review) {
      const lang = document.documentElement.lang || undefined;
      const status = describeSetupListStatus(review, (at) => new Date(at).toLocaleDateString(lang, { dateStyle: 'medium' }));
      if (!status) return null;
      const line = el('section', 'kit-foot__line');
      line.setAttribute('aria-label', t('setupList.page.title'));
      const words = el('p', 'kit-foot__text');
      if (status.state === 'pending' || status.state === 'invalid') words.append(icon('alert', 14));
      const said = el('span', '', [status.text, status.detail].filter(Boolean).join(' '));
      said.title = review.file || '.agents/workspace.json';
      words.append(said);
      line.append(words);
      if (status.action && typeof openSetupList === 'function') {
        line.append(footButton(status.action, 'setup-list', (button) => openSetupList({ returnTo: button })));
      }
      return line;
    }

    /** The way back to the welcome (#1585). */
    function renderWelcome() {
      if (typeof openWelcome !== 'function') return null;
      const button = footButton(t('workspaceWelcome.pageAction'), 'welcome', () => openWelcome());
      button.title = t('workspaceWelcome.pageLine');
      return button;
    }

    // ── The parts it is made of ─────────────────────────────────────────

    /** What the field searches: this workspace, or under *Global* what holds in every one. */
    function readModel() {
      if (!model || model.fullPath !== getRoot()) return null;
      return level() === 'user' ? globalModel(model) : model;
    }

    const finder = createWorkspaceFinder({
      getModel: readModel,
      change: changeFromField,
      onAdd: addFromField,
      onLink: ({ menu, panel, target, list }) => openSettings({ menu, ...(list ? { list } : { panel, target }) }),
      onShow({ kind }) {
        finder.empty();
        openList(kind);
      },
      // Behind the hits stand all kinds.
      onSeeAll: () => focusOn(page.querySelector('.kit-kind__open')),
      icon,
      badge: workspaceStateBadge,
      onQuery: cover,
      placeholder: () => t(level() === 'user' ? 'kitPanel.find.global' : 'kitPanel.find'),
    });
    const tidy = createWorkspaceTidy({
      api,
      getRoot,
      getModel: () => (model && model.fullPath === getRoot() ? model : null),
      getUnused: () => unused,
      reload: () => (unmounted ? Promise.resolve() : load()),
      redraw: () => { if (!unmounted) render(); },
      focus: (key) => { if (!unmounted) focusOn(byFocusKey(key) || page.querySelector('.kit-kind__open')); },
      say: (text) => finder.say(text),
    });
    /** The folder the field was last about. */
    let findingIn = getRoot();
    hostEl.append(finder.node, page);
    cover();
    render();
    reload();

    return {
      refresh: () => load(),
      /** The words beside the kinds changed (#1690); nothing is read again. */
      redraw: () => { if (!unmounted) render(); },
      /** *This workspace* or *Global* was chosen (#1696): other lists, and another thing to search. */
      levelChanged() {
        if (unmounted) return;
        render();
        finder.applyLabels();
        finder.refresh();
      },
      /** The preview shows another file (#1691): only the mark moves. */
      markShown() {
        const shown = shownFile();
        for (const button of page.querySelectorAll('[data-file]')) {
          if (button.dataset.file === shown) button.setAttribute('aria-current', 'true');
          else button.removeAttribute('aria-current');
        }
      },
      applyLabels() {
        // Its words are of the language before.
        finder.applyLabels();
        reload();
      },
      /** Opens the list of `kind`, once the page has read. */
      reveal(kind) {
        pendingKind = kind || null;
        if (pendingKind && model && !loading) revealKind();
      },
      /** The keyboard into the field, with what is typed there marked (⌘J again, #1682). */
      find: () => finder.focus({ select: true }),
      unmount() {
        unmounted = true;
        finder.unmount();
        clearTimeout(loadingTimer);
        adds.close();
        for (const off of subscriptions) off();
      },
    };
  }

  return { mount };
}
