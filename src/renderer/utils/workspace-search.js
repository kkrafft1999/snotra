// One search over everything a workspace can have (#1682): the index and the
// ranking behind the field *What do you need here?*. Pure: it reads what
// `describeWorkspacePage()` returned and knows neither main nor the DOM.
//
// **No source of its own.** An entry is a row of the page, a choice out of a
// row's menu (a mode, a model), an *Add …* of a list, or a kind as a whole.
// What an entry does is taken from the same menu the row has on the page, so
// a confirmation main asks for there is asked for here as well.
//
// **Found by what people say.** The built-in things have everyday words next
// to their texts (`workspaceSearch.words.*`). A skill, an MCP server or a
// program is somebody else's text in either language: it is found by its own
// name and description, and by topics (`workspaceSearch.topic.*`), which say
// that *termin*, *appointment* and *calendar* mean the same thing. Words and
// topics of every language count, whichever one the app is shown in.

import contracts from '../generated/contracts.js';
import i18n from '../generated/i18n.js';
import { LOCALES, t } from '../i18n.js';
import { readsShort } from './mcp-reach-view.js';
import { isBackItem } from './workspace-page-view.js';

const {
  TOOL_PERMISSION_MODES,
  WORKSPACE_SCOPE_CHOICES,
  WORKSPACE_SCOPE_KINDS,
  WORKSPACE_SETTING_KEYS,
} = contracts;

/** What an entry is. */
export const ENTRY_TYPES = Object.freeze({ ROW: 'row', CHOICE: 'choice', ADD: 'add', KIND: 'kind' });

/** What Return does with an entry. */
export const ENTRY_ACTIONS = Object.freeze({
  /** Switched on here, through the item of the row's menu. */
  SWITCH: 'switch',
  /** Already on: Return says so and changes nothing. */
  NONE: 'none',
  /** To the setting it is missing something in. */
  LINK: 'link',
  /** To its row on the page: there is something to see or to decide. */
  SHOW: 'show',
  /** The dialog that adds one. */
  ADD: 'add',
});

/** The topics of `workspaceSearch.topic.*`. */
export const SEARCH_TOPICS = Object.freeze([
  'calendar', 'mail', 'spreadsheet', 'document', 'slides', 'pdf', 'tasks', 'tickets', 'wiki', 'code',
  'time', 'messages', 'minutes', 'diagram', 'translation', 'weather', 'media', 'database', 'design',
]);

/** Hits that are shown; the rest is counted. */
export const MAX_HITS = 6;

const list = (value) => (Array.isArray(value) ? value : []);

// ── Words ───────────────────────────────────────────────────────────────

/** Lower case, no accents, `ß` as `ss`. */
export function foldWord(text) {
  return String(text ?? '').normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase().replace(/ß/g, 'ss');
}

/** "praesentation" typed for "präsentation": both without the second letter. */
const withoutUmlautLetters = (word) => word.replace(/([aou])e/g, '$1');

/**
 * The words of a text, folded. One written in parts — "e-mail",
 * "api.example.com" — counts as its parts and as one word.
 */
export function wordsOf(text) {
  const out = [];
  for (const chunk of foldWord(text).split(/[^\p{L}\p{N}._@/-]+/u)) {
    const parts = chunk.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    out.push(...parts);
    if (parts.length > 1) out.push(parts.join(''));
  }
  return out;
}

/** Is `a` one slip away from `b`: a letter too many, too few, wrong, or two swapped? */
function oneSlip(a, b, { wrongLetter = true } = {}) {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i += 1;
  if (a.length === b.length) {
    if (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2)) return true;
    return wrongLetter && a.slice(i + 1) === b.slice(i + 1);
  }
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
}

const FIT_INSIDE = 0.6;
const MIN_INSIDE = 4;
const MIN_SLIP = 4;

/**
 * How well a typed word fits a word, 0 to 1: the word itself, its beginning,
 * an ending more ("termine" for "termin"), a part of a compound. With
 * `loose` also one slip of the finger.
 */
export function fitOf(typed, word, { loose = false } = {}) {
  if (!typed || !word) return 0;
  if (word === typed) return 1;
  if (word.startsWith(typed)) return 0.8 + 0.15 * (typed.length / word.length);
  if (word.length >= 4 && typed.startsWith(word) && word.length / typed.length >= 0.7) return 0.75;
  if (/[aou]e/.test(typed)) {
    const plain = withoutUmlautLetters(typed);
    if (plain !== typed && plain.length >= 3 && withoutUmlautLetters(word).startsWith(plain)) return 0.8;
  }
  if (typed.length >= MIN_INSIDE && word.includes(typed)) return FIT_INSIDE;
  if (!loose || typed.length < MIN_SLIP || typed[0] !== word[0]) return 0;
  // In a word of four letters a wrong one is another word: "word" is not "work".
  const wrongLetter = typed.length > MIN_SLIP;
  if (oneSlip(typed, word, { wrongLetter })) return 0.5;
  // Not finished typing: a slip in the beginning of a longer word.
  return typed.length > MIN_SLIP && word.length > typed.length && oneSlip(typed, word.slice(0, typed.length), { wrongLetter }) ? 0.45 : 0;
}

const translators = LOCALES.map((locale) => i18n.createTranslator(locale));

/** The words under a key in every language, or none for a key that has none. */
function wordsUnder(key) {
  return translators.map((translate) => translate(key)).filter((text) => text && text !== key);
}

/** The everyday words of a thing as they are written, the ones that name it best first. */
function everydayWords(...keys) {
  return [...new Set(keys.flatMap((key) => wordsUnder(`workspaceSearch.words.${key}`)).flatMap((text) => text.split(/\s+/)))];
}

let topics = null;

/**
 * The topics, once. Before the bar stand the words a skill or a server is
 * named with, after it what people say as well; those lead to the topic but
 * are not looked for in other people's texts.
 */
function topicList() {
  topics ||= SEARCH_TOPICS.map((id) => {
    const names = [];
    const said = [];
    for (const text of wordsUnder(`workspaceSearch.topic.${id}`)) {
      const [first, second = ''] = text.split('|');
      names.push(...wordsOf(first));
      said.push(...wordsOf(second));
    }
    return { names: [...new Set(names)], said: [...new Set([...names, ...said])] };
  });
  return topics;
}

/** What the topics of a typed word are called in names and descriptions. */
function topicNamesFor(typed, loose) {
  if (typed.length < 3) return [];
  const best = topicList().map(({ names, said }) => ({ names, fit: Math.max(0, ...said.map((word) => fitOf(typed, word, { loose }))) }));
  return best.filter(({ fit }) => fit > 0 && fit !== FIT_INSIDE).flatMap(({ names, fit }) => names.map((name) => ({ name, fit })));
}

let fillers = null;

/** "ich brauche den Kalender": the words that say nothing about the thing. */
function isFiller(word) {
  fillers ||= new Set(wordsUnder('workspaceSearch.fill').flatMap(wordsOf));
  return fillers.has(word);
}

/** What was typed, as words: each with the ways it may be written. */
function typedWords(query) {
  const words = foldWord(query).split(/\s+/)
    .map((chunk) => chunk.split(/[^\p{L}\p{N}]+/u).filter(Boolean))
    .filter((parts) => parts.length > 0);
  const telling = words.filter((parts) => !(parts.length === 1 && isFiller(parts[0])));
  return telling.length > 0 ? telling : words;
}

// ── The index ───────────────────────────────────────────────────────────

/** Where a description says what the thing is *not* for; what follows would find the wrong one. */
const NOT_FOR = /(?:nicht (?:verwenden|benutzen|nutzen|geeignet|gedacht|für)|(?:do not|don['’]t|never) use|not (?:for|meant|intended))\b/iu;
/** The beginning of a description says what the thing does; the rest is detail. */
const HEAD_CHARS = 110;

function descriptionWords(text) {
  const whole = String(text ?? '');
  const cut = whole.search(NOT_FOR);
  const said = cut > 0 ? whole.slice(0, cut) : whole;
  return { head: wordsOf(said.slice(0, HEAD_CHARS)), tail: wordsOf(said.slice(HEAD_CHARS)) };
}

/** Points for a word found there. */
const WEIGHT = Object.freeze({ name: 100, words: 82, topicName: 76, head: 46, topicHead: 42, tools: 36, kind: 30, tail: 22, topicTail: 18 });
/** The first word names the thing best: *Folder to read…* is about a folder, *Memory of this folder* about the memory. */
const LATER_WORD = 0.6;
const LATER_NAME = 2;

/** What is rarely meant comes after what is meant often, where both fit the same. */
const HANDICAP = Object.freeze({ rules: 14, permission: 16, program: 5, host: 5, env: 8, self: 30, choice: 4, kind: 12, readOnly: 20 });

const itemOf = (row, choice) => list(row.menu?.items).find((item) => item.choice === choice) || null;

/**
 * The item of the row's menu that switches it on here, or null: it is on, it
 * has no switch, or the menu offers more than one way for a group that is
 * partly on — then the row itself is the place to decide.
 */
export function switchOnItem(row) {
  const items = list(row.menu?.items);
  // The sandbox and the phone have one item: the other way round.
  if (row.state.kind === 'off' || row.state.kind === 'warning') {
    const other = items.length === 1 && items[0].value === true && items[0].action ? items[0] : null;
    if (other) return other;
  }
  const here = itemOf(row, WORKSPACE_SCOPE_CHOICES.HERE);
  const back = row.scope === 'offHere' ? list(row.menu?.items).find(isBackItem) || null : null;
  if (row.menu?.kind === WORKSPACE_SCOPE_KINDS.TOOLS) {
    const mixed = here ? Boolean(itemOf(row, WORKSPACE_SCOPE_CHOICES.INHERIT)) : Boolean(back) && items.length > 1;
    if (mixed) return null;
  }
  return here || back;
}

/** The item that switches it off here again, or null where the page is the place for it. */
export function switchOffItem(row) {
  if (switchOnItem(row) || !row.menu) return null;
  const offHere = itemOf(row, WORKSPACE_SCOPE_CHOICES.OFF_HERE);
  const inherit = list(row.menu.items).find(isBackItem) || null;
  if (row.menu.kind === WORKSPACE_SCOPE_KINDS.TOOLS && offHere && inherit) return null;
  if (offHere) return offHere;
  return inherit && row.scope === 'here' && row.state.kind !== 'value' && !inherit.dialog && isScopeOrSwitch(row) ? inherit : null;
}

const SCOPE_KINDS = new Set(Object.values(WORKSPACE_SCOPE_KINDS));
const SWITCH_KEYS = new Set([WORKSPACE_SETTING_KEYS.MEMORY, WORKSPACE_SETTING_KEYS.RULES, WORKSPACE_SETTING_KEYS.PROJECT_INSTRUCTIONS]);

function isScopeOrSwitch(row) {
  return SCOPE_KINDS.has(row.menu.kind) || list(row.menu.items).some((item) => SWITCH_KEYS.has(item.key));
}

function actionOfRow(row) {
  // Waiting for its key or its program: switching it on would not make it work.
  if (row.unset && row.link) return { action: ENTRY_ACTIONS.LINK, item: null };
  const item = switchOnItem(row);
  if (item) return { action: ENTRY_ACTIONS.SWITCH, item };
  if (row.state.kind === 'attention' || row.state.kind === 'partly') return { action: ENTRY_ACTIONS.SHOW, item: null };
  if (row.state.kind === 'off') return { action: row.link ? ENTRY_ACTIONS.LINK : ENTRY_ACTIONS.SHOW, item: null };
  // A value is chosen on its row; what is on is on.
  return { action: row.state.kind === 'on' ? ENTRY_ACTIONS.NONE : ENTRY_ACTIONS.SHOW, item: null };
}

/**
 * *Read only* of an MCP server (#1685), as a choice of its own: "jira read
 * only" means that and not the switch. One that is off is switched on here
 * with its reading tools.
 */
function readOnlyEntryOf(row, base, kindWords) {
  if (!row.readOnlyItem) return null;
  const name = t('workspaceSearch.readOnly.name', { name: row.name });
  const description = t(row.scope === 'here' || row.state.kind !== 'off' ? 'workspaceSearch.readOnly.desc' : 'workspaceSearch.readOnly.descOff');
  return indexed({
    ...base, marks: [], id: `${row.id}=read`, type: ENTRY_TYPES.CHOICE, row, symbol: row.symbol, icon: null, name, code: false,
    description, of: t('workspaceSearch.readOnly.of'), action: row.readsOnly ? ENTRY_ACTIONS.NONE : ENTRY_ACTIONS.SWITCH, item: row.readsOnly ? null : row.readOnlyItem, off: null, asks: false,
  }, { name, words: everydayWords('readOnly'), kindWords, description, tools: list(row.toolNames), handicap: HANDICAP.readOnly });
}

/** The key of a row's everyday words. */
function wordKeysOf(row) {
  const [first, second = ''] = String(row.id).split(':');
  if (row.tool) return row.id === 'read-chats' ? ['chats.others'] : [`${first}.${second}`];
  if (row.id === 'rules:workspace') return ['rules'];
  if (first === 'memory' || first === 'agents') return [first];
  if (['folder', 'python', 'mode', 'model', 'sandbox', 'web-provider'].includes(row.id)) return [`row.${row.id}`];
  return [];
}

function handicapOf(row) {
  if (row.id === 'folder') return HANDICAP.self;
  if (!row.symbol) return HANDICAP.permission;
  return HANDICAP[row.symbol] || 0;
}

/**
 * Does the system ask before this is switched on? Main decides and asks; this
 * only says so beforehand.
 */
function asksFirst(row, item) {
  if (!item) return false;
  if (row.menu.kind === WORKSPACE_SCOPE_KINDS.TOOLS) return row.kind === 'shell' && item.choice === WORKSPACE_SCOPE_CHOICES.HERE;
  return item.value === TOOL_PERMISSION_MODES.AUTO || row.symbol === 'phone';
}

/**
 * An entry with the words it is found by. `spelled` keeps how a word that is
 * not on screen is written, for *matches "…"*: a tool of a server by its
 * whole name.
 */
function indexed(entry, { name, words = [], kindWords = [], description = '', tools = [], handicap = 0 }) {
  const { head, tail } = descriptionWords(description);
  const spelled = new Map();
  const spell = (texts) => texts.flatMap((text) => wordsOf(text).map((word) => {
    if (!spelled.has(word)) spelled.set(word, text);
    return word;
  }));
  return { ...entry, handicap, spelled, fields: { name: wordsOf(name), words: spell(words), kind: spell(kindWords), head, tail, tools: spell(tools) } };
}

/**
 * Everything on the page that can be looked for.
 *
 * @param {{ kinds: object[] }|null} model  `describeWorkspacePage()`
 */
export function buildSearchIndex(model) {
  const entries = [];
  for (const kind of list(model?.kinds)) {
    const kindWords = [...new Set([kind.name, ...String(kind.sub || '').split(/[^\p{L}\p{N}-]+/u).filter(Boolean), ...everydayWords(`kind.${kind.id}`)])];
    const base = { kind: kind.id, kindName: kind.name, kindSymbol: kind.symbol, marks: [] };
    for (const section of kind.sections) {
      for (const row of section.rows) {
        const { action, item } = actionOfRow(row);
        const marks = row.tool || row.symbol === 'mcp' ? kind.marks : [];
        entries.push(indexed({
          ...base, marks, id: row.id, type: ENTRY_TYPES.ROW, row, symbol: row.symbol, icon: row.icon, name: row.name, code: row.code,
          description: row.description, action, item, off: action === ENTRY_ACTIONS.NONE ? switchOffItem(row) : null, asks: asksFirst(row, item),
        }, {
          name: row.name, words: everydayWords(...wordKeysOf(row)), kindWords, description: row.description, tools: list(row.toolNames), handicap: handicapOf(row),
        }));
        const readOnly = readOnlyEntryOf(row, base, kindWords);
        if (readOnly) entries.push(readOnly);
        for (const choice of list(row.menu?.items).filter((candidate) => typeof candidate.checked === 'boolean')) {
          entries.push(indexed({
            ...base, id: `${row.id}=${choice.value}`, type: ENTRY_TYPES.CHOICE, row, symbol: row.symbol, icon: null, name: choice.label, code: false, lang: choice.labelLang,
            description: choice.description, of: row.name, action: choice.checked ? ENTRY_ACTIONS.NONE : ENTRY_ACTIONS.SWITCH, item: choice.checked ? null : choice, off: null,
            asks: asksFirst(row, choice),
          }, {
            name: choice.label, words: everydayWords(`${row.id}.${choice.value}`), kindWords: [...kindWords, row.name], description: choice.description, handicap: HANDICAP.choice,
          }));
        }
      }
      if (section.add) entries.push(...addEntries(section.add, base, kindWords));
    }
    entries.push(indexed({
      ...base, id: `kind:${kind.id}`, type: ENTRY_TYPES.KIND, row: null, symbol: kind.symbol, icon: null, name: kind.name, code: false,
      description: kind.sub, action: ENTRY_ACTIONS.SHOW, item: null, off: null, asks: false,
    }, { name: kind.name, words: everydayWords(`kind.${kind.id}`), description: kind.sub, handicap: HANDICAP.kind }));
  }
  return entries;
}

/** The symbol of what an *Add …* adds. */
const ADD_SYMBOLS = Object.freeze({ environment: 'env', folder: 'folder', program: 'program', host: 'host', mcp: 'mcp', skill: 'skill' });

/**
 * The *Add …* of a list. Its menu offers what is off here as well — those are
 * rows and found as such; what is left leads to where new ones come from.
 */
function addEntries(add, base, kindWords) {
  // *Set up…* belongs to the tools beside it, which lead there themselves.
  if (add.link) return [];
  const symbol = ADD_SYMBOLS[add.action] || null;
  const make = (id, name, description, item) => indexed({
    ...base, id, type: ENTRY_TYPES.ADD, row: null, symbol, icon: symbol ? null : 'plus', name, code: false, description,
    action: item?.link ? ENTRY_ACTIONS.LINK : ENTRY_ACTIONS.ADD, item, add, link: item?.link || null, off: null, asks: false,
  }, { name, words: everydayWords(`add.${add.action}`), kindWords, description, handicap: symbol ? 0 : HANDICAP.permission });
  if (!add.menu) return [make(`add:${add.action}`, add.label, '', null)];
  return add.menu.filter((item) => !item.row).map((item) => make(`add:${add.action}:${item.choice}`, item.label, item.description, item));
}

// ── The search ──────────────────────────────────────────────────────────

/** The best place one typed word is found in an entry: points, and what to mark. */
function bestPlace(entry, typed, topicNames, loose) {
  let best = null;
  const offer = (points, word, visible) => {
    if (points > 0 && (!best || points > best.points)) best = { points, word, visible };
  };
  const look = (words, weight, visible, later = 0) => words.forEach((word, at) => {
    offer((weight - Math.min(at * later, weight / 4)) * fitOf(typed, word, { loose }), word, visible);
  });
  const { fields } = entry;
  look(fields.name, WEIGHT.name, true, LATER_NAME);
  look(fields.words, WEIGHT.words, false, LATER_WORD);
  look(fields.head, WEIGHT.head, true);
  look(fields.tail, WEIGHT.tail, true);
  look(fields.tools, WEIGHT.tools, false);
  look(fields.kind, WEIGHT.kind, false);
  for (const { name, fit } of topicNames) {
    for (const [words, weight, visible] of [[fields.name, WEIGHT.topicName, true], [fields.head, WEIGHT.topicHead, true], [fields.tail, WEIGHT.topicTail, true], [fields.tools, WEIGHT.topicTail, false]]) {
      for (const word of words) {
        // A topic is looked for as a word or its beginning, not somewhere inside.
        const found = fitOf(name, word);
        if (found > FIT_INSIDE) offer(weight * found * fit, word, visible);
      }
    }
  }
  return best;
}

/** One typed word, however it is written: "e-mail" as one word or as its parts. */
function placeOf(entry, parts, topicNames, loose) {
  const whole = bestPlace(entry, parts.join(''), topicNames, loose);
  if (parts.length === 1) return whole ? [whole] : null;
  const each = parts.map((part) => bestPlace(entry, part, [], loose));
  if (each.some((place) => !place)) return whole ? [whole] : null;
  const points = each.reduce((sum, place) => sum + place.points, 0) / each.length;
  return whole && whole.points >= points ? [whole] : each;
}

function hitsFor(index, words, loose) {
  const wordTopics = words.map((parts) => topicNamesFor(parts.join(''), loose));
  const found = [];
  index.forEach((entry, order) => {
    const places = words.map((parts, at) => placeOf(entry, parts, wordTopics[at], loose));
    const matched = places.filter(Boolean);
    if (matched.length === 0) return;
    const flat = matched.flat();
    const points = matched.reduce((sum, group) => sum + group.reduce((part, place) => part + place.points, 0) / group.length, 0) / words.length;
    const hidden = flat.find((place) => !place.visible);
    found.push({
      entry, order, all: matched.length === words.length, points: points - entry.handicap,
      marks: new Set(flat.filter((place) => place.visible).map((place) => place.word)),
      because: hidden && flat.every((place) => !place.visible) ? entry.spelled.get(hidden.word) || hidden.word : null,
    });
  });
  // Every word counts; only where nothing has them all, some are enough.
  const whole = found.filter((hit) => hit.all);
  return (whole.length > 0 ? whole : found).sort((a, b) => b.points - a.points || a.order - b.order);
}

/** An address written out: `api.example.com`, with a port or without. */
const ADDRESS = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,24}(?::\d{1,5})?$/i;
/** What looks like an address and is the name of a file. */
const FILE_NAME = /\.(?:pdf|docx?|xlsx?|pptx?|md|txt|csv|png|jpe?g|svg|html?|json|js|ts|py|sh|zip)$/i;

/** An address nobody allowed yet: the way to allow it, with the address filled in. */
function typedHost(index, query) {
  const typed = String(query).trim();
  if (!ADDRESS.test(typed) || FILE_NAME.test(typed)) return null;
  const add = index.find((entry) => entry.type === ENTRY_TYPES.ADD && entry.symbol === 'host');
  return add ? { entry: { ...add, typed }, marks: new Set(), because: null } : null;
}

/**
 * The entries that answer `query`, the best first.
 *
 * @param {ReturnType<typeof buildSearchIndex>} index
 * @param {string} query
 * @param {{ limit?: number }} [options]
 * @returns {{ hits: Array<{ entry: object, marks: Set<string>, because: string|null }>, more: number }}
 */
export function searchWorkspace(index, query, { limit = MAX_HITS } = {}) {
  const words = typedWords(query);
  if (words.length === 0) return { hits: [], more: 0 };
  let found = hitsFor(index, words, false);
  // A slip of the finger only where nothing is written that way.
  if (!found.some((hit) => hit.all)) {
    const near = hitsFor(index, words, true);
    if (found.length === 0 || near.some((hit) => hit.all)) found = near;
  }
  if (found.length === 0) {
    const host = typedHost(index, query);
    if (host) return { hits: [host], more: 0 };
  }
  return {
    hits: found.slice(0, limit).map(({ entry, marks, because }) => ({ entry, marks, because })),
    more: Math.max(0, found.length - limit),
  };
}

/** A text cut where its marked words are: `[{ text, marked }]`. */
export function markWords(text, marks) {
  return String(text ?? '').split(/([\p{L}\p{N}\p{M}]+)/u).filter(Boolean)
    .map((part) => ({ text: part, marked: marks.has(foldWord(part)) }));
}

/** What stands next to an entry: whether it is on here, in the words of the page. */
export function entryState(entry) {
  const { row } = entry;
  if (entry.type === ENTRY_TYPES.CHOICE) return entry.action === ENTRY_ACTIONS.NONE ? { kind: 'on', text: t('workspaceSearch.state.chosen') } : null;
  if (!row) return null;
  if (entry.action === ENTRY_ACTIONS.SWITCH) return null;
  if (entry.action === ENTRY_ACTIONS.NONE && row.readsOnly) return { kind: 'on', text: readsShort(row.tools) };
  if (entry.action === ENTRY_ACTIONS.NONE && row.menu && isScopeOrSwitch(row)) {
    return { kind: 'on', text: t(row.scope === 'here' ? 'workspaceSearch.state.here' : 'workspaceSearch.state.everywhere') };
  }
  return row.state;
}
