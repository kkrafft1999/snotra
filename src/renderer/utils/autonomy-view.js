// What Snotra does on its own in this workspace and what it asks about
// (#448, #1696): one sentence, and a line for each kind of call. Main has
// decided every verdict — runs, asks, off — and hands it over in the overview;
// this module only puts it into words.

import { t, tPlural, getLocale } from '../i18n.js';
import { riskClassLabel } from './tool-approval-view.js';

/** Catalog segment per risk class, for the class-specific texts. */
const CLASS_KEYS = Object.freeze({
  read: 'read',
  'read-sensitive': 'readSensitive',
  write: 'write',
  delete: 'delete',
  execute: 'execute',
  external: 'external',
});

/** The classes the one-sentence summary speaks about, in its order. */
const SUMMARY_CLASSES = Object.freeze(['read', 'write', 'execute', 'external']);

function classKey(riskClass) {
  return CLASS_KEYS[riskClass] || 'read';
}

function joinList(parts) {
  if (parts.length <= 1) return parts.join('');
  try {
    return new Intl.ListFormat(getLocale(), { style: 'long', type: 'conjunction' }).format(parts);
  } catch {
    // A runtime without this locale's list format: commas say the same.
    return parts.join(', ');
  }
}

function rowOf(overview, riskClass) {
  return (overview?.classes || []).find((entry) => entry.riskClass === riskClass) || null;
}

/** "In this workspace, Snotra reads without asking, asks before …". */
export function autonomySentence(overview) {
  const clauses = [];
  for (const riskClass of SUMMARY_CLASSES) {
    const row = rowOf(overview, riskClass);
    if (!row) continue;
    let clause = t(`security.summary.${classKey(riskClass)}.${row.status}`);
    if (riskClass === 'execute' && row.status !== 'off') {
      clause += t(row.noSandbox ? 'security.summary.execute.noSandbox' : 'security.summary.execute.sandbox');
    }
    clauses.push(clause);
  }
  if (clauses.length === 0) return '';
  return t(overview?.workspace ? 'security.summary.lead' : 'security.summary.leadNoWorkspace', { clauses: joinList(clauses) });
}

function reasonText(row, mode, hasWorkspace) {
  if (row.status === 'off') {
    return t(row.offReason === 'blocked' ? 'security.reason.off.blocked' : 'security.reason.off.noTools');
  }
  if (row.status === 'runs') {
    if (mode === 'auto') return t('security.reason.runs.auto');
    return t(hasWorkspace ? 'security.reason.runs.smart' : 'security.reason.runs.smartNoWorkspace');
  }
  if (mode === 'ask-all') return t('security.reason.asks.askAll');
  return t(`security.reason.asks.${classKey(row.riskClass)}`);
}

/**
 * The quiet line of exceptions under the reason: allowances and remembered
 * commands (only where the mode uses them), session approvals, blocks.
 */
function exceptionParts(row, allowancesApply, keptHosts = 0) {
  const parts = [];
  // Hosts kept open for the workspace (#946) hold in every mode.
  if (row.riskClass === 'execute' && keptHosts > 0) parts.push(tPlural('security.except.hosts', keptHosts));
  if (allowancesApply && row.status !== 'off') {
    if (row.allowRules.length > 0 && row.allowRules.length <= 2) {
      for (const rule of row.allowRules) parts.push(t('security.except.allow', { pattern: rule.pathPattern }));
    } else if (row.allowRules.length > 2) {
      parts.push(tPlural('security.except.allowCount', row.allowRules.length));
    }
    if (row.commandRules.length > 0) parts.push(tPlural('security.except.commands', row.commandRules.length));
  }
  if (row.sessionGrants.length > 0 && row.status !== 'off') {
    parts.push(tPlural('security.except.grants', row.sessionGrants.length));
  }
  const blocks = row.denyRules.filter((rule) => rule.pathPattern !== '**' || rule.tool);
  if (blocks.length > 0 && blocks.length <= 2 && row.offReason !== 'blocked') {
    for (const rule of blocks) {
      parts.push(rule.tool
        ? t('security.except.denyTool', { tool: rule.tool, pattern: rule.pathPattern })
        : t('security.except.deny', { pattern: rule.pathPattern }));
    }
  } else if (blocks.length > 2) {
    parts.push(tPlural('security.except.denyCount', blocks.length));
  }
  return parts;
}

/**
 * A line for each kind of call: whether it runs, asks or is off, why, and
 * what is different from that.
 *
 * @param {any} overview  main's security overview of the open workspace
 * @returns {Array<{ key: string, name: string, status: 'runs'|'asks'|'off', state: string, reason: string, exceptions: string }>}
 */
export function autonomyRows(overview) {
  const { execution = {}, defaultMode, workspace, allowancesApply } = overview;
  const keptHosts = (execution.workspaceHosts?.length ?? 0) + (execution.globalHosts?.length ?? 0);
  return (overview.classes || []).map((row) => ({
    key: row.riskClass,
    name: riskClassLabel(row.riskClass),
    status: row.status,
    state: t(`security.status.${row.status}`),
    reason: reasonText(row, defaultMode, Boolean(workspace)),
    exceptions: exceptionParts(row, allowancesApply === true, keptHosts).join(' · '),
  }));
}
