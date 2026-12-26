'use strict';

/**
 * Web-Suche ueber Tavily (Issue #63).
 *
 * Anbieterentscheidung vom 2026-09-07, gemessen an den fuenf Kriterien des
 * Issues: providerneutral (eigener Dienst, unabhaengig vom LLM-Anbieter, also
 * auch mit lokalem Ollama nutzbar), ein einzelner API-Key, Free-Tier ohne
 * Zahlungsdaten, und — der Ausschlag — eine Antwort, die schon in
 * Agenten-Form kommt: Titel, URL und ein kurzer Auszug je Treffer statt einer
 * reinen Linkliste, die erst nachgeladen werden muesste.
 *
 * Alles Tavily-Spezifische bleibt in dieser Datei. Ein Anbieterwechsel
 * tauscht den Adapter, nicht den Tool-Handler.
 */

const { withRequestTimeout } = require('../services/request-timeout');
const { WEB_SEARCH_ERROR_CODES, WEB_SEARCH_LIMITS } = require('../../shared/contracts/web-search');
const { clampMaxResults, clampSnippet, toHit, checkQuery } = require('./web-search-hits');
const { isRecord } = require('../../shared/runtime/is-record');

/** @typedef {import('../../application/ports/web-search-port').WebSearchResult} WebSearchResult */

const TAVILY_ENDPOINT = 'https://api.tavily.com/search';
const SEARCH_TIMEOUT_MS = 20_000;

/**
 * @param {unknown} raw
 * @returns {WebSearchResult | null}
 */
function toResult(raw) {
  if (!isRecord(raw)) return null;
  return toHit({ title: raw.title, url: raw.url, snippet: raw.content, publishedAt: raw.published_date });
}

/**
 * @param {number} status
 * @param {unknown} body
 */
function errorForStatus(status, body) {
  if (status === 401 || status === 403) {
    return {
      code: WEB_SEARCH_ERROR_CODES.UNAUTHORIZED,
      error: 'The Tavily key was rejected. Ask the user to check it under "{menu:settings.models}".',
    };
  }
  if (status === 429) {
    return {
      code: WEB_SEARCH_ERROR_CODES.RATE_LIMITED,
      error: 'The Tavily search quota is exhausted for now. Try again later.',
    };
  }
  const detail = typeof body === 'string' && body.trim() ? ` (${body.trim().slice(0, 200)})` : '';
  return {
    code: WEB_SEARCH_ERROR_CODES.SERVICE,
    error: `The search failed: HTTP ${status}${detail}.`,
  };
}

/**
 * @param {Object} deps
 * @param {() => Promise<string|null>} deps.readApiKey  liest den entschluesselten Schluessel
 * @param {() => boolean} deps.hasApiKey  synchroner Stand fuer die Tool-Sichtbarkeit
 * @param {typeof fetch} [deps.fetchImpl]
 * @returns {import('../../application/ports/web-search-port').WebSearchPort}
 */
function createTavilyWebSearchAdapter({ readApiKey, hasApiKey, fetchImpl = fetch }) {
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
          error: 'No Tavily key is stored for the web search ("{menu:settings.models}").',
        };
      }

      const body = {
        query: text,
        max_results: clampMaxResults(maxResults),
        search_depth: 'basic',
        include_answer: true,
      };
      // Tavily nimmt einen Sprach-/Regionshinweis nur als Teil der Anfrage
      // entgegen; ein eigenes Feld dafuer gibt es nicht. The hint is English
      // like the rest of what goes out, and it is optional: a query at the
      // limit goes without it rather than over the limit (#555).
      const lang = typeof language === 'string' ? language.trim().slice(0, 16) : '';
      const hinted = lang ? `${text} (language: ${lang})` : text;
      if (hinted.length <= WEB_SEARCH_LIMITS.MAX_QUERY_CHARS) body.query = hinted;

      let response;
      try {
        response = await withRequestTimeout(
          (signal) =>
            fetchImpl(TAVILY_ENDPOINT, {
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
        return {
          ok: false,
          code: WEB_SEARCH_ERROR_CODES.SERVICE,
          error: 'The search answer could not be read.',
        };
      }

      const answered = isRecord(payload) ? payload : {};
      const results = (Array.isArray(answered.results) ? answered.results : [])
        .map(toResult)
        .filter((result) => result !== null)
        .slice(0, clampMaxResults(maxResults));

      /** @type {import('../../application/ports/web-search-port').WebSearchOk} */
      const out = { ok: true, query: text, results };
      const answer = typeof answered.answer === 'string' ? answered.answer.trim() : '';
      if (answer) out.answer = clampSnippet(answer);
      return out;
    },
  };
}

module.exports = { createTavilyWebSearchAdapter, TAVILY_ENDPOINT };
