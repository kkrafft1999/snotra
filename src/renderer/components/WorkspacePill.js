// The workspace pill in the composer (#1579): next to model and mode it names
// the workspace the chat runs in, and a click opens the workspace page in its
// dialog (#1640). Without an open folder there is no workspace to name, and
// the pill is hidden.

import { t, onLocaleChange } from '../i18n.js';
import { basenameOf } from '../utils/nativePath.js';

/**
 * @param {object} deps
 * @param {() => void} deps.onOpen  shows the workspace page; the dialog takes the
 *   keyboard and hands it back to the pill when it closes
 */
export function initWorkspacePill({ onOpen }) {
  const wrap = document.getElementById('chat-workspace-wrap');
  const button = document.getElementById('btn-chat-workspace');
  const label = document.getElementById('chat-workspace-label');
  if (!wrap || !button || !label) return { setWorkspace() {} };

  let root = null;

  function render() {
    const name = root ? basenameOf(root) || root : '';
    wrap.classList.toggle('hidden', !root);
    label.textContent = name;
    if (!root) {
      button.removeAttribute('aria-label');
      button.removeAttribute('title');
      return;
    }
    button.setAttribute('aria-label', t('chat.workspacePill.label', { name }));
    button.title = t('chat.workspacePill.title', { path: root });
  }

  button.addEventListener('click', () => onOpen?.());
  onLocaleChange(render);
  render();

  return {
    /** The folder now open, or null. */
    setWorkspace(folderPath) {
      root = typeof folderPath === 'string' && folderPath ? folderPath : null;
      render();
    },
  };
}
