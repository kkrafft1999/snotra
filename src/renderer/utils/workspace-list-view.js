// What the list of workspaces shows (#1680), without DOM: the groups and
// their order, the words for a room and for what it has of its own, and the
// search. The rooms come from main (`workspaces:list`).

import { getLocale, t, tMessage } from '../i18n.js';
import contracts from '../generated/contracts.js';

const { TOOL_PERMISSION_MODE_LABEL_KEYS, WORKSPACE_ROOM_STATES } = contracts;

const DAY_MS = 24 * 60 * 60 * 1000;
/** Months with a heading of their own; what is older stands together. */
const MONTH_GROUPS = 5;
/** A last question of so few words ("yes", "/traffic", "all folders") does not say where a chat stopped. */
const SHORT_QUESTION_WORDS = 3;

const startOfDay = (time) => new Date(time.getFullYear(), time.getMonth(), time.getDate()).getTime();

/** Whole calendar days between a time and today; the day the clocks change is a day too. */
function daysAgo(at, now) {
  return Math.round((startOfDay(now) - startOfDay(new Date(at))) / DAY_MS);
}

const capitalised = (text) => text.charAt(0).toLocaleUpperCase(getLocale()) + text.slice(1);

/**
 * When somebody was last in a room: "today, 09:12", "yesterday, 17:40",
 * "Sunday, 20:14", and further back the date. In the interface's language,
 * not the machine's (#375).
 *
 * @param {number|null} at  ms
 * @param {{ now?: Date, short?: boolean }} [options]  `short` cuts the month's name
 */
export function roomTime(at, { now = new Date(), short = false } = {}) {
  if (!at) return '';
  const time = new Date(at);
  const locale = getLocale();
  const days = daysAgo(at, now);
  if (days < 7) {
    const clock = time.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
    const day = days <= 1
      ? new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(-Math.max(0, days), 'day')
      : time.toLocaleDateString(locale, { weekday: 'long' });
    return `${day}, ${clock}`;
  }
  return time.toLocaleDateString(locale, {
    day: 'numeric',
    month: short ? 'short' : 'long',
    ...(time.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
  });
}

/**
 * The rooms in groups: what runs or waits for the user, what waits first;
 * then by time. A room without a time comes last, in the order main gave.
 *
 * @param {object[]} rooms
 * @param {{ now?: Date }} [options]
 * @returns {Array<{ key: string, label: string, recent: boolean, rooms: object[] }>}
 */
export function groupRooms(rooms, { now = new Date() } = {}) {
  const groups = new Map();
  const into = (key, label, recent, room) => {
    if (!groups.has(key)) groups.set(key, { key, label, recent, rooms: [] });
    groups.get(key).rooms.push(room);
  };
  const byTime = [...rooms].sort((a, b) => (b.at || 0) - (a.at || 0));
  for (const state of [WORKSPACE_ROOM_STATES.WAITING, WORKSPACE_ROOM_STATES.WORKING]) {
    for (const room of byTime) if (room.state === state) into('now', t('workspaceList.group.now'), true, room);
  }
  for (const room of byTime) {
    if (room.state) continue;
    if (room.at && daysAgo(room.at, now) < 7) {
      into('week', t('workspaceList.group.week'), true, room);
      continue;
    }
    const time = new Date(room.at || 0);
    const months = (now.getFullYear() - time.getFullYear()) * 12 + now.getMonth() - time.getMonth();
    if (room.at && months < MONTH_GROUPS) {
      into(`month-${months}`, capitalised(time.toLocaleDateString(getLocale(), { month: 'long' })), false, room);
    } else {
      into('older', t('workspaceList.group.older'), false, room);
    }
  }
  return [...groups.values()];
}

/** The chat's name; main sends the one of a chat without a title as a descriptor. */
function chatTitle(chat) {
  return chat?.title && typeof chat.title === 'object' ? tMessage(chat.title) : chat?.title || '';
}

/** A title of its own, for a question too short to say anything; empty when the question says as much. */
function titleForShortQuestion(chat) {
  if (chat.lastQuestion.trim().split(/\s+/).length > SHORT_QUESTION_WORDS) return '';
  const title = typeof chat.title === 'string' ? chat.title.trim() : '';
  return foldForSearch(title) === foldForSearch(chat.lastQuestion.trim()) ? '' : title;
}

/**
 * Where a room stopped: the model's sentence, else the last question — or the
 * chat's title where that is only a word or two —, else the chat's name.
 * `quoted` tells the question from the rest.
 *
 * @param {object} room
 * @returns {{ text: string, quoted: boolean }}
 */
export function roomLine(room) {
  const { chat } = room;
  if (!chat) return { text: t('workspaceList.noChat'), quoted: false };
  if (chat.recap) return { text: chat.recap, quoted: false };
  if (chat.lastQuestion) {
    const title = titleForShortQuestion(chat);
    return title ? { text: title, quoted: false } : { text: t('workspaceList.quote', { text: chat.lastQuestion }), quoted: true };
  }
  return { text: chatTitle(chat), quoted: false };
}

/** "Waiting for you" or "Snotra is working"; empty for a room at rest. */
export function roomStateText(room) {
  if (room.state === WORKSPACE_ROOM_STATES.WAITING) return t('workspaceList.state.waiting');
  if (room.state === WORKSPACE_ROOM_STATES.WORKING) return t('workspaceList.state.working');
  return '';
}

const KIND_LABELS = {
  skill: 'workspaceList.own.skill',
  rules: 'workspaceList.own.rules',
  memory: 'workspaceList.own.memory',
  agents: 'workspaceList.own.agents',
  mcp: 'workspaceList.own.mcp',
  program: 'workspaceList.own.program',
  env: 'workspaceList.own.env',
  folder: 'workspaceList.own.folder',
  host: 'workspaceList.own.host',
  mode: 'workspaceList.own.mode',
  model: 'workspaceList.own.model',
  sandbox: 'workspaceList.own.sandbox',
};

/**
 * One thing a room has of its own, in words: its name and what it is.
 *
 * @param {{ kind: string, name?: string, count?: number, value?: string, off?: true, readOnly?: true }} item
 * @param {(key: string, count: number) => string} plural  `tPlural`
 * @returns {{ kind: string, name: string, what: string, off: boolean }}
 */
export function ownItemWords(item, plural) {
  const off = item.off === true;
  const kindLabel = t(KIND_LABELS[item.kind] || 'workspaceList.own.tool');
  let name = item.name || '';
  let what = kindLabel;
  if (item.kind === 'memory' && Number.isInteger(item.count)) name = plural('workspaceList.own.facts', item.count);
  else if (item.kind === 'agents' && !off) name = 'AGENTS.md';
  else if (item.kind === 'rules' && name) what = t('workspaceList.own.rule');
  else if (item.kind === 'mode') name = t(TOOL_PERMISSION_MODE_LABEL_KEYS[item.value] || 'permissions.mode.smart');
  else if (item.kind === 'python' && item.value) {
    name = item.value;
    what = t('workspaceList.own.interpreter');
  }
  // A switch without a name of its own — rules, memory, the sandbox — is named by its kind.
  if (!name) return { kind: item.kind, name: kindLabel, what: t('workspaceList.own.offHere'), off };
  if (item.readOnly === true) return { kind: item.kind, name, what: t('workspaceList.own.kindReadOnly', { kind: what }), off };
  return { kind: item.kind, name, what: off ? t('workspaceList.own.kindOff', { kind: what }) : what, off };
}

/** Lower case and without accents, so that "uber" finds "Über". */
export function foldForSearch(text) {
  return String(text ?? '').normalize('NFD').replace(/\p{M}+/gu, '').toLocaleLowerCase(getLocale());
}

/**
 * Whether a room answers a search: every word is found somewhere in its
 * name, path, sentence, last question, chat name, or in what it has of its
 * own. `because` names the find the row does not show by itself.
 *
 * @param {object} room
 * @param {string} query
 * @param {Array<{ kind: string, name: string, what: string, off: boolean }>} own
 * @returns {{ because: { kind: 'path'|'question'|'chat', text: string }|{ kind: 'own', item: object }|null }|null}
 */
export function matchRoom(room, query, own = []) {
  const words = foldForSearch(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return { because: null };
  const shown = foldForSearch(`${room.name} ${roomLine(room).text} ${roomStateText(room)}`);
  const hidden = [
    ...own.map((item) => ({ text: `${item.name} ${item.what}`, find: { kind: 'own', item } })),
    { text: room.chat?.lastQuestion, find: { kind: 'question', text: room.chat?.lastQuestion } },
    { text: chatTitle(room.chat), find: { kind: 'chat', text: chatTitle(room.chat) } },
    { text: room.root, find: { kind: 'path', text: room.root } },
  ].map((entry) => ({ ...entry, text: foldForSearch(entry.text) }));
  let because = null;
  for (const word of words) {
    if (shown.includes(word)) continue;
    const hit = hidden.find((entry) => entry.text.includes(word));
    if (!hit) return null;
    because ||= hit.find;
  }
  return { because };
}
