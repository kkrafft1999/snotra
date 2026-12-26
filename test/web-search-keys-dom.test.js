// The keys of the web search in the settings (#63, #1470, #1696): one card with
// a key per provider, saved and removed at once. Which provider is asked is
// chosen in a workspace's list (tool-lists-dom.test.js).

const test = require('node:test');
const assert = require('node:assert/strict');
const { importRenderer, setupRendererDom, flush } = require('./helpers/dom.js');

async function mount(t, { state = { keys: { tavily: true, perplexity: false } }, canStore = true, answer = null } = {}) {
  const dom = setupRendererDom();
  t.after(dom.cleanup);
  const { setLocale } = await importRenderer('i18n.js');
  setLocale('en', { force: true });
  const { initWebSearchKeys } = await importRenderer('components', 'WebSearchKeys.js');
  const calls = [];
  const keys = { ...state?.keys };
  const card = initWebSearchKeys({
    api: {
      getWebSearchState: async () => { if (!state) throw new Error('IPC closed'); return state; },
      setWebSearchApiKey: async (value, id) => {
        calls.push([id, value]);
        if (answer) return answer();
        keys[id] = value !== '';
        return { ok: true, keys: { ...keys } };
      },
    },
    root: document.getElementById('settings-web-search-keys'),
    canStore: () => canStore,
  });
  await card.load();
  const byId = (id) => document.getElementById(id);
  return {
    card, calls, setLocale,
    input: (id) => byId(`input-web-search-key-${id}`),
    status: (id) => byId(`web-search-status-${id}`),
    button: (action) => document.querySelector(`#settings-web-search-keys [data-action="${action}"]`),
    type(id, value) { byId(`input-web-search-key-${id}`).value = value; },
    async press(action) {
      const node = document.querySelector(`#settings-web-search-keys [data-action="${action}"]`);
      node.focus();
      node.click();
      await flush();
    },
  };
}

test('a key per provider: named, never shown, and with what is stored in words', async (t) => {
  const s = await mount(t);
  assert.deepEqual([...document.querySelectorAll('#settings-web-search-keys label')].map((node) => node.textContent), ['Tavily API key', 'Perplexity API key']);
  assert.deepEqual([s.input('tavily').type, s.input('tavily').value], ['password', '']);
  assert.equal(s.input('tavily').placeholder, '••••••••  (stored)');
  assert.equal(s.input('perplexity').placeholder, 'pplx-…');
  assert.deepEqual([s.status('tavily').textContent, s.status('perplexity').textContent], ['A key is stored.', 'No key stored.']);
  assert.equal(s.input('perplexity').getAttribute('aria-describedby'), 'web-search-status-perplexity');
  assert.equal(s.button('clear:tavily').getAttribute('aria-label'), 'Remove key: Tavily');
  assert.equal(s.button('clear:perplexity') === null, true, 'nothing to remove');
});

test('a key is saved for its provider and gone from the field; removed, it is an empty one', async (t) => {
  const s = await mount(t);
  s.type('perplexity', '  pplx-new ');
  await s.press('save:perplexity');
  assert.deepEqual(s.calls, [['perplexity', 'pplx-new']]);
  assert.equal(s.input('perplexity').value, '', 'it stays nowhere on the page');
  assert.equal(s.status('perplexity').textContent, 'A key is stored.');
  assert.equal(document.activeElement === s.button('save:perplexity'), true, 'the keyboard stays');
  await s.press('clear:tavily');
  assert.deepEqual(s.calls.at(-1), ['tavily', '']);
  assert.equal(s.status('tavily').textContent, 'No key stored.');
  assert.equal(document.activeElement === s.input('tavily'), true, 'the button went: the field of the same provider');
});

test('nothing typed, or not stored: said at the provider it is about, and what was typed stays', async (t) => {
  let answer = { ok: false, error: { key: 'settings.webSearch.saveFailed' } };
  const s = await mount(t, { answer: () => { if (answer instanceof Error) throw answer; return answer; } });
  await s.press('save:perplexity');
  assert.deepEqual(s.calls, []);
  assert.equal(s.status('perplexity').textContent, 'Please enter a key first.');
  assert.equal(document.activeElement === s.input('perplexity'), true);
  s.type('perplexity', 'pplx-new');
  await s.press('save:perplexity');
  assert.equal(s.status('perplexity').textContent, 'The key could not be saved.');
  assert.equal(s.status('perplexity').classList.contains('error'), true);
  assert.equal(s.status('tavily').textContent, 'A key is stored.');
  assert.equal(s.input('perplexity').value, 'pplx-new');
  answer = new Error('IPC closed');
  await s.press('save:perplexity');
  assert.notEqual(s.status('perplexity').textContent, '');
  assert.equal(s.status('perplexity').classList.contains('error'), true);
});

test('a language change rewords the card and keeps what is typed and the keyboard (CR-B14-09, 8)', async (t) => {
  const s = await mount(t);
  s.type('perplexity', 'pplx-typed');
  s.input('perplexity').focus();
  s.setLocale('de', { force: true });
  s.card.redraw();
  assert.equal(s.input('perplexity').value, 'pplx-typed');
  assert.equal(document.activeElement === s.input('perplexity'), true);
  assert.equal(s.status('perplexity').textContent, 'Kein Schlüssel hinterlegt.');
  await s.card.load();
  assert.equal(s.input('perplexity').value, '', 'opened anew, the settings start afresh');
  s.setLocale('en', { force: true });
});

test('a state that cannot be read is not "no key"; without encrypted storage nothing can be saved', async (t) => {
  t.mock.method(console, 'warn', () => {});
  const unknown = await mount(t, { state: null });
  assert.match(unknown.status('tavily').textContent, /whether a key is stored is unknown/);
  assert.equal(unknown.button('clear:tavily') !== null, true, 'a stored one can still be removed');
  const open = await mount(t, { canStore: false });
  assert.equal(open.button('save:tavily').disabled, true);
  assert.match(open.status('tavily').textContent, /Encrypted storage is not available/);
});
