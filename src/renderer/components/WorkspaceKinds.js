// The complete view of the workspace page (#1681): a compartment per kind, in
// the two columns of `docs/architecture/agent-text-sources.svg` — what goes
// along with every message, what is fetched on demand — and one row of
// settings. The mockup is *Alles ansehen* in
// `docs/ui-design/workspace-experience/setup.html`.
//
// A compartment says what is different here in the same two chips a row
// carries, *Only here* and *Off here*, and names it. The rest is one quiet
// line: *12 as everywhere*. Once a kind is open the view steps aside: it gets
// narrower, but every compartment stays where it is, and the chips shrink to
// their signs — their words stay for a screen reader.
//
// What a kind holds is worked out in `utils/workspace-kind-view.js`; this
// draws it and hands every click back to the page.

import { t } from '../i18n.js';
import contracts from '../generated/contracts.js';
import { furnishingSymbol } from './WorkspaceSign.js';

const { WORKSPACE_KIND_COLUMNS } = contracts;

/** The height of a kind's own symbol in its compartment; what else is in there stands smaller. */
const CELL_SYMBOL_PX = 38;
const EXTRA_SYMBOL_SCALE = 0.74;
const SETTING_SYMBOL_PX = 28;

const MARK_DRAWINGS = Object.freeze({
  asks: '<circle cx="8" cy="8" r="5.8"/><path d="M6.4 6.6a1.6 1.6 0 1 1 2.4 1.4c-.5.3-.8.6-.8 1.1M8 11.2v.01"/>',
  network: '<circle cx="8" cy="8" r="5.8"/><path d="M2.2 8h11.6M8 2.2c1.6 1.7 2.4 3.7 2.4 5.8s-.8 4.1-2.4 5.8C6.4 12.1 5.6 10.1 5.6 8S6.4 3.9 8 2.2z"/>',
});

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** *asks first* and *goes online*, as the graphic marks them. */
export function kindMarkNodes(marks) {
  return marks.map((mark) => {
    const node = el('span', 'ws-mark');
    node.dataset.mark = mark;
    node.title = t(`workspaceKind.mark.${mark}.title`);
    node.innerHTML = `<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${MARK_DRAWINGS[mark]}</svg>`;
    node.append(el('span', '', t(`workspaceKind.mark.${mark}`)));
    return node;
  });
}

/** One symbol, drawn as it stands here: in the accent, quiet, crossed out, or pale. */
export function symbolAs(symbol, look, size) {
  const holder = el('span', 'ws-thing');
  holder.dataset.look = look;
  const drawing = furnishingSymbol(symbol, { size });
  if (drawing) holder.append(drawing);
  return holder;
}

/** What stands in a compartment: the kind's own symbol, and beside it what else is only here. */
export function kindPicture(kind, { size = CELL_SYMBOL_PX } = {}) {
  const picture = el('span', 'ws-picture');
  const look = kind.cell.look || (kind.cell.differs ? 'own' : 'base');
  // Only what was added counts as this workspace's: a chest beside files that are as everywhere.
  picture.append(symbolAs(kind.symbol, look, size));
  for (const symbol of (kind.cell.extra || []).slice(0, 1)) {
    const extra = symbolAs(symbol, 'own', Math.round(size * EXTRA_SYMBOL_SCALE));
    extra.classList.add('ws-thing--extra');
    picture.append(extra);
  }
  return picture;
}

/**
 * @param {object} options
 * @param {object[]} options.kinds  `describeWorkspacePage().kinds`
 * @param {string|null} options.open  the kind that is open next to it
 * @param {(name: string, size?: number) => HTMLElement} options.icon  the page's signs
 * @param {(id: string) => void} options.onOpen
 * @param {(row: { id: string, kind: string }) => void} options.onRow  a name that leads to its row
 * @param {(node: HTMLElement) => void} options.focus  the page's way to move the keyboard; it scrolls only itself (#1639)
 */
export function renderKinds({ kinds, open, icon, onOpen, onRow, focus }) {
  /** A chip as a row carries it, with the words of what it is about. */
  function pill(scope, text) {
    const node = el('span', 'ws-scope ws-scope--words');
    node.dataset.scope = scope;
    node.title = text;
    node.append(icon({ here: 'pin', readOnly: 'eye' }[scope] || 'pinOff', 12), el('span', '', text));
    return node;
  }

  function opener(kind, className) {
    const button = el('button', className);
    button.type = 'button';
    button.dataset.focusKey = `kind:${kind.id}`;
    button.dataset.kind = kind.id;
    if (kind.id === open) button.setAttribute('aria-current', 'true');
    button.addEventListener('click', () => onOpen(kind.id));
    return button;
  }

  /** The names of what is off: whoever does not know the word finds it by reading. */
  function offNames(kind) {
    const { shown, more } = kind.cell.offNames;
    const line = el('p', 'ws-off');
    line.append(el('span', 'ws-off__label', t('workspaceKind.off')));
    for (const { id, name } of shown) {
      const link = el('button', 'ws-off__name', name);
      link.type = 'button';
      link.dataset.focusKey = `off:${id}`;
      link.addEventListener('click', () => onRow({ id, kind: kind.id }));
      line.append(' ', link);
    }
    if (more > 0) {
      const link = el('button', 'ws-off__name ws-off__name--more', t('workspaceKind.off.more', { count: more }));
      link.type = 'button';
      link.dataset.focusKey = 'off:more';
      link.setAttribute('aria-label', t('workspaceKind.off.more.label', { count: more }));
      link.addEventListener('click', () => onOpen(kind.id));
      line.append(' ', link);
    }
    return line;
  }

  function compartment(kind) {
    const { cell } = kind;
    const item = el('li', 'ws-cell');
    item.dataset.kind = kind.id;
    if (cell.differs) item.dataset.differs = '';
    const button = opener(kind, 'ws-cell__open');
    const words = el('span', 'ws-cell__words');
    const title = el('span', 'ws-cell__title');
    title.append(el('span', 'ws-cell__name', kind.name));
    // Two marks need the room; the opened kind has the words.
    if (kind.marks.length < 2) title.append(' ', el('span', 'ws-cell__sub', kind.sub));
    for (const mark of kindMarkNodes(kind.marks)) title.append(' ', mark);
    const says = el('span', 'ws-cell__says');
    if (cell.here) says.append(pill('here', cell.here), ' ');
    if (cell.readOnly) says.append(pill('readOnly', cell.readOnly), ' ');
    if (cell.offHere) says.append(pill('offHere', cell.offHere), ' ');
    if (cell.failed) says.append(el('span', 'ws-cell__failed', t('workspacePage.kind.failed')));
    if (cell.rest) says.append(el('span', 'ws-cell__rest', cell.rest), ' ');
    if (cell.attention) {
      const note = el('span', `ws-cell__attention${cell.attention.broken ? ' ws-cell__attention--broken' : ''}`);
      if (cell.attention.broken) note.append(icon('alert', 12));
      note.append(el('span', '', cell.attention.text));
      note.title = cell.attention.text;
      says.append(note);
    }
    words.append(title, ' ', says);
    button.append(kindPicture(kind), words);
    item.append(button);
    if (cell.offNames) {
      item.classList.add('ws-cell--tall');
      item.append(offNames(kind));
    }
    return item;
  }

  function settings(kind) {
    const { cell } = kind;
    const button = opener(kind, 'ws-cell__open ws-cell__open--settings');
    button.append(kindPicture(kind), el('span', 'ws-cell__name', kind.name));
    const values = el('span', 'ws-settings');
    for (const value of cell.values) {
      const node = el('span', 'ws-setting');
      node.dataset.setting = value.symbol;
      if (value.differs) node.dataset.differs = '';
      const text = el('span', 'ws-setting__words');
      const shown = el('span', `ws-setting__value ws-setting__value--${value.state}`, value.text);
      shown.title = value.text;
      if (value.state === 'warning') shown.prepend(icon('shieldOff', 12), ' ');
      text.append(el('span', 'ws-setting__label', value.label), ' ', shown);
      if (value.differs) text.append(el('span', 'sr-only', ` (${t('workspacePage.scope.here')})`));
      node.append(symbolAs(value.symbol, value.differs ? 'own' : 'base', SETTING_SYMBOL_PX), text, ' ');
      values.append(node);
    }
    if (cell.here) values.append(pill('here', cell.here));
    if (cell.failed) values.append(el('span', 'ws-cell__failed', t('workspacePage.kind.failed')));
    button.append(values);
    if (cell.differs) {
      // The values step aside once a kind is open; that something is set here stays to be seen.
      const sign = el('span', 'ws-cell__says ws-cell__says--slim');
      sign.append(pill('here', t('workspacePage.scope.here')));
      button.append(sign);
    }
    const item = el('div', 'ws-cell ws-cell--settings');
    item.dataset.kind = kind.id;
    if (cell.differs) item.dataset.differs = '';
    item.append(button);
    return item;
  }

  const nav = el('nav', 'ws-kinds');
  nav.setAttribute('aria-label', t('workspacePage.kinds.label'));
  const columns = [WORKSPACE_KIND_COLUMNS.ALWAYS, WORKSPACE_KIND_COLUMNS.DEMAND].map((column) => {
    const section = el('section', 'ws-column');
    section.dataset.column = column;
    const heading = el('h3', 'ws-column__title');
    heading.id = `ws-column-${column}`;
    heading.append(el('span', '', t(`workspaceKind.column.${column}`)), ' ', el('small', '', t(`workspaceKind.column.${column}.sub`)));
    const cells = el('ul', 'ws-cells');
    cells.setAttribute('aria-labelledby', heading.id);
    cells.append(...kinds.filter((kind) => kind.column === column).map(compartment));
    section.append(heading, cells);
    return section;
  });
  nav.append(...columns, ...kinds.filter((kind) => kind.column === WORKSPACE_KIND_COLUMNS.SETTINGS).map(settings));

  // Tab reaches every compartment; the arrows walk the view as it lies there.
  nav.addEventListener('keydown', (e) => {
    const from = e.target.closest?.('.ws-cell__open');
    if (!from || e.altKey || e.metaKey || e.ctrlKey || !/^Arrow/.test(e.key)) return;
    const lists = columns.map((column) => [...column.querySelectorAll('.ws-cell__open')]);
    const last = nav.querySelector('.ws-cell__open--settings');
    const col = lists.findIndex((cells) => cells.includes(from));
    let to = null;
    if (col < 0) {
      if (e.key === 'ArrowUp') to = lists[0].at(-1);
    } else {
      const at = lists[col].indexOf(from);
      if (e.key === 'ArrowDown') to = lists[col][at + 1] || last;
      else if (e.key === 'ArrowUp') to = lists[col][at - 1];
      else {
        const other = lists[col + (e.key === 'ArrowRight' ? 1 : -1)];
        if (other) to = other[Math.round((at * (other.length - 1)) / Math.max(1, lists[col].length - 1))];
      }
    }
    e.preventDefault();
    if (to) focus(to);
  });
  return nav;
}
