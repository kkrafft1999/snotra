'use strict';

/**
 * *Make available everywhere* for a workspace's own grant (#1583, concept
 * `docs/concepts/workspace-concept.md` section 2, rule 5): a host, a kept
 * folder, a program allowance or an environment variable moves from one
 * workspace into the base kit.
 *
 * What a grant may do grows with the move — every workspace gets it — so it
 * is confirmed natively with the same dialog and receipt as adding it for
 * every workspace from the settings (#980); the store refuses without the
 * receipt. The renderer only names the kind, the workspace and the entry's
 * key; the entry itself is read here from the signed policy, so nothing the
 * renderer makes up reaches the base kit. Desktop only, like every other
 * change to the policy.
 *
 * The move is a write to the base kit followed by taking the entry out of
 * the workspace. A program allowance moves in one write (the store's move,
 * #1119); for the other kinds a failure after the first write leaves the
 * grant in both places, which grants nothing more than the base kit already
 * does.
 *
 * `makeGrantLocal` is the way back (#1691): out of the base kit, into the one
 * workspace named. That one keeps what it had and the others lose it, so it
 * only tightens and needs no dialog of main's; the renderer asks in its list.
 */

const { createSettingsOk, createSettingsError } = require('../../shared/contracts/settings');
const { createMessage } = require('../../shared/contracts/message');
const { createTranslator } = require('../../shared/i18n');
const { isRedirectVariable } = require('../../shared/contracts/program-allowances');
const {
  CONFIRMATION_ACTIONS,
  environmentVariableSubject,
  globalHostsSubject,
  programAllowanceSubject,
  readFoldersSubject,
} = require('../../application/permissions/user-confirmation');
const {
  environmentVariableDialog,
  globalHostsDialog,
  programAllowanceDialog,
  readFoldersDialog,
} = require('./tool-permission-dialogs');

/** The kinds of grant a workspace can hand to the base kit. */
const GRANT_KINDS = Object.freeze({
  HOST: 'host',
  FOLDER: 'folder',
  PROGRAM: 'program',
  ENVIRONMENT: 'environment',
});

const KIND_LIST = Object.values(GRANT_KINDS);

/** The longest key accepted: a path, a host or a variable name. */
const MAX_KEY_CHARS = 4096;

/**
 * @param {unknown} raw  straight from the renderer
 * @returns {{ kind: string, root: unknown, key: string } | null}
 */
function normalizeGrantRequest(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const data = /** @type {Record<string, unknown>} */ (raw);
  const kind = typeof data.kind === 'string' && KIND_LIST.includes(data.kind) ? data.kind : null;
  const key = typeof data.key === 'string' ? data.key : '';
  if (!kind || !key || key.length > MAX_KEY_CHARS) return null;
  return { kind, root: data.root, key };
}

/**
 * @param {object} deps
 * @param {{ read: () => Promise<any>, addGlobalHosts: Function, removeWorkspaceHost: Function,
 *   addReadFolders: Function, removeReadFolder: Function, setProgramAllowance: Function,
 *   setEnvironmentVariable: Function, removeEnvironmentVariable: Function,
 *   moveGrantToWorkspace: Function }} deps.toolPolicyStore
 * @param {(raw: unknown) => Promise<string|null>} deps.rootFor  a workspace main knows, or null
 * @param {(action: string, subject: string, prompt: any) => Promise<object|null>} deps.confirmLoosening
 * @param {() => Promise<boolean>} deps.canStoreLoosening
 * @param {(folder: { path: string, file?: boolean, write?: boolean }) => Promise<boolean>} deps.folderAllowed
 * @param {() => unknown} deps.getLocale
 * @param {string} [deps.homeDir]
 * @param {(notify: () => void) => void} deps.afterPolicyChange
 */
function createWorkspaceGrantPromotion({
  toolPolicyStore,
  rootFor,
  confirmLoosening,
  canStoreLoosening,
  folderAllowed,
  getLocale,
  homeDir = '',
  afterPolicyChange,
}) {
  const notConfirmed = () => createSettingsError(createMessage('permissions.makeGlobal.error.notConfirmed'), 'cancelled');
  const gone = (/** @type {string} */ name) => createSettingsError(createMessage('permissions.makeGlobal.error.notFound', { name }));

  /**
   * @param {any} state
   * @param {string} root
   * @param {string} host
   */
  async function host(state, root, host) {
    if (!(state.workspaceHosts?.[root] || []).includes(host)) return gone(host);
    const t = createTranslator(getLocale());
    const confirmation = await confirmLoosening(CONFIRMATION_ACTIONS.GLOBAL_HOSTS, globalHostsSubject([host]), globalHostsDialog([host], t));
    if (!confirmation) return notConfirmed();
    const added = await toolPolicyStore.addGlobalHosts([host], { confirmation });
    if (!added.ok) return createSettingsError(added.error);
    const removed = await toolPolicyStore.removeWorkspaceHost(root, host);
    if (!removed.ok) return createSettingsError(removed.error);
    return null;
  }

  /**
   * @param {any} state
   * @param {string} root
   * @param {string} path
   */
  async function folder(state, root, path) {
    const entry = (state.workspaceReadFolders?.[root] || []).find((/** @type {{ path: string }} */ f) => f.path === path);
    if (!entry) return gone(path);
    /** @type {{ path: string, file?: true, write?: true }} */
    const moved = { path: entry.path };
    if (entry.file === true) moved.file = true;
    if (entry.write === true) moved.write = true;
    // Held to the same lines as a folder picked for every workspace.
    if (!(await folderAllowed(moved))) {
      return createSettingsError(createMessage(
        moved.write ? 'permissions.writeFolders.error.notAllowed' : 'permissions.readFolders.error.notAllowed',
        { path },
      ));
    }
    const access = moved.write ? 'write' : 'read';
    const confirmation = await confirmLoosening(
      CONFIRMATION_ACTIONS.READ_FOLDERS,
      readFoldersSubject([path], null, access),
      readFoldersDialog([path], null, createTranslator(getLocale()), access),
    );
    if (!confirmation) return notConfirmed();
    const added = await toolPolicyStore.addReadFolders([moved], { root: null, confirmation });
    if (!added.ok) return createSettingsError(added.error);
    const removed = await toolPolicyStore.removeReadFolder(path, { root });
    if (!removed.ok) return createSettingsError(removed.error);
    return null;
  }

  /**
   * @param {any} state
   * @param {string} root
   * @param {string} path  the program's path
   */
  async function program(state, root, path) {
    const entry = (state.workspaceProgramAllowances?.[root] || []).find((/** @type {{ path: string }} */ a) => a.path === path);
    if (!entry) return gone(path);
    const confirmation = await confirmLoosening(
      CONFIRMATION_ACTIONS.PROGRAM_ALLOWANCE,
      programAllowanceSubject(entry.path, null),
      programAllowanceDialog(entry, createTranslator(getLocale()), homeDir, null),
    );
    if (!confirmation) return notConfirmed();
    // The store's move: its credentials keep their stored values (#1262).
    const moved = await toolPolicyStore.setProgramAllowance(entry, { root: null, replacePath: entry.path, replaceRoot: root, confirmation });
    if (!moved.ok) return createSettingsError(moved.error);
    return null;
  }

  /**
   * @param {any} state
   * @param {string} root
   * @param {string} name
   */
  async function environment(state, root, name) {
    const entry = (state.workspaceEnvironment?.[root] || []).find((/** @type {{ name: string }} */ v) => v.name === name);
    if (!entry) return gone(name);
    const variable = { name: entry.name, value: entry.value };
    const confirmation = await confirmLoosening(
      CONFIRMATION_ACTIONS.ENVIRONMENT_VARIABLE,
      environmentVariableSubject(variable.name, variable.value, null),
      environmentVariableDialog(variable, createTranslator(getLocale()), { homeDir, root: null, redirect: isRedirectVariable(variable.name) }),
    );
    if (!confirmation) return notConfirmed();
    const added = await toolPolicyStore.setEnvironmentVariable(variable, { root: null, previousName: null, confirmation });
    if (!added.ok) return createSettingsError(added.error);
    const removed = await toolPolicyStore.removeEnvironmentVariable(variable.name, { root });
    if (!removed.ok) return createSettingsError(removed.error);
    return null;
  }

  const MOVES = Object.freeze({
    [GRANT_KINDS.HOST]: host,
    [GRANT_KINDS.FOLDER]: folder,
    [GRANT_KINDS.PROGRAM]: program,
    [GRANT_KINDS.ENVIRONMENT]: environment,
  });

  /**
   * `{ kind, root, key }`: the host, the folder's path, the program's path or the variable's name.
   *
   * @param {() => void} notify
   * @param {unknown} raw  straight from the renderer
   */
  async function makeGrantGlobal(notify, raw) {
    const request = normalizeGrantRequest(raw);
    if (!request) return createSettingsError(createMessage('permissions.makeGlobal.error.invalid'));
    const root = await rootFor(request.root);
    if (!root) return createSettingsError(createMessage('permissions.error.noWorkspace'));
    // Said before the dialog, so that no confirmation leads nowhere (#419).
    if (!(await canStoreLoosening())) return createSettingsError(createMessage('permissions.makeGlobal.error.needsEncryption'));
    const state = await toolPolicyStore.read();
    const move = /** @type {Record<string, (state: any, root: string, key: string) => Promise<any>>} */ (MOVES)[request.kind];
    const refusal = await move(state, root, request.key);
    if (refusal) return refusal;
    afterPolicyChange(notify);
    return { ...createSettingsOk(), kind: request.kind, key: request.key };
  }

  /**
   * `{ kind, root, key }` as above: the grant every workspace has, from now on only in `root`.
   *
   * @param {() => void} notify
   * @param {unknown} raw  straight from the renderer
   */
  async function makeGrantLocal(notify, raw) {
    const request = normalizeGrantRequest(raw);
    if (!request) return createSettingsError(createMessage('permissions.makeLocal.error.invalid'));
    const root = await rootFor(request.root);
    if (!root) return createSettingsError(createMessage('permissions.error.noWorkspace'));
    const moved = await toolPolicyStore.moveGrantToWorkspace(request.kind, request.key, root);
    if (!moved.ok) return createSettingsError(moved.error);
    afterPolicyChange(notify);
    return { ...createSettingsOk(), kind: request.kind, key: request.key };
  }

  return { makeGrantGlobal, makeGrantLocal };
}

module.exports = { createWorkspaceGrantPromotion, GRANT_KINDS, normalizeGrantRequest };
