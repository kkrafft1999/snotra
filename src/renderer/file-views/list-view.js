// A list of the kit in the preview (#1691): what this workspace has of a kind,
// or what is global (#1696). A workspace's list has its switches on top and
// what is its own below them; the global one is only looked after. Each item
// has its sentence and a way to remove it, and a form or a dialog makes a new
// one. An item's name opens its file in the editor; ‹ leads back. The views
// say what is in such a list; how it is drawn, changed and announced is here.

import { getLocale, onLocaleChange, t, tMessage } from '../i18n.js';
import { settingsHelpTarget } from '../manual/settings-help-links.js';

const ALERT_ICON = '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M8 1.9 14.6 13.6H1.4z"/><path d="M8 6.4v3.4M8 11.7v.01"/></svg>';
const TRASH_ICON = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>';
const PLUS_ICON = '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true" focusable="false"><path d="M8 3v10M3 8h10"/></svg>';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(className, run, text) {
  const node = el('button', className, text);
  node.type = 'button';
  node.addEventListener('click', () => run(node));
  return node;
}

/** What is global carries the globe, as at the kit's switch (#1696). */
const GLOBE_ICON = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.5 3.5 5.5 3.5 9s-1 6.5-3.5 9c-2.5-2.5-3.5-5.5-3.5-9s1-6.5 3.5-9Z"/></svg>';

/** The heading of a list, this workspace's or the global one, with the way to its page in the manual. */
export function listTitle(text, { knowledge, api }) {
  const title = el('h2', 'memory-view__title');
  if (knowledge.source === 'user') {
    const sign = el('span', 'memory-view__globe');
    sign.innerHTML = GLOBE_ICON;
    title.append(sign);
  }
  title.append(text);
  const target = settingsHelpTarget(`list.${knowledge.kind}`, getLocale());
  const heading = el('div', 'memory-view__heading');
  heading.append(title);
  if (target) {
    const label = t('settings.help.label', { target: target.label });
    const help = button('settings-help', () => {
      Promise.resolve(api.openManual?.({ slug: target.slug, fragment: target.fragment }))
        .catch((err) => console.warn('The manual could not be opened:', err?.message ?? err));
    }, '?');
    help.setAttribute('aria-label', label);
    help.title = label;
    help.dataset.focusKey = 'help';
    heading.append(help);
  }
  return heading;
}

/** The row of one switch, for a view that is no list: the memory's own. */
export function switchRow(item, act) {
  const row = el('li', 'rule-entry');
  const input = el('input', 'ds-switch');
  input.type = 'checkbox';
  input.setAttribute('role', 'switch');
  input.checked = item.on;
  input.dataset.focusKey = `switch:${item.key}`;
  input.setAttribute('aria-label', item.switchLabel);
  input.addEventListener('change', () => act(() => item.toggle(input.checked), input));
  const words = el('div', 'rule-entry__words');
  const head = el('div', 'rule-entry__head');
  head.append(el('span', 'rule-entry__name rule-entry__name--plain rule-entry__name--words', item.name));
  for (const link of item.links ?? []) head.append(button('memory-view__link rule-entry__link is-shown', () => link.run(), link.label));
  words.append(head, el('p', 'rule-entry__desc', item.description));
  row.append(input, words);
  return row;
}

/** An item with words and its links, for the same view. */
export function plainRow(item, act) {
  const row = el('li', 'rule-entry');
  const sign = el('span', 'rule-entry__icon');
  sign.innerHTML = item.icon ?? '';
  sign.setAttribute('aria-hidden', 'true');
  const words = el('div', 'rule-entry__words');
  const head = el('div', 'rule-entry__head');
  head.append(el('span', 'rule-entry__name rule-entry__name--plain rule-entry__name--words', item.name));
  for (const [index, link] of (item.links ?? []).entries()) {
    const node = button('memory-view__link rule-entry__link is-shown', () => act(link.run), link.label);
    node.dataset.focusKey = `link:${item.key}:${index}`;
    head.append(node);
  }
  words.append(head, ...[item.description, ...(item.lines ?? [])].map((line) => el('p', 'rule-entry__desc', line)));
  row.append(sign, words);
  return row;
}

/**
 * @typedef {Object} ListItem
 * @property {string} key
 * @property {string} name
 * @property {boolean} [plainName]  words, not the name of a file or a setting
 * @property {boolean} [codeName]  a command line: it can be long, so the row shows its beginning and the tooltip all of it
 * @property {string} [description]
 * @property {string} [alert]  what is wrong with it: said with the sidebar's sign, and first in its section
 * @property {string[]} [lines]  what else there is to say, a line each
 * @property {boolean} [compact]  one line: the name, the `description` and the `note` beside it, a small `icon` before it;
 *   what is too long for the line has one of its own; with `lines` it is a row of two
 * @property {string} [note]  a word on where a compact item stands, never cut off
 * @property {boolean|null} [on]  null: nothing to switch, the item has its `icon`
 * @property {string} [icon]  markup, for an item without a switch
 * @property {string} [iconLabel]  what the icon says, where the words don't
 * @property {{ on: boolean, text: string, label: string, disabled?: boolean, set?: (on: boolean) => Promise<any> }} [access]
 *   a switch at the end of the row for how far the item goes; `text` says in words where it stands
 * @property {string} [switchLabel]
 * @property {boolean} [disabled]  nothing to switch
 * @property {(() => void)|null} [open]  shows the item's file
 * @property {((on: boolean) => Promise<any>)} toggle  may answer with `said` and `undo`
 * @property {(() => Promise<any>)|null} [remove]  `{ ok, text, undo? }`
 * @property {string|null} [confirm]  asked before `remove`, where no undo follows
 * @property {string} [removeLabel]  *Delete* by default
 * @property {string} [confirmLabel]  the answer that removes
 * @property {Array<{ label: string, run: () => Promise<any> }>} [answers]  to that question, where there is more than one
 * @property {string} [removeIcon]  markup; the bin by default
 * @property {Array<{ label: string, run: () => Promise<any>, always?: boolean, beside?: boolean, confirm?: string, confirmLabel?: string }>} [links]
 *   `always`: shown without pointing at the item, below its words, or `beside` its name;
 *   one with a `confirm` is asked about first, like a removal
 * @property {Array<{ icon: string, label: string, run: () => Promise<any>, confirm?: string, confirmLabel?: string }>} [tools]
 *   signs before the bin
 * @property {(with_: { act: (change: () => Promise<any>) => Promise<void>, redraw: () => void }) => Node} [extra]
 *   what stands below the words: a control of its own
 * @property {(with_: { act: (change: () => Promise<any>) => Promise<void>, redraw: () => void }) => Node|null} [below]
 *   what stands below the whole row, as wide as it: what the item is made of
 */

/**
 * The view of one kind of list.
 *
 * @param {Object} spec
 * @param {string} spec.id
 * @param {string} spec.kind  the knowledge reference's kind
 * @param {string} spec.prefix  the catalogue keys' `fileView.<prefix>.…`
 * @param {(context: any, reload: () => void) => (() => void)|void} [spec.follow]  hears of changes made elsewhere
 * @param {(context: any) => Promise<{ sections: Array<{ key?: string, title?: string, about?: string, items: ListItem[], empty?: string,
 *   own?: boolean, add?: { label: string, run: () => Promise<any> }|null,
 *   head?: ((with_: { act: (change: () => Promise<any>) => Promise<void> }) => Node|null)|null }>, note?: string|string[]|null,
 *   canCreate?: boolean, addLabel?: string, emptyLabel?: string,
 *   actions?: Array<{ label: string, run: () => Promise<any> }>,
 *   moreAdds?: Array<{ label: string, run: () => Promise<any> }>,
 *   notes?: { title: string, items: Array<{ key: string, name: string, text: string, state?: string,
 *     link?: { label: string, ariaLabel: string, run: () => Promise<any> }|null }> }|null }>} spec.load
 *   `moreAdds` stand beside *Add …*; `notes` explain below the list
 *   a section's `about` says under its title what holds for all of its items;
 *   *Add …* of the list stands below its `own` section, or below all of them;
 *   `head` is a node of its own below its title;
 *   a section with an `empty` sentence is shown without items too; one with an
 *   `add` has its own *Add …* as its last line
 * @param {{ direct?: boolean, placeholder?: string, descriptionLabel?: string, descriptionPlaceholder?: string,
 *   run: (context: any, draft?: { name: string, description: string }) => Promise<any> }} spec.create
 *   `direct`: there is nothing to ask, the *Add …* makes it at once
 */
export function createListView(spec) {
  const key = (suffix) => `fileView.${spec.prefix}.${suffix}`;
  return {
    id: spec.id,
    kind: 'viewer',

    canHandle({ knowledge }) {
      return knowledge === spec.kind;
    },

    mount(hostEl, shown) {
      const { knowledge, viewState = null } = shown;
      // What the spec gets: the host's context, and a way to read the list anew.
      const context = { ...shown, reload: () => load() };
      let data = null;
      let failed = false;
      let disposed = false;
      /** What the last change has to say: `{ text, error, undo }`, or null. */
      let notice = null;
      /** The new item being typed, or null. */
      let draft = null;
      /** What is being asked about, or null: `{ item, from, confirm, answers }`, `from` being the control that asked. */
      let asking = null;

      const listEl = el('div', 'memory-view');
      const body = el('div', 'memory-view__page');
      const noticeEl = el('p', 'memory-view__notice');
      noticeEl.setAttribute('role', 'status');
      listEl.append(body);
      hostEl.append(listEl);

      const focusKey = (name) => [...body.querySelectorAll('[data-focus-key]')].find((node) => node.dataset.focusKey === name);

      function drawNotice() {
        noticeEl.replaceChildren();
        noticeEl.classList.toggle('is-error', notice?.error === true);
        if (!notice) return;
        noticeEl.append(el('span', '', notice.text()));
        if (!notice.undo) return;
        noticeEl.append(' ', button('memory-view__link', () => act(notice.undo), t('fileView.memory.undo')));
      }

      /** A change that has something to say: its line, with the way back where it offers one. */
      async function announced(change) {
        const answer = await change();
        if (answer?.ok && answer.said) {
          const { undo } = answer;
          notice = {
            text: () => answer.said(),
            undo: undo ? async () => {
              const back = await undo();
              if (back?.ok) notice = null;
              return back;
            } : null,
          };
        }
        return answer;
      }

      /** What a control of an item does: at once, or after a question in the item's row. */
      function runOrAsk(item, from, { confirm, confirmLabel, answers, run }) {
        if (!confirm) { act(() => announced(run)); return; }
        asking = { item: item.key, from, confirm, answers: answers ?? [{ label: confirmLabel ?? t(key('delete.yes')), run }] };
        render();
        focusKey(`yes:${item.key}:0`)?.focus();
      }

      function leadOf(item) {
        if (typeof item.on !== 'boolean') {
          const sign = el('span', 'rule-entry__icon');
          sign.innerHTML = item.icon ?? '';
          if (item.iconLabel) {
            sign.setAttribute('role', 'img');
            sign.setAttribute('aria-label', item.iconLabel);
            sign.title = item.iconLabel;
          } else sign.setAttribute('aria-hidden', 'true');
          return sign;
        }
        const input = el('input', 'ds-switch');
        input.type = 'checkbox';
        input.setAttribute('role', 'switch');
        input.checked = item.on;
        input.disabled = item.disabled === true;
        input.dataset.focusKey = `switch:${item.key}`;
        input.setAttribute('aria-label', item.switchLabel);
        input.addEventListener('change', () => act(() => announced(() => item.toggle(input.checked))));
        return input;
      }

      function accessOf(item) {
        const { access } = item;
        const box = el('label', 'rule-entry__access');
        const input = el('input', 'ds-switch');
        input.type = 'checkbox';
        input.setAttribute('role', 'switch');
        input.checked = access.on;
        input.disabled = access.disabled === true;
        input.dataset.focusKey = `access:${item.key}`;
        input.setAttribute('aria-label', access.label);
        // A question refused leaves it where it was: the list is read anew either way.
        input.addEventListener('change', () => act(() => announced(() => access.set(input.checked))));
        box.append(el('span', '', access.text), input);
        return box;
      }

      /** What a compact item says beside its name; the whole of it is in the tooltip. */
      function detailOf({ description = '', note = '' }) {
        const detail = el('span', 'rule-entry__detail');
        if (description) {
          const value = el('span', 'rule-entry__value', description);
          value.title = description;
          detail.append(value);
        }
        if (note) detail.append(el('span', 'rule-entry__note', description ? ` · ${note}` : note));
        return detail;
      }

      /** Shows what an item is about; a dialog that cannot open says why. */
      async function openItem(item) {
        const answer = await item.open();
        if (answer?.ok !== false || answer.cancelled) return;
        notice = { error: true, text: () => (answer.error && tMessage(answer.error)) || t('workspacePage.menu.failed') };
        drawNotice();
      }

      function renderItem(item) {
        const row = el('li', `rule-entry${item.access ? ' rule-entry--access' : ''}${item.compact ? ' rule-entry--compact' : ''}`);
        const words = el('div', 'rule-entry__words');
        let name;
        if (item.open) {
          name = button('rule-entry__name', () => openItem(item), item.name);
          name.title = t(key('open'), { name: item.name });
          name.dataset.focusKey = `name:${item.key}`;
        } else {
          name = el('span', 'rule-entry__name rule-entry__name--plain', item.name);
        }
        if (item.plainName) name.classList.add('rule-entry__name--words');
        if (item.codeName) {
          name.classList.add('rule-entry__name--code');
          name.title = item.name;
        }
        const head = el('div', 'rule-entry__head');
        if (item.compact && item.icon) {
          const sign = el('span', 'rule-entry__sign');
          sign.innerHTML = item.icon;
          sign.setAttribute('aria-hidden', 'true');
          words.append(sign);
        }
        head.append(name);
        if (item.compact) head.append(detailOf(item));
        words.append(head);
        if (item.alert) {
          const alert = el('p', 'rule-entry__alert');
          alert.innerHTML = ALERT_ICON;
          alert.append(el('span', '', item.alert));
          words.append(alert);
        }
        if (item.description && !item.compact) {
          const description = el('p', 'rule-entry__desc', item.description);
          description.title = item.description;
          words.append(description);
        }
        for (const line of item.lines ?? []) {
          const said = el('p', 'rule-entry__desc', line);
          said.title = line;
          words.append(said);
        }
        for (const [index, link] of (item.links ?? []).entries()) {
          const from = `link:${item.key}:${index}`;
          const node = button(`memory-view__link rule-entry__link${link.always || link.beside ? ' is-shown' : ''}`, () => runOrAsk(item, from, link), link.label);
          node.dataset.focusKey = from;
          (link.always ? words : head).append(node);
        }
        if (item.extra) words.append(item.extra({ act: (change) => act(() => announced(change)), redraw: render }));
        if (!item.compact) row.append(leadOf(item));
        row.append(words);
        if (item.access) row.append(accessOf(item));
        for (const [index, tool] of (item.tools ?? []).entries()) {
          const from = `tool:${item.key}:${index}`;
          const node = button('memory-item__forget', () => runOrAsk(item, from, tool));
          node.innerHTML = tool.icon;
          node.dataset.focusKey = from;
          node.setAttribute('aria-label', `${tool.label}: ${item.name}`);
          node.title = tool.label;
          row.append(node);
        }
        let ask = null;
        const askBelow = Boolean(item.access || item.compact);
        if (asking?.item === item.key) {
          const { from, confirm, answers } = asking;
          ask = el('div', 'rule-entry__ask');
          const yes = answers.map(({ label, run }, index) => {
            const node = button('btn-secondary btn-compact', () => { asking = null; act(() => announced(run)); }, label);
            node.dataset.focusKey = `yes:${item.key}:${index}`;
            return node;
          });
          const back = () => { asking = null; render(); focusKey(from)?.focus(); };
          ask.append(el('span', '', confirm), ...yes, button('btn-secondary btn-compact', back, t('settings.knowledge.new.cancel')));
          ask.addEventListener('keydown', (event) => {
            if (event.key !== 'Escape') return;
            event.stopPropagation();
            back();
          });
          // Beside a switch and its signs the words have little room: there the question has the row's whole width.
          if (!askBelow) words.append(ask);
        }
        if (item.remove) {
          const from = `delete:${item.key}`;
          const { confirm, confirmLabel, answers } = item;
          const remove = button('memory-item__forget', () => runOrAsk(item, from, { confirm, confirmLabel, answers, run: item.remove }));
          remove.innerHTML = item.removeIcon ?? TRASH_ICON;
          remove.dataset.focusKey = from;
          const label = item.removeLabel ?? t(key('delete'));
          remove.setAttribute('aria-label', item.removeLabel ? `${item.removeLabel}: ${item.name}` : t(key('delete.label'), { name: item.name }));
          remove.title = label;
          row.append(remove);
        }
        if (ask && askBelow) row.append(ask);
        const below = item.below?.({ act: (change) => act(() => announced(change)), redraw: render });
        if (below) {
          const place = el('div', 'rule-entry__below');
          place.append(below);
          row.append(place);
        }
        return row;
      }

      function addButton(label, name, run) {
        const add = button('memory-view__add', run);
        add.innerHTML = PLUS_ICON;
        add.dataset.focusKey = name;
        add.append(el('span', '', label));
        return add;
      }

      function renderAdd() {
        if (!draft) {
          return addButton(data?.addLabel ?? t(key('add')), 'add', () => {
            if (spec.create.direct) { act(() => spec.create.run(context)); return; }
            draft = { name: '', description: '' };
            render();
            body.querySelector('.rule-new input')?.focus();
          });
        }
        const form = el('form', 'rule-new');
        const field = (id, labelKey, attributes) => {
          const label = el('label', 'rule-new__field');
          const input = el('input', 'modal-input');
          Object.assign(input, attributes, { required: true, value: draft[id] });
          input.dataset.focusKey = `new:${id}`;
          input.addEventListener('input', () => { draft[id] = input.value; });
          label.append(el('span', 'modal-field-label', t(labelKey)), input);
          return label;
        };
        const close = () => {
          draft = null;
          render();
          body.querySelector('.memory-view__add')?.focus();
        };
        const actions = el('div', 'rule-new__actions');
        const create = el('button', 'btn-primary btn-compact', t('settings.knowledge.new.create'));
        create.type = 'submit';
        actions.append(create, button('btn-secondary btn-compact', close, t('settings.knowledge.new.cancel')));
        form.append(
          field('name', 'settings.knowledge.new.name', { pattern: '[a-z0-9\\-]{1,64}', placeholder: spec.create.placeholder }),
          field('description', spec.create.descriptionLabel, { maxLength: 200, placeholder: t(spec.create.descriptionPlaceholder) }),
          actions,
        );
        form.addEventListener('keydown', (event) => {
          if (event.key !== 'Escape') return;
          event.stopPropagation();
          close();
        });
        form.addEventListener('submit', (event) => {
          event.preventDefault();
          const typed = { name: draft.name.trim(), description: draft.description.trim() };
          act(async () => {
            const answer = await spec.create.run(context, typed);
            if (answer?.ok) draft = null;
            return answer;
          });
        });
        return form;
      }

      /** *Add …*, and what else can be added, side by side. */
      function renderAdds() {
        const first = renderAdd();
        if (draft || !data?.moreAdds?.length) return first;
        const line = el('div', 'memory-view__adds');
        line.append(first);
        for (const [index, more] of data.moreAdds.entries()) {
          const add = button('memory-view__add', () => act(more.run));
          add.innerHTML = PLUS_ICON;
          add.dataset.focusKey = `add:${index}`;
          add.append(el('span', '', more.label));
          line.append(add);
        }
        return line;
      }

      function renderNotes({ title, items }) {
        const box = el('section', 'list-notes');
        box.append(el('h3', 'list-notes__title', title));
        for (const item of items) {
          const line = el('p', 'list-notes__item');
          line.append(el('strong', '', `${item.name}:`), ' ', el('span', '', item.text));
          if (item.state) line.append(' · ', el('strong', 'list-notes__state', item.state));
          if (item.link) {
            const link = button('memory-view__link', () => act(() => announced(item.link.run)), item.link.label);
            link.setAttribute('aria-label', item.link.ariaLabel);
            link.dataset.focusKey = `note:${item.key}`;
            line.append(' · ', link);
          }
          box.append(line);
        }
        return box;
      }

      function render() {
        if (disposed) return;
        const focused = body.contains(document.activeElement) ? document.activeElement.dataset.focusKey : null;
        const top = listEl.scrollTop;
        const parts = [
          listTitle(t(key(`title.${knowledge.source}`)), context),
          el('p', 'memory-view__about', t(key(`about.${knowledge.source}`))),
        ];
        for (const note of [data?.note ?? []].flat()) parts.push(el('p', 'memory-view__blocked', note));
        if (failed) parts.push(el('p', 'memory-view__blocked', t('workspacePage.kind.failed')));
        const sections = (data?.sections ?? []).filter((section) => section.items.length > 0 || section.empty);
        for (const [index, section] of sections.entries()) {
          if (section.title) parts.push(el('h3', 'rule-section__title', section.title));
          if (section.about) parts.push(el('p', 'memory-view__about rule-section__about', section.about));
          const head = section.head?.({ act: (change) => act(() => announced(change)) });
          if (head) parts.push(head);
          const list = el('ul', 'memory-view__list');
          // The sidebar's sign led here: what it means is on top, not somewhere below.
          const items = [...section.items].sort((a, b) => Number(Boolean(b.alert)) - Number(Boolean(a.alert)));
          for (const item of items) list.append(renderItem(item));
          parts.push(section.items.length > 0 ? list : el('p', 'memory-view__empty rule-section__empty', section.empty));
          if (section.add) {
            const add = addButton(section.add.label, `add:${section.key ?? index}`, () => act(section.add.run));
            add.classList.add('rule-section__add');
            parts.push(add);
          }
          if (section.own && data.canCreate !== false) parts.push(renderAdds());
        }
        const placed = sections.some((section) => section.own);
        // The line says when the list has nothing; a section of its own says so itself.
        if (data && !placed && !data.sections[0]?.items.length && !data.sections[0]?.empty) parts.splice(2, 0, el('p', 'memory-view__empty', data.emptyLabel ?? t(key('empty'))));
        drawNotice();
        if (data?.canCreate !== false && !placed) parts.push(renderAdds());
        // What holds for the whole list, not for one item of it.
        for (const [index, action] of (data?.actions ?? []).entries()) {
          const node = button('memory-view__link rule-action', () => act(() => announced(action.run)), action.label);
          node.dataset.focusKey = `action:${index}`;
          parts.push(node);
        }
        parts.push(noticeEl);
        if (data?.notes) parts.push(renderNotes(data.notes));
        body.replaceChildren(...parts);
        listEl.scrollTop = top;
        if (focused) (focusKey(focused) || body.querySelector('.memory-view__add'))?.focus({ preventScroll: true });
      }

      async function load() {
        try {
          data = await spec.load(context);
          failed = !data;
        } catch (err) {
          console.warn(`The ${spec.id} list could not be read:`, err?.message ?? err);
          failed = true;
        }
        render();
      }

      /** One change: made, said if it failed, and the list read anew. */
      async function act(change) {
        let answer = null;
        try {
          answer = await change();
        } catch (err) {
          console.warn(`The ${spec.id} list could not be changed:`, err?.message ?? err);
        }
        if (!answer?.ok) {
          const error = answer?.error;
          // A dialog the user closed is no failure.
          if (!answer?.cancelled) notice = { error: true, text: () => (error && tMessage(error)) || (typeof error === 'string' && error) || t('workspacePage.menu.failed') };
        } else {
          context.changed?.();
        }
        await load();
      }

      context.setTools([]);
      context.setMeta({ hidden: true });
      load().then(() => { if (viewState) listEl.scrollTop = Number(viewState.top) || 0; });
      const stopFollowingLocale = onLocaleChange(() => load());
      const stopFollowing = spec.follow?.(context, () => load());

      return {
        update() { load(); },
        revalidate: load,
        viewState: () => ({ top: listEl.scrollTop }),
        unmount() {
          disposed = true;
          stopFollowingLocale();
          stopFollowing?.();
        },
      };
    },
  };
}
