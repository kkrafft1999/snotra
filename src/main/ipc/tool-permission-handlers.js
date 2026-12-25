'use strict';

/**
 * The channels of the tool permissions (#66). What a change needs, which
 * confirmation it asks for and what it voids is decided in
 * `services/tool-permission-service.js` (#1006); these handlers parse,
 * delegate, show the native folder picker and tell the asking window to read
 * the state again.
 */

const { createSettingsOk, createSettingsError } = require('../../shared/contracts/settings');
const { createMessage } = require('../../shared/contracts/message');
const { createTranslator } = require('../../shared/i18n');

/**
 * @typedef {import('electron').WebContents} Sender
 * @typedef {ReturnType<typeof import('../services/tool-permission-service').createToolPermissionService>} ToolPermissionService
 */

/**
 * @param {object} deps
 * @param {import('./trusted-sender').GuardedIpcMain} deps.ipcMain
 * @param {ToolPermissionService} deps.permissions
 * @param {Pick<ReturnType<typeof import('../adapters/tool-approval-adapter').createToolApprovalAdapter>, 'subscribe'>} deps.approvals
 * @param {Pick<import('electron').Dialog, 'showOpenDialog'>|null} [deps.dialog]
 * @param {() => import('electron').BrowserWindow|null} [deps.getMainWindow]
 * @param {() => unknown} [deps.getLocale]
 * @param {string} [deps.homeDir]
 * @param {Record<string, string>} deps.REQ
 * @param {Record<string, string>} deps.PUSH
 */
function registerToolPermissionHandlers({
  ipcMain,
  permissions,
  approvals,
  // Only the folder picker of program allowances (#408); confirmations go
  // through the user-confirmation port inside the service.
  dialog = null,
  getMainWindow = () => null,
  // Interface language for the native folder picker (#353), read afresh each time.
  getLocale = () => undefined,
  homeDir = '',
  REQ,
  PUSH,
}) {
  if (!permissions || !approvals) {
    throw new Error('registerToolPermissionHandlers requires the permission service and approvals.');
  }

  /**
   * Tells the window that asked to read the permission state again.
   *
   * @param {Sender|null|undefined} sender
   */
  const notifier = (sender) => () => {
    if (sender && typeof sender.send === 'function' && !sender.isDestroyed?.()) {
      sender.send(PUSH.TOOL_PERMISSIONS_CHANGED, {});
    }
  };

  ipcMain.handle(REQ.TOOL_PERMISSIONS_GET_STATE, async () => permissions.buildState());
  ipcMain.handle(REQ.TOOL_PERMISSIONS_GET_SECURITY_OVERVIEW, async () => permissions.buildSecurityOverview());
  ipcMain.handle(REQ.TOOL_PERMISSIONS_GET_SANDBOX_OVERVIEW, async () => permissions.buildSandboxOverview());

  ipcMain.handle(REQ.TOOL_PERMISSIONS_SET_MODE, async (event, rawMode) =>
    permissions.setMode(notifier(event.sender), rawMode));
  ipcMain.handle(REQ.TOOL_PERMISSIONS_ADD_RULE, async (event, rawRule) =>
    permissions.addRule(notifier(event.sender), rawRule));
  ipcMain.handle(REQ.TOOL_PERMISSIONS_REMOVE_RULE, async (event, ruleId) =>
    permissions.removeRule(notifier(event.sender), ruleId));
  ipcMain.handle(REQ.TOOL_PERMISSIONS_SET_SENSITIVE_PATHS, async (event, rawPatterns) =>
    permissions.setSensitivePaths(notifier(event.sender), rawPatterns));
  ipcMain.handle(REQ.TOOL_PERMISSIONS_CLEAR_SESSION_GRANTS, async (event) =>
    permissions.clearSessionGrants(notifier(event.sender)));
  ipcMain.handle(REQ.TOOL_PERMISSIONS_REVOKE_SESSION_GRANT, async (event, grantId) =>
    permissions.revokeSessionGrant(notifier(event.sender), grantId));
  ipcMain.handle(REQ.TOOL_PERMISSIONS_REMOVE_WORKSPACE_HOST, async (event, rawHost, rawRoot) =>
    permissions.removeWorkspaceHost(notifier(event.sender), rawHost, rawRoot));
  ipcMain.handle(REQ.TOOL_PERMISSIONS_RESET_WORKSPACE_RULES, async (event) =>
    permissions.resetWorkspaceRules(notifier(event.sender)));
  ipcMain.handle(REQ.TOOL_PERMISSIONS_SET_WORKSPACE_SANDBOX, async (event, enabled, rawRoot) =>
    permissions.setWorkspaceSandbox(notifier(event.sender), enabled, rawRoot));
  ipcMain.handle(REQ.TOOL_PERMISSIONS_SET_WORKSPACE_MODE, async (event, rawMode) =>
    permissions.setWorkspaceMode(notifier(event.sender), rawMode));
  ipcMain.handle(REQ.TOOL_PERMISSIONS_SET_PROGRAM_ALLOWANCE, async (event, raw) =>
    permissions.setProgramAllowance(notifier(event.sender), raw));
  ipcMain.handle(REQ.TOOL_PERMISSIONS_REMOVE_PROGRAM_ALLOWANCE, async (event, rawPath, rawScope) =>
    permissions.removeProgramAllowance(notifier(event.sender), rawPath, rawScope));
  ipcMain.handle(REQ.TOOL_PERMISSIONS_SET_ENVIRONMENT_VARIABLE, async (event, raw) =>
    permissions.setEnvironmentVariable(notifier(event.sender), raw));
  ipcMain.handle(REQ.TOOL_PERMISSIONS_REMOVE_ENVIRONMENT_VARIABLE, async (event, raw) =>
    permissions.removeEnvironmentVariable(notifier(event.sender), raw));
  ipcMain.handle(REQ.TOOL_PERMISSIONS_MAKE_GRANT_GLOBAL, async (event, raw) =>
    permissions.makeGrantGlobal(notifier(event.sender), raw));
  ipcMain.handle(REQ.TOOL_PERMISSIONS_MAKE_GRANT_LOCAL, async (event, raw) =>
    permissions.makeGrantLocal(notifier(event.sender), raw));
  // The open folder's setup list (#1584): reading it changes nothing; accepting is confirmed natively.
  ipcMain.handle(REQ.TOOL_PERMISSIONS_REVIEW_SETUP_LIST, async (_event, rawRoot) => permissions.reviewSetupList(rawRoot));
  ipcMain.handle(REQ.TOOL_PERMISSIONS_ACCEPT_SETUP_LIST, async (event, raw) =>
    permissions.acceptSetupList(notifier(event.sender), raw));
  // A workspace moved to the open folder (#1585): the offer and the summary change nothing; the move is confirmed natively.
  ipcMain.handle(REQ.TOOL_PERMISSIONS_OFFER_WORKSPACE_MOVE, async (_event, rawRoot) => permissions.offerWorkspaceMove(rawRoot));
  ipcMain.handle(REQ.TOOL_PERMISSIONS_DESCRIBE_WORKSPACE_MOVE, async (_event, rawFrom) => permissions.describeWorkspaceMove(rawFrom));
  ipcMain.handle(REQ.TOOL_PERMISSIONS_MOVE_WORKSPACE, async (event, raw) =>
    permissions.moveWorkspace(notifier(event.sender), raw));
  // The welcome of a new workspace (#1585): looking changes nothing; a folder outside is confirmed natively.
  ipcMain.handle(REQ.TOOL_PERMISSIONS_REVIEW_ARRIVAL, async (_event, raw) => permissions.reviewWorkspaceArrival(raw));
  ipcMain.handle(REQ.TOOL_PERMISSIONS_NOTE_WELCOMED, async (_event, rawRoot) => permissions.noteWorkspaceWelcomed(rawRoot));
  ipcMain.handle(REQ.TOOL_PERMISSIONS_ACCEPT_SUGGESTIONS, async (event, raw) =>
    permissions.acceptWorkspaceSuggestions(notifier(event.sender), raw));
  // *Set up like…* (#1585): the grants picked from the other workspace are confirmed natively.
  ipcMain.handle(REQ.TOOL_PERMISSIONS_DESCRIBE_SET_UP_LIKE, async (_event, raw) => permissions.describeSetUpLike(raw));
  ipcMain.handle(REQ.TOOL_PERMISSIONS_ACCEPT_SET_UP_LIKE, async (event, raw) =>
    permissions.acceptSetUpLike(notifier(event.sender), raw));
  ipcMain.handle(REQ.TOOL_PERMISSIONS_ADD_HOSTS, async (event, raw) =>
    permissions.addHosts(notifier(event.sender), raw));
  ipcMain.handle(REQ.TOOL_PERMISSIONS_REMOVE_GLOBAL_HOST, async (event, rawHost) =>
    permissions.removeGlobalHost(notifier(event.sender), rawHost));
  ipcMain.handle(REQ.TOOL_PERMISSIONS_SET_NEW_WORKSPACE_SANDBOX, async (event, enabled) =>
    permissions.setNewWorkspaceSandbox(notifier(event.sender), enabled));
  ipcMain.handle(REQ.TOOL_PERMISSIONS_RESET_WORKSPACE_SANDBOX, async (event, rawRoot) =>
    permissions.resetWorkspaceSandbox(notifier(event.sender), rawRoot));
  ipcMain.handle(REQ.TOOL_PERMISSIONS_RESET_SANDBOX_EVERYWHERE, async (event) =>
    permissions.resetSandboxEverywhere(notifier(event.sender)));
  ipcMain.handle(REQ.TOOL_PERMISSIONS_RESOLVE_PROGRAM, async (_event, text, asScript) => permissions.resolveProgram(text, asScript === true));
  ipcMain.handle(REQ.TOOL_PERMISSIONS_CHECK_PROGRAM_FILES, async (_event, paths) => permissions.checkProgramFiles(paths));
  ipcMain.handle(REQ.TOOL_PERMISSIONS_RESET_ALL, async (event) => permissions.resetAll(notifier(event.sender)));

  // A folder for the allowance, picked natively and checked at once. Since
  // #1538 also a read folder, and for one a single file as well.
  ipcMain.handle(REQ.TOOL_PERMISSIONS_CHOOSE_ALLOWANCE_FOLDER, async (_event, request) => {
    if (!permissions.canCheckAllowanceFolders() || !dialog || typeof dialog.showOpenDialog !== 'function') {
      return createSettingsError(createMessage('permissions.allowance.error.unavailable'));
    }
    const read = request?.access === 'read';
    const file = read && request?.file === true;
    const t = createTranslator(getLocale());
    const titleKey = file
      ? 'permissionDialog.allowance.readFileTitle'
      : read ? 'permissionDialog.allowance.readTitle' : 'permissionDialog.allowance.folderTitle';
    /** @type {import('electron').OpenDialogOptions} */
    const options = {
      title: t(titleKey),
      message: t(titleKey),
      buttonLabel: t(read ? 'permissionDialog.allowance.readButton' : 'permissionDialog.allowance.folderButton'),
      // Tool caches live in hidden folders more often than not.
      properties: [file ? 'openFile' : 'openDirectory', 'showHiddenFiles'],
      ...(homeDir ? { defaultPath: homeDir } : {}),
    };
    const win = getMainWindow();
    const result = win && !win.isDestroyed?.()
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options);
    if (result?.canceled || !Array.isArray(result?.filePaths) || result.filePaths.length === 0) {
      return createSettingsError(createMessage('permissions.allowance.error.noFolder'), 'cancelled');
    }
    return permissions.checkAllowanceFolder(result.filePaths[0], { access: read ? 'read' : 'write' });
  });

  // A folder outside the open folder kept readable (#1461) or writable
  // (#1519): picked natively here, so the renderer only names the scope and
  // the access, never the path.
  ipcMain.handle(REQ.TOOL_PERMISSIONS_ADD_READ_FOLDER, async (event, rawScope) => {
    if (!permissions.canChooseReadFolders() || !dialog || typeof dialog.showOpenDialog !== 'function') {
      return createSettingsError(createMessage('permissions.readFolders.error.unavailable'));
    }
    const scope = rawScope && typeof rawScope === 'object' ? rawScope : {};
    const write = scope.write === true;
    // A single file is picked in a dialog of its own (#1691): only macOS has one for both.
    const file = scope.file === true;
    const t = createTranslator(getLocale());
    const what = write ? 'writeFolders' : 'readFolders';
    const pick = `permissionDialog.${what}.${file ? 'pickFileTitle' : 'pickTitle'}`;
    /** @type {import('electron').OpenDialogOptions} */
    const options = {
      title: t(pick),
      message: t(pick),
      buttonLabel: t(`permissionDialog.${what}.pickButton`),
      properties: [file ? 'openFile' : 'openDirectory'],
      ...(homeDir ? { defaultPath: homeDir } : {}),
    };
    const win = getMainWindow();
    const result = win && !win.isDestroyed?.()
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options);
    if (result?.canceled || !Array.isArray(result?.filePaths) || result.filePaths.length === 0) {
      return createSettingsError(createMessage('permissions.readFolders.error.noFolder'), 'cancelled');
    }
    return permissions.addReadFolder(notifier(event.sender), {
      scope: scope.scope, root: scope.root, folderPath: result.filePaths[0], write, file,
    });
  });
  ipcMain.handle(REQ.TOOL_PERMISSIONS_REMOVE_READ_FOLDER, async (event, rawPath, rawScope) =>
    permissions.removeReadFolder(notifier(event.sender), rawPath, rawScope));
  // *Undo* of the above (#1686): only what main took away itself, confirmed again.
  ipcMain.handle(REQ.TOOL_PERMISSIONS_RESTORE_READ_FOLDERS, async (event, raw) =>
    permissions.restoreReadFolders(notifier(event.sender), raw));
  // Read only, or read and write, for one already kept (#1691): the latter is confirmed natively.
  ipcMain.handle(REQ.TOOL_PERMISSIONS_SET_READ_FOLDER_ACCESS, async (event, raw) =>
    permissions.setReadFolderAccess(notifier(event.sender), raw));

  // Approval cards: subscribing, answering, the open requests.
  ipcMain.handle(REQ.TOOL_APPROVAL_SUBSCRIBE, async (event) => {
    approvals.subscribe(event.sender.id, event.sender);
    return createSettingsOk();
  });
  ipcMain.handle(REQ.TOOL_APPROVAL_RESPOND, async (event, payload) =>
    permissions.respondToApproval(event.sender.id, notifier(event.sender), payload));
  ipcMain.handle(REQ.TOOL_APPROVAL_LIST_PENDING, async (event) => permissions.listPendingApprovals(event.sender.id));
}

module.exports = { registerToolPermissionHandlers };
