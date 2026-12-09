'use strict';

/**
 * Electron's `safeStorage`, as the secret-store port (#983), through its
 * asynchronous API (#1406).
 *
 * Electron 45 deprecated the synchronous `isEncryptionAvailable`,
 * `encryptString` and `decryptString`; Electron 46 removes them together with
 * Chromium's synchronous OSCrypt backend. The asynchronous methods use the
 * same per-platform key stores, so ciphertext written by the synchronous ones
 * decrypts with `decryptStringAsync`.
 *
 * Only real encryption counts as encryption (AR-37, #1012). On Linux
 * `safeStorage` takes its key from the desktop's secret store (libsecret,
 * kwallet). Without one it falls back to the `basic_text` backend, whose key
 * is a password built into Chromium: anyone who can read the profile can read
 * what it "encrypted". Electron reports that backend as unavailable unless the
 * app calls `setUsePlainTextEncryption(true)`, which Snotra never does.
 * `requireRealEncryption` holds the same line without resting on that
 * default: while `basic_text` is selected, encryption counts as unavailable
 * and `encryptStringAsync()` refuses, so every store takes the path it takes
 * on a system without encryption — no keys stored, and the settings say why.
 * Off Linux there is no such backend, and `safeStorage` is passed on as it is.
 */

const PLAIN_TEXT_BACKENDS = new Set(['basic_text']);

/**
 * The part of Electron's `safeStorage` the secret store uses.
 *
 * @typedef {Object} SafeStorageLike
 * @property {() => Promise<boolean>} isAsyncEncryptionAvailable
 * @property {(plainText: string) => Promise<Buffer>} encryptStringAsync
 * @property {(cipherText: Buffer) => Promise<{ result: string, shouldReEncrypt: boolean }>} decryptStringAsync
 * @property {() => string} getSelectedStorageBackend
 */

/**
 * @template {Partial<SafeStorageLike>} T
 * @param {T} safeStorage  a missing one (a test) comes back as it is
 * @param {{ platform?: string }} [options]
 * @returns {T}
 */
function requireRealEncryption(safeStorage, { platform = process.platform } = {}) {
  if (platform !== 'linux' || !safeStorage) return safeStorage;

  const usesPlainText = () => {
    try {
      return PLAIN_TEXT_BACKENDS.has(/** @type {SafeStorageLike} */ (safeStorage).getSelectedStorageBackend());
    } catch {
      // A backend that cannot be named is no secret store either.
      return true;
    }
  };

  const guarded = {
    isAsyncEncryptionAvailable: async () => !usesPlainText()
      && (await /** @type {SafeStorageLike} */ (safeStorage).isAsyncEncryptionAvailable()) === true,
    /** @param {string} plainText */
    encryptStringAsync: async (plainText) => {
      if (usesPlainText()) throw new Error('Encryption is not available: the basic_text backend stores in plain text.');
      return /** @type {SafeStorageLike} */ (safeStorage).encryptStringAsync(plainText);
    },
  };

  return new Proxy(safeStorage, {
    get(target, prop) {
      if (Object.hasOwn(guarded, prop)) return Reflect.get(guarded, prop);
      const value = Reflect.get(target, prop);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

/**
 * The secret-store port on the desktop (#983, #1406).
 *
 * Encrypting and decrypting are asynchronous, as Electron's API is. Whether
 * encryption is available is asked in places that cannot wait — the platform
 * register, the guards in front of a save — so the port holds the answer:
 * `whenReady()` asks once after `app` is ready, and composition waits for it
 * before it builds the stores. Each later `isEncryptionAvailable()` answers
 * with what is held and asks again in the background, so a keyring that comes
 * up later is used from then on, one question later.
 *
 * `decryptString` answers with the plain text. When Electron says the
 * ciphertext should be encrypted again — the key was rotated, or a key of
 * another security level is available — `decryptWithStatus` says so, for a
 * store that can write the secret back.
 *
 * @param {Partial<SafeStorageLike>} safeStorage  already through `requireRealEncryption`
 * @param {{ log?: { warn?: (message: string) => void } | null }} [options]
 * @returns {import('../../application/ports/secret-store-port').SecretStorePort & { whenReady: () => Promise<boolean> }}
 */
function createSafeStorageSecretStore(safeStorage, { log = console } = {}) {
  let available = false;
  /** @type {Promise<boolean>|null} */
  let asking = null;

  function ask() {
    if (asking) return asking;
    asking = (async () => {
      try {
        available = typeof safeStorage?.isAsyncEncryptionAvailable === 'function'
          && (await safeStorage.isAsyncEncryptionAvailable()) === true;
      } catch (error) {
        available = false;
        log?.warn?.(`[safe-storage] Asking whether encryption is available failed: ${error instanceof Error ? error.message : String(error)}`);
      }
      return available;
    })().finally(() => {
      asking = null;
    });
    return asking;
  }

  /** @param {Buffer} cipherText */
  async function decryptWithStatus(cipherText) {
    if (typeof safeStorage?.decryptStringAsync !== 'function') throw new Error('Encryption is not available.');
    const { result, shouldReEncrypt } = await safeStorage.decryptStringAsync(cipherText);
    return { plainText: result, shouldReEncrypt: shouldReEncrypt === true };
  }

  return {
    whenReady: ask,
    isEncryptionAvailable() {
      void ask();
      return available;
    },
    async encryptString(plainText) {
      if (typeof safeStorage?.encryptStringAsync !== 'function') throw new Error('Encryption is not available.');
      return safeStorage.encryptStringAsync(plainText);
    },
    async decryptString(cipherText) {
      return (await decryptWithStatus(cipherText)).plainText;
    },
    decryptWithStatus,
  };
}

module.exports = { requireRealEncryption, createSafeStorageSecretStore };
