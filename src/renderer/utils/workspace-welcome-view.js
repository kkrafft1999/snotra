/**
 * What the welcome of a new workspace says (#1585, #1683), from what main saw
 * and what the user picked: a row per thing that can come along, the base kit
 * in one line, the main button. Pure apart from the translations: no DOM.
 * Labels come as segments.
 *
 * A row says what it is good for first and its technical name second: people
 * look for *Word files*, not for the name of a skill.
 */

import { t, tPlural } from '../i18n.js';
import { basenameOf } from './nativePath.js';
import { tildePath } from './program-allowance-view.js';
import { segmentsOf } from './setup-list-view.js';
import { describeCell } from './workspace-kind-view.js';
import { ENTRY_TYPES } from './workspace-search.js';

const list = (value) => (Array.isArray(value) ? value : []);
/** More servers than this go by their number. */
const MAX_NAMED_SERVERS = 4;

/** The base kit: what works in this folder without doing anything. */
export function describeThere(there) {
  const kit = [t('workspaceWelcome.there.files')];
  if (there?.commands) kit.push(t('workspaceWelcome.there.commands'));
  if (there?.python) kit.push('Python');
  if (there?.web) kit.push(t('workspaceWelcome.there.web'));
  if (there?.images) kit.push(t('workspaceWelcome.there.images'));
  const servers = list(there?.mcpServers);
  if (servers.length > MAX_NAMED_SERVERS) kit.push(tPlural('workspaceWelcome.there.servers', servers.length));
  else for (const name of servers) kit.push(t('workspaceWelcome.there.server', { name }));
  const skills = list(there?.skills);
  if (skills.length > 0) kit.push(tPlural('workspaceWelcome.there.skills', skills.length));
  if (there?.agents) kit.push('AGENTS.md');
  return kit;
}

/** `AGENTS.md` stands among the rules; without it the cell is worded anew. */
function withoutInstructions(kind) {
  if (kind.id !== 'rules') return kind;
  const sections = kind.sections.map((section) => ({ ...section, rows: section.rows.filter((row) => row.symbol !== 'agents') }));
  return { ...kind, cell: describeCell({ ...kind, sections }) };
}

/**
 * What is different here already, in the words of the workspace page: what
 * *Set up like …* copied, what was added on the page. `AGENTS.md` lies in the
 * folder and stands with the base kit.
 *
 * @param {object|null} model  `describeWorkspacePage()`
 */
export function describeOwn(model) {
  return list(model?.kinds).map(withoutInstructions).flatMap(({ cell }) => [
    cell.here, cell.readOnly, cell.offHere, ...list(cell.values).filter((value) => value.differs).map((value) => `${value.label}: ${value.text}`),
  ]).filter(Boolean);
}

/** One suggestion: what it is good for, its name, and what Snotra saw. */
function describeSuggestion(entry, homeDir) {
  switch (entry.kind) {
    case 'skill':
      return {
        symbol: 'skill',
        name: entry.name,
        label: [{ text: t(`workspaceWelcome.do.${entry.reason}`) }],
        detail: `${t('workspaceWelcome.by.skill', { name: entry.name })} ${tPlural(`workspaceWelcome.reason.${entry.reason}`, entry.count)}`,
      };
    case 'mcp':
      return {
        symbol: 'mcp',
        name: entry.name,
        label: [{ text: t('workspaceWelcome.do.server', { name: entry.name }) }],
        detail: `${t('workspaceWelcome.by.server', { name: entry.name })} ${t('workspaceWelcome.reason.gitlab')}`,
      };
    case 'mode':
      return {
        symbol: 'mode',
        name: t('setupList.mode.askAll'),
        label: [{ text: t('workspaceWelcome.do.mode') }],
        detail: `${t('workspaceWelcome.by.mode', { name: t('setupList.mode.askAll') })} ${t('workspaceWelcome.reason.shared')}`,
      };
    default: {
      const path = tildePath(entry.name, homeDir);
      return {
        symbol: 'folder',
        name: basenameOf(entry.name) || path,
        label: segmentsOf('setupList.dialog.grant.folderRead', { name: basenameOf(entry.name) || path }),
        detail: `${path}. ${t('workspaceWelcome.reason.agents')}`,
        title: entry.name,
      };
    }
  }
}

/** One the user found in the field: its name as the field shows it, and where it belongs. */
function describePick({ entry, without }) {
  const name = entry.type === ENTRY_TYPES.CHOICE ? `${entry.of}: ${entry.name}` : entry.name;
  const said = without ? t('workspaceWelcome.pick.without') : entry.description;
  return {
    symbol: entry.symbol || undefined,
    icon: entry.icon || undefined,
    name: entry.name,
    label: without ? [{ text: t('workspaceWelcome.without', { name }) }] : [{ text: name, code: entry.code === true }],
    detail: [entry.type === ENTRY_TYPES.CHOICE ? '' : entry.kindName, said].filter(Boolean).join(' · '),
  };
}

/** @param {import('./workspace-selection.js').SelectionRow} row */
export function describeSelected(row, { homeDir = '' } = {}) {
  return row.suggestion ? describeSuggestion(row.suggestion, homeDir) : describePick(row);
}

/**
 * The one main button, and whether *Just start* stands beside it. With
 * nothing to do *Just start* is the main button.
 *
 * @param {ReturnType<import('./workspace-selection.js').createSelection>} selection
 * @returns {{ label: string, enters: boolean, other: string|null }}
 */
export function describeEnter(selection) {
  const back = selection.entered();
  if (!selection.ticked() && !back) return { label: t('workspaceWelcome.start'), enters: false, other: null };
  const count = selection.things();
  let label = t('workspaceWelcome.enter');
  if (count > 0) label = tPlural('workspaceWelcome.enter', count);
  else if (!selection.ticked()) label = t('workspaceWelcome.enter.without');
  return { label, enters: true, other: t(back ? 'workspaceWelcome.leaveAsIs' : 'workspaceWelcome.start') };
}

/** Names in a sentence: "docx, GitLab". */
export const namesOf = (names) => names.join(', ');

/** The button of *Set up like …* by the number of ticks. */
export function takeOverLabel(count) {
  return tPlural('workspaceWelcome.takeOver', count);
}
