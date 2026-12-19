'use strict';

/**
 * Builds the ChatGPT account (#1449) for a desktop host and what the
 * providers get of it. The decisions of the wiring live here, not in the
 * composition root (#1005):
 *
 * - The account file sits in the user data folder, where the file tools and
 *   the sandbox already keep out.
 * - The sign-in opens the system browser, and only for an `https` address.
 * - The test hooks: `SNOTRA_CHATGPT_AUTH_BASE` points the sign-in at a fake
 *   OpenAI, whose authorize page is then followed without a browser;
 *   `SNOTRA_CHATGPT_API_BASE` points the requests at it.
 */

const { createChatGptAccountService } = require('./chatgpt-account-service');

/**
 * @param {Object} deps
 * @param {Pick<typeof import('node:fs/promises'), 'readFile'|'writeFile'|'rename'>} deps.fs
 * @param {Pick<typeof import('node:path'), 'join'>} deps.path
 * @param {string} deps.userDataPath
 * @param {import('../../application/ports/secret-store-port').SecretStorePort} deps.secretStore
 * @param {typeof fetch} [deps.fetchImpl]
 * @param {typeof import('node:crypto')} [deps.crypto]
 * @param {Record<string, string|undefined>} [deps.env]
 * @param {((url: string) => Promise<void>|void) | null} [deps.openBrowser]  opens the system browser
 * @param {(status: import('./chatgpt-account-service').ChatGptAccountStatus) => void} [deps.push]
 */
function createChatGptAccountSetup({ fs, path, userDataPath, secretStore, fetchImpl, crypto, env = process.env, openBrowser = null, push = () => {} }) {
  const fakeAuth = env.SNOTRA_CHATGPT_AUTH_BASE || '';
  const request = fetchImpl || globalThis.fetch;
  // Who else follows the status besides the window: web search on the plan (#1597).
  /** @type {Set<(status: import('./chatgpt-account-service').ChatGptAccountStatus) => void>} */
  const listeners = new Set();

  /** @param {string} url */
  async function openExternal(url) {
    if (fakeAuth && url.startsWith(fakeAuth)) {
      await request(url);
      return;
    }
    if (typeof openBrowser !== 'function' || !/^https:\/\//.test(url)) {
      throw new Error('The browser could not be opened.');
    }
    await openBrowser(url);
  }

  const account = createChatGptAccountService({
    fs,
    filePath: path.join(userDataPath, 'chatgpt-account.json'),
    secretStore,
    fetchImpl: request,
    ...(crypto ? { crypto } : {}),
    openExternal,
    ...(fakeAuth ? { authBase: fakeAuth } : {}),
    onStatus: (status) => {
      push(status);
      for (const listener of listeners) listener(status);
    },
  });

  return {
    account,
    /**
     * Follows every change of the account's status.
     * @param {(status: import('./chatgpt-account-service').ChatGptAccountStatus) => void} listener
     * @returns {() => void} stops following
     */
    onStatus(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    /** @type {import('../ports/provider-runtime-port').ProviderHost} */
    providerHost: {
      chatgptAccount: account,
      ...(env.SNOTRA_CHATGPT_API_BASE ? { chatgptApiBase: env.SNOTRA_CHATGPT_API_BASE } : {}),
    },
  };
}

module.exports = { createChatGptAccountSetup };
