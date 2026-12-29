// The keys of the web search in the settings (#63, #1470, #1696): one per
// provider, saved at once with its button, or with the dialog's Apply. Which
// provider is asked is chosen in the kit of a workspace, under *Web*; the keys
// hold for all of them.

import contracts from '../generated/contracts.js';
import { t, tMessage } from '../i18n.js';
import { invokeErrorMessage } from '../utils/invoke-error.js';

const { APP_LOCALES, WEB_SEARCH_PROVIDER_NAMES } = contracts;

/** What a key of each provider begins with. */
const PLACEHOLDERS = { tavily: 'tvly-…', perplexity: 'pplx-…' };

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/**
 * @param {{ api: any, root: HTMLElement|null, canStore: () => boolean }} deps
 *   `canStore`: whether this system can keep a key safely
 */
export function initWebSearchKeys({ api, root, canStore }) {
  if (!root) return { load: async () => {}, saveTyped: async () => '', redraw() {} };
  /** Which providers have a key; null while that is not known. @type {Record<string, boolean>|null} */
  let keys = null;
  /** What the last change of a provider's key has to say. @type {Record<string, { error: boolean, text: string }>} */
  let said = {};

  function row(id, name) {
    const typed = root.querySelector(`#input-web-search-key-${id}`)?.value ?? '';
    const box = el('div', 'modal-field-group web-search-key');
    const label = el('label', 'modal-field-label eyebrow-row', t('settings.webSearch.key.label', { provider: name }));
    const input = el('input', 'modal-input modal-input--mono');
    input.type = 'password';
    input.id = `input-web-search-key-${id}`;
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.lang = APP_LOCALES.EN;
    label.htmlFor = input.id;
    const has = keys?.[id] === true;
    input.placeholder = has ? t('settings.webSearch.key.stored') : PLACEHOLDERS[id] ?? '';
    // A language change only rewords the card: what is typed stays.
    input.value = typed;
    const status = el('p', 'modal-hint');
    status.id = `web-search-status-${id}`;
    status.setAttribute('role', 'status');
    input.setAttribute('aria-describedby', status.id);
    const line = el('div', 'web-search-key__line');
    line.append(input);
    const save = el('button', 'btn-secondary', t('settings.webSearch.save'));
    save.type = 'button';
    save.dataset.action = `save:${id}`;
    save.disabled = !canStore();
    save.setAttribute('aria-label', `${t('settings.webSearch.save')}: ${name}`);
    save.addEventListener('click', () => {
      const value = input.value.trim();
      if (value) store(id, value);
      else {
        said[id] = { error: true, text: t('settings.webSearch.needKey') };
        draw();
        root.querySelector(`#${input.id}`)?.focus();
      }
    });
    line.append(save);
    // With the state unknown removing stays possible: a key that is not there costs nothing to remove.
    if (has || !keys) {
      const clear = el('button', 'btn-secondary', t('settings.webSearch.clear'));
      clear.type = 'button';
      clear.dataset.action = `clear:${id}`;
      clear.setAttribute('aria-label', `${t('settings.webSearch.clear')}: ${name}`);
      clear.addEventListener('click', () => store(id, ''));
      line.append(clear);
    }
    const words = said[id] ?? standing(has);
    status.textContent = words.text;
    status.classList.toggle('error', words.error);
    box.append(label, line, status);
    return box;
  }

  function standing(has) {
    if (!canStore()) return { error: true, text: t('settings.webSearch.status.noEncryption') };
    if (!keys) return { error: true, text: t('settings.webSearch.status.loadFailed') };
    return { error: false, text: t(has ? 'settings.webSearch.status.present' : 'settings.webSearch.status.missing') };
  }

  function draw() {
    const focused = root.contains(document.activeElement) ? document.activeElement.id || document.activeElement.dataset.action : '';
    root.replaceChildren(...Object.entries(WEB_SEARCH_PROVIDER_NAMES).map(([id, name]) => row(id, name)));
    if (!focused) return;
    const [, id] = focused.split(':');
    (root.querySelector(`[id="${focused}"], [data-action="${focused}"]`) || root.querySelector(`#input-web-search-key-${id}`))?.focus();
  }

  async function store(id, value) {
    let result;
    try {
      result = await api.setWebSearchApiKey(value, id);
    } catch (err) {
      result = { ok: false, error: invokeErrorMessage(err, 'settings.webSearch.saveFailed') };
    }
    if (result?.ok) {
      keys = { ...result.keys };
      const input = root.querySelector(`#input-web-search-key-${id}`);
      if (input) input.value = '';
      delete said[id];
    } else {
      said[id] = { error: true, text: tMessage(result?.error) || t('settings.webSearch.saveFailed') };
    }
    draw();
  }

  return {
    async load() {
      let state = null;
      try {
        state = await api.getWebSearchState?.();
      } catch (err) {
        console.warn('[settings] the search keys could not be read:', err?.message ?? err);
      }
      // No answer is not "no key": the card says so rather than inviting one that may be stored.
      keys = state?.keys && typeof state.keys === 'object' ? { ...state.keys } : null;
      said = {};
      for (const input of root.querySelectorAll('input')) input.value = '';
      draw();
    },
    /**
     * Saves what is typed and was not saved with its button, for the dialog's
     * Apply. @returns {Promise<string>} the id of the field whose key was
     * refused, empty when all are kept
     */
    async saveTyped() {
      for (const id of Object.keys(WEB_SEARCH_PROVIDER_NAMES)) {
        const field = `input-web-search-key-${id}`;
        const value = root.querySelector(`#${field}`)?.value.trim();
        if (!value) continue;
        await store(id, value);
        if (said[id]) return field;
      }
      return '';
    },
    redraw: draw,
  };
}
