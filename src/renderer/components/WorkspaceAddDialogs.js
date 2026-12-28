// What the field *What do you need here?* (#1682) opens for a hit that adds
// something to the open workspace: the picker of the system for a folder, the
// dialogs for a variable, a program, a host and a rule. The field stands in
// the kit (`WorkspacePage.js`) and on the welcome of a new workspace
// (`WorkspaceWelcome.js`); both add the same way. The lists in the preview
// have their own *Add …* (`file-views/reach-items.js`).

import { ADD_ACTIONS, MENU_ACTIONS } from '../utils/workspace-page-view.js';
import { applyMenuItem } from '../utils/workspace-changes.js';
import { isCancelledResult } from '../state/tool-permissions.js';
import { t, tMessage } from '../i18n.js';
import { openEnvironmentVariableDialog } from './EnvironmentVariableDialog.js';
import { openHostDialog } from './HostDialog.js';
import { openWorkspaceRuleDialog } from './WorkspaceRuleDialog.js';

/** The variables the workspace's list holds, its own and the global ones. */
const variableRows = (model) => (model?.kinds || []).flatMap((kind) => kind.sections)
  .find((section) => section.add?.action === ADD_ACTIONS.ENVIRONMENT)?.rows || [];

/**
 * @param {object} deps
 * @param {object} deps.api
 * @param {{ open: Function, close?: Function }|null} [deps.allowanceDialog]  the program dialog (#408)
 */
export function createAddDialogs({ api, allowanceDialog = null }) {
  /** The one that is open. */
  let dialog = null;

  /**
   * Opens what `entry` of the search index adds.
   *
   * @param {object} entry  with `typed`, where a host was written out
   * @param {object} options
   * @param {string} options.root
   * @param {object|null} options.model  `describeWorkspacePage()` of `root`
   * @param {(result: { saved: boolean, error?: string }) => void} options.onClose  `error`: main refused, in words
   */
  function open(entry, { root, model, onClose }) {
    if (dialog || !root) return;
    const { add } = entry;
    const closed = ({ saved }) => {
      dialog = null;
      onClose({ saved: Boolean(saved) });
    };
    const workspaceName = model?.name || root;
    if (entry.item?.action === MENU_ACTIONS.ADD_FOLDER) {
      applyMenuItem(api, root, { menu: { kind: 'add' } }, entry.item)
        .then((answer) => {
          if (isCancelledResult(answer)) onClose({ saved: false });
          else if (answer?.ok) onClose({ saved: true });
          else onClose({ saved: false, error: (answer && tMessage(answer.error)) || t('workspacePage.menu.failed') });
        })
        .catch((err) => console.warn('[workspace page] the folder could not be added:', err?.message ?? err));
      return;
    }
    switch (add?.action) {
      case ADD_ACTIONS.ENVIRONMENT: {
        const rows = variableRows(model);
        dialog = openEnvironmentVariableDialog({
          workspaceName,
          current: null,
          taken: rows.filter((row) => row.environment).map((row) => row.environment.name),
          inherited: (name) => rows.find((row) => row.scope === 'everywhere' && row.name === name)?.description || '',
          save: ({ name, value, previousName }) => api.setEnvironmentVariable({ scope: 'workspace', root, name, value, previousName }),
          onClose: closed,
        });
        return;
      }
      case ADD_ACTIONS.PROGRAM:
        // Its own scope choice can still put the program in every workspace.
        allowanceDialog?.open({
          entry: null,
          entryRoot: null,
          scope: 'workspace',
          workspace: { root, label: model?.path || root },
          onSaved: () => onClose({ saved: true }),
        });
        return;
      case ADD_ACTIONS.HOST:
        dialog = openHostDialog({
          workspaceName,
          initial: entry.typed || '',
          save: (host) => api.addSandboxHosts({ hosts: [host], scope: 'workspace', root }),
          onClose: closed,
        });
        return;
      case ADD_ACTIONS.RULE:
        dialog = openWorkspaceRuleDialog({
          workspaceName,
          tools: model?.toolNames || [],
          save: (rule) => api.addToolPermissionRule(rule),
          onClose: closed,
        });
        return;
      default:
    }
  }

  return {
    open,
    /** Whoever opened it is gone. */
    close() {
      dialog?.close();
      allowanceDialog?.close?.();
    },
  };
}
