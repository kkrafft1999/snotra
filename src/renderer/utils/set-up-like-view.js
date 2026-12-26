/**
 * What the *Set up like…* dialog shows (#1585), from what main compared:
 * what comes over, what has to be granted, what is not copied and why. Pure
 * apart from the translations: no DOM. Labels come as segments.
 */

import contracts from '../generated/contracts.js';
import { t, tPlural } from '../i18n.js';
import { toolName } from './workspace-kind-words.js';
import { tildePath } from './program-allowance-view.js';
import { segmentsOf } from './setup-list-view.js';

const { WEB_SEARCH_PROVIDER_NAMES, furnishingKindOfTool } = contracts;

/** What a row is about; the rules that block or allow are no single thing. */
const SYMBOLS = Object.freeze({
  mcp: 'mcp', skill: 'skill', mode: 'mode', host: 'host', program: 'program', folder: 'folder',
  sandbox: 'sandbox', auto: 'mode', variables: 'env', programExtra: 'program',
});

const SETTING_SYMBOLS = Object.freeze({
  pythonInterpreterPath: 'python',
  defaultPresetId: 'model',
  webSearchProvider: 'web',
  memoryWorkspaceEnabled: 'memory',
  rulesWorkspaceEnabled: 'rules',
  projectInstructionsEnabled: 'agents',
  memoryUserEnabled: 'memory',
  memorySelfEnabled: 'memory',
  rulesUserEnabled: 'rules',
  skillsUserEnabled: 'skill',
});

function symbolOf(row) {
  if (row.kind === 'tool') return furnishingKindOfTool(row.name);
  if (row.kind === 'setting') return SETTING_SYMBOLS[row.name];
  return SYMBOLS[row.kind];
}

const SETTING_KEYS = Object.freeze({
  memoryWorkspaceEnabled: 'workspaceLike.setting.memory',
  rulesWorkspaceEnabled: 'workspaceLike.setting.rules',
  projectInstructionsEnabled: 'workspaceLike.setting.instructions',
  memoryUserEnabled: 'workspaceLike.setting.globalMemory',
  memorySelfEnabled: 'workspaceLike.setting.selfMemory',
  rulesUserEnabled: 'workspaceLike.setting.globalRules',
  skillsUserEnabled: 'workspaceLike.setting.globalSkills',
});

function settingRow(row, homeDir) {
  if (row.name === 'pythonInterpreterPath') {
    return {
      label: segmentsOf('workspaceLike.setting.python', { path: tildePath(String(row.value), homeDir) }),
      detail: row.preselected ? '' : t('workspaceLike.setting.pythonInside'),
    };
  }
  if (row.name === 'defaultPresetId') return { label: [{ text: t('workspaceLike.setting.model') }], detail: '' };
  if (row.name === 'webSearchProvider') {
    return { label: [{ text: t('workspacePage.webSearch.phrase', { provider: WEB_SEARCH_PROVIDER_NAMES[row.value] }) }], detail: '' };
  }
  return { label: [{ text: t(`${SETTING_KEYS[row.name]}.${row.value === false ? 'off' : 'on'}`) }], detail: '' };
}

function describeRow(row, homeDir) {
  switch (row.kind) {
    case 'tool':
    case 'mcp':
    case 'skill':
      // On there as everywhere, but only reading (#1685).
      if (row.readOnly && row.on === undefined) return { label: segmentsOf('workspaceLike.readOnly', {}, { name: row.name }), detail: '' };
      return {
        label: row.kind === 'tool'
          ? row.on ? segmentsOf('setupList.dialog.grant.tool', { name: row.name }) : segmentsOf('workspaceLike.off.tool', {}, { name: toolName(row.name) || row.name })
          : segmentsOf(row.on ? `setupList.dialog.grant.${row.kind}` : `workspaceLike.off.${row.kind}`, {}, { name: row.name }),
        detail: row.execution ? t('workspaceLike.execution') : row.readOnly && row.on ? t('workspaceLike.readOnly.detail') : '',
      };
    case 'setting':
      return settingRow(row, homeDir);
    case 'mode':
      return { label: segmentsOf('setupList.dialog.grant.mode', {}, { mode: t('setupList.mode.askAll') }), detail: '' };
    case 'blocks':
      return { icon: 'block', label: [{ text: tPlural('workspaceLike.blocks', row.count) }], detail: '' };
    case 'host':
      return { label: segmentsOf('setupList.dialog.grant.host', { name: row.name }), detail: t('setupList.dialog.grant.hostDetail') };
    case 'program':
      return {
        label: segmentsOf(row.hosts.length === 1 ? 'setupList.dialog.grant.program.one' : 'setupList.dialog.grant.program.other',
          { name: row.name, host: row.hosts[0] }, { count: row.hosts.length }),
        detail: row.hosts.length > 1
          ? t('setupList.dialog.grant.programHosts', { program: row.name, hosts: row.hosts.join(', ') })
          : t('setupList.dialog.grant.programDetail', { program: row.name }),
        title: row.target,
      };
    case 'folder':
      return {
        label: segmentsOf(row.write ? 'setupList.dialog.grant.folderWrite' : 'setupList.dialog.grant.folderRead', { name: tildePath(row.name, homeDir) }),
        detail: t('workspaceLike.outside'),
      };
    case 'sandbox':
      return { label: [{ text: t('setupList.dialog.refused.sandbox-off.title') }], detail: t('workspaceLike.left.sandbox') };
    case 'auto':
      return { label: [{ text: t('setupList.dialog.refused.auto-mode.title') }], detail: t('workspaceLike.left.auto') };
    case 'allowRules':
      return { icon: 'list', label: [{ text: tPlural('workspaceLike.left.allowRules', row.count) }], detail: t('workspaceLike.left.allowRulesDetail') };
    case 'variables':
      return { label: [{ text: t('setupList.dialog.refused.environment.title') }], detail: t('workspaceLike.left.variables', { names: row.name }) };
    default:
      return { label: [{ text: t('setupList.dialog.refused.program-extra.title') }], detail: t('workspaceLike.left.programExtra', { names: row.name }) };
  }
}

/**
 * @param {any} answer  main's: `{ name, like, rows }`
 * @param {{ homeDir?: string }} [options]
 */
export function describeSetUpLike(answer, { homeDir = '' } = {}) {
  const rows = (answer.rows || []).map((row) => ({
    id: row.id, group: row.group, checkable: row.group !== 'left', checked: row.preselected === true, symbol: symbolOf(row),
    // Something to leave out: a tick strikes it through.
    out: row.on === false || row.value === false,
    ...describeRow(row, homeDir),
  }));
  return {
    kicker: t('workspaceLike.dialog.kicker'),
    title: t('workspaceLike.dialog.title', { name: answer.name, like: answer.like }),
    sections: ['item', 'grant', 'left'].map((group) => {
      const of = rows.filter((row) => row.group === group);
      return { group, label: t(`workspaceLike.dialog.${group}`, { count: of.length }), rows: of };
    }).filter((section) => section.rows.length > 0),
    note: t('workspaceLike.dialog.note'),
  };
}
