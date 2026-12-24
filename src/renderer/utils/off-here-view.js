// The card about something that is off in this workspace (#1684), as the
// interface shows it. Pure functions over the DTO from main, like
// config-proposal-view.js; the DOM is built in OffHereCard.js.
//
// This card lifts a block, so every sentence on it is the app's. From main
// come a name, a kind and a risk — no reason of the model's, no description
// out of a skill's file or from a server. The names are other people's words
// all the same: `cardName` cleaned them, and they never stand without the
// app saying what kind of thing they name.
import contracts from '../generated/contracts.js';
import { t } from '../i18n.js';
import { itemThatUndoes } from './workspace-changes.js';
import { toolName } from './workspace-kind-words.js';

const {
  APPROVAL_RESPONSES, TOOL_PERMISSION_MODES, TOOL_RISK_CLASSES, WORKSPACE_SCOPE_CHOICES, WORKSPACE_SCOPE_KINDS,
  furnishingKindOfTool,
} = contracts;

/** The list of a workspace each kind of thing stands in, as the page's menus name it. */
const SCOPE_KIND_OF = Object.freeze({
  tool: WORKSPACE_SCOPE_KINDS.TOOLS,
  skill: WORKSPACE_SCOPE_KINDS.SKILLS,
  mcp_server: WORKSPACE_SCOPE_KINDS.MCP_SERVERS,
});

const offHereOf = (dto) => (dto?.checkpoint === 'config' && dto.config?.here === true && SCOPE_KIND_OF[dto.config.kind] ? dto.config : null);

/** Is this the card about the workspace, and not the one about the chat (#774)? */
export function isOffHereCard(dto) {
  return offHereOf(dto) !== null;
}

/**
 * *asks first* and *goes online*, by what the thing may do and the mode this
 * chat runs in. A skill is text: what it needs asks for itself.
 */
function marksOf(config, mode) {
  if (config.kind === 'skill') return [];
  const classes = config.riskClasses || [];
  const asks = mode === TOOL_PERMISSION_MODES.ASK_ALL
    || (mode !== TOOL_PERMISSION_MODES.AUTO && classes.some((riskClass) => riskClass !== TOOL_RISK_CLASSES.READ));
  return [...(asks ? ['asks'] : []), ...(classes.includes(TOOL_RISK_CLASSES.EXTERNAL) ? ['network'] : [])];
}

/** The app's sentence about its own tool, or nothing. */
function descriptionOf(config) {
  if (!config.descriptionKey) return '';
  const text = t(config.descriptionKey);
  return text === config.descriptionKey ? '' : text;
}

function symbolOf(config) {
  if (config.kind === 'skill') return 'skill';
  return config.kind === 'mcp_server' || config.mcpServer ? 'mcp' : furnishingKindOfTool(config.name);
}

/** The card's view, or `null` when the DTO is about something else. */
export function buildOffHereCardView(dto) {
  const config = offHereOf(dto);
  if (!config) return null;
  const known = config.kind === 'tool' && !config.mcpServer ? toolName(config.name) : null;
  const title = config.kind === 'tool' && config.mcpServer
    ? t('approval.here.title.serverTool')
    : t(`approval.here.title.${config.kind}`);
  const name = known || config.label;
  return {
    kind: 'off-here',
    symbol: symbolOf(config),
    title,
    name,
    // A tool without a name for people stands under its own, in code.
    nameIsCode: config.kind === 'tool' && !known,
    server: config.mcpServer || '',
    // What the notification says: the title, as plain text.
    headline: { template: title.replace('{name}', '{tool}').replace('{server}', () => config.mcpServer || ''), tool: name },
    everywhere: t('approval.here.everywhere'),
    description: descriptionOf(config),
    effect: t(config.readOnly === true ? 'approval.here.effect.readOnly' : 'approval.here.effect'),
    system: config.systemAsks === true ? t('workspaceSearch.asks') : '',
    marks: marksOf(config, dto.mode),
    status: t('approval.here.status'),
    actions: {
      once: { label: t('workspaceSearch.on'), response: APPROVAL_RESPONSES.ALLOW_WORKSPACE, enabled: true },
      deny: { label: t('approval.here.without'), response: APPROVAL_RESPONSES.DENY, enabled: true },
    },
    actionOrder: ['once', 'deny'],
  };
}

/** How the card ended, in the words of its folded line; `null` for one that lapsed, which says so like any other. */
export function describeOffHereOutcome({ response, invalidated } = {}, { undone = false, readOnly = false } = {}) {
  if (invalidated === true) return null;
  if (response === APPROVAL_RESPONSES.ALLOW_WORKSPACE) {
    return undone
      ? { status: 'denied', label: t('approval.here.outcome.undone'), detail: t('approval.here.outcome.noCard') }
      : { status: 'allowed', label: t('approval.here.outcome.on'), detail: t(readOnly ? 'approval.here.outcome.on.readOnly' : 'approval.here.outcome.on.detail'), undo: true };
  }
  if (response === APPROVAL_RESPONSES.DENY) {
    return { status: 'denied', label: t('approval.here.outcome.without'), detail: t('approval.here.outcome.noCard') };
  }
  return null;
}

/**
 * What takes *Switch on here* back: the row as it stood before, and the item
 * of its menu that puts it there again — the way the page and the field go.
 */
export function undoOfOffHere(dto) {
  const config = offHereOf(dto);
  if (!config) return null;
  const on = { choice: config.kind === 'mcp_server' ? WORKSPACE_SCOPE_CHOICES.FOLLOW : WORKSPACE_SCOPE_CHOICES.INHERIT, names: [config.name] };
  const row = { scope: 'offHere', menu: { kind: SCOPE_KIND_OF[config.kind], items: [on] } };
  return { row, item: itemThatUndoes(row, on) };
}
