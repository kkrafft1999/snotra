'use strict';

/**
 * Provider "ChatGPT (your plan)" (#1449): chats run on the user's ChatGPT
 * plan through "Sign in with ChatGPT", no API key. The account — sign-in,
 * tokens, refresh — lives in `services/chatgpt-account-service.js`; the
 * composition root hands it in through `configureHost`.
 *
 * Requests go to OpenAI's normal Responses API with the plan's access token,
 * through the same transport as the OpenAI provider, so Snotra's own tool
 * loop, approvals and sandbox stay in charge. What plan-backed requests need
 * (OpenAI's preview rules, checked in the spike on #1449):
 * - `store: false` — a request without it is refused before it streams;
 * - the system prompt as `instructions`, not as a `system` item;
 * - no `max_output_tokens`, `temperature`, `top_p` and the like;
 * - no hosted tools — Snotra sends only its own functions anyway.
 *
 * `/v1/models` answers in another shape for a plan token: `{ models: [{ slug,
 * display_name, visibility, priority, supported_reasoning_levels, … }] }`
 * instead of `{ data: [{ id }] }`. Only models with `visibility: "list"` are
 * offered, in OpenAI's order.
 *
 * @typedef {import('../ports/provider-runtime-port').ProviderAdapter} ProviderAdapter
 * @typedef {import('../ports/provider-runtime-port').ChatRoundResult} ChatRoundResult
 * @typedef {import('../../application/ports/llm-port').LlmMessage} LlmMessage
 */

const { createMessage } = require('../../shared/contracts/message');
const { isRecord } = require('../../shared/runtime/is-record');
const { withRequestTimeout, userMessageOf, CLOUD_MODELS_TIMEOUT_MS } = require('../services/request-timeout');
const { describeFetchErrorMessage, readErrorDetails } = require('./stream-helpers');
const { streamResponsesRound } = require('./openai-responses-transport');

const API_BASE = 'https://api.openai.com/v1';
const MANAGE_USAGE_URL = 'https://chatgpt.com/settings/usage';
// The levels Snotra offers when the model list has not said otherwise. The
// plan knows more ("ultra", "persistent"); a model's own list wins.
const DEFAULT_LEVELS = Object.freeze(['low', 'medium', 'high', 'xhigh', 'max']);
const KNOWN_LEVELS = new Set(['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra']);

/**
 * What the composition root hands in (#1449).
 * @typedef {Object} ChatGptAccount
 * @property {() => Promise<string>} getAccessToken  throws a ChatGptAccountError when there is none
 * @property {() => Promise<void>} invalidate        OpenAI no longer accepts the sign-in
 * @property {() => void} markNotEligible            OpenAI does not let the account use its plan here
 * @property {() => Promise<string[]>} readSecretValues  the tokens, for the own-secrets check
 * @property {() => void} [dispose]                   ends a sign-in that still waits
 */

/** @type {ChatGptAccount|null} */
let account = null;
let apiBase = API_BASE;
/** The reasoning levels each model named in the last listing. */
/** @type {Map<string, string[]>} */
const levelsByModel = new Map();

/**
 * @param {{ chatgptAccount?: ChatGptAccount|null, chatgptApiBase?: string }} host
 */
function configureHost(host) {
  if (host && 'chatgptAccount' in host) account = host.chatgptAccount || null;
  if (host?.chatgptApiBase) apiBase = host.chatgptApiBase.replace(/\/$/, '');
}

/**
 * The account's error, in the app's words.
 * @param {unknown} err
 */
function accountErrorMessage(err) {
  const code = isRecord(err) && typeof err.code === 'string' ? err.code : '';
  switch (code) {
    case 'signedOut': return createMessage('provider.chatgpt.error.signedOut');
    case 'expired': return createMessage('provider.chatgpt.error.expired');
    case 'planUsageMissing': return createMessage('provider.chatgpt.error.planUsageMissing');
    case 'offline': return createMessage('provider.chatgpt.error.offline');
    default:
      return createMessage('provider.chatgpt.error.failed', {
        detail: err instanceof Error ? err.message : String(err),
      });
  }
}

/** @returns {Promise<{ token: string }|{ error: ReturnType<typeof createMessage>, code: string }>} */
async function accessToken() {
  if (!account) return { error: createMessage('provider.chatgpt.error.signedOut'), code: 'NO_ACCOUNT' };
  try {
    return { token: await account.getAccessToken() };
  } catch (err) {
    return { error: accountErrorMessage(err), code: 'ACCOUNT' };
  }
}

/** @type {ProviderAdapter['listModels']} */
async function listModels(config) {
  try {
    return await withRequestTimeout((signal) => listModelsRequest(signal), {
      signal: config?.signal,
      timeoutMs: config?.timeoutMs ?? CLOUD_MODELS_TIMEOUT_MS,
    });
  } catch (err) {
    return { error: userMessageOf(err) };
  }
}

/** @param {AbortSignal} signal */
async function listModelsRequest(signal) {
  const auth = await accessToken();
  if ('error' in auth) return { error: auth.error };
  let res;
  try {
    res = await fetch(`${apiBase}/models`, {
      signal,
      headers: { Authorization: `Bearer ${auth.token}` },
    });
  } catch (err) {
    return { error: describeFetchErrorMessage(err, apiBase) };
  }
  if (!res.ok) {
    const details = await readErrorDetails(res);
    return { error: await explainRefusal(res.status, details.code, details.message) };
  }
  const json = await res.json().catch(() => {
    // Not JSON: parseModelList reports the unexpected answer.
    return null;
  });
  return parseModelList(json);
}

/**
 * The plan's model list (#1449): `{ models: [...] }`, listed ones only, in
 * OpenAI's order of priority.
 *
 * @param {unknown} json
 */
function parseModelList(json) {
  if (!isRecord(json) || !Array.isArray(json.models)) {
    return { error: createMessage('provider.error.unexpectedAnswer.api', { provider: 'ChatGPT' }) };
  }
  /** @type {Array<{ id: string, label: string, priority: number }>} */
  const listed = [];
  levelsByModel.clear();
  for (const raw of json.models) {
    if (!isRecord(raw) || typeof raw.slug !== 'string' || !raw.slug) continue;
    if (raw.visibility !== undefined && raw.visibility !== 'list') continue;
    const levels = Array.isArray(raw.supported_reasoning_levels)
      ? raw.supported_reasoning_levels
        .map((entry) => (isRecord(entry) ? entry.effort : entry))
        .filter((effort) => typeof effort === 'string' && KNOWN_LEVELS.has(effort))
      : [];
    if (levels.length) levelsByModel.set(raw.slug, /** @type {string[]} */ (levels));
    listed.push({
      id: raw.slug,
      label: typeof raw.display_name === 'string' && raw.display_name ? raw.display_name : raw.slug,
      priority: typeof raw.priority === 'number' ? raw.priority : Number.MAX_SAFE_INTEGER,
    });
  }
  listed.sort((a, b) => a.priority - b.priority || a.id.localeCompare(b.id));
  return { models: listed.map(({ id, label }) => ({ id, label })) };
}

/** @param {string} model */
function levelsOf(model) {
  return levelsByModel.get(model) || DEFAULT_LEVELS;
}

/** @param {string} model */
function defaultLevelOf(model) {
  const levels = levelsOf(model);
  return levels.includes('medium') ? 'medium' : levels[0];
}

/**
 * The system prompt goes into `instructions`; plan-backed requests do not
 * take `system` items (#1449).
 *
 * @param {LlmMessage[]} messages
 */
function splitInstructions(messages) {
  const system = [];
  const rest = [];
  for (const m of Array.isArray(messages) ? messages : []) {
    if (m?.role === 'system') {
      if (typeof m.content === 'string' && m.content.trim()) system.push(m.content);
    } else {
      rest.push(m);
    }
  }
  return { instructions: system.join('\n\n'), messages: rest };
}

/** @type {ProviderAdapter['streamChatRound']} */
async function streamChatRound({ config, model, messages, tools, callbacks, abortSignal, cacheKey }) {
  const auth = await accessToken();
  if ('error' in auth) return { error: auth.error, code: auth.code };

  const split = splitInstructions(messages);
  /** @type {Record<string, unknown>} */
  const extraBody = { store: false };
  if (split.instructions) extraBody.instructions = split.instructions;
  if (typeof cacheKey === 'string' && cacheKey.trim()) extraBody.prompt_cache_key = cacheKey.trim();
  const effort = typeof config?.reasoningEffort === 'string' ? config.reasoningEffort.trim() : '';
  if (effort && levelsOf(model).includes(effort)) extraBody.reasoning = { effort };

  const result = await streamResponsesRound({
    baseUrl: apiBase,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${auth.token}`,
    },
    model,
    messages: split.messages,
    tools,
    callbacks,
    abortSignal,
    extraBody,
    nativeToolImages: true,
  });
  if (result?.error && /^\d{3}$/.test(String(result.code || ''))) {
    return { ...result, error: await explainRefusal(Number(result.code), result.apiCode || '', result.error) };
  }
  return result;
}

/**
 * OpenAI's plan errors (preview rules, "Errors and recovery"), in the app's
 * words. No guessed reset time, and no claim that the whole plan is used up.
 *
 * @param {number} status
 * @param {string} apiCode
 * @param {string|import('../../shared/contracts/message').Message} fallback
 */
async function explainRefusal(status, apiCode, fallback) {
  const text = `${apiCode} ${typeof fallback === 'string' ? fallback : ''}`;
  if (/subscription_sharing_usage_limit_exceeded/.test(text) || (status === 429 && !apiCode)) {
    return createMessage('provider.chatgpt.error.limit', { url: MANAGE_USAGE_URL });
  }
  if (/subscription_sharing_user_not_eligible/.test(text)) {
    account?.markNotEligible();
    return createMessage('provider.chatgpt.error.notEligible');
  }
  if (/subscription_sharing_invalid_user/.test(text) || status === 401) {
    await account?.invalidate();
    return createMessage('provider.chatgpt.error.expired');
  }
  if (/subscription_sharing_usage_unavailable/.test(text)) {
    return createMessage('provider.chatgpt.error.unavailable');
  }
  if (/subscription_sharing_unsupported_capability/.test(text)) {
    return createMessage('provider.chatgpt.error.unsupported', { detail: typeof fallback === 'string' ? fallback : '' });
  }
  return fallback;
}

/** @type {ProviderAdapter} */
const adapter = {
  id: 'chatgpt',
  name: createMessage('provider.name.chatgpt'),
  // No key, no address: the account brings its own sign-in.
  fields: {},
  capabilities: {
    images: { supported: true },
    reasoningLevels: { supported: true },
  },
  traits: {
    tokenizerProfile: 'o200k',
    // Usage is part of the user's ChatGPT plan, not billed per token (#1449).
    billedByPlan: true,
  },
  defaultModel: '',
  reasoning: {
    levels: levelsOf,
    defaultLevel: defaultLevelOf,
  },
  apiBase: API_BASE,
  presentation: {
    // The list comes from the account; a model name cannot be typed in.
    manualModel: false,
    account: 'chatgpt',
    notice: createMessage('provider.chatgpt.notice'),
  },
  listModels,
  streamChatRound,
  configureHost,
  // A sign-in that waits for the browser closes its listener when the app ends.
  dispose: () => account?.dispose?.(),
};

module.exports = {
  ...adapter,
  // For tests.
  parseModelList,
  splitInstructions,
  MANAGE_USAGE_URL,
};
