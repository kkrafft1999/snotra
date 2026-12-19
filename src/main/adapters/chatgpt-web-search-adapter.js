'use strict';

/**
 * Web search on the ChatGPT plan (#1597), the third provider next to Tavily
 * and Perplexity — no key of its own, the sign-in of "ChatGPT (your plan)"
 * (#1449) is enough.
 *
 * OpenAI has no search endpoint for a plan token, but it lets plan-backed
 * Responses requests use its hosted `web_search` tool (the spike on #1596
 * found it on the list of what the plan supports). So this adapter sends a
 * request of its own: the query as the input, the hosted tool switched on,
 * and turns the answer into the port's hit list — every `url_citation` on the
 * answer text becomes a hit, with the sentence it backs as the excerpt; the
 * text itself becomes the short answer, as with Tavily.
 *
 * This is a separate request, not a hosted tool inside the chat: the chat's
 * model calls Snotra's own `web_search`, which keeps the approval, the tool
 * card and the per-run limits, whichever model the chat runs on.
 *
 * What a plan-backed request has to look like and how OpenAI words a refusal
 * comes from `providers/chatgpt-plan.js`, which the chat provider uses too;
 * the token — refresh included — from the account service.
 *
 * Built against OpenAI's documented output: an item of type
 * `web_search_call` (its `action` may carry `sources`) and a `message` whose
 * `output_text` parts carry `url_citation` annotations
 * `{ url, title, start_index, end_index }`. The live check on #1597 saw the
 * plan accept the request and stream, but that account was at its plan limit
 * — an `error` event inside a 200 stream, then `response.failed` — so a
 * successful answer on the plan is still unseen.
 */

const { withRequestTimeout } = require('../services/request-timeout');
const { WEB_SEARCH_ERROR_CODES } = require('../../shared/contracts/web-search');
const { isRecord } = require('../../shared/runtime/is-record');
const { clampMaxResults, toHit, checkQuery } = require('./web-search-hits');
const {
  CHATGPT_API_BASE,
  MANAGE_USAGE_URL,
  planRequestFields,
  parsePlanModels,
  planRefusalKind,
} = require('../providers/chatgpt-plan');
const { iterSseEvents, readErrorDetails } = require('../providers/stream-helpers');

/** @typedef {import('../../application/ports/web-search-port').WebSearchResult} WebSearchResult */
/** @typedef {import('../../application/ports/web-search-port').WebSearchError} WebSearchError */

// A search through a model takes longer than a search API: it searches,
// reads and writes. A minute is generous without leaving a turn hanging.
const SEARCH_TIMEOUT_MS = 60_000;
const MODELS_TIMEOUT_MS = 15_000;
// The plan's model list changes rarely; asking once an hour is enough.
const MODEL_TTL_MS = 60 * 60 * 1000;
const MAX_ANSWER_CHARS = 1500;
// The level a search runs at, where the model offers it: a search needs no
// long thinking, and the plan's usage is the user's.
const SEARCH_EFFORT = 'low';

const SEARCH_INSTRUCTIONS = [
  'You are the web search behind another assistant. Search the web for the query you are given,',
  'then answer it in a few short sentences, built only from what you found.',
  'Cite every source you use. Do not ask questions back and do not offer further help.',
].join(' ');

/**
 * OpenAI marks its citation links with `utm_source=openai`; the hit carries
 * the address as the page has it.
 * @param {string} raw
 */
function withoutOpenAiTracking(raw) {
  try {
    const url = new URL(raw);
    if (url.searchParams.get('utm_source') !== 'openai') return raw;
    url.searchParams.delete('utm_source');
    const out = url.toString();
    return out.endsWith('?') ? out.slice(0, -1) : out;
  } catch {
    // Not a URL: toHit drops it.
    return raw;
  }
}

/**
 * Inline citation links the model wrote into its answer — `([site](url))` or
 * `[site](url)` — taken out of a text that is shown without them.
 * @param {string} text
 */
function withoutCitationLinks(text) {
  return text
    .replace(/\s*\(\[[^\]]*\]\([^)]*\)\)/g, '')
    .replace(/\[([^\]]*)\]\((?:https?:)[^)]*\)/g, '$1')
    .replace(/[ \t]+([.,;:!?])/g, '$1');
}

/**
 * The sentence a citation backs: from the end of the sentence before it up
 * to where the citation starts (or ends, when it covers a whole sentence).
 * @param {string} text
 * @param {number} start
 * @param {number} end
 */
function citedSentence(text, start, end) {
  const from = Math.max(0, Math.min(start, text.length));
  const to = Math.max(from, Math.min(end, text.length));
  // A citation that spans prose, not just its link, is its own excerpt.
  const span = withoutCitationLinks(text.slice(from, to)).trim();
  if (span.replace(/[^\p{L}\p{N}]/gu, '').length > 20) return span;
  const before = text.slice(0, from).trimEnd();
  // The end of the sentence before this one, not the mark that closes it.
  const body = before.replace(/[.!?]+$/, '');
  let cut = -1;
  const boundary = /[.!?](?=\s)|\n/g;
  for (let m = boundary.exec(body); m; m = boundary.exec(body)) cut = m.index;
  return withoutCitationLinks(before.slice(cut + 1)).trim();
}

/**
 * The URL citations of one `output_text` part, as documented for the
 * Responses API (`{ type: 'url_citation', url, title, start_index, end_index }`)
 * and in the nested shape of the Chat Completions API
 * (`{ type: 'url_citation', url_citation: { … } }`).
 * @param {unknown} part
 * @returns {Array<{ url: string, title: string, start: number, end: number }>}
 */
function citationsOf(part) {
  if (!isRecord(part) || !Array.isArray(part.annotations)) return [];
  /** @type {Array<{ url: string, title: string, start: number, end: number }>} */
  const out = [];
  for (const raw of part.annotations) {
    if (!isRecord(raw) || raw.type !== 'url_citation') continue;
    const fields = isRecord(raw.url_citation) ? raw.url_citation : raw;
    if (typeof fields.url !== 'string') continue;
    out.push({
      url: fields.url,
      title: typeof fields.title === 'string' ? fields.title : '',
      start: Number.isInteger(fields.start_index) ? Number(fields.start_index) : 0,
      end: Number.isInteger(fields.end_index) ? Number(fields.end_index) : 0,
    });
  }
  return out;
}

/**
 * The hit list and the short answer from a finished response's `output`.
 * Citations come first, in the order the answer cites them; sources the
 * search call lists without a citation follow, without an excerpt.
 *
 * @param {unknown} output  the response's `output` array
 * @param {number} limit
 * @returns {{ results: WebSearchResult[], answer: string }}
 */
function hitsFromOutput(output, limit) {
  /** @type {WebSearchResult[]} */
  const results = [];
  const seen = new Set();
  /** @type {string[]} */
  const texts = [];
  /** @type {unknown[]} */
  const sources = [];
  /** @param {{ title: unknown, url: unknown, snippet: unknown }} raw */
  const add = (raw) => {
    const url = typeof raw.url === 'string' ? withoutOpenAiTracking(raw.url.trim()) : raw.url;
    const hit = toHit({ ...raw, url });
    if (!hit || seen.has(hit.url)) return;
    seen.add(hit.url);
    results.push(hit);
  };

  for (const item of Array.isArray(output) ? output : []) {
    if (!isRecord(item)) continue;
    if (item.type === 'web_search_call' && isRecord(item.action) && Array.isArray(item.action.sources)) {
      sources.push(...item.action.sources);
    }
    if (item.type !== 'message' || !Array.isArray(item.content)) continue;
    for (const part of item.content) {
      if (!isRecord(part) || part.type !== 'output_text' || typeof part.text !== 'string') continue;
      texts.push(part.text);
      for (const citation of citationsOf(part)) {
        add({ title: citation.title, url: citation.url, snippet: citedSentence(part.text, citation.start, citation.end) });
      }
    }
  }
  for (const source of sources) {
    if (isRecord(source) && typeof source.url === 'string') {
      add({ title: typeof source.title === 'string' ? source.title : '', url: source.url, snippet: '' });
    }
  }
  const answer = withoutCitationLinks(texts.join('\n\n')).replace(/\s+/g, ' ').trim();
  return {
    results: results.slice(0, limit),
    answer: answer.length <= MAX_ANSWER_CHARS ? answer : `${answer.slice(0, MAX_ANSWER_CHARS - 1)}…`,
  };
}

/**
 * The account's error (`ChatGptAccountError.code`) as the port's error.
 * @param {unknown} err
 * @returns {WebSearchError}
 */
function accountError(err) {
  const code = isRecord(err) && typeof err.code === 'string' ? err.code : '';
  switch (code) {
    case 'signedOut':
      return signedOut('Nobody is signed in with ChatGPT, so the search on the ChatGPT plan cannot run.');
    case 'expired':
      return signedOut('The ChatGPT sign-in has expired.');
    case 'planUsageMissing':
      return signedOut('The ChatGPT sign-in does not allow Snotra to use the plan.');
    case 'offline':
      return { ok: false, code: WEB_SEARCH_ERROR_CODES.NETWORK, error: 'OpenAI could not be reached.' };
    default:
      return {
        ok: false,
        code: WEB_SEARCH_ERROR_CODES.SERVICE,
        error: `The search on the ChatGPT plan failed: ${err instanceof Error ? err.message : String(err)}.`,
      };
  }
}

/** @param {string} why */
function signedOut(why) {
  return {
    ok: /** @type {false} */ (false),
    code: WEB_SEARCH_ERROR_CODES.SIGNED_OUT,
    error: `${why} Ask the user to sign in with ChatGPT in the model's entry under "{menu:settings.models}", `
      + 'or to choose another search provider under "{menu:settings.tools}".',
  };
}

/**
 * A refused request in the port's words; the account learns what it has to.
 * @param {{ invalidate: () => Promise<void>, markNotEligible: () => void }} account
 * @param {number} status
 * @param {{ code: string, message: string }} details
 * @returns {Promise<WebSearchError>}
 */
async function refusal(account, status, { code, message }) {
  switch (planRefusalKind(status, code, message)) {
    case 'limit':
      return {
        ok: false,
        code: WEB_SEARCH_ERROR_CODES.RATE_LIMITED,
        error: 'The ChatGPT plan\'s usage limit is reached, so the search on the plan pauses for now. '
          + `The user can see when it frees up under Manage usage (${MANAGE_USAGE_URL}), `
          + 'or choose another search provider under "{menu:settings.tools}".',
      };
    case 'notEligible':
      account.markNotEligible();
      return {
        ok: false,
        code: WEB_SEARCH_ERROR_CODES.NOT_ELIGIBLE,
        error: 'This ChatGPT account cannot use its plan in other apps, so it cannot search the web either. '
          + 'Ask the user to choose another search provider under "{menu:settings.tools}".',
      };
    case 'unsupported':
      return {
        ok: false,
        code: WEB_SEARCH_ERROR_CODES.NOT_ELIGIBLE,
        error: `The ChatGPT plan does not offer web search to this account${message ? ` (${message.slice(0, 200)})` : ''}. `
          + 'Ask the user to choose another search provider under "{menu:settings.tools}".',
      };
    case 'expired':
      await account.invalidate();
      return signedOut('The ChatGPT sign-in has expired.');
    case 'unavailable':
      return {
        ok: false,
        code: WEB_SEARCH_ERROR_CODES.SERVICE,
        error: 'Searching on the ChatGPT plan is not available right now. Try again later.',
      };
    default:
      return {
        ok: false,
        code: WEB_SEARCH_ERROR_CODES.SERVICE,
        error: `The search on the ChatGPT plan failed: ${[status ? `HTTP ${status}` : '', message.slice(0, 200)].filter(Boolean).join(', ') || 'no answer'}.`,
      };
  }
}

/**
 * The finished response from the stream: `response.completed` carries it
 * whole; `response.failed` and `error` say why there is none.
 *
 * @param {Response} res
 * @param {AbortSignal} signal
 * @returns {Promise<{ response: Record<string, unknown> } | { status: number, details: { code: string, message: string } }>}
 */
async function readResponse(res, signal) {
  const type = typeof res.headers?.get === 'function' ? res.headers.get('content-type') || '' : '';
  if (/application\/json/i.test(type) || !res.body) {
    const json = await res.json().catch(() => {
      // Not JSON: said as "could not be read" just below.
      return null;
    });
    if (isRecord(json)) return { response: json };
    return { status: 0, details: { code: '', message: 'The answer could not be read.' } };
  }
  /** @type {unknown[]} */
  const items = [];
  for await (const evt of iterSseEvents(res.body.getReader(), signal)) {
    if (!evt.data || evt.data === '[DONE]') continue;
    let json;
    try {
      json = JSON.parse(evt.data);
    } catch {
      // A line that is not JSON carries nothing for the hit list.
      continue;
    }
    if (!isRecord(json)) continue;
    const kind = evt.event || (typeof json.type === 'string' ? json.type : '');
    if (kind === 'response.output_item.done' && isRecord(json.item)) items.push(json.item);
    if ((kind === 'response.completed' || kind === 'response.incomplete') && isRecord(json.response)) {
      const response = json.response;
      // Some streams send the finished response without its items again.
      if (!Array.isArray(response.output) || response.output.length === 0) return { response: { ...response, output: items } };
      return { response };
    }
    if (kind === 'response.failed' || kind === 'error') {
      const error = isRecord(json.response) && isRecord(json.response.error) ? json.response.error : (isRecord(json.error) ? json.error : json);
      return {
        status: 0,
        details: {
          code: typeof error.code === 'string' ? error.code : '',
          message: typeof error.message === 'string' ? error.message : '',
        },
      };
    }
  }
  if (items.length) return { response: { output: items } };
  return { status: 0, details: { code: '', message: 'The answer stopped before it was complete.' } };
}

/**
 * @param {Object} deps
 * @param {{
 *   getAccessToken: () => Promise<string>,
 *   invalidate: () => Promise<void>,
 *   markNotEligible: () => void,
 * } | null} deps.account  the ChatGPT account of the model provider (#1449)
 * @param {() => boolean} deps.isReady  synchronous: signed in with plan usage, for the tool list
 * @param {typeof fetch} [deps.fetchImpl]
 * @param {string} [deps.apiBase]  only for tests against a fake OpenAI
 * @param {() => number} [deps.now]
 * @returns {import('../../application/ports/web-search-port').WebSearchPort}
 */
function createChatGptWebSearchAdapter({ account, isReady, fetchImpl = fetch, apiBase = CHATGPT_API_BASE, now = Date.now }) {
  const base = String(apiBase || CHATGPT_API_BASE).replace(/\/$/, '');
  /** @type {{ id: string, levels: string[], at: number } | null} */
  let model = null;

  /**
   * The model the search runs on: the first the plan lists.
   * @param {string} token
   * @param {AbortSignal} [abortSignal]
   * @returns {Promise<{ id: string, levels: string[] } | { status: number, details: { code: string, message: string } }>}
   */
  async function searchModel(token, abortSignal) {
    if (model && now() - model.at < MODEL_TTL_MS) return model;
    const res = await withRequestTimeout(
      (signal) => fetchImpl(`${base}/models`, { headers: { Authorization: `Bearer ${token}` }, signal }),
      { timeoutMs: MODELS_TIMEOUT_MS, signal: abortSignal },
    );
    if (!res?.ok) return { status: res?.status ?? 0, details: await readErrorDetails(res) };
    const listed = parsePlanModels(await res.json().catch(() => {
      // Not JSON: no model list, which the line below reports.
      return null;
    }));
    if (!listed?.length) return { status: 0, details: { code: '', message: 'The plan lists no model to search with.' } };
    model = { id: listed[0].id, levels: listed[0].levels, at: now() };
    return model;
  }

  return {
    isConfigured() {
      return !!account && isReady() === true;
    },

    /** @param {Partial<Parameters<import('../../application/ports/web-search-port').WebSearchPort['search']>[0]>} [request] */
    async search({ query, maxResults, language, abortSignal } = {}) {
      const checked = checkQuery(query);
      if ('error' in checked) return checked.error;
      const { text } = checked;
      if (!account) return signedOut('Nobody is signed in with ChatGPT.');

      let token;
      try {
        token = await account.getAccessToken();
      } catch (err) {
        return accountError(err);
      }

      const limit = clampMaxResults(maxResults);
      const lang = typeof language === 'string' && /^[a-z]{2,3}(?:[-_][a-z0-9]+)?$/i.test(language.trim()) ? language.trim() : '';
      try {
        const chosen = await searchModel(token, abortSignal);
        if ('details' in chosen) {
          if (chosen.status) return refusal(account, chosen.status, chosen.details);
          return { ok: false, code: WEB_SEARCH_ERROR_CODES.SERVICE, error: `The search on the ChatGPT plan failed: ${chosen.details.message}` };
        }
        const instructions = `${SEARCH_INSTRUCTIONS} Cite at most ${limit} sources.`
          + (lang ? ` Prefer sources in the language "${lang}" and answer in it.` : '');
        /** @type {Record<string, unknown>} */
        const body = {
          model: chosen.id,
          input: [{ role: 'user', content: text }],
          tools: [{ type: 'web_search' }],
          stream: true,
          ...planRequestFields({ instructions }),
        };
        if (chosen.levels.includes(SEARCH_EFFORT)) body.reasoning = { effort: SEARCH_EFFORT };

        const outcome = await withRequestTimeout(async (signal) => {
          const res = await fetchImpl(`${base}/responses`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify(body),
            signal,
          });
          if (!res?.ok) return { status: res?.status ?? 0, details: await readErrorDetails(res) };
          return readResponse(res, signal);
        }, { timeoutMs: SEARCH_TIMEOUT_MS, signal: abortSignal });

        if ('details' in outcome) {
          // A model the plan no longer offers is picked anew next time.
          model = null;
          return refusal(account, outcome.status, outcome.details);
        }
        const { results, answer } = hitsFromOutput(outcome.response.output, limit);
        return { ok: true, query: text, results, ...(answer ? { answer } : {}) };
      } catch (e) {
        return {
          ok: false,
          code: WEB_SEARCH_ERROR_CODES.NETWORK,
          error: e?.message || 'The search could not be reached.',
        };
      }
    },
  };
}

module.exports = { createChatGptWebSearchAdapter, hitsFromOutput, citedSentence };
