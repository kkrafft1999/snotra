'use strict';

/**
 * Web search through the Perplexity Search API (#1470), the second provider
 * next to Tavily.
 *
 * The raw Search API (`POST /search`), not the Sonar models: it answers with a
 * ranked hit list (title, URL, snippet, date) and no generated answer, which
 * is the shape the port expects. The spike on the issue (2026-12-12) records
 * the decision: the format fits, the terms allow the use with the user's own
 * key; it needs a paid account and Perplexity may keep the queries, which is
 * why Tavily stays the default and the manual says so.
 *
 * Everything Perplexity-specific stays in this file; the bounds and checks
 * every provider shares live in `web-search-hits.js`.
 */

const { withRequestTimeout } = require('../services/request-timeout');
const { WEB_SEARCH_ERROR_CODES } = require('../../shared/contracts/web-search');
const { isRecord } = require('../../shared/runtime/is-record');
const { clampMaxResults, toHit, checkQuery } = require('./web-search-hits');

/** @typedef {import('../../application/ports/web-search-port').WebSearchResult} WebSearchResult */

const PERPLEXITY_SEARCH_ENDPOINT = 'https://api.perplexity.ai/search';
const SEARCH_TIMEOUT_MS = 20_000;
// Enough text per page for a 500-character snippet; the price does not
// depend on it, the size of the answer does.
const MAX_TOKENS_PER_PAGE = 256;

/**
 * Perplexity filters by ISO 639-1 codes and rejects anything else with a 400,
 * so a hint like "de-DE" goes out as "de" and one it would not take not at all.
 * @param {unknown} raw
 */
function languageFilter(raw) {
  const match = typeof raw === 'string' ? /^([a-z]{2})(?:[-_][a-z0-9]+)?$/i.exec(raw.trim()) : null;
  return match ? match[1].toLowerCase() : '';
}

/**
 * @param {unknown} raw
 * @returns {WebSearchResult | null}
 */
function toResult(raw) {
  if (!isRecord(raw)) return null;
  return toHit({ title: raw.title, url: raw.url, snippet: raw.snippet, publishedAt: raw.date });
}

/**
 * The message of Perplexity's error body `{ error: { message } }`, else the raw text.
 * @param {string} body
 */
function errorDetail(body) {
  const text = typeof body === 'string' ? body.trim() : '';
  if (!text) return '';
  try {
    const parsed = JSON.parse(text);
    const message = isRecord(parsed) && isRecord(parsed.error) ? parsed.error.message : null;
    if (typeof message === 'string' && message.trim()) return message.trim().slice(0, 200);
  } catch {
    /* not JSON — the text itself is the detail */
  }
  return text.slice(0, 200);
}

/**
 * @param {number} status
 * @param {string} body
 */
function errorForStatus(status, body) {
  if (status === 401 || status === 403) {
    return {
      code: WEB_SEARCH_ERROR_CODES.UNAUTHORIZED,
      error: 'The Perplexity key was rejected. Ask the user to check it under "{menu:settings.models}".',
    };
  }
  // 402 is not documented for the Search API; should an empty balance ever
  // answer with it, it is a quota for the model, not a broken service.
  if (status === 429 || status === 402) {
    return {
      code: WEB_SEARCH_ERROR_CODES.RATE_LIMITED,
      error: status === 402
        ? 'The Perplexity account has no credit left. Ask the user to top it up.'
        : 'Perplexity is limiting the searches for now. Try again later.',
    };
  }
  const detail = errorDetail(body);
  return {
    code: WEB_SEARCH_ERROR_CODES.SERVICE,
    error: `The search failed: HTTP ${status}${detail ? ` (${detail})` : ''}.`,
  };
}

/**
 * @param {Object} deps
 * @param {() => Promise<string|null>} deps.readApiKey  liest den entschluesselten Schluessel
 * @param {() => boolean} deps.hasApiKey  synchroner Stand fuer die Tool-Sichtbarkeit
 * @param {typeof fetch} [deps.fetchImpl]
 * @param {string} [deps.endpoint]  only for tests against a local server
 * @returns {import('../../application/ports/web-search-port').WebSearchPort}
 */
function createPerplexityWebSearchAdapter({ readApiKey, hasApiKey, fetchImpl = fetch, endpoint = PERPLEXITY_SEARCH_ENDPOINT }) {
  return {
    isConfigured() {
      return hasApiKey() === true;
    },

    /** @param {Partial<Parameters<import('../../application/ports/web-search-port').WebSearchPort['search']>[0]>} [request] */
    async search({ query, maxResults, language, abortSignal } = {}) {
      const checked = checkQuery(query);
      if ('error' in checked) return checked.error;
      const { text } = checked;

      const apiKey = await readApiKey();
      if (!apiKey) {
        return {
          ok: false,
          code: WEB_SEARCH_ERROR_CODES.NO_API_KEY,
          error: 'No Perplexity key is stored for the web search ("{menu:settings.models}").',
        };
      }

      const limit = clampMaxResults(maxResults);
      /** @type {Record<string, unknown>} */
      const body = { query: text, max_results: limit, max_tokens_per_page: MAX_TOKENS_PER_PAGE };
      const lang = languageFilter(language);
      if (lang) body.search_language_filter = [lang];

      let response;
      try {
        response = await withRequestTimeout(
          (signal) =>
            fetchImpl(endpoint, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${apiKey}`,
              },
              body: JSON.stringify(body),
              signal,
            }),
          { timeoutMs: SEARCH_TIMEOUT_MS, signal: abortSignal },
        );
      } catch (e) {
        return {
          ok: false,
          code: WEB_SEARCH_ERROR_CODES.NETWORK,
          error: e?.message || 'The search could not be reached.',
        };
      }

      if (!response?.ok) {
        let detail = '';
        try {
          detail = await response.text();
        } catch {
          /* Antwortkoerper ist entbehrlich */
        }
        return { ok: false, ...errorForStatus(response?.status ?? 0, detail) };
      }

      let payload;
      try {
        payload = await response.json();
      } catch {
        // A body that is not JSON: what failed is said in the result.
        return {
          ok: false,
          code: WEB_SEARCH_ERROR_CODES.SERVICE,
          error: 'The search answer could not be read.',
        };
      }

      if (!isRecord(payload) || !Array.isArray(payload.results)) {
        return {
          ok: false,
          code: WEB_SEARCH_ERROR_CODES.SERVICE,
          error: 'The search answer had no result list.',
        };
      }
      const results = payload.results
        .map(toResult)
        .filter((result) => result !== null)
        .slice(0, limit);
      // The Search API gives no short answer; `answer` stays unset.
      return { ok: true, query: text, results };
    },
  };
}

module.exports = { createPerplexityWebSearchAdapter, PERPLEXITY_SEARCH_ENDPOINT };
