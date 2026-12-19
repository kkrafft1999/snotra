'use strict';

/**
 * Provider "Claude Code" (#428): chats run through the `claude` binary the
 * user installed and signed in to, on the user's own Claude plan. No API key.
 *
 * What the decision of 2026-12-08 on #428 fixes:
 * - The binary runs unmodified and with the user's own login; Snotra reads no
 *   credentials and switches off no way of signing in.
 * - Claude Code's built-in tools are off (`--tools ""`). Snotra's tools reach
 *   it over MCP and come back to the chat engine as ordinary tool calls, so
 *   Snotra's permission modes, approvals and sandbox stay in charge.
 * - One process per chat while the app runs; a process that has to pick up a
 *   chat gets Snotra's history as a transcript. Claude Code keeps no sessions
 *   of its own (`--no-session-persistence`).
 * - Experimental, labelled so, and described rather than branded.
 *
 * @typedef {import('../ports/provider-runtime-port').ProviderAdapter} ProviderAdapter
 * @typedef {import('../ports/provider-runtime-port').ChatRoundResult} ChatRoundResult
 */

const nodeFs = require('node:fs');
const nodePath = require('node:path');
const nodeOs = require('node:os');
const { createMessage } = require('../../shared/contracts/message');
const { FINISH_REASONS } = require('../../shared/contracts/finish-reason');
const { cancelledChatRound } = require('./stream-helpers');
const { createClaudeCodeCli, firstLine } = require('./claude-code-cli');
const { createClaudeCodeMcpEndpoint } = require('./claude-code-mcp-endpoint');
const { createClaudeCodeSession } = require('./claude-code-session');
const {
  MCP_SERVER_NAME,
  splitMessages,
  splitQuestion,
  trailingToolResults,
  trailingToolImages,
  historyKey,
  transcriptOf,
  userContentOf,
  toolCatalogOf,
  setupKey,
} = require('./claude-code-history');

const REASONING_LEVELS = ['low', 'medium', 'high', 'xhigh', 'max'];
// The aliases the CLI resolves to the current model of each family.
const MODELS = ['fable', 'opus', 'sonnet', 'haiku'];
// A finished chat keeps its process this long for the next question.
const IDLE_MS = 15 * 60 * 1000;
// A tool call can wait for the user's approval; the CLI waits as long.
const TOOL_WAIT_MS = 6 * 60 * 60 * 1000;

/**
 * @typedef {ReturnType<typeof createClaudeCodeSession> & {
 *   setup: string, history: string|null, turn: import('../../application/ports/llm-port').LlmMessage[],
 *   dir: string, unregister: () => void, timer: ReturnType<typeof setTimeout>|null }} ChatProcess
 */

/** @type {Map<string, ChatProcess>} */
const processes = new Map();
let cli = createClaudeCodeCli();
/** @type {ReturnType<typeof createClaudeCodeMcpEndpoint>|null} */
let endpoint = null;

/**
 * What the composition root knows and a static provider module does not
 * (#428): the user's login-shell PATH, so a CLI installed through a version
 * manager is found when Snotra was started from the Finder.
 *
 * @param {{ readShellPath?: () => Promise<string> }} host
 */
function configureHost(host) {
  // A host that brings other things only (the ChatGPT account, #1449) leaves the CLI as it is.
  if (!host || !('readShellPath' in host)) return;
  cli = createClaudeCodeCli({ readShellPath: host.readShellPath });
}

/** A private folder for one process: its working directory and its files. */
function makeProcessDir() {
  const base = nodePath.join(nodeOs.tmpdir(), 'snotra-claude-code');
  nodeFs.mkdirSync(base, { recursive: true, mode: 0o700 });
  return nodeFs.mkdtempSync(nodePath.join(base, 'p-'));
}

/** @param {ChatProcess} proc */
function release(proc) {
  if (proc.timer) clearTimeout(proc.timer);
  proc.timer = null;
  proc.unregister();
  proc.dispose();
  try {
    nodeFs.rmSync(proc.dir, { recursive: true, force: true });
  } catch (err) {
    // A leftover folder in the temp directory is harmless; say so in the log.
    console.error('Claude Code: could not remove', proc.dir, err);
  }
}

/** @param {string} key */
function drop(key) {
  const proc = processes.get(key);
  if (!proc) return;
  processes.delete(key);
  release(proc);
}

/**
 * @param {string} key
 * @param {ChatProcess} proc
 * @param {number} ms
 */
function armTimer(key, proc, ms) {
  if (proc.timer) clearTimeout(proc.timer);
  proc.timer = setTimeout(() => {
    if (processes.get(key) === proc) drop(key);
    else release(proc);
  }, ms);
  proc.timer.unref?.();
}

/**
 * @param {{ path: string, model: string, effort: string, system: string,
 *   catalog: ReturnType<typeof toolCatalogOf>, setup: string }} input
 * @returns {Promise<ChatProcess>}
 */
async function startProcess({ path, model, effort, system, catalog, setup }) {
  endpoint = endpoint || createClaudeCodeMcpEndpoint();
  const dir = makeProcessDir();
  const systemFile = nodePath.join(dir, 'system-prompt.md');
  const mcpFile = nodePath.join(dir, 'mcp.json');
  /** @type {ChatProcess|null} */
  let proc = null;
  const registration = await endpoint.register({
    listTools: () => proc?.endpointHandler.listTools() ?? [],
    callTool: (call) => proc
      ? proc.endpointHandler.callTool(call)
      : Promise.resolve({ text: 'Not ready.', isError: true }),
  });
  nodeFs.writeFileSync(systemFile, system || ' ', { mode: 0o600 });
  nodeFs.writeFileSync(mcpFile, JSON.stringify({
    mcpServers: {
      [MCP_SERVER_NAME]: {
        type: 'http',
        url: registration.url,
        headers: { Authorization: `Bearer ${registration.token}` },
      },
    },
  }), { mode: 0o600 });
  const args = [
    '-p', '--verbose',
    '--input-format', 'stream-json',
    '--output-format', 'stream-json',
    '--include-partial-messages',
    // No built-in tool: everything the model does goes through Snotra.
    '--tools', '',
    '--mcp-config', mcpFile,
    '--strict-mcp-config',
    '--allowedTools', `mcp__${MCP_SERVER_NAME}`,
    '--permission-prompts', 'none',
    // Nothing of the user's Claude Code setup: no settings, hooks, skills or commands.
    '--setting-sources', '',
    '--disable-slash-commands',
    '--no-session-persistence',
    '--system-prompt-file', systemFile,
    ...(model && model !== 'default' ? ['--model', model] : []),
    ...(effort ? ['--effort', effort] : []),
  ];
  const env = await cli.childEnv({ MCP_TOOL_TIMEOUT: String(TOOL_WAIT_MS) });
  let child;
  try {
    child = cli.launch({ path, args, cwd: dir, env });
  } catch (err) {
    registration.unregister();
    nodeFs.rmSync(dir, { recursive: true, force: true });
    throw err;
  }
  const session = createClaudeCodeSession({ child, killTree: cli.killTree });
  proc = Object.assign(session, {
    setup,
    history: /** @type {string|null} */ (null),
    turn: [],
    dir,
    unregister: registration.unregister,
    timer: /** @type {ReturnType<typeof setTimeout>|null} */ (null),
  });
  proc.setTools(catalog);
  return proc;
}

/**
 * What a failed turn tells the user.
 *
 * @param {ChatProcess} proc
 * @param {Record<string, any>|null} event
 */
function errorOf(proc, event) {
  const limit = proc.rateLimit();
  if (limit && limit.status === 'rejected') {
    const resetsAt = Number(limit.resetsAt);
    return Number.isFinite(resetsAt) && resetsAt > 0
      ? createMessage('provider.claudeCode.error.limitUntil', { resetTime: resetsAt * 1000 })
      : createMessage('provider.claudeCode.error.limit');
  }
  const said = typeof event?.result === 'string' && event.result.trim()
    ? event.result.trim()
    : (Array.isArray(event?.errors) ? event.errors.join(' ') : '') || firstLine(proc.stderr());
  if (/not logged in|please run \/login|invalid api key|authentication/i.test(said)) {
    return createMessage('provider.claudeCode.error.notSignedIn');
  }
  return createMessage('provider.claudeCode.error.failed', { detail: said || 'unknown error' });
}

/**
 * @param {string|undefined} stopReason
 */
function finishReasonOf(stopReason) {
  if (stopReason === 'max_tokens') return FINISH_REASONS.LENGTH;
  if (stopReason === 'refusal') return FINISH_REASONS.CONTENT_FILTER;
  return FINISH_REASONS.STOP;
}

/**
 * Plays one round: until the CLI calls a tool, ends its turn, or stops.
 *
 * @param {string|null} key
 * @param {ChatProcess} proc
 * @param {import('../ports/provider-runtime-port').StreamCallbacks} callbacks
 * @param {AbortSignal|undefined} abortSignal
 * @returns {Promise<ChatRoundResult>}
 */
async function playRound(key, proc, callbacks, abortSignal) {
  if (proc.timer) clearTimeout(proc.timer);
  proc.timer = null;
  const { stop, text, usage } = await proc.round({ callbacks, abortSignal });
  const finish = () => {
    if (key) drop(key);
    else release(proc);
  };
  if (stop.kind === 'cancelled') {
    finish();
    return cancelledChatRound({ role: 'assistant', content: text });
  }
  if (stop.kind === 'exit') {
    finish();
    return { error: createMessage('provider.claudeCode.error.exited', { detail: firstLine(stop.detail) || 'no output' }) };
  }
  if (stop.kind === 'tools') {
    if (key) armTimer(key, proc, TOOL_WAIT_MS);
    return {
      message: {
        role: 'assistant',
        content: text || null,
        tool_calls: stop.calls.map((call) => ({
          id: call.id,
          type: 'function',
          function: { name: call.name, arguments: JSON.stringify(call.args || {}) },
        })),
      },
      finishReason: FINISH_REASONS.TOOL_CALLS,
      usage,
    };
  }
  const event = stop.event;
  if (event.is_error || (event.subtype && event.subtype !== 'success')) {
    const error = errorOf(proc, event);
    finish();
    return { error, usage };
  }
  const content = text || (typeof event.result === 'string' ? event.result : '');
  if (key) {
    proc.history = historyKey([...proc.turn, { role: 'assistant', content }]);
    armTimer(key, proc, IDLE_MS);
  } else {
    release(proc);
  }
  return {
    message: { role: 'assistant', content },
    finishReason: finishReasonOf(event.stop_reason),
    usage,
  };
}

/** @type {ProviderAdapter['streamChatRound']} */
async function streamChatRound({ config, model, messages, tools, callbacks, abortSignal, cacheKey }) {
  const key = typeof cacheKey === 'string' && cacheKey ? cacheKey : null;
  const { system, conversation } = splitMessages(messages);

  // The engine ran the tools of the last round: hand the results back.
  const running = key ? processes.get(key) : null;
  const results = trailingToolResults(conversation);
  if (running && running.isAlive() && results.size > 0) {
    const awaited = running.awaitedCallIds();
    if (awaited.length > 0 && awaited.every((id) => results.has(id))) {
      running.answerCalls(results, trailingToolImages(conversation));
      return playRound(key, running, callbacks, abortSignal);
    }
  }

  const { earlier, question } = splitQuestion(conversation);
  if (!question) return { error: createMessage('provider.claudeCode.error.failed', { detail: 'no question' }) };
  const effort = typeof config?.reasoningEffort === 'string' && REASONING_LEVELS.includes(config.reasoningEffort)
    ? config.reasoningEffort
    : '';
  const catalog = toolCatalogOf(tools);
  const setup = setupKey({ model, effort, system, toolNames: catalog.list.map((t) => t.name) });

  /** @type {ChatProcess|null} */
  let proc = key ? processes.get(key) || null : null;
  const continues = !!proc && proc.isAlive() && proc.setup === setup
    && proc.awaitedCallIds().length === 0 && proc.history === historyKey(earlier);
  if (proc && !continues && key) {
    drop(key);
    proc = null;
  }
  /** @type {Array<Record<string, unknown>>} */
  let transcript = [];
  if (!proc) {
    const path = await cli.locate();
    if (!path) return { error: createMessage('provider.claudeCode.error.notFound') };
    try {
      proc = await startProcess({ path, model, effort, system, catalog, setup });
    } catch (err) {
      return { error: createMessage('provider.claudeCode.error.failed', { detail: err instanceof Error ? err.message : String(err) }) };
    }
    if (key) processes.set(key, proc);
    transcript = transcriptOf(earlier);
  }
  proc.turn = [...earlier, question];
  proc.sendUser(userContentOf(question, transcript));
  return playRound(key, proc, callbacks, abortSignal);
}

/** @type {ProviderAdapter['listModels']} */
async function listModels() {
  const probe = await cli.probe();
  if (!probe.found) return { error: createMessage('provider.claudeCode.error.notFound') };
  if (!probe.loggedIn) {
    return probe.detail && !/log/i.test(probe.detail)
      ? { error: createMessage('provider.claudeCode.error.failed', { detail: probe.detail }) }
      : { error: createMessage('provider.claudeCode.error.notSignedIn') };
  }
  return { models: MODELS.map((id) => ({ id })) };
}

/**
 * The run behind this key has ended (#1552): a sub-agent asks nothing more, so
 * its process goes now instead of idling until the timer runs out.
 *
 * @param {string} cacheKey
 */
function forgetChat(cacheKey) {
  drop(cacheKey);
}

/** Ends every process — on quit, and in tests. */
function dispose() {
  for (const key of [...processes.keys()]) drop(key);
  endpoint?.close();
  endpoint = null;
}

module.exports = {
  id: 'claude-code',
  name: createMessage('provider.name.claudeCode'),
  // No key, no address: the CLI brings its own login.
  fields: {},
  capabilities: {
    images: { supported: true },
    reasoningLevels: { supported: true },
  },
  // Usage is billed through the user's Claude plan, not per token (#428).
  traits: { billedByPlan: true, tokenizerProfile: 'claude' },
  defaultModel: 'sonnet',
  reasoning: {
    levels: REASONING_LEVELS,
    defaultLevel: 'medium',
  },
  apiBase: '',
  presentation: {
    // The aliases come from the CLI check; a missing CLI is an error to fix,
    // not a reason to type a model name.
    manualModel: false,
    experimental: true,
    notice: createMessage('provider.claudeCode.notice'),
  },
  listModels,
  streamChatRound,
  configureHost,
  forgetChat,
  dispose,
  // For tests.
  processCount: () => processes.size,
};
