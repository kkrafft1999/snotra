import { createSkillOffers } from '../chat/skillOffer.js';
import { closedMarkdownLength, inertHtmlFragment, markdownToSafeHtml } from '../utils/helpers.js';
import { isOpenableChatLink, openChatLink } from '../chat/openChatLink.js';
// Bild-Anhaenge im Composer (Issue #84): Aufnahme aus der Zwischenablage,
// Limits und Verkleinern.
import {
  imageFilesFromClipboard,
  planAttachmentIntake,
  prepareImageAttachment,
  rejectionMessage,
  toDataUrl,
} from '../chat/imageAttachments.js';
// Token-Usage-Normalisierung/-Summierung aus der gemeinsamen Contract-Schicht,
// damit Anzeige (Renderer) und Provider-Seite (Main) nicht auseinanderlaufen.
import contracts from '../generated/contracts.js';
// Sichtbarer Tool-Log (Issue #60/#81): Zeilen, Einzeiler und Phasenzeile als
// eigenes Modul — ChatStream sagt nur noch, wann sich etwas geaendert hat.
import {
  appendToolLine,
  applyPermissionToRow,
  applyAnsweredByToRow,
  buildToolLine,
  buildToolLog,
  finalizeAllToolLines,
  findPendingToolLine,
  isThinking,
  promoteToolLineToRunning,
  setToolLineDone,
  setToolLineText,
  setToolLineCategory,
  syncPhaseLine,
  syncToolLogSummary,
  thinkingElapsedMs,
  toolTraceEntryForStore,
  traceEntryCategory,
  applyChangesToRow,
  syncChangesStrip,
} from '../chat/toolLogView.js';
import { buildSentFromLine, messageOriginOf, taskOriginOf } from '../chat/messageOrigin.js';
import { leadOf, turnGroupsOf, withLead } from '../chat/turnGroups.js';
import { initBackgroundTasksBar } from './BackgroundTasksBar.js';
import { buildTurnDurationLine, turnDurationOf } from '../chat/turnDuration.js';
import { buildCompactionMarker, compactionMarkerDue } from '../chat/compactionMarker.js';
import { buildCopyButton, buildMessageActions, copyTextOf } from '../chat/messageActions.js';
// What a writing call changed (#348): summaries from main, diffs on demand.
import { changedFilesOf, changesAreLive, markChangesLive, normalizeChanges } from '../chat/fileChanges.js';
import { syncSandboxBlocked } from '../chat/sandboxBlocked.js';
import { syncInjectionFlags } from '../chat/injectionFlags.js';
import { syncTaskCards, TASK_STOP_EVENT, setLiveTask, liveTasksOf, isActiveTask, updateCard, ensureTaskTicker } from '../chat/taskCards.js';
// Diagnose-Puffer für den Tool-Log (Issue #87): Ereignisse, Zustände, Fehler.
import { toolLogDebug } from '../chat/toolLogDebug.js';
import { compactToolLinePayload } from '../utils/tool-log-debug.js';
// Aufschlüsselung hinter der Token-Anzeige (Issue #174).
import { initTokenBreakdownPanel } from './TokenBreakdownPanel.js';
import { formatTokensCompact } from '../utils/token-format.js';
import { initCostPanel } from './CostPanel.js';
// Klick auf ein Thumbnail zeigt das Bild gross (Issue #94).
import { initImageLightbox } from './ImageLightbox.js';
// Bilder aus dem Arbeitsordner in der Antwort (Issue #244): Die Bytes kommen
// per IPC und werden nach dem Sanitizing auf den fertigen <img>-Knoten gesetzt.
import { applyWorkspaceImages, clearWorkspaceImageCache } from '../chat/workspaceImages.js';
import { prepareChatTables } from '../chat/chatTables.js';
import { addCodeBlockCopyButtons } from '../chat/codeBlockCopy.js';
import { generatedImagesOf, syncGeneratedImages } from '../chat/generatedImages.js';
import { syncViewedImages, viewedImagesOf } from '../chat/viewedImages.js';
import { resolveNative } from '../utils/nativePath.js';
import { getLocale, onLocaleChange, t, tMessage } from '../i18n.js';
import { settingsHelpTarget } from '../manual/settings-help-links.js';

const { CHAT_ACTIVATION, CHAT_PROGRESS_TYPES, coerceUsage, createEmptyUsage, DELEGATE_TASK_TOOL, normalizeSessionCost, normalizeTaskKind, PROPOSE_CONFIG_CHANGE_TOOL } = contracts;

/** Why a save did not go through (#977), and what the banner says about it. */
const SAVE_PROBLEMS = Object.freeze({ UNREADABLE: 'unreadable', FAILED: 'failed' });
const SAVE_PROBLEM_TEXT_KEYS = Object.freeze({
  [SAVE_PROBLEMS.UNREADABLE]: 'chat.saveNotice.unreadable',
  [SAVE_PROBLEMS.FAILED]: 'chat.saveNotice.failed',
});

const CHAT_SEND_ICON_HTML =
  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="12" y1="19" x2="12" y2="5"/><polyline points="5 12 12 5 19 12"/></svg>';

// Longer than the usual note: the user has to notice it, and the text that
// came back into the input along with it (#919). Kept as short as the token
// count it stands in for, or the bar's pills would have to give way.
const SEND_FAILED_NOTE_MS = 6000;

const CHAT_STOP_ICON_HTML =
  '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="2"/></svg>';

// A thousands separator is a dot in German and a comma in English, so the
// formatter follows the interface language rather than the machine's (#290).
function tokenCount(value, digits = 0) {
  return new Intl.NumberFormat(getLocale(), {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
}

function formatChatTokenUsage(total) {
  const n = Math.max(0, Math.round(Number(total) || 0));
  if (n < 1000) return t('chat.tokens', { count: tokenCount(n) });
  const inK = n / 1000;
  return t('chat.tokens.thousands', { count: tokenCount(inK, inK < 10 ? 1 : 0) });
}

function folderNameFromPath(p) {
  if (typeof p !== 'string' || !p) return '';
  const parts = p.split(/[\\/]/).filter(Boolean);
  return parts.length ? parts[parts.length - 1] : p;
}

// Begrüßung als erste, rein anzeigende Assistant-Nachricht (greeting: true).
// Sie wird weder ans Modell geschickt noch persistiert — die App setzt keinen
// eigenen System-Prompt mehr, der Einstieg passiert über diese Nachricht.
// The greeting is Markdown; a folder name is not. `a*b*c` would turn italic
// and `[x](https://…)` into a link (#595).
function escapeMarkdown(text) {
  return String(text).replace(/[\\`*_{}[\]()#+\-.!<>|~]/g, '\\$&');
}

function buildGreetingMessage(workspaceRoot) {
  if (!workspaceRoot) return null;
  const name = escapeMarkdown(folderNameFromPath(workspaceRoot));
  return {
    role: 'assistant',
    greeting: true,
    content: t('chat.greeting', { name }),
  };
}

/**
 * Welche Konversation gehoert beim Betreten eines Ordners auf den Schirm
 * (Issue #131)? `getChatHistory` liefert nur Sessions des aktiven Workspaces.
 * Erste Wahl ist die gemerkte aktive Chat-ID, zweite die zuletzt gefuehrte
 * Session. Ohne diese zweite Stufe bliebe ein Ordner leer, sobald keine aktive
 * ID gemerkt ist — etwa nach „Neuer Chat“ ohne Eingabe oder nach dem Loeschen
 * des aktiven Chats. The rows carry a message count, not the messages (#985).
 *
 * DOM-frei und exportiert, weil es keinen DOM-Test-Stack gibt (#78).
 */
/**
 * Which trace row each call of the running round has, per message (#1476):
 * the delegated tasks of a round start one after another but end together,
 * so a done line or a task event finds its row by its call, not as the last
 * one. Kept beside the message, never in it: the message is saved.
 *
 * @type {WeakMap<object, Map<number, number>>}
 */
const callRows = new WeakMap();

/** The trace row of `callIndex` in message `last`, or -1. */
function callRowOf(last, callIndex) {
  if (!Number.isInteger(callIndex)) return -1;
  const row = callRows.get(last)?.get(callIndex);
  return Number.isInteger(row) && row < last.toolTrace.length ? row : -1;
}

export function pickSessionToRestore(sessions, activeChatId) {
  const usable = Array.isArray(sessions)
    ? sessions.filter((s) => s && Number(s.messageCount) > 0)
    : [];
  const active = activeChatId ? usable.find((s) => s.id === activeChatId) : null;
  if (active) return { session: active, wasActive: true };
  let newest = null;
  const at = (s) => (Number.isFinite(s.updatedAt) ? s.updatedAt : 0);
  for (const s of usable) {
    if (!newest || at(s) > at(newest)) newest = s;
  }
  return { session: newest || null, wasActive: false };
}

export function initChatStream({
  api,
  appStore,
  onInputChanged,
  stopChatVoiceListening,
  activeProviderConfigured,
  activeProviderSupportsImages,
  activeImageLimit,
  activeImageFormats,
  syncLiveDot,
  syncChatTitle,
  // Reads main's model state back after the panel changed the chat's history
  // budget (#1555), so the steps are drawn from what main now holds.
  refreshLlmState = async () => {},
  onWorkspaceFileWritten,
  onWorkspaceFileRead,
  // The conversation on screen changed (#347); the tree redraws its marks.
  onChatSwitched,
  // Opens the diff of `{ relativePath, changes }` in the preview (#348).
  showFileChanges = () => {},
  // The user's home folder, for `~/…` in what the sandbox blocked (#792).
  getHomeDir = () => '',
  // Opens a file of the workspace in the preview column (#479):
  // (absolutePath, { fragment }) → { ok, reason? }.
  openWorkspaceFile = async () => ({ ok: false, reason: 'not-found' }),
  approvalCards,
  openSkillSettings,
  openPriceSettings,
  // Modell und Freigabemodus des Chats herstellen (Issue #211).
  activateChatSession = async () => {},
  // Meldet, dass der laufende Chat in die Ablage geschrieben wurde — der
  // Verlauf haengt daran seine Liste nach (Epic #223, Phase B).
  onChatPersisted = () => {},
  // A run started, ended or changed its state — the history column marks
  // running chats (#320).
  onRunsChanged = () => {},
  // A card in a run switched a skill or tool for its chat (#774).
  onConfigChanged = () => {},
  // The skills as the `/` list has them, and what follows a switch below a message (#1708).
  skillCatalog = null,
  onSkillSwitched = () => {},
  // The send button was redrawn for the chat on screen — running or not;
  // the distil action in the header follows it (#1317).
  onSendStateShown = () => {},
}) {
  const chatMessagesEl = document.getElementById('chat-messages');
  // Tasks in the background (#1475): the bar above the input.
  const tasksBar = initBackgroundTasksBar({
    root: document.getElementById('chat-tasks-bar'),
    currentChatId: () => appStore.currentChatId || null,
    onStop: (taskId) => { if (typeof api.stopChatTask === 'function') api.stopChatTask(taskId); },
  });
  // The log role and aria-busy live on the wrapper around the list (#1103).
  const chatLogEl = document.getElementById('chat-log');
  const chatInput = document.getElementById('chat-input');
  const btnChatSend = document.getElementById('btn-chat-send');
  const chatTokenUsageEl = document.getElementById('chat-token-usage');
  const chatTokenUsageValueEl = document.getElementById('chat-token-usage-value');
  const chatTokenBreakdownEl = document.getElementById('chat-token-breakdown');
  const chatAttachmentsEl = document.getElementById('chat-attachments');
  // The list is not a live region of its own: it is redrawn as a whole, and
  // each redraw would read the conversation out again (#592). What a turn
  // ended with is said here, once.
  const chatAnnouncerEl = document.getElementById('chat-announcer');
  const skillOffers = createSkillOffers({
    api, catalog: skillCatalog, messagesEl: chatMessagesEl, announce: (text) => announce(text), onSwitched: () => onSkillSwitched(),
  });
  // The banner that says the chats of this session are not being saved (#977).
  const chatSaveNoticeEl = document.getElementById('chat-save-notice');
  const chatSaveNoticeTextEl = document.getElementById('chat-save-notice-text');
  document.getElementById('chat-save-notice-link')?.addEventListener('click', (event) => {
    const target = settingsHelpTarget(event.currentTarget.dataset.manualHelp, getLocale());
    if (target) void Promise.resolve(api.openManual?.({ slug: target.slug, fragment: target.fragment })).catch(() => {});
  });

  // Anhaenge des noch nicht abgeschickten Zuges (Issue #84). Sie leben nur im
  // Composer; mit dem Senden wandern sie an die Nachricht.
  let pendingAttachments = [];
  // Images still being decoded and scaled (#589). They hold their slot from
  // the moment they are accepted, and a send waits for them.
  let preparingImages = 0;
  let sendWhenPrepared = false;
  // Bumped whenever the composer is emptied; an image that finishes preparing
  // after that belongs to no draft any more (#588).
  let composerGeneration = 0;

  // The screen is changing chats (#721): at start-up there is no chat yet, on
  // a folder switch the new tree is drawn while the old folder's chat still
  // stands there, and opening a chat waits for the history first. A run
  // started in that window went into the chat about to be swapped out and
  // carried on unseen — at start-up into one that was never saved. So a send
  // takes its draft at once and starts the run once the chat is in place.
  let chatSwitchHolds = 0;
  let chatSwitchWaiters = [];
  let draftWaitingForChat = false;

  function chatOnScreenSettled() {
    return chatSwitchHolds === 0 && !!appStore.currentChatId;
  }

  /** Marks a chat switch as under way; the returned function ends it. */
  function holdChatSwitch() {
    chatSwitchHolds += 1;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      chatSwitchHolds -= 1;
      if (!chatOnScreenSettled()) return;
      const waiters = chatSwitchWaiters;
      chatSwitchWaiters = [];
      for (const wake of waiters) wake();
    };
  }

  function whenChatOnScreen() {
    if (chatOnScreenSettled()) return Promise.resolve();
    return new Promise((resolve) => chatSwitchWaiters.push(resolve));
  }

  /**
   * A send that threw before its run was under way (#919): the chat drops
   * what it took in, the run that never started is let go, and the draft goes
   * back into the composer. Each step on its own guard — the step that threw
   * may well be one of them.
   */
  function abandonSend({ userMessage, assistantMessage, run, error }) {
    toolLogDebug.record('send failed', {
      message: error?.message || String(error),
      stack: typeof error?.stack === 'string' ? error.stack.slice(0, 1200) : '',
      chatId: appStore.currentChatId ?? null,
    });
    // To main's log as well (#919): it forwards the renderer's errors.
    console.error('[chat] send failed:', error);
    // In place: the chat's array is what its run and the history hold on to.
    for (const message of [assistantMessage, userMessage]) {
      const at = message ? appStore.chatMessages.indexOf(message) : -1;
      if (at >= 0) appStore.chatMessages.splice(at, 1);
    }
    if (run && appStore.chatRuns.get(run.chatId) === run) {
      appStore.chatRuns.delete(run.chatId);
      runsAwaitingEnd.delete(run.runId);
    }
    toolLogDebug.guard('send failed: composer', () => {
      syncChatInFlight();
      returnDraft(userMessage);
    });
    toolLogDebug.guard('send failed: chat', () => {
      renderChatMessages();
      syncElapsedTicker();
      notifyRunsChanged();
    });
    // The note's line is a polite live region: it is read out as well.
    flashTokenUsageNote(t('chat.send.failed'), { ms: SEND_FAILED_NOTE_MS });
  }

  /** A draft that found its chat busy goes back into the composer. */
  function returnDraft(userMessage) {
    if (!chatInput.value.trim()) chatInput.value = userMessage.content;
    if (Array.isArray(userMessage.attachments) && userMessage.attachments.length > 0) {
      pendingAttachments = [...userMessage.attachments, ...pendingAttachments];
      renderAttachmentChips();
    }
    onInputChanged();
  }

  // A thumbnail rebuilt while the lightbox was open is gone; focus then goes
  // back to where the user writes (#595).
  const imageLightbox = initImageLightbox({ fallbackFocus: () => chatInput });

  const tokenBreakdownPanel = initTokenBreakdownPanel({
    trigger: chatTokenUsageEl,
    panel: chatTokenBreakdownEl,
    getState: () => ({
      breakdown: appStore.chatContextBreakdown,
      // The meter shows what the counter shows: against the step chosen now.
      fill: shownBudget(),
      usage: appStore.chatTokenUsage,
      inFlight: !!appStore.chatInFlight,
      // How much history this chat sends, and the steps to change it (#1555).
      budget: appStore.llmState?.historyBudget,
    }),
    // A step chosen in the panel belongs to the chat; the state it is drawn
    // from is main's, so it is read back before the panel redraws.
    onSetBudget: async (chars) => {
      const res = await api.setHistoryBudget(chars).catch(() => {
        // A broken call is the same answer as a refusal here: the panel says
        // the budget could not be set and keeps the step that holds.
        return null;
      });
      if (!res?.ok) return false;
      await refreshLlmState();
      // The counter answers the click, not the next request.
      syncChatTokenUsageDisplay();
      return true;
    },
    // Wer sieht, dass ein Skill 3.000 Token kostet, will ihn sofort
    // abschalten können (Issue #174).
    onOpenSkillSettings: (name) => openSkillSettings?.(name),
  });

  // The chat's estimated cost (#949), next to the token counter.
  const costPanel = initCostPanel({
    trigger: document.getElementById('chat-cost'),
    valueEl: document.getElementById('chat-cost-value'),
    panel: document.getElementById('chat-cost-breakdown'),
    getCost: () => appStore.chatCost,
    onOpenPriceSettings: (model) => openPriceSettings?.(model),
  });

  function setChatTokenUsage(usage, { breakdown = null, cost = null, compaction = null } = {}) {
    appStore.chatTokenUsage = coerceUsage(usage);
    appStore.chatContextBreakdown = breakdown;
    // The chat's condensed beginning comes with it as well (#1621); drawn with
    // the messages, which whoever hands it over draws next.
    appStore.chatCompaction = contracts.normalizeChatCompaction(compaction);
    // The chat's cost travels with its tokens (#949): whoever puts a chat on
    // screen hands over both, a new chat starts at none.
    appStore.chatCost = normalizeSessionCost(cost);
    syncChatTokenUsageDisplay();
    costPanel.refresh();
  }

  function resetChatTokenUsage() {
    setChatTokenUsage({ prompt: 0, completion: 0, total: 0 });
  }

  // Der Zaehler zeigt die Groesse des Kontextfensters, das zuletzt an das
  // Modell ging: die Prompt-Tokens der letzten LLM-Runde. Er wird pro Zug
  // ersetzt, nicht aufaddiert — der Verbrauch ueber den Chat ist keine
  /** The budget the last request ran under (#1555), or null before the first. */
  function lastRequestBudget() {
    return contracts.normalizeContextBudget(appStore.chatContextBreakdown?.budget);
  }

  /**
   * What the counter shows: the last request's history against the budget the
   * chat has now. A step picked in the panel shows at once; without one of
   * its own the chat follows the default the last request ran under.
   */
  function shownBudget() {
    return contracts.projectContextBudget(
      appStore.chatContextBreakdown?.budget,
      appStore.llmState?.historyBudget?.chars,
    );
  }

  const BUDGET_NOTE_KEYS = {
    warn: 'chat.tokens.budget.note.warn',
    critical: 'chat.tokens.budget.note.critical',
  };

  // Kontextgroesse. Seit #1555 zusammen mit dem Budget, gegen das sie zaehlt.
  // Since #1599 the fill is the provider's reported count wherever there is
  // one, held in the budget's unit (four characters a token) so that the
  // same division reads both back as tokens.
  function syncChatTokenUsageDisplay() {
    if (!chatTokenUsageEl) return;
    const usage = appStore.chatTokenUsage || createEmptyUsage();
    const budget = shownBudget();
    const used = budget ? formatTokensCompact(contracts.historyBudgetTokens(budget.usedChars)) : '';
    const room = budget ? formatTokensCompact(contracts.historyBudgetTokens(budget.chars)) : '';
    const figures = budget ? t('chat.tokens.budget', { used, budget: room }) : '';
    const note = budget && BUDGET_NOTE_KEYS[budget.level] ? t(BUDGET_NOTE_KEYS[budget.level]) : '';
    if (chatTokenUsageValueEl) {
      chatTokenUsageValueEl.textContent = budget ? figures : formatChatTokenUsage(usage.prompt);
      // The words sit in their own element: a chat column at its narrowest has
      // no room for them, and the two figures carry the state there (#1555).
      // The button's accessible name keeps them in every width.
      if (note) {
        const tail = chatTokenUsageValueEl.ownerDocument.createElement('span');
        tail.className = 'chat-token-usage__note';
        tail.textContent = ` \u00b7 ${note}`;
        chatTokenUsageValueEl.appendChild(tail);
      }
    }
    if (budget) chatTokenUsageEl.setAttribute('aria-label', note ? `${figures} \u00b7 ${note}` : figures);
    else chatTokenUsageEl.removeAttribute('aria-label');
    chatTokenUsageEl.classList.toggle('chat-token-usage--warn', budget?.level === 'warn');
    chatTokenUsageEl.classList.toggle('chat-token-usage--critical', budget?.level === 'critical');
    chatTokenUsageEl.title = budget
      ? t('chat.tokens.budget.title', {
        prompt: tokenCount(usage.prompt),
        completion: tokenCount(usage.completion),
        used,
        budget: room,
      })
      : t('chat.tokens.title', {
        prompt: tokenCount(usage.prompt),
        completion: tokenCount(usage.completion),
      });
    tokenBreakdownPanel.refresh();
  }

  function applyUsageFromResult(result) {
    // The chat's cost as main summed it (#949, #981), unlike the context size
    // below; a turn that cost nothing brings no sum and the shown one stays.
    if (result && 'chatCost' in result) {
      appStore.chatCost = normalizeSessionCost(result.chatCost);
      costPanel.refresh();
    }
    // contextUsage = letzte Runde (Kontext). Aeltere Engine-Ergebnisse ohne
    // das Feld liefern nur die Zugsumme; die ist dann das Beste, was wir haben.
    const usage = result?.contextUsage ?? result?.usage;
    if (!usage) return;
    appStore.chatTokenUsage = coerceUsage(usage);
    // Die Aufschlüsselung gehoert zu genau dieser Zahl (Issue #174) — fehlt
    // sie, bleibt keine alte stehen, die etwas anderes beschreibt.
    appStore.chatContextBreakdown = result?.contextBreakdown ?? null;
    syncChatTokenUsageDisplay();
    sayWhatStayedBehind();
  }

  /**
   * What the last request had to leave out (#1555), said once where the
   * figure stands. Quiet on purpose: once the budget is full this happens
   * every round, and a line in the conversation for each of them would be
   * noise — the panel keeps the same sentence for as long as it holds.
   */
  function sayWhatStayedBehind() {
    const budget = lastRequestBudget();
    if (!budget) return;
    if (budget.dropped > 0) {
      flashTokenUsageNote(t(budget.dropped === 1 ? 'chat.tokens.trimmed.one' : 'chat.tokens.trimmed.other', {
        count: tokenCount(budget.dropped),
      }));
      return;
    }
    if (budget.shortened > 0) {
      flashTokenUsageNote(t(budget.shortened === 1 ? 'chat.tokens.trimmed.outputs.one' : 'chat.tokens.trimmed.outputs.other', {
        count: tokenCount(budget.shortened),
      }));
    }
  }
  function syncChatSendButton() {
    const inFlight = !!appStore.chatInFlight;
    btnChatSend.classList.toggle('chat-send--stop', inFlight);
    btnChatSend.disabled = inFlight ? false : !activeProviderConfigured();
    // A click on a disabled button never reaches sendChatMessage, so the
    // button's own changes go into the debug buffer as well (#809).
    toolLogDebug.recordIfChanged('send button', { inFlight, disabled: btnChatSend.disabled });
    const sendLabel = t(inFlight ? 'chat.send.abort' : 'chat.send');
    btnChatSend.title = sendLabel;
    btnChatSend.setAttribute('aria-label', sendLabel);
    btnChatSend.innerHTML = inFlight ? CHAT_STOP_ICON_HTML : CHAT_SEND_ICON_HTML;
    // Die Aufschlüsselung sagt waehrend einer laufenden Anfrage dazu, dass
    // ihre Werte noch von der vorherigen stammen (Issue #174).
    tokenBreakdownPanel.refresh();
    try {
      onSendStateShown();
    } catch {
      // A view of the run state; it must not get in the way of the run.
    }
  }

  function appendReasoningDetails(bubble, reasoningText) {
    if (!reasoningText?.trim()) return;
    if (bubble.querySelector('.chat-reasoning-details')) return;
    const det = document.createElement('details');
    det.className = 'chat-reasoning-details';
    const sum = document.createElement('summary');
    sum.textContent = t('chat.reasoning.title');
    const body = document.createElement('pre');
    body.className = 'chat-reasoning-body';
    body.textContent = reasoningText;
    det.appendChild(sum);
    det.appendChild(body);
    const anchor = bubble.querySelector(':scope > .chat-md-streaming, :scope > .chat-md');
    if (anchor) bubble.insertBefore(det, anchor);
    else bubble.appendChild(det);
  }

  /** A text the model wrote between steps (#1488), finished: it is complete once a step follows. */
  function buildLeadText(text) {
    const lead = document.createElement('div');
    lead.className = 'chat-md chat-turn-lead';
    lead.replaceChildren(renderFinishedAnswer(text));
    showWorkspaceImages(lead).catch((error) => console.error('[chat] images of a text between steps:', error));
    return lead;
  }

  /**
   * Text and steps in the order they came (#1488): every group before the
   * last — its text, then its steps folded into one line — and the last
   * group's text, in a box above the last group's log. That log stays the
   * message's own child, as it was before: what sums up the whole answer —
   * changed files, images, the sandbox box — goes under it. Null when the
   * answer has one group without text before it, as every answer saved
   * before #1488.
   */
  function buildTurnHistory(groups) {
    const lastIndex = groups.length - 1;
    if (lastIndex < 1 && !groups[0]?.lead) return null;
    const box = document.createElement('div');
    box.className = 'chat-turn-history';
    groups.forEach((group, index) => {
      if (index === lastIndex) {
        if (group.lead) box.appendChild(buildLeadText(group.lead));
        return;
      }
      const segment = document.createElement('div');
      segment.className = 'chat-turn-segment';
      segment.dataset.turnGroup = String(index);
      if (group.lead) segment.appendChild(buildLeadText(group.lead));
      segment.appendChild(buildToolLog(group.steps, 'done'));
      box.appendChild(segment);
    });
    return box;
  }

  /** The steps of the answer's last group — all of them for an answer of one group. */
  function lastGroupSteps(groups) {
    return groups.length > 0 ? groups[groups.length - 1].steps : [];
  }

  function finalizeStreamingToolLog(wrap) {
    finalizeAllToolLines(wrap);
    wrap.classList.remove('chat-tool-log--running');
    wrap.classList.add('chat-tool-log--done');
    wrap.removeAttribute('aria-busy');
  }

  function finalizeStreamingAssistantBubble(bubble, message) {
    delete message.pendingToolLines;
    delete message.thinkingSince;
    delete message.toolRunning;
    delete message.runningCallIndex;
    delete message.permissionNote;
    bubble.querySelector('.chat-phase')?.remove();
    bubble.querySelector('.chat-reasoning-stream')?.remove();

    const toolLog = bubble.querySelector(':scope > .chat-tool-log');
    if (toolLog) {
      finalizeStreamingToolLog(toolLog);
    } else if (Array.isArray(message.toolTrace) && message.toolTrace.length > 0) {
      const anchor = bubble.querySelector(':scope > .chat-md-streaming');
      const groups = turnGroupsOf(message);
      const history = buildTurnHistory(groups);
      const log = buildToolLog(lastGroupSteps(groups), 'done');
      for (const part of [history, log]) {
        if (!part) continue;
        if (anchor) bubble.insertBefore(part, anchor);
        else bubble.appendChild(part);
      }
    }
    syncMessageChanges(bubble, message);

    appendReasoningDetails(bubble, message.reasoningText);

    // Ein noch ausstehender Frame des Streams wuerde gleich wieder den
    // Zwischenstand schreiben — samt Platzhaltern statt der Bilder (#244).
    cancelStreamRender();
    const streamEl = bubble.querySelector('.chat-md-streaming');
    if (streamEl) {
      streamEl.classList.remove('chat-md-streaming');
      streamedAnswers.delete(streamEl);
      streamEl.replaceChildren(renderFinishedAnswer(message.content || ''));
      // Erst jetzt: Waehrend des Streams stand hier nur ein Platzhalter.
      void showWorkspaceImages(streamEl);
    }
  }

  function syncChatBusyState() {
    const last = appStore.chatMessages[appStore.chatMessages.length - 1];
    const busy = !!(last && last.role === 'assistant' && last.streaming);
    chatLogEl.setAttribute('aria-busy', busy ? 'true' : 'false');
    syncLiveDot();
  }

  function announce(text) {
    if (!chatAnnouncerEl) return;
    chatAnnouncerEl.textContent = String(text || '').trim();
  }

  function announceError(text) {
    announce(`${t('chat.error.prefix')} ${text || ''}`);
  }

  /** An error bubble, the same from a full redraw and from a live settle (#591). */
  function buildErrorMessage(text, message = null) {
    const li = document.createElement('li');
    li.classList.add('chat-msg', 'assistant', 'error');
    const prefix = document.createElement('span');
    prefix.className = 'chat-msg-error-prefix';
    prefix.textContent = t('chat.error.prefix');
    li.appendChild(prefix);
    const textEl = document.createElement('div');
    textEl.className = 'chat-msg-text';
    textEl.textContent = text || '';
    li.appendChild(textEl);
    appendMessageActions(li, message, text ? text : null);
    return li;
  }

  /**
   * The row under a message (#1255): Copy, and what stands under it besides —
   * how long the turn took under an answer (#1254), the phone a question was
   * sent from (#1197). A message still being written gets it once it settles.
   */
  function appendMessageActions(li, message, copyText = copyTextOf(message)) {
    const copy = copyText !== null && typeof api.writeClipboardText === 'function'
      ? buildCopyButton(copyText, { writeClipboardText: (text) => api.writeClipboardText(text), announce })
      : null;
    let items;
    if (message?.role === 'user') {
      // Written on the phone (#1197): a quiet line under the bubble says so.
      const origin = messageOriginOf(message.origin);
      if (origin) li.classList.add('chat-msg--remote');
      items = [origin ? buildSentFromLine(origin) : null, skillOffers.lineFor(message), copy];
    } else {
      items = [copy, message ? buildTurnDurationLine(message) : null];
    }
    const row = buildMessageActions(items);
    if (row) li.appendChild(row);
  }

  /**
   * Under a turn whose run never settled (#979): the app was closed, crashed
   * or reloaded while it ran. The steps above it are the ones that finished.
   * The keys stay on the nodes, so a language switch translates them along.
   */
  function buildInterruptedNote() {
    const note = document.createElement('p');
    note.className = 'chat-interrupted-note';
    note.setAttribute('role', 'note');
    const label = document.createElement('strong');
    label.className = 'chat-interrupted-label';
    label.setAttribute('data-i18n', 'chat.interrupted.label');
    label.textContent = t('chat.interrupted.label');
    const text = document.createElement('span');
    text.setAttribute('data-i18n', 'chat.interrupted.text');
    text.textContent = t('chat.interrupted.text');
    note.append(label, ' ', text);
    return note;
  }

  /**
   * A chat answer as nodes, never as `innerHTML` on a live node (#402): the
   * images in it have no `src` yet, `showWorkspaceImages()` decides on them.
   * Its tables get their scrolling frame and number alignment here (#961).
   */
  function renderAnswer(markdown) {
    return prepareChatTables(inertHtmlFragment(markdownToSafeHtml(markdown)));
  }

  // Finished answers, rendered once (#998). A chat switch draws every message
  // of the chat again, and Markdown plus the sanitizer cost far more than
  // copying the nodes they produced. The key is the Markdown itself: an answer
  // renders the same in every chat and every folder — its images are resolved
  // on the copy, against the folder open at the time. The oldest entries go
  // once the answers held add up to more than the limit.
  const RENDERED_ANSWERS_MAX_CHARS = 2_000_000;
  const renderedAnswers = new Map();
  let renderedAnswersChars = 0;

  /** A finished answer as nodes of this document, from the cache where it is there. */
  function renderFinishedAnswer(markdown) {
    const key = String(markdown ?? '');
    let rendered = renderedAnswers.get(key);
    if (rendered) {
      renderedAnswers.delete(key);
      renderedAnswers.set(key, rendered);
    } else {
      rendered = renderAnswer(key);
      if (key.length <= RENDERED_ANSWERS_MAX_CHARS) {
        renderedAnswers.set(key, rendered);
        renderedAnswersChars += key.length;
        for (const old of renderedAnswers.keys()) {
          if (renderedAnswersChars <= RENDERED_ANSWERS_MAX_CHARS) break;
          renderedAnswers.delete(old);
          renderedAnswersChars -= old.length;
        }
      }
    }
    // The cached nodes belong to the inert document of `inertHtmlFragment` and
    // never go on screen themselves; only a copy does, and nothing that is done
    // to it — images filled in, tables framed — reaches the cache. The copy
    // buttons of its code blocks (#1493) go on the copy too: their listeners
    // and words belong to this document and this language.
    return addCodeBlockCopyButtons(document.importNode(rendered, true), {
      writeClipboardText: typeof api.writeClipboardText === 'function'
        ? (text) => api.writeClipboardText(text)
        : undefined,
      announce,
    });
  }

  // The answer that is streaming (#998). The blocks above its open one are
  // final (`closedMarkdownLength`): they stay on screen as they are, and each
  // frame renders only the open block again. Before, every frame rendered the
  // whole answer so far, so that a frame cost more the longer the answer got.
  // Each piece goes through the same sanitizer and lands as nodes, never as a
  // string glued to the next one. Kept per element, so a full redraw of the
  // list starts afresh with its new one.
  const streamedAnswers = new WeakMap();

  function renderStreamingAnswer(streamEl, markdown) {
    const text = String(markdown ?? '');
    let state = streamedAnswers.get(streamEl);
    if (!state || !text.startsWith(state.closed)) {
      state = { closed: '', closedNodes: 0, whole: false };
      streamedAnswers.set(streamEl, state);
      streamEl.replaceChildren();
    }
    if (!state.whole) {
      const closedLength = closedMarkdownLength(text.slice(state.closed.length));
      if (closedLength === null) {
        state.whole = true;
      } else if (closedLength > 0) {
        const closed = text.slice(state.closed.length, state.closed.length + closedLength);
        const blocks = renderAnswer(closed);
        while (streamEl.childNodes.length > state.closedNodes) streamEl.lastChild.remove();
        state.closedNodes += blocks.childNodes.length;
        streamEl.append(blocks);
        state.closed += closed;
      }
    }
    // Raw HTML or a link definition: such an answer renders as a whole, every
    // frame, as all of them did before.
    if (state.whole) {
      streamEl.replaceChildren(renderAnswer(text));
      return;
    }
    while (streamEl.childNodes.length > state.closedNodes) streamEl.lastChild.remove();
    streamEl.append(renderAnswer(text.slice(state.closed.length)));
  }

  /**
   * Bilder eines gerenderten Antwort-Knotens aufloesen (Issue #244). Relative
   * Pfade gelten gegen den **gerade** geoeffneten Ordner — ein in einem anderen
   * Workspace geoeffneter Verlauf zeigt deshalb Platzhalter statt fremder
   * Bilder, und auf den frueheren Ordner wird nie zugegriffen.
   */
  function showWorkspaceImages(container, { streaming = false } = {}) {
    return applyWorkspaceImages(container, { api, workspaceRoot: appStore.rootPath, streaming });
  }

  // The list follows new output only while the user is at its end (#587): a
  // run must not pull someone back down who scrolled up to read. The flag is
  // what the list looked like before an update — afterwards it has grown and
  // is never "at the bottom".
  const FOLLOW_SLACK_PX = 40;
  let followOutput = true;
  chatMessagesEl.addEventListener('scroll', () => {
    followOutput =
      chatMessagesEl.scrollHeight - chatMessagesEl.scrollTop - chatMessagesEl.clientHeight <= FOLLOW_SLACK_PX;
  }, { passive: true });

  function scrollToEnd() {
    chatMessagesEl.scrollTop = chatMessagesEl.scrollHeight;
    followOutput = true;
  }

  function followNewOutput() {
    if (followOutput) scrollToEnd();
  }

  let streamRenderRaf = 0;

  function cancelStreamRender() {
    if (!streamRenderRaf) return;
    cancelAnimationFrame(streamRenderRaf);
    streamRenderRaf = 0;
  }

  function scheduleStreamRender(streamEl, text) {
    if (!streamEl) return;
    cancelStreamRender();
    streamRenderRaf = requestAnimationFrame(() => {
      streamRenderRaf = 0;
      renderStreamingAnswer(streamEl, text);
      void showWorkspaceImages(streamEl, { streaming: true });
      followNewOutput();
    });
  }

  function updateStreamingChrome() {
    const last = appStore.chatMessages[appStore.chatMessages.length - 1];
    if (!last?.streaming) return;
    const bubble = chatMessagesEl.querySelector('.chat-msg.assistant:last-of-type');
    if (!bubble) return;
    syncPhaseLine(bubble.querySelector('.chat-phase'), last);
    syncToolLogSummary(bubble.querySelector(':scope > .chat-tool-log'), {
      thinking: isThinking(last),
      elapsedMs: thinkingElapsedMs(last),
    });
    const reasoningEl = bubble.querySelector('.chat-reasoning-stream');
    if (reasoningEl) {
      reasoningEl.textContent = last.reasoningText || '';
      if (last.reasoningText && last.reasoningText.length > 0) {
        reasoningEl.classList.remove('hidden');
      } else {
        reasoningEl.classList.add('hidden');
      }
    }
    followNewOutput();
  }

  /**
   * Sekundentakt beim Nachdenken (Issue #87): nur die Einzeiler-Zeile
   * nachziehen — kein Scrollen, damit der Nutzer währenddessen oben lesen kann.
   */
  function syncThinkingElapsed() {
    const last = appStore.chatMessages[appStore.chatMessages.length - 1];
    if (!last?.streaming || !isThinking(last)) return;
    const bubble = chatMessagesEl.querySelector('.chat-msg.assistant:last-of-type');
    if (!bubble) return;
    syncPhaseLine(bubble.querySelector('.chat-phase'), last);
    const wrap = bubble.querySelector(':scope > .chat-tool-log');
    if (wrap) syncToolLogSummary(wrap, { thinking: true, elapsedMs: thinkingElapsedMs(last) });
  }

  // Symbol fuer einen Anhang, dessen Datei nicht mehr da ist: Bildrahmen mit
  // Strich. Kein Emoji, kein Rot — der Zustand steht zusaetzlich als Text da.
  const MISSING_IMAGE_ICON_HTML =
    '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" ' +
    'stroke="currentColor" stroke-width="1.5" stroke-linecap="round">' +
    '<rect x="3" y="4.5" width="18" height="15" rx="2"/>' +
    '<path d="M3.5 16.5 8.5 11l3.5 3.5"/><circle cx="15.5" cy="9" r="1.4"/>' +
    '<path d="M4 20 20 4"/></svg>';

  /**
   * Bilder einer gesendeten Nachricht. Frisch eingefuegte Anhaenge tragen ihre
   * Daten noch selbst; aus dem Verlauf geladene nur eine Datei-Referenz — die
   * wird hier nachgeholt (Issue #94).
   */
  function buildAttachmentGallery(attachments) {
    const gallery = document.createElement('ul');
    gallery.className = 'chat-msg-attachments';
    for (const attachment of attachments) {
      gallery.appendChild(buildAttachmentTile(attachment));
    }
    return gallery;
  }

  function buildAttachmentTile(attachment) {
    const item = document.createElement('li');
    const label = attachment?.name || t('chat.attachment.fallbackName');

    const showImage = (src) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'chat-msg-attachment';
      button.setAttribute('aria-label', t('chat.attachment.zoom', { label }));
      button.title = label;
      const img = document.createElement('img');
      img.className = 'chat-msg-attachment-img';
      img.src = src;
      img.alt = label;
      button.appendChild(img);
      button.addEventListener('click', () => imageLightbox.open({ src, alt: label, trigger: button }));
      item.replaceChildren(button);
    };

    const showNote = (modifier, text) => {
      const box = document.createElement('div');
      box.className = `chat-msg-attachment chat-msg-attachment--${modifier}`;
      box.setAttribute('role', 'img');
      box.setAttribute('aria-label', `${label}: ${text}`);
      if (modifier === 'missing') {
        const icon = document.createElement('span');
        icon.className = 'chat-msg-attachment-icon';
        icon.setAttribute('aria-hidden', 'true');
        icon.innerHTML = MISSING_IMAGE_ICON_HTML;
        box.appendChild(icon);
      }
      const note = document.createElement('span');
      note.className = 'chat-msg-attachment-note';
      note.textContent = text;
      box.appendChild(note);
      item.replaceChildren(box);
    };

    const inlineUrl = toDataUrl(attachment);
    if (inlineUrl) {
      showImage(inlineUrl);
    } else if (attachment?.file) {
      showNote('loading', t('chat.attachment.loading'));
      void loadStoredAttachment(attachment, { showImage, showNote });
    } else {
      showNote('missing', t('chat.attachment.missing'));
    }
    return item;
  }

  async function loadStoredAttachment(attachment, { showImage, showNote }) {
    const chatId = appStore.currentChatId;
    const sessionAtLoad = appStore.chatSessionId;
    let result = null;
    try {
      result =
        typeof api.readChatAttachment === 'function'
          ? await api.readChatAttachment(chatId, attachment.file)
          : null;
    } catch {
      result = null;
    }
    // Der Nutzer kann inzwischen die Konversation gewechselt haben.
    if (sessionAtLoad !== appStore.chatSessionId) return;
    if (!result?.ok || !result.dataBase64) {
      showNote('missing', t('chat.attachment.missing'));
      return;
    }
    // Einmal geholt, bleibt das Bild am Anhang haengen: das naechste Rendern
    // kommt ohne IPC aus, und eine Anschlussfrage nimmt es wieder mit zum
    // Modell — sonst fiele es beim Weiterreden aus dem Kontext.
    attachment.dataBase64 = result.dataBase64;
    if (result.mediaType) attachment.mediaType = result.mediaType;
    showImage(toDataUrl(attachment));
  }

  /**
   * Draws the whole list. `follow: true` is a redraw in the middle of a run:
   * it keeps the user's place unless they were at the end (#587). Every other
   * caller — a switch, a send — lands at the end.
   */
  function renderChatMessages({ follow = false } = {}) {
    const keepScrollTop = follow && !followOutput ? chatMessagesEl.scrollTop : null;
    // Der Kurztitel in der Kopfzeile leitet sich aus der ersten Nutzerfrage
    // ab und steht deshalb erst nach dem Rendern der Nachrichten fest.
    syncChatTitle?.();
    chatMessagesEl.innerHTML = '';
    // Where the summary that went out in their place ends (#1621).
    const compaction = compactionInEffect();
    let drawnMessages = 0;
    for (const m of appStore.chatMessages) {
      if (compactionMarkerDue(compaction, drawnMessages)) {
        chatMessagesEl.appendChild(buildCompactionMarker(compaction, { renderSummary: renderFinishedAnswer }));
      }
      if (!m.greeting) drawnMessages += 1;
      if (m.isError) {
        chatMessagesEl.appendChild(buildErrorMessage(m.content, m));
        continue;
      }
      const li = document.createElement('li');
      const roleClass = m.role === 'user' ? 'user' : 'assistant';
      li.classList.add('chat-msg', roleClass);
      if (m.role === 'assistant') {
        if (m.streaming) {
          const phaseEl = document.createElement('div');
          phaseEl.className = 'chat-phase';
          syncPhaseLine(phaseEl, m);
          li.appendChild(phaseEl);

          const reasoningEl = document.createElement('pre');
          reasoningEl.className = 'chat-reasoning-stream';
          reasoningEl.textContent = m.reasoningText || '';
          if (!(m.reasoningText && m.reasoningText.length)) {
            reasoningEl.classList.add('hidden');
          }
          li.appendChild(reasoningEl);

          // A step that is running is not thinking, even if the phase says so
          // — without this a chat opened again mid-run showed its running
          // step as done (#320).
          // Text and steps in the order they came (#1488): the groups so
          // far above, the group still running as the log below them.
          const groups = turnGroupsOf(m);
          const history = buildTurnHistory(groups);
          if (history) li.appendChild(history);
          const toolLog = buildToolLog(lastGroupSteps(groups), 'running', m.pendingToolLines, {
            thinking: isThinking(m) && !m.toolRunning,
            elapsedMs: thinkingElapsedMs(m),
          });
          const runningRow = m.toolRunning ? [...toolLog.querySelectorAll('.chat-tool-lines > .chat-tool-line--running')].pop() : null;
          if (runningRow) {
            if (Number.isInteger(m.runningCallIndex)) runningRow.dataset.callIndex = String(m.runningCallIndex);
            if (m.permissionNote) showPermissionNote(runningRow, m.permissionNote);
            syncToolLogSummary(toolLog, { thinking: false, elapsedMs: thinkingElapsedMs(m) });
          }
          li.appendChild(toolLog);
          syncMessageChanges(li, m);

          // Freigabe-Karten (Issue #67) stehen sichtbar zwischen Tool-Log und
          // Antworttext – außerhalb des eingeklappten Logs.
          const cardsBox = document.createElement('div');
          cardsBox.className = 'chat-approval-cards';
          li.appendChild(cardsBox);

          const stream = document.createElement('div');
          stream.className = 'chat-md-streaming chat-md';
          renderStreamingAnswer(stream, m.content || '');
          void showWorkspaceImages(stream, { streaming: true });
          li.appendChild(stream);
          approvalCards?.mount(li, m);
        } else {
          if (Array.isArray(m.toolTrace) && m.toolTrace.length > 0) {
            const groups = turnGroupsOf(m);
            const history = buildTurnHistory(groups);
            if (history) li.appendChild(history);
            li.appendChild(buildToolLog(lastGroupSteps(groups), 'done'));
            syncMessageChanges(li, m);
          }
          if (m.reasoningText && m.reasoningText.trim()) {
            const det = document.createElement('details');
            det.className = 'chat-reasoning-details';
            const sum = document.createElement('summary');
            sum.textContent = t('chat.reasoning.title');
            const body = document.createElement('pre');
            body.className = 'chat-reasoning-body';
            body.textContent = m.reasoningText;
            det.appendChild(sum);
            det.appendChild(body);
            li.appendChild(det);
          }
          const inner = document.createElement('div');
          inner.className = 'chat-md';
          inner.replaceChildren(renderFinishedAnswer(m.content));
          void showWorkspaceImages(inner);
          li.appendChild(inner);
          if (m.interrupted) li.appendChild(buildInterruptedNote());
          // Karten des abgeschlossenen Zuges (Entscheidung, Verfall, Abbruch)
          // bleiben an ihrer Nachricht, bis der Chat gewechselt wird.
          approvalCards?.mount(li, m);
          appendMessageActions(li, m);
        }
      } else if (taskOriginOf(m.origin)) {
        // The answer of a task in the background, handed to the model (#1475):
        // Snotra wrote it, not the user — a quiet note, its text folded.
        li.classList.add('chat-msg--task-handover');
        li.appendChild(buildTaskHandover(m, taskOriginOf(m.origin)));
      } else {
        if (Array.isArray(m.attachments) && m.attachments.length > 0) {
          li.appendChild(buildAttachmentGallery(m.attachments));
        }
        if (m.content) {
          const textEl = document.createElement('div');
          textEl.className = 'chat-msg-text';
          textEl.textContent = m.content;
          li.appendChild(textEl);
        }
        appendMessageActions(li, m);
      }
      chatMessagesEl.appendChild(li);
    }
    skillOffers.sync();
    syncChatBusyState();
    tasksBar.sync();
    if (keepScrollTop === null) scrollToEnd();
    else chatMessagesEl.scrollTop = keepScrollTop;
  }

  /**
   * The message that hands a background task's answer to the model (#1475).
   * Its first paragraph tells the model who wrote it; the user sees the
   * task's name and, unfolded, what the task gave back.
   */
  function buildTaskHandover(message, origin) {
    const details = document.createElement('details');
    details.className = 'chat-task-handover';
    const summary = document.createElement('summary');
    summary.className = 'chat-task-handover-summary';
    summary.insertAdjacentHTML(
      'afterbegin',
      '<svg class="chat-task-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>'
    );
    summary.append(t('chat.task.handover', { title: origin.title }));
    const text = document.createElement('div');
    text.className = 'chat-msg-text';
    const content = typeof message.content === 'string' ? message.content : '';
    const framed = content.startsWith('[') ? content.indexOf(']\n\n') : -1;
    text.textContent = framed > 0 ? content.slice(framed + 3) : content;
    details.append(summary, text);
    return details;
  }

  function seedGreetingIfWorkspace(workspaceRoot) {
    const greeting = buildGreetingMessage(workspaceRoot);
    if (greeting) appStore.chatMessages.push(greeting);
  }

  /**
   * Why the history does not take this session's chats (#977): `null` while
   * saves go through. The banner under the chat header says so until a save
   * succeeds again — the chats of this session are otherwise gone after quit,
   * and nothing else would tell.
   */
  let saveProblem = null;

  function setSaveProblem(problem) {
    if (problem === saveProblem) return;
    const wasSaving = saveProblem === null;
    saveProblem = problem;
    if (!chatSaveNoticeEl) return;
    chatSaveNoticeEl.hidden = problem === null;
    if (problem === null) return;
    const key = SAVE_PROBLEM_TEXT_KEYS[problem];
    // Kept on the element, so a language switch translates it along.
    chatSaveNoticeTextEl.setAttribute('data-i18n', key);
    chatSaveNoticeTextEl.textContent = t(key);
    // Said once when saving stops, not again with every save that fails after it.
    if (wasSaving) announce(`${t('chat.saveNotice.heading')} ${t(key)}`);
  }

  /**
   * Main saved a chat of a run, or could not (#981). The banner follows what
   * main says (#977), and the history column shows the new state — it stands
   * next to the chat since epic #223 and would show the old title and time.
   */
  function onChatSaved(payload) {
    if (payload?.problem === 'unreadable') setSaveProblem(SAVE_PROBLEMS.UNREADABLE);
    else if (payload?.problem === 'failed') setSaveProblem(SAVE_PROBLEMS.FAILED);
    else setSaveProblem(null);
    if (payload?.ok === true) onChatPersisted();
  }

  /**
   * Meldet zurueck, ob eine vorhandene Konversation wiederhergestellt wurde —
   * der Start richtet die mittlere Spalte danach aus (Issue #208).
   */
  async function loadChatForWorkspace(workspaceRoot) {
    const release = holdChatSwitch();
    try {
      return await showChatForWorkspace(workspaceRoot);
    } finally {
      release();
    }
  }

  async function showChatForWorkspace(workspaceRoot) {
    stopChatVoiceListening();
    appStore.chatSessionId += 1;

    const hist = await api.getChatHistory();
    const sessions = Array.isArray(hist?.sessions) ? hist.sessions : [];
    let { session: restore, wasActive } = pickSessionToRestore(sessions, hist?.activeChatId);
    // The list has no messages (#985): the chat brings its own — unless its
    // run is still in memory, which is newer than its file. One that cannot
    // be read leaves the folder on a new chat, as an empty history would.
    if (restore && !canAttachChat(restore.id)) {
      const full = (await api.getChatSession(restore.id))?.session;
      restore = full && Array.isArray(full.messages) && full.messages.length > 0 ? full : null;
      if (!restore) wasActive = false;
    }
    // A run in the chat just shown goes on in the background (#320).
    detachCurrentChat();
    if (restore) {
      // Still running in memory, that state is newer than the file.
      if (!attachChat(restore.id)) {
        appStore.currentChatId = restore.id;
        appStore.currentChatWorkspace = workspaceRoot || null;
        appStore.chatMessages = restore.messages;
        appStore.currentChatTitle = restore.title || '';
        appStore.currentChatTaskKind = restore.taskKind || null;
        // The chat's last breakdown comes with it (#1565): the counter keeps its
        // budget figures, the panel its rows.
        setChatTokenUsage(restore.tokenUsage, { breakdown: restore.contextBreakdown ?? null, cost: restore.cost, compaction: restore.compaction });
      }
      syncChatInFlight(); // before the round trips, see startNewChat (#411)
      // Drawn before the round trips as well: from here on this chat's run
      // counts as on screen, and its events would otherwise land in the list
      // of the chat that was there before (#593).
      clearComposer();
      renderChatMessages();
      // Die zuletzt gefuehrte Konversation wird damit auch die aktive dieses
      // Ordners — sonst begaenne der naechste Wechsel wieder von vorn.
      if (!wasActive) await api.setActiveChatId(restore.id);
      // Automatisch hergestellt (App-Start, Ordnerwechsel): Modell und Modus
      // dieses Chats gelten wieder — „Auto“ aber nicht, das faellt auf
      // „Intelligent“ zurueck (Issue #211).
      await activateChatSession(restore.id, CHAT_ACTIVATION.AUTO);
      afterChatSwitch();
      return { restored: true, wasActive };
    }
    if (hist?.activeChatId) await api.setActiveChatId(null);
    appStore.currentChatId = crypto.randomUUID();
    appStore.currentChatWorkspace = workspaceRoot || null;
    appStore.chatMessages = [];
    appStore.currentChatTitle = '';
    appStore.currentChatTaskKind = null;
    seedGreetingIfWorkspace(appStore.currentChatWorkspace);
    resetChatTokenUsage();
    syncChatInFlight(); // before the round trip, see startNewChat (#411)
    clearComposer();
    renderChatMessages();
    await activateChatSession(appStore.currentChatId, CHAT_ACTIVATION.AUTO);
    afterChatSwitch();
    return { restored: false, wasActive: false };
  }

  async function startNewChat() {
    const release = holdChatSwitch();
    try {
      await showNewChat();
    } finally {
      release();
    }
  }

  async function showNewChat() {
    stopChatVoiceListening();
    // A run in the chat just left goes on in the background (#320).
    detachCurrentChat();
    appStore.chatSessionId += 1;
    appStore.currentChatId = crypto.randomUUID();
    appStore.currentChatWorkspace = appStore.rootPath || null;
    appStore.chatMessages = [];
    appStore.currentChatTitle = '';
    appStore.currentChatTaskKind = null;
    seedGreetingIfWorkspace(appStore.currentChatWorkspace);
    resetChatTokenUsage();
    clearComposer();
    // The composer belongs to the new chat from here on, not only once the
    // round trips below are done — until then it showed the old chat's stop
    // button (#411). The list follows at once as well (#593).
    syncChatInFlight();
    renderChatMessages();
    await api.setActiveChatId(null);
    // Neuer Chat: Standard-Modell aus den Einstellungen, Modus „Intelligent“.
    await activateChatSession(appStore.currentChatId, CHAT_ACTIVATION.EXPLICIT);
    afterChatSwitch();
  }

  function finalizeInFlightAssistantMessage() {
    const last = appStore.chatMessages[appStore.chatMessages.length - 1];
    if (!last || last.role !== 'assistant' || !last.streaming) return false;
    last.streaming = false;
    last.phase = 'idle';
    const bubble = chatMessagesEl.querySelector('.chat-msg.assistant:last-of-type');
    if (bubble) {
      finalizeStreamingAssistantBubble(bubble, last);
      syncChatBusyState();
      followNewOutput();
      return true;
    }
    renderChatMessages({ follow: true });
    return true;
  }

  // --- Runs per chat (#320) --------------------------------------------------
  //
  // A run belongs to the chat it was started in, not to the screen. While its
  // chat is on screen, the chat's data lives in `appStore` as it always did and
  // the run draws into the list. When another chat takes the screen, the run
  // takes its chat along (`run.chat`) and goes on writing into those messages
  // without touching the list; opening the chat again puts it back on screen.

  let runSeq = 0;
  // Chats deleted in this session: a name that arrives late does not show (#981).
  const deletedChats = new Set();


  function isRunning(run) {
    return !!run && !run.settled && !run.aborted;
  }

  /**
   * The line of changed files under a message's tool log (#348). A click
   * opens the diff of that file — every change this message made to it.
   */
  function syncMessageChanges(messageEl, message) {
    // What the sandbox refused (#792) stands first, right under the log —
    // and takes the place of a sandbox card whose answer it holds now.
    syncSandboxBlocked(messageEl, message?.toolTrace, { homeDir: getHomeDir() });
    // A result that looked like a prompt injection (#1011) stands below it.
    syncInjectionFlags(messageEl, message?.toolTrace);
    // Delegated tasks (#264) stand right under the log, above both boxes.
    syncTaskCards(messageEl, message?.toolTrace);
    approvalCards?.retireRecorded?.(messageEl, message);
    syncChangesStrip(messageEl, changedFilesOf(message?.toolTrace), {
      isLive: changesAreLive,
      onOpen: (file) => showFileChanges({ relativePath: file.relativePath, changes: file.changes }),
    });
    // What it looked at with view_image (#1478), as chips like the files.
    syncViewedImages(messageEl, viewedImagesOf(message?.toolTrace), {
      api,
      chatId: appStore.currentChatId,
      onOpen: (relativePath) => openGeneratedImage(relativePath),
    }).catch((error) => console.warn('[chat] viewed images not drawn:', error));
    // The images it generated stand right under those lines (#85).
    void syncGeneratedImages(messageEl, generatedImagesOf(message?.toolTrace), {
      api,
      workspaceRoot: appStore.rootPath,
      onOpen: (relativePath) => openGeneratedImage(relativePath),
    });
  }

  function isOnScreen(run) {
    return !!run && !run.chat && run.chatId === appStore.currentChatId;
  }

  /** `'running'`, `'awaiting'` (a card waits for the user) or `null`. */
  function runStateOf(chatId) {
    const run = appStore.chatRuns.get(chatId);
    if (!isRunning(run)) return null;
    return approvalCards?.pendingChatIds?.().has(chatId) ? 'awaiting' : 'running';
  }

  /** The chat on screen plus every chat that still has its run in memory. */
  function liveChatIds() {
    return new Set([appStore.currentChatId || null, ...appStore.chatRuns.keys()]);
  }

  function syncChatInFlight() {
    appStore.chatInFlight = isRunning(appStore.chatRuns.get(appStore.currentChatId));
    syncChatSendButton();
  }

  function notifyRunsChanged() {
    try {
      onRunsChanged();
    } catch {
      // The history column is a view; it must not get in the way of a run.
    }
  }

  // Sekundentakt für die Denkzeit (Issue #87). One for all runs: it only ever
  // touches the chat on screen, and stops once nothing is running.
  let elapsedTicker = 0;
  function syncElapsedTicker() {
    const anyRunning = [...appStore.chatRuns.values()].some(isRunning);
    if (anyRunning && !elapsedTicker) {
      elapsedTicker = setInterval(syncThinkingElapsed, 1000);
    } else if (!anyRunning && elapsedTicker) {
      clearInterval(elapsedTicker);
      elapsedTicker = 0;
    }
  }

  function currentChatSnapshot() {
    return {
      id: appStore.currentChatId,
      workspaceRoot: appStore.currentChatWorkspace,
      messages: appStore.chatMessages,
      title: appStore.currentChatTitle,
      taskKind: appStore.currentChatTaskKind,
      tokenUsage: appStore.chatTokenUsage,
      contextBreakdown: appStore.chatContextBreakdown,
      cost: appStore.chatCost,
      compaction: appStore.chatCompaction,
    };
  }

  /** Before another chat takes the screen: a running chat takes its data along. */
  function detachCurrentChat() {
    const run = appStore.chatRuns.get(appStore.currentChatId);
    if (run && !run.chat) run.chat = currentChatSnapshot();
    // A frame still due would draw the old chat's stream into the next one.
    cancelStreamRender();
  }

  /** Whether this chat is in memory with its run — then it opens from there, not from disk. */
  function canAttachChat(chatId) {
    return !!appStore.chatRuns.get(chatId)?.chat;
  }

  /** Puts a chat that still has its run in memory back on screen. */
  function attachChat(chatId) {
    const run = appStore.chatRuns.get(chatId);
    if (!run?.chat) return false;
    const chat = run.chat;
    run.chat = null;
    appStore.currentChatId = chat.id;
    appStore.currentChatWorkspace = chat.workspaceRoot;
    appStore.chatMessages = chat.messages;
    appStore.currentChatTitle = chat.title;
    appStore.currentChatTaskKind = chat.taskKind || null;
    setChatTokenUsage(chat.tokenUsage, { breakdown: chat.contextBreakdown, cost: chat.cost, compaction: chat.compaction });
    return true;
  }

  /** After the screen switched chats: the send button, the cards and the history follow. */
  function afterChatSwitch() {
    skillOffers.forget();
    onChatSwitched?.();
    syncChatInFlight();
    approvalCards?.retainChats?.(liveChatIds());
    notifyRunsChanged();
  }

  /** The chat is being deleted: its run stops and must not write the chat back. */
  function discardChatRun(chatId) {
    deletedChats.add(chatId);
    const run = appStore.chatRuns.get(chatId);
    if (!run) return;
    run.discarded = true;
    if (!run.settled && !run.aborted) {
      run.aborted = true;
      if (typeof api.abortChat === 'function') api.abortChat(chatId);
    }
    appStore.chatRuns.delete(chatId);
    syncChatInFlight();
    syncElapsedTicker();
    notifyRunsChanged();
  }

  // How long a run waits for its end marker once its result is in (#721).
  // The marker follows the events; this only matters if it never comes.
  const RUN_END_GRACE_MS = 10000;
  // runId → run, from the send until its end marker or its grace ran out.
  const runsAwaitingEnd = new Map();

  function expectRunEnd(run) {
    run.ended = new Promise((resolve) => {
      run.markEnded = resolve;
    });
    runsAwaitingEnd.set(run.runId, run);
  }

  function onRunEnd(payload) {
    const run = runsAwaitingEnd.get(payload?.runId);
    toolLogDebug.record('run-end', { runId: payload?.runId ?? null, known: !!run });
    if (run && run.chatId === payload?.chatId) run.markEnded();
  }

  /**
   * A turn this window did not start — one a phone sent (#1194) — has saved
   * its question. The window follows it as one of its own: the question and
   * a streaming answer go into the chat, and the turn's events, which arrive
   * on the same channels, find their run. Main keeps the chat (#981), so
   * there is no reply to settle on: the run ends with its `run-end`, and the
   * chat on screen is then drawn from what main saved.
   */
  function onTurnStarted(payload) {
    const chatId = typeof payload?.chatId === 'string' && payload.chatId ? payload.chatId : null;
    const runId = typeof payload?.runId === 'string' && payload.runId ? payload.runId : null;
    if (!chatId || !runId || deletedChats.has(chatId)) return;
    // A run of this window in the chat: main does not let a second one in.
    if (isRunning(appStore.chatRuns.get(chatId))) {
      toolLogDebug.record('turn-started ignored', { chatId, runId });
      return;
    }
    const userMessage = { role: 'user', content: typeof payload.content === 'string' ? payload.content : '' };
    // Marked from its first moment on screen, as main stores it (#1197) —
    // a phone's question, or a task's answer handed on (#1475).
    const origin = messageOriginOf(payload.origin);
    if (origin) userMessage.origin = origin;
    const taskOrigin = taskOriginOf(payload.origin);
    if (taskOrigin) userMessage.origin = { kind: 'task', client: taskOrigin.title };
    const assistantMessage = {
      role: 'assistant',
      content: '',
      toolTrace: [],
      pendingToolLines: [],
      reasoningText: '',
      streaming: true,
      phase: 'waiting',
      thinkingSince: Date.now(),
    };
    const onScreen = chatId === appStore.currentChatId && !canAttachChat(chatId);
    const run = {
      chatId,
      runId,
      // A remote turn works in the folder open at the desktop (#1194).
      toolRoot: appStore.rootPath,
      assistantMessage,
      aborted: false,
      settled: false,
      discarded: false,
      followed: true,
      chat: onScreen ? null : {
        id: chatId,
        workspaceRoot: null,
        messages: [userMessage, assistantMessage],
        title: '',
        tokenUsage: null,
        contextBreakdown: null,
        cost: null,
      },
    };
    if (onScreen) appStore.chatMessages.push(userMessage, assistantMessage);
    appStore.chatRuns.set(chatId, run);
    expectRunEnd(run);
    run.ended.then(() => settleFollowedRun(run)).catch((error) => console.error('[chat] a followed turn did not settle:', error));
    approvalCards?.beginRun(chatId, assistantMessage);
    syncChatInFlight();
    syncElapsedTicker();
    notifyRunsChanged();
    if (onScreen) renderChatMessages({ follow: true });
    else fillFollowedChat(run, userMessage).catch((error) => console.error('[chat] a followed chat could not be filled in:', error));
  }

  /**
   * A followed turn in a chat off screen carries its chat, so that opening it
   * shows the turn running (#320): the messages before the question come
   * from what main saved, put in front of the turn in place — the chat may be
   * on screen by the time they arrive.
   */
  async function fillFollowedChat(run, userMessage) {
    let session = null;
    try {
      session = (await api.getChatSession(run.chatId))?.session;
    } catch (error) {
      // The turn still shows; only what came before it is missing.
      toolLogDebug.record('followed chat not read', { chatId: run.chatId, message: error?.message || String(error) });
      return;
    }
    if (!session || !Array.isArray(session.messages) || appStore.chatRuns.get(run.chatId) !== run) return;
    let question = session.messages.length - 1;
    while (question >= 0 && session.messages[question]?.role !== 'user') question -= 1;
    const before = question >= 0 ? session.messages.slice(0, question) : session.messages;
    const messages = run.chat ? run.chat.messages : appStore.chatMessages;
    if (messages.indexOf(userMessage) !== 0) return;
    messages.splice(0, 0, ...before);
    if (run.chat) {
      run.chat.workspaceRoot = session.workspaceRoot || null;
      run.chat.title = session.title || '';
      run.chat.tokenUsage = session.tokenUsage ?? null;
      run.chat.contextBreakdown = session.contextBreakdown ?? null;
      run.chat.compaction = session.compaction ?? null;
      run.chat.cost = session.cost ?? null;
    } else if (isOnScreen(run)) {
      renderChatMessages({ follow: true });
    }
  }

  /** A followed turn ended: its run goes, and the chat on screen shows what main saved. */
  async function settleFollowedRun(run) {
    run.settled = true;
    const last = run.assistantMessage;
    last.streaming = false;
    last.phase = 'idle';
    delete last.pendingToolLines;
    delete last.thinkingSince;
    delete last.toolRunning;
    delete last.runningCallIndex;
    delete last.permissionNote;
    if (appStore.chatRuns.get(run.chatId) !== run) return;
    const onScreen = isOnScreen(run);
    appStore.chatRuns.delete(run.chatId);
    syncChatInFlight();
    syncElapsedTicker();
    approvalCards?.retainChats?.(liveChatIds());
    notifyRunsChanged();
    // Off screen, the chat opens from main's copy next time.
    if (!onScreen || pageUnloading) return;
    const session = (await api.getChatSession(run.chatId))?.session;
    // Switched away meanwhile, or a new turn began: that one shows.
    if (!session || !Array.isArray(session.messages) || appStore.currentChatId !== run.chatId || appStore.chatRuns.has(run.chatId)) return;
    appStore.chatMessages = session.messages;
    appStore.currentChatTaskKind = session.taskKind || null;
    setChatTokenUsage(session.tokenUsage, { breakdown: session.contextBreakdown ?? null, cost: session.cost, compaction: session.compaction });
    renderChatMessages({ follow: true });
    if (session.title) showChatName(run.chatId, session.title);
  }

  /**
   * The result of a run comes back as the reply to its invoke, its events as
   * pushes — and the reply can overtake them (#721). Settling on the reply
   * alone turned every event still on its way into a late one: dropped as
   * "settled", the tool line kept its start wording and a changed file lost
   * its diff. So the run settles once its end marker is in as well, which
   * main sends behind the last event.
   */
  async function whenRunEnded(run) {
    let timer;
    const grace = new Promise((resolve) => {
      timer = setTimeout(() => resolve(false), RUN_END_GRACE_MS);
    });
    const ended = await Promise.race([run.ended.then(() => true), grace]);
    clearTimeout(timer);
    runsAwaitingEnd.delete(run.runId);
    if (!ended) toolLogDebug.record('run-end missing', { runId: run.runId, chatId: run.chatId });
  }

  /**
   * The run an event belongs to (#320). Events name their chat and their run;
   * a late event of an earlier turn, or of a run that has ended, finds nothing.
   */
  function runForEvent(payload) {
    const chatId = typeof payload?.chatId === 'string' ? payload.chatId : null;
    const run = chatId ? appStore.chatRuns.get(chatId) : null;
    const last = run?.assistantMessage;
    let dropped = null;
    if (!run) dropped = 'no run';
    else if (run.settled) dropped = 'settled';
    else if (run.runId !== payload?.runId) dropped = 'other run';
    else if (!last || last.role !== 'assistant' || !last.streaming) dropped = 'not streaming';
    if (!dropped) return run;
    // Why an event found nothing, for a tool log that stopped mid-run (#721).
    toolLogDebug.record('dropped', { reason: dropped, chatId, runId: payload?.runId ?? null, current: run?.runId ?? null });
    return null;
  }

  /** What a permission event says about the running step: waiting, denied, expired — or nothing. */
  function permissionNoteFor(p) {
    if (p.event === 'awaiting') return 'awaiting';
    if (p.event !== 'resolved') return null;
    const allowed = typeof p.response === 'string' && p.response !== 'deny';
    if (allowed) return null;
    return p.response === 'deny' ? 'denied' : 'expired';
  }

  const PERMISSION_NOTES = Object.freeze({
    awaiting: { suffix: 'tools.line.suffix.awaiting', state: 'awaiting' },
    denied: { suffix: 'tools.line.suffix.denied', state: 'denied' },
    expired: { suffix: 'tools.line.suffix.expired', state: 'cancelled' },
  });

  /** Warten und Entscheidung an der Tool-Zeile sichtbar machen (Issue #67). */
  function showPermissionNote(row, note) {
    if (!row) return;
    const textEl = row.querySelector('.chat-tool-line-text');
    const base = row.dataset.baseText || textEl?.textContent || '';
    if (!row.dataset.baseText) row.dataset.baseText = base;
    const shown = PERMISSION_NOTES[note];
    setToolLineText(row, shown ? `${base} · ${t(shown.suffix)}` : base);
    if (shown) row.dataset.permission = shown.state;
    else if (note === 'allowed') row.dataset.permission = 'allowed';
  }

  function onChatDelta(payload) {
    const run = runForEvent(payload);
    if (!run) return;
    const last = run.assistantMessage;
    const hadContent = !!(last.content && last.content.length > 0);
    last.content = (last.content || '') + (payload?.text || '');
    if (last.content) delete last.thinkingSince;
    // Off screen, the message is all there is; the list is drawn from it on return.
    if (!isOnScreen(run)) return;
    const streamEl = chatMessagesEl.querySelector('.chat-msg.assistant:last-of-type .chat-md-streaming');
    if (streamEl) {
      scheduleStreamRender(streamEl, last.content);
    } else {
      renderChatMessages({ follow: true });
    }
    // Erster Text: „denkt nach“ endet, Phasen-Zeile und Einzeiler nachziehen.
    if (!hadContent && last.content) updateStreamingChrome();
  }

  function onChatToolLine(payload) {
    toolLogDebug.record('tool-line', compactToolLinePayload(payload));
    const run = runForEvent(payload);
    if (!run) return;
    const last = run.assistantMessage;

    const phase =
      typeof payload === 'object' && payload !== null && payload.phase
        ? payload.phase
        : 'start';
    // Main liefert fertige Anzeige-Zeilen in payload.line (Rohdaten optional für Debug).
    const line = typeof payload?.line === 'string' ? payload.line : '';
    if (!line) return;
    // The proposal's done line comes after main saved the answer, so the
    // composer pill reads the new state from here on (#774).
    if (phase === 'done' && payload?.tool === PROPOSE_CONFIG_CHANGE_TOOL) onConfigChanged(run.chatId ?? null);
    const callIndex = Number.isInteger(payload?.callIndex) ? payload.callIndex : null;
    // Ein Tool-Ereignis beendet die Denkpause; 'done' allein nicht — danach
    // kommt sofort 'waiting' für die nächste Runde (Issue #87).
    if (phase !== 'done') delete last.thinkingSince;
    if (!Array.isArray(last.toolTrace)) last.toolTrace = [];
    if (!Array.isArray(last.pendingToolLines)) last.pendingToolLines = [];

    // The text written before a call closes (#1488): it leaves the answer's
    // running text and opens the group the call runs in, above its line. A
    // start always begins a new stretch of text — what follows is new.
    let regroup = false;
    if (phase === 'pending' || phase === 'start') {
      const text = last.content || '';
      if (text.trim()) {
        last.pendingLead = `${last.pendingLead || ''}${text}`;
        regroup = true;
      }
      if (text && (phase === 'start' || text.trim())) last.content = '';
    }

    // Zustand im Store: toolTrace = ausgeführte Tools (wird persistiert),
    // pendingToolLines = vom Modell noch gestreamte Aufrufe (nur Anzeige).
    // Der Tool-Name kommt mit dem Event und bleibt im Verlauf stehen —
    // daraus entstehen Symbol und gruppierte Zusammenfassung (#60).
    const tool = typeof payload?.tool === 'string' ? payload.tool : '';
    const skill = typeof payload?.skill === 'string' ? payload.skill : '';
    // The tool's category comes from its descriptor in main (#1008).
    const category = typeof payload?.category === 'string' ? payload.category : '';
    const permission =
      payload?.permission && typeof payload.permission === 'object' ? payload.permission : null;
    const changes = phase === 'done' ? normalizeChanges(payload?.changes) : undefined;
    if (changes) markChangesLive(changes);
    // What the sandbox refused (#792) comes with the done line, like changes.
    const sandboxBlocked = phase === 'done' ? payload?.sandboxBlocked : undefined;
    const sandboxDecision = phase === 'done' ? payload?.sandboxDecision : undefined;
    const sandboxLive = phase === 'done' ? payload?.sandboxLive : undefined;
    const sandboxOutside = phase === 'done' ? payload?.sandboxOutside : undefined;
    const injectionFlag = phase === 'done' ? payload?.injectionFlag : undefined;
    // The phone answered the step's card (#1197): it says so on its row.
    const answeredBy = phase === 'done' ? payload?.answeredBy : undefined;
    // A delegated task comes with its done line as it ended (#264).
    const task = phase === 'done' ? payload?.task : undefined;
    const entry = toolTraceEntryForStore({
      line, tool, skill, category, permission, changes, sandboxBlocked, sandboxDecision, sandboxLive, sandboxOutside, injectionFlag, answeredBy, task,
    });
    if (phase === 'pending') {
      const existing = last.pendingToolLines.find((p) => p.callIndex === callIndex);
      if (existing) {
        existing.line = line;
        if (tool) existing.tool = tool;
        if (skill) existing.skill = skill;
        if (category) existing.category = category;
      } else {
        last.pendingToolLines.push({
          callIndex,
          line,
          tool: tool || undefined,
          skill: skill || undefined,
          category: category || undefined,
        });
      }
    } else if (phase === 'start') {
      const pendingPos = last.pendingToolLines.findIndex((p) => p.callIndex === callIndex);
      if (pendingPos >= 0) last.pendingToolLines.splice(pendingPos, 1);
      else if (last.pendingToolLines.length > 0) last.pendingToolLines.shift();
      // The text before the call is the step's now; the engine's word for it
      // wins (#1488). A lead the screen did not show yet opens a group.
      const step = withLead(entry, last.pendingLead || '');
      if (leadOf(step) && !last.pendingLead) regroup = true;
      delete last.pendingLead;
      last.toolTrace.push(step);
      if (Number.isInteger(callIndex)) {
        if (!callRows.has(last)) callRows.set(last, new Map());
        callRows.get(last).set(callIndex, last.toolTrace.length - 1);
      }
      // Which step is running lives in the message, not only in its row: a
      // chat opened again mid-run is drawn from the message (#320).
      last.toolRunning = true;
      last.runningCallIndex = callIndex;
      delete last.permissionNote;
    } else if (phase === 'done') {
      // Any finished step may have written an image — a program or a shell
      // command does so without a `fileWritten` event (#590).
      clearWorkspaceImageCache();
      const rowIndex = callRowOf(last, callIndex);
      const at = rowIndex >= 0 ? rowIndex : last.toolTrace.length - 1;
      // The step keeps the text before it (#1488).
      if (at >= 0) last.toolTrace[at] = withLead(entry, leadOf(last.toolTrace[at]));
      else last.toolTrace.push(entry);
      delete last.toolRunning;
      delete last.runningCallIndex;
      delete last.permissionNote;
    }

    if (!isOnScreen(run)) return;

    // A new group: the message is drawn again from its state, the text that
    // was still streaming above the new step's line (#1488).
    if (regroup) {
      cancelStreamRender();
      renderChatMessages({ follow: true });
      return;
    }

    const wrap = chatMessagesEl.querySelector('.chat-msg.assistant:last-of-type > .chat-tool-log');
    if (!wrap) {
      renderChatMessages({ follow: true });
      return;
    }

    let linesEl = wrap.querySelector('.chat-tool-lines');
    if (!linesEl) {
      linesEl = document.createElement('div');
      linesEl.className = 'chat-tool-lines';
      linesEl.setAttribute('role', 'list');
      wrap.appendChild(linesEl);
    }

    const lineCategory = traceEntryCategory({ tool, skill, category });
    if (phase === 'pending') {
      // Vorläufige Zeile anlegen bzw. aktualisieren (z. B. sobald der Pfad bekannt ist).
      const row = findPendingToolLine(linesEl, callIndex);
      if (row) {
        setToolLineText(row, line);
        setToolLineCategory(row, lineCategory);
      } else appendToolLine(linesEl, buildToolLine(line, 'pending', callIndex, lineCategory));
    } else if (phase === 'done') {
      const runningRows = [...linesEl.querySelectorAll('.chat-tool-line--running')];
      const byIndex = Number.isInteger(callIndex)
        ? linesEl.querySelector(`.chat-tool-line--running[data-call-index="${callIndex}"]`)
        : null;
      const doneRow = byIndex || runningRows[runningRows.length - 1];
      setToolLineDone(doneRow, line);
      applyPermissionToRow(doneRow, permission);
      applyAnsweredByToRow(doneRow, answeredBy);
      if (changes) applyChangesToRow(doneRow, changes);
      if (changes || (entry && typeof entry === 'object' && (entry.sandboxBlocked || entry.sandboxLive || entry.sandboxOutside || entry.injectionFlag || entry.task))) {
        syncMessageChanges(wrap.parentElement, last);
      }
    } else {
      // A start ends the row before it — except where both are delegated
      // tasks of one round, which run side by side (#1476).
      linesEl.querySelectorAll('.chat-tool-line--running').forEach((row) => {
        const rowCall = Number(row.dataset.callIndex);
        const rowIndex = callRowOf(last, Number.isInteger(rowCall) ? rowCall : null);
        const sideBySide = tool === DELEGATE_TASK_TOOL && rowIndex >= 0
          && last.toolTrace[rowIndex]?.tool === DELEGATE_TASK_TOOL;
        if (!sideBySide) setToolLineDone(row);
      });
      // Die passende vorläufige Zeile wird zur laufenden — sonst neue Zeile.
      const pendingRow = findPendingToolLine(linesEl, callIndex, true);
      if (pendingRow) promoteToolLineToRunning(pendingRow, line, lineCategory);
      else appendToolLine(linesEl, buildToolLine(line, 'running', callIndex, lineCategory));
    }

    syncToolLogSummary(wrap, { thinking: isThinking(last), elapsedMs: thinkingElapsedMs(last) });
    syncPhaseLine(wrap.closest('.chat-msg')?.querySelector('.chat-phase'), last);
    followNewOutput();
  }

  /**
   * A task in the background changed (#1475): its card follows in place, the
   * bar above the input follows, and its cost reaches the chat's sum.
   */
  function onChatTask(payload) {
    const chatId = typeof payload?.chatId === 'string' && payload.chatId ? payload.chatId : null;
    if (!chatId || deletedChats.has(chatId)) return;
    const before = liveTasksOf(chatId).find((known) => known.id === payload?.task?.id);
    const task = setLiveTask(chatId, payload?.task);
    if (!task) return;
    if (chatId === appStore.currentChatId) {
      const card = [...chatMessagesEl.querySelectorAll('.chat-task')].find((node) => node.dataset.taskId === task.id);
      if (card) {
        updateCard(card, task);
        if (isActiveTask(task)) ensureTaskTicker();
      }
      // Said once, when it ends: its answer comes as a turn of its own.
      if (before && isActiveTask(before) && !isActiveTask(task)) {
        announce(t('chat.task.ended', { title: task.title, status: t(`chat.task.status.${task.status}`) }));
      }
    }
    if (payload.chatCost) showChatName(chatId, null, payload.chatCost);
    tasksBar.sync();
  }

  /**
   * The chat's summary, while it stands for its beginning (#1621). A chat
   * whose budget was raised since may have sent everything again: once its
   * last request went out without the summary, the marker would say what is
   * no longer true. While a turn runs, the summary it may reuse still shows.
   */
  function compactionInEffect() {
    const compaction = appStore.chatCompaction;
    if (!compaction) return null;
    if (isRunning(appStore.chatRuns.get(appStore.currentChatId))) return compaction;
    const budget = lastRequestBudget();
    return !budget || budget.compacted > 0 ? compaction : null;
  }

  /**
   * The chat's oldest messages are being condensed (#1621). While the model
   * writes the summary, the turn's status line says so instead of
   * "Thinking"; once it is there, the marker shows where it ends. A failure
   * is said where the token figure stands — the request then goes out
   * without the oldest messages, as before.
   */
  function onHistoryCompaction(run, last, onScreen, p) {
    if (p.state === 'start') {
      last.compacting = true;
      if (onScreen) {
        updateStreamingChrome();
        announce(t('chat.compaction.running'));
      }
      return;
    }
    delete last.compacting;
    if (p.state === 'done') {
      const compaction = contracts.normalizeChatCompaction(p.compaction);
      if (onScreen) {
        appStore.chatCompaction = compaction;
        renderChatMessages({ follow: true });
        const count = compaction?.through ?? 0;
        flashTokenUsageNote(t(count === 1 ? 'chat.compaction.done.one' : 'chat.compaction.done.other', { count: tokenCount(count) }));
      } else if (run.chat) {
        run.chat.compaction = compaction;
      }
      return;
    }
    if (onScreen) {
      updateStreamingChrome();
      flashTokenUsageNote(t('chat.compaction.failed'));
    }
  }

  function onChatProgress(p) {
    // Before runForEvent: an aborted run is no longer streaming, but its end
    // still has to come in (#721).
    if (p?.type === CHAT_PROGRESS_TYPES.RUN_END) {
      onRunEnd(p);
      return;
    }
    // What main did with the chat (#981) concerns the chat, not the step: a
    // save comes after the last event, a name after the run has ended.
    if (p?.type === CHAT_PROGRESS_TYPES.CHAT_SAVED) {
      onChatSaved(p);
      return;
    }
    if (p?.type === CHAT_PROGRESS_TYPES.CHAT_NAMED) {
      showChatName(p.chatId, p.title, p.chatCost, p.taskKind);
      return;
    }
    // The sentence about where the chat stopped (#1680) is for the list of
    // workspaces; the chat itself only learns what it cost.
    if (p?.type === CHAT_PROGRESS_TYPES.CHAT_RECAP) {
      showChatName(p.chatId, null, p.chatCost);
      return;
    }
    const run = runForEvent(p);
    if (!run) return;
    const last = run.assistantMessage;
    const onScreen = isOnScreen(run);
    if (p.type === CHAT_PROGRESS_TYPES.HISTORY_COMPACTION) {
      onHistoryCompaction(run, last, onScreen, p);
      return;
    }
    if (p.type === 'phase' && p.phase) {
      toolLogDebug.record('phase', { phase: p.phase });
      last.phase = p.phase;
      // Jede Runde beginnt mit 'waiting': ab hier zählt die Denkzeit (Issue #87).
      if (p.phase === 'waiting') {
        last.thinkingSince = Date.now();
        delete last.toolRunning;
      } else if (p.phase === 'idle') delete last.thinkingSince;
      if (onScreen) updateStreamingChrome();
    }
    if (p.type === CHAT_PROGRESS_TYPES.TASK && p.task && typeof p.task === 'object') {
      // Where a delegated task stands (#264): on its tool row — the row of
      // its call, as several of a round run at once (#1476).
      const byCall = Array.isArray(last.toolTrace) ? callRowOf(last, p.callIndex) : -1;
      const row = byCall >= 0 && last.toolTrace[byCall]?.tool === DELEGATE_TASK_TOOL
        ? last.toolTrace[byCall]
        : Array.isArray(last.toolTrace)
          ? [...last.toolTrace].reverse().find((step) => step && typeof step === 'object' && step.tool === DELEGATE_TASK_TOOL)
          : null;
      // A task in the background (#1475) is followed past its turn.
      if (p.task.background === true && run.chatId) {
        setLiveTask(run.chatId, p.task);
        tasksBar.sync();
      }
      if (row) {
        row.task = p.task;
        if (onScreen) {
          const messageEl = chatMessagesEl.querySelector('.chat-msg.assistant:last-of-type');
          syncTaskCards(messageEl, last.toolTrace);
          followNewOutput();
        }
      }
    }
    if (p.type === 'reasoning' && p.text) {
      last.reasoningText = (last.reasoningText || '') + p.text;
      if (onScreen) updateStreamingChrome();
    }
    if (p.type === 'permission' && p.event) {
      // Kept in the message as well, for a chat drawn again from it (#320).
      last.permissionNote = permissionNoteFor(p);
      if (!last.permissionNote) delete last.permissionNote;
    }
    if (p.type === 'permission' && p.event && onScreen) {
      toolLogDebug.record('permission', { event: p.event, callIndex: p.callIndex, response: p.response, reason: p.reason });
      // Warten und Entscheidung an der Tool-Zeile sichtbar machen (Issue #67);
      // das Ergebnis der Ausführung bringt später die 'done'-Zeile vom Main.
      const wrap = chatMessagesEl.querySelector('.chat-msg.assistant:last-of-type > .chat-tool-log');
      const row = wrap && Number.isInteger(p.callIndex)
        ? wrap.querySelector(`.chat-tool-line--running[data-call-index="${p.callIndex}"]`)
        : null;
      if (row) {
        showPermissionNote(row, last.permissionNote || (p.event === 'resolved' ? 'allowed' : null));
        syncToolLogSummary(wrap, { thinking: isThinking(last), elapsedMs: thinkingElapsedMs(last) });
      }
    }
    // The tree marks what a run in the open folder read (#347).
    if (p.type === 'workspace' && p.event === 'fileRead' && typeof p.relativePath === 'string') {
      if (run.toolRoot === appStore.rootPath && typeof onWorkspaceFileRead === 'function') {
        onWorkspaceFileRead(p.relativePath, run.chatId);
      }
    }
    if (p.type === 'workspace' && p.event === 'fileWritten' && typeof p.relativePath === 'string') {
      // Ein ueberschriebenes Bild traegt seinen neuen Inhalt nicht im
      // Pfad — der Cache aus #244 zeigte sonst weiter den alten Stand.
      clearWorkspaceImageCache();
      // The tree shows the open folder; a run in another one wrote elsewhere.
      if (run.toolRoot === appStore.rootPath && typeof onWorkspaceFileWritten === 'function') {
        onWorkspaceFileWritten(p.relativePath, run.chatId, p.change || null);
      }
    }
  }

  // Set when the page unloads — a reload, a quit (#979). Main stops the runs
  // and keeps what it saved after their last finished step; a cancelled reply
  // that still reaches this page is not drawn as a turn the user stopped.
  let pageUnloading = false;
  window.addEventListener('beforeunload', () => { pageUnloading = true; });

  // Registered once (#320): the runs of all chats arrive on the same channels.
  if (typeof api.onChatDelta === 'function') {
    api.onChatDelta((payload) => toolLogDebug.guard('chat:delta', () => onChatDelta(payload)));
  }
  if (typeof api.onChatToolLine === 'function') {
    api.onChatToolLine((payload) =>
      toolLogDebug.guard('chat:tool-line', () => onChatToolLine(payload), compactToolLinePayload(payload)));
  }
  if (typeof api.onChatProgress === 'function') {
    api.onChatProgress((p) => toolLogDebug.guard('chat:progress', () => onChatProgress(p), p?.type));
  }
  if (typeof api.onChatTurnStarted === 'function') {
    api.onChatTurnStarted((payload) => toolLogDebug.guard('chat:turn-started', () => onTurnStarted(payload)));
    if (typeof api.onChatTask === 'function') api.onChatTask((payload) => toolLogDebug.guard('chat:task', () => onChatTask(payload)));
  }

  function abortChatRequest() {
    const run = appStore.chatRuns.get(appStore.currentChatId);
    if (!isRunning(run)) return;
    run.aborted = true;
    // Only this chat's run; the others keep theirs (#320).
    if (typeof api.abortChat === 'function') api.abortChat(run.chatId);
    finalizeInFlightAssistantMessage();
    syncChatInFlight();
    syncElapsedTicker();
    notifyRunsChanged();
  }

  /**
   * A send that a guard turns away leaves its text in the input and nothing
   * else behind. The debug buffer keeps the reason, so a lost send can be told
   * apart afterwards — in an e2e failure as much as in an exported log (#809).
   */
  function recordSendRefused(reason) {
    toolLogDebug.record('send refused', {
      reason,
      chatId: appStore.currentChatId ?? null,
      providerId: appStore.llmState?.chatTarget?.providerId ?? null,
    });
  }

  /**
   * Sends the composer's draft — or, with `text`, a request of the app's own
   * (#1317: "Distil into knowledge…"). Such a request is shown like a typed
   * question but leaves the draft and its images in the composer.
   *
   * @param {{ text?: string }} [options]
   */
  async function sendChatMessage(options = {}) {
    const request = typeof options?.text === 'string' && options.text.trim() ? options.text.trim() : null;
    if (appStore.chatInFlight || draftWaitingForChat) {
      recordSendRefused(appStore.chatInFlight ? 'run in flight' : 'draft waiting for its chat');
      return;
    }
    // An image pasted a moment ago is still being scaled. The send waits for
    // it rather than leaving without it (#589).
    if (!request && preparingImages > 0) {
      sendWhenPrepared = true;
      return;
    }
    stopChatVoiceListening();
    const text = request ?? chatInput.value.trim();
    // Ein Screenshot ohne Begleitfrage ist eine gueltige Eingabe (Issue #84).
    if (!text && pendingAttachments.length === 0) return;
    if (!activeProviderConfigured()) {
      recordSendRefused('provider not configured');
      return;
    }
    const userMessage = { role: 'user', content: text };
    // From here the draft has left the composer. Whatever throws before the
    // run is under way must not take it along (#919): it goes back into the
    // input, and the reason is recorded instead of vanishing as an unhandled
    // rejection.
    let assistantMessage = null;
    let run = null;
    let payload = null;
    try {
      if (!request) {
        chatInput.value = '';
        onInputChanged();
      }
      if (!request && pendingAttachments.length > 0) {
        userMessage.attachments = pendingAttachments;
        pendingAttachments = [];
        renderAttachmentChips();
      }
      if (!chatOnScreenSettled()) {
        draftWaitingForChat = true;
        try {
          await whenChatOnScreen();
        } finally {
          draftWaitingForChat = false;
        }
        // The chat that came up may have its own run still going (#320).
        if (appStore.chatInFlight) {
          recordSendRefused('chat came up running');
          returnDraft(userMessage);
          return;
        }
      }
      appStore.chatMessages.push(userMessage);
      renderChatMessages();

      // The question alone: main keeps the chat's history and adds the turn
      // to it (#981).
      payload = Array.isArray(userMessage.attachments) && userMessage.attachments.length > 0
        ? { content: userMessage.content, attachments: userMessage.attachments }
        : { content: userMessage.content };
      assistantMessage = {
        role: 'assistant',
        content: '',
        toolTrace: [],
        pendingToolLines: [],
        reasoningText: '',
        streaming: true,
        phase: 'waiting',
        thinkingSince: Date.now(),
      };
      appStore.chatMessages.push(assistantMessage);

      runSeq += 1;
      const chatId = appStore.currentChatId;
      run = {
        chatId,
        runId: `${runSeq}-${Date.now().toString(36)}`,
        // The folder the tools work in — main takes the open one at send time.
        toolRoot: appStore.rootPath,
        assistantMessage,
        aborted: false,
        settled: false,
        discarded: false,
        // The chat's data while it is off screen; `null` while it is on screen.
        chat: null,
      };
      appStore.chatRuns.set(chatId, run);
      expectRunEnd(run);
      syncChatInFlight();
      approvalCards?.beginRun(chatId, assistantMessage);
      renderChatMessages();
      syncElapsedTicker();
      notifyRunsChanged();
    } catch (error) {
      abandonSend({ userMessage, assistantMessage, run, error });
      return;
    }

    let result;
    try {
      result = await api.chat(payload, {
        selectedPath: appStore.selectedPath,
        selectedIsDirectory: appStore.selectedIsDirectory,
        // Geltungsbereich fuer Sitzungsfreigaben von Tool-Aufrufen (Issue #66).
        chatId: run.chatId,
        runId: run.runId,
      });
      // Events still on their way belong to this run (#721).
      await whenRunEnded(run);
    } catch {
      // A run that never answers would leave its chat marked as running.
      runsAwaitingEnd.delete(run.runId);
      result = { error: t('chat.error.runLost') };
    }
    await settleRun(run, result);
  }

  /**
   * Brings a finished turn into its chat — on screen or off it (#320).
   * Returns what the list on screen needs, if the chat is there.
   */
  function settleRunMessages(run, result, messages) {
    const last = run.assistantMessage;
    const streaming = !!last?.streaming && messages.includes(last);
    // Text that a call never started after is the answer's text again (#1488).
    if (streaming && last.pendingLead) {
      last.content = `${last.pendingLead}${last.content || ''}`;
      delete last.pendingLead;
    }
    // The engine's steps, with the text before them as the screen showed it
    // where the engine has none (#1488) — main keeps the same.
    const stepsOf = (list) => list.map((entry, index) => withLead(toolTraceEntryForStore(entry), leadOf(last.toolTrace?.[index])));
    const finish = () => {
      last.streaming = false;
      last.phase = 'idle';
      delete last.pendingToolLines;
      delete last.thinkingSince;
      delete last.toolRunning;
      delete last.runningCallIndex;
      delete last.permissionNote;
    };
    // How long the turn took (#1254), measured by main; the turn's last
    // message carries it.
    const durationMs = turnDurationOf(result);
    const timed = (message) => {
      if (durationMs !== null) message.durationMs = durationMs;
      return message;
    };
    if (run.aborted || result?.cancelled) {
      if (!streaming) return { kind: 'render' };
      finish();
      last.stopped = true;
      timed(last);
      if (typeof result?.content === 'string' && result.content.length > 0) last.content = result.content;
      last.toolTrace = Array.isArray(result?.toolTrace)
        ? stepsOf(result.toolTrace)
        : last.toolTrace || [];
      return { kind: 'finalize' };
    }
    if (result?.error) {
      // Seit #306 schickt der Kern einen Schluessel statt eines Satzes; was
      // noch fertigen Text liefert — die Provider-Adapter — geht durch
      // `tMessage` unveraendert durch (#293).
      const errorText = tMessage(result.error);
      let kind = 'render';
      if (streaming) {
        const ranTools = Array.isArray(result.toolTrace) && result.toolTrace.length > 0;
        // A round that was cut off keeps the text it streamed (#538): the
        // user reads how far it got, and the reason follows below it.
        const keepsPartial = result.partial === true && !!last.content;
        if (ranTools || keepsPartial) {
          // Tools ran before the error — an expired approval (#66/#67), the
          // round limit, a provider error in a later round (#527): the steps
          // done until then stay visible with their audit and card, and the
          // error follows as a message of its own. No full rebuild, or the
          // card with the reason for the expiry would vanish.
          finish();
          last.toolTrace = ranTools ? stepsOf(result.toolTrace) : last.toolTrace || [];
          if (!last.content) last.content = '';
          kind = 'finalize-with-error';
        } else {
          messages.splice(messages.indexOf(last), 1);
        }
      }
      const errorMessage = timed({ role: 'assistant', content: errorText, isError: true });
      messages.push(errorMessage);
      return { kind, errorText, errorMessage };
    }
    if (!streaming) return { kind: 'render' };
    finish();
    timed(last);
    last.content = result?.content ?? '';
    last.toolTrace = Array.isArray(result?.toolTrace)
      ? stepsOf(result.toolTrace)
      : last.toolTrace || [];
    return { kind: 'finalize' };
  }

  /**
   * Whether the bubble shows the groups its message has (#1488). Settling
   * can change them — text that no call followed is the answer's text again,
   * the engine's steps replace the streamed ones — and then the message is
   * drawn again rather than patched.
   */
  function drawnGroupsMatch(bubble, message) {
    const groups = Array.isArray(message?.toolTrace) && message.toolTrace.length > 0 ? turnGroupsOf(message) : [];
    const history = bubble.querySelector(':scope > .chat-turn-history');
    const wantsHistory = groups.length > 1 || !!groups[0]?.lead;
    if (!wantsHistory) return !history;
    return !!history
      && history.querySelectorAll(':scope > .chat-turn-segment').length === groups.length - 1
      && !!history.querySelector(':scope > .chat-turn-lead:last-child') === !!groups[groups.length - 1].lead;
  }

  /** Draws a settled turn into the list — only for the chat on screen. */
  function showSettledRun(run, outcome) {
    const bubble = chatMessagesEl.querySelector('.chat-msg.assistant:last-of-type');
    if ((outcome.kind === 'finalize' || outcome.kind === 'finalize-with-error') && bubble
      && !drawnGroupsMatch(bubble, run.assistantMessage)) {
      renderChatMessages({ follow: true });
      syncChatBusyState();
      if (outcome.errorText) announceError(outcome.errorText);
      else announce(chatMessagesEl.querySelector('.chat-msg.assistant:last-of-type > .chat-md')?.textContent);
      return;
    }
    if (outcome.kind === 'finalize' && bubble) {
      finalizeStreamingAssistantBubble(bubble, run.assistantMessage);
      appendMessageActions(bubble, run.assistantMessage);
      syncChatBusyState();
      followNewOutput();
      announce(bubble.querySelector(':scope > .chat-md')?.textContent);
      return;
    }
    if (outcome.kind === 'finalize-with-error' && bubble) {
      finalizeStreamingAssistantBubble(bubble, run.assistantMessage);
      appendMessageActions(bubble, run.assistantMessage);
      chatMessagesEl.appendChild(buildErrorMessage(outcome.errorText, outcome.errorMessage));
      syncChatBusyState();
      followNewOutput();
      announceError(outcome.errorText);
      return;
    }
    renderChatMessages({ follow: true });
    if (outcome.errorText) announceError(outcome.errorText);
  }

  async function settleRun(run, result) {
    run.settled = true;
    // Replaced by a newer turn in the same chat (stop, then send again) or
    // deleted with its chat: the turn has nothing left to show.
    if (appStore.chatRuns.get(run.chatId) !== run) return;
    // The page is going away under a run (#979): main stops the run when the
    // window reloads, and its cancelled reply can still reach this page. Main
    // keeps the save made after its last finished step, marked as cut off;
    // here it is not drawn as a turn the user stopped.
    if (pageUnloading) appStore.chatRuns.delete(run.chatId);
    syncChatInFlight();
    syncElapsedTicker();
    notifyRunsChanged();
    if (pageUnloading) return;

    const onScreen = isOnScreen(run);
    const chat = onScreen ? null : run.chat;
    if (!onScreen && !chat) {
      // Neither on screen nor carrying its chat — nothing to draw it into.
      appStore.chatRuns.delete(run.chatId);
      notifyRunsChanged();
      return;
    }
    const outcome = settleRunMessages(run, result, onScreen ? appStore.chatMessages : chat.messages);
    if (onScreen) {
      showSettledRun(run, outcome);
      applyUsageFromResult(result);
    } else {
      const usage = result?.contextUsage ?? result?.usage;
      if (usage) {
        chat.tokenUsage = coerceUsage(usage);
        chat.contextBreakdown = result?.contextBreakdown ?? null;
      }
      if (result && 'chatCost' in result) chat.cost = normalizeSessionCost(result.chatCost);
    }

    // Main has saved the turn into its own chat already (#981).
    if (appStore.chatRuns.get(run.chatId) === run) appStore.chatRuns.delete(run.chatId);
    // A chat on screen keeps its cards, otherwise they go with the run.
    approvalCards?.retainChats?.(liveChatIds());
    notifyRunsChanged();
  }

  /**
   * Main named the chat after its first answer (#359, #981). The name follows
   * the chat to where it is shown: the header while it is on screen, its run
   * while that carries it in the background, the history column always. The
   * same round may bring the chat's kind of task (#1281), which the header
   * shows (#1282).
   */
  function showChatName(chatId, rawTitle, rawCost, rawTaskKind) {
    const title = typeof rawTitle === 'string' ? rawTitle.trim() : '';
    // The naming round is paid too (#1266): main sends the chat's new sum along.
    // A round that only asked for the kind of task (#1281) brings no title.
    const cost = rawCost ? normalizeSessionCost(rawCost) : null;
    const taskKind = normalizeTaskKind(rawTaskKind);
    if ((!title && !cost && !taskKind) || typeof chatId !== 'string' || deletedChats.has(chatId)) return;
    if (appStore.currentChatId === chatId && !canAttachChat(chatId)) {
      if (title) appStore.currentChatTitle = title;
      if (taskKind) appStore.currentChatTaskKind = taskKind;
      if (title || taskKind) syncChatTitle?.();
      if (cost) {
        appStore.chatCost = cost;
        costPanel.refresh();
      }
    } else {
      const run = appStore.chatRuns.get(chatId);
      if (run?.chat) {
        if (title) run.chat.title = title;
        if (taskKind) run.chat.taskKind = taskKind;
        if (cost) run.chat.cost = cost;
      }
    }
    onChatPersisted();
  }

  function formatAttachmentSize(bytes) {
    const value = Number(bytes) || 0;
    if (value < 1024) return `${tokenCount(value)} B`;
    if (value < 1024 * 1024) return `${tokenCount(Math.round(value / 1024))} KB`;
    // "2,3 MB" in German, "2.3 MB" in English (#595).
    return `${new Intl.NumberFormat(getLocale(), { maximumFractionDigits: 1 }).format(value / (1024 * 1024))} MB`;
  }

  /**
   * Empties the composer as one unit — text, images and anything still being
   * prepared (#588). A chat or folder switch that clears the text must not
   * leave a screenshot behind that the next send would carry into the new chat.
   */
  function clearComposer() {
    composerGeneration += 1;
    sendWhenPrepared = false;
    chatInput.value = '';
    if (pendingAttachments.length > 0) {
      pendingAttachments = [];
      renderAttachmentChips();
    }
    onInputChanged();
  }

  function renderAttachmentChips() {
    if (!chatAttachmentsEl) return;
    chatAttachmentsEl.innerHTML = '';
    chatAttachmentsEl.classList.toggle('hidden', pendingAttachments.length === 0);
    pendingAttachments.forEach((attachment, index) => {
      const li = document.createElement('li');
      li.className = 'chat-attachment-chip';

      const img = document.createElement('img');
      img.className = 'chat-attachment-thumb';
      img.src = toDataUrl(attachment);
      img.alt = '';
      li.appendChild(img);

      const meta = document.createElement('div');
      meta.className = 'chat-attachment-meta';
      const name = document.createElement('span');
      name.className = 'chat-attachment-name';
      name.textContent = attachment.name || t('chat.attachment.image');
      const size = document.createElement('span');
      size.className = 'chat-attachment-size';
      size.textContent = formatAttachmentSize(attachment.bytes);
      meta.appendChild(name);
      meta.appendChild(size);
      li.appendChild(meta);

      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'chat-attachment-remove';
      remove.title = t('chat.attachment.remove');
      remove.setAttribute('aria-label', t('chat.attachment.remove.label', { name: attachment.name || t('chat.attachment.image') }));
      remove.textContent = '\u00d7';
      remove.addEventListener('click', () => {
        pendingAttachments.splice(index, 1);
        renderAttachmentChips();
        chatInput.focus();
      });
      li.appendChild(remove);

      chatAttachmentsEl.appendChild(li);
    });
  }

  // Einstieg fuer Screenshots (Issue #84): Cmd/Ctrl+V. Der Text im Eingabefeld
  // bleibt unberuehrt — nur wenn wirklich Bilder in der Zwischenablage liegen,
  // wird das Standardverhalten unterdrueckt.
  async function takeImageFiles(files) {
    // Images still being prepared count: two quick pastes would otherwise
    // both see the same free slots, and main would drop the extra (#589).
    const imagesSupported = activeProviderSupportsImages?.() === true;
    const limit = imagesSupported ? null : activeImageLimit?.();
    // Which formats it takes, when it takes images at all (#91).
    const formats = imagesSupported ? activeImageFormats?.() : null;
    const { accepted, rejections, refusedMediaType } = planAttachmentIntake(
      pendingAttachments.length + preparingImages,
      files,
      {
        imagesSupported,
        imagesLimitedBy: limit?.limitedBy,
        ...(formats?.mediaTypes ? { imageMediaTypes: formats.mediaTypes } : {}),
      },
    );
    for (const reason of rejections) {
      flashTokenUsageNote(rejectionMessage(reason, {
        provider: limit?.provider || formats?.provider || '',
        refusedMediaType,
        mediaTypes: formats?.mediaTypes,
      }));
    }
    if (accepted.length === 0) return;

    const generation = composerGeneration;
    preparingImages += accepted.length;
    for (const file of accepted) {
      let result;
      try {
        result = await prepareImageAttachment(file);
      } catch {
        result = { ok: false, reason: '' };
      }
      preparingImages -= 1;
      // The composer was emptied meanwhile — a chat or folder switch.
      if (generation !== composerGeneration) continue;
      if (!result.ok) {
        flashTokenUsageNote(rejectionMessage(result.reason));
        continue;
      }
      pendingAttachments.push(result.attachment);
      renderAttachmentChips();
    }
    if (preparingImages === 0 && sendWhenPrepared) {
      sendWhenPrepared = false;
      void sendChatMessage();
    }
  }

  chatInput.addEventListener('paste', (e) => {
    const files = imageFilesFromClipboard(e.clipboardData);
    if (files.length === 0) return;
    e.preventDefault();
    takeImageFiles(files);
  });

  // Links aus Modellantworten oeffnet der Main-Prozess (Issue #82/#83).
  // Ohne Auswertung des Ergebnisses sieht ein Fehlschlag aus wie ein toter
  // Link, darum die Rueckmeldung ueber die Statuszeile.
  function onChatLinkClick(e) {
    const a = e.target.closest('a');
    if (!a) return;
    // A link to an HTML file of the workspace opens in the preview (#479),
    // not in the browser; the sanitizer left it as `data-workspace-href`.
    const workspaceHref = a.getAttribute('data-workspace-href');
    if (workspaceHref !== null) {
      e.preventDefault();
      void openWorkspaceLink(workspaceHref);
      return;
    }
    const href = a.getAttribute('href');
    if (!isOpenableChatLink(href)) return;
    e.preventDefault();
    openChatLink(api, href).then((result) => {
      if (!result.ok) flashTokenUsageNote(result.error);
    });
  }
  /**
   * Where a chat link to an HTML file points (#479): a relative path lies
   * under the open folder, an absolute one is taken as written. Whether it is
   * inside the folder decides the tree, which opens it.
   */
  function workspaceLinkPath(target, root) {
    const raw = target.path;
    if (/^[A-Za-z]:[\\/]/.test(raw)) return raw.replace(/\//g, '\\');
    if (raw.startsWith('/')) return raw;
    return resolveNative(root, raw.replace(/\\/g, '/'));
  }

  async function openWorkspaceLink(raw) {
    const target = contracts.htmlLinkTargetOf(raw);
    const root = appStore.rootPath;
    let result = { ok: false, reason: 'not-found' };
    if (target && root) {
      try {
        result = await openWorkspaceFile(workspaceLinkPath(target, root), { fragment: target.fragment });
      } catch {
        result = { ok: false, reason: 'not-found' };
      }
    }
    if (result?.ok || result?.reason === 'stale') return;
    const path = target?.path ?? raw;
    flashTokenUsageNote(t(result?.reason === 'outside' ? 'chat.link.fileOutside' : 'chat.link.fileNotFound', { path }));
  }

  /**
   * A click on a generated image (#85) opens it in the preview column. Not
   * through `openWorkspaceLink`: that one only takes HTML files and turned
   * every image into "not in the open folder" (#968).
   */
  async function openGeneratedImage(relativePath) {
    const root = appStore.rootPath;
    let result = { ok: false, reason: 'not-found' };
    if (root && relativePath) {
      try {
        result = await openWorkspaceFile(resolveNative(root, String(relativePath).replace(/\\/g, '/')));
      } catch {
        result = { ok: false, reason: 'not-found' };
      }
    }
    if (result?.ok || result?.reason === 'stale') return;
    flashTokenUsageNote(t(result?.reason === 'outside' ? 'chat.link.fileOutside' : 'chat.link.fileNotFound', { path: relativePath }));
  }

  chatMessagesEl.addEventListener('click', onChatLinkClick);
  // A task card's stop (#264): only the task, the chat's run goes on.
  chatMessagesEl.addEventListener(TASK_STOP_EVENT, (event) => {
    const taskId = event?.detail?.taskId;
    if (typeof taskId === 'string' && typeof api.stopChatTask === 'function') api.stopChatTask(taskId);
  });
  // A middle click is no `click`: it would go to the window-open handler,
  // where a failure has no way back to the user (#595).
  chatMessagesEl.addEventListener('auxclick', (e) => {
    if (e.button === 1) onChatLinkClick(e);
  });

  function onSendOrStopClick() {
    if (appStore.chatInFlight) {
      abortChatRequest();
      return;
    }
    sendChatMessage();
  }

  btnChatSend.addEventListener('click', onSendOrStopClick);

  chatInput.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendChatMessage();
    }
  });

  let tokenUsageNoteTimer = 0;
  function flashTokenUsageNote(text, { ms = 2500 } = {}) {
    if (!chatTokenUsageEl) return;
    clearTimeout(tokenUsageNoteTimer);
    // Nur den Text austauschen, nicht den Inhalt des Schalters: Die Anzeige
    // ist seit Issue #174 ein Button mit eigener Textzelle.
    if (chatTokenUsageValueEl) chatTokenUsageValueEl.textContent = text;
    else chatTokenUsageEl.textContent = text;
    tokenUsageNoteTimer = setTimeout(() => {
      tokenUsageNoteTimer = 0;
      syncChatTokenUsageDisplay();
    }, ms);
  }

  // Diagnose-Export (Issue #87): Strg/Cmd+Shift+D kopiert den Tool-Log-Puffer
  // (Ereignisse, Zustände der Einzeiler-Zeile, abgefangene Fehler) als JSON.
  document.addEventListener('keydown', (e) => {
    if (!(e.metaKey || e.ctrlKey) || !e.shiftKey || e.altKey) return;
    if (String(e.key).toLowerCase() !== 'd') return;
    e.preventDefault();
    const json = toolLogDebug.serialize();
    const toConsole = () => {
      console.info(json);
      toolLogDebug.record('export', { via: 'console' });
      flashTokenUsageNote(t('chat.debug.toConsole'));
    };
    // Über den Main-Prozess, weil der Permission-Handler der App
    // navigator.clipboard im Renderer nicht zulässt.
    const write = typeof api.writeClipboardText === 'function'
      ? api.writeClipboardText(json).then((r) => (r?.ok ? r : Promise.reject(new Error(r?.error || 'clipboard'))))
      : Promise.reject(new Error('clipboard unavailable'));
    write.then(() => {
      toolLogDebug.record('export', { via: 'clipboard' });
      flashTokenUsageNote(t('chat.debug.copied'));
    }, toConsole);
  });

  syncChatTokenUsageDisplay();

  /**
   * A language change repaints the running chat (#290). Everything in here is
   * built at runtime — tool lines, the greeting, the token figure — so
   * `data-i18n` never reaches it. The greeting is display-only and is not
   * persisted, so it can simply be written again in the new language; the
   * conversation itself is the user's text and stays untouched.
   */
  onLocaleChange(() => {
    const workspaceRoot = appStore.currentChatWorkspace;
    for (const message of appStore.chatMessages) {
      if (!message.greeting) continue;
      const fresh = buildGreetingMessage(workspaceRoot);
      if (fresh) message.content = fresh.content;
    }
    renderChatMessages({ follow: true });
    syncChatSendButton();
    syncChatTokenUsageDisplay();
  });

  return {
    renderChatMessages,
    loadChatForWorkspace,
    startNewChat,
    seedGreetingIfWorkspace,
    sendChatMessage,
    syncChatSendButton,
    resetChatTokenUsage,
    setChatTokenUsage,
    // Redraws the counter against the chat's budget as main now has it (#1565).
    syncTokenUsage: syncChatTokenUsageDisplay,
    // Runs per chat (#320), for the history column.
    runs: {
      detach: detachCurrentChat,
      canAttach: canAttachChat,
      attach: attachChat,
      afterSwitch: afterChatSwitch,
      syncComposer: syncChatInFlight,
      discard: discardChatRun,
      stateOf: runStateOf,
      // Is any chat's run still going? The preview does not edit then (#863).
      anyRunning: () => [...appStore.chatRuns.values()].some(isRunning),
      // A switch under way: a send waits for the chat it belongs to (#721).
      holdSwitch: holdChatSwitch,
    },
  };
}
