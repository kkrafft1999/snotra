// What the Claude Code provider (#428) changes outside itself: the dialog marks
// it experimental and says what using it means, and its rounds cost nothing on
// the API bill because the user's plan covers them.

const test = require('node:test');
const assert = require('node:assert/strict');

const { buildProviderFormView } = require('../src/shared/contracts/settings');
const { createCostEntry, PRICE_SOURCES } = require('../src/shared/contracts/cost');
const { createTranslator } = require('../src/shared/i18n');
const claudeCode = require('../src/main/providers/claude-code');
const openai = require('../src/main/providers/openai');

test('the dialog marks the provider experimental and shows its notice, in both languages', () => {
  for (const locale of ['en', 'de']) {
    const say = createTranslator(locale).message;
    const form = buildProviderFormView(claudeCode, say);
    assert.equal(form.experimental, true);
    assert.equal(form.showApiKey, false);
    assert.equal(form.showBaseUrl, false);
    assert.equal(form.allowManualModel, false);
    assert.match(form.notice, locale === 'en' ? /^Experimental\. .*own Claude plan/ : /^Experimentell\. .*eigenes Claude-Abo/);
  }
  const plain = buildProviderFormView(openai);
  assert.equal(plain.experimental, false);
  assert.equal(plain.notice, '');
});

test('a round on the plan is priced at zero, with its tokens kept', () => {
  const entry = createCostEntry({
    providerId: 'claude-code',
    model: 'sonnet',
    usage: { prompt: 100, completion: 20, total: 120, cached: 40 },
    priceSource: PRICE_SOURCES.PLAN,
  });
  assert.equal(entry.priceSource, PRICE_SOURCES.PLAN);
  assert.deepEqual(entry.usd, { input: 0, cacheRead: 0, cacheWrite: 0, output: 0 });
  assert.equal(entry.tokens.output, 20);
});
