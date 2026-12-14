'use strict';

/**
 * Pure helpers of the Claude Code provider (#428): what a round's messages say
 * about the chat, the tool names the CLI sees, and the transcript a fresh CLI
 * process gets when it has to pick up a chat it has not seen.
 *
 * @typedef {import('../../application/ports/llm-port').LlmMessage} LlmMessage
 * @typedef {import('../../application/ports/llm-port').LlmToolDefinition} LlmToolDefinition
 */

const crypto = require('node:crypto');
const { imageAttachmentsOf } = require('../../shared/contracts/attachments');
const { LIMITS } = require('../../shared/limits');

/** The MCP server name Snotra's tools are listed under in the CLI. */
const MCP_SERVER_NAME = 'snotra';
const MCP_TOOL_PREFIX = `mcp__${MCP_SERVER_NAME}__`;
// The Messages API caps a tool name at 64 characters, prefix included.
const MAX_ALIAS_LENGTH = 64 - MCP_TOOL_PREFIX.length;

/** @param {unknown} content */
function textOf(content) {
  return typeof content === 'string' ? content : '';
}

/**
 * The system prompt and the conversation of a round.
 *
 * @param {LlmMessage[]} messages
 * @returns {{ system: string, conversation: LlmMessage[] }}
 */
function splitMessages(messages) {
  const list = Array.isArray(messages) ? messages : [];
  const system = list
    .filter((m) => m?.role === 'system')
    .map((m) => textOf(m.content))
    .filter(Boolean)
    .join('\n\n');
  return { system, conversation: list.filter((m) => m && m.role !== 'system') };
}

/**
 * The tool results a round hands back, by call id — when the round continues
 * a CLI turn that stopped at these calls. Only the results after the last
 * assistant message count.
 *
 * @param {LlmMessage[]} conversation
 * @returns {Map<string, string>}
 */
function trailingToolResults(conversation) {
  /** @type {Map<string, string>} */
  const results = new Map();
  for (let i = conversation.length - 1; i >= 0; i -= 1) {
    const m = conversation[i];
    if (m.role !== 'tool') break;
    if (typeof m.tool_call_id === 'string' && m.tool_call_id) {
      results.set(m.tool_call_id, typeof m.content === 'string' ? m.content : JSON.stringify(m.content ?? ''));
    }
  }
  return results;
}

/**
 * The images on the same trailing tool results (#1478): what `view_image`
 * read, by call id, to go back to the CLI as MCP image content.
 *
 * @param {LlmMessage[]} conversation
 * @returns {Map<string, import('../../shared/contracts/attachments').ImageAttachment[]>}
 */
function trailingToolImages(conversation) {
  /** @type {Map<string, import('../../shared/contracts/attachments').ImageAttachment[]>} */
  const images = new Map();
  for (let i = conversation.length - 1; i >= 0; i -= 1) {
    const m = conversation[i];
    if (m.role !== 'tool') break;
    const own = imageAttachmentsOf(m);
    if (typeof m.tool_call_id === 'string' && m.tool_call_id && own.length > 0) images.set(m.tool_call_id, own);
  }
  return images;
}

/**
 * The finished turns before the current question: user and assistant text,
 * nothing of the tool rounds in between.
 *
 * @param {LlmMessage[]} conversation
 * @returns {{ earlier: LlmMessage[], question: LlmMessage|null }}
 */
function splitQuestion(conversation) {
  let last = -1;
  for (let i = conversation.length - 1; i >= 0; i -= 1) {
    if (conversation[i].role === 'user') { last = i; break; }
  }
  if (last === -1) return { earlier: [], question: null };
  const earlier = conversation.slice(0, last).filter((m) => m.role === 'user' || m.role === 'assistant');
  return { earlier, question: conversation[last] };
}

/**
 * A fingerprint of finished turns. A CLI process that has seen exactly these
 * turns can take the next question; any other history starts a new process.
 *
 * @param {LlmMessage[]} turns
 */
function historyKey(turns) {
  const normalized = turns
    .filter((m) => m.role === 'user' || m.role === 'assistant')
    .map((m) => [m.role, textOf(m.content).trim(), imageAttachmentsOf(m).length]);
  return crypto.createHash('sha256').update(JSON.stringify(normalized)).digest('hex');
}

/**
 * One image as the CLI's stream-json takes it.
 *
 * @param {import('../../shared/contracts/attachments').ImageAttachment} image
 * @returns {Record<string, unknown>}
 */
function imageBlock(image) {
  return {
    type: 'image',
    source: { type: 'base64', media_type: image.mediaType.toLowerCase(), data: image.dataBase64 },
  };
}

/**
 * Which images of the earlier turns travel along: the newest `max`, counted
 * backwards over the turns and within a turn (#1527). The window of the engine
 * already prices an image, but the whole transcript leaves in a single
 * message, so a chat full of screenshots gets a second bound here. What does
 * not fit keeps the note it had.
 *
 * @param {Array<{ images: import('../../shared/contracts/attachments').ImageAttachment[] }>} rows
 * @param {number} max
 * @returns {Array<import('../../shared/contracts/attachments').ImageAttachment[]>}
 */
function imagesToPass(rows, max) {
  let room = Math.max(0, Math.floor(max));
  /** @type {Array<import('../../shared/contracts/attachments').ImageAttachment[]>} */
  const kept = rows.map(() => []);
  for (let i = rows.length - 1; i >= 0; i -= 1) {
    const own = rows[i].images;
    const take = Math.min(room, own.length);
    if (take > 0) kept[i] = own.slice(own.length - take);
    room -= take;
  }
  return kept;
}

/**
 * Neighbouring lines as one text block, an image as one of its own.
 *
 * @param {Array<string|Record<string, unknown>>} parts
 * @returns {Array<Record<string, unknown>>}
 */
function contentBlocksOf(parts) {
  /** @type {Array<Record<string, unknown>>} */
  const out = [];
  /** @type {string[]} */
  let lines = [];
  const flush = () => {
    if (lines.length === 0) return;
    out.push({ type: 'text', text: lines.join('\n') });
    lines = [];
  };
  for (const part of parts) {
    if (typeof part === 'string') {
      lines.push(part);
      continue;
    }
    flush();
    out.push(part);
  }
  flush();
  return out;
}

/**
 * The earlier turns for a process that starts in the middle of a chat
 * (decision of 2026-12-08 on #428: the history comes from Snotra). The roles
 * as tags, and an image the user attached in the place it was sent, as an
 * image block (#1527): a screenshot belongs to the chat for as long as the
 * chat lasts, and the process taking over has never seen it. Before #1527
 * every image was a line of text here, so a restart of the app left the model
 * with a note about a picture it could no longer look at.
 *
 * @param {LlmMessage[]} earlier
 * @param {number} [maxImages]
 * @returns {Array<Record<string, unknown>>}  content blocks; empty without turns
 */
function transcriptOf(earlier, maxImages = LIMITS.MAX_TRANSCRIPT_IMAGES) {
  const rows = (Array.isArray(earlier) ? earlier : [])
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant'))
    .map((m) => ({ role: m.role, text: textOf(m.content).trim(), images: imageAttachmentsOf(m) }));
  const passed = imagesToPass(rows, maxImages);
  /** @type {Array<string|Record<string, unknown>>} */
  const parts = [];
  for (let i = 0; i < rows.length; i += 1) {
    const { role, text, images } = rows[i];
    const left = images.length - passed[i].length;
    const note = left > 0 ? `[${left} image${left === 1 ? '' : 's'} attached]` : '';
    if (!text && !note && passed[i].length === 0) continue;
    parts.push(`<${role}>`);
    for (const image of passed[i]) parts.push(imageBlock(image));
    const body = [note, text].filter(Boolean).join('\n');
    if (body) parts.push(body);
    parts.push(`</${role}>`);
  }
  if (parts.length === 0) return [];
  return contentBlocksOf([
    'The conversation so far, for context. Continue it with the message after this block.',
    '<conversation>',
    ...parts,
    '</conversation>',
  ]);
}

/**
 * The content of the stream-json user message: the transcript when the process
 * has not seen the chat, then the question with its images.
 *
 * @param {LlmMessage} question
 * @param {Array<Record<string, unknown>>} [transcript]
 * @returns {Array<Record<string, unknown>>}
 */
function userContentOf(question, transcript = []) {
  /** @type {Array<Record<string, unknown>>} */
  const content = Array.isArray(transcript) ? [...transcript] : [];
  for (const image of imageAttachmentsOf(question)) content.push(imageBlock(image));
  const text = textOf(question.content);
  // An empty text block is refused; a screenshot without a question is fine.
  if (text) content.push({ type: 'text', text });
  if (content.length === 0) content.push({ type: 'text', text: ' ' });
  return content;
}

/**
 * The names the CLI sees for Snotra's tools. A name that would break the
 * 64-character limit once prefixed gets a short alias with a hash of the
 * original, so two long names never collide.
 *
 * @param {LlmToolDefinition[]|undefined} tools
 * @returns {{ list: Array<{ name: string, description: string, inputSchema: object }>, toSnotra: Map<string, string> }}
 */
function toolCatalogOf(tools) {
  /** @type {Array<{ name: string, description: string, inputSchema: object }>} */
  const list = [];
  /** @type {Map<string, string>} */
  const toSnotra = new Map();
  for (const tool of Array.isArray(tools) ? tools : []) {
    const name = tool?.function?.name;
    if (typeof name !== 'string' || !name) continue;
    const alias = name.length <= MAX_ALIAS_LENGTH && /^[A-Za-z0-9_-]+$/.test(name)
      ? name
      : `${name.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, MAX_ALIAS_LENGTH - 9)}_${crypto.createHash('sha256').update(name).digest('hex').slice(0, 8)}`;
    if (toSnotra.has(alias)) continue;
    toSnotra.set(alias, name);
    const parameters = tool.function?.parameters;
    list.push({
      name: alias,
      description: typeof tool.function?.description === 'string' ? tool.function.description : '',
      inputSchema: parameters && typeof parameters === 'object' ? parameters : { type: 'object', properties: {} },
    });
  }
  return { list, toSnotra };
}

/**
 * Everything a running process was started with. A round that needs a
 * different setup starts a new process.
 *
 * @param {{ model: string, effort: string, system: string, toolNames: string[] }} setup
 */
function setupKey({ model, effort, system, toolNames }) {
  return crypto.createHash('sha256')
    .update(JSON.stringify([model, effort, system, [...toolNames].sort()]))
    .digest('hex');
}

module.exports = {
  MCP_SERVER_NAME,
  MCP_TOOL_PREFIX,
  splitMessages,
  splitQuestion,
  trailingToolResults,
  trailingToolImages,
  historyKey,
  transcriptOf,
  userContentOf,
  toolCatalogOf,
  setupKey,
};
