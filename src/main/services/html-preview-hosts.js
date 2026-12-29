'use strict';

/**
 * Which servers besides the known CDNs a workspace's HTML pages may load from
 * (#1709), kept with the workspace's other settings.
 */

const { normalizePreviewHosts } = require('../../shared/contracts/html-preview');
const { applyWorkspaceSetting } = require('../../shared/contracts/workspace-scopes');
const { WORKSPACE_PREVIEW_HOSTS_KEY, workspaceSettingsFor } = require('../../shared/contracts/workspace-settings');

/**
 * @param {{ uiPrefsStore: import('../ports/ui-prefs-store-port').UiPrefsStorePort, path: Pick<typeof import('path'), 'resolve'> }} deps
 */
function createHtmlPreviewHosts({ uiPrefsStore, path }) {
  /** @param {import('../../shared/contracts/settings').UiPrefs} prefs @param {string} root */
  const hostsIn = (prefs, root) => workspaceSettingsFor(prefs.workspaceScopes, path.resolve(root)).previewHosts ?? [];

  return {
    /** @param {string} root */
    async read(root) {
      try {
        return hostsIn(await uiPrefsStore.readUIPrefs(), root);
      } catch {
        // Unreadable: a page loads less, never more.
        return [];
      }
    },

    /**
     * Adds or takes back; answers with what holds from now on. Rejects when it
     * could not be stored.
     *
     * @param {string} root
     * @param {string[]} hosts
     * @param {boolean} allowed
     */
    async change(root, hosts, allowed) {
      const key = path.resolve(root);
      const stored = await uiPrefsStore.updateUIPrefs((prefs) => {
        const others = hostsIn(prefs, key).filter((host) => !hosts.includes(host));
        const next = normalizePreviewHosts(allowed ? [...others, ...hosts] : others);
        const workspaceScopes = applyWorkspaceSetting(prefs.workspaceScopes, key, WORKSPACE_PREVIEW_HOSTS_KEY, next.length ? next : null);
        const out = { ...prefs };
        if (workspaceScopes) out.workspaceScopes = workspaceScopes;
        else delete out.workspaceScopes;
        return out;
      });
      return hostsIn(stored, key);
    },
  };
}

module.exports = { createHtmlPreviewHosts };
