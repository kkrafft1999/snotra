'use strict';

/**
 * What every request on the ChatGPT plan shares (#1449, #1597): the API base,
 * the fields a plan-backed Responses request has to carry, the shape of the
 * plan's model list and how OpenAI words a refusal. The chat provider
 * (`chatgpt.js`) and the web search on the plan
 * (`adapters/chatgpt-web-search-adapter.js`) both build on it, so the rules
 * from the spike on #1449 live in one place.
 *
 * Pure functions only; the account — sign-in, tokens, refresh — stays in
 * `services/chatgpt-account-service.js`.
 */

const { isRecord } = require('../../shared/runtime/is-record');

const CHATGPT_API_BASE = 'https://api.openai.com/v1';
const MANAGE_USAGE_URL = 'https://chatgpt.com/settings/usage';
const KNOWN_LEVELS = new Set(['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra']);

/**
 * The fields a plan-backed Responses request needs (OpenAI's preview rules,
 * checked in the spike on #1449):
 * - `store: false` — a request without it is refused before it streams;
 * - the system prompt as `instructions`, not as a `system` item;
 * - no `max_output_tokens`, `temperature`, `top_p` and the like (the caller
 *   simply leaves them out).
 *
 * @param {{ instructions?: string }} [options]
 * @returns {Record<string, unknown>}
 */
function planRequestFields({ instructions = '' } = {}) {
  /** @type {Record<string, unknown>} */
  const fields = { store: false };
  if (typeof instructions === 'string' && instructions.trim()) fields.instructions = instructions;
  return fields;
}

/**
 * The plan's model list: `{ models: [{ slug, display_name, visibility,
 * priority, supported_reasoning_levels, … }] }` instead of `{ data: [{ id }] }`.
 * Only models with `visibility: "list"` count, in OpenAI's order of priority.
 *
 * @param {unknown} json
 * @returns {Array<{ id: string, label: string, levels: string[] }> | null}  null when the shape is not a model list
 */
function parsePlanModels(json) {
  if (!isRecord(json) || !Array.isArray(json.models)) return null;
  /** @type {Array<{ id: string, label: string, levels: string[], priority: number }>} */
  const listed = [];
  for (const raw of json.models) {
    if (!isRecord(raw) || typeof raw.slug !== 'string' || !raw.slug) continue;
    if (raw.visibility !== undefined && raw.visibility !== 'list') continue;
    const levels = Array.isArray(raw.supported_reasoning_levels)
      ? raw.supported_reasoning_levels
        .map((entry) => (isRecord(entry) ? entry.effort : entry))
        .filter((effort) => typeof effort === 'string' && KNOWN_LEVELS.has(effort))
      : [];
    listed.push({
      id: raw.slug,
      label: typeof raw.display_name === 'string' && raw.display_name ? raw.display_name : raw.slug,
      levels: /** @type {string[]} */ (levels),
      priority: typeof raw.priority === 'number' ? raw.priority : Number.MAX_SAFE_INTEGER,
    });
  }
  listed.sort((a, b) => a.priority - b.priority || a.id.localeCompare(b.id));
  return listed.map(({ id, label, levels }) => ({ id, label, levels }));
}

/**
 * What kind of refusal a plan-backed request got (OpenAI's preview rules,
 * "Errors and recovery"). Empty when it is none of the plan's own.
 *
 * - `limit`: the plan's usage limit is reached (`429` without a code counts too);
 * - `notEligible`: the account may not use its plan in other apps;
 * - `expired`: the sign-in no longer holds (`401`);
 * - `unavailable`: plan usage is down for now;
 * - `unsupported`: the request asked for something the plan does not offer.
 *
 * @param {number} status
 * @param {string} apiCode  the API's `error.code`, empty when it sent none
 * @param {string} [message]
 * @returns {'' | 'limit' | 'notEligible' | 'expired' | 'unavailable' | 'unsupported'}
 */
function planRefusalKind(status, apiCode, message = '') {
  const text = `${apiCode || ''} ${message || ''}`;
  if (/subscription_sharing_usage_limit_exceeded/.test(text) || (status === 429 && !apiCode)) return 'limit';
  if (/subscription_sharing_user_not_eligible/.test(text)) return 'notEligible';
  if (/subscription_sharing_invalid_user/.test(text) || status === 401) return 'expired';
  if (/subscription_sharing_usage_unavailable/.test(text)) return 'unavailable';
  if (/subscription_sharing_unsupported_capability/.test(text)) return 'unsupported';
  return '';
}

module.exports = {
  CHATGPT_API_BASE,
  MANAGE_USAGE_URL,
  planRequestFields,
  parsePlanModels,
  planRefusalKind,
};
