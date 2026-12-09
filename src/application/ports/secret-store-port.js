/**
 * SecretStore port (#983, AR-08): the one root of every secret Snotra keeps
 * at rest — provider keys, gateway headers, MCP secrets and the web search
 * key, every chat of the history, the key that signs the tool policy, the
 * mobile remote's private keys. The store files carry its ciphertext only.
 *
 * On the desktop it is the operating system's keychain through Electron's
 * asynchronous `safeStorage` API (#1406), refused on Linux where that would
 * fall back to plain text (`src/main/electron/safe-storage-backend.js`). A
 * host without a keyring hands in one whose `isEncryptionAvailable()` is
 * false: every store then keeps what it can without a secret and says so, as
 * it does today when the keychain is locked.
 *
 * Encrypting and decrypting are asynchronous. Whether encryption is available
 * is answered at once, from what the store last learned: the places that ask
 * it — the platform register, the guards in front of a save — cannot wait.
 */

/**
 * @typedef {Object} SecretStorePort
 * @property {() => boolean} isEncryptionAvailable  whether `encryptString` works right now, as last learned
 * @property {(plainText: string) => Promise<Buffer>} encryptString  rejects when it does not
 * @property {(cipherText: Buffer) => Promise<string>} decryptString  rejects on ciphertext of another key
 * @property {(cipherText: Buffer) => Promise<{ plainText: string, shouldReEncrypt: boolean }>} [decryptWithStatus]
 *   As `decryptString`, and whether the ciphertext should be encrypted again
 *   (a rotated key, or one of another security level). Optional: a store
 *   without it never re-encrypts.
 */

module.exports = {};
