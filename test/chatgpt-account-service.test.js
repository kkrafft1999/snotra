'use strict';

// The ChatGPT account (#1449): the whole "Sign in with ChatGPT" flow against
// a fake OpenAI — PKCE, ID token check, encrypted storage, refresh with
// rotation, sign-out with revocation, and the ways a sign-in can end.

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createChatGptAccountService, ACCOUNT_ERRORS } = require('../src/main/services/chatgpt-account-service');
const { removeTempDir } = require('./helpers/temp-dir');

const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const JWK = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' };

function signJwt(payload, { kid = 'k1', key = privateKey } = {}) {
  const head = Buffer.from(JSON.stringify({ alg: 'RS256', kid, typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.sign('RSA-SHA256', Buffer.from(`${head}.${body}`), key).toString('base64url');
  return `${head}.${body}.${sig}`;
}

/** A fake auth.openai.com. `behaviour` steers the next answers. */
async function startFakeAuth(t) {
  const state = {
    behaviour: { deny: false, scope: 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct', badNonce: false, refreshError: '' },
    authorizeQueries: [],
    tokenRequests: [],
    revoked: [],
    issued: 0,
  };
  let base = '';
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, base);
    let body = '';
    for await (const chunk of req) body += chunk;
    const form = Object.fromEntries(new URLSearchParams(body));
    const json = (status, value) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(value));
    if (url.pathname === '/.well-known/openid-configuration') {
      return json(200, {
        issuer: base,
        jwks_uri: `${base}/jwks`,
        authorization_endpoint: `${base}/authorize`,
        token_endpoint: `${base}/token`,
        revocation_endpoint: `${base}/revoke`,
      });
    }
    if (url.pathname === '/jwks') return json(200, { keys: [JWK] });
    if (url.pathname === '/authorize') {
      const q = Object.fromEntries(url.searchParams);
      state.authorizeQueries.push(q);
      const back = new URL(q.redirect_uri);
      back.searchParams.set('state', q.state);
      if (state.behaviour.deny) {
        back.searchParams.set('error', 'access_denied');
      } else {
        state.pendingNonce = q.nonce;
        state.pendingChallenge = q.code_challenge;
        back.searchParams.set('code', 'the-code');
        back.searchParams.set('scope', state.behaviour.scope);
        back.searchParams.set('client_id', q.client_id === 'dynamic_agent_client' ? 'oaiapp_issued' : q.client_id);
      }
      res.writeHead(302, { Location: back.toString() }).end();
      return undefined;
    }
    if (url.pathname === '/token') {
      state.tokenRequests.push(form);
      if (form.grant_type === 'authorization_code') {
        const expected = crypto.createHash('sha256').update(form.code_verifier).digest('base64url');
        if (expected !== state.pendingChallenge) return json(400, { error: 'invalid_grant' });
        state.issued += 1;
        return json(200, {
          access_token: `access-${state.issued}`,
          refresh_token: `refresh-${state.issued}`,
          expires_in: 3600,
          scope: state.behaviour.scope,
          id_token: signJwt({
            iss: base,
            aud: form.client_id,
            exp: Math.floor(Date.now() / 1000) + 3600,
            nonce: state.behaviour.badNonce ? 'other' : state.pendingNonce,
            email: 'you@example.com',
          }),
        });
      }
      if (form.grant_type === 'refresh_token') {
        if (state.behaviour.refreshError) return json(400, { error: state.behaviour.refreshError });
        state.issued += 1;
        return json(200, { access_token: `access-${state.issued}`, refresh_token: `refresh-${state.issued}`, expires_in: 3600 });
      }
    }
    if (url.pathname === '/revoke') {
      state.revoked.push(form);
      return json(200, {});
    }
    res.writeHead(404).end();
    return undefined;
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return { base, state };
}

function fakeSecretStore({ available = true } = {}) {
  return {
    isEncryptionAvailable: () => available,
    encryptString: async (plain) => Buffer.from(`enc:${Buffer.from(plain).toString('base64')}`),
    decryptString: async (cipher) => {
      const text = cipher.toString();
      if (!text.startsWith('enc:')) throw new Error('foreign key');
      return Buffer.from(text.slice(4), 'base64').toString();
    },
  };
}

async function setup(t, overrides = {}) {
  const auth = await startFakeAuth(t);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snotra-chatgpt-account-'));
  t.after(() => removeTempDir(dir));
  const filePath = path.join(dir, 'chatgpt-account.json');
  const statuses = [];
  let clock = Date.now();
  const make = () => createChatGptAccountService({
    fs: fs.promises,
    filePath,
    secretStore: fakeSecretStore(),
    authBase: auth.base,
    // The "browser": follows the authorize page and its redirect to the loopback listener.
    openExternal: async (url) => { await fetch(url); },
    ports: [0],
    now: () => clock,
    onStatus: (status) => statuses.push(status),
    log: { warn: () => {} },
    ...overrides,
  });
  return { auth, filePath, statuses, make, service: make(), advance: (ms) => { clock += ms; } };
}

test('sign-in: dynamic registration, PKCE, checked ID token, encrypted storage', async (t) => {
  const { auth, filePath, service, statuses } = await setup(t);
  const status = await service.signIn();

  assert.equal(status.state, 'signedIn');
  assert.equal(status.email, 'you@example.com');
  assert.equal(status.planUsage, true);
  assert.equal(status.error, '');
  assert.equal(status.noticeSeen, false);
  assert.ok(statuses.some((s) => s.state === 'signingIn'), 'the window saw the attempt');

  const q = auth.state.authorizeQueries[0];
  assert.equal(q.client_id, 'dynamic_agent_client');
  assert.equal(q.agent_name_hint, 'Snotra');
  assert.match(q.ext_agent_host_id, /^urn:uuid:/);
  assert.equal(q.code_challenge_method, 'S256');
  assert.match(q.redirect_uri, /^http:\/\/127\.0\.0\.1:\d+\/auth\/callback$/);
  assert.equal(q.resource, 'https://api.openai.com/v1');
  assert.ok(q.scope.includes('chatgpt.tokens.use.direct'));

  // Tokens only as ciphertext on disk; the issued client id is kept.
  const raw = fs.readFileSync(filePath, 'utf8');
  assert.ok(!raw.includes('access-1') && !raw.includes('refresh-1'));
  const stored = JSON.parse(raw);
  assert.equal(stored.clientId, 'oaiapp_issued');
  // Windows has no POSIX modes; the file reports 0o666 there.
  if (process.platform !== 'win32') assert.equal((fs.statSync(filePath).mode & 0o777), 0o600);

  assert.equal(await service.getAccessToken(), 'access-1');
  assert.deepEqual(await service.readSecretValues(), ['access-1', 'refresh-1']);
});

test('the stored sign-in survives a restart; the next sign-in uses the issued client id', async (t) => {
  const { auth, service, make } = await setup(t);
  await service.signIn();
  const again = make();
  assert.equal((await again.status()).state, 'signedIn');
  assert.equal(await again.getAccessToken(), 'access-1');

  await again.signIn();
  const q = auth.state.authorizeQueries[1];
  assert.equal(q.client_id, 'oaiapp_issued');
  assert.equal(q.agent_name_hint, undefined);
  assert.equal(q.ext_agent_host_id, auth.state.authorizeQueries[0].ext_agent_host_id);
});

test('refresh: shortly before expiry, rotated, one at a time', async (t) => {
  const { auth, service, advance } = await setup(t);
  await service.signIn();
  advance(59 * 60 * 1000);
  const [a, b] = await Promise.all([service.getAccessToken(), service.getAccessToken()]);
  assert.equal(a, 'access-2');
  assert.equal(b, 'access-2');
  const refreshes = auth.state.tokenRequests.filter((r) => r.grant_type === 'refresh_token');
  assert.equal(refreshes.length, 1, 'concurrent callers share one refresh');
  assert.equal(refreshes[0].refresh_token, 'refresh-1');
  assert.equal(refreshes[0].client_id, 'oaiapp_issued');

  advance(59 * 60 * 1000);
  await service.getAccessToken();
  const second = auth.state.tokenRequests.filter((r) => r.grant_type === 'refresh_token')[1];
  assert.equal(second.refresh_token, 'refresh-2', 'the rotated token is the one used next');
});

test('a dead refresh token signs out and asks for a new sign-in', async (t) => {
  const { auth, service, advance } = await setup(t);
  await service.signIn();
  auth.state.behaviour.refreshError = 'refresh_token_reused';
  advance(60 * 60 * 1000);
  await assert.rejects(service.getAccessToken(), (err) => err.code === ACCOUNT_ERRORS.EXPIRED);
  const status = await service.status();
  assert.equal(status.state, 'signedOut');
  assert.equal(status.error, ACCOUNT_ERRORS.EXPIRED);
  assert.equal(status.email, 'you@example.com', 'the expired account is still named');
  assert.deepEqual(await service.readSecretValues(), []);
});

test('sign-out revokes the refresh token and keeps client id and host id', async (t) => {
  const { auth, filePath, service } = await setup(t);
  await service.signIn();
  const status = await service.signOut();
  assert.equal(status.state, 'signedOut');
  assert.equal(status.email, '');
  assert.deepEqual(auth.state.revoked, [{ token: 'refresh-1', token_type_hint: 'refresh_token', client_id: 'oaiapp_issued' }]);
  const stored = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  assert.equal(stored.clientId, 'oaiapp_issued');
  assert.match(stored.hostId, /^urn:uuid:/);
  assert.equal(stored.secrets, '');
  await assert.rejects(service.getAccessToken(), (err) => err.code === ACCOUNT_ERRORS.SIGNED_OUT);
});

test('a refused sign-in ends without a token exchange', async (t) => {
  const { auth, service } = await setup(t);
  auth.state.behaviour.deny = true;
  const status = await service.signIn();
  assert.equal(status.state, 'signedOut');
  assert.equal(status.error, ACCOUNT_ERRORS.DENIED);
  assert.equal(auth.state.tokenRequests.length, 0);
});

test('without the plan scope the sign-in stays, but no token is handed out', async (t) => {
  const { auth, service } = await setup(t);
  auth.state.behaviour.scope = 'openid profile email offline_access';
  const status = await service.signIn();
  assert.equal(status.state, 'signedIn');
  assert.equal(status.planUsage, false);
  assert.equal(status.error, ACCOUNT_ERRORS.PLAN_USAGE_MISSING);
  await assert.rejects(service.getAccessToken(), (err) => err.code === ACCOUNT_ERRORS.PLAN_USAGE_MISSING);
});

test('an ID token with the wrong nonce is refused', async (t) => {
  const { auth, service } = await setup(t);
  auth.state.behaviour.badNonce = true;
  const status = await service.signIn();
  assert.equal(status.state, 'signedOut');
  assert.equal(status.error, ACCOUNT_ERRORS.FAILED);
  assert.match(status.detail, /nonce/);
  assert.deepEqual(await service.readSecretValues(), []);
});

test('cancel stops a sign-in that waits for the browser', async (t) => {
  let opened;
  const browserOpened = new Promise((resolve) => { opened = resolve; });
  const { service } = await setup(t, { openExternal: async () => { opened(); } });
  const pending = service.signIn();
  await browserOpened;
  assert.equal((await service.status()).state, 'signingIn');
  service.cancelSignIn();
  const status = await pending;
  assert.equal(status.state, 'signedOut');
  assert.equal(status.error, '');
});

test('no keychain, no sign-in', async (t) => {
  const { auth, service } = await setup(t, { secretStore: fakeSecretStore({ available: false }) });
  const status = await service.signIn();
  assert.equal(status.error, ACCOUNT_ERRORS.NO_ENCRYPTION);
  assert.equal(auth.state.authorizeQueries.length, 0);
});

test('the first-use notice is confirmed once and remembered', async (t) => {
  const { service, make } = await setup(t);
  await service.signIn();
  assert.equal((await service.confirmNotice()).noticeSeen, true);
  assert.equal((await make().status()).noticeSeen, true);
});

test('invalidate forgets the tokens after OpenAI refused the user', async (t) => {
  const { service } = await setup(t);
  await service.signIn();
  await service.invalidate();
  await assert.rejects(service.getAccessToken(), (err) => err.code === ACCOUNT_ERRORS.EXPIRED);
});
