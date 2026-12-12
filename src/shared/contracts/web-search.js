'use strict';

/**
 * Constants of the web search (#63): the error codes the handler tells apart and
 * the bounds of a search. The shape of a call is the port's business
 * (`application/ports/web-search-port.js`, types only); the values live here so
 * that a port file stays a type declaration (#1098).
 */

/** Fehlerarten, die der Handler unterscheiden koennen muss. */
const WEB_SEARCH_ERROR_CODES = Object.freeze({
  NO_API_KEY: 'NO_API_KEY',
  INVALID_QUERY: 'INVALID_QUERY',
  RATE_LIMITED: 'RATE_LIMITED',
  UNAUTHORIZED: 'UNAUTHORIZED',
  NETWORK: 'NETWORK',
  SERVICE: 'SERVICE',
});

/** Obergrenzen der Suche — auch das Modell darf sie nicht ueberschreiten. */
const WEB_SEARCH_LIMITS = Object.freeze({
  DEFAULT_MAX_RESULTS: 5,
  MAX_MAX_RESULTS: 10,
  MAX_QUERY_CHARS: 400,
  MAX_SNIPPET_CHARS: 500,
});

/**
 * The search providers the user can choose between (#1470). Tavily stays the
 * default: it needs no payment details to start, Perplexity does. Each
 * provider keeps its own key, so switching back and forth loses nothing.
 */
const WEB_SEARCH_PROVIDERS = Object.freeze(['tavily', 'perplexity']);
const DEFAULT_WEB_SEARCH_PROVIDER = 'tavily';

/** Product names, the same in every language. */
const WEB_SEARCH_PROVIDER_NAMES = Object.freeze({ tavily: 'Tavily', perplexity: 'Perplexity' });

/**
 * @param {unknown} value
 * @returns {value is 'tavily' | 'perplexity'}
 */
function isWebSearchProvider(value) {
  return typeof value === 'string' && WEB_SEARCH_PROVIDERS.includes(value);
}

module.exports = {
  WEB_SEARCH_ERROR_CODES,
  WEB_SEARCH_LIMITS,
  WEB_SEARCH_PROVIDERS,
  DEFAULT_WEB_SEARCH_PROVIDER,
  WEB_SEARCH_PROVIDER_NAMES,
  isWebSearchProvider,
};

