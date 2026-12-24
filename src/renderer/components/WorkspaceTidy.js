// Tidying up a workspace (#1686): what is different here in at most eight
// lines, and one finished offer to put away what the last chats had no use
// for. The mockup is *Aufräumen* in `docs/ui-design/workspace-experience/`.
//
// It stands in both places a workspace is changed in: under the field while
// that is alone (Cmd/Ctrl+J), and on top of the complete view.
//
// - Nothing is put away without a click, and nothing asks for one: too few
//   chats, or everything used, and there is no offer at all.
// - What was put away stays named below the click with *Undo* until the page
//   closes. The keyboard goes there, and what happened is said once.
// - No date anywhere: how many chats it is about is all that is known.

import { t, tMessage, tPlural } from '../i18n.js';
import { bringBack, putAway } from '../utils/workspace-changes.js';
import { describeDifferences, describeUnused, namesOf } from '../utils/workspace-tidy-view.js';
import { symbolAs } from './WorkspaceKinds.js';

const LINE_SYMBOL_PX = 26;
const CHIP_SYMBOL_PX = 20;

let built = 0;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/**
 * @param {object} deps
 * @param {object} deps.api
 * @param {() => string|null} deps.getRoot
 * @param {() => { kinds: object[] }|null} deps.getModel  the page's model, or null while there is none
 * @param {() => object|null} deps.getUnused  main's answer to what was not used
 * @param {() => Promise<void>} deps.reload  reads the workspace again and draws
 * @param {() => void} deps.redraw
 * @param {(key: string) => void} deps.focus  the keyboard to a `data-focus-key`
 * @param {(target: { kind: string, id: string|null }) => void} deps.onShow
 * @param {(text: string) => void} deps.say  reads a sentence out
 * @param {(name: string, size?: number) => HTMLElement} deps.icon
 */
export function createWorkspaceTidy({ api, getRoot, getModel, getUnused, reload, redraw, focus, onShow, say, icon }) {
  const id = `ws-tidy-${++built}`;
  /** The overview is unfolded. */
  let open = false;
  /** The things the user took out of the offer. */
  const spared = new Set();
  /** The offer as it stood at the click: it does not melt away while main works. */
  let working = null;
  /** What came of the last click: `{ text, things, keys, trouble }`. */
  let outcome = null;
  /** Why nothing could be put away, under an offer that still stands. */
  let refused = '';

  const offerNow = () => working || describeUnused(getModel()?.kinds || [], getUnused());

  function button(className, label, key, run) {
    const node = el('button', className, label);
    node.type = 'button';
    node.dataset.focusKey = `tidy:${key}`;
    node.addEventListener('click', () => {
      if (node.getAttribute('aria-disabled') === 'true') return;
      Promise.resolve(run()).catch((err) => console.warn('[workspace page] tidying up failed:', err?.message ?? err));
    });
    return node;
  }

  // ── What is different here ──────────────────────────────────────────────

  function lineNode(line) {
    const item = el('li', '');
    const go = button('ws-tidy__line', undefined, `line:${line.id}`, () => onShow({ kind: line.kind, id: line.row }));
    const words = el('span', 'ws-tidy__words');
    words.append(el('span', 'ws-tidy__text', line.text), ' ', el('span', 'ws-tidy__detail', line.detail));
    const symbol = symbolAs(line.symbol, line.look, LINE_SYMBOL_PX);
    symbol.setAttribute('aria-hidden', 'true');
    go.append(symbol, words);
    item.append(go);
    return item;
  }

  /** The line that unfolds the overview; null where nothing is different. */
  function differencesNode({ alone, onSame }) {
    const groups = describeDifferences(getModel().kinds);
    if (groups.length === 0 && !alone) return null;
    const box = el('div', 'ws-tidy__differences');
    const toggle = button('ws-find__start', undefined, 'start', () => {
      if (groups.length === 0) return onSame();
      open = !open;
      return redraw();
    });
    const words = el('span', 'ws-find__start-words');
    const summary = groups.flatMap((group) => group.lines.map((line) => line.text)).join(' · ');
    words.append(el('span', 'ws-find__start-title', t(groups.length ? 'workspaceSearch.differs' : 'workspaceSearch.same')));
    if (!open || groups.length === 0) words.append(' ', el('span', 'ws-find__start-text', summary || t('workspaceSearch.same.detail')));
    const arrow = icon('back', 14);
    arrow.classList.add('ws-find__start-arrow');
    toggle.append(words, arrow);
    box.append(toggle);
    if (groups.length === 0) return box;
    toggle.setAttribute('aria-expanded', String(open));
    if (!open) return box;
    const list = el('div', 'ws-tidy__list');
    list.id = `${id}-list`;
    toggle.setAttribute('aria-controls', list.id);
    for (const group of groups) {
      const part = el('div', 'ws-tidy__group');
      const heading = el('h4', 'ws-tidy__group-title', group.title);
      heading.id = `${id}-${group.id}`;
      const lines = el('ul', 'ws-tidy__lines');
      lines.setAttribute('aria-labelledby', heading.id);
      lines.append(...group.lines.map(lineNode));
      part.append(heading, lines);
      list.append(part);
    }
    box.append(list);
    return box;
  }

  // ── The offer ───────────────────────────────────────────────────────────

  const chosenOf = (offer) => offer.things.filter((thing) => !spared.has(thing.key));

  function chipNode(thing, onChange) {
    const item = el('li', '');
    const chip = el('label', 'ws-tidy__chip');
    chip.title = thing.title;
    const box = el('input', '');
    box.type = 'checkbox';
    box.checked = !spared.has(thing.key);
    box.disabled = Boolean(working);
    box.dataset.focusKey = `tidy:thing:${thing.key}`;
    box.addEventListener('change', () => {
      if (box.checked) spared.delete(thing.key);
      else spared.add(thing.key);
      onChange();
    });
    const symbol = symbolAs(thing.symbol, 'own', CHIP_SYMBOL_PX);
    symbol.setAttribute('aria-hidden', 'true');
    chip.append(box, symbol, el('span', 'ws-tidy__name', thing.name));
    item.append(chip);
    return item;
  }

  /** What the user should know before the click, as far as it is true for what is ticked. */
  function notesOf(things) {
    const notes = [];
    if (things.some((thing) => thing.asks)) notes.push(t('workspaceTidy.asks'));
    if (things.some((thing) => thing.server)) notes.push(t('workspaceTidy.servers'));
    return notes.join(' ');
  }

  function offerNode(offer) {
    const section = el('section', 'ws-tidy__offer');
    const heading = el('h3', 'ws-tidy__title', tPlural('workspaceTidy.title', offer.needed));
    heading.id = `${id}-offer`;
    section.setAttribute('aria-labelledby', heading.id);
    if (working) section.setAttribute('aria-busy', 'true');
    const chips = el('ul', 'ws-tidy__chips');
    chips.setAttribute('aria-labelledby', heading.id);
    const note = el('p', 'ws-tidy__note');
    note.id = `${id}-note`;
    const away = button('btn-secondary', t('workspaceTidy.putAway'), 'put-away', () => putAwayNow(offer));
    away.setAttribute('aria-describedby', note.id);
    const update = () => {
      const chosen = chosenOf(offer);
      note.textContent = notesOf(chosen);
      note.hidden = !note.textContent;
      away.setAttribute('aria-disabled', String(Boolean(working) || chosen.length === 0));
    };
    chips.append(...offer.things.map((thing) => chipNode(thing, update)));
    const keep = button('ws-tidy__keep', t('workspaceTidy.keep'), 'keep', () => keepAll(offer));
    if (working) keep.setAttribute('aria-disabled', 'true');
    const actions = el('div', 'ws-tidy__actions');
    actions.append(keep, away);
    section.append(heading, chips);
    if (offer.more > 0) section.append(el('p', 'ws-tidy__note', tPlural('workspaceTidy.more', offer.more)));
    section.append(note);
    if (refused) section.append(el('p', 'ws-tidy__note ws-tidy__note--trouble', refused));
    section.append(actions);
    update();
    return section;
  }

  function outcomeNode() {
    const section = el('section', 'ws-tidy__offer ws-tidy__offer--done');
    section.setAttribute('aria-label', t('workspaceTidy.region'));
    const words = el('div', 'ws-tidy__said');
    words.append(el('p', 'ws-tidy__title', outcome.text));
    if (outcome.trouble) words.append(el('p', 'ws-tidy__note', outcome.trouble));
    section.append(words);
    const undo = button('btn-secondary', t('workspaceTidy.undo'), 'undo', undoNow);
    if (outcome.busy) undo.setAttribute('aria-disabled', 'true');
    section.append(undo);
    return section;
  }

  /** The user decided about these: main offers none of them again for a while, or does again. */
  async function settle(root, keys, on) {
    if (keys.length === 0) return;
    try {
      await api.settleUnusedInWorkspace?.({ root, keys, on });
    } catch (err) {
      // Then it is offered again sooner than it should: no harm done.
      console.warn('[workspace page] the decision was not kept:', err?.message ?? err);
    }
  }

  /** Shows what came of it, says it once, and gives the keyboard a place. */
  async function finish(next, said, focusKey) {
    working = null;
    outcome = next;
    await reload();
    say(said);
    focus(focusKey);
  }

  const spokenOf = (next) => [next.text, next.trouble].filter(Boolean).join(' ');

  async function putAwayNow(offer) {
    const root = getRoot();
    const chosen = chosenOf(offer);
    if (!root || working || chosen.length === 0) return;
    working = offer;
    refused = '';
    redraw();
    const { done, failed, error } = await putAway(api, root, chosen);
    if (getRoot() !== root) return;
    // What was left out by hand was decided about as well; what failed was not.
    const lost = new Set(failed.map((thing) => thing.key));
    const keys = offer.things.map((thing) => thing.key).filter((key) => !lost.has(key));
    if (done.length > 0) await settle(root, keys, true);
    spared.clear();
    const trouble = failed.length ? tMessage(error) || t('workspaceTidy.failed', { names: namesOf(failed) }) : '';
    if (done.length === 0) {
      refused = trouble;
      await finish(null, trouble, 'tidy:put-away');
      return;
    }
    const next = { text: t('workspaceTidy.done', { names: namesOf(done) }), things: done, keys, trouble };
    await finish(next, spokenOf(next), 'tidy:undo');
  }

  async function keepAll(offer) {
    const root = getRoot();
    if (!root || working) return;
    const keys = offer.things.map((thing) => thing.key);
    working = offer;
    await settle(root, keys, true);
    if (getRoot() !== root) return;
    spared.clear();
    const next = { text: tPlural('workspaceTidy.kept', offer.needed), things: [], keys, trouble: '' };
    await finish(next, next.text, 'tidy:undo');
  }

  async function undoNow() {
    const root = getRoot();
    const last = outcome;
    if (!root || !last || last.busy) return;
    outcome = { ...last, busy: true };
    redraw();
    const { back, left, error } = await bringBack(api, root, last.things);
    if (getRoot() !== root) return;
    const away = new Set(left.map((thing) => thing.key));
    await settle(root, last.keys.filter((key) => !away.has(key)), false);
    if (left.length === 0) {
      // The offer stands there again, as before the click.
      await finish(null, back.length ? t('workspaceTidy.back', { names: namesOf(back) }) : t('workspaceTidy.offeredAgain'), 'tidy:put-away');
      return;
    }
    const next = {
      text: t('workspaceTidy.stillAway', { names: namesOf(left) }),
      things: left,
      keys: [...away],
      trouble: tMessage(error) || t('workspaceTidy.notConfirmed'),
    };
    await finish(next, spokenOf(next), 'tidy:undo');
  }

  return {
    /**
     * Everything there is to say, or null for nothing.
     *
     * @param {{ alone?: boolean, onSame?: () => void }} [options]  `alone`: under the field that stands
     *   alone, which also says when nothing is different; `onSame` is where that line leads
     */
    node({ alone = false, onSame = () => {} } = {}) {
      if (!getModel()) return null;
      const differences = differencesNode({ alone, onSame });
      let offer = null;
      if (outcome) offer = outcomeNode();
      else {
        const now = offerNow();
        if (now) offer = offerNode(now);
      }
      if (!differences && !offer) return null;
      const box = el('div', 'ws-tidy');
      box.classList.toggle('ws-tidy--alone', alone);
      box.append(...[differences, offer].filter(Boolean));
      return box;
    },
    /** Another workspace: nothing of it is about that one. */
    reset() {
      open = false;
      working = null;
      outcome = null;
      refused = '';
      spared.clear();
    },
  };
}
