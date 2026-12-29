// HTML in the file preview (#479): the page as it runs, scripts included,
// with a switch back to the source.
//
// The page is not part of this document. The renderer's CSP admits no frame,
// and it stays that way: the main process shows the page in a view of its own
// (`html-preview-service.js`) and lays it over the stage this view keeps
// free. All this view does is say which file and where the stage is — and
// hide the page while something of the app lies on top of it, because a
// native view always paints above the window's own content.
//
// Around the stage it shows what the page could not have: a notice above it
// lists what was blocked, and why, and offers to allow a server the page asks
// for (#1709). The header carries "Preview | Source", "Reload" and "Open in
// browser", and a globe once something came from the web: it lists the
// servers, and takes back one the user allowed.
//
// The interface it implements is documented in the header of `registry.js`.

import contracts from '../generated/contracts.js';
import { t, tPlural, onLocaleChange } from '../i18n.js';
import { formatSize } from '../utils/helpers.js';
import { MODES, buildModeSwitch } from './mode-switch.js';
import { plainTextView } from './plain-text-view.js';
import { readFailureMessageKey, readFailureOf } from './read-failures.js';

const {
  HTML_PREVIEW_ERRORS: ERRORS,
  HTML_PREVIEW_BLOCK_REASONS: BLOCK,
  HTML_PREVIEW_CDNS: CDNS,
  MAX_HTML_PREVIEW_BYTES,
  isHtmlFileName,
} = contracts;

// What of the app can lie over the preview column: the settings dialog with
// its nested dialogs, the update dialog, the image lightbox, the drawer of
// the workspace bar. While one of them is open the page is hidden — it would
// otherwise cover the dialog.
export const COVERING_LAYERS = '.modal:not(.hidden), .add-model-overlay:not(.hidden), .workspace-bar__drawer:not(.hidden)';
const LAYER_ROOTS = '.modal, .add-model-overlay, .workspace-bar__drawer';

// A move without a change of size — a column toggled next to the preview —
// reaches no observer; it is caught by looking again at this pace.
const BOUNDS_POLL_MS = 250;

// The stage keeps this much of its edge free of the page, so that the focus
// ring around it stays visible while the page has the keyboard.
const STAGE_INSET_PX = 2;

const NOTICE_MS = 5000;

const ERROR_KEYS = Object.freeze({
  [ERRORS.NO_WORKSPACE]: 'noWorkspace',
  [ERRORS.OUTSIDE_WORKSPACE]: 'outsideWorkspace',
  [ERRORS.NOT_FOUND]: 'notFound',
  [ERRORS.TOO_LARGE]: 'tooLarge',
  [ERRORS.UNAVAILABLE]: 'unavailable',
});

const BLOCK_KEYS = Object.freeze({
  [BLOCK.NETWORK]: 'fileView.html.blocked.reason.network',
  [BLOCK.OUTSIDE_WORKSPACE]: 'fileView.html.blocked.reason.outside',
  [BLOCK.NOT_FOUND]: 'fileView.html.blocked.reason.notFound',
  [BLOCK.TOO_LARGE]: 'fileView.html.blocked.reason.tooLarge',
  [BLOCK.NAVIGATION]: 'fileView.html.blocked.reason.navigation',
  [BLOCK.DOWNLOAD]: 'fileView.html.blocked.reason.download',
  [BLOCK.UNREACHABLE]: 'fileView.html.blocked.reason.unreachable',
});

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), '
  + 'textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const NOTHING_BLOCKED = Object.freeze({ entries: [], total: 0, asked: [], unreachable: 0, offline: false, used: [] });

const namesIn = (value) => (Array.isArray(value) ? value.filter((name) => typeof name === 'string' && name) : []);

function noticeButton(className = '') {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `html-view__notice-button ${className}`.trim();
  return button;
}

/** A sentence with the servers it names set off, so that one sees at a glance whom one lets in. */
function withBoldNames(sentence, names) {
  const parts = [];
  let rest = sentence;
  for (const name of names) {
    const at = rest.indexOf(name);
    if (at < 0) continue;
    const strong = document.createElement('strong');
    strong.textContent = name;
    parts.push(rest.slice(0, at), strong);
    rest = rest.slice(at + name.length);
  }
  return [...parts, rest];
}

function nbsp(text) {
  return text.replace(' ', '\u00a0');
}

function icon(path) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const shape = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  shape.setAttribute('d', path);
  svg.append(shape);
  return svg;
}

function iconButton(className, path) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `html-tools__button ${className}`;
  button.append(icon(path));
  return button;
}

/** Focusable, and not inside anything hidden. Layout is not asked. */
function isReachable(el) {
  return !el.closest('[hidden], .hidden, [inert]');
}

export const htmlView = {
  id: 'html',
  kind: 'viewer',
  reads: 'none',

  canHandle({ name }) {
    return isHtmlFileName(name);
  },

  mount(hostEl, context) {
    const { api, file } = context;
    const preview = api?.htmlPreview ?? null;
    let id = null;
    let mode = MODES.PREVIEW;
    let disposed = false;
    // { reason, size } while the page itself cannot be shown.
    let failure = null;
    let empty = false;
    // 'ok', 'unresponsive' or 'gone'.
    let health = 'ok';
    let blocked = NOTHING_BLOCKED;
    let listOpen = false;
    let netOpen = false;
    let changingHosts = false;
    let openTicket = 0;
    let lastBounds = '';
    let noticeTimer = null;
    let flashText = '';
    let sourceGeneration = 0;
    let sourceInstance = null;
    let sourceFailure = null;
    // Events that arrive while the page is still being opened, before its id
    // is known: main starts the load before it answers.
    const early = [];

    // ── Elements ──────────────────────────────────────────────────────────

    const previewEl = document.createElement('div');
    previewEl.className = 'html-view';

    const noticeEl = document.createElement('div');
    noticeEl.className = 'html-view__notice';
    noticeEl.hidden = true;
    // A page that hangs or ended: a row of its own, with a way out.
    const healthRow = document.createElement('div');
    healthRow.className = 'html-view__notice-row html-view__notice-row--health';
    healthRow.setAttribute('role', 'status');
    const healthText = document.createElement('span');
    healthText.className = 'html-view__notice-text html-view__notice-text--health';
    const noticeReload = noticeButton();
    healthRow.append(healthText, noticeReload);
    // What was blocked: a count, and the list on demand.
    const blockedRow = document.createElement('div');
    blockedRow.className = 'html-view__notice-row html-view__notice-row--blocked';
    blockedRow.setAttribute('role', 'status');
    blockedRow.setAttribute('aria-live', 'polite');
    const blockedText = document.createElement('span');
    blockedText.className = 'html-view__notice-text html-view__notice-text--blocked';
    const noticeToggle = noticeButton();
    const allowButton = noticeButton('html-view__notice-button--primary');
    blockedRow.append(blockedText, noticeToggle, allowButton);
    // Allowed, but not there: offline, or a server that is down.
    const missedRow = document.createElement('div');
    missedRow.className = 'html-view__notice-row html-view__notice-row--missed';
    missedRow.setAttribute('role', 'status');
    const missedText = document.createElement('span');
    missedText.className = 'html-view__notice-text html-view__notice-text--missed';
    const missedToggle = noticeButton();
    const missedReload = noticeButton();
    missedRow.append(missedText, missedToggle, missedReload);
    const noticeList = document.createElement('ul');
    noticeList.className = 'html-view__blocked';
    noticeList.id = `html-view-blocked-${Math.random().toString(36).slice(2, 10)}`;
    noticeList.hidden = true;
    for (const toggle of [noticeToggle, missedToggle]) toggle.setAttribute('aria-controls', noticeList.id);
    // The servers the page loaded from, behind the globe in the header.
    const netEl = document.createElement('section');
    netEl.className = 'html-view__net';
    netEl.id = `${noticeList.id}-net`;
    netEl.hidden = true;
    const flashEl = document.createElement('div');
    flashEl.className = 'html-view__notice-row html-view__flash';
    flashEl.setAttribute('role', 'status');
    flashEl.hidden = true;
    noticeEl.append(healthRow, blockedRow, missedRow, noticeList, netEl, flashEl);

    // Where the page goes. Focusable, so that Tab can reach the page: the
    // focus is handed on to it, and F6 inside the page brings it back.
    const stageEl = document.createElement('div');
    stageEl.className = 'html-view__stage';
    stageEl.tabIndex = 0;
    stageEl.setAttribute('role', 'group');
    stageEl.hidden = true;

    const messageEl = document.createElement('div');
    messageEl.className = 'html-view__message';
    messageEl.setAttribute('role', 'status');
    messageEl.hidden = true;

    previewEl.append(noticeEl, stageEl, messageEl);

    const sourceEl = document.createElement('div');
    sourceEl.className = 'html-view__source';
    sourceEl.hidden = true;
    const sourceMessageEl = document.createElement('div');
    sourceMessageEl.className = 'html-view__message';
    sourceMessageEl.setAttribute('role', 'status');
    sourceMessageEl.hidden = true;
    const sourceTextEl = document.createElement('div');
    sourceTextEl.className = 'html-view__source-text';
    sourceEl.append(sourceMessageEl, sourceTextEl);

    hostEl.append(previewEl, sourceEl);

    const modeSwitch = buildModeSwitch((next) => setMode(next));
    // A globe, ↻ and a box with an arrow out of it.
    const netButton = iconButton('html-tools__net', 'M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2ZM2 8h12M8 2c1.8 1.8 2.5 3.8 2.5 6s-.7 4.2-2.5 6c-1.8-1.8-2.5-3.8-2.5-6s.7-4.2 2.5-6Z');
    netButton.setAttribute('aria-controls', netEl.id);
    netButton.hidden = true;
    const reloadButton = iconButton('html-tools__reload', 'M13 8a5 5 0 1 1-1.46-3.54M13 2.5v2.5h-2.5');
    const browserButton = iconButton('html-tools__browser', 'M9.5 2.5h4v4M13.5 2.5 8 8M11.5 9.5v4h-9v-9h4');
    const toolsEl = document.createElement('div');
    toolsEl.className = 'html-tools';
    toolsEl.append(netButton, reloadButton, browserButton);
    context.setTools([modeSwitch.element, toolsEl]);

    // ── Labels ────────────────────────────────────────────────────────────

    function applyLabels() {
      modeSwitch.applyLabels();
      for (const [button, key] of [[netButton, 'fileView.html.net.title'], [reloadButton, 'fileView.html.reload'], [browserButton, 'fileView.html.openInBrowser']]) {
        const label = t(key);
        button.setAttribute('aria-label', label);
        button.title = label;
      }
      stageEl.setAttribute('aria-label', t('fileView.html.stage', { name: file.name }));
      noticeReload.textContent = t('fileView.html.reload');
      missedReload.textContent = t('fileView.html.reload');
      allowButton.textContent = t('fileView.html.net.allow');
      renderNotice();
      if (failure) renderFailure();
      else if (empty) renderEmpty();
      if (sourceFailure) renderSourceFailure();
    }

    // ── The notice above the page ─────────────────────────────────────────

    /** What the page would like to load, by server; the full addresses are in the list. */
    function askWords() {
      const [first, second] = blocked.asked;
      if (blocked.asked.length === 1) return t('fileView.html.net.ask.one', { host: first });
      if (blocked.asked.length === 2) return t('fileView.html.net.ask.two', { first, second });
      return t('fileView.html.net.ask.many', { count: blocked.asked.length });
    }

    /** One row per known service, whatever number of servers it has, then the user's own. */
    function netRows() {
      const used = blocked.used.map((entry) => entry.host);
      const known = CDNS.map((cdn) => ({ name: cdn.name, hosts: cdn.hosts.filter((host) => used.includes(host)) }))
        .filter((cdn) => cdn.hosts.length);
      const own = blocked.used.filter((entry) => entry.own)
        .map(({ host }) => ({ name: t('fileView.html.net.own'), hosts: [host], own: host }));
      return [...known, ...own].map(({ name, hosts, own: mine }) => {
        const row = document.createElement('li');
        row.className = 'html-view__net-row';
        const label = document.createElement('span');
        label.textContent = name;
        const servers = document.createElement('span');
        servers.className = 'html-view__net-hosts';
        servers.textContent = hosts.join(', ');
        if (!mine) {
          const always = document.createElement('span');
          always.className = 'html-view__blocked-reason';
          always.textContent = t('fileView.html.net.always');
          row.append(label, servers, always);
          return row;
        }
        const stop = noticeButton();
        stop.textContent = t('fileView.html.net.stop');
        stop.setAttribute('aria-label', t('fileView.html.net.stop.label', { host: mine }));
        stop.disabled = changingHosts;
        stop.addEventListener('click', () => change([mine], false));
        row.append(label, servers, stop);
        return row;
      });
    }

    function renderNet() {
      netButton.hidden = blocked.used.length === 0;
      const show = netOpen && !netButton.hidden && !failure;
      netButton.setAttribute('aria-expanded', String(show));
      netEl.hidden = !show;
      if (!show) return;
      const title = document.createElement('strong');
      title.className = 'html-view__net-title';
      title.id = `${netEl.id}-title`;
      title.textContent = t('fileView.html.net.title');
      netEl.setAttribute('aria-labelledby', title.id);
      const about = document.createElement('p');
      about.className = 'html-view__net-about';
      about.textContent = t('fileView.html.net.about');
      const list = document.createElement('ul');
      list.className = 'html-view__net-list';
      list.append(...netRows());
      netEl.replaceChildren(title, about, list);
    }

    /** Main stores it and loads the page anew; what it loads then comes as an event. */
    async function changeHosts(hosts, allowed) {
      if (changingHosts || !hosts.length) return;
      changingHosts = true;
      // The control goes with the notice it stands in.
      (allowed ? reloadButton : netButton).focus();
      renderNotice();
      let result;
      try {
        result = await preview.setHosts(hosts, allowed);
      } catch (err) {
        console.warn('The servers of the HTML preview could not be changed:', err?.message ?? err);
        result = null;
      }
      changingHosts = false;
      if (disposed) return;
      if (result?.ok) renderNotice();
      else flash(t('fileView.html.net.failed'));
    }

    // It says itself when it fails.
    const change = (hosts, allowed) => void changeHosts(hosts, allowed);

    function renderNotice() {
      healthText.textContent = health === 'unresponsive' ? t('fileView.html.unresponsive')
        : health === 'gone' ? t('fileView.html.gone') : '';
      healthRow.hidden = health === 'ok';

      const showBlocked = blocked.total > 0 && !failure;
      const asks = showBlocked && blocked.asked.length > 0;
      const showMissed = blocked.unreachable > 0 && !failure;
      if (asks) blockedText.replaceChildren(...withBoldNames(askWords(), blocked.asked));
      else blockedText.textContent = showBlocked
        ? `${tPlural('fileView.html.blocked.count', blocked.total)} ${t('fileView.html.blocked.why')}`
        : '';
      blockedRow.hidden = !showBlocked;
      allowButton.hidden = !asks;
      allowButton.disabled = changingHosts;
      missedText.textContent = !showMissed ? ''
        : [tPlural('fileView.html.net.unreachable', blocked.unreachable), blocked.offline ? t('fileView.html.net.offline') : ''].filter(Boolean).join(' ');
      missedRow.hidden = !showMissed;
      // One list for both rows, opened from the upper one.
      missedToggle.hidden = showBlocked;
      const showList = listOpen && (showBlocked || showMissed);
      for (const toggle of [noticeToggle, missedToggle]) {
        toggle.textContent = t(listOpen ? 'fileView.html.blocked.hide' : 'fileView.html.blocked.show');
        toggle.setAttribute('aria-expanded', String(showList));
      }
      renderNet();

      noticeList.hidden = !showList;
      if (!noticeList.hidden) {
        const items = blocked.entries.map((entry) => {
          const item = document.createElement('li');
          item.className = 'html-view__blocked-item';
          const reason = document.createElement('span');
          reason.className = 'html-view__blocked-reason';
          reason.textContent = t(BLOCK_KEYS[entry.reason] ?? BLOCK_KEYS[BLOCK.NETWORK]);
          const url = document.createElement('span');
          url.className = 'html-view__blocked-url';
          url.textContent = entry.url;
          url.title = entry.url;
          item.append(reason, url);
          return item;
        });
        const unlisted = blocked.total + blocked.unreachable - blocked.entries.length;
        if (unlisted > 0) {
          const more = document.createElement('li');
          more.className = 'html-view__blocked-more';
          more.textContent = tPlural('fileView.html.blocked.more', unlisted);
          items.push(more);
        }
        noticeList.replaceChildren(...items);
      }
      flashEl.textContent = flashText;
      flashEl.hidden = !flashText;
      noticeEl.hidden = [healthRow, blockedRow, missedRow, netEl, flashEl].every((part) => part.hidden);
      scheduleSync();
    }

    function flash(text) {
      clearTimeout(noticeTimer);
      flashText = text;
      renderNotice();
      noticeTimer = setTimeout(() => {
        flashText = '';
        if (!disposed) renderNotice();
      }, NOTICE_MS);
    }

    for (const toggle of [noticeToggle, missedToggle]) {
      toggle.addEventListener('click', () => {
        listOpen = !listOpen;
        renderNotice();
      });
    }
    netButton.addEventListener('click', () => {
      netOpen = !netOpen;
      renderNotice();
    });
    allowButton.addEventListener('click', () => change(blocked.asked, true));

    // ── States instead of the page ────────────────────────────────────────

    function message(target, title, detail) {
      const titleEl = document.createElement('strong');
      titleEl.className = 'html-view__message-title';
      titleEl.textContent = title;
      const nodes = [titleEl];
      if (detail) {
        const detailEl = document.createElement('span');
        detailEl.className = 'html-view__message-detail';
        detailEl.textContent = detail;
        nodes.push(detailEl);
      }
      target.replaceChildren(...nodes);
      target.hidden = false;
    }

    function renderFailure() {
      const key = ERROR_KEYS[failure.reason] ?? ERROR_KEYS[ERRORS.NOT_FOUND];
      message(messageEl, t(`fileView.html.error.${key}.title`), t(`fileView.html.error.${key}.detail`, {
        limit: nbsp(formatSize(MAX_HTML_PREVIEW_BYTES)),
        size: nbsp(formatSize(failure.size ?? file.size)),
      }));
    }

    function renderEmpty() {
      message(messageEl, t('fileView.html.empty.title'), t('fileView.html.empty.detail'));
    }

    function showPage() {
      failure = null;
      messageEl.hidden = !empty;
      if (empty) renderEmpty();
      stageEl.hidden = empty;
      renderNotice();
      syncBounds(true);
    }

    function showFailure(reason, size) {
      failure = { reason: ERROR_KEYS[reason] ? reason : ERRORS.NOT_FOUND, size };
      stageEl.hidden = true;
      renderFailure();
      if (Number.isFinite(size)) context.setMeta({ size });
      renderNotice();
      syncBounds(true);
    }

    function setEmpty(next) {
      if (next === empty) return;
      empty = next;
      if (!failure) showPage();
    }

    // ── The page ──────────────────────────────────────────────────────────

    // An open under way: a refresh that comes meanwhile — the watcher, a
    // second click — waits for it instead of making a second page.
    let pendingOpen = null;
    function openPage() {
      if (!pendingOpen) {
        pendingOpen = startOpen().finally(() => {
          pendingOpen = null;
        });
      }
      return pendingOpen;
    }

    async function startOpen() {
      const ticket = ++openTicket;
      if (!preview) {
        showFailure(ERRORS.UNAVAILABLE);
        return;
      }
      let result;
      try {
        result = await preview.open(file.path, { fragment: context.fragment || '' });
      } catch {
        result = null;
      }
      if (disposed || ticket !== openTicket) {
        if (result?.ok) void preview.close(result.id);
        return;
      }
      if (!result?.ok) {
        early.length = 0;
        showFailure(result?.reason ?? ERRORS.UNAVAILABLE, result?.size);
        return;
      }
      id = result.id;
      health = 'ok';
      context.setMeta({ size: result.size });
      empty = result.size === 0;
      showPage();
      for (const event of early.splice(0)) onEvent(event);
    }

    function closePage() {
      if (!id) return;
      const closing = id;
      id = null;
      lastBounds = '';
      blocked = NOTHING_BLOCKED;
      health = 'ok';
      void preview?.close(closing).catch(() => {});
    }

    /** The file, or something the page loaded, may have changed on disk. */
    async function refresh() {
      if (!id) {
        await openPage();
      } else {
        const checking = id;
        let result;
        try {
          result = await preview.check(checking);
        } catch {
          result = null;
        }
        if (disposed || id !== checking) return;
        if (!result?.ok) {
          closePage();
          showFailure(result?.reason ?? ERRORS.UNAVAILABLE, result?.size);
        } else {
          context.setMeta({ size: result.size });
          setEmpty(result.size === 0);
        }
      }
      if (mode === MODES.SOURCE) await readSource();
    }

    async function reload() {
      if (disposed) return;
      if (!id) {
        await openPage();
        return;
      }
      health = 'ok';
      renderNotice();
      try {
        await preview.reload(id);
      } catch {
        // The next look at the file tries again.
      }
    }

    async function openInBrowser() {
      let result;
      try {
        result = await preview?.openInBrowser(file.path);
      } catch {
        result = null;
      }
      if (!disposed && !result?.ok) flash(t('fileView.html.openInBrowser.failed'));
    }

    for (const button of [reloadButton, noticeReload, missedReload]) button.addEventListener('click', () => void reload());
    browserButton.addEventListener('click', () => void openInBrowser());

    // ── What main reports ─────────────────────────────────────────────────

    function onEvent(event) {
      if (disposed || !event || typeof event !== 'object') return;
      if (!id) {
        if (openTicket > 0 && early.length < 20) early.push(event);
        return;
      }
      if (event.id !== id) return;
      switch (event.type) {
        case 'blocked':
          blocked = {
            entries: Array.isArray(event.entries) ? event.entries : [],
            total: Number.isFinite(event.total) ? event.total : 0,
            asked: namesIn(event.asked),
            unreachable: Number.isFinite(event.unreachable) ? event.unreachable : 0,
            offline: event.offline === true,
            used: Array.isArray(event.used) ? event.used.filter((entry) => typeof entry?.host === 'string') : [],
          };
          if (blocked.total + blocked.unreachable === 0) listOpen = false;
          renderNotice();
          break;
        case 'unresponsive':
          health = 'unresponsive';
          renderNotice();
          break;
        case 'responsive':
        case 'loaded':
          if (health !== 'ok') {
            health = 'ok';
            renderNotice();
          }
          break;
        case 'gone':
          health = 'gone';
          renderNotice();
          break;
        case 'focus-leave':
          leaveStage(event.reverse === true);
          break;
        case 'open-file':
          void followFile(event.path, event.fragment);
          break;
        default:
          break;
      }
    }

    async function followFile(path, fragment) {
      if (typeof path !== 'string' || !path) return;
      // A link to this very page with a fragment: main only reports it when
      // it left the document, which it does not for an anchor.
      const result = typeof context.openFile === 'function'
        ? await context.openFile(path, { fragment: typeof fragment === 'string' ? fragment : '' })
        : { ok: false, reason: 'not-found' };
      if (disposed || result?.ok || result?.reason === 'stale') return;
      flash(t(result?.reason === 'outside' ? 'fileView.html.link.outside' : 'fileView.html.link.notFound', { path }));
    }

    const stopEvents = preview?.onEvent?.(onEvent) ?? (() => {});

    // ── Focus ─────────────────────────────────────────────────────────────

    stageEl.addEventListener('focus', () => {
      if (id && !stageEl.hidden) void preview.focus(id).catch(() => {});
    });

    /** F6 in the page: on to what comes after the stage, or back before it. */
    function leaveStage(reverse) {
      const all = [...document.querySelectorAll(FOCUSABLE)].filter((el) => el === stageEl || isReachable(el));
      const at = all.indexOf(stageEl);
      const target = reverse ? all[at - 1] ?? all[all.length - 1] : all[at + 1] ?? all[0];
      (target && target !== stageEl ? target : reloadButton).focus();
    }

    // ── Where the page goes ───────────────────────────────────────────────

    function measure() {
      if (!id || mode !== MODES.PREVIEW || failure || empty || stageEl.hidden || !stageEl.isConnected) return null;
      if (document.querySelector(COVERING_LAYERS)) return null;
      const rect = stageEl.getBoundingClientRect();
      const left = Math.max(0, rect.left + STAGE_INSET_PX);
      const top = Math.max(0, rect.top + STAGE_INSET_PX);
      const right = Math.min(window.innerWidth, rect.right - STAGE_INSET_PX);
      const bottom = Math.min(window.innerHeight, rect.bottom - STAGE_INSET_PX);
      if (right - left < 1 || bottom - top < 1) return null;
      return { x: left, y: top, width: right - left, height: bottom - top };
    }

    function syncBounds(force = false) {
      if (disposed || !id) return;
      const bounds = measure();
      const key = bounds ? `${bounds.x},${bounds.y},${bounds.width},${bounds.height}` : 'hidden';
      if (!force && key === lastBounds) return;
      lastBounds = key;
      void preview.setBounds(id, bounds).catch(() => {});
    }

    let syncQueued = false;
    function scheduleSync() {
      if (syncQueued || disposed) return;
      syncQueued = true;
      requestAnimationFrame(() => {
        syncQueued = false;
        syncBounds();
      });
    }

    const resizeObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(scheduleSync) : null;
    resizeObserver?.observe(stageEl);
    const layerObserver = new MutationObserver(scheduleSync);
    for (const layer of document.querySelectorAll(LAYER_ROOTS)) {
      layerObserver.observe(layer, { attributes: true, attributeFilter: ['class', 'hidden'] });
    }
    window.addEventListener('resize', scheduleSync);
    const pollTimer = setInterval(() => syncBounds(), BOUNDS_POLL_MS);

    // ── Source ────────────────────────────────────────────────────────────

    // Whichever read started last wins, as for an SVG (#641).
    async function readSource() {
      const generation = ++sourceGeneration;
      let result;
      try {
        result = await api.readFile(file.path);
      } catch {
        result = null;
      }
      if (disposed || generation !== sourceGeneration) return;
      if (!result || result.error || typeof result.content !== 'string') {
        sourceFailure = readFailureOf(result);
        renderSourceFailure();
        return;
      }
      sourceFailure = null;
      sourceMessageEl.hidden = true;
      sourceTextEl.hidden = false;
      if (sourceInstance) sourceInstance.update({ content: result.content });
      else {
        // Read-only, as for the SVG source of the image view: an edit
        // toggle of its own would take the header's tool area from the
        // "Preview | Source" switch, and this view is a viewer — the
        // host tracks no unsaved text for it (#1547).
        sourceInstance = plainTextView.mount(sourceTextEl, { ...context, content: result.content, editable: false });
      }
    }

    function renderSourceFailure() {
      message(sourceMessageEl, t('fileView.source.unavailable'), t(readFailureMessageKey(sourceFailure)));
      sourceTextEl.hidden = true;
    }

    function setMode(next) {
      if (next === mode || disposed) return;
      mode = next;
      modeSwitch.select(mode);
      previewEl.hidden = mode !== MODES.PREVIEW;
      sourceEl.hidden = mode !== MODES.SOURCE;
      syncBounds(true);
      if (mode === MODES.SOURCE) void readSource();
    }

    const stopFollowingLocale = onLocaleChange(applyLabels);
    applyLabels();
    const opened = openPage();

    return {
      update() {
        return refresh();
      },
      /**
       * A watcher report for other folders: a stylesheet or a script the
       * page loaded may lie there. Main compares what it served with the disk
       * and reloads only when something differs.
       */
      revalidate() {
        if (!id) return Promise.resolve();
        return refresh();
      },
      unmount() {
        disposed = true;
        clearTimeout(noticeTimer);
        clearInterval(pollTimer);
        resizeObserver?.disconnect();
        layerObserver.disconnect();
        window.removeEventListener('resize', scheduleSync);
        stopFollowingLocale();
        stopEvents();
        closePage();
        sourceInstance?.unmount();
      },
      command(name) {
        if (name !== 'toggle-source') return false;
        setMode(mode === MODES.PREVIEW ? MODES.SOURCE : MODES.PREVIEW);
        return true;
      },
      /** For tests: the first open, the id of the page, which side is on show. */
      opened,
      get pageId() {
        return id;
      },
      get mode() {
        return mode;
      },
    };
  },
};
