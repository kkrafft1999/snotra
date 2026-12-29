// A tooltip that comes quickly, for controls that show a symbol only (#1690):
// the system's own takes about a second. It opens after a moment under the
// pointer, at once from one control to the next and on keyboard focus, stays
// while the pointer is on it, and Escape or a press puts it away (WCAG 1.4.13).
// It hangs on the body, so no scroll area cuts it off. The text stands in
// `data-tip` as `Name: what it says`; the control's own name is its
// `aria-label`, so the tooltip is for the eye only.

export const TIP_DELAY_MS = 100;
/** From one control to the next within this it is there at once. */
const TIP_WARM_MS = 400;
/** Time to move the pointer from the control onto the tooltip. */
const TIP_LINGER_MS = 80;
const GAP_PX = 2;
const EDGE_PX = 8;

/** @param {HTMLElement} container  whose `[data-tip]` descendants have one */
export function initHoverTip(container) {
  const doc = container.ownerDocument;
  const view = doc.defaultView;
  const tip = doc.createElement('div');
  tip.className = 'hover-tip';
  tip.setAttribute('aria-hidden', 'true');
  tip.hidden = true;
  doc.body.append(tip);

  let target = null;
  let opening = null;
  let closing = null;
  let lastShown = 0;

  function show() {
    if (!target?.isConnected) return;
    const [name, ...rest] = target.dataset.tip.split(': ');
    const head = doc.createElement('strong');
    head.textContent = name;
    tip.replaceChildren(head, rest.join(': '));
    tip.hidden = false;
    const at = target.getBoundingClientRect();
    tip.style.top = `${at.bottom + GAP_PX}px`;
    tip.style.left = `${Math.max(EDGE_PX, Math.min(at.left, view.innerWidth - tip.offsetWidth - EDGE_PX))}px`;
  }

  function hide() {
    clearTimeout(opening);
    clearTimeout(closing);
    if (!tip.hidden) lastShown = Date.now();
    tip.hidden = true;
    target = null;
  }

  function want(node, { now = false } = {}) {
    clearTimeout(closing);
    if (node === target) return;
    const warm = now || !tip.hidden || Date.now() - lastShown < TIP_WARM_MS;
    hide();
    target = node;
    if (warm) show();
    else opening = setTimeout(show, TIP_DELAY_MS);
  }

  const linger = () => {
    clearTimeout(closing);
    closing = setTimeout(hide, TIP_LINGER_MS);
  };

  container.addEventListener('pointerover', (event) => {
    const node = event.target.closest?.('[data-tip]');
    if (node) want(node);
    else if (target) linger();
  });
  container.addEventListener('pointerleave', () => { if (target) linger(); });
  tip.addEventListener('pointerenter', () => clearTimeout(closing));
  tip.addEventListener('pointerleave', linger);
  container.addEventListener('focusin', (event) => {
    const node = event.target.closest?.('[data-tip]');
    if (node?.matches(':focus-visible')) want(node, { now: true });
  });
  container.addEventListener('focusout', hide);
  container.addEventListener('pointerdown', hide);
  doc.addEventListener('keydown', (event) => { if (event.key === 'Escape') hide(); }, true);

  return { hide };
}
