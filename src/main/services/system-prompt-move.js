'use strict';

/**
 * The system prompt of the settings becomes part of the global `AGENTS.md`
 * (#1696): two places for the same thing were one too many, and only the file
 * can be read, edited and left out like the rest of the knowledge.
 *
 * It moves once, on its own, at a start. Nothing is written twice — a file
 * that holds the text already keeps it as it is —, and the text leaves the
 * preferences only after it is in the file. The window says so, with the way
 * back for as long as nobody changed the file. Whoever takes it back, or has
 * the global `AGENTS.md` switched off, keeps the prompt working as before; the
 * list of the global rules then offers the move.
 */

const { PROJECT_INSTRUCTIONS_FILE, PROJECT_INSTRUCTION_SOURCES, projectInstructionSwitchKey } = require('../../shared/contracts/project-instructions');
const { NOTICE_KINDS, SYSTEM_PROMPT_NOTICE_ID } = require('../../shared/contracts/notices');

/**
 * @param {object} deps
 * @param {Pick<typeof import('fs/promises'), 'mkdir' | 'readFile' | 'writeFile' | 'rm'>} deps.fs
 * @param {typeof import('path')} deps.path
 * @param {string} deps.homeDir
 * @param {Pick<import('../ports/ui-prefs-store-port').UiPrefsStorePort, 'readUIPrefs' | 'updateUIPrefs'>} deps.uiPrefsStore
 * @param {Pick<ReturnType<typeof import('./app-notices').createAppNotices>, 'post' | 'withdraw'>|null} [deps.notices]
 * @param {Pick<Console, 'warn'>} [deps.log]
 */
function createSystemPromptMove({ fs, path, homeDir, uiPrefsStore, notices = null, log = console }) {
  const file = path.join(homeDir, '.snotra', PROJECT_INSTRUCTIONS_FILE);
  /** What the last move of this start did, for its way back. @type {{ text: string, before: string|null, after: string }|null} */
  let last = null;

  /** The file as it is, null where there is none; one that cannot be read is an error. */
  async function readFile() {
    try {
      return await fs.readFile(file, 'utf8');
    } catch (/** @type {any} */ error) {
      if (error?.code === 'ENOENT') return null;
      throw error;
    }
  }

  /** @param {any} prefs */
  const promptOf = (prefs) => (typeof prefs.baseSystemPrompt === 'string' ? prefs.baseSystemPrompt.trim() : '');

  async function move() {
    const text = promptOf(await uiPrefsStore.readUIPrefs());
    if (!text) return { ok: false };
    const before = await readFile();
    const after = before?.includes(text) ? before : `${before?.trim() ? `${before.trimEnd()}\n\n` : ''}${text}\n`;
    if (after !== before) {
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, after, 'utf8');
    }
    await uiPrefsStore.updateUIPrefs((/** @type {any} */ prefs) => ({ ...prefs, baseSystemPrompt: '', systemPromptMoved: true }));
    last = { text, before, after };
    notices?.post({ id: SYSTEM_PROMPT_NOTICE_ID, kind: NOTICE_KINDS.SYSTEM_PROMPT_MOVED, location: file });
    return { ok: true };
  }

  return {
    move,

    /** Back into the settings, and the file as it was — unless somebody changed it since. */
    async undo() {
      if (!last || (await readFile()) !== last.after) return { ok: false };
      const { text, before, after } = last;
      if (before === null) await fs.rm(file, { force: true });
      else if (before !== after) await fs.writeFile(file, before, 'utf8');
      await uiPrefsStore.updateUIPrefs((/** @type {any} */ prefs) => ({ ...prefs, baseSystemPrompt: text }));
      last = null;
      notices?.withdraw(SYSTEM_PROMPT_NOTICE_ID);
      return { ok: true };
    },

    /** The move a start makes on its own: once, and only where the file goes along. */
    async prepare() {
      try {
        const prefs = await uiPrefsStore.readUIPrefs();
        if (prefs.systemPromptMoved === true) return;
        const key = projectInstructionSwitchKey(PROJECT_INSTRUCTION_SOURCES.USER_SNOTRA, null);
        const fileOff = Array.isArray(prefs.disabledInstructions) && prefs.disabledInstructions.includes(key) && (await readFile()) !== null;
        if (promptOf(prefs) && !fileOff) await move();
        else await uiPrefsStore.updateUIPrefs((/** @type {any} */ current) => ({ ...current, systemPromptMoved: true }));
      } catch (/** @type {any} */ error) {
        // It stays where it is and still works; the next start tries again.
        log.warn?.(`[knowledge] The system prompt could not be moved into AGENTS.md: ${error?.message ?? error}`);
      }
    },
  };
}

module.exports = { createSystemPromptMove };
