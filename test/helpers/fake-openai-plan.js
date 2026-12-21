'use strict';

/**
 * A fake OpenAI for "ChatGPT (your plan)" (#1449): the sign-in endpoints of
 * auth.openai.com and the two API endpoints a plan token uses. The authorize
 * page answers at once with a redirect to the app's loopback listener, as a
 * browser would after the user agreed — so the app can follow it without one
 * (see `openExternal` in create-application.js).
 *
 * Start with `startFakeOpenAiPlan()`; point the app at it with
 * `SNOTRA_CHATGPT_AUTH_BASE=<authBase>` and `SNOTRA_CHATGPT_API_BASE=<apiBase>`.
 */

const http = require('node:http');
const crypto = require('node:crypto');

async function startFakeOpenAiPlan({ answer = 'Hello from your plan.' } = {}) {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'fake', alg: 'RS256', use: 'sig' };
  const sign = (payload) => {
    const head = Buffer.from(JSON.stringify({ alg: 'RS256', kid: 'fake', typ: 'JWT' })).toString('base64url');
    const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
    return `${head}.${body}.${crypto.sign('RSA-SHA256', Buffer.from(`${head}.${body}`), privateKey).toString('base64url')}`;
  };
  const state = { responses: [], nonce: '', issued: 0, revoked: 0 };
  let base = '';

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, base);
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const json = (status, value) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(value));

    if (url.pathname === '/auth/.well-known/openid-configuration') {
      return json(200, {
        issuer: `${base}/auth`,
        jwks_uri: `${base}/auth/jwks`,
        authorization_endpoint: `${base}/auth/authorize`,
        token_endpoint: `${base}/auth/token`,
        revocation_endpoint: `${base}/auth/revoke`,
      });
    }
    if (url.pathname === '/auth/jwks') return json(200, { keys: [jwk] });
    if (url.pathname === '/auth/authorize') {
      const q = Object.fromEntries(url.searchParams);
      state.nonce = q.nonce;
      const back = new URL(q.redirect_uri);
      back.searchParams.set('state', q.state);
      back.searchParams.set('code', 'fake-code');
      back.searchParams.set('scope', q.scope);
      back.searchParams.set('client_id', 'oaiapp_fake');
      res.writeHead(302, { Location: back.toString() }).end();
      return undefined;
    }
    if (url.pathname === '/auth/token') {
      const form = Object.fromEntries(new URLSearchParams(raw));
      state.issued += 1;
      return json(200, {
        access_token: `fake-access-${state.issued}`,
        refresh_token: `fake-refresh-${state.issued}`,
        expires_in: 3600,
        scope: 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct',
        id_token: sign({
          iss: `${base}/auth`,
          aud: form.client_id,
          exp: Math.floor(Date.now() / 1000) + 3600,
          nonce: state.nonce,
          email: 'you@example.com',
        }),
      });
    }
    if (url.pathname === '/auth/revoke') {
      state.revoked += 1;
      return json(200, {});
    }
    if (url.pathname === '/v1/models') {
      return json(200, {
        models: [
          { slug: 'gpt-6.3-astra', display_name: 'GPT-6.3-Astra', visibility: 'list', priority: 1, supported_reasoning_levels: [{ effort: 'low' }, { effort: 'medium' }, { effort: 'high' }] },
          { slug: 'gpt-6-luna', display_name: 'GPT-6-Luna', visibility: 'list', priority: 2 },
          { slug: 'gpt-reserve', visibility: 'hide', priority: 3 },
        ],
      });
    }
    if (url.pathname === '/v1/responses') {
      const body = JSON.parse(raw || '{}');
      state.responses.push({ body, authorization: req.headers.authorization || '' });
      if (body.store !== false) return json(400, { detail: 'Store must be set to false' });
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      // Web search on the plan (#1597): the hosted tool, answered as OpenAI
      // documents it — a web_search_call and a message with URL citations.
      if (Array.isArray(body.tools) && body.tools.some((tool) => tool?.type === 'web_search')) {
        const text = `Found for ${body.input?.[0]?.content}. ([example.com](https://example.com/found?utm_source=openai))`;
        const start = text.indexOf('([');
        send('response.completed', {
          response: {
            output: [
              { type: 'web_search_call', status: 'completed', action: { type: 'search', query: body.input?.[0]?.content } },
              {
                type: 'message',
                role: 'assistant',
                content: [{
                  type: 'output_text',
                  text,
                  annotations: [{ type: 'url_citation', url: 'https://example.com/found?utm_source=openai', title: 'Found', start_index: start, end_index: text.length }],
                }],
              },
            ],
          },
        });
        res.end();
        return undefined;
      }
      send('response.output_text.delta', { delta: answer });
      send('response.completed', { response: { usage: { input_tokens: 10, output_tokens: 5 } } });
      res.end();
      return undefined;
    }
    res.writeHead(404).end();
    return undefined;
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  return {
    authBase: `${base}/auth`,
    apiBase: `${base}/v1`,
    state,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

module.exports = { startFakeOpenAiPlan };
