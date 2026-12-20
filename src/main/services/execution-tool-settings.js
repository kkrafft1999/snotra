'use strict';

const { EXECUTION_TOOL_PREFS, WORKSPACE_SCOPE_KINDS, isOnInAnyWorkspace } = require('../../shared/contracts/workspace-scopes');

/**
 * The switch in front of an execution tool — `run_python` (#86) and
 * `shell_execute` (#102).
 *
 * Two conditions have to hold before the tool is offered at all: the runtime
 * was found, and the user switched the tool on. The switch is off by default,
 * because code that runs gets around the workspace boundary. It is read at
 * start and after the settings are saved, and remembered here, since the tool
 * list is built synchronously.
 *
 * Detection runs whatever the switch says: it reads the user's PATH, which the
 * other runner needs as well (#111). The sandbox self-test runs only for a
 * switched-on tool (#329), so nothing of it starts for someone who never
 * enables either.
 */

/**
 * @template TRequest
 * @template TResult
 * @template {object} TDescription
 * @param {Object} deps
 * @param {{ isAvailable(): boolean, describe(): TDescription, detect(): Promise<unknown>,
 *   run(request: TRequest): Promise<TResult> }} deps.runnerService
 * @param {{ describe(): object, detect(): Promise<unknown> }} deps.sandboxService
 * @param {() => Promise<import('../../shared/contracts/settings').UiPrefs>} deps.readUIPrefs
 * @param {'pythonExecutionEnabled'|'shellExecutionEnabled'} deps.enabledPref     the preference that holds the switch
 * @param {string} deps.setup           what is missing with the switch on: the runtime
 * @param {string} deps.switchSetup     what is missing with the switch off: the switch (#773)
 */
function createExecutionToolSettings({ runnerService, sandboxService, readUIPrefs, enabledPref, setup, switchSetup }) {
  // The tool the switch belongs to, for a workspace that switches it on for itself (#1581).
  const toolName = Object.keys(EXECUTION_TOOL_PREFS)
    .find((name) => EXECUTION_TOOL_PREFS[/** @type {keyof typeof EXECUTION_TOOL_PREFS} */ (name)] === enabledPref) || '';
  // The global switch: what Settings shows and what "needs switching on" means.
  let enabled = false;
  // The runner runs where the global switch or a workspace's *Only here*
  // switched it on (#1581); which workspace a run may use it in is the
  // engine's call, from the effective set of the run's folder.
  let active = false;

  const settings = {
    describe: () => ({
      ...runnerService.describe(),
      enabled,
      sandbox: sandboxService.describe(),
    }),
    async refresh() {
      const prefs = await readUIPrefs();
      enabled = prefs?.[enabledPref] === true;
      active = enabled || (Boolean(toolName) && isOnInAnyWorkspace(prefs?.workspaceScopes, WORKSPACE_SCOPE_KINDS.TOOLS, toolName));
      await runnerService.detect();
      if (active) await sandboxService.detect();
      return settings.describe();
    },
  };

  const runner = {
    isAvailable: () => active && runnerService.isAvailable(),
    // What Settings › Security shows (#1581): the global switch alone, not a
    // workspace that switched the tool on for itself.
    isAvailableInBaseKit: () => enabled && runnerService.isAvailable(),
    describe: () => runnerService.describe(),
    setupNeeded: () => (enabled ? setup : switchSetup),
    /** @param {TRequest} request */
    run: (request) => runnerService.run(request),
  };

  return { runner, settings };
}

/**
 * The interpreter `run_python` would use decides whether pip needs its
 * certifi fallback inside the sandbox (decision 2b on #329). Without one the
 * check asks `python3`.
 *
 * @param {{ describe(): { found: boolean, command?: string } }} pythonRunnerService
 * @returns {string}
 */
function pythonCommandForSandbox(pythonRunnerService) {
  const python = pythonRunnerService.describe();
  return (python.found && python.command) || 'python3';
}

module.exports = {
  createExecutionToolSettings,
  pythonCommandForSandbox,
};
