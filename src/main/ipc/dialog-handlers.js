const { createTranslator } = require('../../shared/i18n');

/**
 * Der Ordnerdialog ist der einzige Weg, auf dem ein bisher unbekannter Pfad
 * zum aktiven Workspace wird (Issue #68): Auswahl und Aktivierung passieren
 * in einem Main-Vorgang, der Renderer bekommt den Pfad erst danach zu sehen.
 */

/**
 * Startverzeichnis des Dialogs.
 *
 * Bis Electron 42 entschied das Betriebssystem, wo ein Dialog ohne
 * `defaultPath` aufgeht — in der Regel dort, wo der Nutzer zuletzt war.
 * Seit Electron 43 setzt Electron in dem Fall fest den Downloads-Ordner und
 * das OS merkt sich den letzten Ort nicht mehr. Damit der Dialog weiterhin
 * dort startet, wo gearbeitet wird, reichen wir den zuletzt aktiven
 * Workspace-Ordner selbst durch.
 *
 * Fehler sind hier bewusst folgenlos: ohne gueltigen Pfad oeffnet der Dialog
 * einfach mit dem Standardverhalten.
 *
 * @param {{ getValidatedLastFolder?: () => Promise<string|null|undefined> }|null|undefined} workspaceFolderStore
 * @returns {Promise<string|null>}
 */
async function resolveDefaultPath(workspaceFolderStore) {
  if (!workspaceFolderStore || typeof workspaceFolderStore.getValidatedLastFolder !== 'function') {
    return null;
  }
  try {
    const folder = await workspaceFolderStore.getValidatedLastFolder();
    return typeof folder === 'string' && folder.trim() ? folder : null;
  } catch {
    return null;
  }
}

/**
 * The nearest folder above `missingPath` that is still there: where someone
 * looking for a moved folder starts.
 *
 * @param {{ fs: Pick<typeof import('fs/promises'), 'stat'>, path: typeof import('path') }} deps
 * @returns {(missingPath: string) => Promise<string|null>}
 */
function createNearestFolder({ fs, path }) {
  return async (missingPath) => {
    let folder = path.dirname(path.resolve(missingPath));
    for (;;) {
      try {
        if ((await fs.stat(folder)).isDirectory()) return folder;
      } catch {
        // Gone as well, or not to be read: one further up.
      }
      const parent = path.dirname(folder);
      if (parent === folder) return null;
      folder = parent;
    }
  };
}

/**
 * @param {object} deps
 * @param {import('./trusted-sender').GuardedIpcMain} deps.ipcMain
 * @param {Pick<import('electron').Dialog, 'showOpenDialog'>} deps.dialog
 * @param {() => import('electron').BrowserWindow | null} deps.getMainWindow
 * @param {Pick<ReturnType<typeof import('../services/workspace-activation').createWorkspaceActivation>, 'activateChosenFolder'>|null} deps.workspaceActivation
 * @param {Parameters<typeof resolveDefaultPath>[0]} deps.workspaceFolderStore
 * @param {Record<string, string>} deps.REQ
 * @param {() => string|undefined} [deps.getLocale]
 * @param {(missingPath: string) => Promise<string|null>} [deps.nearestFolder]
 */
function registerDialogHandlers({
  ipcMain,
  dialog,
  getMainWindow,
  workspaceActivation,
  workspaceFolderStore,
  REQ,
  // Interface language (#353). Read when the dialog opens; it lives only until
  // the choice, so a language change has nothing to repaint.
  getLocale = () => undefined,
  nearestFolder = async () => null,
}) {
  ipcMain.handle(REQ.DIALOG_OPEN_FOLDER, async () => {
    const t = createTranslator(getLocale());
    /** @type {import('electron').OpenDialogOptions} */
    const options = {
      title: t('folderDialog.title'),
      buttonLabel: t('folderDialog.button'),
      // Only macOS shows `message`, as a line above the file list.
      message: t('folderDialog.message'),
      // `createDirectory` blendet unter macOS den Knopf "Neuer Ordner" ein, damit
      // man den Ordner fuer ein frisches Vorhaben nicht vorher im Finder anlegen
      // muss (Issue #230). Windows und Linux ignorieren die Property.
      properties: ['openDirectory', 'createDirectory'],
    };
    const defaultPath = await resolveDefaultPath(workspaceFolderStore);
    if (defaultPath) options.defaultPath = defaultPath;

    const win = getMainWindow();
    const result = await (win ? dialog.showOpenDialog(win, options) : dialog.showOpenDialog(options));
    if (result.canceled || result.filePaths.length === 0) return null;
    if (!workspaceActivation) return result.filePaths[0];
    return workspaceActivation.activateChosenFolder(result.filePaths[0]);
  });

  // *Find …* on a workspace whose folder is gone (#1585): the user points at
  // where it is now, and that folder opens like any chosen one. What was kept
  // for the old path is offered afterwards, never taken over here.
  ipcMain.handle(REQ.DIALOG_FIND_FOLDER, async (_event, rawMissing) => {
    if (typeof rawMissing !== 'string' || !rawMissing.trim() || !workspaceActivation) return null;
    const t = createTranslator(getLocale());
    const name = rawMissing.split(/[\\/]/).filter(Boolean).pop() || rawMissing;
    /** @type {import('electron').OpenDialogOptions} */
    const options = {
      title: t('folderDialog.find.title', { name }),
      buttonLabel: t('folderDialog.button'),
      message: t('folderDialog.find.title', { name }),
      properties: ['openDirectory'],
    };
    const defaultPath = await nearestFolder(rawMissing);
    if (defaultPath) options.defaultPath = defaultPath;
    const win = getMainWindow();
    const result = await (win ? dialog.showOpenDialog(win, options) : dialog.showOpenDialog(options));
    if (result.canceled || result.filePaths.length === 0) return null;
    return workspaceActivation.activateChosenFolder(result.filePaths[0]);
  });
}

module.exports = { registerDialogHandlers, createNearestFolder };
