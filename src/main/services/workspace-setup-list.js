'use strict';

/**
 * A workspace's setup list, reviewed and accepted (#1584, concept
 * `docs/concepts/workspace-concept.md` sections 3, 5 and 9).
 *
 * `review` reads `.agents/workspace.json` of the open folder, holds it
 * against what this computer has — tools, MCP servers and skills on here,
 * hosts, programs and folders kept for the workspace — and against what the
 * user has seen of it before, and answers with every entry in one of the four
 * groups (`application/permissions/setup-list-review.js`). It changes
 * nothing: a list from a cloned repository grants nothing until accepted.
 *
 * `accept` takes the entries the user ticked, by id, and nothing else. It
 * reads the file again and refuses when it is not the one reviewed (the
 * hash), so a list changed while the dialog was open cannot slip anything
 * in. Hosts, programs' hosts and outside folders are confirmed natively in
 * one dialog that names each of them, and stored with the record of the
 * review in one signed write; tools, MCP servers and skills are switched on
 * here the way the workspace page does it, an execution tool behind its own
 * confirmation (#1104). What no list may have — the sandbox off, *Auto*,
 * phone access — cannot be ticked: it is never a grant row.
 *
 * Desktop only, like every change of the policy: the receipt comes from the
 * native dialog.
 */

const { createSettingsOk, createSettingsError } = require('../../shared/contracts/settings');
const { createMessage } = require('../../shared/contracts/message');
const { createTranslator } = require('../../shared/i18n');
const { isPathInside } = require('../../shared/runtime/path-inside');
const { combineProgramAllowances } = require('../../shared/contracts/program-allowances');
const { CONFIG_SKILL_STATES, TOOL_OFFER_REASONS } = require('../../shared/contracts/chat-configuration');
const { WORKSPACE_SCOPE_CHOICES, WORKSPACE_SCOPE_KINDS } = require('../../shared/contracts/workspace-scopes');
const {
  SETUP_LIST_PATH,
  SETUP_ENTRY_KINDS,
  parseSetupList,
} = require('../../shared/contracts/workspace-setup-list');
const { SETUP_GROUPS, reviewSetupList } = require('../../application/permissions/setup-list-review');
const { CONFIRMATION_ACTIONS, setupListSubject } = require('../../application/permissions/user-confirmation');
const { normalizeSetupGrants } = require('../../application/permissions/tool-policy-rules');
const { setupListDialog } = require('./tool-permission-dialogs');

/** At most this many row ids in one acceptance: more than a list can hold. */
const MAX_GRANT_IDS = 400;

/**
 * @typedef {import('../../application/permissions/setup-list-review').SetupState} SetupState
 * @typedef {import('../../application/permissions/setup-list-review').SetupRow} SetupRow
 * @typedef {import('../../shared/contracts/workspace-setup-list').SetupList} SetupList
 * @typedef {import('./workspace-setup-list-files').SetupListFile} SetupListFile
 */

/**
 * @param {object} deps
 * @param {{ read: (root: string) => Promise<SetupListFile> }} deps.files
 * @param {{ read: () => Promise<any>, acceptSetupList: Function, setupListRecordOf: Function }} deps.toolPolicyStore
 * @param {() => string|null} deps.getActiveWorkspaceRoot
 * @param {(root: string) => Promise<any>} deps.describeConfiguration  tools, MCP servers and skills of a workspace
 * @param {() => string[]} deps.knownToolNames  every built-in tool this Snotra has
 * @param {(request: unknown) => Promise<any>} deps.setWorkspaceScope
 * @param {((name: string) => Promise<{ ok: boolean, path?: string }>)|null} deps.resolveProgram
 * @param {(folder: { path: string, file?: boolean, write?: boolean }) => Promise<boolean>} deps.folderAllowed
 * @param {(action: string, subject: string, prompt: any) => Promise<object|null>} deps.confirmLoosening
 * @param {() => Promise<boolean>} deps.canStoreLoosening
 * @param {(notify: () => void) => void} deps.afterPolicyChange
 * @param {Pick<typeof import('fs/promises'), 'stat'|'realpath'>} deps.fs
 * @param {typeof import('path')} deps.path
 * @param {string} deps.homeDir
 * @param {() => unknown} deps.getLocale
 * @param {{ add: (root: string, additions: any) => Promise<any> }|null} [deps.writer]
 *   writes a grant into the list, when the user ticked *Also add to the setup list*
 */
function createWorkspaceSetupList({
  files,
  toolPolicyStore,
  getActiveWorkspaceRoot,
  describeConfiguration,
  knownToolNames,
  setWorkspaceScope,
  resolveProgram,
  folderAllowed,
  confirmLoosening,
  canStoreLoosening,
  afterPolicyChange,
  fs,
  path,
  homeDir,
  getLocale,
  writer = null,
}) {
  /**
   * The open folder, when `raw` names it; null otherwise. A list is only
   * ever reviewed and accepted for the folder that is open.
   *
   * @param {unknown} raw
   */
  function openRoot(raw) {
    const active = getActiveWorkspaceRoot();
    if (typeof active !== 'string' || !active) return null;
    const resolved = path.resolve(active);
    if (raw === undefined || raw === null || raw === '') return resolved;
    return typeof raw === 'string' && path.resolve(raw) === resolved ? resolved : null;
  }

  /**
   * Where a list's folder leads on this computer.
   *
   * @param {string} root
   * @param {string} listPath  normalized by the contract
   */
  function absoluteOf(root, listPath) {
    if (listPath === '~') return path.resolve(homeDir);
    if (listPath.startsWith('~/')) return path.resolve(homeDir, ...listPath.slice(2).split('/'));
    return path.resolve(root, ...listPath.split('/'));
  }

  /**
   * @param {string} root
   * @param {SetupList} list
   * @returns {Promise<SetupState>}
   */
  async function readState(root, list) {
    const [config, policy] = await Promise.all([
      describeConfiguration(root).catch(() => {
        // Without the chat's configuration every tool, server and skill of the
        // list is shown as one to set up — asking more, never granting more.
        return null;
      }),
      toolPolicyStore.read(),
    ]);
    const configured = Array.isArray(config?.tools) ? config.tools : [];
    /** @type {SetupState['tools']} */
    const tools = configured
      .filter((/** @type {any} */ tool) => typeof tool?.name === 'string' && !tool.mcpServer)
      .map((/** @type {any} */ tool) => ({
        name: tool.name,
        on: tool.on === true,
        canSwitch: tool.reason === TOOL_OFFER_REASONS.SWITCHED_OFF,
        setup: typeof tool.setup === 'string' ? tool.setup : null,
      }));
    // A tool the configuration leaves out is no setting of the user's —
    // `load_skill` and its kind — and there whenever it is needed.
    for (const name of knownToolNames()) {
      if (!tools.some((tool) => tool.name === name)) tools.push({ name, on: true });
    }
    const mcpServers = (Array.isArray(config?.mcpServers) ? config.mcpServers : [])
      .filter((/** @type {any} */ server) => typeof server?.id === 'string')
      .map((/** @type {any} */ server) => ({ id: server.id, label: typeof server.label === 'string' ? server.label : server.id, available: server.available === true }));
    const skills = (Array.isArray(config?.skills) ? config.skills : [])
      .filter((/** @type {any} */ skill) => typeof skill?.name === 'string')
      .map((/** @type {any} */ skill) => ({ name: skill.name, on: skill.state === CONFIG_SKILL_STATES.ON, valid: skill.state !== CONFIG_SKILL_STATES.INVALID }));

    const hosts = [...new Set([...(policy.workspaceHosts?.[root] || []), ...(policy.globalHosts || [])])];
    const allowances = combineProgramAllowances(policy.programAllowances, policy.workspaceProgramAllowances?.[root]);
    /** @type {SetupState['programs']} */
    const programs = {};
    for (const { program } of list.needs.programs) {
      let resolved = null;
      try {
        const answer = resolveProgram ? await resolveProgram(program) : null;
        resolved = answer?.ok === true && typeof answer.path === 'string' ? answer.path : null;
      } catch {
        // Not found is the answer when the lookup fails.
        resolved = null;
      }
      const allowance = resolved ? allowances.find((entry) => entry.path === resolved) : null;
      programs[program] = { path: resolved, domains: allowance ? allowance.domains : [] };
    }

    const kept = [...(policy.workspaceReadFolders?.[root] || []), ...(policy.globalReadFolders || [])];
    /** @type {SetupState['folders']} */
    const folders = {};
    for (const { path: listPath, access } of list.needs.folders) {
      const abs = absoluteOf(root, listPath);
      let exists = false;
      let file = false;
      let real = abs;
      try {
        const stat = await fs.stat(abs);
        exists = stat.isDirectory() || stat.isFile();
        file = stat.isFile();
        real = await fs.realpath(abs);
      } catch {
        // Not there on this computer.
        exists = false;
      }
      const inside = isPathInside(path, root, abs) && isPathInside(path, root, real);
      /** @type {'read'|'write'|null} */
      let keptAccess = null;
      for (const entry of kept) {
        const covers = entry.path === abs || (entry.file !== true && isPathInside(path, entry.path, abs));
        if (!covers) continue;
        keptAccess = entry.write === true ? 'write' : (keptAccess || 'read');
      }
      const keepable = exists && !inside
        ? await folderAllowed({ path: abs, ...(file ? { file: true } : {}), ...(access === 'write' ? { write: true } : {}) })
          .catch(() => {
            // A folder that cannot be checked is one that cannot be kept: not taken over.
            return false;
          })
        : false;
      folders[listPath] = { abs, exists, inside, keepable, kept: keptAccess };
    }

    return {
      tools,
      mcpServers,
      skills,
      hosts,
      programs,
      folders,
      mode: policy.workspaceModes?.[root] || 'smart',
    };
  }

  /**
   * The list of `root`, read and reviewed.
   *
   * @param {string} root
   */
  async function load(root) {
    const file = await files.read(root);
    if (file.state === 'none') return { file, parsed: null, review: null, record: null };
    if (file.state !== 'present') return { file, parsed: null, review: null, record: null };
    const parsed = parseSetupList(file.text);
    if (!parsed.ok) return { file, parsed, review: null, record: null };
    const [state, policy] = await Promise.all([readState(root, parsed.list), toolPolicyStore.read()]);
    const record = toolPolicyStore.setupListRecordOf(policy, root);
    const review = reviewSetupList({ list: parsed.list, refused: parsed.refused, seen: record ? record.seen : null, state });
    return { file, parsed, review, record };
  }

  /**
   * What the dialog and the workspace page show of the open folder's list.
   *
   * @param {unknown} rawRoot  the open folder, or nothing for it
   */
  async function review(rawRoot) {
    const root = openRoot(rawRoot);
    if (!root) return createSettingsError(createMessage('permissions.error.noWorkspace'));
    const { file, parsed, review: reviewed, record } = await load(root);
    const base = { ...createSettingsOk(), root, file: SETUP_LIST_PATH };
    if (file.state === 'none') return { ...base, state: 'none' };
    if (file.state === 'unreadable') return { ...base, state: 'invalid', problem: file.problem };
    if (!parsed || !parsed.ok || !reviewed || file.state !== 'present') {
      return { ...base, state: 'invalid', problem: parsed && !parsed.ok ? parsed.problem : createMessage('setupList.problem.unreadable') };
    }
    return {
      ...base,
      state: 'present',
      hash: file.hash,
      modifiedAt: file.modifiedAt,
      list: { id: parsed.list.id, name: parsed.list.name, purpose: parsed.list.purpose },
      reviewed: record ? { at: record.reviewedAt, current: record.hash === file.hash } : null,
      rows: reviewed.rows,
      pending: reviewed.pending,
    };
  }

  /**
   * @param {string} root
   * @param {SetupRow[]} chosen
   */
  function grantsOf(root, chosen) {
    /** @type {{ hosts: string[], folders: Array<{ path: string, file?: true, write?: true }>, programs: Array<{ path: string, domains: string[] }>, mode: string|null }} */
    const grants = { hosts: [], folders: [], programs: [], mode: null };
    /** @type {Array<{ kind: string, name: string }>} */
    const scopes = [];
    for (const row of chosen) {
      if (row.kind === SETUP_ENTRY_KINDS.HOST) grants.hosts.push(row.name);
      else if (row.kind === SETUP_ENTRY_KINDS.PROGRAM && row.path) grants.programs.push({ path: row.path, domains: [...row.hosts] });
      else if (row.kind === SETUP_ENTRY_KINDS.FOLDER && row.abs) {
        /** @type {{ path: string, file?: true, write?: true }} */
        const folder = { path: row.abs };
        if (row.access === 'write') folder.write = true;
        grants.folders.push(folder);
      } else if (row.kind === SETUP_ENTRY_KINDS.MODE) grants.mode = row.name;
      else if (row.kind === SETUP_ENTRY_KINDS.TOOL) scopes.push({ kind: WORKSPACE_SCOPE_KINDS.TOOLS, name: row.name });
      else if (row.kind === SETUP_ENTRY_KINDS.MCP_SERVER && row.serverId) scopes.push({ kind: WORKSPACE_SCOPE_KINDS.MCP_SERVERS, name: row.serverId });
      else if (row.kind === SETUP_ENTRY_KINDS.SKILL) scopes.push({ kind: WORKSPACE_SCOPE_KINDS.SKILLS, name: row.name });
    }
    return { grants, scopes, root };
  }

  /**
   * Marks a kept folder as a file where it is one, so the grant opens
   * exactly that file.
   *
   * @param {Array<{ path: string, file?: true, write?: true }>} folders
   */
  async function markFiles(folders) {
    for (const folder of folders) {
      try {
        if ((await fs.stat(folder.path)).isFile()) folder.file = true;
      } catch {
        // Gone since the review: the store keeps it as a folder, which grants nothing that is not there.
      }
    }
  }

  /**
   * Grants the ticked entries of the open folder's list and records the review.
   *
   * @param {() => void} notify
   * @param {unknown} raw  `{ root, hash, grant: string[] }` — the ids of the ticked rows
   */
  async function accept(notify, raw) {
    const data = raw && typeof raw === 'object' ? /** @type {Record<string, unknown>} */ (raw) : {};
    const root = openRoot(data.root);
    if (!root) return createSettingsError(createMessage('permissions.error.noWorkspace'));
    const ids = Array.isArray(data.grant) ? data.grant : null;
    if (!ids || ids.length > MAX_GRANT_IDS || ids.some((id) => typeof id !== 'string') || typeof data.hash !== 'string') {
      return createSettingsError(createMessage('setupList.error.invalid'));
    }
    const { file, parsed, review: reviewed } = await load(root);
    if (file.state !== 'present' || !parsed?.ok || !reviewed) return createSettingsError(createMessage('setupList.error.changed'));
    if (file.hash !== data.hash) return createSettingsError(createMessage('setupList.error.changed'));
    const offered = reviewed.rows.filter((row) => row.group === SETUP_GROUPS.GRANT);
    const chosen = [];
    for (const id of new Set(/** @type {string[]} */ (ids))) {
      const row = offered.find((entry) => entry.id === id);
      // Only what the dialog could tick: never a refused entry, never one that needs the user.
      if (!row) return createSettingsError(createMessage('setupList.error.invalid'));
      chosen.push(row);
    }
    const { grants: rawGrants, scopes } = grantsOf(root, chosen);
    await markFiles(rawGrants.folders);
    const grants = normalizeSetupGrants(rawGrants);
    const loosens = grants.hosts.length > 0 || grants.folders.length > 0 || grants.programs.length > 0;
    /** @type {object|null} */
    let confirmation = null;
    if (loosens) {
      // Said before the dialog, so that no confirmation leads nowhere (#419).
      if (!(await canStoreLoosening())) return createSettingsError(createMessage('setupList.error.needsEncryption'));
      const t = createTranslator(getLocale());
      const programNames = new Map(chosen.filter((row) => row.kind === SETUP_ENTRY_KINDS.PROGRAM).map((row) => [row.path, row.name]));
      confirmation = await confirmLoosening(
        CONFIRMATION_ACTIONS.SETUP_LIST,
        setupListSubject(root, grants),
        setupListDialog({
          root,
          name: parsed.list.name,
          hosts: grants.hosts,
          programs: grants.programs.map((p) => ({ name: programNames.get(p.path) || p.path, path: p.path, domains: p.domains })),
          folders: grants.folders,
        }, t, homeDir),
      );
      if (!confirmation) return createSettingsError(createMessage('setupList.error.notConfirmed'), 'cancelled');
    }
    const stored = await toolPolicyStore.acceptSetupList(
      root,
      grants,
      { id: parsed.list.id, hash: file.hash, seen: reviewed.keys },
      { confirmation },
    );
    if (!stored.ok) return createSettingsError(stored.error);

    /** @type {string[]} */
    const notConfirmed = [];
    /** @type {string[]} */
    const failed = [];
    for (const kind of [WORKSPACE_SCOPE_KINDS.TOOLS, WORKSPACE_SCOPE_KINDS.MCP_SERVERS, WORKSPACE_SCOPE_KINDS.SKILLS]) {
      const names = scopes.filter((scope) => scope.kind === kind).map((scope) => scope.name);
      if (names.length === 0) continue;
      let answer = null;
      try {
        answer = await setWorkspaceScope({ root, kind, names, scope: WORKSPACE_SCOPE_CHOICES.HERE });
      } catch {
        // Said below as not switched on; the grants above stand.
        answer = null;
      }
      if (!answer?.ok) failed.push(...names);
      else if (Array.isArray(answer.notConfirmed)) notConfirmed.push(...answer.notConfirmed);
    }
    afterPolicyChange(notify);
    return {
      ...createSettingsOk(),
      root,
      granted: chosen.length - notConfirmed.length - failed.length,
      ...(notConfirmed.length > 0 ? { notConfirmed } : {}),
      ...(failed.length > 0 ? { failed } : {}),
    };
  }

  /**
   * What the user just granted for the workspace at `root`, added to its
   * setup list (#1584, concept section 6). The author has seen what they
   * added: the record takes the new hash and the keys of the added asks, so
   * the list does not ask them about their own grant. Whatever else the
   * list asks that they have not answered still asks.
   *
   * @param {string} root  resolved, the open folder
   * @param {import('./workspace-setup-list-writer').SetupListAdditions} additions
   */
  async function share(root, additions) {
    if (!writer) return createSettingsError(createMessage('setupList.error.unwritable'));
    const written = await writer.add(root, additions);
    if (!written.ok) return createSettingsError(written.error);
    const record = toolPolicyStore.setupListRecordOf(await toolPolicyStore.read(), root);
    const seen = [...new Set([...(Array.isArray(record?.seen) ? record.seen : []), ...written.added])];
    const nothing = { hosts: [], folders: [], programs: [], mode: null };
    const stored = await toolPolicyStore.acceptSetupList(root, nothing, { id: written.id, hash: written.hash, seen }, {});
    if (!stored.ok) return createSettingsError(stored.error);
    return { ...createSettingsOk(), root, id: written.id };
  }

  return { review, accept, share };
}

module.exports = { createWorkspaceSetupList, MAX_GRANT_IDS };
