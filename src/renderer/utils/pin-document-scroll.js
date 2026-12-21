/**
 * The window itself never scrolls (#1639).
 *
 * `html, body` are `overflow: hidden`, which stops the user from scrolling
 * them but not a script: as soon as anything reaches past the window's edge,
 * `focus()` or `scrollIntoView()` deep inside a pane scroll the document on
 * their way up. The title bar and the pane headers then slide out of sight,
 * an empty strip opens at the bottom, and nothing scrolls them back — the
 * user saw exactly that on the workspace page.
 *
 * The panes scroll themselves; the document has no reason to. So every
 * scroll of it is put back at once, whatever caused it.
 */

/** @param {Document} [doc] @returns {() => void} stops pinning */
export function pinDocumentScroll(doc = document) {
  const roots = () => [doc.scrollingElement, doc.documentElement, doc.body].filter(Boolean);
  const reset = (event) => {
    const target = event.target;
    if (target !== doc && !roots().includes(target)) return;
    for (const node of roots()) {
      if (node.scrollTop !== 0) node.scrollTop = 0;
      if (node.scrollLeft !== 0) node.scrollLeft = 0;
    }
  };
  doc.addEventListener('scroll', reset, { capture: true, passive: true });
  return () => doc.removeEventListener('scroll', reset, { capture: true });
}
