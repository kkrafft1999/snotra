// The field *What do you need here?* (#1682): it finds everything a workspace
// can have by the words people use, and Return switches the first hit on,
// here only. The mockup is *Dazuholen …* in
// `docs/ui-design/workspace-experience/setup.html`.
//
// It stands on the workspace page and, by ⌘J / Ctrl+J, alone in a small
// dialog; both are the same field on the same page (`WorkspacePage.js`). It
// knows neither main nor the page: whoever builds it in hands it the model
// and does what it is asked for — so a new workspace (#1683) can use it too.
//
//  - **Return never switches off.** It switches on what is off, and says so
//    where something is on already. Off and *Undo* are buttons.
//  - **Nothing runs away.** The hits stay in their places while things are
//    switched; only another word looks again.
//  - **The keyboard stays in the field.** Up and Down choose, Return acts. The
//    buttons of the hits are stops of the Tab key. A screen reader hears the
//    chosen hit and what became of it through one status line; the list
//    itself is redrawn as a whole and is no live region.
//  - **What a skill or a server says of itself is text** and goes in through
//    `textContent`.

import { t, tMessage, tPlural } from '../i18n.js';
import {
  ENTRY_ACTIONS, ENTRY_TYPES, MAX_HITS, buildSearchIndex, entryState, markWords, searchWorkspace,
} from '../utils/workspace-search.js';
import { itemThatUndoes } from '../utils/workspace-changes.js';
import { isCancelledResult } from '../state/tool-permissions.js';
import { furnishingSymbol } from './WorkspaceSign.js';
import { kindMarkNodes } from './WorkspaceKinds.js';

/** The symbol in front of a hit, in px; the one of the sentence that nothing was found. */
const HIT_SYMBOL_PX = 34;
const NONE_SYMBOL_PX = 52;
/** Typing goes on for a moment; what was found is said once it stops. */
const ANNOUNCE_MS = 350;

const GLASS = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true" focusable="false"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.6-3.6"/></svg>';
const CROSS = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6 6 18"/></svg>';
const RETURN_KEY = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><polyline points="9 10 4 15 9 20"/><path d="M20 4v7a4 4 0 0 1-4 4H4"/></svg>';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** ⌘J, or Ctrl+J in the words of the language. */
export function fetchShortcut() {
  return navigator.userAgent.includes('Mac') ? '⌘J' : t('workspaceSearch.shortcut');
}

let built = 0;

/**
 * @param {object} deps
 * @param {() => object|null} deps.getModel  `describeWorkspacePage()` of the workspace, or null until it was read
 * @param {(row: object, item: object) => Promise<object|null>} deps.change
 *   carries out an item of a row's menu and reads again; main's answer
 * @param {(entry: object) => void} deps.onAdd  opens what adds one; `added()` says what came of it
 * @param {(link: object) => void} deps.onLink  to a setting
 * @param {(target: { kind: string, id: string|null }) => void} deps.onShow  to a row on the page, or to a kind
 * @param {() => void} deps.onSeeAll  the complete view
 * @param {(name: string, size?: number) => HTMLElement} deps.icon  the page's signs
 * @param {(kind: string, text: string) => HTMLElement} deps.badge  a state as the page shows it
 * @param {() => Node|null} [deps.start]  what stands under the empty field; nothing without it
 * @param {(query: string) => void} [deps.onQuery]  the field was filled or emptied
 * @param {object|null} [deps.collect]  a new workspace (#1683): what is chosen is collected and
 *   only changed once the workspace is entered
 * @param {(entry: object) => string} deps.collect.take  puts an entry on the list; the words for it
 * @param {(entry: object) => string} deps.collect.leaveOut  puts it on the list as left out
 * @param {(entry: object) => 'take'|'without'|null} deps.collect.stateOf  how it stands on the list
 * @param {() => string} [deps.placeholder]  what the empty field says
 * @param {number} [deps.limit]  hits that are shown
 */
export function createWorkspaceFinder({
  getModel, change, onAdd, onLink, onShow, onSeeAll, icon, badge, start = () => null, onQuery = () => {},
  collect = null, placeholder = () => t('workspaceSearch.placeholder'), limit = MAX_HITS,
}) {
  const id = `ws-find-${++built}`;
  /** Where nothing was typed: what was changed since the field was opened, the latest first. */
  const changes = new Map();
  /** A short word under a hit: what came of it. */
  const words = new Map();
  let index = [];
  let indexOf = null;
  /** The hits as they were found; they keep their places until something else is typed. */
  let hits = [];
  let more = 0;
  /** What the hits were looked for in; null: not looked yet, for want of a model. */
  let found = null;
  let selected = 0;
  let busy = null;
  let failed = false;
  let announceTimer = null;

  const node = el('div', 'ws-find');
  node.setAttribute('role', 'search');
  const bar = el('div', 'ws-find__bar');
  const lead = el('span', 'ws-find__lead');
  lead.innerHTML = GLASS;
  const input = el('input', 'ws-find__input');
  input.type = 'text';
  input.id = `${id}-input`;
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.setAttribute('autocapitalize', 'off');
  input.setAttribute('enterkeyhint', 'go');
  input.setAttribute('aria-describedby', `${id}-hint`);
  input.setAttribute('aria-controls', `${id}-panel`);
  input.setAttribute('aria-keyshortcuts', 'Meta+J Control+J');
  const key = el('kbd', 'ws-find__key');
  key.setAttribute('aria-hidden', 'true');
  const clear = el('button', 'ws-find__clear');
  clear.type = 'button';
  clear.innerHTML = CROSS;
  const all = el('button', 'btn-secondary ws-find__all');
  all.type = 'button';
  const hint = el('p', '');
  hint.id = `${id}-hint`;
  hint.hidden = true;
  const panel = el('div', 'ws-find__panel');
  panel.id = `${id}-panel`;
  const status = el('p', 'sr-only');
  status.setAttribute('role', 'status');
  bar.append(lead, input, key, clear, all);
  node.append(bar, hint, panel, status);

  const query = () => input.value.trim();

  function say(text) {
    clearTimeout(announceTimer);
    status.textContent = text;
  }

  // ── What is shown ───────────────────────────────────────────────────────

  function readIndex() {
    const model = getModel();
    if (model === indexOf) return;
    indexOf = model;
    index = model ? buildSearchIndex(model) : [];
  }

  const entryOf = (entryId) => index.find((entry) => entry.id === entryId) || null;

  /** Looks for what is typed; the best hit is the one Return takes. */
  function look() {
    readIndex();
    words.clear();
    selected = 0;
    if (!indexOf) {
      hits = [];
      more = 0;
      found = null;
      return;
    }
    const answer = searchWorkspace(index, query(), { limit });
    found = indexOf;
    more = answer.more;
    hits = answer.hits.map(({ entry, marks, because }) => ({ id: entry.id, marks, because, typed: entry.typed || null }));
  }

  /** The hits on screen, each with its entry as it is now. */
  function shown() {
    const list = query() ? hits : [...changes.keys()].reverse().map((entryId) => ({ id: entryId, marks: new Set(), because: null, typed: null }));
    return list.map((hit) => ({ ...hit, entry: entryOf(hit.id) })).filter((hit) => hit.entry);
  }

  const chosen = () => (query() ? shown()[selected] || null : null);

  function marked(tag, className, text, marks) {
    const holder = el(tag, className);
    for (const part of markWords(text, marks)) holder.append(part.marked ? el('mark', '', part.text) : part.text);
    return holder;
  }

  /** The second line: where it belongs, what it is called or does, and why it was found. */
  function detailOf({ entry, marks, because, typed }) {
    const line = el('span', 'ws-hit__detail');
    const place = entry.of || (entry.type === ENTRY_TYPES.KIND ? '' : entry.kindName);
    if (place) line.append(el('span', 'ws-hit__kind', place));
    if (typed) line.append(place ? ' · ' : '', el('span', '', entry.name));
    // *Commands · matches "Commands"* would say one thing twice.
    if (because && because.toLocaleLowerCase() !== place.toLocaleLowerCase()) line.append(place ? ' · ' : '', el('span', '', t('workspaceSearch.because', { word: because })));
    if (entry.description) line.append(line.childNodes.length ? ' · ' : '', marked('span', '', entry.description, marks));
    return line;
  }

  /** How an entry stands on the list of a new workspace, or null. */
  const listed = (entry) => collect?.stateOf(entry) || null;

  /** The state beside a hit: how it stands on the list, or how it is here. */
  function stateOf(entry) {
    const on = listed(entry);
    if (on) return { kind: on === 'take' ? 'on' : 'off', text: t(on === 'take' ? 'workspaceSearch.state.take' : 'workspaceSearch.state.without') };
    return entryState(entry);
  }

  /** What the main button of a hit says; none for what is on. */
  function verbOf(entry) {
    if (listed(entry)) return '';
    if (entry.action === ENTRY_ACTIONS.SWITCH && collect) return t('workspaceSearch.take');
    if (entry.action === ENTRY_ACTIONS.SWITCH) return t(entry.type === ENTRY_TYPES.CHOICE ? 'workspaceSearch.choose' : 'workspaceSearch.on');
    if (entry.action === ENTRY_ACTIONS.LINK) return t(entry.row?.unset ? 'workspaceSearch.setUp' : 'workspaceSearch.open');
    if (entry.action === ENTRY_ACTIONS.ADD) return t('workspaceSearch.add');
    if (entry.action === ENTRY_ACTIONS.SHOW) return t('workspaceSearch.show');
    return '';
  }

  function action(entry, label, className, run, { withKey = false } = {}) {
    const button = el('button', className);
    button.type = 'button';
    button.dataset.focusKey = `hit:${entry.id}`;
    button.append(el('span', '', label));
    if (withKey) {
      const sign = el('span', 'ws-hit__return');
      sign.innerHTML = RETURN_KEY;
      button.append(sign);
    }
    button.setAttribute('aria-label', t('workspaceSearch.action.label', { action: label, name: entry.name }));
    if (busy) button.setAttribute('aria-disabled', 'true');
    button.addEventListener('click', () => {
      if (busy) return;
      Promise.resolve(run()).catch((err) => console.warn('[workspace search] it could not be done:', err?.message ?? err));
    });
    return button;
  }

  function actionsOf(hit, isChosen) {
    const { entry } = hit;
    const side = el('span', 'ws-hit__actions');
    const state = stateOf(entry);
    if (state) side.append(badge(state.kind, state.text));
    if (listed(entry)) return side;
    const verb = verbOf(entry);
    if (verb) {
      side.append(action(entry, verb, isChosen ? 'btn-primary' : 'btn-secondary', () => run(hit), { withKey: isChosen }));
      return side;
    }
    const done = changes.get(entry.id);
    if (done) side.append(action(entry, t('workspaceSearch.undo'), 'btn-secondary', () => undo(entry, done)));
    else if (entry.off) side.append(action(entry, t('workspaceSearch.off'), 'ws-hit__quiet', () => switchOff(entry)));
    else if (entry.row) side.append(action(entry, t('workspaceSearch.show'), 'ws-hit__quiet', () => onShow({ kind: entry.kind, id: entry.row.id })));
    return side;
  }

  /** What follows from switching the chosen hit on, before it is. */
  function noteOf(entry) {
    if (entry.action !== ENTRY_ACTIONS.SWITCH || listed(entry)) return '';
    if (entry.asks) return t('workspaceSearch.asks');
    // What the user chose about reading comes back with the server (#1685).
    if (entry.type === ENTRY_TYPES.ROW && entry.row.keptReadOnly) return t('workspacePage.menu.backReadOnly');
    return entry.symbol === 'skill' ? t('workspaceSearch.skill') : '';
  }

  function hitNode(hit, isChosen) {
    const { entry } = hit;
    const item = el('li', 'ws-hit');
    item.dataset.hit = entry.id;
    if (isChosen) item.setAttribute('aria-current', 'true');
    const off = entry.action === ENTRY_ACTIONS.SWITCH || entry.row?.state.kind === 'off';
    const picture = el('span', 'ws-hit__symbol ws-thing');
    picture.dataset.look = off ? 'off' : entry.row?.differs && entry.type === ENTRY_TYPES.ROW ? 'own' : 'base';
    picture.append((entry.symbol && furnishingSymbol(entry.symbol, { size: HIT_SYMBOL_PX })) || icon(entry.icon || 'dot', 18));
    const text = el('span', 'ws-hit__text');
    const name = marked(entry.code ? 'code' : 'span', 'ws-hit__name', hit.typed || entry.name, hit.marks);
    name.title = entry.name;
    if (entry.lang) name.lang = entry.lang;
    const detail = detailOf(hit);
    detail.title = entry.description || '';
    text.append(name, detail);
    item.append(picture, text, actionsOf(hit, isChosen));
    const said = words.get(entry.id) || (isChosen ? noteOf(entry) : '');
    if (said || entry.marks.length) {
      const foot = el('span', 'ws-hit__foot');
      foot.append(...kindMarkNodes(entry.marks));
      if (said) foot.append(el('span', words.has(entry.id) ? 'ws-hit__said' : 'ws-hit__note', said));
      item.append(foot);
    }
    // The choice follows the pointer only where it is moved, not where the list moves under it.
    item.addEventListener('pointermove', () => {
      const at = shown().findIndex((candidate) => candidate.id === hit.id);
      if (query() && !busy && at >= 0 && at !== selected) choose(at, { speak: false });
    });
    return item;
  }

  function noneNode() {
    const box = el('div', 'ws-find__none');
    const picture = el('span', 'ws-thing');
    picture.dataset.look = 'base';
    const drawing = furnishingSymbol('files', { size: NONE_SYMBOL_PX });
    if (drawing) picture.append(drawing);
    const text = el('div', '');
    const see = el('button', 'btn-secondary', t('workspaceSearch.seeAll'));
    see.type = 'button';
    see.dataset.focusKey = 'none:all';
    see.addEventListener('click', seeAll);
    text.append(el('p', 'ws-find__none-title', t('workspaceSearch.none', { query: query() })), el('p', 'ws-find__none-text', t('workspaceSearch.none.text')), see);
    box.append(picture, text);
    return box;
  }

  function listNode(list, label) {
    const items = el('ul', 'ws-hits');
    items.setAttribute('aria-label', label);
    items.append(...list.map((hit, at) => hitNode(hit, Boolean(query()) && at === selected)));
    return items;
  }

  function draw() {
    const focusKey = panel.contains(document.activeElement) ? document.activeElement.dataset.focusKey || '' : null;
    const typed = query() !== '';
    node.classList.toggle('ws-find--typed', typed);
    clear.hidden = !typed;
    key.hidden = typed;
    const list = shown();
    selected = Math.min(selected, Math.max(0, list.length - 1));
    const content = [];
    if (!getModel()) {
      if (failed) content.push(el('p', 'ws-find__wait ws-find__wait--failed', t('workspaceSearch.failed')));
      else if (typed) content.push(el('p', 'ws-find__wait', t('workspaceSearch.loading')));
    } else if (typed) {
      content.push(list.length ? listNode(list, t('workspaceSearch.hits')) : noneNode());
      if (list.length && more > 0) content.push(el('p', 'ws-find__more', tPlural('workspaceSearch.more', more)));
    } else {
      const first = start();
      if (first && list.length) content.push(el('h3', 'ws-find__label', t('workspaceSearch.changed')), listNode(list, t('workspaceSearch.changed')));
      if (first) content.push(first);
    }
    panel.replaceChildren(...content);
    panel.hidden = content.length === 0;
    if (focusKey !== null) {
      const again = focusKey && panel.querySelector(`[data-focus-key="${CSS.escape(focusKey)}"]`);
      (again || input).focus({ preventScroll: true });
    }
  }

  /** Scrolls the panel, and nothing around it (#1639), until the chosen hit is in sight. */
  function reveal() {
    const item = panel.querySelector('.ws-hit[aria-current]');
    if (!item) return;
    const view = panel.getBoundingClientRect();
    const box = item.getBoundingClientRect();
    if (box.top < view.top) panel.scrollTop += box.top - view.top;
    else if (box.bottom > view.bottom) panel.scrollTop += box.bottom - view.bottom;
  }

  /** A hit as it is read out: what it is, whether it is on, what Return does. */
  function spoken(hit) {
    const { entry } = hit;
    const state = stateOf(entry);
    const next = entry.action === ENTRY_ACTIONS.SWITCH && entry.type === ENTRY_TYPES.ROW && !collect
      ? `${t('workspaceSearch.announce.on')}${entry.asks ? ` ${t('workspaceSearch.asks')}` : ''}`
      : verbOf(entry) && t('workspaceSearch.announce.enter', { action: verbOf(entry).replace(/\s*…$/, '') });
    return t('workspaceSearch.announce.entry', {
      name: entry.name, kind: entry.of || entry.kindName, state: [state && `${state.text}.`, next].filter(Boolean).join(' '),
    });
  }

  function announceHits() {
    clearTimeout(announceTimer);
    announceTimer = setTimeout(() => {
      if (!query() || !getModel()) return;
      const list = shown();
      say(list.length ? tPlural('workspaceSearch.announce', list.length + more, { first: spoken(list[0]) }) : t('workspaceSearch.none', { query: query() }));
    }, ANNOUNCE_MS);
  }

  function choose(at, { speak = true } = {}) {
    selected = at;
    draw();
    if (!speak) return;
    reveal();
    const hit = chosen();
    if (hit) say(spoken(hit));
  }

  // ── What is done ────────────────────────────────────────────────────────

  /** Puts a short word under a hit and says it. */
  function report(entryId, text) {
    if (text) words.set(entryId, text);
    else words.delete(entryId);
    draw();
    if (text) say(text);
  }

  /**
   * Has one change made. True once it is; a refusal or a cancelled question
   * of the system says so under the hit and leaves everything as it was.
   */
  async function make(entry, item) {
    if (busy) return false;
    busy = entry.id;
    draw();
    let answer = null;
    try {
      answer = await change(entry.row, item);
    } catch (err) {
      console.warn('[workspace search] the change could not be made:', err?.message ?? err);
    }
    busy = null;
    const declined = Array.isArray(answer?.notConfirmed) && answer.notConfirmed.length > 0;
    if (isCancelledResult(answer) || declined) {
      report(entry.id, t('workspaceSearch.cancelled'));
      return false;
    }
    if (!answer?.ok) {
      report(entry.id, (answer && tMessage(answer.error)) || t('workspacePage.menu.failed'));
      return false;
    }
    return true;
  }

  /** Puts an entry on the list of a new workspace: the field is free for the next word. */
  function put(entry, how) {
    const text = how(entry);
    empty();
    input.focus({ preventScroll: true });
    say(text);
  }

  async function switchOn(entry) {
    if (collect) {
      put(entry, collect.take);
      return;
    }
    const { item, name } = entry;
    const back = itemThatUndoes(entry.row, item);
    if (!(await make(entry, item))) return;
    changes.delete(entry.id);
    if (back) changes.set(entry.id, { item: back });
    report(entry.id, t(entry.type === ENTRY_TYPES.CHOICE ? 'workspaceSearch.said.chosen' : 'workspaceSearch.said.on', { name }));
  }

  /** Off is one step from on again: the hit offers it like any other that is off. */
  async function switchOff(entry) {
    if (collect) {
      put(entry, collect.leaveOut);
      return;
    }
    if (!(await make(entry, entry.off))) return;
    changes.delete(entry.id);
    report(entry.id, t('workspaceSearch.said.off', { name: entry.name }));
  }

  async function undo(entry, { item }) {
    if (!(await make(entry, item))) return;
    changes.delete(entry.id);
    words.delete(entry.id);
    draw();
    say(t('workspaceSearch.said.undone', { name: entry.name }));
    if (!panel.contains(document.activeElement)) input.focus({ preventScroll: true });
  }

  function run(hit) {
    const { entry } = hit;
    if (listed(entry)) return report(entry.id, t('workspaceSearch.listed'));
    switch (entry.action) {
      case ENTRY_ACTIONS.SWITCH: return switchOn(entry);
      case ENTRY_ACTIONS.LINK: return onLink(entry.link || entry.row.link);
      case ENTRY_ACTIONS.SHOW: return onShow({ kind: entry.kind, id: entry.row?.id ?? null });
      case ENTRY_ACTIONS.ADD: return onAdd({ ...entry, typed: hit.typed });
      default: return report(entry.id, t('workspaceSearch.already'));
    }
  }

  function seeAll() {
    empty();
    onSeeAll();
  }

  /** Empties the field; what was found goes with it. */
  function empty() {
    if (!input.value) return;
    input.value = '';
    onInput();
  }

  function onInput() {
    look();
    panel.scrollTop = 0;
    draw();
    onQuery(query());
    if (query()) announceHits();
    else say('');
  }

  input.addEventListener('input', onInput);
  clear.addEventListener('click', () => {
    empty();
    input.focus({ preventScroll: true });
  });
  all.addEventListener('click', seeAll);

  node.addEventListener('keydown', (event) => {
    // A word that is still being composed keeps its Return and its Escape.
    if (event.isComposing) return;
    if (event.key === 'Escape' && input.value) {
      event.preventDefault();
      event.stopPropagation();
      empty();
      input.focus({ preventScroll: true });
      return;
    }
    if (event.target !== input || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const list = query() ? shown() : [];
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (list.length === 0) return;
      event.preventDefault();
      if (busy) return;
      const step = event.key === 'ArrowDown' ? 1 : -1;
      choose((selected + step + list.length) % list.length);
      return;
    }
    if (event.key !== 'Enter') return;
    event.preventDefault();
    // Held down, the key repeats: once is meant.
    const hit = chosen();
    if (event.repeat || busy || !hit) return;
    Promise.resolve(run(hit)).catch((err) => console.warn('[workspace search] it could not be done:', err?.message ?? err));
  });

  function applyLabels() {
    node.setAttribute('aria-label', t('workspaceSearch.title'));
    input.setAttribute('aria-label', t('workspaceSearch.title'));
    input.placeholder = placeholder();
    hint.textContent = t(collect ? 'workspaceSearch.hint.take' : 'workspaceSearch.hint');
    key.textContent = fetchShortcut();
    clear.setAttribute('aria-label', t('workspaceSearch.clear'));
    clear.title = `${t('workspaceSearch.clear')} (Esc)`;
    all.textContent = t('workspaceSearch.seeAll');
    // The index holds names in the language before.
    indexOf = null;
    look();
    draw();
  }
  applyLabels();

  return {
    node,
    query,
    /** The keyboard into the field, with what is typed there marked to be typed over. */
    focus({ select = false } = {}) {
      input.focus({ preventScroll: true });
      if (select) input.select();
    },
    /** The model changed: the hits stay where they are and say what they are now. */
    refresh({ failure = false } = {}) {
      failed = failure;
      readIndex();
      if (found === null && query()) {
        look();
        announceHits();
      }
      draw();
    },
    /** Rows that came in through *Add …*: on top, each with the way to take it back. */
    added(ids) {
      readIndex();
      const fresh = ids.map(entryOf).filter(Boolean);
      for (const entry of fresh) {
        const item = entry.row.menu?.items.find((candidate) => candidate.choice === 'remove');
        if (item) changes.set(entry.id, { item });
        words.set(entry.id, t('workspaceSearch.said.added', { name: entry.name }));
      }
      if (fresh.length === 0) return;
      const now = new Set(ids);
      hits = [...fresh.map((entry) => ({ id: entry.id, marks: new Set(), because: null, typed: null })), ...hits.filter((hit) => !now.has(hit.id))];
      selected = 0;
      draw();
      say(t('workspaceSearch.said.added', { name: fresh.map((entry) => entry.name).join(', ') }));
    },
    /** Reads a sentence out: the one place of this dialog that does (#1686). */
    say,
    /** A word about a hit from outside: an *Add …* that was refused. */
    report,
    empty,
    /** Another workspace: nothing of what was typed or changed is about it. */
    reset() {
      input.value = '';
      changes.clear();
      words.clear();
      hits = [];
      found = null;
      say('');
      draw();
    },
    applyLabels,
    /** What stands in front of the field instead of the magnifying glass. */
    setLead(content) {
      if (content) lead.replaceChildren(content);
      else lead.innerHTML = GLASS;
    },
    /** *See everything* is only needed where the complete view is not below. */
    setAlone(alone) {
      node.classList.toggle('ws-find--alone', alone);
      all.hidden = !alone;
    },
    unmount() {
      clearTimeout(announceTimer);
    },
  };
}
