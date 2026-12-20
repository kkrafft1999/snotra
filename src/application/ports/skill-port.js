/**
 * Skill-Port: eingeschaltete Skills für den Systemprompt, ohne dass der Core
 * weiß, woher sie kommen (eingebaute System-Skills oder Verzeichnisse).
 */

/**
 * @typedef {Object} ActiveSkill
 * @property {string} name
 * @property {string} description
 * @property {string} source — Wert aus SKILL_SOURCES
 * @property {string} path — Skill-Verzeichnis (bei System-Skills nur informativ)
 * @property {string} body — Markdown-Anweisungen aus der SKILL.md
 * @property {boolean} [invoked]  per `/name` im Chat aufgerufen (Issue #124)
 *   statt in den Einstellungen eingeschaltet
 */

/**
 * @typedef {Object} SkillPort
 * @property {(options: { workspaceRoot?: string | null, activeSkills?: string[] | null,
 *   activeWorkspaceSkills?: Record<string, string[]> | null,
 *   invokedSkills?: string[] | null, workspaceScopes?: unknown, locale?: string }) => Promise<ActiveSkill[]>} getActiveSkills
 *   `workspaceScopes` adds and leaves out system and global skills per workspace (#1581)
 *   `activeSkills` switches on system and global skills only; a workspace skill
 *   is on only through its folder's entry in `activeWorkspaceSkills` (#576).
 *   `locale` is the interface language the system skills quote settings pages in (#294)
 */

module.exports = {};
