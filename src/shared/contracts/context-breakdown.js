/**
 * Aufschlüsselung des Kontextfensters (Issue #174).
 *
 * Die Anbieter liefern zur Groesse des Prompts nur eine einzige Zahl
 * (`usage.prompt_tokens`) und keine Aufteilung. Woraus der Prompt besteht —
 * welcher Skill, welches Tool-Schema, wie viel Verlauf — weiss deshalb nur die
 * Engine, die ihn zusammengesetzt hat. Sie zaehlt die Zeichen ihrer Bausteine
 * und legt sie hier als DTO ab; die Anzeige rechnet daraus Anteile.
 *
 * Zwei Sorten Zahlen, die nie vermischt werden duerfen:
 *  - `promptTokens` ist die **echte** Zahl des Anbieters.
 *  - `tokens` je Zeile ist eine **Schaetzung** aus der Zeichenzahl.
 * Die Schaetzungen werden auf die echte Summe skaliert, damit die Anteile zu
 * 100 % aufgehen; die Anzeige kennzeichnet sie trotzdem als Schaetzung.
 *
 * CommonJS, damit Main (require) und Renderer (generiertes ESM-Bundle)
 * dieselbe Rechnung benutzen.
 */
'use strict';

const { isRecord } = require('../runtime/is-record');
const { normalizeCovertSignals } = require('./injection-flag');

/** @typedef {'system'|'skills'|'tools'|'history'} ContextPartGroup */
/** @typedef {'prose'|'markdown'|'json'} ContextContentKind */
/** @typedef {Readonly<Record<ContextContentKind, number>>} CharsPerTokenProfile  divisor per content kind */

/**
 * A building block of the prompt as it is stored and shown. `labelKey`,
 * `detailKey` and `params` stand in for a finished sentence (#290, #293).
 *
 * @typedef {Object} ContextPart
 * @property {string} id
 * @property {ContextPartGroup} group
 * @property {string} label
 * @property {string} detail
 * @property {number} chars
 * @property {ContextContentKind} contentKind
 * @property {string} [labelKey]
 * @property {string} [detailKey]
 * @property {Object<string, unknown>} [params]
 * @property {string} [skillName]
 * @property {number} [count]
 * @property {Array<{kind: string, excerpt: string}>} [covertSignals]  what the folder's text showed (#1280)
 */

/**
 * A part with its tokens: estimated, or scaled to the provider's real count.
 *
 * @typedef {ContextPart & { tokens: number, share: number }} ContextPartRow
 */

/**
 * @typedef {Object} ContextBreakdown
 * @property {number} version
 * @property {number} promptTokens  the provider's real count
 * @property {number} estimatedTokens  the sum of the estimates
 * @property {boolean} scaled  whether the rows were scaled to `promptTokens`
 * @property {number} total
 * @property {ContextBudget|null} budget  what it cost against its budget (#1555)
 * @property {ContextPartRow[]} parts
 * @property {CountedHistory} [history]  set when the history rows were counted (#1599)
 */

// Stamped on a breakdown, which is stored with the chat. Nothing reads it yet;
// it lets a later shape tell the old stored ones apart.
const CONTEXT_BREAKDOWN_VERSION = 1;

/** Grobe Blöcke des Prompts — die Anzeige gruppiert danach. */
const CONTEXT_PART_GROUPS = Object.freeze({
  SYSTEM: 'system',
  SKILLS: 'skills',
  TOOLS: 'tools',
  HISTORY: 'history',
});

/** @type {readonly ContextPartGroup[]} */
const CONTEXT_PART_GROUP_ORDER = Object.freeze([
  CONTEXT_PART_GROUPS.SYSTEM,
  CONTEXT_PART_GROUPS.SKILLS,
  CONTEXT_PART_GROUPS.TOOLS,
  CONTEXT_PART_GROUPS.HISTORY,
]);

/** @type {Readonly<Record<ContextPartGroup, string>>} */
const CONTEXT_PART_GROUP_LABEL_KEYS = Object.freeze({
  [CONTEXT_PART_GROUPS.SYSTEM]: 'context.group.system',
  [CONTEXT_PART_GROUPS.SKILLS]: 'context.group.skills',
  [CONTEXT_PART_GROUPS.TOOLS]: 'context.group.tools',
  [CONTEXT_PART_GROUPS.HISTORY]: 'context.group.history',
});

/**
 * Inhaltsarten mit unterschiedlicher Tokendichte.
 *
 * „1 Token ≈ 4 Zeichen" (chat-history-trim.js) gilt fuer Fliesstext. Ob ein
 * JSON-Schema dichter packt, haengt am Tokenizer — deshalb je Inhaltsart ein
 * eigener Teiler, und je Anbieter ein eigener Satz davon.
 */
const CONTEXT_CONTENT_KINDS = Object.freeze({
  PROSE: 'prose',
  MARKDOWN: 'markdown',
  JSON: 'json',
});

/**
 * Teiler je Inhaltsart, gebuendelt zu Profilen — ein Profil je Tokenizer.
 *
 * Der Teiler ist keine Konstante der Welt, sondern eine Eigenschaft des
 * Tokenizers am anderen Ende (Issue #178). Ein global gesetzter Wert ist
 * deshalb fuer alle ausser einem Anbieter falsch: Die 2,3 fuer JSON stammen
 * aus einer Messung gegen ein lokales Qwen-Modell (Issue #169) und uebertreiben
 * den Block „Tool-Definitionen" gegen o200k um rund 80 %. Weil die Schaetzungen
 * anschliessend auf die echte `promptTokens` skaliert werden, untertreibt
 * derselbe Fehler im selben Zug Verlauf und Skills — wer die Anzeige zum
 * Aufraeumen benutzt, raeumt dann an der falschen Stelle auf.
 *
 * Messverfahren fuer beide Profile: denselben Text einmal zaehlen
 * (`text.length`) und einmal durch den Tokenizer schicken, Quotient bilden.
 */
const CHARS_PER_TOKEN_PROFILES = /** @type {Readonly<Record<string, CharsPerTokenProfile>>} */ (Object.freeze({
  /**
   * Lokale Modelle (MLX-LM, Ollama), gemessen gegen Qwen am 2026-09-18
   * (Issue #169). Deutscher Fliesstext und Markdown liegen nahe an der
   * Faustregel, JSON packt der Tokenizer deutlich dichter.
   */
  local: Object.freeze({
    [CONTEXT_CONTENT_KINDS.PROSE]: 4,
    // Markdown traegt Auszeichnung und Code — dichter als Fliesstext, aber
    // weit entfernt von der Dichte eines JSON-Schemas.
    [CONTEXT_CONTENT_KINDS.MARKDOWN]: 3.4,
    [CONTEXT_CONTENT_KINDS.JSON]: 2.3,
  }),
  /**
   * o200k_base — der Tokenizer der aktuellen OpenAI-Modelle. Gemessen am
   * 2026-09-18 mit `gpt-tokenizer` (cjs/encoding/o200k_base) gegen den
   * tatsaechlichen Inhalt dieses Repos:
   *  - JSON: alle 17 eingebauten Tool-Schemas, 17.210 Zeichen / 4.154 Token
   *    = 4,14 (je Tool zwischen 3,91 und 4,59).
   *  - Markdown: `system-skills/snotra-capabilities/SKILL.md` 3,77,
   *    `docs/security/security-concept.md` 3,98, `README.md` 3,91.
   *  - Prosa: der Tool-System-Prompt der Registry, 2.257 / 556 = 4,06.
   * Fuer JSON ist der konservativere (kleinere) Randwert der Messreihe
   * genommen, damit die teuerste Gruppe eher zu teuer als zu billig aussieht.
   */
  o200k: Object.freeze({
    [CONTEXT_CONTENT_KINDS.PROSE]: 4,
    [CONTEXT_CONTENT_KINDS.MARKDOWN]: 3.8,
    [CONTEXT_CONTENT_KINDS.JSON]: 4.1,
  }),
  /**
   * Claude (#1599), measured on 2026-12-19 against Opus 5.5 through Claude
   * Code: the same text sent once as the system prompt and once not, the
   * difference in the reported input divided into `text.length`.
   *  - JSON: Snotra's 19 built-in tool schemas as MCP tools, 22,011 characters
   *    (counted the way the breakdown counts them) / 8,217 tokens = 2.68.
   *  - Markdown: `manual/.../safety/sandbox.md`, the first 24,000 characters,
   *    English 2.99, German 2.04.
   *  - Prose: the same page without its markup, English 3.09, German 2.07.
   * Claude packs far more densely than four characters to a token, and German
   * far more densely than English. One divisor per kind cannot tell the
   * languages apart; prose and markdown sit between the two, since the app's
   * own prompts are English and what the user writes is often German. The
   * history is counted rather than estimated wherever the provider reports
   * its usage (context-ledger.js), so these weigh the fixed parts.
   */
  claude: Object.freeze({
    [CONTEXT_CONTENT_KINDS.PROSE]: 2.6,
    [CONTEXT_CONTENT_KINDS.MARKDOWN]: 2.5,
    [CONTEXT_CONTENT_KINDS.JSON]: 2.7,
  }),
}));

/**
 * Ohne Messung kein eigenes Profil.
 *
 * Which profile a provider gets is its trait `tokenizerProfile` in the
 * capability register (#996, provider-capabilities.js) — only what was
 * actually measured against is declared there. Claude has its own since #1599;
 * Google bleibt bewusst draussen: Sein Tokenizer liegt hier nicht vor, und eine geschaetzte
 * Zahl waere derselbe Fehler wie der, den Issue #178 behebt — nur mit
 * besserem Gewissen. Es faellt auf `local` zurueck, das von den Profilen fuer
 * Prosa das konservativere ist (kleinerer Teiler = mehr geschaetzte Tokens). Wer ein
 * Profil ergaenzt, misst vorher und schreibt Datum und Verfahren wie oben dazu.
 */
const DEFAULT_CHARS_PER_TOKEN_PROFILE = 'local';

/** Rueckwaertskompatibler Name fuer das Standardprofil. */
const CHARS_PER_TOKEN = CHARS_PER_TOKEN_PROFILES[DEFAULT_CHARS_PER_TOKEN_PROFILE];

/**
 * The divisors of a profile by its name; the default profile for an unknown
 * or missing name. The name comes from the provider's traits, which already
 * weighed in a server address on this machine (#193): there a locally loaded
 * model answers, and that is what `local` was measured against.
 *
 * @param {string} [profileName]
 * @returns {CharsPerTokenProfile}
 */
function charsPerTokenProfile(profileName) {
  const key = typeof profileName === 'string' && Object.hasOwn(CHARS_PER_TOKEN_PROFILES, profileName)
    ? profileName
    : DEFAULT_CHARS_PER_TOKEN_PROFILE;
  return CHARS_PER_TOKEN_PROFILES[key];
}

/**
 * @param {unknown} value
 * @returns {value is ContextContentKind}
 */
function isContentKind(value) {
  return typeof value === 'string' && Object.hasOwn(CHARS_PER_TOKEN, value);
}

/**
 * @param {unknown} contentKind
 * @param {string} [profileName]
 */
function charsPerToken(contentKind, profileName) {
  const profile = charsPerTokenProfile(profileName);
  return isContentKind(contentKind)
    ? profile[contentKind]
    : profile[CONTEXT_CONTENT_KINDS.PROSE];
}

/** @param {unknown} value */
function toCount(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(n);
}

/**
 * Schaetzt Tokens aus einer Zeichenzahl. Mindestens 1, solange Zeichen da sind.
 *
 * @param {unknown} chars
 * @param {unknown} contentKind
 * @param {string} [profileName]
 */
function estimateTokensFromChars(chars, contentKind, profileName) {
  const count = toCount(chars);
  if (count === 0) return 0;
  return Math.max(1, Math.round(count / charsPerToken(contentKind, profileName)));
}

/**
 * Characters of a tool schema as it goes to the provider: the serialised
 * `{ type, function: { name, description, parameters } }` the registry hands
 * the engine. The chat's breakdown and the settings (#1219) both count it
 * here, so they never disagree about the same tool.
 *
 * @param {unknown} definition
 */
function toolDefinitionChars(definition) {
  try {
    return JSON.stringify(definition ?? {}).length;
  } catch {
    // A schema that cannot be serialised cannot be sent either: it costs nothing.
    return 0;
  }
}

/**
 * Estimated tokens of one tool schema, with the divisor of the given
 * tokenizer profile (#1219).
 *
 * @param {unknown} definition
 * @param {string} [profileName]
 */
function estimateToolDefinitionTokens(definition, profileName) {
  return estimateTokensFromChars(toolDefinitionChars(definition), CONTEXT_CONTENT_KINDS.JSON, profileName);
}

/** @param {unknown} value */
function text(value) {
  return typeof value === 'string' ? value : '';
}

/**
 * The second line of a row that names a file, as `detailKey` plus `params`
 * (#353). A file inside the open folder is written `<folder>/…`, and that
 * placeholder is a word — so it lives in the catalogue, not in the path.
 *
 * @param {string} shortPath  `.agents/memory.md` for a file in the folder,
 *   `~/.snotra/memory.md` for one outside it.
 * @param {{ inFolder?: boolean, truncated?: boolean, guard?: string|null, budgetCut?: boolean }} [options]
 */
function shortPathDetail(shortPath, { inFolder = false, truncated = false, guard = null, budgetCut = false } = {}) {
  let detailKey;
  // What the secret protection did to an embedded file outweighs a shortening (#528).
  if (guard === 'withheld') detailKey = inFolder ? 'context.detail.folderPathWithheld' : 'context.detail.pathWithheld';
  else if (guard === 'masked') detailKey = inFolder ? 'context.detail.folderPathMasked' : 'context.detail.pathMasked';
  // Shortened for the knowledge budget, not at the file limit (#1275).
  else if (budgetCut) detailKey = inFolder ? 'context.detail.folderPathBudgetCut' : 'context.detail.pathBudgetCut';
  else if (inFolder) detailKey = truncated ? 'context.detail.folderPathTruncated' : 'context.detail.folderPath';
  else detailKey = truncated ? 'context.detail.pathTruncated' : 'context.detail.path';
  return { detailKey, params: { path: text(shortPath) } };
}

/**
 * Ein Baustein des Prompts. `chars` ist die einzige Pflichtangabe der Engine —
 * alles Weitere ist Beschriftung fuer die Anzeige.
 *
 * @typedef {Object} ContextPartInput
 * @property {string} [id]
 * @property {string} [group]        a CONTEXT_PART_GROUPS value, anything else counts as `system`
 * @property {string} [label]
 * @property {string} [labelKey]
 * @property {string} [detail]
 * @property {string} [detailKey]
 * @property {Object<string, unknown>} [params]
 * @property {number} [chars]
 * @property {string} [contentKind]  a CONTEXT_CONTENT_KINDS value
 * @property {string} [skillName]
 * @property {number} [count]
 * @property {unknown} [covertSignals]
 *
 * @param {ContextPartInput} [input]
 * @returns {ContextPart}
 */
function createContextPart({
  id,
  group,
  label,
  labelKey = '',
  detail = '',
  detailKey = '',
  params,
  chars = 0,
  contentKind = CONTEXT_CONTENT_KINDS.PROSE,
  skillName = '',
  count,
  covertSignals,
} = {}) {
  /** @type {ContextPart} */
  const part = {
    id: text(id) || text(label) || text(labelKey),
    group: CONTEXT_PART_GROUP_ORDER.find((known) => known === group) ?? CONTEXT_PART_GROUPS.SYSTEM,
    label: text(label),
    detail: text(detail),
    chars: toCount(chars),
    contentKind: isContentKind(contentKind) ? contentKind : CONTEXT_CONTENT_KINDS.PROSE,
  };
  // A part whose heading comes from a contract carries the catalogue key
  // instead of a finished sentence; the panel translates it and falls back to
  // `label` for the producers that still hand over text (issue #293).
  if (labelKey) part.labelKey = text(labelKey);
  // The same for the second line of a row: a key plus the values that fill it,
  // so that "3 schemas" is counted here and worded where it is shown (#290).
  if (detailKey) part.detailKey = text(detailKey);
  if (params && typeof params === 'object' && Object.keys(params).length > 0) part.params = { ...params };
  if (skillName) part.skillName = text(skillName);
  if (Number.isFinite(count)) part.count = toCount(count);
  // A covert signal in the folder's own text (#1280): the row warns, nothing else changes.
  const signals = normalizeCovertSignals(covertSignals);
  if (signals) part.covertSignals = signals;
  return part;
}

/**
 * The unit the history budget is stored in (#169, #1555): characters, four of
 * them to a token, so a stored figure divided by four is the tokens the user
 * chose. Since #1599 it is only the unit, not the rate: the windowing converts
 * the tokens with the characters per token the chat's last request really
 * showed, and the fill is the provider's reported count wherever there is
 * one — both stored in this unit, so a figure reads back as tokens.
 */
const HISTORY_BUDGET_CHARS_PER_TOKEN = 4;

/**
 * Tokens of a figure the budget is counted in.
 *
 * @param {unknown} chars
 */
function historyBudgetTokens(chars) {
  const value = Number(chars);
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.round(value / HISTORY_BUDGET_CHARS_PER_TOKEN);
}

/**
 * From where on the counter says the budget is filling up (#1555). The share
 * is the reported tokens against the budget wherever the provider reported
 * them (#1599), the estimate otherwise.
 */
const HISTORY_BUDGET_WARN_SHARE = 0.75;
const HISTORY_BUDGET_CRITICAL_SHARE = 0.9;

/**
 * Which step a fill belongs to (#1555): `ok`, `warn` from 75 %, `critical`
 * from 90 %. One place for it, so the counter, its accessible name and the
 * panel's meter never disagree.
 *
 * @param {unknown} usedChars
 * @param {unknown} budgetChars
 * @returns {'ok'|'warn'|'critical'}
 */
function historyBudgetLevel(usedChars, budgetChars) {
  const used = Number(usedChars);
  const budget = Number(budgetChars);
  if (!Number.isFinite(used) || !Number.isFinite(budget) || budget <= 0) return 'ok';
  const share = used / budget;
  if (share >= HISTORY_BUDGET_CRITICAL_SHARE) return 'critical';
  if (share >= HISTORY_BUDGET_WARN_SHARE) return 'warn';
  return 'ok';
}

/**
 * What a request cost against the budget it ran under (#1555), in characters:
 * how much room there was and how much of it the request filled.
 *
 * `dropped` and `shortened` say what the windowing had to leave out for the
 * turn this request belongs to — messages cut from the front when it was put
 * together, tool outputs of earlier rounds replaced by their placeholder as
 * the rounds went on. They describe the turn, not only its last round, which
 * is what someone wondering where the conversation went is asking about.
 * `null` for a round that reports none of it.
 *
 * @typedef {Object} ContextBudget
 * @property {number} chars
 * @property {number} usedChars
 * @property {number} share       usedChars / chars, capped at 1
 * @property {'ok'|'warn'|'critical'} level
 * @property {number} dropped     messages left out when the turn was built
 * @property {number} shortened   tool outputs replaced during the turn
 * @property {number} compacted   the chat's oldest messages that went out as a summary (#1621)
 * @property {boolean} counted    whether `usedChars` is the provider's count (#1599)
 *
 * @param {unknown} raw
 * @returns {ContextBudget|null}
 */
function normalizeContextBudget(raw) {
  if (!isRecord(raw)) return null;
  const chars = toCount(raw.chars);
  if (chars === 0) return null;
  const usedChars = toCount(raw.usedChars);
  return {
    chars,
    usedChars,
    share: Math.min(1, usedChars / chars),
    level: historyBudgetLevel(usedChars, chars),
    dropped: toCount(raw.dropped),
    shortened: toCount(raw.shortened),
    compacted: toCount(raw.compacted),
    counted: raw.counted === true,
  };
}

/**
 * The fill the token counter shows once the chat's budget changed after its
 * last request: the history that went out then, against the budget chosen
 * now. A step the user picks has to show at once, not with the next request.
 *
 * Main sends no more than the budget, so a smaller one shows full — the next
 * request will leave the oldest messages behind, and that is what the colour
 * says. A larger one keeps what went out: the history left behind last time is
 * not counted, so the figure is the least the next request will carry. What
 * the last request left out stays its own fact.
 *
 * @param {unknown} last  the last request's budget
 * @param {unknown} chosenChars  the chat's own budget; none while it follows the default
 * @returns {ContextBudget|null}
 */
function projectContextBudget(last, chosenChars) {
  const fill = normalizeContextBudget(last);
  if (!fill) return null;
  const chars = toCount(chosenChars);
  if (chars === 0 || chars === fill.chars) return fill;
  return normalizeContextBudget({
    chars,
    usedChars: Math.min(fill.usedChars, chars),
    dropped: fill.dropped,
    shortened: fill.shortened,
    compacted: fill.compacted,
    counted: fill.counted,
  });
}

/**
 * Verteilt die echte Gesamtzahl auf die Bausteine.
 *
 * Ohne echte Zahl (`promptTokens === 0`, etwa bei einem Anbieter ohne Usage)
 * bleiben die rohen Schaetzungen stehen; `scaled` sagt der Anzeige, welcher
 * Fall vorliegt. Der Rundungsrest landet bei den groessten Posten, damit die
 * Summe der Zeilen exakt der angezeigten Gesamtzahl entspricht.
 *
 * `tokenizerProfile` — the provider's trait for this connection — waehlt das
 * Teiler-Profil (Issue #178, #193, #996). Auf die Gesamtzahl hat
 * es keinen Einfluss — solange skaliert wird, verschiebt ein anderes Profil
 * nur die Gewichte zwischen den Zeilen. Genau darum geht es: Bisher bekam der
 * Block „Tool-Definitionen" bei OpenAI rund 80 % zu viel Gewicht, und Verlauf
 * und Skills entsprechend zu wenig.
 *
 * @param {{ parts?: Array<ContextPartInput>, promptTokens?: number, tokenizerProfile?: string,
 *   budget?: unknown, history?: unknown }} [input]
 *   `history`: the history's tokens as the context ledger counted them (#1599)
 * @returns {ContextBreakdown}
 */
function createContextBreakdown({ parts = [], promptTokens = 0, tokenizerProfile = '', budget = null, history = null } = {}) {
  const usable = (Array.isArray(parts) ? parts : [])
    .map((part) => createContextPart(part))
    .filter((part) => part.chars > 0);

  const estimated = usable.map((part) => ({
    ...part,
    tokens: estimateTokensFromChars(part.chars, part.contentKind, tokenizerProfile),
  }));
  const estimatedTotal = estimated.reduce((sum, part) => sum + part.tokens, 0);
  const real = toCount(promptTokens);
  // Fewer tokens than rows cannot be the whole prompt — the provider counted
  // only a part of it (Ollama's `prompt_eval_count` leaves out the cached
  // prefix). Scaling to it would take rows to zero, so the estimate stands (#532).
  const scaled = real > 0 && estimatedTotal > 0 && real >= estimated.length;

  let rows = estimated;
  const counted = scaled ? normalizeCountedHistory(history, real) : null;
  // The history counted between requests (#1599): its rows share what was
  // counted, the fixed parts share the rest of the reported total. Only when
  // both sides have rows and enough tokens for one each.
  const historyRows = estimated.filter((part) => part.group === CONTEXT_PART_GROUPS.HISTORY);
  const fixedRows = estimated.filter((part) => part.group !== CONTEXT_PART_GROUPS.HISTORY);
  const split = counted !== null
    && historyRows.length > 0 && fixedRows.length > 0
    && counted.tokens >= historyRows.length
    && real - counted.tokens >= fixedRows.length;
  if (split && counted) {
    const historyScaled = scaleRows(historyRows, counted.tokens);
    const fixedScaled = scaleRows(fixedRows, real - counted.tokens);
    rows = estimated.map((part) => (part.group === CONTEXT_PART_GROUPS.HISTORY
      ? historyScaled[historyRows.indexOf(part)]
      : fixedScaled[fixedRows.indexOf(part)]));
  } else if (scaled) {
    rows = scaleRows(estimated, real);
  }

  const total = scaled ? real : estimatedTotal;
  /** @type {ContextBreakdown} */
  const breakdown = {
    version: CONTEXT_BREAKDOWN_VERSION,
    promptTokens: real,
    estimatedTokens: estimatedTotal,
    scaled,
    total,
    budget: normalizeContextBudget(budget),
    parts: rows.map((part) => ({
      ...part,
      share: total > 0 ? part.tokens / total : 0,
    })),
  };
  if (split && counted) breakdown.history = counted;
  return breakdown;
}

/**
 * Scales estimated rows to a real total: at least 1 token a row — a part that
 * is in the prompt costs something; without the floor whole skills vanished
 * from the list whenever a provider reported a very small total — and the
 * rounding drift goes to the biggest rows first. Taken away, it never takes a
 * row below 1; that always works out, since there are at least as many tokens
 * as rows (#532).
 *
 * @template {{ tokens: number }} R
 * @param {R[]} estimated
 * @param {number} target
 * @returns {R[]}
 */
function scaleRows(estimated, target) {
  const sum = estimated.reduce((acc, part) => acc + part.tokens, 0);
  const factor = sum > 0 ? target / sum : 0;
  const rows = estimated.map((part) => ({
    ...part,
    tokens: Math.max(1, Math.round(part.tokens * factor)),
  }));
  let drift = target - rows.reduce((acc, part) => acc + part.tokens, 0);
  const bySize = rows.map((_, index) => index).sort((a, b) => rows[b].tokens - rows[a].tokens);
  for (const index of bySize) {
    if (drift === 0) break;
    const change = drift > 0 ? drift : -Math.min(-drift, rows[index].tokens - 1);
    rows[index] = { ...rows[index], tokens: rows[index].tokens + change };
    drift -= change;
  }
  return rows;
}

/**
 * How much of a prompt's history was counted rather than estimated (#1599):
 * `tokens` is the history's share of the reported total, `estimatedTokens`
 * the part of it that stems from an estimate — what was already in the chat
 * before its requests could be told apart. `null` for anything that cannot
 * be a part of `total`.
 *
 * @typedef {Object} CountedHistory
 * @property {number} tokens
 * @property {number} estimatedTokens
 *
 * @param {unknown} raw
 * @param {number} total
 * @returns {CountedHistory|null}
 */
function normalizeCountedHistory(raw, total) {
  if (!isRecord(raw)) return null;
  const tokens = toCount(raw.tokens);
  if (tokens === 0 || tokens > total) return null;
  return { tokens, estimatedTokens: Math.min(tokens, toCount(raw.estimatedTokens)) };
}

/**
 * Defensive Annahme im Renderer: Der Wert kommt ueber IPC und wird wie jede
 * fremde Eingabe geprueft, statt ihm zu glauben.
 *
 * @param {unknown} raw
 * @returns {ContextBreakdown|null}
 */
function normalizeContextBreakdown(raw) {
  if (!isRecord(raw)) return null;
  const parts = Array.isArray(raw.parts) ? raw.parts : [];
  if (parts.length === 0) return null;
  const promptTokens = toCount(raw.promptTokens);
  const estimatedTokens = toCount(raw.estimatedTokens);
  const scaled = raw.scaled === true && promptTokens > 0;
  const total = scaled ? promptTokens : estimatedTokens;
  /** @type {ContextPartRow[]} */
  const rows = [];
  for (const part of parts) {
    const normalized = createContextPart(part);
    const tokens = toCount(part?.tokens);
    if (tokens === 0) continue;
    rows.push({ ...normalized, tokens, share: total > 0 ? tokens / total : 0 });
  }
  if (rows.length === 0) return null;
  /** @type {ContextBreakdown} */
  const breakdown = {
    version: CONTEXT_BREAKDOWN_VERSION,
    promptTokens,
    estimatedTokens,
    scaled,
    total,
    budget: normalizeContextBudget(raw.budget),
    parts: rows,
  };
  const counted = scaled ? normalizeCountedHistory(raw.history, promptTokens) : null;
  if (counted) breakdown.history = counted;
  return breakdown;
}

/**
 * Anzeige-Reihenfolge: Gruppen in fester Folge, innerhalb einer Gruppe der
 * teuerste Posten zuerst — die Frage lautet „was kostet am meisten", nicht
 * „was kam zuerst". Gruppen ohne Zeilen fallen weg.
 *
 * @param {{ parts?: ContextPartRow[], total?: number }|null|undefined} breakdown
 */
function groupContextParts(breakdown) {
  const parts = Array.isArray(breakdown?.parts) ? breakdown.parts : [];
  const whole = breakdown?.total ?? 0;
  return CONTEXT_PART_GROUP_ORDER.map((group) => {
    const rows = parts
      .filter((part) => part.group === group)
      .sort((a, b) => b.tokens - a.tokens);
    const tokens = rows.reduce((sum, part) => sum + part.tokens, 0);
    return {
      group,
      labelKey: CONTEXT_PART_GROUP_LABEL_KEYS[group],
      tokens,
      share: whole > 0 ? tokens / whole : 0,
      parts: rows,
    };
  }).filter((entry) => entry.parts.length > 0);
}

module.exports = {
  CONTEXT_BREAKDOWN_VERSION,
  CONTEXT_PART_GROUPS,
  CONTEXT_PART_GROUP_ORDER,
  CONTEXT_PART_GROUP_LABEL_KEYS,
  CONTEXT_CONTENT_KINDS,
  CHARS_PER_TOKEN,
  CHARS_PER_TOKEN_PROFILES,
  HISTORY_BUDGET_CHARS_PER_TOKEN,
  HISTORY_BUDGET_WARN_SHARE,
  HISTORY_BUDGET_CRITICAL_SHARE,
  historyBudgetTokens,
  historyBudgetLevel,
  normalizeContextBudget,
  projectContextBudget,
  DEFAULT_CHARS_PER_TOKEN_PROFILE,
  charsPerTokenProfile,
  estimateTokensFromChars,
  toolDefinitionChars,
  estimateToolDefinitionTokens,
  createContextPart,
  shortPathDetail,
  createContextBreakdown,
  normalizeContextBreakdown,
  normalizeCountedHistory,
  groupContextParts,
};
