/**
 * What the welcome of a new workspace shows (#1585), from what main saw:
 * what is there already, and the suggestions with their reasons. Pure apart
 * from the translations: no DOM. Labels come as segments.
 */

import { t, tPlural } from '../i18n.js';
import { tildePath } from './program-allowance-view.js';
import { segmentsOf } from './setup-list-view.js';

const list = (value) => (Array.isArray(value) ? value : []);
/** More servers than this go by their number. */
const MAX_NAMED_SERVERS = 4;

/** The base kit as chips: what works in this folder without doing anything. */
export function describeThere(there) {
  const chips = [t('workspaceWelcome.there.files')];
  if (there?.commands) chips.push(t('workspaceWelcome.there.commands'));
  if (there?.python) chips.push('Python');
  if (there?.web) chips.push(t('workspaceWelcome.there.web'));
  if (there?.images) chips.push(t('workspaceWelcome.there.images'));
  const servers = list(there?.mcpServers);
  if (servers.length > MAX_NAMED_SERVERS) chips.push(tPlural('workspaceWelcome.there.servers', servers.length));
  else for (const name of servers) chips.push(t('workspaceWelcome.there.server', { name }));
  const skills = list(there?.skills);
  if (skills.length > 0) chips.push(tPlural('workspaceWelcome.there.skills', skills.length));
  if (there?.agents) chips.push('AGENTS.md');
  return chips;
}

/** One suggestion: what a tick gives, and what Snotra saw. */
export function describeSuggestion(entry, { homeDir = '' } = {}) {
  switch (entry.kind) {
    case 'skill':
      return {
        id: entry.id,
        checked: entry.preselected === true,
        label: segmentsOf('setupList.dialog.grant.skill', {}, { name: entry.name }),
        detail: `${tPlural(`workspaceWelcome.reason.${entry.reason}`, entry.count)} ${t('workspaceWelcome.reason.skill')}`,
      };
    case 'mcp':
      return {
        id: entry.id,
        checked: entry.preselected === true,
        label: segmentsOf('setupList.dialog.grant.mcp', {}, { name: entry.name }),
        detail: t('workspaceWelcome.reason.gitlab'),
      };
    case 'mode':
      return {
        id: entry.id,
        checked: entry.preselected === true,
        label: segmentsOf('setupList.dialog.grant.mode', {}, { mode: t('setupList.mode.askAll') }),
        detail: t('workspaceWelcome.reason.shared'),
      };
    default:
      return {
        id: entry.id,
        checked: entry.preselected === true,
        label: segmentsOf('setupList.dialog.grant.folderRead', { name: tildePath(entry.name, homeDir) }),
        detail: t('workspaceWelcome.reason.agents'),
        title: entry.name,
      };
  }
}

/** The primary button by the number of ticks. */
export function takeOverLabel(count) {
  return tPlural('workspaceWelcome.takeOver', count);
}
