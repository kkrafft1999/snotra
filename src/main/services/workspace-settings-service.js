'use strict';

/**
 * A workspace's own values on top of the base kit (#1582, concept decision
 * 6): the knowledge switches for the folder's memory, rules and `AGENTS.md`,
 * the Python interpreter, the default model for a new chat and the search
 * provider (#1691). Reached
 * through `settings:setWorkspaceSetting`, desktop only; the workspace page
 * reads the result through `chat:getConfiguration` (`workspaceSettings`).
 *
 * The fourth setting of decision 6, reading other workspaces' chats, is a
 * tool and goes through `settings:setWorkspaceScope` (#1581) like every
 * other tool — `describe` reports it alongside, so the page has one source.
 *
 * Rules, the same as for the scopes:
 *
 *  1. **A known folder only** — the open one, or one opened before.
 *  2. **The interpreter is an execution setting.** It is checked like the
 *     global path (`settings.js`) and more: `./…` stays inside the folder,
 *     a path that climbs out of it is refused. Nothing is stored that the
 *     renderer could not have set as the global path.
 *  3. **A default model has to exist** and be set up when it is chosen; one
 *     that goes away later is skipped, and a new chat gets today's default.
 *  4. **A search provider needs its key**, which is stored once for every
 *     workspace. One whose key is removed later stays chosen and says so:
 *     the queries never go to a provider this workspace did not choose.
 *  5. **What changes outside the file follows at once:** the interpreter is
 *     detected again for the open folder, and open views refresh.
 */

const { createMessage } = require('../../shared/contracts/message');
const { createSettingsError, createSettingsOk } = require('../../shared/contracts/settings');
const {
  MAX_WORKSPACE_SCOPE_ROOTS,
  WORKSPACE_SCOPE_KINDS,
  applyWorkspaceSetting,
  chatDisabledToolNames,
  isToolOnInBaseKit,
  scopeFor,
} = require('../../shared/contracts/workspace-scopes');
const {
  INTERPRETER_PATH_PROBLEMS,
  WORKSPACE_KNOWLEDGE_KEYS,
  WORKSPACE_SETTING_KEYS,
  effectiveKnowledgeSwitch,
  normalizeWorkspaceSettingRequest,
  resolveWorkspaceInterpreter,
  workspaceSettingsFor,
} = require('../../shared/contracts/workspace-settings');
const { WEB_SEARCH_PROVIDER_NAMES } = require('../../shared/contracts/web-search');

const READ_CHATS_TOOL = 'read_chats';

/**
 * @typedef {{ base: boolean, workspace: boolean|null, effective: boolean }} KnowledgeSettingView
 * @typedef {{
 *   root: string,
 *   knowledge: Record<string, KnowledgeSettingView>,
 *   pythonInterpreter: { base: string, workspace: string|null, effective: string, source: 'workspace'|'base' },
 *   defaultModel: { base: string|null, workspace: string|null, workspaceUsable: boolean|null, effective: string|null },
 *   webSearch: { base: string, workspace: string|null, effective: string, keys: Record<string, boolean> }|null,
 *   previewHosts: string[],
 *   readChats: { base: boolean, workspace: 'here'|'offHere'|null, effective: boolean },
 * }} WorkspaceSettingsView
 */

/**
 * @param {object} deps
 * @param {import('../ports/ui-prefs-store-port').UiPrefsStorePort} deps.uiPrefsStore
 * @param {Pick<typeof import('path'), 'resolve'>} deps.path
 * @param {() => string|null} deps.getActiveWorkspaceRoot
 * @param {(root: string) => Promise<boolean>} deps.isKnownWorkspaceRoot  a folder opened before
 * @param {(presetId: string) => Promise<boolean>} [deps.isPresetUsable]  a model entry that exists and is set up
 * @param {() => Promise<string|null>} [deps.readDefaultPresetId]  the base kit's model for a new chat
 * @param {{ refresh: () => Promise<unknown> }|null} [deps.pythonSettings]  detects the interpreter again
 * @param {() => Promise<{ provider: string, keys: Record<string, boolean> }|null>} [deps.readWebSearchState]  the base kit's
 *   search provider and which providers have a key
 * @param {() => void} [deps.onChanged]  open views refresh
 */
function createWorkspaceSettingsService({
  uiPrefsStore,
  path,
  getActiveWorkspaceRoot,
  isKnownWorkspaceRoot,
  isPresetUsable = async () => false,
  readDefaultPresetId = async () => null,
  pythonSettings = null,
  readWebSearchState = async () => null,
  onChanged = () => {},
}) {
  /** @returns {string|null} */
  function activeRoot() {
    const active = getActiveWorkspaceRoot();
    return typeof active === 'string' && active ? path.resolve(active) : null;
  }

  /** @param {string} root  resolved */
  async function isAcceptedRoot(root) {
    if (activeRoot() === root) return true;
    try {
      return (await isKnownWorkspaceRoot(root)) === true;
    } catch {
      // The folder list cannot be read: nothing is stored under an unchecked root.
      return false;
    }
  }

  /** @param {string} presetId */
  async function usable(presetId) {
    try {
      return (await isPresetUsable(presetId)) === true;
    } catch {
      // The model settings cannot be read: an entry not known to work is not chosen.
      return false;
    }
  }

  async function baseDefaultPresetId() {
    try {
      return (await readDefaultPresetId()) || null;
    } catch {
      // Unreadable model settings: the page shows no base default rather than a wrong one.
      return null;
    }
  }

  async function webSearchState() {
    try {
      return (await readWebSearchState()) || null;
    } catch {
      // Unreadable: the page offers no choice rather than a wrong one.
      return null;
    }
  }

  /** @param {string|undefined} own */
  async function describeWebSearch(own) {
    const state = await webSearchState();
    if (!state) return null;
    return { base: state.provider, workspace: own || null, effective: own || state.provider, keys: { ...state.keys } };
  }

  /**
   * The settings in `root`: the base kit's value, the workspace's own
   * (null for none, "as everywhere") and what applies.
   *
   * @param {string|null|undefined} rawRoot
   * @param {import('../../shared/contracts/settings').UiPrefs} [knownPrefs]
   * @returns {Promise<WorkspaceSettingsView|null>}
   */
  async function describe(rawRoot, knownPrefs) {
    if (typeof rawRoot !== 'string' || !rawRoot.trim()) return null;
    const root = path.resolve(rawRoot);
    const prefs = knownPrefs || await uiPrefsStore.readUIPrefs();
    const own = /** @type {Record<string, unknown>} */ (workspaceSettingsFor(prefs.workspaceScopes, root));
    /** @type {Record<string, KnowledgeSettingView>} */
    const knowledge = {};
    for (const key of Object.values(WORKSPACE_KNOWLEDGE_KEYS)) {
      knowledge[key] = {
        base: /** @type {Record<string, unknown>} */ (prefs)[key] !== false,
        workspace: typeof own[key] === 'boolean' ? /** @type {boolean} */ (own[key]) : null,
        effective: effectiveKnowledgeSwitch(prefs, root, key),
      };
    }
    const interpreter = resolveWorkspaceInterpreter(path, prefs, root);
    const ownPreset = typeof own.defaultPresetId === 'string' ? own.defaultPresetId : null;
    const ownUsable = ownPreset ? await usable(ownPreset) : null;
    const basePreset = await baseDefaultPresetId();
    const tools = scopeFor(prefs.workspaceScopes, root, WORKSPACE_SCOPE_KINDS.TOOLS);
    /** @type {'here'|'offHere'|null} */
    let readChatsHere = null;
    if (tools.on.includes(READ_CHATS_TOOL)) readChatsHere = 'here';
    else if (tools.off.includes(READ_CHATS_TOOL)) readChatsHere = 'offHere';
    return {
      root,
      knowledge,
      pythonInterpreter: {
        base: typeof prefs.pythonInterpreterPath === 'string' ? prefs.pythonInterpreterPath : '',
        workspace: typeof own.pythonInterpreterPath === 'string' ? own.pythonInterpreterPath : null,
        effective: interpreter.path,
        source: interpreter.source,
      },
      defaultModel: {
        base: basePreset,
        workspace: ownPreset,
        workspaceUsable: ownUsable,
        effective: ownPreset && ownUsable ? ownPreset : basePreset,
      },
      webSearch: await describeWebSearch(typeof own.webSearchProvider === 'string' ? own.webSearchProvider : undefined),
      // The servers its HTML pages may load from besides the known ones (#1709).
      previewHosts: Array.isArray(own.previewHosts) ? /** @type {string[]} */ ([...own.previewHosts]) : [],
      readChats: {
        base: isToolOnInBaseKit(prefs, READ_CHATS_TOOL),
        workspace: readChatsHere,
        effective: !chatDisabledToolNames(prefs, root, null).includes(READ_CHATS_TOOL),
      },
    };
  }

  /**
   * @param {unknown} raw  straight from the renderer
   */
  async function setSetting(raw) {
    const request = normalizeWorkspaceSettingRequest(raw);
    if (!request) return createSettingsError(createMessage('settings.error.workspaceSetting.invalid'));
    if (request.problem === INTERPRETER_PATH_PROBLEMS.ESCAPES) {
      return createSettingsError(createMessage('settings.error.workspaceSetting.interpreterEscapes'));
    }
    if (request.problem) return createSettingsError(createMessage('settings.error.workspaceSetting.interpreterRelative'));
    const root = path.resolve(request.root);
    if (!(await isAcceptedRoot(root))) {
      return createSettingsError(createMessage('settings.error.workspaceScope.unknownRoot'));
    }
    if (request.key === WORKSPACE_SETTING_KEYS.DEFAULT_MODEL && typeof request.value === 'string'
      && !(await usable(request.value))) {
      return createSettingsError(createMessage('settings.error.workspaceSetting.modelUnknown'));
    }
    if (request.key === WORKSPACE_SETTING_KEYS.WEB_SEARCH_PROVIDER && typeof request.value === 'string'
      && (await webSearchState())?.keys[request.value] !== true) {
      const names = /** @type {Record<string, string>} */ (WEB_SEARCH_PROVIDER_NAMES);
      return createSettingsError(createMessage('settings.error.workspaceSetting.searchKeyMissing', { provider: names[request.value] }));
    }
    // Set when the new workspace found no room among those kept already.
    let full = false;
    let stored;
    try {
      stored = await uiPrefsStore.updateUIPrefs((prefs) => {
        const workspaceScopes = applyWorkspaceSetting(prefs.workspaceScopes, root, request.key, request.value);
        if (request.value !== null && !workspaceScopes?.[root]) {
          full = true;
          return prefs;
        }
        const next = { ...prefs };
        if (workspaceScopes) next.workspaceScopes = workspaceScopes;
        else delete next.workspaceScopes;
        return next;
      });
    } catch {
      // The store kept the file as it was; nothing half-written stays.
      return createSettingsError(createMessage('settings.error.workspaceScope.saveFailed'));
    }
    if (full) {
      return createSettingsError(createMessage('settings.error.workspaceScope.full', { count: MAX_WORKSPACE_SCOPE_ROOTS }));
    }
    // The interpreter `run_python` offers is the open folder's: detected again
    // when that changed. Another folder's is detected when it is opened.
    if (request.key === WORKSPACE_SETTING_KEYS.PYTHON_INTERPRETER && activeRoot() === root && pythonSettings) {
      try {
        await pythonSettings.refresh();
      } catch {
        // The stored value stands; the next detection reads it.
      }
    }
    try {
      onChanged();
    } catch {
      // Whoever listens never holds the change up.
    }
    return { ...createSettingsOk(), root, settings: await describe(root, stored) };
  }

  return { setSetting, describe };
}

/**
 * What the Python runner asks for its interpreter (#1582): the workspace's
 * own path for `root` — the open folder when none is named — `./…` resolved
 * against it, else the global one. '' means "find one".
 *
 * @param {object} deps
 * @param {() => Promise<{ workspaceScopes?: unknown, pythonInterpreterPath?: unknown }>} deps.readUIPrefs
 * @param {Pick<typeof import('path'), 'resolve'>} deps.path
 * @param {() => string|null} deps.getActiveWorkspaceRoot
 * @returns {(root?: string|null) => Promise<{ path: string, source: 'workspace'|'base' }>}
 */
function createInterpreterOverrideReader({ readUIPrefs, path, getActiveWorkspaceRoot }) {
  return async (root) => {
    const wanted = root === undefined ? getActiveWorkspaceRoot() : root;
    const resolved = typeof wanted === 'string' && wanted ? path.resolve(wanted) : null;
    return resolveWorkspaceInterpreter(path, await readUIPrefs(), resolved);
  };
}

/**
 * Every interpreter the settings name (#1582): the global path and each
 * workspace's own, absolute, as given and by realpath — for the sandbox to
 * keep unwritable in every run (see `readInterpreterPaths` there). A venv's
 * `bin/python` is a link; the sandbox closes the folder it sits in, so the
 * link can neither be replaced nor renamed away, and the folder of what it
 * points to when that lies somewhere a run may write. A path that does not
 * exist yet is closed as well: a venv made later is made outside the sandbox.
 *
 * Unreadable settings give the last list read rather than none: a guard that
 * drops out on a read error would open the interpreter to the very next run.
 *
 * @param {object} deps
 * @param {() => Promise<{ workspaceScopes?: unknown, pythonInterpreterPath?: unknown }>} deps.readUIPrefs
 * @param {Pick<typeof import('path'), 'resolve'|'isAbsolute'>} deps.path
 * @param {{ realpath: (p: string) => Promise<string> }} deps.fs
 * @returns {() => Promise<string[]>}
 */
function createInterpreterPathsReader({ readUIPrefs, path, fs }) {
  /** @type {string[]} */
  let last = [];
  return async () => {
    let prefs;
    try {
      prefs = await readUIPrefs();
    } catch {
      // See above: the last list read keeps the guard up.
      return last;
    }
    const scopes = prefs?.workspaceScopes && typeof prefs.workspaceScopes === 'object' ? prefs.workspaceScopes : {};
    const configured = [
      resolveWorkspaceInterpreter(path, prefs, null).path,
      ...Object.keys(scopes).map((root) => resolveWorkspaceInterpreter(path, prefs, root))
        .filter((entry) => entry.source === 'workspace').map((entry) => entry.path),
    ].filter((p) => typeof p === 'string' && path.isAbsolute(p));
    /** @type {string[]} */
    const out = [];
    for (const given of configured) {
      const real = await fs.realpath(given).catch(() => /* not there (yet): the path as given is guarded */ null);
      for (const p of [given, real]) if (p && !out.includes(p)) out.push(p);
    }
    last = out;
    return out;
  };
}

module.exports = { createWorkspaceSettingsService, createInterpreterOverrideReader, createInterpreterPathsReader };
