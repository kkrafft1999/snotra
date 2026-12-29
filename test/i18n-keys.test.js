const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const {
  DEFAULT_LOCALE,
  LOCALES,
  MESSAGES,
  createTranslator,
  localeFromSystem,
  normalizeLocale,
  translate,
  translateMessage,
  translatePlural,
} = require('../src/shared/i18n');
const contracts = require('../src/shared/contracts');
const { createMessage } = require('../src/shared/contracts/message');

const SRC = path.join(__dirname, '..', 'src');

/**
 * Both catalogues in step (epic #277). Without this a gap only shows once
 * somebody switches the language and finds English sentences left standing in
 * a German interface — exactly the failure mode of issue #118.
 */

test('every language carries exactly the same keys', () => {
  const reference = Object.keys(MESSAGES[DEFAULT_LOCALE]).sort();
  for (const locale of LOCALES) {
    const keys = Object.keys(MESSAGES[locale]).sort();
    const missing = reference.filter((key) => !keys.includes(key));
    const orphans = keys.filter((key) => !reference.includes(key));
    assert.deepEqual(missing, [], `${locale}: missing keys`);
    assert.deepEqual(orphans, [], `${locale}: orphaned keys`);
  }
});

/**
 * What reads the same in both languages because it has to — "Version" is
 * spelled alike in English and German. Keep the list short: every entry is a
 * place where this test stops paying attention.
 */
const IDENTICAL_ON_PURPOSE = new Set([
  // Two slots and a colon: what the button says, and whose tools (#1685).
  'mcpReach.tools.label',
  'settings.version.known',
  'settings.version.unknown',
  // Nothing but two placeholders and the server's own text between them —
  // there is no wording here to translate (#291).
  'tools.mcp.short',
  // "Status" is the German word too, and the value is that word plus a
  // placeholder (#290).
  'approval.audit.status',
  // A file name plus "(global)" — the same in both languages (#290).
  'context.part.agents.user',
  // A message and the network's own cause in brackets — nothing to word (#308).
  'provider.error.withCause',
  // "MCP" and the server's name — the group heading reads alike (#773).
  'chat.config.group.mcp',
  // The name of a line ending is the same in both languages (#348).
  'changes.eol.crlf',
  // "Server" and "TLS" are the German words too; the rest is placeholders (#310).
  'settings.models.connection',
  // A remembered command in the rule list: placeholders only (#121).
  'permissions.rule.text.command',
  // "Version" is the German word too; the rest is the number (#790).
  'manual.version',
  // A label and its shortcut in brackets: placeholders only (#859).
  'chat.mic.withShortcut',
  // A link's name, an arrow and its target: placeholders only (#945).
  'tree.link.title.inside',
  // The counter against its budget: two figures and a slash (#1555). The two
  // steps that add words to it are worded in each language.
  'chat.tokens.budget',
  // A cell of the overview of all workspaces (#1583): the item, the
  // workspace and what happened — placeholders and a preposition both
  // languages share.
  'workspacesOverview.failed',
  'workspacesOverview.switched',
  // A program of a setup list in the system dialog (#1584): its name, its
  // path and its hosts — placeholders, brackets and a colon only.
  'permissionDialog.setupList.program',
  // What needs a look in a kind of the workspace page (#1681): a name, a
  // colon and its state.
  'workspaceKind.attention',
  // A setting in the list of workspaces (#1680): "Mode: Auto".
  'workspaceList.kit.setting',
  // The field that finds everything (#1682): a button's name and what it is
  // about, and a hit as it is read out. Placeholders, a colon and a full stop.
  'workspaceSearch.action.label',
  'workspaceSearch.announce.entry',
]);

test('no value is empty, and none was left identical in both languages by accident', () => {
  const suspicious = [];
  for (const [key, value] of Object.entries(MESSAGES.en)) {
    assert.equal(typeof value, 'string', `${key} is not a string`);
    assert.notEqual(value.trim(), '', `${key} is empty`);
    // Proper nouns, abbreviations and bare punctuation may match; anything
    // longer points at a forgotten translation.
    if (MESSAGES.de[key] === value && value.length > 12 && !IDENTICAL_ON_PURPOSE.has(key)) {
      suspicious.push(key);
    }
  }
  assert.deepEqual(suspicious, [], 'identical in both languages — translated?');
});

test('placeholders match across the languages', () => {
  const names = (text) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  for (const key of Object.keys(MESSAGES[DEFAULT_LOCALE])) {
    assert.deepEqual(
      names(MESSAGES.de[key]),
      names(MESSAGES.en[key]),
      `${key}: placeholders differ`
    );
  }
});

test('every key used in the code exists', () => {
  const files = [];
  const collect = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        // `generated/` is the built bundle, `vendor/` is third-party code.
        if (entry.name === 'generated' || entry.name === 'vendor') continue;
        collect(full);
      } else if (entry.name.endsWith('.js') || entry.name.endsWith('.html')) {
        files.push(full);
      }
    }
  };
  collect(SRC);

  // `t('…')`, `tPlural('…')`, `t.plural('…')`, `data-i18n="…"` — literals
  // only, in either quote. A key assembled from parts escapes this check,
  // which is why the code has none: branching happens over whole keys.
  // `createMessage('…')` belongs in the list since #293: the contracts name
  // their keys the same way, only far from the place that shows them.
  // `t.plural` is how the main process counts (`fs-handlers.js`,
  // `file-info.js`); until CR-B15-07 it slipped through.
  const literal = /(?:\b(t|tPlural|translate|translateMessage|translatePlural|createMessage)|\.(plural))\(\s*['"]([\w.]+)['"]/g;
  const attribute = /data-i18n(?:-html)?="([\w.]+)"/g;
  const attrPair = /data-i18n-attr="([^"]+)"/g;

  const missing = new Set();
  const knows = (key) => Object.prototype.hasOwnProperty.call(MESSAGES[DEFAULT_LOCALE], key);
  // A plural call names the stem; the catalogue holds `.one` / `.other`.
  const knowsPlural = (key) => knows(`${key}.one`) && knows(`${key}.other`);

  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8');
    for (const m of text.matchAll(literal)) {
      const [, fn, method, key] = m;
      // `translate(locale, key)` has the key in second place — a match without
      // a dot is the locale there, not a key.
      if (!key.includes('.')) continue;
      const ok = method || fn.endsWith('Plural') ? knowsPlural(key) : knows(key);
      if (!ok) missing.add(`${path.relative(SRC, file)}: ${key}`);
    }
    for (const m of text.matchAll(attribute)) {
      if (!knows(m[1])) missing.add(`${path.relative(SRC, file)}: ${m[1]}`);
    }
    for (const m of text.matchAll(attrPair)) {
      for (const pair of m[1].split(';')) {
        const key = pair.split(':')[1]?.trim();
        if (key && !knows(key)) missing.add(`${path.relative(SRC, file)}: ${key}`);
      }
    }
  }
  assert.deepEqual([...missing], [], 'key used in the code but missing from the catalogue');
});

/**
 * The contracts reach for the catalogue through tables as well, and a table is
 * invisible to the text scan above (issue #293). Every value in them is a key
 * and has to exist — otherwise the interface quietly prints
 * `toolPermission.denied.…` where a sentence belongs.
 */
test('the key tables of the contract layer point at existing entries', () => {
  const tables = {
    PERMISSION_DENIED_MESSAGE_KEYS: contracts.PERMISSION_DENIED_MESSAGE_KEYS,
    WORKSPACE_IMAGE_ERROR_MESSAGE_KEYS:
      require('../src/shared/contracts/workspace-image').WORKSPACE_IMAGE_ERROR_MESSAGE_KEYS,
    MEMORY_SCOPE_LABEL_KEYS: contracts.MEMORY_SCOPE_LABEL_KEYS,
    SKILL_SOURCE_LABEL_KEYS: contracts.SKILL_SOURCE_LABEL_KEYS,
  };
  const missing = [];
  for (const [name, table] of Object.entries(tables)) {
    assert.ok(table && Object.keys(table).length > 0, `${name} is empty`);
    for (const [entry, key] of Object.entries(table)) {
      if (!Object.prototype.hasOwnProperty.call(MESSAGES[DEFAULT_LOCALE], key)) {
        missing.push(`${name}.${entry}: ${key}`);
      }
    }
  }
  assert.deepEqual(missing, [], 'key table points at an entry that does not exist');
});

/**
 * The tool lines of the chat log name their base key in each tool's descriptor
 * (#290, #1008) — up to four sentences hang below each one, and none of them
 * is visible to the text scan above. Missing one means a raw `tools.line.…` in
 * the middle of the log.
 */
test('every tool line carries all its sentences', () => {
  const { lineKeysOf } = require('../src/shared/presentation/tool-display');
  const { createWorkspaceToolRegistry } = require('../src/application/tools/workspace-tool-registry');
  const definitions = createWorkspaceToolRegistry({ fsService: {} }).listDefinitions();
  const missing = [];
  for (const definition of definitions) {
    for (const key of lineKeysOf(definition.display)) {
      if (!Object.prototype.hasOwnProperty.call(MESSAGES[DEFAULT_LOCALE], key)) {
        missing.push(`${definition.name}: ${key}`);
      }
    }
  }
  assert.ok(definitions.length > 20, 'the built-in tools are all there');
  assert.deepEqual(missing, [], 'tool line without a sentence in the catalogue');
});

/**
 * A message descriptor is only worth anything if the display side can put it
 * into words — in both languages, and with its placeholders filled.
 */
test('a message descriptor is translated, plain text passes through', () => {
  const message = createMessage('mcp.error.idTooLong', { max: 64 });
  assert.equal(translateMessage('en', message), 'The identifier may be at most 64 characters long.');
  assert.equal(translateMessage('de', message), 'Die Kennung darf höchstens 64 Zeichen lang sein.');
  assert.equal(createTranslator('de').message(message), translateMessage('de', message));
  // Quoted material — what a provider's API said — stays as it is.
  assert.equal(translateMessage('de', 'Incorrect API key provided'), 'Incorrect API key provided');
  assert.equal(translateMessage('de', null), '');
});

/**
 * A sentence that wraps another one gets the inner one in its own language
 * (#308) — otherwise "The other settings have been saved." would follow a
 * reason still in the language the main process happened to pick.
 */
test('a message inside a message is translated along with it', () => {
  const reason = createMessage('settings.error.accessIncomplete', { label: 'LM Studio' });
  const message = createMessage('settings.error.modelPart.othersSaved', { reason });
  assert.equal(
    translateMessage('en', message),
    'The access for “LM Studio” is incomplete (an API key or the server URL, for instance). The other settings have been saved.'
  );
  assert.equal(
    translateMessage('de', message),
    'Der Zugang für „LM Studio“ ist unvollständig (z. B. API-Schlüssel oder Server-URL). Die übrigen Einstellungen wurden gespeichert.'
  );
  // A quoted reason is put in as it stands.
  assert.equal(
    translateMessage('de', createMessage('provider.error.withCause', {
      message: createMessage('provider.error.connectionFailed', { url: 'http://localhost:1234' }),
      cause: 'ECONNREFUSED',
    })),
    'Verbindung zu http://localhost:1234 fehlgeschlagen. (ECONNREFUSED)'
  );
});

test('English is the default; anything unknown falls back to it', () => {
  assert.equal(DEFAULT_LOCALE, 'en');
  assert.equal(normalizeLocale('de'), 'de');
  assert.equal(normalizeLocale('DE'), 'de');
  assert.equal(normalizeLocale('de-DE'), 'en');
  assert.equal(normalizeLocale(undefined), 'en');
  assert.equal(normalizeLocale(42), 'en');
});

test('the system locale picks a language the app speaks, by its language subtag (#1013)', () => {
  assert.equal(localeFromSystem('de'), 'de');
  assert.equal(localeFromSystem('de-DE'), 'de');
  assert.equal(localeFromSystem('de_AT'), 'de');
  assert.equal(localeFromSystem('EN-gb'), 'en');
  assert.equal(localeFromSystem('fr-FR'), 'en');
  assert.equal(localeFromSystem(''), 'en');
  assert.equal(localeFromSystem(undefined), 'en');
});

test('placeholders are filled in, missing ones stay visible', () => {
  assert.equal(translate('de', 'settings.version.known', { version: '1.7.6' }), 'Version 1.7.6');
  // A visible placeholder beats the word "undefined" in the middle of a sentence.
  assert.equal(translate('de', 'settings.version.known', {}), 'Version {version}');
});

test('an unknown key yields the key, not German', () => {
  assert.equal(translate('en', 'gibt.es.nicht'), 'gibt.es.nicht');
  assert.equal(translate('de', ''), '');
});

test('singular and plural follow the counter', () => {
  assert.equal(translatePlural('en', 'fileView.global.memory.count', 1), '1 entry');
  assert.equal(translatePlural('en', 'fileView.global.memory.count', 3), '3 entries');
  assert.equal(translatePlural('de', 'fileView.global.memory.count', 1), '1 Eintrag');
  assert.equal(translatePlural('de', 'fileView.global.memory.count', 0), '0 Einträge');
});

test('the bound translator speaks its language', () => {
  const t = createTranslator('de');
  assert.equal(t.locale, 'de');
  assert.equal(t('settings.title'), 'Einstellungen');
  assert.equal(t.plural('fileView.global.memory.count', 2), '2 Einträge');
  assert.equal(createTranslator('en')('settings.title'), 'Settings');
});
