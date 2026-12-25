/**
 * Web-Such-Port: Suche im Internet, ohne dass der Core den Dienst kennt
 * (Issue #63).
 *
 * Der konkrete Anbieter (Tavily or Perplexity, chosen by the user since #1470) sitzt im Adapter. Der Port ist
 * bewusst schmal gehalten: eine Anfrage rein, eine kompakte Trefferliste
 * raus. Fehler kommen als Ergebnis zurueck, nicht als Ausnahme — ein
 * fehlender Key oder ein Rate-Limit ist fuer das Modell eine Auskunft, kein
 * Absturz.
 */

/**
 * @typedef {Object} WebSearchResult
 * @property {string} title
 * @property {string} url
 * @property {string} snippet   kurzer Auszug, kein Volltext
 * @property {string} [publishedAt]  ISO-Datum, falls der Dienst eines liefert
 */

/**
 * @typedef {Object} WebSearchOk
 * @property {true} ok
 * @property {string} query      die tatsaechlich gestellte Anfrage
 * @property {WebSearchResult[]} results
 * @property {string} [answer]   Kurzantwort des Dienstes, falls vorhanden
 */

/**
 * @typedef {Object} WebSearchError
 * @property {false} ok
 * @property {string} error   Klartext fuer das Modell und die Anzeige
 * @property {string} code    WEB_SEARCH_ERROR_CODES-Wert
 */

/**
 * @typedef {Object} WebSearchPort
 * `provider` names the service a workspace chose for itself (#1691); without
 * it the one chosen for every workspace is asked.
 *
 * @property {(provider?: string|null) => boolean} isConfigured
 *   Ob ein Schluessel hinterlegt ist. Synchron, weil die Tool-Sichtbarkeit
 *   beim Bauen der Tool-Liste feststehen muss.
 * @property {(provider?: string|null) => string} [providerName]
 *   The product name of the service the next search goes to (#1470), for
 *   the Security page and get_configuration. Optional: a single-provider
 *   adapter need not say.
 * @property {(request: { query: string, maxResults?: number, language?: string, provider?: string|null, abortSignal?: AbortSignal })
 *   => Promise<WebSearchOk|WebSearchError>} search
 */

module.exports = {};
