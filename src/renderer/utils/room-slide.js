// The change of workspaces, made to be seen (#1689): the work area of the one
// left slides out as a whole while the next one's slides in behind it, so the
// two never lie over each other. A view transition does it: the picture on
// screen stands still until `change` is through, and then both move as one.

/**
 * @param {Document} doc
 * @param {'up'|'down'} direction  'up' towards a sign further down the bar
 * @param {() => unknown} change   brings the other workspace up; may be async
 */
export function slideRoom(doc, direction, change) {
  if (typeof doc.startViewTransition !== 'function') {
    change();
    return;
  }
  const root = doc.documentElement;
  root.dataset.roomSlide = direction;
  const transition = doc.startViewTransition(async () => { await change(); });
  slideRoom.latest = transition;
  // A switch that overtakes this one keeps its own direction.
  const done = () => { if (slideRoom.latest === transition) delete root.dataset.roomSlide; };
  // Skipped (a hidden window, too slow a folder) the change still happens.
  transition.ready.catch((err) => console.debug('[room slide] not shown:', err?.message ?? err));
  transition.finished.then(done, done);
}
