'use strict';

/**
 * The prompts of the settings that loosen a protection (#1104): an execution
 * tool switched on, a local MCP command stored. Built for the language the
 * interface speaks when they open, like the permission dialogs (#353), and
 * shown through the user-confirmation port — cancel is always the default.
 */

const { menuPath } = require('../../shared/i18n/ui-quotes');
const { PLATFORM_CAPABILITIES } = require('../../shared/contracts/platform-capabilities');
const { platformSupports } = require('../platforms');

/** Where the switches live, quoted in the prompt. */
const EXECUTION_SETTING_PAGE = 'settings.security';

/** A command line can be long; the prompt keeps it readable. */
const COMMAND_MAX_CHARS = 600;

const EXECUTION_DIALOG_KEYS = Object.freeze({
  shellExecutionEnabled: 'settingsDialog.shell',
  pythonExecutionEnabled: 'settingsDialog.python',
});

/**
 * @param {'shellExecutionEnabled'|'pythonExecutionEnabled'} pref
 * @param {ReturnType<typeof import('../../shared/i18n').createTranslator>} t  a translator with `t.locale`
 * @param {string} platform  where there is no sandbox (Windows), the prompt says so
 * @returns {import('../../application/ports/user-confirmation-port').ConfirmationPrompt}
 */
function executionSwitchDialog(pref, t, platform) {
  const base = EXECUTION_DIALOG_KEYS[pref];
  const variant = platformSupports(platform, PLATFORM_CAPABILITIES.EXECUTION_SANDBOX) ? 'sandboxed' : 'unisolated';
  return {
    type: 'warning',
    title: t(`${base}.title`),
    message: t(`${base}.title`),
    detail: t(`${base}.detail.${variant}`, {
      mode: t('permissions.mode.auto'),
      place: menuPath(t.locale, EXECUTION_SETTING_PAGE),
    }),
    buttons: [t('settingsDialog.execution.confirm'), t('permissionDialog.cancel')],
    defaultId: 1,
    cancelId: 1,
  };
}

/**
 * An argument as a shell would need it to read as one word.
 *
 * @param {string} arg
 */
function quoteArg(arg) {
  return /^[\w@%+=:,./-]+$/.test(arg) ? arg : JSON.stringify(arg);
}

/**
 * @param {string} command
 * @param {unknown} args
 * @returns {string}
 */
function commandLine(command, args) {
  const line = [command, ...(Array.isArray(args) ? args : [])].map(quoteArg).join(' ');
  return line.length > COMMAND_MAX_CHARS ? `${line.slice(0, COMMAND_MAX_CHARS - 1)}…` : line;
}

/**
 * @param {{ label: string, command: string, args: string[], cwd: string, envKeys: string[],
 *   sandboxed?: boolean, hosts?: string[], folders?: string[] }} server
 *   what `mcpSettings.launchConfirmation` describes — variable names, never values
 * @param {(key: string, params?: Record<string, unknown>) => string} t
 * @returns {import('../../application/ports/user-confirmation-port').ConfirmationPrompt}
 */
function mcpLaunchDialog(server, t) {
  const folder = server.cwd ? `\n${t('settingsDialog.mcpLaunch.folder', { cwd: server.cwd })}` : '';
  const env = server.envKeys.length > 0
    ? `\n${t('settingsDialog.mcpLaunch.env', { names: server.envKeys.join(', ') })}`
    : '';
  // In the sandbox (#1272) the prompt names what the server may reach.
  const hosts = server.sandboxed
    ? `\n${server.hosts?.length
      ? t('settingsDialog.mcpLaunch.hosts', { names: server.hosts.join(', ') })
      : t('settingsDialog.mcpLaunch.noHosts')}`
    : '';
  const folders = server.sandboxed && server.folders?.length
    ? `\n${t('settingsDialog.mcpLaunch.folders', { names: server.folders.join(', ') })}`
    : '';
  return {
    type: 'warning',
    title: t('settingsDialog.mcpLaunch.title'),
    message: t('settingsDialog.mcpLaunch.title'),
    detail: t(server.sandboxed ? 'settingsDialog.mcpLaunch.detailSandbox' : 'settingsDialog.mcpLaunch.detail', {
      label: server.label,
      command: commandLine(server.command, server.args),
      folder,
      env,
      hosts,
      folders,
    }),
    buttons: [t('settingsDialog.mcpLaunch.confirm'), t('permissionDialog.cancel')],
    defaultId: 1,
    cancelId: 1,
  };
}

module.exports = { executionSwitchDialog, mcpLaunchDialog, EXECUTION_DIALOG_KEYS };
