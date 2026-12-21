// Web search provider choice and one key per provider (#1470).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');

const { createStorageService } = require('../src/main/services/storage-service');
const { removeTempDir } = require('./helpers/temp-dir');

const secretStore = {
  isEncryptionAvailable: () => true,
  encryptString: (plain) => Buffer.from(`enc:${plain}`, 'utf8'),
  decryptString: (buf) => {
    const text = buf.toString('utf8');
    if (!text.startsWith('enc:')) throw new Error('not this key');
    return text.slice(4);
  },
};

async function setup(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'snotra-1470-'));
  t.after(() => removeTempDir(dir));
  const storage = createStorageService({ userDataPath: dir, secretStore, fs, path });
  const file = path.join(dir, 'web-search-config.json');
  const readFile = async () => JSON.parse(await fs.readFile(file, 'utf8'));
  return { storage, file, readFile };
}

test('without a file Tavily is chosen and no key is stored', async (t) => {
  const { storage } = await setup(t);
  assert.deepEqual(await storage.getWebSearchState(), { provider: 'tavily', keys: { tavily: false, perplexity: false } });
  assert.equal(await storage.hasWebSearchApiKey(), false);
  assert.equal(await storage.getWebSearchApiKey(), null);
  assert.deepEqual(await storage.getWebSearchApiKeys(), []);
});

test('the single key of an older version is read as the Tavily key, and rewritten in the new shape on the next save', async (t) => {
  const { storage, file, readFile } = await setup(t);
  const legacy = { apiKeyEnc: Buffer.from('enc:tvly-old').toString('base64') };
  await fs.writeFile(file, JSON.stringify(legacy), 'utf8');

  assert.deepEqual(await storage.getWebSearchState(), { provider: 'tavily', keys: { tavily: true, perplexity: false } });
  assert.equal(await storage.getWebSearchApiKey(), 'tvly-old');
  assert.equal(await storage.getWebSearchApiKey('tavily'), 'tvly-old');

  assert.equal((await storage.setWebSearchApiKey('pplx-new', 'perplexity')).ok, true);
  const written = await readFile();
  assert.equal('apiKeyEnc' in written, false);
  assert.equal(written.keys.tavily, legacy.apiKeyEnc, 'the old key moves over untouched');
  assert.equal(await storage.getWebSearchApiKey('tavily'), 'tvly-old');
  assert.equal(await storage.getWebSearchApiKey('perplexity'), 'pplx-new');
});

test('each provider keeps its own key; switching chooses which one web_search uses', async (t) => {
  const { storage, readFile } = await setup(t);
  await storage.setWebSearchApiKey('tvly-a', 'tavily');
  await storage.setWebSearchApiKey('pplx-b', 'perplexity');
  assert.equal(await storage.getWebSearchApiKey(), 'tvly-a');

  assert.deepEqual(await storage.setWebSearchProvider('perplexity'), { ok: true, provider: 'perplexity' });
  assert.equal(await storage.getWebSearchProvider(), 'perplexity');
  assert.equal(await storage.getWebSearchApiKey(), 'pplx-b');
  assert.equal((await readFile()).provider, 'perplexity');
  assert.deepEqual((await storage.getWebSearchApiKeys()).sort(), ['pplx-b', 'tvly-a']);

  // Without a provider a key goes to the chosen one.
  await storage.setWebSearchApiKey('pplx-c');
  assert.equal(await storage.getWebSearchApiKey('perplexity'), 'pplx-c');
  assert.equal(await storage.getWebSearchApiKey('tavily'), 'tvly-a');

  // Removing one key leaves the other.
  assert.deepEqual(await storage.setWebSearchApiKey('', 'perplexity'), { ok: true, hasApiKey: false });
  assert.deepEqual(await storage.getWebSearchState(), { provider: 'perplexity', keys: { tavily: true, perplexity: false } });

  // Back to the default: the file does not name it.
  await storage.setWebSearchProvider('tavily');
  assert.equal('provider' in (await readFile()), false);
});

test('an unknown provider is refused and changes nothing', async (t) => {
  const { storage } = await setup(t);
  assert.deepEqual(await storage.setWebSearchProvider('bing'), { ok: false, provider: 'tavily' });
  await storage.setWebSearchApiKey('x-key', 'bing');
  // An unknown provider name falls back to the chosen one.
  assert.equal(await storage.getWebSearchApiKey('tavily'), 'x-key');
});

test('a provider name in the file that this version does not know reads as Tavily', async (t) => {
  const { storage, file } = await setup(t);
  await fs.writeFile(file, JSON.stringify({ provider: 'staan', keys: {} }), 'utf8');
  assert.equal(await storage.getWebSearchProvider(), 'tavily');
});

test('the ChatGPT plan can be chosen but has no key of its own (#1597)', async (t) => {
  const { storage, readFile } = await setup(t);
  await storage.setWebSearchApiKey('tvly-a', 'tavily');
  assert.deepEqual(await storage.setWebSearchProvider('chatgptPlan'), { ok: true, provider: 'chatgptPlan' });
  assert.equal((await readFile()).provider, 'chatgptPlan');
  // The keys stay, and the plan is not listed among them.
  assert.deepEqual(await storage.getWebSearchState(), { provider: 'chatgptPlan', keys: { tavily: true, perplexity: false } });
  assert.equal(await storage.getWebSearchApiKey(), null);

  // A key for the plan, named or chosen, is refused and stores nothing.
  assert.deepEqual(await storage.setWebSearchApiKey('sk-plan', 'chatgptPlan'), { ok: false, hasApiKey: false });
  assert.deepEqual(await storage.setWebSearchApiKey('sk-plan'), { ok: false, hasApiKey: false });
  assert.deepEqual(Object.keys((await readFile()).keys), ['tavily']);
  assert.deepEqual(await storage.getWebSearchApiKeys(), ['tvly-a']);
});
