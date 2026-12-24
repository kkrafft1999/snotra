'use strict';

/**
 * Which MCP tool only reads (#1685) — Snotra's own rule on the tool's name,
 * and the only place it stands.
 *
 * *Read only* in a workspace keeps the tools this rule recognises and takes
 * every other one away. A tool reads when its name **starts with a reading
 * word** — the server's or a product's own name may stand before it — and **no
 * other word in it could mean a change**. Everything else counts as writing: a
 * word the rule does not know at the start, another language, a character
 * outside plain ASCII, words run together.
 *
 * What the rule is worth: the name is the server's own claim. A server that
 * calls its delete `get_report` passes. So the rule only ever takes tools
 * away — what is left asks before every call exactly as it did, with the same
 * risk classes (`mcpRiskClassesFor`). For the same reason neither the server's
 * `readOnlyHint` nor a description is looked at here: they are claims as well,
 * and easier ones to make up.
 *
 * Where the rule is wrong, the user says so for the single tool on the
 * workspace page (`mcpReadOnly` in `workspace-scopes.js`). A name does not get
 * into the lists below to please one server.
 *
 * Left out of the reading words on purpose: `query` (SQL writes too), `check`,
 * `show`, `browse`, `export`, `download`, `status`, `validate`.
 */

/** A name with these words first reads. */
const READING_WORDS = Object.freeze([
  'get', 'list', 'search', 'read', 'find', 'describe', 'view', 'count', 'lookup', 'retrieve',
]);

/** Reads only as the very first word: `fetch`, but not `git_fetch`. */
const READING_FIRST_WORD = 'fetch';

/**
 * Product names that may stand before the reading word, next to the words of
 * the server's own id: `jira_get_issue`. `git` is not one of them — `git_…`
 * names a command.
 */
const PRODUCT_WORDS = Object.freeze([
  'api', 'mcp', 'web', 'jira', 'confluence', 'atlassian', 'github', 'gitlab', 'bitbucket', 'slack', 'teams', 'notion',
  'linear', 'asana', 'trello', 'figma', 'sentry', 'drive', 'gmail', 'calendar', 'outlook', 'microsoft',
  'sharepoint', 'onedrive', 'hubspot', 'salesforce', 'stripe', 'brave', 'tavily', 'postgres', 'mysql', 'sqlite',
]);

/** One of these anywhere in the name, and the tool counts as writing. */
const CHANGING_WORDS = new Set([
  // Taking away
  'delete', 'del', 'remove', 'rm', 'erase', 'wipe', 'purge', 'prune', 'destroy', 'drop', 'truncate', 'clear', 'clean',
  'cleanup', 'flush', 'reset', 'discard', 'trash', 'unlink', 'uninstall', 'drain',
  // Bringing in
  'create', 'add', 'insert', 'append', 'prepend', 'make', 'generate', 'register', 'install', 'provision', 'allocate',
  'import', 'upload', 'ingest', 'enqueue', 'push', 'put', 'post', 'book', 'reserve', 'clone', 'duplicate', 'copy', 'fork',
  // Changing what is there
  'update', 'write', 'edit', 'modify', 'change', 'replace', 'set', 'unset', 'patch', 'upsert', 'mutate', 'mutation', 'alter',
  'rename', 'move', 'swap', 'merge', 'split', 'rebase', 'revert', 'rollback', 'restore', 'undo', 'redo', 'commit', 'apply',
  'save', 'store', 'persist', 'overwrite', 'rewrite', 'convert', 'transform', 'migrate', 'sync', 'synchronize', 'refresh',
  'reindex', 'rebuild', 'recreate', 'regenerate', 'reload', 'fix', 'repair', 'adjust', 'configure', 'increment', 'decrement',
  'bump', 'upgrade', 'downgrade', 'promote', 'demote', 'rotate', 'encrypt', 'decrypt', 'attach', 'detach', 'bind', 'mount',
  'unmount', 'connect', 'disconnect', 'enable', 'disable', 'activate', 'deactivate', 'toggle', 'switch', 'lock', 'unlock',
  'pin', 'unpin', 'mark', 'unmark', 'flag', 'archive', 'unarchive', 'close', 'reopen', 'resolve', 'complete', 'finish',
  'transition', 'assign', 'unassign', 'delegate', 'escalate', 'snooze', 'dismiss', 'acknowledge', 'ack', 'pop', 'consume',
  'checkout', 'pull', 'stage', 'unstage', 'stash',
  // Making something happen
  'run', 'rerun', 'execute', 'exec', 'eval', 'evaluate', 'invoke', 'call', 'do', 'perform', 'trigger', 'dispatch', 'emit',
  'fire', 'launch', 'spawn', 'start', 'restart', 'stop', 'pause', 'resume', 'kill', 'terminate', 'abort', 'cancel', 'reboot',
  'shutdown', 'deploy', 'undeploy', 'build', 'compile', 'shell', 'click', 'press', 'tap', 'init', 'initialize',
  // Reaching other people
  'send', 'resend', 'reply', 'respond', 'forward', 'share', 'unshare', 'publish', 'unpublish', 'broadcast', 'notify',
  'invite', 'kick', 'ban', 'unban', 'block', 'unblock', 'mute', 'unmute', 'follow', 'unfollow', 'subscribe', 'unsubscribe',
  'join', 'leave', 'react', 'vote', 'submit', 'approve', 'reject', 'accept', 'decline', 'deny', 'confirm', 'grant', 'revoke',
  'authorize', 'login', 'logout', 'sign', 'signin', 'signup', 'buy', 'purchase', 'sell', 'pay', 'charge', 'refund',
  'transfer', 'withdraw', 'deposit', 'trade',
  // A second thing the tool does, or somewhere it puts what it read
  'and', 'or', 'then', 'plus', 'to', 'into', 'onto', 'und', 'oder', 'et',
  // The same in other languages, for a reading word in front of them
  'loeschen', 'loschen', 'entfernen', 'erstellen', 'anlegen', 'aendern', 'andern', 'bearbeiten', 'schreiben', 'speichern',
  'senden', 'verschieben', 'ersetzen', 'umbenennen', 'hinzufuegen', 'hochladen', 'ausfuehren', 'buchen',
  'supprimer', 'effacer', 'creer', 'modifier', 'ajouter', 'ecrire', 'envoyer', 'enregistrer', 'deplacer', 'remplacer',
  'borrar', 'eliminar', 'crear', 'actualizar', 'modificar', 'escribir', 'enviar', 'guardar', 'agregar', 'mover',
  'cancellare', 'eliminare', 'creare', 'modificare', 'scrivere', 'inviare', 'salvare',
  'apagar', 'excluir', 'criar', 'gravar', 'escrever',
]);

/** Words that change something also at the end of a longer one: `batchdelete`, `overwrite`. */
const CHANGING_ENDINGS = Object.freeze([
  'delete', 'remove', 'create', 'update', 'insert', 'replace', 'write', 'rename', 'upload', 'execute', 'publish',
]);

/**
 * Things named by a word that otherwise changes something. They are taken out
 * only where they stand directly behind the reading word: `get_pull_request`
 * reads, `get_pull_request_merge` and `list_commit_push` do not.
 */
const NAMED_THINGS = Object.freeze([
  ['merge', 'request'], ['merge', 'requests'], ['pull', 'request'], ['pull', 'requests'], ['commit'],
]);

/** Everything a name may consist of; anything else could look like a letter it is not. */
const PLAIN_NAME = /^[A-Za-z0-9_.\-/]+$/;
const SEPARATORS = /[_.\-/]+/;
/** `getHTMLPage` → get, HTML, Page; digits stand by themselves. */
const CAMEL_WORDS = /[A-Z]+(?![a-z])|[A-Z]?[a-z]+|\d+/g;

/**
 * @param {string} name
 * @returns {{ words: string[], parts: string[] }}  the words by camel case, and the parts as they were separated
 */
function wordsOf(name) {
  const parts = name.split(SEPARATORS).filter(Boolean);
  return {
    words: parts.flatMap((part) => part.match(CAMEL_WORDS) || []).map((word) => word.toLowerCase()),
    parts: parts.map((part) => part.toLowerCase()),
  };
}

/** @param {string} word */
function changesSomething(word) {
  return CHANGING_WORDS.has(word) || CHANGING_ENDINGS.some((ending) => word.endsWith(ending));
}

/**
 * Whether the tool counts as reading. In doubt it does not.
 *
 * @param {unknown} toolName  the name the server gave it, without `mcp__<server>__`
 * @param {unknown} [serverId]
 * @returns {boolean}
 */
function isReadingMcpTool(toolName, serverId) {
  if (typeof toolName !== 'string' || !PLAIN_NAME.test(toolName)) return false;
  const { words, parts } = wordsOf(toolName);
  const own = new Set([...PRODUCT_WORDS, ...(typeof serverId === 'string' ? wordsOf(serverId).words : [])]);
  const at = words[0] === READING_FIRST_WORD ? 0 : words.findIndex((word) => READING_WORDS.includes(word));
  if (at < 0 || !words.slice(0, at).every((word) => own.has(word))) return false;
  const behind = words.slice(at + 1);
  const thing = NAMED_THINGS.find((named) => named.every((word, index) => behind[index] === word));
  const rest = [...words.slice(0, at), ...behind.slice(thing ? thing.length : 0)];
  // `parts` as well: `getDElete` falls into words that are none.
  const whole = parts.filter((part) => !thing || !thing.includes(part));
  return ![...rest, ...whole].some(changesSomething);
}

module.exports = { isReadingMcpTool, READING_WORDS };
