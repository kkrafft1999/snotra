import contracts from '../generated/contracts.js';

const { workspaceSignOf, workspaceWithSign } = contracts;

/**
 * The signs of the workspaces (#1679) as the renderer knows them. Main gives
 * and stores them (`main/services/workspace-signs-service.js`); switcher,
 * header and workspace page draw from here, so a sign changed on the page
 * changes everywhere at once.
 *
 * Without the bridge, or when a read fails, what was read last stands; a
 * workspace nobody has a sign for yet has none here.
 *
 * @param {{ api: any }} deps
 */
export function createWorkspaceSigns({ api }) {
  /** @type {Record<string, { object: string, shape: string }>} */
  let signs = {};
  let ticket = 0;
  /** Changes go out one after the other: the last one picked is the one that stays. */
  let writing = Promise.resolve();
  const listeners = new Set();

  function take(next) {
    signs = next;
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch (err) {
        console.warn('[workspace signs] a view could not follow:', err?.message ?? err);
      }
    }
  }

  /** Reads all signs; a workspace seen for the first time gets its own on the way. */
  async function refresh() {
    if (typeof api?.getWorkspaceSigns !== 'function') return;
    const mine = ++ticket;
    let answer = null;
    try {
      answer = await api.getWorkspaceSigns();
    } catch (err) {
      console.warn('[workspace signs] could not be read:', err?.message ?? err);
    }
    // Overtaken by a later read or a change: that one knows better.
    if (mine === ticket && answer?.ok && answer.signs) take(answer.signs);
  }

  /**
   * Gives `root` another sign. Resolves to main's answer; on a refusal the
   * signs stay as they were.
   */
  function set(root, sign) {
    const run = async () => {
      let answer = null;
      try {
        answer = await api.setWorkspaceSign({ root, object: sign.object, shape: sign.shape });
      } catch (err) {
        console.warn('[workspace signs] could not be changed:', err?.message ?? err);
      }
      if (answer?.ok && answer.signs) {
        ticket += 1;
        take(answer.signs);
      }
      return answer;
    };
    const result = writing.then(run);
    writing = result.then(() => {}, () => {});
    return result;
  }

  return {
    refresh,
    set,
    canChange: () => typeof api?.setWorkspaceSign === 'function',
    signOf: (root) => workspaceSignOf(signs, root),
    /** The workspace that has this pair, or null. */
    holderOf: (sign) => workspaceWithSign(signs, sign),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
