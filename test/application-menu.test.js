const test = require('node:test');
const assert = require('node:assert/strict');
const { createApplicationMenuTemplate, MENU_ITEM_IDS, MANUAL_URLS } = require('../src/main/electron/application-menu');

const PUSH = {
  UI_OPEN_SETTINGS: 'ui:open-settings',
  UI_TOGGLE_SIDEBAR: 'ui:toggle-sidebar',
  UI_TOGGLE_WORKSPACE_BAR: 'ui:toggle-workspace-bar',
  UI_NEW_CHAT: 'ui:new-chat',
  UI_TOGGLE_MARKDOWN_SOURCE: 'ui:toggle-markdown-source',
  UI_TOGGLE_HIDDEN_FILES: 'ui:toggle-hidden-files',
  UI_PREVIEW_BACK: 'ui:preview-back',
  UI_PREVIEW_FORWARD: 'ui:preview-forward',
  UI_OPEN_FEEDBACK: 'ui:open-feedback',
  UI_OPEN_USAGE_REPORT: 'ui:open-usage-report',
};

function buildTemplate(platform, overrides = {}) {
  const sent = [];
  const opened = [];
  const updateChecks = [];
  const template = createApplicationMenuTemplate({
    appName: 'Snotra AI',
    platform,
    getMainWindow: () => ({ webContents: { send: (channel) => sent.push(channel) } }),
    shell: { openExternal: (url) => opened.push(url) },
    PUSH,
    onCheckForUpdates: () => updateChecks.push(true),
    ...overrides,
  });
  return { template, sent, opened, updateChecks };
}

/** Was im Menue steht: das Label, sonst die Rolle, sonst der Typ (Trenner). */
const labelOf = (item) => item.label || item.role || item.type;

const menuNamed = (template, label) => template.find((entry) => entry.label === label);

/** Alle Eintraege aller Menues flach, damit Doppelungen auffallen. */
function allItems(template) {
  return template.flatMap((menu) => (menu.submenu || []).map((item) => ({ menu: menu.label, ...item })));
}

test('macOS: Einstellungen stehen im App-Menue direkt unter „Ueber“', () => {
  const { template } = buildTemplate('darwin');
  const appMenu = template[0];
  assert.equal(appMenu.label, 'Snotra AI', 'das erste Menue traegt den App-Namen');

  const labels = appMenu.submenu.map(labelOf);
  assert.deepEqual(labels.slice(0, 5), ['about', 'separator', 'Settings\u2026', 'separator', 'services']);
});

test('macOS: Ansicht traegt die Einstellungen nicht mehr', () => {
  const { template } = buildTemplate('darwin');
  const view = menuNamed(template, 'View');
  assert.ok(view, 'das Menue Ansicht existiert weiter');
  assert.ok(!view.submenu.some((item) => item.label === 'Settings\u2026'));
  // Der Rest der Ansicht bleibt unangetastet: Seitenleiste oben, darunter die
  // versteckten Dateien (#436), the filter (#350), dann Markdown (#344), dann
  // Neu laden.
  assert.equal(view.submenu[0].label, 'Toggle Sidebar');
  assert.equal(view.submenu[1].label, 'Toggle Workspace Bar');
  assert.equal(view.submenu[2].label, 'Show Hidden Files');
  assert.equal(view.submenu[3].label, 'Filter Files\u2026');
  assert.equal(view.submenu[4].label, 'Add to This Workspace\u2026');
  assert.equal(view.submenu[5].label, 'Back');
  assert.equal(view.submenu[6].label, 'Forward');
  assert.equal(view.submenu[7].label, 'Preview or Source');
  // Usage & Cost (#1258) keeps the place the settings have elsewhere.
  assert.equal(view.submenu[9].label, 'Usage & Cost\u2026');
  assert.equal(view.submenu[11].role, 'reload');
});

for (const platform of ['win32', 'linux']) {
  test(`${platform}: Einstellungen stehen in Ansicht, es gibt kein App-Menue`, () => {
    const { template } = buildTemplate(platform);
    assert.equal(template[0].label, 'File', 'ohne App-Menue beginnt die Leiste mit Datei');

    const view = menuNamed(template, 'View');
    const labels = view.submenu.map(labelOf);
    assert.deepEqual(labels.slice(0, 13), [
      'Toggle Sidebar', 'Toggle Workspace Bar', 'Show Hidden Files', 'Filter Files\u2026', 'Add to This Workspace\u2026', 'Back', 'Forward', 'Preview or Source',
      'separator', 'Settings\u2026', 'Usage & Cost\u2026', 'separator', 'Reload',
    ]);
  });
}

test('the workspace bar is switched from the View menu, without a shortcut (#1689)', () => {
  const { template, sent } = buildTemplate('darwin');
  const item = allItems(template).find((entry) => entry.label === 'Toggle Workspace Bar');
  assert.equal(item.accelerator, undefined);
  item.click();
  assert.deepEqual(sent, [PUSH.UI_TOGGLE_WORKSPACE_BAR]);
  // Cmd/Ctrl+1 to 9 are the bar's; the window reads them, no entry has one.
  assert.deepEqual(allItems(template).filter((entry) => /\+\d$/.test(entry.accelerator ?? '')), []);
});

test('the tree filter hangs on CmdOrCtrl+P and sends UI_FILTER_FILES (#350)', () => {
  const { template, sent } = buildTemplate('darwin');
  const item = allItems(template).find((entry) => entry.label === 'Filter Files\u2026');
  assert.equal(item.accelerator, 'CmdOrCtrl+P');
  item.click();
  assert.deepEqual(sent, [PUSH.UI_FILTER_FILES]);
});

test('the field that finds everything hangs on CmdOrCtrl+J and takes the keyboard into the window (#1682)', () => {
  const { template, sent } = buildTemplate('darwin');
  const item = allItems(template).find((entry) => entry.label === 'Add to This Workspace\u2026');
  assert.equal(item.accelerator, 'CmdOrCtrl+J');
  item.click();
  assert.deepEqual(sent, [PUSH.UI_FIND_FOR_WORKSPACE]);

  let focused = 0;
  const window = { webContents: { focus: () => { focused += 1; }, send() {} } };
  const own = createApplicationMenuTemplate({ appName: 'Snotra Agent', platform: 'darwin', getMainWindow: () => window, shell: {}, PUSH, onCheckForUpdates() {} });
  allItems(own).find((entry) => entry.accelerator === 'CmdOrCtrl+J').click();
  assert.equal(focused, 1, 'an HTML page in the preview has a keyboard of its own; the letters go to the field');
});

for (const platform of ['darwin', 'win32', 'linux']) {
  test(`${platform}: no two menu entries share a shortcut (#1682)`, () => {
    const { template } = buildTemplate(platform);
    // Roles bring theirs along; the ones Electron gives the roles used here.
    const ofRoles = { undo: 'Z', redo: 'Shift+Z', cut: 'X', copy: 'C', paste: 'V', selectAll: 'A', reload: 'R', forceReload: 'Shift+R', resetZoom: '0', zoomIn: 'Plus', zoomOut: '-', minimize: 'M', close: 'W', hide: 'H', quit: 'Q' };
    const keys = allItems(template).map((entry) => entry.accelerator || (ofRoles[entry.role] ? `CmdOrCtrl+${ofRoles[entry.role]}` : null)).filter(Boolean);
    assert.deepEqual(keys.filter((key, at) => keys.indexOf(key) !== at), []);
  });
}

for (const [platform, back, forward] of [
  ['darwin', 'Cmd+[', 'Cmd+]'],
  ['win32', 'Alt+Left', 'Alt+Right'],
  ['linux', 'Alt+Left', 'Alt+Right'],
]) {
  test(`${platform}: Back and Forward show ${back} / ${forward} and send their pushes (#822)`, () => {
    const { template, sent } = buildTemplate(platform);
    const items = allItems(template);
    const backItem = items.find((entry) => entry.label === 'Back');
    const forwardItem = items.find((entry) => entry.label === 'Forward');
    assert.equal(backItem.accelerator, back);
    assert.equal(forwardItem.accelerator, forward);
    // Only shown: the window matches the physical key (preview-history-shortcut.js).
    assert.equal(backItem.registerAccelerator, false);
    assert.equal(forwardItem.registerAccelerator, false);
    backItem.click();
    forwardItem.click();
    assert.deepEqual(sent, [PUSH.UI_PREVIEW_BACK, PUSH.UI_PREVIEW_FORWARD]);
  });
}

for (const platform of ['darwin', 'win32', 'linux']) {
  test(`${platform}: Einstellungen genau einmal, mit CmdOrCtrl+,`, () => {
    const { template } = buildTemplate(platform);
    const items = allItems(template).filter((item) => item.label === 'Settings\u2026');
    assert.equal(items.length, 1, 'zweimal dasselbe Label hiesse das Kuerzel zweimal vergeben');
    assert.equal(items[0].accelerator, 'CmdOrCtrl+,');
  });
}

test('Einstellungen schicken UI_OPEN_SETTINGS ans Fenster', () => {
  const { template, sent } = buildTemplate('darwin');
  const settings = allItems(template).find((item) => item.label === 'Settings\u2026');
  settings.click();
  assert.deepEqual(sent, [PUSH.UI_OPEN_SETTINGS]);
});

test('ohne Fenster laeuft der Klick ins Leere statt zu werfen', () => {
  const { template } = buildTemplate('darwin', { getMainWindow: () => null });
  const items = allItems(template);
  assert.doesNotThrow(() => items.find((item) => item.label === 'Settings\u2026').click());
  assert.doesNotThrow(() => items.find((item) => item.label === 'Toggle Sidebar').click());
  assert.doesNotThrow(() => items.find((item) => item.label === 'New Chat').click());
});

test('Hilfe: Update-Pruefung und GitHub-Link haengen an den Callbacks', () => {
  const { template, opened, updateChecks } = buildTemplate('darwin');
  const help = menuNamed(template, 'Help');
  assert.equal(help.role, 'help');
  help.submenu.find((item) => item.label?.startsWith('Check for Updates')).click();
  help.submenu.find((item) => item.label === 'Project on GitHub').click();
  assert.deepEqual(updateChecks, [true]);
  assert.deepEqual(opened, ['https://github.com/kkrafft1999/snotra']);
});

test('Help opens the manual in the language of the UI, GitHub stays a second entry (#789)', () => {
  const en = buildTemplate('darwin');
  menuNamed(en.template, 'Help').submenu.find((item) => item.label === 'Snotra User Manual').click();
  assert.deepEqual(en.opened, ['https://docs.snotra-ai.dev/']);

  const de = buildTemplate('darwin', { locale: 'de' });
  const help = menuNamed(de.template, 'Hilfe');
  help.submenu.find((item) => item.label === 'Snotra-Handbuch').click();
  help.submenu.find((item) => item.label === 'Projekt auf GitHub').click();
  assert.deepEqual(de.opened, [MANUAL_URLS.de, 'https://github.com/kkrafft1999/snotra']);
  assert.equal(MANUAL_URLS.de, 'https://docs.snotra-ai.dev/de/');
});

test('Help › User manual opens the help window with the bundled manual, F1 included (#790)', () => {
  const calls = [];
  const { template, opened } = buildTemplate('darwin', { onOpenManual: () => calls.push('manual') });
  const item = menuNamed(template, 'Help').submenu.find((entry) => entry.id === MENU_ITEM_IDS.MANUAL);
  assert.equal(item.label, 'Snotra User Manual');
  assert.equal(item.accelerator, 'F1');
  item.click();
  assert.deepEqual(calls, ['manual']);
  assert.deepEqual(opened, [], 'the web stays the fallback without a help window');
});

test('View › Back and Forward step the help window when it has the focus (#790)', () => {
  const routed = [];
  const helpWindow = { id: 'help' };
  const { template, sent } = buildTemplate('darwin', {
    routeHistoryStep: (direction, focused) => {
      if (focused !== helpWindow) return false;
      routed.push(direction);
      return true;
    },
  });
  const view = menuNamed(template, 'View').submenu;
  const back = view.find((entry) => entry.label === 'Back');
  const forward = view.find((entry) => entry.label === 'Forward');
  back.click(null, helpWindow);
  forward.click(null, helpWindow);
  back.click(null, { id: 'main' });
  assert.deepEqual(routed, ['back', 'forward']);
  assert.deepEqual(sent, [PUSH.UI_PREVIEW_BACK]);
});

test('the menu follows the chosen language (epic #277)', () => {
  const { template: en } = buildTemplate('darwin');
  assert.deepEqual(en.map((m) => m.label), ['Snotra AI', 'File', 'Edit', 'View', 'Window', 'Help']);

  const { template: de } = buildTemplate('darwin', { locale: 'de' });
  assert.deepEqual(de.map((m) => m.label), ['Snotra AI', 'Ablage', 'Bearbeiten', 'Ansicht', 'Fenster', 'Hilfe']);

  // The German labels carry real umlauts again instead of the earlier ASCII
  // stand-ins (epic #277).
  const edit = de.find((m) => m.label === 'Bearbeiten');
  assert.deepEqual(edit.submenu.map(labelOf).slice(0, 2), ['Rückgängig', 'Wiederholen']);
});

for (const platform of ['darwin', 'win32', 'linux']) {
  test(`${platform}: File > New Chat with CmdOrCtrl+N, right after the app menu (#381)`, () => {
    const { template, sent } = buildTemplate(platform);
    const file = template[platform === 'darwin' ? 1 : 0];
    assert.equal(file.label, 'File');
    const [newChat] = file.submenu;
    assert.equal(newChat.label, 'New Chat');
    assert.equal(newChat.accelerator, 'CmdOrCtrl+N');
    newChat.click();
    assert.deepEqual(sent, [PUSH.UI_NEW_CHAT]);
  });

  test(`${platform}: Edit > Voice Input with CmdOrCtrl+D (#859)`, () => {
    const { template, sent } = buildTemplate(platform);
    const item = menuNamed(template, 'Edit').submenu.find((entry) => entry.label === 'Voice Input');
    assert.equal(item.accelerator, 'CmdOrCtrl+D');
    item.click();
    assert.deepEqual(sent, [PUSH.UI_TOGGLE_VOICE_INPUT]);
  });

  test(`${platform}: View > Preview or Source with CmdOrCtrl+Shift+M (#344)`, () => {
    const { template, sent } = buildTemplate(platform);
    const item = menuNamed(template, 'View').submenu.find((entry) => entry.label === 'Preview or Source');
    assert.ok(item, 'the item exists');
    // Not Cmd/Ctrl+Shift+V: that is "Paste and Match Style" in every text field.
    assert.equal(item.accelerator, 'CmdOrCtrl+Shift+M');
    item.click();
    assert.deepEqual(sent, [PUSH.UI_TOGGLE_MARKDOWN_SOURCE]);
  });

  test(`${platform}: View > Usage & Cost… with CmdOrCtrl+Shift+K, in both languages (#1258)`, () => {
    const { template, sent } = buildTemplate(platform);
    const item = menuNamed(template, 'View').submenu.find((entry) => entry.label === 'Usage & Cost\u2026');
    assert.ok(item, 'the item exists');
    // Not Cmd/Ctrl+Shift+U: on Linux that starts the Unicode input of GTK and IBus.
    assert.equal(item.accelerator, 'CmdOrCtrl+Shift+K');
    item.click();
    assert.deepEqual(sent, [PUSH.UI_OPEN_USAGE_REPORT]);
    const german = buildTemplate(platform, { locale: 'de' }).template;
    assert.ok(menuNamed(german, 'Ansicht').submenu.some((entry) => entry.label === 'Nutzung & Kosten\u2026'));
  });

  test(`${platform}: no accelerator is assigned twice (#381)`, () => {
    const { template } = buildTemplate(platform);
    const accelerators = allItems(template).map((item) => item.accelerator).filter(Boolean);
    assert.deepEqual(accelerators.filter((a, i) => accelerators.indexOf(a) !== i), []);
  });
}

test('the File menu is "Ablage" on the Mac and "Datei" elsewhere in German (#381)', () => {
  const mac = buildTemplate('darwin', { locale: 'de' }).template[1];
  assert.equal(mac.label, 'Ablage');
  assert.equal(mac.submenu[0].label, 'Neuer Chat');
  for (const platform of ['win32', 'linux']) {
    const file = buildTemplate(platform, { locale: 'de' }).template[0];
    assert.equal(file.label, 'Datei');
    assert.equal(file.submenu[0].label, 'Neuer Chat');
  }
});

for (const platform of ['darwin', 'win32', 'linux']) {
  test(`${platform}: View > Show Hidden Files is a checkbox that sends the toggle (#436)`, () => {
    const { template, sent } = buildTemplate(platform);
    const item = allItems(template).find((entry) => entry.id === MENU_ITEM_IDS.SHOW_HIDDEN_FILES);
    assert.equal(item.menu, 'View');
    assert.equal(item.type, 'checkbox');
    assert.equal(item.checked, false, 'off unless the stored state says otherwise');
    assert.equal(item.accelerator, 'CmdOrCtrl+Shift+.');
    // Only shown: the window matches the physical key (hidden-files-shortcut.js),
    // which a menu accelerator cannot on a German keyboard.
    assert.equal(item.registerAccelerator, false);
    item.click();
    assert.deepEqual(sent, [PUSH.UI_TOGGLE_HIDDEN_FILES]);
  });
}

test('Show Hidden Files follows the stored state and the language (#436)', () => {
  const { template } = buildTemplate('darwin', { showHiddenFiles: true, locale: 'de' });
  const item = allItems(template).find((entry) => entry.id === MENU_ITEM_IDS.SHOW_HIDDEN_FILES);
  assert.equal(item.checked, true);
  assert.equal(item.label, 'Versteckte Dateien anzeigen');
});

test('Help › Copy diagnostics and Show log file call their callbacks, in both languages (#978)', () => {
  const calls = [];
  const callbacks = { onCopyDiagnostics: () => calls.push('copy'), onShowLog: () => calls.push('log') };
  const { template } = buildTemplate('darwin', callbacks);
  const labels = menuNamed(template, 'Help').submenu.map((item) => item.label ?? item.type);
  assert.deepEqual(labels.slice(2, 8), ['Check for Updates…', 'separator', 'Send Feedback…', 'Copy Diagnostics', 'Show Log File', 'separator']);
  menuNamed(template, 'Help').submenu.find((item) => item.label === 'Copy Diagnostics').click();
  menuNamed(template, 'Help').submenu.find((item) => item.label === 'Show Log File').click();
  assert.deepEqual(calls, ['copy', 'log']);

  const de = buildTemplate('win32', { locale: 'de', ...callbacks });
  const help = menuNamed(de.template, 'Hilfe').submenu.map((item) => item.label);
  assert.ok(help.includes('Diagnose kopieren'));
  assert.ok(help.includes('Logdatei zeigen'));
});

test('without the diagnostics callbacks the Help menu has no such items, but keeps Send Feedback… in its group', () => {
  const { template } = buildTemplate('darwin');
  const items = menuNamed(template, 'Help').submenu;
  assert.equal(items.some((item) => item.label === 'Copy Diagnostics'), false);
  assert.deepEqual(items.map((item) => item.label ?? item.type).slice(2), ['Check for Updates…', 'separator', 'Send Feedback…', 'separator', 'Project on GitHub']);
});

test('Help › Send Feedback… sends UI_OPEN_FEEDBACK to the window, in both languages (#1045)', () => {
  const { template, sent } = buildTemplate('darwin');
  menuNamed(template, 'Help').submenu.find((item) => item.label === 'Send Feedback…').click();
  assert.deepEqual(sent, [PUSH.UI_OPEN_FEEDBACK]);

  const de = buildTemplate('win32', { locale: 'de' });
  assert.ok(menuNamed(de.template, 'Hilfe').submenu.some((item) => item.label === 'Feedback senden…'));
});
