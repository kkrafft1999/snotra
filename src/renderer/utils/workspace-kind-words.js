// The words of the kinds a workspace is sorted by (#1681): the workspace page
// and *All workspaces at a glance* name them from here. The three kinds that
// *Settings › Knowledge* shows as well take their names from its headings, so
// the two cannot drift apart.

import contracts from '../generated/contracts.js';
import { t } from '../i18n.js';

const { TOOL_PERMISSION_MODES, isNamedTool } = contracts;

/** The kinds with a heading in *Settings › Knowledge*, by its message key. */
const KNOWLEDGE_KEYS = Object.freeze({ memory: 'facts', rules: 'rules', skill: 'skills' });

/** What asks before it runs in *Smart*, and what can leave the computer, as in the graphic. */
const ASKING_KINDS = new Set(['shell', 'web', 'mcp', 'image']);
const NETWORK_KINDS = new Set(['web', 'mcp', 'image']);
/** The kinds that only read: they ask in *Always ask* alone. */
const READING_KINDS = new Set(['files', 'chats']);

/** "Procedures", "Commands". */
export function kindName(id) {
  return KNOWLEDGE_KEYS[id] ? t(`settings.knowledge.${KNOWLEDGE_KEYS[id]}.title`) : t(`workspaceKind.${id}.name`);
}

/** The kinds that the workspace list and the kit call by the word for what they hold, not by the page's heading. */
const KIT_NAMES = Object.freeze({ memory: 'workspaceList.own.memory', rules: 'workspaceList.own.rules', skill: 'workspaceList.kit.skills' });

/** "Memory", "Skills", "Commands": a kind in the sidebar and in the workspace list. */
export function kitName(id) {
  return KIT_NAMES[id] ? t(KIT_NAMES[id]) : kindName(id);
}

/** What stands small next to the name: "Skills · step by step", "Programs and Python". */
export function kindSub(id) {
  return KNOWLEDGE_KEYS[id] ? t(`settings.knowledge.${KNOWLEDGE_KEYS[id]}.sub`) : t(`workspaceKind.${id}.sub`);
}

/**
 * The marks of the graphic: *asks* and *goes online*. Whether something asks
 * is up to the mode new chats here start with, so *Auto* has no such mark.
 *
 * @param {string} id
 * @param {string|null|undefined} mode  a TOOL_PERMISSION_MODES value; unknown means *Smart*, as in main
 * @returns {string[]}
 */
export function kindMarks(id, mode) {
  const asks = mode !== TOOL_PERMISSION_MODES.AUTO
    && (ASKING_KINDS.has(id) || (mode === TOOL_PERMISSION_MODES.ASK_ALL && READING_KINDS.has(id)));
  return [...(asks ? ['asks'] : []), ...(NETWORK_KINDS.has(id) ? ['network'] : [])];
}

/** What a built-in tool does, or null for one that goes by its own name. */
export function toolName(name) {
  return isNamedTool(name) ? t(`workspaceKind.tool.${name}`) : null;
}
