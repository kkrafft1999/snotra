// The words of the kinds a workspace is sorted by (#1681): the kit in the
// sidebar, its lists and the dialog with everything name them from here.

import contracts from '../generated/contracts.js';
import { t } from '../i18n.js';

const { TOOL_PERMISSION_MODES, isNamedTool, kindNameKey } = contracts;

/** What asks before it runs in *Smart*, and what can leave the computer, as in the graphic. */
const ASKING_KINDS = new Set(['shell', 'web', 'mcp', 'image']);
const NETWORK_KINDS = new Set(['web', 'mcp', 'image']);
/** The kinds that only read: they ask in *Always ask* alone. */
const READING_KINDS = new Set(['files', 'chats']);

/** "Memory", "Commands": a kind goes by one name, in the sidebar, in the list of workspaces, in every dialog and path. */
export function kindName(id) {
  return t(kindNameKey(id));
}

/** What stands small next to the name: "Skills · step by step", "Commands · Programs and Python". */
export function kindSub(id) {
  return t(`workspaceKind.${id}.sub`);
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
