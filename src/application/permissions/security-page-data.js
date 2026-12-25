'use strict';

const { describeRememberedMcpTools } = require('../tools/mcp-remembered-tools');
const { estimateToolDefinitionTokens } = require('../../shared/contracts/context-breakdown');
const { effectiveDisabledToolNames } = require('../../shared/contracts/workspace-scopes');
const { workspaceSettingsFor } = require('../../shared/contracts/workspace-settings');
const { WEB_SEARCH_PROVIDER_NAMES } = require('../../shared/contracts/web-search');
const { TOOL_EXTERNAL_SERVICES } = require('../../shared/contracts/tool-presentation');

/**
 * The search providers single workspaces chose for themselves, by product name.
 *
 * @param {unknown} scopes  `workspaceScopes` of the preferences
 */
function searchProvidersOfWorkspaces(scopes) {
  const names = /** @type {Record<string, string>} */ (WEB_SEARCH_PROVIDER_NAMES);
  return Object.keys(scopes && typeof scopes === 'object' ? scopes : {})
    .map((root) => workspaceSettingsFor(scopes, root).webSearchProvider)
    .flatMap((provider) => (provider ? [names[provider]] : []));
}

/**
 * @typedef {NonNullable<NonNullable<Parameters<typeof describeRememberedMcpTools>[0]>['servers']>} McpServers
 */

/**
 * What Settings › Security (#447, #448) and the mode pill (#357) read. Only
 * reading and shaping: the verdicts come from `security-overview.js`, and
 * `src/main/services/tool-permission-service.js` puts the two together. What
 * it reads from comes in through typedefs of its own (#1172): the chat list,
 * the recent folders, the sandbox's state.
 *
 * @typedef {{ id: string, title?: unknown, workspaceRoot?: string | null, toolPermissionMode?: unknown }} ChatListEntry
 * @typedef {Object} ChatList
 * @property {() => Promise<ChatListEntry[]>} listSessions  every chat's index entry, newest first
 * @property {(raw: unknown) => string | null} normalizeWorkspaceRoot
 * @property {(sessionRow: { workspaceRoot?: string | null }, workspaceRoot: string | null) => boolean} sessionMatchesWorkspace
 *
 * @typedef {{ isolated: boolean, status: string, reason: string, platform: string, missing: string[],
 *   detail: string, pipLegacyCerts: boolean }} SandboxDescription
 * @typedef {Object} SandboxState
 * @property {() => SandboxDescription} describe  what is known, without waiting
 * @property {() => Promise<unknown>} detect  runs the detection once per start
 *
 * @param {object} deps
 * @param {ChatList} deps.chatHistoryStore
 * @param {{ readUIPrefs: () => Promise<import('../../shared/contracts/settings').UiPrefs> }} deps.uiPrefsStore
 * @param {Pick<ReturnType<typeof import('../tools/workspace-tool-registry').createWorkspaceToolRegistry>, 'listRiskCatalog'>
 *   & Partial<Pick<ReturnType<typeof import('../tools/workspace-tool-registry').createWorkspaceToolRegistry>, 'listToolSchemas'>>} deps.toolRegistry
 * @param {{ readMcpServers: () => Promise<McpServers> }} deps.mcpConfigStore
 * @param {Pick<import('../ports/code-execution-port').CodeExecutionPort, 'isAvailable'>} deps.pythonRunner
 * @param {Pick<import('../ports/shell-execution-port').ShellExecutionPort, 'isAvailable'>} deps.shellRunner
 * @param {SandboxState} deps.sandboxService
 * @param {{ getValidatedFolderHistory?: () => Promise<string[]>, getValidatedLastFolder?: () => Promise<string | null> }|null} [deps.workspaceFolderStore]
 * @param {Pick<typeof import('fs/promises'), 'stat'>|null} [deps.fs]
 * @param {() => void} [deps.onSandboxDetected]
 * @param {() => Promise<string | undefined>} [deps.tokenizerProfile]  the active model's, for the context cost (#1219)
 * @param {() => string|null} [deps.getActiveWorkspaceRoot]  the open folder, whose execution tools count (#1581)
 */
function createSecurityPageData({
  chatHistoryStore,
  uiPrefsStore,
  toolRegistry,
  mcpConfigStore,
  pythonRunner,
  shellRunner,
  sandboxService,
  /** The recent folders (#1119); optional. */
  workspaceFolderStore = null,
  /** fs/promises, to see whether a listed workspace is still there (#1119). */
  fs = null,
  /** Called once a sandbox detection started from here is done. */
  onSandboxDetected = () => {},
  tokenizerProfile = async () => undefined,
  getActiveWorkspaceRoot = () => null,
}) {
  /**
   * Titles of the given chats, for the list of session approvals (#447).
   *
   * @param {Iterable<string>} chatIds
   */
  async function describeChats(chatIds) {
    const wanted = new Set(chatIds);
    /** @type {Map<string, string>} */
    const titles = new Map();
    if (wanted.size === 0) return titles;
    for (const session of await chatHistoryStore.listSessions()) {
      const id = session?.id;
      if (typeof id === 'string' && wanted.has(id) && typeof session.title === 'string' && session.title.trim()) {
        titles.set(id, session.title.trim());
      }
    }
    return titles;
  }

  /**
   * Every tool the settings list, with its classes and whether it is offered
   * (#448). A tick in Settings › Tools and the availability (the execution
   * switches, a search key, a server) both count.
   */
  async function describeTools() {
    const prefs = await uiPrefsStore.readUIPrefs();
    const disabled = new Set(Array.isArray(prefs.disabledTools) ? prefs.disabledTools : []);
    const catalog = toolRegistry.listRiskCatalog({ locale: prefs.appLocale });
    // MCP tools the registry does not have yet — no run since the start —
    // come from what each server reported last time (#464), so they can be
    // switched off before the first run offers them.
    /** @type {McpServers} */
    let servers = [];
    try {
      servers = await mcpConfigStore.readMcpServers();
    } catch {
      servers = [];
    }
    const costs = await describeContextCosts();
    const searchProviders = searchProvidersOfWorkspaces(prefs.workspaceScopes);
    return [...catalog, ...describeRememberedMcpTools({ servers, present: catalog, locale: prefs.appLocale })]
      .map((tool) => ({
        ...tool,
        // A workspace may ask another search provider (#1691): where a query can go names them all.
        ...('externalService' in tool && tool.externalService === TOOL_EXTERNAL_SERVICES.WEB_SEARCH && tool.serviceName
          ? { serviceName: [...new Set([tool.serviceName, ...searchProviders])].join(' / ') } : {}),
        disabled: disabled.has(tool.name),
        // A remembered MCP tool has no schema yet: its cost is not known (#1219).
        contextTokens: costs.has(tool.name) ? costs.get(tool.name) : null,
      }));
  }

  /**
   * What each tool's schema adds to every request, estimated with the
   * divisor of the active model's tokenizer (#1219) — the same estimate as
   * the chat's context breakdown. Name → tokens.
   */
  async function describeContextCosts() {
    /** @type {Map<string, number>} */
    const costs = new Map();
    for (const entry of await measureSchemas()) costs.set(entry.name, entry.tokens);
    return costs;
  }

  /**
   * The same per MCP server, for Settings › Tools › MCP servers (#1219): the
   * sum over the tools the registry has from it. A server whose tools it
   * does not have yet — never connected in this session — is missing.
   * Server id → tokens.
   */
  async function describeMcpContextCosts() {
    /** @type {Map<string, number>} */
    const costs = new Map();
    for (const entry of await measureSchemas()) {
      if (entry.mcpServerId) costs.set(entry.mcpServerId, (costs.get(entry.mcpServerId) || 0) + entry.tokens);
    }
    return costs;
  }

  async function measureSchemas() {
    if (typeof toolRegistry.listToolSchemas !== 'function') return [];
    let profile;
    try {
      profile = await tokenizerProfile();
    } catch {
      // No model to ask (none set up, a provider gone): the default profile
      // gives a figure, which beats none on a page about choosing tools.
      profile = undefined;
    }
    return toolRegistry.listToolSchemas().map(({ name, mcpServerId, schema }) => ({
      name,
      mcpServerId,
      tokens: estimateToolDefinitionTokens(schema, profile),
    }));
  }

  /**
   * The chats of a workspace with the mode stored for each (#448); `null`
   * where a chat has none and starts on the workspace default.
   *
   * @param {unknown} root
   */
  async function describeWorkspaceChats(root) {
    const wsRoot = chatHistoryStore.normalizeWorkspaceRoot(root);
    return (await chatHistoryStore.listSessions())
      .filter((session) => session && typeof session.id === 'string' && chatHistoryStore.sessionMatchesWorkspace(session, wsRoot))
      .map((session) => ({
        id: session.id,
        title: typeof session.title === 'string' ? session.title.trim() : '',
        mode: typeof session.toolPermissionMode === 'string' ? session.toolPermissionMode : null,
      }));
  }

  /**
   * Which execution tools the model is offered, and what the sandbox can do
   * (#357). The mode pill turns amber when "Auto" would run them unisolated.
   * Detection only runs when one of them is on — as for the settings — and
   * is not waited for: the self-test can take seconds, and the pill should
   * not hang on it. Once it is known, `onSandboxDetected` says so.
   */
  async function describeExecutionTools() {
    /** @type {string[]} */
    let disabledTools = [];
    try {
      const prefs = await uiPrefsStore.readUIPrefs();
      // The open folder's effective set (#1581): an execution tool switched
      // on only in another workspace does not count here.
      disabledTools = effectiveDisabledToolNames(prefs, getActiveWorkspaceRoot());
    } catch {
      disabledTools = [];
    }
    /** @type {string[]} */
    const active = [];
    if (pythonRunner.isAvailable() && !disabledTools.includes('run_python')) active.push('run_python');
    if (shellRunner.isAvailable() && !disabledTools.includes('shell_execute')) active.push('shell_execute');
    const sandbox = sandboxService.describe();
    if (active.length > 0 && (sandbox.status === 'unknown' || sandbox.status === 'testing')) {
      void sandboxService.detect().then(() => onSandboxDetected(), () => {});
    }
    return { active, sandbox };
  }

  /**
   * Every folder Snotra has worked in (#1119): the recent folders, the last
   * one, and the folders of the stored chats. They keep their sandbox setting
   * when new workspaces start without the sandbox.
   */
  async function listKnownWorkspaces() {
    /** @type {Set<string>} */
    const roots = new Set();
    /** @param {unknown} value */
    const add = (value) => {
      if (typeof value === 'string' && value) roots.add(value);
    };
    try {
      for (const entry of (await workspaceFolderStore?.getValidatedFolderHistory?.()) || []) add(entry);
      add(await workspaceFolderStore?.getValidatedLastFolder?.());
    } catch {
      /* the chats below still count */
    }
    try {
      for (const session of (await chatHistoryStore.listSessions()) || []) add(session?.workspaceRoot);
    } catch {
      /* what was found so far counts */
    }
    return [...roots];
  }

  /**
   * Whether a workspace listed on Tools › Security is still a folder (#1119).
   *
   * @param {unknown} root
   */
  async function folderExists(root) {
    if (!fs || typeof root !== 'string' || !root) return true;
    try {
      return (await fs.stat(root)).isDirectory();
    } catch {
      // Gone, or no longer a folder: the page lists it as missing.
      return false;
    }
  }

  return { describeChats, describeTools, describeMcpContextCosts, describeWorkspaceChats, describeExecutionTools, listKnownWorkspaces, folderExists };
}

module.exports = { createSecurityPageData };
