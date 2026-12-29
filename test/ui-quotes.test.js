const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const { MENU_PATHS, fillUiQuotes, menuPath } = require('../src/shared/i18n/ui-quotes');
const { MESSAGES } = require('../src/shared/i18n');
const { PLACES, kindNameKey, kitPlace, placeOfSkill, placeOfTool } = require('../src/shared/contracts/places');
const { WORKSPACE_KINDS } = require('../src/shared/contracts/workspace-kinds');
const {
  PERMISSION_DENIAL_REASONS,
  PERMISSION_DENIED_TOOL_RESULT_MESSAGES,
} = require('../src/shared/contracts/tool-permissions');

const ROOT = path.join(__dirname, '..');
const INDEX_HTML = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'index.html'), 'utf8');

/**
 * Model-facing text quotes a settings page so the user can find it (#294).
 * The sentence around it stays English (#276) — that line is guarded by
 * `test/model-prompt-language.test.js`; what is guarded here is the other
 * half: the quotation says what the interface says, in the language the
 * interface is currently speaking.
 */

test('a quoted path is built from entries the interface really renders', () => {
  // Every key that `index.html` hangs on a node, and those the kit in the
  // sidebar draws. A path assembled from anything else would be a second
  // list, free to drift away from the navigation it claims to name.
  const rendered = new Set([
    ...[...INDEX_HTML.matchAll(/data-i18n="([\w.]+)"/g)].map((m) => m[1]),
    'workspacePage.title', 'kitPanel.level.global', ...WORKSPACE_KINDS.map(({ id }) => kindNameKey(id)),
  ]);
  const strays = [];
  for (const [name, keys] of Object.entries(MENU_PATHS)) {
    for (const key of keys) {
      if (!rendered.has(key)) strays.push(`${name}: ${key}`);
    }
  }
  assert.deepEqual(strays, [], 'menu path built from a key the interface does not show');
});

test('every path reads in both languages, and the two differ', () => {
  for (const name of Object.keys(MENU_PATHS)) {
    const en = menuPath('en', name);
    const de = menuPath('de', name);
    for (const [locale, value] of [['en', en], ['de', de]]) {
      assert.ok(value.trim(), `${name} (${locale}) is empty`);
      assert.equal(value.includes('.'), false, `${name} (${locale}) still carries a raw key: ${value}`);
    }
  }
  assert.equal(menuPath('en', 'settings.models'), 'Settings › Models');
  assert.equal(menuPath('de', 'settings.keys'), 'Einstellungen › Schlüssel');
  assert.equal(menuPath('de', 'settings.models'), 'Einstellungen › Modelle');
  assert.equal(menuPath('en', 'kit.global.shell'), 'Kit › Global › Commands');
  assert.equal(menuPath('de', 'kit.global.shell'), 'Ausstattung › Global › Befehle');
  // Three levels deep, and the last step is a control rather than a page.
  assert.equal(menuPath('de', 'settings.general.skillSuggestions'), 'Einstellungen › Allgemein › Skill-Vorschläge im Chat');
});

test('a place has a name, and a list or a page to open (#1696)', () => {
  const places = [...Object.values(PLACES), ...WORKSPACE_KINDS.flatMap(({ id }) => [kitPlace(id), kitPlace(id, 'user')])];
  for (const place of places) {
    assert.ok(MENU_PATHS[place.menu], `${place.menu} has no path`);
    assert.equal(Boolean(place.list) !== Boolean(place.panel), true, `${place.menu} opens one thing`);
  }
  // A heading a page opens on is there, or the link would land on its tab.
  for (const { target } of Object.values(PLACES)) if (target) assert.ok(INDEX_HTML.includes(`id="${target}"`), target);
  // A kind with nothing global leads to the workspace's own list.
  assert.deepEqual(kitPlace('web', 'user'), kitPlace('web'));
  assert.equal(placeOfTool({ name: 'shell_execute' }).menu, 'kit.shell');
  assert.equal(placeOfTool({ name: 'find_files' }).menu, 'kit.files');
  assert.equal(placeOfTool({ name: 'mcp__jira__search', mcp: true }).menu, 'kit.mcp');
  assert.equal(placeOfSkill('workspace-agents').menu, 'kit.skill');
  assert.equal(placeOfSkill('user-snotra').menu, 'kit.global.skill');
});

test('the sentence stays English, only the quotation follows the language', () => {
  const raw = PERMISSION_DENIED_TOOL_RESULT_MESSAGES[PERMISSION_DENIAL_REASONS.TOOL_DISABLED];
  assert.match(raw, /\{menu:kit\}/, 'the table carries the placeholder, not a fixed language');
  assert.equal(
    fillUiQuotes('en', raw),
    'Tool is switched off. The user can switch it on in the workspace\'s kit ("Kit").'
  );
  assert.equal(
    fillUiQuotes('de', raw),
    'Tool is switched off. The user can switch it on in the workspace\'s kit ("Ausstattung").'
  );
});

test('a single label is quoted as it stands', () => {
  const raw = 'Mode {label:permissions.mode.smart} asks before a change.';
  assert.equal(fillUiQuotes('en', raw), 'Mode Smart asks before a change.');
  assert.equal(fillUiQuotes('de', raw), 'Mode Intelligent asks before a change.');
});

test('an unknown name stays visible instead of vanishing', () => {
  assert.equal(fillUiQuotes('en', 'See {menu:settings.tulls}.'), 'See {menu:settings.tulls}.');
  assert.equal(fillUiQuotes('en', 'Mode {label:no.such.key}.'), 'Mode {label:no.such.key}.');
  assert.equal(fillUiQuotes('en', 'nothing to fill'), 'nothing to fill');
  assert.equal(fillUiQuotes('en', null), null);
});

/**
 * The system skills go into the system prompt as they are. A quotation left in
 * one language there would be the same defect as before #294, only further from
 * the code.
 */
test('the system skills quote through the placeholder, not in one fixed language', () => {
  const dir = path.join(ROOT, 'system-skills');
  const offenders = [];
  for (const name of fs.readdirSync(dir)) {
    const file = path.join(dir, name, 'SKILL.md');
    if (!fs.existsSync(file)) continue;
    const text = fs.readFileSync(file, 'utf8');
    if (/Einstellungen\s*›/.test(text)) offenders.push(`${name}: German menu path`);
    if (/Settings\s*[›>]\s*\w/.test(text)) offenders.push(`${name}: English menu path`);
    if (/\bIntelligent\b|\bImmer fragen\b/.test(text)) offenders.push(`${name}: German mode name`);
    for (const m of text.matchAll(/\{menu:([\w.]+)\}/g)) {
      if (!MENU_PATHS[m[1]]) offenders.push(`${name}: unknown path ${m[1]}`);
    }
    for (const m of text.matchAll(/\{label:([\w.]+)\}/g)) {
      if (!Object.prototype.hasOwnProperty.call(MESSAGES.en, m[1])) {
        offenders.push(`${name}: unknown label ${m[1]}`);
      }
    }
  }
  assert.deepEqual(offenders, [], 'a settings page quoted in a fixed language');
});

test('both catalogues know every key a path is built from', () => {
  const missing = [];
  for (const keys of Object.values(MENU_PATHS)) {
    for (const key of keys) {
      for (const locale of ['en', 'de']) {
        if (!Object.prototype.hasOwnProperty.call(MESSAGES[locale], key)) missing.push(`${locale}: ${key}`);
      }
    }
  }
  assert.deepEqual(missing, [], 'menu path points at an entry that does not exist');
});
