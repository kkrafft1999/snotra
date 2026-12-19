// Begrenzt, wie viel Verlauf pro Chat-Request an den Provider geht.
// Heuristik statt echter Tokenizer: 1 Token ≈ 4 Zeichen; das Budget wird
// deshalb in Zeichen gefuehrt und ist ueber ui-preferences.json
// (historyCharLimit) konfigurierbar. Ohne Einstellung haengt das Budget am
// Anbieter: lokale Modelle bekommen weniger als Cloud-Anbieter. Which models
// run locally, the provider's traits say (#996) — this file knows no provider.

const {
  attachmentsCharCost,
  imageAttachmentsOf,
  toolImagePlaceholder,
} = require('../../shared/contracts/attachments');
const { LIMITS } = require('../../shared/limits');
// One source for the bounds: the settings validate against them, the engine
// windows with them (#531).
const { HISTORY_BUDGET_CHARS_PER_TOKEN } = require('../../shared/contracts/context-breakdown');
const {
  HISTORY_CHAR_LIMIT_MIN,
  HISTORY_CHAR_LIMIT_MAX,
  clampHistoryCharLimit,
} = require('../../shared/contracts/settings');

/** @typedef {import('../ports/llm-port').LlmMessage} LlmMessage */

// One source for the yardstick, shared with the display (#1555).
const CHARS_PER_TOKEN = HISTORY_BUDGET_CHARS_PER_TOKEN;
// 200 K tokens at four characters each: a new chat starts on the third step
// of the panel (#1610). Until then it was 50 K, the first step.
const DEFAULT_HISTORY_CHAR_LIMIT = 800_000;
// Lokale Modelle verarbeiten den Prompt um Groessenordnungen langsamer als
// Cloud-Anbieter (gemessen: ~93 tok/s Prefill auf MLX-LM, also ~9 Minuten
// allein fuer das Fuellen des Standardbudgets). Fuer sie gilt deshalb ein
// engeres Budget; eine ausdrueckliche Einstellung sticht es weiterhin.
const DEFAULT_LOCAL_HISTORY_CHAR_LIMIT = 40_000;

/**
 * The steps the panel at the token counter offers (#1555), in characters:
 * 50 K, 100 K, 200 K and 500 K tokens (#1575). The network default is the
 * third (#1610); the last is the upper bound of the preference. The narrow
 * local default (10 K) is no step — models that small are not what the steps
 * are for; a chat that follows it simply shows no step pressed, and the
 * number field in `ui-preferences.json` still takes any value in between.
 */
const HISTORY_BUDGET_STEPS = Object.freeze([
  200_000,
  400_000,
  DEFAULT_HISTORY_CHAR_LIMIT,
  HISTORY_CHAR_LIMIT_MAX,
]);

// Model channel, so English (#276, #532).
const TOOL_OUTPUT_PLACEHOLDER = JSON.stringify({
  note: 'An older tool output was shortened to keep the history compact.',
});

/**
 * `runsLocally` is the provider's trait for this connection
 * (`resolveProviderTraits`): declared by the provider, or a server address on
 * this machine (#193).
 *
 * @param {boolean} [runsLocally]
 */
function defaultHistoryCharLimit(runsLocally) {
  return runsLocally === true
    ? DEFAULT_LOCAL_HISTORY_CHAR_LIMIT
    : DEFAULT_HISTORY_CHAR_LIMIT;
}

/**
 * The budget of a run, most specific first (#1555): what the chat set for
 * itself, then the preference that applies to every chat, then the
 * provider's default. A chat that never set one keeps behaving exactly as
 * before.
 *
 * @param {{ historyCharLimit?: unknown }|null|undefined} uiPrefs
 * @param {boolean} [runsLocally]
 * @param {unknown} [chatBudgetChars]  the chat's own budget, if it has one
 */
function resolveHistoryCharLimit(uiPrefs, runsLocally, chatBudgetChars) {
  return clampHistoryCharLimit(chatBudgetChars)
    ?? clampHistoryCharLimit(uiPrefs?.historyCharLimit)
    ?? defaultHistoryCharLimit(runsLocally);
}

/**
 * @param {LlmMessage|null|undefined} message
 */
function estimateMessageChars(message) {
  if (!message || typeof message !== 'object') return 0;
  let chars = 24; // Rolle + Struktur-Overhead
  if (typeof message.content === 'string') {
    chars += message.content.length;
  } else if (message.content != null) {
    try {
      chars += JSON.stringify(message.content).length;
    } catch {
      /* zirkulaer o. ae. — Overhead reicht */
    }
  }
  // Bild-Anhaenge (Issue #84) stehen nicht im Content, kosten den Anbieter
  // aber Tokens — ohne diesen Posten fensterte der Verlauf sie als gratis.
  chars += attachmentsCharCost(message);
  if (Array.isArray(message.tool_calls)) {
    for (const tc of message.tool_calls) {
      chars += 24;
      chars += tc?.function?.name?.length || 0;
      if (typeof tc?.function?.arguments === 'string') chars += tc.function.arguments.length;
    }
  }
  return chars;
}

/**
 * @param {unknown} messages
 */
function estimateMessagesChars(messages) {
  if (!Array.isArray(messages)) return 0;
  let total = 0;
  for (const m of messages) total += estimateMessageChars(m);
  return total;
}

/**
 * @param {unknown} messages
 */
function estimateTokens(messages) {
  return Math.ceil(estimateMessagesChars(messages) / CHARS_PER_TOKEN);
}

/**
 * Fenstert den vom Renderer uebergebenen Verlauf (nur user/assistant-Texte):
 * von der neuesten Nachricht rueckwaerts, bis das Budget erschoepft ist.
 * Die letzte Nachricht (die aktuelle User-Frage) bleibt immer erhalten.
 *
 * @param {LlmMessage[]} messages
 * @param {number} [charLimit]
 * @returns {{ messages: LlmMessage[], dropped: number }}
 */
function trimHistoryMessages(messages, charLimit = DEFAULT_HISTORY_CHAR_LIMIT) {
  if (!Array.isArray(messages) || messages.length === 0) {
    return { messages: [], dropped: 0 };
  }
  /** @type {LlmMessage[]} */
  const kept = [];
  let used = 0;
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const cost = estimateMessageChars(messages[i]);
    if (kept.length > 0 && used + cost > charLimit) break;
    kept.unshift(messages[i]);
    used += cost;
  }
  return { messages: kept, dropped: messages.length - kept.length };
}

/**
 * Kuerzt innerhalb eines laufenden Requests die Tool-Ausgaben frueherer
 * Runden auf einen Platzhalter, sobald das Budget ueberschritten ist.
 * Die Ausgaben der juengsten Runde (nach der letzten Assistant-Nachricht)
 * bleiben unangetastet, ebenso alle user/assistant-Nachrichten — die
 * Nachrichtenstruktur (tool_call_id-Paarung) bleibt API-gueltig.
 *
 * @param {LlmMessage[]} apiMessages  changed in place
 * @param {number} [charLimit]
 * @returns {number} how many outputs were shortened
 */
function truncateStaleToolOutputs(apiMessages, charLimit = DEFAULT_HISTORY_CHAR_LIMIT) {
  if (!Array.isArray(apiMessages)) return 0;
  let total = estimateMessagesChars(apiMessages);
  if (total <= charLimit) return 0;

  const lastAssistantIdx = lastAssistantIndex(apiMessages);

  let truncated = 0;
  // Images first (#1478): one costs as much as a long file, and the line that
  // replaces it still says what was looked at.
  for (let i = 0; i < apiMessages.length && total > charLimit; i += 1) {
    const m = apiMessages[i];
    if (m?.role !== 'tool' || i > lastAssistantIdx || imageAttachmentsOf(m).length === 0) continue;
    const before = estimateMessageChars(m);
    dropToolImages(m, imageAttachmentsOf(m).length);
    total -= before - estimateMessageChars(m);
    truncated += 1;
  }
  for (let i = 0; i < apiMessages.length && total > charLimit; i += 1) {
    const m = apiMessages[i];
    if (m?.role !== 'tool' || i > lastAssistantIdx) continue;
    if (typeof m.content !== 'string' || m.content.length <= TOOL_OUTPUT_PLACEHOLDER.length) {
      continue;
    }
    total -= m.content.length - TOOL_OUTPUT_PLACEHOLDER.length;
    m.content = TOOL_OUTPUT_PLACEHOLDER;
    truncated += 1;
  }
  return truncated;
}

/**
 * Takes the first `count` images off a tool message and names each in a line
 * after its text (#1478). The message keeps the others.
 *
 * @param {LlmMessage} message
 * @param {number} count
 */
function dropToolImages(message, count) {
  const images = Array.isArray(message.attachments) ? message.attachments : [];
  const dropped = images.slice(0, count);
  const kept = images.slice(count);
  const lines = dropped.map((image) => toolImagePlaceholder(image?.name));
  const text = typeof message.content === 'string' ? message.content : '';
  message.content = [text, ...lines].filter(Boolean).join('\n');
  if (kept.length > 0) message.attachments = kept;
  else delete message.attachments;
}

/**
 * At most `max` tool images in one request (#1478): the newest stay, every
 * older one goes out as a line naming what was looked at. A turn that looks
 * at twenty screenshots would otherwise resend all of them with every round.
 * Images on user messages are not touched — they are what the user asked about.
 *
 * @param {LlmMessage[]} apiMessages
 * @param {number} [max]
 * @returns {number} how many images were replaced
 */
function limitToolImages(apiMessages, max = LIMITS.MAX_TOOL_IMAGES_PER_REQUEST) {
  if (!Array.isArray(apiMessages)) return 0;
  let room = Math.max(0, Math.floor(max));
  let replaced = 0;
  for (let i = apiMessages.length - 1; i >= 0; i -= 1) {
    const m = apiMessages[i];
    if (m?.role !== 'tool') continue;
    const count = imageAttachmentsOf(m).length;
    if (count === 0) continue;
    if (count <= room) {
      room -= count;
      continue;
    }
    // Images within a message are in order; the last ones are the newest.
    dropToolImages(m, count - room);
    replaced += count - room;
    room = 0;
  }
  return replaced;
}

/**
 * What goes out besides the messages (#169): the tool schemas travel in their
 * own field, and the budget has to see them — the 15 built-ins alone are
 * about 15,000 characters before a single message is written.
 *
 * @param {unknown} toolDefs
 */
function estimateToolDefsChars(toolDefs) {
  if (!Array.isArray(toolDefs) || toolDefs.length === 0) return 0;
  try {
    return JSON.stringify(toolDefs).length;
  } catch {
    return 0;
  }
}

// A tool output never shrinks below this, even when the baseline alone fills
// the budget: an empty result would only make the model call the tool again.
const MIN_TOOL_OUTPUT_CHARS = 2000;
const TOOL_MESSAGE_OVERHEAD = estimateMessageChars({ role: 'tool', content: '' });

/**
 * @param {LlmMessage[]} apiMessages
 */
function lastAssistantIndex(apiMessages) {
  for (let i = apiMessages.length - 1; i >= 0; i -= 1) {
    if (apiMessages[i]?.role === 'assistant') return i;
  }
  return -1;
}

/**
 * Room left for the next tool output (#169). Tool outputs of earlier rounds
 * count with the size of the placeholder they are shortened to before the next
 * request — the newest output takes precedence over older ones, the way
 * `truncateStaleToolOutputs` has always treated them.
 *
 * @param {LlmMessage[]} apiMessages
 * @param {number} charLimit
 */
function toolOutputRoom(apiMessages, charLimit) {
  if (!Array.isArray(apiMessages)) return charLimit - TOOL_MESSAGE_OVERHEAD;
  const lastAssistantIdx = lastAssistantIndex(apiMessages);
  let fixed = 0;
  for (let i = 0; i < apiMessages.length; i += 1) {
    const m = apiMessages[i];
    if (m?.role === 'tool' && i < lastAssistantIdx && typeof m.content === 'string') {
      fixed += TOOL_MESSAGE_OVERHEAD + Math.min(m.content.length, TOOL_OUTPUT_PLACEHOLDER.length);
    } else {
      fixed += estimateMessageChars(m);
    }
  }
  return charLimit - fixed - TOOL_MESSAGE_OVERHEAD;
}

/**
 * @param {string} content
 * @param {number} keep
 */
function shortenedToolOutput(content, keep) {
  // Model channel, so English (#276).
  return JSON.stringify({
    note: `This tool output was cut to fit the context budget: the first ${keep} of `
      + `${content.length} characters are shown. Ask for a smaller part if you need the rest.`,
    partialOutput: content.slice(0, keep),
  });
}

/**
 * Cuts a tool output down to the room left in the budget while it is being
 * appended (#169), instead of waiting for the total to overflow. Returns
 * `null` when the output fits as it is.
 *
 * @param {unknown} content
 * @param {number} room
 * @returns {{ content: string, originalChars: number, keptChars: number }|null}
 */
function capToolOutput(content, room) {
  if (typeof content !== 'string') return null;
  const target = Math.max(Math.floor(room), MIN_TOOL_OUTPUT_CHARS);
  if (content.length <= target) return null;
  // Escaping makes the wrapped text longer than the slice; shrink until it fits.
  let keep = Math.max(0, target - shortenedToolOutput('', 0).length - 16);
  let out = shortenedToolOutput(content, keep);
  while (out.length > target && keep > 0) {
    keep = Math.max(0, keep - (out.length - target));
    out = shortenedToolOutput(content, keep);
  }
  return { content: out, originalChars: content.length, keptChars: keep };
}

module.exports = {
  MIN_TOOL_OUTPUT_CHARS,
  CHARS_PER_TOKEN,
  DEFAULT_HISTORY_CHAR_LIMIT,
  DEFAULT_LOCAL_HISTORY_CHAR_LIMIT,
  HISTORY_BUDGET_STEPS,
  HISTORY_CHAR_LIMIT_MIN,
  HISTORY_CHAR_LIMIT_MAX,
  TOOL_OUTPUT_PLACEHOLDER,
  clampHistoryCharLimit,
  defaultHistoryCharLimit,
  resolveHistoryCharLimit,
  estimateMessageChars,
  estimateMessagesChars,
  estimateTokens,
  trimHistoryMessages,
  truncateStaleToolOutputs,
  limitToolImages,
  dropToolImages,
  estimateToolDefsChars,
  toolOutputRoom,
  capToolOutput,
};
