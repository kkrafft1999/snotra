const test = require('node:test');
const assert = require('node:assert/strict');
const contracts = require('../src/shared/contracts');
const {
  normalizePresetWire,
  presetIdentityKey,
  normalizeUiPrefs,
  normalizeUiPrefsPatch,
  clampMaxToolRounds,
  clampSidebarWidth,
  formatConnectionDetail,
  formatPresetSublabelFromView,
  formatPresetSublabel,
  isModelOffered,
  createListModelsResult,
  createSettingsOk,
  createSettingsError,
} = contracts;
const openai = require('../src/main/providers/openai');
const ollama = require('../src/main/providers/ollama');

test('settings contract helpers are exported from the aggregate', () => {
  assert.equal(typeof normalizePresetWire, 'function');
  assert.equal(typeof presetIdentityKey, 'function');
  assert.equal(typeof formatConnectionDetail, 'function');
});

test('presetIdentityKey tells servers apart for the renderer view as well (CR-B14-05)', () => {
  // The provider in main carries the flag at the top, the renderer's view
  // under `form`; both must count the server as part of the identity.
  const compat = require('../src/main/providers/openai-compatible');
  const view = { id: 'openai-compatible', defaultBaseUrl: 'http://localhost:1234/v1', form: { connectionPerPreset: true } };
  const at = (baseUrl) => ({ providerId: 'openai-compatible', model: 'qwen2.5', connection: { baseUrl } });

  for (const source of [compat, view]) {
    assert.notEqual(
      presetIdentityKey(at('http://localhost:1234/v1'), source),
      presetIdentityKey(at('https://gw.example/v1'), source),
    );
    // A trailing slash or the default address left implicit is the same server.
    assert.equal(
      presetIdentityKey(at('https://gw.example/v1/'), source),
      presetIdentityKey(at('https://gw.example/v1'), source),
    );
  }
  assert.equal(
    presetIdentityKey({ providerId: 'openai-compatible', model: 'qwen2.5' }, view),
    presetIdentityKey(at('http://localhost:1234/v1'), view),
  );
});

test('normalizePresetWire drops an OpenAI entry\'s level and keeps its summary (#726)', () => {
  const preset = normalizePresetWire(
    { id: 'p1', providerId: 'openai', model: 'gpt-5', reasoningEffort: 'high', reasoningSummary: 'auto' },
    (id) => (id === 'openai' ? openai : null)
  );
  assert.deepEqual(preset, {
    id: 'p1',
    providerId: 'openai',
    model: 'gpt-5',
    menuVisible: true,
    reasoningSummary: 'auto',
  });
});

test('normalizePresetWire strips reasoningEffort for providers without preset fields', () => {
  const preset = normalizePresetWire(
    { id: 'p1', providerId: 'anthropic', model: 'claude', reasoningEffort: 'high' },
    (id) => (id === 'anthropic' ? { defaultModel: 'claude', presentation: {} } : null)
  );
  assert.deepEqual(preset, {
    id: 'p1',
    providerId: 'anthropic',
    model: 'claude',
    menuVisible: true,
  });
});

test('presetIdentityKey no longer tells OpenAI entries apart by level (#726)', () => {
  const providerView = { presetFields: openai.presentation.presetFields };
  const a = { providerId: 'openai', model: 'gpt-5', reasoningEffort: 'low' };
  const b = { providerId: 'openai', model: 'gpt-5', reasoningEffort: 'high', reasoningSummary: 'auto' };
  assert.equal(presetIdentityKey(a, providerView), presetIdentityKey(b, providerView));
  assert.equal(presetIdentityKey(a, providerView), presetIdentityKey({ ...a }, openai));
  assert.notEqual(presetIdentityKey(a, openai), presetIdentityKey({ ...a, model: 'gpt-5-mini' }, openai));
});

test('formatConnectionDetail renders host and TLS state', () => {
  const { createTranslator } = require('../src/shared/i18n');
  const connection = { baseUrl: 'https://ollama.internal:11434', insecureTls: true };
  assert.equal(
    formatConnectionDetail(ollama, connection, createTranslator('en').message),
    'Server: ollama.internal:11434 · TLS insecure'
  );
  // The words come from the catalogue (#310).
  assert.equal(
    formatConnectionDetail(ollama, { baseUrl: '', insecureTls: false }, createTranslator('de').message),
    'Server: Server · TLS geprüft'
  );
});

test('formatPresetSublabelFromView uses view DTO presetFields and connectionDetail', () => {
  const openaiView = {
    apiBase: 'https://api.openai.com/v1',
    presetFields: [{
      key: 'reasoningEffort',
      detailPrefix: 'reasoning_effort: ',
      detailStyle: 'mono',
    }],
  };
  const sub = formatPresetSublabelFromView(
    { providerId: 'openai', model: 'gpt-4o', reasoningEffort: 'medium' },
    openaiView
  );
  assert.equal(sub.text, 'reasoning_effort: medium');
  assert.equal(sub.style, 'mono');

  const ollamaView = {
    connectionDetail: true,
    baseUrl: 'http://127.0.0.1:11434',
    insecureTls: false,
    apiBase: 'http://localhost:11434',
    presetFields: [],
  };
  const conn = formatPresetSublabelFromView(
    { providerId: 'ollama', model: 'llama3.2' },
    ollamaView,
    { baseUrl: 'https://draft.local', insecureTls: true },
    require('../src/shared/i18n').createTranslator('en').message
  );
  assert.match(conn.text, /draft\.local/);
  assert.match(conn.text, /TLS insecure/);
});

test('isModelOffered follows the provider\'s pattern, for the definition and the view (#724)', () => {
  const view = { defaultModel: openai.defaultModel, form: { offeredModels: openai.presentation.offeredModels } };
  for (const subject of [openai, view]) {
    assert.equal(isModelOffered(subject, 'gpt-5-mini'), true);
    assert.equal(isModelOffered(subject, 'GPT-6-Luna'), true);
    assert.equal(isModelOffered(subject, 'gpt-4o-mini'), false);
    assert.equal(isModelOffered(subject, 'o3'), false);
    // No model of its own: the provider's default stands in.
    assert.equal(isModelOffered(subject, ''), true);
  }
  // No pattern, no limit — every other provider.
  assert.equal(isModelOffered(ollama, 'llama3.2'), true);
  assert.equal(isModelOffered({ form: { offeredModels: '' } }, 'anything'), true);
  // A broken pattern limits nothing either.
  assert.equal(isModelOffered({ form: { offeredModels: '(' } }, 'anything'), true);
});

test('an older model keeps its fields but shows none of them (#724)', () => {
  const { createTranslator } = require('../src/shared/i18n');
  const de = createTranslator('de').message;
  const view = {
    defaultModel: openai.defaultModel,
    apiBase: 'https://api.openai.com/v1',
    presetFields: [{ key: 'reasoningSummary', detailPrefix: 'reasoning_summary: ', detailStyle: 'mono' }],
    form: { offeredModels: openai.presentation.offeredModels },
  };
  const old = { providerId: 'openai', model: 'gpt-4o-mini', reasoningSummary: 'auto' };
  assert.deepEqual(formatPresetSublabelFromView(old, view, undefined, de), {
    text: 'Älteres Modell, wird nicht mehr angeboten',
    style: 'default',
  });
  assert.deepEqual(formatPresetSublabel(old, openai, undefined, de), {
    text: 'Älteres Modell, wird nicht mehr angeboten',
    style: 'default',
  });

  const current = { ...old, model: 'gpt-5-mini' };
  assert.equal(formatPresetSublabelFromView(current, view, undefined, de).text, 'reasoning_summary: auto');
});

test('normalizeUiPrefs and patch apply clamps', () => {
  assert.equal(normalizeUiPrefs({ appLocale: 'en' }).appLocale, 'en');
  // Der Schreibschalter ist seit Issue #66 kein UI-Pref mehr: Altwerte werden
  // verworfen, der Berechtigungsmodus lebt in der Policy-Datei.
  assert.equal('allowWorkspaceWrite' in normalizeUiPrefs({ allowWorkspaceWrite: true }), false);
  assert.equal('allowWorkspaceWrite' in normalizeUiPrefsPatch({ allowWorkspaceWrite: true }), false);
  const patch = normalizeUiPrefsPatch({ maxToolRounds: 9999, sidebarWidth: 50 });
  assert.equal(patch.maxToolRounds, 500);
  // 180 like `#sidebar { min-width }` — the CSS minimum is the contract's (#637).
  assert.equal(patch.sidebarWidth, 180);
  assert.equal(clampMaxToolRounds(0), 1);
  assert.equal(clampSidebarWidth(999), 600);
});

test('ohne gespeicherten Wunsch bleibt die mittlere Anzeige ungesetzt', () => {
  // Issues #255/#258: Eine frische Installation hat keine ui-preferences.json.
  // Der Schluessel bleibt dann weg — "nie eingestellt" ist etwas anderes als
  // ein weggeschaltetes `false`, und der Start entscheidet daran, ob er den
  // Startschirm zeigt. Nur echte Booleans kommen durch.
  assert.equal('contentPaneVisible' in normalizeUiPrefs({}), false);
  assert.equal('contentPaneVisible' in normalizeUiPrefs({ contentPaneVisible: 'ja' }), false);
  assert.equal(normalizeUiPrefs({ contentPaneVisible: false }).contentPaneVisible, false);
  assert.equal(normalizeUiPrefs({ contentPaneVisible: true }).contentPaneVisible, true);
  // Die drei Nachbarspalten behalten ihre eigene Voreinstellung: Baum und Chat
  // sind da, der Verlauf nicht.
  assert.equal(normalizeUiPrefs({}).sidebarVisible, true);
  assert.equal(normalizeUiPrefs({}).chatPanelVisible, true);
  assert.equal(normalizeUiPrefs({}).chatHistoryVisible, false);
  // Der Patch bleibt unberuehrt: Wer nichts schaltet, schreibt nichts.
  assert.equal('contentPaneVisible' in normalizeUiPrefsPatch({}), false);
  assert.equal(normalizeUiPrefsPatch({ contentPaneVisible: true }).contentPaneVisible, true);
});

test('normalizeUiPrefs and patch sanitize disabledTools', () => {
  // `read_chats` starts off once it is marked as applied (#1582); see the next test.
  const applied = { toolDefaultsApplied: ['read_chats'] };
  assert.deepEqual(normalizeUiPrefs(applied).disabledTools, []);
  assert.deepEqual(normalizeUiPrefs({ ...applied, disabledTools: 'web_search' }).disabledTools, []);
  assert.deepEqual(
    normalizeUiPrefs({ ...applied, disabledTools: [' web_search ', 'web_search', 42, '', 'edit_file'] }).disabledTools,
    ['web_search', 'edit_file']
  );

  assert.equal('disabledTools' in normalizeUiPrefsPatch({}), false);
  assert.equal('disabledTools' in normalizeUiPrefsPatch({ disabledTools: 'x' }), false);
  assert.deepEqual(normalizeUiPrefsPatch({ disabledTools: [] }).disabledTools, []);
  assert.deepEqual(
    normalizeUiPrefsPatch({ disabledTools: ['read_file_text', null, 'read_file_text'] }).disabledTools,
    ['read_file_text']
  );
});

test('createListModelsResult and settings result DTOs', () => {
  assert.deepEqual(createSettingsOk(), { ok: true });
  assert.deepEqual(createSettingsError('x'), { ok: false, error: 'x' });
  assert.deepEqual(createListModelsResult({ models: [{ id: 'm1' }] }), {
    models: [{ id: 'm1' }],
  });
  assert.deepEqual(createListModelsResult({ error: 'fail' }), { error: 'fail' });
});

// #308: a descriptor goes through as it is. `String()` would have turned it into
// "[object Object]" on its way to the settings dialog.
test('settings results pass a message descriptor through', () => {
  const { createMessage } = require('../src/shared/contracts/message');
  const message = createMessage('settings.error.mcp.unknownServer', { id: 'ghost' });
  assert.deepEqual(createSettingsError(message), { ok: false, error: message });
  assert.deepEqual(createSettingsError(message, 'cancelled'), { ok: false, error: message, code: 'cancelled' });
  assert.deepEqual(createListModelsResult({ error: message }), { error: message });
});

// Seitenleiste (Issue #167): sichtbar, solange nichts anderes dasteht — nur ein
// ausdrueckliches false blendet sie aus. Der Patch uebernimmt ausschliesslich
// echte Booleans, damit ein halber Aufruf den gemerkten Zustand nicht kippt.
test('normalizeUiPrefs merkt die ausgeblendete Seitenleiste', () => {
  const { normalizeUiPrefs, normalizeUiPrefsPatch } = require('../src/shared/contracts/settings');

  assert.equal(normalizeUiPrefs({}).sidebarVisible, true);
  assert.equal(normalizeUiPrefs({ sidebarVisible: false }).sidebarVisible, false);
  assert.equal(normalizeUiPrefs({ sidebarVisible: 'nein' }).sidebarVisible, true);

  assert.equal('sidebarVisible' in normalizeUiPrefsPatch({}), false);
  assert.equal('sidebarVisible' in normalizeUiPrefsPatch({ sidebarVisible: 'nein' }), false);
  assert.equal(normalizeUiPrefsPatch({ sidebarVisible: false }).sidebarVisible, false);
  assert.equal(normalizeUiPrefsPatch({ sidebarVisible: true }).sidebarVisible, true);
});

test('the workspace bar is shown unless switched off (#1689)', () => {
  const { normalizeUiPrefs, normalizeUiPrefsPatch } = require('../src/shared/contracts/settings');
  assert.equal(normalizeUiPrefs({}).workspaceBarVisible, true);
  assert.equal(normalizeUiPrefs({ workspaceBarVisible: 'no' }).workspaceBarVisible, true);
  assert.equal(normalizeUiPrefs({ workspaceBarVisible: false }).workspaceBarVisible, false);
  assert.equal('workspaceBarVisible' in normalizeUiPrefsPatch({ workspaceBarVisible: 0 }), false);
  assert.equal(normalizeUiPrefsPatch({ workspaceBarVisible: false }).workspaceBarVisible, false);
});

test('the kit above the file tree keeps its height in range and whether it had all of it (#1690)', () => {
  const { normalizeUiPrefs, normalizeUiPrefsPatch } = require('../src/shared/contracts/settings');
  assert.equal('kitPanelHeight' in normalizeUiPrefs({}), false);
  assert.equal(normalizeUiPrefs({}).kitPanelFull, false);
  assert.equal(normalizeUiPrefs({ kitPanelHeight: 312.4, kitPanelFull: true }).kitPanelHeight, 312);
  assert.equal(normalizeUiPrefs({ kitPanelFull: 'yes' }).kitPanelFull, false);
  assert.deepEqual(normalizeUiPrefsPatch({ kitPanelHeight: 3, kitPanelFull: true }), { kitPanelHeight: 140, kitPanelFull: true });
  assert.deepEqual(normalizeUiPrefsPatch({ kitPanelHeight: 'high', kitPanelFull: 1 }), {});
});

test('normalizeUiPrefs keeps hidden files off unless switched on (#436)', () => {
  const { normalizeUiPrefs, normalizeUiPrefsPatch } = require('../src/shared/contracts/settings');

  assert.equal(normalizeUiPrefs({}).showHiddenFiles, false);
  assert.equal(normalizeUiPrefs({ showHiddenFiles: true }).showHiddenFiles, true);
  assert.equal(normalizeUiPrefs({ showHiddenFiles: 'ja' }).showHiddenFiles, false);

  assert.equal('showHiddenFiles' in normalizeUiPrefsPatch({}), false);
  assert.equal('showHiddenFiles' in normalizeUiPrefsPatch({ showHiddenFiles: 1 }), false);
  assert.equal(normalizeUiPrefsPatch({ showHiddenFiles: true }).showHiddenFiles, true);
  assert.equal(normalizeUiPrefsPatch({ showHiddenFiles: false }).showHiddenFiles, false);
});

// Python-Ausfuehrung (Issue #86): standardmaessig aus, Pfad bereinigt.
test('normalizeUiPrefs schaltet die Python-Ausführung standardmäßig ab', () => {
  const { normalizeUiPrefs } = require('../src/shared/contracts/settings');

  assert.equal(normalizeUiPrefs({}).pythonExecutionEnabled, false);
  assert.equal(normalizeUiPrefs({ pythonExecutionEnabled: 'ja' }).pythonExecutionEnabled, false);
  assert.equal(normalizeUiPrefs({ pythonExecutionEnabled: true }).pythonExecutionEnabled, true);
  assert.equal('pythonInterpreterPath' in normalizeUiPrefs({}), false);
  assert.equal(
    normalizeUiPrefs({ pythonInterpreterPath: '  /opt/venv/bin/python3  ' }).pythonInterpreterPath,
    '/opt/venv/bin/python3',
  );
});

// Shell-Ausfuehrung (Issue #102): ebenfalls standardmaessig aus.
test('normalizeUiPrefs schaltet die Shell-Ausführung standardmäßig ab', () => {
  const { normalizeUiPrefs, normalizeUiPrefsPatch } = require('../src/shared/contracts/settings');

  assert.equal(normalizeUiPrefs({}).shellExecutionEnabled, false);
  assert.equal(normalizeUiPrefs({ shellExecutionEnabled: 'ja' }).shellExecutionEnabled, false);
  assert.equal(normalizeUiPrefs({ shellExecutionEnabled: true }).shellExecutionEnabled, true);
  assert.equal('shellExecutionEnabled' in normalizeUiPrefsPatch({ shellExecutionEnabled: 'ja' }), false);
  assert.equal(normalizeUiPrefsPatch({ shellExecutionEnabled: true }).shellExecutionEnabled, true);
  assert.equal(normalizeUiPrefsPatch({ shellExecutionEnabled: false }).shellExecutionEnabled, false);
});

// Issue #138: Anders als die Ausfuehrungs-Schalter ist dieser voreingestellt
// an — er gibt nichts frei, er teilt nur mit. Nur ein ausdrueckliches `false`
// schaltet ihn ab, damit alte Einstellungsdateien ihn nicht stumm verlieren.
test('normalizeUiPrefs schickt Umgebungsinformationen standardmäßig mit', () => {
  const { normalizeUiPrefs, normalizeUiPrefsPatch } = require('../src/shared/contracts/settings');

  assert.equal(normalizeUiPrefs({}).environmentInfoEnabled, true);
  assert.equal(normalizeUiPrefs({ environmentInfoEnabled: 'nein' }).environmentInfoEnabled, true);
  assert.equal(normalizeUiPrefs({ environmentInfoEnabled: false }).environmentInfoEnabled, false);
  assert.equal('environmentInfoEnabled' in normalizeUiPrefsPatch({ environmentInfoEnabled: 0 }), false);
  assert.equal(normalizeUiPrefsPatch({ environmentInfoEnabled: false }).environmentInfoEnabled, false);
  assert.equal(normalizeUiPrefsPatch({ environmentInfoEnabled: true }).environmentInfoEnabled, true);

  // Projektanweisungen aus AGENTS.md (#212) — dieselbe Mechanik.
  assert.equal(normalizeUiPrefs({}).projectInstructionsEnabled, true);
  assert.equal(normalizeUiPrefs({ projectInstructionsEnabled: 'nein' }).projectInstructionsEnabled, true);
  assert.equal(normalizeUiPrefs({ projectInstructionsEnabled: false }).projectInstructionsEnabled, false);
  assert.equal('projectInstructionsEnabled' in normalizeUiPrefsPatch({ projectInstructionsEnabled: 0 }), false);
  assert.equal(normalizeUiPrefsPatch({ projectInstructionsEnabled: false }).projectInstructionsEnabled, false);
  assert.equal(normalizeUiPrefsPatch({ projectInstructionsEnabled: true }).projectInstructionsEnabled, true);

  // A notification about a card waiting out of sight (#792, step 5) — on
  // unless switched off.
  assert.equal(normalizeUiPrefs({}).approvalNotificationsEnabled, true);
  assert.equal(normalizeUiPrefs({ approvalNotificationsEnabled: 'no' }).approvalNotificationsEnabled, true);
  assert.equal(normalizeUiPrefs({ approvalNotificationsEnabled: false }).approvalNotificationsEnabled, false);
  assert.equal('approvalNotificationsEnabled' in normalizeUiPrefsPatch({ approvalNotificationsEnabled: 0 }), false);
  assert.equal(normalizeUiPrefsPatch({ approvalNotificationsEnabled: false }).approvalNotificationsEnabled, false);
});

test('the start-up update check is on unless switched off (#987)', () => {
  const { normalizeUiPrefs, normalizeUiPrefsPatch } = require('../src/shared/contracts/settings');
  assert.equal(normalizeUiPrefs({}).autoUpdateCheckEnabled, true);
  assert.equal(normalizeUiPrefs({ autoUpdateCheckEnabled: 'no' }).autoUpdateCheckEnabled, true);
  assert.equal(normalizeUiPrefs({ autoUpdateCheckEnabled: false }).autoUpdateCheckEnabled, false);
  assert.equal('autoUpdateCheckEnabled' in normalizeUiPrefsPatch({ autoUpdateCheckEnabled: 0 }), false);
  assert.equal(normalizeUiPrefsPatch({ autoUpdateCheckEnabled: false }).autoUpdateCheckEnabled, false);
});

test('normalizeUiPrefsPatch räumt den Interpreter-Pfad auf', () => {
  const { normalizeUiPrefsPatch } = require('../src/shared/contracts/settings');

  // Zeilenumbrueche und Steuerzeichen haetten in einem Programmpfad nichts zu
  // suchen und waeren beim Start ein Einfallstor.
  assert.equal(
    normalizeUiPrefsPatch({ pythonInterpreterPath: '/opt/venv/bin/python3\n; rm -rf /' }).pythonInterpreterPath,
    '/opt/venv/bin/python3; rm -rf /',
  );
  assert.equal(normalizeUiPrefsPatch({ pythonInterpreterPath: '' }).pythonInterpreterPath, '');
  assert.equal('pythonInterpreterPath' in normalizeUiPrefsPatch({ pythonInterpreterPath: 42 }), false);
  assert.equal('pythonExecutionEnabled' in normalizeUiPrefsPatch({ pythonExecutionEnabled: 'ja' }), false);
  assert.equal(normalizeUiPrefsPatch({ pythonExecutionEnabled: true }).pythonExecutionEnabled, true);
});

// --- Provider „OpenAI-kompatibel" (Issue #193) ----------------------------

const COMPAT_META = {
  name: 'OpenAI-kompatibel',
  optionalApiKey: true,
  defaultApiStyle: 'chat',
  fields: {
    apiKey: true,
    baseUrl: true,
    insecureTls: true,
    displayName: true,
    apiStyle: true,
    extraHeaders: true,
    supportsImages: true,
    sendTools: true,
  },
};

test('normalizeProviderPatch übernimmt die neuen Verbindungsfelder', () => {
  const { normalizeProviderPatch } = require('../src/shared/contracts/settings');

  assert.deepEqual(
    normalizeProviderPatch(
      {
        baseUrl: ' http://localhost:1234/v1 ',
        displayName: '  LM Studio  ',
        apiStyle: 'full',
        extraHeaders: 'X-Tenant: acme',
        supportsImages: true,
        sendTools: false,
        insecureTls: true,
      },
      COMPAT_META,
    ),
    {
      baseUrl: 'http://localhost:1234/v1',
      insecureTls: true,
      displayName: 'LM Studio',
      apiStyle: 'full',
      extraHeaders: 'X-Tenant: acme',
      supportsImages: true,
      sendTools: false,
    },
  );
});

test('normalizeProviderPatch lässt den leeren Anzeigenamen durch, unbekannte Stile nicht', () => {
  const { normalizeProviderPatch, MAX_DISPLAY_NAME_CHARS } = require('../src/shared/contracts/settings');

  // Leer heißt „löschen" — anders als bei baseUrl ist das eine echte Angabe.
  assert.equal(normalizeProviderPatch({ displayName: '   ' }, COMPAT_META).displayName, '');
  assert.equal(
    normalizeProviderPatch({ displayName: 'x'.repeat(200) }, COMPAT_META).displayName.length,
    MAX_DISPLAY_NAME_CHARS,
  );
  assert.equal('apiStyle' in normalizeProviderPatch({ apiStyle: 'azure' }, COMPAT_META), false);
  assert.equal(normalizeProviderPatch({ removeExtraHeaders: true }, COMPAT_META).removeExtraHeaders, true);
});

test('normalizeProviderPatch ignoriert Felder, die der Anbieter nicht führt', () => {
  const { normalizeProviderPatch } = require('../src/shared/contracts/settings');
  const ollamaLike = { name: 'Ollama', fields: { baseUrl: true } };

  assert.deepEqual(
    normalizeProviderPatch(
      { baseUrl: 'http://127.0.0.1:11434', displayName: 'Nein', apiStyle: 'full', sendTools: false },
      ollamaLike,
    ),
    { baseUrl: 'http://127.0.0.1:11434' },
  );
});

test('a preset field only gets the control its options allow (#414)', () => {
  const { buildPresetFieldViews } = contracts;
  const option = (value) => ({ value, label: value });
  const provider = {
    presentation: {
      presetFields: [
        { key: 'level', type: 'select', control: 'segmented', options: ['a', 'b', 'c'].map(option) },
        { key: 'onOff', type: 'select', control: 'switch', toggleLabel: 'Show it', options: ['off', 'on'].map(option) },
        { key: 'seven', type: 'select', control: 'segmented', options: ['1', '2', '3', '4', '5', '6', '7'].map(option) },
        { key: 'wide', type: 'select', control: 'segmented', options: ['1', '2', '3', '4', '5', '6', '7', '8'].map(option) },
        { key: 'three', type: 'select', control: 'switch', options: ['x', 'y', 'z'].map(option) },
        { key: 'plain', type: 'select', options: ['p', 'q'].map(option) },
      ],
    },
  };
  const views = buildPresetFieldViews(provider);
  const control = (key) => views.find((v) => v.key === key).control;

  assert.equal(control('level'), 'segmented');
  // OpenAI's seven reasoning levels still fit in one row (#718).
  assert.equal(control('seven'), 'segmented');
  assert.equal(control('onOff'), 'switch');
  assert.equal(views.find((v) => v.key === 'onOff').toggleLabel, 'Show it');
  // Too many segments, or a switch with three positions: the dropdown holds any number.
  assert.equal(control('wide'), 'dropdown');
  assert.equal(control('three'), 'dropdown');
  assert.equal(control('plain'), 'dropdown');
  assert.equal('toggleLabel' in views.find((v) => v.key === 'plain'), false);
});

test('the Markdown zoom is stored within 50 % and 300 %, and absent until chosen (#829)', () => {
  assert.equal('markdownZoom' in normalizeUiPrefs({}), false);
  assert.equal(normalizeUiPrefs({ markdownZoom: 1.25 }).markdownZoom, 1.25);
  assert.equal(normalizeUiPrefs({ markdownZoom: 10 }).markdownZoom, 3);
  assert.equal('markdownZoom' in normalizeUiPrefs({ markdownZoom: '2' }), false);
  assert.deepEqual(normalizeUiPrefsPatch({ markdownZoom: 0.1 }), { markdownZoom: 0.5 });
  assert.deepEqual(normalizeUiPrefsPatch({ markdownZoom: Number.NaN }), {});
});

test('the name for comments is one clean line, or empty (#1388)', () => {
  assert.equal(normalizeUiPrefs({}).commentAuthor, '');
  assert.equal(normalizeUiPrefs({ commentAuthor: 42 }).commentAuthor, '');
  assert.equal(normalizeUiPrefs({ commentAuthor: '  Ada\n Lovelace  ' }).commentAuthor, 'Ada Lovelace');
  // A colon would read as the end of the name, `<<}` as the end of the comment.
  assert.equal(normalizeUiPrefs({ commentAuthor: 'Dr: Ada <<}' }).commentAuthor, 'Dr Ada');
  assert.equal(normalizeUiPrefs({ commentAuthor: 'x'.repeat(200) }).commentAuthor.length, 80);
  assert.deepEqual(normalizeUiPrefsPatch({ commentAuthor: ' Grace ' }), { commentAuthor: 'Grace' });
  assert.deepEqual(normalizeUiPrefsPatch({ commentAuthor: '' }), { commentAuthor: '' });
  assert.deepEqual(normalizeUiPrefsPatch({ commentAuthor: null }), {});
});

test('the model for delegated tasks is kept as an entry id and a switch, both optional (#1477)', () => {
  const fresh = normalizeUiPrefs({});
  assert.equal(fresh.delegatePresetId, undefined);
  assert.equal(fresh.delegateModelChoice, false);

  const set = normalizeUiPrefs({ delegatePresetId: '  mini  ', delegateModelChoice: true });
  assert.equal(set.delegatePresetId, 'mini');
  assert.equal(set.delegateModelChoice, true);
  assert.equal(normalizeUiPrefs({ delegatePresetId: 'x'.repeat(201) }).delegatePresetId, undefined);
  assert.equal(normalizeUiPrefs({ delegateModelChoice: 'yes' }).delegateModelChoice, false);

  // '' goes through a patch: back to the chat's model.
  assert.deepEqual(normalizeUiPrefsPatch({ delegatePresetId: '', delegateModelChoice: false }),
    { delegatePresetId: '', delegateModelChoice: false });
  assert.deepEqual(normalizeUiPrefsPatch({ delegatePresetId: 3, delegateModelChoice: 'on' }), {});
});
