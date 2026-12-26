'use strict';

/**
 * Arriving in a workspace (#1585, concept `docs/concepts/workspace-concept.md`
 * section 5): whether the open folder gets its welcome, what the welcome
 * shows, and what the user takes over from it.
 *
 * The welcome is for a folder that is new to Snotra: opened for the first
 * time, without a setup list — that one has a dialog of its own (#1584) —
 * and with nothing kept for it, no grant, no item, no chat. It comes once;
 * the preferences remember the folder as soon as it was shown. The workspace
 * page brings it back at any time.
 *
 * `review` looks and changes nothing. Its suggestions come from rules over
 * what lies in the folder (`application/permissions/workspace-suggestions.js`),
 * read here with narrow hands: names of files, not their content, and of
 * `AGENTS.md` only the paths it names. `accept` takes ids and nothing else,
 * looks again, and takes over only what it would suggest itself — a folder
 * outside behind the system's confirmation, like every grant.
 *
 * Desktop only, like every change of the policy.
 */

const { createSettingsOk, createSettingsError } = require('../../shared/contracts/settings');
const { createMessage } = require('../../shared/contracts/message');
const { createTranslator } = require('../../shared/i18n');
const { isPathInside } = require('../../shared/runtime/path-inside');
const { CONFIG_SKILL_STATES } = require('../../shared/contracts/chat-configuration');
const { SKILL_SOURCES } = require('../../shared/contracts/skills');
const { MAX_WORKSPACE_SCOPE_ROOTS, WORKSPACE_SCOPE_CHOICES, WORKSPACE_SCOPE_KINDS } = require('../../shared/contracts/workspace-scopes');
const { CONFIRMATION_ACTIONS, readFoldersSubject } = require('../../application/permissions/user-confirmation');
const { suggestForWorkspace, namedPaths } = require('../../application/permissions/workspace-suggestions');
const { workspaceHoldings, holdsAnything } = require('./tool-policy-workspace-move');
const { readRegularFile } = require('./read-regular-file');
const { readFoldersDialog } = require('./tool-permission-dialogs');

/** As far as the welcome looks into a folder: the upper levels of any, all of most. */
const MAX_FILES = 5000;
/** More of an `AGENTS.md` than this is not read for paths. */
const MAX_AGENTS_BYTES = 256 * 1024;
/** At most this many ids in one answer. */
const MAX_IDS = 40;

/**
 * @typedef {import('../../application/permissions/workspace-suggestions').WorkspaceSuggestion} WorkspaceSuggestion
 */

/**
 * @param {object} deps
 * @param {{ read: (root: string) => Promise<{ state: string }> }} deps.files  the setup list on disk
 * @param {{ read: () => Promise<any>, addReadFolders: Function }} deps.toolPolicyStore
 * @param {import('../ports/ui-prefs-store-port').UiPrefsStorePort} deps.uiPrefsStore
 * @param {(root: string) => Promise<number>} deps.countChats
 * @param {(root: string) => boolean} deps.isNewlyOpened  in this run, and never before as far as the switcher knows
 * @param {(root: string, options: { maxEntries: number }) => Promise<{ entries: Array<{ path: string, kind: string }> }>} deps.listPaths
 * @param {(root: string) => Promise<any>} deps.describeConfiguration
 * @param {(request: unknown) => Promise<any>} deps.setWorkspaceScope
 * @param {(folder: { path: string }) => Promise<boolean>} deps.folderAllowed
 * @param {(action: string, subject: string, prompt: any) => Promise<object|null>} deps.confirmLoosening
 * @param {() => Promise<boolean>} deps.canStoreLoosening
 * @param {(notify: () => void) => void} deps.afterPolicyChange
 * @param {(notify: () => void, root: string) => Promise<any>} deps.askAlways  *Always ask* for the chat on screen and as the folder's default (#1337)
 * @param {(root: string) => Promise<Array<{ root: string, name: string }>>} [deps.listSimilar]  workspaces it can be set up like
 * @param {() => string|null} deps.getActiveWorkspaceRoot
 * @param {any} deps.fs  `fs/promises`
 * @param {typeof import('path')} deps.path
 * @param {string} deps.homeDir
 * @param {() => unknown} deps.getLocale
 */
function createWorkspaceArrival({
  files,
  toolPolicyStore,
  uiPrefsStore,
  countChats,
  isNewlyOpened,
  listPaths,
  describeConfiguration,
  setWorkspaceScope,
  folderAllowed,
  confirmLoosening,
  canStoreLoosening,
  afterPolicyChange,
  askAlways,
  listSimilar = async () => [],
  getActiveWorkspaceRoot,
  fs,
  path,
  homeDir,
  getLocale,
}) {
  /**
   * The open folder, when `raw` names it or nothing; null otherwise.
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

  /** @param {string} target */
  async function isDirectory(target) {
    try {
      return (await fs.stat(target)).isDirectory();
    } catch {
      // Not there, or not to be read: nothing to suggest.
      return false;
    }
  }

  /**
   * Whether the folder gets its welcome by itself.
   *
   * @param {string} root
   */
  async function isDue(root) {
    if (!isNewlyOpened(root)) return false;
    const [file, prefs, policy] = await Promise.all([files.read(root), uiPrefsStore.readUIPrefs(), toolPolicyStore.read()]);
    if (file.state !== 'none') return false;
    if ((prefs.welcomedWorkspaces || []).includes(root)) return false;
    if (prefs.workspaceScopes && Object.hasOwn(prefs.workspaceScopes, root)) return false;
    const holdings = workspaceHoldings(policy, root);
    // A new folder starts without the sandbox when the user set it so (#1119);
    // that is the default at work, not something kept for this folder.
    if (policy.newWorkspaceSandboxOff === true) holdings.sandboxOff = false;
    if (holdsAnything(holdings)) return false;
    return (await countChats(root)) === 0;
  }

  /**
   * A folder others work in too: a SharePoint library OneDrive syncs. On
   * macOS it lies under `OneDrive-SharedLibraries-…` in `CloudStorage`
   * (`OneDrive - Shared Libraries - …` before that), on Windows in a folder
   * named like the organisation, next to `OneDrive - <organisation>`.
   *
   * @param {string} root
   */
  async function isInSharedLibrary(root) {
    let real = root;
    try {
      real = await fs.realpath(root);
    } catch {
      // The path as given decides, then.
      real = root;
    }
    const shared = /^OneDrive ?- ?Shared ?Libraries/i;
    if ([root, real].some((candidate) => candidate.split(/[\\/]/).some((part) => shared.test(part)))) return true;
    if (!homeDir || !isPathInside(path, homeDir, root)) return false;
    const [organisation, library] = path.relative(homeDir, root).split(path.sep);
    if (!organisation || !library || organisation.startsWith('OneDrive')) return false;
    return isDirectory(path.join(homeDir, `OneDrive - ${organisation}`));
  }

  /**
   * The folders outside the workspace its `AGENTS.md` names, that are there,
   * may be kept readable and are not yet.
   *
   * @param {string} root
   * @param {any} policy
   */
  async function outsideFolders(root, policy) {
    let text = '';
    try {
      const file = path.join(root, 'AGENTS.md');
      const real = await fs.realpath(file);
      if (!isPathInside(path, await fs.realpath(root), real)) return [];
      const read = await readRegularFile(fs, real, { maxBytes: MAX_AGENTS_BYTES });
      if (!('buffer' in read) || !read.buffer) return [];
      text = read.buffer.toString('utf8');
    } catch {
      // No AGENTS.md, the usual case.
      return [];
    }
    const kept = [...(policy.workspaceReadFolders?.[root] || []), ...(policy.globalReadFolders || [])];
    /** @type {string[]} */
    const out = [];
    for (const named of namedPaths(text)) {
      const target = named.startsWith('~') ? path.join(homeDir, named.slice(1)) : path.resolve(root, named);
      // Below the home folder or next to the workspace; a list from anywhere
      // does not get to have the whole disk looked at.
      const near = isPathInside(path, homeDir, target) || isPathInside(path, path.dirname(root), target);
      // Not the workspace itself, nor a folder it lies in.
      if (!near || isPathInside(path, root, target) || isPathInside(path, target, root)) continue;
      if (out.includes(target) || kept.some((entry) => entry.path === target || (entry.file !== true && isPathInside(path, entry.path, target)))) continue;
      if (!(await isDirectory(target))) continue;
      const allowed = await folderAllowed({ path: target }).catch(() => {
        // What cannot be checked cannot be kept.
        return false;
      });
      if (allowed) out.push(target);
    }
    return out;
  }

  /**
   * @param {string} root
   * @returns {Promise<{ suggestions: WorkspaceSuggestion[], config: any, agents: boolean }>}
   */
  async function look(root) {
    const [config, policy, listing, gitlabCi, sharedLibrary, agents] = await Promise.all([
      describeConfiguration(root).catch(() => {
        // Without it nothing is suggested that would need it.
        return null;
      }),
      toolPolicyStore.read(),
      listPaths(root, { maxEntries: MAX_FILES }).catch(() => {
        // A folder that cannot be listed suggests nothing from its files.
        return { entries: [] };
      }),
      fs.stat(path.join(root, '.gitlab-ci.yml')).then((/** @type {any} */ stat) => stat.isFile(), () => false),
      isInSharedLibrary(root),
      fs.stat(path.join(root, 'AGENTS.md')).then((/** @type {any} */ stat) => stat.isFile(), () => false),
    ]);
    const suggestions = suggestForWorkspace({
      files: listing.entries.filter((entry) => entry.kind === 'file').map((entry) => entry.path),
      gitlabCi,
      outsideFolders: agents ? await outsideFolders(root, policy) : [],
      sharedLibrary,
      mode: policy.workspaceModes?.[root] || 'smart',
      skills: (Array.isArray(config?.skills) ? config.skills : [])
        // A skill the folder brings is switched on where its text can be read first.
        .filter((/** @type {any} */ skill) => skill.source !== SKILL_SOURCES.WORKSPACE_AGENTS && skill.state !== CONFIG_SKILL_STATES.INVALID)
        .map((/** @type {any} */ skill) => ({ name: skill.name, off: skill.state !== CONFIG_SKILL_STATES.ON })),
      mcpServers: (Array.isArray(config?.mcpServers) ? config.mcpServers : [])
        .map((/** @type {any} */ server) => ({ id: server.id, label: server.label, available: server.available === true })),
    });
    return { suggestions, config, agents };
  }

  /**
   * The welcome of the open folder: whether it comes by itself, what is
   * there and what is suggested. `due` alone is answered without a look at
   * the files.
   *
   * @param {unknown} raw  `{ root?, onlyDue? }`
   */
  async function review(raw) {
    const data = raw && typeof raw === 'object' ? /** @type {Record<string, unknown>} */ (raw) : {};
    const root = openRoot(data.root);
    if (!root) return createSettingsError(createMessage('permissions.error.noWorkspace'));
    const due = await isDue(root);
    const fresh = (await uiPrefsStore.readUIPrefs()).workspaceKit?.fresh;
    const startedLike = fresh?.root === root ? path.basename(fresh.like) || fresh.like : '';
    const base = { ...createSettingsOk(), root, name: path.basename(root) || root, due, ...(startedLike ? { startedLike } : {}) };
    if (data.onlyDue === true && !due) return base;
    const [{ suggestions, config, agents }, similar] = await Promise.all([look(root), listSimilar(root).catch(() => {
      // Without them the welcome just has no *Set up like…*.
      return [];
    })]);
    const on = (/** @type {string} */ name) => (Array.isArray(config?.tools) ? config.tools : []).some((/** @type {any} */ tool) => tool.name === name && tool.on === true);
    return {
      ...base,
      there: {
        commands: on('shell_execute'),
        python: on('run_python'),
        web: on('web_search'),
        images: on('generate_image'),
        mcpServers: (Array.isArray(config?.mcpServers) ? config.mcpServers : [])
          .filter((/** @type {any} */ server) => server.available === true).map((/** @type {any} */ server) => server.label),
        skills: (Array.isArray(config?.skills) ? config.skills : [])
          .filter((/** @type {any} */ skill) => skill.state === CONFIG_SKILL_STATES.ON).map((/** @type {any} */ skill) => skill.name),
        agents,
      },
      suggestions,
      similar,
    };
  }

  /**
   * The welcome was shown: it does not come by itself again.
   *
   * @param {unknown} rawRoot
   */
  async function noteShown(rawRoot) {
    const root = openRoot(rawRoot);
    if (!root) return createSettingsError(createMessage('permissions.error.noWorkspace'));
    await uiPrefsStore.updateUIPrefs((prefs) => ({
      ...prefs,
      welcomedWorkspaces: [...(prefs.welcomedWorkspaces || []).filter((/** @type {string} */ entry) => entry !== root), root].slice(-MAX_WORKSPACE_SCOPE_ROOTS),
    }));
    return createSettingsOk();
  }

  /**
   * Takes over what the user ticked, by id.
   *
   * @param {() => void} notify
   * @param {unknown} raw  `{ root, ids }`
   */
  async function accept(notify, raw) {
    const data = raw && typeof raw === 'object' ? /** @type {Record<string, unknown>} */ (raw) : {};
    const root = openRoot(data.root);
    if (!root) return createSettingsError(createMessage('permissions.error.noWorkspace'));
    const ids = Array.isArray(data.ids) ? data.ids : [];
    if (ids.length === 0 || ids.length > MAX_IDS || ids.some((id) => typeof id !== 'string')) {
      return createSettingsError(createMessage('workspaceWelcome.error.changed'));
    }
    const { suggestions } = await look(root);
    const chosen = suggestions.filter((entry) => ids.includes(entry.id));
    if (chosen.length !== new Set(ids).size) return createSettingsError(createMessage('workspaceWelcome.error.changed'));

    // The folders first: they alone are asked about, and a cancelled dialog
    // leaves everything as it was.
    const folders = chosen.filter((entry) => entry.kind === 'folder').map((entry) => entry.name);
    if (folders.length > 0) {
      if (!(await canStoreLoosening())) return createSettingsError(createMessage('permissions.readFolders.error.needsEncryption'));
      const confirmation = await confirmLoosening(
        CONFIRMATION_ACTIONS.READ_FOLDERS,
        readFoldersSubject(folders, root, 'read'),
        readFoldersDialog(folders, root, createTranslator(getLocale()), 'read'),
      );
      if (!confirmation) return createSettingsError(createMessage('permissions.readFolders.error.notAdded'), 'cancelled');
      const stored = await toolPolicyStore.addReadFolders(folders.map((folder) => ({ path: folder })), { root, confirmation });
      if (!stored.ok) return createSettingsError(stored.error);
    }
    /** @type {string[]} */
    const failed = [];
    if (chosen.some((entry) => entry.kind === 'mode')) {
      const stored = await askAlways(notify, root);
      if (!stored.ok) failed.push('mode:ask-all');
    }
    for (const [kind, scopeKind] of /** @type {const} */ ([['skill', WORKSPACE_SCOPE_KINDS.SKILLS], ['mcp', WORKSPACE_SCOPE_KINDS.MCP_SERVERS]])) {
      const entries = chosen.filter((entry) => entry.kind === kind);
      if (entries.length === 0) continue;
      let answer = null;
      try {
        answer = await setWorkspaceScope({ root, kind: scopeKind, names: entries.map((entry) => entry.target || entry.name), scope: WORKSPACE_SCOPE_CHOICES.HERE });
      } catch {
        // Said in the answer; the rest stands.
        answer = null;
      }
      if (!answer?.ok) failed.push(...entries.map((entry) => entry.id));
    }
    afterPolicyChange(notify);
    return { ...createSettingsOk(), root, taken: chosen.map((entry) => entry.id).filter((id) => !failed.includes(id)), failed };
  }

  return { review, noteShown, accept };
}

module.exports = { createWorkspaceArrival };
