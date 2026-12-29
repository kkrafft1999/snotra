// The quiet line below a message that called a skill with "/name" while it is
// off in this workspace (#1708): the skill runs without a question, and this
// offers to keep it on. Typing the command is the order; the kit is not
// changed by it.

import contracts from '../generated/contracts.js';
import { t, tMessage } from '../i18n.js';
import { isOffInFolder, switchOnInFolder, switchSkill } from '../utils/skill-switch.js';

const { extractInvokedSkillNames } = contracts;

/** The offer is an extra: without it the message stands as it is. */
const quiet = (err) => console.warn('[skills] the offer below a message failed:', err?.message ?? err);

/**
 * @param {object} deps
 * @param {object} deps.api
 * @param {{ load: () => Promise<any[]>, onInvalidated: (callback: () => void) => unknown }|null} deps.catalog
 * @param {HTMLElement} deps.messagesEl
 * @param {(text: string) => void} deps.announce
 * @param {() => void} deps.onSwitched  the kit, the open list and the pill follow
 */
export function createSkillOffers({ api, catalog, messagesEl, announce, onSwitched }) {
  /** The names called in a message, by the line that waits below it. */
  const calledIn = new WeakMap();
  /** Switched on by such a line: it says so, and offers the way back, while the chat stays on screen. */
  const switched = new Set();
  let sequence = 0;

  /** The line of a message, empty until the catalogue has been asked; `null` where no skill is called. */
  function lineFor(message) {
    if (!catalog) return null;
    const names = extractInvokedSkillNames(message?.content);
    if (names.length === 0) return null;
    const line = document.createElement('span');
    line.className = 'chat-skill-offer';
    line.hidden = true;
    calledIn.set(line, names);
    return line;
  }

  function button(label, run) {
    const node = document.createElement('button');
    node.type = 'button';
    node.className = 'chat-skill-offer__action';
    node.textContent = label;
    node.addEventListener('click', () => { run(node).catch(quiet); });
    return node;
  }

  function draw(line, { name, state, text, label, run }) {
    const said = document.createElement('span');
    said.className = 'chat-skill-offer__text';
    said.textContent = text;
    said.title = text;
    line.dataset.state = state;
    const action = button(label, run);
    action.title = `${label}: ${name}`;
    action.setAttribute('aria-label', action.title);
    line.replaceChildren(said, action);
    line.hidden = false;
  }

  /** One switch, with its line redrawn: a failure is said in place, and the button stays. */
  async function change(line, node, run, done) {
    const held = document.activeElement === node;
    node.disabled = true;
    let answer = null;
    try {
      answer = await run();
    } catch (err) {
      console.warn('[skills] the switch failed:', err?.message ?? err);
    }
    if (answer?.ok) {
      announce(done());
      onSwitched();
      await sync();
    } else {
      node.disabled = false;
      const failed = (answer?.error && tMessage(answer.error)) || t('workspacePage.menu.failed');
      // Said where a narrow chat shows it as well.
      line.dataset.state = 'failed';
      line.querySelector('.chat-skill-offer__text').textContent = failed;
      announce(failed);
    }
    if (held && line.isConnected) line.querySelector('button')?.focus({ preventScroll: true });
  }

  /** Fills the lines on screen. A skill is offered once, below the last message that called it. */
  async function sync() {
    const mine = ++sequence;
    const lines = [...messagesEl.querySelectorAll('.chat-skill-offer')];
    if (lines.length === 0) return;
    const skills = await catalog.load();
    if (mine !== sequence) return;
    const off = new Set(skills.filter(isOffInFolder).map((skill) => skill.name));
    const known = new Set(skills.map((skill) => skill.name));
    const seen = new Set();
    for (const line of lines.reverse()) {
      const name = (calledIn.get(line) ?? []).find((candidate) => !seen.has(candidate) && known.has(candidate)
        && (off.has(candidate) || switched.has(candidate)));
      if (!name) {
        line.hidden = true;
        line.replaceChildren();
        continue;
      }
      seen.add(name);
      if (off.has(name)) {
        switched.delete(name);
        draw(line, { name, state: 'off', text: t('chat.skillOffer.off', { name }), label: t('chat.skillOffer.on'), run: (node) => change(
          line, node,
          async () => {
            const answer = await switchOnInFolder(api, name);
            if (answer.ok) switched.add(name);
            return answer;
          },
          () => t('chat.skillOffer.isOn', { name }),
        ) });
      } else {
        draw(line, { name, state: 'on', text: t('chat.skillOffer.isOn', { name }), label: t('fileView.memory.undo'), run: (node) => change(
          line, node,
          async () => {
            const answer = await switchSkill(api, name, false);
            if (answer.ok) switched.delete(name);
            return answer;
          },
          () => t('chat.skillOffer.off', { name }),
        ) });
      }
    }
  }

  catalog?.onInvalidated(() => { sync().catch(quiet); });

  return {
    lineFor,
    sync: () => sync().catch(quiet),
    /** Another chat is on screen: what was switched there is no news here. */
    forget: () => switched.clear(),
  };
}
