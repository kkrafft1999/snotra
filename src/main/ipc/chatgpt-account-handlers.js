'use strict';

/**
 * The ChatGPT account behind "ChatGPT (your plan)" (#1449). The window asks
 * for the status and starts or ends a sign-in; tokens never cross this line.
 *
 * @param {object} deps
 * @param {import('./trusted-sender').GuardedIpcMain} deps.ipcMain
 * @param {ReturnType<typeof import('../services/chatgpt-account-service').createChatGptAccountService>} deps.account
 * @param {Record<string, string>} deps.REQ
 */
function registerChatGptAccountHandlers({ ipcMain, account, REQ }) {
  ipcMain.handle(REQ.CHATGPT_ACCOUNT_STATUS, async () => account.status());
  ipcMain.handle(REQ.CHATGPT_ACCOUNT_SIGN_IN, async () => account.signIn());
  ipcMain.handle(REQ.CHATGPT_ACCOUNT_CANCEL, async () => {
    account.cancelSignIn();
    return account.status();
  });
  ipcMain.handle(REQ.CHATGPT_ACCOUNT_SIGN_OUT, async () => account.signOut());
  ipcMain.handle(REQ.CHATGPT_ACCOUNT_CONFIRM_NOTICE, async () => account.confirmNotice());
}

module.exports = { registerChatGptAccountHandlers };
