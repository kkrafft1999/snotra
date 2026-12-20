// Whether each workspace in the switcher is ready (#1579, concept
// `docs/concepts/workspace-concept.md` section 4): *ready*, or how many
// things are missing. A folder that has gone is known from the history
// itself; this reads what the workspace pages would put on top.
//
// Three answers from main, the same the page reads: the sandbox overview
// (program allowances per workspace and everywhere), the MCP catalog (failed
// connections) and the file check for the allowances' programs.

import contracts from '../generated/contracts.js';
import { countWorkspaceGaps, programPathsOfRoots } from './workspace-page-view.js';

const { MAX_PROGRAM_FILE_CHECKS } = contracts;

/**
 * @param {{ api: object }} deps
 * @returns {{ read: (roots: string[]) => Promise<Map<string, number>|null> }}
 */
export function createWorkspaceReadiness({ api }) {
  async function ask(fn) {
    try {
      return typeof fn === 'function' ? (await fn()) ?? null : null;
    } catch (err) {
      console.warn('[workspace readiness] a source failed:', err?.message ?? err);
      return null;
    }
  }

  /** The file check in parts main takes; a part that fails checks nothing. */
  async function checkFiles(paths) {
    if (paths.length === 0 || typeof api.checkProgramFiles !== 'function') return null;
    const files = {};
    for (let start = 0; start < paths.length; start += MAX_PROGRAM_FILE_CHECKS) {
      const answer = await ask(() => api.checkProgramFiles(paths.slice(start, start + MAX_PROGRAM_FILE_CHECKS)));
      if (answer?.ok && answer.files) Object.assign(files, answer.files);
    }
    return files;
  }

  /**
   * The number of missing things per root, or null when neither source
   * answered — then the switcher says nothing rather than *ready*.
   */
  async function read(roots) {
    const wanted = roots.filter((root) => typeof root === 'string' && root);
    if (wanted.length === 0) return new Map();
    const [overview, catalog] = await Promise.all([
      ask(() => api.getSandboxOverview?.()),
      ask(() => api.getMcpCatalog?.()),
    ]);
    if (!overview && !catalog) return null;
    const files = await checkFiles(programPathsOfRoots(overview, wanted));
    return countWorkspaceGaps({ overview, catalog, files }, wanted);
  }

  return { read };
}
