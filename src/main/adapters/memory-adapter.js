'use strict';

/**
 * Memory-Port (Issue #166): liest und schreibt die beiden `memory.md`-Dateien.
 *
 * **Pfade entstehen ausschließlich hier.** Das `remember`-Tool bekommt vom
 * Modell nur die Ebene (`workspace` | `user`) und den Text, nie einen Pfad —
 * deshalb weicht das Schreiben nach `~/.snotra/` die Workspace-Grenze der
 * Datei-Tools nicht auf: Es gibt nichts, wohin das Modell zeigen könnte.
 *
 * Gelesen wird wie bei den Projektanweisungen **ohne Cache und ohne Watcher**
 * (siehe `project-instructions-adapter.js`): zwei Lesezugriffe je Anfrage kosten
 * gegen einen Modellaufruf nichts, und eine von Hand geänderte Datei wirkt ab
 * der nächsten Nachricht.
 *
 * Geschrieben wird **seriell je Datei**. Zwei Chatfenster im selben Ordner
 * dürfen sich nicht gegenseitig überschreiben — und genau das täten sie beim
 * Lesen-Ändern-Schreiben ohne Reihenfolge.
 */

const {
  MEMORY_FILE,
  MEMORY_SCOPES,
  MEMORY_SCOPE_ORDER,
  MAX_MEMORY_CHARS,
  MAX_MEMORY_ENTRY_CHARS,
  MEMORY_ORIGINS,
  isMemoryScope,
  appendMemoryEntry,
  removeMemoryEntryLine,
  formatMemoryDate,
} = require('../../shared/contracts/memory');
const { fillUiQuotes } = require('../../shared/i18n/ui-quotes');
const { createEmbeddedTextFiles } = require('../services/embedded-text-file');

/** What the model is told where a workspace does without the global memory (#1696). */
const GLOBAL_MEMORY_UNUSED = 'This workspace does without the global memory, so nothing is saved there from here. '
  + 'Offer to keep it in the memory of this workspace instead, or tell the user that "Use the global memory" is a switch in the workspace\'s kit under Memory.';

/**
 * @param {{
 *   fs: typeof import('fs/promises'),
 *   path: typeof import('path'),
 *   os?: typeof import('os'),
 *   maxChars?: number,
 *   isSelfMemoryAllowed?: ((workspaceRoot: string|null) => boolean | Promise<boolean>) | null,
 *   isGlobalMemoryUsed?: ((workspaceRoot: string|null) => boolean | Promise<boolean>) | null,
 *   getLocale?: (() => string) | null,
 *   platform?: string,
 * }} deps
 * @returns {import('../../application/ports/memory-port').MemoryPort}
 */
function createMemoryAdapter({
  fs,
  path,
  os,
  maxChars = MAX_MEMORY_CHARS,
  /**
   * Ob Snotra ungefragt merken darf — aus den Einstellungen, bei **jedem**
   * Aufruf frisch gelesen. Ein Schalter, der erst nach einem Neustart wirkt,
   * wäre bei diesem Thema keiner. Ohne die Funktion gilt alles als erlaubt;
   * die Grenze setzt dann nur die Freigabe.
   */
  isSelfMemoryAllowed = null,
  /** Whether the workspace uses the global memory (#1696); one that does without it writes nothing there either. */
  isGlobalMemoryUsed = null,
  /**
   * Die Oberflaechensprache — fuer die Einstellungsseiten, die diese Meldungen
   * zitieren (#294). Wie der Schalter darueber bei jedem Aufruf frisch gelesen,
   * damit ein Sprachwechsel sofort gilt.
   */
  getLocale = null,
  platform = process.platform,
}) {
  if (!fs || !path) throw new TypeError('createMemoryAdapter benötigt fs und path.');

  // Symlink-safe, bounded and atomic (#534): the project file comes with the
  // folder, so its real path has to stay inside it.
  const textFiles = createEmbeddedTextFiles({ fs, path, platform });

  /** The interface language right now; empty counts as the default language. */
  const currentLocale = () => (typeof getLocale === 'function' ? getLocale() : '');

  /**
   * Laufende Schreibvorgänge je Datei — der Lock ist eine Promise-Kette.
   *
   * @type {Map<string, Promise<unknown>>}
   */
  const queues = new Map();

  function homeDir() {
    /** @type {string|null|undefined} */
    let home;
    try {
      home = os && typeof os.homedir === 'function' ? os.homedir() : null;
    } catch {
      return null;
    }
    return typeof home === 'string' && home.trim() ? path.resolve(home) : null;
  }

  /**
   * Absoluter Pfad einer Ebene samt der Wurzel, die er nicht verlassen darf,
   * oder null, wenn es die Ebene gerade nicht gibt. The global file has no
   * such root: it is the user's own, and a dotfiles manager links it elsewhere.
   *
   * @param {string} scope
   * @param {unknown} workspaceRoot
   * @returns {{ file: string, root: string|null }|null}
   */
  function targetFor(scope, workspaceRoot) {
    if (scope === MEMORY_SCOPES.WORKSPACE) {
      const root =
        typeof workspaceRoot === 'string' && workspaceRoot.trim() ? path.resolve(workspaceRoot) : null;
      // Ohne geöffneten Ordner gibt es kein Projekt-Gedächtnis — kein Fehler,
      // nur nichts zu tun.
      return root ? { file: path.join(root, '.agents', MEMORY_FILE), root } : null;
    }
    const home = homeDir();
    return home ? { file: path.join(home, '.snotra', MEMORY_FILE), root: null } : null;
  }

  /**
   * @param {string} scope
   * @param {unknown} workspaceRoot
   */
  function fileFor(scope, workspaceRoot) {
    return targetFor(scope, workspaceRoot)?.file || null;
  }

  /**
   * Vorgänge auf derselben Datei laufen nacheinander.
   *
   * @template T
   * @param {string} file
   * @param {() => Promise<T>} task
   * @returns {Promise<T>}
   */
  function serialize(file, task) {
    const previous = queues.get(file) || Promise.resolve();
    // `catch` vor dem Anhängen: Ein gescheiterter Vorgang darf die Kette nicht
    // vergiften, sonst schlägt jeder spätere Schreibversuch mit fremdem Fehler fehl.
    const next = previous.catch(() => {}).then(task);
    queues.set(
      file,
      next.catch(() => {})
    );
    return next;
  }

  return {
    /** Beide Ebenen in Lesereihenfolge; leere und fehlende fallen weg. */
    async load({ workspaceRoot = null } = {}) {
      const targets = MEMORY_SCOPE_ORDER.flatMap((scope) => {
        const target = targetFor(scope, workspaceRoot);
        return target ? [{ scope, target }] : [];
      });
      const results = await Promise.all(
        targets.map(async ({ scope, target }) => {
          // Fehlend, unlesbar, ein Verzeichnis, ein Symlink aus dem Ordner
          // hinaus: alles derselbe Normalfall — kein Gedächtnis.
          const read = await textFiles.readForPrompt({ ...target, maxChars });
          if (!read || !read.text.trim()) return null;
          return { scope, file: target.file, text: read.text, truncated: read.truncated };
        })
      );
      return results.filter((entry) => entry !== null);
    },

    /**
     * Einen Eintrag anhängen. Liefert den gespeicherten Text und den Pfad —
     * beides geht ins Tool-Ergebnis, damit im Chat steht, **wohin** gemerkt
     * wurde und nicht nur, dass gemerkt wurde.
     *
     * @param {Partial<import('../../application/ports/memory-port').MemoryRememberRequest>} [request]
     */
    async remember({ scope, workspaceRoot = null, text, origin } = {}) {
      if (!isMemoryScope(scope)) throw new TypeError(`Unknown memory scope: ${scope}`);
      const body = typeof text === 'string' ? text.replace(/\s+/g, ' ').trim() : '';
      if (!body) throw new TypeError('An empty entry cannot be remembered.');
      if (body.length > MAX_MEMORY_ENTRY_CHARS) {
        throw new RangeError(
          `An entry may be at most ${MAX_MEMORY_ENTRY_CHARS} characters (here: ${body.length}).`
        );
      }
      // Vor allem anderen: Der Nutzer kann selbstständiges Merken abschalten.
      // Geprüft wird hier und nicht im Tool — ein Tool ist eine Schnittstelle,
      // und eine Regel, die nur dort steht, gilt nur für den, der sie benutzt.
      if (origin === MEMORY_ORIGINS.SELF && typeof isSelfMemoryAllowed === 'function') {
        if ((await isSelfMemoryAllowed(workspaceRoot)) === false) {
          throw new Error(fillUiQuotes(
            currentLocale(),
            'Unprompted remembering is switched off ("{menu:settings.memory}"). '
              + 'Only what the user explicitly asks for is remembered.'
          ));
        }
      }
      if (scope === MEMORY_SCOPES.USER && (await isGlobalMemoryUsed?.(workspaceRoot)) === false) {
        throw new Error(GLOBAL_MEMORY_UNUSED);
      }
      const target = targetFor(scope, workspaceRoot);
      const file = target?.file;
      if (!file) {
        throw new Error(
          scope === MEMORY_SCOPES.WORKSPACE
            ? 'Without an open folder there is no project memory.'
            : 'The user directory could not be determined.'
        );
      }
      return serialize(file, async () => {
        // Only a missing file starts empty; any other failure is thrown, so
        // the file is not replaced by one holding just this entry.
        const current = (await textFiles.readForUpdate(target)) || '';
        const next = appendMemoryEntry(current, {
          scope,
          text: body,
          origin,
          date: formatMemoryDate(new Date()),
          // A new file starts with a heading in the interface language (#579).
          locale: currentLocale(),
        });
        if (next.length > maxChars) {
          throw new RangeError(fillUiQuotes(
            currentLocale(),
            `The ${scope === MEMORY_SCOPES.USER ? 'global' : 'project'} memory is full `
              + `(${maxChars} characters). The user can delete entries under "{menu:settings.memory}".`
          ));
        }
        await textFiles.write({ ...target, text: next });
        return { scope, file, text: body };
      });
    },

    /**
     * Einen Eintrag entfernen (Einstellungen › Gedächtnis › Vergessen). Named
     * by its line *and* its text, so a line that moved meanwhile cannot take
     * another entry with it (#577).
     *
     * @param {Partial<import('../../application/ports/memory-port').MemoryForgetRequest>} [request]
     */
    async forget({ scope, workspaceRoot = null, line, text } = {}) {
      if (!isMemoryScope(scope)) throw new TypeError(`Unknown memory scope: ${scope}`);
      const target = targetFor(scope, workspaceRoot);
      if (!target) return { removed: false };
      return serialize(target.file, async () => {
        const current = await textFiles.readForUpdate(target);
        if (current === null) return { removed: false };
        const result = removeMemoryEntryLine(current, line, text);
        if (!result.removed) return { removed: false };
        await textFiles.write({ ...target, text: result.text });
        return { removed: true, scope, file: target.file };
      });
    },

    /** Pfade zur Anzeige in den Einstellungen — ohne zu lesen. */
    paths({ workspaceRoot = null } = {}) {
      /** @type {Record<string, string|null>} */
      const paths = {};
      for (const scope of MEMORY_SCOPE_ORDER) paths[scope] = fileFor(scope, workspaceRoot);
      return paths;
    },
  };
}

module.exports = { createMemoryAdapter, GLOBAL_MEMORY_UNUSED };
