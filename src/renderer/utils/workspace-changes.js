// Reading a workspace and changing it, apart from any page (#1682): what the
// workspace page asks main for, the call behind every item of a row's menu,
// and how such a change is taken back. The page's menus and the field that
// finds everything go through the same calls, so a check main makes — the
// system's question before commands, a host, a folder — cannot be missed by
// taking the other way.

import contracts from '../generated/contracts.js';
import { ENVIRONMENT_MENU_KIND, GRANT_KINDS, MENU_ACTIONS, SETTING_MENU_KIND, programPathsOf } from './workspace-page-view.js';
import { promoteScopeItems } from './workspace-promotion.js';
import { isCancelledResult } from '../state/tool-permissions.js';

const { WORKSPACE_SCOPE_CHOICES, WORKSPACE_SCOPE_KINDS } = contracts;

async function ask(fn) {
  try {
    return typeof fn === 'function' ? (await fn()) ?? null : null;
  } catch (err) {
    console.warn('[workspace page] a source failed:', err?.message ?? err);
    return null;
  }
}

/**
 * Everything `describeWorkspacePage()` needs for the folder `root`; a
 * question that failed is null.
 *
 * @param {object} api
 * @param {string} root
 */
export async function readWorkspace(api, root) {
  const [config, catalog, python, overview, permissions, knowledge, memory, releases, developer, llm, list, unused] = await Promise.all([
    ask(() => api.getChatConfiguration?.({ invokedSkills: [], scope: 'workspace' })),
    ask(() => api.getMcpCatalog?.()),
    ask(() => api.getPythonState?.()),
    ask(() => api.getSandboxOverview?.()),
    ask(() => api.getToolPermissionState?.()),
    ask(() => api.getKnowledgeState?.()),
    ask(() => api.getMemory?.()),
    ask(() => api.remote?.getReleases?.()),
    ask(() => api.developerMode?.get?.()),
    // The models a workspace can start with (#1582).
    ask(() => api.getLLMState?.()),
    // The folder's setup list (#1584).
    ask(() => api.reviewSetupList?.(root)),
    // What its last chats had no use for (#1686).
    ask(() => api.getUnusedInWorkspace?.(root)),
  ]);
  const workspace = (overview?.workspaces || []).find((ws) => ws?.root === root) || null;
  const paths = programPathsOf(workspace, overview);
  let files = null;
  if (paths.length > 0 && typeof api.checkProgramFiles === 'function') {
    const answer = await ask(() => api.checkProgramFiles(paths));
    files = answer?.ok ? answer.files : null;
  }
  return {
    config, catalog, python, overview, permissions, knowledge, memory, releases, llm, files,
    developer: developer?.on === true,
    setupList: list?.ok && list.root === root ? list : null,
    unused: unused?.ok ? unused : null,
  };
}

/** A grant of this workspace taken away (#1583): each kind through the call that removes it. */
function removeGrant(api, root, grant) {
  switch (grant.kind) {
    case GRANT_KINDS.HOST: return api.removeWorkspaceToolHost?.(grant.key, root) ?? null;
    case GRANT_KINDS.FOLDER: return api.removeReadFolder?.(grant.key, { scope: 'workspace', root }) ?? null;
    case GRANT_KINDS.PROGRAM: return api.removeProgramAllowance?.(grant.key, { scope: 'workspace', root }) ?? null;
    case GRANT_KINDS.ENVIRONMENT: return api.removeEnvironmentVariable?.({ scope: 'workspace', root, name: grant.key }) ?? null;
    default: return null;
  }
}

/**
 * Asks main for the change an item of a row's menu stands for. Main checks
 * it, asks the user where it has to, and has the last word.
 *
 * @param {object} api
 * @param {string} root
 * @param {{ menu: { kind: string } }} entry  the row
 * @param {object} item  an item of its menu
 * @returns {Promise<object|null>}  main's answer; null where the call does not exist
 */
export async function applyMenuItem(api, root, entry, item) {
  switch (item.action) {
    case MENU_ACTIONS.PROMOTE_SCOPE:
      return promoteScopeItems({ api, root, kind: entry.menu.kind, names: item.names });
    case MENU_ACTIONS.MOVE_SKILL: {
      if (typeof api.makeSkillGlobal !== 'function') return null;
      const answer = await api.makeSkillGlobal(item.name);
      // Main says a refusal in a dialog of its own; a cancel changes nothing.
      if (answer?.cancelled) return { ok: false, reason: 'cancelled' };
      return answer?.ok ? answer : { ok: false, error: answer?.error };
    }
    case MENU_ACTIONS.REMOVE_GRANT:
      return removeGrant(api, root, item.grant);
    case MENU_ACTIONS.PROMOTE_GRANT:
      return typeof api.makeGrantGlobal === 'function' ? api.makeGrantGlobal({ ...item.grant, root }) : null;
    case MENU_ACTIONS.MODE:
      return typeof api.setWorkspaceMode === 'function' ? api.setWorkspaceMode(item.value) : null;
    case MENU_ACTIONS.SANDBOX:
      return typeof api.setWorkspaceSandbox === 'function' ? api.setWorkspaceSandbox(item.value, root) : null;
    case MENU_ACTIONS.PHONE:
      return typeof api.remote?.setReleased === 'function' ? api.remote.setReleased(root, item.value) : null;
    case MENU_ACTIONS.ADD_SCOPE:
      return typeof api.setWorkspaceScope === 'function'
        ? api.setWorkspaceScope({ root, kind: item.kind, names: item.names, scope: item.scope })
        : null;
    case MENU_ACTIONS.REMOVE_RULE:
      return typeof api.removeToolPermissionRule === 'function' ? api.removeToolPermissionRule(item.ruleId) : null;
    case MENU_ACTIONS.ADD_FOLDER:
      return typeof api.addReadFolder === 'function' ? api.addReadFolder({ scope: 'workspace', root, write: item.write === true }) : null;
    default:
      break;
  }
  if (entry.menu.kind === ENVIRONMENT_MENU_KIND) {
    if (typeof api.removeEnvironmentVariable !== 'function') return null;
    return api.removeEnvironmentVariable({ scope: 'workspace', root, name: item.name });
  }
  if (entry.menu.kind === SETTING_MENU_KIND) {
    if (typeof api.setWorkspaceSetting !== 'function') return null;
    return api.setWorkspaceSetting({ root, key: item.key, value: item.value });
  }
  if (typeof api.setWorkspaceScope !== 'function') return null;
  return api.setWorkspaceScope({
    root,
    // A single tool of a server is changed from the server's row (#1685).
    kind: item.kind || entry.menu.kind,
    names: item.names,
    scope: item.choice,
    ...(Array.isArray(item.reads) ? { reads: item.reads } : {}),
  });
}

/**
 * What puts an MCP server back where it was (#1685): on, off or *Only here*,
 * and with it whether it only read and what the user had said reads besides.
 * One thing stays: a server that was off and was set to *Read only* is off
 * again, but remembers *Read only* — undoing never leaves it with more.
 */
function serverItemThatUndoes({ scope, reads }, { choice, names }) {
  const { ALL_TOOLS, FOLLOW, HERE, INHERIT, OFF_HERE, READ_ONLY } = WORKSPACE_SCOPE_CHOICES;
  const kept = Array.isArray(reads) ? { reads } : {};
  if (scope === 'offHere') return { choice: OFF_HERE, names, ...kept };
  if (scope === 'here') return choice === READ_ONLY && !kept.reads ? { choice: ALL_TOOLS, names } : { choice: HERE, names, ...kept };
  // It was off everywhere: a row says *as everywhere* then as well.
  if (choice === HERE) return { choice: kept.reads ? FOLLOW : INHERIT, names };
  return kept.reads ? { choice: READ_ONLY, names, ...kept } : { choice: INHERIT, names };
}

/** What puts a scope back where it was. */
const SCOPE_BEFORE = Object.freeze({
  // Off in the base kit and switched on here: as everywhere again.
  [WORKSPACE_SCOPE_CHOICES.HERE]: WORKSPACE_SCOPE_CHOICES.INHERIT,
});

/**
 * The item that takes `item` back, worked out from the row as it was before:
 * for the same names, so that a group ends up exactly where it stood. Null
 * for a change without one step back.
 *
 * It goes through `applyMenuItem()` like any other: taking a restriction back
 * allows something again, and main asks for that as it always does.
 *
 * @param {{ scope?: string|null, reads?: string[]|null, menu: { kind: string, items: object[] } }} before
 * @param {object} item  the item that was chosen
 */
export function itemThatUndoes(before, item) {
  const items = before.menu.items;
  // One picked from a list: the one that was picked before, or none of its own.
  if (typeof item.checked === 'boolean') {
    const old = items.find((candidate) => candidate.checked === true);
    if (old) return old;
    return before.menu.kind === SETTING_MENU_KIND ? { choice: WORKSPACE_SCOPE_CHOICES.INHERIT, key: item.key, value: null } : null;
  }
  // The sandbox, the phone: the other way round.
  if (item.action === MENU_ACTIONS.SANDBOX || item.action === MENU_ACTIONS.PHONE) return { ...item, value: !item.value };
  if (item.action) return null;
  if (before.menu.kind === WORKSPACE_SCOPE_KINDS.MCP_SERVERS) return serverItemThatUndoes(before, item);
  const own = items.some((candidate) => candidate.choice === WORKSPACE_SCOPE_CHOICES.INHERIT);
  if (before.menu.kind === SETTING_MENU_KIND) {
    // A switch the workspace had set itself was the other way; one it had not goes back to none.
    return { choice: WORKSPACE_SCOPE_CHOICES.INHERIT, key: item.key, value: own ? before.scope !== 'offHere' : null };
  }
  if (item.choice === WORKSPACE_SCOPE_CHOICES.INHERIT) {
    return { choice: before.scope === 'offHere' ? WORKSPACE_SCOPE_CHOICES.OFF_HERE : WORKSPACE_SCOPE_CHOICES.HERE, names: item.names };
  }
  const choice = SCOPE_BEFORE[item.choice] || (before.scope === 'here' ? WORKSPACE_SCOPE_CHOICES.HERE : WORKSPACE_SCOPE_CHOICES.INHERIT);
  return { choice, names: item.names };
}

// ── Tidying up (#1686) ──────────────────────────────────────────────────

/**
 * Puts things away, one after the other, each through the call its row's own
 * menu makes. It only ever takes something from the workspace, so main asks
 * nothing.
 *
 * @param {object} api
 * @param {string} root
 * @param {Array<{ entry: object, item: object }>} things  from `describeUnused()`
 * @returns {Promise<{ done: object[], failed: object[], error: unknown }>}
 */
export async function putAway(api, root, things) {
  const done = [];
  const failed = [];
  let error = null;
  for (const thing of things) {
    const answer = await ask(() => applyMenuItem(api, root, thing.entry, thing.item));
    if (answer?.ok) done.push(thing);
    else {
      failed.push(thing);
      error ||= answer?.error || null;
    }
  }
  return { done, failed, error };
}

/** The calls that bring things back, those of one sort together where one question can cover them. */
function callsBack(api, root, things) {
  const grants = (kind) => things.filter((thing) => thing.item.grant?.kind === kind);
  const calls = [];
  const hosts = grants(GRANT_KINDS.HOST);
  if (hosts.length) calls.push({ things: hosts, run: () => api.addSandboxHosts?.({ hosts: hosts.map((thing) => thing.item.grant.key), scope: 'workspace', root }) });
  const folders = grants(GRANT_KINDS.FOLDER);
  // Main knows the folders it took away; the paths only say which of them.
  if (folders.length) calls.push({ things: folders, run: () => api.restoreReadFolders?.({ root, paths: folders.map((thing) => thing.item.grant.key) }) });
  for (const thing of grants(GRANT_KINDS.PROGRAM)) {
    const { path, domains, writePaths, readPaths, trustd, variables, script } = thing.entry.allowance;
    calls.push({
      things: [thing],
      run: () => api.setProgramAllowance?.({
        program: path, domains, writePaths, readPaths, trustd, variables, credentials: [], script: Boolean(script), scope: 'workspace', root,
      }),
    });
  }
  for (const thing of things) {
    if (thing.item.grant) continue;
    calls.push({ things: [thing], run: () => applyMenuItem(api, root, thing.entry, itemThatUndoes(thing.entry, thing.item)) });
  }
  return calls;
}

/**
 * Brings back what `putAway()` took. What was a grant is granted again, by
 * the same calls as any grant: main asks the user, and a no leaves the thing
 * away.
 *
 * @param {object} api
 * @param {string} root
 * @param {Array<{ key: string, entry: object, item: object }>} things  the rows as they were before
 * @returns {Promise<{ back: object[], left: object[], error: unknown }>}
 */
export async function bringBack(api, root, things) {
  const back = [];
  const left = [];
  let error = null;
  for (const call of callsBack(api, root, things)) {
    const answer = await ask(call.run);
    // Folders to read and folders to change are two questions; one can be answered with no.
    const restored = Array.isArray(answer?.restored) ? new Set(answer.restored) : null;
    const declined = new Set(Array.isArray(answer?.notConfirmed) ? answer.notConfirmed : []);
    for (const thing of call.things) {
      const isBack = restored ? restored.has(thing.item.grant.key) : answer?.ok === true && !(thing.item.names || []).some((name) => declined.has(name));
      (isBack ? back : left).push(thing);
    }
    if (!answer?.ok && !isCancelledResult(answer)) error ||= answer?.error || null;
  }
  return { back, left, error };
}
