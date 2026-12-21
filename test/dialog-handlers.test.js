// Ordnerdialog: Startverzeichnis und Aktivierung.
//
// Hintergrund zum `defaultPath`: Seit Electron 43 setzt Electron ohne
// `defaultPath` fest den Downloads-Ordner als Startverzeichnis, statt dem
// Betriebssystem den zuletzt benutzten Ort zu ueberlassen. Damit der Dialog
// weiterhin dort aufgeht, wo gearbeitet wird, reicht der Handler den zuletzt
// aktiven Workspace-Ordner selbst durch.

const test = require('node:test');
const assert = require('node:assert/strict');
const { registerDialogHandlers, createNearestFolder } = require('../src/main/ipc/dialog-handlers');
const { REQUEST_CHANNELS: REQ } = require('../src/shared/ipc-channels');

function makeIpcMain() {
  const handlers = new Map();
  return {
    handle: (channel, handler) => handlers.set(channel, handler),
    invoke: (channel, ...args) => {
      const handler = handlers.get(channel);
      if (!handler) throw new Error(`Kein Handler für ${channel}`);
      return handler({}, ...args);
    },
  };
}

function setup({ lastFolder, result, workspaceFolderStore, workspaceActivation, locale, nearestFolder } = {}) {
  const seenOptions = [];
  const ipcMain = makeIpcMain();
  const store = workspaceFolderStore === undefined
    ? { getValidatedLastFolder: async () => (lastFolder === undefined ? null : lastFolder) }
    : workspaceFolderStore;

  registerDialogHandlers({
    ipcMain,
    dialog: {
      showOpenDialog: async (_win, options) => {
        seenOptions.push(options);
        return result || { canceled: false, filePaths: ['/gewaehlt'] };
      },
    },
    getMainWindow: () => ({}),
    workspaceActivation: workspaceActivation === undefined ? null : workspaceActivation,
    workspaceFolderStore: store,
    REQ,
    getLocale: () => locale,
    ...(nearestFolder ? { nearestFolder } : {}),
  });

  return { ipcMain, seenOptions };
}

test('der Dialog startet im zuletzt aktiven Workspace-Ordner', async () => {
  const { ipcMain, seenOptions } = setup({ lastFolder: '/projekte/snotra' });

  await ipcMain.invoke(REQ.DIALOG_OPEN_FOLDER);

  assert.equal(seenOptions.length, 1);
  assert.equal(seenOptions[0].defaultPath, '/projekte/snotra');
  assert.deepEqual(seenOptions[0].properties, ['openDirectory', 'createDirectory']);
});

// Unter macOS zeigt Electron den Knopf "Neuer Ordner" nur mit dieser Property;
// ohne sie muss man den Dialog abbrechen und im Finder anlegen (Issue #230).
test('der Dialog erlaubt das Anlegen eines neuen Ordners', async () => {
  const { ipcMain, seenOptions } = setup({ lastFolder: '/projekte/snotra' });

  await ipcMain.invoke(REQ.DIALOG_OPEN_FOLDER);

  assert.ok(seenOptions[0].properties.includes('createDirectory'));
});

test('ohne bekannten Ordner bleibt defaultPath ungesetzt', async () => {
  const { ipcMain, seenOptions } = setup({ lastFolder: null });

  await ipcMain.invoke(REQ.DIALOG_OPEN_FOLDER);

  assert.ok(!('defaultPath' in seenOptions[0]));
});

// Der zuletzt benutzte Ordner ist Komfort, kein Muss: faellt er aus, soll der
// Dialog trotzdem aufgehen.
test('ein Fehler beim Lesen des letzten Ordners verhindert den Dialog nicht', async () => {
  const { ipcMain, seenOptions } = setup({
    workspaceFolderStore: {
      getValidatedLastFolder: async () => {
        throw new Error('Datei kaputt');
      },
    },
  });

  const gewaehlt = await ipcMain.invoke(REQ.DIALOG_OPEN_FOLDER);

  assert.equal(seenOptions.length, 1);
  assert.ok(!('defaultPath' in seenOptions[0]));
  assert.equal(gewaehlt, '/gewaehlt');
});

test('ein fehlender Store wird vertragen', async () => {
  const { ipcMain, seenOptions } = setup({ workspaceFolderStore: null });

  await ipcMain.invoke(REQ.DIALOG_OPEN_FOLDER);

  assert.ok(!('defaultPath' in seenOptions[0]));
});

test('Abbruch liefert null und aktiviert nichts', async () => {
  const aktiviert = [];
  const { ipcMain } = setup({
    result: { canceled: true, filePaths: [] },
    workspaceActivation: { activateChosenFolder: async (p) => aktiviert.push(p) },
  });

  assert.equal(await ipcMain.invoke(REQ.DIALOG_OPEN_FOLDER), null);
  assert.deepEqual(aktiviert, []);
});

test('die Auswahl wird an workspaceActivation weitergereicht', async () => {
  const aktiviert = [];
  const { ipcMain } = setup({
    workspaceActivation: {
      activateChosenFolder: async (p) => {
        aktiviert.push(p);
        return { path: p, aktiv: true };
      },
    },
  });

  const antwort = await ipcMain.invoke(REQ.DIALOG_OPEN_FOLDER);

  assert.deepEqual(aktiviert, ['/gewaehlt']);
  assert.deepEqual(antwort, { path: '/gewaehlt', aktiv: true });
});

test('the dialog speaks the interface language (#353)', async () => {
  const english = setup({ locale: 'en' });
  await english.ipcMain.invoke(REQ.DIALOG_OPEN_FOLDER);
  assert.equal(english.seenOptions[0].title, 'Choose a folder');
  assert.equal(english.seenOptions[0].buttonLabel, 'Open folder');

  const german = setup({ locale: 'de' });
  await german.ipcMain.invoke(REQ.DIALOG_OPEN_FOLDER);
  assert.equal(german.seenOptions[0].title, 'Ordner auswählen');
  assert.equal(german.seenOptions[0].buttonLabel, 'Ordner öffnen');
});

test('Find… asks where a missing folder is, near where it was, and opens the chosen one (#1585)', async () => {
  const opened = [];
  const { ipcMain, seenOptions } = setup({
    locale: 'en',
    workspaceActivation: { activateChosenFolder: async (folder) => { opened.push(folder); return folder; } },
    nearestFolder: async () => '/projects',
  });
  assert.equal(await ipcMain.invoke(REQ.DIALOG_FIND_FOLDER, '/projects/old/portal'), '/gewaehlt');
  assert.equal(seenOptions[0].title, 'Where is portal now?');
  assert.equal(seenOptions[0].defaultPath, '/projects');
  assert.deepEqual(opened, ['/gewaehlt']);
  assert.equal(await ipcMain.invoke(REQ.DIALOG_FIND_FOLDER, null), null);
  assert.equal(seenOptions.length, 1, 'no dialog without a folder to look for');
});

test('the nearest folder is the first one above that is still there', async () => {
  const path = require('path').posix;
  const there = new Set(['/', '/projects']);
  const fs = { stat: async (p) => { if (!there.has(p)) throw new Error('ENOENT'); return { isDirectory: () => true }; } };
  const nearest = createNearestFolder({ fs, path });
  assert.equal(await nearest('/projects/old/portal'), '/projects');
  assert.equal(await nearest('/gone/x'), '/');
});
