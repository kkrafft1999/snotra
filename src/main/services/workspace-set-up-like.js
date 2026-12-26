'use strict';

/**
 * *Set up like…* (#1585, concept `docs/concepts/workspace-concept.md`
 * section 5): the open workspace gets what another one has of its own. A
 * copy, not a link — the two go their own ways afterwards.
 *
 * Three groups, and which one an entry is in is decided here:
 *
 *  - `item`   what the workspace switched on or off for itself, its settings,
 *             *Always ask* and its blocks: ticked, the user takes them over.
 *  - `grant`  what loosens: hosts, programs with their hosts, folders
 *             outside. Never ticked — each is a decision about *this* folder —
 *             and confirmed by the system, which names each once more.
 *  - `left`   what is not copied, with the reason: the sandbox off, *Auto*,
 *             allow rules, environment variables, and what a program may do
 *             beyond its hosts. Shown, so nothing is dropped without a word.
 *
 * What the open workspace has already is left out. `describe` changes
 * nothing; `accept` takes ids, reads both workspaces again and takes over
 * only entries it finds there.
 *
 * Desktop only, like every change of the policy.
 */

const { createSettingsOk, createSettingsError } = require('../../shared/contracts/settings');
const { createMessage } = require('../../shared/contracts/message');
const { createTranslator } = require('../../shared/i18n');
const { isPathInside } = require('../../shared/runtime/path-inside');
const { PERMISSION_RULE_EFFECTS, TOOL_PERMISSION_MODES } = require('../../shared/contracts/tool-permissions');
const { WORKSPACE_SCOPE_CHOICES, WORKSPACE_SCOPE_KINDS, EXECUTION_TOOL_PREFS, readOnlyServerIn, readOnlyServersIn } = require('../../shared/contracts/workspace-scopes');
const { WORKSPACE_SETTING_KEYS } = require('../../shared/contracts/workspace-settings');
const { isUntouched } = require('../../shared/contracts/workspace-kit');
const { CONFIRMATION_ACTIONS, setupListSubject } = require('../../application/permissions/user-confirmation');
const { normalizeSetupGrants } = require('../../application/permissions/tool-policy-rules');
const { setupListDialog } = require('./tool-permission-dialogs');

/** More workspaces than this are not offered: the ones opened last come first. */
const MAX_SOURCES = 50;
const MAX_IDS = 2000;

const KINDS = /** @type {const} */ ([
  ['tool', WORKSPACE_SCOPE_KINDS.TOOLS],
  ['mcp', WORKSPACE_SCOPE_KINDS.MCP_SERVERS],
  ['skill', WORKSPACE_SCOPE_KINDS.SKILLS],
]);

/**
 * @typedef {Object} LikeRow
 * @property {string} id
 * @property {'item'|'grant'|'left'} group
 * @property {'tool'|'mcp'|'skill'|'setting'|'mode'|'blocks'|'host'|'program'|'folder'|'sandbox'|'auto'|'allowRules'|'variables'|'programExtra'} kind
 * @property {string} name
 * @property {boolean} preselected
 * @property {string} [target]       what is stored, where it is not the name
 * @property {boolean} [on]          an item switched on here, or left out
 * @property {true} [readOnly]       an MCP server that only reads here afterwards (#1685)
 * @property {string[]} [reads]      with it: what the user said there reads as well
 * @property {any} [value]           a setting's value
 * @property {string[]} [hosts]
 * @property {boolean} [write]
 * @property {boolean} [file]
 * @property {number} [count]
 * @property {boolean} [execution]   asks through a prompt of its own (#1104)
 */

/** @param {unknown} list @returns {string[]} */
function names(list) {
  return Array.isArray(list) ? list.filter((entry) => typeof entry === 'string') : [];
}

/**
 * @param {object} deps
 * @param {{ read: () => Promise<any>, grantLike: Function, addRule: Function }} deps.toolPolicyStore
 * @param {import('../ports/ui-prefs-store-port').UiPrefsStorePort} deps.uiPrefsStore
 * @param {{ entries: () => Promise<Array<{ path: string, missing: boolean }>> }} deps.folderHistory
 * @param {(root: string) => Promise<boolean>} deps.folderExists
 * @param {(root: string) => Promise<any>} deps.describeConfiguration
 * @param {(request: unknown) => Promise<any>} deps.setWorkspaceScope
 * @param {(request: unknown) => Promise<any>} deps.setWorkspaceSetting
 * @param {(notify: () => void, root: string) => Promise<any>} deps.askAlways
 * @param {(folder: { path: string, file?: boolean, write?: boolean }) => Promise<boolean>} deps.folderAllowed
 * @param {(action: string, subject: string, prompt: any) => Promise<object|null>} deps.confirmLoosening
 * @param {() => Promise<boolean>} deps.canStoreLoosening
 * @param {(notify: () => void) => void} deps.afterPolicyChange
 * @param {() => string|null} deps.getActiveWorkspaceRoot
 * @param {typeof import('path')} deps.path
 * @param {string} deps.homeDir
 * @param {() => unknown} deps.getLocale
 */
function createWorkspaceSetUpLike({
  toolPolicyStore,
  uiPrefsStore,
  folderHistory,
  folderExists,
  describeConfiguration,
  setWorkspaceScope,
  setWorkspaceSetting,
  askAlways,
  folderAllowed,
  confirmLoosening,
  canStoreLoosening,
  afterPolicyChange,
  getActiveWorkspaceRoot,
  path,
  homeDir,
  getLocale,
}) {
  /** @param {unknown} raw */
  function openRoot(raw) {
    const active = getActiveWorkspaceRoot();
    if (typeof active !== 'string' || !active) return null;
    const resolved = path.resolve(active);
    if (raw === undefined || raw === null || raw === '') return resolved;
    return typeof raw === 'string' && path.resolve(raw) === resolved ? resolved : null;
  }

  /**
   * Every folder something is kept for that a copy could take.
   *
   * @param {any} prefs
   * @param {any} policy
   * @returns {Set<string>}
   */
  function rootsWithOwn(prefs, policy) {
    return new Set([
      ...Object.keys(prefs?.workspaceScopes || {}),
      ...Object.keys(policy?.workspaceHosts || {}),
      ...Object.keys(policy?.workspaceProgramAllowances || {}),
      ...Object.keys(policy?.workspaceReadFolders || {}),
      ...Object.entries(policy?.workspaceModes || {}).filter(([, mode]) => mode === TOOL_PERMISSION_MODES.ASK_ALL).map(([root]) => root),
      ...Object.entries(policy?.workspaceRules || {})
        .filter(([, rules]) => (/** @type {any[]} */ (rules)).some((rule) => rule.effect === PERMISSION_RULE_EFFECTS.DENY)).map(([root]) => root),
    ]);
  }

  /**
   * The workspaces `root` can be set up like, the ones opened last first.
   *
   * @param {string} root
   * @returns {Promise<Array<{ root: string, name: string }>>}
   */
  async function sources(root) {
    const [prefs, policy, history] = await Promise.all([
      uiPrefsStore.readUIPrefs(),
      toolPolicyStore.read(),
      folderHistory.entries().catch(() => {
        // Then they come by name.
        return [];
      }),
    ]);
    const recent = history.map((entry) => entry.path);
    const rank = (/** @type {string} */ entry) => (recent.includes(entry) ? recent.indexOf(entry) : recent.length);
    const roots = [...rootsWithOwn(prefs, policy)].filter((entry) => entry !== root)
      .sort((a, b) => rank(a) - rank(b) || path.basename(a).localeCompare(path.basename(b)));
    /** @type {Array<{ root: string, name: string }>} */
    const out = [];
    for (const entry of roots) {
      if (out.length >= MAX_SOURCES) break;
      // A folder that is gone is carried over, not copied: that is *Find…*.
      if (await folderExists(entry)) out.push({ root: entry, name: path.basename(entry) || entry });
    }
    return out;
  }

  /**
   * What `from` has of its own and `root` does not.
   *
   * @param {string} root
   * @param {string} from
   * @returns {Promise<LikeRow[]>}
   */
  async function compare(root, from) {
    const [prefs, policy, config] = await Promise.all([
      uiPrefsStore.readUIPrefs(),
      toolPolicyStore.read(),
      describeConfiguration(root).catch(() => {
        // Without it no item can be told to exist: only grants are offered.
        return null;
      }),
    ]);
    /** @type {any} */
    const theirs = prefs?.workspaceScopes?.[from] || {};
    // What the folder only took over on opening is no choice of its own (#1696): it gives way to the copy.
    const untouched = isUntouched(prefs, root);
    /** @type {any} */
    const ours = (!untouched && prefs?.workspaceScopes?.[root]) || {};
    /** @type {LikeRow[]} */
    const rows = [];
    const known = {
      tool: new Map((config?.tools || []).map((/** @type {any} */ tool) => [tool.name, tool.name])),
      mcp: new Map((config?.mcpServers || []).map((/** @type {any} */ server) => [server.id, server.label])),
      skill: new Map((config?.skills || []).map((/** @type {any} */ skill) => [skill.name, skill.name])),
    };
    const scopes = prefs?.workspaceScopes;
    /**
     * *Read only* of a server (#1685). What this workspace chose itself stays:
     * a copy never makes a server that only reads here do more.
     *
     * @param {string} id
     * @returns {{ readOnly?: true, reads?: string[] }}
     */
    const readingOf = (id) => {
      if (readOnlyServerIn(scopes, root, id)) return { readOnly: true };
      const reads = readOnlyServerIn(scopes, from, id);
      return reads ? { readOnly: true, reads } : {};
    };
    for (const [kind, scopeKind] of KINDS) {
      for (const on of [true, false]) {
        const list = on ? 'on' : 'off';
        for (const target of names(theirs[scopeKind]?.[list])) {
          // Gone since, or set the same way here.
          if (!known[kind].has(target) || names(ours[scopeKind]?.[list]).includes(target)) continue;
          rows.push({
            id: `${kind}:${list}:${target}`, group: 'item', kind, name: known[kind].get(target), target, on, preselected: true,
            ...(kind === 'mcp' ? readingOf(target) : {}),
            ...(on && kind === 'tool' && Object.hasOwn(EXECUTION_TOOL_PREFS, target) ? { execution: true } : {}),
          });
        }
      }
    }
    // On there as everywhere, but with its reading tools only.
    for (const target of Object.keys(readOnlyServersIn(scopes, from))) {
      const here = (config?.mcpServers || []).find((/** @type {any} */ server) => server.id === target);
      const said = rows.some((row) => row.kind === 'mcp' && row.target === target);
      if (!here?.available || said || names(theirs.mcpServers?.off).includes(target) || readOnlyServerIn(scopes, root, target)) continue;
      rows.push({ id: `mcp:read:${target}`, group: 'item', kind: 'mcp', name: known.mcp.get(target), target, preselected: true, ...readingOf(target) });
    }
    for (const [key, value] of Object.entries(theirs.settings || {})) {
      if (ours.settings && Object.hasOwn(ours.settings, key)) continue;
      // `./…` is a file inside the folder: here it is another one, from whoever made this folder.
      const inside = key === WORKSPACE_SETTING_KEYS.PYTHON_INTERPRETER && !path.isAbsolute(String(value));
      rows.push({ id: `setting:${key}`, group: 'item', kind: 'setting', name: key, value, preselected: !inside });
    }
    const mode = policy.workspaceModes?.[from];
    if (mode === TOOL_PERMISSION_MODES.ASK_ALL && policy.workspaceModes?.[root] !== TOOL_PERMISSION_MODES.ASK_ALL) {
      rows.push({ id: 'mode:ask-all', group: 'item', kind: 'mode', name: 'ask-all', preselected: true });
    }
    const blocks = blocksToCopy(policy, root, from);
    if (blocks.length > 0) rows.push({ id: 'blocks', group: 'item', kind: 'blocks', name: '', count: blocks.length, preselected: true });

    const hostsHere = [...(policy.workspaceHosts?.[root] || []), ...(policy.globalHosts || [])];
    for (const host of names(policy.workspaceHosts?.[from])) {
      if (!hostsHere.includes(host)) rows.push({ id: `host:${host}`, group: 'grant', kind: 'host', name: host, preselected: false });
    }
    const programsHere = [...(policy.workspaceProgramAllowances?.[root] || []), ...(policy.programAllowances || [])];
    /** @type {string[]} */
    const extras = [];
    for (const program of policy.workspaceProgramAllowances?.[from] || []) {
      const name = program.path.split(/[\\/]/).pop() || program.path;
      // A helper script is allowed by its fingerprint (#1418), which a grant of
      // hosts does not carry: copied without it, any content would do.
      if (program.script) {
        extras.push(name);
        continue;
      }
      const has = programsHere.filter((entry) => entry.path === program.path).flatMap((entry) => entry.domains);
      const hosts = program.domains.filter((/** @type {string} */ host) => !has.includes(host));
      if (hosts.length > 0) rows.push({ id: `program:${program.path}`, group: 'grant', kind: 'program', name, target: program.path, hosts, preselected: false });
      if (program.writePaths.length > 0 || (program.readPaths || []).length > 0 || program.trustd === true
        || (program.credentials || []).length > 0 || (program.variables || []).length > 0) extras.push(name);
    }
    const foldersHere = [...(policy.workspaceReadFolders?.[root] || []), ...(policy.globalReadFolders || [])];
    for (const folder of policy.workspaceReadFolders?.[from] || []) {
      const write = folder.write === true;
      if (isPathInside(path, root, folder.path)) continue;
      if (foldersHere.some((entry) => entry.path === folder.path && (entry.write === true || !write))) continue;
      rows.push({
        id: `folder:${write ? 'write' : 'read'}:${folder.path}`, group: 'grant', kind: 'folder', name: folder.path, write, file: folder.file === true, preselected: false,
      });
    }

    if ((policy.unsandboxedWorkspaces || []).includes(from) && !(policy.unsandboxedWorkspaces || []).includes(root)) {
      rows.push({ id: 'left:sandbox', group: 'left', kind: 'sandbox', name: '', preselected: false });
    }
    if (mode === TOOL_PERMISSION_MODES.AUTO) rows.push({ id: 'left:auto', group: 'left', kind: 'auto', name: '', preselected: false });
    const allow = (policy.workspaceRules?.[from] || []).filter((/** @type {any} */ rule) => rule.effect === PERMISSION_RULE_EFFECTS.ALLOW).length;
    if (allow > 0) rows.push({ id: 'left:allowRules', group: 'left', kind: 'allowRules', name: '', count: allow, preselected: false });
    const variables = (policy.workspaceEnvironment?.[from] || []).map((/** @type {any} */ entry) => entry.name);
    if (variables.length > 0) rows.push({ id: 'left:variables', group: 'left', kind: 'variables', name: variables.join(', '), preselected: false });
    if (extras.length > 0) rows.push({ id: 'left:programExtra', group: 'left', kind: 'programExtra', name: extras.join(', '), preselected: false });
    return rows;
  }

  /**
   * The blocks of `from` that `root` does not have.
   *
   * @param {any} policy
   * @param {string} root
   * @param {string} from
   * @returns {any[]}
   */
  function blocksToCopy(policy, root, from) {
    const same = (/** @type {any} */ a, /** @type {any} */ b) => a.effect === b.effect && a.tool === b.tool
      && a.riskClass === b.riskClass && a.pathPattern === b.pathPattern;
    const here = policy.workspaceRules?.[root] || [];
    return (policy.workspaceRules?.[from] || [])
      .filter((/** @type {any} */ rule) => rule.effect === PERMISSION_RULE_EFFECTS.DENY && !here.some((/** @type {any} */ own) => same(own, rule)));
  }

  /**
   * @param {unknown} raw  `{ root?, from }`
   * @returns {Promise<{ root: string, from: string }|null>}
   */
  async function pairOf(raw) {
    const data = raw && typeof raw === 'object' ? /** @type {Record<string, unknown>} */ (raw) : {};
    const root = openRoot(data.root);
    if (!root || typeof data.from !== 'string') return null;
    // Only a workspace the welcome offers: a made-up path has nothing to copy.
    const from = path.resolve(data.from);
    return (await sources(root)).some((entry) => entry.root === from) ? { root, from } : null;
  }

  /** @param {unknown} raw */
  async function describe(raw) {
    const pair = await pairOf(raw);
    if (!pair) return createSettingsError(createMessage('workspaceLike.error.changed'));
    return {
      ...createSettingsOk(),
      ...pair,
      name: path.basename(pair.root) || pair.root,
      like: path.basename(pair.from) || pair.from,
      rows: await compare(pair.root, pair.from),
    };
  }

  /**
   * A folder that still has just what it took over on opening loses that
   * before the copy: otherwise it would end up like two workspaces at once.
   *
   * @param {string} root
   */
  async function startAnew(root) {
    if (!isUntouched(await uiPrefsStore.readUIPrefs(), root)) return;
    await uiPrefsStore.updateUIPrefs((prefs) => {
      if (!isUntouched(prefs, root)) return prefs;
      const { [root]: _inherited, ...others } = prefs.workspaceScopes || {};
      return { ...prefs, workspaceScopes: others };
    });
  }

  /**
   * Copies what the user ticked.
   *
   * @param {() => void} notify
   * @param {unknown} raw  `{ root, from, ids }`
   */
  async function accept(notify, raw) {
    const pair = await pairOf(raw);
    const wanted = /** @type {any} */ (raw)?.ids;
    if (!pair || !Array.isArray(wanted) || wanted.length === 0 || wanted.length > MAX_IDS) {
      return createSettingsError(createMessage('workspaceLike.error.changed'));
    }
    const { root, from } = pair;
    const ids = new Set(wanted);
    const chosen = (await compare(root, from)).filter((row) => row.group !== 'left' && ids.has(row.id));
    if (chosen.length !== ids.size) return createSettingsError(createMessage('workspaceLike.error.changed'));

    // The grants first: they alone are asked about, and a cancelled dialog
    // leaves everything as it was.
    const folders = chosen.filter((row) => row.kind === 'folder')
      .map((row) => ({ path: row.name, ...(row.file ? { file: true } : {}), ...(row.write ? { write: true } : {}) }));
    for (const folder of folders) {
      if (!(await folderAllowed(folder))) {
        return createSettingsError(createMessage(folder.write ? 'permissions.writeFolders.error.notAllowed' : 'permissions.readFolders.error.notAllowed', { path: folder.path }));
      }
    }
    const programs = chosen.filter((row) => row.kind === 'program');
    const grants = normalizeSetupGrants({
      hosts: chosen.filter((row) => row.kind === 'host').map((row) => row.name),
      folders,
      programs: programs.map((row) => ({ path: row.target, domains: row.hosts })),
      mode: null,
    });
    if (grants.hosts.length + grants.folders.length + grants.programs.length > 0) {
      if (!(await canStoreLoosening())) return createSettingsError(createMessage('setupList.error.needsEncryption'));
      const t = createTranslator(getLocale());
      const confirmation = await confirmLoosening(
        CONFIRMATION_ACTIONS.SET_UP_LIKE,
        setupListSubject(root, grants),
        setupListDialog({
          root,
          like: path.basename(from) || from,
          hosts: grants.hosts,
          programs: grants.programs.map((program) => ({
            name: programs.find((row) => row.target === program.path)?.name || program.path, path: program.path, domains: program.domains,
          })),
          folders: grants.folders,
        }, t, homeDir),
      );
      if (!confirmation) return createSettingsError(createMessage('setupList.error.notConfirmed'), 'cancelled');
      const stored = await toolPolicyStore.grantLike(root, grants, { confirmation });
      if (!stored.ok) return createSettingsError(stored.error);
    }

    await startAnew(root);
    /** @type {string[]} */
    const failed = [];
    /**
     * @param {LikeRow[]} rows
     * @param {() => Promise<any>} change
     */
    const apply = async (rows, change) => {
      if (rows.length === 0) return;
      let answer = null;
      try {
        answer = await change();
      } catch {
        // Said in the answer; the rest stands.
        answer = null;
      }
      const missed = names(answer?.notConfirmed);
      failed.push(...rows.filter((row) => !answer?.ok || missed.includes(String(row.target))).map((row) => row.id));
    };
    for (const [kind, scopeKind] of KINDS) {
      for (const on of [true, false]) {
        // What the user said reads goes along with one server at a time.
        const rows = chosen.filter((row) => row.kind === kind && row.on === on && !row.reads);
        await apply(rows, () => setWorkspaceScope({
          root, kind: scopeKind, names: rows.map((row) => row.target), scope: on ? WORKSPACE_SCOPE_CHOICES.HERE : WORKSPACE_SCOPE_CHOICES.OFF_HERE,
        }));
      }
    }
    for (const row of chosen.filter((entry) => entry.reads)) {
      const { HERE, OFF_HERE, READ_ONLY } = WORKSPACE_SCOPE_CHOICES;
      await apply([row], () => setWorkspaceScope({
        root, kind: WORKSPACE_SCOPE_KINDS.MCP_SERVERS, names: [row.target], scope: { true: HERE, false: OFF_HERE }[String(row.on)] || READ_ONLY, reads: row.reads,
      }));
    }
    for (const row of chosen.filter((entry) => entry.kind === 'setting')) {
      await apply([row], () => setWorkspaceSetting({ root, key: row.name, value: row.value }));
    }
    await apply(chosen.filter((row) => row.kind === 'mode'), () => askAlways(notify, root));
    await apply(chosen.filter((row) => row.kind === 'blocks'), async () => {
      for (const { id: _id, createdAt: _createdAt, ...rule } of blocksToCopy(await toolPolicyStore.read(), root, from)) {
        const stored = await toolPolicyStore.addRule({ ...rule, root });
        if (!stored.ok) return stored;
      }
      return { ok: true };
    });
    afterPolicyChange(notify);
    return { ...createSettingsOk(), root, from, taken: chosen.length - failed.length, failed };
  }

  return { sources, describe, accept };
}

module.exports = { createWorkspaceSetUpLike };
