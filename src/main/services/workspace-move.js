'use strict';

/**
 * A workspace found again under a new path (#1585, concept
 * `docs/concepts/workspace-concept.md` sections 3 and 9).
 *
 * Everything Snotra keeps for a workspace hangs on its folder's path, so a
 * folder that is moved or renamed leaves its setup behind and shows up as
 * *folder missing*. Two ways lead back to it:
 *
 *  - **By its id.** A folder that brings `.agents/workspace.json` carries the
 *    list's id. `offer` looks the id up among the lists the user has reviewed
 *    under other paths; when such a path is gone, the open folder is
 *    probably that workspace, moved. Probably: an id is copied with every
 *    copy of the folder. So `offer` only says so — it changes nothing — and
 *    a folder that is still there is never taken for moved at all.
 *  - **By the user's hand.** *Find …* on a missing folder in the switcher
 *    lets the user point at where it went; `describe` says what would come
 *    along.
 *
 * `move` carries it over, and only when asked: the grants of the signed
 * policy behind the system's confirmation (they loosen what the open folder
 * may do), the workspace's own tools, MCP servers, skills and settings, the
 * switches of its rules and hints, its sign (#1679), its chats, and the
 * switcher's entry. An execution tool that was on only there is switched on
 * again through its own confirmation (#1104). Phone access stays behind: it
 * is opened again by hand, and the dialog says so.
 *
 * Desktop only, like every change of the policy: the receipt comes from the
 * native dialog.
 */

const { createSettingsOk, createSettingsError } = require('../../shared/contracts/settings');
const { createMessage } = require('../../shared/contracts/message');
const { createTranslator } = require('../../shared/i18n');
const { parseSetupList } = require('../../shared/contracts/workspace-setup-list');
const {
  EXECUTION_TOOL_PREFS,
  WORKSPACE_SCOPE_CHOICES,
  WORKSPACE_SCOPE_KINDS,
  normalizeWorkspaceScopes,
} = require('../../shared/contracts/workspace-scopes');
const { isUntouched } = require('../../shared/contracts/workspace-kit');
const { moveWorkspaceSign } = require('../../shared/contracts/workspace-signs');
const { CONFIRMATION_ACTIONS, moveWorkspaceSubject } = require('../../application/permissions/user-confirmation');
const { workspaceHoldings, movedHoldings, holdsAnything, loosens } = require('./tool-policy-workspace-move');
const { moveWorkspaceDialog } = require('./tool-permission-dialogs');

/**
 * @typedef {import('./tool-policy-workspace-move').WorkspacePolicyHoldings} WorkspacePolicyHoldings
 * @typedef {import('../../shared/contracts/workspace-scopes').WorkspaceScope} WorkspaceScope
 *
 * What a move would carry, for the dialog: the policy's part, the
 * workspace's own items, and the chats.
 * @typedef {Object} MoveSummary
 * @property {WorkspacePolicyHoldings} policy
 * @property {{ tools: { on: string[], off: string[] }, mcpServers: { on: string[], off: string[] },
 *   skills: { on: string[], off: string[] }, readOnly: string[], folderSkills: string[], settings: string[] }} items
 *   `mcpServers` and `readOnly` (the servers that only read, #1685) by the name the user gave the server; `folderSkills` are the
 *   folder's own skills that are switched on
 * @property {number} chats
 * @property {boolean} phoneAccess  the folder was open to the phone; that stays behind
 */

const KINDS = [WORKSPACE_SCOPE_KINDS.TOOLS, WORKSPACE_SCOPE_KINDS.MCP_SERVERS, WORKSPACE_SCOPE_KINDS.SKILLS];

/**
 * @param {string} name
 */
function isExecutionTool(name) {
  return Object.prototype.hasOwnProperty.call(EXECUTION_TOOL_PREFS, name);
}

/**
 * @param {unknown} list
 * @returns {string[]}
 */
function names(list) {
  return Array.isArray(list) ? list.filter((entry) => typeof entry === 'string') : [];
}

/**
 * Two lists of a kind put together: what `moved` says wins over `kept`.
 *
 * @param {{ on?: string[], off?: string[] }|undefined} kept
 * @param {{ on?: string[], off?: string[] }|undefined} moved
 */
function mergeLists(kept, moved) {
  const movedOn = names(moved?.on);
  const movedOff = names(moved?.off);
  const on = [...names(kept?.on).filter((name) => !movedOff.includes(name)), ...movedOn];
  const off = [...names(kept?.off).filter((name) => !movedOn.includes(name)), ...movedOff];
  return { on: [...new Set(on)], off: [...new Set(off)] };
}

/**
 * @param {object} deps
 * @param {{ read: (root: string) => Promise<import('./workspace-setup-list-files').SetupListFile> }} deps.files
 * @param {{ read: () => Promise<any>, moveWorkspace: Function }} deps.toolPolicyStore
 * @param {import('../ports/ui-prefs-store-port').UiPrefsStorePort} deps.uiPrefsStore
 * @param {{ count: (root: string) => Promise<number>, moveAll: (from: string, to: string) => Promise<{ count?: number }> }} deps.chats
 * @param {{ entries: () => Promise<Array<{ path: string, missing: boolean }>>, remove: (path: string) => Promise<unknown> }} deps.folderHistory
 * @param {(root: string) => Promise<boolean>} deps.folderExists  false only when it is certainly gone
 * @param {(root: string) => Promise<boolean>} [deps.volumePresent]  whether the drive the folder was on is there
 * @param {() => string|null} deps.getActiveWorkspaceRoot
 * @param {(request: unknown) => Promise<any>} deps.setWorkspaceScope
 * @param {(root: string) => void} [deps.followWorkspaceItems]  servers and the interpreter follow the moved items
 * @param {() => Promise<string[]>} [deps.listPhoneWorkspaces]  folders open to the paired phone
 * @param {(root: string) => Promise<any>} [deps.describeConfiguration]  names the MCP servers
 * @param {(action: string, subject: string, prompt: any) => Promise<object|null>} deps.confirmLoosening
 * @param {() => Promise<boolean>} deps.canStoreLoosening
 * @param {(notify: () => void) => void} deps.afterPolicyChange
 * @param {typeof import('path')} deps.path
 * @param {string} deps.homeDir
 * @param {() => unknown} deps.getLocale
 */
function createWorkspaceMove({
  files,
  toolPolicyStore,
  uiPrefsStore,
  chats,
  folderHistory,
  folderExists,
  volumePresent = async () => true,
  getActiveWorkspaceRoot,
  setWorkspaceScope,
  followWorkspaceItems = () => {},
  listPhoneWorkspaces = async () => [],
  describeConfiguration = async () => null,
  confirmLoosening,
  canStoreLoosening,
  afterPolicyChange,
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

  /**
   * A path the renderer names as the folder that is gone: absolute, or null.
   *
   * @param {unknown} raw
   */
  function gonePath(raw) {
    if (typeof raw !== 'string' || !raw.trim() || raw.length > 4096 || !path.isAbsolute(raw)) return null;
    return path.resolve(raw);
  }

  /**
   * The workspace's own items in the preferences, by kind.
   *
   * @param {any} prefs
   * @param {string} root
   * @returns {WorkspaceScope|null}
   */
  function scopeOf(prefs, root) {
    const scopes = prefs?.workspaceScopes;
    return scopes && Object.hasOwn(scopes, root) ? scopes[root] : null;
  }

  /**
   * What moving `from` would carry.
   *
   * @param {string} from
   * @returns {Promise<MoveSummary>}
   */
  async function summarize(from) {
    const [policy, prefs, chatCount, phone] = await Promise.all([
      toolPolicyStore.read(),
      uiPrefsStore.readUIPrefs(),
      chats.count(from).catch(() => {
        // Counted as none: the move still carries them when it runs.
        return 0;
      }),
      listPhoneWorkspaces().catch(() => {
        // Without the list nothing is said about the phone; nothing is carried there anyway.
        return [];
      }),
    ]);
    const scope = scopeOf(prefs, from);
    /** @type {Map<string, string>} */
    let labels = new Map();
    if (scope?.mcpServers || scope?.mcpReadOnly) {
      const open = openRoot(null);
      const config = open ? await describeConfiguration(open).catch(() => {
        // The dialog then shows a server by its id; what moves is the same.
        return null;
      }) : null;
      labels = new Map((Array.isArray(config?.mcpServers) ? config.mcpServers : [])
        .filter((/** @type {any} */ server) => typeof server?.id === 'string' && typeof server.label === 'string' && server.label)
        .map((/** @type {any} */ server) => [server.id, server.label]));
    }
    /** @param {unknown} ids */
    const serverNames = (ids) => names(ids).map((id) => labels.get(id) || id);
    const folderSkills = prefs?.activeWorkspaceSkills;
    const items = {
      tools: { on: names(scope?.tools?.on), off: names(scope?.tools?.off) },
      mcpServers: { on: serverNames(scope?.mcpServers?.on), off: serverNames(scope?.mcpServers?.off) },
      skills: { on: names(scope?.skills?.on), off: names(scope?.skills?.off) },
      readOnly: serverNames(Object.keys(scope?.mcpReadOnly || {})),
      folderSkills: folderSkills && Object.hasOwn(folderSkills, from) ? names(folderSkills[from]) : [],
      settings: scope?.settings ? Object.keys(scope.settings) : [],
    };
    return {
      policy: workspaceHoldings(policy, from),
      items,
      chats: chatCount,
      phoneAccess: Array.isArray(phone) && phone.some((root) => typeof root === 'string' && path.resolve(root) === from),
    };
  }

  /**
   * @param {MoveSummary} summary
   */
  function carriesAnything(summary) {
    const { items } = summary;
    return holdsAnything(summary.policy) || summary.chats > 0
      || KINDS.some((kind) => items[/** @type {'tools'|'mcpServers'|'skills'} */ (kind)].on.length > 0
        || items[/** @type {'tools'|'mcpServers'|'skills'} */ (kind)].off.length > 0)
      || items.settings.length > 0 || items.readOnly.length > 0 || items.folderSkills.length > 0;
  }

  /**
   * Whether `from` is a workspace Snotra knows that is gone: the switcher
   * lists it, or something is kept for it.
   *
   * @param {string} from
   * @param {MoveSummary} summary
   */
  async function isGoneWorkspace(from, summary) {
    if (await folderExists(from)) return false;
    if (carriesAnything(summary)) return true;
    const entries = await folderHistory.entries().catch(() => {
      // Without the list the folder is not known to Snotra: nothing is taken from it.
      return [];
    });
    return entries.some((entry) => entry && typeof entry.path === 'string' && path.resolve(entry.path) === from);
  }

  /**
   * Whether the open folder is a workspace that was moved here: its setup
   * list's id was reviewed under a path that is gone. Changes nothing.
   *
   * @param {unknown} rawRoot  the open folder, or nothing for it
   */
  async function offer(rawRoot) {
    const root = openRoot(rawRoot);
    if (!root) return createSettingsError(createMessage('permissions.error.noWorkspace'));
    const none = { ...createSettingsOk(), root, state: 'none' };
    const file = await files.read(root);
    if (file.state !== 'present') return none;
    const parsed = parseSetupList(file.text);
    const id = parsed.ok ? parsed.list.id : null;
    if (!id) return none;
    const policy = await toolPolicyStore.read();
    const records = policy?.setupLists || {};
    // Reviewed here already: this folder answered for itself.
    if (records[root]?.id === id) return none;
    const candidates = Object.entries(records)
      .filter(([other, record]) => other !== root && record && record.id === id)
      .sort((a, b) => (b[1].reviewedAt || 0) - (a[1].reviewedAt || 0));
    for (const [from] of candidates) {
      // A folder with the same id that is still there is a copy, not a move.
      if (await folderExists(from)) continue;
      // On a drive that is not connected it may well still be: nothing is
      // offered then. The user can say so with *Find…*.
      if (!(await volumePresent(from))) continue;
      const summary = await summarize(from);
      return {
        ...createSettingsOk(),
        root,
        state: 'moved',
        from,
        name: (parsed.ok && parsed.list.name) || path.basename(root),
        carries: true,
        sameId: true,
        summary,
      };
    }
    return none;
  }

  /**
   * What carrying the workspace at `from` to the open folder would bring —
   * for *Find …*, where the user names the folder that is gone.
   *
   * @param {unknown} rawFrom
   */
  async function describe(rawFrom) {
    const root = openRoot(null);
    if (!root) return createSettingsError(createMessage('permissions.error.noWorkspace'));
    const from = gonePath(rawFrom);
    if (!from || from === root) return createSettingsError(createMessage('workspaceMove.error.notGone'));
    const summary = await summarize(from);
    if (!(await isGoneWorkspace(from, summary))) return createSettingsError(createMessage('workspaceMove.error.notGone'));
    const file = await files.read(root);
    const parsed = file.state === 'present' ? parseSetupList(file.text) : null;
    const id = parsed?.ok ? parsed.list.id : null;
    const known = summary.policy.setupListId;
    return {
      ...createSettingsOk(),
      root,
      state: 'moved',
      from,
      name: (parsed?.ok && parsed.list.name) || path.basename(root),
      // Nothing kept for it: there is nothing to ask, only an entry to replace.
      carries: carriesAnything(summary),
      // True or false when both sides have an id to compare, null otherwise.
      sameId: id && known ? id === known : null,
      summary,
    };
  }

  /**
   * The preferences of `from` moved to `to`: its own items and settings, the
   * switches of its rules and hints, and its sign. An execution tool on only at `from` is
   * left out here and returned, to be switched on with its confirmation.
   *
   * @param {string} from
   * @param {string} to
   * @returns {Promise<string[]>}  the execution tools to switch on at `to`
   */
  async function movePreferences(from, to) {
    /** @type {string[]} */
    let execution = [];
    const ruleFrom = `workspace:${from}#`;
    const hintFrom = `memory:workspace:${from}`;
    const instructionsFrom = `workspace-agents:${from}#`;
    /** @param {string} key */
    const rekey = (key) => {
      if (key.startsWith(ruleFrom)) return `workspace:${to}#${key.slice(ruleFrom.length)}`;
      if (key === hintFrom) return `memory:workspace:${to}`;
      if (key.startsWith(instructionsFrom)) return `workspace-agents:${to}#${key.slice(instructionsFrom.length)}`;
      return key;
    };
    await uiPrefsStore.updateUIPrefs((prefs) => {
      /** @type {any} */
      const next = { ...prefs };
      const scopes = { ...(prefs.workspaceScopes || {}) };
      const moved = scopes[from];
      if (moved) {
        execution = names(moved.tools?.on).filter(isExecutionTool);
        // What the folder only took over on opening is nobody's choice (#1696).
        const kept = isUntouched(prefs, to) ? {} : scopes[to] || {};
        /** @type {any} */
        const merged = { ...kept };
        for (const kind of KINDS) {
          const k = /** @type {'tools'|'mcpServers'|'skills'} */ (kind);
          if (!moved[k]) continue;
          const lists = mergeLists(kept[k], moved[k]);
          // Until it is confirmed here, a tool this folder left out stays out:
          // without either entry it would follow the switch of every workspace.
          if (k === 'tools') lists.off = [...new Set([...lists.off, ...names(kept.tools?.off).filter((name) => execution.includes(name))])];
          if (k === 'tools') lists.on = lists.on.filter((name) => !execution.includes(name) || names(kept.tools?.on).includes(name));
          merged[k] = lists;
        }
        // *Read only* of a server comes along (#1685); where both folders say something about one server, the moved one counts, as with the lists.
        if (moved.mcpReadOnly) merged.mcpReadOnly = { ...(kept.mcpReadOnly || {}), ...moved.mcpReadOnly };
        if (moved.settings) merged.settings = { ...(kept.settings || {}), ...moved.settings };
        scopes[to] = merged;
        delete scopes[from];
        const normalized = normalizeWorkspaceScopes(scopes);
        if (normalized) next.workspaceScopes = normalized;
        else delete next.workspaceScopes;
      }
      const skills = prefs.activeWorkspaceSkills;
      if (skills && Object.hasOwn(skills, from)) {
        next.activeWorkspaceSkills = { ...skills, [to]: [...new Set([...names(skills[to]), ...names(skills[from])])] };
        delete next.activeWorkspaceSkills[from];
      }
      // It is recognised by the sign it had, not by the one the new path was given on opening.
      const signs = moveWorkspaceSign(prefs.workspaceSigns, from, to);
      if (signs) next.workspaceSigns = signs;
      if (Array.isArray(prefs.disabledRules)) next.disabledRules = [...new Set(prefs.disabledRules.map(rekey))];
      if (Array.isArray(prefs.disabledInstructions)) next.disabledInstructions = [...new Set(prefs.disabledInstructions.map(rekey))];
      if (Array.isArray(prefs.dismissedKnowledgeHints)) next.dismissedKnowledgeHints = [...new Set(prefs.dismissedKnowledgeHints.map(rekey))];
      return next;
    });
    return execution;
  }

  /**
   * Carries the workspace at `from` — a folder that is gone — to the open
   * folder. The grants only after the system's confirmation.
   *
   * @param {() => void} notify
   * @param {unknown} raw  `{ root, from }`
   */
  async function move(notify, raw) {
    const data = raw && typeof raw === 'object' ? /** @type {Record<string, unknown>} */ (raw) : {};
    const to = openRoot(data.root);
    if (!to) return createSettingsError(createMessage('permissions.error.noWorkspace'));
    const from = gonePath(data.from);
    if (!from || from === to) return createSettingsError(createMessage('workspaceMove.error.notGone'));
    const summary = await summarize(from);
    // Checked again here, not taken from the offer: a folder that came back
    // in the meantime is no longer one to take a setup from.
    if (!(await isGoneWorkspace(from, summary))) return createSettingsError(createMessage('workspaceMove.error.notGone'));

    /** @type {object|null} */
    let confirmation = null;
    if (loosens(summary.policy)) {
      // Said before the dialog, so that no confirmation leads nowhere (#419).
      if (!(await canStoreLoosening())) return createSettingsError(createMessage('workspaceMove.error.needsEncryption'));
      const t = createTranslator(getLocale());
      confirmation = await confirmLoosening(
        CONFIRMATION_ACTIONS.MOVE_WORKSPACE,
        moveWorkspaceSubject(from, to, summary.policy),
        moveWorkspaceDialog({ from, to, holdings: movedHoldings(summary.policy, path, from, to) }, t, homeDir),
      );
      if (!confirmation) return createSettingsError(createMessage('workspaceMove.error.notConfirmed'), 'cancelled');
    }
    const stored = await toolPolicyStore.moveWorkspace(from, to, { confirmation });
    if (!stored.ok) return createSettingsError(stored.error);

    // The grants are over; what follows only rearranges what the user set up.
    const execution = await movePreferences(from, to);
    followWorkspaceItems(to);
    /** @type {string[]} */
    const notConfirmed = [];
    if (execution.length > 0) {
      let answer = null;
      try {
        answer = await setWorkspaceScope({ root: to, kind: WORKSPACE_SCOPE_KINDS.TOOLS, names: execution, scope: WORKSPACE_SCOPE_CHOICES.HERE });
      } catch {
        // Said below as not switched on; everything else stands.
        answer = null;
      }
      if (!answer?.ok) notConfirmed.push(...execution);
      else if (Array.isArray(answer.notConfirmed)) notConfirmed.push(...answer.notConfirmed);
    }
    let movedChats = 0;
    try {
      movedChats = (await chats.moveAll(from, to))?.count || 0;
    } catch {
      // The chats stay listed under the folder that is gone; the history can still move them.
      movedChats = 0;
    }
    await folderHistory.remove(from).catch(() => {
      // An entry left behind shows as missing, and can be removed by hand.
    });
    afterPolicyChange(notify);
    return {
      ...createSettingsOk(),
      root: to,
      from,
      chats: movedChats,
      ...(notConfirmed.length > 0 ? { notConfirmed } : {}),
    };
  }

  return { offer, describe, move };
}

module.exports = { createWorkspaceMove };
