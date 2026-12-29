'use strict';

/**
 * @param {{
 *   uiPrefsStore: import('../ports/ui-prefs-store-port').UiPrefsStorePort,
 *   mcpConfigStore?: { readMcpServers?: () => Promise<Array<{ id?: unknown, enabled?: unknown, label?: unknown }>> } | null,
 * }} deps
 * @returns {import('../../application/ports/chat-preferences-port').ChatPreferencesPort}
 */
function createChatPreferencesAdapter({ uiPrefsStore, mcpConfigStore = null }) {
  /** The saved servers' ids, names and global switches; none when they cannot be read. */
  async function readMcpServers() {
    if (!mcpConfigStore || typeof mcpConfigStore.readMcpServers !== 'function') return null;
    try {
      const servers = await mcpConfigStore.readMcpServers();
      return (Array.isArray(servers) ? servers : [])
        .filter((server) => server && typeof server.id === 'string' && server.id)
        .map((server) => ({
          id: /** @type {string} */ (server.id),
          enabled: server.enabled === true,
          ...(typeof server.label === 'string' && server.label ? { label: server.label } : {}),
        }));
    } catch {
      // Unreadable servers: a run goes on with the tools the registry has;
      // the MCP service still refuses a server not available in the run's folder.
      return null;
    }
  }

  return {
    async read() {
      const prefs = await uiPrefsStore.readUIPrefs();
      /** @type {import('../../application/ports/chat-preferences-port').ChatPreferences} */
      const out = {
        // The language the tool lines are written in (#290). The parameter has
        // been threaded through to `tool-display.js` since #289, but nothing
        // ever filled it — an interface switched to German still logged its
        // tool lines in the default language.
        appLocale: typeof prefs.appLocale === 'string' ? prefs.appLocale : undefined,
        baseSystemPrompt: typeof prefs.baseSystemPrompt === 'string' ? prefs.baseSystemPrompt : '',
        disabledTools: Array.isArray(prefs.disabledTools)
          ? prefs.disabledTools.filter((name) => typeof name === 'string' && name.trim())
          : [],
      };
      // Nur setzen, wenn der Nutzer die Auswahl je angefasst hat: `undefined`
      // heißt „Voreinstellung“ (System-Skills an), `[]` heißt „nichts an“.
      if (Array.isArray(prefs.activeSkills)) {
        out.activeSkills = prefs.activeSkills.filter((name) => typeof name === 'string' && name.trim());
      }
      // The folders' own switch-ons (#576), already normalised by the store.
      if (prefs.activeWorkspaceSkills && typeof prefs.activeWorkspaceSkills === 'object') {
        out.activeWorkspaceSkills = prefs.activeWorkspaceSkills;
      }
      if (typeof prefs.maxToolRounds === 'number' && Number.isFinite(prefs.maxToolRounds)) {
        out.maxToolRounds = prefs.maxToolRounds;
      }
      if (typeof prefs.historyCharLimit === 'number' && Number.isFinite(prefs.historyCharLimit)) {
        out.historyCharLimit = prefs.historyCharLimit;
      }
      // Nur der ausdrueckliche Abschaltwert reist mit (Issue #138); fehlt das
      // Feld, bleibt es bei der Voreinstellung „an".
      if (prefs.environmentInfoEnabled === false) {
        out.environmentInfoEnabled = false;
      }
      // Dasselbe fuer die Projektanweisungen (Issue #212).
      if (prefs.projectInstructionsEnabled === false) {
        out.projectInstructionsEnabled = false;
      }
      // And for the sentence about where a chat stopped (#1680).
      if (prefs.chatRecapEnabled === false) {
        out.chatRecapEnabled = false;
      }
      // Und fuer die beiden Gedaechtnis-Ebenen (Issue #166). `memorySelfEnabled`
      // steht bewusst nicht hier: Ob Snotra ungefragt merken darf, betrifft das
      // Schreiben und wird im Memory-Adapter geprueft — der Chat-Core baut nur
      // den Prompt und hat damit nichts zu tun.
      if (prefs.memoryWorkspaceEnabled === false) {
        out.memoryWorkspaceEnabled = false;
      }
      if (prefs.memoryUserEnabled === false) {
        out.memoryUserEnabled = false;
      }
      // The rules files (#1275): per level, and file by file.
      if (prefs.rulesWorkspaceEnabled === false) {
        out.rulesWorkspaceEnabled = false;
      }
      if (prefs.rulesUserEnabled === false) {
        out.rulesUserEnabled = false;
      }
      if (Array.isArray(prefs.disabledRules) && prefs.disabledRules.length > 0) {
        out.disabledRules = prefs.disabledRules;
      }
      if (Array.isArray(prefs.disabledInstructions) && prefs.disabledInstructions.length > 0) {
        out.disabledInstructions = prefs.disabledInstructions;
      }
      // The model delegated tasks run on (#1477): only what was set travels.
      if (typeof prefs.delegatePresetId === 'string' && prefs.delegatePresetId) {
        out.delegatePresetId = prefs.delegatePresetId;
      }
      if (prefs.delegateModelChoice === true) out.delegateModelChoice = true;
      // What each workspace adds to the base kit or leaves out (#1581), and
      // the parts of the base kit that are not in `disabledTools`: the
      // execution switches and the MCP servers' own switch.
      if (prefs.workspaceScopes && typeof prefs.workspaceScopes === 'object') {
        out.workspaceScopes = prefs.workspaceScopes;
      }
      if (prefs.shellExecutionEnabled === true) out.shellExecutionEnabled = true;
      if (prefs.pythonExecutionEnabled === true) out.pythonExecutionEnabled = true;
      const mcpServers = await readMcpServers();
      if (mcpServers) out.mcpServers = mcpServers;
      return out;
    },
  };
}

module.exports = {
  createChatPreferencesAdapter,
};
