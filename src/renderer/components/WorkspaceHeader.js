import { basenameOf } from '../utils/nativePath.js';
import { SIGN_LOOKS, workspaceSign } from './WorkspaceSign.js';

/** The sign in the title bar (#1679), in px. */
const TITLEBAR_SIGN_PX = 24;

/**
 * Where the open workspace is named (#676): in the title bar and in the
 * window's title. The agent reads, writes and runs commands in that folder, so
 * it has to be plain which one it is in every layout — sidebar open or hidden.
 * Until #1691 the top of the sidebar said the same once more, with the path and
 * a way to the list of workspaces; that way is the bar at the left edge now.
 *
 * The workspace's sign (#1679) stands before the name, as decoration: `signs`
 * are the shared ones (`state/workspace-signs.js`).
 */
export function initWorkspaceHeader({ signs = null } = {}) {
  const titlebar = document.getElementById('titlebar');
  const workspace = document.getElementById('titlebar-workspace');
  const nameEl = document.getElementById('titlebar-workspace-name');
  const sidebarEmpty = document.getElementById('sidebar-empty');
  const signSlot = document.getElementById('titlebar-workspace-sign');

  let rootPath = null;

  /** The open workspace's sign; its place stays reserved until it is read. */
  function drawSign() {
    if (!signSlot) return;
    signSlot.hidden = !rootPath || !signs;
    const sign = signSlot.hidden ? null : signs.signOf(rootPath);
    signSlot.replaceChildren(...(sign ? [workspaceSign(sign, { size: TITLEBAR_SIGN_PX, look: SIGN_LOOKS.HERE })] : []));
  }

  function render() {
    const open = Boolean(rootPath);
    const name = open ? basenameOf(rootPath) : '';
    titlebar?.classList.toggle('titlebar--workspace', open);
    if (workspace) {
      workspace.hidden = !open;
      workspace.title = open ? rootPath : '';
    }
    if (nameEl) nameEl.textContent = name;
    if (sidebarEmpty) sidebarEmpty.hidden = open;
    drawSign();
    // The window's title follows it, and with it Dock, window menu and the
    // app switcher (main/services/window-title.js).
    document.title = open ? `${name} — Snotra Agent` : 'Snotra Agent';
  }

  /** The folder now open, or null. */
  function setWorkspace(folderPath) {
    rootPath = typeof folderPath === 'string' && folderPath ? folderPath : null;
    render();
  }

  signs?.subscribe(drawSign);
  render();

  return { setWorkspace };
}
