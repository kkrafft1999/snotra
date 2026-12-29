// Tidying up a workspace (#1686), worked out from the rows of the workspace
// page: what its last chats had no use for. Pure: it knows neither main nor
// the DOM.

import contracts from '../generated/contracts.js';
import { tPlural } from '../i18n.js';
import { basenameOf } from './nativePath.js';
import { isBackItem, rowsOfKinds } from './workspace-page-view.js';

const { CHAT_USE_KINDS, WORKSPACE_SCOPE_CHOICES, WORKSPACE_SCOPE_KINDS, parseChatUseKey, programName } = contracts;

/** So many things stand in one offer; what is left comes with the next one. */
export const MAX_OFFERED = 24;

/** The row a key of the chats' use stands for, by the ids of `workspace-page-view.js`. */
function rowIdsOf({ kind, name }) {
  switch (kind) {
    case CHAT_USE_KINDS.PROGRAM: return [`program-here:${name}`];
    case CHAT_USE_KINDS.HOST: return [`host-here:${name}`];
    case CHAT_USE_KINDS.FOLDER: return [`read-here:${name}`];
    case CHAT_USE_KINDS.SERVER: return [`mcp:${name}`];
    case CHAT_USE_KINDS.SKILL: return [`skill:${name}`];
    default: return [`tool:${name}`, 'read-chats'];
  }
}

/**
 * The item of a row's menu that puts it away; null for a row that cannot be
 * put away and brought back from here:
 *
 *  - what does not belong to this workspace alone: switching off here what is
 *    on everywhere would add a difference, not take one away
 *  - a program that is handed a credential: once removed, its value is gone,
 *    and *Undo* could not bring it back
 *  - a program that is not installed: main would refuse it on the way back,
 *    and the page already says that it is missing
 *  - what the folder itself brings, like its own skills: there is nothing to
 *    switch, the files are the thing
 */
function awayItemOf(row, key) {
  if (row.scope !== 'here') return null;
  const items = row.menu?.items || [];
  if (key.kind === CHAT_USE_KINDS.PROGRAM && (row.notInstalled || !row.allowance || (row.allowance.credentials || []).length > 0)) return null;
  const grant = items.find((item) => item.choice === 'remove' && item.grant?.key === key.name);
  if (grant) return grant;
  // `read-chats` is the row of one tool alone: only its own name counts.
  // What is granted to a workspace goes away by switching it off here (#1696).
  return items.find((item) => (isBackItem(item) || item.choice === WORKSPACE_SCOPE_CHOICES.OFF_HERE) && item.names?.length === 1 && (key.kind !== CHAT_USE_KINDS.TOOL || item.names[0] === key.name)) || null;
}

/** What stands on the chip: a folder by its last part, the rest as its row says it. */
function chipName(row, { kind, name }) {
  if (kind === CHAT_USE_KINDS.FOLDER) return basenameOf(name) || name;
  return kind === CHAT_USE_KINDS.PROGRAM ? programName(name) : row.name;
}

/**
 * What the workspace's last chats had no use for and can be put away, or null
 * for no offer: too few chats were counted, or everything was used.
 *
 * @param {object[]} kinds
 * @param {{ counted: number, needed: number, unused: string[] }|null} answer  main's
 */
export function describeUnused(kinds, answer) {
  if (!answer || !(answer.counted >= answer.needed) || !Array.isArray(answer.unused)) return null;
  const rows = new Map(rowsOfKinds(kinds).map((row) => [row.id, row]));
  const things = [];
  for (const text of answer.unused) {
    const key = parseChatUseKey(text);
    if (!key) continue;
    for (const id of rowIdsOf(key)) {
      const row = rows.get(id);
      const item = row && awayItemOf(row, key);
      if (!item) continue;
      things.push({
        key: text,
        entry: row,
        item,
        symbol: row.symbol,
        name: chipName(row, key),
        title: key.kind === CHAT_USE_KINDS.PROGRAM || key.kind === CHAT_USE_KINDS.FOLDER ? key.name : row.name,
        // Main asks before it comes back: a grant, or a tool that runs commands.
        asks: Boolean(item.grant) || (row.menu.kind === WORKSPACE_SCOPE_KINDS.TOOLS && row.kind === 'shell'),
        server: row.menu.kind === WORKSPACE_SCOPE_KINDS.MCP_SERVERS,
      });
      break;
    }
  }
  if (things.length === 0) return null;
  // In the order of the page: like stands with like.
  const place = new Map([...rows.keys()].map((id, at) => [id, at]));
  things.sort((a, b) => place.get(a.entry.id) - place.get(b.entry.id));
  // Two folders with one name are told apart by the one around them.
  for (const thing of things) {
    if (thing.title === thing.name || things.filter((other) => other.name === thing.name).length < 2) continue;
    thing.name = thing.title.split(/[\\/]/).filter(Boolean).slice(-2).join('/');
  }
  return { needed: answer.needed, things: things.slice(0, MAX_OFFERED), more: Math.max(0, things.length - MAX_OFFERED) };
}

/** "ffmpeg, templates and 3 more", for the sentence after the click. */
export function namesOf(things, { max = 3 } = {}) {
  const names = things.slice(0, max).map((thing) => thing.name).join(', ');
  return things.length > max ? tPlural('workspaceTidy.names', things.length - max, { names }) : names;
}
