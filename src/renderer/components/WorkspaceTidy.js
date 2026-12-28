// Tidying up a workspace (#1686): one finished offer to put away what the last
// chats had no use for, below the kinds of the kit. The mockup is *Aufräumen*
// in `docs/ui-design/workspace-experience/`. What is different here is said by
// the kinds themselves; the overview of it went with the complete view (#1677).
//
// - Nothing is put away without a click, and nothing asks for one: too few
//   chats, or everything used, and there is no offer at all.
// - What was put away stays named below the click with *Undo* until the kit
//   closes. The keyboard goes there, and what happened is said once.
// - No date anywhere: how many chats it is about is all that is known.

import { t, tMessage, tPlural } from '../i18n.js';
import { bringBack, putAway } from '../utils/workspace-changes.js';
import { describeUnused, namesOf } from '../utils/workspace-tidy-view.js';
import { symbolAs } from './WorkspaceKinds.js';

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
 * @param {(text: string) => void} deps.say  reads a sentence out
 */
export function createWorkspaceTidy({ api, getRoot, getModel, getUnused, reload, redraw, focus, say }) {
  const id = `ws-tidy-${++built}`;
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
    /** The offer, or what came of it; null for nothing. */
    node() {
      if (!getModel()) return null;
      const offer = offerNow();
      if (!outcome && !offer) return null;
      const box = el('div', 'ws-tidy');
      box.append(outcome ? outcomeNode() : offerNode(offer));
      return box;
    },
    /** Another workspace: nothing of it is about that one. */
    reset() {
      working = null;
      outcome = null;
      refused = '';
      spared.clear();
    },
  };
}
