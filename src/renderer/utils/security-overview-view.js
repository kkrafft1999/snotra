import { t, tPlural, tMessage, getLocale } from '../i18n.js';
import { modeLabel, riskClassLabel, describeRule, revealInvisible } from './tool-approval-view.js';
import { describeSandboxStatus } from './sandbox-status-view.js';
import { describeSandboxLink } from './tool-security-view.js';
import { settingsPageName } from './settings-pages.js';
import { describeConnection } from './mcp-connection-view.js';
import { formatTokensShort } from './token-format.js';
import contracts from '../generated/contracts.js';

const { TOOL_EXTERNAL_SERVICES } = contracts;

/**
 * Texts for Settings › Security (#448, #449). Main has decided every verdict —
 * runs, asks, off, no sandbox — and hands it over in the overview DTO; this
 * module only puts it into words and says which control goes where. Nothing
 * here derives a permission.
 */

/** Catalog segment per risk class, for the class-specific texts. */
const CLASS_KEYS = Object.freeze({
  read: 'read',
  'read-sensitive': 'readSensitive',
  write: 'write',
  delete: 'delete',
  execute: 'execute',
  external: 'external',
});

/** The classes the one-sentence summary speaks about, in its order. */
const SUMMARY_CLASSES = Object.freeze(['read', 'write', 'execute', 'external']);

/**
 * What is set up elsewhere since #449: configuration without a security effect
 * of its own — the interpreter, the search key, the MCP server connections.
 */
export const SECURITY_LINK_TARGETS = Object.freeze({
  python: { panel: 'tools', target: 'heading-python' },
  webSearch: { panel: 'tools', target: 'heading-web-search' },
  mcp: { panel: 'tools', target: 'heading-mcp-servers' },
});

/** The only classes a rule can allow for good (concept §7). */
const ALLOWABLE_CLASSES = Object.freeze(['read', 'write']);

function classKey(riskClass) {
  return CLASS_KEYS[riskClass] || 'read';
}

function joinList(parts) {
  if (parts.length <= 1) return parts.join('');
  try {
    return new Intl.ListFormat(getLocale(), { style: 'long', type: 'conjunction' }).format(parts);
  } catch {
    return parts.join(', ');
  }
}

function rowOf(overview, riskClass) {
  return (overview?.classes || []).find((entry) => entry.riskClass === riskClass) || null;
}

/** "Change under Tools" — the target named by its section in the nav. */
export function linkLabel(key) {
  const target = SECURITY_LINK_TARGETS[key];
  return t(`security.link.${key}`, { place: settingsPageName(target?.panel || 'tools') });
}

/**
 * The header: which folder, the default mode, the chats that differ, and the
 * page in one sentence.
 */
export function describeSecurityHeader(overview) {
  const workspace = overview?.workspace || null;
  const chats = Array.isArray(overview?.chatsWithOtherMode) ? overview.chatsWithOtherMode : [];
  const shown = chats.slice(0, 3).map((chat) =>
    t('security.header.otherChat', {
      title: chat.title || t('chat.title.new'),
      mode: modeLabel(chat.mode),
    })
  );
  return {
    hasWorkspace: !!workspace,
    name: workspace?.name || '',
    root: workspace?.root || '',
    otherChats: shown,
    otherChatsMore: chats.length > shown.length ? tPlural('security.header.otherChats.more', chats.length - shown.length) : '',
    summary: describeSummary(overview),
    context: describeContextTotal(overview?.context),
  };
}

/**
 * What the tools that are on take of every request, as one sentence, and
 * the MCP tools not counted yet (#1219). Empty when nothing is on.
 */
export function describeContextTotal(context) {
  const tokens = Number(context?.tokens) || 0;
  const unknown = Number(context?.unknown) || 0;
  return {
    total: tokens > 0 ? t('security.context.total', { tokens: formatTokensShort(tokens) }) : '',
    unknown: unknown > 0 ? tPlural('security.context.unknown', unknown) : '',
  };
}

/**
 * One tool's context cost (#1219): the short figure that is shown, and the
 * words a screen reader says instead of "tilde". `null` where nothing was
 * measured.
 */
export function describeToolTokens(contextTokens) {
  // Not known yet: an MCP tool remembered by name, whose schema comes with
  // the server's first connection.
  if (contextTokens === null) {
    return { text: t('security.tokens.unknown'), spoken: t('security.tokens.unknownSpoken'), known: false };
  }
  if (typeof contextTokens !== 'number' || !Number.isFinite(contextTokens)) return null;
  const tokens = formatTokensShort(contextTokens);
  return {
    text: t('security.tokens.estimate', { tokens }),
    spoken: t('security.tokens.estimateSpoken', { tokens }),
    known: true,
  };
}

/** "In this workspace, Snotra reads without asking, asks before …". */
export function describeSummary(overview) {
  const clauses = [];
  for (const riskClass of SUMMARY_CLASSES) {
    const row = rowOf(overview, riskClass);
    if (!row) continue;
    let clause = t(`security.summary.${classKey(riskClass)}.${row.status}`);
    if (riskClass === 'execute' && row.status !== 'off') {
      clause += t(row.noSandbox ? 'security.summary.execute.noSandbox' : 'security.summary.execute.sandbox');
    }
    clauses.push(clause);
  }
  if (clauses.length === 0) return '';
  return t(overview?.workspace ? 'security.summary.lead' : 'security.summary.leadNoWorkspace', { clauses: joinList(clauses) });
}

function toolCountLabel(row) {
  if (row.riskClass === 'read-sensitive') return t('security.row.readSensitive.sub');
  const on = row.tools.filter((tool) => tool.state === 'on').length;
  if (on === 0) return t('security.row.noTools');
  const count = tPlural('security.row.toolCount', on);
  // What they take of every request together (#1219).
  const tokens = Number(row.context?.tokens) || 0;
  return tokens > 0 ? `${count} · ${t('security.tokens.estimate', { tokens: formatTokensShort(tokens) })}` : count;
}

function reasonText(row, mode, hasWorkspace) {
  if (row.status === 'off') {
    return t(row.offReason === 'blocked' ? 'security.reason.off.blocked' : 'security.reason.off.noTools');
  }
  if (row.status === 'runs') {
    if (mode === 'auto') return t('security.reason.runs.auto');
    return t(hasWorkspace ? 'security.reason.runs.smart' : 'security.reason.runs.smartNoWorkspace');
  }
  if (mode === 'ask-all') return t('security.reason.asks.askAll');
  return t(`security.reason.asks.${classKey(row.riskClass)}`);
}

/**
 * The quiet line of exceptions under the reason: allowances and remembered
 * commands (only where the mode uses them), session approvals, blocks.
 */
function exceptionParts(row, allowancesApply, keptHosts = 0) {
  const parts = [];
  // Hosts kept open for the workspace (#946) hold in every mode.
  if (row.riskClass === 'execute' && keptHosts > 0) parts.push(tPlural('security.except.hosts', keptHosts));
  if (allowancesApply && row.status !== 'off') {
    if (row.allowRules.length > 0 && row.allowRules.length <= 2) {
      for (const rule of row.allowRules) parts.push(t('security.except.allow', { pattern: rule.pathPattern }));
    } else if (row.allowRules.length > 2) {
      parts.push(tPlural('security.except.allowCount', row.allowRules.length));
    }
    if (row.commandRules.length > 0) parts.push(tPlural('security.except.commands', row.commandRules.length));
  }
  if (row.sessionGrants.length > 0 && row.status !== 'off') {
    parts.push(tPlural('security.except.grants', row.sessionGrants.length));
  }
  const blocks = row.denyRules.filter((rule) => rule.pathPattern !== '**' || rule.tool);
  if (blocks.length > 0 && blocks.length <= 2 && row.offReason !== 'blocked') {
    for (const rule of blocks) {
      parts.push(rule.tool
        ? t('security.except.denyTool', { tool: rule.tool, pattern: rule.pathPattern })
        : t('security.except.deny', { pattern: rule.pathPattern }));
    }
  } else if (blocks.length > 2) {
    parts.push(tPlural('security.except.denyCount', blocks.length));
  }
  return parts;
}

function scopeLabel(scope) {
  return t(scope === 'workspace' ? 'security.scope.workspace' : 'security.scope.global');
}

/**
 * One tool of a row. Its switch sits in the row of its own class; a row that
 * shows it only because a call can turn into this class names that row. The
 * execution tools are switched by their execution switch (a slot), so they
 * are no items here.
 */
function toolItem(tool, row) {
  const ownRow = tool.mcpServer ? 'external' : tool.riskClasses[0];
  const switchable = ownRow === row.riskClass;
  let tag = scopeLabel('global');
  let muted = false;
  if (tool.blocked) {
    tag = t('security.tool.blocked');
    muted = true;
  } else if (tool.state === 'unavailable') {
    tag = t('security.tool.unavailable');
    muted = true;
  } else if (tool.state === 'disabled') {
    tag = t('security.tool.disabled');
    muted = true;
  }
  if (!switchable) {
    tag = t('security.tool.switchedIn', { row: riskClassLabel(ownRow) });
    muted = tool.state !== 'on';
  }
  return {
    name: tool.name,
    label: tool.shortDescription || tool.name,
    tag,
    muted,
    switchable,
    checked: tool.state !== 'disabled',
    // Without its key or server a tool cannot be switched on here; the link
    // under the list goes where it is set up.
    switchDisabled: tool.state === 'unavailable',
    // Shown where it is switched; a row that only lists it leaves it out.
    tokens: switchable ? describeToolTokens(tool.contextTokens) : null,
  };
}

/**
 * The MCP tools of the external row, one group per server with its
 * connection state (#462) — the same words as Settings › MCP. Every
 * configured server gets a group, also one without tools: an off or failed
 * server is exactly what explains a tool that is missing. Tools of a server
 * the catalog does not know (it could not be read) still get their group,
 * without a state.
 */
export function describeMcpGroups(row, mcp) {
  const servers = Array.isArray(mcp?.servers) ? mcp.servers : [];
  const connections = Array.isArray(mcp?.connections) ? mcp.connections : [];
  const mcpTools = row.tools.filter((tool) => tool.mcpServer);
  const serverIdOf = (tool) => tool.mcpServerId || tool.mcpServer;
  const groups = servers.map((server) => {
    const connection = connections.find((entry) => entry.serverId === server.id) || null;
    const status = describeConnection(server, connection);
    return {
      id: server.id,
      name: server.label || server.id,
      status: { kind: status.kind, text: status.text, pending: status.pending === true },
      detail: status.kind === 'error' ? status.detail || '' : '',
      tools: mcpTools.filter((tool) => serverIdOf(tool) === server.id).map((tool) => toolItem(tool, row)),
    };
  });
  const known = new Set(servers.map((server) => server.id));
  for (const tool of mcpTools) {
    const id = serverIdOf(tool);
    if (known.has(id)) continue;
    let group = groups.find((entry) => entry.id === id);
    if (!group) {
      group = { id, name: tool.mcpServer, status: null, detail: '', tools: [] };
      groups.push(group);
    }
    group.tools.push(toolItem(tool, row));
  }
  return groups;
}

/** The cost of the tool that starts this process, or null without a figure. */
function executionToolTokens(row, execution) {
  const tool = row.tools.find((entry) => entry.execution === execution && !entry.mcpServer);
  return tool ? describeToolTokens(tool.contextTokens) : null;
}

function describeMay(row, mcp) {
  const key = classKey(row.riskClass);
  let answer;
  if (row.status === 'off') {
    answer = t(row.offReason === 'blocked' ? 'security.a.may.blocked' : 'security.a.may.no');
  } else if (row.riskClass === 'read-sensitive') {
    // Its path tools are the reading ones, switched in the row above.
    answer = t('security.a.may.readSensitive.note');
  } else {
    answer = t('security.a.may.yes');
  }
  const links = [];
  if (row.riskClass === 'execute') links.push('python');
  if (row.riskClass === 'external') links.push('webSearch', 'mcp');
  const isExecute = row.riskClass === 'execute';
  const isExternal = row.riskClass === 'external';
  let tools = row.tools;
  // The reading tools are switched in the row above; a tool that is
  // sensitive by itself — read_chats, which reads past the folder boundary
  // (#1569) — has no other row, so its switch is here.
  if (row.riskClass === 'read-sensitive') tools = tools.filter((tool) => tool.riskClasses[0] === 'read-sensitive');
  // The execution tools come as their switches (slots), not as items.
  else if (isExecute) tools = tools.filter((tool) => tool.mcpServer);
  // MCP tools are listed under their server instead.
  else if (isExternal) tools = tools.filter((tool) => !tool.mcpServer);
  return {
    question: t(`security.q.may.${key}`),
    answer,
    note: row.riskClass === 'delete'
      ? t('security.a.may.delete.note')
      : row.riskClass === 'read-sensitive' && tools.length > 0 ? t('security.a.may.readSensitive.own') : '',
    execution: isExecute,
    // The execution tools are switched in their own blocks; their cost
    // goes there (#1219).
    // Keyed by the process the tool starts, as the slots are.
    executionTokens: isExecute ? {
      python: executionToolTokens(row, 'python'),
      shell: executionToolTokens(row, 'shell'),
    } : null,
    tools: tools.map((tool) => toolItem(tool, row)),
    mcpGroups: isExternal ? describeMcpGroups(row, mcp) : [],
    links,
  };
}

function describeAsk(row, overview) {
  const mode = overview.defaultMode;
  let answer;
  if (!row.askFirst) {
    answer = t(mode === 'auto' ? 'security.a.ask.auto' : 'security.a.ask.smartRead');
  } else if (mode === 'ask-all') {
    answer = t('security.a.ask.askAll');
  } else {
    answer = t(`security.a.ask.smart.${classKey(row.riskClass)}`);
  }
  const allowances = [
    ...row.allowRules.map((rule) => {
      const view = describeRule(rule);
      return {
        id: rule.id,
        code: rule.pathPattern === '**' ? '' : rule.pathPattern,
        label: rule.tool ? t('security.allow.tool', { tool: rule.tool }) : view?.subject || '',
        tag: scopeLabel(rule.scope),
        scope: rule.scope === 'workspace' ? 'workspace' : 'global',
        removeLabel: t('settings.rules.delete', { rule: view?.text || rule.pathPattern }),
      };
    }),
    // A remembered command and an approval's sentence came from the model;
    // they read as they did on the card (CR-B13-01).
    ...row.commandRules.map((rule) => {
      const command = revealInvisible(rule.command).text;
      return {
        id: rule.id,
        code: command,
        label: '',
        tag: scopeLabel('workspace'),
        scope: 'workspace',
        removeLabel: t('security.command.remove', { command }),
      };
    }),
  ];
  const grants = row.sessionGrants.map((grant) => {
    const text = revealInvisible(tMessage(grant.scope)).text
      || t('settings.grants.fallback', { tool: revealInvisible(grant.tool || '').text });
    return {
      id: grant.id,
      text,
      tag: t(grant.current ? 'security.grant.current' : 'security.grant.background', {
        title: grant.chatTitle || t('chat.title.new'),
      }),
      revokeLabel: t('settings.grants.revokeLabel', { text }),
    };
  });
  const applies = overview.allowancesApply === true;
  return {
    question: t('security.q.ask'),
    answer,
    // Allowances save a question only in "Smart"; in the other modes they are
    // listed with that said, so that nobody reads them as running.
    allowancesHeading: allowances.length > 0 ? t(applies ? 'security.a.ask.allowed' : 'security.a.ask.unused', { mode: modeLabel(mode) }) : '',
    allowances,
    allowancesMuted: !applies,
    grantsHeading: grants.length > 0 ? t('security.a.ask.grants') : '',
    grants,
    // Reading and changing can be allowed for good; the rest only per call.
    addAllowance: ALLOWABLE_CLASSES.includes(row.riskClass)
      ? t('security.rule.addAllow')
      : '',
    // The answers for "Smart" already say how far the other classes can be
    // allowed; only the remembered command is a way of its own.
    onlyOnce: row.riskClass === 'execute' ? t('security.rule.onlyOnce.execute') : '',
  };
}

function blocksOf(row) {
  return row.denyRules.map((rule) => {
    const view = describeRule(rule);
    return {
      id: rule.id,
      code: rule.pathPattern === '**' ? '' : rule.pathPattern,
      label: rule.tool ? t('security.allow.tool', { tool: rule.tool }) : rule.pathPattern === '**' ? t('permissions.rule.allPaths') : '',
      tag: scopeLabel(rule.scope),
      scope: rule.scope === 'workspace' ? 'workspace' : 'global',
      removeLabel: t('settings.rules.delete', { rule: view?.text || rule.pathPattern }),
    };
  });
}

/**
 * The question "What can a command reach?" of the row Execute: since #1119
 * one line with the state of the open folder that leads to Tools › Security,
 * where the sandbox switch, the programs and the hosts live.
 */
function describeExecuteReach(overview) {
  const execution = overview.execution || {};
  return {
    inactive: execution.toolsOn ? '' : t('security.a.where.execute.inactive'),
    link: describeSandboxLink(overview),
  };
}

function externalFact(service, serviceName = null) {
  if (service === TOOL_EXTERNAL_SERVICES.WEB_SEARCH) {
    // The provider the user chose (#1470); Tavily when the overview does not say.
    return t('security.a.where.external.webSearch', { provider: serviceName || 'Tavily' });
  }
  if (service === TOOL_EXTERNAL_SERVICES.FETCH_URL) return t('security.a.where.external.fetchUrl');
  if (service === TOOL_EXTERNAL_SERVICES.IMAGE_GENERATION) return t('security.a.where.external.generateImage');
  return '';
}

function describeExternalReach(row) {
  const facts = [];
  for (const tool of row.tools.filter((entry) => entry.state === 'on' && !entry.blocked)) {
    // Which service a tool reaches is part of its descriptor (#1008).
    const known = tool.mcpServer ? '' : externalFact(tool.externalService, tool.serviceName);
    if (tool.mcpServer) facts.push(t('security.a.where.external.mcp', { server: tool.mcpServer, tool: tool.name }));
    else if (known) facts.push(known);
    else facts.push(t('security.a.where.external.other', { tool: tool.name }));
  }
  return [...new Set(facts)];
}

function describeWhere(row, overview) {
  const key = classKey(row.riskClass);
  const where = {
    question: t(`security.q.where.${key}`),
    answer: '',
    blocksHeading: '',
    blocks: blocksOf(row),
    // Every class can be blocked, on a path or as a whole.
    addBlock: t('security.rule.addDeny'),
  };
  if (where.blocks.length > 0) where.blocksHeading = t('security.a.where.blocks');
  switch (row.riskClass) {
    case 'read':
      where.answer = t(overview.workspace ? 'security.a.where.read' : 'security.a.where.read.noWorkspace');
      break;
    case 'read-sensitive':
      where.answer = t('security.a.where.readSensitive');
      where.sensitive = {
        builtInHeading: t('security.a.where.readSensitive.builtIn'),
        builtIn: [
          ...(overview.sensitive?.builtInNames || []),
          ...(overview.sensitive?.builtInDirectories || []).map((name) => `${name}/`),
        ],
      };
      break;
    case 'write':
      where.answer = t(overview.workspace ? 'security.a.where.write' : 'security.a.where.write.noWorkspace');
      break;
    case 'delete':
      where.answer = t('security.a.where.delete');
      break;
    case 'execute':
      where.execute = describeExecuteReach(overview);
      break;
    case 'external': {
      const facts = describeExternalReach(row);
      where.answer = facts.length > 0 ? t('security.a.where.external') : t('security.a.where.external.none');
      where.facts = facts;
      where.note = t('security.a.where.external.provider');
      break;
    }
    default:
      break;
  }
  return where;
}

/**
 * One row: the closed line and the three questions it opens to. `mcp` is
 * the MCP catalog (servers and their connections), for the external row.
 */
export function describeSecurityRow(row, overview, mcp = null) {
  const pill = {
    runs: { text: t('security.status.runs'), kind: 'runs' },
    asks: { text: t('security.status.asks'), kind: 'asks' },
    off: { text: t('security.status.off'), kind: 'off' },
  }[row.status] || { text: t('security.status.asks'), kind: 'asks' };
  return {
    riskClass: row.riskClass,
    name: riskClassLabel(row.riskClass),
    sub: toolCountLabel(row),
    reason: reasonText(row, overview.defaultMode, !!overview.workspace),
    exceptions: exceptionParts(
      row,
      overview.allowancesApply === true,
      // Kept open for this workspace (#946) or for every one (#1119).
      (Array.isArray(overview.execution?.workspaceHosts) ? overview.execution.workspaceHosts.length : 0)
        + (Array.isArray(overview.execution?.globalHosts) ? overview.execution.globalHosts.length : 0),
    ).join(' · '),
    pill,
    noSandbox: row.noSandbox === true ? t('security.status.noSandbox') : '',
    may: describeMay(row, mcp),
    ask: describeAsk(row, overview),
    where: describeWhere(row, overview),
  };
}
