'use strict';

/**
 * The MCP connections on a workspace switch (#1581, concept §9): servers
 * available neither in the folder just opened nor in the folder of a run
 * still going are closed. The new folder's servers start on their first use,
 * as always (#106) — a run binds to the folder it started in (#320), so a
 * background run in the old folder keeps what it needs.
 *
 * @param {object} deps
 * @param {{ pruneConnections: (roots: Iterable<string|null>) => Promise<unknown> }} deps.mcpService
 * @param {() => Iterable<string|null>} deps.runningWorkspaceRoots  `null` for a run without a folder
 * @param {{ warn?: (message: string) => void }|null} [deps.log]
 */
function createMcpWorkspaceLifecycle({ mcpService, runningWorkspaceRoots, log = console }) {
  /**
   * The folders whose servers stay: `activeRoot` and those of running runs.
   *
   * @param {string|null} activeRoot
   * @returns {Array<string|null>}
   */
  function keepRoots(activeRoot) {
    return [activeRoot, ...runningWorkspaceRoots()];
  }

  /**
   * Never rejects: a server left connected is closed on the next switch.
   *
   * @param {string|null} activeRoot
   */
  async function prune(activeRoot) {
    try {
      await mcpService.pruneConnections(keepRoots(activeRoot));
    } catch (error) {
      log?.warn?.(`Could not close the MCP servers of the workspace left: ${error?.message || error}`);
    }
  }

  return { keepRoots, prune };
}

module.exports = { createMcpWorkspaceLifecycle };
