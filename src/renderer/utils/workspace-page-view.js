import contracts from '../generated/contracts.js';
import { APP_LOCALES, t, tPlural } from '../i18n.js';
import { basenameOf } from './nativePath.js';
import { settingsMenuPath } from './settings-pages.js';
import { describeConnection } from './mcp-connection-view.js';
import { programLabel, tildePath } from './program-allowance-view.js';
import { describeRule, toolModeOptions } from './tool-approval-view.js';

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
  WORKSPACE_SETTING_KEYS,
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
export const BUILT_IN_GROUPS = [
  CONFIG_TOOL_GROUPS.READ,
  CONFIG_TOOL_GROUPS.WRITE,
  CONFIG_TOOL_GROUPS.EXEC,
  CONFIG_TOOL_GROUPS.WEB,
  CONFIG_TOOL_GROUPS.IMAGE,
  CONFIG_TOOL_GROUPS.OTHER,
];

export const GROUP_ICONS = {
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
  // The variables for every workspace (#1560): All workspaces, on its *Add variable…*.
  environment: { panel: 'sandbox', focus: 'environment' },
  sandbox: { panel: 'sandbox', focus: 'sandbox' },
  programs: { panel: 'sandbox', focus: 'programs' },
  python: { panel: 'tools', target: 'heading-python' },
  // Keys and the interpreter: where a tool that is not set up gets set up.
  setup: { panel: 'tools' },
  mcp: { panel: 'tools', target: 'heading-mcp-servers' },
  skills: { panel: 'memory', target: 'knowledge-section-skills' },
  rules: { panel: 'memory', target: 'knowledge-section-rules' },
  agents: { panel: 'memory', target: 'knowledge-section-agents' },
  memory: { panel: 'memory', target: 'knowledge-section-facts' },
  remote: { panel: 'remote' },
  models: { panel: 'models' },
});

const list = (value) => (Array.isArray(value) ? value : []);

/**
 * What a row menu item does beyond the scope and setting menus of #1581 and
 * #1582 (#1583): the page reads `action` first, then the menu's `kind`.
 */
export const MENU_ACTIONS = Object.freeze({
  /** A tool, MCP server or skill *Only here* switched on in the base kit. */
  PROMOTE_SCOPE: 'promote-scope',
  /** A skill of this folder moved to `~/.snotra/skills` (#764). */
  MOVE_SKILL: 'move-skill',
  /** A host, folder, program or variable of this workspace taken away. */
  REMOVE_GRANT: 'remove-grant',
  /** A host, folder, program or variable of this workspace into the base kit. */
  PROMOTE_GRANT: 'promote-grant',
  /** A program allowance of this workspace in its dialog. */
  EDIT_PROGRAM: 'edit-program',
  /** The mode new chats here start with. */
  MODE: 'mode',
  /** The sandbox of this workspace on or off. */
  SANDBOX: 'sandbox',
  /** This workspace open to the paired phone or closed. */
  PHONE: 'phone',
  /** One of this workspace's allowances or blocks taken away. */
  REMOVE_RULE: 'remove-rule',
  /** An *Add …* entry: an item that is off here, switched on here. */
  ADD_SCOPE: 'add-scope',
  /** An *Add …* entry: a folder outside, to read or to write. */
  ADD_FOLDER: 'add-folder',
  /** An *Add …* entry that leads to where such things are set up. */
  SETTINGS: 'settings',
});

/** The grants a workspace holds of its own, by the key main knows them by (#1583). */
export const GRANT_KINDS = Object.freeze({ HOST: 'host', FOLDER: 'folder', PROGRAM: 'program', ENVIRONMENT: 'environment' });

/** A choice that moves an item into the base kit. */
const PROMOTE_CHOICE = 'promote';

/**
 * The menu of a grant this workspace holds (#1583): *Edit…* for a program,
 * *Remove*, and *Make available everywhere*.
 *
 * @param {string} kind  a GRANT_KINDS value
 * @param {string} key  the host, the path or the variable's name
 * @param {string} removeKey  what *Remove* says it does
 */
function grantItems(kind, key, removeKey) {
  return [
    { choice: 'remove', action: MENU_ACTIONS.REMOVE_GRANT, grant: { kind, key }, label: t('workspacePage.menu.remove'), description: t(removeKey) },
    { choice: PROMOTE_CHOICE, action: MENU_ACTIONS.PROMOTE_GRANT, grant: { kind, key }, label: t('workspacePage.menu.promote'), description: t('workspacePage.menu.promote.desc') },
  ];
}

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
  // What only this workspace has can go into the base kit (#1583).
  if (added) {
    out.push({
      choice: PROMOTE_CHOICE,
      action: MENU_ACTIONS.PROMOTE_SCOPE,
      names: items.filter((m) => m.scope === ITEM_SCOPES.HERE).map((m) => m.name),
      label: t('workspacePage.menu.promote'),
      description: t(group ? 'workspacePage.menu.promote.group' : 'workspacePage.menu.promote.switch'),
    });
  }
  return out.length > 0 ? { kind, items: out } : null;
}

/** The kind of a row menu that sets one of the workspace's own values (#1582). */
export const SETTING_MENU_KIND = 'setting';

/**
 * Where a knowledge switch stands in this workspace (#1582), from the base
 * kit's value and the workspace's own (`null`: as everywhere): the same four
 * scopes the tools have, so its menu reads the same.
 *
 * @param {{ base: boolean, workspace: boolean|null }} view
 */
function switchScopeOf(view) {
  if (view.workspace === false) return ITEM_SCOPES.OFF_HERE;
  if (view.workspace === true) return ITEM_SCOPES.HERE;
  return view.base ? ITEM_SCOPES.EVERYWHERE : ITEM_SCOPES.OFF;
}

/**
 * A knowledge switch as main reports it: `base` the base kit's value,
 * `workspace` this workspace's own. Absent `workspace` means an answer from
 * before #1582 — no menu then, rather than one that cannot be applied.
 *
 * @param {{ enabled?: unknown, workspace?: unknown }|null|undefined} source
 * @returns {{ base: boolean, workspace: boolean|null }|null}
 */
function switchViewOf(source) {
  if (!source || !Object.prototype.hasOwnProperty.call(source, 'workspace')) return null;
  const own = source.workspace;
  if (own !== null && typeof own !== 'boolean') return null;
  return { base: source.enabled !== false, workspace: own };
}

/**
 * The chip of a knowledge row (#1582): what the row is about by nature
 * (`fallback`, e.g. *Only here* for the folder's memory), unless this
 * workspace changed its switch — *Off here* when it left it out, *Only here*
 * when it switched on what is off in the base kit.
 */
function switchChip(view, fallback) {
  if (!view) return fallback;
  if (view.workspace === false) return 'offHere';
  if (view.workspace === true && !view.base) return 'here';
  return fallback;
}

/**
 * The row menu of a knowledge switch (#1582): memory, rules or `AGENTS.md`
 * of this folder, set for this workspace on top of the base kit. The same
 * choices as for a tool: *Off here* for what is on everywhere, *On here
 * only* for what is off in the base kit, *As everywhere* once the workspace
 * has a value of its own.
 *
 * @param {string} key  a WORKSPACE_KNOWLEDGE_KEYS value
 * @param {{ base: boolean, workspace: boolean|null }|null} view
 */
export function switchMenuOf(key, view) {
  if (!view) return null;
  const scope = switchScopeOf(view);
  const items = [];
  if (scope === ITEM_SCOPES.OFF || (scope === ITEM_SCOPES.OFF_HERE && !view.base)) {
    items.push({ choice: WORKSPACE_SCOPE_CHOICES.HERE, key, value: true, label: t('workspacePage.menu.here'), description: t('workspacePage.menu.here.desc') });
  }
  if (scope === ITEM_SCOPES.EVERYWHERE || (scope === ITEM_SCOPES.HERE && view.base)) {
    items.push({ choice: WORKSPACE_SCOPE_CHOICES.OFF_HERE, key, value: false, label: t('workspacePage.menu.offHere'), description: t('workspacePage.menu.offHere.desc') });
  }
  if (view.workspace !== null) {
    let description = 'workspacePage.menu.inherit.both';
    if (view.workspace !== view.base) description = view.base ? 'workspacePage.menu.inherit.backOn' : 'workspacePage.menu.inherit.backOff';
    items.push({ choice: WORKSPACE_SCOPE_CHOICES.INHERIT, key, value: null, label: t('workspacePage.menu.inherit'), description: t(description) });
  }
  return { kind: SETTING_MENU_KIND, items };
}

/** The settings of this workspace as main reports them (#1582), or null. */
function settingsOf(config) {
  const settings = config?.workspaceSettings;
  return settings && typeof settings === 'object' ? settings : null;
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
    .map((folder) => ({
      ...row({
        id: `${idPrefix}:${folder.path}`,
        icon: folder.file ? 'file' : 'folder',
        name: tildePath(folder.path, homeDir),
        code: true,
        description: t(folder.file ? 'workspacePage.data.file' : 'workspacePage.data.folder'),
        scope,
        status: folder.write
          ? state('on', t('workspacePage.state.readWrite'))
          : state('on', t('workspacePage.state.read')),
        // A folder of this workspace is changed here (#1583); one for every workspace in the settings.
        place: scope === 'here' ? null : PLACES.security,
        menu: scope === 'here' ? { kind: GRANT_KINDS.FOLDER, items: grantItems(GRANT_KINDS.FOLDER, folder.path, 'workspacePage.menu.remove.folder') } : null,
      }),
      descriptionTitle: folder.path,
    }));
}

/** *Add folder…* (#1583): a folder outside this one, to read or to write, picked natively by main. */
function folderAddMenu() {
  return [
    { choice: 'add-read', action: MENU_ACTIONS.ADD_FOLDER, write: false, label: t('workspacePage.data.add.read'), description: t('workspacePage.data.add.readDesc') },
    { choice: 'add-write', action: MENU_ACTIONS.ADD_FOLDER, write: true, label: t('workspacePage.data.add.write'), description: t('workspacePage.data.add.writeDesc') },
  ];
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
  const groups = [{ label: null, rows }];
  // Shown empty as well, once the grants could be read: it is where a folder is added (#1583).
  if (overview) {
    groups.push({
      id: 'outside',
      label: t('workspacePage.group.outside'),
      rows: outside,
      empty: t('workspacePage.data.outside.empty'),
      add: { action: ADD_ACTIONS.FOLDER, label: t('workspacePage.data.add'), menu: folderAddMenu() },
    });
  } else if (outside.length) {
    groups.push({ label: t('workspacePage.group.outside'), rows: outside });
  }
  return {
    id: 'data',
    count: rows.length + outside.length,
    summary: parts.join(' · '),
    groups,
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
  // A helper script (#1418) says so, with its interpreter and fingerprint:
  // since #1583 this row is the only place a workspace's own one is shown.
  if (allowance.script && typeof allowance.script.interpreter === 'string') {
    parts.push(`${t('settings.allowances.fact.script')}, ${t('settings.allowances.script.value', {
      interpreter: programLabel(allowance.script.interpreter),
      fingerprint: String(allowance.script.sha256 || '').slice(0, 12),
    })}`);
  }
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
        // A program of this workspace is changed here (#1583); one for every workspace in the settings.
        place: scope === 'here' ? null : PLACES.programs,
        menu: scope === 'here'
          ? {
            kind: GRANT_KINDS.PROGRAM,
            items: [
              { choice: 'edit', action: MENU_ACTIONS.EDIT_PROGRAM, label: t('workspacePage.menu.edit'), description: t('workspacePage.program.menu.editDesc') },
              ...grantItems(GRANT_KINDS.PROGRAM, allowance.path, 'workspacePage.menu.remove.program'),
            ],
          }
          : null,
      }),
      notInstalled: ok === false,
      path: tildePath(allowance.path, homeDir),
      ...(scope === 'here' ? { allowance } : {}),
    };
  };
  return [
    ...list(workspace?.programs).filter((a) => typeof a?.path === 'string').map((a) => make(a, 'here')),
    ...list(overview?.global?.programs).filter((a) => typeof a?.path === 'string').map((a) => make(a, 'everywhere')),
  ];
}

/**
 * The row menu of the Python interpreter (#1582): another interpreter for
 * this workspace, through a small dialog, and back to the base kit's once it
 * has one of its own.
 */
export function interpreterMenuOf(view) {
  if (!view) return null;
  const key = WORKSPACE_SETTING_KEYS.PYTHON_INTERPRETER;
  const own = typeof view.workspace === 'string' && view.workspace !== '';
  const items = [{
    choice: 'interpreter',
    key,
    dialog: 'interpreter',
    label: t(own ? 'workspacePage.python.menu.change' : 'workspacePage.python.menu.other'),
    description: t('workspacePage.python.menu.otherDesc'),
  }];
  if (own) {
    const base = typeof view.base === 'string' ? view.base.trim() : '';
    items.push({
      choice: WORKSPACE_SCOPE_CHOICES.INHERIT,
      key,
      value: null,
      label: t('workspacePage.menu.inherit'),
      description: base ? t('workspacePage.python.menu.inheritPath', { path: base }) : t('workspacePage.python.menu.inheritAuto'),
    });
  }
  return { kind: SETTING_MENU_KIND, items };
}

function pythonRow(python, config = null, homeDir = '') {
  if (!python || python.available === false) return null;
  const view = settingsOf(config)?.pythonInterpreter || null;
  const own = typeof view?.workspace === 'string' && view.workspace !== '' ? view.workspace : null;
  // What this workspace set is shown as typed (`./.venv/bin/python`); what
  // it resolved to is in the tooltip.
  const command = own || (python.command ? tildePath(python.command, homeDir) : '');
  let description;
  if (python.found) description = [command, python.version].filter(Boolean).join(' · ');
  else if (own) description = t('workspacePage.python.startFailed', { path: own });
  else description = t('workspacePage.python.notFound');
  // On here by the global switch and this workspace's scope (#1581).
  const tool = list(config?.tools).find((entry) => entry?.execution === TOOL_EXECUTION_KINDS.PYTHON) || null;
  const on = tool ? tool.on === true : python.enabled === true;
  let status;
  if (!python.found) status = state('attention', t('workspacePage.state.notFound'));
  else status = on ? state('on', t('workspacePage.state.ready')) : OFF();
  // Left out here wins; an interpreter of its own makes the row this workspace's.
  const toolChip = chipOf(tool?.scope);
  return {
    ...row({
      id: 'python',
      icon: 'term',
      name: t('workspacePage.python.name'),
      description,
      scope: toolChip === 'offHere' ? 'offHere' : own ? 'here' : toolChip,
      status,
      place: PLACES.python,
      menu: interpreterMenuOf(view),
    }),
    descriptionTitle: python.command && python.command !== command ? python.command : null,
    interpreter: view ? { current: own || '', base: typeof view.base === 'string' ? view.base : '' } : null,
  };
}

/** The kind of a row menu that edits or removes one of this workspace's environment variables (#1560). */
export const ENVIRONMENT_MENU_KIND = 'environment';

/** What a group's *Add …* opens (#1560; #1583 adds the other areas'). */
export const ADD_ACTIONS = Object.freeze({
  ENVIRONMENT: 'environment',
  FOLDER: 'folder',
  TOOL: 'tool',
  MCP: 'mcp',
  PROGRAM: 'program',
  SKILL: 'skill',
  HOST: 'host',
  RULE: 'rule',
});

/**
 * The entries of an *Add …* menu for tools, MCP servers or skills (#1583):
 * every row that is not on here and that this workspace can switch on — off
 * in the base kit (*On here only*) or left out here (*As everywhere*) — in
 * the order of the rows, then the way to where more are set up.
 *
 * @param {Array<object>} rows  the group's rows
 * @param {{ label: string, description: string, link: object|null }} setup
 */
export function addMenuOf(rows, setup) {
  const items = [];
  for (const entry of rows) {
    if (!entry?.menu || entry.state?.kind === 'on') continue;
    const on = entry.menu.items.find((item) => item.choice === WORKSPACE_SCOPE_CHOICES.HERE)
      || (entry.scope === 'offHere' ? entry.menu.items.find((item) => item.choice === WORKSPACE_SCOPE_CHOICES.INHERIT) : null);
    if (!on) continue;
    items.push({
      choice: `add:${entry.id}`,
      action: MENU_ACTIONS.ADD_SCOPE,
      kind: entry.menu.kind,
      names: on.names,
      scope: on.choice,
      row: entry.id,
      icon: entry.icon || null,
      label: entry.name,
      labelCode: entry.code === true,
      description: on.description,
    });
  }
  if (setup?.link) {
    // Set off from what is switched on here: this one leads away, into the settings.
    items.push({ choice: 'settings', action: MENU_ACTIONS.SETTINGS, link: setup.link, label: setup.label, description: setup.description, separated: items.length > 0 });
  }
  return items;
}

/**
 * The row menu of one of the workspace's own variables (#1560): *Edit…*
 * through the small dialog, and *Remove*. Removing one that replaces a value
 * for all workspaces brings that value back, and says so.
 */
export function environmentMenuOf(entry, replaced) {
  return {
    kind: ENVIRONMENT_MENU_KIND,
    items: [
      { choice: 'edit', dialog: 'environment', label: t('workspacePage.env.menu.edit'), description: t('workspacePage.env.menu.editDesc') },
      {
        choice: 'remove',
        name: entry.name,
        label: t('workspacePage.env.menu.remove'),
        description: t(replaced ? 'workspacePage.env.menu.removeBack' : 'workspacePage.env.menu.removeDesc'),
      },
      // Into the base kit (#1583): every workspace starts with it.
      {
        choice: PROMOTE_CHOICE,
        action: MENU_ACTIONS.PROMOTE_GRANT,
        grant: { kind: GRANT_KINDS.ENVIRONMENT, key: entry.name },
        label: t('workspacePage.menu.promote'),
        description: t(replaced ? 'workspacePage.env.menu.promoteReplace' : 'workspacePage.menu.promote.desc'),
      },
    ],
  };
}

/**
 * The environment variables of the workspace (#1560): its own (*Only here*,
 * with the row menu) and those for every workspace (*Everywhere*, changed in
 * the settings). Where both set a name, the workspace's row says it replaces
 * the other, and the other says it is replaced here — the run gets the
 * workspace's. A value is shown as typed, cut in the row, whole in the tooltip.
 */
function environmentRows(workspace, overview) {
  const valid = (entry) => entry && typeof entry.name === 'string' && entry.name && typeof entry.value === 'string';
  const own = list(workspace?.environment).filter(valid);
  const base = list(overview?.global?.environment).filter(valid);
  const ownRows = own.map((entry) => {
    const replaced = base.find((other) => other.name === entry.name) || null;
    return {
      ...row({
        id: `env-here:${entry.name}`,
        icon: 'variable',
        name: entry.name,
        code: true,
        description: entry.value,
        scope: 'here',
        status: state('on', t(replaced ? 'workspacePage.env.state.overrides' : 'workspacePage.env.state.set')),
        menu: environmentMenuOf(entry, !!replaced),
      }),
      descriptionCode: true,
      descriptionTitle: replaced ? `${entry.value}\n${t('workspacePage.env.instead', { value: replaced.value })}` : entry.value,
      environment: { name: entry.name, value: entry.value },
    };
  });
  const baseRows = base.map((entry) => {
    const mine = own.find((other) => other.name === entry.name) || null;
    return {
      ...row({
        id: `env-everywhere:${entry.name}`,
        icon: 'variable',
        name: entry.name,
        code: true,
        description: entry.value,
        scope: 'everywhere',
        status: mine ? state('off', t('workspacePage.env.state.overridden')) : state('on', t('workspacePage.env.state.set')),
        place: PLACES.environment,
      }),
      descriptionCode: true,
      descriptionTitle: mine ? `${entry.value}\n${t('workspacePage.env.replacedBy', { value: mine.value })}` : entry.value,
    };
  });
  return [...ownRows, ...baseRows];
}

/** Whether commands run in a sandbox here at all: programs and hosts only mean something then. */
function hasSandbox(overview) {
  return overview?.platformCapabilities?.executionSandbox !== false && overview?.sandbox?.status !== 'unavailable';
}

function describeTools({ config, catalog, python, workspace, overview, files, homeDir }) {
  const builtIn = builtInRows(config);
  const py = pythonRow(python, config, homeDir);
  const servers = mcpRows(catalog, config);
  const programs = programRows(workspace, overview, files, homeDir);
  // The variables can be read only from the security overview.
  const environment = overview ? environmentRows(workspace, overview) : [];
  const builtInOn = list(config?.tools).filter((tool) => tool?.on && tool.group !== CONFIG_TOOL_GROUPS.MCP && !tool.mcpServer).length;
  const parts = [tPlural('workspacePage.tools.summary.builtIn', builtInOn)];
  if (servers.length) parts.push(tPlural('workspacePage.tools.summary.mcp', servers.length));
  if (programs.length) parts.push(tPlural('workspacePage.tools.summary.programs', programs.length));
  if (environment.length) parts.push(tPlural('workspacePage.tools.summary.environment', environment.length));
  const groups = [];
  const builtInGroup = [...builtIn, ...(py ? [py] : [])];
  if (builtInGroup.length) {
    // What is off here can be added; tools without a key are set up in the settings (#1583).
    const menu = addMenuOf(builtIn, {
      label: t('workspacePage.tools.add.setup'),
      description: t('workspacePage.tools.add.setupDesc'),
      link: linkTo(PLACES.setup, t('workspacePage.group.builtIn')),
    });
    groups.push({
      id: 'built-in',
      label: t('workspacePage.group.builtIn'),
      rows: builtInGroup,
      add: { action: ADD_ACTIONS.TOOL, label: t('workspacePage.tools.add'), menu },
    });
  }
  if (catalog) {
    groups.push({
      id: 'mcp',
      label: t('workspacePage.group.mcp'),
      rows: servers,
      empty: t('workspacePage.mcp.empty'),
      add: {
        action: ADD_ACTIONS.MCP,
        label: t('workspacePage.mcp.add'),
        menu: addMenuOf(servers, {
          label: t('workspacePage.mcp.add.setup'),
          description: t('workspacePage.mcp.add.setupDesc'),
          link: linkTo(PLACES.mcp, t('workspacePage.group.mcp')),
        }),
      },
    });
  } else if (servers.length) {
    groups.push({ label: t('workspacePage.group.mcp'), rows: servers });
  }
  if (overview && hasSandbox(overview)) {
    groups.push({
      id: 'programs',
      label: t('toolSecurity.programs'),
      rows: programs,
      empty: t('workspacePage.program.empty'),
      add: { action: ADD_ACTIONS.PROGRAM, label: t('workspacePage.program.add') },
    });
  } else if (programs.length) {
    groups.push({ label: t('toolSecurity.programs'), rows: programs });
  }
  // Shown empty as well: it is where a variable is added (#1560).
  if (overview) {
    groups.push({
      id: 'environment',
      label: t('workspacePage.group.environment'),
      rows: environment,
      empty: t('workspacePage.env.empty'),
      add: { action: ADD_ACTIONS.ENVIRONMENT, label: t('workspacePage.env.add') },
    });
  }
  return {
    id: 'tools',
    count: builtInGroup.length + servers.length + programs.length + environment.length,
    summary: parts.join(' · '),
    groups,
    failed: !config || !catalog || !overview,
  };
}

// ── Knowledge ───────────────────────────────────────────────────────────

/** The menu of a skill row: where it applies, or — for one of this folder — *Make available everywhere*. */
function skillMenuOf(skill) {
  if (skill.state === CONFIG_SKILL_STATES.INVALID) return null;
  if (skill.source !== SKILL_SOURCES.WORKSPACE_AGENTS) return scopeMenuOf(WORKSPACE_SCOPE_KINDS.SKILLS, [skill]);
  return {
    kind: WORKSPACE_SCOPE_KINDS.SKILLS,
    items: [{
      choice: PROMOTE_CHOICE,
      action: MENU_ACTIONS.MOVE_SKILL,
      name: skill.name,
      label: t('workspacePage.menu.promote'),
      description: t('workspacePage.menu.promote.skill'),
    }],
  };
}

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
        // A folder skill belongs to its folder: it can only move to every
        // workspace (#764, #1583). A broken one has nothing to switch.
        menu: skillMenuOf(skill),
      });
    });
}

/** What a level or switch reports as applying here; an older answer only has `enabled`. */
function onHere(source) {
  if (typeof source?.enabledHere === 'boolean') return source.enabledHere;
  return source?.enabled !== false;
}

function ruleRows(knowledge) {
  const rows = [];
  for (const level of list(knowledge?.rules)) {
    if (!level || level.available === false) continue;
    // `workspace` is the folder's `.agents/rules/`, `user` the one in the home folder.
    const here = level.level === 'workspace';
    const levelOn = onHere(level);
    const files = list(level.files).filter((file) => file && !file.shadowed);
    if (here) {
      // The folder's rules as a whole, switched for this workspace (#1582).
      const view = switchViewOf(level);
      rows.push(row({
        id: 'rules:workspace',
        icon: 'list',
        name: t('workspacePage.rules.folder'),
        description: files.length
          ? tPlural('workspacePage.rules.folderCount', files.length, { dir: level.dir || '.agents/rules/' })
          : t('workspacePage.rules.folderNone'),
        scope: switchChip(view, 'here'),
        status: levelOn ? ON() : OFF(),
        place: PLACES.rules,
        menu: switchMenuOf(WORKSPACE_SETTING_KEYS.RULES, view),
      }));
    }
    for (const file of files) {
      const on = levelOn && file.on !== false;
      rows.push({
        ...row({
          id: `rule:${level.level}:${file.name}`,
          icon: 'list',
          name: file.name,
          code: true,
          description: file.description || file.path || '',
          scope: here ? 'here' : 'everywhere',
          status: on ? ON() : OFF(),
          place: PLACES.rules,
        }),
        ruleFile: true,
      });
    }
  }
  return rows;
}

function agentsRows(knowledge) {
  const agents = knowledge?.agents;
  if (!agents) return [];
  // Every AGENTS.md is sent or none (#1582): one switch, on each of its rows.
  const view = switchViewOf(agents);
  const menu = switchMenuOf(WORKSPACE_SETTING_KEYS.PROJECT_INSTRUCTIONS, view);
  if (!onHere(agents)) {
    const leftOut = view?.workspace === false;
    return [row({
      id: 'agents',
      icon: 'file',
      name: 'AGENTS.md',
      code: true,
      description: t(leftOut ? 'workspacePage.agents.switchedOffHere' : 'workspacePage.agents.switchedOff'),
      scope: switchChip(view, 'everywhere'),
      status: OFF(),
      place: PLACES.agents,
      menu,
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
      scope: switchChip(view, null),
      status: state('neutral', t('workspacePage.state.none')),
      place: PLACES.agents,
      menu,
    })];
  }
  return files.map((file) => row({
    id: `agents:${file.source}`,
    icon: 'file',
    name: file.inFolder ? 'AGENTS.md' : file.path,
    code: true,
    description: t(file.inFolder ? 'workspacePage.agents.inFolder' : 'workspacePage.agents.everywhere'),
    scope: switchChip(view, file.inFolder ? 'here' : 'everywhere'),
    status: ON(),
    place: PLACES.agents,
    menu,
  }));
}

function memoryRows(memory) {
  if (!memory || memory.available === false) return [];
  return list(memory.scopes).filter((scope) => scope && scope.path).map((scope) => {
    const here = scope.scope === MEMORY_SCOPES.WORKSPACE;
    const entries = list(scope.entries).length;
    // The folder's memory can be set for this workspace (#1582); yours is global.
    const view = here ? switchViewOf(scope) : null;
    return row({
      id: `memory:${scope.scope}`,
      icon: 'bulb',
      name: t(here ? 'workspacePage.memory.here' : 'workspacePage.memory.everywhere'),
      description: entries > 0 ? tPlural('workspacePage.memory.entries', entries) : t('workspacePage.memory.empty'),
      scope: switchChip(view, here ? 'here' : 'everywhere'),
      status: (here ? onHere(scope) : scope.enabled !== false) ? ON() : OFF(),
      place: PLACES.memory,
      menu: here ? switchMenuOf(WORKSPACE_SETTING_KEYS.MEMORY, view) : null,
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
  const ruleFiles = rules.filter((entry) => entry.ruleFile).length;
  if (ruleFiles) parts.push(tPlural('workspacePage.knowledge.summary.rules', ruleFiles));
  if (agents.some((entry) => entry.state.kind === 'on')) parts.push('AGENTS.md');
  if (memories.some((entry) => entry.state.kind === 'on')) parts.push(t('workspacePage.knowledge.summary.memory'));
  const groups = [];
  if (config) {
    groups.push({
      id: 'skills',
      label: t('workspacePage.group.skills'),
      rows: skills,
      empty: t('workspacePage.skills.empty'),
      add: {
        action: ADD_ACTIONS.SKILL,
        label: t('workspacePage.skills.add'),
        menu: addMenuOf(skills, {
          label: t('workspacePage.skills.add.setup'),
          description: t('workspacePage.skills.add.setupDesc'),
          link: linkTo(PLACES.skills, t('workspacePage.group.skills')),
        }),
      },
    });
  } else if (skills.length) {
    groups.push({ label: t('workspacePage.group.skills'), rows: skills });
  }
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
    // A host of this workspace is changed here (#1583); one for every workspace in the settings.
    place: scope === 'here' ? null : PLACES.security,
    menu: scope === 'here' ? { kind: GRANT_KINDS.HOST, items: grantItems(GRANT_KINDS.HOST, host, 'workspacePage.menu.remove.host') } : null,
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
    description: t(tool.on ? 'workspacePage.readChats.description' : 'workspacePage.readChats.off'),
    scope: chipOf(tool.scope),
    status: tool.on ? ON() : OFF(),
    place: PLACES.autonomy,
    // A Connection (#1582): off in the base kit, on for a workspace that has it.
    menu: scopeMenuOf(WORKSPACE_SCOPE_KINDS.TOOLS, [tool]),
  });
}

function describeConnections({ config, workspace, overview }) {
  const hosts = [...hostRows(workspace?.hosts, 'here'), ...hostRows(overview?.global?.hosts, 'everywhere')];
  const chats = readChatsRow(config);
  const parts = [hosts.length ? tPlural('workspacePage.connections.summary.hosts', hosts.length) : t('workspacePage.connections.summary.noHosts')];
  if (chats) parts.push(t(chats.state.kind === 'on' ? 'workspacePage.connections.summary.readsChats' : 'workspacePage.connections.summary.noChats'));
  const groups = [];
  if (overview && hasSandbox(overview)) {
    groups.push({
      id: 'hosts',
      label: t('workspacePage.group.hosts'),
      rows: hosts,
      empty: t('workspacePage.hosts.empty'),
      add: { action: ADD_ACTIONS.HOST, label: t('workspacePage.hosts.add') },
    });
  } else if (hosts.length) {
    groups.push({ label: t('workspacePage.group.hosts'), rows: hosts });
  }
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

/** The model an entry runs; an entry from an older state only has its label. */
function modelOfPreset(preset, providers) {
  const provider = providers.find((entry) => entry?.id === preset?.providerId);
  return preset?.model || provider?.defaultModel || preset?.label || '';
}

/**
 * How the page names a model entry: as the chat's model picker does (#727) —
 * by its model, and with the entry's name only when another entry runs the
 * same model.
 */
function presetTitle(preset, presets, providers) {
  const model = modelOfPreset(preset, providers);
  const twin = presets.some((other) => other.id !== preset.id && modelOfPreset(other, providers) === model);
  return twin && preset.entryName ? `${model} · ${preset.entryName}` : model;
}

/**
 * The row menu of the default model (#1582): the models that are set up, the
 * one this workspace starts with checked, and *As everywhere* once it has
 * one. A model hidden from the chat's menu is still offered when it is the
 * one in use.
 */
export function modelMenuOf(view, llm) {
  if (!view) return null;
  const key = WORKSPACE_SETTING_KEYS.DEFAULT_MODEL;
  const providers = list(llm?.providers);
  const all = list(llm?.presets).filter((preset) => preset && typeof preset.id === 'string');
  const shown = all.filter((preset) => preset.configured && (preset.menuVisible !== false || preset.id === view.workspace));
  const items = shown.map((preset) => ({
    choice: `model:${preset.id}`,
    key,
    value: preset.id,
    label: presetTitle(preset, shown, providers),
    // Model names are English on purpose, as in the chat's picker.
    labelLang: APP_LOCALES.EN,
    description: typeof preset.entryName === 'string' ? preset.entryName : '',
    checked: preset.id === view.workspace,
  }));
  if (view.workspace) {
    items.push({
      choice: WORKSPACE_SCOPE_CHOICES.INHERIT,
      key,
      value: null,
      label: t('workspacePage.menu.inherit'),
      description: t('workspacePage.model.menu.inherit'),
    });
  }
  return items.length ? { kind: SETTING_MENU_KIND, items } : null;
}

function modelRow(view, llm) {
  if (!view) return null;
  const providers = list(llm?.providers);
  const presets = list(llm?.presets).filter((preset) => preset && typeof preset.id === 'string');
  const titleOf = (id) => {
    const preset = presets.find((entry) => entry.id === id);
    return preset ? presetTitle(preset, presets.filter((entry) => entry.configured), providers) : '';
  };
  const own = typeof view.workspace === 'string' && view.workspace ? view.workspace : null;
  let status;
  let description;
  if (own && view.workspaceUsable === false) {
    // Gone or no longer set up: a new chat takes the last choice instead.
    const name = titleOf(own);
    status = state('attention', t('workspacePage.state.modelGone'));
    description = name ? t('workspacePage.model.gone', { name }) : t('workspacePage.model.goneUnnamed');
  } else if (own) {
    status = state('value', titleOf(own) || own);
    description = t('workspacePage.model.here');
  } else {
    const base = typeof view.base === 'string' && view.base ? titleOf(view.base) : '';
    status = base ? state('value', base) : state('neutral', t('workspacePage.model.noneYet'));
    description = t('workspacePage.model.lastChoice');
  }
  return row({
    id: 'model',
    icon: 'model',
    name: t('workspacePage.mode.model'),
    description,
    scope: own ? 'here' : 'everywhere',
    status,
    place: PLACES.models,
    menu: modelMenuOf(view, llm),
  });
}

/**
 * The menu of the default mode (#1583): the modes to pick from, the one this
 * workspace starts with checked. *Auto* without encrypted storage cannot be
 * stored, so it is not offered.
 */
export function modeMenuOf(permissions) {
  const mode = permissions?.workspaceMode;
  if (!mode || !TOOL_PERMISSION_MODE_LABEL_KEYS[mode]) return null;
  const items = toolModeOptions(permissions, mode)
    .filter((option) => !option.unavailable)
    .map((option) => ({
      choice: `mode:${option.value}`,
      action: MENU_ACTIONS.MODE,
      value: option.value,
      label: option.label,
      description: option.description,
      checked: option.value === mode,
    }));
  return items.length ? { kind: MENU_ACTIONS.MODE, items } : null;
}

/**
 * The menu of the sandbox row (#1583): off here — asked natively by main —
 * or on again. Nothing where there is no sandbox to switch.
 */
export function sandboxMenuOf(workspace, overview) {
  if (!overview || !hasSandbox(overview)) return null;
  const off = workspace?.sandboxOff === true;
  return {
    kind: MENU_ACTIONS.SANDBOX,
    items: [off
      ? { choice: 'sandbox-on', action: MENU_ACTIONS.SANDBOX, value: true, label: t('workspacePage.sandbox.menu.on'), description: t('workspacePage.sandbox.menu.onDesc') }
      : { choice: 'sandbox-off', action: MENU_ACTIONS.SANDBOX, value: false, label: t('workspacePage.sandbox.menu.off'), description: t('workspacePage.sandbox.menu.offDesc') }],
  };
}

/**
 * The menu of phone access (#1583): open to the paired phone — only with
 * one paired and real encryption — or closed again, which always works.
 */
export function phoneMenuOf(releases, released) {
  if (!releases) return null;
  if (released) {
    return { kind: MENU_ACTIONS.PHONE, items: [{ choice: 'phone-close', action: MENU_ACTIONS.PHONE, value: false, label: t('workspacePage.phone.menu.close'), description: t('workspacePage.phone.menu.closeDesc') }] };
  }
  if (releases.available === false || !releases.paired) return null;
  return { kind: MENU_ACTIONS.PHONE, items: [{ choice: 'phone-open', action: MENU_ACTIONS.PHONE, value: true, label: t('workspacePage.phone.menu.open'), description: t('workspacePage.phone.menu.openDesc') }] };
}

function describeMode({ root, permissions, workspace, overview, releases, developer, config, llm }) {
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
      menu: modeMenuOf(permissions),
    }));
  }
  // What a new chat here starts with (#1582), next to the mode it starts in.
  const model = modelRow(settingsOf(config)?.defaultModel || null, llm);
  if (model) rows.push(model);
  const sandbox = overview ? sandboxStatus(workspace, overview) : null;
  if (sandbox) {
    rows.push(row({
      id: 'sandbox',
      icon: 'shield',
      name: t('workspacePage.mode.sandbox'),
      description: t('workspacePage.mode.sandboxHint'),
      scope: 'here',
      status: sandbox,
      menu: sandboxMenuOf(workspace, overview),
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
      // Pairing a phone stays in the settings; this workspace is opened or closed here (#1583).
      place: releases.paired || released ? null : PLACES.remote,
      menu: phoneMenuOf(releases, released),
    });
    rows.push(phone);
  }
  const parts = [];
  if (modeKey) parts.push(t(modeKey));
  if (model?.scope === 'here' && model.state.kind === 'value') parts.push(model.state.text);
  if (sandbox) {
    parts.push(t(sandbox.kind === 'on' ? 'workspacePage.mode.summary.sandboxOn'
      : workspace?.sandboxOff ? 'workspacePage.mode.summary.sandboxOff' : 'workspacePage.mode.summary.sandboxNone'));
  }
  if (phone) parts.push(t(phone.state.kind === 'on' ? 'workspacePage.mode.summary.phoneOn' : 'workspacePage.mode.summary.phoneOff'));
  const groups = rows.length ? [{ label: null, rows }] : [];
  // This workspace's own allowances and blocks (#1583): made and removed
  // here since Settings › Autonomy only holds the ones for every workspace.
  const rules = permissions && root ? permissionRuleRows(permissions.workspaceRules) : [];
  if (permissions && root) {
    groups.push({
      id: 'rules',
      label: t('workspacePage.group.permissionRules'),
      rows: rules,
      empty: t('workspacePage.rules.empty'),
      add: { action: ADD_ACTIONS.RULE, label: t('workspacePage.rules.add') },
    });
    if (rules.length > 0) parts.push(tPlural('workspacePage.mode.summary.rules', rules.length));
  }
  return {
    id: 'mode',
    count: rows.length + rules.length,
    summary: parts.join(' · '),
    groups,
    failed: !permissions || !overview,
  };
}

/** One row per allowance or block of this workspace, with *Remove*. */
function permissionRuleRows(rules) {
  return list(rules).map(describeRule).filter(Boolean).map((rule) => ({
    ...row({
      id: `rule:${rule.id}`,
      icon: rule.effect === 'allow' ? 'check' : 'block',
      name: rule.subject,
      description: rule.patternLabel,
      scope: 'here',
      status: state('value', rule.effectLabel),
      menu: {
        kind: 'rule',
        items: [{
          choice: 'remove',
          action: MENU_ACTIONS.REMOVE_RULE,
          ruleId: rule.id,
          label: t('workspacePage.menu.remove'),
          description: t(rule.effect === 'allow' ? 'workspacePage.rules.removeAllow' : 'workspacePage.rules.removeDeny'),
        }],
      },
    }),
    // A path pattern or a remembered command reads as code, as on Autonomy;
    // "all paths" is words.
    descriptionCode: rule.command === true || rule.pattern !== '**',
  }));
}

// ── The page ────────────────────────────────────────────────────────────

/**
 * What goes on top: what is set up here but does not work (#1579). Each
 * gap leads to where it is changed: the setting, or — for what this
 * workspace holds itself (#1583) — its row on the page.
 */
function describeGaps(areas) {
  const gaps = [];
  for (const area of areas) {
    for (const group of area.groups) {
      for (const entry of group.rows) {
        const way = entry.link ? { link: entry.link } : { row: { id: entry.id, area: area.id, name: entry.name } };
        if (entry.notInstalled) {
          gaps.push({ id: entry.id, text: t('workspacePage.missing.program', { name: entry.name }), detail: entry.path, ...way });
        } else if (entry.failedConnection) {
          gaps.push({ id: entry.id, text: t('workspacePage.missing.mcp', { name: entry.name }), detail: entry.description, ...way });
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
    llm: sources.llm || null,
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
