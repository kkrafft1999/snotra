/**
 * A new workspace on one screen (#1585, #1683), in the centre pane: its sign,
 * at most three suggestions with a tick, the field for what is missing, and
 * one button that says what happens. The mockup is *Neuer Raum* in
 * `docs/ui-design/workspace-experience/setup.html`.
 *
 * It takes the place the README would have (#351), once, and never blocks: a
 * file from the tree, the chat, or *Just start* go on past it. The workspace
 * page brings it back.
 *
 * **Nothing changes before the workspace is entered.** Ticks and hits of the
 * field are collected (`utils/workspace-selection.js`); the button makes them
 * true. Nothing is granted here: main looks at the folder again, takes over
 * only what it would suggest itself, and asks the system's confirmation where
 * it always does. A hit of the field goes through the call of its own row's
 * menu (`utils/workspace-changes.js`). What was not confirmed stays out, and
 * the line that leads back says so.
 *
 * **The way back** (`WorkspaceWayBack.js`) shows the same rows with the same
 * ticks; entering again then makes the difference, taking back what lost its
 * tick. *Set up like …* opens a dialog of its own and holds at once.
 */

import contracts from '../generated/contracts.js';
import { onLocaleChange, t, tMessage, tPlural } from '../i18n.js';
import { isCancelledResult } from '../state/tool-permissions.js';
import { dialogButton, el } from '../utils/dialog-parts.js';
import { tildePath } from '../utils/program-allowance-view.js';
import { applyMenuItem, itemThatUndoes, readWorkspace } from '../utils/workspace-changes.js';
import { describeWorkspacePage } from '../utils/workspace-page-view.js';
import { createSelection } from '../utils/workspace-selection.js';
import { describeEnter, describeOwn, describeSelected, describeThere, namesOf } from '../utils/workspace-welcome-view.js';
import { openSetUpLike } from './SetUpLikeDialog.js';
import { ROW_LOOKS, setupRow } from './SetupRow.js';
import { createWorkspaceFinder } from './WorkspaceFinder.js';
import { workspaceIcon, workspaceStateBadge } from './WorkspacePage.js';
import { SIGN_LOOKS, workspaceSign } from './WorkspaceSign.js';
import { createAddDialogs } from './WorkspaceAddDialogs.js';
import { createSignPicker } from './WorkspaceSignPicker.js';
import { createWayBack } from './WorkspaceWayBack.js';

const { TOOL_PERMISSION_MODES, WORKSPACE_SCOPE_CHOICES, WORKSPACE_SCOPE_KINDS } = contracts;

const SIGN_PX = 84;
const LIKE_SIGN_PX = 30;
/** Hits under the field: they lie over what stands below it. */
const MAX_FIELD_HITS = 3;
/** What the workspace has is read along; the screen waits this long for it and no longer. */
const MODEL_WAIT_MS = 400;
/** Room between the hits and the lower edge of the pane, in px. */
const PANEL_MARGIN_PX = 16;

/**
 * @param {object} deps
 * @param {any} deps.api  the preload bridge
 * @param {HTMLElement} deps.host  the element in the centre pane
 * @param {() => string|null} deps.getRoot
 * @param {() => string} [deps.getHomeDir]
 * @param {() => unknown} [deps.ticket]  the state of the pane before the folder was looked at
 * @param {(since: unknown) => Promise<boolean>} deps.present  brings the pane up with `host` in it; false when an
 *   editor kept it, or the pane showed something else since `since` (null: whatever it shows)
 * @param {() => void} deps.leave  the pane as it would have been without the welcome
 * @param {() => void} deps.openKit  all kinds, in the sidebar
 * @param {(kind: string) => void} deps.openList  the list of a kind, in the pane the welcome stands in
 * @param {{ open: Function, close?: Function }|null} [deps.allowanceDialog]  the program dialog (#408), for *Add program…*
 * @param {(link: object) => void} [deps.openSettings]
 * @param {() => void} [deps.onTaken]  what shows items and grants reads again
 * @param {ReturnType<import('../state/workspace-signs.js').createWorkspaceSigns>|null} [deps.signs]
 * @param {{ sidebarSlot: HTMLElement|null, wideSlot: HTMLElement|null, app: HTMLElement|null }} [deps.wayBack]
 */
export function initWorkspaceWelcome({
  api, host, getRoot, getHomeDir = () => '', ticket = () => null, present, leave, openKit, openList, openSettings = () => {}, onTaken = () => {},
  allowanceDialog = null,
  signs = null, wayBack = { sidebarSlot: null, wideSlot: null, app: null },
}) {
  /** What main saw, while the welcome is on screen. */
  let shown = null;
  /** The parts of the screen that change, while it is there. */
  let parts = null;
  let selection = createSelection();
  let model = null;
  /** The mode the workspace starts with now; what *Always ask* is taken back to. */
  let mode = null;
  let copied = [];
  let error = '';
  let busy = false;
  let reading = 0;
  let picker = null;
  const adds = createAddDialogs({ api, allowanceDialog });
  /** The welcome that was entered, for the way back. */
  let kept = null;
  const back = createWayBack({
    ...wayBack,
    onBack: () => {
      goBack().catch((err) => console.warn('[welcome] could not go back to the selection:', err?.message ?? err));
    },
  });

  // ── Reading ───────────────────────────────────────────────────────────

  async function review(request) {
    try {
      const answer = await api.reviewWorkspaceArrival(request);
      return answer?.ok && answer.root === getRoot() ? answer : null;
    } catch (err) {
      console.warn('[welcome] the folder could not be looked at:', err?.message ?? err);
      return null;
    }
  }

  /** What the workspace has: the field searches it. */
  async function readModel(root) {
    const mine = ++reading;
    let sources = null;
    try {
      sources = await readWorkspace(api, root);
    } catch (err) {
      console.warn('[welcome] what the workspace has could not be read:', err?.message ?? err);
    }
    if (mine !== reading || shown?.root !== root) return;
    if (sources) {
      model = describeWorkspacePage(sources, { root, homeDir: getHomeDir() || sources.overview?.homeDir || '' });
      mode = sources.permissions?.workspaceMode || null;
      selection.applyModel(model);
    }
    if (!parts) return;
    drawRows();
    drawOwn();
    parts.finder.refresh({ failure: !sources });
  }

  /** Something changed elsewhere — in the kit, in the settings: reads again, the ticks stay. */
  async function refresh() {
    const of = shown;
    if (!of || busy || host.classList.contains('hidden')) return;
    const [fresh] = await Promise.all([review({ root: of.root }), readModel(of.root)]);
    if (shown !== of || busy || !fresh) return;
    takeReview(fresh);
  }

  /** A fresh look of main at the folder that is on screen. */
  function takeReview(fresh) {
    selection.applySuggestions(fresh.suggestions);
    if (model) selection.applyModel(model);
    // The same object stands for this showing of the welcome.
    Object.assign(shown, { there: fresh.there, similar: fresh.similar });
    draw();
  }

  // ── Showing ───────────────────────────────────────────────────────────

  async function show(answer, since = null, { again = null } = {}) {
    shown = { ...answer, due: again ? again.due : answer.due };
    selection = again?.selection || createSelection();
    selection.applySuggestions(answer.suggestions);
    copied = again?.copied || [];
    error = '';
    model = null;
    const of = shown;
    // Read before the screen comes up, so that nothing moves on it — but a slow answer does not hold it up.
    const read = readModel(of.root).catch((err) => console.warn('[welcome] could not be read:', err?.message ?? err));
    await Promise.race([read, new Promise((resolve) => { setTimeout(resolve, MODEL_WAIT_MS); })]);
    if (shown !== of) return false;
    build();
    if (!(await present(since))) {
      if (shown === of) close();
      return false;
    }
    kept = null;
    back.hide();
    api.noteWorkspaceWelcomed(of.root).catch((err) => console.warn('[welcome] could not be remembered as shown:', err?.message ?? err));
    return true;
  }

  /** A folder was opened: shows the welcome when it is new. */
  async function showIfDue(root) {
    if (!root || typeof api?.reviewWorkspaceArrival !== 'function') return false;
    const since = ticket();
    const answer = await review({ root, onlyDue: true });
    return answer?.due === true ? show(answer, since) : false;
  }

  /** From the kit: again, whatever the folder has by now. */
  async function open() {
    const root = getRoot();
    // Entered a moment ago: the same selection, not a second one beside it.
    if (kept?.root === root) return goBack();
    const answer = root ? await review({ root }) : null;
    if (!answer || !(await show(answer))) return false;
    parts?.title.focus({ preventScroll: true });
    return true;
  }

  /** The way back: the same rows with the same ticks, held against what is there now. */
  async function goBack() {
    const from = kept;
    if (!from || from.root !== getRoot()) return false;
    const answer = await review({ root: from.root });
    if (!answer || kept !== from || !(await show(answer, null, { again: from }))) return false;
    parts?.title.focus({ preventScroll: true });
    return true;
  }

  /** The screen, once per showing; what changes on it is drawn into its parts. */
  function build() {
    parts?.finder.unmount();
    picker = null;
    host.replaceChildren();
    const column = el('div', 'ws-welcome');
    const head = el('header', 'ws-welcome__head');
    const kicker = el('p', 'ws-welcome__kicker');
    const title = el('h1', 'ws-welcome__title');
    title.id = 'workspace-welcome-title';
    title.tabIndex = -1;
    const lead = el('p', 'ws-welcome__lead');
    const words = el('div', 'ws-welcome__words');
    words.append(kicker, title, lead);
    const sign = signs ? el('div', 'ws-welcome__sign') : null;
    if (sign) head.append(sign);
    head.append(words);

    const rows = el('ul', 'setup-list-rows ws-welcome__rows');
    const more = dialogButton('ws-hit__quiet ws-welcome__more', '', showMore);
    const kit = el('p', 'ws-welcome__there');
    const own = el('p', 'ws-welcome__there');
    const finder = createWorkspaceFinder({
      getModel: () => model,
      change: async () => null,
      onAdd: addFromField,
      onLink: openSettings,
      onShow: ({ kind }) => openList(kind),
      onSeeAll: openKit,
      icon: workspaceIcon,
      badge: workspaceStateBadge,
      onQuery: () => bringHitsIntoView(),
      collect: {
        take: (entry) => collect(selection.take(entry)),
        leaveOut: (entry) => collect(selection.leaveOut(entry)),
        stateOf: (entry) => selection.stateOf(entry),
      },
      placeholder: () => t('workspaceWelcome.find.placeholder'),
      limit: MAX_FIELD_HITS,
      alone: true,
    });

    const status = el('p', 'ws-welcome__status');
    status.setAttribute('role', 'status');
    const alert = el('p', 'setup-list-dialog__error');
    alert.setAttribute('role', 'alert');
    const actions = el('div', 'ws-welcome__actions');
    const primary = dialogButton('btn-primary ws-welcome__enter', '', () => run(describeEnter(selection).enters));
    const other = dialogButton('btn-secondary ws-welcome__start', '', () => run(false));
    const like = likeMenu();
    actions.append(primary, other, like.node);
    const hint = el('p', 'ws-welcome__hint');
    hint.id = 'workspace-welcome-hint';
    primary.setAttribute('aria-describedby', hint.id);
    column.append(head, rows, more, kit, own, finder.node, status, alert, actions, hint);
    host.append(column);
    parts = { kicker, title, lead, sign, rows, more, kit, own, finder, status, alert, primary, other, like, hint, nodes: new Map() };
    drawSign();
    draw();
  }

  function draw() {
    if (!parts || !shown) return;
    const { name, root, due } = shown;
    parts.kicker.textContent = `${t(due ? 'workspaceWelcome.kicker.new' : 'workspaceWelcome.kicker')} · ${tildePath(root, getHomeDir())}`;
    const any = !selection.isEmpty();
    parts.title.textContent = t(any ? 'workspaceWelcome.title' : 'workspaceWelcome.title.ready', { name });
    // Whose switches it took over (#1696): said, since nobody chose them here.
    parts.lead.textContent = [
      t(any ? 'workspaceWelcome.lead' : 'workspaceWelcome.none'),
      ...(shown.startedLike ? [t('workspaceWelcome.startedLike', { name: shown.startedLike })] : []),
    ].join(' ');
    parts.kit.textContent = t('workspaceWelcome.there', { names: namesOf(describeThere(shown.there)) });
    parts.rows.setAttribute('aria-label', t('workspaceWelcome.rows'));
    parts.status.replaceChildren(...(copied.length > 0
      ? [workspaceIcon('check', 14), el('span', '', t('workspaceWelcome.taken', { names: copied.map((say) => say()).join(' · ') }))]
      : []));
    parts.alert.textContent = error;
    parts.like.draw(shown.similar || []);
    drawOwn();
    drawRows();
  }

  function drawOwn() {
    const own = describeOwn(model);
    parts.own.textContent = own.join(' · ');
    parts.own.hidden = own.length === 0;
  }

  const wordsOf = (row) => describeSelected(row, { homeDir: getHomeDir() });

  function drawRows() {
    const focused = parts.rows.contains(document.activeElement) ? document.activeElement.dataset.id : null;
    parts.nodes = new Map(selection.rows().map((row) => {
      const drawn = setupRow({
        id: row.key,
        ...wordsOf(row),
        check: {
          checked: row.on,
          look: row.without ? (on) => (on ? ROW_LOOKS.OUT : ROW_LOOKS.BASE) : undefined,
          onChange: (on) => {
            selection.toggle(row.key, on);
            sync();
          },
        },
      });
      drawn.node.classList.toggle('setup-list-row--clamp', !row.suggestion);
      return [row.key, drawn];
    }));
    parts.rows.replaceChildren(...[...parts.nodes.values()].map(({ node }) => node));
    parts.rows.hidden = parts.nodes.size === 0;
    if (focused) (parts.nodes.get(focused)?.input || parts.title).focus({ preventScroll: true });
    sync();
  }

  /** The ticks as they are, and what follows from them. */
  function sync() {
    for (const row of selection.rows()) parts.nodes.get(row.key)?.setChecked(row.on);
    const hidden = selection.hidden();
    parts.more.hidden = hidden === 0;
    parts.more.textContent = tPlural('workspaceWelcome.more', hidden);
    const { label, other } = describeEnter(selection);
    parts.primary.textContent = label;
    // With nothing ticked both would do the same: one button is left.
    if (other === null && document.activeElement === parts.other) parts.primary.focus({ preventScroll: true });
    parts.other.hidden = other === null;
    parts.other.textContent = other || '';
    const asking = selection.asking();
    parts.hint.textContent = asking.length > 0
      ? t('workspaceWelcome.hint.asks', { names: namesOf(asking.map((row) => wordsOf(row).name)) })
      : t('workspaceWelcome.hint');
  }

  function showMore() {
    const before = new Set(parts.nodes.keys());
    selection.showMore();
    drawRows();
    const first = [...parts.nodes].find(([key]) => !before.has(key));
    first?.[1].input?.focus({ preventScroll: true });
  }

  /** A hit of the field became a row; the words the field says about it. */
  function collect(row) {
    draw();
    return t(row.without ? 'workspaceWelcome.said.without' : 'workspaceWelcome.said.take', { name: wordsOf(row).name });
  }

  /** An *Add …* found in the field: it is there at once, not only once the workspace is entered. */
  function addFromField(entry) {
    const of = shown;
    adds.open(entry, {
      root: of.root,
      model,
      onClose({ saved, error: refused }) {
        if (shown !== of || !parts) return;
        if (refused) parts.finder.report(entry.id, refused);
        else if (saved) {
          parts.finder.empty();
          onTaken();
          follow();
        }
        parts.finder.focus();
      },
    });
  }

  /** The hits lie over what stands below the field: the pane scrolls — and nothing around it (#1639) — until they are in sight. */
  function bringHitsIntoView() {
    const { node } = parts.finder;
    const panel = node.querySelector('.ws-find__panel');
    const view = host.getBoundingClientRect();
    const missing = panel.getBoundingClientRect().bottom + PANEL_MARGIN_PX - view.bottom;
    if (missing > 0) host.scrollTop += Math.min(missing, Math.max(0, node.getBoundingClientRect().top - view.top - PANEL_MARGIN_PX));
  }

  // ── The sign (#1679) ──────────────────────────────────────────────────

  function drawSign() {
    if (!parts?.sign || !shown) return;
    let button = parts.sign.querySelector('.ws-sign-button');
    if (!button) {
      button = el('button', 'ws-sign-button');
      button.type = 'button';
      button.setAttribute('aria-haspopup', 'dialog');
      button.setAttribute('aria-expanded', 'false');
      button.disabled = !signs.canChange();
      const mark = el('span', 'ws-sign-button__mark');
      mark.append(workspaceIcon('pencil', 11));
      button.append(el('span', 'ws-welcome__sign-slot'), mark);
      button.addEventListener('click', () => (picker ? closePicker() : openPicker()));
      parts.sign.append(button);
    }
    button.title = t('workspaceSign.change');
    button.setAttribute('aria-label', t('workspaceSign.change'));
    button.firstElementChild.replaceChildren(workspaceSign(signs.signOf(shown.root), { size: SIGN_PX, look: SIGN_LOOKS.HERE }));
    picker?.draw();
  }

  function openPicker() {
    picker = createSignPicker({ signs, root: shown.root, name: shown.name });
    picker.node.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      closePicker({ focusButton: true });
    });
    picker.node.addEventListener('focusout', (event) => {
      if (event.relatedTarget && !parts?.sign.contains(event.relatedTarget)) closePicker();
    });
    parts.sign.append(picker.node);
    parts.sign.querySelector('.ws-sign-button').setAttribute('aria-expanded', 'true');
    picker.focus();
  }

  function closePicker({ focusButton = false } = {}) {
    if (!picker) return;
    const { node } = picker;
    picker = null;
    node.remove();
    const button = parts?.sign.querySelector('.ws-sign-button');
    button?.setAttribute('aria-expanded', 'false');
    if (focusButton) button?.focus({ preventScroll: true });
  }

  signs?.subscribe(() => {
    drawSign();
    parts?.like.draw(shown?.similar || []);
  });

  // ── Set up like … ─────────────────────────────────────────────────────

  /** The button and, below it, the workspaces it can be set up like. */
  function likeMenu() {
    const node = el('div', 'ws-welcome__like');
    const button = dialogButton('ws-welcome__like-button', '', () => (panel.hidden ? expand() : fold()));
    button.setAttribute('aria-expanded', 'false');
    button.setAttribute('aria-controls', 'workspace-welcome-like');
    const panel = el('div', 'ws-welcome__like-panel');
    panel.id = 'workspace-welcome-like';
    panel.hidden = true;
    const choices = el('ul', 'ws-welcome__like-list');
    const note = el('p', 'ws-welcome__like-note');
    panel.append(choices, note);
    node.append(button, panel);
    const buttons = () => [...choices.querySelectorAll('button')];

    function expand() {
      panel.hidden = false;
      button.setAttribute('aria-expanded', 'true');
      buttons()[0]?.focus({ preventScroll: true });
    }

    function fold({ focusButton = false } = {}) {
      panel.hidden = true;
      button.setAttribute('aria-expanded', 'false');
      if (focusButton) button.focus({ preventScroll: true });
    }

    node.addEventListener('keydown', (event) => {
      if (panel.hidden) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        fold({ focusButton: true });
        return;
      }
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      event.preventDefault();
      const all = buttons();
      const at = all.indexOf(document.activeElement);
      all[(at + (event.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length]?.focus();
    });
    node.addEventListener('focusout', (event) => {
      if (event.relatedTarget && !node.contains(event.relatedTarget)) fold();
    });

    return {
      node,
      fold,
      draw(similar) {
        node.hidden = similar.length === 0;
        button.textContent = t('workspaceLike.label');
        note.textContent = t('workspaceLike.explain');
        const focused = choices.contains(document.activeElement) ? document.activeElement.dataset.root : null;
        choices.replaceChildren(...similar.map((entry) => {
          const choice = dialogButton('ws-welcome__like-option', '', () => {
            fold({ focusButton: true });
            setUpLike(entry.root).catch((err) => console.warn('[welcome] could not be set up like another:', err?.message ?? err));
          });
          choice.dataset.root = entry.root;
          if (signs) choice.append(workspaceSign(signs.signOf(entry.root), { size: LIKE_SIGN_PX, look: SIGN_LOOKS.SOFT }));
          const words = el('span', 'ws-welcome__like-words');
          words.append(el('span', 'ws-welcome__like-name', entry.name));
          // A name used twice is told apart by its path.
          if (similar.some((candidate) => candidate !== entry && candidate.name === entry.name)) {
            words.append(' ', el('span', 'ws-welcome__like-path', tildePath(entry.root, getHomeDir())));
          }
          choice.append(words);
          choice.title = tildePath(entry.root, getHomeDir());
          const item = el('li');
          item.append(choice);
          return item;
        }));
        if (focused) buttons().find((candidate) => candidate.dataset.root === focused)?.focus({ preventScroll: true });
      },
    };
  }

  async function setUpLike(from) {
    const of = shown;
    if (busy || !of) return;
    busy = true;
    let answer = null;
    try {
      answer = await openSetUpLike({ api, root: of.root, from, homeDir: getHomeDir() });
    } finally {
      busy = false;
    }
    if (!answer) return;
    if (answer.ok) onTaken();
    const [fresh] = await Promise.all([review({ root: of.root }), answer.ok ? readModel(of.root) : null]);
    if (shown !== of) return;
    if (!answer.ok) error = tMessage(answer.error) || t('setupList.dialog.failed');
    else {
      if (answer.taken > 0) copied = [...copied, () => tPlural('workspaceLike.taken', answer.taken, { like: answer.like })];
      error = answer.failed?.length > 0 ? tPlural('workspaceLike.partly', answer.failed.length) : '';
    }
    if (fresh) takeReview(fresh);
    else draw();
  }

  // ── Entering ──────────────────────────────────────────────────────────

  function run(enters) {
    enter(enters).catch((err) => {
      busy = false;
      host.removeAttribute('aria-busy');
      console.warn('[welcome] could not be entered:', err?.message ?? err);
    });
  }

  /** What takes a suggestion back, worked out before it is taken over. */
  function undoOf({ suggestion, entry }, root) {
    if (suggestion.kind === 'folder') return () => api.removeReadFolder(suggestion.name, { scope: 'workspace', root });
    if (suggestion.kind === 'mode') {
      const before = mode || TOOL_PERMISSION_MODES.SMART;
      return () => api.setToolPermissionMode(before);
    }
    const kind = suggestion.kind === 'skill' ? WORKSPACE_SCOPE_KINDS.SKILLS : WORKSPACE_SCOPE_KINDS.MCP_SERVERS;
    if (kind === WORKSPACE_SCOPE_KINDS.MCP_SERVERS && entry?.row?.menu) {
      const item = itemThatUndoes(entry.row, { choice: WORKSPACE_SCOPE_CHOICES.HERE, names: [suggestion.target || suggestion.name] });
      return () => applyMenuItem(api, root, entry.row, item);
    }
    const choice = entry?.row?.scope === 'offHere' ? WORKSPACE_SCOPE_CHOICES.OFF_HERE : WORKSPACE_SCOPE_CHOICES.INHERIT;
    return () => applyMenuItem(api, root, { menu: { kind } }, { choice, names: [suggestion.target || suggestion.name] });
  }

  /** One call to main: `ok`, `declined` when the user said no to the system, or `failed`. */
  async function ask(call) {
    let answer = null;
    try {
      answer = await call();
    } catch (err) {
      console.warn('[welcome] a change could not be made:', err?.message ?? err);
    }
    const declined = isCancelledResult(answer) || (Array.isArray(answer?.notConfirmed) && answer.notConfirmed.length > 0);
    return { answer, outcome: declined ? 'declined' : answer?.ok ? 'ok' : 'failed' };
  }

  /**
   * Makes the ticks true. A no of the user to one question of the system
   * leaves that one thing out and the rest comes along.
   *
   * @returns {Promise<{ declined: string[], failed: string[], error: string }>}
   */
  async function makeTrue(root) {
    const declined = [];
    const failed = [];
    let problem = '';
    const { undo, suggestions, picks } = selection.plan();
    const nameOf = (row) => wordsOf(row).name;
    const note = (rows, { answer, outcome }) => {
      if (outcome === 'declined') {
        declined.push(...rows.map(nameOf));
        // Not asked for again by itself.
        for (const row of rows) selection.toggle(row.key, false);
      } else {
        failed.push(...rows.map(nameOf));
        problem = tMessage(answer?.error) || problem;
      }
    };
    for (const row of undo) {
      const result = await ask(row.done.back);
      if (result.outcome === 'ok') row.done = null;
      else note([row], { ...result, outcome: 'failed' });
    }
    // What the system asks about comes first and by itself: a no to it does not hold up the others.
    const outside = suggestions.filter((row) => row.suggestion.kind === 'folder');
    for (const group of [outside, suggestions.filter((row) => !outside.includes(row))]) {
      if (group.length === 0) continue;
      const backs = new Map(group.map((row) => [row.key, undoOf(row, root)]));
      const result = await ask(() => api.acceptWorkspaceSuggestions({ root, ids: group.map((row) => row.key) }));
      if (result.outcome !== 'ok') {
        note(group, result);
        continue;
      }
      for (const row of group) {
        if ((result.answer.taken || []).includes(row.key)) row.done = { back: backs.get(row.key) };
        else failed.push(nameOf(row));
      }
    }
    for (const row of picks) {
      if (!row.entry) continue;
      const { entry } = row;
      const { item, back: undoItem } = selection.itemsOf(row);
      const result = await ask(() => applyMenuItem(api, root, entry.row, item));
      if (result.outcome === 'ok') row.done = { back: () => (undoItem ? applyMenuItem(api, root, entry.row, undoItem) : null) };
      else note([row], result);
    }
    return { declined, failed, error: problem };
  }

  async function enter(enters) {
    const of = shown;
    if (busy || !of) return;
    let result = { declined: [], failed: [], error: '' };
    if (enters && selection.changes()) {
      busy = true;
      host.setAttribute('aria-busy', 'true');
      parts.primary.setAttribute('aria-disabled', 'true');
      result = await makeTrue(of.root);
      busy = false;
      host.removeAttribute('aria-busy');
      parts?.primary.removeAttribute('aria-disabled');
      onTaken();
      if (shown !== of) return;
    }
    if (result.failed.length > 0) {
      const partly = t('workspaceWelcome.partly', { names: namesOf(result.failed) });
      const left = result.declined.length > 0 ? ` ${t('workspaceWelcome.back.declined', { names: namesOf(result.declined) })}` : '';
      error = `${result.error ? `${result.error} ` : ''}${partly}${left}`;
      await refresh();
      if (shown !== of) return;
      draw();
      parts.primary.focus({ preventScroll: true });
      return;
    }
    const nothing = selection.isEmpty();
    keep(of);
    close();
    leave();
    if (nothing) {
      kept = null;
      return;
    }
    const { declined } = result;
    back.show(() => (declined.length > 0 ? t('workspaceWelcome.back.declined', { names: namesOf(declined) }) : t('workspaceWelcome.back')));
  }

  function keep(of) {
    kept = { root: of.root, due: of.due, selection, copied };
  }

  /** The pane shows something else, or another folder. */
  function close() {
    shown = null;
    picker = null;
    parts?.finder.unmount();
    parts = null;
    host.removeAttribute('aria-busy');
    host.replaceChildren();
  }

  /** A file from the tree went past the welcome: what was ticked is not lost. */
  function passedBy() {
    const of = shown;
    if (!of || busy || !host.classList.contains('hidden')) return;
    if (of.root === getRoot() && !selection.isEmpty()) {
      keep(of);
      back.show(() => t(selection.changes() ? 'workspaceWelcome.back.open' : 'workspaceWelcome.back'));
    }
    close();
  }
  if (typeof MutationObserver === 'function') {
    new MutationObserver(passedBy).observe(host, { attributes: true, attributeFilter: ['class'] });
  }

  /** Nothing leads back any more. */
  function forget() {
    kept = null;
    back.hide();
  }

  function follow() {
    refresh().catch((err) => console.warn('[welcome] could not follow a change:', err?.message ?? err));
  }
  api?.onToolPermissionsChanged?.(follow);
  api?.onSkillsChanged?.(follow);

  document.addEventListener('click', (event) => {
    if (!parts) return;
    if (picker && !parts.sign.contains(event.target)) closePicker();
    if (!parts.like.node.contains(event.target)) parts.like.fold();
  });

  onLocaleChange(() => {
    back.applyLabels();
    if (!parts) return;
    closePicker();
    parts.finder.applyLabels();
    drawSign();
    draw();
    follow();
  });

  return {
    showIfDue,
    open,
    close,
    refresh,
    /** ⌘J: into the field, where the welcome is on screen. */
    find() {
      if (!parts || host.getClientRects().length === 0) return false;
      parts.finder.focus({ select: true });
      return true;
    },
    /** The first message is on its way: the workspace is in use. */
    chatStarted: forget,
    /** Another folder is open, or none. */
    folderChanged(root) {
      if (kept && kept.root !== root) forget();
    },
  };
}
