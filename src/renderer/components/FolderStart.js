import { t, onLocaleChange } from '../i18n.js';
import { basenameOf } from '../utils/nativePath.js';

/** What the start screen has to say about the open folder (#1692). */
export const FOLDER_START = Object.freeze({
  /** Files, but no README: Snotra reads the folder and writes one. */
  NO_README: 'noReadme',
  /** Nothing to read: Snotra asks first. */
  EMPTY: 'empty',
  /** There is one; only its view is not open. */
  HAS_README: 'hasReadme',
});

/**
 * The start screen of the middle column while a folder is open (#1692): one
 * sentence and one button about the folder's README. The ways into a folder —
 * *Open folder*, the recent ones, the quick start — are for a window without
 * one.
 *
 * @param {{ startChat?: (prompt: string) => unknown, openReadme: (path: string) => unknown }} deps
 */
export function initFolderStart({ startChat, openReadme }) {
  const withFolder = document.getElementById('welcome-folder');
  const withoutFolder = document.getElementById('welcome-no-folder');
  const text = document.getElementById('welcome-folder-text');
  const button = document.getElementById('welcome-readme');
  const label = document.getElementById('welcome-readme-label');

  let root = null;
  let state = null;
  let readmePath = null;
  // A second click while the chat is still coming up would start a second one.
  let starting = false;

  function render() {
    // A folder still being read has the heading alone: what is true of it is
    // not known yet.
    withFolder.classList.toggle('hidden', !root || !state);
    withoutFolder.classList.toggle('hidden', Boolean(root));
    if (!root || !state) return;
    text.textContent = t(`welcome.folder.${state}`, { name: basenameOf(root) });
    label.textContent = t(state === FOLDER_START.HAS_README ? 'welcome.folder.openReadme' : 'welcome.folder.createReadme');
  }

  button.addEventListener('click', async () => {
    if (!state || starting) return;
    starting = true;
    try {
      if (state === FOLDER_START.HAS_README) await openReadme(readmePath);
      else await startChat?.(t(`welcome.folder.prompt.${state}`));
    } catch (err) {
      console.warn('[start screen] the README could not be started:', err?.message ?? err);
    } finally {
      starting = false;
    }
  });

  onLocaleChange(render);
  render();

  return {
    /** `state` is null while the folder is being read; `root` null without one. */
    show(next) {
      root = next.root ?? null;
      state = next.state ?? null;
      readmePath = next.readmePath ?? null;
      render();
    },
  };
}
