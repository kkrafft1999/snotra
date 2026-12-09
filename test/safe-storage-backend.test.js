'use strict';

// AR-37 (#1012): Linux's basic_text backend of safeStorage is not encryption,
// and must not count as available. #1406: the secret store goes through
// safeStorage's asynchronous API only.

const test = require('node:test');
const assert = require('node:assert/strict');
const { requireRealEncryption, createSafeStorageSecretStore } = require('../src/main/electron/safe-storage-backend');

const SYNC_API = ['isEncryptionAvailable', 'encryptString', 'decryptString'];

function fakeSafeStorage(backend, { available = true, shouldReEncrypt = false } = {}) {
  const fake = {
    calls: [],
    async isAsyncEncryptionAvailable() { return typeof available === 'function' ? available() : available; },
    getSelectedStorageBackend() {
      if (backend instanceof Error) throw backend;
      return backend;
    },
    async encryptStringAsync(text) { fake.calls.push(['encrypt', text]); return Buffer.from(`enc:${text}`); },
    async decryptStringAsync(buffer) {
      fake.calls.push(['decrypt']);
      return { result: buffer.toString().replace(/^enc:/, ''), shouldReEncrypt };
    },
  };
  // The deprecated synchronous API (#1406): reaching it fails the test.
  for (const name of SYNC_API) {
    fake[name] = () => { throw new Error(`the synchronous safeStorage.${name} was called`); };
  }
  return fake;
}

test('basic_text on Linux counts as unavailable, and encrypting refuses', async () => {
  const raw = fakeSafeStorage('basic_text');
  const guarded = requireRealEncryption(raw, { platform: 'linux' });
  assert.equal(await guarded.isAsyncEncryptionAvailable(), false);
  await assert.rejects(guarded.encryptStringAsync('sk-secret'), /basic_text/);
  assert.deepEqual(raw.calls, [], 'nothing reached the plain-text backend');
});

test('a real secret store on Linux passes through', async () => {
  for (const backend of ['gnome_libsecret', 'kwallet', 'kwallet5', 'kwallet6']) {
    const raw = fakeSafeStorage(backend);
    const guarded = requireRealEncryption(raw, { platform: 'linux' });
    assert.equal(await guarded.isAsyncEncryptionAvailable(), true, backend);
    const encrypted = await guarded.encryptStringAsync('sk-secret');
    assert.equal((await guarded.decryptStringAsync(encrypted)).result, 'sk-secret', backend);
    assert.equal(guarded.getSelectedStorageBackend(), backend);
  }
});

test('Electron saying "unavailable" still wins over a real backend', async () => {
  const guarded = requireRealEncryption(fakeSafeStorage('gnome_libsecret', { available: false }), { platform: 'linux' });
  assert.equal(await guarded.isAsyncEncryptionAvailable(), false);
});

test('a backend that cannot be named counts as unavailable', async () => {
  const guarded = requireRealEncryption(fakeSafeStorage(new Error('not ready')), { platform: 'linux' });
  assert.equal(await guarded.isAsyncEncryptionAvailable(), false);
});

test('macOS and Windows get safeStorage unchanged', () => {
  for (const platform of ['darwin', 'win32']) {
    const raw = fakeSafeStorage('basic_text');
    assert.equal(requireRealEncryption(raw, { platform }), raw, platform);
  }
});

test('the secret store learns availability once it is ready, and encrypts through the async API (#1406)', async () => {
  const raw = fakeSafeStorage('gnome_libsecret');
  const store = createSafeStorageSecretStore(requireRealEncryption(raw, { platform: 'linux' }));
  assert.deepEqual(
    Object.keys(store).sort(),
    ['decryptString', 'decryptWithStatus', 'encryptString', 'isEncryptionAvailable', 'whenReady']
  );
  assert.equal(store.isEncryptionAvailable(), false, 'nothing is assumed before the first answer');
  assert.equal(await store.whenReady(), true);
  assert.equal(store.isEncryptionAvailable(), true);
  const encrypted = await store.encryptString('secret');
  assert.equal(await store.decryptString(encrypted), 'secret');
  assert.deepEqual(await store.decryptWithStatus(encrypted), { plainText: 'secret', shouldReEncrypt: false });
});

test('the secret store passes on that a ciphertext should be encrypted again (#1406)', async () => {
  const store = createSafeStorageSecretStore(fakeSafeStorage('gnome_libsecret', { shouldReEncrypt: true }));
  await store.whenReady();
  const { plainText, shouldReEncrypt } = await store.decryptWithStatus(Buffer.from('enc:secret'));
  assert.equal(plainText, 'secret');
  assert.equal(shouldReEncrypt, true);
});

test('the secret store refuses basic_text on Linux (#1012)', async () => {
  const store = createSafeStorageSecretStore(requireRealEncryption(fakeSafeStorage('basic_text'), { platform: 'linux' }));
  assert.equal(await store.whenReady(), false);
  assert.equal(store.isEncryptionAvailable(), false);
  await assert.rejects(store.encryptString('secret'), /basic_text/);
});

test('a keyring that comes up later is used from the next question on (#983)', async () => {
  let up = false;
  const store = createSafeStorageSecretStore(fakeSafeStorage('gnome_libsecret', { available: () => up }));
  assert.equal(await store.whenReady(), false);
  up = true;
  assert.equal(store.isEncryptionAvailable(), false, 'answered from what is held, asked again behind it');
  await store.whenReady();
  assert.equal(store.isEncryptionAvailable(), true);
});

test('a failing question counts as unavailable', async () => {
  const warnings = [];
  const store = createSafeStorageSecretStore({
    isAsyncEncryptionAvailable: async () => { throw new Error('no keyring'); },
  }, { log: { warn: (message) => warnings.push(message) } });
  assert.equal(await store.whenReady(), false);
  assert.equal(store.isEncryptionAvailable(), false);
  assert.match(warnings[0], /no keyring/);
});
