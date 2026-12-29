/**
 * What the dialog of a moved workspace shows (#1585), from what main found:
 * everything that comes along, one row per grant, and what stays behind.
 * Pure apart from the translations: no DOM. Labels come as segments.
 */

import { t, tPlural } from '../i18n.js';
import { toolName } from './workspace-kind-words.js';
import { basenameOf } from './nativePath.js';
import { tildePath } from './program-allowance-view.js';
import { segmentsOf } from './setup-list-view.js';

const MODE_KEYS = Object.freeze({
  'ask-all': 'setupList.mode.askAll',
  smart: 'setupList.mode.smart',
  auto: 'workspaceMove.mode.auto',
});

const list = (value) => (Array.isArray(value) ? value : []);

/** What a program's allowance gives beyond the one host its label names. */
function programDetail(program, homeDir) {
  const hosts = list(program.domains);
  const paths = (value) => list(value).map((folder) => tildePath(folder, homeDir)).join(', ');
  const parts = [];
  if (hosts.length > 1) parts.push(t('workspaceMove.program.hosts', { names: hosts.join(', ') }));
  if (list(program.writePaths).length > 0) parts.push(t('workspaceMove.program.write', { names: paths(program.writePaths) }));
  if (list(program.readPaths).length > 0) parts.push(t('workspaceMove.program.read', { names: paths(program.readPaths) }));
  if (list(program.credentials).length > 0) parts.push(t('workspaceMove.program.credentials', { names: program.credentials.map((entry) => entry.name).join(', ') }));
  if (list(program.variables).length > 0) parts.push(t('workspaceMove.program.variables', { names: program.variables.map((entry) => `${entry.name}=${entry.value}`).join(', ') }));
  if (program.trustd === true) parts.push(t('workspaceMove.program.trustd'));
  return parts.join(' ');
}

/** An allow rule in a few words: the command with its hosts, or what it opens. */
function ruleWords(rule) {
  if (rule.command) return list(rule.networkDomains).length > 0 ? `${rule.command} → ${rule.networkDomains.join(', ')}` : rule.command;
  return `${rule.tool || rule.riskClass} ${rule.pathPattern}`;
}

/** The workspace's own tools, servers, skills and settings, in one line of names. */
function itemsRow(items) {
  const tools = (names) => list(names).map((name) => toolName(name) || name);
  const on = [...tools(items?.tools?.on), ...list(items?.mcpServers?.on), ...list(items?.skills?.on), ...list(items?.folderSkills)];
  const off = [...tools(items?.tools?.off), ...list(items?.mcpServers?.off), ...list(items?.skills?.off)];
  const settings = list(items?.settings);
  const readOnly = list(items?.readOnly);
  if (on.length + off.length + readOnly.length + settings.length === 0) return null;
  const details = [];
  if (on.length > 0) details.push(t('workspaceMove.items.on', { names: on.join(', ') }));
  if (off.length > 0) details.push(t('workspaceMove.items.off', { names: off.join(', ') }));
  if (readOnly.length > 0) details.push(t('workspaceMove.items.readOnly', { names: readOnly.join(', ') }));
  if (settings.length > 0) details.push(tPlural('workspaceMove.items.settings', settings.length));
  return { icon: 'wrench', label: [{ text: t('workspaceMove.row.items') }], detail: details.join(' ') };
}

/**
 * @param {any} offer  main's answer: `{ root, from, name, sameId, summary }`
 * @param {{ homeDir?: string }} [options]
 */
export function describeMove(offer, { homeDir = '' } = {}) {
  const policy = offer?.summary?.policy || {};
  const from = tildePath(offer.from, homeDir);
  const along = [];
  for (const host of list(policy.hosts)) {
    along.push({ symbol: 'host', label: segmentsOf('setupList.dialog.grant.host', { name: host }) });
  }
  for (const program of list(policy.programs)) {
    const name = basenameOf(program.path);
    const hosts = list(program.domains);
    along.push({
      symbol: 'program',
      label: hosts.length === 0
        ? segmentsOf('setupList.dialog.you.program', { name })
        : segmentsOf(hosts.length === 1 ? 'setupList.dialog.grant.program.one' : 'setupList.dialog.grant.program.other',
          { name, host: hosts[0] }, { count: hosts.length }),
      detail: programDetail(program, homeDir),
      title: program.path,
    });
  }
  for (const folder of list(policy.folders)) {
    along.push({
      symbol: 'folder',
      label: segmentsOf(folder.write ? 'setupList.dialog.grant.folderWrite' : 'setupList.dialog.grant.folderRead', { name: tildePath(folder.path, homeDir) }),
    });
  }
  if (policy.sandboxOff) {
    along.push({ symbol: 'sandbox', label: [{ text: t('setupList.dialog.refused.sandbox-off.title') }], detail: t('workspaceMove.row.sandboxOff') });
  }
  if (policy.mode && MODE_KEYS[policy.mode]) {
    along.push({ symbol: 'mode', label: segmentsOf('setupList.dialog.grant.mode', {}, { mode: t(MODE_KEYS[policy.mode]) }) });
  }
  const rules = (policy.allowRules || 0) + (policy.denyRules || 0);
  if (rules > 0) {
    along.push({
      icon: 'list',
      label: [{ text: tPlural('workspaceMove.row.rules', rules) }],
      detail: [
        t('workspaceMove.row.rulesDetail', { allow: policy.allowRules || 0, deny: policy.denyRules || 0 }),
        ...(list(policy.allowed).length > 0 ? [t('workspaceMove.row.allowed', { rules: policy.allowed.map(ruleWords).join(' · ') })] : []),
      ].join('. '),
    });
  }
  const variables = list(policy.variables);
  if (variables.length > 0) {
    along.push({ symbol: 'env', label: [{ text: t('setupList.dialog.refused.environment.title') }], detail: variables.map((entry) => `${entry.name}=${entry.value}`).join(', ') });
  }
  const items = itemsRow(offer?.summary?.items);
  if (items) along.push(items);
  const chats = offer?.summary?.chats || 0;
  if (chats > 0) along.push({ symbol: 'chats', label: [{ text: tPlural('workspaceMove.row.chats', chats) }] });

  const behind = offer?.summary?.phoneAccess
    ? [{ symbol: 'phone', label: [{ text: t('setupList.dialog.refused.phone-access.title') }], detail: t('workspaceMove.row.phone') }]
    : [];

  return {
    kicker: t('workspaceMove.dialog.kicker'),
    title: t('workspaceMove.dialog.title', { name: offer.name || basenameOf(offer.root) }),
    intro: segmentsOf(offer.sameId === true ? 'workspaceMove.dialog.intro.id' : 'workspaceMove.dialog.intro.found', { from }),
    warning: offer.sameId === false ? t('workspaceMove.dialog.otherId') : '',
    sections: [
      { id: 'along', label: t('workspaceMove.dialog.along', { count: along.length }), rows: along },
      { id: 'behind', label: t('workspaceMove.dialog.behind', { count: behind.length }), rows: behind },
    ].filter((section) => section.rows.length > 0),
    note: t(offer.sameId === true ? 'workspaceMove.dialog.note.id' : 'workspaceMove.dialog.note.found'),
  };
}
