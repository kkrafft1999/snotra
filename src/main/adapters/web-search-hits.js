'use strict';

/**
 * What every web search adapter does the same way (#1470): the bounds of a
 * request, the shape of a hit and the checks before anything leaves the
 * machine. A provider adapter only maps its own request and answer onto these.
 */

const { WEB_SEARCH_ERROR_CODES, WEB_SEARCH_LIMITS } = require('../../shared/contracts/web-search');

/** @param {unknown} raw */
function clampMaxResults(raw) {
  const value = Number(raw);
  if (!Number.isFinite(value)) return WEB_SEARCH_LIMITS.DEFAULT_MAX_RESULTS;
  return Math.min(WEB_SEARCH_LIMITS.MAX_MAX_RESULTS, Math.max(1, Math.floor(value)));
}

/** @param {unknown} raw */
function clampSnippet(raw) {
  const text = String(raw ?? '').replace(/\s+/g, ' ').trim();
  if (text.length <= WEB_SEARCH_LIMITS.MAX_SNIPPET_CHARS) return text;
  return `${text.slice(0, WEB_SEARCH_LIMITS.MAX_SNIPPET_CHARS - 1)}…`;
}

/**
 * Nur http/https — ein Treffer soll nichts anderes in den Chat tragen.
 * @param {unknown} raw
 * @returns {raw is string}
 */
function isHttpUrl(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return false;
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    // Not a URL at all: the hit is dropped like any other non-http one.
    return false;
  }
}

/**
 * A hit in the port's shape, or null when its URL is not http/https.
 * @param {{ title: unknown, url: unknown, snippet: unknown, publishedAt?: unknown }} raw
 * @returns {import('../../application/ports/web-search-port').WebSearchResult | null}
 */
function toHit({ title, url, snippet, publishedAt }) {
  if (!isHttpUrl(url)) return null;
  /** @type {import('../../application/ports/web-search-port').WebSearchResult} */
  const out = {
    title: String(title ?? '').replace(/\s+/g, ' ').trim() || url.trim(),
    url: url.trim(),
    snippet: clampSnippet(snippet),
  };
  const published = typeof publishedAt === 'string' ? publishedAt.trim() : '';
  if (published) out.publishedAt = published;
  return out;
}

/**
 * The query as it may go out, or the error the model gets instead.
 * @param {unknown} query
 * @returns {{ text: string } | { error: import('../../application/ports/web-search-port').WebSearchError }}
 */
function checkQuery(query) {
  const text = typeof query === 'string' ? query.trim() : '';
  if (!text) {
    return { error: { ok: false, code: WEB_SEARCH_ERROR_CODES.INVALID_QUERY, error: 'No search query was handed over.' } };
  }
  if (text.length > WEB_SEARCH_LIMITS.MAX_QUERY_CHARS) {
    return {
      error: {
        ok: false,
        code: WEB_SEARCH_ERROR_CODES.INVALID_QUERY,
        error: `The search query is longer than ${WEB_SEARCH_LIMITS.MAX_QUERY_CHARS} characters.`,
      },
    };
  }
  return { text };
}

module.exports = { clampMaxResults, clampSnippet, isHttpUrl, toHit, checkQuery };
