import { buildApprovalCardView,
  buildKnowledgeChangeCardView, describeKnowledgeChangeOutcome, describeApprovalOutcome,
  buildRememberView, rememberState } from '../utils/tool-approval-view.js';
import {
  buildSandboxCardView, describeSandboxOutcome, describeLiveRun, describeLiveWaited, sandboxAnswerRecorded,
  describeWorkspaceKeep,
} from '../utils/sandbox-approval-view.js';
import { SANDBOX_SETTINGS_EVENT } from '../chat/sandboxBlocked.js';
import { buildConfigProposalCardView, describeConfigProposalOutcome } from '../utils/config-proposal-view.js';
import { buildOffHereCardView, describeOffHereOutcome, undoOfOffHere } from '../utils/off-here-view.js';
import { applyMenuItem } from '../utils/workspace-changes.js';
import { switchOnInFolder } from '../utils/skill-switch.js';
import { buildOffHereCard, buildOffHereUndo, offHereName } from './OffHereCard.js';
import contracts from '../generated/contracts.js';
import { createToolApprovalQueue, APPROVAL_ENTRY_STATES } from '../utils/tool-approval-queue.js';
import { APP_LOCALES, onLocaleChange, t, tMessage } from '../i18n.js';
import { invokeErrorDetail } from '../utils/invoke-error.js';
import { isCancelledResult } from '../state/tool-permissions.js';
import { buildAnsweredOnTag } from '../chat/messageOrigin.js';
import { turnGroupsOf } from '../chat/turnGroups.js';

const { APPROVAL_RESPONSES } = contracts;

const CHEVRON_HTML =
  '<svg class="chat-approval-card__chevron" viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3.5 10.5 8 6 12.5"/></svg>';

/**
 * Bestätigungskarte im Chat (Issue #67, Konzept §4/§6).
 *
 * Der Main-Prozess schickt nach `subscribeToolApprovals()` je Rückfrage ein
 * validiertes DTO; die Karte zeigt es als Daten (Pfade, Vorschau, Grund) und
 * meldet genau eine Entscheidung zurück. Sie trifft keine Rechteentscheidung
 * und kennt keine Argumente – ausgeführt wird der Plan des Main, nicht der
 * Text der Karte.
 *
 * Verhalten (Konzept §6): kein Zeitlimit, kein initialer Fokus auf Erlauben,
 * kein globaler Enter-Shortcut; Esc lehnt die älteste offene Anfrage ab,
 * sofern kein Menü oder Dialog offen ist. Fokus- und Fensterwechsel bestätigen
 * nichts. Verfall durch den Main (Abbruch, Kontext-/Regelwechsel) macht die
 * Aktionen unwirksam und zeigt den Grund; verspätete oder doppelte Antworten
 * werden lokal abgefangen und vom Main ohnehin verworfen.
 */
export function initToolApprovalCards({
  api,
  appStore,
  onPendingChanged = () => {},
  onOpenSandboxSettings = null,
  // Program allowances (#408): home folder for `~` paths, the way to the list.
  getHomeDir = () => '',
  onOpenAllowanceSettings = null,
  // The title of a chat, for the notification about its card (#792, step 5).
  getChatTitle = () => '',
  // A skill was switched on for the workspace on its card (#1708).
  onSkillSwitched = () => {},
}) {
  const chatMessagesEl = document.getElementById('chat-messages');
  const queue = createToolApprovalQueue();
  const readHomeDir = () => {
    try {
      return getHomeDir() || '';
    } catch {
      return '';
    }
  };
  /** requestId → card element, of the running turn and of earlier turns of the chats still kept. */
  const cards = new Map();
  /**
   * Chat → the message of its current run (a store object, so it survives a
   * rebuild of the list). One per chat since #320: a run in the background
   * collects its cards until its chat is on screen again. A card takes the
   * message it arrived in as its own (`entry.owner`) and keeps it when the
   * next run begins, so a decided card stays where it was asked.
   */
  const owners = new Map();

  /** The chat a request belongs to — fixed when it arrives (`onRequest`). */
  function chatOf(entry) {
    return entry?.chatId ?? (entry?.dto?.chatId || null);
  }

  function isOnScreen(entry) {
    return chatOf(entry) === (appStore.currentChatId || null);
  }

  /** Which chats have a card waiting for an answer — for the history column. */
  function pendingChatIds() {
    return new Set(queue.pending().map(chatOf));
  }

  let lastPendingSignature = '';
  function notifyPendingChanged() {
    const signature = [...pendingChatIds()].sort().join('\n');
    if (signature === lastPendingSignature) return;
    lastPendingSignature = signature;
    try {
      onPendingChanged();
    } catch {
      /* the history column is a view; it must not break the card */
    }
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function code(text, lang) {
    const node = el('code', 'chat-approval-card__code', text);
    if (lang) node.lang = lang;
    return node;
  }

  function domId(requestId, suffix) {
    return `approval-${String(requestId).replace(/[^a-zA-Z0-9_-]/g, '')}-${suffix}`;
  }

  /** Der Lauf wurde lokal abgebrochen (Stopp-Taste) – dann heißt Verfall „abgebrochen“. */
  function runAborted(entry) {
    return appStore.chatRuns?.get(chatOf(entry))?.aborted === true;
  }

  /**
   * The box for the cards of `group` (#1488): a group that is no longer the
   * answer's last keeps its cards under its own steps; the last group's box
   * sits under the answer's log, before its text.
   */
  function ensureContainer(bubble, group = null) {
    if (!bubble) return null;
    const segment = Number.isInteger(group)
      ? bubble.querySelector(`:scope > .chat-turn-history > .chat-turn-segment[data-turn-group="${group}"]`)
      : null;
    if (segment) {
      let box = segment.querySelector(':scope > .chat-approval-cards');
      if (!box) {
        box = el('div', 'chat-approval-cards');
        segment.appendChild(box);
      }
      return box;
    }
    let box = bubble.querySelector(':scope > .chat-approval-cards');
    if (!box) {
      box = el('div', 'chat-approval-cards');
      const anchor = bubble.querySelector(':scope > .chat-md-streaming, :scope > .chat-md');
      if (anchor) bubble.insertBefore(box, anchor);
      else bubble.appendChild(box);
    }
    return box;
  }

  function currentContainer() {
    const bubble = chatMessagesEl?.querySelector('.chat-msg.assistant:last-of-type');
    return ensureContainer(bubble);
  }

  /** The domains an isolated run may reach, one code chip each (#329). */
  function buildDomainList(isolation) {
    if (isolation.domains.length === 0) return isolation.networkNone;
    const list = el('span', 'chat-approval-card__domains');
    for (const domain of isolation.domains) list.appendChild(code(domain, APP_LOCALES.EN));
    return list;
  }

  function fact(dl, term, valueNode) {
    const row = el('div', 'chat-approval-card__fact');
    row.appendChild(el('dt', null, term));
    const dd = el('dd');
    if (typeof valueNode === 'string') dd.textContent = valueNode;
    else dd.appendChild(valueNode);
    row.appendChild(dd);
    dl.appendChild(row);
  }

  function buildTargetList(view) {
    const list = el('ul', 'chat-approval-card__targets');
    for (const target of view.targets) {
      const li = el('li');
      li.appendChild(el('span', 'chat-approval-card__target-kind', target.kindLabel));
      li.appendChild(code(target.path || t('approval.target.noPath')));
      if (target.sensitive) {
        const badge = el('span', 'chat-approval-card__badge', t('approval.badge.sensitive'));
        badge.title = t('approval.badge.sensitive.title');
        li.appendChild(badge);
      }
      // The sensitivity already has its own badge; the note would repeat it.
      const sensitiveNote = t('approval.note.sensitive');
      const notes = target.notes.filter((n) => !n.startsWith(sensitiveNote));
      if (notes.length > 0) li.appendChild(el('span', 'chat-approval-card__target-note', notes.join(' · ')));
      list.appendChild(li);
    }
    if (view.targets.length === 0) {
      list.appendChild(el('li', 'chat-approval-card__target-note', t('approval.target.none')));
    }
    return list;
  }

  function buildPreview(view) {
    const preview = view.preview;
    if (!preview) return null;
    const details = el('details', 'chat-approval-card__preview');
    // Open from the start: the preview is what is being approved — the
    // command, the source, the change. Having to unfold it first invites
    // approving without reading, and since "always allow this command"
    // (#121) that costs more than one call. Long previews stay height-limited.
    details.open = true;
    const summary = el('summary', null, preview.summary);
    details.appendChild(summary);
    const notes = [preview.truncatedNote, preview.maskedNote].filter(Boolean);
    if (notes.length > 0) details.appendChild(el('p', 'chat-approval-card__preview-note', notes.join(' ')));
    const pre = el('pre', 'chat-approval-card__preview-text chat-approval-card__preview-text--clamped');
    pre.dataset.kind = preview.kind;
    pre.textContent = preview.text;
    details.appendChild(pre);
    // Standard input and arguments below the source (#551), each under its
    // own label and limited in height like the source.
    const pres = [pre];
    for (const block of preview.blocks || []) {
      details.appendChild(el('p', 'chat-approval-card__preview-label', block.label));
      const blockPre = el('pre', 'chat-approval-card__preview-text chat-approval-card__preview-text--clamped');
      blockPre.dataset.kind = block.id;
      blockPre.setAttribute('aria-label', block.label);
      blockPre.textContent = block.text;
      details.appendChild(blockPre);
      pres.push(blockPre);
    }
    // Long previews are height-limited at first; "show in full" lifts the
    // limit. The text stays the same — masked stays masked.
    const expand = el('button', 'chat-approval-card__preview-toggle', t('approval.preview.expand'));
    expand.type = 'button';
    expand.setAttribute('aria-expanded', 'false');
    expand.addEventListener('click', () => {
      const clamped = !pre.classList.contains('chat-approval-card__preview-text--clamped');
      for (const item of pres) item.classList.toggle('chat-approval-card__preview-text--clamped', clamped);
      expand.textContent = clamped ? t('approval.preview.expand') : t('approval.preview.collapse');
      expand.setAttribute('aria-expanded', clamped ? 'false' : 'true');
    });
    details.appendChild(expand);
    // With the preview open from the start, "show in full" under a one-line
    // command would be noise: it only appears when the text really runs past
    // the limit. Measured, not guessed — wrapping depends on the width, and a
    // card for a chat in the background is laid out only once it is mounted,
    // which is when the observer first reports. Once expanded, the button
    // stays, so the preview can be folded back.
    if (typeof ResizeObserver === 'function') {
      const syncToggle = () => {
        if (!pre.classList.contains('chat-approval-card__preview-text--clamped')) return;
        expand.hidden = pres.every((item) => item.scrollHeight <= item.clientHeight + 1);
      };
      const observer = new ResizeObserver(syncToggle);
      for (const item of pres) observer.observe(item);
      observer.observe(details);
    }
    return details;
  }

  function buildActions(view, requestId) {
    const actions = el('div', 'chat-approval-card__actions');
    const hintId = domId(requestId, 'session-hint');
    for (const key of view.actionOrder) {
      const action = view.actions[key];
      // A removal (#1495) is destructive: black instead of blue.
      const button = el('button', key === 'once' ? (action.destructive ? 'btn-destructive' : 'btn-primary') : 'btn-secondary', action.label);
      button.type = 'button';
      button.dataset.response = action.response;
      if (action.switchOnHere) button.dataset.switchOnHere = '';
      button.disabled = !action.enabled;
      // The middle button — "for this session", or "always" on a command
      // card (#121) — carries the hint below the buttons.
      if ((key === 'session' || key === 'always') && action.hint) {
        button.setAttribute('aria-describedby', hintId);
        button.title = action.hint;
      }
      actions.appendChild(button);
    }
    return { actions, hintId };
  }

  /**
   * The answer that lasts (#1685), apart from the two about this one call: it
   * refuses the call and sets the server to *Read only* in the workspace, and
   * says so before the click.
   */
  function buildReadOnlyAnswer(readOnly, requestId) {
    const box = el('div', 'chat-approval-card__lasting');
    const legend = el('p', 'chat-approval-card__lasting-legend', readOnly.legend);
    legend.id = domId(requestId, 'lasting');
    box.setAttribute('role', 'group');
    box.setAttribute('aria-labelledby', legend.id);
    const button = el('button', 'btn-secondary', readOnly.label);
    button.type = 'button';
    button.dataset.response = APPROVAL_RESPONSES.DENY;
    button.dataset.readOnlyHere = '';
    const effect = el('p', 'chat-approval-card__hint', readOnly.effect);
    effect.id = domId(requestId, 'lasting-effect');
    button.setAttribute('aria-describedby', effect.id);
    button.addEventListener('click', () => {
      if (button.disabled) return;
      respond(requestId, APPROVAL_RESPONSES.DENY, { readOnlyHere: true })
        .catch((error) => console.warn('[approval] the answer could not be given:', error?.message ?? error));
    });
    box.append(legend, button, effect);
    return box;
  }

  /**
   * The headline as a sentence with two slots. `template` still carries
   * `{target}` and `{tool}` so that the path and the tool name can be rendered
   * as code — wherever the language puts them (#290). The order is the
   * catalogue's business, not this component's.
   */
  function appendHeadline(node, headline) {
    const slots = {
      '{target}': () => code(headline.targetLabel),
      '{tool}': () => code(headline.tool || t('tools.line.generic.fallbackName'), APP_LOCALES.EN),
    };
    for (const part of headline.template.split(/(\{target\}|\{tool\})/)) {
      if (!part) continue;
      const slot = slots[part];
      if (slot) node.appendChild(slot());
      else node.append(part);
    }
  }

  /**
   * The view of a card: a proposal for the chat (#774), the sandbox card
   * (#792), or the card before a call or for its output.
   */
  function viewOf(dto) {
    if (dto?.checkpoint === 'config') return buildOffHereCardView(dto) || buildConfigProposalCardView(dto);
    const homeDir = readHomeDir();
    if (dto?.checkpoint === 'knowledge') return buildKnowledgeChangeCardView(dto, { homeDir });
    return buildSandboxCardView(dto, { homeDir }) || buildApprovalCardView(dto, { homeDir });
  }

  /** One group of radio rows; the first option is chosen. */
  function radioGroup(requestId, name, legend, options) {
    const fieldset = el('fieldset', 'chat-approval-card__choice');
    fieldset.appendChild(el('legend', 'chat-approval-card__choice-legend', legend));
    options.forEach((option, i) => {
      const label = el('label', 'chat-approval-card__option');
      const input = el('input');
      input.type = 'radio';
      input.name = domId(requestId, name);
      input.value = option.value;
      input.checked = i === 0;
      label.appendChild(input);
      const text = el('span', 'chat-approval-card__option-text');
      if (option.code) text.appendChild(code(option.label));
      else text.append(option.label);
      if (option.hint) text.appendChild(el('span', 'chat-approval-card__option-hint', option.hint));
      label.appendChild(text);
      fieldset.appendChild(label);
    });
    return fieldset;
  }

  /**
   * Live sandbox cards (#792) whose waiting time is kept current: card →
   * redraw. One clock for all of them, running only while one of them is
   * open — a card leaves when it is decided, replaced (a language change) or
   * forgotten with its chat.
   */
  const ticking = new Map();
  let ticker = null;

  function syncTicker() {
    const current = new Set(cards.values());
    for (const card of [...ticking.keys()]) {
      if (card.dataset.state !== 'pending' || !current.has(card)) ticking.delete(card);
    }
    if (ticking.size === 0) {
      clearInterval(ticker);
      ticker = null;
      return;
    }
    if (ticker) return;
    ticker = setInterval(() => {
      for (const redraw of ticking.values()) redraw();
      syncTicker();
    }, 1000);
    // In the app the window owns it; under Node (the tests) it must not hold the process.
    ticker?.unref?.();
  }

  /**
   * How long the connection of a live sandbox card has waited (#792). The
   * time counts from when main asked, not from when the card was drawn — a
   * card for a chat in the background, or one rebuilt for a language change,
   * shows the same time.
   */
  function tickWaiting(card, entry, view, node) {
    const since = Number.isFinite(entry.receivedAt) ? entry.receivedAt : Date.now();
    const redraw = () => {
      if (card.dataset.state !== 'pending') return;
      const text = describeLiveRun(view.waitedMs + (Date.now() - since));
      if (node.textContent !== text) node.textContent = text;
    };
    redraw();
    ticking.set(card, redraw);
  }

  /**
   * The sandbox card (#792): what the run was refused, how it went, what it
   * reported; which path or host to open — exactly the blocked one, one
   * folder up, every host of the domain — and for how long. "Allow and run
   * again" answers once or for the session, as the duration says; Esc
   * denies, like on every card. The card about a connection that waits while
   * the command runs (`view.live`) says how long it has waited and which
   * hosts are open already, and its "Allow connection" lets the command
   * carry on instead of running it again.
   */
  function buildSandboxCard(entry, view) {
    const requestId = entry.dto.requestId;
    const card = el('section', 'chat-approval-card chat-approval-card--sandbox');
    card.dataset.requestId = requestId;
    card.dataset.state = 'pending';
    card.setAttribute('role', 'group');
    card.setAttribute('aria-labelledby', domId(requestId, 'title'));
    card.setAttribute('aria-describedby', `${domId(requestId, 'badge')} ${domId(requestId, 'headline')}`);
    card.tabIndex = -1;

    const row = el('div', 'chat-approval-card__title-row');
    const title = el('h3', 'chat-approval-card__title', view.title);
    title.id = domId(requestId, 'title');
    const badge = el('span', 'chat-approval-card__badge', view.badge);
    badge.id = domId(requestId, 'badge');
    row.append(title, badge);
    card.appendChild(row);

    const headline = el('p', 'chat-approval-card__headline');
    headline.id = domId(requestId, 'headline');
    for (const part of view.headline.template.split(/(\{command\}|\{host\}|\{tool\})/)) {
      if (part === '{command}') headline.appendChild(code(view.headline.command));
      else if (part === '{host}') headline.appendChild(code(view.headline.host, APP_LOCALES.EN));
      else if (part === '{tool}') headline.appendChild(code(view.headline.tool, APP_LOCALES.EN));
      else if (part) headline.append(part);
    }
    card.appendChild(headline);

    const facts = el('dl', 'chat-approval-card__facts');
    const blocked = el('ul', 'chat-approval-card__blocked');
    for (const item of view.entries) {
      const li = el('li');
      li.appendChild(el('span', 'chat-approval-card__blocked-kind', item.kindLabel));
      const target = code(item.target);
      if (item.title !== item.target) target.title = item.title;
      li.appendChild(target);
      if (item.detail) li.appendChild(el('span', 'chat-approval-card__blocked-detail', item.detail));
      blocked.appendChild(li);
    }
    // Before a call (#792, step 4) nothing was blocked yet: it is the call's target.
    fact(facts, t(view.before ? 'approval.sandbox.fact.target' : 'approval.sandbox.fact.blocked'), blocked);
    if (view.others.length) {
      const others = el('ul', 'chat-approval-card__blocked');
      for (const other of view.others) {
        const li = el('li');
        li.appendChild(el('span', 'chat-approval-card__blocked-kind', other.kindLabel));
        li.appendChild(code(other.target));
        li.appendChild(el('span', 'chat-approval-card__blocked-detail', t('approval.sandbox.others.note')));
        others.appendChild(li);
      }
      fact(facts, t('approval.sandbox.fact.others'), others);
    }
    if (view.command) fact(facts, t('approval.sandbox.fact.command'), code(view.command));
    if (!view.before) {
      const run = el('span', 'chat-approval-card__run', view.run);
      fact(facts, t('approval.sandbox.fact.run'), run);
      if (view.live) tickWaiting(card, entry, view, run);
    }
    if (view.domains.length) {
      const open = el('span', 'chat-approval-card__domains');
      for (const domain of view.domains) open.appendChild(code(domain, APP_LOCALES.EN));
      fact(facts, t('approval.sandbox.fact.open'), open);
    }
    fact(facts, t('approval.fact.reason'), view.reason);
    if (view.note) fact(facts, t('approval.sandbox.fact.note'), view.note);
    card.appendChild(facts);

    // Before a call nothing has run: the preview of what a write would do,
    // as on the card it stands in for, and no output or sandbox line.
    if (view.before) {
      const accessView = buildApprovalCardView(entry.dto, { homeDir: readHomeDir() });
      const preview = accessView?.preview ? buildPreview(accessView) : null;
      if (preview) card.appendChild(preview);
    } else {
      appendReports(card, view);
    }

    appendChoices(card, requestId, view);
    if (view.warning) card.appendChild(el('p', 'chat-approval-card__warning', view.warning));

    const { actions } = buildActions(view, requestId);
    card.appendChild(actions);
    const status = el('p', 'chat-approval-card__status', t('approval.status.waiting'));
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    card.appendChild(status);
    return finishSandboxCard(card, requestId, view, actions);
  }

  /** What the command reported, and the raw sandbox lines, folded. */
  function appendReports(card, view) {
    const output = el('details', 'chat-approval-card__preview chat-approval-card__report');
    output.open = true;
    output.appendChild(el('summary', null, view.outputLabel));
    // A report that scrolls takes the keyboard too.
    const scrolling = (text) => {
      const pre = el('pre', 'chat-approval-card__preview-text', text);
      pre.tabIndex = 0;
      return pre;
    };
    output.appendChild(view.output
      ? scrolling(view.output)
      : el('p', 'chat-approval-card__report-empty', view.outputEmpty));
    card.appendChild(output);
    if (view.raw) {
      const raw = el('details', 'chat-approval-card__preview chat-approval-card__report');
      raw.appendChild(el('summary', null, t('toolLog.sandbox.raw')));
      raw.appendChild(scrolling(view.raw));
      card.appendChild(raw);
    }
  }

  /** Which path or host to open per resource, and for how long. */
  function appendChoices(card, requestId, view) {
    view.entries.forEach((item, i) => {
      if (item.options.length < 2) return;
      // The path in the legend only tells several resources apart; for one,
      // it stands right below as the first option.
      const legend = view.entries.length > 1 ? `${item.legend} ${item.target}` : item.legend;
      card.appendChild(radioGroup(requestId, `scope-${i}`, legend, item.options.map((option) => ({ ...option, code: true }))));
    });
    if (view.durations.length) card.appendChild(radioGroup(requestId, 'duration', t('approval.sandbox.duration.legend'), view.durations));
    if (view.keep) appendKeepNote(card, requestId, view);
    if (view.shareable) appendSetupListTick(card, requestId, view);
  }

  /**
   * *Also add to the setup list* (#1584, concept section 6): under "Always
   * for this workspace", shown while that duration is picked. Granting and
   * sharing stay two decisions, so it starts unticked. A list names folders,
   * not single files: with a file picked above, the tick waits and says why.
   */
  function appendSetupListTick(card, requestId, view) {
    const box = el('label', 'modal-checkbox chat-approval-card__share');
    box.id = domId(requestId, 'share');
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.name = domId(requestId, 'share-input');
    const words = el('span', 'chat-approval-card__share-text');
    const hint = el('span', 'chat-approval-card__share-hint');
    words.append(el('span', null, t('approval.sandbox.share.label')), ' ', hint);
    box.append(input, words);
    const picked = (name) => [...card.querySelectorAll(`input[name="${domId(requestId, name)}"]`)].find((radio) => radio.checked)?.value;
    const sync = () => {
      box.hidden = picked('duration') !== 'workspace';
      const files = Array.isArray(view.shareFiles) ? view.shareFiles : [];
      const file = view.entries.some((item, i) => files[i] && (picked(`scope-${i}`) || item.options[0]?.value) === files[i]);
      input.disabled = file;
      box.classList.toggle('chat-approval-card__share--waiting', file);
      hint.textContent = t(file ? 'approval.sandbox.share.fileHint' : 'approval.sandbox.share.hint');
    };
    card.appendChild(box);
    card.addEventListener('change', (e) => {
      if (e.target?.matches?.('input[type="radio"]')) sync();
    });
    sync();
  }

  /**
   * What "for this workspace" keeps, and where (#1471): a note under the
   * durations, shown while that duration is picked and kept current with the
   * chosen paths and hosts. The workspace option points to it.
   */
  function appendKeepNote(card, requestId, view) {
    const note = el('div', 'chat-approval-card__keep');
    note.id = domId(requestId, 'keep');
    note.hidden = true;
    // Read from the inputs themselves: a `:checked` query here would be the
    // same selector the answer reads later, and happy-dom caches it.
    const chosen = (name) => [...card.querySelectorAll(`input[name="${domId(requestId, name)}"]`)].find((input) => input.checked)?.value;
    const draw = () => {
      const keep = describeWorkspaceKeep(view, view.entries.map((_, i) => chosen(`scope-${i}`)), { homeDir: readHomeDir() });
      note.replaceChildren();
      note.hidden = chosen('duration') !== 'workspace' || !keep;
      if (!keep) return;
      const lead = el('p', 'chat-approval-card__keep-lead');
      for (const part of keep.lead.split(/(\{program\})/)) {
        if (part === '{program}') lead.appendChild(code(keep.program, APP_LOCALES.EN));
        else if (part) lead.append(part);
      }
      const list = el('ul', 'chat-approval-card__keep-list');
      for (const item of keep.items) list.appendChild(el('li', null, item));
      const remove = el('p', 'chat-approval-card__keep-remove');
      for (const part of keep.remove.split(/(\{link\})/)) {
        if (part === '{link}') {
          const link = el('button', 'chat-approval-card__keep-link', keep.link);
          link.type = 'button';
          link.addEventListener('click', () => {
            link.dispatchEvent(new CustomEvent(SANDBOX_SETTINGS_EVENT, { bubbles: true }));
          });
          remove.appendChild(link);
        } else if (part) remove.append(part);
      }
      note.append(lead, list, remove);
    };
    card.appendChild(note);
    card.querySelector(`input[name="${domId(requestId, 'duration')}"][value="workspace"]`)?.setAttribute('aria-describedby', note.id);
    card.addEventListener('change', (e) => {
      if (e.target?.matches?.('input[type="radio"]')) draw();
    });
    draw();
  }

  /** The answer: the chosen path per resource, once, for the session or the workspace. */
  function finishSandboxCard(card, requestId, view, actions) {
    actions.addEventListener('click', (e) => {
      const button = e.target.closest('button[data-response]');
      if (!button || button.disabled) return;
      if (button.dataset.response === APPROVAL_RESPONSES.DENY) {
        void respond(requestId, APPROVAL_RESPONSES.DENY);
        return;
      }
      const chosen = (name) => card.querySelector(`input[name="${domId(requestId, name)}"]:checked`)?.value;
      const sandboxPaths = view.entries.map((item, i) => chosen(`scope-${i}`) || item.options[0].value);
      // The workspace answer goes through main's own dialog first (#946).
      const duration = chosen('duration');
      const response = duration === 'workspace'
        ? APPROVAL_RESPONSES.ALLOW_WORKSPACE
        : duration === 'session' ? APPROVAL_RESPONSES.ALLOW_SESSION : button.dataset.response;
      // *Also add to the setup list* (#1584), with a grant for the workspace only.
      const tick = card.querySelector(`input[name="${domId(requestId, 'share-input')}"]`);
      const share = response === APPROVAL_RESPONSES.ALLOW_WORKSPACE && tick?.checked === true && tick.disabled !== true;
      void respond(requestId, response, { sandboxPaths, ...(share ? { setupList: true } : {}) });
    });
    return card;
  }

  /**
   * The proposal card (#774), compact: the name and the catalogue's sentence
   * about it, its risk or origin, the model's reason folded away. Accepting
   * switches for this chat only; Esc declines, like on every card.
   */
  function buildConfigCard(entry, view) {
    const requestId = entry.dto.requestId;
    const card = el('section', 'chat-approval-card chat-approval-card--config');
    card.dataset.requestId = requestId;
    card.dataset.state = 'pending';
    card.setAttribute('role', 'group');
    card.setAttribute('aria-labelledby', domId(requestId, 'title'));
    card.setAttribute('aria-describedby', domId(requestId, 'headline'));
    card.tabIndex = -1;

    const title = el('h3', 'chat-approval-card__title', view.title);
    title.id = domId(requestId, 'title');
    card.appendChild(title);

    const headline = el('p', 'chat-approval-card__headline');
    headline.id = domId(requestId, 'headline');
    headline.appendChild(code(view.name, APP_LOCALES.EN));
    if (view.description) {
      const description = el('span', 'chat-approval-card__headline-desc');
      if (view.descriptionIsData) {
        description.appendChild(el('span', 'chat-approval-card__author', view.authorLabel));
        description.append(` “${view.description}”`);
      } else {
        description.textContent = view.description;
      }
      headline.append(' ', description);
    }
    card.appendChild(headline);

    const meta = el('p', 'chat-approval-card__meta');
    view.meta.forEach((part, index) => {
      if (index > 0) {
        const sep = el('span', 'chat-approval-card__meta-sep', '·');
        sep.setAttribute('aria-hidden', 'true');
        meta.appendChild(sep);
      }
      meta.appendChild(el('span', null, part));
    });
    card.appendChild(meta);

    if (view.reason) {
      const why = el('details', 'chat-approval-card__why');
      why.appendChild(el('summary', null, view.reasonLabel));
      why.appendChild(el('p', 'chat-approval-card__why-text', view.reason));
      card.appendChild(why);
    }

    const { actions } = buildActions(view, requestId);
    card.appendChild(actions);
    const status = el('p', 'chat-approval-card__status', view.status);
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    card.appendChild(status);
    answerOnClick(actions, requestId);
    actions.querySelector('[data-switch-on-here]')?.addEventListener('click', (e) => {
      // Not an answer yet: the switch comes first.
      e.stopPropagation();
      switchOnAndUse(entry).catch((error) => console.warn('[approval] switching the skill on failed:', invokeErrorDetail(error)));
    });
    return card;
  }

  /**
   * *Switch on for this workspace* on the card of a skill (#1708): first the
   * switch, as in the kit's list, then the answer that lets the run use it. A
   * switch that fails leaves the card open; nothing is answered.
   */
  async function switchOnAndUse(entry) {
    const { requestId, config } = entry.dto;
    if (entry.switching) return;
    entry.switching = true;
    const card = cards.get(requestId);
    const hadFocus = !!card?.contains(document.activeElement);
    if (hadFocus) card.focus({ preventScroll: true });
    if (card) setButtonsEnabled(card, card.__approvalView, false);
    let answer = null;
    try {
      answer = await switchOnInFolder(api, config.name);
    } catch (error) {
      console.warn('[approval] the skill could not be switched on:', invokeErrorDetail(error));
    }
    entry.switching = false;
    if (answer?.ok) {
      entry.switchedOnHere = true;
      onSkillSwitched();
      await respond(requestId, APPROVAL_RESPONSES.ALLOW_ONCE);
      return;
    }
    // The card may have been rebuilt or have lapsed meanwhile.
    const current = cards.get(requestId);
    if (!current || entry.state === APPROVAL_ENTRY_STATES.RESOLVED) return;
    setButtonsEnabled(current, current.__approvalView, true);
    setStatus(current, t('approval.config.skill.failed'));
    if (hadFocus) current.querySelector('button[data-switch-on-here]')?.focus();
  }

  /**
   * The rows of a remember card (#1276): kind and reader as pill groups —
   * radio buttons, so the keyboard and a screen reader know them — in the
   * card's own table of facts, and what follows from the choice, redrawn when
   * a pill changes. The notes go below the table.
   */
  function buildRememberSection(requestId, remember, facts) {
    const card = remember.card;
    let kind = card.kind;
    let scope = card.scope;
    /** @type {HTMLButtonElement|null} */
    let primary = null;
    /** @type {Element[]} */
    let dynamicRows = [];
    const notes = el('div', 'chat-approval-card__remember-notes');

    const row = (term, value) => {
      const node = el('div', 'chat-approval-card__fact');
      node.appendChild(el('dt', null, term));
      const dd = el('dd');
      if (typeof value === 'string') dd.textContent = value;
      else dd.appendChild(value);
      node.appendChild(dd);
      return node;
    };
    const pills = (name, legend, options, current) => {
      const fieldset = el('fieldset', 'chat-approval-card__pills');
      fieldset.appendChild(el('legend', 'visually-hidden', legend));
      for (const option of options) {
        const label = el('label', 'chat-approval-card__pill');
        const input = el('input');
        input.type = 'radio';
        input.name = domId(requestId, name);
        input.value = option.value;
        input.checked = option.value === current;
        label.appendChild(input);
        label.appendChild(el('span', null, option.label));
        fieldset.appendChild(label);
      }
      return fieldset;
    };
    const kinds = pills('remember-kind', t('approval.remember.kindLegend'), remember.kinds, kind);
    const readers = pills('remember-reader', t('approval.remember.readerLegend'), remember.readers, scope);
    const kindRow = row(t('approval.remember.kindLegend'), kinds);
    const readerRow = row(t('approval.remember.readerLegend'), readers);
    // The fieldset's legend names the group for a screen reader; the visible
    // label beside it would only say the same word twice.
    for (const node of [kindRow, readerRow]) node.querySelector('dt')?.setAttribute('aria-hidden', 'true');
    // A change or removal of a rules file (#1495) has nothing to re-sort:
    // no pills, its rows start right away.
    if (!remember.fixed) facts.append(kindRow, readerRow);

    /** What goes with a removal (#1495): struck through, a list for a whole file. */
    const removed = (entry) => {
      if (!Array.isArray(entry.list)) return el('span', 'chat-approval-card__remember-old', entry.value);
      const box = el('div');
      const list = el('ul', 'chat-approval-card__remember-list');
      for (const item of entry.list) list.appendChild(el('li', 'chat-approval-card__remember-old', item));
      box.appendChild(list);
      if (entry.more) box.appendChild(el('p', 'chat-approval-card__remember-more', entry.more));
      return box;
    };

    const draw = () => {
      const state = rememberState(card, kind, scope);
      for (const input of readers.querySelectorAll('input')) {
        input.disabled = !state.readerEnabled(input.value);
        input.closest('label').classList.toggle('is-disabled', input.disabled);
      }
      for (const node of dynamicRows) node.remove();
      dynamicRows = [];
      if (state.target) {
        const value = el('span');
        value.appendChild(code(state.target.path));
        if (state.readerNote) value.append(` · ${state.target.exists ? '' : `${t('approval.remember.new')} · `}${state.readerNote}`);
        dynamicRows.push(row(state.targetTerm || t('approval.remember.target'), value));
      }
      for (const entry of state.rows) dynamicRows.push(row(entry.term, entry.old ? removed(entry) : entry.value));
      if (state.entry !== false && !state.sendBack && !(state.kind === 'instruction' && state.proposal)) {
        dynamicRows.push(row(t('approval.remember.entry'), el('span', 'chat-approval-card__remember-entry', card.entry)));
        if (state.replaced) dynamicRows.push(row(t('approval.remember.replaces'), el('span', 'chat-approval-card__remember-old', state.replaced)));
      }
      if (remember.fixed) facts.prepend(...dynamicRows);
      else readerRow.after(...dynamicRows);
      notes.replaceChildren(...state.notes.map((note) => el('p', 'chat-approval-card__note', note)));
      if (primary) primary.textContent = state.primaryLabel;
    };
    const onChange = (event) => {
      const input = event.target;
      if (!(input instanceof HTMLInputElement)) return;
      if (input.name === domId(requestId, 'remember-kind')) kind = input.value;
      if (input.name === domId(requestId, 'remember-reader')) scope = input.value;
      // A reader the new kind has no place for falls back to the proposal's.
      if (!rememberState(card, kind, scope).readerEnabled(scope)) {
        scope = card.scope;
        const back = readers.querySelector(`input[value="${scope}"]`);
        if (back) back.checked = true;
      }
      draw();
    };
    kinds.addEventListener('change', onChange);
    readers.addEventListener('change', onChange);
    draw();
    return {
      notes,
      bind(actions) {
        primary = actions.querySelector('button[data-response="allow-once"]');
        draw();
      },
      choice: () => (remember.fixed || (kind === card.kind && scope === card.scope) ? null : { kind, scope }),
    };
  }

  function buildCard(entry, view) {
    const card = buildCardBody(entry, view);
    markTask(card, entry.dto);
    return card;
  }

  /** A card whose buttons are the whole answer: a click on one sends it. */
  function answerOnClick(actions, requestId, before = () => {}) {
    actions.addEventListener('click', (e) => {
      const button = e.target.closest('button[data-response]');
      if (!button || button.disabled) return;
      before();
      void respond(requestId, button.dataset.response);
    });
  }

  /** The card about something that is off in this workspace (#1684). */
  function buildWorkspaceCard(entry, view) {
    const { requestId } = entry.dto;
    const { actions } = buildActions(view, requestId);
    const card = buildOffHereCard(view, (suffix) => domId(requestId, suffix), actions);
    card.dataset.requestId = requestId;
    card.dataset.state = 'pending';
    card.tabIndex = -1;
    // The folder the answer is about, for *Undo*: main takes it for the open one only.
    answerOnClick(actions, requestId, () => { entry.root = appStore.rootPath || null; });
    return card;
  }

  /**
   * *Undo* (#1684) puts the block back, by the call the page and the field
   * make. The run may go on: a call that comes after it is refused.
   */
  async function undoSwitchOn(entry) {
    const { requestId } = entry.dto;
    const undo = undoOfOffHere(entry.dto);
    if (!undo || !entry.root || entry.undone || entry.undoing) return;
    entry.undoing = true;
    let answer = null;
    try {
      answer = await applyMenuItem(api, entry.root, undo.row, undo.item);
    } catch (error) {
      answer = { ok: false, error: invokeErrorDetail(error) };
    }
    entry.undoing = false;
    const card = cards.get(requestId);
    if (answer?.ok) {
      entry.undone = true;
      if (card) applyOutcome(card, entry);
      return;
    }
    if (!card) return;
    const failed = t('approval.here.undo.failed', { error: tMessage(answer?.error) || t('approval.error.unknown.short') });
    entry.expanded = true;
    syncFold(card, entry);
    const result = card.querySelector('.chat-approval-card__result');
    if (result) result.textContent = failed;
    setStatus(card, failed);
  }

  function buildCardBody(entry, view) {
    if (view.kind === 'off-here') return buildWorkspaceCard(entry, view);
    if (view.kind === 'config') return buildConfigCard(entry, view);
    if (view.kind === 'sandbox') return buildSandboxCard(entry, view);
    const requestId = entry.dto.requestId;
    const card = el('section', 'chat-approval-card');
    card.dataset.requestId = requestId;
    card.dataset.state = 'pending';
    card.setAttribute('role', 'group');
    card.setAttribute('aria-labelledby', domId(requestId, 'title'));
    card.setAttribute('aria-describedby', domId(requestId, 'headline'));
    card.tabIndex = -1;

    const title = el('h3', 'chat-approval-card__title', view.title);
    title.id = domId(requestId, 'title');
    if (view.isolation) {
      // Isolation sits next to the title (#329): the first thing read, and in
      // the warning amber when the run would not be isolated (#396).
      const row = el('div', 'chat-approval-card__title-row');
      row.appendChild(title);
      const badge = el(
        'span',
        view.isolation.isolated
          ? 'chat-approval-card__badge'
          : 'chat-approval-card__badge chat-approval-card__badge--warning',
        view.isolation.badge,
      );
      badge.id = domId(requestId, 'isolation');
      row.appendChild(badge);
      card.appendChild(row);
      card.setAttribute('aria-describedby', `${domId(requestId, 'isolation')} ${domId(requestId, 'headline')}`);
    } else {
      card.appendChild(title);
    }

    const headline = el('p', 'chat-approval-card__headline');
    headline.id = domId(requestId, 'headline');
    appendHeadline(headline, view.headline);
    card.appendChild(headline);

    const facts = el('dl', 'chat-approval-card__facts');
    // A remember card (#1276): kind and reader as pills, and what follows.
    const remember = view.remember ? buildRememberSection(requestId, view.remember, facts) : null;
    if (!remember) fact(facts, t('approval.fact.effect'), view.classText);
    if (view.shellLabel) fact(facts, t('approval.fact.shell'), view.shellLabel);
    if (view.cwdLabel) fact(facts, t('approval.fact.cwd'), code(view.cwdLabel));
    if (view.isolation?.isolated) fact(facts, t('approval.fact.network'), buildDomainList(view.isolation));
    // What the run starts with from the workspace's settings (#1560).
    if (view.environment?.length > 0) {
      const list = el('span', 'chat-approval-card__domains chat-approval-card__environment');
      for (const entry of view.environment) list.appendChild(code(entry, APP_LOCALES.EN));
      fact(facts, t('approval.fact.environment'), list);
    }
    // The memory has no file target the user could influence (issue #166) —
    // the reach is the decision here, not the path.
    if (view.memoryScopeLabel && !remember) fact(facts, t('approval.fact.memoryScope'), view.memoryScopeLabel);
    // A shell command has no file target — the line "no file target" would be
    // noise next to the shell and the working folder (issue #102); the same
    // holds for remembering, next to the reach.
    if (!remember && ((!view.shellLabel && !view.memoryScopeLabel) || view.targets.length > 0)) {
      fact(facts, t(view.targets.length === 1 ? 'approval.fact.target' : 'approval.fact.targets'), buildTargetList(view));
    }
    if (view.reason) fact(facts, t('approval.fact.reason'), view.reason);
    if (view.sensitive && view.providerLabel) fact(facts, t('approval.fact.recipient'), view.providerLabel);
    if (view.scopeNote) fact(facts, t('approval.fact.sessionScope'), view.scopeNote);
    fact(facts, t('approval.fact.mode'), view.modeLabel);
    card.appendChild(facts);
    if (remember) card.appendChild(remember.notes);

    if (view.isolation?.isolated) card.appendChild(el('p', 'chat-approval-card__note', view.isolation.note));

    // A program allowance (#408): what the run gets on top, or why the
    // allowance for its program stays off — with the way to the list.
    const allowance = view.isolation?.allowance;
    if (allowance) {
      const box = el('p', 'chat-approval-card__allowance');
      if (allowance.prefix) {
        box.appendChild(el('strong', null, allowance.prefix));
        box.append(' ');
      }
      box.append(allowance.text);
      if (typeof onOpenAllowanceSettings === 'function') {
        box.append(' ');
        const link = el('button', 'chat-approval-card__warning-link', allowance.settingsLabel);
        link.type = 'button';
        link.addEventListener('click', () => onOpenAllowanceSettings());
        box.appendChild(link);
      }
      card.appendChild(box);
    }

    if (view.warning) {
      const warning = el('p', 'chat-approval-card__warning');
      warning.appendChild(el('strong', null, t('approval.warning.prefix')));
      warning.append(view.warning);
      // The user switched the sandbox off for this folder (#357): the way
      // back sits right where the card says so.
      if (view.isolation?.switchedOff && typeof onOpenSandboxSettings === 'function') {
        warning.append(' ');
        const link = el('button', 'chat-approval-card__warning-link', view.isolation.settingsLabel);
        link.type = 'button';
        link.addEventListener('click', () => onOpenSandboxSettings());
        warning.appendChild(link);
      }
      card.appendChild(warning);
    }

    // A knowledge file while the chat holds a likely injection (#1280): said
    // above the preview, a warning and no block — the user decides.
    if (view.knowledgeWarning) {
      const note = el('p', 'chat-approval-card__warning');
      note.appendChild(el('strong', null, t('approval.warning.prefix')));
      note.append(view.knowledgeWarning);
      card.appendChild(note);
    }
    // A knowledge file under ~/.snotra (#1495): the open folder's own instructions apply next to it.
    if (view.knowledgeFolderNote) card.appendChild(el('p', 'chat-approval-card__note', view.knowledgeFolderNote));

    // Invisible characters in what the model chose (CR-B13-01): marked where
    // they sit, and said once here, above the preview most of them are in.
    if (view.invisibleWarning) {
      const note = el('p', 'chat-approval-card__warning chat-approval-card__warning--invisible');
      note.appendChild(el('strong', null, t('approval.warning.prefix')));
      note.append(view.invisibleWarning);
      card.appendChild(note);
    }

    const preview = buildPreview(view);
    if (preview) card.appendChild(preview);

    const { actions, hintId } = buildActions(view, requestId);
    card.appendChild(actions);
    const middleHint = view.actions[view.actionOrder[1]]?.hint;
    if (middleHint) {
      const hint = el('p', 'chat-approval-card__hint', middleHint);
      hint.id = hintId;
      card.appendChild(hint);
    }

    if (view.readOnly) card.appendChild(buildReadOnlyAnswer(view.readOnly, requestId));

    const status = el('p', 'chat-approval-card__status', view.waitingStatus || t('approval.status.waiting'));
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    card.appendChild(status);

    if (remember) remember.bind(actions);
    actions.addEventListener('click', (e) => {
      const button = e.target.closest('button[data-response]');
      if (!button || button.disabled) return;
      const choice = remember?.choice();
      void respond(requestId, button.dataset.response, choice ? { knowledgeChoice: choice } : undefined);
    });
    return card;
  }

  function setStatus(card, text) {
    const status = card?.querySelector('.chat-approval-card__status');
    if (status && status.textContent !== text) status.textContent = text;
  }

  function setButtonsEnabled(card, view, enabled) {
    for (const button of card.querySelectorAll('.chat-approval-card__actions button, .chat-approval-card__lasting button')) {
      const action = Object.values(view.actions).find((entry) => entry.response === button.dataset.response);
      button.disabled = !enabled || !action?.enabled;
    }
  }

  /** Auflösung anzeigen: keine aktive Aktion bleibt zurück (Konzept §6). */
  function applyOutcome(card, entry) {
    const resolved = { ...(entry.outcome || {}), aborted: entry.aborted === true && entry.outcome?.invalidated === true };
    const outcome = (entry.dto?.checkpoint === 'sandbox'
      && describeSandboxOutcome(resolved, {
        live: entry.dto.sandbox?.live === true,
        before: entry.dto.sandbox?.before === true,
        program: entry.dto.workspaceProgram?.name || '',
      }))
      || (entry.dto?.config?.here === true && describeOffHereOutcome(resolved, { undone: entry.undone === true, readOnly: entry.dto.config.readOnly === true }))
      || (entry.dto?.checkpoint === 'config' && entry.dto.config?.here !== true
        && describeConfigProposalOutcome(resolved, {
          enable: entry.dto.config?.enable === true,
          skill: entry.dto.config?.kind === 'skill',
          switchedOnHere: entry.switchedOnHere === true,
        }))
      || (entry.dto?.checkpoint === 'knowledge' && describeKnowledgeChangeOutcome(resolved))
      || describeApprovalOutcome(resolved, { server: entry.dto?.readOnlyOffer?.server || '' });
    // A decided card about a waiting connection (#792) says how long it
    // waited, not that the command is still running. Taken once, so that a
    // card rebuilt for a language change says the same.
    const run = entry.dto?.sandbox?.live === true ? card.querySelector('.chat-approval-card__run') : null;
    if (run) {
      if (!Number.isFinite(entry.waitedFinalMs)) {
        const since = Number.isFinite(entry.receivedAt) ? entry.receivedAt : Date.now();
        entry.waitedFinalMs = (entry.dto.sandbox.waitedMs || 0) + (Date.now() - since);
      }
      run.textContent = describeLiveWaited(entry.waitedFinalMs);
      // "Nothing yet, it is waiting" no longer holds either.
      const empty = card.querySelector('.chat-approval-card__report-empty');
      if (empty) empty.textContent = t('approval.sandbox.output.empty');
    }
    // What the sandbox card offered to choose stays visible, but fixed.
    for (const fieldset of card.querySelectorAll('.chat-approval-card__choice')) fieldset.disabled = true;
    card.dataset.state = outcome.status;
    const actions = card.querySelector('.chat-approval-card__actions');
    if (actions) {
      for (const button of actions.querySelectorAll('button')) button.disabled = true;
      actions.hidden = true;
    }
    const lasting = card.querySelector('.chat-approval-card__lasting');
    if (lasting) lasting.hidden = true;
    const hint = card.querySelector('.chat-approval-card__hint');
    if (hint) hint.hidden = true;
    const result = el('p', 'chat-approval-card__result');
    result.appendChild(el('strong', null, outcome.label));
    // Answered on the phone (#1197): the mark goes next to the decision.
    if (entry.outcome?.by) result.append(' ', buildAnsweredOnTag(entry.outcome.by));
    if (outcome.detail) result.append(` ${outcome.detail}`);
    card.querySelector('.chat-approval-card__result')?.remove();
    const body = card.querySelector('.chat-approval-card__body');
    if (body) body.appendChild(result);
    else card.insertBefore(result, card.querySelector('.chat-approval-card__status'));
    setStatus(card, t('approval.status.resolved', { label: outcome.label }));
    foldResolved(card, entry, outcome);
  }

  /**
   * A decided card folds to one line: the decision and the question it
   * answered, so the chat reads on and still shows that something was asked.
   * A click opens the full card again. Open or folded is the entry's, so a
   * card rebuilt for a language change keeps it. The status line stays out of
   * the fold, visually hidden, so the decision is still announced.
   */
  function foldResolved(card, entry, outcome) {
    const hadFocus = card.contains(document.activeElement);
    const status = card.querySelector('.chat-approval-card__status');
    let body = card.querySelector('.chat-approval-card__body');
    let toggle = card.querySelector('.chat-approval-card__toggle');
    if (!body) {
      body = el('div', 'chat-approval-card__body');
      body.id = domId(entry.dto.requestId, 'body');
      for (const child of [...card.childNodes]) {
        if (child !== status) body.appendChild(child);
      }
      toggle = el('button', 'chat-approval-card__toggle');
      toggle.type = 'button';
      toggle.setAttribute('aria-controls', body.id);
      toggle.addEventListener('click', () => {
        entry.expanded = !entry.expanded;
        syncFold(card, entry);
      });
      card.prepend(toggle, body);
    }
    // *Undo* (#1684) stands beside the line, not in it: a button holds no other.
    card.querySelector('.off-here__undo')?.remove();
    const view = card.__approvalView;
    if (outcome.undo && entry.root && view) toggle.after(buildOffHereUndo(view, () => {
      undoSwitchOn(entry).catch((error) => console.warn('[approval] taking it back failed:', error));
    }));
    toggle.replaceChildren();
    toggle.insertAdjacentHTML('afterbegin', CHEVRON_HTML);
    toggle.appendChild(el('strong', 'chat-approval-card__toggle-label', outcome.label));
    if (entry.outcome?.by) toggle.appendChild(buildAnsweredOnTag(entry.outcome.by));
    const headline = card.querySelector('.chat-approval-card__headline');
    if (headline) {
      toggle.appendChild(el('span', 'chat-approval-card__toggle-sep', '·'));
      const line = el('span', 'chat-approval-card__toggle-headline');
      line.append(...[...headline.childNodes].map((node) => node.cloneNode(true)));
      // A proposal folds to its name (#774); the description stays inside.
      line.querySelector('.chat-approval-card__headline-desc')?.remove();
      toggle.appendChild(line);
    }
    if (view?.kind === 'off-here') {
      const line = el('span', 'chat-approval-card__toggle-headline');
      line.append(offHereName(view));
      toggle.append(el('span', 'chat-approval-card__toggle-sep', '·'), line);
      setStatus(card, t('approval.status.resolved', { label: `${outcome.label}: ${view.name}` }));
    }
    status?.classList.add('sr-only');
    syncFold(card, entry);
    // The focus was on the card or a button that is folded away now.
    if (hadFocus) toggle.focus({ preventScroll: true });
  }

  function syncFold(card, entry) {
    const open = entry.expanded === true;
    card.classList.toggle('chat-approval-card--folded', !open);
    card.querySelector('.chat-approval-card__toggle')?.setAttribute('aria-expanded', String(open));
    const body = card.querySelector('.chat-approval-card__body');
    if (body) body.hidden = !open;
  }

  async function respond(requestId, response, extra) {
    if (!queue.beginResponse(requestId, response)) return;
    const card = cards.get(requestId);
    const entry = queue.get(requestId);
    const view = card?.__approvalView;
    // The buttons are about to be disabled and then hidden, and a disabled
    // button loses the focus to the top of the window. The card takes it —
    // it has tabindex -1 for this — and its status line says what happens
    // (CR-B13-03).
    const hadFocus = !!card?.contains(document.activeElement);
    if (hadFocus) card.focus({ preventScroll: true });
    if (card && view) {
      setButtonsEnabled(card, view, false);
      setStatus(card, t('approval.status.sending'));
    }
    let result;
    try {
      result = typeof api.respondToolApproval === 'function'
        ? await api.respondToolApproval(requestId, response, extra)
        : { ok: false, error: t('approval.error.unavailable') };
    } catch (error) {
      result = { ok: false, error: invokeErrorDetail(error) || t('approval.error.unknown.short') };
    }
    if (result?.ok) return; // Auflösung kommt per Push vom Main.
    if (entry?.state === APPROVAL_ENTRY_STATES.RESOLVED) return; // inzwischen verfallen
    queue.failResponse(requestId);
    // The card may have been rebuilt meanwhile (a language change).
    const current = cards.get(requestId);
    const currentView = current?.__approvalView;
    if (current && currentView) {
      setButtonsEnabled(current, currentView, true);
      // A cancelled native dialog ("always", #121) is the user's own answer:
      // the card stays open and says nothing went wrong (CR-B13-06).
      // The card about the workspace (#1684) says in main's words why nothing was switched.
      setStatus(current, currentView.kind === 'off-here'
        ? tMessage(result?.error) || t('approval.error.unknown.short')
        : isCancelledResult(result)
        ? t('approval.status.waiting')
        : t('approval.error.rejected', { error: tMessage(result?.error) || t('approval.error.unknown.short') }));
      // Back to the button that was pressed, if the focus is still on the card.
      if (hadFocus && (document.activeElement === current || document.activeElement === document.body)) {
        current.querySelector(extra?.readOnlyHere
          ? '.chat-approval-card__lasting button'
          : `.chat-approval-card__actions button[data-response="${response}"]`)?.focus();
      }
    }
  }

  /**
   * A card of a delegated task says which task asks, on top (#264, #1476):
   * the task's number — the same as on its task card — and its title. The
   * task card finds its waiting card by the task's id.
   */
  function markTask(card, dto) {
    const title = typeof dto?.task === 'string' ? dto.task.trim() : '';
    if (!title) return;
    if (typeof dto.taskId === 'string' && dto.taskId) card.dataset.taskId = dto.taskId;
    const tag = el('p', 'chat-approval-card__task');
    tag.id = domId(dto.requestId, 'task');
    if (Number.isInteger(dto.taskNumber)) {
      const number = el('span', 'chat-approval-card__task-number', String(dto.taskNumber));
      number.setAttribute('aria-hidden', 'true');
      tag.append(number);
      tag.append(el('span', 'visually-hidden', t('approval.task.numberLabel', { number: dto.taskNumber })));
    }
    tag.append(el('span', 'chat-approval-card__task-title', t('approval.task.tag', { title })));
    card.prepend(tag);
    const labelledBy = card.getAttribute('aria-labelledby');
    card.setAttribute('aria-labelledby', labelledBy ? `${tag.id} ${labelledBy}` : tag.id);
  }

  function onRequest(dto) {
    const entry = queue.add(dto);
    if (!entry) return;
    // A waiting connection's time counts on from here (#792).
    entry.receivedAt = Date.now();
    // A request without a chat comes from a main that predates #320; it can
    // only mean the chat on screen.
    entry.chatId = dto.chatId || appStore.currentChatId || null;
    entry.owner = owners.get(entry.chatId) || null;
    // The step asking is in the answer's last group so far; the card stays
    // with that group when the answer goes on (#1488).
    entry.turnGroup = Math.max(0, turnGroupsOf(entry.owner || {}).length - 1);
    const view = viewOf(dto);
    if (!view) return;
    const card = buildCard(entry, view);
    card.__approvalView = view;
    cards.set(dto.requestId, card);
    syncTicker();
    // A card for a chat in the background waits here until that chat is
    // opened; `mount` puts it in place then (#320).
    const box = isOnScreen(entry) ? currentContainer() : null;
    if (box) {
      box.appendChild(card);
      if (chatMessagesEl) chatMessagesEl.scrollTop = chatMessagesEl.scrollHeight;
      // The message list is not a live region (#592); this card says itself once (#1684).
      const announcer = view.kind === 'off-here' ? document.getElementById('chat-announcer') : null;
      if (announcer) announcer.textContent = t('notify.approval.body', { what: headlineText(view) });
    }
    notifyIfOutOfSight(entry, view);
    notifyPendingChanged();
  }

  /** The card's headline as one plain sentence, for the notification. */
  function headlineText(view) {
    const h = view?.headline || {};
    const tool = h.tool || t('tools.line.generic.fallbackName');
    return String(h.template || '')
      .replace(/\{command\}/g, h.command || '')
      .replace(/\{host\}/g, h.host || '')
      .replace(/\{tool\}/g, tool)
      .replace(/\{target\}/g, h.targetLabel || '');
  }

  /**
   * A card the user cannot see right now (#792, step 5): Snotra is in the
   * background, or the card waits in a chat other than the one on screen.
   * The system then says so; main keeps the switch and shows it. Whether a
   * notification went up changes nothing here — the history row says
   * "Needs your approval" either way.
   */
  function notifyIfOutOfSight(entry, view) {
    if (typeof api.showApprovalNotification !== 'function') return;
    const inBackground = typeof document.hasFocus === 'function' && !document.hasFocus();
    if (!inBackground && isOnScreen(entry)) return;
    let chat = '';
    try {
      chat = getChatTitle(chatOf(entry)) || '';
    } catch {
      chat = '';
    }
    // The system names the app; the title names the chat, the text what waits.
    Promise.resolve(api.showApprovalNotification({
      requestId: entry.dto.requestId,
      chatId: chatOf(entry),
      title: chat || t('chat.title.new'),
      body: t('notify.approval.body', { what: headlineText(view) }),
    })).catch(() => {});
  }

  function onResolved(payload) {
    const entry = queue.resolve(payload);
    if (!entry) return;
    // Decided or expired: a notification about it would lead nowhere.
    if (typeof api.closeApprovalNotification === 'function') {
      Promise.resolve(api.closeApprovalNotification(entry.dto.requestId)).catch(() => {});
    }
    // Decided now, not when the card is next drawn: by then the run may be gone.
    entry.aborted = runAborted(entry);
    const card = cards.get(entry.dto.requestId);
    if (card) applyOutcome(card, entry);
    // The call's row may have come in first: then the box holds the answer already.
    if (card && entry.owner) retireRecorded(card.closest('.chat-msg'), entry.owner);
    syncTicker();
    notifyPendingChanged();
  }

  /**
   * A language change repaints an open card as well (#290): the sentence, the
   * labels and the buttons are built at runtime, so `data-i18n` cannot reach
   * them. The decision itself is untouched — the card is rebuilt from the
   * entry the queue still holds, including the outcome of a resolved one.
   */
  onLocaleChange(() => {
    for (const [requestId, card] of [...cards]) {
      const entry = queue.get(requestId);
      if (!entry) continue;
      const view = viewOf(entry.dto);
      if (!view) continue;
      // The focus follows into the new card: the same button, or the card.
      const focused = card.contains(document.activeElement) ? document.activeElement.dataset?.response || '' : null;
      const fresh = buildCard(entry, view);
      fresh.__approvalView = view;
      card.replaceWith(fresh);
      cards.set(requestId, fresh);
      syncTicker();
      if (entry.state === APPROVAL_ENTRY_STATES.RESOLVED) applyOutcome(fresh, entry);
      // A decision already on its way keeps its buttons locked; the answer
      // arrives for the request, not for the DOM node it was clicked in.
      else if (entry.state === APPROVAL_ENTRY_STATES.RESPONDING) {
        setButtonsEnabled(fresh, view, false);
        setStatus(fresh, t('approval.status.sending'));
      }
      if (focused !== null) {
        const button = focused ? fresh.querySelector(`.chat-approval-card__actions button[data-response="${focused}"]`) : null;
        const fallback = fresh.querySelector('.chat-approval-card__toggle') || fresh;
        (button && !button.disabled && !button.closest('[hidden]') ? button : fallback).focus({ preventScroll: true });
      }
    }
  });

  /**
   * Takes away the decided sandbox cards of `message` whose answer its tool
   * trace holds now (#792): the box under the tool log says it from here on,
   * also after the next turn and a restart. The focus goes to that box.
   */
  function retireRecorded(bubble, message) {
    if (!message) return;
    for (const [requestId, card] of [...cards]) {
      const entry = queue.get(requestId);
      if (!entry || entry.owner !== message || entry.state !== APPROVAL_ENTRY_STATES.RESOLVED) continue;
      if (!sandboxAnswerRecorded(entry.dto, entry.outcome, message.toolTrace)) continue;
      const hadFocus = card.contains(document.activeElement);
      card.remove();
      cards.delete(requestId);
      if (hadFocus) bubble?.querySelector(':scope > .chat-sandbox-blocked > button.chat-sandbox-blocked-title')?.focus({ preventScroll: true });
    }
  }

  /** Sichtbar heißt: nimmt Platz im Layout ein – Klassen allein sagen bei verschachtelten Overlays nichts. */
  function isVisible(node) {
    return !!node && node.getClientRects().length > 0;
  }

  function overlayOpen() {
    if (isVisible(document.getElementById('modal-settings'))) return true;
    // Der Chat-Verlauf steht seit Epic #223 (Phase B) als Spalte da und ist
    // kein Overlay mehr — er beansprucht Escape nicht mehr fuer sich.
    for (const id of ['chat-mention-menu', 'chat-model-menu', 'chat-tool-mode-menu']) {
      if (isVisible(document.getElementById(id))) return true;
    }
    // The completions of the composer (`@` and `/`) are listboxes; Escape
    // closes them (CR-B13-02).
    return [...document.querySelectorAll('[role="menu"], [role="listbox"], [role="dialog"], [role="alertdialog"]')]
      .some(isVisible);
  }

  /**
   * Escape from a field of its own — the PDF page number, a rename, a search
   * — belongs to that field. The composer is the exception: it is where the
   * user is when a card arrives (CR-B13-02).
   */
  function fromOtherField(target) {
    if (!(target instanceof Element) || target.id === 'chat-input') return false;
    return target.matches('input, textarea, select') || target.isContentEditable === true;
  }

  // Esc lehnt ab – bewusst nur die älteste offene Karte und nur, wenn kein
  // Overlay den Tastendruck für sich beansprucht. Capture-Phase, damit die
  // Ablehnung nicht von einem anderen Esc-Handler verschluckt wird.
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      // Only a card the user can see: not one of a chat in the background
      // (#320), and not while the chat column is switched off (CR-B13-02).
      const pending = queue.pending().filter((entry) => isOnScreen(entry) && isVisible(cards.get(entry.dto.requestId)));
      if (pending.length === 0 || fromOtherField(e.target) || overlayOpen()) return;
      e.preventDefault();
      e.stopPropagation();
      void respond(pending[0].dto.requestId, 'deny');
    },
    true
  );

  async function subscribe() {
    if (typeof api.subscribeToolApprovals !== 'function') return;
    try {
      await api.subscribeToolApprovals();
      const pending = typeof api.listPendingToolApprovals === 'function' ? await api.listPendingToolApprovals() : null;
      for (const dto of pending?.requests || []) onRequest(dto);
    } catch {
      /* ohne Anmeldung lehnt der Main Rückfragen sicher ab */
    }
  }

  if (typeof api.onToolApprovalRequest === 'function') api.onToolApprovalRequest(onRequest);
  if (typeof api.onToolApprovalResolved === 'function') api.onToolApprovalResolved(onResolved);
  void subscribe();

  return {
    /**
     * Puts the cards of `message` back into its bubble after the list was
     * rebuilt — also after its run and after later turns, so that a decision,
     * an expiry and a cancellation stay visible until the chat is left. What
     * the box under the tool log says already is not drawn twice.
     */
    mount(bubble, message) {
      if (cards.size === 0 || !message) return;
      retireRecorded(bubble, message);
      for (const [requestId, card] of cards) {
        const entry = queue.get(requestId);
        if (!entry || entry.owner !== message) continue;
        const box = ensureContainer(bubble, entry.turnGroup);
        if (!box) return;
        box.appendChild(card);
      }
    },
    /** The tool trace of `message` changed: a decided card the box says now goes (#792). */
    retireRecorded,
    /**
     * A new run: the chat's next cards belong to its new message. The cards
     * of earlier turns stay with theirs — until 2026-10-11 they were dropped
     * here, and a decided card vanished with the next question.
     */
    beginRun(chatId, message) {
      owners.set(chatId || null, message || null);
    },
    /**
     * Keep only the cards of the given chats — the one on screen and those
     * still running (#320). A chat the user has left and that has nothing
     * going loses its cards; main has discarded its requests already.
     */
    retainChats(chatIds) {
      const keep = new Set([...chatIds].map((id) => id || null));
      for (const entry of queue.forgetWhere((e) => !keep.has(chatOf(e)))) {
        cards.get(entry.dto.requestId)?.remove();
        cards.delete(entry.dto.requestId);
      }
      syncTicker();
      for (const chatId of [...owners.keys()]) {
        if (!keep.has(chatId)) owners.delete(chatId);
      }
      notifyPendingChanged();
    },
    pendingCount: () => queue.pending().length,
    pendingChatIds,
  };
}
