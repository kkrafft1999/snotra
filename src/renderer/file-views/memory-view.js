// A memory in the preview (#1691): its entries, each to be changed where it
// stands, deleted, or joined by a new one — and the same file as Markdown.
//
// The file is the only store. The list is read from its text, and a change
// rewrites one line of it (`contracts/memory.js`), so that headings, prose and
// entries written by hand stay as they are; a line under the list says when
// there is more in the file than the list can show.
//
// Every change is saved at once, against the text it was made on. When the
// file was changed meanwhile, the change is made again on what stands there
// now: an entry is known by its text, not by its place. Is that entry gone,
// what was typed waits in the field for a new one, and nothing is lost.
//
// The memory of a workspace has two switches on top (#1696): whether the
// global one is used here as well, and whether Snotra may remember things on
// its own.
//
// *Markdown* mounts the plain-text view with its own editor and autosave, the
// way the Markdown view does for its source.

import contracts from '../generated/contracts.js';
import { getLocale, onLocaleChange, t, tMessage } from '../i18n.js';
import { formatIsoDay } from '../utils/helpers.js';
import { sha256Hex } from './autosave.js';
import { failureReason } from './edit-controls.js';
import { buildSegmentedSwitch } from './mode-switch.js';
import { listTitle, switchRow } from './list-view.js';
import { reviewOf } from './knowledge-review.js';
import { plainTextView } from './plain-text-view.js';
import { selfMemory, switchedOffBefore, useGlobalMemory } from './room-switches.js';

const {
  KNOWLEDGE_REF_KINDS,
  MAX_MEMORY_CHARS,
  MAX_MEMORY_ENTRY_CHARS,
  MEMORY_ORIGINS,
  appendMemoryEntry,
  holdsOtherMemoryText,
  parseMemoryEntries,
  removeMemoryEntryLine,
  WORKSPACE_SETTING_KEYS,
  replaceMemoryEntryLine,
} = contracts;

export const MEMORY_MODES = Object.freeze({ ENTRIES: 'entries', MARKDOWN: 'markdown' });

/** From this share of what is sent along on, the view says how full the memory is. */
const NEARLY_FULL = 0.8;
/** How often a change is made again on a file that keeps changing. */
const MAX_ATTEMPTS = 3;

const TRASH_ICON = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>';
const PLUS_ICON = '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true" focusable="false"><path d="M8 3v10M3 8h10"/></svg>';

/** Runs what nobody waits for; what goes wrong in it is at least said. */
function start(promise) {
  promise.catch((err) => console.warn('The view of a memory failed:', err?.message ?? err));
}

/** The entry a new one is typed into has no line yet. */
const NEW_LINE = -1;

const oneLine = (text) => text.replace(/\s+/g, ' ').trim();

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(className, run) {
  const node = el('button', className);
  node.type = 'button';
  node.addEventListener('click', () => {
    if (node.getAttribute('aria-disabled') !== 'true') run(node);
  });
  return node;
}

export const memoryView = {
  id: 'memory',
  kind: 'editor',

  canHandle({ knowledge }) {
    return knowledge === KNOWLEDGE_REF_KINDS.MEMORY;
  },

  mount(hostEl, context) {
    const { api, knowledge, viewState = null } = context;
    let content = context.content ?? '';
    let mode = MEMORY_MODES.ENTRIES;
    let blocked = context.isEditingBlocked?.() === true;
    let disposed = false;
    /** The entry being typed: `{ line, text, draft }`, `line` NEW_LINE for a new one. Or null. */
    let open = null;
    /** What the last change has to say: `{ text, error, undo, checked }`, or null. */
    let notice = null;
    /** Is this memory sent along? Unknown until main has said so. */
    let sent = null;
    /** What main says of both memories, for the switches of a workspace; null until it is read. */
    let state = null;
    /** What it says of all the knowledge: the review's hints, and a warning. */
    let knowledgeState = null;
    /** Changes run one after the other. */
    let work = Promise.resolve();
    let markdown = null;
    let markdownTools = [];
    let markdownStatus = null;

    const review = reviewOf(context, {
      // An entry is changed where it stands.
      edit: async ({ at }) => {
        const entry = parseMemoryEntries(content).find((candidate) => candidate.line === at.line && candidate.text === at.text);
        if (entry) start(edit(entry));
      },
    });

    const listEl = el('div', 'memory-view');
    listEl.tabIndex = -1;
    const sourceEl = el('div', 'md-source');
    sourceEl.hidden = true;
    // Filled, not replaced, so that a screen reader is listening.
    const noticeEl = el('p', 'memory-view__notice');
    noticeEl.setAttribute('role', 'status');
    const body = el('div', 'memory-view__page');
    listEl.append(body);
    hostEl.append(listEl, sourceEl);

    const status = el('span', 'file-edit-status');
    status.setAttribute('role', 'status');
    status.hidden = true;

    const modeSwitch = buildSegmentedSwitch({
      labelKey: 'fileView.mode.label',
      options: [
        { value: MEMORY_MODES.ENTRIES, labelKey: 'fileView.memory.mode.entries' },
        { value: MEMORY_MODES.MARKDOWN, labelKey: 'fileView.memory.mode.markdown' },
      ],
      selected: mode,
      onChange: (next) => start(requestMode(next)),
    });

    // ── The list ──────────────────────────────────────────────────────────

    /** The list is being drawn anew: the field going away is no leaving it. */
    let drawing = false;
    const area = () => body.querySelector('.memory-entry__input');
    const isDirty = () => Boolean(open) && oneLine(open.draft) !== open.text;

    function render() {
      if (disposed) return;
      const entries = parseMemoryEntries(content);
      const typing = document.activeElement === area() ? [area().selectionStart, area().selectionEnd] : null;
      const held = body.contains(document.activeElement) ? document.activeElement.dataset.focusKey : null;
      const top = listEl.scrollTop;

      const about = el('p', 'memory-view__about');
      about.textContent = aboutText();
      const parts = [listTitle(t(`fileView.memory.title.${knowledge.source}`), context), about];
      if (knowledge.source === 'workspace' && knowledgeState?.memoryCovert?.length) {
        const kinds = knowledgeState.memoryCovert.map((kind) => t(`context.covert.kind.${kind}`)).join(' · ');
        parts.push(el('p', 'memory-view__blocked', `${t('context.covert.title')} ${kinds}`));
      }
      if (blocked) parts.push(el('p', 'memory-view__blocked', t('fileView.edit.blocked')));

      const switches = renderSwitches();
      if (switches) parts.push(...switches, el('h3', 'rule-section__title', t('fileView.memory.own')));
      const ofFile = review.hints.line(review.hints.ofMemoryFile(knowledge.source), { act: reviewed });
      if (ofFile) parts.push(ofFile);
      if (entries.length > 0) {
        const list = el('ul', 'memory-view__list');
        for (const entry of entries) list.append(renderEntry(entry));
        parts.push(list);
      } else if (!open) {
        parts.push(el('p', 'memory-view__empty', t('fileView.memory.empty')));
      }
      parts.push(renderAdd());
      drawNotice();
      parts.push(noticeEl);
      for (const line of footLines()) parts.push(el('p', 'memory-view__foot', line));
      drawing = true;
      body.replaceChildren(...parts);
      drawing = false;
      listEl.scrollTop = top;
      if (typing) focusArea(...typing);
      // A hint that is dealt with is gone: the keyboard stays in the list.
      else if (held) ([...body.querySelectorAll('[data-focus-key]')].find((node) => node.dataset.focusKey === held) || body.querySelector('.memory-view__add'))?.focus({ preventScroll: true });
    }

    /** The switches of this workspace over both memories (#1696). */
    function renderSwitches() {
      if (knowledge.source !== 'workspace' || !state || !context.workspaceRoot) return null;
      const global = state.scopes.find((scope) => scope.scope === 'user');
      const own = state.scopes.find((scope) => scope.scope === 'workspace');
      const items = [
        ...(global ? [useGlobalMemory(context, global)] : []),
        selfMemory(context, state),
        ...(sent === false && own ? [switchedOffBefore(context, {
          key: WORKSPACE_SETTING_KEYS.MEMORY, name: t('fileView.memory.before'), base: own.enabled !== false,
        })] : []),
      ];
      const list = el('ul', 'memory-view__list memory-view__switches');
      list.append(...items.map((item) => switchRow(item, change)));
      return [el('h3', 'rule-section__title', t('fileView.global.switches')), list];
    }

    /** One switch flipped: said if it failed, and everything read anew. */
    async function change(flip, from) {
      const held = from.dataset.focusKey;
      let answer = null;
      try {
        answer = await flip();
      } catch (err) {
        console.warn('A switch of the memory could not be changed:', err?.message ?? err);
      }
      if (answer?.ok) context.changed?.();
      else say({ text: () => t('workspacePage.menu.failed'), error: true });
      await readState();
      // Nothing changed, so nothing was drawn anew: the switch goes back to where it was.
      if (!answer?.ok && mode === MEMORY_MODES.ENTRIES) render();
      if (!disposed) body.querySelector(`[data-focus-key="${held}"]`)?.focus({ preventScroll: true });
    }

    /** What a hint does, or the way back from a change: main writes the file, so it is read anew. */
    async function reviewed(work) {
      const held = body.contains(document.activeElement);
      let answer = null;
      try {
        answer = await work();
      } catch (err) {
        console.warn('A change of the memory failed:', err?.message ?? err);
      }
      await context.reread?.();
      await readState();
      if (disposed) return;
      if (answer?.ok) {
        context.changed?.();
        // Main looks at the files before it takes something back, so the offer
        // may stand while they change.
        say(answer.said ? { text: answer.said, undo: answer.undo && (() => reviewed(answer.undo)), checked: true } : null);
      } else say({ error: true, text: () => (answer?.error && tMessage(answer.error)) || t('workspacePage.menu.failed') });
      // The button that was pressed may be gone: the keyboard stays in the list,
      // unless it went on to something else meanwhile.
      if (held && document.activeElement === document.body) body.querySelector('.memory-view__add')?.focus({ preventScroll: true });
    }

    function aboutText() {
      return t(sent === false ? 'fileView.memory.notSent' : `fileView.memory.sent.${knowledge.source}`);
    }

    /** What the list cannot show, and what no longer goes along. */
    function footLines() {
      const lines = [];
      if (holdsOtherMemoryText(content)) lines.push(t('fileView.memory.more'));
      if (content.length >= NEARLY_FULL * MAX_MEMORY_CHARS) {
        const number = new Intl.NumberFormat(getLocale());
        const used = t('settings.memory.chars', { used: number.format(content.length), max: number.format(MAX_MEMORY_CHARS) });
        lines.push(content.length > MAX_MEMORY_CHARS ? `${used} · ${t('settings.memory.truncated')}` : used);
      }
      return lines;
    }

    function lock(node) {
      if (!blocked) return;
      node.setAttribute('aria-disabled', 'true');
      node.title = t('fileView.edit.blocked');
    }

    function renderEntry(entry) {
      const item = el('li', 'memory-entry');
      item.dataset.line = String(entry.line);
      item.append(el('span', 'memory-entry__date', formatIsoDay(entry.date)));
      const words = el('div', 'memory-entry__words');
      if (open?.line === entry.line) {
        words.append(...renderField(t('fileView.memory.edit.label')));
      } else {
        const text = button('memory-entry__text', () => start(edit(entry)));
        text.textContent = entry.text;
        text.title = t('fileView.memory.edit');
        lock(text);
        words.append(text);
        if (entry.origin === MEMORY_ORIGINS.SELF) words.append(el('span', 'memory-entry__origin', t('settings.memory.origin.self')));
        const hint = review.hints.line(review.hints.ofMemoryEntry(knowledge.source, entry), { act: reviewed });
        if (hint) words.append(hint);
      }
      const remove = button('memory-item__forget', () => start(forget(entry)));
      remove.innerHTML = TRASH_ICON;
      remove.setAttribute('aria-label', t('fileView.memory.delete.label', { text: entry.text }));
      remove.title = t('fileView.memory.delete');
      lock(remove);
      item.append(words, remove);
      return item;
    }

    function renderAdd() {
      if (open?.line === NEW_LINE) {
        const field = el('div', 'memory-entry memory-entry--new');
        const words = el('div', 'memory-entry__words');
        words.append(...renderField(t('fileView.memory.add.label')));
        field.append(el('span', 'memory-entry__date'), words);
        return field;
      }
      const add = button('memory-view__add', () => start(edit({ line: NEW_LINE, text: '' })));
      add.innerHTML = PLUS_ICON;
      add.append(el('span', '', t('fileView.memory.add')));
      lock(add);
      return add;
    }

    /** The field an entry is typed in. Enter saves, since an entry is one line of the file. */
    function renderField(label) {
      const input = el('textarea', 'memory-entry__input');
      input.rows = 1;
      input.value = open.draft;
      input.maxLength = MAX_MEMORY_ENTRY_CHARS;
      input.setAttribute('aria-label', label);
      const hint = el('span', 'memory-entry__hint', t('fileView.memory.keys'));
      hint.id = 'memory-entry-hint';
      input.setAttribute('aria-describedby', hint.id);
      input.addEventListener('input', () => {
        if (!open) return;
        open.draft = input.value;
        context.setDirty(isDirty());
      });
      input.addEventListener('keydown', (event) => {
        if (event.isComposing) return;
        const save = (event.key === 'Enter' && !event.shiftKey) || ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's');
        if (!save && event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        if (save) start(commit({ keyboard: true }));
        else cancel();
      });
      input.addEventListener('blur', () => {
        // Another window took the keyboard, or the list is drawn anew: the field is still in use.
        if (drawing || document.activeElement === input) return;
        start(commit());
      });
      return [input, hint];
    }

    function focusArea(start, end) {
      const input = area();
      if (!input) return;
      input.focus({ preventScroll: true });
      input.setSelectionRange(start ?? input.value.length, end ?? start ?? input.value.length);
    }

    /** The keyboard on an entry, by the line it stands in, or on the way to a new one. */
    function focusEntry(line, selector = '.memory-entry__text') {
      const target = body.querySelector(`[data-line="${line}"] ${selector}`) || body.querySelector('.memory-view__add') || listEl;
      target.focus({ preventScroll: true });
      target.scrollIntoView?.({ block: 'nearest' });
    }

    // A press on one of the view's buttons leaves the keyboard in the field:
    // saving on blur would draw the list anew between press and click, and the
    // click would go nowhere. The buttons save it themselves.
    body.addEventListener('mousedown', (event) => {
      if (open && event.target.closest('button')) event.preventDefault();
    });

    // ── What the last change has to say ───────────────────────────────────

    function say(next) {
      notice = next;
      drawNotice();
    }

    function drawNotice() {
      noticeEl.replaceChildren();
      noticeEl.classList.toggle('is-error', notice?.error === true);
      if (!notice) return;
      noticeEl.append(el('span', '', notice.text()));
      if (!notice.undo) return;
      const undo = button('memory-view__link', () => start(notice.undo()));
      undo.textContent = t('fileView.memory.undo');
      noticeEl.append(' ', undo);
    }

    /** 'saving', 'saved' or 'failed' after the name of the file, or nothing. */
    function showStatus(state) {
      status.hidden = !state;
      status.textContent = state ? t(`fileView.edit.state.${state}`) : '';
      status.dataset.state = state || '';
    }

    // ── Changes ───────────────────────────────────────────────────────────

    /**
     * Writes `change(text)`, the file's text with the change in it, or null
     * where there is nothing to change any more. Answers 'ok', 'gone', or
     * `{ failed: reason }`; `content` is then what the file is known to hold.
     */
    function apply(change) {
      const run = work.then(async () => {
        showStatus('saving');
        for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
          const next = change(content);
          if (next === null) return 'gone';
          if (next === content) return 'ok';
          const written = await context.writeFile(next, { baseHash: await sha256Hex(content) });
          if (written?.ok) {
            content = next;
            return 'ok';
          }
          if (!written?.conflict) return { failed: written?.reason || 'failed' };
          const read = await context.readFile();
          if (!read || read.error) return { failed: read?.reason || 'failed' };
          content = read.content;
        }
        return { failed: 'failed' };
      }).catch((err) => {
        console.warn('A memory could not be changed:', err?.message ?? err);
        return { failed: 'failed' };
      }).then((answer) => {
        if (!disposed) showStatus(answer === 'ok' ? 'saved' : answer === 'gone' ? null : 'failed');
        return answer;
      });
      work = run;
      return run;
    }

    const failure = (reason) => ({ error: true, text: () => t('fileView.edit.failed', { reason: failureReason(reason) }) });

    async function edit(entry) {
      if (blocked || !(await commit())) return;
      if (disposed || blocked) return;
      // Saving the one before may have moved it.
      const line = entry.line === NEW_LINE ? NEW_LINE : lineOf(entry);
      if (line === null) return;
      say(null);
      open = { line, text: entry.text, draft: entry.text };
      render();
      focusArea();
      area()?.scrollIntoView?.({ block: 'nearest' });
    }

    /** Where an entry stands now, or null when it is gone. */
    function lineOf({ line, text }) {
      const same = parseMemoryEntries(content).filter((entry) => entry.text === text);
      return (same.find((entry) => entry.line === line) || same[0])?.line ?? null;
    }

    function cancel() {
      const { line } = open;
      open = null;
      context.setDirty(false);
      render();
      focusEntry(line);
    }

    /** The save under way: leaving the field and a button pressed ask for the same one. */
    let committing = null;

    /**
     * Saves what is being typed and closes the field; true when nothing is
     * left unsaved. An emptied field changes nothing: deleting has its button.
     */
    function commit({ keyboard = false } = {}) {
      if (!open) return Promise.resolve(true);
      committing ||= commitNow(keyboard).finally(() => { committing = null; });
      return committing;
    }

    async function commitNow(keyboard) {
      const session = open;
      const draft = oneLine(session.draft);
      let answer = 'ok';
      if (draft && draft !== session.text) {
        answer = await apply(session.line === NEW_LINE
          ? (text) => appendMemoryEntry(text, { text: draft, scope: knowledge.source, locale: getLocale() })
          : (text) => {
            const { text: next, replaced } = replaceMemoryEntryLine(text, session.line, session.text, draft);
            return replaced ? next : null;
          });
      }
      if (disposed) return answer === 'ok';
      if (answer === 'ok') {
        // Typed on while it was saving: the field stays, about what is saved now.
        if (open === session && draft && oneLine(session.draft) !== draft) {
          open = { ...session, line: session.line === NEW_LINE ? parseMemoryEntries(content).at(-1).line : session.line, text: draft };
          context.setDirty(true);
          render();
          return false;
        }
        const { line } = session;
        open = null;
        say(null);
        context.setDirty(false);
        render();
        if (keyboard) focusEntry(line);
        return true;
      }
      if (answer === 'gone') {
        open = { line: NEW_LINE, text: '', draft: session.draft };
        say({ error: true, text: () => t('fileView.memory.gone') });
      } else {
        say(failure(answer.failed));
      }
      context.setDirty(true);
      render();
      if (keyboard) focusArea();
      return false;
    }

    async function forget(entry) {
      // Deleted while it is typed in: what was typed goes with it.
      if (open?.line === entry.line) {
        open = null;
        context.setDirty(false);
      } else if (!(await commit())) return;
      if (disposed || blocked) return;
      const before = parseMemoryEntries(content);
      const at = before.findIndex((other) => other.line === lineOf(entry));
      let whole = '';
      const answer = await apply((text) => {
        whole = text;
        const { text: next, removed } = removeMemoryEntryLine(text, entry.line, entry.text);
        return removed ? next : null;
      });
      if (disposed) return;
      const left = content;
      if (answer === 'ok') {
        say({
          text: () => t('fileView.memory.deleted'),
          undo: async () => {
            // Only what this deletion left is taken back; anything written since stays.
            const back = await apply((text) => (text === left ? whole : null));
            say(back === 'ok' ? null : back === 'gone' ? { error: true, text: () => t('fileView.memory.undo.gone') } : failure(back.failed));
            render();
            if (back === 'ok') focusEntry(entry.line);
          },
        });
      } else if (answer === 'gone') say({ text: () => t('settings.memory.forget.notFound') });
      else say(failure(answer.failed));
      render();
      const now = parseMemoryEntries(content);
      focusEntry((now[at] || now[at - 1])?.line, '.memory-item__forget');
    }

    // ── Entries or Markdown ───────────────────────────────────────────────

    function showTools() {
      const entries = mode === MEMORY_MODES.ENTRIES;
      context.setTools([modeSwitch.element, ...(entries ? [] : markdownTools)]);
      context.setStatus?.(entries ? status : markdownStatus);
      // The size of the file is of interest where the file is on show.
      context.setMeta({ hidden: entries });
    }

    /** The host's context for the editor of the whole text; what it writes or reads is this view's text too. */
    function markdownContext(state) {
      return {
        ...context,
        content,
        viewState: state,
        setTools: (nodes) => {
          markdownTools = nodes ?? [];
          showTools();
        },
        setStatus: (node) => {
          markdownStatus = node ?? null;
          showTools();
        },
        writeFile: async (text, options) => {
          const written = await context.writeFile(text, options);
          if (written?.ok) content = text;
          return written;
        },
        readFile: async () => {
          const read = await context.readFile();
          if (read && !read.error) content = read.content;
          return read;
        },
      };
    }

    function setMode(next, state = null) {
      if (next === mode || disposed) return;
      mode = next;
      modeSwitch.select(mode);
      const entries = mode === MEMORY_MODES.ENTRIES;
      if (entries) {
        // Mounted anew each time: it starts from the text as the list left it.
        markdown?.unmount();
        markdown = null;
        markdownTools = [];
        markdownStatus = null;
        sourceEl.replaceChildren();
        render();
      } else {
        say(null);
        showStatus(null);
        markdown = plainTextView.mount(sourceEl, markdownContext(state));
        if (blocked) markdown.setEditingBlocked(true);
      }
      listEl.hidden = !entries;
      sourceEl.hidden = entries;
      showTools();
    }

    /** A switch the user asked for: what is being typed is saved first, and stays on show when it cannot be. */
    async function requestMode(next) {
      if (next === mode) return;
      const from = mode;
      const settled = from === MEMORY_MODES.ENTRIES ? await commit() : await markdown.leaveEditing();
      if (disposed || mode !== from) return;
      if (!settled) {
        modeSwitch.select(from);
        return;
      }
      setMode(next);
    }

    /** Whether it goes along, and the workspace's switches, are settings, not in the file. */
    async function readState() {
      const read = async (what, call) => {
        try {
          return await call();
        } catch (err) {
          console.warn(`${what} could not be read:`, err?.message ?? err);
          return null;
        }
      };
      const [answer, all] = await Promise.all([
        read('Whether the memory is sent along', async () => api.getMemory?.()),
        read('What the review says of the memory', async () => api.getKnowledgeState?.()),
      ]);
      const scope = answer?.scopes?.find((candidate) => candidate.scope === knowledge.source);
      if (disposed || !scope) return;
      const drawn = () => JSON.stringify([sent, state?.selfEnabledHere, state?.scopes, knowledgeState?.hints, knowledgeState?.memoryCovert]);
      const before = drawn();
      state = answer;
      knowledgeState = all;
      review.hints.set(all);
      // A global memory is there for whoever uses it: only the workspace says whether it does.
      sent = knowledge.source === 'workspace' ? (scope.enabledHere ?? scope.enabled) !== false : scope.enabled !== false;
      // Drawn anew while an entry is typed, the field keeps what is in it.
      if (drawn() !== before && mode === MEMORY_MODES.ENTRIES) render();
    }

    render();
    showTools();
    start(readState());
    if (viewState?.mode === MEMORY_MODES.MARKDOWN) setMode(MEMORY_MODES.MARKDOWN, viewState.source);
    else if (viewState) listEl.scrollTop = Number(viewState.top) || 0;

    const stopFollowingLocale = onLocaleChange(() => {
      modeSwitch.applyLabels();
      if (status.dataset.state) showStatus(status.dataset.state);
      if (mode === MEMORY_MODES.ENTRIES) render();
    });

    return {
      update({ content: next }) {
        content = next ?? '';
        markdown?.update({ content });
        start(readState());
        if (mode !== MEMORY_MODES.ENTRIES) return;
        if (open && open.line !== NEW_LINE) {
          const line = lineOf(open);
          if (line === null && isDirty()) say({ error: true, text: () => t('fileView.memory.gone') });
          open = line !== null ? { ...open, line } : isDirty() ? { line: NEW_LINE, text: '', draft: open.draft } : null;
        }
        // An undo would bring back a file that is no more.
        if (notice?.undo && !notice.checked) say(null);
        render();
      },
      revalidate: readState,
      async save() {
        return mode === MEMORY_MODES.ENTRIES ? commit() : markdown.save();
      },
      setEditingBlocked(next) {
        blocked = Boolean(next);
        markdown?.setEditingBlocked(blocked);
        if (mode !== MEMORY_MODES.ENTRIES) return;
        if (blocked && open) start(commit().then(() => render()));
        render();
      },
      command(name) {
        if (name !== 'toggle-source') return false;
        start(requestMode(mode === MEMORY_MODES.ENTRIES ? MEMORY_MODES.MARKDOWN : MEMORY_MODES.ENTRIES));
        return true;
      },
      viewState: () => ({ mode, top: listEl.scrollTop, source: markdown?.viewState() ?? null }),
      unmount() {
        disposed = true;
        stopFollowingLocale();
        markdown?.unmount();
      },
    };
  },
};
