import contracts from '../generated/contracts.js';
import { t, tPlural } from '../i18n.js';
import { basenameOf } from './nativePath.js';
import { settingsMenuPath } from './settings-pages.js';
import { describeConnection } from './mcp-connection-view.js';
import { tildePath } from './program-allowance-view.js';

const {
  CONFIG_SKILL_STATES,
  CONFIG_TOOL_GROUPS,
  ITEM_SCOPES,
  MEMORY_SCOPES,
  PROGRAM_FILE_STATES,
  SKILL_SOURCES,
  TOOL_OFFER_REASONS,
  TOOL_PERMISSION_MODE_LABEL_KEYS,
  TOOL_SETUPS,
  TOOL_EXECUTION_KINDS,
  WORKSPACE_SCOPE_CHOICES,
  WORKSPACE_SCOPE_KINDS,
  programName,
  toolSettingsPlace,
} = contracts;

/**
 * What the workspace page shows (#1579), worked out from today's settings —
 * nothing on the page is stored anywhere of its own. Kept apart from the DOM
 * so that wording, scope and state can be tested without it.
 *
 * Every row says where it applies: *Everywhere* (`everywhere`) for what
 * holds in every workspace, *Only here* (`here`) for what belongs to this
 * one, and *Off here* (`offHere`) for a base-kit item this workspace leaves
 * out (#1581). What is keyed by the folder — the sandbox, hosts, programs
 * and folders granted for it, its default mode, phone access, its own
 * skills, rules, memory and `AGENTS.md` — is *Only here*; tools, MCP servers
 * and the user's skills say what main reports for them.
 *
 * `sources` holds what main answered, one entry per question; a question
 * that failed is `null`, and the area it feeds says that part could not be
 * read instead of claiming it is empty.
 */

/** The five areas, in the order of the concept (decision 1). */
export const WORKSPACE_AREAS = Object.freeze(['data', 'tools', 'knowledge', 'connections', 'mode']);

/** The built-in groups, in the order of the chat's indicator. */
const BUILT_IN_GROUPS = [
  CONFIG_TOOL_GROUPS.READ,
  CONFIG_TOOL_GROUPS.WRITE,
  CONFIG_TOOL_GROUPS.EXEC,
  CONFIG_TOOL_GROUPS.WEB,
  CONFIG_TOOL_GROUPS.IMAGE,
  CONFIG_TOOL_GROUPS.OTHER,
];

const GROUP_ICONS = {
  [CONFIG_TOOL_GROUPS.READ]: 'search',
  [CONFIG_TOOL_GROUPS.WRITE]: 'file',
  [CONFIG_TOOL_GROUPS.EXEC]: 'term',
  [CONFIG_TOOL_GROUPS.WEB]: 'globe',
  [CONFIG_TOOL_GROUPS.IMAGE]: 'image',
  [CONFIG_TOOL_GROUPS.OTHER]: 'wrench',
};

/** Setups a key solves, and setups an installation solves. */
const KEY_SETUPS = new Set([TOOL_SETUPS.WEB_SEARCH, TOOL_SETUPS.IMAGE_GENERATION]);
const INSTALL_SETUPS = new Set([TOOL_SETUPS.PYTHON, TOOL_SETUPS.SHELL]);

/** Where each kind of row is changed today. */
const PLACES = Object.freeze({
  autonomy: { panel: 'security' },
  security: { panel: 'sandbox' },
  sandbox: { panel: 'sandbox', focus: 'sandbox' },
  programs: { panel: 'sandbox', focus: 'programs' },
  python: { panel: 'tools', target: 'heading-python' },
  mcp: { panel: 'tools', target: 'heading-mcp-servers' },
  skills: { panel: 'memory', target: 'knowledge-section-skills' },
  rules: { panel: 'memory', target: 'knowledge-section-rules' },
  agents: { panel: 'memory', target: 'knowledge-section-agents' },
  memory: { panel: 'memory', target: 'knowledge-section-facts' },
  remote: { panel: 'remote' },
});

const list = (value) => (Array.isArray(value) ? value : []);

/**
 * The chip for an item's scope as main reports it (#1581). An item that is
 * off everywhere is switched in the base kit, so its chip says *Everywhere*;
 * no scope reported means the same.
 */
function chipOf(scope) {
  if (scope === 'here' || scope === 'offHere') return scope;
  return 'everywhere';
}

/** One chip for a group of tools: a member left out here shows first, then one added here. */
function groupChip(tools) {
  const scopes = tools.map((tool) => chipOf(tool.scope));
  if (scopes.includes('offHere')) return 'offHere';
  if (scopes.includes('here')) return 'here';
  return 'everywhere';
}

const KNOWN_ITEM_SCOPES = new Set(Object.values(ITEM_SCOPES));

/**
 * What the row menu offers (#1581, #1583): where a tool group, an MCP server
 * or a skill applies in this workspace, changed on the page itself.
 *
 * `members` are the items behind the row, each with the scope main reported
 * (`everywhere`, `here`, `offHere` or `off`). A single item gets the one
 * choice that changes it:
 *
 *  - on everywhere → *Off here*
 *  - left out here → *As everywhere*
 *  - off in the base kit → *On here only*
 *  - added here → *As everywhere*
 *
 * A group row offers every choice one of its members needs, so a group that
 * is partly on can offer two. *Off here* and *As everywhere* take all of the
 * group's tools: the whole group stays out of this workspace, or the whole
 * group follows the base kit again. *On here only* takes only the tools that
 * are off in the base kit, so a tool that is on already is not confirmed a
 * second time. No scope reported means main could not say — no menu then.
 *
 * @param {string} kind  a WORKSPACE_SCOPE_KINDS value
 * @param {Array<{ name?: unknown, scope?: unknown }>} members
 * @returns {{ kind: string, items: Array<{ choice: string, names: string[], label: string, description: string }> } | null}
 */
export function scopeMenuOf(kind, members) {
  const items = list(members).filter((m) => m && typeof m.name === 'string' && m.name);
  if (items.length === 0 || !items.every((m) => KNOWN_ITEM_SCOPES.has(m.scope))) return null;
  const has = (scope) => items.some((m) => m.scope === scope);
  const all = items.map((m) => m.name);
  const group = items.length > 1;
  const out = [];
  if (has(ITEM_SCOPES.OFF)) {
    out.push({
      choice: WORKSPACE_SCOPE_CHOICES.HERE,
      names: items.filter((m) => m.scope === ITEM_SCOPES.OFF).map((m) => m.name),
      label: t('workspacePage.menu.here'),
      description: t(group ? 'workspacePage.menu.here.group' : 'workspacePage.menu.here.desc'),
    });
  }
  if (has(ITEM_SCOPES.EVERYWHERE)) {
    out.push({
      choice: WORKSPACE_SCOPE_CHOICES.OFF_HERE,
      names: all,
      label: t('workspacePage.menu.offHere'),
      description: t(group ? 'workspacePage.menu.offHere.group' : 'workspacePage.menu.offHere.desc'),
    });
  }
  const added = has(ITEM_SCOPES.HERE);
  const leftOut = has(ITEM_SCOPES.OFF_HERE);
  if (added || leftOut) {
    let description = 'workspacePage.menu.inherit.both';
    if (!added) description = 'workspacePage.menu.inherit.backOn';
    else if (!leftOut) description = 'workspacePage.menu.inherit.backOff';
    out.push({ choice: WORKSPACE_SCOPE_CHOICES.INHERIT, names: all, label: t('workspacePage.menu.inherit'), description: t(description) });
  }
  return out.length > 0 ? { kind, items: out } : null;
}

/** The way to a setting: where it opens, and what its button says. */
function linkTo(place, name) {
  if (!place) return null;
  const where = settingsMenuPath(place.panel);
  return {
    panel: place.panel,
    ...(place.target ? { target: place.target } : {}),
    ...(place.focus ? { focus: place.focus } : {}),
    label: t('workspacePage.row.open', { place: where }),
    ariaLabel: t('workspacePage.row.open.label', { name, place: where }),
  };
}

function state(kind, text) {
  return { kind, text };
}

const ON = () => state('on', t('workspacePage.state.on'));
const OFF = () => state('off', t('workspacePage.state.off'));

function row({ id, icon, name, code = false, description = '', scope = null, status, place = null, menu = null }) {
  return { id, icon, name, code, description, scope, state: status, link: linkTo(place, name), menu };
}

// ── Data ────────────────────────────────────────────────────────────────

function folderRows(folders, scope, idPrefix, homeDir) {
  return list(folders)
    .filter((folder) => folder && typeof folder.path === 'string')
    .map((folder) => row({
      id: `${idPrefix}:${folder.path}`,
      icon: folder.file ? 'file' : 'folder',
      name: tildePath(folder.path, homeDir),
      code: true,
      description: t(folder.file ? 'workspacePage.data.file' : 'workspacePage.data.folder'),
      scope,
      status: folder.write
        ? state('on', t('workspacePage.state.readWrite'))
        : state('on', t('workspacePage.state.read')),
      place: PLACES.security,
    }));
}

function describeData({ root, homeDir, workspace, overview }) {
  const rows = [
    row({
      id: 'folder',
      icon: 'folder',
      name: tildePath(root, homeDir),
      code: true,
      description: t('workspacePage.data.root'),
      scope: 'here',
      status: state('on', t('workspacePage.state.readWrite')),
    }),
  ];
  const own = folderRows(workspace?.readFolders, 'here', 'read-here', homeDir);
  const all = folderRows(overview?.global?.readFolders, 'everywhere', 'read-all', homeDir);
  const outside = [...own, ...all];
  const writes = [...list(workspace?.readFolders), ...list(overview?.global?.readFolders)].filter((f) => f?.write).length;
  const reads = outside.length - writes;
  const parts = [t('workspacePage.data.summary.folder')];
  if (reads > 0) parts.push(tPlural('workspacePage.data.summary.reads', reads));
  if (writes > 0) parts.push(tPlural('workspacePage.data.summary.writes', writes));
  return {
    id: 'data',
    count: rows.length + outside.length,
    summary: parts.join(' · '),
    groups: [
      { label: null, rows },
      ...(outside.length ? [{ label: t('workspacePage.group.outside'), rows: outside }] : []),
    ],
    failed: !overview,
  };
}

// ── Tools ───────────────────────────────────────────────────────────────

function groupStatus(tools) {
  const on = tools.filter((tool) => tool.on).length;
  if (on === tools.length) return { status: ON(), missing: null };
  if (on > 0) return { status: state('partly', t('workspacePage.state.partly', { on, total: tools.length })), missing: null };
  const unset = tools.find((tool) => tool.reason === TOOL_OFFER_REASONS.NOT_CONFIGURED && tool.setup);
  if (unset && KEY_SETUPS.has(unset.setup)) return { status: state('attention', t('workspacePage.state.keyMissing')), missing: unset };
  if (unset && INSTALL_SETUPS.has(unset.setup)) return { status: state('attention', t('workspacePage.state.notFound')), missing: unset };
  return { status: OFF(), missing: unset || null };
}

function builtInRows(config) {
  const tools = list(config?.tools).filter((tool) => tool && tool.group !== CONFIG_TOOL_GROUPS.MCP && !tool.mcpServer);
  const byGroup = new Map();
  for (const tool of tools) {
    const group = BUILT_IN_GROUPS.includes(tool.group) ? tool.group : CONFIG_TOOL_GROUPS.OTHER;
    if (!byGroup.has(group)) byGroup.set(group, []);
    byGroup.get(group).push(tool);
  }
  return BUILT_IN_GROUPS.filter((group) => byGroup.has(group)).map((group) => {
    const members = byGroup.get(group);
    const { status, missing } = groupStatus(members);
    const name = t(`chat.config.group.${group}`);
    return row({
      id: `tools:${group}`,
      icon: GROUP_ICONS[group],
      name,
      description: members.map((tool) => tool.name).join(', '),
      scope: groupChip(members),
      status,
      place: (missing && toolSettingsPlace(missing)) || PLACES.autonomy,
      menu: scopeMenuOf(WORKSPACE_SCOPE_KINDS.TOOLS, members),
    });
  });
}

function mcpRows(catalog, config = null) {
  const connections = list(catalog?.connections);
  const scopes = list(config?.mcpServers);
  return list(catalog?.servers).filter(Boolean).map((server) => {
    const connection = connections.find((entry) => entry?.serverId === server.id) || null;
    // Available here by its own switch and this workspace's scope (#1581);
    // without main's answer, its switch alone.
    const reported = scopes.find((entry) => entry?.id === server.id) || null;
    const available = reported ? reported.available === true : server.enabled === true;
    const scope = chipOf(reported?.scope);
    const status = describeConnection({ ...server, enabled: available }, connection);
    const name = server.label || server.id;
    let shown;
    let description;
    if (!available) {
      shown = OFF();
      description = t(scope === 'offHere' ? 'workspacePage.mcp.offHere' : 'workspacePage.mcp.off');
    } else if (status.kind === 'on') {
      shown = state('on', t('workspacePage.state.connected'));
      description = tPlural('workspacePage.mcp.tools', connection?.toolCount ?? 0);
    } else if (status.kind === 'error') {
      shown = state('attention', t('workspacePage.state.error'));
      description = status.detail || status.text;
    } else {
      shown = state('neutral', status.pending ? status.text : t('workspacePage.state.notConnected'));
      description = t('workspacePage.mcp.lazy');
    }
    return {
      ...row({
        id: `mcp:${server.id}`,
        icon: 'plug',
        name,
        description,
        scope,
        status: shown,
        place: PLACES.mcp,
        menu: reported ? scopeMenuOf(WORKSPACE_SCOPE_KINDS.MCP_SERVERS, [{ name: server.id, scope: reported.scope }]) : null,
      }),
      failedConnection: available && status.kind === 'error',
    };
  });
}

/** The file a program allowance needs, and what kind of file it has to be. */
function programChecks(allowance) {
  const checks = [{ path: allowance.path, needs: allowance.script ? PROGRAM_FILE_STATES.FILE : PROGRAM_FILE_STATES.EXECUTABLE }];
  if (allowance.script?.interpreter) checks.push({ path: allowance.script.interpreter, needs: PROGRAM_FILE_STATES.EXECUTABLE });
  return checks;
}

/** Every path the page asks main about (#1579). */
export function programPathsOf(workspace, overview) {
  const paths = new Set();
  for (const allowance of [...list(workspace?.programs), ...list(overview?.global?.programs)]) {
    if (typeof allowance?.path !== 'string') continue;
    for (const check of programChecks(allowance)) paths.add(check.path);
  }
  return [...paths];
}

function installed(allowance, files) {
  if (!files) return null;
  return programChecks(allowance).every(({ path, needs }) => {
    const found = files[path];
    if (!found) return true; // not asked, not claimed missing
    return needs === PROGRAM_FILE_STATES.FILE ? found !== PROGRAM_FILE_STATES.MISSING : found === PROGRAM_FILE_STATES.EXECUTABLE;
  });
}

function programDescription(allowance) {
  const parts = [];
  const domains = list(allowance.domains);
  if (domains.length) parts.push(t('workspacePage.program.network', { hosts: domains.join(', ') }));
  if (list(allowance.writePaths).length) parts.push(tPlural('workspacePage.program.writes', allowance.writePaths.length));
  if (list(allowance.credentials).length) parts.push(tPlural('workspacePage.program.secrets', allowance.credentials.length));
  return parts.length ? parts.join(' · ') : t('workspacePage.program.nothing');
}

function programRows(workspace, overview, files, homeDir) {
  const make = (allowance, scope) => {
    const ok = installed(allowance, files);
    const name = programName(allowance.path);
    return {
      ...row({
        id: `program-${scope}:${allowance.path}`,
        icon: 'term',
        name,
        code: true,
        description: programDescription(allowance),
        scope,
        status: ok === false
          ? state('attention', t('workspacePage.state.notInstalled'))
          : ok === true ? state('on', t('workspacePage.state.ready')) : state('neutral', t('workspacePage.state.unchecked')),
        place: PLACES.programs,
      }),
      notInstalled: ok === false,
      path: tildePath(allowance.path, homeDir),
    };
  };
  return [
    ...list(workspace?.programs).filter((a) => typeof a?.path === 'string').map((a) => make(a, 'here')),
    ...list(overview?.global?.programs).filter((a) => typeof a?.path === 'string').map((a) => make(a, 'everywhere')),
  ];
}

function pythonRow(python, config = null) {
  if (!python || python.available === false) return null;
  const description = python.found
    ? [python.command, python.version].filter(Boolean).join(' · ')
    : t('workspacePage.python.notFound');
  // On here by the global switch and this workspace's scope (#1581).
  const tool = list(config?.tools).find((entry) => entry?.execution === TOOL_EXECUTION_KINDS.PYTHON) || null;
  const on = tool ? tool.on === true : python.enabled === true;
  let status;
  if (!python.found) status = state('attention', t('workspacePage.state.notFound'));
  else status = on ? state('on', t('workspacePage.state.ready')) : OFF();
  return row({
    id: 'python',
    icon: 'term',
    name: t('workspacePage.python.name'),
    description,
    scope: chipOf(tool?.scope),
    status,
    place: PLACES.python,
  });
}

function describeTools({ config, catalog, python, workspace, overview, files, homeDir }) {
  const builtIn = builtInRows(config);
  const py = pythonRow(python, config);
  const servers = mcpRows(catalog, config);
  const programs = programRows(workspace, overview, files, homeDir);
  const builtInOn = list(config?.tools).filter((tool) => tool?.on && tool.group !== CONFIG_TOOL_GROUPS.MCP && !tool.mcpServer).length;
  const parts = [tPlural('workspacePage.tools.summary.builtIn', builtInOn)];
  if (servers.length) parts.push(tPlural('workspacePage.tools.summary.mcp', servers.length));
  if (programs.length) parts.push(tPlural('workspacePage.tools.summary.programs', programs.length));
  const groups = [];
  const builtInGroup = [...builtIn, ...(py ? [py] : [])];
  if (builtInGroup.length) groups.push({ label: t('workspacePage.group.builtIn'), rows: builtInGroup });
  if (servers.length) groups.push({ label: t('workspacePage.group.mcp'), rows: servers });
  if (programs.length) groups.push({ label: t('toolSecurity.programs'), rows: programs });
  return {
    id: 'tools',
    count: builtInGroup.length + servers.length + programs.length,
    summary: parts.join(' · '),
    groups,
    failed: !config || !catalog || !overview,
  };
}

// ── Knowledge ───────────────────────────────────────────────────────────

function skillRows(config) {
  const skills = list(config?.skills).filter(Boolean);
  const rank = (skill) => (skill.state === CONFIG_SKILL_STATES.ON ? 0 : skill.state === CONFIG_SKILL_STATES.OFF ? 1 : 2);
  return skills
    .map((skill, index) => ({ skill, index }))
    .sort((a, b) => rank(a.skill) - rank(b.skill) || a.index - b.index)
    .map(({ skill }) => {
      let status = OFF();
      if (skill.state === CONFIG_SKILL_STATES.ON) status = ON();
      else if (skill.state === CONFIG_SKILL_STATES.INVALID) status = state('attention', t('workspacePage.state.invalid'));
      return row({
        id: `skill:${skill.name}`,
        icon: 'book',
        name: skill.name,
        code: true,
        description: typeof skill.description === 'string' ? skill.description : '',
        scope: skill.source === SKILL_SOURCES.WORKSPACE_AGENTS ? 'here' : chipOf(skill.scope),
        status,
        place: PLACES.skills,
        // A folder skill belongs to its folder already; a broken one has nothing to switch.
        menu: skill.source === SKILL_SOURCES.WORKSPACE_AGENTS || skill.state === CONFIG_SKILL_STATES.INVALID
          ? null
          : scopeMenuOf(WORKSPACE_SCOPE_KINDS.SKILLS, [skill]),
      });
    });
}

function ruleRows(knowledge) {
  const rows = [];
  for (const level of list(knowledge?.rules)) {
    if (!level || level.available === false) continue;
    // `workspace` is the folder's `.agents/rules/`, `user` the one in the home folder.
    const here = level.level === 'workspace';
    for (const file of list(level.files)) {
      if (!file || file.shadowed) continue;
      const on = level.enabled !== false && file.on !== false;
      rows.push(row({
        id: `rule:${level.level}:${file.name}`,
        icon: 'list',
        name: file.name,
        code: true,
        description: file.description || file.path || '',
        scope: here ? 'here' : 'everywhere',
        status: on ? ON() : OFF(),
        place: PLACES.rules,
      }));
    }
  }
  return rows;
}

function agentsRows(knowledge) {
  const agents = knowledge?.agents;
  if (!agents) return [];
  if (agents.enabled === false) {
    return [row({
      id: 'agents',
      icon: 'file',
      name: 'AGENTS.md',
      code: true,
      description: t('workspacePage.agents.switchedOff'),
      scope: 'everywhere',
      status: OFF(),
      place: PLACES.agents,
    })];
  }
  const files = list(agents.files).filter(Boolean);
  if (files.length === 0) {
    return [row({
      id: 'agents',
      icon: 'file',
      name: 'AGENTS.md',
      code: true,
      description: t('workspacePage.agents.none'),
      scope: null,
      status: state('neutral', t('workspacePage.state.none')),
      place: PLACES.agents,
    })];
  }
  return files.map((file) => row({
    id: `agents:${file.source}`,
    icon: 'file',
    name: file.inFolder ? 'AGENTS.md' : file.path,
    code: true,
    description: t(file.inFolder ? 'workspacePage.agents.inFolder' : 'workspacePage.agents.everywhere'),
    scope: file.inFolder ? 'here' : 'everywhere',
    status: ON(),
    place: PLACES.agents,
  }));
}

function memoryRows(memory) {
  if (!memory || memory.available === false) return [];
  return list(memory.scopes).filter((scope) => scope && scope.path).map((scope) => {
    const here = scope.scope === MEMORY_SCOPES.WORKSPACE;
    const entries = list(scope.entries).length;
    return row({
      id: `memory:${scope.scope}`,
      icon: 'bulb',
      name: t(here ? 'workspacePage.memory.here' : 'workspacePage.memory.everywhere'),
      description: entries > 0 ? tPlural('workspacePage.memory.entries', entries) : t('workspacePage.memory.empty'),
      scope: here ? 'here' : 'everywhere',
      status: scope.enabled === false ? OFF() : ON(),
      place: PLACES.memory,
    });
  });
}

function describeKnowledge({ config, knowledge, memory }) {
  const skills = skillRows(config);
  const rules = ruleRows(knowledge);
  const agents = agentsRows(knowledge);
  const memories = memoryRows(memory);
  const skillsOn = skills.filter((entry) => entry.state.kind === 'on').length;
  const parts = [tPlural('workspacePage.knowledge.summary.skills', skillsOn)];
  if (rules.length) parts.push(tPlural('workspacePage.knowledge.summary.rules', rules.length));
  if (agents.some((entry) => entry.state.kind === 'on')) parts.push('AGENTS.md');
  if (memories.some((entry) => entry.state.kind === 'on')) parts.push(t('workspacePage.knowledge.summary.memory'));
  const groups = [];
  if (skills.length) groups.push({ label: t('workspacePage.group.skills'), rows: skills });
  if (rules.length) groups.push({ label: t('workspacePage.group.rules'), rows: rules });
  if (agents.length || memories.length) groups.push({ label: t('workspacePage.group.instructions'), rows: [...agents, ...memories] });
  return {
    id: 'knowledge',
    count: skills.length + rules.length + agents.length + memories.length,
    summary: parts.join(' · '),
    groups,
    failed: !config || !knowledge || !memory,
  };
}

// ── Connections ─────────────────────────────────────────────────────────

function hostRows(hosts, scope) {
  return list(hosts).filter((host) => typeof host === 'string' && host).map((host) => row({
    id: `host-${scope}:${host}`,
    icon: 'link',
    name: host,
    code: true,
    description: t(scope === 'here' ? 'workspacePage.hosts.here' : 'workspacePage.hosts.everywhere'),
    scope,
    status: state('on', t('workspacePage.state.open')),
    place: PLACES.security,
  }));
}

function readChatsRow(config) {
  // The tool that reads other workspaces' chats (#1569) says so in its row.
  const tool = list(config?.tools).find((entry) => entry?.otherWorkspaces === true);
  if (!tool) return null;
  return row({
    id: 'read-chats',
    icon: 'chat',
    name: t('workspacePage.readChats.name'),
    description: t('workspacePage.readChats.description'),
    scope: chipOf(tool.scope),
    status: tool.on ? ON() : OFF(),
    place: PLACES.autonomy,
  });
}

function describeConnections({ config, workspace, overview }) {
  const hosts = [...hostRows(workspace?.hosts, 'here'), ...hostRows(overview?.global?.hosts, 'everywhere')];
  const chats = readChatsRow(config);
  const parts = [hosts.length ? tPlural('workspacePage.connections.summary.hosts', hosts.length) : t('workspacePage.connections.summary.noHosts')];
  if (chats) parts.push(t(chats.state.kind === 'on' ? 'workspacePage.connections.summary.readsChats' : 'workspacePage.connections.summary.noChats'));
  const groups = [];
  if (hosts.length) groups.push({ label: t('workspacePage.group.hosts'), rows: hosts });
  if (chats) groups.push({ label: t('workspacePage.group.otherWorkspaces'), rows: [chats] });
  return {
    id: 'connections',
    count: hosts.length + (chats ? 1 : 0),
    summary: parts.join(' · '),
    groups,
    failed: !config || !overview,
  };
}

// ── Working mode ────────────────────────────────────────────────────────

function sandboxStatus(workspace, overview) {
  if (overview?.sandbox?.status === 'unavailable' || overview?.platformCapabilities?.executionSandbox === false) {
    return state('warning', t('workspacePage.state.unavailable'));
  }
  if (workspace?.sandboxOff) return state('warning', t('workspacePage.state.notIsolated'));
  return ON();
}

function describeMode({ root, permissions, workspace, overview, releases, developer }) {
  const rows = [];
  const mode = permissions?.workspaceMode;
  const modeKey = mode && TOOL_PERMISSION_MODE_LABEL_KEYS[mode];
  if (modeKey) {
    rows.push(row({
      id: 'mode',
      icon: 'sliders',
      name: t('workspacePage.mode.default'),
      description: t('workspacePage.mode.defaultHint'),
      scope: 'here',
      status: state('value', t(modeKey)),
      place: PLACES.autonomy,
    }));
  }
  const sandbox = overview ? sandboxStatus(workspace, overview) : null;
  if (sandbox) {
    rows.push(row({
      id: 'sandbox',
      icon: 'shield',
      name: t('workspacePage.mode.sandbox'),
      description: t('workspacePage.mode.sandboxHint'),
      scope: 'here',
      status: sandbox,
      place: PLACES.sandbox,
    }));
  }
  let phone = null;
  const released = list(releases?.released).includes(root);
  // Phone access is shown where *Settings › Remote access* is (#1216): in
  // developer mode, with a paired phone, or for a folder already open to it.
  if (releases && releases.available !== false && (developer || releases.paired || released)) {
    phone = row({
      id: 'phone',
      icon: 'phone',
      name: t('workspacePage.mode.phone'),
      description: t(releases.paired ? 'workspacePage.mode.phoneHint' : 'workspacePage.mode.phoneUnpaired'),
      scope: 'here',
      status: released ? ON() : OFF(),
      place: PLACES.remote,
    });
    rows.push(phone);
  }
  const parts = [];
  if (modeKey) parts.push(t(modeKey));
  if (sandbox) {
    parts.push(t(sandbox.kind === 'on' ? 'workspacePage.mode.summary.sandboxOn'
      : workspace?.sandboxOff ? 'workspacePage.mode.summary.sandboxOff' : 'workspacePage.mode.summary.sandboxNone'));
  }
  if (phone) parts.push(t(phone.state.kind === 'on' ? 'workspacePage.mode.summary.phoneOn' : 'workspacePage.mode.summary.phoneOff'));
  return {
    id: 'mode',
    count: rows.length,
    summary: parts.join(' · '),
    groups: rows.length ? [{ label: null, rows }] : [],
    failed: !permissions || !overview,
  };
}

// ── The page ────────────────────────────────────────────────────────────

/** What goes on top: what is set up here but does not work (#1579). */
function describeGaps(areas) {
  const gaps = [];
  for (const area of areas) {
    for (const group of area.groups) {
      for (const entry of group.rows) {
        if (entry.notInstalled) {
          gaps.push({ id: entry.id, text: t('workspacePage.missing.program', { name: entry.name }), detail: entry.path, link: entry.link });
        } else if (entry.failedConnection) {
          gaps.push({ id: entry.id, text: t('workspacePage.missing.mcp', { name: entry.name }), detail: entry.description, link: entry.link });
        }
      }
    }
  }
  return gaps;
}

/**
 * The whole page for the folder `root`.
 *
 * @param {object} sources  main's answers; a failed one is null
 * @param {{ root: string, homeDir?: string }} where
 */
export function describeWorkspacePage(sources, { root, homeDir = '' }) {
  const overview = sources.overview || null;
  const workspace = list(overview?.workspaces).find((ws) => ws?.root === root) || null;
  const context = {
    root,
    homeDir,
    workspace,
    overview,
    config: sources.config || null,
    catalog: sources.catalog || null,
    python: sources.python || null,
    knowledge: sources.knowledge || null,
    memory: sources.memory || null,
    permissions: sources.permissions || null,
    releases: sources.releases || null,
    files: sources.files || null,
    developer: sources.developer === true,
  };
  const areas = [
    describeData(context),
    describeTools(context),
    describeKnowledge(context),
    describeConnections(context),
    describeMode(context),
  ].map((area) => ({ ...area, title: t(`workspacePage.area.${area.id}`) }));
  return {
    name: basenameOf(root) || root,
    path: tildePath(root, homeDir),
    fullPath: root,
    gaps: describeGaps(areas),
    areas,
  };
}

// ── Readiness in the switcher ───────────────────────────────────────────

/**
 * Every program path the switcher asks main about (#1579): the allowances
 * of the workspaces in `roots` and those that hold everywhere, each once.
 */
export function programPathsOfRoots(overview, roots) {
  const wanted = new Set(roots);
  const paths = new Set(programPathsOf(null, overview));
  for (const workspace of list(overview?.workspaces)) {
    if (!wanted.has(workspace?.root)) continue;
    for (const path of programPathsOf(workspace, null)) paths.add(path);
  }
  return [...paths];
}

/**
 * How many things are missing in each workspace of `roots` (#1579): the same
 * count as the list on top of its page — a program allowance whose program
 * is not on this computer, here or everywhere, and an MCP server whose
 * connection failed. An answer that did not come counts nothing as missing,
 * so a failed read never claims a gap.
 *
 * @param {{ overview?: object|null, catalog?: object|null, files?: object|null }} sources
 * @param {string[]} roots
 * @returns {Map<string, number>}
 */
export function countWorkspaceGaps(sources, roots) {
  const overview = sources?.overview || null;
  const files = sources?.files || null;
  const everywhere = mcpRows(sources?.catalog || null).filter((entry) => entry.failedConnection).length
    + programRows(null, overview, files, '').filter((entry) => entry.notInstalled).length;
  const counts = new Map();
  for (const root of roots) {
    const workspace = list(overview?.workspaces).find((ws) => ws?.root === root) || null;
    const here = programRows(workspace, null, files, '').filter((entry) => entry.notInstalled).length;
    counts.set(root, everywhere + here);
  }
  return counts;
}
