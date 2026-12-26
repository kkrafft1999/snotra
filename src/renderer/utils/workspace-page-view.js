import contracts from '../generated/contracts.js';
import { APP_LOCALES, t, tPlural } from '../i18n.js';
import { basenameOf } from './nativePath.js';
import { settingsMenuPath } from './settings-pages.js';
import { describeConnection } from './mcp-connection-view.js';
import { REACH_STOPS, reachOf, reachSentence, reachToolGroups, toolsOfServer } from './mcp-reach-view.js';
import { programLabel, tildePath } from './program-allowance-view.js';
import { describeRule, toolModeOptions } from './tool-approval-view.js';
import { attentionOf, describeCell, describeSettingsCell } from './workspace-kind-view.js';
import { kindMarks, kindName, kindSub, toolName } from './workspace-kind-words.js';

const {
  KNOWLEDGE_LIST_TOOLS,
  KNOWLEDGE_REF_KINDS,
  CONFIG_SKILL_STATES,
  CONFIG_TOOL_GROUPS,
  ITEM_SCOPES,
  MEMORY_SCOPES,
  PROGRAM_FILE_STATES,
  SKILL_SOURCES,
  TOOL_OFFER_REASONS,
  TOOL_PERMISSION_MODES,
  TOOL_PERMISSION_MODE_LABEL_KEYS,
  TOOL_SETUPS,
  TOOL_EXECUTION_KINDS,
  WORKSPACE_KINDS,
  WORKSPACE_KIND_COLUMNS,
  WORKSPACE_SCOPE_CHOICES,
  WORKSPACE_SCOPE_KINDS,
  WEB_SEARCH_PROVIDER_NAMES,
  WORKSPACE_SETTING_KEYS,
  furnishingKindOfTool,
  programName,
  toolSettingsPlace,
  workspaceKindOf,
} = contracts;

/**
 * What the workspace page shows (#1579), worked out from today's settings —
 * nothing on the page is stored anywhere of its own. Kept apart from the DOM
 * so that wording, scope and state can be tested without it.
 *
 * Every row says where it applies: *As everywhere* (`everywhere`) for what
 * holds in every workspace, *Only here* (`here`) for what belongs to this
 * one, and *Off here* (`offHere`) for a base-kit item this workspace leaves
 * out (#1581). What is keyed by the folder — the sandbox, hosts, programs
 * and folders granted for it, its default mode, phone access, its own
 * skills, rules, memory and `AGENTS.md` — is *Only here*; tools, MCP servers
 * and the user's skills say what main reports for them.
 *
 * It is sorted by the kinds of the contract (`WORKSPACE_KINDS`, #1681): what
 * goes along with every message, what is fetched on demand, and the settings.
 * A row is plain data — its kind, a name, a description, a state and a menu —
 * so that a search over everything can be built from the same rows.
 *
 * `sources` holds what main answered, one entry per question; a question
 * that failed is `null`, and the kind it feeds says that part could not be
 * read instead of claiming it is empty.
 */

/** The groups the many tools that work on files are summed up in. */
export const FILE_TOOL_GROUPS = [CONFIG_TOOL_GROUPS.READ, CONFIG_TOOL_GROUPS.WRITE, CONFIG_TOOL_GROUPS.OTHER];

/** The name of a group of file tools; "Other" alone says too little among the files. */
export function fileGroupName(group) {
  return t(group === CONFIG_TOOL_GROUPS.OTHER ? 'workspaceKind.files.other' : `chat.config.group.${group}`);
}

/** The group a file tool is shown in. */
export function fileGroupOf(tool) {
  return FILE_TOOL_GROUPS.includes(tool.group) ? tool.group : CONFIG_TOOL_GROUPS.OTHER;
}

/** The kind a built-in tool belongs to; one that reaches other folders' chats says so itself (#1569). */
export function kindOfTool(tool) {
  return workspaceKindOf(tool.otherWorkspaces === true ? 'chats' : furnishingKindOfTool(tool.name));
}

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
  webSearch: { panel: 'tools', target: 'heading-web-search' },
  images: { panel: 'tools', target: 'heading-image-generation' },
  mcp: { panel: 'tools', target: 'heading-mcp-servers' },
  skills: { panel: 'memory', target: 'knowledge-section-skills' },
  rules: { panel: 'memory', target: 'knowledge-section-rules' },
  agents: { panel: 'memory', target: 'knowledge-section-agents' },
  memory: { panel: 'memory', target: 'knowledge-section-facts' },
  remote: { panel: 'remote' },
  models: { panel: 'models' },
});

/** The skills a user can open and change (#1691): those that do not come with the app. */
const OWN_SKILL_SOURCES = new Set([SKILL_SOURCES.WORKSPACE_AGENTS, SKILL_SOURCES.USER_SNOTRA, SKILL_SOURCES.USER_AGENTS]);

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

/** Back to what holds everywhere: *As everywhere*, and for an MCP server the one that keeps *Read only* (#1685). */
export function isBackItem(item) {
  return item?.choice === WORKSPACE_SCOPE_CHOICES.INHERIT || item?.choice === WORKSPACE_SCOPE_CHOICES.FOLLOW;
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
 * @param {{ canLeaveOut?: boolean }} [options]  `false` where *Off here* would
 *   only be a second way to the same end: each rule has its own switch, and
 *   what a memory should not say is deleted in its list (#1691). A value stored
 *   earlier keeps its way back
 */
export function switchMenuOf(key, view, { canLeaveOut = true } = {}) {
  if (!view) return null;
  const scope = switchScopeOf(view);
  const items = [];
  if (scope === ITEM_SCOPES.OFF || (scope === ITEM_SCOPES.OFF_HERE && !view.base)) {
    items.push({ choice: WORKSPACE_SCOPE_CHOICES.HERE, key, value: true, label: t('workspacePage.menu.here'), description: t('workspacePage.menu.here.desc') });
  }
  if (canLeaveOut && (scope === ITEM_SCOPES.EVERYWHERE || (scope === ITEM_SCOPES.HERE && view.base))) {
    items.push({ choice: WORKSPACE_SCOPE_CHOICES.OFF_HERE, key, value: false, label: t('workspacePage.menu.offHere'), description: t('workspacePage.menu.offHere.desc') });
  }
  if (view.workspace !== null) {
    let description = 'workspacePage.menu.inherit.both';
    if (view.workspace !== view.base) description = view.base ? 'workspacePage.menu.inherit.backOn' : 'workspacePage.menu.inherit.backOff';
    items.push({ choice: WORKSPACE_SCOPE_CHOICES.INHERIT, key, value: null, label: t('workspacePage.menu.inherit'), description: t(description) });
  }
  return items.length > 0 ? { kind: SETTING_MENU_KIND, items } : null;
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

/**
 * One row. `symbol` is the furnishing symbol of the thing, `icon` a plain sign
 * where there is none. `differs` says that this workspace has it to itself or
 * leaves it out; a row whose chip alone does not tell says it.
 */
function row({ id, symbol = null, icon = null, name, code = false, description = '', scope = null, status, place = null, menu = null, differs }) {
  const own = scope === 'offHere' || (scope === 'here' && status.kind !== 'off');
  return {
    id, symbol, icon, name, code, description, scope, state: status, link: linkTo(place, name), menu, differs: differs ?? own,
  };
}

/** A row whose name opens its file in the preview (#1691); without a source there is no file to name. */
const withFile = (file, options) => (file?.source ? { ...row(options), file } : row(options));

/** What a workspace has a value of its own for: *Only here* once it is not the one every workspace starts with. */
const ownScope = (differs) => (differs ? 'here' : 'everywhere');

// ── Files ───────────────────────────────────────────────────────────────

function folderRows(folders, scope, idPrefix, homeDir) {
  return list(folders)
    .filter((folder) => folder && typeof folder.path === 'string')
    .map((folder) => ({
      ...row({
        id: `${idPrefix}:${folder.path}`,
        symbol: folder.file ? 'files' : 'folder',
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

/** What of a line's list needs a look, in words; empty where nothing does. */
function alertOf(rows) {
  const attention = attentionOf(rows);
  return attention?.broken ? attention.text : '';
}

/**
 * A line of the sidebar that opens a list of what the workspace may reach
 * (#1691); it says so where the list's tools are different here.
 */
function reachLine(kind, source, { symbol, name, count = null, members = [], alert = '' }) {
  const status = members.length ? groupStatus(members).status : ON();
  const line = listLine(row({ id: `${kind}:${source}`, symbol, name: '', status, place: PLACES.security }), kind, source, name, count, alert);
  const chip = members.length ? groupChip(members) : 'everywhere';
  return { ...line, ...(chip === 'everywhere' ? {} : { scope: chip, differs: true }), pinned: true };
}

/**
 * The lines of the images or the chats: one for each tool of the
 * kind, and none where the tool is not there.
 */
function toolLines(config, kind, ref) {
  const tools = toolsOf(config, kind);
  return Object.entries(KNOWLEDGE_LIST_TOOLS[ref]).flatMap(([source, name]) => {
    const members = tools.filter((tool) => tool.name === name);
    return members.length ? [reachLine(ref, source, { symbol: kind, name: t(`fileView.${ref}.line.${source}`), members })] : [];
  });
}

/**
 * The two lines of the MCP servers: those this workspace uses, and those every
 * one does. A server that could not be reached is said with the first: that is
 * where it is used.
 */
function mcpLines(servers) {
  const { MCP } = KNOWLEDGE_REF_KINDS;
  const line = (source, on, alert = '') => ({
    ...reachLine(MCP, source, { symbol: 'mcp', name: t(`fileView.mcp.line.${source}`), count: on.length, alert }),
    state: servers.length === 0 || on.length > 0 ? ON() : OFF(),
  });
  const here = servers.filter((server) => server.available);
  const own = line('workspace', here, alertOf(servers));
  const offHere = servers.filter((server) => server.scope === 'offHere');
  return [
    offHere.length && here.length
      ? { ...own, state: state('partly', t('fileView.mcp.offHere', { names: offHere.map((server) => server.name).join(', ') })), differs: true }
      : { ...own, differs: offHere.length > 0 || here.some((server) => server.scope === 'here' || server.differs) },
    line('user', servers.filter((server) => server.enabled)),
  ];
}

/** The two lines of the files: what this workspace may use, and what every one may. */
function folderLines({ workspace, overview, config }) {
  const count = (folders) => list(folders).filter((folder) => typeof folder?.path === 'string').length;
  const { FOLDERS } = KNOWLEDGE_REF_KINDS;
  const tools = toolsOf(config, 'files');
  const offHere = FILE_TOOL_GROUPS.filter((group) => tools.some((tool) => fileGroupOf(tool) === group && chipOf(tool.scope) === 'offHere'));
  // The folder itself is one of them, always.
  const own = reachLine(FOLDERS, 'workspace', { symbol: 'folder', name: t('fileView.folders.line.workspace'), count: 1 + count(workspace?.readFolders) });
  return [
    // The line counts folders; tools left out here are named, not counted into it.
    offHere.length
      ? { ...own, state: state('partly', t('fileView.folders.tools.offHere', { names: offHere.map(fileGroupName).join(', ') })), differs: true }
      : own,
    reachLine(FOLDERS, 'user', { symbol: 'files', name: t('fileView.folders.line.user'), count: count(overview?.global?.readFolders) }),
  ];
}

/** Whether a tool is on in the base kit, whatever this workspace does with it. */
const onEverywhere = (tool) => tool.scope !== 'off' && tool.scope !== 'here';

/**
 * The two lines of the commands: what runs them in this workspace, and in
 * every one. Python and the shell share a line, as they share its list. A
 * missing interpreter is said once, where it is set.
 */
function commandLines({ config, workspace, overview, programs, python }) {
  const { COMMANDS } = KNOWLEDGE_REF_KINDS;
  const tools = toolsOf(config, 'shell');
  const count = (grants) => (overview ? ['environment', 'programs', 'hosts'].reduce((sum, key) => sum + list(grants?.[key]).length, 0) : null);
  const pythonHere = python?.scope === 'here' || tools.some((tool) => tool.execution === TOOL_EXECUTION_KINDS.PYTHON && !onEverywhere(tool));
  const line = (source, grants, more = {}) => {
    const here = source === 'workspace';
    const alert = alertOf([...(python && pythonHere === here ? [python] : []), ...programs.filter((entry) => (entry.scope === 'here') === here)]);
    return reachLine(COMMANDS, source, { symbol: 'shell', name: t(`fileView.commands.line.${source}`), count: count(grants), alert, ...more });
  };
  // Switched on but not found is the alert's to say, not a second badge.
  const isOn = (tool) => tool.on || groupStatus([tool]).status.kind === 'attention';
  const own = line('workspace', workspace, { members: tools });
  const everywhere = line('user', overview?.global);
  const offHere = tools.filter((tool) => chipOf(tool.scope) === 'offHere');
  const partly = offHere.length > 0 && tools.some(isOn);
  return [
    // One of the two left out here is named; the line itself is off only when both are.
    partly
      ? { ...own, state: state('partly', t('fileView.commands.offHere', { names: offHere.map((tool) => t(`fileView.commands.tool.${tool.execution}`)).join(', ') })), scope: null, differs: true }
      : { ...own, state: tools.length === 0 || tools.some(isOn) ? ON() : OFF() },
    { ...everywhere, state: tools.length === 0 || tools.some(onEverywhere) ? ON() : OFF() },
  ];
}

function describeFiles({ root, homeDir, workspace, overview, config }) {
  const folder = {
    ...row({
      id: 'folder',
      symbol: 'folder',
      name: tildePath(root, homeDir),
      code: true,
      description: t('workspacePage.data.root'),
      status: state('on', t('workspacePage.state.readWrite')),
    }),
    pinned: true,
  };
  const outside = [
    ...folderRows(workspace?.readFolders, 'here', 'read-here', homeDir),
    ...folderRows(overview?.global?.readFolders, 'everywhere', 'read-all', homeDir),
  ];
  const sections = [{
    id: 'this-folder', fixed: true, label: t('workspacePage.group.thisFolder'), rows: [folder, ...fileToolRows(config)],
    panelRows: folderLines({ workspace, overview, config }),
  }];
  // Shown empty as well, once the grants could be read: it is where a folder is added (#1583).
  if (overview) {
    sections.push({
      id: 'outside',
      panelHidden: true,
      label: t('workspacePage.group.outside'),
      rows: outside,
      empty: t('workspacePage.data.outside.empty'),
      add: { action: ADD_ACTIONS.FOLDER, label: t('workspacePage.data.add'), menu: folderAddMenu() },
    });
  }
  return { sections, failed: !overview || !config };
}

// ── Built-in tools ──────────────────────────────────────────────────────

function groupStatus(tools) {
  const on = tools.filter((tool) => tool.on).length;
  if (on === tools.length) return { status: ON(), missing: null };
  if (on > 0) return { status: state('partly', t('workspacePage.state.partly', { on, total: tools.length })), missing: null };
  const unset = tools.find((tool) => tool.reason === TOOL_OFFER_REASONS.NOT_CONFIGURED && tool.setup);
  if (unset && KEY_SETUPS.has(unset.setup)) return { status: state('attention', t('workspacePage.state.keyMissing')), missing: unset };
  if (unset && INSTALL_SETUPS.has(unset.setup)) return { status: state('attention', t('workspacePage.state.notFound')), missing: unset };
  return { status: OFF(), missing: unset || null };
}

/** The built-in tools of one kind, as main reports them. */
export function toolsOf(config, kind) {
  return list(config?.tools).filter((tool) => tool && typeof tool.name === 'string'
    && tool.group !== CONFIG_TOOL_GROUPS.MCP && !tool.mcpServer && kindOfTool(tool) === kind);
}

/** The many tools that work on files, a row per group. */
function fileToolRows(config) {
  const tools = toolsOf(config, 'files');
  return FILE_TOOL_GROUPS.map((group) => [group, tools.filter((tool) => fileGroupOf(tool) === group)])
    .filter(([, members]) => members.length > 0)
    .map(([group, members]) => {
      const { status, missing } = groupStatus(members);
      return {
        ...row({
          id: `tools:${group}`,
          symbol: 'files',
          name: fileGroupName(group),
          description: members.map((tool) => tool.name).join(', '),
          scope: groupChip(members),
          status,
          place: (missing && toolSettingsPlace(missing)) || PLACES.autonomy,
          menu: scopeMenuOf(WORKSPACE_SCOPE_KINDS.TOOLS, members),
        }),
        tool: true,
      };
    });
}

/** Built-in tools in the order of the contract: commands before Python. */
export function inKindOrder(tools) {
  const symbols = WORKSPACE_KINDS.flatMap((kind) => kind.symbols);
  const at = (tool) => symbols.indexOf(furnishingKindOfTool(tool.name));
  return [...tools].sort((a, b) => at(a) - at(b));
}

/** The tools of any other kind: few, so each has a row of its own. */
function toolRows(config, kind) {
  return inKindOrder(toolsOf(config, kind)).map((tool) => {
    if (tool.otherWorkspaces === true) return readChatsRow(tool);
    const { status, missing } = groupStatus([tool]);
    const name = toolName(tool.name);
    return {
      ...row({
        id: `tool:${tool.name}`,
        symbol: furnishingKindOfTool(tool.name),
        name: name || tool.name,
        code: !name,
        description: name ? tool.name : '',
        scope: chipOf(tool.scope),
        status,
        place: (missing && toolSettingsPlace(missing)) || PLACES.autonomy,
        menu: scopeMenuOf(WORKSPACE_SCOPE_KINDS.TOOLS, [tool]),
      }),
      descriptionCode: true,
      tool: true,
      // Waiting for its key: to be set up, not broken.
      unset: status.kind === 'attention',
    };
  });
}

/** *Set up…*: the way to where these tools get their key, their model or their interpreter. */
function setUp(place, name) {
  return { action: ADD_ACTIONS.SET_UP, label: t('workspacePage.tools.setUp'), link: linkTo(place, name) };
}

/** *Images*: a few tools and where they are set up. */
function describeImages({ config }) {
  return {
    sections: [{
      id: 'image', fixed: true, rows: toolRows(config, 'image'), add: config ? setUp(PLACES.images, kindName('image')) : null,
      panelRows: toolLines(config, 'image', KNOWLEDGE_REF_KINDS.IMAGES),
    }],
    failed: !config,
  };
}

/**
 * Which provider the web search asks in this workspace (#1691): the providers
 * that have a key, and *As everywhere* once it has one of its own.
 */
export function searchProviderMenuOf(view) {
  if (!view) return null;
  const key = WORKSPACE_SETTING_KEYS.WEB_SEARCH_PROVIDER;
  const items = Object.entries(WEB_SEARCH_PROVIDER_NAMES)
    .filter(([id]) => view.keys?.[id] === true || id === view.workspace)
    .map(([id, name]) => ({
      choice: `provider:${id}`, key, value: id, label: name, labelLang: APP_LOCALES.EN, description: '', checked: id === view.workspace,
    }));
  if (view.workspace) {
    items.push({
      choice: WORKSPACE_SCOPE_CHOICES.INHERIT,
      key,
      value: null,
      label: t('workspacePage.menu.inherit'),
      description: t('workspacePage.webSearch.inherit', { provider: WEB_SEARCH_PROVIDER_NAMES[view.base] }),
    });
  }
  return items.length ? { kind: SETTING_MENU_KIND, items } : null;
}

function searchProviderRow(view) {
  if (!view) return null;
  const provider = WEB_SEARCH_PROVIDER_NAMES[view.effective];
  return {
    ...row({
      id: 'web-provider',
      symbol: 'web',
      name: t('fileView.web.provider'),
      description: t(view.workspace ? 'workspacePage.webSearch.here' : 'workspacePage.webSearch.everywhere'),
      scope: ownScope(Boolean(view.workspace)),
      status: state('value', provider),
      place: PLACES.webSearch,
      menu: searchProviderMenuOf(view),
    }),
    // Says how the tool above it works, not that there is something: it counts for nothing by itself.
    choiceOnly: true,
    phrase: t('workspacePage.webSearch.phrase', { provider }),
  };
}

/**
 * *Web*: searching, with the provider asked here, and reading pages. In the
 * sidebar it is one line that opens its one list; what is left out of it is
 * named there.
 */
function describeWeb({ config }) {
  const provider = searchProviderRow(settingsOf(config)?.webSearch);
  const tools = toolsOf(config, 'web');
  // With both off the kind itself says so; one of the two is named.
  const offHere = tools.filter((tool) => chipOf(tool.scope) === 'offHere');
  const [part] = offHere.length < tools.length
    ? Object.entries(KNOWLEDGE_LIST_TOOLS[KNOWLEDGE_REF_KINDS.WEB]).filter(([, name]) => offHere.some((tool) => tool.name === name)) : [];
  return {
    sections: [{
      id: 'web', fixed: true, add: config ? setUp(PLACES.webSearch, kindName('web')) : null,
      rows: toolRows(config, 'web').flatMap((entry) => (provider && entry.id === `tool:${KNOWLEDGE_LIST_TOOLS[KNOWLEDGE_REF_KINDS.WEB].search}` ? [entry, provider] : [entry])),
    }],
    opens: { kind: KNOWLEDGE_REF_KINDS.WEB, source: 'workspace', name: '' },
    exception: part ? t(`fileView.web.offHere.${part[0]}`) : '',
    failed: !config,
  };
}


// ── MCP servers ─────────────────────────────────────────────────────────

/** What a server's tools are called, as far as they are known: from the last connection, or as main lists them. */
function toolNamesOf(server, config) {
  const listed = list(config?.tools).filter((tool) => tool?.mcpServer && (tool.mcpServer === server.label || tool.mcpServer === server.id));
  return [...new Set([...list(server.knownTools), ...listed.map((tool) => tool.name)])].filter((name) => typeof name === 'string' && name);
}

/**
 * The menu of a server (#1685): the one every item has, with two differences.
 * On and off go through `follow`, which leaves alone what the user chose about
 * reading; and what the control beside it does already is marked `inControl`
 * and not shown in the menu a second time.
 */
function serverMenuOf(server, { control }) {
  const menu = scopeMenuOf(WORKSPACE_SCOPE_KINDS.MCP_SERVERS, [{ name: server.id, scope: server.scope }]);
  if (!menu) return null;
  const { FOLLOW, HERE, INHERIT, OFF_HERE } = WORKSPACE_SCOPE_CHOICES;
  const items = menu.items.map((item) => {
    const bringsBack = item.choice === HERE || (item.choice === INHERIT && server.scope === ITEM_SCOPES.OFF_HERE);
    return {
      ...item,
      choice: item.choice === INHERIT ? FOLLOW : item.choice,
      ...(bringsBack && server.readOnly ? { description: t('workspacePage.menu.backReadOnly') } : {}),
      ...(control && (item.choice === INHERIT || item.choice === OFF_HERE) ? { inControl: true } : {}),
    };
  });
  return { ...menu, items };
}

/** *Read only* for the field that finds everything (#1685): an item for a server that is off as well. */
function readOnlyItemOf(server) {
  const { HERE, READ_ONLY } = WORKSPACE_SCOPE_CHOICES;
  const off = server.scope === ITEM_SCOPES.OFF;
  return { choice: off ? HERE : READ_ONLY, names: [server.id], ...(off ? { reads: list(server.reads) } : {}) };
}

export function mcpRows(catalog, config = null) {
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
    const control = reachOf(reported);
    const tools = toolsOfServer(config, server.id);
    const readsOnly = reported?.readOnly === true;
    return {
      ...row({
        id: `mcp:${server.id}`,
        symbol: 'mcp',
        name,
        description,
        scope,
        status: shown,
        place: PLACES.mcp,
        menu: reported ? serverMenuOf(reported, { control }) : null,
        // Only its reading tools, where every other workspace has all of them.
        ...(control?.value === REACH_STOPS.READ ? { differs: true } : {}),
      }),
      // How far it reaches here (#1685): the control, what is left, and its tools one by one.
      reach: control ? {
        ...control,
        sentence: reachSentence(reported, tools, { value: control.value, connected: status.kind === 'on' }),
        groups: reachToolGroups(reported, tools),
        count: tools.length,
      } : null,
      readsOnly: readsOnly && control?.value === REACH_STOPS.READ,
      // What the user chose stays while it is off here, and comes back with it.
      keptReadOnly: readsOnly && !available,
      reads: readsOnly ? list(reported.reads) : null,
      /** On in this workspace, and on for every one (#1691). */
      available,
      enabled: server.enabled === true,
      // As main says it: `off` is off for every workspace, which the row's `scope` does not tell.
      itemScope: reported?.scope ?? null,
      serverId: server.id,
      server,
      readOnlyItem: reported ? readOnlyItemOf(reported) : null,
      tools,
      failedConnection: available && status.kind === 'error',
      // Not shown in the row; the search (#1682) finds a server by what its tools are called.
      toolNames: toolNamesOf(server, config),
    };
  });
}

function describeMcp({ catalog, config }) {
  const servers = mcpRows(catalog, config);
  return {
    sections: [{
      id: 'mcp',
      rows: servers,
      panelRows: catalog ? mcpLines(servers) : null,
      empty: t('workspacePage.mcp.empty'),
      add: catalog ? {
        action: ADD_ACTIONS.MCP,
        label: t('workspacePage.mcp.add'),
        menu: addMenuOf(servers, {
          label: t('workspacePage.mcp.add.setup'),
          description: t('workspacePage.mcp.add.setupDesc'),
          link: linkTo(PLACES.mcp, kindName('mcp')),
        }),
      } : null,
    }],
    failed: !catalog,
  };
}

// ── Commands ────────────────────────────────────────────────────────────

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

export function installed(allowance, files) {
  if (!files) return null;
  return programChecks(allowance).every(({ path, needs }) => {
    const found = files[path];
    if (!found) return true; // not asked, not claimed missing
    return needs === PROGRAM_FILE_STATES.FILE ? found !== PROGRAM_FILE_STATES.MISSING : found === PROGRAM_FILE_STATES.EXECUTABLE;
  });
}

export function programDescription(allowance) {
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
        symbol: 'program',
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
  // On here by the global switch and this workspace's scope (#1581), which
  // the tool's own row says and changes.
  const tool = list(config?.tools).find((entry) => entry?.execution === TOOL_EXECUTION_KINDS.PYTHON) || null;
  const on = tool ? tool.on === true : python.enabled === true;
  let status;
  if (!python.found) status = state(on || own ? 'attention' : 'neutral', t('workspacePage.state.notFound'));
  else status = on ? state('on', t('workspacePage.state.ready')) : OFF();
  // An interpreter of its own makes the row this workspace's.
  return {
    ...row({
      id: 'python',
      symbol: 'python',
      name: t('workspacePage.python.name'),
      description,
      scope: ownScope(!!own),
      differs: !!own,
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

/** What a list's *Add …* or *Set up…* opens (#1560, #1583, #1681). */
export const ADD_ACTIONS = Object.freeze({
  ENVIRONMENT: 'environment',
  FOLDER: 'folder',
  SET_UP: 'set-up',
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
      || (entry.scope === 'offHere' ? entry.menu.items.find(isBackItem) : null);
    if (!on) continue;
    items.push({
      choice: `add:${entry.id}`,
      action: MENU_ACTIONS.ADD_SCOPE,
      kind: entry.menu.kind,
      names: on.names,
      scope: on.choice,
      row: entry.id,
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
        symbol: 'env',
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
        symbol: 'env',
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

function hostRows(hosts, scope) {
  return list(hosts).filter((host) => typeof host === 'string' && host).map((host) => row({
    id: `host-${scope}:${host}`,
    symbol: 'host',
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

/** The tools that run commands, and what the user let them reach: programs, hosts, variables. */
function describeCommands({ config, python, workspace, overview, files, homeDir }) {
  const py = pythonRow(python, config, homeDir);
  const programs = programRows(workspace, overview, files, homeDir);
  const hosts = [...hostRows(workspace?.hosts, 'here'), ...hostRows(overview?.global?.hosts, 'everywhere')];
  // Without a sandbox there is nothing to give more room to: nothing to add then.
  const sandboxed = overview && hasSandbox(overview);
  const sections = [{
    id: 'built-in',
    label: t('workspacePage.group.builtIn'),
    fixed: true,
    rows: [...toolRows(config, 'shell'), ...(py ? [py] : [])],
    add: setUp(PLACES.python, t('workspacePage.python.name')),
    panelRows: commandLines({ config, workspace, overview, programs, python: py }),
  }];
  if (sandboxed || programs.length) {
    sections.push({
      id: 'programs',
      panelHidden: true,
      label: t('toolSecurity.programs'),
      rows: programs,
      empty: t('workspacePage.program.empty'),
      add: sandboxed ? { action: ADD_ACTIONS.PROGRAM, label: t('workspacePage.program.add') } : null,
    });
  }
  if (sandboxed || hosts.length) {
    sections.push({
      id: 'hosts',
      panelHidden: true,
      label: t('workspacePage.group.hosts'),
      rows: hosts,
      empty: t('workspacePage.hosts.empty'),
      add: sandboxed ? { action: ADD_ACTIONS.HOST, label: t('workspacePage.hosts.add') } : null,
    });
  }
  // The variables can be read only from the security overview; shown empty
  // as well, since it is where one is added (#1560).
  if (overview) {
    sections.push({
      id: 'environment',
      panelHidden: true,
      label: t('workspacePage.group.environment'),
      rows: environmentRows(workspace, overview),
      empty: t('workspacePage.env.empty'),
      add: { action: ADD_ACTIONS.ENVIRONMENT, label: t('workspacePage.env.add') },
    });
  }
  return { sections, failed: !config || !overview };
}

// ── Facts, rules, procedures, AGENTS.md ─────────────────────────────────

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
      // One that comes with the app is not the user's to change.
      const own = OWN_SKILL_SOURCES.has(skill.source);
      const entry = withFile(own ? { kind: KNOWLEDGE_REF_KINDS.SKILL, source: skill.source, name: skill.name } : null, {
        id: `skill:${skill.name}`,
        symbol: 'skill',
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
      // The sidebar sorts its two lines by it (#1691).
      return { ...entry, source: skill.source };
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
      // The folder's rules as a whole. Each file has its own switch in the
      // list, so they are not left out together here (#1691); the menu is the
      // way back from a choice made earlier, and the way in when the settings
      // leave the rules of every folder out.
      const view = switchViewOf(level);
      const scope = switchChip(view, null);
      rows.push({
        ...row({
          id: 'rules:workspace',
          symbol: 'rules',
          name: t('workspacePage.rules.folder'),
          description: files.length
            ? tPlural('workspacePage.rules.folderCount', files.length, { dir: level.dir || '.agents/rules/' })
            : t('workspacePage.rules.folderNone'),
          scope,
          status: levelOn ? ON() : OFF(),
          place: PLACES.rules,
          menu: switchMenuOf(WORKSPACE_SETTING_KEYS.RULES, view, { canLeaveOut: false }),
          // Switched on only here it is what brings the files in; those are counted.
          differs: scope === 'offHere',
        }),
        pinned: true,
      });
    }
    for (const file of files) {
      const on = levelOn && file.on !== false;
      rows.push(withFile({ kind: KNOWLEDGE_REF_KINDS.RULE, source: file.source, name: file.name }, {
        id: `rule:${level.level}:${file.name}`,
        symbol: 'rules',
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

/** A line of the sidebar that opens the list of one level in the preview. */
function listLine(entry, kind, level, name, count, alert = '') {
  return { ...entry, name, description: '', menu: null, scope: null, differs: false, file: { kind, source: level, name: '' }, count, alert };
}

/**
 * The sidebar's two lines for the rules (#1691): the folder's and the global
 * ones. Each opens its list in the preview.
 */
export function panelRuleRows(rows) {
  const count = (level) => rows.filter((entry) => entry.id.startsWith(`rule:${level}:`)).length;
  const folder = rows.find((entry) => entry.id === 'rules:workspace');
  const global = row({ id: 'rules:user', symbol: 'rules', name: '', scope: null, status: ON(), place: PLACES.rules });
  const kind = KNOWLEDGE_REF_KINDS.RULES;
  return [
    // The folder's line has a menu only where the rules as a whole are off, or were set for this workspace.
    ...(folder ? [{ ...listLine(folder, kind, 'workspace', t('workspacePage.rules.folder'), count('workspace')), menu: folder.menu, scope: folder.scope, differs: folder.differs }] : []),
    { ...listLine(global, kind, 'user', t('workspacePage.rules.global'), count('user')), pinned: true },
  ];
}

/** The same two lines for the skills. */
export function panelSkillRows(rows) {
  const inFolder = (entry) => entry.source === SKILL_SOURCES.WORKSPACE_AGENTS;
  const line = (level, name, skills) => ({
    ...listLine(row({ id: `skills:${level}`, symbol: 'skill', name: '', scope: null, status: ON(), place: PLACES.skills }), KNOWLEDGE_REF_KINDS.SKILLS, level, name, skills.length, alertOf(skills)),
    pinned: true,
  });
  return [
    line('workspace', t('workspacePage.skills.folder'), rows.filter(inFolder)),
    line('user', t('workspacePage.skills.global'), rows.filter((entry) => !inFolder(entry))),
  ];
}

/** The same two lines for the instructions; a file is not a row of its own here. */
export function panelInstructionRows(knowledge) {
  const agents = knowledge?.agents;
  if (!agents) return [];
  const view = switchViewOf(agents);
  const on = onHere(agents);
  const found = list(agents.found);
  const folder = found.filter((file) => file.source === 'workspace-agents').length;
  const line = (level, name, count) => ({
    ...listLine(row({ id: `instructions:${level}`, symbol: 'agents', name: '', status: on ? ON() : OFF(), place: PLACES.agents }),
      KNOWLEDGE_REF_KINDS.INSTRUCTIONS, level, name, count),
    // One switch over all of them, left out in this workspace.
    ...(view?.workspace === false ? { scope: 'offHere', differs: true } : {}),
    pinned: true,
  });
  return [
    line('workspace', t('workspacePage.agents.folder'), folder),
    line('user', t('workspacePage.agents.global'), found.length - folder),
  ];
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
      symbol: 'agents',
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
      symbol: 'agents',
      name: 'AGENTS.md',
      code: true,
      description: t('workspacePage.agents.none'),
      scope: switchChip(view, null),
      status: state('neutral', t('workspacePage.state.none')),
      place: PLACES.agents,
      menu,
    })];
  }
  return files.map((file) => withFile({ kind: KNOWLEDGE_REF_KINDS.AGENTS, source: file.source, name: '' }, {
    id: `agents:${file.source}`,
    symbol: 'agents',
    name: file.inFolder ? 'AGENTS.md' : file.path,
    code: true,
    description: t(file.inFolder ? 'workspacePage.agents.inFolder' : 'workspacePage.agents.everywhere'),
    scope: switchChip(view, file.inFolder ? 'here' : 'everywhere'),
    status: file.on === false ? OFF() : ON(),
    place: PLACES.agents,
    menu,
  }));
}

function memoryRows(memory) {
  if (!memory || memory.available === false) return [];
  return list(memory.scopes).filter((scope) => scope && scope.path).map((scope) => {
    const here = scope.scope === MEMORY_SCOPES.WORKSPACE;
    const entries = list(scope.entries).length;
    // The folder's memory is not left out here: whoever does not want it
    // deletes its entries (#1691). The menu is the way back from a choice made
    // earlier, and the way in when the settings leave every folder's memory out.
    const view = here ? switchViewOf(scope) : null;
    const on = here ? onHere(scope) : scope.enabled !== false;
    return {
      ...row({
        id: `memory:${scope.scope}`,
        symbol: 'memory',
        name: t(here ? 'workspacePage.memory.here' : 'workspacePage.memory.everywhere'),
        description: entries > 0 ? tPlural('workspacePage.memory.entries', entries) : t('workspacePage.memory.empty'),
        // An empty memory of this folder is no difference yet.
        scope: switchChip(view, here ? (entries > 0 ? 'here' : null) : 'everywhere'),
        status: on ? ON() : OFF(),
        place: PLACES.memory,
        menu: here ? switchMenuOf(WORKSPACE_SETTING_KEYS.MEMORY, view, { canLeaveOut: false }) : null,
        ...(here && on && entries === 0 ? { differs: false } : {}),
      }),
      file: { kind: KNOWLEDGE_REF_KINDS.MEMORY, source: scope.scope, name: '' },
      count: entries,
    };
  });
}

function describeSkills({ config }) {
  const skills = skillRows(config);
  return {
    sections: [{
      id: 'skills',
      rows: skills,
      empty: t('workspacePage.skills.empty'),
      add: config ? {
        action: ADD_ACTIONS.SKILL,
        label: t('workspacePage.skills.add'),
        menu: addMenuOf(skills, {
          label: t('workspacePage.skills.add.setup'),
          description: t('workspacePage.skills.add.setupDesc'),
          link: linkTo(PLACES.skills, kindName('skill')),
        }),
      } : null,
    }],
    failed: !config,
  };
}

// ── Earlier chats ───────────────────────────────────────────────────────

/** The tool that reads other workspaces' chats (#1569) says so in its row. */
function readChatsRow(tool) {
  return {
    ...row({
      id: 'read-chats',
      symbol: 'chats',
      name: toolName(tool.name) || tool.name,
      description: t(tool.on ? 'workspacePage.readChats.description' : 'workspacePage.readChats.off'),
      scope: chipOf(tool.scope),
      status: tool.on ? ON() : OFF(),
      place: PLACES.autonomy,
      // Off in the base kit, on for a workspace that has it (#1582).
      menu: scopeMenuOf(WORKSPACE_SCOPE_KINDS.TOOLS, [tool]),
    }),
    tool: true,
  };
}

// ── Settings ────────────────────────────────────────────────────────────

function sandboxStatus(workspace, overview) {
  if (overview?.sandbox?.status === 'unavailable' || overview?.platformCapabilities?.executionSandbox === false) {
    return state('warning', t('workspacePage.state.unavailable'));
  }
  if (workspace?.sandboxOff) return state('warning', t('workspacePage.state.notIsolated'));
  // The shield that stood beside the folder's name until #1691. What is still
  // being checked is on, but not yet said to be isolated.
  const isolated = overview?.sandbox?.isolated === true;
  return { ...state('on', t(isolated ? 'workspacePage.state.isolated' : 'workspacePage.state.on')), sign: 'shield' };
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
  return {
    ...row({
      id: 'model',
      symbol: 'model',
      name: t('workspacePage.mode.model'),
      description,
      scope: own ? 'here' : 'everywhere',
      status,
      place: PLACES.models,
      menu: modelMenuOf(view, llm),
    }),
    // For the preview's list (#1691): the one that is taken without a choice here.
    lastChoice: typeof view.base === 'string' && view.base ? titleOf(view.base) : '',
  };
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

/**
 * The two lines of the settings in the sidebar (#1691): this workspace's, and
 * what holds in every one. A default model that is gone is said with the first.
 */
function settingLines(rows) {
  const { SETTINGS } = KNOWLEDGE_REF_KINDS;
  const line = (source, alert = '') => reachLine(SETTINGS, source, { symbol: 'mode', name: t(`fileView.settings.title.${source}`), alert });
  return [line('workspace', alertOf(rows)), line('user')];
}

/**
 * What new chats here start with and what holds for every run: mode, model,
 * sandbox and phone access, a row each. The preview's list draws them too.
 */
export function settingRows({ root, permissions, workspace, overview, releases, developer, config, llm }) {
  const rows = [];
  const mode = permissions?.workspaceMode;
  const modeKey = mode && TOOL_PERMISSION_MODE_LABEL_KEYS[mode];
  if (modeKey) {
    rows.push(row({
      id: 'mode',
      symbol: 'mode',
      name: t('workspacePage.mode.default'),
      description: t('workspacePage.mode.defaultHint'),
      // Every new folder starts in Smart.
      scope: ownScope(mode !== TOOL_PERMISSION_MODES.SMART),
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
      symbol: 'sandbox',
      name: t('workspacePage.mode.sandbox'),
      description: t('workspacePage.mode.sandboxHint'),
      scope: ownScope(workspace?.sandboxOff === true),
      status: sandbox,
      menu: sandboxMenuOf(workspace, overview),
    }));
  }
  const released = list(releases?.released).includes(root);
  // Phone access is shown where *Settings › Remote access* is (#1216): in
  // developer mode, with a paired phone, or for a folder already open to it.
  if (releases && releases.available !== false && (developer || releases.paired || released)) {
    rows.push(row({
      id: 'phone',
      symbol: 'phone',
      name: t('workspacePage.mode.phone'),
      description: t(releases.paired ? 'workspacePage.mode.phoneHint' : 'workspacePage.mode.phoneUnpaired'),
      scope: ownScope(released),
      status: released ? ON() : OFF(),
      // Pairing a phone stays in the settings; this workspace is opened or closed here (#1583).
      place: releases.paired || released ? null : PLACES.remote,
      menu: phoneMenuOf(releases, released),
    }));
  }
  return rows;
}

function describeSettings(context) {
  const { root, permissions, overview } = context;
  const rows = settingRows(context);
  const sections = [{ id: 'values', fixed: true, label: null, rows, panelRows: settingLines(rows) }];
  // This workspace's own allowances and blocks (#1583): made and removed
  // here since Settings › Autonomy only holds the ones for every workspace.
  if (permissions && root) {
    sections.push({
      id: 'rules',
      panelHidden: true,
      label: t('workspacePage.group.permissionRules'),
      rows: permissionRuleRows(permissions.workspaceRules),
      empty: t('workspacePage.rules.empty'),
      add: { action: ADD_ACTIONS.RULE, label: t('workspacePage.rules.add') },
    });
  }
  return { sections, failed: !permissions || !overview };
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
function describeGaps(kinds) {
  const gaps = [];
  for (const entry of rowsOfKinds(kinds)) {
    const way = entry.link ? { link: entry.link } : { row: { id: entry.id, kind: entry.kind, name: entry.name } };
    if (entry.notInstalled) {
      gaps.push({ id: entry.id, text: t('workspacePage.missing.program', { name: entry.name }), detail: entry.path, ...way });
    } else if (entry.failedConnection) {
      gaps.push({ id: entry.id, text: t('workspacePage.missing.mcp', { name: entry.name }), detail: entry.description, ...way });
    }
  }
  return gaps;
}

/** Every row of the page, in the order of its kinds; each says which kind it belongs to. */
export function rowsOfKinds(kinds) {
  return list(kinds).flatMap((kind) => kind.sections.flatMap((section) => section.rows));
}

/** What fills each kind; all of them, in the contract's order. */
const DESCRIBE = Object.freeze({
  memory: ({ memory }) => ({ sections: [{ id: 'memory', rows: memoryRows(memory), empty: t('workspacePage.memory.empty') }], failed: !memory }),
  rules: ({ knowledge }) => ({ sections: [{ id: 'rules-files', rows: ruleRows(knowledge), empty: t('workspacePage.rules.folderNone') }], failed: !knowledge }),
  skill: describeSkills,
  agents: ({ knowledge }) => ({ sections: [{ id: 'agents', rows: agentsRows(knowledge), panelRows: panelInstructionRows(knowledge) }], failed: !knowledge }),
  files: describeFiles,
  shell: describeCommands,
  web: describeWeb,
  mcp: describeMcp,
  image: describeImages,
  chats: ({ config }) => ({
    sections: [{ id: 'chats', fixed: true, rows: toolRows(config, 'chats'), panelRows: toolLines(config, 'chats', KNOWLEDGE_REF_KINDS.CHATS) }],
    failed: !config,
  }),
  settings: describeSettings,
});

/** What a kind is for, in one or two sentences above its rows. */
function kindAbout(id, { workspace, overview }) {
  // Commands without a sandbox run with the user's full rights; the sentence must not say otherwise.
  const open = id === 'shell' && overview && (workspace?.sandboxOff === true || !hasSandbox(overview));
  return t(open ? 'workspaceKind.shell.about.open' : `workspaceKind.${id}.about`);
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
  const kinds = WORKSPACE_KINDS.map(({ id, column, symbols }) => {
    const { sections, failed, opens = null, exception = '' } = DESCRIBE[id](context);
    const kind = {
      id,
      column,
      symbol: symbols[0],
      name: kindName(id),
      sub: kindSub(id),
      marks: kindMarks(id, context.permissions?.workspaceMode),
      about: kindAbout(id, context),
      sections: sections.map((section) => ({ ...section, rows: section.rows.map((entry) => ({ ...entry, kind: id })) })),
      failed,
      // In the sidebar: the one list the kind itself opens, and what it says beside its name.
      opens,
      exception,
    };
    return { ...kind, cell: column === WORKSPACE_KIND_COLUMNS.SETTINGS ? describeSettingsCell(kind) : describeCell(kind) };
  });
  return {
    name: basenameOf(root) || root,
    path: tildePath(root, homeDir),
    fullPath: root,
    gaps: describeGaps(kinds),
    kinds,
    differs: kinds.some((kind) => kind.cell.differs),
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
