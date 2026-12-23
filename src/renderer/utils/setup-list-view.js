/**
 * What the setup-list dialog shows (#1584), from what main reviewed.
 *
 * The dialog is variant B of the mockup the user picked: a compact list, the
 * decisions first. Three groups ask — *To grant* (a tick each), *Needs you*
 * (no click here can give it), *Not taken over* (what no list may ask for)
 * — and what is already there is folded into one line at the bottom.
 *
 * Opened by itself, when a folder is opened, the dialog asks only about what
 * is new since the user last answered the list: an added entry, or one that
 * wants more. Opened from the workspace page it shows every open request
 * again, so that something left unticked can still be granted.
 *
 * Pure apart from the translations: no DOM. A label comes as segments, text
 * and code, so the dialog never sets markup from a list's values.
 */

import contracts from '../generated/contracts.js';
import { t, tPlural, tMessage } from '../i18n.js';

const { furnishingKindOfTool } = contracts;

/** @typedef {{ text: string, code?: boolean }} Segment */

const GROUP_ORDER = ['grant', 'you', 'refused'];

/** Where *Set up …* leads, by what an entry needs (the workspace page's places). */
const SETUP_PLACES = Object.freeze({
  mcp: { panel: 'tools', target: 'heading-mcp-servers' },
  python: { panel: 'tools', target: 'heading-python' },
  tools: { panel: 'tools' },
});

const OPEN = '\u0001';
const CLOSE = '\u0002';

/**
 * A translation with some of its values set as code: `{ name: 'x' }` in
 * `code` comes out as a code segment, the rest as text.
 *
 * @param {string} key
 * @param {Record<string, string>} [code]
 * @param {Record<string, unknown>} [plain]
 * @returns {Segment[]}
 */
export function segmentsOf(key, code = {}, plain = {}) {
  const marked = Object.fromEntries(Object.entries(code).map(([name, value]) => [name, `${OPEN}${value}${CLOSE}`]));
  const text = t(key, { ...plain, ...marked });
  /** @type {Segment[]} */
  const out = [];
  const pattern = new RegExp(`${OPEN}([^${CLOSE}]*)${CLOSE}`, 'g');
  let at = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index > at) out.push({ text: text.slice(at, match.index) });
    out.push({ text: match[1], code: true });
    at = match.index + match[0].length;
  }
  if (at < text.length) out.push({ text: text.slice(at) });
  return out;
}

/** @param {Segment[]} segments */
export function plainText(segments) {
  return segments.map((segment) => segment.text).join('');
}

const str = (value) => (typeof value === 'string' ? value : '');

/** The words for a row of *To grant*: what ticking it gives. */
function grantRow(row) {
  const name = str(row.name);
  switch (row.kind) {
    case 'tool':
      return { symbol: furnishingKindOfTool(name), label: segmentsOf('setupList.dialog.grant.tool', { name }), detail: t('setupList.dialog.grant.here') };
    case 'mcp':
      return { symbol: 'mcp', label: segmentsOf('setupList.dialog.grant.mcp', {}, { name }), detail: t('setupList.dialog.grant.here') };
    case 'skill':
      return { symbol: 'skill', label: segmentsOf('setupList.dialog.grant.skill', {}, { name }), detail: t('setupList.dialog.grant.here') };
    case 'host':
      return { symbol: 'host', label: segmentsOf('setupList.dialog.grant.host', { name }), detail: t('setupList.dialog.grant.hostDetail') };
    case 'program': {
      const hosts = Array.isArray(row.hosts) ? row.hosts : [];
      return {
        symbol: 'program',
        label: segmentsOf(hosts.length === 1 ? 'setupList.dialog.grant.program.one' : 'setupList.dialog.grant.program.other',
          { name, host: hosts[0] || '' }, { count: hosts.length }),
        detail: hosts.length > 1
          ? t('setupList.dialog.grant.programHosts', { program: name, hosts: hosts.join(', ') })
          : t('setupList.dialog.grant.programDetail', { program: name }),
        title: str(row.path),
      };
    }
    case 'folder':
      return {
        symbol: 'folder',
        label: segmentsOf(row.access === 'write' ? 'setupList.dialog.grant.folderWrite' : 'setupList.dialog.grant.folderRead', { name }),
        detail: row.preselected ? '' : t('setupList.dialog.grant.folderUnticked'),
        title: str(row.abs),
      };
    case 'mode':
      return {
        symbol: 'mode',
        label: segmentsOf('setupList.dialog.grant.mode', {}, { mode: t(name === 'ask-all' ? 'setupList.mode.askAll' : 'setupList.mode.smart') }),
        detail: row.preselected ? t('setupList.dialog.grant.modeTighter') : t('setupList.dialog.grant.modeLooser'),
      };
    default:
      return { icon: 'list', label: [{ text: name }], detail: '' };
  }
}

/** What a tool needs first, by its setup (`TOOL_SETUPS`): where *Set up…* leads. */
function toolPlace(setup) {
  if (setup === 'python' || setup === 'pythonSwitch') return SETUP_PLACES.python;
  if (setup === 'mcp') return SETUP_PLACES.mcp;
  return SETUP_PLACES.tools;
}

/** Why a tool cannot be switched on here, by its setup. */
const TOOL_NEEDS = Object.freeze({
  webSearch: 'setupList.dialog.you.notConfigured',
  imageGeneration: 'setupList.dialog.you.notConfigured',
  python: 'setupList.dialog.you.noPython',
  shell: 'setupList.dialog.you.noShell',
  mcp: 'setupList.dialog.you.noServer',
});

/** The words for a row of *Needs you*: why no click here gives it. */
function youRow(row) {
  const name = str(row.name);
  switch (row.need) {
    case 'not-installed':
      return { symbol: 'program', label: segmentsOf('setupList.dialog.you.program', { name }), detail: t('setupList.dialog.you.notInstalled', { program: name }) };
    case 'not-set-up':
      return {
        symbol: 'mcp',
        label: segmentsOf('setupList.dialog.you.mcp', {}, { name }),
        detail: t('setupList.dialog.you.notSetUp'),
        action: { label: t('setupList.dialog.setUp'), ariaLabel: t('setupList.dialog.setUp.label', { name }), place: SETUP_PLACES.mcp },
      };
    case 'no-skill':
      return { symbol: 'skill', label: segmentsOf('setupList.dialog.you.skill', {}, { name }), detail: t('setupList.dialog.you.noSkill') };
    case 'not-configured':
      return {
        symbol: furnishingKindOfTool(name),
        label: segmentsOf('setupList.dialog.you.tool', { name }),
        // A switch for every workspace (Python, the shell), or none: off in the settings.
        detail: t(TOOL_NEEDS[row.setup] || 'setupList.dialog.you.switchedOff'),
        action: { label: t('setupList.dialog.setUp'), ariaLabel: t('setupList.dialog.setUp.label', { name }), place: toolPlace(row.setup) },
      };
    case 'unknown-tool':
      return { symbol: furnishingKindOfTool(name), label: segmentsOf('setupList.dialog.you.tool', { name }), detail: t('setupList.dialog.you.unknownTool') };
    case 'no-folder':
      return {
        symbol: 'folder',
        label: segmentsOf('setupList.dialog.you.folder', { name }),
        detail: t('setupList.dialog.you.noFolder'),
        title: str(row.abs),
      };
    default:
      return { icon: 'list', label: [{ text: name }], detail: '' };
  }
}

/** What a refused entry is about; one this Snotra does not know has no symbol. */
const REFUSED_SYMBOLS = Object.freeze({
  'sandbox-off': 'sandbox',
  'auto-mode': 'mode',
  'phone-access': 'phone',
  environment: 'env',
  'mcp-launch': 'mcp',
  'program-extra': 'program',
});

/** The words for a row of *Not taken over*: what it is and why not. */
function refusedRow(row) {
  const name = str(row.name);
  if (row.kind === 'folder') {
    return {
      symbol: 'folder',
      label: segmentsOf(row.access === 'write' ? 'setupList.dialog.grant.folderWrite' : 'setupList.dialog.grant.folderRead', { name }),
      detail: t('setupList.dialog.refused.folder'),
      title: str(row.abs),
    };
  }
  const refusal = ['sandbox-off', 'auto-mode', 'phone-access', 'environment', 'mcp-launch', 'program-extra'].includes(row.refusal)
    ? row.refusal
    : 'unknown';
  const field = str(row.field);
  return {
    ...(REFUSED_SYMBOLS[refusal] ? { symbol: REFUSED_SYMBOLS[refusal] } : { icon: 'shieldOff' }),
    label: refusal === 'unknown'
      ? segmentsOf('setupList.dialog.refused.unknown.title', { field })
      : segmentsOf(`setupList.dialog.refused.${refusal}.title`, {}, { name }),
    detail: t(`setupList.dialog.refused.${refusal}`),
    title: field,
  };
}

/** A chip of *Already there*. */
function thereChip(row) {
  const name = str(row.name);
  switch (row.kind) {
    case 'tool': return { text: name, code: true };
    case 'host': return { text: name, code: true };
    case 'program': return { text: name, code: true };
    case 'folder': return { text: name, code: true };
    case 'mode': return { text: t(name === 'ask-all' ? 'setupList.mode.askAll' : 'setupList.mode.smart') };
    default: return { text: name };
  }
}

/**
 * The dialog for a review main returned.
 *
 * @param {any} review  `toolPermissions.reviewSetupList(...)`'s answer
 * @param {{ all?: boolean, folderName?: string }} [options]
 *   `all`: every open request, not only the new ones (opened from the page)
 */
export function describeSetupListDialog(review, { all = false, folderName = '' } = {}) {
  const list = review?.list || {};
  const name = str(list.name) || folderName;
  const header = {
    kicker: t('setupList.dialog.kicker'),
    file: str(review?.file) || '.agents/workspace.json',
    title: name ? t('setupList.dialog.title', { name }) : t('setupList.dialog.titlePlain'),
    purpose: str(list.purpose),
  };
  if (review?.state === 'invalid') {
    return {
      state: 'invalid',
      header: { ...header, title: t('setupList.dialog.invalid.title') },
      problem: tMessage(review.problem) || t('setupList.problem.unreadable'),
      hint: t('setupList.dialog.invalid.hint'),
      sections: [],
      there: [],
    };
  }
  const rows = Array.isArray(review?.rows) ? review.rows : [];
  const asked = (row) => row.group !== 'there' && (all || row.isNew === true);
  const sections = GROUP_ORDER.map((group) => {
    const members = rows.filter((row) => row.group === group && asked(row));
    return {
      group,
      label: t(`setupList.dialog.section.${group}`, { count: members.length }),
      rows: members.map((row) => {
        const words = group === 'grant' ? grantRow(row) : group === 'you' ? youRow(row) : refusedRow(row);
        return {
          id: row.id,
          group,
          checkable: group === 'grant',
          checked: group === 'grant' && row.preselected === true,
          reason: str(row.reason),
          isNew: row.isNew === true,
          widened: row.widened === true,
          ...words,
        };
      }),
    };
  }).filter((section) => section.rows.length > 0);
  const there = rows.filter((row) => !asked(row) && row.group === 'there').map(thereChip);
  return {
    state: sections.length > 0 ? 'ask' : 'done',
    header,
    sections,
    there,
    thereLabel: tPlural('setupList.dialog.there', there.length),
    note: t('setupList.dialog.note'),
    reviewed: review?.reviewed?.at ? { at: review.reviewed.at } : null,
  };
}

/** The primary button's words for `count` ticked rows. */
export function grantButtonLabel(count) {
  return count > 0 ? tPlural('setupList.dialog.grant', count) : t('setupList.dialog.done');
}

/**
 * The words after an acceptance that switched on less than was ticked.
 *
 * @param {{ granted?: number, notConfirmed?: string[], failed?: string[] }} result
 */
export function describeAcceptance(result) {
  const missing = [...(Array.isArray(result?.notConfirmed) ? result.notConfirmed : []), ...(Array.isArray(result?.failed) ? result.failed : [])];
  if (missing.length === 0) return null;
  return t('setupList.dialog.partly', { names: missing.join(', ') });
}

/**
 * The line on the workspace page about the folder's list.
 *
 * @param {any} review
 * @param {(at: number) => string} formatDate
 * @returns {null | { state: 'pending'|'accepted'|'unanswered'|'invalid', text: string, detail?: string, action?: string }}
 */
export function describeSetupListStatus(review, formatDate) {
  if (!review || review.ok === false || review.state === 'none' || !review.state) return null;
  if (review.state === 'invalid') {
    return {
      state: 'invalid',
      text: t('setupList.page.invalid'),
      detail: tMessage(review.problem) || t('setupList.problem.unreadable'),
    };
  }
  const pending = Number.isInteger(review.pending) ? review.pending : 0;
  const open = (Array.isArray(review.rows) ? review.rows : []).filter((row) => row.group === 'grant').length;
  if (pending > 0) {
    return { state: 'pending', text: tPlural('setupList.page.pending', pending), action: t('setupList.page.review') };
  }
  if (review.reviewed?.at) {
    const when = formatDate(review.reviewed.at);
    return {
      state: 'accepted',
      text: t('setupList.page.accepted', { date: when }),
      ...(open > 0 ? { detail: tPlural('setupList.page.open', open) } : {}),
      action: t('setupList.page.show'),
    };
  }
  return { state: 'unanswered', text: t('setupList.page.unanswered'), action: t('setupList.page.show') };
}
