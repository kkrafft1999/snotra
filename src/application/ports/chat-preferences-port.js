/**
 * ChatPreferences-Port: schmale UI-Prefs-Schnittstelle für den Chat-Core.
 */

/**
 * @typedef {Object} ChatPreferences
 * @property {string} baseSystemPrompt
 * @property {string[]} [disabledTools]  in den Einstellungen abgewählte Tools
 * @property {number} [maxToolRounds]
 * @property {number} [historyCharLimit]
 * @property {string} [appLocale]  the interface language; unset means the app default (#277)
 * @property {string[]|null} [activeSkills]  the switched-on system and global skills; null means the default set
 * @property {Record<string, string[]>} [activeWorkspaceSkills]  per workspace root, that folder's own switched-on skills (#576)
 * @property {boolean} [environmentInfoEnabled]  false leaves the environment block out (#138)
 * @property {boolean} [projectInstructionsEnabled]  false leaves AGENTS.md out (#212)
 * @property {boolean} [chatRecapEnabled]  false: no sentence about where a chat stopped (#1680)
 * @property {boolean} [memoryWorkspaceEnabled]  false leaves the folder's memory out (#166)
 * @property {boolean} [memoryUserEnabled]  false leaves the user's memory out (#166)
 * @property {boolean} [rulesWorkspaceEnabled]  false leaves the folder's rules files out (#1275)
 * @property {boolean} [rulesUserEnabled]  false leaves the user's rules files out (#1275)
 * @property {string[]} [disabledRules]  rules files switched off one by one, by `ruleSwitchKey` (#1275)
 * @property {boolean} [userInstructionsEnabled]  false leaves the global AGENTS.md out: set by `withWorkspaceKnowledge`,
 *   never stored (#1696)
 * @property {string[]} [disabledInstructions]  AGENTS.md files switched off one by one (#1691)
 * @property {string} [delegatePresetId]  the model entry delegated tasks run on; unset means the chat's (#1477)
 * @property {boolean} [delegateModelChoice]  true lets the chat's model name another entry per task (#1477)
 * @property {Record<string, any>} [workspaceScopes]  tools, MCP servers and skills per workspace root (#1581),
 *   and each root's own `settings` (#1582). The three folder-level knowledge switches above are the
 *   base kit; a run reads them through `withWorkspaceKnowledge` for its own folder.
 * @property {boolean} [shellExecutionEnabled]  the global switch of `shell_execute` (#102); the base kit for #1581
 * @property {boolean} [pythonExecutionEnabled]  the global switch of `run_python` (#86); the base kit for #1581
 * @property {Array<{ id: string, enabled: boolean, label?: string }>} [mcpServers]  the saved MCP servers and their
 *   global switch, for their availability per workspace (#1581)
 */

/**
 * @typedef {Object} ChatPreferencesPort
 * @property {() => Promise<ChatPreferences>} read
 */

module.exports = {};
