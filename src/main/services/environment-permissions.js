'use strict';

/**
 * Setting and removing environment variables from the window (#1560): for
 * one workspace from its page, for every workspace from *Settings › Tools ›
 * Security*.
 *
 * The same protection as a variable on a program allowance (#1554): main
 * checks the name and value itself, asks natively before a new variable or
 * another value is stored — the receipt names the variable, its value and
 * its scope — and the store refuses without that receipt. Removing one only
 * takes something away and is not asked. Desktop only: no remote method
 * reaches these (docs/remote/remote-interface.md §8.3).
 */

const { createSettingsOk, createSettingsError } = require('../../shared/contracts/settings');
const { createMessage } = require('../../shared/contracts/message');
const { createTranslator } = require('../../shared/i18n');
const { isRedirectVariable, VARIABLE_VALUE_PROBLEMS, variableValueProblem } = require('../../shared/contracts/program-allowances');
const {
  ENVIRONMENT_NAME_PROBLEMS,
  environmentNameProblem,
} = require('../../shared/contracts/workspace-environment');
const { CONFIRMATION_ACTIONS, environmentVariableSubject } = require('../../application/permissions/user-confirmation');
const { environmentVariableDialog } = require('./tool-permission-dialogs');

/**
 * The sentence for a refused name or value, by problem.
 * @type {Readonly<Record<string, string>>}
 */
const NAME_ERRORS = Object.freeze({
  [ENVIRONMENT_NAME_PROBLEMS.EMPTY]: 'permissions.environment.error.nameEmpty',
  [ENVIRONMENT_NAME_PROBLEMS.INVALID]: 'permissions.environment.error.nameInvalid',
  [ENVIRONMENT_NAME_PROBLEMS.RESERVED]: 'permissions.environment.error.nameReserved',
  [ENVIRONMENT_NAME_PROBLEMS.LOADS_CODE]: 'permissions.environment.error.nameLoadsCode',
});
/** @type {Readonly<Record<string, string>>} */
const VALUE_ERRORS = Object.freeze({
  [VARIABLE_VALUE_PROBLEMS.EMPTY]: 'permissions.environment.error.valueEmpty',
  [VARIABLE_VALUE_PROBLEMS.LONG]: 'permissions.environment.error.valueLong',
  [VARIABLE_VALUE_PROBLEMS.INVALID]: 'permissions.environment.error.valueInvalid',
});

/**
 * @param {object} deps
 * @param {{ read: () => Promise<any>, setEnvironmentVariable: Function, removeEnvironmentVariable: Function }} deps.toolPolicyStore
 * @param {(scope: unknown, root: unknown) => Promise<{ root: string|null }|null>} deps.scopeFor
 * @param {(action: string, subject: string, prompt: any) => Promise<object|null>} deps.confirmLoosening
 * @param {() => Promise<boolean>} deps.canStoreLoosening
 * @param {() => unknown} deps.getLocale
 * @param {string} [deps.homeDir]
 * @param {(notify: () => void) => void} deps.afterPolicyChange
 */
function createEnvironmentPermissions({ toolPolicyStore, scopeFor, confirmLoosening, canStoreLoosening, getLocale, homeDir = '', afterPolicyChange }) {
  /**
   * `{ scope: 'workspace'|'global', root, name, value, previousName }`.
   *
   * @param {() => void} notify
   * @param {any} raw  straight from the renderer
   */
  async function setEnvironmentVariable(notify, raw) {
    const data = raw && typeof raw === 'object' ? raw : {};
    const target = await scopeFor(data.scope, data.root);
    if (!target) return createSettingsError(createMessage('permissions.error.noWorkspace'));
    const name = typeof data.name === 'string' ? data.name.trim() : '';
    const value = typeof data.value === 'string' ? data.value.trim() : '';
    const nameProblem = environmentNameProblem(name);
    if (nameProblem) return createSettingsError(createMessage(NAME_ERRORS[nameProblem] || NAME_ERRORS.invalid, { name }));
    const valueProblem = variableValueProblem(value);
    if (valueProblem) return createSettingsError(createMessage(VALUE_ERRORS[valueProblem] || VALUE_ERRORS.invalid, { name }));
    const previousName = typeof data.previousName === 'string' && data.previousName ? data.previousName : null;
    const state = await toolPolicyStore.read();
    const list = target.root ? state.workspaceEnvironment?.[target.root] || [] : state.environment || [];
    const same = list.find((/** @type {{ name: string, value: string }} */ entry) => entry.name === name);
    if (same && same.value === value && (!previousName || previousName === name)) return { ...createSettingsOk(), unchanged: true };
    if (!(await canStoreLoosening())) return createSettingsError(createMessage('permissions.environment.error.needsEncryption'));
    const entry = { name, value };
    const confirmation = await confirmLoosening(
      CONFIRMATION_ACTIONS.ENVIRONMENT_VARIABLE,
      environmentVariableSubject(name, value, target.root),
      environmentVariableDialog(entry, createTranslator(getLocale()), { homeDir, root: target.root, redirect: isRedirectVariable(name) }),
    );
    if (!confirmation) return createSettingsError(createMessage('permissions.environment.error.notSaved'), 'cancelled');
    const result = await toolPolicyStore.setEnvironmentVariable(entry, { root: target.root, previousName, confirmation });
    if (!result.ok) return createSettingsError(result.error);
    afterPolicyChange(notify);
    return { ...createSettingsOk(), entry, root: target.root };
  }

  /**
   * `{ scope, root, name }`.
   *
   * @param {() => void} notify
   * @param {any} raw  straight from the renderer
   */
  async function removeEnvironmentVariable(notify, raw) {
    const data = raw && typeof raw === 'object' ? raw : {};
    const target = await scopeFor(data.scope, data.root);
    if (!target) return createSettingsError(createMessage('permissions.error.noWorkspace'));
    const result = await toolPolicyStore.removeEnvironmentVariable(typeof data.name === 'string' ? data.name : '', { root: target.root });
    if (!result.ok) return createSettingsError(result.error);
    afterPolicyChange(notify);
    return createSettingsOk();
  }

  return { setEnvironmentVariable, removeEnvironmentVariable };
}

module.exports = { createEnvironmentPermissions };
