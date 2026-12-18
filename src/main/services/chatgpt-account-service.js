'use strict';

/**
 * The ChatGPT account behind the "ChatGPT (your plan)" provider (#1449):
 * "Sign in with ChatGPT" as OpenAI documents it for open-source, locally run
 * apps (https://developers.openai.com/siwc/token-sharing-open-source).
 *
 * - Sign-in is an authorization code flow with PKCE (S256) through the system
 *   browser, answered on a short-lived loopback listener on 127.0.0.1 — never
 *   `localhost`, only the port may vary. Every attempt gets a fresh `state`
 *   and OIDC `nonce`.
 * - The first sign-in registers Snotra dynamically (`dynamic_agent_client`);
 *   the client id OpenAI issues (`oaiapp_…`) is kept, and so is the stable
 *   `ext_agent_host_id` of this installation, across sign-outs.
 * - The ID token is checked against OpenAI's JWKS (signature, issuer,
 *   audience, expiry, nonce). Plan usage counts as granted only when the
 *   token response names `chatgpt.tokens.use.direct`.
 * - Access token (one hour) and refresh token (rotated on every refresh) live
 *   only here, in the main process, encrypted with the secret store. Nothing
 *   else ever sees them; the renderer gets the account's status, nothing more.
 *   Refreshes run one at a time and always keep the newest refresh token.
 * - Sign-out revokes the refresh token and forgets the tokens and the
 *   account; client id and host id stay.
 *
 * Plain Node: fetch, http and crypto are handed in, so the tests run the whole
 * flow against a fake OpenAI.
 */

const nodeCrypto = require('node:crypto');
const nodeHttp = require('node:http');

const AUTH_BASE = 'https://auth.openai.com';
const API_RESOURCE = 'https://api.openai.com/v1';
const SCOPE = 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct';
const PLAN_SCOPE = 'chatgpt.tokens.use.direct';
const DYNAMIC_CLIENT = 'dynamic_agent_client';
const AGENT_NAME = 'Snotra';
// The port OpenAI's examples use; a few neighbours if it is taken.
const LOOPBACK_PORTS = [1455, 1456, 1457, 1458, 1459];
const CALLBACK_PATH = '/auth/callback';
// How long the listener waits for the browser.
const SIGN_IN_TIMEOUT_MS = 10 * 60 * 1000;
// Refresh this long before the access token runs out.
const REFRESH_MARGIN_MS = 2 * 60 * 1000;
const FILE_VERSION = 1;
// The refresh answers that mean the sign-in is gone for good.
const DEAD_GRANTS = new Set(['invalid_grant', 'refresh_token_expired', 'refresh_token_reused', 'refresh_token_invalidated']);

/**
 * Why the account cannot hand out a token, or why a sign-in ended.
 * - `signedOut`: nobody is signed in.
 * - `expired`: the sign-in ran out or was revoked; sign in again.
 * - `planUsageMissing`: signed in, but plan usage was not granted.
 * - `denied`: the user or the workspace refused the sign-in.
 * - `notEligible`: OpenAI does not let this account use its plan here.
 * - `offline`: OpenAI could not be reached.
 * - `noEncryption`: the system keychain is not available, so nothing can be stored.
 * - `timeout`: the browser never came back.
 * - `failed`: anything else; `detail` says what.
 */
const ACCOUNT_ERRORS = Object.freeze({
  SIGNED_OUT: 'signedOut',
  EXPIRED: 'expired',
  PLAN_USAGE_MISSING: 'planUsageMissing',
  DENIED: 'denied',
  NOT_ELIGIBLE: 'notEligible',
  OFFLINE: 'offline',
  NO_ENCRYPTION: 'noEncryption',
  TIMEOUT: 'timeout',
  FAILED: 'failed',
});

class ChatGptAccountError extends Error {
  /**
   * @param {string} code  one of ACCOUNT_ERRORS
   * @param {string} [detail]
   */
  constructor(code, detail = '') {
    super(detail || code);
    this.name = 'ChatGptAccountError';
    this.code = code;
    this.detail = detail;
  }
}

/**
 * What the renderer learns about the account.
 * @typedef {Object} ChatGptAccountStatus
 * @property {'signedOut'|'signingIn'|'signedIn'} state
 * @property {string} email          empty when signed out
 * @property {boolean} planUsage     plan usage was granted
 * @property {boolean} noticeSeen    the first-use notice was confirmed
 * @property {string} error          one of ACCOUNT_ERRORS, empty for none
 * @property {string} detail         a technical detail for `failed`
 */

/**
 * @typedef {Object} StoredSecrets
 * @property {string} accessToken
 * @property {string} refreshToken
 * @property {number} expiresAt
 *
 * @typedef {Object} StoredFile
 * @property {number} version
 * @property {string} hostId
 * @property {string} clientId
 * @property {string} email
 * @property {boolean} planUsage
 * @property {boolean} noticeSeen
 * @property {string} revocationEndpoint
 * @property {string} secrets   base64 of the encrypted StoredSecrets, empty when signed out
 */

const b64url = (/** @type {Buffer} */ buf) => buf.toString('base64url');

/**
 * @param {Object} deps
 * @param {Pick<typeof import('node:fs/promises'), 'readFile'|'writeFile'|'rename'>} deps.fs  the promise API
 * @param {string} deps.filePath  the account file in the user data folder
 * @param {import('../../application/ports/secret-store-port').SecretStorePort} deps.secretStore
 * @param {typeof fetch} [deps.fetchImpl]
 * @param {Pick<typeof import('node:http'), 'createServer'>} [deps.http]
 * @param {typeof import('node:crypto')} [deps.crypto]
 * @param {(url: string) => Promise<void>|void} [deps.openExternal]  opens the system browser
 * @param {() => number} [deps.now]
 * @param {string} [deps.authBase]
 * @param {string} [deps.resource]
 * @param {number[]} [deps.ports]
 * @param {number} [deps.signInTimeoutMs]
 * @param {(status: ChatGptAccountStatus) => void} [deps.onStatus]  every change of the status
 * @param {{ warn?: (message: string) => void }} [deps.log]
 */
function createChatGptAccountService({
  fs,
  filePath,
  secretStore,
  fetchImpl = globalThis.fetch,
  http = nodeHttp,
  crypto = nodeCrypto,
  openExternal = () => {},
  now = Date.now,
  authBase = AUTH_BASE,
  resource = API_RESOURCE,
  ports = LOOPBACK_PORTS,
  signInTimeoutMs = SIGN_IN_TIMEOUT_MS,
  onStatus = () => {},
  log = console,
}) {
  /** @type {StoredFile|null} */
  let file = null;
  /** @type {StoredSecrets|null} */
  let secrets = null;
  let loaded = false;
  /** @type {Promise<void>|null} */
  let loading = null;
  /** @type {{ cancel: () => void }|null} */
  let attempt = null;
  /** @type {Promise<StoredSecrets>|null} */
  let refreshing = null;
  let lastError = '';
  let lastDetail = '';

  // ── Storage ────────────────────────────────────────────────────────────

  /** @returns {StoredFile} */
  function emptyFile() {
    return {
      version: FILE_VERSION,
      hostId: `urn:uuid:${crypto.randomUUID()}`,
      clientId: '',
      email: '',
      planUsage: false,
      noticeSeen: false,
      revocationEndpoint: '',
      secrets: '',
    };
  }

  async function load() {
    if (loaded) return;
    if (!loading) {
      loading = (async () => {
        /** @type {StoredFile} */
        let read = emptyFile();
        try {
          const json = JSON.parse(await fs.readFile(filePath, 'utf8'));
          if (json && typeof json === 'object' && typeof json.hostId === 'string' && json.hostId) {
            read = {
              ...read,
              hostId: json.hostId,
              clientId: typeof json.clientId === 'string' ? json.clientId : '',
              email: typeof json.email === 'string' ? json.email : '',
              planUsage: json.planUsage === true,
              noticeSeen: json.noticeSeen === true,
              revocationEndpoint: typeof json.revocationEndpoint === 'string' ? json.revocationEndpoint : '',
              secrets: typeof json.secrets === 'string' ? json.secrets : '',
            };
          }
        } catch (err) {
          if (/** @type {NodeJS.ErrnoException} */ (err)?.code !== 'ENOENT') {
            log?.warn?.(`[chatgpt-account] The account file could not be read: ${errorText(err)}`);
          }
        }
        file = read;
        secrets = null;
        if (read.secrets) {
          try {
            const plain = await secretStore.decryptString(Buffer.from(read.secrets, 'base64'));
            const parsed = JSON.parse(plain);
            if (typeof parsed?.accessToken === 'string' && typeof parsed?.refreshToken === 'string') {
              secrets = {
                accessToken: parsed.accessToken,
                refreshToken: parsed.refreshToken,
                expiresAt: Number(parsed.expiresAt) || 0,
              };
            }
          } catch (err) {
            // Another keychain, or a locked one: the sign-in has to be redone.
            log?.warn?.(`[chatgpt-account] The stored sign-in could not be decrypted: ${errorText(err)}`);
            lastError = ACCOUNT_ERRORS.EXPIRED;
          }
        }
        loaded = true;
      })().finally(() => { loading = null; });
    }
    await loading;
  }

  async function save() {
    if (!file) return;
    const next = { ...file };
    if (secrets) {
      if (!secretStore.isEncryptionAvailable()) throw new ChatGptAccountError(ACCOUNT_ERRORS.NO_ENCRYPTION);
      next.secrets = (await secretStore.encryptString(JSON.stringify(secrets))).toString('base64');
    } else {
      next.secrets = '';
    }
    file.secrets = next.secrets;
    const tmp = `${filePath}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(next, null, 2), { encoding: 'utf8', mode: 0o600 });
    await fs.rename(tmp, filePath);
  }

  // ── Status ─────────────────────────────────────────────────────────────

  /** @returns {ChatGptAccountStatus} */
  function snapshot() {
    const signedIn = !!secrets;
    return {
      state: attempt ? 'signingIn' : (signedIn ? 'signedIn' : 'signedOut'),
      email: signedIn ? (file?.email || '') : (lastError === ACCOUNT_ERRORS.EXPIRED ? (file?.email || '') : ''),
      planUsage: signedIn && file?.planUsage === true,
      noticeSeen: file?.noticeSeen === true,
      error: lastError,
      detail: lastError === ACCOUNT_ERRORS.FAILED ? lastDetail : '',
    };
  }

  function announce() {
    try {
      onStatus(snapshot());
    } catch (err) {
      log?.warn?.(`[chatgpt-account] A status listener failed: ${errorText(err)}`);
    }
  }

  /** @returns {Promise<ChatGptAccountStatus>} */
  async function status() {
    await load();
    return snapshot();
  }

  /**
   * @param {string} code
   * @param {string} [detail]
   */
  function setError(code, detail = '') {
    lastError = code;
    lastDetail = detail;
  }

  // ── OAuth plumbing ─────────────────────────────────────────────────────

  /** @type {{ issuer: string, jwks_uri: string, revocation_endpoint?: string, token_endpoint?: string, authorization_endpoint?: string }|null} */
  let discovery = null;

  async function discover() {
    if (discovery) return discovery;
    const res = await request(`${authBase}/.well-known/openid-configuration`);
    if (!res.ok) throw new ChatGptAccountError(ACCOUNT_ERRORS.FAILED, `openid-configuration: HTTP ${res.status}`);
    /** @type {any} */
    const json = await res.json();
    if (typeof json?.issuer !== 'string' || typeof json?.jwks_uri !== 'string') {
      throw new ChatGptAccountError(ACCOUNT_ERRORS.FAILED, 'openid-configuration without issuer or jwks_uri');
    }
    discovery = json;
    return json;
  }

  function authorizeUrl() {
    return discovery?.authorization_endpoint || `${authBase}/api/accounts/authorize`;
  }

  function tokenUrl() {
    return discovery?.token_endpoint || `${authBase}/api/accounts/oauth/token`;
  }

  /**
   * @param {string} url
   * @param {RequestInit} [init]
   */
  async function request(url, init) {
    try {
      return await fetchImpl(url, init);
    } catch (err) {
      throw new ChatGptAccountError(ACCOUNT_ERRORS.OFFLINE, errorText(err));
    }
  }

  /** @param {Record<string, string>} params */
  async function postToken(params) {
    const res = await request(tokenUrl(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(params),
    });
    const text = await res.text();
    /** @type {any} */
    let json = null;
    try { json = JSON.parse(text); } catch { /* reported below */ }
    if (!res.ok) {
      const code = typeof json?.error === 'string' ? json.error
        : (typeof json?.error?.code === 'string' ? json.error.code : '');
      const err = new ChatGptAccountError(ACCOUNT_ERRORS.FAILED, `token endpoint: HTTP ${res.status}${code ? ` ${code}` : ''}`);
      /** @type {any} */ (err).oauthError = code;
      throw err;
    }
    if (!json || typeof json.access_token !== 'string') {
      throw new ChatGptAccountError(ACCOUNT_ERRORS.FAILED, 'token endpoint: no access token');
    }
    return json;
  }

  /**
   * @param {string} idToken
   * @param {{ clientId: string, nonce: string }} expected
   */
  async function verifyIdToken(idToken, { clientId, nonce }) {
    const parts = String(idToken || '').split('.');
    if (parts.length !== 3) throw new ChatGptAccountError(ACCOUNT_ERRORS.FAILED, 'ID token malformed');
    const disc = /** @type {any} */ (await discover());
    const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    const jwksRes = await request(disc.jwks_uri);
    if (!jwksRes.ok) throw new ChatGptAccountError(ACCOUNT_ERRORS.FAILED, `jwks: HTTP ${jwksRes.status}`);
    /** @type {any} */
    const jwks = await jwksRes.json();
    const jwk = Array.isArray(jwks?.keys) ? jwks.keys.find((/** @type {any} */ k) => k.kid === header.kid) : null;
    if (!jwk) throw new ChatGptAccountError(ACCOUNT_ERRORS.FAILED, 'ID token signed with an unknown key');
    const algorithm = { RS256: 'RSA-SHA256', ES256: 'SHA256' }[/** @type {string} */ (header.alg)];
    if (!algorithm) throw new ChatGptAccountError(ACCOUNT_ERRORS.FAILED, `ID token algorithm ${header.alg}`);
    const key = crypto.createPublicKey({ key: jwk, format: 'jwk' });
    const signatureOk = crypto.verify(
      algorithm,
      Buffer.from(`${parts[0]}.${parts[1]}`),
      header.alg === 'ES256' ? { key, dsaEncoding: 'ieee-p1363' } : key,
      Buffer.from(parts[2], 'base64url'),
    );
    const audiences = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
    const failed = [
      !signatureOk && 'signature',
      payload.iss !== disc.issuer && 'issuer',
      !audiences.includes(clientId) && 'audience',
      !(Number(payload.exp) * 1000 > now()) && 'expiry',
      payload.nonce !== nonce && 'nonce',
    ].filter(Boolean);
    if (failed.length) throw new ChatGptAccountError(ACCOUNT_ERRORS.FAILED, `ID token check failed: ${failed.join(', ')}`);
    return payload;
  }

  /**
   * Listens on the first free loopback port for the browser's callback.
   * @param {string} expectedState
   */
  async function listen(expectedState) {
    /** @type {(value: Record<string, string>) => void} */
    let resolveCallback = () => {};
    /** @type {(err: Error) => void} */
    let rejectCallback = () => {};
    const callback = new Promise((resolve, reject) => { resolveCallback = resolve; rejectCallback = reject; });
    const server = http.createServer((req, res) => {
      const url = new URL(req.url || '/', 'http://127.0.0.1');
      if (url.pathname !== CALLBACK_PATH) {
        res.writeHead(404).end();
        return;
      }
      const query = Object.fromEntries(url.searchParams);
      // A callback for another attempt is not ours; the listener keeps waiting.
      if (query.state !== expectedState) {
        res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Unknown sign-in attempt.');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(callbackPage(!query.error));
      resolveCallback(query);
    });
    /** @type {number} */
    let port = 0;
    for (const candidate of ports) {
      try {
        await new Promise((resolve, reject) => {
          server.once('error', reject);
          server.listen(candidate, '127.0.0.1', () => {
            server.removeListener('error', reject);
            resolve(undefined);
          });
        });
        const address = server.address();
        port = typeof address === 'object' && address ? address.port : candidate;
        break;
      } catch {
        // Taken: try the next one.
      }
    }
    if (!port) throw new ChatGptAccountError(ACCOUNT_ERRORS.FAILED, 'no free loopback port for the sign-in');
    const close = () => new Promise((resolve) => server.close(() => resolve(undefined)));
    return { port, callback, close, abort: (/** @type {Error} */ err) => rejectCallback(err) };
  }

  // ── Sign-in ────────────────────────────────────────────────────────────

  /**
   * Runs the whole sign-in. Resolves with the new status, whether it
   * succeeded or not; the status says which.
   *
   * @returns {Promise<ChatGptAccountStatus>}
   */
  async function signIn() {
    await load();
    attempt?.cancel();
    if (!secretStore.isEncryptionAvailable()) {
      setError(ACCOUNT_ERRORS.NO_ENCRYPTION);
      announce();
      return snapshot();
    }
    const state = b64url(crypto.randomBytes(32));
    const nonce = b64url(crypto.randomBytes(32));
    const verifier = b64url(crypto.randomBytes(32));
    const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());

    /** @type {Awaited<ReturnType<typeof listen>>|null} */
    let listener = null;
    /** @type {ReturnType<typeof setTimeout>|null} */
    let timer = null;
    const mine = {
      cancel: () => listener?.abort(new ChatGptAccountError('cancelled')),
    };
    attempt = mine;
    setError('');
    announce();
    try {
      await discover();
      listener = await listen(state);
      const redirectUri = `http://127.0.0.1:${listener.port}${CALLBACK_PATH}`;
      const firstTime = !file?.clientId;
      const params = new URLSearchParams({
        client_id: firstTime ? DYNAMIC_CLIENT : /** @type {StoredFile} */ (file).clientId,
        ...(firstTime ? { agent_name_hint: AGENT_NAME } : {}),
        ext_agent_host_id: /** @type {StoredFile} */ (file).hostId,
        response_type: 'code',
        redirect_uri: redirectUri,
        scope: SCOPE,
        resource,
        state,
        nonce,
        code_challenge_method: 'S256',
        code_challenge: challenge,
      });
      timer = setTimeout(() => listener?.abort(new ChatGptAccountError(ACCOUNT_ERRORS.TIMEOUT)), signInTimeoutMs);
      await openExternal(`${authorizeUrl()}?${params}`);
      const query = await listener.callback;

      if (query.error) {
        throw new ChatGptAccountError(query.error === 'access_denied' ? ACCOUNT_ERRORS.DENIED : ACCOUNT_ERRORS.FAILED,
          query.error_description || query.error);
      }
      if (!query.code) throw new ChatGptAccountError(ACCOUNT_ERRORS.FAILED, 'callback without a code');
      const clientId = query.client_id || file?.clientId || '';
      if (!clientId) throw new ChatGptAccountError(ACCOUNT_ERRORS.FAILED, 'no client id was issued');

      const tokens = await postToken({
        grant_type: 'authorization_code',
        client_id: clientId,
        code: query.code,
        code_verifier: verifier,
        redirect_uri: redirectUri,
        resource,
      });
      const claims = await verifyIdToken(tokens.id_token, { clientId, nonce });
      const granted = String(tokens.scope ?? query.scope ?? '').split(/[\s+]+/).includes(PLAN_SCOPE);
      if (attempt !== mine) throw new ChatGptAccountError('cancelled');

      file = {
        .../** @type {StoredFile} */ (file),
        clientId,
        email: typeof claims.email === 'string' ? claims.email : '',
        planUsage: granted,
        revocationEndpoint: discovery?.revocation_endpoint || '',
      };
      secrets = {
        accessToken: tokens.access_token,
        refreshToken: String(tokens.refresh_token || ''),
        expiresAt: now() + (Number(tokens.expires_in) || 3600) * 1000,
      };
      await save();
      setError(granted ? '' : ACCOUNT_ERRORS.PLAN_USAGE_MISSING);
    } catch (err) {
      const code = err instanceof ChatGptAccountError ? err.code : ACCOUNT_ERRORS.FAILED;
      if (code !== 'cancelled') {
        setError(code, err instanceof ChatGptAccountError ? err.detail : errorText(err));
        log?.warn?.(`[chatgpt-account] Sign-in ended: ${code}${lastDetail ? ` (${lastDetail})` : ''}`);
      } else if (attempt === mine) {
        setError('');
      }
    } finally {
      if (timer) clearTimeout(timer);
      await listener?.close();
      if (attempt === mine) attempt = null;
      announce();
    }
    return snapshot();
  }

  /** Stops a sign-in that waits for the browser. */
  function cancelSignIn() {
    attempt?.cancel();
  }

  // ── Tokens for the provider ────────────────────────────────────────────

  /** @returns {Promise<StoredSecrets>} */
  async function refresh() {
    if (!refreshing) {
      refreshing = (async () => {
        const current = /** @type {StoredSecrets} */ (secrets);
        try {
          const tokens = await postToken({
            grant_type: 'refresh_token',
            client_id: /** @type {StoredFile} */ (file).clientId,
            refresh_token: current.refreshToken,
            resource,
          });
          // The refresh token is rotated: the newest one is the only one kept.
          secrets = {
            accessToken: tokens.access_token,
            refreshToken: typeof tokens.refresh_token === 'string' && tokens.refresh_token ? tokens.refresh_token : current.refreshToken,
            expiresAt: now() + (Number(tokens.expires_in) || 3600) * 1000,
          };
          await save();
          return secrets;
        } catch (err) {
          const oauthError = /** @type {any} */ (err)?.oauthError || '';
          if (DEAD_GRANTS.has(oauthError) || /HTTP 401/.test(errorText(err))) {
            await forgetTokens(ACCOUNT_ERRORS.EXPIRED);
            throw new ChatGptAccountError(ACCOUNT_ERRORS.EXPIRED);
          }
          throw err;
        }
      })().finally(() => { refreshing = null; });
    }
    return refreshing;
  }

  /**
   * The access token for a request, refreshed when it is about to run out.
   * Throws a ChatGptAccountError when there is none to give.
   *
   * @returns {Promise<string>}
   */
  async function getAccessToken() {
    await load();
    if (!secrets) {
      throw new ChatGptAccountError(lastError === ACCOUNT_ERRORS.EXPIRED ? ACCOUNT_ERRORS.EXPIRED : ACCOUNT_ERRORS.SIGNED_OUT);
    }
    if (!file?.planUsage) throw new ChatGptAccountError(ACCOUNT_ERRORS.PLAN_USAGE_MISSING);
    if (secrets.expiresAt - now() > REFRESH_MARGIN_MS) return secrets.accessToken;
    return (await refresh()).accessToken;
  }

  /**
   * OpenAI turned a request down because the sign-in no longer holds
   * (`401 subscription_sharing_invalid_user`): forget it, so the next attempt
   * asks the user to sign in again instead of failing the same way.
   */
  async function invalidate() {
    await load();
    if (!secrets) return;
    await forgetTokens(ACCOUNT_ERRORS.EXPIRED);
  }

  /** @param {string} reason */
  async function forgetTokens(reason) {
    secrets = null;
    setError(reason);
    try {
      await save();
    } catch (err) {
      log?.warn?.(`[chatgpt-account] Clearing the stored sign-in failed: ${errorText(err)}`);
    }
    announce();
  }

  // ── Sign-out and the rest ──────────────────────────────────────────────

  /** @returns {Promise<ChatGptAccountStatus>} */
  async function signOut() {
    await load();
    attempt?.cancel();
    const refreshToken = secrets?.refreshToken || '';
    const endpoint = file?.revocationEndpoint || '';
    secrets = null;
    if (file) {
      file.email = '';
      file.planUsage = false;
    }
    setError('');
    try {
      await save();
    } catch (err) {
      log?.warn?.(`[chatgpt-account] Saving the sign-out failed: ${errorText(err)}`);
    }
    announce();
    if (refreshToken && endpoint) {
      try {
        await fetchImpl(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            token: refreshToken,
            token_type_hint: 'refresh_token',
            client_id: /** @type {StoredFile} */ (file).clientId,
          }),
        });
      } catch (err) {
        // Local tokens are gone either way; OpenAI lets the token run out.
        log?.warn?.(`[chatgpt-account] Revoking the refresh token failed: ${errorText(err)}`);
      }
    }
    return snapshot();
  }

  /** The user confirmed the first-use notice (#1449, OpenAI's guidelines). */
  async function confirmNotice() {
    await load();
    if (file && !file.noticeSeen) {
      file.noticeSeen = true;
      await save();
      announce();
    }
    return snapshot();
  }

  /**
   * The tokens as they stand, for the own-secrets check: a tool result that
   * carries one is withheld like an API key (security concept §5).
   *
   * @returns {Promise<string[]>}
   */
  async function readSecretValues() {
    await load();
    return secrets ? [secrets.accessToken, secrets.refreshToken].filter(Boolean) : [];
  }

  /** Remembers that OpenAI does not let this account use its plan here. */
  function markNotEligible() {
    setError(ACCOUNT_ERRORS.NOT_ELIGIBLE);
    announce();
  }

  function dispose() {
    attempt?.cancel();
  }

  return {
    status,
    signIn,
    cancelSignIn,
    signOut,
    confirmNotice,
    getAccessToken,
    invalidate,
    markNotEligible,
    readSecretValues,
    dispose,
  };
}

/** @param {boolean} ok */
function callbackPage(ok) {
  const en = ok ? 'Signed in. You can close this tab and go back to Snotra.' : 'The sign-in did not go through. Go back to Snotra for details.';
  const de = ok ? 'Angemeldet. Du kannst diesen Tab schließen und zu Snotra zurückkehren.' : 'Die Anmeldung hat nicht geklappt. Die Details siehst du in Snotra.';
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Snotra</title></head>`
    + `<body style="font-family:system-ui,sans-serif;margin:48px;line-height:1.5">`
    + `<p lang="en">${en}</p><p lang="de">${de}</p></body></html>`;
}

/** @param {unknown} err */
function errorText(err) {
  return err instanceof Error ? err.message : String(err);
}

module.exports = {
  ACCOUNT_ERRORS,
  ChatGptAccountError,
  createChatGptAccountService,
  SCOPE,
};
