import { onLocaleChange, t } from '../i18n.js';

/**
 * The room the chat title keeps beside the labelled button; with less, the
 * button shows only its icon (#1317).
 *
 * Measured in the real app (e2e/manual-distil-action.mjs): the labelled button
 * is 174 px wide in English and 188 px in German, the kind pill beside the
 * title 106 px ("Unclassified") or 138 px ("Nicht eingeordnet"). A fixed panel
 * width cannot serve both: the label fits from about 560 px in English, from
 * about 640 px in German, and longer kinds move it again. So the breakpoint is
 * measured where it falls — the label shows while the title keeps at least
 * this much room, enough for two or three words.
 *
 * 130 until New chat joined the header (#1363). Its 36 px left the widest
 * column of a 1280 px window 116 px for the title in English and 104 px in
 * German, so the label would never show there any more. 100 until #1517 put
 * the labels of both actions in this header and set them one step larger, at
 * the size the history column used: the widest column a 1280 px window allows
 * is 640 px, and in German that was a handful of pixels short of carrying even
 * the first label. 80 px still shows nine or ten characters of the title, and
 * the title is written out in full one column over.
 */
export const DISTIL_MIN_TITLE_ROOM_PX = 80;

/**
 * Icon, gap and the button's own padding around the label. Both buttons of the
 * group are built the same way (.chat-header-action), so one number covers
 * both. No border since #1517 took it off the distil button.
 */
const LABELLED_CHROME_PX = 14 + 6 + 10 + 12;

/** What either button shrinks to once its label steps aside: a round icon. */
const ICON_ONLY_PX = 32;

/**
 * "Distil into knowledge…" in the chat header (#1317, mockup variant A).
 *
 * A click sends a visible request in the interface language; snotra-memory
 * answers it with one approval card per item (#1316). The button cannot run
 * while an answer is on its way or before the chat has a question, and then
 * says why: it is `aria-disabled`, not `disabled`, so it keeps its tooltip and
 * its place in the tab order, and the reason is its description.
 *
 * @param {{
 *   appStore: { chatMessages?: any[], chatInFlight?: boolean },
 *   send: (text: string) => unknown,
 *   modelReady?: () => boolean,
 * }} deps
 */
export function initChatDistilAction({ appStore, send, modelReady = () => true }) {
  const button = document.getElementById('btn-chat-distil');
  const reason = document.getElementById('chat-distil-reason');
  const header = document.getElementById('chat-header');
  if (!button || !reason) return { sync() {}, state: () => 'missing' };
  const label = button.querySelector('.chat-distil-label');
  // New chat sits in the same group and wears the same label (#1517), so the
  // two step back to their icons together.
  const newChat = document.getElementById('btn-chat-new-header');

  /** 'running', 'noModel', 'empty' or 'ready' — all but the last say why it cannot run. */
  function state() {
    if (appStore.chatInFlight) return 'running';
    // Without a model the request would go nowhere, silently.
    if (!modelReady()) return 'noModel';
    const messages = Array.isArray(appStore.chatMessages) ? appStore.chatMessages : [];
    const asked = messages.some((m) => m && m.role === 'user' && !m.greeting);
    return asked ? 'ready' : 'empty';
  }

  /**
   * What the title would keep beside the two buttons, with the labels asked
   * for showing. Read from the header as it stands; a label's scrollWidth is
   * its full width even while it is clipped, so the answer does not depend on
   * the state the header is in while it is measured.
   *
   * Since #1517 New chat carries a label too, and the two do not fall away
   * together: its own is the shorter word, so it is the one that can still be
   * afforded when the longer one no longer is. Three forms, in order of room
   * (the middle one is what the header looked like before #1517):
   *
   *   both labels → Distil's label and New chat as an icon → both icons
   *
   * @param {{ distilLabel: boolean, newChatLabel: boolean }} show
   * @returns {number} pixels left for the title, or Infinity when unmeasurable
   */
  function titleRoom({ distilLabel, newChatLabel }) {
    if (!header || !label) return Infinity;
    const width = header.clientWidth;
    if (!width) return Infinity;
    const style = getComputedStyle(header);
    const padding = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
    const gap = parseFloat(style.columnGap) || 0;
    const dot = document.getElementById('chat-live-dot');
    const kindWrap = document.getElementById('chat-kind-wrap');
    const kindPill = document.getElementById('btn-chat-kind');
    const meta = header.querySelector('.chat-header-meta');
    const metaGap = meta ? parseFloat(getComputedStyle(meta).columnGap) || 0 : 0;
    const dotWidth = dot ? dot.getBoundingClientRect().width + metaGap : 0;
    // The pill's natural width, also while the labelled button squeezes it:
    // its word is cut inside the label span, which keeps the full width as
    // its scrollWidth.
    const kindLabel = document.getElementById('chat-kind-label');
    const kindWidth = kindWrap && kindPill && !kindWrap.classList.contains('hidden')
      ? kindPill.scrollWidth + 2 + metaGap + (kindLabel ? kindLabel.scrollWidth - kindLabel.clientWidth : 0)
      : 0;
    // Whatever else sits in the actions group beside it (New chat, #1363).
    // A labelled neighbour counts with the width it would have with its label
    // showing, never with the 32 px it has while hidden: measuring the narrow
    // state would say there is room, the label would come back, and the next
    // measurement would send it away again.
    const actions = button.parentElement?.classList.contains('chat-header-actions')
      ? button.parentElement
      : null;
    let siblings = 0;
    if (actions) {
      const actionsGap = parseFloat(getComputedStyle(actions).columnGap) || 0;
      for (const el of actions.children) {
        if (el === button) continue;
        const elLabel = el.querySelector?.('.chat-new-header-label');
        const w = elLabel
          ? (newChatLabel ? elLabel.scrollWidth + LABELLED_CHROME_PX : ICON_ONLY_PX)
          : el.getBoundingClientRect().width;
        if (w) siblings += w + actionsGap;
      }
    }
    const labelled = distilLabel ? label.scrollWidth + LABELLED_CHROME_PX : ICON_ONLY_PX;
    return width - padding - gap - labelled - siblings - dotWidth - kindWidth;
  }

  function sync() {
    const current = state();
    const text = {
      running: t('chat.distil.running'),
      noModel: t('chat.distil.noModel'),
      empty: t('chat.distil.empty'),
    }[current] ?? t('chat.distil.description');
    if (current === 'ready') button.removeAttribute('aria-disabled');
    else button.setAttribute('aria-disabled', 'true');
    button.dataset.state = current;
    reason.textContent = text;
    const fits = (show) => titleRoom(show) >= DISTIL_MIN_TITLE_ROOM_PX;
    const bothLabels = fits({ distilLabel: true, newChatLabel: true });
    const distilLabelOnly = !bothLabels && fits({ distilLabel: true, newChatLabel: false });
    const compact = !bothLabels && !distilLabelOnly;
    button.classList.toggle('chat-distil--compact', compact);
    newChat?.classList.toggle('chat-new-header--compact', !bothLabels);
    // Without its label the tooltip has to name the action as well.
    button.title = compact ? `${t('chat.distil.label')}\n${text}` : text;
  }

  button.addEventListener('click', () => {
    if (state() !== 'ready') return;
    // sendChatMessage records its own refusals; what throws past it is said here.
    Promise.resolve()
      .then(() => send(t('chat.distil.prompt')))
      .catch((error) => console.warn('[distil] the request was not sent:', error));
  });

  // The panel's width, and the kind pill coming, going or changing its word.
  if (header && typeof ResizeObserver === 'function') {
    const observer = new ResizeObserver(() => sync());
    observer.observe(header);
    const kindWrap = document.getElementById('chat-kind-wrap');
    if (kindWrap) observer.observe(kindWrap);
  }
  // After applyTranslations has put the new labels in: their widths change too.
  onLocaleChange(() => {
    sync();
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => sync());
  });
  sync();
  return { sync, state };
}
